use super::*;
use std::sync::LazyLock;

// A curated subset of Wikidata (CC0). See docs/direct-catalog.md.
// IDs are Wikidata Q numbers for groups and TMDB movie IDs for members.
#[derive(Deserialize)]
struct FilmSeries {
    id: u64,
    name: String,
    movies: Vec<u64>,
}

static SERIES: LazyLock<Vec<FilmSeries>> =
    LazyLock::new(|| serde_json::from_str(include_str!("film-series.json")).unwrap_or_default());

impl TmdbMetadataProvider {
    pub(in crate::providers::tmdb) async fn feed_collection(
        &self,
        tmdb_id: &str,
    ) -> CoreResult<Option<MovieCollection>> {
        let id = check_id(tmdb_id)?;
        let Some(group) = SERIES.iter().find(|g| g.movies.contains(&id)) else {
            return Ok(None);
        };
        let mut movies = self.db.known_movies(&group.movies)?;
        // One shared search per series at most, never a request per sequel.
        // A name or release year alone cannot establish membership.
        if movies.len() < group.movies.len() {
            if let Ok(titles) = self.feed_matches(&group.name).await {
                for title in titles {
                    if title.kind() == Some(MediaKind::Movie) && group.movies.contains(&title.id) {
                        if let std::collections::btree_map::Entry::Vacant(entry) =
                            movies.entry(title.id)
                        {
                            entry.insert(title.item(&self.db, MediaKind::Movie)?);
                        }
                    }
                }
            }
        }
        if !movies.contains_key(&id) || movies.len() < 2 {
            return Ok(None);
        }
        let mut items: Vec<_> = movies.into_values().collect();
        items.sort_by_key(|m| m.release_year.unwrap_or(i32::MAX));
        Ok(Some(MovieCollection {
            id: group.id,
            source: "wikidata".into(),
            name: group.name.clone(),
            items,
        }))
    }
}

#[test]
fn film_series_have_unique_members_and_bounded_queries() {
    let mut ids = HashSet::new();
    let mut groups = HashSet::new();
    assert!(!SERIES.is_empty());
    for group in SERIES.iter() {
        assert!(groups.insert(group.id));
        assert!((2..=32).contains(&group.movies.len()));
        assert!((2..=80).contains(&group.name.len()));
        for &id in &group.movies {
            assert!(ids.insert(id) && (1..=999_999_999_999).contains(&id));
        }
    }
}
