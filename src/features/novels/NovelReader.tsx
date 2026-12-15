import {usePresence} from '../discovery/presence';
import {
  useNovelPreferences,
  NovelPreferencesDrawer,
} from "./NovelPreferences";
import { useActivity, recordActivity } from "../statistics/activity";
import { isIncognito, useIncognito } from "../../lib/privacy";
import { chapterPrefix, useMarkChapterOpened, useOpenedChapters } from "../content/openedChapters";
import { novelBookmarkKey, novelBookmarks, toggleNovelBookmark } from "../content/readingBookmarks";
import { ReadingToolbar } from "../reader/ReadingToolbar";
import { preloadChapter } from "../reader/preloadChapter";
import { RuiToast, useRuiToast } from "../../components/RuiToast";
import {
  loadOnlineNovel,
  onlineNovelInfo,
  onlineNovelProgress,
  saveOnlineNovelProgress,
  downloadNovelChapter,
} from "../content/online";
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Download,
  FileDown,
  List,
  ListCollapse,
  Minus,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import {
  getPlatform,
  type NovelChapter,
  type NovelDocument,
  type NovelProgress,
} from "../../platform";
import { Select } from "../../components/Select";

const Paragraphs = memo(function Paragraphs({ text }: { text: string[] }) {
  return <>{text.map((p, i) => <p data-paragraph={i} key={i}>{p}</p>)}</>;
});

