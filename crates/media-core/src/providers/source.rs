use std::io::Read;
use std::path::Path;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::credentials::build_credential_safe_http_client;
use crate::db::catalog::NewMediaItem;
use crate::db::Database;
use crate::domain::{now_utc_iso, MediaItem, MediaKind, MediaOrigin, MediaSource, SourceKind};
use crate::error::{CoreError, CoreResult};
use crate::providers::url_guard::{
    read_bounded_bytes, safe_get_with_redirects, validate_remote_url, UrlPolicy,
};

/// Max allowed manifest size when validating an authorized HLS or chapter JSON source (2 MiB).
const MAX_MANIFEST_BYTES: usize = 2 * 1024 * 1024;
/// Max allowed direct remote media size advertised via Content-Length (16 GiB).
const MAX_DIRECT_MEDIA_BYTES: u64 = 16 * 1024 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportVideoRequest {
    pub file_path: String,
    pub media_item_id: Option<String>,
    pub title: Option<String>,
    pub kind: Option<MediaKind>,
    pub genres: Option<Vec<String>>,
    pub release_year: Option<i32>,
    pub episode_label: Option<String>,
    pub episode_title: Option<String>,
    pub subtitle_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub media_item: MediaItem,
    pub source: MediaSource,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddAuthorizedSourceRequest {
    pub media_item_id: Option<String>,
    pub title: Option<String>,
    pub kind: Option<MediaKind>,
    pub genres: Option<Vec<String>>,
    pub url: String,
    pub source_kind: SourceKind,
    pub episode_id: Option<String>,
    pub chapter_id: Option<String>,
    pub label: Option<String>,
    pub allow_play: bool,
    pub allow_download: bool,
    /// User confirms they hold permission/license to play (and optionally download) this URL.
    pub rights_confirmed: bool,
}

pub struct SourceService {
    db: Arc<Database>,
    http: reqwest::Client,
    url_policy: UrlPolicy,
}

impl SourceService {
    pub fn new(db: Arc<Database>) -> Self {
        Self {
            db,
            http: build_credential_safe_http_client(),
            url_policy: UrlPolicy::strict_https(),
        }
    }

    pub fn with_url_policy(db: Arc<Database>, url_policy: UrlPolicy) -> Self {
        Self {
            db,
            http: build_credential_safe_http_client(),
            url_policy,
        }
    }

    pub fn import_local_video(&self, req: ImportVideoRequest) -> CoreResult<ImportResult> {
        let path = Path::new(req.file_path.trim());
        let canonical = std::fs::canonicalize(path).map_err(|_| {
            CoreError::SourceUnavailable("Selected local video file does not exist".to_string())
        })?;
        if !canonical.is_file() {
            return Err(CoreError::InvalidInput(
                "Selected path must be a video or .m3u8 file".to_string(),
            ));
        }

        let ext = canonical
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();

        let (source_kind, mime) = match ext.as_str() {
            "mp4" | "m4v" => (SourceKind::LocalVideo, "video/mp4".to_string()),
            "webm" => (SourceKind::LocalVideo, "video/webm".to_string()),
            "m3u8" => {
                // Verify clear local HLS manifest (no encryption/DRM)
                let manifest = read_bounded_local_manifest(&canonical)?;
                validate_clear_hls_manifest(&manifest)?;
                (
                    SourceKind::LocalHls,
                    "application/vnd.apple.mpegurl".to_string(),
                )
            }
            "mkv" | "avi" | "mov" => {
                return Err(CoreError::UnsupportedFormat(format!(
                    "Container '.{}' is not guaranteed by Ruvie's WebView2 v1 playback baseline (supported: MP4/H.264, WebM, clear HLS .m3u8).",
                    ext
                )));
            }
            _ => {
                return Err(CoreError::UnsupportedFormat(format!(
                    "Unsupported file extension '.{}'. Supported video formats: .mp4, .m4v, .webm, .m3u8",
                    ext
                )));
            }
        };

        let subtitle_locator = match req
            .subtitle_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(sub_raw) => Some(validate_subtitle_file(Path::new(sub_raw))?),
            None => None,
        };

        let media_item = if let Some(ref existing_id) = req.media_item_id {
            self.db.get_media_item(existing_id)?.ok_or_else(|| {
                CoreError::SourceUnavailable("Target media item not found".to_string())
            })?
        } else {
            let inferred_title = req
                .title
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string())
                .unwrap_or_else(|| {
                    canonical
                        .file_stem()
                        .and_then(|s| s.to_str())
                        .unwrap_or("Untitled Video")
                        .replace(['_', '.'], " ")
                });

            self.db.upsert_media_item(&NewMediaItem {
                kind: req.kind.unwrap_or(MediaKind::Movie),
                title: inferred_title,
                original_title: None,
                overview: Some("Imported from local disk storage.".to_string()),
                release_year: req.release_year,
                runtime_minutes: None,
                poster_url: None,
                backdrop_url: None,
                genres: req.genres.unwrap_or_default(),
                origin: MediaOrigin::Local,
                external_ref: None,
            })?
        };

        let episode_id = if let Some(ep_label) = req
            .episode_label
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let existing_eps = self.db.get_media_details(&media_item.id)?.episodes;
            let (parsed_season, parsed_ep) = parse_season_episode_from_label(ep_label);
            let matched_ep = parsed_ep.and_then(|ep_num| {
                let target_season = parsed_season.or(Some(1));
                existing_eps.iter().find(|ep| {
                    ep.season_number == target_season && ep.episode_number == Some(ep_num)
                })
            });
            if let Some(ep) = matched_ep {
                if ep.id.starts_with("stream:") || req.episode_title.is_some() {
                    self.db
                        .update_episode_metadata(&ep.id, ep_label, req.episode_title.clone())?;
                }
                Some(ep.id.clone())
            } else {
                let ep_number = parsed_ep.unwrap_or((existing_eps.len() + 1) as i32);
                let sort_order = if parsed_ep.is_some() {
                    let eff_season = parsed_season.unwrap_or(1);
                    eff_season.saturating_mul(10000).saturating_add(ep_number)
                } else {
                    (existing_eps.len() + 1) as i32
                };
                let ep = self.db.add_episode(
                    &media_item.id,
                    parsed_season.or(Some(1)),
                    Some(ep_number),
                    ep_label,
                    req.episode_title,
                    sort_order,
                )?;
                Some(ep.id)
            }
        } else {
            None
        };

        let now = now_utc_iso();
        let source = MediaSource {
            id: Uuid::new_v4().to_string(),
            media_item_id: media_item.id.clone(),
            episode_id,
            chapter_id: None,
            source_kind,
            provider_id: "local_file".to_string(),
            locator: canonical.to_string_lossy().to_string(),
            mime_type: Some(mime),
            subtitle_locator,
            allow_play: true,
            allow_download: false,
            is_managed: false,
            file_missing: false,
            label: canonical
                .file_name()
                .and_then(|n| n.to_str())
                .map(|s| s.to_string()),
            created_at: now.clone(),
            updated_at: now,
        };

        self.db.insert_source(&source)?;
        let refreshed = self
            .db
            .get_media_item(&media_item.id)?
            .unwrap_or(media_item);

        Ok(ImportResult {
            media_item: refreshed,
            source,
        })
    }

    pub fn attach_subtitle(&self, source_id: &str, subtitle_path: &str) -> CoreResult<MediaSource> {
        let canonical = validate_subtitle_file(Path::new(subtitle_path.trim()))?;
        self.db.attach_source_subtitle(source_id, &canonical)?;
        self.db
            .get_source(source_id)?
            .ok_or_else(|| CoreError::SourceUnavailable("Source not found".to_string()))
    }

    pub fn relink_local_source(&self, source_id: &str, new_path: &str) -> CoreResult<MediaSource> {
        let existing = self
            .db
            .get_source(source_id)?
            .ok_or_else(|| CoreError::SourceUnavailable("Source not found".to_string()))?;

        if !existing.source_kind.is_local() {
            return Err(CoreError::InvalidInput(
                "Only local file or folder sources can be relinked".to_string(),
            ));
        }

        let canonical = std::fs::canonicalize(Path::new(new_path.trim())).map_err(|_| {
            CoreError::SourceUnavailable("Replacement path does not exist on disk".to_string())
        })?;

        let new_mime = match existing.source_kind {
            SourceKind::LocalMangaDir => {
                if !canonical.is_dir() {
                    return Err(CoreError::InvalidInput(
                        "Manga folder source must relink to a directory".to_string(),
                    ));
                }
                None
            }
            SourceKind::LocalCbz => {
                if !canonical.is_file() {
                    return Err(CoreError::InvalidInput(
                        "Manga archive source must relink to a .cbz file".to_string(),
                    ));
                }
                let ext = canonical
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|s| s.to_ascii_lowercase())
                    .unwrap_or_default();
                if ext != "cbz" && ext != "zip" {
                    return Err(CoreError::UnsupportedFormat(
                        "Manga archive source must relink to a .cbz file".to_string(),
                    ));
                }
                Some("application/vnd.comicbook+zip".to_string())
            }
            SourceKind::LocalVideo => {
                if !canonical.is_file() {
                    return Err(CoreError::InvalidInput(
                        "Video source must relink to a video file".to_string(),
                    ));
                }
                let ext = canonical
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|s| s.to_ascii_lowercase())
                    .unwrap_or_default();
                match ext.as_str() {
                    "mp4" | "m4v" => Some("video/mp4".to_string()),
                    "webm" => Some("video/webm".to_string()),
                    _ => {
                        return Err(CoreError::UnsupportedFormat(
                            "Local video source must relink to a .mp4, .m4v, or .webm file"
                                .to_string(),
                        ));
                    }
                }
            }
            SourceKind::LocalHls => {
                if !canonical.is_file() {
                    return Err(CoreError::InvalidInput(
                        "HLS source must relink to a .m3u8 manifest file".to_string(),
                    ));
                }
                let ext = canonical
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|s| s.to_ascii_lowercase())
                    .unwrap_or_default();
                if ext != "m3u8" {
                    return Err(CoreError::UnsupportedFormat(
                        "Local HLS source must relink to a .m3u8 playlist file".to_string(),
                    ));
                }
                let manifest = read_bounded_local_manifest(&canonical)?;
                validate_clear_hls_manifest(&manifest)?;
                Some("application/vnd.apple.mpegurl".to_string())
            }
            _ => unreachable!(),
        };

        self.db.update_source_locator(
            source_id,
            &canonical.to_string_lossy(),
            new_mime.as_deref(),
            false,
        )?;
        self.db
            .get_source(source_id)?
            .ok_or_else(|| CoreError::SourceUnavailable("Source not found".to_string()))
    }

    /// Audits only the local sources belonging to a single media item (fast path for details view).
    pub fn audit_sources_for_media(&self, media_item_id: &str) -> CoreResult<usize> {
        let sources = self.db.list_sources_for_media(media_item_id)?;
        let mut missing_count = 0usize;
        for src in sources {
            if !src.source_kind.is_local() {
                continue;
            }
            let exists = Path::new(&src.locator).exists();
            if exists == src.file_missing {
                self.db.set_source_missing(&src.id, !exists)?;
            }
            if !exists {
                missing_count += 1;
            }
        }
        Ok(missing_count)
    }

    /// Scans all local sources and updates `file_missing` flags accurately.
    pub fn audit_local_sources(&self) -> CoreResult<usize> {
        let locals = self.db.list_all_local_sources()?;
        let mut missing_count = 0usize;
        for src in locals {
            let exists = Path::new(&src.locator).exists();
            if exists == src.file_missing {
                self.db.set_source_missing(&src.id, !exists)?;
            }
            if !exists {
                missing_count += 1;
            }
        }
        Ok(missing_count)
    }

    /// Registers a user-authorized direct HTTPS video, clear HLS VOD, or chapter manifest source.
    /// Validates scheme, DNS/IP (SSRF guard), redirects, Content-Type, size bounds, and clear HLS policy.
    pub async fn add_authorized_https_source(
        &self,
        req: AddAuthorizedSourceRequest,
    ) -> CoreResult<ImportResult> {
        if !req.rights_confirmed {
            return Err(CoreError::DownloadNotAllowed(
                "You must confirm playback/download permission before linking a remote source."
                    .to_string(),
            ));
        }
        if !matches!(
            req.source_kind,
            SourceKind::AuthorizedHttpsVideo
                | SourceKind::AuthorizedHttpsHls
                | SourceKind::AuthorizedHttpsChapter
        ) {
            return Err(CoreError::InvalidInput(
                "Remote source must use an authorized HTTPS source kind".to_string(),
            ));
        }

        let validated_url = validate_remote_url(&req.url, self.url_policy).await?;

        // Probe source via safe redirect-checking GET with Range: bytes=0-0 (or manifest read for HLS/Chapter)
        let probe_headers = if req.source_kind == SourceKind::AuthorizedHttpsVideo {
            vec![(
                reqwest::header::RANGE,
                reqwest::header::HeaderValue::from_static("bytes=0-0"),
            )]
        } else {
            Vec::new()
        };

        let (final_url, resp) = safe_get_with_redirects(
            &self.http,
            validated_url.as_str(),
            self.url_policy,
            &probe_headers,
        )
        .await?;

        let status_u16 = resp.status().as_u16();
        if !resp.status().is_success() && status_u16 != 206 {
            return Err(CoreError::SourceUnavailable(format!(
                "Authorized source returned HTTP {}",
                status_u16
            )));
        }

        if let Some(cl) = resp.content_length() {
            if cl > MAX_DIRECT_MEDIA_BYTES {
                return Err(CoreError::InvalidInput(
                    "Remote media exceeds maximum supported size limit".to_string(),
                ));
            }
        }
        if status_u16 == 206 {
            if let Some(total_bytes) = parse_content_range_total(&resp) {
                if total_bytes > MAX_DIRECT_MEDIA_BYTES {
                    return Err(CoreError::InvalidInput(
                        "Remote media exceeds maximum supported size limit".to_string(),
                    ));
                }
            }
        }

        let content_type = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_ascii_lowercase();

        let resolved_mime = match req.source_kind {
            SourceKind::AuthorizedHttpsVideo => {
                if content_type.contains("video/mp4")
                    || final_url.path().to_ascii_lowercase().ends_with(".mp4")
                {
                    "video/mp4".to_string()
                } else if content_type.contains("video/webm")
                    || final_url.path().to_ascii_lowercase().ends_with(".webm")
                {
                    "video/webm".to_string()
                } else if content_type.contains("application/octet-stream") {
                    "video/mp4".to_string()
                } else {
                    return Err(CoreError::UnsupportedFormat(format!(
                        "Unsupported remote video content type '{}'. Supported: video/mp4, video/webm.",
                        content_type
                    )));
                }
            }
            SourceKind::AuthorizedHttpsHls => {
                let bytes = read_bounded_bytes(resp, MAX_MANIFEST_BYTES, "HLS manifest").await?;
                let text = String::from_utf8_lossy(&bytes);
                validate_clear_hls_manifest(&text)?;
                "application/vnd.apple.mpegurl".to_string()
            }
            SourceKind::AuthorizedHttpsChapter => {
                let bytes =
                    read_bounded_bytes(resp, MAX_MANIFEST_BYTES, "Chapter manifest").await?;
                let manifest: serde_json::Value = serde_json::from_slice(&bytes).map_err(|_| {
                    CoreError::UnsupportedFormat(
                        "Authorized manga chapter source must return a JSON manifest with a `pages` array"
                            .to_string(),
                    )
                })?;
                if manifest.get("pages").and_then(|p| p.as_array()).is_none() {
                    return Err(CoreError::UnsupportedFormat(
                        "Chapter manifest is missing a `pages` array".to_string(),
                    ));
                }
                "application/json".to_string()
            }
            _ => unreachable!(),
        };

        if (req.episode_id.is_some() || req.chapter_id.is_some()) && req.media_item_id.is_none() {
            return Err(CoreError::InvalidInput(
                "Target mediaItemId is required when linking to an episode or chapter".to_string(),
            ));
        }

        if let Some(ref existing_id) = req.media_item_id {
            let details = self.db.get_media_details(existing_id)?;
            if let Some(ref ep_id) = req.episode_id {
                if !details.episodes.iter().any(|ep| ep.id == *ep_id) {
                    return Err(CoreError::InvalidInput(
                        "Target episode does not belong to this media item".to_string(),
                    ));
                }
            }
            if let Some(ref ch_id) = req.chapter_id {
                if !details.chapters.iter().any(|ch| ch.id == *ch_id) {
                    return Err(CoreError::InvalidInput(
                        "Target chapter does not belong to this media item".to_string(),
                    ));
                }
            }
        }

        let media_item = if let Some(ref existing_id) = req.media_item_id {
            self.db.get_media_item(existing_id)?.ok_or_else(|| {
                CoreError::SourceUnavailable("Target media item not found".to_string())
            })?
        } else {
            let inferred_title = req
                .title
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string())
                .unwrap_or_else(|| {
                    final_url
                        .path_segments()
                        .and_then(|mut s| s.next_back())
                        .filter(|s| !s.is_empty())
                        .unwrap_or("Authorized Media")
                        .to_string()
                });
            let default_kind = if req.source_kind == SourceKind::AuthorizedHttpsChapter {
                MediaKind::Manga
            } else {
                MediaKind::Movie
            };
            self.db.upsert_media_item(&NewMediaItem {
                kind: req.kind.unwrap_or(default_kind),
                title: inferred_title,
                original_title: None,
                overview: Some("User-authorized direct HTTPS media source.".to_string()),
                release_year: None,
                runtime_minutes: None,
                poster_url: None,
                backdrop_url: None,
                genres: req.genres.unwrap_or_default(),
                origin: MediaOrigin::AuthorizedUrl,
                external_ref: None,
            })?
        };

        let now = now_utc_iso();
        let source = MediaSource {
            id: Uuid::new_v4().to_string(),
            media_item_id: media_item.id.clone(),
            episode_id: req.episode_id,
            chapter_id: req.chapter_id,
            source_kind: req.source_kind,
            provider_id: "authorized_https".to_string(),
            locator: final_url.to_string(),
            mime_type: Some(resolved_mime),
            subtitle_locator: None,
            allow_play: req.allow_play,
            allow_download: req.allow_download,
            is_managed: false,
            file_missing: false,
            label: req
                .label
                .or_else(|| final_url.host_str().map(|h| h.to_string())),
            created_at: now.clone(),
            updated_at: now,
        };

        self.db.insert_source(&source)?;
        let refreshed = self
            .db
            .get_media_item(&media_item.id)?
            .unwrap_or(media_item);
        Ok(ImportResult {
            media_item: refreshed,
            source,
        })
    }
}

