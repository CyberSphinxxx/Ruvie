use std::sync::Arc;

use serde::{Deserialize, Serialize};

use crate::credentials::{build_credential_safe_http_client, CredentialService};
use crate::db::catalog::NewMediaItem;
use crate::db::Database;
use crate::domain::{MediaItem, MediaKind, MediaOrigin};
use crate::error::{CoreError, CoreResult};
use crate::providers::moods::{find_mood, tmdb_movie_genre_name, tmdb_tv_genre_name};
use crate::providers::url_guard::read_bounded_bytes;

pub const TMDB_API_BASE: &str = "https://api.themoviedb.org/3";
const MAX_TMDB_RESPONSE_BYTES: usize = 4 * 1024 * 1024;
pub const TMDB_IMAGE_BASE: &str = "https://image.tmdb.org/t/p";
pub const TMDB_ATTRIBUTION: &str =
    "This product uses the TMDB API but is not endorsed or certified by TMDB.";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogPage {
    pub items: Vec<MediaItem>,
    pub page: u32,
    pub total_pages: u32,
    pub total_results: u32,
    pub provider: String,
    pub attribution: Option<String>,
    pub notice: Option<String>,
}

#[derive(Debug, Deserialize)]
struct TmdbListResponse {
    #[serde(default)]
    page: u32,
    #[serde(default)]
    total_pages: u32,
    #[serde(default)]
    total_results: u32,
    #[serde(default)]
    results: Vec<TmdbRawItem>,
}

#[derive(Debug, Deserialize)]
struct TmdbRawItem {
    id: u64,
    media_type: Option<String>,
    title: Option<String>,
    name: Option<String>,
    original_title: Option<String>,
    original_name: Option<String>,
    overview: Option<String>,
    release_date: Option<String>,
    first_air_date: Option<String>,
    poster_path: Option<String>,
    backdrop_path: Option<String>,
    #[serde(default)]
    genre_ids: Vec<u32>,
}

#[derive(Debug, Deserialize)]
struct TmdbGenreObj {
    name: String,
}

