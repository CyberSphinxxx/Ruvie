use std::path::{Path, PathBuf};
use std::time::Instant;

use futures_util::StreamExt;
use reqwest::header::{HeaderName, HeaderValue, ETAG, IF_RANGE, LAST_MODIFIED, RANGE};
use sha2::{Digest, Sha256};
use tokio::fs::OpenOptions;
use tokio::io::AsyncWriteExt;
use tokio::sync::watch;

use crate::error::{CoreError, CoreResult};
use crate::providers::url_guard::{safe_get_streaming_with_redirects, UrlPolicy};

const MAX_DIRECT_MEDIA_BYTES: u64 = 16 * 1024 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ControlSignal {
    Run,
    Pause,
    Cancel,
}

#[derive(Debug, Clone)]
pub struct DirectTransferOutcome {
    pub final_path: PathBuf,
    pub total_bytes: u64,
    pub sha256_hex: String,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    pub supports_range: bool,
}

#[derive(Debug, Clone)]
pub struct TransferProgressUpdate {
    pub received_bytes: u64,
    pub total_bytes: Option<u64>,
    pub speed_bytes_per_sec: u64,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    pub supports_range: bool,
}

pub enum DirectTransferExit {
    Completed(DirectTransferOutcome),
    Paused {
        received_bytes: u64,
        total_bytes: Option<u64>,
        etag: Option<String>,
        last_modified: Option<String>,
        supports_range: bool,
    },
    Cancelled,
}

/// Streams a direct HTTP(S) media file to `<dest_path>.part` with HTTP Range + ETag/Last-Modified
/// resume, 200 fallback when resume is unsupported or validator changed, and atomic rename commit.
#[allow(clippy::too_many_arguments)]
pub async fn download_direct_streaming<F>(
    client: &reqwest::Client,
    url: &str,
    dest_path: &Path,
    prior_etag: Option<&str>,
    prior_last_modified: Option<&str>,
    policy: UrlPolicy,
    control_rx: &mut watch::Receiver<ControlSignal>,
    on_progress: F,
) -> CoreResult<DirectTransferExit>
where
    F: FnMut(TransferProgressUpdate),
{
    download_direct_streaming_with_headers(
        client,
        url,
        dest_path,
        prior_etag,
        prior_last_modified,
        policy,
        control_rx,
        on_progress,
        &[],
    )
    .await
}

#[allow(clippy::too_many_arguments)]
pub async fn download_direct_streaming_with_headers<F>(
    client: &reqwest::Client,
    url: &str,
    dest_path: &Path,
    prior_etag: Option<&str>,
    prior_last_modified: Option<&str>,
    policy: UrlPolicy,
    control_rx: &mut watch::Receiver<ControlSignal>,
    on_progress: F,
    request_headers: &[(HeaderName, HeaderValue)],
) -> CoreResult<DirectTransferExit>
where
    F: FnMut(TransferProgressUpdate),
{
    download_direct_streaming_inner(
        client,
        url,
        dest_path,
        prior_etag,
        prior_last_modified,
        policy,
        control_rx,
        on_progress,
        true,
        request_headers,
    )
    .await
}

