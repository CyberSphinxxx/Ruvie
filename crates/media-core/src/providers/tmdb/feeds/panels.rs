use super::*;

// The WebView selects a panel, never a URL, hostname or arbitrary TMDB route.
#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum MetadataRequest {
    Search {
        kind: Target,
        query: String,
    },
    Season {
        id: String,
        season: i32,
    },
    Title {
        kind: Target,
        id: String,
        panel: Panel,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Target {
    Movie,
    Tv,
}
impl Target {
    fn kind(self) -> MediaKind {
        match self {
            Self::Movie => MediaKind::Movie,
            Self::Tv => MediaKind::Series,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Panel {
    Images,
    Facts,
    Credits,
    Recommendations,
}

impl TmdbMetadataProvider {
    pub async fn metadata(&self, request: MetadataRequest) -> CoreResult<Value> {
        match request {
            MetadataRequest::Search { kind, query } => {
                let kind = kind.kind();
                let query = query.trim();
                if query.is_empty() || query.chars().count() > 300 {
                    return Err(CoreError::InvalidInput("Invalid title search.".into()));
                }
                if self.direct() {
                    let q: String =
                        url::form_urlencoded::byte_serialize(query.as_bytes()).collect();
                    return self
                        .fetch_json(&format!(
                            "/search/{}?query={q}&include_adult=false&language=en-US&page=1",
                            tmdb_api_namespace(kind)
                        ))
                        .await;
                }
                let titles = self.feed_matches(query).await?;
                Ok(
                    json!({"results":titles.iter().filter(|t| t.matches(kind)).map(FeedTitle::related).collect::<Vec<_>>()}),
                )
            }
            MetadataRequest::Season { id, season } => {
                check_id(&id)?;
                if !(0..=999).contains(&season) {
                    return Err(CoreError::InvalidInput("Invalid season.".into()));
                }
                if self.direct() {
                    return self
                        .fetch_json(&format!("/tv/{id}/season/{season}?language=en-US"))
                        .await;
                }
                self.feed_season(&id, season).await.map(|v| v.1)
            }
            MetadataRequest::Title { kind, id, panel } => {
                check_id(&id)?;
                let kind = kind.kind();
                if self.direct() {
                    let suffix = match panel {
                        Panel::Images => "/images?include_image_language=en,ja,null",
                        Panel::Facts => "?language=en-US",
                        Panel::Credits => "/credits?language=en-US",
                        Panel::Recommendations => "/recommendations?language=en-US&page=1",
                    };
                    return self
                        .fetch_json(&format!("/{}/{id}{suffix}", tmdb_api_namespace(kind)))
                        .await;
                }
                let title = self.feed_title(&id, kind).await?;
                match panel {
                    Panel::Images => {
                        let backdrops = image_path(title.backdrop_url.as_deref())
                            .map(|p| json!({"file_path":p}))
                            .into_iter()
                            .collect::<Vec<_>>();
                        Ok(
                            json!({"logos":[],"backdrops":backdrops,"facts":{"vote_average":title.ratings["tmdb"]}}),
                        )
                    }
                    Panel::Facts => Ok(json!({"vote_average":title.ratings["tmdb"]})),
                    Panel::Credits => {
                        let members = title
                            .cast
                            .iter()
                            .take(30)
                            .filter_map(|c| {
                                Some(json!({
                                    "id":c["id"].as_u64()?, "name":c["name"].as_str()?,
                                    "character":c["character"].as_str().unwrap_or(""),
                                    "profile_path":image_path(c["profileUrl"].as_str())
                                }))
                            })
                            .collect::<Vec<_>>();
                        Ok(json!({"cast":members}))
                    }
                    Panel::Recommendations => {
                        let genre = title.genres.iter().find(|g| {
                            !g.contains('&')
                                && lookup_tmdb_genre_id(g, kind == MediaKind::Movie).is_some()
                        });
                        let rows = self
                            .discover(
                                kind,
                                genre.map(String::as_str),
                                1,
                                if genre.is_some() { 20 } else { 100 },
                            )
                            .await?;
                        let related = rows
                            .iter()
                            .filter(|t| {
                                t.id != title.id
                                    && t.matches(kind)
                                    && t.genres.iter().any(|g| title.genres.contains(g))
                            })
                            .take(20)
                            .map(FeedTitle::related)
                            .collect::<Vec<_>>();
                        Ok(json!({"results":related}))
                    }
                }
            }
        }
    }
}