/// Reads a local `.m3u8` manifest enforcing `MAX_MANIFEST_BYTES` before buffering.
fn read_bounded_local_manifest(path: &Path) -> CoreResult<String> {
    let meta = std::fs::metadata(path).map_err(|_| {
        CoreError::UnsupportedFormat("Unable to inspect local .m3u8 manifest".to_string())
    })?;
    if meta.len() > MAX_MANIFEST_BYTES as u64 {
        return Err(CoreError::InvalidInput(
            "Local .m3u8 manifest exceeds maximum allowed size".to_string(),
        ));
    }
    let file = std::fs::File::open(path).map_err(|_| {
        CoreError::UnsupportedFormat("Unable to read local .m3u8 manifest".to_string())
    })?;
    let mut buf = Vec::with_capacity((meta.len() as usize).min(MAX_MANIFEST_BYTES));
    file.take((MAX_MANIFEST_BYTES + 1) as u64)
        .read_to_end(&mut buf)
        .map_err(|_| {
            CoreError::UnsupportedFormat("Unable to read local .m3u8 manifest".to_string())
        })?;
    if buf.len() > MAX_MANIFEST_BYTES {
        return Err(CoreError::InvalidInput(
            "Local .m3u8 manifest exceeds maximum allowed size".to_string(),
        ));
    }
    String::from_utf8(buf).map_err(|_| {
        CoreError::UnsupportedFormat("Local .m3u8 manifest is not valid UTF-8".to_string())
    })
}

