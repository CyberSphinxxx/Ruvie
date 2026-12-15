//! Keyless catalog. Reuse TMDB namespaces only for records with an actual TMDB ID.
//! A title match is never sufficient to attach playback history or an episode list.
use super::*;
use serde_json::{json, Value};
use std::collections::HashSet;

mod episodes;
mod panels;
mod series;
pub use panels::MetadataRequest;

const FEED_TTL: i64 = 6 * HOUR;
const TITLE_TTL: i64 = 24 * HOUR;

#[derive(Deserialize)]
struct FeedTitle {
    id: u64,
    #[serde(alias = "mediaType")]
    media_type: String,
    #[serde(default)]
    tmdb_id: Option<u64>,
    #[serde(default)]
    title: String,
    #[serde(default)]
    overview: Option<String>,
    #[serde(alias = "releaseYear")]
    release_year: Option<i32>,
    #[serde(alias = "releaseDate")]
    release_date: Option<String>,
    #[serde(default)]
    genres: Vec<String>,
    #[serde(alias = "posterUrl")]
    poster_url: Option<String>,
    #[serde(alias = "backdropUrl")]
    backdrop_url: Option<String>,
    imdb_id: Option<String>,
    tvdb_id: Option<u64>,
    #[serde(default)]
    ratings: Value,
    #[serde(default)]
    cast: Vec<Value>,
    #[serde(default)]
    runtime: Option<i32>,
    #[serde(default)]
    adult: bool,
}

#[derive(Deserialize)]
struct SearchPage {
    results: Vec<Value>,
}

fn image_path(url: Option<&str>) -> Option<String> {
    let (size, file) = url?
        .strip_prefix("https://image.tmdb.org/t/p/")?
        .split_once('/')?;
    if !(size == "original"
        || size
            .strip_prefix('w')
            .is_some_and(|s| s.parse::<u32>().is_ok()))
        || !file
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        || !matches!(
            file.rsplit('.').next(),
            Some("png" | "jpg" | "webp" | "jpeg")
        )
    {
        return None;
    }
    Some(format!("/{file}"))
}

impl FeedTitle {
    fn kind(&self) -> Option<MediaKind> {
        if self.id == 0
            || self.id > 999_999_999_999
            || self.adult
            || self.title.trim().is_empty()
            || self.tmdb_id.is_some_and(|id| id != self.id)
            || self.genres.iter().any(|g| g.eq_ignore_ascii_case("adult"))
        {
            return None;
        }
        match self.media_type.as_str() {
            "movie" => Some(MediaKind::Movie),
            "tv" => Some(MediaKind::Series),
            _ => None,
        }
    }
    fn matches(&self, kind: MediaKind) -> bool {
        if kind == MediaKind::Anime {
            self.kind() == Some(MediaKind::Series) && self.genres.iter().any(|g| g == "Animation")
        } else {
            self.kind() == Some(kind)
        }
    }
    fn item(&self, db: &Database, kind: MediaKind) -> CoreResult<MediaItem> {
        db.upsert_media_item(&self.as_input(kind))
    }
    fn as_input(&self, kind: MediaKind) -> NewMediaItem {
        NewMediaItem {
            kind,
            title: self.title.clone(),
            original_title: None,
            overview: non_empty(self.overview.clone()),
            release_year: self
                .release_year
                .or_else(|| self.release_date.as_ref()?.get(..4)?.parse().ok()),
            runtime_minutes: self.runtime.filter(|v| *v > 0),
            poster_url: tmdb_image_url(image_path(self.poster_url.as_deref()), "w500"),
            backdrop_url: tmdb_image_url(image_path(self.backdrop_url.as_deref()), "w1280"),
            genres: self.genres.clone(),
            origin: MediaOrigin::Tmdb,
            external_ref: Some((
                "tmdb".into(),
                tmdb_external_namespace(kind).into(),
                self.id.to_string(),
            )),
        }
    }
    fn related(&self) -> Value {
        json!({"id":self.id, "title":self.title, "release_date":self.release_date,
            "poster_path":image_path(self.poster_url.as_deref()), "overview":self.overview})
    }
}