#[allow(clippy::too_many_arguments)]
async fn download_direct_streaming_inner<F>(
    client: &reqwest::Client,
    url: &str,
    dest_path: &Path,
    prior_etag: Option<&str>,
    prior_last_modified: Option<&str>,
    policy: UrlPolicy,
    control_rx: &mut watch::Receiver<ControlSignal>,
    mut on_progress: F,
    allow_restart: bool,
    request_headers: &[(HeaderName, HeaderValue)],
) -> CoreResult<DirectTransferExit>
where
    F: FnMut(TransferProgressUpdate),
{
    if let Some(parent) = dest_path.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }

    let part_path = PathBuf::from(format!("{}.part", dest_path.to_string_lossy()));
    let existing_len = match tokio::fs::metadata(&part_path).await {
        Ok(m) => m.len(),
        Err(_) => 0,
    };

    let initial_sig = *control_rx.borrow();
    match initial_sig {
        ControlSignal::Pause => {
            return Ok(DirectTransferExit::Paused {
                received_bytes: existing_len,
                total_bytes: None,
                etag: prior_etag.map(String::from),
                last_modified: prior_last_modified.map(String::from),
                supports_range: false,
            });
        }
        ControlSignal::Cancel => {
            let _ = tokio::fs::remove_file(&part_path).await;
            return Ok(DirectTransferExit::Cancelled);
        }
        ControlSignal::Run => {}
    }

    let mut headers = request_headers.to_vec();
    // A clean retry must not send another Range request. Keep the partial file
    // intact until the server actually responds with a usable full download.
    let attempting_resume = allow_restart && existing_len > 0;
    if attempting_resume {
        if let Ok(val) = HeaderValue::from_str(&format!("bytes={}-", existing_len)) {
            headers.push((RANGE, val));
        }
        if let Some(validator) = prior_etag.or(prior_last_modified) {
            if let Ok(val) = HeaderValue::from_str(validator) {
                headers.push((IF_RANGE, val));
            }
        }
    }

    let (_final_url, resp) = {
        let req_fut = safe_get_streaming_with_redirects(client, url, policy, &headers);
        tokio::pin!(req_fut);
        loop {
            let sig = *control_rx.borrow();
            match sig {
                ControlSignal::Pause => {
                    return Ok(DirectTransferExit::Paused {
                        received_bytes: existing_len,
                        total_bytes: None,
                        etag: prior_etag.map(String::from),
                        last_modified: prior_last_modified.map(String::from),
                        supports_range: false,
                    });
                }
                ControlSignal::Cancel => {
                    let _ = tokio::fs::remove_file(&part_path).await;
                    return Ok(DirectTransferExit::Cancelled);
                }
                ControlSignal::Run => {}
            }
            tokio::select! {
                biased;
                changed = control_rx.changed() => {
                    if changed.is_err() {
                        return Ok(DirectTransferExit::Paused {
                            received_bytes: existing_len,
                            total_bytes: None,
                            etag: prior_etag.map(String::from),
                            last_modified: prior_last_modified.map(String::from),
                            supports_range: false,
                        });
                    }
                }
                res = &mut req_fut => break res?,
            }
        }
    };
    let status = resp.status().as_u16();

    let resp_etag = resp
        .headers()
        .get(ETAG)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());
    let resp_last_mod = resp
        .headers()
        .get(LAST_MODIFIED)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());
    let accept_ranges_bytes = resp
        .headers()
        .get(reqwest::header::ACCEPT_RANGES)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.to_ascii_lowercase().contains("bytes"));
    let validator_changed = (prior_etag.is_some()
        && resp_etag.as_deref().is_some()
        && prior_etag != resp_etag.as_deref())
        || (prior_etag.is_none()
            && prior_last_modified.is_some()
            && resp_last_mod.as_deref().is_some()
            && prior_last_modified != resp_last_mod.as_deref());

    // Determine whether we append (206 valid resume) or restart from 0 (200 fallback / changed validator)
    let (mut received_bytes, expected_total, append_mode, supports_range) = match status {
        206 => {
            if !attempting_resume {
                return Err(CoreError::SourceUnavailable(
                    "Server returned unexpected 206 Partial Content for full download".to_string(),
                ));
            }
            let content_range = resp
                .headers()
                .get(reqwest::header::CONTENT_RANGE)
                .and_then(|v| v.to_str().ok());
            let range = content_range.and_then(parse_content_range);
            let Some((_, _, total)) = range.filter(|&(start, end, total)| {
                !validator_changed
                    && start == existing_len
                    && match resp.content_length() {
                        Some(len) => len == end - start + 1,
                        None => end + 1 == total,
                    }
            }) else {
                drop(resp);
                return restart_from_zero(
                    client,
                    url,
                    dest_path,
                    policy,
                    control_rx,
                    on_progress,
                    request_headers,
                )
                .await;
            };
            if total > MAX_DIRECT_MEDIA_BYTES {
                return Err(CoreError::InvalidInput(
                    "Remote media exceeds maximum supported size limit".to_string(),
                ));
            }
            (existing_len, Some(total), true, true)
        }
        200 => {
            let total = resp.content_length();
            if total == Some(0) {
                return Err(empty_download());
            }
            if let Some(tot) = total {
                if tot > MAX_DIRECT_MEDIA_BYTES {
                    return Err(CoreError::InvalidInput(
                        "Remote media exceeds maximum supported size limit".to_string(),
                    ));
                }
            }
            (0u64, total, false, accept_ranges_bytes)
        }
        416 if attempting_resume => {
            // Check if server reports total == existing_len (already fully downloaded) and validator still matches
            let cr_total = resp
                .headers()
                .get(reqwest::header::CONTENT_RANGE)
                .and_then(|v| v.to_str().ok())
                .and_then(parse_unsatisfiable_total);
            if !validator_changed
                && cr_total == Some(existing_len)
                && existing_len <= MAX_DIRECT_MEDIA_BYTES
            {
                let hash = hash_file(&part_path).await?;
                tokio::fs::rename(&part_path, dest_path).await?;
                return Ok(DirectTransferExit::Completed(DirectTransferOutcome {
                    final_path: dest_path.to_path_buf(),
                    total_bytes: existing_len,
                    sha256_hex: hash,
                    etag: resp_etag.or_else(|| prior_etag.map(String::from)),
                    last_modified: resp_last_mod.or_else(|| prior_last_modified.map(String::from)),
                    supports_range: true,
                }));
            }
            drop(resp);
            return restart_from_zero(
                client,
                url,
                dest_path,
                policy,
                control_rx,
                on_progress,
                request_headers,
            )
            .await;
        }
        401 | 403 => {
            return Err(CoreError::AuthRequired(format!(
                "Download source denied access (HTTP {})",
                status
            )));
        }
        429 => {
            return Err(CoreError::RateLimit(
                "Download source rate-limited the request (HTTP 429)".to_string(),
            ));
        }
        _ => {
            return Err(CoreError::SourceUnavailable(format!(
                "Download source returned HTTP {}",
                status
            )));
        }
    };

    let mut file = if append_mode {
        OpenOptions::new()
            .create(true)
            .append(true)
            .open(&part_path)
            .await?
    } else {
        OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(&part_path)
            .await?
    };

    let mut stream = resp.bytes_stream();
    let started = Instant::now();
    let mut session_bytes = 0u64;
    let mut last_emit = Instant::now();

    on_progress(TransferProgressUpdate {
        received_bytes,
        total_bytes: expected_total,
        speed_bytes_per_sec: 0,
        etag: resp_etag.clone(),
        last_modified: resp_last_mod.clone(),
        supports_range,
    });

    loop {
        let sig = *control_rx.borrow();
        match sig {
            ControlSignal::Pause => {
                file.flush().await?;
                drop(file);
                return Ok(DirectTransferExit::Paused {
                    received_bytes,
                    total_bytes: expected_total,
                    etag: resp_etag,
                    last_modified: resp_last_mod,
                    supports_range,
                });
            }
            ControlSignal::Cancel => {
                drop(file);
                let _ = tokio::fs::remove_file(&part_path).await;
                return Ok(DirectTransferExit::Cancelled);
            }
            ControlSignal::Run => {}
        }

        let next_chunk = tokio::select! {
            biased;
            changed = control_rx.changed() => {
                if changed.is_ok() {
                    continue;
                }
                file.flush().await?;
                drop(file);
                return Ok(DirectTransferExit::Paused {
                    received_bytes,
                    total_bytes: expected_total,
                    etag: resp_etag,
                    last_modified: resp_last_mod,
                    supports_range,
                });
            }
            item = stream.next() => item,
        };

        let Some(chunk_res) = next_chunk else {
            break;
        };

        let chunk = chunk_res.map_err(|_| {
            CoreError::Offline(
                "Network connection interrupted while streaming download".to_string(),
            )
        })?;
        let next_total = received_bytes.saturating_add(chunk.len() as u64);
        if next_total > MAX_DIRECT_MEDIA_BYTES {
            drop(file);
            let _ = tokio::fs::remove_file(&part_path).await;
            return Err(CoreError::InvalidInput(
                "Remote media exceeds maximum supported size limit".to_string(),
            ));
        }
        if let Some(expected) = expected_total {
            if next_total > expected {
                drop(file);
                let _ = tokio::fs::remove_file(&part_path).await;
                return Err(CoreError::SourceUnavailable(
                    "Download exceeded server-declared Content-Length".to_string(),
                ));
            }
        }
        file.write_all(&chunk).await?;
        received_bytes = next_total;
        session_bytes += chunk.len() as u64;

        if last_emit.elapsed().as_millis() >= 150 {
            let secs = started.elapsed().as_secs_f64().max(0.05);
            on_progress(TransferProgressUpdate {
                received_bytes,
                total_bytes: expected_total,
                speed_bytes_per_sec: (session_bytes as f64 / secs) as u64,
                etag: resp_etag.clone(),
                last_modified: resp_last_mod.clone(),
                supports_range,
            });
            last_emit = Instant::now();
        }
    }

    file.flush().await?;
    file.sync_all().await?;
    drop(file);

    // Verify expected length if known before atomic commit
    if received_bytes == 0 {
        return Err(empty_download());
    }
    if let Some(expected) = expected_total {
        if received_bytes != expected {
            return Err(CoreError::Offline(format!(
                "Incomplete download: received {} of {} bytes",
                received_bytes, expected
            )));
        }
    }

    let sha256_hex = hash_file(&part_path).await?;
    tokio::fs::rename(&part_path, dest_path).await?;

    on_progress(TransferProgressUpdate {
        received_bytes,
        total_bytes: Some(received_bytes),
        speed_bytes_per_sec: 0,
        etag: resp_etag.clone(),
        last_modified: resp_last_mod.clone(),
        supports_range,
    });

    Ok(DirectTransferExit::Completed(DirectTransferOutcome {
        final_path: dest_path.to_path_buf(),
        total_bytes: received_bytes,
        sha256_hex,
        etag: resp_etag,
        last_modified: resp_last_mod,
        supports_range,
    }))
}

