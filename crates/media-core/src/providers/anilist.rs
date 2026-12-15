use super::requests::{Cooldown, Requests};
use sha2::{Digest, Sha256};
use std::sync::Arc;
use tokio::sync::Semaphore;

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
    requests: Requests,
    permits: Semaphore,
    cooldown: Cooldown,
}

impl AniListMetadataProvider {
    pub fn new(db: Arc<Database>) -> Self {
        Self {
            db,
            http: build_credential_safe_http_client(),
            endpoint: ANILIST_GRAPHQL_URL.to_string(),
            requests: Requests::default(),
            permits: Semaphore::new(2),
            cooldown: Cooldown::default(),
        }
    }

    /// Anime, manga, discovery and novel metadata share one per-device budget.
    /// Only fixed queries constructed in Rust reach this method.
    pub(crate) async fn graphql(&self, body: serde_json::Value) -> CoreResult<Arc<str>> {
        let payload = body.to_string();
        let key = Sha256::digest(payload.as_bytes()).into();
        self.requests
            .share(key, async || {
                self.cooldown.check()?;
                let _permit = tokio::time::timeout(
                    std::time::Duration::from_secs(12),
                    self.permits.acquire(),
                )
                .await
                .map_err(|_| {
                    CoreError::RateLimit("AniList is busy. Please try again later.".into())
                })?
                .map_err(|_| CoreError::SourceUnavailable("AniList is unavailable.".into()))?;
                self.cooldown.check()?;
                let response = self
                    .http
                    .post(&self.endpoint)
                    .header("Content-Type", "application/json")
                    .header(
                        "User-Agent",
                        "Ruvie/1 (https://github.com/CyberSphinxxx/Ruvie)",
                    )
                    .body(payload)
                    .send()
                    .await
                    .map_err(|_| {
                        CoreError::Offline(
                            "Unable to reach AniList. Imported media still works offline.".into(),
                        )
                    })?;
                self.cooldown.observe(&response)?;
                match response.status().as_u16() {
                    200..=299 => (),
                    408 | 500..=599 => {
                        return Err(CoreError::Offline(
                            "AniList is temporarily unavailable.".into(),
                        ))
                    }
                    401 | 403 => {
                        return Err(CoreError::SourceUnavailable(
                            "AniList is temporarily refusing catalog requests. Try again later."
                                .into(),
                        ))
                    }
                    status => {
                        return Err(CoreError::SourceUnavailable(format!(
                            "AniList metadata request failed with HTTP {status}"
                        )))
                    }
                }
                let bytes =
                    read_bounded_bytes(response, MAX_ANILIST_RESPONSE_BYTES, "AniList response")
                        .await?;
                String::from_utf8(bytes)
                    .map_err(|_| CoreError::SourceUnavailable("Invalid AniList response.".into()))
            })
            .await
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
        let body = self
            .graphql(serde_json::json!({
                "query": gql,
                "variables": {
                    "search": clean_search,
                    "type": media_type,
                    "page": page.max(1),
                    "genreIn": genre_in,
                }
            }))
            .await?;
        let parsed: GqlResp = serde_json::from_str(&body)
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
        let mut inputs = Vec::new();
        let mut secondary = Vec::new();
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
                inputs.push(NewMediaItem {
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
                });
                secondary.push(m.id_mal.map(|id| {
                    (
                        "mal".to_string(),
                        media_type.to_ascii_lowercase(),
                        id.to_string(),
                    )
                }));
            }
            (cp, lp, tot)
        } else {
            return Err(CoreError::SourceUnavailable(
                "Incomplete anime metadata. Try again.".into(),
            ));
        };

        Ok(CatalogPage {
            items: self.db.upsert_media_items_with_refs(&inputs, &secondary)?,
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
        let body = self
            .graphql(serde_json::json!({"query":query,"variables":{"page":page,"ids":ids}}))
            .await?;
        let mut value: serde_json::Value = serde_json::from_str(&body)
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
        self.ingest_discovery_nodes(media)?;
        Ok(value)
    }

    fn ingest_discovery_nodes(&self, media: &mut [serde_json::Value]) -> CoreResult<()> {
        // Visit roots and nested seasons in the same order before and after the
        // transaction. Never infer a related title's identity from its position.
        fn visit(
            media: &mut [serde_json::Value],
            mut apply: impl FnMut(&mut serde_json::Value) -> CoreResult<()>,
        ) -> CoreResult<()> {
            for node in media {
                if node["type"] == "ANIME" {
                    apply(node)?;
                }
                if let Some(edges) = node
                    .pointer_mut("/relations/edges")
                    .and_then(|v| v.as_array_mut())
                {
                    for edge in edges {
                        if let Some(other) = edge.get_mut("node").filter(|v| v["type"] == "ANIME") {
                            apply(other)?;
                        }
                    }
                }
            }
            Ok(())
        }
        let mut inputs = Vec::new();
        let mut ids = std::collections::HashMap::new();
        visit(media, |node| {
            let m = GqlMedia::deserialize(&*node)
                .map_err(|_| CoreError::SourceUnavailable("Incomplete anime metadata".into()))?;
            if ids.contains_key(&m.id) {
                return Ok(());
            }
            ids.insert(m.id, inputs.len());
            let title = m
                .title
                .as_ref()
                .and_then(|t| t.english.clone().or(t.romaji.clone()))
                .unwrap_or_else(|| format!("Anime {}", m.id));
            inputs.push(NewMediaItem {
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
            });
            Ok(())
        })?;
        let items = self.db.upsert_media_items(&inputs)?;
        visit(media, |node| {
            if let Some(index) = node["id"].as_u64().and_then(|id| ids.get(&id)) {
                node["ruvieId"] = serde_json::Value::String(items[*index].id.clone());
            }
            Ok(())
        })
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
                let body = r#"{"data":{"Page":{"pageInfo":{"currentPage":1,"hasNextPage":true,"lastPage":1,"total":1},"media":[{"id":123,"idMal":456,"type":"ANIME","title":{"english":"Public Story"},"genres":[],"trailer":{"id":"abcdefgh_12","site":"youtube"}}]}}}"#;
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
            assert!(db
                .get_media_details(&page.items[0].id)
                .unwrap()
                .external_refs
                .iter()
                .any(|r| r.provider == "mal" && r.namespace == "anime" && r.external_id == "456"));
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
        core.anilist
            .ingest_discovery_nodes(std::slice::from_mut(&mut root))
            .unwrap();
        let first = root["ruvieId"].as_str().unwrap().to_string();
        root["relations"] = serde_json::json!({"edges":[
            {"node":{"type":"MANGA","id":123}},
            {"node":{"type":"ANIME","id":222,"title":{"english":"Prequel"}}},
            {"node":{"type":"ANIME","id":123,"title":{"english":"Duplicate"}}}
        ]});
        core.anilist
            .ingest_discovery_nodes(std::slice::from_mut(&mut root))
            .unwrap();
        assert_eq!(root["ruvieId"], first);
        let edges = &root["relations"]["edges"];
        assert!(edges[0]["node"]["ruvieId"].is_null());
        assert_ne!(edges[1]["node"]["ruvieId"], first);
        assert_eq!(edges[2]["node"]["ruvieId"], first);
        assert_eq!(
            core.db.get_media_item(&first).unwrap().unwrap().title,
            "Example Part Two"
        );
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

    #[tokio::test]
    async fn novel_discovery_and_search_share_limits_and_identical_requests() {
        let db = Arc::new(Database::open_in_memory().unwrap());
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut provider = AniListMetadataProvider::new(db.clone());
        provider.endpoint = format!("http://{}", listener.local_addr().unwrap());
        let anilist = Arc::new(provider);
        let novels = crate::novels::NovelService::with_provider(db.clone(), anilist.clone());
        let server = tokio::spawn(async move {
            for (status, body) in [
                (
                    "200 OK",
                    r#"{"data":{"Page":{"media":[{"id":12,"type":"ANIME","title":{"english":"One"}}]}}}"#,
                ),
                (
                    "200 OK",
                    r#"{"data":{"Page":{"media":[{"id":19,"title":{"english":"Novel"}}]}}}"#,
                ),
                ("429 Too Many Requests", ""),
            ] {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut buf = vec![0; 16384];
                let n = socket.read(&mut buf).await.unwrap();
                assert!(!String::from_utf8_lossy(&buf[..n])
                    .to_lowercase()
                    .contains("authorization:"));
                let reply=format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\nRetry-After: 10\r\nConnection: close\r\n\r\n{body}",body.len());
                socket.write_all(reply.as_bytes()).await.unwrap();
            }
        });
        let burst = (0..40).map(|_| anilist.discovery("airing", 1, vec![12]));
        let values = futures_util::future::try_join_all(burst).await.unwrap();
        assert!(values
            .iter()
            .all(|v| v["data"]["Page"]["media"][0]["id"] == 12));
        let page = novels.search(Some("test phrase"), 1).await.unwrap();
        assert_eq!(page.books[0].title, "Novel");
        let key: String = db
            .conn()
            .query_row(
                "SELECT cache_key FROM provider_cache WHERE provider='anilist'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(!key.contains("test phrase"));
        novels
            .import(crate::novels::NovelImport {
                book_id: Some(page.books[0].id.clone()),
                title: "Novel".into(),
                author: None,
                text: "Chapter 1\n\nPage".into(),
            })
            .unwrap();
        assert!(matches!(
            anilist.search(None, MediaKind::Manga, 1, None, None).await,
            Err(CoreError::RateLimit(_))
        ));
        assert!(matches!(
            anilist.discovery("feed", 1, vec![]).await,
            Err(CoreError::RateLimit(_))
        ));
        assert!(matches!(
            novels.search(None, 1).await,
            Err(CoreError::RateLimit(_))
        ));
        let saved = novels.search(Some("test phrase"), 1).await.unwrap();
        assert_eq!(saved.books[0].chapter_count, 1);
        assert!(saved.books[0].imported_at.is_some());
        novels.clear_catalog_cache().unwrap();
        assert!(db.get_cache_entry(&key).unwrap().is_none());
        assert_eq!(novels.list().unwrap().len(), 1);
        server.await.unwrap();
    }
}
