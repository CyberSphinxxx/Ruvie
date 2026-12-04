use std::cmp::Ordering;
use std::collections::HashMap;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::db::catalog::NewMediaItem;
use crate::db::Database;
use crate::domain::{
    now_utc_iso, MediaItem, MediaKind, MediaOrigin, MediaSource, ReaderSeriesPrefs, SourceKind,
};
use crate::downloads::detect_image_magic;
use crate::error::{CoreError, CoreResult};
use crate::media::{
    build_scoped_scheme_url,
    comic_info::{parse_comic_info_xml, ComicInfoMetadata},
    ScopedMediaRegistry,
};
use crate::providers::ImportResult;

const MAX_MANGA_PAGES: usize = 1000;
const MAX_SINGLE_PAGE_BYTES: u64 = 25 * 1024 * 1024;
const MAX_TOTAL_CHAPTER_BYTES: u64 = 500 * 1024 * 1024;
const MAX_COMPRESSION_RATIO: u64 = 100;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportMangaRequest {
    pub path: String,
    pub media_item_id: Option<String>,
    pub title: Option<String>,
    pub chapter_label: Option<String>,
    pub chapter_title: Option<String>,
    pub genres: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MangaPage {
    pub index: usize,
    pub name: String,
    pub image_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MangaChapterNavItem {
    pub chapter_id: String,
    pub source_id: Option<String>,
    pub chapter_label: String,
    pub title: Option<String>,
    pub completed: bool,
    pub page_index: i32,
    pub total_pages: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MangaChapterView {
    pub source_id: String,
    pub media_item_id: String,
    pub chapter_id: String,
    pub media_title: String,
    pub chapter_label: String,
    pub pages: Vec<MangaPage>,
    pub resume_page_index: i32,
    pub is_offline: bool,
    pub prev_source_id: Option<String>,
    pub next_source_id: Option<String>,
    #[serde(default)]
    pub chapters: Vec<MangaChapterNavItem>,
    pub comic_info: Option<ComicInfoMetadata>,
    #[serde(default)]
    pub double_page_indices: Vec<usize>,
}

fn read_comic_info_from_dir(dir: &Path) -> Option<ComicInfoMetadata> {
    let entries = std::fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let p = entry.path();
        if let Ok(meta) = std::fs::symlink_metadata(&p) {
            if meta.file_type().is_symlink() || !meta.is_file() || meta.len() > 512 * 1024 {
                continue;
            }
            if p.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.eq_ignore_ascii_case("ComicInfo.xml"))
            {
                if let Ok(xml) = std::fs::read_to_string(&p) {
                    return Some(parse_comic_info_xml(&xml));
                }
            }
        }
    }
    None
}

fn read_comic_info_from_cbz(cbz_path: &Path) -> Option<ComicInfoMetadata> {
    let file = std::fs::File::open(cbz_path).ok()?;
    let mut archive = zip::ZipArchive::new(file).ok()?;
    for i in 0..archive.len() {
        let entry = archive.by_index(i).ok()?;
        if entry.is_dir() || entry.size() > 512 * 1024 || entry.enclosed_name().is_none() {
            continue;
        }
        let name = entry.name();
        let file_name = Path::new(name).file_name().and_then(|n| n.to_str());
        if file_name.is_some_and(|n| n.eq_ignore_ascii_case("ComicInfo.xml")) {
            let mut buf = Vec::new();
            if entry.take(512 * 1024 + 1).read_to_end(&mut buf).is_ok() {
                if let Ok(xml) = String::from_utf8(buf) {
                    return Some(parse_comic_info_xml(&xml));
                }
            }
        }
    }
    None
}

#[derive(Debug, PartialEq, Eq)]
enum NatPart {
    Text(String),
    Num(u64),
}

fn natural_parts(s: &str) -> Vec<NatPart> {
    let mut parts = Vec::new();
    let mut chars = s.chars().peekable();
    while let Some(&c) = chars.peek() {
        if c.is_ascii_digit() {
            let mut num_str = String::new();
            while let Some(&d) = chars.peek() {
                if d.is_ascii_digit() {
                    num_str.push(d);
                    chars.next();
                } else {
                    break;
                }
            }
            let n = num_str.parse::<u64>().unwrap_or(u64::MAX);
            parts.push(NatPart::Num(n));
        } else {
            let mut txt = String::new();
            while let Some(&t) = chars.peek() {
                if !t.is_ascii_digit() {
                    txt.push(t.to_ascii_lowercase());
                    chars.next();
                } else {
                    break;
                }
            }
            parts.push(NatPart::Text(txt));
        }
    }
    parts
}

pub fn natural_cmp(a: &str, b: &str) -> Ordering {
    let pa = natural_parts(a);
    let pb = natural_parts(b);
    for (xa, xb) in pa.iter().zip(pb.iter()) {
        let ord = match (xa, xb) {
            (NatPart::Num(na), NatPart::Num(nb)) => na.cmp(nb),
            (NatPart::Text(ta), NatPart::Text(tb)) => ta.cmp(tb),
            (NatPart::Num(_), NatPart::Text(_)) => Ordering::Less,
            (NatPart::Text(_), NatPart::Num(_)) => Ordering::Greater,
        };
        if ord != Ordering::Equal {
            return ord;
        }
    }
    pa.len().cmp(&pb.len()).then_with(|| a.cmp(b))
}

fn is_supported_image_ext(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .as_deref(),
        Some("png" | "jpg" | "jpeg" | "webp" | "gif" | "avif")
    )
}

