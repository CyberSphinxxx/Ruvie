import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen, ChevronRight, Trash2 } from "lucide-react";
import { Dialog } from "../../components/Dialog";
import { DownloadPoster } from "../downloads/DownloadPoster";
import { formatFileSize } from "../../lib/humanize";
import { offlineChapterKey } from "./online";
import { openedLinkProps, useOpenedChapters } from "./openedChapters";
import {
  contentDelete,
  listOfflineChapters,
  type OfflineChapter,
} from "./storage";
export function OfflineChapters({ items }: { items?: OfflineChapter[] }) {
  const [chapters, setChapters] = useState<OfflineChapter[]>([]);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState<OfflineChapter | null>(null);
  useEffect(() => {
    if (items) return;
    let active = true;
    const load = () => {
      void listOfflineChapters()
        .then((value) => {
          if (active) setChapters(value);
        })
        .catch(() => {
          if (active) setError("Saved reading downloads could not be loaded.");
        });
    };
    load();
    window.addEventListener("ruvie:offline-changed", load);
    return () => {
      active = false;
      window.removeEventListener("ruvie:offline-changed", load);
    };
  }, [items]);
  const visible = items ?? chapters;
  const opened = useOpenedChapters(visible.length ? "opened:" : undefined);
  const groups = new Map<string, OfflineChapter[]>();
  for (const chapter of visible) {
    const key = `${chapter.kind}:${chapter.title}`;
    const group = groups.get(key);
    if (group) group.push(chapter);
    else groups.set(key, [chapter]);
  }
  if (!visible.length && !error) return null;
  return (
    <section className="offline-reading">
      <h2>Saved chapters</h2>
      {error && <p role="alert">{error}</p>}
      <ul className="content-chapter-list">
        {Array.from(groups, ([key, saved]) => {
          const { title } = saved[0];
          return <li className="download-chapter-group" key={key}>
            <details open>
              <summary>
                <ChevronRight size={16} aria-hidden="true" />
                <DownloadPoster src={saved.find(chapter => chapter.coverUrl)?.coverUrl} title={title} reading />
                <strong>{title}</strong>
                <span>{saved.length} {saved.length === 1 ? "chapter" : "chapters"}</span>
              </summary>
              <ul className="content-chapter-list">
                {saved.map((chapter) => (
                  <li key={chapter.key}>
                    <Link className="content-chapter-link" to={chapter.path}
                      {...openedLinkProps(opened.has(offlineChapterKey(chapter) ?? ""))}
                      aria-label={`Read offline ${chapter.title} ${chapter.chapter}`}>
                      <BookOpen size={18} aria-hidden="true" />
                      <span>
                        <strong>{chapter.chapter}</strong>
                        <small>{chapter.kind === "manga" ? "Manga" : "Novel"} · {formatFileSize(chapter.bytes)}</small>
                      </span>
                    </Link>
                    <button className="btn btn-ghost btn-icon"
                      aria-label={`Delete ${chapter.chapter} from ${title}`}
                      onClick={() => setDeleting(chapter)}>
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          </li>;
        })}
      </ul>
      {deleting && (
        <Dialog
          label="Delete saved chapter"
          onDismiss={() => setDeleting(null)}
        >
          <h2>Delete this offline copy?</h2>
          <p>
            {deleting.title} · {deleting.chapter}
          </p>
          <div className="modal-actions">
            <button className="btn" onClick={() => setDeleting(null)}>
              Keep chapter
            </button>
            <button
              className="btn btn-danger"
              onClick={async () => {
                try {
                  await contentDelete(deleting.key);
                  setDeleting(null);
                } catch {
                  setError("The chapter could not be deleted. Try again.");
                }
              }}
            >
              Delete copy
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
