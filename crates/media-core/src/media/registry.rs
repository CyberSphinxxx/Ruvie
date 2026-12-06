use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, RwLock};

use uuid::Uuid;

use crate::error::{CoreError, CoreResult};

const MAX_SCOPED_ENTRIES: usize = 256;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ScopedTarget {
    SingleFile {
        path: PathBuf,
        mime_type: String,
    },
    /// Directory scope used for local HLS VOD manifests + segments or extracted manga chapter pages.
    Directory {
        root: PathBuf,
        entry_file: Option<String>,
    },
}

#[derive(Debug)]
struct RegistryEntry {
    target: ScopedTarget,
    last_used: AtomicU64,
}

impl RegistryEntry {
    fn new(target: ScopedTarget, tick: u64) -> Self {
        Self {
            target,
            last_used: AtomicU64::new(tick),
        }
    }
}

/// Maps opaque runtime tokens to strictly verified local files or directories.
/// Never accepts arbitrary filesystem paths from the WebView.
#[derive(Clone, Default)]
pub struct ScopedMediaRegistry {
    entries: Arc<RwLock<HashMap<String, RegistryEntry>>>,
    counter: Arc<AtomicU64>,
}

impl ScopedMediaRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    fn next_tick(&self) -> u64 {
        self.counter.fetch_add(1, Ordering::Relaxed) + 1
    }

    fn insert_or_reuse(&self, target: ScopedTarget) -> String {
        let tick = self.next_tick();
        let mut guard = self.entries.write().unwrap_or_else(|e| e.into_inner());
        if let Some((existing_token, entry)) = guard.iter().find(|(_, e)| e.target == target) {
            entry.last_used.store(tick, Ordering::Relaxed);
            return existing_token.clone();
        }
        while guard.len() >= MAX_SCOPED_ENTRIES {
            if let Some(evict_key) = guard
                .iter()
                .min_by_key(|(_, e)| e.last_used.load(Ordering::Relaxed))
                .map(|(k, _)| k.clone())
            {
                guard.remove(&evict_key);
            } else {
                break;
            }
        }
        let token = Uuid::new_v4().to_string();
        guard.insert(token.clone(), RegistryEntry::new(target, tick));
        token
    }

    pub fn register_file(&self, path: &Path) -> CoreResult<(String, String)> {
        let canonical = std::fs::canonicalize(path).map_err(|_| {
            CoreError::SourceUnavailable("Media file not found on disk".to_string())
        })?;
        if !canonical.is_file() {
            return Err(CoreError::InvalidInput(
                "Selected path is not a file".to_string(),
            ));
        }
        let mime = detect_allowed_mime(&canonical)?;
        let token = self.insert_or_reuse(ScopedTarget::SingleFile {
            path: canonical,
            mime_type: mime.clone(),
        });
        Ok((token, mime))
    }

    pub fn register_directory(&self, dir: &Path, entry_file: Option<String>) -> CoreResult<String> {
        let canonical = std::fs::canonicalize(dir).map_err(|_| {
            CoreError::SourceUnavailable("Media directory not found on disk".to_string())
        })?;
        if !canonical.is_dir() {
            return Err(CoreError::InvalidInput(
                "Selected path is not a directory".to_string(),
            ));
        }
        Ok(self.insert_or_reuse(ScopedTarget::Directory {
            root: canonical,
            entry_file,
        }))
    }

    pub fn resolve(&self, token: &str, sub_path: Option<&str>) -> CoreResult<(PathBuf, String)> {
        let target = {
            let guard = self.entries.read().unwrap_or_else(|e| e.into_inner());
            guard.get(token).map(|entry| {
                entry.last_used.store(self.next_tick(), Ordering::Relaxed);
                entry.target.clone()
            })
        }
        .ok_or_else(|| {
            CoreError::SourceUnavailable("Invalid or expired media token".to_string())
        })?;

        match target {
            ScopedTarget::SingleFile { path, mime_type } => {
                if sub_path.is_some_and(|s| !s.is_empty()) {
                    return Err(CoreError::InvalidInput(
                        "Sub-paths are not allowed for single-file media tokens".to_string(),
                    ));
                }
                if !path.is_file() {
                    return Err(CoreError::SourceUnavailable(
                        "Media file is no longer accessible".to_string(),
                    ));
                }
                Ok((path, mime_type))
            }
            ScopedTarget::Directory { root, entry_file } => {
                let rel = match sub_path.filter(|s| !s.is_empty()) {
                    Some(s) => s.to_string(),
                    None => entry_file.ok_or_else(|| {
                        CoreError::InvalidInput("Missing file name for directory token".to_string())
                    })?,
                };

                validate_safe_relative_path(&rel)?;
                let candidate = root.join(&rel);
                let canonical = std::fs::canonicalize(&candidate).map_err(|_| {
                    CoreError::SourceUnavailable("Requested media resource not found".to_string())
                })?;

                if !canonical.starts_with(&root) || !canonical.is_file() {
                    return Err(CoreError::InvalidInput(
                        "Path escapes scoped media directory".to_string(),
                    ));
                }

                let mime = detect_allowed_mime(&canonical)?;
                Ok((canonical, mime))
            }
        }
    }
}

