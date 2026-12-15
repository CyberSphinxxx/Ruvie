use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use rusqlite::{params, OptionalExtension};
use tokio::sync::{broadcast, watch, Notify};
use uuid::Uuid;

use crate::credentials::build_streaming_http_client;
use crate::db::Database;
use crate::domain::{
    now_utc_iso, DownloadJob, DownloadJobKind, DownloadProgressEvent, DownloadState, SourceKind,
};
#[cfg(test)]
use crate::downloads::hls::download_clear_hls_vod;
use crate::downloads::hls::{download_clear_hls_vod_with_headers, HlsDownloadExit};
#[cfg(test)]
use crate::downloads::http::download_direct_streaming;
use crate::downloads::http::{
    download_direct_streaming_with_headers, ControlSignal, DirectTransferExit,
};
use crate::error::{CoreError, CoreResult};
use crate::providers::url_guard::{
    read_bounded_bytes, safe_get_streaming_with_redirects, safe_get_with_redirects, UrlPolicy,
};

const MAX_CHAPTER_MANIFEST_BYTES: usize = 2 * 1024 * 1024;
const MAX_CHAPTER_IMAGES: usize = 500;
const MAX_CHAPTER_IMAGE_BYTES: usize = 25 * 1024 * 1024;

/// Only playback context needed by public media CDNs; never cookies or authorization.
#[derive(Debug, Clone, Default, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlayerRequestContext {
    pub referer: Option<String>,
    pub user_agent: Option<String>,
}

impl PlayerRequestContext {
    pub fn headers(
        &self,
    ) -> CoreResult<Vec<(reqwest::header::HeaderName, reqwest::header::HeaderValue)>> {
        use reqwest::header::{HeaderValue, REFERER, USER_AGENT};
        let mut headers = Vec::new();
        if let Some(value) = &self.referer {
            let parsed = url::Url::parse(value)
                .map_err(|_| CoreError::InvalidInput("Invalid player origin".into()))?;
            if parsed.scheme() != "https"
                || parsed.host_str().is_none()
                || !parsed.username().is_empty()
                || parsed.password().is_some()
            {
                return Err(CoreError::InvalidInput("Invalid player origin".into()));
            }
            // Do not persist or forward query tokens from embed URLs in the Referer.
            let origin = format!("{}/", parsed.origin().ascii_serialization());
            headers.push((
                REFERER,
                HeaderValue::from_str(&origin)
                    .map_err(|_| CoreError::InvalidInput("Invalid player origin".into()))?,
            ));
        }
        if let Some(value) = &self.user_agent {
            if value.len() > 1024 {
                return Err(CoreError::InvalidInput("Invalid player user agent".into()));
            }
            headers.push((
                USER_AGENT,
                HeaderValue::from_str(value)
                    .map_err(|_| CoreError::InvalidInput("Invalid player user agent".into()))?,
            ));
        }
        Ok(headers)
    }
}

type DownloadTransferRow = (DownloadJob, String, Option<String>, Option<String>, String);

struct ConcurrencyGate {
    max_concurrent: AtomicUsize,
    active_count: Mutex<usize>,
    notify: Notify,
}

impl ConcurrencyGate {
    fn new(max_concurrent: usize) -> Self {
        Self {
            max_concurrent: AtomicUsize::new(max_concurrent.clamp(1, 4)),
            active_count: Mutex::new(0),
            notify: Notify::new(),
        }
    }

    fn set_limit(&self, limit: usize) {
        self.max_concurrent
            .store(limit.clamp(1, 4), Ordering::SeqCst);
        self.notify.notify_waiters();
    }

    async fn acquire(self: &Arc<Self>) -> ConcurrencyPermit {
        loop {
            let notified = self.notify.notified();
            tokio::pin!(notified);
            notified.as_mut().enable();
            {
                let mut active = self.active_count.lock().unwrap_or_else(|e| e.into_inner());
                let limit = self.max_concurrent.load(Ordering::SeqCst).max(1);
                if *active < limit {
                    *active += 1;
                    return ConcurrencyPermit {
                        gate: Arc::clone(self),
                    };
                }
            }
            notified.await;
        }
    }
}

struct ConcurrencyPermit {
    gate: Arc<ConcurrencyGate>,
}

impl Drop for ConcurrencyPermit {
    fn drop(&mut self) {
        let mut active = self
            .gate
            .active_count
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        *active = active.saturating_sub(1);
        drop(active);
        self.gate.notify.notify_waiters();
    }
}

#[derive(Clone)]
pub struct DownloadManager {
    db: Arc<Database>,
    http: reqwest::Client,
    downloads_root: PathBuf,
    url_policy: UrlPolicy,
    gate: Arc<ConcurrencyGate>,
    controls: Arc<Mutex<HashMap<String, watch::Sender<ControlSignal>>>>,
    running_jobs: Arc<Mutex<HashSet<String>>>,
    worker_released: Arc<Notify>,
    progress_tx: broadcast::Sender<DownloadProgressEvent>,
}

struct RunningJobGuard {
    job_id: String,
    running_jobs: Arc<Mutex<HashSet<String>>>,
    worker_released: Arc<Notify>,
}

impl Drop for RunningJobGuard {
    fn drop(&mut self) {
        self.running_jobs
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&self.job_id);
        self.worker_released.notify_waiters();
    }
}

enum ControlStep<T> {
    Value(T),
    Paused,
    Cancelled,
}

async fn await_manga_with_control<T, Fut>(
    fut: Fut,
    ctrl_rx: &mut watch::Receiver<ControlSignal>,
) -> CoreResult<ControlStep<T>>
where
    Fut: std::future::Future<Output = CoreResult<T>>,
{
    tokio::pin!(fut);
    loop {
        match *ctrl_rx.borrow() {
            ControlSignal::Pause => return Ok(ControlStep::Paused),
            ControlSignal::Cancel => return Ok(ControlStep::Cancelled),
            ControlSignal::Run => {}
        }
        tokio::select! {
            biased;
            res = ctrl_rx.changed() => {
                if res.is_err() {
                    return Ok(ControlStep::Paused);
                }
                match *ctrl_rx.borrow() {
                    ControlSignal::Pause => return Ok(ControlStep::Paused),
                    ControlSignal::Cancel => return Ok(ControlStep::Cancelled),
                    ControlSignal::Run => continue,
                }
            }
            val = &mut fut => {
                return Ok(ControlStep::Value(val?));
            }
        }
    }
}

impl DownloadManager {
    pub fn new(
        db: Arc<Database>,
        downloads_root: PathBuf,
        max_concurrent: usize,
        url_policy: UrlPolicy,
    ) -> Self {
        let (progress_tx, _) = broadcast::channel(256);
        Self {
            db,
            http: build_streaming_http_client(),
            downloads_root,
            url_policy,
            gate: Arc::new(ConcurrencyGate::new(max_concurrent)),
            controls: Arc::new(Mutex::new(HashMap::new())),
            running_jobs: Arc::new(Mutex::new(HashSet::new())),
            worker_released: Arc::new(Notify::new()),
            progress_tx,
        }
    }

    pub fn set_max_concurrent(&self, max_concurrent: usize) {
        self.gate.set_limit(max_concurrent);
    }

    /// Joins a stored forward-slash `managed_rel_path` onto `downloads_root` using native
    /// OS path separators so `sources.locator` matches consistently on Windows, macOS, and Linux.
    fn resolve_managed_path(&self, rel: &str) -> PathBuf {
        let mut out = self.downloads_root.clone();
        for seg in rel.split(['/', '\\']).filter(|s| !s.is_empty()) {
            out.push(seg);
        }
        out
    }

    pub fn subscribe(&self) -> broadcast::Receiver<DownloadProgressEvent> {
        self.progress_tx.subscribe()
    }

    pub fn downloads_root(&self) -> &Path {
        &self.downloads_root
    }