async fn restart_from_zero<F>(
    client: &reqwest::Client,
    url: &str,
    dest_path: &Path,
    policy: UrlPolicy,
    control_rx: &mut watch::Receiver<ControlSignal>,
    on_progress: F,
    request_headers: &[(HeaderName, HeaderValue)],
) -> CoreResult<DirectTransferExit>
where
    F: FnMut(TransferProgressUpdate),
{
    Box::pin(download_direct_streaming_inner(
        client,
        url,
        dest_path,
        None,
        None,
        policy,
        control_rx,
        on_progress,
        false,
        request_headers,
    ))
    .await
}

fn empty_download() -> CoreError {
    CoreError::SourceUnavailable("Download source returned an empty file".to_string())
}

// The size of a partial response alone cannot establish the size of the file.
fn parse_content_range(header: &str) -> Option<(u64, u64, u64)> {
    let rest = header.trim().strip_prefix("bytes ")?;
    let (range_part, total_part) = rest.split_once('/')?;
    let (start, end) = range_part.split_once('-')?;
    let start = start.trim().parse::<u64>().ok()?;
    let end = end.trim().parse::<u64>().ok()?;
    let total = total_part.trim().parse::<u64>().ok()?;
    (start <= end && end < total).then_some((start, end, total))
}

fn parse_unsatisfiable_total(header: &str) -> Option<u64> {
    let rest = header.trim().strip_prefix("bytes */")?;
    rest.trim().parse::<u64>().ok()
}

async fn hash_file(path: &Path) -> CoreResult<String> {
    let path_owned = path.to_path_buf();
    tokio::task::spawn_blocking(move || -> CoreResult<String> {
        let mut file = std::fs::File::open(&path_owned)?;
        let mut hasher = Sha256::new();
        let mut buf = [0u8; 64 * 1024];
        loop {
            let n = std::io::Read::read(&mut file, &mut buf)?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
        }
        Ok(hex::encode(hasher.finalize()))
    })
    .await
    .map_err(|_| CoreError::Internal("Hash verification task failed".to_string()))?
}
