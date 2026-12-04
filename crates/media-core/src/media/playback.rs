use std::collections::HashSet;
use std::path::{Path, PathBuf};

use uuid::Uuid;

use crate::db::Database;
use crate::domain::{MediaSource, PlaybackDescriptor, SourceKind, SubtitleTrack, VideoChapter};
use crate::error::{CoreError, CoreResult};
use crate::media::{
    parse_mp4_chapters, parse_sidecar_chapters,
    subtitles::{
        discover_sidecar_subtitles, ensure_vtt_cache_file, parse_subtitle_language_and_label,
    },
    ScopedMediaRegistry,
};

fn percent_encode_path_segment(segment: &str) -> String {
    let mut out = String::with_capacity(segment.len());
    for &b in segment.as_bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b'_' | b'~') {
            out.push(b as char);
        } else {
            out.push('%');
            const HEX: &[u8; 16] = b"0123456789ABCDEF";
            out.push(HEX[(b >> 4) as usize] as char);
            out.push(HEX[(b & 0x0F) as usize] as char);
        }
    }
    out
}

pub fn build_scoped_scheme_url(token: &str, sub_path: Option<&str>) -> String {
    let base = if cfg!(target_os = "windows") {
        format!("http://ruvie-media.localhost/item/{}", token)
    } else {
        format!("ruvie-media://localhost/item/{}", token)
    };
    match sub_path.filter(|s| !s.is_empty()) {
        Some(sub) => {
            let encoded: Vec<String> = sub
                .trim_start_matches('/')
                .split('/')
                .filter(|seg| !seg.is_empty())
                .map(percent_encode_path_segment)
                .collect();
            if encoded.is_empty() {
                base
            } else {
                format!("{}/{}", base, encoded.join("/"))
            }
        }
        None => base,
    }
}

const MAX_PNG_EXPORT_BYTES: usize = 25 * 1024 * 1024;
const PNG_MAGIC: &[u8; 8] = b"\x89PNG\r\n\x1a\n";

/// Validates PNG magic bytes + size bounds and writes the exported screenshot atomically to an absolute `.png` path.
pub fn save_png_export(path: &str, png_bytes: &[u8]) -> CoreResult<()> {
    if png_bytes.len() < PNG_MAGIC.len() || png_bytes.len() > MAX_PNG_EXPORT_BYTES {
        return Err(CoreError::InvalidInput(
            "Image data size is out of bounds".to_string(),
        ));
    }
    if &png_bytes[..8] != PNG_MAGIC {
        return Err(CoreError::InvalidInput(
            "Only valid PNG image data can be saved".to_string(),
        ));
    }
    let target = PathBuf::from(path.trim());
    if !target.is_absolute() {
        return Err(CoreError::InvalidInput(
            "Saved screenshot path must be an absolute path".to_string(),
        ));
    }
    if std::fs::symlink_metadata(&target).is_ok_and(|m| m.file_type().is_symlink()) {
        return Err(CoreError::InvalidInput(
            "Cannot overwrite a symbolic link".to_string(),
        ));
    }
    let ext = target
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if ext != "png" {
        return Err(CoreError::InvalidInput(
            "Saved screenshot or page file must end with .png".to_string(),
        ));
    }
    let parent = target.parent().ok_or_else(|| {
        CoreError::InvalidInput("Saved path must have a valid folder".to_string())
    })?;
    if !parent.is_dir() {
        return Err(CoreError::SourceUnavailable(
            "Destination folder does not exist".to_string(),
        ));
    }
    let tmp = parent.join(format!(".ruvie_export_{}.tmp.png", Uuid::new_v4()));
    if let Err(err) = std::fs::write(&tmp, png_bytes) {
        let _ = std::fs::remove_file(&tmp);
        return Err(err.into());
    }
    if let Err(err) = std::fs::rename(&tmp, &target) {
        let _ = std::fs::remove_file(&tmp);
        return Err(err.into());
    }
    Ok(())
}

/// Resolves local sidecar or MP4 `chpl` chapters without allocating scoped media tokens.
pub fn resolve_source_chapters(
    db: &Database,
    source_id: &str,
) -> CoreResult<(MediaSource, Vec<VideoChapter>)> {
    let source = db
        .get_source(source_id)?
        .ok_or_else(|| CoreError::SourceUnavailable("Playback source not found".to_string()))?;
    if !source.allow_play {
        return Err(CoreError::DownloadNotAllowed(
            "Playback is not permitted for this source".to_string(),
        ));
    }
    let chapters = match source.source_kind {
        SourceKind::LocalVideo => {
            let p = Path::new(&source.locator);
            let sidecar = parse_sidecar_chapters(p);
            if sidecar.is_empty() {
                parse_mp4_chapters(p)
            } else {
                sidecar
            }
        }
        SourceKind::LocalHls => parse_sidecar_chapters(Path::new(&source.locator)),
        _ => Vec::new(),
    };
    Ok((source, chapters))
}

