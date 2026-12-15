//! Development-only public metadata bridge. Secrets stay inside the OS vault.
use ruvie_core::{
    domain::MediaKind,
    error::{CoreError, CoreResult},
    providers::CatalogPage,
    MediaCore,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    io::{self, BufRead, Write},
    path::PathBuf,
};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request {
    id: u64,
    op: String,
    request: Option<ruvie_core::providers::tmdb::MetadataRequest>,
    provider: Option<String>,
    query: Option<String>,
    kind: Option<MediaKind>,
    page: Option<u32>,
    genre: Option<String>,
    mood: Option<String>,
    media_id: Option<String>,
    tmdb_id: Option<String>,
    season: Option<i32>,
}

async fn handle(core: &MediaCore, r: Request) -> CoreResult<Value> {
    let page = r.page.unwrap_or(1);
    if !(1..=500).contains(&page)
        || r.query.as_ref().is_some_and(|s| s.chars().count() > 160)
        || r.genre.as_ref().is_some_and(|s| s.len() > 100)
        || r.mood.as_ref().is_some_and(|s| s.len() > 100)
    {
        return Err(CoreError::InvalidInput("Invalid catalog request.".into()));
    }
    if r.op == "metadata" {
        let request = r
            .request
            .ok_or_else(|| CoreError::InvalidInput("Missing panel.".into()))?;
        return core.tmdb.metadata(request).await;
    }
    if r.op == "novels" {
        return serde_json::to_value(core.novels.search(r.query.as_deref(), page).await?)
            .map_err(|_| CoreError::Internal("Could not read novel metadata.".into()));
    }
    if r.op == "movieCollection" {
        let mut result = core
            .tmdb
            .movie_collection(r.tmdb_id.as_deref().unwrap_or(""))
            .await?;
        if let Some(collection) = &mut result {
            for item in &mut collection.items {
                let detail = core.db.get_media_details(&item.id)?;
                if let Some(reference) = detail
                    .external_refs
                    .iter()
                    .find(|r| r.provider == "tmdb" && r.namespace == "movie")
                {
                    item.id = format!("tmdb:movie:{}", reference.external_id);
                }
            }
        }
        return Ok(json!(result));
    }
    if r.op == "streamOptions" {
        return Ok(json!(
            core.tmdb
                .stream_options(r.tmdb_id.as_deref().unwrap_or(""), r.season.unwrap_or(1),)
                .await?
        ));
    }
    if r.op == "details" {
        let id = r.media_id.as_deref().unwrap_or("");
        let parts: Vec<_> = id.split(':').collect();
        if parts.len() != 3 || !parts[2].bytes().all(|b| b.is_ascii_digit()) {
            return Err(CoreError::InvalidInput("Invalid catalog ID.".into()));
        }
        let kind = MediaKind::parse(parts[1])
            .ok_or_else(|| CoreError::InvalidInput("Invalid media type.".into()))?;
        let mut detail = if parts[0] == "tmdb" {
            let item = core.tmdb.fetch_details(parts[2], kind).await?;
            core.db.get_media_details(&item.id)?
        } else if parts[0] == "anilist" && (kind == MediaKind::Anime || kind == MediaKind::Manga) {
            let namespace = kind.as_str();
            let local_id:String=core.db.conn().query_row("SELECT media_item_id FROM external_refs WHERE provider='anilist' AND namespace=?1 AND external_id=?2",rusqlite::params![namespace,parts[2]],|r|r.get(0)).map_err(|_|CoreError::SourceUnavailable("Open this title from its catalog to load its metadata.".into()))?;
            core.db.get_media_details(&local_id)?
        } else {
            return Err(CoreError::SourceUnavailable(
                "Open this title from its catalog to load its metadata.".into(),
            ));
        };
        detail.item.id = id.to_string();
        for reference in &mut detail.external_refs {
            reference.media_item_id = id.to_string();
        }
        detail.sources.clear();
        detail.episodes.clear();
        detail.chapters.clear();
        return Ok(json!(detail));
    }
    if r.op != "search" && r.op != "browse" {
        return Err(CoreError::InvalidInput(
            "Unknown metadata operation.".into(),
        ));
    }
    let mut result: CatalogPage = match r.provider.as_deref().unwrap_or("tmdb") {
        "tmdb" if r.op == "search" => {
            core.tmdb
                .search(r.query.as_deref().unwrap_or(""), r.kind, page)
                .await?
        }
        "tmdb" => {
            core.tmdb
                .browse(
                    r.kind.unwrap_or(MediaKind::Movie),
                    r.mood.as_deref(),
                    r.genre.as_deref(),
                    page,
                )
                .await?
        }
        "anilist" => {
            core.anilist
                .search(
                    r.query.as_deref(),
                    r.kind.unwrap_or(MediaKind::Anime),
                    page,
                    r.genre.as_deref(),
                    r.mood.as_deref(),
                )
                .await?
        }
        _ => return Err(CoreError::InvalidInput("Unknown catalog.".into())),
    };
    let mut details = Vec::new();
    for item in &mut result.items {
        let mut detail = core.db.get_media_details(&item.id)?;
        let reference = detail
            .external_refs
            .iter()
            .find(|r| r.provider == result.provider)
            .ok_or_else(|| CoreError::Internal("Missing catalog reference.".into()))?;
        let id = format!(
            "{}:{}:{}",
            reference.provider,
            item.kind.as_str(),
            reference.external_id
        );
        item.id = id.clone();
        detail.item = item.clone();
        for reference in &mut detail.external_refs {
            reference.media_item_id = id.clone();
        }
        detail.sources.clear();
        detail.episodes.clear();
        detail.chapters.clear();
        details.push(detail);
    }
    Ok(json!({"catalog":result,"details":details}))
}
#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let root = std::env::args()
        .nth(1)
        .ok_or("An isolated metadata directory is required")?;
    let mut core = MediaCore::new(Some(PathBuf::from(root)))?;
    std::sync::Arc::get_mut(&mut core.tmdb)
        .expect("new provider")
        .public_only();
    for line in io::stdin().lock().lines() {
        let line = line?;
        if line.len() > 16384 {
            continue;
        }
        let Ok(r) = serde_json::from_str::<Request>(&line) else {
            continue;
        };
        let id = r.id;
        let response = match handle(&core, r).await {
            Ok(result) => json!({"id":id,"result":result}),
            Err(e) => json!({"id":id,"error":e.to_api_error()}),
        };
        println!("{}", response);
        io::stdout().flush()?;
    }
    Ok(())
}
