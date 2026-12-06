import {usePresence} from '../discovery/presence';
import {
  useNovelPreferences,
  NovelPreferencesDrawer,
} from "./NovelPreferences";
import { useActivity, recordActivity } from "../statistics/activity";
import { isIncognito, useIncognito } from "../../lib/privacy";
import {
  loadOnlineNovel,
  onlineNovelInfo,
  onlineNovelProgress,
  saveOnlineNovelProgress,
  downloadNovelChapter,
} from "../content/online";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  Minus,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import {
  getPlatform,
  type NovelDocument,
  type NovelProgress,
} from "../../platform";
import { Select } from "../../components/Select";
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
  const [downloadMessage, setDownloadMessage] = useState("");
  const onlineInfo = online ? onlineNovelInfo(id) : null;

  const platform = getPlatform();
  const [doc, setDoc] = useState<NovelDocument | null>(null);
  const [position, setPosition] = useState<NovelProgress | null>(null);
  usePresence({identity:id+':'+position?.chapterIndex,title:doc?.book.title??'',kind:'reading',state:doc?.chapters[position?.chapterIndex??0]?.title??'Reading',cover:doc?.book.coverUrl,active:Boolean(doc&&position)});
  const [error, setError] = useState("");
  const [saveState, setSaveState] = useState("Saved on this device");
  const [retry, setRetry] = useState(0);
  const article = useRef<HTMLElement>(null);
  const current = useRef<NovelProgress | null>(null);
  const restore = useRef<number | null>(null);
  const queue = useRef(Promise.resolve());
  const saveVersion = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    let active = true;
    setError("");
    void (async () => {
      const saved = online
        ? ((await onlineNovelProgress(id)) ?? null)
        : await platform.getNovelProgress(id);
      const requested =
        online && params.has("chapter")
          ? Math.max(0, Number(params.get("chapter")) || 0)
          : (saved?.chapterIndex ?? 0);
      const book = online
        ? await loadOnlineNovel(id, requested)
        : await platform.getNovel(id);
      return [
        book,
        online && requested !== saved?.chapterIndex
          ? {
              bookId: id,
              chapterIndex: requested,
              paragraphIndex: 0,
              fontSize: saved?.fontSize ?? 20,
              lineHeight: saved?.lineHeight ?? 1.9,
              updatedAt: "",
            }
          : saved,
      ] as const;
    })()
      .then(([book, saved]) => {
        if (!active) return;
        if (!book.chapters.length)
          throw new Error("Import a copy of this novel before reading it.");
        const valid =
          saved &&
          book.chapters[saved.chapterIndex]?.paragraphs[saved.paragraphIndex];
        const next = valid
          ? saved
          : {
              bookId: id,
              chapterIndex: online
                ? Math.max(
                    0,
                    book.chapters.findIndex(
                      (chapter) => chapter.paragraphs.length > 0,
                    ),
                  )
                : 0,
              paragraphIndex: 0,
              fontSize: 20,
              lineHeight: 1.9,
              updatedAt: "",
            };
        restore.current = next.paragraphIndex;
        current.current = next;
        setDoc(book);
        setPosition(next);
      })
      .catch((err) => {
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
  }, [id, platform, retry, online, params]);
  const persist = (value: NovelProgress) => {
    if (isIncognito()) {
      setSaveState("Incognito · progress is not saved");
      return;
    }
    const request = ++saveVersion.current;
    if (mounted.current) setSaveState("Saving…");
    queue.current = queue.current
      .catch(() => {})
      .then(() =>
        isIncognito()
          ? value
          : online
            ? saveOnlineNovelProgress(value)
            : platform.saveNovelProgress(value),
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
        if (mounted.current && request === saveVersion.current)
          setSaveState("Could not save · Retry");
      });
  };
  const persistRef = useRef(persist);
  persistRef.current = persist;
  useEffect(() => {
    if (!position) return;
    current.current = position;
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
  const chapterIndex = position?.chapterIndex;
  useEffect(() => {
    if (!doc || chapterIndex === undefined) return;
    let timer: number | undefined;
    const track = () => {
      if (timer) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        const paragraphs =
          article.current?.querySelectorAll<HTMLElement>("[data-paragraph]");
        if (!paragraphs) return;
        let best = 0;
        for (const node of paragraphs) {
          if (node.getBoundingClientRect().top <= 180)
            best = Number(node.dataset.paragraph);
          else break;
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
    if (!doc || !position) return;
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
      setChapterBusy(true);
      try {
        const next = await loadOnlineNovel(id, index);
        setDoc((previous) =>
          previous
            ? {
                ...previous,
                chapters: previous.chapters.map((chapter, i) =>
                  i === index ? next.chapters[i] : chapter,
                ),
              }
            : next,
        );
      } catch (error) {
        setDownloadMessage(
          error instanceof Error
            ? error.message
            : "The chapter could not be loaded.",
        );
        return;
      } finally {
        setChapterBusy(false);
      }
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
      <div className="novel-reader-top">
        <Link className="btn btn-ghost btn-sm" to="/novels?view=library">
          <ArrowLeft size={16} />
          My books
        </Link>
        <span className="novel-reader-book">{doc.book.title}</span>
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => setPreferencesOpen(true)}
        >
          <SlidersHorizontal size={16} />
          Reader preferences
        </button>
        {online && (
          <button
            className="btn btn-ghost btn-sm"
            disabled={chapterBusy}
            onClick={async () => {
              setChapterBusy(true);
              try {
                await downloadNovelChapter(id, position.chapterIndex);
                setDownloadMessage("Chapter saved for offline reading.");
              } catch (err) {
                setDownloadMessage(
                  err instanceof Error ? err.message : "Download failed.",
                );
              } finally {
                setChapterBusy(false);
              }
            }}
          >
            <Download size={16} />
            Download chapter
          </button>
        )}
        <button className="btn btn-ghost btn-sm" onClick={exportBook}>
          <Download size={16} />
          {online ? "Export chapter" : "Export text"}
        </button>
      </div>
      <div className="novel-reader-controls">
        <Select
          ariaLabel="Chapter"
          value={String(position.chapterIndex)}
          options={doc.chapters.map((c, i) => ({
            value: String(i),
            label: c.title,
          }))}
          onChange={(v) => changeChapter(Number(v))}
        />
        <div
          className="novel-type-controls"
          role="group"
          aria-label="Reading text size"
        >
          <button
            className="btn btn-icon"
            aria-label="Smaller text"
            disabled={position.fontSize <= 16}
            onClick={() =>
              setPosition((p) => (p ? { ...p, fontSize: p.fontSize - 2 } : p))
            }
          >
            <Minus size={16} />
          </button>
          <span>{position.fontSize}px</span>
          <button
            className="btn btn-icon"
            aria-label="Larger text"
            disabled={position.fontSize >= 32}
            onClick={() =>
              setPosition((p) => (p ? { ...p, fontSize: p.fontSize + 2 } : p))
            }
          >
            <Plus size={16} />
          </button>
        </div>
        <Select
          ariaLabel="Line spacing"
          value={String(position.lineHeight)}
          options={[
            { value: "1.4", label: "Tight spacing" },
            { value: "1.6", label: "Compact spacing" },
            { value: "1.8", label: "Standard spacing" },
            { value: "1.9", label: "Comfortable spacing" },
            { value: "2", label: "Spacious spacing" },
            { value: "2.2", label: "Relaxed spacing" },
          ]}
          onChange={(v) =>
            setPosition((p) => (p ? { ...p, lineHeight: Number(v) } : p))
          }
        />
      </div>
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
      {downloadMessage && (
        <p className="notice-bar" role="status">
          {downloadMessage}
        </p>
      )}
      {chapterBusy && <p role="status">Loading chapter…</p>}
      <article ref={article} className="novel-prose">
        <p className="eyebrow">{doc.book.author ?? "YOUR READING SHELF"}</p>
        <h1>{chapter.title}</h1>
        {chapter.paragraphs.map((p, i) => (
          <p data-paragraph={i} key={`${position.chapterIndex}:${i}`}>
            {p}
          </p>
        ))}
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
