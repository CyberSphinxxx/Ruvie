use std::sync::Arc;

use serde::Deserialize;

use crate::credentials::build_credential_safe_http_client;
use crate::db::catalog::NewMediaItem;
use crate::db::Database;
use crate::domain::{MediaKind, MediaOrigin};
use crate::error::{CoreError, CoreResult};
use crate::providers::moods::find_mood;
use crate::providers::tmdb::CatalogPage;
use crate::providers::url_guard::read_bounded_bytes;

pub const ANILIST_GRAPHQL_URL: &str = "https://graphql.anilist.co";
const MAX_ANILIST_RESPONSE_BYTES: usize = 4 * 1024 * 1024;
pub const ANILIST_ATTRIBUTION: &str =
    "Anime and manga metadata by AniList (public, read-only catalog).";

#[derive(Debug, Deserialize)]
struct GqlResp {
    data: Option<GqlData>,
    errors: Option<Vec<serde_json::Value>>,
}

#[derive(Debug, Deserialize)]
struct GqlData {
    #[serde(rename = "Page")]
    page: Option<GqlPage>,
}

#[derive(Debug, Deserialize)]
struct GqlPage {
    #[serde(rename = "pageInfo")]
    page_info: Option<GqlPageInfo>,
    #[serde(default)]
    media: Vec<GqlMedia>,
}

#[derive(Debug, Deserialize)]
struct GqlPageInfo {
    #[serde(rename = "currentPage")]
    current_page: Option<u32>,
    #[serde(rename = "hasNextPage")]
    has_next_page: Option<bool>,
    total: Option<u32>,
}