/// Resolves an opaque DB `source_id` into a safe `PlaybackDescriptor` using scoped tokens.
pub fn resolve_playback_descriptor(
    db: &Database,
    registry: &ScopedMediaRegistry,
    subtitle_cache_dir: &Path,
    source_id: &str,
) -> CoreResult<PlaybackDescriptor> {
    let source = db
        .get_source(source_id)?
        .ok_or_else(|| CoreError::SourceUnavailable("Playback source not found".to_string()))?;

    if !source.allow_play {
        return Err(CoreError::DownloadNotAllowed(
            "Playback is not permitted for this source".to_string(),
        ));
    }

    let (media_token, stream_url, mime_type, is_hls, is_offline, local_video_path) = match source
        .source_kind
    {
        SourceKind::LocalVideo => {
            let path = Path::new(&source.locator);
            if !path.is_file() {
                let _ = db.set_source_missing(&source.id, true);
                return Err(CoreError::SourceUnavailable(
                        "Local video file is missing or was moved. Use Relink File to restore playback."
                            .to_string(),
                    ));
            }
            let (token, mime) = registry.register_file(path)?;
            let url = build_scoped_scheme_url(&token, None);
            (token, url, mime, false, true, Some(path.to_path_buf()))
        }
        SourceKind::LocalHls => {
            let manifest_path = Path::new(&source.locator);
            if !manifest_path.is_file() {
                let _ = db.set_source_missing(&source.id, true);
                return Err(CoreError::SourceUnavailable(
                    "Local HLS manifest is missing. Relink or re-download to restore playback."
                        .to_string(),
                ));
            }
            let parent = manifest_path.parent().ok_or_else(|| {
                CoreError::SourceUnavailable("Invalid local HLS manifest directory".to_string())
            })?;
            let filename = manifest_path
                .file_name()
                .and_then(|n| n.to_str())
                .ok_or_else(|| {
                    CoreError::SourceUnavailable("Invalid local HLS manifest name".to_string())
                })?
                .to_string();
            let token = registry.register_directory(parent, Some(filename.clone()))?;
            let url = build_scoped_scheme_url(&token, Some(&filename));
            (
                token,
                url,
                "application/vnd.apple.mpegurl".to_string(),
                true,
                true,
                Some(manifest_path.to_path_buf()),
            )
        }
        SourceKind::AuthorizedHttpsVideo => {
            let mime = source
                .mime_type
                .clone()
                .unwrap_or_else(|| "video/mp4".to_string());
            (
                source.id.clone(),
                source.locator.clone(),
                mime,
                false,
                false,
                None,
            )
        }
        SourceKind::AuthorizedHttpsHls => (
            source.id.clone(),
            source.locator.clone(),
            "application/vnd.apple.mpegurl".to_string(),
            true,
            false,
            None,
        ),
        SourceKind::LocalCbz | SourceKind::LocalMangaDir | SourceKind::AuthorizedHttpsChapter => {
            return Err(CoreError::UnsupportedFormat(
                "Manga sources must be opened in the Manga Reader, not the Video Player"
                    .to_string(),
            ));
        }
    };

    let video_stem = local_video_path
        .as_deref()
        .and_then(|p| p.file_stem())
        .and_then(|s| s.to_str())
        .unwrap_or("video");

    let mut seen_sub_paths: HashSet<PathBuf> = HashSet::new();
    let mut subtitles = Vec::new();

    if let Some(ref sub_path) = source.subtitle_locator {
        let raw_path = Path::new(sub_path);
        if raw_path.is_file() {
            if let Ok(canon) = std::fs::canonicalize(raw_path) {
                if seen_sub_paths.insert(canon.clone()) {
                    if let Ok(vtt_path) = ensure_vtt_cache_file(&canon, subtitle_cache_dir) {
                        if let Ok((sub_tok, _)) = registry.register_file(&vtt_path) {
                            let (lang, label) =
                                parse_subtitle_language_and_label(&canon, video_stem);
                            subtitles.push(SubtitleTrack {
                                id: sub_tok.clone(),
                                label,
                                language: lang,
                                media_url: build_scoped_scheme_url(&sub_tok, None),
                            });
                        }
                    }
                }
            }
        }
    }

    if let Some(ref vid_path) = local_video_path {
        for sidecar in discover_sidecar_subtitles(vid_path) {
            if !seen_sub_paths.insert(sidecar.clone()) {
                continue;
            }
            if let Ok(vtt_path) = ensure_vtt_cache_file(&sidecar, subtitle_cache_dir) {
                if let Ok((sub_tok, _)) = registry.register_file(&vtt_path) {
                    let (lang, label) = parse_subtitle_language_and_label(&sidecar, video_stem);
                    subtitles.push(SubtitleTrack {
                        id: sub_tok.clone(),
                        label,
                        language: lang,
                        media_url: build_scoped_scheme_url(&sub_tok, None),
                    });
                }
            }
        }
    }

    let mut chapters = Vec::new();
    if let Some(ref vid_path) = local_video_path {
        chapters = parse_sidecar_chapters(vid_path);
        if chapters.is_empty() && matches!(source.source_kind, SourceKind::LocalVideo) {
            chapters = parse_mp4_chapters(vid_path);
        }
    }

    let progress = db.get_watch_progress(&source.media_item_id, source.episode_id.as_deref())?;
    let (resume_position_seconds, duration_seconds) = match progress {
        Some(p) if !p.completed => (p.position_seconds, p.duration_seconds),
        Some(p) => (0.0, p.duration_seconds),
        None => (0.0, 0.0),
    };

    Ok(PlaybackDescriptor {
        source_id: source.id,
        media_item_id: source.media_item_id,
        episode_id: source.episode_id,
        media_token,
        stream_url,
        mime_type,
        is_hls,
        is_offline,
        subtitles,
        chapters,
        resume_position_seconds,
        duration_seconds,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorCode;
    use crate::providers::source::{ImportVideoRequest, SourceService};
    use std::sync::Arc;

    #[test]
    fn resolves_local_video_with_vtt_and_resume_position_and_flags_missing() {
        let tmp = tempfile::tempdir().unwrap();
        let mp4 = tmp.path().join("ep1.mp4");
        let vtt = tmp.path().join("ep1.vtt");
        std::fs::write(&mp4, b"mp4-content").unwrap();
        std::fs::write(&vtt, b"WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nLine 1\n").unwrap();

        let db = Arc::new(Database::open_in_memory().unwrap());
        let src_svc = SourceService::new(db.clone());
        let reg = ScopedMediaRegistry::new();

        let imported = src_svc
            .import_local_video(ImportVideoRequest {
                file_path: mp4.to_string_lossy().to_string(),
                media_item_id: None,
                title: Some("Show".to_string()),
                kind: Some(crate::domain::MediaKind::Series),
                genres: None,
                release_year: None,
                episode_label: Some("S01E01".to_string()),
                episode_title: Some("Pilot".to_string()),
                subtitle_path: Some(vtt.to_string_lossy().to_string()),
            })
            .unwrap();

        db.save_watch_progress(
            &imported.media_item.id,
            imported.source.episode_id.as_deref(),
            22.5,
            120.0,
            None,
        )
        .unwrap();

        let sub_cache = tmp.path().join("sub_cache");
        let desc = resolve_playback_descriptor(&db, &reg, &sub_cache, &imported.source.id).unwrap();
        assert!(desc.is_offline);
        assert!(!desc.is_hls);
        assert_eq!(desc.subtitles.len(), 1);
        assert!((desc.resume_position_seconds - 22.5).abs() < 0.01);
        assert!(desc.stream_url.contains("/item/"));
        assert!(
            !desc.stream_url.contains("ep1.mp4"),
            "URL must use opaque token, not raw path"
        );

        // Delete file -> playback descriptor reports SOURCE_UNAVAILABLE & marks file_missing
        std::fs::remove_file(&mp4).unwrap();
        let err =
            resolve_playback_descriptor(&db, &reg, &sub_cache, &imported.source.id).unwrap_err();
        assert_eq!(err.code(), ErrorCode::SourceUnavailable);
        assert!(
            db.get_source(&imported.source.id)
                .unwrap()
                .unwrap()
                .file_missing
        );
    }

    #[test]
    fn converts_attached_srt_and_auto_discovers_sidecar_subtitles() {
        let tmp = tempfile::tempdir().unwrap();
        let mp4 = tmp.path().join("anime_ep01.mp4");
        let en_srt = tmp.path().join("anime_ep01.en.srt");
        let ja_vtt = tmp.path().join("anime_ep01.ja.vtt");
        std::fs::write(&mp4, b"mp4").unwrap();
        std::fs::write(&en_srt, "1\n00:00:00,000 --> 00:00:02,000\nEnglish line\n").unwrap();
        std::fs::write(&ja_vtt, "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\n日本語\n").unwrap();

        let db = Arc::new(Database::open_in_memory().unwrap());
        let src_svc = SourceService::new(db.clone());
        let reg = ScopedMediaRegistry::new();
        let sub_cache = tmp.path().join("sub_cache");

        let imported = src_svc
            .import_local_video(ImportVideoRequest {
                file_path: mp4.to_string_lossy().to_string(),
                media_item_id: None,
                title: Some("Anime Ep 1".to_string()),
                kind: Some(crate::domain::MediaKind::Anime),
                genres: None,
                release_year: None,
                episode_label: Some("E01".to_string()),
                episode_title: None,
                subtitle_path: Some(en_srt.to_string_lossy().to_string()),
            })
            .unwrap();

        let desc = resolve_playback_descriptor(&db, &reg, &sub_cache, &imported.source.id).unwrap();
        assert_eq!(desc.subtitles.len(), 2);
        assert!(desc.subtitles.iter().any(|t| t.language == "en"));
        assert!(desc.subtitles.iter().any(|t| t.language == "ja"));
    }
}