/// Validates and lists naturally-sorted image filenames in a local folder (no symlinks escaping root).
pub fn index_manga_directory(dir: &Path) -> CoreResult<Vec<String>> {
    let root = std::fs::canonicalize(dir)
        .map_err(|_| CoreError::SourceUnavailable("Manga folder not found on disk".to_string()))?;
    if !root.is_dir() {
        return Err(CoreError::InvalidInput(
            "Path is not a directory".to_string(),
        ));
    }

    let mut names = Vec::new();
    for entry in std::fs::read_dir(&root)? {
        let entry = entry?;
        let path = entry.path();
        let meta = std::fs::symlink_metadata(&path)?;
        if meta.file_type().is_symlink() {
            continue;
        }
        if !meta.is_file() || !is_supported_image_ext(&path) {
            continue;
        }
        if meta.len() == 0 || meta.len() > MAX_SINGLE_PAGE_BYTES {
            return Err(CoreError::InvalidInput(
                "Manga image file is empty or exceeds size limit".to_string(),
            ));
        }
        if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
            names.push(name.to_string());
        }
        if names.len() > MAX_MANGA_PAGES {
            return Err(CoreError::InvalidInput(
                "Manga folder exceeds maximum page limit (1000)".to_string(),
            ));
        }
    }

    if names.is_empty() {
        return Err(CoreError::UnsupportedFormat(
            "Selected folder contains no supported manga image pages (.png, .jpg, .webp, .gif, .avif)"
                .to_string(),
        ));
    }

    names.sort_by(|a, b| natural_cmp(a, b));
    Ok(names)
}

static CBZ_EXTRACT_LOCKS: OnceLock<Mutex<HashMap<String, Arc<Mutex<()>>>>> = OnceLock::new();

fn cbz_extract_lock_for(key: &str) -> Arc<Mutex<()>> {
    let map_lock = CBZ_EXTRACT_LOCKS.get_or_init(|| Mutex::new(HashMap::new()));
    let mut map = map_lock.lock().unwrap_or_else(|e| e.into_inner());
    if map.len() > 256 {
        map.retain(|_, v| Arc::strong_count(v) > 1);
    }
    map.entry(key.to_string())
        .or_insert_with(|| Arc::new(Mutex::new(())))
        .clone()
}