fn parse_content_range_total(resp: &reqwest::Response) -> Option<u64> {
    let raw = resp
        .headers()
        .get(reqwest::header::CONTENT_RANGE)?
        .to_str()
        .ok()?;
    let slash_idx = raw.rfind('/')?;
    let total_str = raw[slash_idx + 1..].trim();
    if total_str == "*" {
        return None;
    }
    total_str.parse::<u64>().ok()
}

/// Extracts `(season, episode)` numbers from labels like `S01E12`, `S00E01`,
/// `Season 2 Episode 5`, `E12`, `EP 12`, or `Episode 12`, without mis-parsing titles like `The 100`.
pub fn parse_season_episode_from_label(label: &str) -> (Option<i32>, Option<i32>) {
    let bytes = label.as_bytes();
    let mut season: Option<i32> = None;
    let mut episode: Option<i32> = None;

    for i in 0..bytes.len() {
        if !label.is_char_boundary(i) {
            continue;
        }
        let ch = bytes[i].to_ascii_lowercase();
        let word_boundary = i == 0 || !bytes[i - 1].is_ascii_alphanumeric();

        if ch == b's' && word_boundary && season.is_none() {
            let mut rest = &label[i + 1..];
            if rest
                .get(..5)
                .is_some_and(|prefix| prefix.eq_ignore_ascii_case("eason"))
            {
                let after = rest.get(5..).unwrap_or("");
                if after.starts_with(|c: char| c.is_whitespace() || c == ':' || c == '-') {
                    rest = after
                        .trim_start_matches(|c: char| c.is_whitespace() || c == ':' || c == '-');
                } else {
                    rest = "";
                }
            }
            let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
            if !digits.is_empty() {
                if let Ok(n) = digits.parse::<i32>() {
                    if (0..=999).contains(&n) {
                        season = Some(n);
                    }
                }
            }
        }

        if ch == b'e' && episode.is_none() {
            let mut rest_slice: Option<&str> = None;
            let raw_after = &label[i + 1..];
            let trimmed_after = raw_after.trim_start();

            if word_boundary
                && trimmed_after
                    .get(..6)
                    .is_some_and(|prefix| prefix.eq_ignore_ascii_case("pisode"))
                && trimmed_after.get(6..).is_some_and(|after| {
                    after.starts_with(|c: char| c.is_whitespace() || c == ':' || c == '#')
                })
            {
                rest_slice = Some(
                    trimmed_after
                        .get(6..)
                        .unwrap_or("")
                        .trim_start_matches(|c: char| c.is_whitespace() || c == ':' || c == '#'),
                );
            } else if word_boundary
                && trimmed_after
                    .get(..1)
                    .is_some_and(|prefix| prefix.eq_ignore_ascii_case("p"))
                && trimmed_after.get(1..).is_some_and(|after| {
                    after.starts_with(|c: char| c.is_whitespace() || c.is_ascii_digit() || c == '.')
                })
            {
                rest_slice = Some(
                    trimmed_after
                        .get(1..)
                        .unwrap_or("")
                        .trim_start_matches(|c: char| c.is_whitespace() || c == '.'),
                );
            } else if (i == 0 || !bytes[i - 1].is_ascii_alphabetic())
                && raw_after.starts_with(|c: char| c.is_ascii_digit())
            {
                rest_slice = Some(raw_after);
            }

            if let Some(rest) = rest_slice {
                let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
                if let Ok(n) = digits.parse::<i32>() {
                    if (1..=9999).contains(&n) {
                        episode = Some(n);
                    }
                }
            }
        }
    }
    (season, episode)
}