pub(super) fn page_of(items: Vec<MediaItem>, page: u32, size: u32, more: bool) -> CatalogPage {
    // The feed has no total. Report a lower bound and offer one further page.
    let total_results = (page - 1) * size + items.len() as u32 + u32::from(more);
    CatalogPage {
        items,
        page,
        total_results,
        total_pages: (page + u32::from(more)).min(500),
        provider: "tmdb".into(),
        attribution: Some(format!("Metadata via FlickLedger. {TMDB_ATTRIBUTION}")),
        notice: None,
    }
}

pub(super) fn valid_imdb(id: &str) -> bool {
    id.strip_prefix("tt")
        .is_some_and(|s| (7..=12).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_digit()))
}

pub(super) fn check_id(id: &str) -> CoreResult<u64> {
    if !id.starts_with('0') && id.len() <= 12 && id.bytes().all(|b| b.is_ascii_digit()) {
        if let Ok(n) = id.parse::<u64>() {
            return Ok(n);
        }
    }
    Err(CoreError::InvalidInput("Invalid catalog ID.".into()))
}

impl TmdbMetadataProvider {
    async fn feed_matches(&self, query: &str) -> CoreResult<Vec<FeedTitle>> {
        let q: String = url::form_urlencoded::byte_serialize(query.as_bytes()).collect();
        let path = format!("/search?q={q}");
        let page: SearchPage = self.read(Service::Feed, &path, FEED_TTL).await?;
        // This public search also returns people. Ignore them before normalizing titles.
        Ok(page
            .results
            .into_iter()
            .filter_map(|v| serde_json::from_value::<FeedTitle>(v).ok())
            .filter(|t| t.kind().is_some())
            .take(50)
            .collect())
    }

    /// Explicit offline path. This must never call a remote service or the credential vault.
    pub fn search_on_device(
        &self,
        query: &str,
        kind: Option<MediaKind>,
    ) -> CoreResult<CatalogPage> {
        let query = query.trim();
        if query.is_empty() || query.chars().count() > 300 {
            return Err(CoreError::InvalidInput(
                "Enter a search of 1 to 300 characters".into(),
            ));
        }
        if self.db.get_settings()?.incognito_mode
            || matches!(kind, Some(MediaKind::Anime | MediaKind::Manga))
        {
            return Err(CoreError::Offline(
                "Reconnect to search this catalog.".into(),
            ));
        }
        let items = self.db.known_movie_tv_matches(query, kind)?;
        let mut result = page_of(items, 1, 0, false);
        result.attribution = None;
        result.notice =
            Some("Offline. Searching movie and TV titles already on this device.".into());
        Ok(result)
    }

    pub(super) async fn feed_search(
        &self,
        query: &str,
        kind: Option<MediaKind>,
        page: u32,
    ) -> CoreResult<CatalogPage> {
        // The feed returns only one ranked set. Supplement it with local hits
        // without disclosing previously visited titles to another service.
        if page > 1 {
            return Ok(page_of(Vec::new(), 1, 0, false));
        }
        let mut items = Vec::new();
        let mut seen = HashSet::new();
        let mut failure = None;
        match self.feed_matches(query).await {
            Ok(titles) => {
                for title in titles {
                    let Some(actual) = kind.or_else(|| title.kind()) else {
                        continue;
                    };
                    if title.matches(actual) && seen.insert((title.media_type.clone(), title.id)) {
                        items.push(title.as_input(actual));
                    }
                }
            }
            Err(error) => failure = Some(error),
        }
        let mut items = self.db.upsert_media_items(&items)?;
        if kind != Some(MediaKind::Anime) && self.db.get_settings().is_ok_and(|s| !s.incognito_mode)
        {
            for item in self.db.known_movie_tv_matches(query, kind)? {
                if !items.iter().any(|m| m.id == item.id) {
                    items.push(item);
                }
            }
            items.sort_by_key(|m| !m.title.eq_ignore_ascii_case(query));
        }
        let mut result = page_of(items, 1, 0, false);
        if let Some(error) = failure {
            if result.items.is_empty() {
                return Err(error);
            }
            result.notice =
                Some("Online search is unavailable. Showing titles already on this device.".into());
        }
        Ok(result)
    }