    pub fn list_jobs(&self) -> CoreResult<Vec<DownloadJob>> {
        let conn = self.db.conn();
        let mut stmt = conn.prepare(
            r#"
            SELECT id, media_item_id, episode_id, chapter_id, source_id, title,
                   job_kind, state, received_bytes, total_bytes, completed_units, total_units,
                   supports_range, managed_rel_path, error_code, error_message, created_at, updated_at,
                   (SELECT poster_url FROM media_items WHERE id = downloads.media_item_id) AS poster_url
            FROM downloads
            ORDER BY created_at DESC
            "#,
        )?;
        let rows = stmt
            .query_map([], row_to_download_job)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn get_job(&self, job_id: &str) -> CoreResult<Option<DownloadJob>> {
        let conn = self.db.conn();
        conn.query_row(
            r#"
            SELECT id, media_item_id, episode_id, chapter_id, source_id, title,
                   job_kind, state, received_bytes, total_bytes, completed_units, total_units,
                   supports_range, managed_rel_path, error_code, error_message, created_at, updated_at,
                   (SELECT poster_url FROM media_items WHERE id = downloads.media_item_id) AS poster_url
            FROM downloads WHERE id = ?1
            "#,
            params![job_id],
            row_to_download_job,
        )
        .optional()
        .map_err(Into::into)
    }

    /// Enqueues an authorized, download-permitted source into the persistent bounded queue.
    pub fn enqueue(&self, source_id: &str) -> CoreResult<DownloadJob> {
        let source = self
            .db
            .get_source(source_id)?
            .ok_or_else(|| CoreError::SourceUnavailable("Source not found".to_string()))?;

        if !source.allow_download {
            return Err(CoreError::DownloadNotAllowed(
                "Offline download is not permitted for this source".to_string(),
            ));
        }

        let job_kind = match source.source_kind {
            SourceKind::AuthorizedHttpsVideo => DownloadJobKind::DirectVideo,
            SourceKind::AuthorizedHttpsHls => DownloadJobKind::HlsVod,
            SourceKind::AuthorizedHttpsChapter => DownloadJobKind::MangaChapter,
            _ => {
                return Err(CoreError::InvalidInput(
                    "Local files are already stored offline and do not need downloading"
                        .to_string(),
                ));
            }
        };

        let media = self
            .db
            .get_media_item(&source.media_item_id)?
            .ok_or_else(|| CoreError::SourceUnavailable("Media item not found".to_string()))?;

        let new_job_id = Uuid::new_v4().to_string();
        let now = now_utc_iso();
        let title = match &source.label {
            Some(lbl) if !lbl.is_empty() => format!("{} — {}", media.title, lbl),
            _ => media.title.clone(),
        };

        let managed_rel = match job_kind {
            DownloadJobKind::DirectVideo => {
                let ext = if source.mime_type.as_deref() == Some("video/webm") {
                    "webm"
                } else {
                    "mp4"
                };
                format!("videos/{}/media.{}", new_job_id, ext)
            }
            DownloadJobKind::HlsVod => format!("videos/{}/hls/index.m3u8", new_job_id),
            DownloadJobKind::MangaChapter => format!("manga/{}", new_job_id),
        };

        let (job_id, inserted_new) = {
            let mut conn = self.db.conn();
            let tx = conn.transaction()?;
            let existing_active: Option<String> = tx
                .query_row(
                    "SELECT id FROM downloads WHERE source_id = ?1 AND state IN ('queued','downloading','paused','verifying') LIMIT 1",
                    params![source_id],
                    |r| r.get(0),
                )
                .optional()?;
            if let Some(existing_id) = existing_active {
                (existing_id, false)
            } else {
                tx.execute(
                    r#"
                    INSERT INTO downloads (
                        id, media_item_id, episode_id, chapter_id, source_id, title,
                        job_kind, state, source_url, received_bytes, total_bytes,
                        completed_units, total_units, supports_range, managed_rel_path,
                        created_at, updated_at
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'queued', ?8, 0, NULL, 0, NULL, 0, ?9, ?10, ?11)
                    "#,
                    params![
                        new_job_id,
                        source.media_item_id,
                        source.episode_id,
                        source.chapter_id,
                        source.id,
                        title,
                        job_kind.as_str(),
                        source.locator,
                        managed_rel,
                        now,
                        now,
                    ],
                )?;
                tx.commit()?;
                (new_job_id, true)
            }
        };

        let job = self
            .get_job(&job_id)?
            .ok_or_else(|| CoreError::Internal("Failed to load enqueued job".to_string()))?;
        if inserted_new {
            self.emit_job_state(&job, 0);
            self.spawn_worker(job_id);
        }
        Ok(job)
    }

    /// Queue a source observed in the active player without syncing expiring URLs as library sources.
    pub async fn enqueue_player_stream(
        &self,
        descriptor: &crate::db::streaming::StreamDescriptor,
        source_url: &str,
        is_hls: bool,
        is_webm: bool,
        mut context: PlayerRequestContext,
    ) -> CoreResult<DownloadJob> {
        crate::providers::url_guard::validate_remote_url(source_url, self.url_policy).await?;
        context.headers()?;
        context.referer = context
            .referer
            .and_then(|value| url::Url::parse(&value).ok())
            .map(|value| format!("{}/", value.origin().ascii_serialization()));
        let id = Uuid::new_v4().to_string();
        let kind = if is_hls {
            DownloadJobKind::HlsVod
        } else {
            DownloadJobKind::DirectVideo
        };
        let relative = if is_hls {
            format!("videos/{id}/hls/index.m3u8")
        } else {
            format!("videos/{id}/media.{}", if is_webm { "webm" } else { "mp4" })
        };
        let title = match (descriptor.season, descriptor.episode) {
            (Some(s), Some(e)) => format!("{} - S{s} E{e}", descriptor.title),
            _ => descriptor.title.clone(),
        };
        let now = now_utc_iso();
        let job_id = {
            let mut conn = self.db.conn();
            let tx = conn.transaction()?;
            let existing: Option<String> = tx.query_row(
                "SELECT id FROM downloads WHERE media_item_id = ?1 AND episode_id IS ?2 AND source_id IS NULL AND state IN ('queued','downloading','paused','verifying') LIMIT 1",
                params![descriptor.media_item_id, descriptor.episode_id], |row| row.get(0),
            ).optional()?;
            if let Some(existing) = existing {
                existing
            } else {
                tx.execute("INSERT INTO downloads (id, media_item_id, episode_id, source_id, title, job_kind, state, source_url, received_bytes, completed_units, supports_range, managed_rel_path, created_at, updated_at, request_context) VALUES (?1,?2,?3,NULL,?4,?5,'queued',?6,0,0,0,?7,?8,?8,?9)",
                    params![id, descriptor.media_item_id, descriptor.episode_id, title, kind.as_str(), source_url, relative, now, serde_json::to_string(&context).map_err(|_| CoreError::Internal("Could not save playback context".into()))?])?;
                tx.commit()?;
                id.clone()
            }
        };
        let job = self
            .get_job(&job_id)?
            .ok_or_else(|| CoreError::Internal("Download was not created".into()))?;
        if job_id == id {
            self.emit_job_state(&job, 0);
            self.spawn_worker(job_id);
        }
        Ok(job)
    }

    pub fn pause(&self, job_id: &str) -> CoreResult<DownloadJob> {
        let job = self
            .get_job(job_id)?
            .ok_or_else(|| CoreError::SourceUnavailable("Download job not found".to_string()))?;

        match job.state {
            DownloadState::Queued => {
                self.update_state(job_id, DownloadState::Paused, None, None)?;
                if let Some(tx) = self
                    .controls
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .get(job_id)
                {
                    let _ = tx.send(ControlSignal::Pause);
                }
            }
            DownloadState::Downloading => {
                if let Some(tx) = self
                    .controls
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .get(job_id)
                {
                    let _ = tx.send(ControlSignal::Pause);
                } else {
                    self.update_state(job_id, DownloadState::Paused, None, None)?;
                }
            }
            DownloadState::Paused => {}
            _ => {
                return Err(CoreError::InvalidInput(format!(
                    "Cannot pause download in state '{}'",
                    job.state.as_str()
                )));
            }
        }
        let updated = self.get_job(job_id)?.unwrap_or(job);
        self.emit_job_state(&updated, 0);
        Ok(updated)
    }

    pub fn resume(&self, job_id: &str) -> CoreResult<DownloadJob> {
        let job = self
            .get_job(job_id)?
            .ok_or_else(|| CoreError::SourceUnavailable("Download job not found".to_string()))?;

        if !matches!(job.state, DownloadState::Paused | DownloadState::Failed) {
            return Err(CoreError::InvalidInput(format!(
                "Cannot resume download in state '{}'",
                job.state.as_str()
            )));
        }

        self.update_state(job_id, DownloadState::Queued, None, None)?;
        let updated = self.get_job(job_id)?.unwrap_or(job);
        self.emit_job_state(&updated, 0);
        self.spawn_worker(job_id.to_string());
        Ok(updated)
    }

    pub fn retry(&self, job_id: &str) -> CoreResult<DownloadJob> {
        let job = self
            .get_job(job_id)?
            .ok_or_else(|| CoreError::SourceUnavailable("Download job not found".to_string()))?;

        if !matches!(job.state, DownloadState::Failed | DownloadState::Cancelled) {
            return Err(CoreError::InvalidInput(format!(
                "Cannot retry download in state '{}'",
                job.state.as_str()
            )));
        }

        self.update_state(job_id, DownloadState::Queued, None, None)?;
        let updated = self.get_job(job_id)?.unwrap_or(job);
        self.emit_job_state(&updated, 0);
        self.spawn_worker(job_id.to_string());
        Ok(updated)
    }

    pub fn cancel(&self, job_id: &str) -> CoreResult<DownloadJob> {
        let job = self
            .get_job(job_id)?
            .ok_or_else(|| CoreError::SourceUnavailable("Download job not found".to_string()))?;

        if matches!(job.state, DownloadState::Completed) {
            return Err(CoreError::InvalidInput(
                "Completed downloads cannot be cancelled; use delete instead".to_string(),
            ));
        }

        if let Some(tx) = self
            .controls
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(job_id)
        {
            let _ = tx.send(ControlSignal::Cancel);
        }
        self.update_state(job_id, DownloadState::Cancelled, None, None)?;
        self.cleanup_managed_files_for_job(&job)?;

        let updated = self.get_job(job_id)?.unwrap_or(job);
        self.emit_job_state(&updated, 0);
        Ok(updated)
    }

    /// Deletes a download record AND its Ruvie-managed files on disk (strictly contained under `downloads_root`).
    /// Never deletes external user-owned imported files.
    pub fn delete(&self, job_id: &str) -> CoreResult<bool> {
        let Some(job) = self.get_job(job_id)? else {
            return Ok(false);
        };
        if let Some(tx) = self
            .controls
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(job_id)
        {
            let _ = tx.send(ControlSignal::Cancel);
        }

        self.cleanup_managed_files_for_job(&job)?;

        {
            let conn = self.db.conn();
            if let Some(ref rel) = job.managed_rel_path {
                let native_full = self.resolve_managed_path(rel);
                let native_str = native_full.to_string_lossy().to_string();
                let raw_joined_str = self.downloads_root.join(rel).to_string_lossy().to_string();
                conn.execute(
                    "DELETE FROM sources WHERE is_managed = 1 AND (locator = ?1 OR locator = ?2)",
                    params![native_str, raw_joined_str],
                )?;
            }
            conn.execute("DELETE FROM downloads WHERE id = ?1", params![job_id])?;
        }
        let mut deleted_job = job;
        deleted_job.state = DownloadState::Cancelled;
        self.emit_job_state(&deleted_job, 0);
        Ok(true)
    }

    fn cleanup_managed_files_for_job(&self, job: &DownloadJob) -> CoreResult<()> {
        let Some(ref rel) = job.managed_rel_path else {
            return Ok(());
        };
        std::fs::create_dir_all(&self.downloads_root)?;
        let root_canon = std::fs::canonicalize(&self.downloads_root)?;
        let job_dir = match job.job_kind {
            DownloadJobKind::DirectVideo | DownloadJobKind::HlsVod => {
                self.downloads_root.join("videos").join(&job.id)
            }
            DownloadJobKind::MangaChapter => self.downloads_root.join("manga").join(&job.id),
        };
        if job_dir.exists() {
            let canon = std::fs::canonicalize(&job_dir)?;
            if !canon.starts_with(&root_canon) {
                return Err(CoreError::InvalidInput(
                    "Refusing to delete path outside managed downloads root".to_string(),
                ));
            }
            let _ = std::fs::remove_dir_all(&canon);
        }
        let _ = rel;
        Ok(())
    }

    fn spawn_worker(&self, job_id: String) {
        let (ctrl_tx, mut ctrl_rx) = watch::channel(ControlSignal::Run);
        {
            let mut controls = self.controls.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(prev_tx) = controls.insert(job_id.clone(), ctrl_tx) {
                // Signal any older worker still winding down for the same job to stop cleanly
                let _ = prev_tx.send(ControlSignal::Pause);
            }
        }

        let mgr = self.clone();
        tokio::spawn(async move {
            let _permit = mgr.gate.acquire().await;

            // Event-driven wait if a previous worker for this same job_id is still closing handles.
            let acquired_guard = loop {
                let released = mgr.worker_released.notified();
                tokio::pin!(released);
                released.as_mut().enable();
                let acquired = {
                    let mut running = mgr.running_jobs.lock().unwrap_or_else(|e| e.into_inner());
                    running.insert(job_id.clone())
                };
                if acquired {
                    break Some(RunningJobGuard {
                        job_id: job_id.clone(),
                        running_jobs: Arc::clone(&mgr.running_jobs),
                        worker_released: Arc::clone(&mgr.worker_released),
                    });
                }
                if *ctrl_rx.borrow() != ControlSignal::Run {
                    break None;
                }
                tokio::select! {
                    biased;
                    _ = ctrl_rx.changed() => {
                        if *ctrl_rx.borrow() != ControlSignal::Run {
                            break None;
                        }
                    }
                    _ = released => {}
                }
            };

            if let Some(_running_guard) = acquired_guard {
                // Re-check state in case paused/cancelled while waiting in queue
                if *ctrl_rx.borrow() == ControlSignal::Run {
                    if let Ok(Some(current)) = mgr.get_job(&job_id) {
                        if current.state == DownloadState::Queued {
                            if let Err(error) = mgr.run_job(&job_id, &mut ctrl_rx).await {
                                // Includes final file registration/database failures, not just HTTP errors.
                                // Never leave a job permanently appearing to download or verify.
                                mgr.fail_job(&job_id, &error);
                            }
                        }
                    }
                }

                // If cancelled/deleted mid-flight, re-run cleanup after file handles are guaranteed dropped
                if *ctrl_rx.borrow() == ControlSignal::Cancel {
                    if let Ok(Some(job)) = mgr.get_job(&job_id) {
                        let _ = mgr.cleanup_managed_files_for_job(&job);
                    } else {
                        for sub in ["videos", "manga"] {
                            let candidate = mgr.downloads_root.join(sub).join(&job_id);
                            if candidate.exists() {
                                let _ = std::fs::remove_dir_all(&candidate);
                            }
                        }
                    }
                }
            }

            // Drop our watch::Receiver BEFORE checking tx.is_closed() so completed/paused/cancelled
            // entries never accumulate in `controls`.
            drop(ctrl_rx);
            let mut controls = mgr.controls.lock().unwrap_or_else(|e| e.into_inner());
            if controls.get(&job_id).is_some_and(|tx| tx.is_closed()) {
                controls.remove(&job_id);
            }
        });
    }

    async fn run_job(
        &self,
        job_id: &str,
        ctrl_rx: &mut watch::Receiver<ControlSignal>,
    ) -> CoreResult<()> {
        let row_data: Option<DownloadTransferRow> = {
            let conn = self.db.conn();
            conn.query_row(
                r#"
                SELECT id, media_item_id, episode_id, chapter_id, source_id, title,
                       job_kind, state, received_bytes, total_bytes, completed_units, total_units,
                       supports_range, managed_rel_path, error_code, error_message, created_at, updated_at,
                       source_url, etag, last_modified, request_context, NULL AS poster_url
                FROM downloads WHERE id = ?1
                "#,
                params![job_id],
                |r| {
                    let job = row_to_download_job(r)?;
                    Ok((job, r.get(18)?, r.get(19)?, r.get(20)?, r.get(21)?))
                },
            )
            .optional()?
        };

        let Some((job, source_url, prior_etag, prior_last_mod, context_json)) = row_data else {
            return Ok(());
        };
        let Some(ref rel_path) = job.managed_rel_path else {
            self.fail_job(
                job_id,
                &CoreError::Internal("Missing managed download path".to_string()),
            );
            return Ok(());
        };

        if *ctrl_rx.borrow() != ControlSignal::Run {
            return Ok(());
        }
        let transitioned = {
            let conn = self.db.conn();
            conn.execute(
                "UPDATE downloads SET state = 'downloading', error_code = NULL, error_message = NULL, updated_at = ?2 WHERE id = ?1 AND state = 'queued'",
                params![job_id, now_utc_iso()],
            )?
        };
        if transitioned == 0 {
            return Ok(());
        }
        let request_headers = serde_json::from_str::<PlayerRequestContext>(&context_json)
            .map_err(|_| CoreError::Internal("Invalid saved playback context".into()))?
            .headers()?;
        let dest = self.resolve_managed_path(rel_path);

        match job.job_kind {
            DownloadJobKind::DirectVideo => {
                let db_clone = self.db.clone();
                let tx_clone = self.progress_tx.clone();
                let jid = job_id.to_string();

                let res = download_direct_streaming_with_headers(
                    &self.http,
                    &source_url,
                    &dest,
                    prior_etag.as_deref(),
                    prior_last_mod.as_deref(),
                    self.url_policy,
                    ctrl_rx,
                    move |upd| {
                        let conn = db_clone.conn();
                        let _ = conn.execute(
                            "UPDATE downloads SET received_bytes = ?1, total_bytes = ?2, etag = COALESCE(?3, etag), last_modified = COALESCE(?4, last_modified), supports_range = ?5, updated_at = ?6 WHERE id = ?7",
                            params![
                                upd.received_bytes as i64,
                                upd.total_bytes.map(|v| v as i64),
                                upd.etag,
                                upd.last_modified,
                                if upd.supports_range { 1 } else { 0 },
                                now_utc_iso(),
                                jid,
                            ],
                        );
                        let _ = tx_clone.send(DownloadProgressEvent {
                            job_id: jid.clone(),
                            state: DownloadState::Downloading,
                            received_bytes: upd.received_bytes,
                            total_bytes: upd.total_bytes,
                            completed_units: 0,
                            total_units: None,
                            speed_bytes_per_sec: upd.speed_bytes_per_sec,
                            error_message: None,
                        });
                    },
                    &request_headers,
                )
                .await;

                match res {
                    Ok(DirectTransferExit::Completed(outcome)) => {
                        let mime = if dest.extension().and_then(|e| e.to_str()) == Some("webm") {
                            "video/webm"
                        } else {
                            "video/mp4"
                        };
                        self.commit_completed_offline_source(
                            &job,
                            &outcome.final_path,
                            SourceKind::LocalVideo,
                            Some(mime.to_string()),
                            outcome.total_bytes,
                            1,
                            1,
                        )?;
                    }
                    Ok(DirectTransferExit::Paused {
                        received_bytes,
                        total_bytes,
                        etag,
                        last_modified,
                        supports_range,
                    }) => {
                        let conn = self.db.conn();
                        let _ = conn.execute(
                            "UPDATE downloads SET state = 'paused', received_bytes = ?1, total_bytes = ?2, etag = COALESCE(?3, etag), last_modified = COALESCE(?4, last_modified), supports_range = ?5, updated_at = ?6 WHERE id = ?7",
                            params![
                                received_bytes as i64,
                                total_bytes.map(|v| v as i64),
                                etag,
                                last_modified,
                                if supports_range { 1 } else { 0 },
                                now_utc_iso(),
                                job_id,
                            ],
                        );
                        drop(conn);
                        if let Ok(Some(j)) = self.get_job(job_id) {
                            self.emit_job_state(&j, 0);
                        }
                    }
                    Ok(DirectTransferExit::Cancelled) => {
                        self.update_state(job_id, DownloadState::Cancelled, None, None)?;
                        if let Ok(Some(j)) = self.get_job(job_id) {
                            self.emit_job_state(&j, 0);
                        }
                    }
                    Err(err) => {
                        if *ctrl_rx.borrow() != ControlSignal::Cancel {
                            self.fail_job(job_id, &err);
                        }
                    }
                }
            }
            DownloadJobKind::HlsVod => {
                let hls_dir = dest.parent().unwrap_or(&self.downloads_root).to_path_buf();
                let db_clone = self.db.clone();
                let tx_clone = self.progress_tx.clone();
                let jid = job_id.to_string();

                let res = download_clear_hls_vod_with_headers(
                    &self.http,
                    &source_url,
                    &hls_dir,
                    self.url_policy,
                    ctrl_rx,
                    move |upd| {
                        let conn = db_clone.conn();
                        let _ = conn.execute(
                            "UPDATE downloads SET received_bytes = ?1, completed_units = ?2, total_units = ?3, updated_at = ?4 WHERE id = ?5",
                            params![
                                upd.received_bytes as i64,
                                upd.completed_units as i64,
                                upd.total_units as i64,
                                now_utc_iso(),
                                jid,
                            ],
                        );
                        let _ = tx_clone.send(DownloadProgressEvent {
                            job_id: jid.clone(),
                            state: DownloadState::Downloading,
                            received_bytes: upd.received_bytes,
                            total_bytes: None,
                            completed_units: upd.completed_units,
                            total_units: Some(upd.total_units),
                            speed_bytes_per_sec: 0,
                            error_message: None,
                        });
                    },
                    &request_headers,
                )
                .await;

                match res {
                    Ok(HlsDownloadExit::Completed {
                        manifest_path,
                        total_bytes,
                        segment_count,
                    }) => {
                        // Keep the verified HLS copy if this title's codecs cannot be remuxed.
                        let mp4 = super::remux::offline_mp4(&manifest_path, ctrl_rx.clone()).await;
                        if *ctrl_rx.borrow() != ControlSignal::Run {
                            return Ok(());
                        }
                        let final_path = mp4.as_deref().unwrap_or(&manifest_path);
                        if let Some(path) = &mp4 {
                            let relative = path
                                .strip_prefix(&self.downloads_root)
                                .map_err(|_| {
                                    CoreError::Internal(
                                        "MP4 output escaped download storage".into(),
                                    )
                                })?
                                .to_string_lossy()
                                .replace('\\', "/");
                            self.db.conn().execute(
                                "UPDATE downloads SET managed_rel_path = ?1 WHERE id = ?2",
                                params![relative, job.id],
                            )?;
                        }
                        self.commit_completed_offline_source(
                            &job,
                            final_path,
                            if mp4.is_some() {
                                SourceKind::LocalVideo
                            } else {
                                SourceKind::LocalHls
                            },
                            Some(
                                if mp4.is_some() {
                                    "video/mp4"
                                } else {
                                    "application/vnd.apple.mpegurl"
                                }
                                .to_string(),
                            ),
                            total_bytes,
                            segment_count,
                            segment_count,
                        )?;
                    }
                    Ok(HlsDownloadExit::Paused {
                        received_bytes,
                        completed_units,
                        total_units,
                    }) => {
                        let conn = self.db.conn();
                        let _ = conn.execute(
                            "UPDATE downloads SET state = 'paused', received_bytes = ?1, completed_units = ?2, total_units = ?3, updated_at = ?4 WHERE id = ?5",
                            params![
                                received_bytes as i64,
                                completed_units as i64,
                                total_units as i64,
                                now_utc_iso(),
                                job_id,
                            ],
                        );
                        drop(conn);
                        if let Ok(Some(j)) = self.get_job(job_id) {
                            self.emit_job_state(&j, 0);
                        }
                    }
                    Ok(HlsDownloadExit::Cancelled) => {
                        self.update_state(job_id, DownloadState::Cancelled, None, None)?;
                        if let Ok(Some(j)) = self.get_job(job_id) {
                            self.emit_job_state(&j, 0);
                        }
                    }
                    Err(err) => {
                        if *ctrl_rx.borrow() != ControlSignal::Cancel {
                            self.fail_job(job_id, &err);
                        }
                    }
                }
            }
            DownloadJobKind::MangaChapter => {
                match self
                    .download_manga_chapter(&job, &source_url, &dest, ctrl_rx)
                    .await
                {
                    Ok(Some((total_bytes, page_count))) => {
                        self.commit_completed_offline_source(
                            &job,
                            &dest,
                            SourceKind::LocalMangaDir,
                            None,
                            total_bytes,
                            page_count,
                            page_count,
                        )?;
                    }
                    Ok(None) => {
                        if let Ok(Some(j)) = self.get_job(job_id) {
                            self.emit_job_state(&j, 0);
                        }
                    }
                    Err(err) => {
                        if *ctrl_rx.borrow() != ControlSignal::Cancel {
                            self.fail_job(job_id, &err);
                        }
                    }
                }
            }
        }

        Ok(())
    }

    async fn download_manga_chapter(
        &self,
        job: &DownloadJob,
        manifest_url: &str,
        dest_dir: &Path,
        ctrl_rx: &mut watch::Receiver<ControlSignal>,
    ) -> CoreResult<Option<(u64, u32)>> {
        tokio::fs::create_dir_all(dest_dir).await?;
        let (base_url, manifest_bytes) = match await_manga_with_control(
            async {
                let (u, resp) =
                    safe_get_with_redirects(&self.http, manifest_url, self.url_policy, &[]).await?;
                if !resp.status().is_success() {
                    return Err(CoreError::SourceUnavailable(format!(
                        "Chapter manifest returned HTTP {}",
                        resp.status().as_u16()
                    )));
                }
                let bytes =
                    read_bounded_bytes(resp, MAX_CHAPTER_MANIFEST_BYTES, "Chapter manifest")
                        .await?;
                Ok((u, bytes))
            },
            ctrl_rx,
        )
        .await?
        {
            ControlStep::Value(v) => v,
            ControlStep::Paused => {
                self.update_state(&job.id, DownloadState::Paused, None, None)?;
                return Ok(None);
            }
            ControlStep::Cancelled => {
                let _ = tokio::fs::remove_dir_all(dest_dir).await;
                self.update_state(&job.id, DownloadState::Cancelled, None, None)?;
                return Ok(None);
            }
        };
        let manifest_val: serde_json::Value =
            serde_json::from_slice(&manifest_bytes).map_err(|_| {
                CoreError::UnsupportedFormat("Invalid chapter JSON manifest".to_string())
            })?;

        let raw_pages = manifest_val
            .get("pages")
            .and_then(|p| p.as_array())
            .ok_or_else(|| {
                CoreError::UnsupportedFormat(
                    "Missing `pages` array in chapter manifest".to_string(),
                )
            })?;

        if raw_pages.is_empty() || raw_pages.len() > MAX_CHAPTER_IMAGES {
            return Err(CoreError::InvalidInput(
                "Chapter page count is empty or exceeds safety limit".to_string(),
            ));
        }

        let total_units = raw_pages.len() as u32;
        let mut completed_units = 0u32;
        let mut total_bytes = 0u64;

        for (idx, entry) in raw_pages.iter().enumerate() {
            let sig = *ctrl_rx.borrow();
            match sig {
                ControlSignal::Pause => {
                    self.update_state(&job.id, DownloadState::Paused, None, None)?;
                    return Ok(None);
                }
                ControlSignal::Cancel => {
                    let _ = tokio::fs::remove_dir_all(dest_dir).await;
                    self.update_state(&job.id, DownloadState::Cancelled, None, None)?;
                    return Ok(None);
                }
                ControlSignal::Run => {}
            }

            // Reuse already-downloaded valid page files cleanly on resume
            let existing_page_len = ["png", "jpg", "webp", "gif", "avif"]
                .iter()
                .find_map(|ext| {
                    let candidate = dest_dir.join(format!("page_{:04}.{}", idx + 1, ext));
                    std::fs::metadata(candidate)
                        .ok()
                        .filter(|m| m.is_file() && m.len() > 0)
                        .map(|m| m.len())
                });
            if let Some(existing_len) = existing_page_len {
                total_bytes += existing_len;
                completed_units += 1;
                {
                    let conn = self.db.conn();
                    let _ = conn.execute(
                        "UPDATE downloads SET received_bytes = ?1, completed_units = ?2, total_units = ?3, updated_at = ?4 WHERE id = ?5",
                        params![
                            total_bytes as i64,
                            completed_units as i64,
                            total_units as i64,
                            now_utc_iso(),
                            job.id,
                        ],
                    );
                }
                let _ = self.progress_tx.send(DownloadProgressEvent {
                    job_id: job.id.clone(),
                    state: DownloadState::Downloading,
                    received_bytes: total_bytes,
                    total_bytes: None,
                    completed_units,
                    total_units: Some(total_units),
                    speed_bytes_per_sec: 0,
                    error_message: None,
                });
                continue;
            }

            let page_str = entry
                .as_str()
                .or_else(|| entry.get("url").and_then(|u| u.as_str()))
                .ok_or_else(|| {
                    CoreError::UnsupportedFormat("Invalid page URL entry".to_string())
                })?;
            let page_url = base_url
                .join(page_str)
                .map_err(|_| CoreError::InvalidInput("Invalid chapter page URL".to_string()))?;

            let bytes = match await_manga_with_control(
                async {
                    let (_, page_resp) = safe_get_streaming_with_redirects(
                        &self.http,
                        page_url.as_str(),
                        self.url_policy,
                        &[],
                    )
                    .await?;
                    if !page_resp.status().is_success() {
                        return Err(CoreError::SourceUnavailable(format!(
                            "Manga page {} failed with HTTP {}",
                            idx + 1,
                            page_resp.status().as_u16()
                        )));
                    }
                    read_bounded_bytes(
                        page_resp,
                        MAX_CHAPTER_IMAGE_BYTES,
                        &format!("Manga page {}", idx + 1),
                    )
                    .await
                },
                ctrl_rx,
            )
            .await?
            {
                ControlStep::Value(b) => b,
                ControlStep::Paused => {
                    self.update_state(&job.id, DownloadState::Paused, None, None)?;
                    return Ok(None);
                }
                ControlStep::Cancelled => {
                    let _ = tokio::fs::remove_dir_all(dest_dir).await;
                    self.update_state(&job.id, DownloadState::Cancelled, None, None)?;
                    return Ok(None);
                }
            };
            if bytes.is_empty() {
                return Err(CoreError::InvalidInput(format!(
                    "Manga page {} is empty",
                    idx + 1
                )));
            }

            let ext = detect_image_magic(&bytes).ok_or_else(|| {
                CoreError::UnsupportedFormat(format!(
                    "Manga page {} is corrupted or not a supported image format",
                    idx + 1
                ))
            })?;

            let page_final = dest_dir.join(format!("page_{:04}.{}", idx + 1, ext));
            let page_part = dest_dir.join(format!("page_{:04}.{}.part", idx + 1, ext));
            tokio::fs::write(&page_part, &bytes).await?;
            tokio::fs::rename(&page_part, &page_final).await?;

            total_bytes += bytes.len() as u64;
            completed_units += 1;

            {
                let conn = self.db.conn();
                let _ = conn.execute(
                    "UPDATE downloads SET received_bytes = ?1, completed_units = ?2, total_units = ?3, updated_at = ?4 WHERE id = ?5",
                    params![
                        total_bytes as i64,
                        completed_units as i64,
                        total_units as i64,
                        now_utc_iso(),
                        job.id,
                    ],
                );
            }
            let _ = self.progress_tx.send(DownloadProgressEvent {
                job_id: job.id.clone(),
                state: DownloadState::Downloading,
                received_bytes: total_bytes,
                total_bytes: None,
                completed_units,
                total_units: Some(total_units),
                speed_bytes_per_sec: 0,
                error_message: None,
            });
        }

        Ok(Some((total_bytes, total_units)))
    }

    #[allow(clippy::too_many_arguments)]
    fn commit_completed_offline_source(
        &self,
        job: &DownloadJob,
        final_path: &Path,
        source_kind: SourceKind,
        mime_type: Option<String>,
        total_bytes: u64,
        completed_units: u32,
        total_units: u32,
    ) -> CoreResult<()> {
        let now = now_utc_iso();
        let locator = final_path.to_string_lossy().to_string();
        let source_id = Uuid::new_v4().to_string();
        let label = format!("Offline Copy — {}", job.title);

        let committed = {
            let mut conn = self.db.conn();
            let tx = conn.transaction()?;
            // Guard against race where the user cancelled or deleted this job right before completion.
            let state_str: Option<String> = tx
                .query_row(
                    "SELECT state FROM downloads WHERE id = ?1",
                    params![job.id],
                    |r| r.get(0),
                )
                .optional()?;
            let current_state = state_str.as_deref().and_then(DownloadState::parse);
            if !matches!(
                current_state,
                Some(DownloadState::Downloading | DownloadState::Verifying)
            ) {
                false
            } else {
                tx.execute(
                    r#"
                    INSERT INTO sources (
                        id, media_item_id, episode_id, chapter_id, source_kind, provider_id,
                        locator, mime_type, subtitle_locator, allow_play, allow_download,
                        is_managed, file_missing, label, created_at, updated_at
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, NULL, 1, 0, 1, 0, ?9, ?10, ?11)
                    "#,
                    params![
                        source_id,
                        job.media_item_id,
                        job.episode_id,
                        job.chapter_id,
                        source_kind.as_str(),
                        "ruvie_managed_download",
                        locator,
                        mime_type,
                        label,
                        now,
                        now,
                    ],
                )?;
                tx.execute(
                    "UPDATE media_items SET updated_at = ?1 WHERE id = ?2",
                    params![now, job.media_item_id],
                )?;
                tx.execute(
                    "UPDATE downloads SET state = 'completed', received_bytes = ?1, total_bytes = ?2, completed_units = ?3, total_units = ?4, error_code = NULL, error_message = NULL, updated_at = ?5 WHERE id = ?6",
                    params![
                        total_bytes as i64,
                        total_bytes as i64,
                        completed_units as i64,
                        total_units as i64,
                        now,
                        job.id,
                    ],
                )?;
                tx.commit()?;
                true
            }
        };

        if !committed {
            let _ = self.cleanup_managed_files_for_job(job);
            return Ok(());
        }

        if let Ok(Some(completed)) = self.get_job(&job.id) {
            self.emit_job_state(&completed, 0);
        }
        Ok(())
    }

    fn update_state(
        &self,
        job_id: &str,
        state: DownloadState,
        error_code: Option<&str>,
        error_message: Option<&str>,
    ) -> CoreResult<()> {
        let conn = self.db.conn();
        conn.execute(
            "UPDATE downloads SET state = ?1, error_code = ?2, error_message = ?3, updated_at = ?4 WHERE id = ?5",
            params![state.as_str(), error_code, error_message, now_utc_iso(), job_id],
        )?;
        Ok(())
    }

    fn fail_job(&self, job_id: &str, err: &CoreError) {
        let api_err = err.to_api_error();
        let code_str = format!("{:?}", api_err.code);
        let updated = {
            let conn = self.db.conn();
            conn.execute(
                "UPDATE downloads SET state = 'failed', error_code = ?1, error_message = ?2, updated_at = ?3
                 WHERE id = ?4 AND state IN ('queued', 'downloading', 'verifying')",
                params![code_str, api_err.message, now_utc_iso(), job_id],
            )
            .unwrap_or(0)
        };
        if updated > 0 {
            if let Ok(Some(job)) = self.get_job(job_id) {
                self.emit_job_state(&job, 0);
            }
        }
    }

    fn emit_job_state(&self, job: &DownloadJob, speed_bytes_per_sec: u64) {
        let _ = self.progress_tx.send(DownloadProgressEvent {
            job_id: job.id.clone(),
            state: job.state,
            received_bytes: job.received_bytes,
            total_bytes: job.total_bytes,
            completed_units: job.completed_units,
            total_units: job.total_units,
            speed_bytes_per_sec,
            error_message: job.error_message.clone(),
        });
    }
}

pub fn detect_image_magic(bytes: &[u8]) -> Option<&'static str> {
    if bytes.len() >= 8 && &bytes[0..8] == b"\x89PNG\r\n\x1a\n" {
        return Some("png");
    }
    if bytes.len() >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        return Some("jpg");
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("webp");
    }
    if bytes.len() >= 6 && (&bytes[0..6] == b"GIF87a" || &bytes[0..6] == b"GIF89a") {
        return Some("gif");
    }
    if bytes.len() >= 12
        && &bytes[4..8] == b"ftyp"
        && (&bytes[8..12] == b"avif" || &bytes[8..12] == b"avis")
    {
        return Some("avif");
    }
    None
}