/// Removes orphaned temporary `probe_*` and `*.staging_*` directories left by interrupted operations.
pub fn prune_orphaned_manga_temp_dirs(manga_cache_dir: &Path) {
    let Ok(entries) = std::fs::read_dir(manga_cache_dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if (name_str.starts_with("probe_") || name_str.contains(".staging_"))
            && entry.path().is_dir()
        {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}

fn has_windows_drive_prefix(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
}

/// Safely extracts valid raster image pages from a CBZ archive into `extract_dir`.
/// Strictly rejects Zip Slip traversal (`..`, absolute paths, drive letters), symlinks,
/// zip bombs, oversized pages, and archives with zero valid image pages.
pub fn extract_cbz_safely(cbz_path: &Path, extract_dir: &Path) -> CoreResult<Vec<String>> {
    let file = std::fs::File::open(cbz_path)
        .map_err(|_| CoreError::SourceUnavailable("CBZ archive not found on disk".to_string()))?;
    let mut archive = zip::ZipArchive::new(file).map_err(|_| {
        CoreError::UnsupportedFormat("Invalid or corrupted CBZ/ZIP archive".to_string())
    })?;

    let mut candidate_indices: Vec<(String, usize)> = Vec::new();
    let mut total_uncompressed: u64 = 0;

    for i in 0..archive.len() {
        let entry = archive
            .by_index(i)
            .map_err(|_| CoreError::UnsupportedFormat("Failed to inspect CBZ entry".to_string()))?;
        let raw_name = entry.name().to_string();

        // Reject Zip Slip traversal, absolute paths, drive letters, null bytes, non-normal components
        let valid_components = entry.enclosed_name().is_some_and(|enclosed| {
            enclosed
                .components()
                .all(|comp| matches!(comp, Component::Normal(_)))
        });
        if raw_name.contains('\0')
            || raw_name.starts_with('/')
            || raw_name.starts_with('\\')
            || has_windows_drive_prefix(&raw_name)
            || !valid_components
        {
            return Err(CoreError::InvalidInput(
                "Malicious archive rejected: path traversal entry detected in CBZ".to_string(),
            ));
        }

        // Reject POSIX symlinks stored in zip
        if let Some(mode) = entry.unix_mode() {
            if (mode & 0o170000) == 0o120000 {
                return Err(CoreError::InvalidInput(
                    "Malicious archive rejected: symlink entry detected in CBZ".to_string(),
                ));
            }
        }

        if entry.is_dir() {
            continue;
        }
        if raw_name.starts_with("__MACOSX/") || raw_name.contains("/._") {
            continue;
        }

        let entry_path = Path::new(&raw_name);
        if !is_supported_image_ext(entry_path) {
            continue;
        }

        let uncomp = entry.size();
        let comp = entry.compressed_size().max(1);
        if uncomp > MAX_SINGLE_PAGE_BYTES {
            return Err(CoreError::InvalidInput(
                "CBZ page exceeds maximum allowed per-page size (25 MiB)".to_string(),
            ));
        }
        if uncomp > 10 * 1024 * 1024 && (uncomp / comp) > MAX_COMPRESSION_RATIO {
            return Err(CoreError::InvalidInput(
                "Malicious archive rejected: suspicious compression ratio (zip bomb guard)"
                    .to_string(),
            ));
        }
        total_uncompressed = total_uncompressed.saturating_add(uncomp);
        if total_uncompressed > MAX_TOTAL_CHAPTER_BYTES {
            return Err(CoreError::InvalidInput(
                "CBZ chapter exceeds maximum total uncompressed size (500 MiB)".to_string(),
            ));
        }

        candidate_indices.push((raw_name, i));
        if candidate_indices.len() > MAX_MANGA_PAGES {
            return Err(CoreError::InvalidInput(
                "CBZ archive exceeds maximum page count (1000)".to_string(),
            ));
        }
    }

    if candidate_indices.is_empty() {
        return Err(CoreError::UnsupportedFormat(
            "CBZ archive contains no supported manga image pages".to_string(),
        ));
    }

    candidate_indices.sort_by(|a, b| natural_cmp(&a.0, &b.0));

    // Extract cleanly into a temporary staging directory first so any mid-archive failure
    // never leaves partial files in `extract_dir`.
    let staging_dir = extract_dir.with_file_name(format!(
        "{}.staging_{}",
        extract_dir
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("cbz"),
        Uuid::new_v4()
    ));
    std::fs::create_dir_all(&staging_dir)?;

    let extract_res: CoreResult<Vec<String>> = (|| {
        let mut saved_names = Vec::with_capacity(candidate_indices.len());
        let mut actual_total_bytes: u64 = 0;
        for (page_idx, (_orig_name, zip_idx)) in candidate_indices.into_iter().enumerate() {
            let entry = archive
                .by_index(zip_idx)
                .map_err(|_| CoreError::UnsupportedFormat("Failed reading CBZ page".to_string()))?;
            let comp_size = entry.compressed_size().max(1);
            let remaining_budget = MAX_TOTAL_CHAPTER_BYTES.saturating_sub(actual_total_bytes);
            let read_cap = MAX_SINGLE_PAGE_BYTES.min(remaining_budget);
            let mut buf = Vec::new();
            entry
                .take(read_cap.saturating_add(1))
                .read_to_end(&mut buf)?;
            let actual_len = buf.len() as u64;
            if actual_len > MAX_SINGLE_PAGE_BYTES {
                return Err(CoreError::InvalidInput(
                    "Decompressed CBZ page exceeded size limit".to_string(),
                ));
            }
            actual_total_bytes = actual_total_bytes.saturating_add(actual_len);
            if actual_total_bytes > MAX_TOTAL_CHAPTER_BYTES {
                return Err(CoreError::InvalidInput(
                    "CBZ chapter exceeds maximum total uncompressed size (500 MiB)".to_string(),
                ));
            }
            if actual_len > 10 * 1024 * 1024 && (actual_len / comp_size) > MAX_COMPRESSION_RATIO {
                return Err(CoreError::InvalidInput(
                    "Malicious archive rejected: suspicious compression ratio (zip bomb guard)"
                        .to_string(),
                ));
            }
            let ext = detect_image_magic(&buf).ok_or_else(|| {
                CoreError::UnsupportedFormat(format!(
                    "CBZ entry #{} is not a valid image file",
                    page_idx + 1
                ))
            })?;
            let safe_name = format!("page_{:04}.{}", page_idx + 1, ext);
            std::fs::write(staging_dir.join(&safe_name), &buf)?;
            saved_names.push(safe_name);
        }
        Ok(saved_names)
    })();

    let saved_names = match extract_res {
        Ok(names) => names,
        Err(err) => {
            let _ = std::fs::remove_dir_all(&staging_dir);
            return Err(err);
        }
    };

    if extract_dir.is_dir() {
        if let Ok(existing) = index_manga_directory(extract_dir) {
            let _ = std::fs::remove_dir_all(&staging_dir);
            return Ok(existing);
        }
        let _ = std::fs::remove_dir_all(extract_dir);
    }
    if let Some(parent) = extract_dir.parent() {
        std::fs::create_dir_all(parent)?;
    }
    if let Err(err) = std::fs::rename(&staging_dir, extract_dir) {
        if extract_dir.is_dir() {
            if let Ok(existing) = index_manga_directory(extract_dir) {
                let _ = std::fs::remove_dir_all(&staging_dir);
                return Ok(existing);
            }
        }
        let _ = std::fs::remove_dir_all(&staging_dir);
        return Err(err.into());
    }

    Ok(saved_names)
}

pub fn import_local_manga(
    db: &Database,
    manga_cache_dir: &Path,
    req: ImportMangaRequest,
) -> CoreResult<ImportResult> {
    let raw = Path::new(req.path.trim());
    let canonical = std::fs::canonicalize(raw).map_err(|_| {
        CoreError::SourceUnavailable("Selected manga file or folder not found".to_string())
    })?;

    let (source_kind, mime, page_count, comic_info) = if canonical.is_dir() {
        let pages = index_manga_directory(&canonical)?;
        let ci = read_comic_info_from_dir(&canonical);
        (SourceKind::LocalMangaDir, None, pages.len() as i32, ci)
    } else if canonical.is_file() {
        let ext = canonical
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();
        if ext != "cbz" && ext != "zip" {
            return Err(CoreError::UnsupportedFormat(format!(
                "Unsupported manga archive '.{}'. Supported: .cbz archives or image folders.",
                ext
            )));
        }
        // Validate archive immediately on import into temporary staging dir
        let probe_dir = manga_cache_dir.join(format!("probe_{}", Uuid::new_v4()));
        let pages_res = extract_cbz_safely(&canonical, &probe_dir);
        let _ = std::fs::remove_dir_all(&probe_dir);
        let pages = pages_res?;
        let ci = read_comic_info_from_cbz(&canonical);
        (
            SourceKind::LocalCbz,
            Some("application/vnd.comicbook+zip".to_string()),
            pages.len() as i32,
            ci,
        )
    } else {
        return Err(CoreError::InvalidInput(
            "Selected path must be a .cbz file or folder of manga images".to_string(),
        ));
    };

    let media_item: MediaItem = if let Some(ref existing_id) = req.media_item_id {
        db.get_media_item(existing_id)?.ok_or_else(|| {
            CoreError::SourceUnavailable("Target manga entry not found".to_string())
        })?
    } else {
        let inferred_title = req
            .title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
            .or_else(|| comic_info.as_ref().and_then(|c| c.series.clone()))
            .or_else(|| comic_info.as_ref().and_then(|c| c.title.clone()))
            .unwrap_or_else(|| {
                canonical
                    .file_stem()
                    .or_else(|| canonical.file_name())
                    .and_then(|s| s.to_str())
                    .unwrap_or("Untitled Manga")
                    .replace(['_', '.'], " ")
            });
        let overview = comic_info
            .as_ref()
            .and_then(|c| c.summary.clone())
            .or_else(|| Some("Imported local manga chapter.".to_string()));
        let genres = match req.genres {
            Some(g) if !g.is_empty() => g,
            _ => comic_info
                .as_ref()
                .map(|c| c.genres.clone())
                .unwrap_or_default(),
        };
        db.upsert_media_item(&NewMediaItem {
            kind: MediaKind::Manga,
            title: inferred_title,
            original_title: None,
            overview,
            release_year: None,
            runtime_minutes: None,
            poster_url: None,
            backdrop_url: None,
            genres,
            origin: MediaOrigin::Local,
            external_ref: None,
        })?
    };

    // If ComicInfo.xml specifies Manga=Yes/YesAndRightToLeft or Manga=No and user has no series override yet, seed direction.
    if let Some(rtl_pref) = comic_info.as_ref().and_then(|c| c.is_manga_rtl) {
        if db.get_reader_series_prefs(&media_item.id)?.is_none() {
            let _ = db.upsert_reader_series_prefs(&ReaderSeriesPrefs {
                media_item_id: media_item.id.clone(),
                reading_mode: None,
                reading_direction: Some(if rtl_pref { "rtl" } else { "ltr" }.to_string()),
                fit_mode: None,
                side_padding: None,
                crop_borders: None,
                double_page_offset: None,
                split_tall_images: None,
                background_mode: None,
                color_filter: None,
                updated_at: String::new(),
            });
        }
    }

    let existing_chapters = db.get_media_details(&media_item.id)?.chapters;
    let ch_label = req
        .chapter_label
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .or_else(|| {
            comic_info
                .as_ref()
                .and_then(|c| c.number.as_deref())
                .map(|n| format!("Chapter {}", n))
        })
        .unwrap_or_else(|| format!("Chapter {}", existing_chapters.len() + 1));

    let ch_title = req
        .chapter_title
        .or_else(|| comic_info.as_ref().and_then(|c| c.title.clone()));
    let volume_label = comic_info
        .as_ref()
        .and_then(|c| c.volume.as_deref())
        .map(|v| format!("Vol. {}", v));

    let chapter = db.add_chapter(
        &media_item.id,
        volume_label,
        &ch_label,
        ch_title,
        Some(page_count),
        (existing_chapters.len() + 1) as i32,
    )?;

    let now = now_utc_iso();
    let source = MediaSource {
        id: Uuid::new_v4().to_string(),
        media_item_id: media_item.id.clone(),
        episode_id: None,
        chapter_id: Some(chapter.id),
        source_kind,
        provider_id: "local_file".to_string(),
        locator: canonical.to_string_lossy().to_string(),
        mime_type: mime,
        subtitle_locator: None,
        allow_play: true,
        allow_download: false,
        is_managed: false,
        file_missing: false,
        label: Some(ch_label),
        created_at: now.clone(),
        updated_at: now,
    };
    db.insert_source(&source)?;
    let refreshed = db.get_media_item(&media_item.id)?.unwrap_or(media_item);
    Ok(ImportResult {
        media_item: refreshed,
        source,
    })
}

/// Opens a local manga chapter (CBZ or image folder) via opaque ScopedMediaRegistry URLs.
pub fn open_manga_chapter(
    db: &Database,
    registry: &ScopedMediaRegistry,
    manga_cache_dir: &Path,
    source_id: &str,
) -> CoreResult<MangaChapterView> {
    let source = db
        .get_source(source_id)?
        .ok_or_else(|| CoreError::SourceUnavailable("Manga source not found".to_string()))?;

    let mut details = db.get_media_details(&source.media_item_id)?;
    let chapter_id = if let Some(ref cid) = source.chapter_id {
        cid.clone()
    } else {
        let fallback_label = source
            .label
            .clone()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| format!("Chapter {}", details.chapters.len() + 1));
        let created = db.add_chapter(
            &source.media_item_id,
            None,
            &fallback_label,
            None,
            None,
            (details.chapters.len() + 1) as i32,
        )?;
        db.update_source_chapter_id(&source.id, &created.id)?;
        details = db.get_media_details(&source.media_item_id)?;
        created.id
    };
    let chapter_label = details
        .chapters
        .iter()
        .find(|c| c.id == chapter_id)
        .map(|c| c.chapter_label.clone())
        .or_else(|| source.label.clone())
        .unwrap_or_else(|| "Chapter".to_string());

    let (pages_dir, page_names, comic_info): (PathBuf, Vec<String>, Option<ComicInfoMetadata>) =
        match source.source_kind {
            SourceKind::LocalMangaDir => {
                let dir = PathBuf::from(&source.locator);
                if !dir.is_dir() {
                    let _ = db.set_source_missing(&source.id, true);
                    return Err(CoreError::SourceUnavailable(
                        "Manga chapter folder is missing on disk. Use Relink to restore."
                            .to_string(),
                    ));
                }
                let names = index_manga_directory(&dir)?;
                let ci = read_comic_info_from_dir(&dir);
                (dir, names, ci)
            }
            SourceKind::LocalCbz => {
                let cbz = PathBuf::from(&source.locator);
                let Ok(meta) = std::fs::metadata(&cbz) else {
                    let _ = db.set_source_missing(&source.id, true);
                    return Err(CoreError::SourceUnavailable(
                        "CBZ archive is missing on disk. Use Relink to restore.".to_string(),
                    ));
                };
                if !meta.is_file() {
                    let _ = db.set_source_missing(&source.id, true);
                    return Err(CoreError::SourceUnavailable(
                        "CBZ archive is missing on disk. Use Relink to restore.".to_string(),
                    ));
                }
                let modified_ns = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_nanos())
                    .unwrap_or(0);
                let mut hasher = Sha256::new();
                hasher.update(source.id.as_bytes());
                hasher.update(meta.len().to_le_bytes());
                hasher.update(modified_ns.to_le_bytes());
                let fp = hex::encode(&hasher.finalize()[..6]);
                let active_dir_name = format!("{}_{}", source.id, fp);
                let per_dir_lock = cbz_extract_lock_for(&active_dir_name);
                let _extract_guard = per_dir_lock.lock().unwrap_or_else(|e| e.into_inner());
                let prefix = format!("{}_", source.id);
                if let Ok(entries) = std::fs::read_dir(manga_cache_dir) {
                    for entry in entries.flatten() {
                        let name = entry.file_name();
                        let name_str = name.to_string_lossy();
                        if name_str.starts_with(&prefix)
                            && name_str != active_dir_name
                            && !name_str.contains(".staging_")
                        {
                            let _ = std::fs::remove_dir_all(entry.path());
                        }
                    }
                }
                let extract_dir = manga_cache_dir.join(&active_dir_name);
                let names = if extract_dir.is_dir() {
                    match index_manga_directory(&extract_dir) {
                        Ok(existing) => existing,
                        Err(_) => extract_cbz_safely(&cbz, &extract_dir)?,
                    }
                } else {
                    extract_cbz_safely(&cbz, &extract_dir)?
                };
                let ci = read_comic_info_from_cbz(&cbz);
                (extract_dir, names, ci)
            }
            SourceKind::AuthorizedHttpsChapter => {
                return Err(CoreError::SourceUnavailable(
                    "Download this authorized chapter first to read its pages offline.".to_string(),
                ));
            }
            _ => {
                return Err(CoreError::UnsupportedFormat(
                    "This source is not a manga chapter".to_string(),
                ));
            }
        };

    let dir_token = registry.register_directory(&pages_dir, None)?;
    let pages: Vec<MangaPage> = page_names
        .into_iter()
        .enumerate()
        .map(|(index, name)| MangaPage {
            index,
            image_url: build_scoped_scheme_url(&dir_token, Some(&name)),
            name,
        })
        .collect();

    let progress = db.get_read_progress(&source.media_item_id, &chapter_id)?;
    let resume_page_index = progress
        .map(|p| p.page_index.min((pages.len().saturating_sub(1)) as i32))
        .unwrap_or(0);

    let mut chapter_nav = Vec::with_capacity(details.chapters.len());
    for ch in &details.chapters {
        let ch_src = details
            .sources
            .iter()
            .filter(|s| {
                s.chapter_id.as_deref() == Some(ch.id.as_str())
                    && s.allow_play
                    && !s.file_missing
                    && matches!(
                        s.source_kind,
                        SourceKind::LocalCbz | SourceKind::LocalMangaDir
                    )
            })
            .max_by_key(|s| (s.is_managed, s.updated_at.as_str()));
        let rp = db.get_read_progress(&source.media_item_id, &ch.id)?;
        chapter_nav.push(MangaChapterNavItem {
            chapter_id: ch.id.clone(),
            source_id: ch_src.map(|s| s.id.clone()),
            chapter_label: ch.chapter_label.clone(),
            title: ch.title.clone(),
            completed: rp.as_ref().is_some_and(|p| p.completed),
            page_index: rp.as_ref().map(|p| p.page_index).unwrap_or(0),
            total_pages: ch.page_count,
        });
    }

    let cur_idx = chapter_nav.iter().position(|c| c.chapter_id == chapter_id);
    let prev_source_id = cur_idx.and_then(|idx| {
        chapter_nav[..idx]
            .iter()
            .rev()
            .find_map(|c| c.source_id.clone())
    });
    let next_source_id = cur_idx.and_then(|idx| {
        chapter_nav[idx + 1..]
            .iter()
            .find_map(|c| c.source_id.clone())
    });
    let mut double_page_indices: Vec<usize> = comic_info
        .as_ref()
        .map(|c| {
            c.double_page_indices
                .iter()
                .copied()
                .filter(|&idx| idx < pages.len())
                .collect()
        })
        .unwrap_or_default();
    double_page_indices.sort_unstable();
    double_page_indices.dedup();

    Ok(MangaChapterView {
        source_id: source.id,
        media_item_id: source.media_item_id,
        chapter_id,
        media_title: details.item.title,
        chapter_label,
        pages,
        resume_page_index,
        is_offline: true,
        prev_source_id,
        next_source_id,
        chapters: chapter_nav,
        comic_info,
        double_page_indices,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::downloads::DownloadManager;
    use crate::error::ErrorCode;
    use crate::providers::UrlPolicy;
    use std::io::Write;
    use std::sync::Arc;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    fn minimal_valid_png() -> Vec<u8> {
        // Valid 1x1 PNG header + bytes accepted by detect_image_magic
        vec![
            0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, b'I', b'H',
            b'D', b'R',
        ]
    }

    #[test]
    fn natural_order_and_cbz_and_folder_reading_plus_malicious_archive_rejection() {
        let tmp = tempfile::tempdir().unwrap();
        let db = Database::open_in_memory().unwrap();
        let reg = ScopedMediaRegistry::new();
        let cache = tmp.path().join("manga_cache");
        std::fs::create_dir_all(&cache).unwrap();

        // 1. Folder import with unpadded names: page_1, page_2, page_10
        let folder = tmp.path().join("ch1_dir");
        std::fs::create_dir_all(&folder).unwrap();
        for name in ["page_10.png", "page_2.png", "page_1.png"] {
            std::fs::write(folder.join(name), minimal_valid_png()).unwrap();
        }
        let imp_dir = import_local_manga(
            &db,
            &cache,
            ImportMangaRequest {
                path: folder.to_string_lossy().to_string(),
                media_item_id: None,
                title: Some("Synthetic Manga".to_string()),
                chapter_label: Some("Ch. 1".to_string()),
                chapter_title: None,
                genres: Some(vec!["Adventure".to_string()]),
            },
        )
        .unwrap();

        let view = open_manga_chapter(&db, &reg, &cache, &imp_dir.source.id).unwrap();
        let names: Vec<&str> = view.pages.iter().map(|p| p.name.as_str()).collect();
        assert_eq!(names, vec!["page_1.png", "page_2.png", "page_10.png"]);
        assert!(view.pages[0].image_url.contains("/item/"));

        // Persist read progress and confirm resume
        db.save_read_progress(&view.media_item_id, &view.chapter_id, 1, 3, None)
            .unwrap();
        let reopened = open_manga_chapter(&db, &reg, &cache, &imp_dir.source.id).unwrap();
        assert_eq!(reopened.resume_page_index, 1);

        // 2. Malicious Zip Slip CBZ rejected cleanly
        let evil_cbz = tmp.path().join("evil.cbz");
        {
            let f = std::fs::File::create(&evil_cbz).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            let opts = zip::write::SimpleFileOptions::default();
            zw.start_file("../../escape.png", opts).unwrap();
            zw.write_all(&minimal_valid_png()).unwrap();
            zw.finish().unwrap();
        }
        let err = import_local_manga(
            &db,
            &cache,
            ImportMangaRequest {
                path: evil_cbz.to_string_lossy().to_string(),
                media_item_id: None,
                title: None,
                chapter_label: None,
                chapter_title: None,
                genres: None,
            },
        )
        .unwrap_err();
        assert_eq!(err.code(), ErrorCode::InvalidInput);

        // 3. Corrupted non-image page inside CBZ rejected cleanly
        let bad_cbz = tmp.path().join("corrupt.cbz");
        {
            let f = std::fs::File::create(&bad_cbz).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            let opts = zip::write::SimpleFileOptions::default();
            zw.start_file("page_1.png", opts).unwrap();
            zw.write_all(b"NOT_A_REAL_PNG_FILE").unwrap();
            zw.finish().unwrap();
        }
        let err_bad = import_local_manga(
            &db,
            &cache,
            ImportMangaRequest {
                path: bad_cbz.to_string_lossy().to_string(),
                media_item_id: None,
                title: None,
                chapter_label: None,
                chapter_title: None,
                genres: None,
            },
        )
        .unwrap_err();
        assert_eq!(err_bad.code(), ErrorCode::UnsupportedFormat);
    }

    #[tokio::test]
    async fn authorized_chapter_download_saves_offline_pages_and_rejects_corrupted_page() {
        let png = minimal_valid_png();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let png_clone = png.clone();
        let server = tokio::spawn(async move {
            for _ in 0..5 {
                let (mut sock, _) = listener.accept().await.unwrap();
                let mut buf = vec![0u8; 4096];
                let n = sock.read(&mut buf).await.unwrap();
                let req = String::from_utf8_lossy(&buf[..n]);
                if req.contains("/good-manifest.json") {
                    let body = r#"{"pages":["p1.png","p2.png"]}"#;
                    let r = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",
                        body.len(),
                        body
                    );
                    sock.write_all(r.as_bytes()).await.unwrap();
                } else if req.contains("/bad-manifest.json") {
                    let body = r#"{"pages":["corrupt.png"]}"#;
                    let r = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",
                        body.len(),
                        body
                    );
                    sock.write_all(r.as_bytes()).await.unwrap();
                } else if req.contains("/corrupt.png") {
                    let body = b"CORRUPTED_BYTES";
                    let r = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nConnection: close\r\nContent-Length: {}\r\n\r\n",
                        body.len()
                    );
                    sock.write_all(r.as_bytes()).await.unwrap();
                    sock.write_all(body).await.unwrap();
                } else {
                    let r = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nConnection: close\r\nContent-Length: {}\r\n\r\n",
                        png_clone.len()
                    );
                    sock.write_all(r.as_bytes()).await.unwrap();
                    sock.write_all(&png_clone).await.unwrap();
                }
            }
        });

        let tmp = tempfile::tempdir().unwrap();
        let db = Arc::new(Database::open_in_memory().unwrap());
        let reg = ScopedMediaRegistry::new();
        let item = db
            .upsert_media_item(&NewMediaItem {
                kind: MediaKind::Manga,
                title: "Open Manga".to_string(),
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
        let ch1 = db
            .add_chapter(&item.id, None, "Ch. 1", None, Some(2), 1)
            .unwrap();
        let ch2 = db
            .add_chapter(&item.id, None, "Ch. 2", None, Some(1), 2)
            .unwrap();

        let now = now_utc_iso();
        db.insert_source(&MediaSource {
            id: "ch-src-good".to_string(),
            media_item_id: item.id.clone(),
            episode_id: None,
            chapter_id: Some(ch1.id.clone()),
            source_kind: SourceKind::AuthorizedHttpsChapter,
            provider_id: "authorized_https".to_string(),
            locator: format!("http://{}/good-manifest.json", addr),
            mime_type: Some("application/json".to_string()),
            subtitle_locator: None,
            allow_play: true,
            allow_download: true,
            is_managed: false,
            file_missing: false,
            label: Some("Ch. 1".to_string()),
            created_at: now.clone(),
            updated_at: now.clone(),
        })
        .unwrap();
        db.insert_source(&MediaSource {
            id: "ch-src-bad".to_string(),
            media_item_id: item.id.clone(),
            episode_id: None,
            chapter_id: Some(ch2.id.clone()),
            source_kind: SourceKind::AuthorizedHttpsChapter,
            provider_id: "authorized_https".to_string(),
            locator: format!("http://{}/bad-manifest.json", addr),
            mime_type: Some("application/json".to_string()),
            subtitle_locator: None,
            allow_play: true,
            allow_download: true,
            is_managed: false,
            file_missing: false,
            label: Some("Ch. 2".to_string()),
            created_at: now.clone(),
            updated_at: now,
        })
        .unwrap();

        let mgr = DownloadManager::new(
            db.clone(),
            tmp.path().join("downloads"),
            2,
            UrlPolicy::loopback_for_tests(),
        );

        let j_good = mgr.enqueue("ch-src-good").unwrap();
        let mut final_good = j_good.clone();
        for _ in 0..80 {
            final_good = mgr.get_job(&j_good.id).unwrap().unwrap();
            if final_good.state == crate::domain::DownloadState::Completed {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
        assert_eq!(final_good.state, crate::domain::DownloadState::Completed);
        assert_eq!(final_good.completed_units, 2);

        // Open the downloaded offline chapter completely disconnected
        let offline_src = db
            .list_sources_for_media(&item.id)
            .unwrap()
            .into_iter()
            .find(|s| s.is_managed && s.source_kind == SourceKind::LocalMangaDir)
            .expect("managed offline manga chapter source registered");
        let view =
            open_manga_chapter(&db, &reg, &tmp.path().join("cache"), &offline_src.id).unwrap();
        assert_eq!(view.pages.len(), 2);
        assert!(view.is_offline);

        // Corrupted page chapter must fail cleanly
        let j_bad = mgr.enqueue("ch-src-bad").unwrap();
        let mut final_bad = j_bad.clone();
        for _ in 0..80 {
            final_bad = mgr.get_job(&j_bad.id).unwrap().unwrap();
            if final_bad.state == crate::domain::DownloadState::Failed {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
        assert_eq!(final_bad.state, crate::domain::DownloadState::Failed);

        server.await.unwrap();
    }

    #[test]
    fn comic_info_seeds_rtl_and_chapter_nav_links_prev_next() {
        let tmp = tempfile::tempdir().unwrap();
        let db = Database::open_in_memory().unwrap();
        let reg = ScopedMediaRegistry::new();
        let cache = tmp.path().join("manga_cache");

        let ch1_cbz = tmp.path().join("ch1.cbz");
        {
            let f = std::fs::File::create(&ch1_cbz).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            let opts = zip::write::SimpleFileOptions::default();
            zw.start_file("ComicInfo.xml", opts).unwrap();
            zw.write_all(
                br#"<ComicInfo><Series>Nebula Tales</Series><Number>1</Number><Manga>Yes</Manga><Pages><Page Image="1" Type="DoublePage"/></Pages></ComicInfo>"#,
            )
            .unwrap();
            zw.start_file("01.png", opts).unwrap();
            zw.write_all(&minimal_valid_png()).unwrap();
            zw.start_file("02.png", opts).unwrap();
            zw.write_all(&minimal_valid_png()).unwrap();
            zw.finish().unwrap();
        }
        let ch2_dir = tmp.path().join("ch2");
        std::fs::create_dir_all(&ch2_dir).unwrap();
        std::fs::write(ch2_dir.join("01.png"), minimal_valid_png()).unwrap();

        let imp1 = import_local_manga(
            &db,
            &cache,
            ImportMangaRequest {
                path: ch1_cbz.to_string_lossy().to_string(),
                media_item_id: None,
                title: None,
                chapter_label: None,
                chapter_title: None,
                genres: None,
            },
        )
        .unwrap();
        assert_eq!(imp1.media_item.title, "Nebula Tales");
        let prefs = db
            .get_reader_series_prefs(&imp1.media_item.id)
            .unwrap()
            .unwrap();
        assert_eq!(prefs.reading_direction.as_deref(), Some("rtl"));

        let imp2 = import_local_manga(
            &db,
            &cache,
            ImportMangaRequest {
                path: ch2_dir.to_string_lossy().to_string(),
                media_item_id: Some(imp1.media_item.id.clone()),
                title: None,
                chapter_label: Some("Chapter 2".to_string()),
                chapter_title: None,
                genres: None,
            },
        )
        .unwrap();

        let v1 = open_manga_chapter(&db, &reg, &cache, &imp1.source.id).unwrap();
        assert_eq!(v1.double_page_indices, vec![1]);
        assert_eq!(v1.prev_source_id, None);
        assert_eq!(v1.next_source_id.as_deref(), Some(imp2.source.id.as_str()));
        assert_eq!(v1.chapters.len(), 2);

        let v2 = open_manga_chapter(&db, &reg, &cache, &imp2.source.id).unwrap();
        assert_eq!(v2.prev_source_id.as_deref(), Some(imp1.source.id.as_str()));
        assert_eq!(v2.next_source_id, None);

        // Reopening same CBZ reuses warm cache directory without re-extracting
        let mut extracted_dirs: Vec<_> = std::fs::read_dir(&cache)
            .unwrap()
            .flatten()
            .map(|e| e.path())
            .collect();
        assert_eq!(extracted_dirs.len(), 1);
        let sentinel = extracted_dirs.pop().unwrap().join(".warm-cache");
        std::fs::write(&sentinel, b"1").unwrap();
        let _reopened = open_manga_chapter(&db, &reg, &cache, &imp1.source.id).unwrap();
        assert!(sentinel.is_file(), "Warm CBZ cache dir must be reused");

        // Explicit <Manga>No</Manga> seeds LTR reading direction when no series override exists
        let ltr_cbz = tmp.path().join("comic_ltr.cbz");
        {
            let f = std::fs::File::create(&ltr_cbz).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            let opts = zip::write::SimpleFileOptions::default();
            zw.start_file("ComicInfo.xml", opts).unwrap();
            zw.write_all(
                br#"<ComicInfo><Series>Western Issue</Series><Manga>No</Manga></ComicInfo>"#,
            )
            .unwrap();
            zw.start_file("01.png", opts).unwrap();
            zw.write_all(&minimal_valid_png()).unwrap();
            zw.finish().unwrap();
        }
        let imp_ltr = import_local_manga(
            &db,
            &cache,
            ImportMangaRequest {
                path: ltr_cbz.to_string_lossy().to_string(),
                media_item_id: None,
                title: None,
                chapter_label: None,
                chapter_title: None,
                genres: None,
            },
        )
        .unwrap();
        let ltr_prefs = db
            .get_reader_series_prefs(&imp_ltr.media_item.id)
            .unwrap()
            .unwrap();
        assert_eq!(ltr_prefs.reading_direction.as_deref(), Some("ltr"));
    }

    #[test]
    fn chapterless_sources_receive_distinct_chapters_and_prune_stale_cbz_cache() {
        let tmp = tempfile::tempdir().unwrap();
        let db = Database::open_in_memory().unwrap();
        let reg = ScopedMediaRegistry::new();
        let cache = tmp.path().join("manga_cache");
        std::fs::create_dir_all(&cache).unwrap();

        let manga = db
            .upsert_media_item(&NewMediaItem {
                kind: MediaKind::Manga,
                title: "Two Chapter Series".to_string(),
                original_title: None,
                overview: None,
                release_year: None,
                runtime_minutes: None,
                poster_url: None,
                backdrop_url: None,
                genres: vec![],
                origin: MediaOrigin::Local,
                external_ref: None,
            })
            .unwrap();

        let dir_a = tmp.path().join("dir_a");
        let dir_b = tmp.path().join("dir_b");
        std::fs::create_dir_all(&dir_a).unwrap();
        std::fs::create_dir_all(&dir_b).unwrap();
        std::fs::write(dir_a.join("01.png"), minimal_valid_png()).unwrap();
        std::fs::write(dir_b.join("01.png"), minimal_valid_png()).unwrap();

        let now = now_utc_iso();
        db.insert_source(&MediaSource {
            id: "src-a".to_string(),
            media_item_id: manga.id.clone(),
            episode_id: None,
            chapter_id: None,
            source_kind: SourceKind::LocalMangaDir,
            provider_id: "local_file".to_string(),
            locator: dir_a.to_string_lossy().to_string(),
            mime_type: None,
            subtitle_locator: None,
            allow_play: true,
            allow_download: false,
            is_managed: false,
            file_missing: false,
            label: Some("Chapter 1".to_string()),
            created_at: now.clone(),
            updated_at: now.clone(),
        })
        .unwrap();
        db.insert_source(&MediaSource {
            id: "src-b".to_string(),
            media_item_id: manga.id.clone(),
            episode_id: None,
            chapter_id: None,
            source_kind: SourceKind::LocalMangaDir,
            provider_id: "local_file".to_string(),
            locator: dir_b.to_string_lossy().to_string(),
            mime_type: None,
            subtitle_locator: None,
            allow_play: true,
            allow_download: false,
            is_managed: false,
            file_missing: false,
            label: Some("Chapter 2".to_string()),
            created_at: now.clone(),
            updated_at: now.clone(),
        })
        .unwrap();

        let v_a = open_manga_chapter(&db, &reg, &cache, "src-a").unwrap();
        let v_b = open_manga_chapter(&db, &reg, &cache, "src-b").unwrap();
        assert_ne!(v_a.chapter_id, v_b.chapter_id);
        assert_eq!(
            db.get_source("src-a").unwrap().unwrap().chapter_id,
            Some(v_a.chapter_id)
        );
        assert_eq!(
            db.get_source("src-b").unwrap().unwrap().chapter_id,
            Some(v_b.chapter_id)
        );

        // Opening a CBZ prunes older cache entries matching `{source.id}_*`
        let cbz_path = tmp.path().join("chapter.cbz");
        {
            let f = std::fs::File::create(&cbz_path).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            let opts = zip::write::SimpleFileOptions::default();
            zw.start_file("01.png", opts).unwrap();
            zw.write_all(&minimal_valid_png()).unwrap();
            zw.finish().unwrap();
        }
        let stale_dir = cache.join("src-cbz_oldhash");
        std::fs::create_dir_all(&stale_dir).unwrap();
        db.insert_source(&MediaSource {
            id: "src-cbz".to_string(),
            media_item_id: manga.id,
            episode_id: None,
            chapter_id: None,
            source_kind: SourceKind::LocalCbz,
            provider_id: "local_file".to_string(),
            locator: cbz_path.to_string_lossy().to_string(),
            mime_type: Some("application/vnd.comicbook+zip".to_string()),
            subtitle_locator: None,
            allow_play: true,
            allow_download: false,
            is_managed: false,
            file_missing: false,
            label: Some("Chapter 3".to_string()),
            created_at: now.clone(),
            updated_at: now,
        })
        .unwrap();
        let _ = open_manga_chapter(&db, &reg, &cache, "src-cbz").unwrap();
        assert!(
            !stale_dir.exists(),
            "Stale CBZ cache directory must be pruned"
        );

        // Benign chapter titles containing ':' or '...' inside CBZ must be accepted
        let titled_cbz = tmp.path().join("rezero.cbz");
        {
            let f = std::fs::File::create(&titled_cbz).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            let opts = zip::write::SimpleFileOptions::default();
            zw.start_file("Re:Zero - 01.png", opts).unwrap();
            zw.write_all(&minimal_valid_png()).unwrap();
            zw.start_file("Wait... What.png", opts).unwrap();
            zw.write_all(&minimal_valid_png()).unwrap();
            zw.finish().unwrap();
        }
        let imp_titled = import_local_manga(
            &db,
            &cache,
            ImportMangaRequest {
                path: titled_cbz.to_string_lossy().to_string(),
                media_item_id: None,
                title: Some("Benign Punctuation".to_string()),
                chapter_label: Some("Ch. 1".to_string()),
                chapter_title: None,
                genres: None,
            },
        )
        .unwrap();
        let view_titled = open_manga_chapter(&db, &reg, &cache, &imp_titled.source.id).unwrap();
        assert_eq!(view_titled.pages.len(), 2);
    }
}