export function NovelReader() {
  const { id = "" } = useParams();
  return <Reader key={id} id={id} />;
}
function Reader({ id }: { id: string }) {
  const online = id.startsWith("online-novel:");
  const [params] = useSearchParams();
  const [prefs, setPrefs] = useNovelPreferences();
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [chapterBusy, setChapterBusy] = useState(false);
  const incognito = useIncognito();
  const [notice, showNotice] = useRuiToast();
  const [toolbarVisible, setToolbarVisible] = useState(true);
  const onlineInfo = useMemo(() => {
    if (!online) return null;
    try {
      const info = onlineNovelInfo(id);
      if (typeof info?.book?.id === "string" && info.book.id &&
          typeof info.book.title === "string" && typeof info.sourceId === "string" && info.sourceId) return info;
    } catch { /* The saved link may be truncated or from an older version. */ }
    return null;
  }, [id, online]);

  const platform = getPlatform();
  const [doc, setDoc] = useState<NovelDocument | null>(null);
  const [position, setPosition] = useState<NovelProgress | null>(null);
  const prefix = chapterPrefix("novel", onlineInfo?.book.id ?? id, onlineInfo?.sourceId);
  const chapterIndex = position?.chapterIndex;
  const currentChapter = chapterIndex === undefined ? undefined : doc?.chapters[chapterIndex];
  const upcoming = useRef<ReturnType<typeof preloadChapter<number, NovelChapter>> | null>(null);
  useEffect(() => {
    if (!online || !doc || chapterIndex === undefined) return;
    const index = chapterIndex + 1;
    const next = doc.chapters[index];
    if (!next || next.paragraphs.length) return;
    upcoming.current = preloadChapter(index, async () => (await loadOnlineNovel(id, index)).chapters[index]);
    return () => { upcoming.current = null; };
  }, [online, id, doc, chapterIndex]);
  const bookmarkKey = novelBookmarkKey(onlineInfo?.book.id ?? id, onlineInfo?.sourceId);
  const bookmarkId = currentChapter?.sourceChapterId ?? String(chapterIndex);
  const [bookmarks, setBookmarks] = useState<Awaited<ReturnType<typeof novelBookmarks>>>([]);
  const [savingBookmark, setSavingBookmark] = useState(false);
  const isBookmarked = bookmarks.some(mark => mark.chapterId === bookmarkId);
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    let active = true;
    void novelBookmarks(bookmarkKey).then(marks => {
      if (active) setBookmarks(marks);
    }).catch(() => {});
    return () => { active = false; };
  }, [bookmarkKey]);
  const bookmarkChapter = async () => {
    if (!position || chapterBusy || savingBookmark) return;
    setSavingBookmark(true);
    try {
      const { updated, removed } = await toggleNovelBookmark(bookmarkKey, bookmarkId, position.paragraphIndex);
      setBookmarks(updated);
      showNotice(
        removed ? "I removed your bookmark." : `I bookmarked chapter ${position.chapterIndex + 1}.`,
        removed ? "unbookmark" : "bookmark",
      );
    } catch {
      showNotice("I couldn’t save your bookmark. Try again.", "error");
    } finally {
      setSavingBookmark(false);
    }
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!root.current || root.current.closest("[inert]") || document.querySelector("dialog[open]") ||
          event.defaultPrevented || event.repeat || event.ctrlKey || event.altKey || event.metaKey ||
          (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable], [role=listbox], [aria-expanded=true][role=combobox]"))) return;
      if (event.key.toLowerCase() === "h") setToolbarVisible(value => !value);
      if (event.key.toLowerCase() === "b") void bookmarkChapter();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  useMarkChapterOpened(currentChapter?.paragraphs.length ? prefix + (currentChapter.sourceChapterId ?? chapterIndex) : undefined);
  const opened = useOpenedChapters(doc ? prefix : undefined);
  const chapters = useMemo(() => doc?.chapters.map((c, i) => {
    const muted = opened.has(prefix + (c.sourceChapterId ?? i));
    return { value: String(i), label: c.title, muted, description: muted ? "Previously opened" : undefined };
  }) ?? [], [doc, prefix, opened]);
  usePresence({identity:id+':'+position?.chapterIndex,title:doc?.book.title??'',kind:'reading',state:doc?.chapters[position?.chapterIndex??0]?.title??'Reading',cover:doc?.book.coverUrl,active:Boolean(doc&&position)});
  const [error, setError] = useState("");
  const [saveState, setSaveState] = useState("Saved on this device");
  const [retry, setRetry] = useState(0);
  const article = useRef<HTMLElement>(null);
  const current = useRef<NovelProgress | null>(null);
  const restore = useRef<number | null>(null);
  const queue = useRef(Promise.resolve());
  const lastQueued = useRef<NovelProgress | null>(null);
  const privatePosition = useRef<NovelProgress | null>(null);
  const saveVersion = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    let active = true;
    setError("");
    void Promise.resolve().then(async () => {
      if (!active) return;
      if (online && !onlineInfo) throw new Error("Invalid reading link. Reopen this novel from My books.");
      const chapter = Number(params.get("chapter"));
      const explicit = params.has("chapter") && Number.isSafeInteger(chapter) && chapter >= 0;
      // Only resuming an online book needs the saved position to pick the chapter.
      const [progress, loaded] = await Promise.all([
        online ? onlineNovelProgress(id) : platform.getNovelProgress(id),
        !online ? platform.getNovel(id) : explicit ? loadOnlineNovel(id, chapter) : null,
      ]);
      if (!active) return;
      const requested = explicit ? chapter : progress?.chapterIndex ?? 0;
      const book = loaded ?? await loadOnlineNovel(id, requested);
      if (!active) return;
      // A revision may remove a paragraph without removing its chapter.
      const index = book.chapters[requested]?.paragraphs.length ? requested
        : progress && book.chapters[progress.chapterIndex]?.paragraphs.length ? progress.chapterIndex
        : book.chapters.findIndex(chapter => chapter.paragraphs.length > 0);
      if (index < 0)
        throw new Error("Import a copy of this novel before reading it.");
      const next = progress?.chapterIndex === index && book.chapters[index].paragraphs[progress.paragraphIndex]
        ? progress
        : {
            bookId: id, chapterIndex: index, paragraphIndex: 0,
            fontSize: progress?.fontSize ?? 20, lineHeight: progress?.lineHeight ?? 1.9,
            updatedAt: "",
          };
      const paragraph = Number(params.get("paragraph"));
      const bookmarked = explicit && index === chapter && params.has("paragraph") &&
        Number.isSafeInteger(paragraph) && paragraph >= 0;
      const start = bookmarked
        ? { ...next, paragraphIndex: book.chapters[index].paragraphs[paragraph] ? paragraph : 0 }
        : next;
      restore.current = start.paragraphIndex;
      current.current = start;
      setDoc(book);
      setPosition(start);
    }).catch((err) => {
      if (active)
        setError(
          err instanceof Error
            ? err.message
            : "This book could not be opened.",
        );
    });
    return () => {
      active = false;
      mounted.current = false;
    };
  }, [id, platform, retry, online, onlineInfo, params]);
  const persist = (value: NovelProgress) => {
    if (privatePosition.current === value) return;
    if (isIncognito()) {
      privatePosition.current = value;
      if (mounted.current) setSaveState("Progress not saved");
      return;
    }
    // A chapter change saves immediately. The debounce and pagehide flush
    // can see that exact same immutable position before the write finishes.
    if (lastQueued.current === value) return;
    lastQueued.current = value;
    const request = ++saveVersion.current;
    if (mounted.current) setSaveState("Saving…");
    queue.current = queue.current
      .catch(() => {})
      .then(() =>
        isIncognito()
          ? value
          : online
            ? saveOnlineNovelProgress(value)
            : platform.saveNovelProgress(value).then(saved => {
                window.dispatchEvent(new Event("ruvie:reading-changed"));
                return saved;
              }),
      )
      .then(() => {
        if (
          mounted.current &&
          request === saveVersion.current &&
          current.current === value
        )
          setSaveState("Saved on this device");
      })
      .catch(() => {
        if (lastQueued.current === value) lastQueued.current = null;
        if (mounted.current && request === saveVersion.current)
          setSaveState("Could not save · Retry");
      });
  };
  const persistRef = useRef(persist);
  persistRef.current = persist;
  useEffect(() => {
    if (!position) return;
    current.current = position;
    // A pagehide or unmount can run after incognito has been switched off.
    if (isIncognito()) {
      privatePosition.current = position;
      setSaveState("Progress not saved");
      return;
    }
    if (lastQueued.current === position) return;
    setSaveState("Saving…");
    const timer = window.setTimeout(() => persistRef.current(position), 500);
    return () => window.clearTimeout(timer);
  }, [position]);
  useEffect(() => {
    const flush = () => {
      if (current.current) persistRef.current(current.current);
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);
  useEffect(() => {
    if (!doc || !position || restore.current === null) return;
    const paragraph = article.current?.querySelector<HTMLElement>(
      `[data-paragraph="${restore.current}"]`,
    );
    paragraph?.scrollIntoView({ block: "start", behavior: "instant" });
    restore.current = null;
  }, [doc, position]);
  useEffect(() => {
    if (!doc || chapterIndex === undefined) return;
    const paragraphs = article.current?.querySelectorAll<HTMLElement>("[data-paragraph]");
    if (!paragraphs?.length) return;
    let timer: number | undefined;
    const track = () => {
      if (timer) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        // Prose flows vertically. Measure live positions so changes to font
        // size, spacing or window width don't need a cached offset table.
        let best = 0;
        let end = paragraphs.length;
        while (best + 1 < end) {
          const mid = Math.floor((best + end) / 2);
          if (paragraphs[mid].getBoundingClientRect().top <= 180) best = mid;
          else end = mid;
        }
        setPosition((prev) =>
          prev && prev.paragraphIndex !== best
            ? { ...prev, paragraphIndex: best }
            : prev,
        );
      }, 150);
    };
    window.addEventListener("scroll", track, { passive: true });
    return () => {
      window.removeEventListener("scroll", track);
      window.clearTimeout(timer);
    };
  }, [doc, chapterIndex]);
  const lastInteraction = useRef(Date.now());
  useEffect(() => {
    const interact = () => {
      lastInteraction.current = Date.now();
    };
    window.addEventListener("scroll", interact, { passive: true });
    window.addEventListener("keydown", interact);
    window.addEventListener("pointerdown", interact);
    return () => {
      window.removeEventListener("scroll", interact);
      window.removeEventListener("keydown", interact);
      window.removeEventListener("pointerdown", interact);
    };
  }, []);
  useActivity({
    mediaId: onlineInfo?.book.id ?? id,
    kind: "novel",
    unitId: String(position?.chapterIndex ?? 0),
    active: () =>
      Boolean(doc) &&
      document.hasFocus() &&
      Date.now() - lastInteraction.current < 120000,
    visibleOnly: true,
  });
  useEffect(() => {
    if (!doc || !position || isIncognito()) return;
    const paragraphs = doc.chapters[position.chapterIndex]?.paragraphs;
    if (
      paragraphs?.length &&
      position.paragraphIndex === paragraphs.length - 1
    ) {
      const timer = setTimeout(() => {
        if (document.visibilityState === "visible" && !isIncognito())
          void recordActivity({
            mediaId: onlineInfo?.book.id ?? id,
            kind: "novel",
            unitId: String(position.chapterIndex),
            seconds: 0,
            completed: true,
          }).catch(() => {});
      }, 10000);
      return () => clearTimeout(timer);
    }
  }, [doc, position, onlineInfo?.book.id, id]);
  if (error)
    return (
      <div className="empty-state">
        <h1>Unable to open this book</h1>
        <p role="alert">{error}</p>
        <button className="btn" onClick={() => setRetry((r) => r + 1)}>
          Try again
        </button>
        <Link className="btn btn-primary" to="/novels?view=library">
          My books
        </Link>
      </div>
    );
  if (!doc || !position) return <p role="status">Opening your book…</p>;
  const chapter = doc.chapters[position.chapterIndex];
  const changeChapter = async (index: number) => {
    if (chapterBusy) return;
    if (online && !doc.chapters[index]?.paragraphs.length) {
      const preload = upcoming.current?.key === index ? upcoming.current : null;
      let loaded = preload?.ready;
      if (!loaded) {
        setChapterBusy(true);
        showNotice("Loading your chapter…", "loading");
        try {
          if (preload) loaded = await preload.pending;
          if (!mounted.current) return;
          loaded ??= (await loadOnlineNovel(id, index)).chapters[index];
          if (!mounted.current) return;
          showNotice(null);
        } catch (error) {
          showNotice(
            error instanceof Error ? error.message : "I couldn’t load this chapter.",
            "error",
          );
          return;
        } finally {
          setChapterBusy(false);
        }
      }
      const chapters = doc.chapters.slice();
      chapters[index] = loaded;
      setDoc({ ...doc, chapters });
    }

    restore.current = 0;
    const next = { ...position, chapterIndex: index, paragraphIndex: 0 };
    current.current = next;
    setPosition(next);
    persist(next);
  };
  const exportBook = () => {
    const text = (online ? [doc.chapters[position.chapterIndex]] : doc.chapters)
      .map((c) => `# ${c.title}\n\n${c.paragraphs.join("\n\n")}`)
      .join("\n\n");
    const url = URL.createObjectURL(
      new Blob([text], { type: "text/plain;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download =
      doc.book.title.replace(/[<>:"/\\|?*]/g, "-").slice(0, 120) + ".txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const percent = Math.round(
    ((position.chapterIndex +
      (position.paragraphIndex + 1) / chapter.paragraphs.length) /
      doc.chapters.length) *
      100,
  );
  return (
    <section
      ref={root}
      className="novel-reader"
      data-reader-theme={prefs.theme}
      style={
        {
          "--novel-font-size": `${position.fontSize}px`,
          "--novel-line-height": position.lineHeight,
          "--novel-font-family":
            prefs.fontFamily === "sans"
              ? "var(--font-sans)"
              : prefs.fontFamily === "mono"
                ? "var(--font-mono)"
                : "var(--font-reading)",
          "--novel-width": {
            narrow: "560px",
            medium: "740px",
            wide: "960px",
            full: "100%",
          }[prefs.width],
        } as CSSProperties
      }
    >
      <ReadingToolbar visible={toolbarVisible} onToggle={() => setToolbarVisible(value => !value)}>
        <Link to={`/novels?view=library&book=${encodeURIComponent(onlineInfo?.book.id ?? id)}`}
          state={{ readingSourceId: onlineInfo?.sourceId }}
          aria-label="Back to book details">
          <ArrowLeft size={18} />
        </Link>
        <Select
          triggerIcon={<List size={18} />}
          ariaLabel="Chapter"
          value={String(position.chapterIndex)}
          options={chapters}
          disabled={chapterBusy || !toolbarVisible}
          onChange={value => void changeChapter(Number(value))}
        />
        <button type="button" aria-label="Bookmark current chapter" aria-pressed={isBookmarked}
          aria-keyshortcuts="B" data-tooltip={isBookmarked ? "Remove bookmark (B)" : "Bookmark chapter (B)"}
          disabled={savingBookmark || chapterBusy} onClick={() => void bookmarkChapter()}>
          <Bookmark size={18} fill={isBookmarked ? "currentColor" : "none"} />
        </button>
        <hr />
        <div role="group" aria-label="Reading text size">
          <button type="button" aria-label="Larger text" disabled={position.fontSize >= 32}
            onClick={() => setPosition(p => p && { ...p, fontSize: p.fontSize + 2 })}>
            <Plus size={18} />
          </button>
          <span className="reading-value">{position.fontSize}px</span>
          <button type="button" aria-label="Smaller text" disabled={position.fontSize <= 16}
            onClick={() => setPosition(p => p && { ...p, fontSize: p.fontSize - 2 })}>
            <Minus size={18} />
          </button>
        </div>
        <Select
          triggerIcon={<ListCollapse size={18} />}
          ariaLabel="Line spacing"
          disabled={!toolbarVisible}
          value={String(position.lineHeight)}
          options={[
            { value: "1.4", label: "Tight spacing" },
            { value: "1.6", label: "Compact spacing" },
            { value: "1.8", label: "Standard spacing" },
            { value: "1.9", label: "Comfortable spacing" },
            { value: "2", label: "Spacious spacing" },
            { value: "2.2", label: "Relaxed spacing" },
          ]}
          onChange={value => setPosition(p => p && { ...p, lineHeight: Number(value) })}
        />
        <button type="button" aria-label="Reader preferences" onClick={() => setPreferencesOpen(true)}>
          <SlidersHorizontal size={18} />
        </button>
        <hr />
        {online && (
          <button type="button" aria-label="Download chapter" disabled={chapterBusy}
            onClick={async () => {
              setChapterBusy(true);
              showNotice("Saving this chapter…", "loading");
              try {
                await downloadNovelChapter(id, position.chapterIndex);
                showNotice("You can read this chapter offline now.", "download");
              } catch (err) {
                showNotice(err instanceof Error ? err.message : "I couldn’t download this chapter.", "error");
              } finally {
                setChapterBusy(false);
              }
            }}>
            <Download size={18} />
          </button>
        )}
        <button type="button" aria-label={online ? "Export chapter" : "Export text"} onClick={exportBook}>
          <FileDown size={18} />
        </button>
      </ReadingToolbar>
      <div className="reading-title"><strong>{doc.book.title}</strong></div>
      <div className="novel-reading-status">
        <span>
          {percent}% · Chapter {position.chapterIndex + 1} of{" "}
          {doc.chapters.length}
        </span>
        {saveState.includes("Retry") ? (
          <button className="text-link" onClick={() => persist(position)}>
            {saveState}
          </button>
        ) : (
          <span aria-live="polite">
            {incognito ? "Incognito · progress is not saved" : saveState}
          </span>
        )}
      </div>
      <div className="novel-progress-track" aria-hidden="true">
        <span style={{ width: `${percent}%` }} />
      </div>
      <RuiToast toast={notice} />
      <article ref={article} className="novel-prose">
        <p className="eyebrow">{doc.book.author ?? "YOUR READING SHELF"}</p>
        <h1>{chapter.title}</h1>
        <Paragraphs key={position.chapterIndex} text={chapter.paragraphs} />
      </article>
      <nav className="novel-chapter-nav" aria-label="Chapter navigation">
        <button
          className="btn"
          disabled={chapterBusy || position.chapterIndex === 0}
          onClick={() => changeChapter(position.chapterIndex - 1)}
        >
          <ChevronLeft size={17} />
          Previous chapter
        </button>
        <span>
          {position.chapterIndex + 1} / {doc.chapters.length}
        </span>
        {position.chapterIndex < doc.chapters.length - 1 ? (
          <button
            className="btn btn-primary"
            disabled={chapterBusy}
            onClick={() => void changeChapter(position.chapterIndex + 1)}
          >
            Next chapter
            <ChevronRight size={17} />
          </button>
        ) : (
          <Link className="btn btn-primary" to="/novels?view=library">
            Back to my books
          </Link>
        )}
      </nav>
      {preferencesOpen && (
        <NovelPreferencesDrawer
          prefs={prefs}
          fontSize={position.fontSize}
          lineHeight={position.lineHeight}
          onChange={setPrefs}
          onTextChange={(fontSize, lineHeight) =>
            setPosition((value) =>
              value ? { ...value, fontSize, lineHeight } : value,
            )
          }
          onClose={() => setPreferencesOpen(false)}
        />
      )}
    </section>
  );
}