pub fn validate_subtitle_file(path: &Path) -> CoreResult<String> {
    let canonical = std::fs::canonicalize(path)
        .map_err(|_| CoreError::SourceUnavailable("Subtitle file not found".to_string()))?;
    if !canonical.is_file() {
        return Err(CoreError::InvalidInput(
            "Subtitle path is not a file".to_string(),
        ));
    }
    let ext = canonical
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if !matches!(ext.as_str(), "vtt" | "srt" | "ass" | "ssa") {
        return Err(CoreError::UnsupportedFormat(
            "Only .vtt, .srt, .ass, and .ssa subtitle files are supported".to_string(),
        ));
    }
    Ok(canonical.to_string_lossy().to_string())
}

pub(crate) fn split_hls_attributes(attr_list: &str) -> Vec<(String, String)> {
    let mut pairs = Vec::new();
    let mut start = 0usize;
    let mut in_quotes = false;
    let mut escaped = false;
    for (idx, ch) in attr_list.char_indices() {
        if escaped {
            escaped = false;
            continue;
        }
        match ch {
            '\\' if in_quotes => escaped = true,
            '"' => in_quotes = !in_quotes,
            ',' if !in_quotes => {
                let part = attr_list[start..idx].trim();
                if let Some((k, v)) = part.split_once('=') {
                    pairs.push((
                        k.trim().to_ascii_uppercase(),
                        v.trim().trim_matches('"').to_string(),
                    ));
                }
                start = idx + 1;
            }
            _ => {}
        }
    }
    let tail = attr_list[start..].trim();
    if let Some((k, v)) = tail.split_once('=') {
        pairs.push((
            k.trim().to_ascii_uppercase(),
            v.trim().trim_matches('"').to_string(),
        ));
    }
    pairs
}

