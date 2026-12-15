use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MediaKind {
    Movie,
    Series,
    Anime,
    Manga,
}

impl MediaKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Movie => "movie",
            Self::Series => "series",
            Self::Anime => "anime",
            Self::Manga => "manga",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "movie" => Some(Self::Movie),
            "series" | "tv" => Some(Self::Series),
            "anime" => Some(Self::Anime),
            "manga" => Some(Self::Manga),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MediaOrigin {
    Local,
    Tmdb,
    Anilist,
    AuthorizedUrl,
}

impl MediaOrigin {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Local => "local",
            Self::Tmdb => "tmdb",
            Self::Anilist => "anilist",
            Self::AuthorizedUrl => "authorized_url",
        }
    }

    pub fn parse(s: &str) -> Self {
        match s {
            "tmdb" => Self::Tmdb,
            "anilist" => Self::Anilist,
            "authorized_url" => Self::AuthorizedUrl,
            _ => Self::Local,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaItem {
    pub id: String,
    pub kind: MediaKind,
    pub title: String,
    pub original_title: Option<String>,
    pub overview: Option<String>,
    pub release_year: Option<i32>,
    pub runtime_minutes: Option<i32>,
    pub poster_url: Option<String>,
    pub backdrop_url: Option<String>,
    pub genres: Vec<String>,
    pub origin: MediaOrigin,
    pub has_playable_source: bool,
    pub has_offline_copy: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalRef {
    pub id: String,
    pub media_item_id: String,
    pub provider: String,
    pub namespace: String,
    pub external_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Episode {
    pub id: String,
    pub media_item_id: String,
    pub season_number: Option<i32>,
    pub episode_number: Option<i32>,
    pub display_label: String,
    pub title: Option<String>,
    pub duration_seconds: Option<f64>,
    pub sort_order: i32,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Chapter {
    pub id: String,
    pub media_item_id: String,
    pub volume_label: Option<String>,
    pub chapter_label: String,
    pub title: Option<String>,
    pub page_count: Option<i32>,
    #[serde(default)]
    pub has_progress: bool,
    pub sort_order: i32,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SourceKind {
    LocalVideo,
    LocalHls,
    LocalCbz,
    LocalMangaDir,
    AuthorizedHttpsVideo,
    AuthorizedHttpsHls,
    AuthorizedHttpsChapter,
}

impl SourceKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::LocalVideo => "local_video",
            Self::LocalHls => "local_hls",
            Self::LocalCbz => "local_cbz",
            Self::LocalMangaDir => "local_manga_dir",
            Self::AuthorizedHttpsVideo => "authorized_https_video",
            Self::AuthorizedHttpsHls => "authorized_https_hls",
            Self::AuthorizedHttpsChapter => "authorized_https_chapter",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "local_video" => Some(Self::LocalVideo),
            "local_hls" => Some(Self::LocalHls),
            "local_cbz" => Some(Self::LocalCbz),
            "local_manga_dir" => Some(Self::LocalMangaDir),
            "authorized_https_video" => Some(Self::AuthorizedHttpsVideo),
            "authorized_https_hls" => Some(Self::AuthorizedHttpsHls),
            "authorized_https_chapter" => Some(Self::AuthorizedHttpsChapter),
            _ => None,
        }
    }

    pub fn is_local(&self) -> bool {
        matches!(
            self,
            Self::LocalVideo | Self::LocalHls | Self::LocalCbz | Self::LocalMangaDir
        )
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaSource {
    pub id: String,
    pub media_item_id: String,
    pub episode_id: Option<String>,
    pub chapter_id: Option<String>,
    pub source_kind: SourceKind,
    pub provider_id: String,
    /// Display-safe locator or sanitized remote URL (never raw credentials).
    pub locator: String,
    pub mime_type: Option<String>,
    pub subtitle_locator: Option<String>,
    pub allow_play: bool,
    pub allow_download: bool,
    pub is_managed: bool,
    pub file_missing: bool,
    pub label: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LibraryStatus {
    Unlisted,
    Watching,
    Reading,
    Planned,
    Completed,
    OnHold,
    Dropped,
}

impl LibraryStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Unlisted => "unlisted",
            Self::Watching => "watching",
            Self::Reading => "reading",
            Self::Planned => "planned",
            Self::Completed => "completed",
            Self::OnHold => "on_hold",
            Self::Dropped => "dropped",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "unlisted" => Some(Self::Unlisted),
            "watching" => Some(Self::Watching),
            "reading" => Some(Self::Reading),
            "planned" => Some(Self::Planned),
            "completed" => Some(Self::Completed),
            "on_hold" => Some(Self::OnHold),
            "dropped" => Some(Self::Dropped),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryEntry {
    pub media_item_id: String,
    pub status: LibraryStatus,
    pub is_favorite: bool,
    pub user_rating: Option<f64>,
    pub notes: Option<String>,
    pub added_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Playlist {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub item_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistItem {
    pub id: String,
    pub playlist_id: String,
    pub media_item_id: String,
    pub episode_id: Option<String>,
    pub chapter_id: Option<String>,
    pub rank: i64,
    pub added_at: String,
    pub media_title: String,
    pub media_kind: MediaKind,
    pub poster_url: Option<String>,
    #[serde(default)]
    pub has_offline_copy: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchProgress {
    pub id: String,
    pub media_item_id: String,
    pub episode_id: Option<String>,
    pub position_seconds: f64,
    pub duration_seconds: f64,
    pub completed: bool,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadProgress {
    pub id: String,
    pub media_item_id: String,
    pub chapter_id: String,
    pub page_index: i32,
    pub total_pages: i32,
    pub completed: bool,
    pub updated_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DownloadJobKind {
    DirectVideo,
    HlsVod,
    MangaChapter,
}

impl DownloadJobKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::DirectVideo => "direct_video",
            Self::HlsVod => "hls_vod",
            Self::MangaChapter => "manga_chapter",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "direct_video" => Some(Self::DirectVideo),
            "hls_vod" => Some(Self::HlsVod),
            "manga_chapter" => Some(Self::MangaChapter),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DownloadState {
    Queued,
    Downloading,
    Paused,
    Verifying,
    Completed,
    Failed,
    Cancelled,
}

impl DownloadState {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Queued => "queued",
            Self::Downloading => "downloading",
            Self::Paused => "paused",
            Self::Verifying => "verifying",
            Self::Completed => "completed",
            Self::Failed => "failed",
            Self::Cancelled => "cancelled",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "queued" => Some(Self::Queued),
            "downloading" => Some(Self::Downloading),
            "paused" => Some(Self::Paused),
            "verifying" => Some(Self::Verifying),
            "completed" => Some(Self::Completed),
            "failed" => Some(Self::Failed),
            "cancelled" => Some(Self::Cancelled),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadJob {
    pub id: String,
    pub media_item_id: String,
    pub episode_id: Option<String>,
    pub chapter_id: Option<String>,
    pub source_id: Option<String>,
    pub title: String,
    pub poster_url: Option<String>,
    pub job_kind: DownloadJobKind,
    pub state: DownloadState,
    pub received_bytes: u64,
    pub total_bytes: Option<u64>,
    pub completed_units: u32,
    pub total_units: Option<u32>,
    pub supports_range: bool,
    pub managed_rel_path: Option<String>,
    pub error_code: Option<String>,
    pub error_message: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgressEvent {
    pub job_id: String,
    pub state: DownloadState,
    pub received_bytes: u64,
    pub total_bytes: Option<u64>,
    pub completed_units: u32,
    pub total_units: Option<u32>,
    pub speed_bytes_per_sec: u64,
    pub error_message: Option<String>,
}

fn default_true() -> bool {
    true
}

fn default_false() -> bool {
    false
}

fn default_fit_width() -> String {
    "fit_width".to_string()
}

fn default_reader_background() -> String {
    "theme".to_string()
}

fn default_side_padding() -> u32 {
    15
}

fn default_preload_pages() -> u32 {
    4
}

fn default_sub_lang() -> String {
    "en".to_string()
}

fn default_sub_font_size() -> u32 {
    100
}

fn default_sub_bg_opacity() -> u32 {
    75
}

fn default_sub_margin() -> u32 {
    6
}

fn default_quick_skip() -> u32 {
    85
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SidebarDesign {
    Compact,
    Rail,
    #[serde(other)]
    Classic,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct AppSettings {
    pub theme: String,
    pub sidebar_design: SidebarDesign,
    pub title_notifications: bool,
    pub discord_presence_enabled: bool,
    pub discord_application_id: String,
    pub incognito_mode: bool,
    #[serde(default = "default_true")]
    pub auto_picture_in_picture: bool,
    pub default_playback_speed: f64,
    pub reader_direction: String,
    pub reader_mode: String,
    pub max_concurrent_downloads: u32,
    /// Legacy backup preference; public AniList browsing does not require opt-in.
    pub anilist_enabled: bool,
    pub ambient_light: bool,
    pub reduced_motion_override: bool,
    #[serde(default = "default_true")]
    pub auto_check_updates: bool,
    #[serde(default = "default_true")]
    pub auto_install_updates: bool,
    #[serde(default = "default_fit_width")]
    pub reader_fit_mode: String,
    #[serde(default = "default_side_padding")]
    pub reader_side_padding: u32,
    #[serde(default = "default_false")]
    pub reader_crop_borders: bool,
    #[serde(default = "default_true")]
    pub reader_split_tall_images: bool,
    #[serde(default = "default_preload_pages")]
    pub reader_preload_pages: u32,
    #[serde(default = "default_true")]
    pub reader_show_page_number: bool,
    #[serde(default = "default_false")]
    pub reader_skip_read_chapters: bool,
    #[serde(default = "default_reader_background")]
    pub reader_background: String,
    #[serde(default = "default_true")]
    pub player_auto_play_next: bool,
    #[serde(default = "default_false")]
    pub player_aniskip_enabled: bool,
    #[serde(default = "default_sub_lang")]
    pub player_preferred_subtitle_lang: String,
    #[serde(default = "default_sub_font_size")]
    pub player_subtitle_font_size: u32,
    #[serde(default = "default_sub_bg_opacity")]
    pub player_subtitle_bg_opacity: u32,
    #[serde(default = "default_sub_margin")]
    pub player_subtitle_bottom_margin: u32,
    #[serde(default = "default_quick_skip")]
    pub player_quick_skip_seconds: u32,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme: "dark".to_string(),
            sidebar_design: SidebarDesign::Classic,
            title_notifications: true,
            discord_presence_enabled: false,
            discord_application_id: "1579066098379399299".into(),
            incognito_mode: false,
            auto_picture_in_picture: true,
            default_playback_speed: 1.0,
            reader_direction: "ltr".to_string(),
            reader_mode: "paged".to_string(),
            max_concurrent_downloads: 2,
            anilist_enabled: false,
            ambient_light: true,
            reduced_motion_override: false,
            auto_check_updates: true,
            auto_install_updates: true,
            reader_fit_mode: default_fit_width(),
            reader_side_padding: default_side_padding(),
            reader_crop_borders: false,
            reader_split_tall_images: true,
            reader_preload_pages: default_preload_pages(),
            reader_show_page_number: true,
            reader_skip_read_chapters: false,
            reader_background: default_reader_background(),
            player_auto_play_next: true,
            player_aniskip_enabled: false,
            player_preferred_subtitle_lang: default_sub_lang(),
            player_subtitle_font_size: default_sub_font_size(),
            player_subtitle_bg_opacity: default_sub_bg_opacity(),
            player_subtitle_bottom_margin: default_sub_margin(),
            player_quick_skip_seconds: default_quick_skip(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleTrack {
    pub id: String,
    pub label: String,
    pub language: String,
    pub media_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoChapter {
    pub title: String,
    pub start_seconds: f64,
    pub end_seconds: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkipSegment {
    pub skip_type: String,
    pub label: String,
    pub start_seconds: f64,
    pub end_seconds: f64,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ReaderColorFilter {
    pub enabled: bool,
    pub dimmer: u32,
    pub sepia: u32,
    pub grayscale: bool,
    pub invert: bool,
    pub contrast: u32,
    pub saturation: u32,
}

impl Default for ReaderColorFilter {
    fn default() -> Self {
        Self {
            enabled: false,
            dimmer: 0,
            sepia: 0,
            grayscale: false,
            invert: false,
            contrast: 100,
            saturation: 100,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReaderSeriesPrefs {
    pub media_item_id: String,
    pub reading_mode: Option<String>,
    pub reading_direction: Option<String>,
    pub fit_mode: Option<String>,
    pub side_padding: Option<u32>,
    pub crop_borders: Option<bool>,
    pub double_page_offset: Option<bool>,
    pub split_tall_images: Option<bool>,
    pub background_mode: Option<String>,
    pub color_filter: Option<ReaderColorFilter>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MangaBookmark {
    pub id: String,
    pub media_item_id: String,
    pub chapter_id: String,
    pub page_index: i32,
    pub note: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoBookmark {
    pub id: String,
    pub media_item_id: String,
    pub episode_id: Option<String>,
    pub position_seconds: f64,
    pub label: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackDescriptor {
    pub source_id: String,
    pub media_item_id: String,
    pub episode_id: Option<String>,
    pub media_token: String,
    pub stream_url: String,
    pub mime_type: String,
    pub is_hls: bool,
    pub is_offline: bool,
    pub subtitles: Vec<SubtitleTrack>,
    #[serde(default)]
    pub chapters: Vec<VideoChapter>,
    pub resume_position_seconds: f64,
    pub duration_seconds: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageSummary {
    pub app_data_dir: String,
    pub downloads_dir: String,
    pub managed_video_bytes: u64,
    pub managed_manga_bytes: u64,
    pub database_bytes: u64,
    pub total_managed_bytes: u64,
    pub managed_download_count: usize,
    pub missing_source_count: usize,
}

pub fn now_utc_iso() -> String {
    chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string()
}