#[derive(Debug, Deserialize)]
struct TmdbDetailResponse {
    id: u64,
    title: Option<String>,
    name: Option<String>,
    original_title: Option<String>,
    original_name: Option<String>,
    overview: Option<String>,
    release_date: Option<String>,
    first_air_date: Option<String>,
    runtime: Option<i32>,
    poster_path: Option<String>,
    backdrop_path: Option<String>,
    #[serde(default)]
    genres: Vec<TmdbGenreObj>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamSeason {
    #[serde(alias = "season_number")]
    pub season_number: i32,
    pub name: String,
    #[serde(alias = "episode_count")]
    pub episode_count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamEpisode {
    #[serde(alias = "episode_number")]
    pub episode_number: i32,
    #[serde(alias = "name")]
    pub title: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamOptions {
    pub seasons: Vec<StreamSeason>,
    pub episodes: Vec<StreamEpisode>,
}

#[derive(Deserialize)]
struct TmdbSeasons {
    seasons: Vec<StreamSeason>,
}

#[derive(Deserialize)]
struct TmdbEpisodes {
    episodes: Vec<StreamEpisode>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct MovieCollection {
    pub id: u64,
    pub name: String,
    pub items: Vec<MediaItem>,
}

#[derive(Deserialize)]
struct MovieCollectionRef {
    id: u64,
}

#[derive(Deserialize)]
struct MovieCollectionLookup {
    belongs_to_collection: Option<MovieCollectionRef>,
}

#[derive(Deserialize)]
struct TmdbCollection {
    id: u64,
    name: String,
    #[serde(default)]
    parts: Vec<TmdbRawItem>,
}

pub struct TmdbMetadataProvider {
    credentials: Arc<CredentialService>,
    db: Arc<Database>,
    http: reqwest::Client,
    base_url: String,
    use_credentials: bool,
}

impl TmdbMetadataProvider {
    pub fn new(credentials: Arc<CredentialService>, db: Arc<Database>) -> Self {
        Self {
            credentials,
            db,
            http: build_credential_safe_http_client(),
            base_url: option_env!("RUVIE_TMDB_PROXY_URL")
                .unwrap_or("https://ruvie-catalog.vercel.app/3")
                .to_string(),
            use_credentials: false,
        }
    }

    #[cfg(test)]
    pub fn with_base_url(
        credentials: Arc<CredentialService>,
        db: Arc<Database>,
        base_url: String,
    ) -> Self {
        Self {
            credentials,
            db,
            http: build_credential_safe_http_client(),
            base_url,
            use_credentials: true,
        }
    }

    async fn fetch_json<T: serde::de::DeserializeOwned>(
        &self,
        path_and_query: &str,
    ) -> CoreResult<T> {
        let token = if self.use_credentials {
            Some(
                self.credentials
                    .get_secret_internal("tmdb")?
                    .ok_or_else(|| {
                        CoreError::AuthRequired(
                    "TMDB Read Access Token is not configured. Add your own key in Settings."
                        .to_string(),
                )
                    })?,
            )
        } else {
            None
        };

        let cache_key = format!("tmdb:v2:{}:{}", self.base_url, path_and_query);
        if let Ok(Some(cached)) = self.db.get_cache_entry(&cache_key) {
            if let Ok(parsed) = serde_json::from_str::<T>(&cached) {
                return Ok(parsed);
            }
        }

        let url = format!("{}{}", self.base_url.trim_end_matches('/'), path_and_query);
        let mut request = self.http.get(&url).header("Accept", "application/json");
        if let Some(token) = token {
            request = request.bearer_auth(token.expose());
        }
        let resp = request.send().await.map_err(|_| {
            CoreError::Offline(
                "Unable to reach TMDB metadata API. Local catalog remains available offline."
                    .to_string(),
            )
        })?;

        let status = resp.status();
        if status.as_u16() == 401 || status.as_u16() == 403 {
            if !self.use_credentials {
                return Err(CoreError::SourceUnavailable(
                    "The catalog service is temporarily unavailable. Try again later.".into(),
                ));
            }
            return Err(CoreError::AuthRequired(
                "TMDB rejected your credential (HTTP 401/403). Update your key in Settings."
                    .to_string(),
            ));
        }
        if status.as_u16() == 429 {
            return Err(CoreError::RateLimit(
                "TMDB API rate limit reached. Please wait a moment and retry.".to_string(),
            ));
        }
        if !status.is_success() {
            return Err(CoreError::SourceUnavailable(format!(
                "TMDB metadata request failed with HTTP {}",
                status.as_u16()
            )));
        }

        let bytes = read_bounded_bytes(resp, MAX_TMDB_RESPONSE_BYTES, "TMDB response").await?;
        let text = String::from_utf8(bytes)
            .map_err(|_| CoreError::Internal("TMDB response was not valid UTF-8".to_string()))?;

        let parsed: T = serde_json::from_str(&text)
            .map_err(|_| CoreError::Internal("Unexpected TMDB response schema".to_string()))?;

        // Short-lived cache (15 minutes) to minimize redundant requests without mirroring catalog
        let _ = self.db.set_cache_entry(&cache_key, "tmdb", &text, 900);
        Ok(parsed)
    }

    pub async fn search(
        &self,
        query: &str,
        kind: Option<MediaKind>,
        page: u32,
    ) -> CoreResult<CatalogPage> {
        if kind == Some(MediaKind::Manga) {
            return Err(CoreError::InvalidInput(
                "TMDB does not support manga metadata".to_string(),
            ));
        }
        let q = query.trim();
        if q.is_empty() {
            return Err(CoreError::InvalidInput(
                "Search query cannot be empty".to_string(),
            ));
        }
        let encoded: String = url::form_urlencoded::byte_serialize(q.as_bytes()).collect();
        let endpoint = match kind {
            Some(MediaKind::Movie) => format!(
                "/search/movie?query={}&include_adult=false&language=en-US&page={}",
                encoded,
                page.max(1)
            ),
            Some(MediaKind::Series | MediaKind::Anime) => format!(
                "/search/tv?query={}&include_adult=false&language=en-US&page={}",
                encoded,
                page.max(1)
            ),
            _ => format!(
                "/search/multi?query={}&include_adult=false&language=en-US&page={}",
                encoded,
                page.max(1)
            ),
        };

        let raw: TmdbListResponse = self.fetch_json(&endpoint).await?;
        let mut items = Vec::new();
        for r in raw.results {
            if r.media_type
                .as_deref()
                .is_some_and(|mt| mt != "movie" && mt != "tv")
            {
                continue;
            }
            if kind == Some(MediaKind::Anime) && !r.genre_ids.contains(&16) {
                continue;
            }
            let inferred_kind = match (kind, r.media_type.as_deref()) {
                (Some(k), _) => k,
                (None, Some("movie")) => MediaKind::Movie,
                (None, Some("tv")) => MediaKind::Series,
                (None, Some(_)) => continue, // skip non-video results
                (None, None) => {
                    if r.title.is_some() {
                        MediaKind::Movie
                    } else {
                        MediaKind::Series
                    }
                }
            };
            if let Some(item) = self.normalize_and_upsert(r, inferred_kind)? {
                items.push(item);
            }
        }

        Ok(CatalogPage {
            items,
            page: raw.page.max(1),
            total_pages: raw.total_pages.clamp(1, 500),
            total_results: raw.total_results,
            provider: "tmdb".to_string(),
            attribution: Some(TMDB_ATTRIBUTION.to_string()),
            notice: Some(
                "Metadata from TMDB — streaming sources are separate and must be linked locally or via an authorized source."
                    .to_string(),
            ),
        })
    }

    pub async fn browse(
        &self,
        kind: MediaKind,
        mood: Option<&str>,
        genre: Option<&str>,
        page: u32,
    ) -> CoreResult<CatalogPage> {
        if kind == MediaKind::Manga {
            return Err(CoreError::InvalidInput(
                "TMDB does not support manga metadata".to_string(),
            ));
        }
        let is_movie = kind == MediaKind::Movie;
        let path_prefix = if is_movie {
            "/discover/movie"
        } else {
            "/discover/tv"
        };

        let (with_genres, post_filter_any_ids) = build_tmdb_browse_filter(kind, mood, genre);

        let mut endpoint = format!(
            "{}?include_adult=false&language=en-US&sort_by=popularity.desc&page={}",
            path_prefix,
            page.max(1)
        );
        if let Some(joined) = with_genres {
            endpoint.push_str(&format!("&with_genres={}", joined));
        }

        let raw: TmdbListResponse = self.fetch_json(&endpoint).await?;
        let mut items = Vec::new();
        for r in raw.results {
            if let Some(ref any_ids) = post_filter_any_ids {
                if !r.genre_ids.iter().any(|g| any_ids.contains(g)) {
                    continue;
                }
            }
            if let Some(item) = self.normalize_and_upsert(r, kind)? {
                items.push(item);
            }
        }

        Ok(CatalogPage {
            items,
            page: raw.page.max(1),
            total_pages: raw.total_pages.clamp(1, 500),
            total_results: raw.total_results,
            provider: "tmdb".to_string(),
            attribution: Some(TMDB_ATTRIBUTION.to_string()),
            notice: None,
        })
    }

    /// Fetch menus on demand, reusing the credential-safe metadata client and cache.
    pub async fn stream_options(&self, tmdb_id: &str, season: i32) -> CoreResult<StreamOptions> {
        if tmdb_id.is_empty()
            || tmdb_id.len() > 12
            || !tmdb_id.bytes().all(|b| b.is_ascii_digit())
            || tmdb_id.starts_with('0')
            || !(0..=999).contains(&season)
        {
            return Err(CoreError::InvalidInput("Invalid series or season.".into()));
        }
        let show_path = format!("/tv/{tmdb_id}?language=en-US");
        let season_path = format!("/tv/{tmdb_id}/season/{season}?language=en-US");
        let (mut show, mut selected) = tokio::try_join!(
            self.fetch_json::<TmdbSeasons>(&show_path),
            self.fetch_json::<TmdbEpisodes>(&season_path),
        )?;
        show.seasons
            .retain(|s| (0..=999).contains(&s.season_number) && s.episode_count > 0);
        show.seasons.sort_by_key(|s| s.season_number);
        selected
            .episodes
            .retain(|e| (1..=9999).contains(&e.episode_number));
        selected.episodes.sort_by_key(|e| e.episode_number);
        Ok(StreamOptions {
            seasons: show.seasons,
            episodes: selected.episodes,
        })
    }

    pub async fn movie_collection(&self, tmdb_id: &str) -> CoreResult<Option<MovieCollection>> {
        if tmdb_id.is_empty()
            || tmdb_id.len() > 12
            || tmdb_id.starts_with('0')
            || !tmdb_id.bytes().all(|b| b.is_ascii_digit())
        {
            return Err(CoreError::InvalidInput(
                "Invalid TMDB movie identifier".into(),
            ));
        }
        let movie: MovieCollectionLookup = self
            .fetch_json(&format!("/movie/{tmdb_id}?language=en-US"))
            .await?;
        let Some(collection) = movie.belongs_to_collection else {
            return Ok(None);
        };
        let mut raw: TmdbCollection = self
            .fetch_json(&format!("/collection/{}?language=en-US", collection.id))
            .await?;
        // Undated entries follow dated films; ties have a stable ordering.
        raw.parts.sort_by(|a, b| {
            let date = |item: &TmdbRawItem| {
                item.release_date
                    .clone()
                    .filter(|d| !d.is_empty())
                    .unwrap_or_else(|| "9999-12-31".into())
            };
            date(a).cmp(&date(b)).then(a.id.cmp(&b.id))
        });
        let mut items = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for part in raw.parts {
            if !seen.insert(part.id) {
                continue;
            }
            if let Some(item) = self.normalize_and_upsert(part, MediaKind::Movie)? {
                items.push(item);
            }
        }
        Ok(Some(MovieCollection {
            id: raw.id,
            name: raw.name,
            items,
        }))
    }

    pub async fn fetch_details(&self, tmdb_id: &str, kind: MediaKind) -> CoreResult<MediaItem> {
        if kind == MediaKind::Manga {
            return Err(CoreError::InvalidInput(
                "TMDB does not support manga metadata".to_string(),
            ));
        }
        let clean_id = tmdb_id.trim();
        if clean_id.is_empty() || !clean_id.bytes().all(|b| b.is_ascii_digit()) {
            return Err(CoreError::InvalidInput(
                "Invalid TMDB media identifier".to_string(),
            ));
        }
        let api_ns = tmdb_api_namespace(kind);
        let ext_ns = tmdb_external_namespace(kind);
        let endpoint = format!("/{}/{}?language=en-US", api_ns, clean_id);
        let raw: TmdbDetailResponse = self.fetch_json(&endpoint).await?;
        let title = non_empty(raw.title)
            .or_else(|| non_empty(raw.name))
            .unwrap_or_else(|| format!("TMDB #{}", raw.id));
        let year = raw
            .release_date
            .or(raw.first_air_date)
            .and_then(|d| d.get(0..4).and_then(|y| y.parse::<i32>().ok()));

        let new_item = NewMediaItem {
            kind,
            title,
            original_title: non_empty(raw.original_title).or_else(|| non_empty(raw.original_name)),
            overview: non_empty(raw.overview),
            release_year: year,
            runtime_minutes: raw.runtime,
            poster_url: tmdb_image_url(raw.poster_path, "w500"),
            backdrop_url: tmdb_image_url(raw.backdrop_path, "w780"),
            genres: raw.genres.into_iter().map(|g| g.name).collect(),
            origin: MediaOrigin::Tmdb,
            external_ref: Some(("tmdb".to_string(), ext_ns.to_string(), raw.id.to_string())),
        };
        self.db.upsert_media_item(&new_item)
    }

    fn normalize_and_upsert(
        &self,
        raw: TmdbRawItem,
        kind: MediaKind,
    ) -> CoreResult<Option<MediaItem>> {
        let Some(title) = non_empty(raw.title).or_else(|| non_empty(raw.name)) else {
            return Ok(None);
        };
        let is_movie = kind == MediaKind::Movie;
        let ext_ns = tmdb_external_namespace(kind);
        let year = raw
            .release_date
            .or(raw.first_air_date)
            .and_then(|d| d.get(0..4).and_then(|y| y.parse::<i32>().ok()));
        let genres: Vec<String> = raw
            .genre_ids
            .into_iter()
            .filter_map(|id| {
                if is_movie {
                    tmdb_movie_genre_name(id)
                } else {
                    tmdb_tv_genre_name(id)
                }
            })
            .map(|s| s.to_string())
            .collect();

        let item = self.db.upsert_media_item(&NewMediaItem {
            kind,
            title,
            original_title: non_empty(raw.original_title).or_else(|| non_empty(raw.original_name)),
            overview: non_empty(raw.overview),
            release_year: year,
            runtime_minutes: None,
            poster_url: tmdb_image_url(raw.poster_path, "w500"),
            backdrop_url: tmdb_image_url(raw.backdrop_path, "w780"),
            genres,
            origin: MediaOrigin::Tmdb,
            external_ref: Some(("tmdb".to_string(), ext_ns.to_string(), raw.id.to_string())),
        })?;
        Ok(Some(item))
    }
}

fn non_empty(val: Option<String>) -> Option<String> {
    val.filter(|s| !s.trim().is_empty())
}

fn tmdb_image_url(path: Option<String>, size: &str) -> Option<String> {
    path.map(|p| p.trim().to_string())
        .filter(|p| p.starts_with('/'))
        .map(|p| format!("{}/{}{}", TMDB_IMAGE_BASE, size, p))
}

fn tmdb_api_namespace(kind: MediaKind) -> &'static str {
    if kind == MediaKind::Movie {
        "movie"
    } else {
        "tv"
    }
}

/// Separate `"tv_anime"` namespace prevents TMDB Anime browse/details from overwriting
/// Series (`"tv"`) items while keeping `MediaKind::Anime` outside VidSrc streaming.
fn tmdb_external_namespace(kind: MediaKind) -> &'static str {
    match kind {
        MediaKind::Movie => "movie",
        MediaKind::Series => "tv",
        MediaKind::Anime => "tv_anime",
        MediaKind::Manga => "manga",
    }
}

fn build_tmdb_browse_filter(
    kind: MediaKind,
    mood: Option<&str>,
    genre: Option<&str>,
) -> (Option<String>, Option<Vec<u32>>) {
    let is_movie = kind == MediaKind::Movie;
    let mood_ids: Vec<u32> = mood
        .and_then(find_mood)
        .map(|m| {
            if is_movie {
                m.tmdb_movie_genre_ids
            } else {
                m.tmdb_tv_genre_ids
            }
        })
        .unwrap_or_default();
    let explicit_gid = genre
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .and_then(|g_name| lookup_tmdb_genre_id(g_name, is_movie));

    if kind == MediaKind::Anime {
        let mut required = vec![16u32];
        if let Some(gid) = explicit_gid {
            if !required.contains(&gid) {
                required.push(gid);
            }
        }
        let mut post_filter = None;
        if mood_ids.len() == 1 {
            if !required.contains(&mood_ids[0]) {
                required.push(mood_ids[0]);
            }
        } else if mood_ids.len() > 1 {
            post_filter = Some(mood_ids);
        }
        let joined = required
            .iter()
            .map(|id| id.to_string())
            .collect::<Vec<_>>()
            .join(",");
        return (Some(joined), post_filter);
    }

    match (explicit_gid, mood_ids.is_empty()) {
        (Some(gid), false) => {
            if mood_ids.contains(&gid) {
                (Some(gid.to_string()), None)
            } else if mood_ids.len() == 1 {
                (Some(format!("{},{}", gid, mood_ids[0])), None)
            } else {
                (Some(gid.to_string()), Some(mood_ids))
            }
        }
        (Some(gid), true) => (Some(gid.to_string()), None),
        (None, false) => {
            let joined = mood_ids
                .iter()
                .map(|id| id.to_string())
                .collect::<Vec<_>>()
                .join("|");
            (Some(joined), None)
        }
        (None, true) => (None, None),
    }
}

fn lookup_tmdb_genre_id(name: &str, is_movie: bool) -> Option<u32> {
    let target = name.trim().to_ascii_lowercase();
    if !is_movie {
        match target.as_str() {
            "action" | "adventure" => return Some(10759),
            "sci-fi" | "science fiction" | "fantasy" => return Some(10765),
            _ => {}
        }
    }
    let ids: &[u32] = if is_movie {
        &[
            28, 12, 16, 35, 80, 99, 18, 10751, 14, 36, 27, 10402, 9648, 10749, 878, 10770, 53,
            10752, 37,
        ]
    } else {
        &[
            10759, 16, 35, 80, 99, 18, 10751, 10762, 9648, 10763, 10764, 10765, 10766, 10767,
            10768, 37,
        ]
    };
    for &id in ids {
        let label = if is_movie {
            tmdb_movie_genre_name(id)
        } else {
            tmdb_tv_genre_name(id)
        };
        if label.is_some_and(|l| l.to_ascii_lowercase() == target) {
            return Some(id);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::credentials::MemoryTestVault;
    use crate::error::ErrorCode;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[tokio::test]
    async fn application_catalog_needs_no_user_key_and_never_forwards_one_to_the_proxy() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let endpoint = format!("http://{}", listener.local_addr().unwrap());
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut buffer = vec![0; 8192];
            let n = socket.read(&mut buffer).await.unwrap();
            assert!(!String::from_utf8_lossy(&buffer[..n])
                .to_lowercase()
                .contains("authorization:"));
            let body = r#"{"page":1,"total_pages":1,"total_results":1,"results":[{"id":771,"title":"Public Movie","genre_ids":[]}]}"#;
            socket
                .write_all(
                    format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        body.len(),
                        body
                    )
                    .as_bytes(),
                )
                .await
                .unwrap();
        });
        let db = Arc::new(Database::open_in_memory().unwrap());
        let credentials = Arc::new(CredentialService::new(
            Arc::new(MemoryTestVault::new()),
            db.clone(),
        ));
        let mut provider = TmdbMetadataProvider::new(credentials, db);
        provider.base_url = endpoint;
        let page = provider
            .search("Public", Some(MediaKind::Movie), 1)
            .await
            .unwrap();
        assert_eq!(page.items[0].title, "Public Movie");
        server.await.unwrap();
    }