/// Validates that an HLS manifest is clear (no DRM/encryption) and syntactically `#EXTM3U`.
pub fn validate_clear_hls_manifest(text: &str) -> CoreResult<()> {
    let trimmed = text.trim_start_matches('\u{feff}').trim();
    let first_line = trimmed.lines().map(str::trim).find(|l| !l.is_empty());
    if first_line != Some("#EXTM3U") {
        return Err(CoreError::UnsupportedFormat(
            "Invalid HLS manifest: missing #EXTM3U header".to_string(),
        ));
    }
    for line in trimmed.lines() {
        let trimmed_line = line.trim();
        let upper = trimmed_line.to_ascii_uppercase();
        if upper.starts_with("#EXT-X-KEY:") {
            let raw_attrs = &trimmed_line["#EXT-X-KEY:".len()..];
            let attrs = split_hls_attributes(raw_attrs);
            let method = attrs
                .iter()
                .find(|(k, _)| k == "METHOD")
                .map(|(_, v)| v.to_ascii_uppercase());
            let has_uri = attrs.iter().any(|(k, _)| k == "URI");
            if method.as_deref() != Some("NONE") || has_uri {
                return Err(CoreError::DownloadNotAllowed(
                    "Encrypted or DRM-protected HLS streams are not supported by Ruvie".to_string(),
                ));
            }
        }
        if upper.starts_with("#EXT-X-SESSION-KEY:") {
            return Err(CoreError::DownloadNotAllowed(
                "DRM session-key HLS streams are not supported by Ruvie".to_string(),
            ));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorCode;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[test]
    fn imports_local_video_rejects_unsupported_and_detects_missing_and_relinks() {
        let tmp = tempfile::tempdir().unwrap();
        let mp4 = tmp.path().join("demo.mp4");
        let moved = tmp.path().join("moved-demo.mp4");
        let bad = tmp.path().join("malware.exe");
        let vtt = tmp.path().join("subs.vtt");
        std::fs::write(&mp4, b"synthetic-mp4-bytes").unwrap();
        std::fs::write(&bad, b"MZ").unwrap();
        std::fs::write(&vtt, b"WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nHi\n").unwrap();

        let db = Arc::new(Database::open_in_memory().unwrap());
        let svc = SourceService::new(db.clone());

        // Reject unsupported file
        let err = svc
            .import_local_video(ImportVideoRequest {
                file_path: bad.to_string_lossy().to_string(),
                media_item_id: None,
                title: None,
                kind: None,
                genres: None,
                release_year: None,
                episode_label: None,
                episode_title: None,
                subtitle_path: None,
            })
            .unwrap_err();
        assert_eq!(err.code(), ErrorCode::UnsupportedFormat);

        // Import valid MP4 + VTT
        let imported = svc
            .import_local_video(ImportVideoRequest {
                file_path: mp4.to_string_lossy().to_string(),
                media_item_id: None,
                title: Some("Demo Film".to_string()),
                kind: Some(MediaKind::Movie),
                genres: Some(vec!["Sci-Fi".to_string()]),
                release_year: Some(2026),
                episode_label: None,
                episode_title: None,
                subtitle_path: Some(vtt.to_string_lossy().to_string()),
            })
            .unwrap();
        assert!(imported.media_item.has_playable_source);
        assert!(imported.media_item.has_offline_copy);
        assert!(imported.source.subtitle_locator.is_some());

        // Move file -> audit flags file_missing = true
        std::fs::rename(&mp4, &moved).unwrap();
        let missing = svc.audit_local_sources().unwrap();
        assert_eq!(missing, 1);
        assert!(
            db.get_source(&imported.source.id)
                .unwrap()
                .unwrap()
                .file_missing
        );

        // Relinking a LocalVideo source to a non-video image must be rejected cleanly
        let fake_img = tmp.path().join("cover.png");
        std::fs::write(&fake_img, b"\x89PNG\r\n\x1a\n").unwrap();
        let bad_relink = svc
            .relink_local_source(&imported.source.id, &fake_img.to_string_lossy())
            .unwrap_err();
        assert_eq!(bad_relink.code(), ErrorCode::UnsupportedFormat);

        // Relink moved file -> file_missing = false
        let relinked = svc
            .relink_local_source(&imported.source.id, &moved.to_string_lossy())
            .unwrap();
        assert!(!relinked.file_missing);
        assert_eq!(
            svc.audit_sources_for_media(&imported.media_item.id)
                .unwrap(),
            0
        );
        assert_eq!(svc.audit_local_sources().unwrap(), 0);
    }

    #[tokio::test]
    async fn authorized_https_accepts_clear_mp4_and_rejects_encrypted_hls_or_unconfirmed() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            for _ in 0..2 {
                let (mut sock, _) = listener.accept().await.unwrap();
                let mut buf = vec![0u8; 4096];
                let n = sock.read(&mut buf).await.unwrap();
                let req = String::from_utf8_lossy(&buf[..n]);
                if req.contains("/encrypted.m3u8") {
                    let body = "#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"https://example.org/k\"\n#EXTINF:2.0,\nseg0.ts\n#EXT-X-ENDLIST\n";
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/vnd.apple.mpegurl\r\nContent-Length: {}\r\n\r\n{}",
                        body.len(),
                        body
                    );
                    sock.write_all(resp.as_bytes()).await.unwrap();
                } else {
                    sock.write_all(
                        b"HTTP/1.1 206 Partial Content\r\nContent-Type: video/mp4\r\nContent-Length: 1\r\nContent-Range: bytes 0-0/100\r\n\r\n0",
                    )
                    .await
                    .unwrap();
                }
            }
        });

        let db = Arc::new(Database::open_in_memory().unwrap());
        let svc = SourceService::with_url_policy(db, UrlPolicy::loopback_for_tests());

        // Reject if rights_confirmed is false
        let err_rights = svc
            .add_authorized_https_source(AddAuthorizedSourceRequest {
                media_item_id: None,
                title: Some("No Rights".to_string()),
                kind: Some(MediaKind::Movie),
                genres: None,
                url: format!("http://{}/movie.mp4", addr),
                source_kind: SourceKind::AuthorizedHttpsVideo,
                episode_id: None,
                chapter_id: None,
                label: None,
                allow_play: true,
                allow_download: true,
                rights_confirmed: false,
            })
            .await
            .unwrap_err();
        assert_eq!(err_rights.code(), ErrorCode::DownloadNotAllowed);

        // Episode label parsing extracts season and episode numbers accurately
        assert_eq!(
            parse_season_episode_from_label("S01E12"),
            (Some(1), Some(12))
        );
        assert_eq!(
            parse_season_episode_from_label("S00E01"),
            (Some(0), Some(1))
        );
        assert_eq!(
            parse_season_episode_from_label("Season 2 Episode 5"),
            (Some(2), Some(5))
        );
        assert_eq!(
            parse_season_episode_from_label("Episode 12"),
            (None, Some(12))
        );
        assert_eq!(parse_season_episode_from_label("EP 04"), (None, Some(4)));
        assert_eq!(parse_season_episode_from_label("The 100"), (None, None));

        // Accept valid authorized MP4
        let ok = svc
            .add_authorized_https_source(AddAuthorizedSourceRequest {
                media_item_id: None,
                title: Some("CC0 Sample".to_string()),
                kind: Some(MediaKind::Movie),
                genres: Some(vec!["Documentary".to_string()]),
                url: format!("http://{}/movie.mp4", addr),
                source_kind: SourceKind::AuthorizedHttpsVideo,
                episode_id: None,
                chapter_id: None,
                label: Some("Open Sample".to_string()),
                allow_play: true,
                allow_download: true,
                rights_confirmed: true,
            })
            .await
            .unwrap();
        assert!(ok.source.allow_download);
        assert_eq!(ok.source.mime_type.as_deref(), Some("video/mp4"));

        // Reject encrypted HLS manifest
        let enc_err = svc
            .add_authorized_https_source(AddAuthorizedSourceRequest {
                media_item_id: None,
                title: Some("Encrypted Stream".to_string()),
                kind: Some(MediaKind::Movie),
                genres: None,
                url: format!("http://{}/encrypted.m3u8", addr),
                source_kind: SourceKind::AuthorizedHttpsHls,
                episode_id: None,
                chapter_id: None,
                label: None,
                allow_play: true,
                allow_download: false,
                rights_confirmed: true,
            })
            .await
            .unwrap_err();
        assert_eq!(enc_err.code(), ErrorCode::DownloadNotAllowed);

        server.await.unwrap();
    }

    #[test]
    fn importing_local_episode_reuses_existing_stream_episode_row() {
        let tmp = tempfile::tempdir().unwrap();
        let ep_file = tmp.path().join("s02e03.mp4");
        std::fs::write(&ep_file, b"synthetic-episode-bytes").unwrap();

        let db = Arc::new(Database::open_in_memory().unwrap());
        let svc = SourceService::new(db.clone());
        let series = db
            .upsert_media_item(&NewMediaItem {
                kind: MediaKind::Series,
                title: "Streamed Show".to_string(),
                original_title: None,
                overview: None,
                release_year: Some(2024),
                runtime_minutes: None,
                poster_url: None,
                backdrop_url: None,
                genres: vec![],
                origin: MediaOrigin::Tmdb,
                external_ref: Some(("tmdb".into(), "tv".into(), "4242".into())),
            })
            .unwrap();

        let stream_desc = db.prepare_stream(&series.id, Some(2), Some(3)).unwrap();
        let stream_ep_id = stream_desc.episode_id.unwrap();

        let imported = svc
            .import_local_video(ImportVideoRequest {
                file_path: ep_file.to_string_lossy().to_string(),
                media_item_id: Some(series.id.clone()),
                title: None,
                kind: Some(MediaKind::Series),
                genres: None,
                release_year: None,
                episode_label: Some("S02E03".to_string()),
                episode_title: Some("Local Upgrade".to_string()),
                subtitle_path: None,
            })
            .unwrap();

        assert_eq!(
            imported.source.episode_id.as_deref(),
            Some(stream_ep_id.as_str())
        );
        let details = db.get_media_details(&series.id).unwrap();
        assert_eq!(details.episodes.len(), 1);
        assert_eq!(details.episodes[0].title.as_deref(), Some("Local Upgrade"));
    }

    #[test]
    fn season_episode_parser_and_hls_key_parser_handle_unicode_and_quoted_attributes() {
        assert_eq!(
            parse_season_episode_from_label("S02E14 — 日本語タイトル"),
            (Some(2), Some(14))
        );
        assert_eq!(
            parse_season_episode_from_label("Ep 99999 特番"),
            (None, None)
        );
        assert_eq!(
            parse_season_episode_from_label("日本語 Ep 03"),
            (None, Some(3))
        );

        let clear_with_comma = "#EXTM3U\n#EXT-X-KEY:KEYFORMAT=\"a,b\",METHOD=NONE\n#EXTINF:4.0,\nseg0.ts\n#EXT-X-ENDLIST\n";
        assert!(validate_clear_hls_manifest(clear_with_comma).is_ok());

        let key_with_uri = "#EXTM3U\n#EXT-X-KEY:METHOD=NONE,URI=\"https://example.com/a,b\"\n#EXTINF:4.0,\nseg0.ts\n";
        assert_eq!(
            validate_clear_hls_manifest(key_with_uri)
                .unwrap_err()
                .code(),
            ErrorCode::DownloadNotAllowed
        );

        let aes_manifest = "#EXTM3U\n#EXT-X-KEY:URI=\"https://example.com/a,b\",METHOD=AES-128\n#EXTINF:4.0,\nseg0.ts\n";
        assert_eq!(
            validate_clear_hls_manifest(aes_manifest)
                .unwrap_err()
                .code(),
            ErrorCode::DownloadNotAllowed
        );
    }
}
