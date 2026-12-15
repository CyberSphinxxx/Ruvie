use super::*;

#[derive(Deserialize)]
struct Season {
    id: u64,
    number: i32,
    name: Option<String>,
    #[serde(rename = "episodeOrder")]
    order: Option<u32>,
}

#[derive(Deserialize)]
struct Episode {
    number: Option<i32>,
    season: i32,
    name: Option<String>,
    image: Option<EpisodeImage>,
}
#[derive(Deserialize)]
struct EpisodeImage {
    medium: Option<String>,
}

fn no_episodes() -> CoreError {
    CoreError::SourceUnavailable("No matching episode list. Enter the season and episode in the player or connect TMDB in Settings.".into())
}

impl TmdbMetadataProvider {
    async fn maze_id(&self, title: &FeedTitle) -> CoreResult<u64> {
        let imdb = title
            .imdb_id
            .as_deref()
            .filter(|id| valid_imdb(id))
            .map(|id| format!("/lookup/shows?imdb={id}"));
        let tvdb = title
            .tvdb_id
            .filter(|id| *id > 0)
            .map(|id| format!("/lookup/shows?thetvdb={id}"));
        for path in [imdb, tvdb].into_iter().flatten() {
            let show: Option<u64> = self.read(Service::Maze, &path, TITLE_TTL).await?;
            if let Some(id) = show.filter(|id| *id > 0) {
                return Ok(id);
            }
        }
        Err(no_episodes())
    }

    pub(in crate::providers::tmdb) async fn feed_season(
        &self,
        id: &str,
        number: i32,
    ) -> CoreResult<(StreamOptions, Value)> {
        let title = self.feed_title(id, MediaKind::Series).await?;
        let show = self.maze_id(&title).await?;
        let mut rows: Vec<Season> = self
            .read(Service::Maze, &format!("/shows/{show}/seasons"), FEED_TTL)
            .await?;
        rows.retain(|s| (1..=999).contains(&s.number) && s.id > 0);
        rows.sort_by_key(|s| s.number);
        let selected = rows
            .iter()
            .find(|s| s.number == number)
            .ok_or_else(no_episodes)?;
        let mut list: Vec<Episode> = self
            .read(
                Service::Maze,
                &format!("/seasons/{}/episodes", selected.id),
                FEED_TTL,
            )
            .await?;
        list.sort_by_key(|ep| ep.number);
        let mut episodes = Vec::new();
        let mut stills = Vec::new();
        let mut seen = HashSet::new();
        for ep in list {
            // Never invent numbers for unnumbered specials or use positions as episode IDs.
            let Some(n) = ep.number.filter(|n| (1..=9999).contains(n)) else {
                continue;
            };
            if ep.season != number || !seen.insert(n) {
                continue;
            }
            let still = ep
                .image
                .and_then(|i| i.medium)
                .filter(|s| s.starts_with("https://static.tvmaze.com/uploads/images/"));
            stills.push(json!({"episode_number":n,"still_url":still}));
            episodes.push(StreamEpisode {
                episode_number: n,
                title: non_empty(ep.name).unwrap_or_else(|| format!("Episode {n}")),
            });
        }
        if episodes.is_empty() {
            return Err(no_episodes());
        }
        let seasons = rows
            .into_iter()
            .map(|s| StreamSeason {
                season_number: s.number,
                name: non_empty(s.name).unwrap_or_else(|| format!("Season {}", s.number)),
                episode_count: if s.number == number {
                    episodes.len() as u32
                } else {
                    s.order.unwrap_or_default()
                },
            })
            .collect();
        Ok((
            StreamOptions { seasons, episodes },
            json!({"episodes":stills}),
        ))
    }
}
