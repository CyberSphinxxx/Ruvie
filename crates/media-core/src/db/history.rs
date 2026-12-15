use super::progress::{ContinueReadingItem, ContinueWatchingItem};
use super::Database;
use crate::error::{CoreError, CoreResult};
use crate::novels::{NovelBook, NovelProgress};
use rusqlite::params;
use serde::{Deserialize, Serialize};

type Cursor = (String, String);

#[derive(Default, Deserialize)]
pub struct HistoryCursors {
    watch: Option<Cursor>,
    manga: Option<Cursor>,
    novel: Option<Cursor>,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HistoryFilter {
    All,
    Watching,
    Reading,
}

#[derive(Serialize, Default)]
pub struct HistoryPage {
    watch: Vec<ContinueWatchingItem>,
    manga: Vec<ContinueReadingItem>,
    novel: Vec<(NovelBook, NovelProgress)>,
}

// Timestamps are UTC text. Break same-second ties by the immutable primary key.
pub(super) fn boundary(cursor: Option<&Cursor>) -> (&str, &str) {
    match cursor {
        Some((time, id)) => (time, id),
        None => ("~", ""),
    }
}

impl Database {
    pub fn history_page(
        &self,
        filter: HistoryFilter,
        before: HistoryCursors,
        limit: u32,
    ) -> CoreResult<HistoryPage> {
        let limit = limit.clamp(1, 100);
        let first = ("~".to_owned(), String::new());
        let mut page = HistoryPage::default();
        if !matches!(filter, HistoryFilter::Reading) {
            page.watch = self.watching_page(limit, before.watch.as_ref().or(Some(&first)))?;
        }
        if !matches!(filter, HistoryFilter::Watching) {
            page.manga = self.reading_page(Some(limit), before.manga.as_ref().or(Some(&first)))?;
            let (time, id) = boundary(before.novel.as_ref());
            let conn = self.conn();
            let mut stmt = conn.prepare(
                "SELECT p.book_id, p.chapter_index, p.paragraph_index, p.font_size,
                        p.line_height, p.updated_at, b.metadata_json, b.imported_at
                 FROM novel_progress p JOIN novel_books b ON p.book_id = b.id
                 WHERE p.history_hidden = 0 AND (p.updated_at, p.book_id) < (?2, ?3)
                 ORDER BY p.updated_at DESC, p.book_id DESC LIMIT ?1",
            )?;
            let mut rows = stmt.query(params![limit, time, id])?;
            while let Some(row) = rows.next()? {
                let mut book: NovelBook = serde_json::from_str(&row.get::<_, String>(6)?)
                    .map_err(|_| CoreError::Internal("Book metadata could not be read.".into()))?;
                book.imported_at = row.get(7)?;
                page.novel.push((
                    book,
                    NovelProgress {
                        book_id: row.get(0)?,
                        chapter_index: row.get(1)?,
                        paragraph_index: row.get(2)?,
                        font_size: row.get(3)?,
                        line_height: row.get(4)?,
                        updated_at: row.get(5)?,
                    },
                ));
            }
        }
        Ok(page)
    }

    // Guard against hiding newer activity while the confirmation was open.
    pub fn remove_history(&self, kind: &str, id: &str, updated_at: &str) -> CoreResult<bool> {
        let sql = match kind {
            "watch" => "UPDATE watch_progress SET history_hidden = 1 WHERE id = ?1 AND updated_at = ?2",
            "manga" => "UPDATE read_progress SET history_hidden = 1 WHERE id = ?1 AND updated_at = ?2",
            "novel" => "UPDATE novel_progress SET history_hidden = 1 WHERE book_id = ?1 AND updated_at = ?2",
            _ => return Err(CoreError::InvalidInput("Unknown history category".into())),
        };
        Ok(self.conn().execute(sql, params![id, updated_at])? == 1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pages_past_one_hundred_ties_and_preserves_hidden_resume_points() {
        let db = Database::open_in_memory().unwrap();
        db.conn().execute_batch(
            "WITH RECURSIVE ids(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM ids WHERE n < 125)
             INSERT INTO media_items (id,kind,title,genres_json,origin,created_at,updated_at)
             SELECT printf('id%03d',n),'movie','Film','[]','local','2026','2026' FROM ids;
             INSERT INTO watch_progress(id,media_item_id,position_seconds,duration_seconds,completed,updated_at)
             SELECT id,id,30,100,0,'2026-01-01T00:00:00Z' FROM media_items;"
        ).unwrap();
        let mut cursors = HistoryCursors::default();
        let mut seen = std::collections::HashSet::new();
        loop {
            let page = db
                .history_page(HistoryFilter::Watching, cursors, 20)
                .unwrap();
            assert!(page.watch.len() <= 20);
            let Some(last) = page.watch.last() else { break };
            cursors = HistoryCursors {
                watch: Some((last.progress.updated_at.clone(), last.progress.id.clone())),
                ..Default::default()
            };
            for item in page.watch {
                assert!(seen.insert(item.progress.id));
            }
        }
        assert_eq!(seen.len(), 125);
        assert!(!db.remove_history("watch", "id125", "stale").unwrap());
        assert!(db
            .remove_history("watch", "id125", "2026-01-01T00:00:00Z")
            .unwrap());
        let latest = || {
            db.history_page(HistoryFilter::All, HistoryCursors::default(), 1)
                .unwrap()
                .watch
                .remove(0)
        };
        assert_eq!(latest().progress.id, "id124");
        assert_eq!(
            db.list_continue_watching(1).unwrap()[0].progress.id,
            "id125"
        );
        db.save_watch_progress("id125", None, 50., 100., None)
            .unwrap();
        assert_eq!(latest().progress.id, "id125");
        assert!(db
            .history_page(HistoryFilter::Reading, HistoryCursors::default(), 20)
            .unwrap()
            .watch
            .is_empty());
    }
}