fn row_to_download_job(r: &rusqlite::Row<'_>) -> rusqlite::Result<DownloadJob> {
    let kind_str: String = r.get(6)?;
    let state_str: String = r.get(7)?;
    let received: i64 = r.get(8)?;
    let total: Option<i64> = r.get(9)?;
    let comp_units: i64 = r.get(10)?;
    let tot_units: Option<i64> = r.get(11)?;
    let range_flag: i64 = r.get(12)?;

    Ok(DownloadJob {
        id: r.get(0)?,
        media_item_id: r.get(1)?,
        episode_id: r.get(2)?,
        chapter_id: r.get(3)?,
        source_id: r.get(4)?,
        title: r.get(5)?,
        poster_url: r.get("poster_url")?,
        job_kind: DownloadJobKind::parse(&kind_str).unwrap_or(DownloadJobKind::DirectVideo),
        state: DownloadState::parse(&state_str).unwrap_or(DownloadState::Failed),
        received_bytes: received.max(0) as u64,
        total_bytes: total.map(|v| v.max(0) as u64),
        completed_units: comp_units.max(0) as u32,
        total_units: tot_units.map(|v| v.max(0) as u32),
        supports_range: range_flag != 0,
        managed_rel_path: r.get(13)?,
        error_code: r.get(14)?,
        error_message: r.get(15)?,
        created_at: r.get(16)?,
        updated_at: r.get(17)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::credentials::build_credential_safe_http_client;
    use crate::db::catalog::NewMediaItem;
    use crate::domain::{MediaKind, MediaOrigin, MediaSource};
    use crate::error::ErrorCode;
    use sha2::{Digest, Sha256};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    async fn wait_for_terminal(mgr: &DownloadManager, job_id: &str) -> DownloadJob {
        for _ in 0..100 {
            let job = mgr.get_job(job_id).unwrap().unwrap();
            if matches!(
                job.state,
                DownloadState::Completed | DownloadState::Failed | DownloadState::Cancelled
            ) {
                return job;
            }
            tokio::time::sleep(std::time::Duration::from_millis(25)).await;
        }
        mgr.get_job(job_id).unwrap().unwrap()
    }

    #[tokio::test]
    async fn player_download_preserves_context_and_keeps_signed_urls_out_of_sources() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut request = vec![0u8; 8192];
            let size = socket.read(&mut request).await.unwrap();
            let request = String::from_utf8_lossy(&request[..size]).to_lowercase();
            assert!(request.contains("referer: https://player.example/"));
            assert!(!request.contains("ref-secret"));
            assert!(request.contains("user-agent: test-player"));
            socket.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\nContent-Length: 4\r\nConnection: close\r\n\r\nTEST").await.unwrap();
        });
        let db = Arc::new(Database::open_in_memory().unwrap());
        let item = db
            .upsert_media_item(&NewMediaItem {
                kind: MediaKind::Movie,
                title: "Player Test".into(),
                original_title: None,
                overview: None,
                release_year: None,
                runtime_minutes: None,
                poster_url: Some("https://example.com/poster.jpg".into()),
                backdrop_url: None,
                genres: vec![],
                origin: MediaOrigin::Tmdb,
                external_ref: Some(("tmdb".into(), "movie".into(), "603".into())),
            })
            .unwrap();
        let descriptor = db.prepare_stream(&item.id, None, None).unwrap();
        let temp = tempfile::tempdir().unwrap();
        let manager = DownloadManager::new(
            db.clone(),
            temp.path().join("downloads"),
            1,
            UrlPolicy::loopback_for_tests(),
        );
        let context = PlayerRequestContext {
            referer: Some("https://player.example/embed?token=ref-secret".into()),
            user_agent: Some("Test-Player".into()),
        };
        let source_url = format!("http://{addr}/video.mp4?token=stream-secret");
        let job = manager
            .enqueue_player_stream(&descriptor, &source_url, false, false, context.clone())
            .await
            .unwrap();
        let same = manager
            .enqueue_player_stream(&descriptor, &source_url, false, false, context)
            .await
            .unwrap();
        assert_eq!(job.id, same.id);
        assert_eq!(job.poster_url, item.poster_url);
        assert_eq!(manager.list_jobs().unwrap()[0].poster_url, item.poster_url);
        let completed = wait_for_terminal(&manager, &job.id).await;
        assert_eq!(
            completed.state,
            DownloadState::Completed,
            "{:?}",
            completed.error_message
        );
        let sources = db.list_sources_for_media(&item.id).unwrap();
        assert_eq!(sources.len(), 1);
        assert!(sources[0].is_managed);
        assert!(!sources[0].locator.contains("stream-secret"));
        assert_eq!(std::fs::read(&sources[0].locator).unwrap(), b"TEST");
        server.await.unwrap();
    }

    #[test]
    fn player_context_rejects_header_injection_and_unknown_secrets() {
        assert!(PlayerRequestContext {
            referer: Some("file:///secret".into()),
            user_agent: None
        }
        .headers()
        .is_err());
        assert!(PlayerRequestContext {
            referer: None,
            user_agent: Some("bad\r\nCookie: secret".into())
        }
        .headers()
        .is_err());
        assert!(serde_json::from_str::<PlayerRequestContext>(r#"{"cookie":"secret"}"#).is_err());
    }

    #[tokio::test]
    async fn added_video_link_downloads_to_a_playable_managed_source() {
        use crate::providers::source::{AddAuthorizedSourceRequest, SourceService};
        let payload = vec![42u8; 32768];
        let expected = payload.clone();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            // Source validation probes the URL; the download worker then fetches it.
            for _ in 0..3 {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut request = vec![0u8; 4096];
                let _ = socket.read(&mut request).await.unwrap();
                let header = format!("HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\nConnection: close\r\nContent-Length: {}\r\n\r\n", payload.len());
                socket.write_all(header.as_bytes()).await.unwrap();
                let _ = socket.write_all(&payload).await;
            }
        });
        let tmp = tempfile::tempdir().unwrap();
        let db = Arc::new(Database::open_in_memory().unwrap());
        let policy = UrlPolicy::loopback_for_tests();
        let sources = SourceService::with_url_policy(db.clone(), policy);
        let added = sources
            .add_authorized_https_source(AddAuthorizedSourceRequest {
                media_item_id: None,
                title: Some("Test download".into()),
                kind: Some(MediaKind::Movie),
                genres: None,
                url: format!("http://{addr}/video.mp4"),
                source_kind: SourceKind::AuthorizedHttpsVideo,
                episode_id: None,
                chapter_id: None,
                label: None,
                allow_play: true,
                allow_download: true,
                rights_confirmed: true,
            })
            .await
            .unwrap();
        let manager = DownloadManager::new(db.clone(), tmp.path().join("downloads"), 1, policy);
        let job = manager.enqueue(&added.source.id).unwrap();
        let completed = wait_for_terminal(&manager, &job.id).await;
        assert_eq!(
            completed.state,
            DownloadState::Completed,
            "{:?}",
            completed.error_message
        );
        let details = db.get_media_details(&added.media_item.id).unwrap();
        let offline = details
            .sources
            .iter()
            .find(|s| s.is_managed && s.source_kind == SourceKind::LocalVideo)
            .unwrap();
        assert!(offline.allow_play);
        assert_eq!(std::fs::read(&offline.locator).unwrap(), expected);
        db.conn().execute_batch("CREATE TRIGGER reject_managed_source BEFORE INSERT ON sources WHEN NEW.is_managed = 1 BEGIN SELECT RAISE(ABORT, 'Simulated registration failure'); END;").unwrap();
        let failed_job = manager.enqueue(&added.source.id).unwrap();
        let failed = wait_for_terminal(&manager, &failed_job.id).await;
        assert_eq!(failed.state, DownloadState::Failed);
        assert!(failed.error_message.is_some());
        server.await.unwrap();
    }

    #[tokio::test]
    async fn direct_download_verifies_byte_hash_deduplicates_and_rejects_disallowed() {
        let payload: Vec<u8> = (0u8..=255u8).cycle().take(65_536).collect();
        let expected_hash = hex::encode(Sha256::digest(&payload));

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let payload_clone = payload.clone();
        let server = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            let mut buf = vec![0u8; 4096];
            let _ = sock.read(&mut buf).await.unwrap();
            let hdr = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\nAccept-Ranges: bytes\r\nETag: \"v1\"\r\nConnection: close\r\nContent-Length: {}\r\n\r\n",
                payload_clone.len()
            );
            sock.write_all(hdr.as_bytes()).await.unwrap();
            sock.write_all(&payload_clone).await.unwrap();
        });

        let tmp = tempfile::tempdir().unwrap();
        let db = Arc::new(Database::open_in_memory().unwrap());
        let item = db
            .upsert_media_item(&NewMediaItem {
                kind: MediaKind::Movie,
                title: "Download Test Film".to_string(),
                original_title: None,
                overview: None,
                release_year: None,
                runtime_minutes: None,
                poster_url: None,
                backdrop_url: None,
                genres: vec![],
                origin: MediaOrigin::AuthorizedUrl,
                external_ref: None,
            })
            .unwrap();

        let now = now_utc_iso();
        let denied_src = MediaSource {
            id: "src-denied".to_string(),
            media_item_id: item.id.clone(),
            episode_id: None,
            chapter_id: None,
            source_kind: SourceKind::AuthorizedHttpsVideo,
            provider_id: "authorized_https".to_string(),
            locator: format!("http://{}/video.mp4", addr),
            mime_type: Some("video/mp4".to_string()),
            subtitle_locator: None,
            allow_play: true,
            allow_download: false,
            is_managed: false,
            file_missing: false,
            label: Some("Stream Only".to_string()),
            created_at: now.clone(),
            updated_at: now.clone(),
        };
        db.insert_source(&denied_src).unwrap();

        let allowed_src = MediaSource {
            id: "src-allowed".to_string(),
            allow_download: true,
            label: Some("Downloadable".to_string()),
            ..denied_src
        };
        db.insert_source(&allowed_src).unwrap();

        let mgr = DownloadManager::new(
            db.clone(),
            tmp.path().join("downloads"),
            2,
            UrlPolicy::loopback_for_tests(),
        );

        // Must reject download when allow_download == false
        let err = mgr.enqueue("src-denied").unwrap_err();
        assert_eq!(err.code(), ErrorCode::DownloadNotAllowed);

        let job = mgr.enqueue("src-allowed").unwrap();
        let dup = mgr.enqueue("src-allowed").unwrap();
        assert_eq!(
            job.id, dup.id,
            "duplicate active enqueue must reuse active job"
        );

        let done = wait_for_terminal(&mgr, &job.id).await;
        assert_eq!(done.state, DownloadState::Completed);
        assert_eq!(done.received_bytes, 65_536);

        let disk_path = tmp
            .path()
            .join("downloads")
            .join(done.managed_rel_path.as_ref().unwrap());
        let saved_bytes = std::fs::read(&disk_path).unwrap();
        assert_eq!(hex::encode(Sha256::digest(&saved_bytes)), expected_hash);

        // Offline managed source was automatically registered
        let sources = db.list_sources_for_media(&item.id).unwrap();
        assert!(sources
            .iter()
            .any(|s| s.is_managed && s.source_kind == SourceKind::LocalVideo));

        // Safe delete removes managed file
        assert!(mgr.delete(&job.id).unwrap());
        assert!(!disk_path.exists());

        server.await.unwrap();
    }

    #[tokio::test]
    async fn direct_download_restarts_when_partial_response_cannot_prove_completion() {
        for range in ["bytes 3-5/*", "bytes 3-4/6", "bytes 3-2/6", "bytes 3-5/bad"] {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let addr = listener.local_addr().unwrap();
            let server = tokio::spawn(async move {
                let mut buf = [0; 4096];
                let (mut first, _) = listener.accept().await.unwrap();
                let _ = first.read(&mut buf).await.unwrap();
                let response = format!("HTTP/1.1 206 Partial Content\r\nContent-Range: {range}\r\nContent-Length: 3\r\nConnection: close\r\n\r\nbad");
                first.write_all(response.as_bytes()).await.unwrap();
                drop(first);

                let (mut retry, _) = listener.accept().await.unwrap();
                let n = retry.read(&mut buf).await.unwrap();
                let headers = String::from_utf8_lossy(&buf[..n]).to_ascii_lowercase();
                assert!(!headers.contains("range:"));
                retry
                    .write_all(
                        b"HTTP/1.1 200 OK\r\nContent-Length: 6\r\nConnection: close\r\n\r\nabcdef",
                    )
                    .await
                    .unwrap();
            });
            let tmp = tempfile::tempdir().unwrap();
            let dest = tmp.path().join("video.mp4");
            std::fs::write(tmp.path().join("video.mp4.part"), b"abc").unwrap();
            let (_tx, mut rx) = watch::channel(ControlSignal::Run);
            download_direct_streaming(
                &build_credential_safe_http_client(),
                &format!("http://{addr}/video.mp4"),
                &dest,
                None,
                None,
                UrlPolicy::loopback_for_tests(),
                &mut rx,
                |_| {},
            )
            .await
            .unwrap();
            assert_eq!(std::fs::read(dest).unwrap(), b"abcdef", "{range}");
            server.await.unwrap();
        }
    }

    #[tokio::test]
    async fn empty_direct_download_never_replaces_an_existing_file() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            let mut buf = [0; 4096];
            let _ = sock.read(&mut buf).await.unwrap();
            sock.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                .await
                .unwrap();
        });
        let tmp = tempfile::tempdir().unwrap();
        let dest = tmp.path().join("video.mp4");
        std::fs::write(&dest, b"original").unwrap();
        let (_tx, mut rx) = watch::channel(ControlSignal::Run);
        let result = download_direct_streaming(
            &build_credential_safe_http_client(),
            &format!("http://{addr}/video.mp4"),
            &dest,
            None,
            None,
            UrlPolicy::loopback_for_tests(),
            &mut rx,
            |_| {},
        )
        .await;
        server.await.unwrap();
        assert!(result.is_err());
        assert_eq!(std::fs::read(dest).unwrap(), b"original");
    }

    #[tokio::test]
    async fn direct_download_supports_range_206_resume_and_changed_etag_200_fallback() {
        let full_payload: Vec<u8> = (0u8..=255u8).cycle().take(1024).collect();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let p_clone = full_payload.clone();
        let server = tokio::spawn(async move {
            // Request 1: Range 512- with matching ETag "v1" -> 206 Partial Content
            let (mut s1, _) = listener.accept().await.unwrap();
            let mut b1 = vec![0u8; 4096];
            let n1 = s1.read(&mut b1).await.unwrap();
            let req1 = String::from_utf8_lossy(&b1[..n1]);
            assert!(req1.contains("range: bytes=512-") || req1.contains("Range: bytes=512-"));
            let hdr1 = "HTTP/1.1 206 Partial Content\r\nContent-Type: video/mp4\r\nETag: \"v1\"\r\nContent-Range: bytes 512-1023/1024\r\nConnection: close\r\nContent-Length: 512\r\n\r\n";
            s1.write_all(hdr1.as_bytes()).await.unwrap();
            s1.write_all(&p_clone[512..]).await.unwrap();
            drop(s1);

            // Request 2: Changed ETag "v2" -> server responds 200 OK full file fallback
            let (mut s2, _) = listener.accept().await.unwrap();
            let mut b2 = vec![0u8; 4096];
            let _ = s2.read(&mut b2).await.unwrap();
            let hdr2 = "HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\nETag: \"v2\"\r\nConnection: close\r\nContent-Length: 1024\r\n\r\n";
            s2.write_all(hdr2.as_bytes()).await.unwrap();
            s2.write_all(&p_clone).await.unwrap();
        });

        let tmp = tempfile::tempdir().unwrap();
        let client = build_credential_safe_http_client();
        let (_tx, mut rx) = watch::channel(ControlSignal::Run);

        // Case 1: Pre-seed first 512 bytes in .part -> resumes via 206
        let dest1 = tmp.path().join("resumed.mp4");
        std::fs::write(
            format!("{}.part", dest1.to_string_lossy()),
            &full_payload[..512],
        )
        .unwrap();
        let out1 = download_direct_streaming(
            &client,
            &format!("http://{}/video.mp4", addr),
            &dest1,
            Some("\"v1\""),
            None,
            UrlPolicy::loopback_for_tests(),
            &mut rx,
            |_| {},
        )
        .await
        .unwrap();
        match out1 {
            DirectTransferExit::Completed(o) => {
                assert_eq!(o.total_bytes, 1024);
                assert_eq!(std::fs::read(&dest1).unwrap(), full_payload);
            }
            _ => panic!("expected completed"),
        }

        // Case 2: Pre-seed stale .part with old ETag "v1" -> server sends 200 "v2" -> cleanly replaces
        let dest2 = tmp.path().join("restarted.mp4");
        std::fs::write(
            format!("{}.part", dest2.to_string_lossy()),
            b"STALE_OLD_DATA",
        )
        .unwrap();
        let out2 = download_direct_streaming(
            &client,
            &format!("http://{}/video.mp4", addr),
            &dest2,
            Some("\"v1\""),
            None,
            UrlPolicy::loopback_for_tests(),
            &mut rx,
            |_| {},
        )
        .await
        .unwrap();
        match out2 {
            DirectTransferExit::Completed(o) => {
                assert_eq!(o.total_bytes, 1024);
                assert_eq!(std::fs::read(&dest2).unwrap(), full_payload);
            }
            _ => panic!("expected completed"),
        }

        server.await.unwrap();
    }

    #[tokio::test]
    async fn hls_vod_download_rewrites_local_manifest_and_rejects_missing_segment() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            // Serve 1) manifest, 2) seg_0.ts, 3) seg_1.ts, then 4) manifest, 5) seg_0.ts 404
            for req_idx in 0..5 {
                let (mut sock, _) = listener.accept().await.unwrap();
                let mut buf = vec![0u8; 4096];
                let n = sock.read(&mut buf).await.unwrap();
                let req = String::from_utf8_lossy(&buf[..n]);
                if req.contains("index.m3u8") {
                    let body = "#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXTINF:2.0,\nseg_0.ts\n#EXTINF:2.0,\nseg_1.ts\n#EXT-X-ENDLIST\n";
                    let r = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/vnd.apple.mpegurl\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",
                        body.len(),
                        body
                    );
                    sock.write_all(r.as_bytes()).await.unwrap();
                } else if req_idx == 4 {
                    sock.write_all(
                        b"HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
                    )
                    .await
                    .unwrap();
                } else {
                    let seg = b"SYNTHETIC_MPEGTS_SEGMENT_BYTES";
                    let r = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: video/mp2t\r\nConnection: close\r\nContent-Length: {}\r\n\r\n",
                        seg.len()
                    );
                    sock.write_all(r.as_bytes()).await.unwrap();
                    sock.write_all(seg).await.unwrap();
                }
            }
        });

        let tmp = tempfile::tempdir().unwrap();
        let client = build_credential_safe_http_client();
        let (_tx, mut rx) = watch::channel(ControlSignal::Run);

        let ok_dir = tmp.path().join("hls_ok");
        let res = download_clear_hls_vod(
            &client,
            &format!("http://{}/index.m3u8", addr),
            &ok_dir,
            UrlPolicy::loopback_for_tests(),
            &mut rx,
            |_| {},
        )
        .await
        .unwrap();
        match res {
            HlsDownloadExit::Completed {
                manifest_path,
                segment_count,
                ..
            } => {
                assert_eq!(segment_count, 2);
                let text = std::fs::read_to_string(&manifest_path).unwrap();
                assert!(text.contains("seg_0000.ts"));
                assert!(text.contains("seg_0001.ts"));
                assert!(
                    !text.contains("http://"),
                    "local manifest must not contain remote URLs"
                );
            }
            _ => panic!("expected HLS completion"),
        }

        // Missing segment must NOT mark complete or create index.m3u8
        let fail_dir = tmp.path().join("hls_fail");
        let err = download_clear_hls_vod(
            &client,
            &format!("http://{}/index.m3u8", addr),
            &fail_dir,
            UrlPolicy::loopback_for_tests(),
            &mut rx,
            |_| {},
        )
        .await;
        assert!(err.is_err());
        assert!(!fail_dir.join("index.m3u8").exists());

        server.await.unwrap();
    }

    #[tokio::test]
    async fn hls_download_delete_removes_both_disk_files_and_managed_sqlite_source() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            for _ in 0..2 {
                let (mut sock, _) = listener.accept().await.unwrap();
                let mut buf = vec![0u8; 4096];
                let n = sock.read(&mut buf).await.unwrap();
                let req = String::from_utf8_lossy(&buf[..n]);
                if req.contains("index.m3u8") {
                    let body = "#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXTINF:2.0,\nseg_0.ts\n#EXT-X-ENDLIST\n";
                    let r = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/vnd.apple.mpegurl\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",
                        body.len(),
                        body
                    );
                    sock.write_all(r.as_bytes()).await.unwrap();
                } else {
                    let seg = b"SYNTHETIC_HLS_SEG";
                    let r = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: video/mp2t\r\nConnection: close\r\nContent-Length: {}\r\n\r\n",
                        seg.len()
                    );
                    sock.write_all(r.as_bytes()).await.unwrap();
                    sock.write_all(seg).await.unwrap();
                }
            }
        });

        let tmp = tempfile::tempdir().unwrap();
        let db = Arc::new(Database::open_in_memory().unwrap());
        let item = db
            .upsert_media_item(&NewMediaItem {
                kind: MediaKind::Movie,
                title: "HLS Delete Cleanup Film".to_string(),
                original_title: None,
                overview: None,
                release_year: None,
                runtime_minutes: None,
                poster_url: None,
                backdrop_url: None,
                genres: vec![],
                origin: MediaOrigin::AuthorizedUrl,
                external_ref: None,
            })
            .unwrap();

        let now = now_utc_iso();
        db.insert_source(&MediaSource {
            id: "src-hls".to_string(),
            media_item_id: item.id.clone(),
            episode_id: None,
            chapter_id: None,
            source_kind: SourceKind::AuthorizedHttpsHls,
            provider_id: "authorized_https".to_string(),
            locator: format!("http://{}/index.m3u8", addr),
            mime_type: Some("application/vnd.apple.mpegurl".to_string()),
            subtitle_locator: None,
            allow_play: true,
            allow_download: true,
            is_managed: false,
            file_missing: false,
            label: Some("HLS Stream".to_string()),
            created_at: now.clone(),
            updated_at: now,
        })
        .unwrap();

        let mgr = DownloadManager::new(
            db.clone(),
            tmp.path().join("downloads"),
            1,
            UrlPolicy::loopback_for_tests(),
        );
        mgr.set_max_concurrent(3);

        let job = mgr.enqueue("src-hls").unwrap();
        let done = wait_for_terminal(&mgr, &job.id).await;
        assert_eq!(done.state, DownloadState::Completed);

        let sources_before = db.list_sources_for_media(&item.id).unwrap();
        assert!(sources_before
            .iter()
            .any(|s| s.is_managed && s.source_kind == SourceKind::LocalHls));

        // Worker cleanup should remove the job from `controls` once finished
        for _ in 0..20 {
            if mgr.controls.lock().unwrap().is_empty() {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
        assert!(
            mgr.controls.lock().unwrap().is_empty(),
            "controls map must not leak entries after job finishes"
        );

        // Delete download -> MUST remove BOTH the disk folder AND the managed LocalHls row
        assert!(mgr.delete(&job.id).unwrap());
        let sources_after = db.list_sources_for_media(&item.id).unwrap();
        assert!(
            !sources_after.iter().any(|s| s.is_managed),
            "deleting completed HLS download must also delete its managed SQLite source"
        );
        assert!(!tmp
            .path()
            .join("downloads")
            .join("videos")
            .join(&job.id)
            .exists());

        // Also verify AVIF image magic detection
        assert_eq!(
            detect_image_magic(b"\x00\x00\x00\x1cftypavif\x00\x00\x00\x00"),
            Some("avif")
        );

        server.await.unwrap();
    }
}