#[derive(Debug, Deserialize)]
struct GqlMedia {
    id: u64,
    #[serde(rename = "idMal")]
    id_mal: Option<u64>,
    title: Option<GqlTitle>,
    description: Option<String>,
    #[serde(rename = "seasonYear")]
    season_year: Option<i32>,
    #[serde(rename = "coverImage")]
    cover_image: Option<GqlCover>,
    #[serde(rename = "bannerImage")]
    banner_image: Option<String>,
    #[serde(default)]
    genres: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct GqlTitle {
    english: Option<String>,
    romaji: Option<String>,
    native: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GqlCover {
    #[serde(rename = "extraLarge")]
    extra_large: Option<String>,
    large: Option<String>,
}

pub struct AniListMetadataProvider {
    db: Arc<Database>,
    http: reqwest::Client,
    endpoint: String,
}

impl AniListMetadataProvider {
    pub fn new(db: Arc<Database>) -> Self {
        Self {
            db,
            http: build_credential_safe_http_client(),
            endpoint: ANILIST_GRAPHQL_URL.to_string(),
        }
    }

    pub async fn search(
        &self,
        query: Option<&str>,
        kind: MediaKind,
        page: u32,
        genre: Option<&str>,
        mood: Option<&str>,
    ) -> CoreResult<CatalogPage> {
        if !matches!(kind, MediaKind::Anime | MediaKind::Manga) {
            return Err(CoreError::InvalidInput(
                "AniList only supports anime and manga metadata".to_string(),
            ));
        }
        let media_type = if kind == MediaKind::Manga {
            "MANGA"
        } else {
            "ANIME"
        };
        let clean_search = query.map(str::trim).filter(|s| !s.is_empty());
        let clean_genre = genre.map(str::trim).filter(|s| !s.is_empty());
        let mood_genres: Option<Vec<String>> = mood.and_then(find_mood).map(|m| m.genres);
        let genre_in: Option<Vec<String>> = if let Some(g) = clean_genre {
            Some(vec![g.to_string()])
        } else {
            mood_genres.clone()
        };
        let gql = r#"
            query ($search: String, $type: MediaType, $page: Int, $genreIn: [String]) {
              Page(page: $page, perPage: 20) {
                pageInfo { currentPage hasNextPage total }
                media(search: $search, type: $type, genre_in: $genreIn, isAdult: false, sort: POPULARITY_DESC) {
                  id
                  idMal
                  title { english romaji native }
                  description(asHtml: false)
                  seasonYear
                  coverImage { large extraLarge }
                  bannerImage
                  genres
                }
              }
            }
        "#;

        // Public metadata never needs an account token, including any saved by older versions.
        let req = self.http.post(&self.endpoint).json(&serde_json::json!({
            "query": gql,
            "variables": {
                "search": clean_search,
                "type": media_type,
                "page": page.max(1),
                "genreIn": genre_in,
            }
        }));

        let resp = req.send().await.map_err(|_| {
            CoreError::Offline("Unable to reach AniList GraphQL endpoint".to_string())
        })?;

        let status = resp.status().as_u16();
        if status == 401 || status == 403 {
            return Err(CoreError::SourceUnavailable(
                "AniList is temporarily refusing catalog requests. Try again later.".to_string(),
            ));
        }
        if status == 429 {
            return Err(CoreError::RateLimit(
                "AniList API rate limit reached; please wait before retrying.".to_string(),
            ));
        }
        if !resp.status().is_success() {
            return Err(CoreError::SourceUnavailable(format!(
                "AniList metadata request failed with HTTP {}",
                status
            )));
        }

        let bytes =
            read_bounded_bytes(resp, MAX_ANILIST_RESPONSE_BYTES, "AniList response").await?;
        let parsed: GqlResp = serde_json::from_slice(&bytes)
            .map_err(|_| CoreError::Internal("Failed to parse AniList response".to_string()))?;
        let page_obj = parsed.data.and_then(|d| d.page);
        if page_obj.is_none() {
            if let Some(errs) = parsed.errors.as_ref().filter(|e| !e.is_empty()) {
                let joined = errs
                    .iter()
                    .filter_map(|e| e.get("message").and_then(|m| m.as_str()))
                    .collect::<Vec<_>>()
                    .join("; ");
                let lower = joined.to_ascii_lowercase();
                if lower.contains("token")
                    || lower.contains("unauthorized")
                    || lower.contains("auth")
                {
                    return Err(CoreError::SourceUnavailable(
                        "AniList is temporarily refusing catalog requests. Try again later."
                            .to_string(),
                    ));
                }
                return Err(CoreError::SourceUnavailable(if joined.is_empty() {
                    "AniList GraphQL returned an error".to_string()
                } else {
                    format!("AniList GraphQL error: {}", joined)
                }));
            }
        }
        let mut items = Vec::new();
        let (cur_page, total_pages, total_results) = if let Some(p) = page_obj {
            let cp = p
                .page_info
                .as_ref()
                .and_then(|i| i.current_page)
                .unwrap_or(1);
            let lp = if p.page_info.as_ref().and_then(|i| i.has_next_page) == Some(true) {
                cp + 1
            } else {
                cp
            };
            let tot = p.page_info.as_ref().and_then(|i| i.total).unwrap_or(0);
            for m in p.media {
                if clean_genre.is_some() {
                    if let Some(ref allowed) = mood_genres {
                        let allowed_lower: Vec<String> =
                            allowed.iter().map(|s| s.to_ascii_lowercase()).collect();
                        if !m
                            .genres
                            .iter()
                            .any(|g| allowed_lower.contains(&g.to_ascii_lowercase()))
                        {
                            continue;
                        }
                    }
                }
                let title = m
                    .title
                    .as_ref()
                    .and_then(|t| {
                        t.english
                            .as_ref()
                            .filter(|s| !s.trim().is_empty())
                            .or_else(|| t.romaji.as_ref().filter(|s| !s.trim().is_empty()))
                            .or_else(|| t.native.as_ref().filter(|s| !s.trim().is_empty()))
                            .cloned()
                    })
                    .unwrap_or_else(|| format!("AniList #{}", m.id));
                let orig = m.title.and_then(|t| t.native);
                let item = self.db.upsert_media_item(&NewMediaItem {
                    kind,
                    title,
                    original_title: orig,
                    overview: m.description,
                    release_year: m.season_year,
                    runtime_minutes: None,
                    poster_url: m.cover_image.and_then(|c| c.extra_large.or(c.large)),
                    backdrop_url: m.banner_image,
                    genres: m.genres,
                    origin: MediaOrigin::Anilist,
                    external_ref: Some((
                        "anilist".to_string(),
                        media_type.to_ascii_lowercase(),
                        m.id.to_string(),
                    )),
                })?;
                if let Some(mal_id) = m.id_mal {
                    let _ = self.db.conn().execute(
                        "INSERT INTO external_refs (id, media_item_id, provider, namespace, external_id)
                         VALUES (?1, ?2, 'mal', ?3, ?4)
                         ON CONFLICT(provider, namespace, external_id) DO NOTHING",
                        rusqlite::params![
                            uuid::Uuid::new_v4().to_string(),
                            item.id,
                            media_type.to_ascii_lowercase(),
                            mal_id.to_string(),
                        ],
                    );
                }
                items.push(item);
            }
            (cp, lp, tot)
        } else {
            return Err(CoreError::SourceUnavailable(
                "Incomplete anime metadata. Try again.".into(),
            ));
        };

        Ok(CatalogPage {
            items,
            page: cur_page,
            total_pages,
            total_results,
            provider: "anilist".to_string(),
            attribution: Some(ANILIST_ATTRIBUTION.to_string()),
            notice: None,
        })
    }
}

impl AniListMetadataProvider {
    /// Fixed, read-only queries. Never accepts arbitrary GraphQL or a caller-supplied host.
    pub async fn discovery(
        &self,
        mode: &str,
        page: u32,
        ids: Vec<u64>,
    ) -> CoreResult<serde_json::Value> {
        if ids.len() > 50
            || ids.iter().any(|id| *id == 0 || *id > i32::MAX as u64)
            || !(1..=100).contains(&page)
        {
            return Err(CoreError::InvalidInput("Invalid discovery request".into()));
        }
        let fields = "id idMal type format status episodes chapters seasonYear startDate { year month day } title { english romaji native } description(asHtml:false) coverImage { large extraLarge } bannerImage genres averageScore trailer { id site } nextAiringEpisode { episode airingAt }";
        let query = match mode {
            "feed" => format!("query($page:Int!) {{ Page(page:$page,perPage:24) {{ pageInfo {{ hasNextPage }} media(type:ANIME,isAdult:false,sort:TRENDING_DESC) {{ {fields} }} }} }}"),
            "relations" if ids.len() == 1 => format!("query($ids:[Int]) {{ Page(perPage:1) {{ media(id_in:$ids,type:ANIME,isAdult:false) {{ {fields} streamingEpisodes {{ title thumbnail }} relations {{ edges {{ relationType node {{ {fields} }} }} }} }} }} }}"),
            "airing" if !ids.is_empty() => format!("query($ids:[Int]) {{ Page(perPage:50) {{ media(id_in:$ids,isAdult:false) {{ {fields} }} }} }}"),
            _ => return Err(CoreError::InvalidInput("Unknown discovery operation".into())),
        };
        let response = self
            .http
            .post(&self.endpoint)
            .json(&serde_json::json!({"query":query,"variables":{"page":page,"ids":ids}}))
            .send()
            .await
            .map_err(|_| CoreError::Offline("AniList could not be reached. Try again.".into()))?;
        if response.status().as_u16() == 429 {
            return Err(CoreError::RateLimit(
                "AniList is busy. Please wait before refreshing.".into(),
            ));
        }
        if !response.status().is_success() {
            return Err(CoreError::SourceUnavailable(format!(
                "AniList returned HTTP {}",
                response.status()
            )));
        }
        let bytes =
            read_bounded_bytes(response, MAX_ANILIST_RESPONSE_BYTES, "Anime discovery").await?;
        let mut value: serde_json::Value = serde_json::from_slice(&bytes)
            .map_err(|_| CoreError::SourceUnavailable("Invalid anime metadata".into()))?;
        if value.get("errors").is_some_and(|errors| {
            !errors.is_null() && errors.as_array().is_none_or(|errors| !errors.is_empty())
        }) {
            return Err(CoreError::SourceUnavailable(
                "Anime metadata is temporarily unavailable. Try again.".into(),
            ));
        }
        let media = value
            .pointer_mut("/data/Page/media")
            .and_then(|v| v.as_array_mut())
            .ok_or_else(|| {
                CoreError::SourceUnavailable("Incomplete anime metadata. Try again.".into())
            })?;
        for node in media {
            self.ingest_discovery_node(node)?;
            if let Some(edges) = node
                .pointer_mut("/relations/edges")
                .and_then(|v| v.as_array_mut())
            {
                for edge in edges {
                    if let Some(related) = edge.get_mut("node") {
                        self.ingest_discovery_node(related)?;
                    }
                }
            }
        }
        Ok(value)
    }
    fn ingest_discovery_node(&self, node: &mut serde_json::Value) -> CoreResult<()> {
        if node["type"] != "ANIME" {
            return Ok(());
        }
        let m: GqlMedia = serde_json::from_value(node.clone())
            .map_err(|_| CoreError::SourceUnavailable("Incomplete anime metadata".into()))?;
        let title = m
            .title
            .as_ref()
            .and_then(|t| t.english.clone().or(t.romaji.clone()))
            .unwrap_or_else(|| format!("Anime {}", m.id));
        let item = self.db.upsert_media_item(&NewMediaItem {
            kind: MediaKind::Anime,
            title,
            original_title: m.title.and_then(|t| t.romaji.or(t.native)),
            overview: m.description,
            release_year: m.season_year,
            runtime_minutes: None,
            poster_url: m.cover_image.and_then(|c| c.extra_large.or(c.large)),
            backdrop_url: m.banner_image,
            genres: m.genres,
            origin: MediaOrigin::Anilist,
            external_ref: Some(("anilist".into(), "anime".into(), m.id.to_string())),
        })?;
        node["ruvieId"] = serde_json::Value::String(item.id);
        // The exact AniList identity also resolves MAL in the stream adapter, avoiding title-only season guesses.
        Ok(())
    }
}

#[cfg(test)]
mod discovery_tests {
    use super::*;
    use crate::credentials::{CredentialService, MemoryTestVault};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[tokio::test]
    async fn public_catalog_and_discovery_work_with_default_settings_and_ignore_saved_tokens() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let endpoint = format!("http://{}", listener.local_addr().unwrap());
        let server = tokio::spawn(async move {
            for _ in 0..4 {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut buffer = vec![0; 16384];
                let count = socket.read(&mut buffer).await.unwrap();
                let request = String::from_utf8_lossy(&buffer[..count]).to_ascii_lowercase();
                assert!(!request.contains("authorization:"));
                assert!(!request.contains("expired_test_token"));
                let body = r#"{"data":{"Page":{"pageInfo":{"currentPage":1,"hasNextPage":true,"lastPage":1,"total":1},"media":[{"id":123,"type":"ANIME","title":{"english":"Public Story"},"genres":[],"trailer":{"id":"abcdefgh_12","site":"youtube"}}]}}}"#;
                let response = format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}", body.len(), body);
                socket.write_all(response.as_bytes()).await.unwrap();
            }
        });
        let db = Arc::new(Database::open_in_memory().unwrap());
        assert!(!db.get_settings().unwrap().anilist_enabled);
        let credentials = Arc::new(CredentialService::new(
            Arc::new(MemoryTestVault::new()),
            db.clone(),
        ));
        let mut provider = AniListMetadataProvider::new(db.clone());
        provider.endpoint = endpoint;
        for with_old_token in [false, true] {
            if with_old_token {
                credentials
                    .set_credential("anilist", "EXPIRED_TEST_TOKEN".into())
                    .unwrap();
            }
            let page = provider
                .search(None, MediaKind::Anime, 1, None, None)
                .await
                .unwrap();
            assert_eq!(page.items[0].title, "Public Story");
            assert_eq!(
                page.total_pages, 2,
                "hasNextPage must keep browsing available even when lastPage is inaccurate"
            );
            let discovery = provider.discovery("feed", 1, vec![]).await.unwrap();
            assert_eq!(
                discovery["data"]["Page"]["media"][0]["ruvieId"],
                page.items[0].id
            );
        }
        server.await.unwrap();
    }

    #[tokio::test]
    async fn discovery_preserves_exact_season_identity_and_rejects_unknown_queries() {
        let dir = tempfile::tempdir().unwrap();
        let core = crate::MediaCore::new(Some(dir.path().to_path_buf())).unwrap();
        let mut root = serde_json::json!({"id":123,"type":"ANIME","title":{"english":"Example Part Two","romaji":"Example 2"},"seasonYear":2026,"genres":["Drama"]});
        core.anilist.ingest_discovery_node(&mut root).unwrap();
        let first = root["ruvieId"].as_str().unwrap().to_string();
        core.anilist.ingest_discovery_node(&mut root).unwrap();
        assert_eq!(root["ruvieId"], first);
        let details = core.db.get_media_details(&first).unwrap();
        assert!(details
            .external_refs
            .iter()
            .any(|r| r.provider == "anilist" && r.external_id == "123"));
        assert!(core.anilist.discovery("mutation", 1, vec![]).await.is_err());
        assert!(core
            .anilist
            .discovery("relations", 1, vec![1, 2])
            .await
            .is_err());
    }
}
