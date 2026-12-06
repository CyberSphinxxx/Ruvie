import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen, Trash2 } from "lucide-react";
import { Dialog } from "../../components/Dialog";
import { formatFileSize } from "../../lib/humanize";
import {
  contentDelete,
  listOfflineChapters,
  type OfflineChapter,
} from "./storage";
export function OfflineChapters() {
  const [chapters, setChapters] = useState<OfflineChapter[]>([]);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState<OfflineChapter | null>(null);
  useEffect(() => {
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
  }, []);
  if (!chapters.length && !error) return null;
  return (
    <section className="offline-reading">
      <h2>Saved chapters</h2>
      <p className="muted-copy">
        Manga and novels, ready to read without a connection.
      </p>
      {error && <p role="alert">{error}</p>}
      <ul className="content-chapter-list">
        {chapters.map((chapter) => (
          <li key={chapter.key}>
            <Link className="content-chapter-link" to={chapter.path}>
              <BookOpen size={18} />
              <span>
                <strong>{chapter.title}</strong>
                <small>
                  {chapter.chapter} ·{" "}
                  {chapter.kind === "manga" ? "Manga" : "Novel"} ·{" "}
                  {formatFileSize(chapter.bytes)}
                </small>
              </span>
            </Link>
            <button
              className="btn btn-ghost btn-icon"
              aria-label={`Delete ${chapter.chapter}`}
              onClick={() => setDeleting(chapter)}
            >
              <Trash2 size={16} />
            </button>
          </li>
        ))}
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
