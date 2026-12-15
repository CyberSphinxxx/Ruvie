use super::*;

#[derive(Deserialize)]
struct FindResults {
    movie_results: Vec<TmdbRawItem>,
    tv_results: Vec<TmdbRawItem>,
}

enum Identifier<'a> {
    Imdb(&'a str),
    Tmdb(MediaKind, &'a str),
}

fn parse(q: &str) -> CoreResult<Option<Identifier<'_>>> {
    if feeds::valid_imdb(q) {
        return Ok(Some(Identifier::Imdb(q)));
    }
    for (prefix, kind) in [
        ("tmdb:movie:", MediaKind::Movie),
        ("tmdb:tv:", MediaKind::Series),
        ("tmdb:series:", MediaKind::Series),
    ] {
        if let Some(id) = q.strip_prefix(prefix) {
            feeds::check_id(id)?;
            return Ok(Some(Identifier::Tmdb(kind, id)));
        }
    }
    // A bare number might be a title (e.g. 1917), and movie and TV IDs overlap.
    Ok(None)
}

impl TmdbMetadataProvider {
    pub(super) async fn search_identifier(
        &self,
        query: &str,
        kind: Option<MediaKind>,
        page: u32,
    ) -> CoreResult<Option<CatalogPage>> {
        if kind == Some(MediaKind::Anime) {
            return Ok(None);
        }
        let normalized = query.to_ascii_lowercase();
        let Some(identifier) = parse(&normalized)? else {
            return Ok(None);
        };
        let direct = self.direct();
        let mut items = Vec::new();
        if page <= 1 {
            match identifier {
                Identifier::Tmdb(actual, id) => {
                    if kind.is_none_or(|k| k == actual) {
                        items.push(self.fetch_details(id, actual).await?);
                    }
                }
                Identifier::Imdb(id) if !direct => {
                    items.extend(self.feed_imdb(id, kind).await?);
                }
                Identifier::Imdb(id) => {
                    let found: FindResults = self
                        .fetch_json(&format!(
                            "/find/{id}?external_source=imdb_id&language=en-US"
                        ))
                        .await?;
                    // Ignore people, episodes and seasons returned by /find.
                    for (actual, rows) in [
                        (MediaKind::Movie, found.movie_results),
                        (MediaKind::Series, found.tv_results),
                    ] {
                        if kind.is_some_and(|k| k != actual) {
                            continue;
                        }
                        for row in rows {
                            if !row.adult
                                && row.id > 0
                                && row
                                    .media_type
                                    .as_deref()
                                    .is_none_or(|t| t == tmdb_api_namespace(actual))
                            {
                                if let Some(input) = Self::normalize(row, actual) {
                                    items.push(self.db.upsert_media_item(&input)?);
                                }
                            }
                        }
                    }
                }
            }
        }
        let mut result = feeds::page_of(items, 1, 0, false);
        if direct {
            result.attribution = Some(TMDB_ATTRIBUTION.into());
        }
        Ok(Some(result))
    }
}
