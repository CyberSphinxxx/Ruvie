use std::path::Path;

use crate::db::Database;
use crate::domain::{MediaSource, StorageSummary};
use crate::error::CoreResult;
use crate::AppPaths;

fn dir_size_bytes(dir: &Path) -> u64 {
    if !dir.exists() {
        return 0;
    }
    let mut total = 0u64;
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = std::fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            total = total.saturating_add(dir_size_bytes(&path));
        } else if meta.is_file() {
            total = total.saturating_add(meta.len());
        }
    }
    total
}

pub fn compute_storage_summary(paths: &AppPaths, db: &Database) -> CoreResult<StorageSummary> {
    let managed_video_bytes = dir_size_bytes(&paths.downloads_dir.join("videos"));
    let managed_manga_bytes = dir_size_bytes(&paths.downloads_dir.join("manga"));

    let mut database_bytes = std::fs::metadata(&paths.db_path)
        .map(|m| m.len())
        .unwrap_or(0);
    for suffix in ["-wal", "-shm"] {
        let side = format!("{}{}", paths.db_path.to_string_lossy(), suffix);
        database_bytes =
            database_bytes.saturating_add(std::fs::metadata(side).map(|m| m.len()).unwrap_or(0));
    }

    let managed_download_count: usize = {
        let conn = db.conn();
        let cnt: i64 = conn.query_row(
            "SELECT COUNT(*) FROM downloads WHERE state = 'completed'",
            [],
            |r| r.get(0),
        )?;
        cnt.max(0) as usize
    };

    let missing_sources = list_missing_local_sources(db)?;

    Ok(StorageSummary {
        app_data_dir: paths.app_data_dir.to_string_lossy().to_string(),
        downloads_dir: paths.downloads_dir.to_string_lossy().to_string(),
        managed_video_bytes,
        managed_manga_bytes,
        database_bytes,
        total_managed_bytes: managed_video_bytes
            .saturating_add(managed_manga_bytes)
            .saturating_add(database_bytes),
        managed_download_count,
        missing_source_count: missing_sources.len(),
    })
}

pub fn list_missing_local_sources(db: &Database) -> CoreResult<Vec<MediaSource>> {
    let locals = db.list_all_local_sources()?;
    let mut missing = Vec::new();
    for mut src in locals {
        let exists = Path::new(&src.locator).exists();
        if exists == src.file_missing {
            let _ = db.set_source_missing(&src.id, !exists);
            src.file_missing = !exists;
        }
        if !exists {
            missing.push(src);
        }
    }
    Ok(missing)
}