    #[tokio::test]
    async fn movie_collections_normalize_release_order_and_handle_standalone_films() {
        let db = Arc::new(Database::open_in_memory().unwrap());
        let creds = Arc::new(CredentialService::new(
            Arc::new(MemoryTestVault::new()),
            db.clone(),
        ));
        creds
            .set_credential("tmdb", "FAKE_TEST_KEY_0001".into())
            .unwrap();
        db.set_cache_entry(
            "tmdb:v2:http://127.0.0.1:1:/movie/100?language=en-US",
            "tmdb",
            r#"{"belongs_to_collection":{"id":10}}"#,
            900,
        )
        .unwrap();
        db.set_cache_entry(
            "tmdb:v2:http://127.0.0.1:1:/movie/101?language=en-US",
            "tmdb",
            r#"{"belongs_to_collection":null}"#,
            900,
        )
        .unwrap();
        db.set_cache_entry("tmdb:v2:http://127.0.0.1:1:/collection/10?language=en-US", "tmdb", r#"{"id":10,"name":"Test Collection","parts":[{"id":102,"title":"Sequel","release_date":"2020-01-01"},{"id":103,"title":"Future Film","release_date":""},{"id":100,"title":"Original","release_date":"2010-01-01"},{"id":100,"title":"Duplicate"}]}"#, 900).unwrap();
        let provider =
            TmdbMetadataProvider::with_base_url(creds, db.clone(), "http://127.0.0.1:1".into());
        let result = provider.movie_collection("100").await.unwrap().unwrap();
        assert_eq!(result.name, "Test Collection");
        assert_eq!(
            result
                .items
                .iter()
                .map(|i| i.title.as_str())
                .collect::<Vec<_>>(),
            vec!["Original", "Sequel", "Future Film"]
        );
        for item in &result.items {
            assert_eq!(item.kind, MediaKind::Movie);
            assert!(!item.has_playable_source);
            assert!(!db
                .get_media_details(&item.id)
                .unwrap()
                .external_refs
                .is_empty());
        }
        assert!(provider.movie_collection("101").await.unwrap().is_none());
        assert_eq!(
            provider
                .movie_collection("../account")
                .await
                .unwrap_err()
                .code(),
            ErrorCode::InvalidInput
        );
    }

    #[tokio::test]
    async fn stream_options_reads_real_metadata_sorts_specials_and_validates_input() {
        let db = Arc::new(Database::open_in_memory().unwrap());
        let creds = Arc::new(CredentialService::new(
            Arc::new(MemoryTestVault::new()),
            db.clone(),
        ));
        creds
            .set_credential("tmdb", "FAKE_TEST_KEY_0001".into())
            .unwrap();
        db.set_cache_entry("tmdb:v2:http://127.0.0.1:1:/tv/1399?language=en-US", "tmdb",
            r#"{"seasons":[{"season_number":2,"name":"Season 2","episode_count":1},{"season_number":0,"name":"Specials","episode_count":1},{"season_number":3,"name":"Future season","episode_count":0}]}"#, 900).unwrap();
        db.set_cache_entry("tmdb:v2:http://127.0.0.1:1:/tv/1399/season/2?language=en-US", "tmdb",
            r#"{"episodes":[{"episode_number":3,"name":"The Return"},{"episode_number":1,"name":"The Beginning"}]}"#, 900).unwrap();
        // Cached metadata must work without reaching the deliberately unusable endpoint.
        let provider = TmdbMetadataProvider::with_base_url(creds, db, "http://127.0.0.1:1".into());
        let result = provider.stream_options("1399", 2).await.unwrap();
        assert_eq!(
            result
                .seasons
                .iter()
                .map(|s| s.season_number)
                .collect::<Vec<_>>(),
            vec![0, 2]
        );
        assert_eq!(result.episodes[0].title, "The Beginning");
        let json = serde_json::to_value(&result).unwrap();
        assert_eq!(json["episodes"][1]["episodeNumber"], 3);
        assert_eq!(json["seasons"][0]["episodeCount"], 1);
        for (id, season) in [
            ("../account", 1),
            ("", 1),
            ("0", 1),
            ("1399", -1),
            ("1399", 1000),
        ] {
            assert_eq!(
                provider
                    .stream_options(id, season)
                    .await
                    .unwrap_err()
                    .code(),
                ErrorCode::InvalidInput
            );
        }
    }

    #[tokio::test]
    async fn tmdb_search_normalizes_metadata_without_implying_playability_and_handles_429_401() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            // 1. Valid search result
            let (mut sock, _) = listener.accept().await.unwrap();
            let mut buf = vec![0u8; 4096];
            let _ = sock.read(&mut buf).await.unwrap();
            let body = r#"{"page":1,"total_pages":2,"total_results":1,"results":[{"id":550,"media_type":"movie","title":"Synthetic Horizon","overview":"Test movie metadata","release_date":"2025-05-01","genre_ids":[878,18]}]}"#;
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",
                body.len(),
                body
            );
            sock.write_all(resp.as_bytes()).await.unwrap();
            drop(sock);

            // 2. Rate limited (429)
            let (mut sock2, _) = listener.accept().await.unwrap();
            let _ = sock2.read(&mut buf).await.unwrap();
            sock2
                .write_all(b"HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\nContent-Length: 0\r\n\r\n")
                .await
                .unwrap();
            drop(sock2);

            // 3. Invalid key (401)
            let (mut sock3, _) = listener.accept().await.unwrap();
            let _ = sock3.read(&mut buf).await.unwrap();
            sock3
                .write_all(
                    b"HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
                )
                .await
                .unwrap();
            drop(sock3);
        });

