//! Plain-text fiction library. Content is always rendered as text, never HTML.
use crate::{
    db::Database,
    domain::now_utc_iso,
    error::{CoreError, CoreResult},
    providers::AniListMetadataProvider,
};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::sync::Arc;

pub const MAX_NOVEL_BYTES: usize = 5 * 1024 * 1024;
const MAX_CATALOG_PAGE: u32 = 500;
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NovelBook {
    pub id: String,
    pub title: String,
    pub author: Option<String>,
    pub description: Option<String>,
    pub cover_url: Option<String>,
    pub backdrop_url: Option<String>,
    pub genres: Vec<String>,
    pub release_year: Option<i32>,
    pub chapter_count: usize,
    pub imported_at: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NovelChapter {
    pub title: String,
    pub paragraphs: Vec<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NovelDocument {
    pub book: NovelBook,
    pub chapters: Vec<NovelChapter>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NovelProgress {
    pub book_id: String,
    pub chapter_index: usize,
    pub paragraph_index: usize,
    pub font_size: u32,
    pub line_height: f64,
    pub updated_at: String,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NovelImport {
    pub book_id: Option<String>,
    pub title: String,
    pub author: Option<String>,
    pub text: String,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NovelCatalogPage {
    pub books: Vec<NovelBook>,
    pub page: u32,
    pub total_pages: u32,
    pub total_results: u32,
}

// AniList's lastPage can be too low. Expose the next confirmed page like the anime feed.
fn catalog_page_limit(page: u32, page_info: &serde_json::Value) -> u32 {
    if page < MAX_CATALOG_PAGE && page_info["hasNextPage"] == true {
        page + 1
    } else {
        page
    }
}

pub fn parse_chapters(text: &str) -> CoreResult<Vec<NovelChapter>> {
    if text.len() > MAX_NOVEL_BYTES || text.contains('\0') {
        return Err(CoreError::InvalidInput(
            "Choose a UTF-8 text or Markdown book up to 5 MB.".into(),
        ));
    }
    let clean = text
        .trim_start_matches('\u{feff}')
        .replace("\r\n", "\n")
        .replace('\r', "\n");
    let mut chapters = Vec::new();
    let mut title = "Chapter 1".to_string();
    let mut body = String::new();
    let flush = |title: &str, body: &mut String, chapters: &mut Vec<NovelChapter>| {
        let paragraphs: Vec<String> = body
            .split("\n\n")
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .collect();
        if !paragraphs.is_empty() {
            chapters.push(NovelChapter {
                title: title.to_string(),
                paragraphs,
            });
        }
        body.clear();
    };
    for line in clean.lines() {
        let trimmed = line.trim();
        let lower = trimmed.to_ascii_lowercase();
        let heading = trimmed.starts_with("# ")
            || trimmed.starts_with("## ")
            || lower.starts_with("chapter ")
            || lower == "prologue"
            || lower == "epilogue";
        if heading {
            flush(&title, &mut body, &mut chapters);
            title = trimmed
                .trim_start_matches('#')
                .trim()
                .chars()
                .take(200)
                .collect();
        } else {
            body.push_str(line);
            body.push('\n');
        }
    }
    flush(&title, &mut body, &mut chapters);
    if chapters.is_empty()
        || chapters.len() > 2000
        || chapters.iter().any(|c| c.paragraphs.len() > 20000)
    {
        return Err(CoreError::InvalidInput(
            "The book is empty or contains too many chapters or paragraphs.".into(),
        ));
    }
    Ok(chapters)
}

pub struct NovelService {
    db: Arc<Database>,
    anilist: Arc<AniListMetadataProvider>,
    generation: std::sync::RwLock<u64>,
    // Imported books are immutable. Keep just the last open book's paragraph
    // counts, so a progress update does not reparse megabytes of chapter text.
    chapter_sizes: std::sync::Mutex<Option<(String, Vec<usize>)>>,
}
impl NovelService {
    pub fn new(db: Arc<Database>) -> Self {
        Self::with_provider(db.clone(), Arc::new(AniListMetadataProvider::new(db)))
    }
    pub(crate) fn with_provider(db: Arc<Database>, anilist: Arc<AniListMetadataProvider>) -> Self {
        Self {
            db,
            anilist,
            generation: Default::default(),
            chapter_sizes: Default::default(),
        }
    }
    pub fn clear_catalog_cache(&self) -> CoreResult<()> {
        let mut generation = self.generation.write().unwrap_or_else(|e| e.into_inner());
        *generation += 1;
        self.db
            .conn()
            .execute("DELETE FROM provider_cache WHERE provider='anilist'", [])?;
        Ok(())
    }
    // Reading search results should never deserialize entire imported novels.
    fn refresh_imports(&self, books: &mut [NovelBook]) -> CoreResult<()> {
        let conn = self.db.conn();
        let mut stmt = conn.prepare_cached("SELECT metadata_json, json_array_length(chapters_json), imported_at FROM novel_books WHERE id=?1 AND chapters_json IS NOT NULL")?;
        for book in books {
            if let Some((data, count, imported)) = stmt
                .query_row([&book.id], |r| {
                    Ok((r.get::<_, String>(0)?, r.get(1)?, r.get(2)?))
                })
                .optional()?
            {
                if let Ok(mut local) = serde_json::from_str::<NovelBook>(&data) {
                    local.chapter_count = count;
                    local.imported_at = imported;
                    *book = local;
                }
            }
        }
        Ok(())
    }
    pub fn get(&self, id: &str) -> CoreResult<NovelDocument> {
        let row: Option<(String, Option<String>, Option<String>)> = self
            .db
            .conn()
            .query_row(
                "SELECT metadata_json,chapters_json,imported_at FROM novel_books WHERE id=?1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?;
        let (metadata, chapters, imported_at) = row.ok_or_else(|| {
            CoreError::SourceUnavailable("This book is not in your novel library.".into())
        })?;
        let mut book: NovelBook = serde_json::from_str(&metadata)
            .map_err(|_| CoreError::Internal("Book metadata could not be read.".into()))?;
        let chapters: Vec<NovelChapter> = chapters
            .map(|s| serde_json::from_str(&s))
            .transpose()
            .map_err(|_| CoreError::Internal("Book text could not be read.".into()))?
            .unwrap_or_default();
        book.chapter_count = chapters.len();
        book.imported_at = imported_at;
        if !chapters.is_empty() {
            let sizes = chapters
                .iter()
                .map(|chapter| chapter.paragraphs.len())
                .collect();
            *self.chapter_sizes.lock().unwrap_or_else(|e| e.into_inner()) =
                Some((id.to_string(), sizes));
        }
        Ok(NovelDocument { book, chapters })
    }
    pub fn list(&self) -> CoreResult<Vec<NovelBook>> {
        let conn = self.db.conn();
        let mut stmt = conn.prepare(
            "SELECT metadata_json, json_array_length(chapters_json), imported_at
             FROM novel_books WHERE chapters_json IS NOT NULL ORDER BY imported_at DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get(1)?, row.get(2)?))
        })?;
        rows.map(|row| {
            let (metadata, chapter_count, imported_at) = row?;
            let mut book: NovelBook = serde_json::from_str(&metadata)
                .map_err(|_| CoreError::Internal("Book metadata could not be read.".into()))?;
            book.chapter_count = chapter_count;
            book.imported_at = imported_at;
            Ok(book)
        })
        .collect()
    }
    pub fn import(&self, input: NovelImport) -> CoreResult<NovelBook> {
        let title = input.title.trim();
        if title.is_empty()
            || title.chars().count() > 300
            || input
                .author
                .as_ref()
                .is_some_and(|a| a.chars().count() > 300)
        {
            return Err(CoreError::InvalidInput(
                "Add a title and keep the title and author under 300 characters.".into(),
            ));
        }
        let chapters = parse_chapters(&input.text)?;
        let mut book = if let Some(id) = input.book_id {
            let doc = self.get(&id)?;
            if !doc.chapters.is_empty() {
                return Err(CoreError::InvalidInput(
                    "A copy is already imported. Open it from your novel library.".into(),
                ));
            }
            doc.book
        } else {
            NovelBook {
                id: format!("local-novel:{}", uuid::Uuid::new_v4()),
                title: title.to_string(),
                author: input.author.clone(),
                description: None,
                cover_url: None,
                backdrop_url: None,
                genres: vec![],
                release_year: None,
                chapter_count: 0,
                imported_at: None,
            }
        };
        book.chapter_count = chapters.len();
        book.imported_at = Some(now_utc_iso());
        if let Some(author) = input
            .author
            .as_ref()
            .map(|a| a.trim())
            .filter(|a| !a.is_empty())
        {
            book.author = Some(author.to_string());
        }
        self.db.conn().execute("INSERT INTO novel_books (id,metadata_json,chapters_json,imported_at) VALUES (?1,?2,?3,?4) ON CONFLICT(id) DO UPDATE SET metadata_json=excluded.metadata_json,chapters_json=excluded.chapters_json,imported_at=excluded.imported_at",params![book.id,serde_json::to_string(&book).map_err(|_| CoreError::Internal("Unable to store book metadata.".into()))?,serde_json::to_string(&chapters).map_err(|_| CoreError::Internal("Unable to store chapters.".into()))?,book.imported_at])?;
        Ok(book)
    }
    pub fn progress(&self, id: &str) -> CoreResult<Option<NovelProgress>> {
        self.db.conn().query_row("SELECT book_id,chapter_index,paragraph_index,font_size,line_height,updated_at FROM novel_progress WHERE book_id=?1",[id],|r| Ok(NovelProgress{book_id:r.get(0)?,chapter_index:r.get(1)?,paragraph_index:r.get(2)?,font_size:r.get(3)?,line_height:r.get(4)?,updated_at:r.get(5)?})).optional().map_err(Into::into)
    }
    pub fn list_progress(&self) -> CoreResult<Vec<NovelProgress>> {
        let conn = self.db.conn();
        let mut stmt = conn.prepare(
            "SELECT book_id, chapter_index, paragraph_index, font_size, line_height, updated_at
             FROM novel_progress ORDER BY updated_at DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(NovelProgress {
                book_id: row.get(0)?,
                chapter_index: row.get(1)?,
                paragraph_index: row.get(2)?,
                font_size: row.get(3)?,
                line_height: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }
    pub fn save_progress(&self, mut value: NovelProgress) -> CoreResult<NovelProgress> {
        let cached = self
            .chapter_sizes
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()
            .filter(|(id, _)| id == &value.book_id)
            .map(|(_, sizes)| sizes.get(value.chapter_index).copied().unwrap_or(0));
        let size = match cached {
            Some(size) => size,
            None => self
                .get(&value.book_id)?
                .chapters
                .get(value.chapter_index)
                .map_or(0, |chapter| chapter.paragraphs.len()),
        };
        if value.paragraph_index >= size
            || !(16..=32).contains(&value.font_size)
            || !value.line_height.is_finite()
            || !(1.4..=2.4).contains(&value.line_height)
        {
            return Err(CoreError::InvalidInput(
                "Reading position or text preferences are invalid.".into(),
            ));
        }
        value.updated_at = now_utc_iso();
        if self.db.get_settings()?.incognito_mode {
            return Ok(value);
        }
        self.db.conn().execute("INSERT INTO novel_progress (book_id,chapter_index,paragraph_index,font_size,line_height,updated_at) VALUES (?1,?2,?3,?4,?5,?6) ON CONFLICT(book_id) DO UPDATE SET chapter_index=excluded.chapter_index,paragraph_index=excluded.paragraph_index,font_size=excluded.font_size,line_height=excluded.line_height,updated_at=excluded.updated_at",params![value.book_id,value.chapter_index,value.paragraph_index,value.font_size,value.line_height,value.updated_at])?;
        Ok(value)
    }
    pub async fn search(&self, query: Option<&str>, page: u32) -> CoreResult<NovelCatalogPage> {
        let query = query.map(str::trim).filter(|s| !s.is_empty());
        if query.is_some_and(|q| q.chars().count() > 160) || !(1..=MAX_CATALOG_PAGE).contains(&page)
        {
            return Err(CoreError::InvalidInput(
                "Search is limited to 160 characters and 500 pages.".into(),
            ));
        }
        let generation = *self.generation.read().unwrap_or_else(|e| e.into_inner());
        let persist = self.db.get_settings().is_ok_and(|s| !s.incognito_mode);
        let cache_key = format!(
            "novels:v3:{}:{page}",
            hex::encode(Sha256::digest(query.unwrap_or("").as_bytes()))
        );
        if let Some(cached) = self.db.get_cache_entry(&cache_key)? {
            if let Ok(mut result) = serde_json::from_str::<NovelCatalogPage>(&cached) {
                self.refresh_imports(&mut result.books)?;
                return Ok(result);
            }
        }
        let response = self.anilist.graphql(serde_json::json!({"query":"query($search:String,$page:Int){Page(page:$page,perPage:20){pageInfo{hasNextPage total} media(search:$search,type:MANGA,format:NOVEL,isAdult:false,sort:POPULARITY_DESC){id title{english romaji} description(asHtml:false) coverImage{extraLarge} bannerImage genres startDate{year}}}}","variables":{"search":query,"page":page}})).await?;
        let raw: serde_json::Value = serde_json::from_str(&response).map_err(|_| {
            CoreError::SourceUnavailable("The novel catalog returned an invalid response.".into())
        })?;
        let data = raw.pointer("/data/Page").ok_or_else(|| {
            CoreError::SourceUnavailable("The novel catalog could not complete this search.".into())
        })?;
        let mut books = Vec::new();
        for entry in data["media"].as_array().into_iter().flatten() {
            let Some(id) = entry["id"].as_u64() else {
                continue;
            };
            let text = |path: &str| {
                entry
                    .pointer(path)
                    .and_then(|v| v.as_str())
                    .map(str::to_string)
            };
            let book = NovelBook {
                id: format!("anilist:novel:{id}"),
                title: text("/title/english")
                    .or_else(|| text("/title/romaji"))
                    .unwrap_or_else(|| format!("Novel #{id}")),
                author: None,
                description: text("/description"),
                cover_url: text("/coverImage/extraLarge"),
                backdrop_url: text("/bannerImage"),
                genres: entry["genres"]
                    .as_array()
                    .map(|a| {
                        a.iter()
                            .filter_map(|v| v.as_str().map(str::to_string))
                            .collect()
                    })
                    .unwrap_or_default(),
                release_year: entry
                    .pointer("/startDate/year")
                    .and_then(|v| v.as_i64())
                    .map(|y| y as i32),
                chapter_count: 0,
                imported_at: None,
            };
            books.push(book);
        }
        {
            let mut conn = self.db.conn();
            let tx = conn.transaction()?;
            let mut save = tx.prepare_cached("INSERT INTO novel_books(id,metadata_json) VALUES (?1,?2)
              ON CONFLICT(id) DO UPDATE SET metadata_json=excluded.metadata_json
              WHERE novel_books.chapters_json IS NULL AND novel_books.metadata_json IS NOT excluded.metadata_json")?;
            for book in &books {
                save.execute(params![
                    book.id,
                    serde_json::to_string(book).unwrap_or_default()
                ])?;
            }
            drop(save);
            tx.commit()?;
        }
        let mut result = NovelCatalogPage {
            books,
            page,
            total_pages: catalog_page_limit(page, &data["pageInfo"]),
            total_results: data
                .pointer("/pageInfo/total")
                .and_then(|v| v.as_u64())
                .unwrap_or(0) as u32,
        };
        {
            let current = self.generation.read().unwrap_or_else(|e| e.into_inner());
            if persist
                && *current == generation
                && self.db.get_settings().is_ok_and(|s| !s.incognito_mode)
            {
                if let Ok(json) = serde_json::to_string(&result) {
                    let _ = self.db.set_cache_entry(&cache_key, "anilist", &json, 3600);
                }
            }
        }
        self.refresh_imports(&mut result.books)?;
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn novel_paging_follows_confirmed_availability_and_respects_the_limit() {
        let more = serde_json::json!({"hasNextPage": true, "lastPage": 1});
        let end = serde_json::json!({"hasNextPage": false, "lastPage": 5});
        assert_eq!(catalog_page_limit(1, &more), 2);
        assert_eq!(catalog_page_limit(2, &end), 2);
        assert_eq!(
            catalog_page_limit(MAX_CATALOG_PAGE, &more),
            MAX_CATALOG_PAGE
        );
    }
    #[test]
    fn text_is_split_without_executing_markup() {
        let chapters = parse_chapters(
            "# First\r\nHello.\r\n\r\n<script>alert(1)</script>\r\n\r\n## Second\r\nA new day.",
        )
        .unwrap();
        assert_eq!(chapters.len(), 2);
        assert_eq!(chapters[0].paragraphs[1], "<script>alert(1)</script>");
        assert!(parse_chapters("").is_err());
        assert!(parse_chapters("a\0b").is_err());
    }
    #[test]
    fn book_and_position_survive_reopen() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("books.db");
        let svc = NovelService::new(Arc::new(Database::open(&path).unwrap()));
        let book = svc
            .import(NovelImport {
                book_id: None,
                title: "A Lantern".into(),
                author: None,
                text: "# First\nHello.\n\nA second paragraph.\n\n# Second\nHome.".into(),
            })
            .unwrap();
        svc.save_progress(NovelProgress {
            book_id: book.id.clone(),
            chapter_index: 1,
            paragraph_index: 0,
            font_size: 24,
            line_height: 2.0,
            updated_at: String::new(),
        })
        .unwrap();
        drop(svc);
        let reopened = NovelService::new(Arc::new(Database::open(&path).unwrap()));
        assert_eq!(reopened.get(&book.id).unwrap().chapters.len(), 2);
        let books = reopened.list().unwrap();
        assert_eq!(books[0].id, book.id);
        assert_eq!(books[0].chapter_count, 2);
        let positions = reopened.list_progress().unwrap();
        assert_eq!(positions[0].book_id, book.id);
        assert_eq!(positions[0].chapter_index, 1);
        let mut reading = positions[0].clone();
        reading.paragraph_index = 1;
        assert!(reopened.save_progress(reading.clone()).is_err());
        reading.chapter_index = 0;
        reopened.save_progress(reading).unwrap();
        reopened.save_progress(positions[0].clone()).unwrap();
        assert_eq!(
            reopened.progress(&book.id).unwrap().unwrap().chapter_index,
            1
        );
        assert!(reopened
            .save_progress(NovelProgress {
                book_id: book.id,
                chapter_index: 9,
                paragraph_index: 0,
                font_size: 24,
                line_height: 2.0,
                updated_at: String::new()
            })
            .is_err());
    }
}