    pub(super) async fn feed_imdb(
        &self,
        id: &str,
        kind: Option<MediaKind>,
    ) -> CoreResult<Option<MediaItem>> {
        let title: FeedTitle = self
            .read(Service::Feed, &format!("/v1/imdb/{id}.json"), TITLE_TTL)
            .await?;
        if title.imdb_id.as_deref() != Some(id) {
            return Err(CoreError::SourceUnavailable(
                "The catalog returned a different title.".into(),
            ));
        }
        let Some(actual) = title
            .kind()
            .filter(|k| kind.is_none_or(|wanted| *k == wanted))
        else {
            return Ok(None);
        };
        title.item(&self.db, actual).map(Some)
    }

    async fn discover(
        &self,
        kind: MediaKind,
        genre: Option<&str>,
        page: u32,
        size: u32,
    ) -> CoreResult<Vec<FeedTitle>> {
        let mut path = format!(
            "/discover.json?type={}&format=full&sort=popular&page={page}&limit={size}",
            tmdb_api_namespace(kind)
        );
        if let Some(g) = genre {
            path.push_str("&genre=");
            path.extend(url::form_urlencoded::byte_serialize(g.as_bytes()));
        }
        self.read(Service::Feed, &path, FEED_TTL).await
    }

    pub(super) async fn feed_browse(
        &self,
        kind: MediaKind,
        mood: Option<&str>,
        genre: Option<&str>,
        page: u32,
    ) -> CoreResult<CatalogPage> {
        let page = page.clamp(1, 500);
        let movie = kind == MediaKind::Movie;
        let genre_id = genre.and_then(|g| lookup_tmdb_genre_id(g, movie));
        let mood_ids = mood
            .and_then(find_mood)
            .map(|m| {
                if movie {
                    m.tmdb_movie_genre_ids
                } else {
                    m.tmdb_tv_genre_ids
                }
            })
            .unwrap_or_default();
        let filter = genre_id
            .or_else(|| (kind == MediaKind::Anime).then_some(16))
            .or_else(|| {
                if mood_ids.len() == 1 {
                    mood_ids.first().copied()
                } else {
                    None
                }
            });
        let label = if movie {
            filter.and_then(tmdb_movie_genre_name)
        } else {
            filter.and_then(tmdb_tv_genre_name)
        };
        // Compound TV genres and OR filters aren't supported by the feed.
        let remote = label.filter(|s| !s.contains('&'));
        let size = if remote != label || !mood_ids.is_empty() {
            100
        } else {
            20
        };
        let titles = self.discover(kind, remote, page, size).await?;
        let more = titles.len() >= size as usize;
        let mut items = vec![];
        let mut seen = HashSet::new();
        for row in titles {
            if !row.matches(kind) || !seen.insert(row.id) {
                continue;
            }
            let genres: Vec<_> = row
                .genres
                .iter()
                .filter_map(|s| lookup_tmdb_genre_id(s, movie))
                .collect();
            if genre_id.is_some_and(|g| !genres.contains(&g))
                || (!mood_ids.is_empty() && !genres.iter().any(|g| mood_ids.contains(g)))
            {
                continue;
            }
            items.push(row.as_input(kind));
        }
        Ok(page_of(
            self.db.upsert_media_items(&items)?,
            page,
            size,
            more,
        ))
    }

    async fn feed_title(&self, id: &str, kind: MediaKind) -> CoreResult<FeedTitle> {
        let n = check_id(id)?;
        let path = format!("/v1/title/{}/{id}.json", tmdb_api_namespace(kind));
        let title: FeedTitle = self.read(Service::Feed, &path, TITLE_TTL).await?;
        if title.id != n || !title.matches(kind) {
            return Err(CoreError::SourceUnavailable(
                "The catalog returned a different title.".into(),
            ));
        }
        Ok(title)
    }

    pub(super) async fn feed_details(&self, id: &str, kind: MediaKind) -> CoreResult<MediaItem> {
        self.feed_title(id, kind).await?.item(&self.db, kind)
    }
}