        let db = Arc::new(Database::open_in_memory().unwrap());
        let vault = Arc::new(MemoryTestVault::new());
        let creds = Arc::new(CredentialService::new(vault, db.clone()));
        creds
            .set_credential("tmdb", "FAKE_TEST_KEY_0001".to_string())
            .unwrap();

        let provider = TmdbMetadataProvider::with_base_url(creds, db, format!("http://{}", addr));

        let page = provider
            .search("Synthetic", Some(MediaKind::Movie), 1)
            .await
            .unwrap();
        assert_eq!(page.items.len(), 1);
        assert_eq!(page.items[0].title, "Synthetic Horizon");
        assert_eq!(page.items[0].release_year, Some(2025));
        assert_eq!(page.items[0].genres, vec!["Sci-Fi", "Drama"]);
        assert!(
            !page.items[0].has_playable_source,
            "Metadata result must never claim playability without a linked source"
        );
        assert!(page.attribution.as_deref().unwrap().contains("TMDB"));

        let err_rl = provider
            .search("RateLimitTrigger", Some(MediaKind::Movie), 1)
            .await
            .unwrap_err();
        assert_eq!(err_rl.code(), ErrorCode::RateLimit);

        let err_auth = provider
            .search("InvalidKeyTrigger", Some(MediaKind::Movie), 1)
            .await
            .unwrap_err();
        assert_eq!(err_auth.code(), ErrorCode::AuthRequired);

