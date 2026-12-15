import React, { useEffect, useState } from 'react';
import { Bookmark, Check, Trash2, X } from 'lucide-react';
import { ICON_STROKE } from '../../components/Icons';
import type { MangaBookmark, MangaChapterView } from '../../platform';
import { chapterPrefix, storedReaderId, useOpenedChapters } from '../content/openedChapters';

interface ReaderChapterDrawerProps {
  open: boolean;
  chapter: MangaChapterView;
  currentPageIndex: number;
  bookmarks: MangaBookmark[];
  onClose: () => void;
  onSelectChapter: (sourceId: string, initialPageIndex?: number) => void;
  onSelectPage: (pageIndex: number) => void;
  onDeleteBookmark: (bookmarkId: string) => void;
}

export const ReaderChapterDrawer: React.FC<ReaderChapterDrawerProps> = ({
  open,
  chapter,
  currentPageIndex,
  bookmarks,
  onClose,
  onSelectChapter,
  onSelectPage,
  onDeleteBookmark,
}) => {
  const [tab, setTab] = useState<'chapters' | 'pages' | 'bookmarks'>('chapters');
  const prefix = chapterPrefix('manga', chapter.mediaItemId);
  const opened = useOpenedChapters(open ? prefix : undefined);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const chapters = chapter.chapters ?? [];
  const currentId = storedReaderId(chapter.chapterId);

  return (
    <aside
      className="reader-drawer"
      role="dialog"
      aria-label="Chapters, pages, and bookmarks"
    >
      <div className="reader-drawer-head">
        <div>
          <h3>{chapter.mediaTitle}</h3>
          <span className="caption-copy">{chapter.chapterLabel}</span>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          aria-label="Close navigation drawer"
          onClick={onClose}
        >
          <X size={16} strokeWidth={ICON_STROKE} />
        </button>
      </div>

      <div className="underline-tabs" style={{ marginBottom: 12 }}>
        <button
          type="button"
          className={`underline-tab${tab === 'chapters' ? ' active' : ''}`}
          onClick={() => setTab('chapters')}
        >
          Chapters ({chapters.length})
        </button>
        <button
          type="button"
          className={`underline-tab${tab === 'pages' ? ' active' : ''}`}
          onClick={() => setTab('pages')}
        >
          Pages ({chapter.pages.length})
        </button>
        <button
          type="button"
          className={`underline-tab${tab === 'bookmarks' ? ' active' : ''}`}
          onClick={() => setTab('bookmarks')}
        >
          Bookmarks ({bookmarks.length})
        </button>
      </div>

      <div className="reader-drawer-body">
        {tab === 'chapters' && (
          <ul className="hairline-list">
            {chapters.map((ch) => {
              const active = ch.chapterId === currentId;
              const previous = !active && (ch.completed || ch.pageIndex > 0 || opened.has(prefix + ch.chapterId));
              return (
                <li key={ch.chapterId} className="hairline-row">
                  <div className="hairline-row-main" data-opened={previous || undefined}>
                    <div className="hairline-row-title">
                      <span>{ch.chapterLabel}</span>
                      {previous && !ch.completed && <span className="sr-only">Previously opened</span>}
                      {ch.completed && (
                        <Check size={13} strokeWidth={ICON_STROKE} aria-label="Finished" />
                      )}
                    </div>
                    {ch.title && <span className="caption-copy">{ch.title}</span>}
                  </div>
                  {ch.sourceId ? (
                    <button
                      type="button"
                      className={`btn btn-sm${active ? ' btn-accent' : ''}`}
                      disabled={active}
                      onClick={() => {
                        onSelectChapter(ch.sourceId!);
                        onClose();
                      }}
                    >
                      {active ? 'Current' : 'Open'}
                    </button>
                  ) : (
                    <span className="caption-copy">Unavailable</span>
                  )}
                </li>
              );
            })}
            {chapters.length === 0 && (
              <li className="caption-copy">No other chapters added to this title yet.</li>
            )}
          </ul>
        )}

        {tab === 'pages' && (
          <div className="reader-thumb-grid">
            {chapter.pages.map((p) => {
              const active = p.index === currentPageIndex;
              return (
                <button
                  key={p.index}
                  type="button"
                  className={`reader-thumb-tile${active ? ' active' : ''}`}
                  onClick={() => {
                    onSelectPage(p.index);
                    onClose();
                  }}
                >
                  <img src={p.imageUrl} alt={`Page ${p.index + 1}`} loading="lazy" />
                  <span className="tabular">{p.index + 1}</span>
                </button>
              );
            })}
          </div>
        )}

        {tab === 'bookmarks' && (
          <ul className="hairline-list">
            {bookmarks.map((bm) => (
              <li key={bm.id} className="hairline-row">
                <button
                  type="button"
                  className="playlist-select-btn"
                  onClick={() => {
                    if (storedReaderId(bm.chapterId) === currentId) {
                      onSelectPage(bm.pageIndex);
                      onClose();
                    } else {
                      const target = chapters.find((c) => c.chapterId === storedReaderId(bm.chapterId))?.sourceId;
                      if (target) {
                        onSelectChapter(target, bm.pageIndex);
                        onClose();
                      }
                    }
                  }}
                >
                  <Bookmark size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  <div>
                    <strong className="tabular">Page {bm.pageIndex + 1}</strong>
                    {bm.note && <div className="caption-copy">{bm.note}</div>}
                  </div>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  aria-label={`Remove bookmark on page ${bm.pageIndex + 1}`}
                  onClick={() => onDeleteBookmark(bm.id)}
                >
                  <Trash2 size={14} strokeWidth={ICON_STROKE} />
                </button>
              </li>
            ))}
            {bookmarks.length === 0 && (
              <li className="caption-copy">
                No bookmarks saved yet. Click the bookmark icon or press B while reading.
              </li>
            )}
          </ul>
        )}
      </div>
    </aside>
  );
};