pub fn validate_safe_relative_path(rel: &str) -> CoreResult<()> {
    if rel.is_empty() || rel.contains('\0') || rel.contains('\\') {
        return Err(CoreError::InvalidInput(
            "Invalid relative media path".to_string(),
        ));
    }
    let path = Path::new(rel);
    if path.is_absolute() {
        return Err(CoreError::InvalidInput(
            "Absolute paths are rejected".to_string(),
        ));
    }
    for comp in path.components() {
        match comp {
            Component::Normal(_) => {}
            _ => {
                return Err(CoreError::InvalidInput(
                    "Path traversal segments are rejected".to_string(),
                ));
            }
        }
    }
    Ok(())
}

pub fn detect_allowed_mime(path: &Path) -> CoreResult<String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    let mime = match ext.as_str() {
        "mp4" | "m4v" => "video/mp4",
        "m4s" => "video/iso.segment",
        "aac" => "audio/aac",
        "webm" => "video/webm",
        "ts" => "video/mp2t",
        "m3u8" => "application/vnd.apple.mpegurl",
        "vtt" => "text/vtt; charset=utf-8",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "avif" => "image/avif",
        _ => {
            return Err(CoreError::UnsupportedFormat(format!(
                "Unsupported media extension '.{}'",
                ext
            )));
        }
    };
    Ok(mime.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scoped_registry_blocks_path_traversal_and_unsupported_types() {
        let tmp = tempfile::tempdir().unwrap();
        let media_dir = tmp.path().join("hls");
        std::fs::create_dir_all(&media_dir).unwrap();
        std::fs::write(media_dir.join("index.m3u8"), "#EXTM3U\n").unwrap();
        std::fs::write(tmp.path().join("secret.txt"), "topsecret").unwrap();

        let reg = ScopedMediaRegistry::new();
        let token = reg
            .register_directory(&media_dir, Some("index.m3u8".to_string()))
            .unwrap();

        let (resolved, mime) = reg.resolve(&token, None).unwrap();
        assert!(resolved.ends_with("index.m3u8"));
        assert_eq!(mime, "application/vnd.apple.mpegurl");

        assert!(reg.resolve(&token, Some("../secret.txt")).is_err());
        assert!(reg.resolve("unknown-token", None).is_err());
        assert!(reg.register_file(&tmp.path().join("secret.txt")).is_err());
    }

    #[test]
    fn scoped_registry_deduplicates_and_bounds_entries() {
        let tmp = tempfile::tempdir().unwrap();
        let reg = ScopedMediaRegistry::new();
        let first_file = tmp.path().join("file_0.mp4");
        std::fs::write(&first_file, b"0").unwrap();
        let (tok_a, _) = reg.register_file(&first_file).unwrap();
        let (tok_b, _) = reg.register_file(&first_file).unwrap();
        assert_eq!(tok_a, tok_b);

        for i in 1..=(MAX_SCOPED_ENTRIES + 10) {
            let p = tmp.path().join(format!("file_{}.mp4", i));
            std::fs::write(&p, b"x").unwrap();
            let _ = reg.register_file(&p).unwrap();
        }
        let guard = reg.entries.read().unwrap();
        assert_eq!(guard.len(), MAX_SCOPED_ENTRIES);
    }
}