        // Non-numeric tmdb_id path injection must be rejected before issuing any HTTP request
        let err_inj = provider
            .fetch_details("../account?x=1", MediaKind::Movie)
            .await
            .unwrap_err();
        assert_eq!(err_inj.code(), ErrorCode::InvalidInput);

        server.await.unwrap();
    }

    #[tokio::test]
    async fn tmdb_anime_namespace_isolation_filter_and_search_type() {
        assert_eq!(
            build_tmdb_browse_filter(MediaKind::Anime, None, None),
            (Some("16".to_string()), None)
        );
        assert_eq!(
            build_tmdb_browse_filter(MediaKind::Anime, Some("exciting"), Some("Drama")),
            (Some("16,18,10759".to_string()), None)
        );
        assert_eq!(
            build_tmdb_browse_filter(MediaKind::Anime, Some("dark"), None),
            (Some("16".to_string()), Some(vec![80, 9648]))
        );

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            let mut buf = vec![0u8; 4096];
            let n = sock.read(&mut buf).await.unwrap();
            let req = String::from_utf8_lossy(&buf[..n]);
            assert!(
                req.contains("GET /search/tv?"),
                "Anime search must hit /search/tv, got: {}",
                req
            );
            let body = r#"{"page":1,"total_pages":1,"total_results":2,"results":[{"id":1399,"media_type":"person","name":"Person Entry"},{"id":37854,"name":"One Piece Anime","first_air_date":"1999-10-20","genre_ids":[16,10759]}]}"#;
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",
                body.len(),
                body
            );
            sock.write_all(resp.as_bytes()).await.unwrap();
        });

        let db = Arc::new(Database::open_in_memory().unwrap());
        let vault = Arc::new(MemoryTestVault::new());
        let creds = Arc::new(CredentialService::new(vault, db.clone()));
        creds
            .set_credential("tmdb", "FAKE_TEST_KEY_0002".to_string())
            .unwrap();

        let provider =
            TmdbMetadataProvider::with_base_url(creds, db.clone(), format!("http://{}", addr));

        // Seed Series with TMDB TV ID 37854 first
        let series_item = db
            .upsert_media_item(&NewMediaItem {
                kind: MediaKind::Series,
                title: "One Piece Series".to_string(),
                original_title: None,
                overview: None,
                release_year: Some(2023),
                runtime_minutes: None,
                poster_url: None,
                backdrop_url: None,
                genres: vec![],
                origin: MediaOrigin::Tmdb,
                external_ref: Some(("tmdb".into(), "tv".into(), "37854".into())),
            })
            .unwrap();

        // Searching as Anime uses "tv_anime" external_ref namespace and skips "person" rows
        let anime_page = provider
            .search("One Piece", Some(MediaKind::Anime), 1)
            .await
            .unwrap();
        assert_eq!(anime_page.items.len(), 1);
        assert_eq!(anime_page.items[0].kind, MediaKind::Anime);
        assert_ne!(anime_page.items[0].id, series_item.id);
        assert!(db.prepare_stream(&series_item.id, Some(1), Some(1)).is_ok());

        server.await.unwrap();
    }
}
