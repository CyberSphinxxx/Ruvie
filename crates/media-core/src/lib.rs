pub mod credentials;
pub mod db;
pub mod domain;
pub mod downloads;
pub mod error;
pub mod media;
pub mod novels;
pub mod providers;
pub mod sync;

use std::path::PathBuf;
use std::sync::Arc;

use credentials::{build_credential_safe_http_client, CredentialService, OsKeyringVault};
use db::Database;
use downloads::DownloadManager;
use error::CoreResult;
use media::{prune_orphaned_manga_temp_dirs, ScopedMediaRegistry};
use providers::{AniListMetadataProvider, SourceService, TmdbMetadataProvider, UrlPolicy};

#[derive(Debug, Clone)]
pub struct AppPaths {
    pub app_data_dir: PathBuf,
    pub db_path: PathBuf,
    pub downloads_dir: PathBuf,
    pub manga_cache_dir: PathBuf,
    pub subtitle_cache_dir: PathBuf,
}

impl AppPaths {
    pub fn from_root(app_data_dir: PathBuf) -> CoreResult<Self> {
        let downloads_dir = app_data_dir.join("downloads");
        let manga_cache_dir = app_data_dir.join("manga_cache");
        let subtitle_cache_dir = app_data_dir.join("subtitle_cache");
        std::fs::create_dir_all(&app_data_dir)?;
        std::fs::create_dir_all(&downloads_dir)?;
        std::fs::create_dir_all(&manga_cache_dir)?;
        std::fs::create_dir_all(&subtitle_cache_dir)?;
        Ok(Self {
            db_path: app_data_dir.join("ruvie.db"),
            app_data_dir,
            downloads_dir,
            manga_cache_dir,
            subtitle_cache_dir,
        })
    }

    pub fn default_os_paths() -> CoreResult<Self> {
        #[cfg(target_os = "windows")]
        let base = std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(".ruvie-data"))
            .join("com.ruvie.app");

        #[cfg(target_os = "macos")]
        let base = std::env::var_os("HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(".ruvie-data"))
            .join("Library")
            .join("Application Support")
            .join("com.ruvie.app");

        #[cfg(all(unix, not(target_os = "macos")))]
        let base = std::env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .or_else(|| {
                std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local").join("share"))
            })
            .unwrap_or_else(|| PathBuf::from(".ruvie-data"))
            .join("com.ruvie.app");

        Self::from_root(base)
    }
}

pub struct MediaCore {
    pub paths: AppPaths,
    pub db: Arc<Database>,
    pub http_client: reqwest::Client,
    pub media_registry: ScopedMediaRegistry,
    pub credentials: Arc<CredentialService>,
    pub tmdb: Arc<TmdbMetadataProvider>,
    pub anilist: Arc<AniListMetadataProvider>,
    pub sources: Arc<SourceService>,
    pub downloads: Arc<DownloadManager>,
    pub novels: Arc<novels::NovelService>,
}

impl MediaCore {
    pub fn new(app_data_override: Option<PathBuf>) -> CoreResult<Self> {
        let paths = match app_data_override {
            Some(dir) => AppPaths::from_root(dir)?,
            None => AppPaths::default_os_paths()?,
        };
        prune_orphaned_manga_temp_dirs(&paths.manga_cache_dir);
        let db = Arc::new(Database::open(&paths.db_path)?);
        let settings = db.get_settings().unwrap_or_default();
        let http_client = build_credential_safe_http_client();
        let media_registry = ScopedMediaRegistry::new();
        let vault = Arc::new(OsKeyringVault::default());
        let credentials = Arc::new(CredentialService::new(vault, db.clone()));
        let tmdb = Arc::new(TmdbMetadataProvider::new(credentials.clone(), db.clone()));
        let anilist = Arc::new(AniListMetadataProvider::new(db.clone()));
        let sources = Arc::new(SourceService::new(db.clone()));
        let novels = Arc::new(novels::NovelService::with_provider(
            db.clone(),
            anilist.clone(),
        ));
        let downloads = Arc::new(DownloadManager::new(
            db.clone(),
            paths.downloads_dir.clone(),
            settings.max_concurrent_downloads as usize,
            UrlPolicy::strict_https(),
        ));

        Ok(Self {
            paths,
            db,
            http_client,
            media_registry,
            credentials,
            tmdb,
            anilist,
            sources,
            downloads,
            novels,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn media_core_initializes_deterministically_offline() {
        let tmp = tempfile::tempdir().unwrap();
        let core = MediaCore::new(Some(tmp.path().to_path_buf())).unwrap();
        assert!(core.paths.db_path.exists());
        assert!(core.paths.downloads_dir.is_dir());
        assert!(core.paths.manga_cache_dir.is_dir());
        assert!(core.paths.subtitle_cache_dir.is_dir());
        assert_eq!(core.db.schema_version(), 8);
    }
}
