import React, { useEffect, useRef, useState } from 'react';
import { FolderOpen, X } from 'lucide-react';
import { ICON_STROKE } from '../../components/Icons';
import { Select } from '../../components/Select';
import { humanizeError } from '../../lib/humanize';
import {
  type ImportResult,
  type MediaKind,
  type SourceKind,
  getPlatform,
} from '../../platform';

const VIDEO_SECTION_OPTIONS = [
  { value: 'movie', label: 'Movie' },
  { value: 'series', label: 'Series' },
  { value: 'anime', label: 'Anime' },
];

const WEB_FORMAT_OPTIONS = [
  { value: 'authorized_https_video', label: 'Video file (MP4 or WebM)' },
  { value: 'authorized_https_hls', label: 'Video stream (.m3u8)' },
  { value: 'authorized_https_chapter', label: 'Manga chapter list' },
];

interface ImportVideoModalProps {
  mediaItemId?: string;
  defaultKind?: MediaKind;
  onClose: () => void;
  onImported: (result: ImportResult) => void;
}

export const ImportVideoModal: React.FC<ImportVideoModalProps> = ({
  mediaItemId,
  defaultKind = 'movie',
  onClose,
  onImported,
}) => {
  const platform = getPlatform();
  const [filePath, setFilePath] = useState('');
  const [subtitlePath, setSubtitlePath] = useState('');
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<MediaKind>(defaultKind);
  const [genresRaw, setGenresRaw] = useState('');
  const [episodeLabel, setEpisodeLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const backdropMouseDownRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !busyRef.current) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const pickVideo = async () => {
    try {
      const selected = await platform.pickLocalFile({
        title: 'Choose a video file',
        filters: [{ name: 'Video files', extensions: ['mp4', 'm4v', 'webm', 'm3u8'] }],
      });
      if (selected && mountedRef.current) setFilePath(selected);
    } catch (err) {
      if (mountedRef.current) setError(humanizeError(err).message);
    }
  };

  const pickSubtitle = async () => {
    try {
      const selected = await platform.pickLocalFile({
        title: 'Choose a subtitles file',
        filters: [{ name: 'Subtitles', extensions: ['vtt', 'srt', 'ass', 'ssa'] }],
      });
      if (selected && mountedRef.current) setSubtitlePath(selected);
    } catch (err) {
      if (mountedRef.current) setError(humanizeError(err).message);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyRef.current) return;
    if (!filePath.trim()) {
      setError('Choose a video file on your computer first.');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const genres = genresRaw
        .split(',')
        .map((g) => g.trim())
        .filter(Boolean);
      const res = await platform.importLocalVideo({
        filePath: filePath.trim(),
        mediaItemId,
        title: title.trim() || undefined,
        kind: mediaItemId ? undefined : kind,
        genres: genres.length ? genres : undefined,
        episodeLabel: episodeLabel.trim() || undefined,
        subtitlePath: subtitlePath.trim() || undefined,
      });
      if (!mountedRef.current) return;
      onImported(res);
    } catch (err) {
      if (mountedRef.current) setError(humanizeError(err).message);
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Add video"
      onMouseDown={(e) => {
        backdropMouseDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (backdropMouseDownRef.current && e.target === e.currentTarget && !busyRef.current) {
          onClose();
        }
      }}
    >
      <div className="modal-card">
        <div className="modal-header">
          <div>
            <h2>{mediaItemId ? 'Attach video file' : 'Add a video'}</h2>
            <p className="muted-copy">
              Works with MP4, WebM, and local playlist videos stored on your computer.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="Close dialog"
            disabled={busy}
            onClick={() => {
              if (!busyRef.current) onClose();
            }}
          >
            <X size={16} strokeWidth={ICON_STROKE} />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="modal-form">
          {error && (
            <div className="notice-bar tone-danger" role="alert" style={{ marginBottom: 0 }}>
              <div className="notice-bar-body">{error}</div>
            </div>
          )}

          <div className="form-field">
            <span>Video file</span>
            <div className="input-with-btn">
              <input
                type="text"
                className="text-input"
                value={filePath}
                onChange={(e) => setFilePath(e.target.value)}
                placeholder="Choose a file on your device"
              />
              <button type="button" className="btn" onClick={() => void pickVideo()}>
                <FolderOpen size={15} strokeWidth={ICON_STROKE} aria-hidden="true" />
                Browse
              </button>
            </div>
          </div>

          <div className="form-field">
            <span>Subtitles (optional)</span>
            <div className="input-with-btn">
              <input
                type="text"
                className="text-input"
                value={subtitlePath}
                onChange={(e) => setSubtitlePath(e.target.value)}
                placeholder="Add a .vtt, .srt, or .ass subtitle file"
              />
              <button type="button" className="btn" onClick={() => void pickSubtitle()}>
                <FolderOpen size={15} strokeWidth={ICON_STROKE} aria-hidden="true" />
                Browse
              </button>
            </div>
          </div>

          {!mediaItemId && (
            <>
              <div className="form-grid">
                <label className="form-field">
                  <span>Title (optional)</span>
                  <input
                    type="text"
                    className="text-input"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Uses file name if left blank"
                  />
                </label>
                <div className="form-field">
                  <span>Section</span>
                  <Select
                    ariaLabel="Section"
                    value={kind}
                    options={VIDEO_SECTION_OPTIONS}
                    onChange={(val) => setKind(val as MediaKind)}
                  />
                </div>
              </div>
              <label className="form-field">
                <span>Genres (optional)</span>
                <input
                  type="text"
                  className="text-input"
                  value={genresRaw}
                  onChange={(e) => setGenresRaw(e.target.value)}
                  placeholder="Sci-Fi, Drama, Animation"
                />
              </label>
            </>
          )}

          {(kind === 'series' || kind === 'anime') && (
            <label className="form-field">
              <span>Episode number (optional)</span>
              <input
                type="text"
                className="text-input"
                value={episodeLabel}
                onChange={(e) => setEpisodeLabel(e.target.value)}
                placeholder="Example: S01E01"
              />
            </label>
          )}

          <div className="modal-actions">
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => {
                if (!busyRef.current) onClose();
              }}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Adding…' : 'Add to library'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface AddAuthorizedSourceModalProps {
  mediaItemId?: string;
  defaultKind?: MediaKind;
  onClose: () => void;
  onAdded: (result: ImportResult) => void;
}

export const AddAuthorizedSourceModal: React.FC<AddAuthorizedSourceModalProps> = ({
  mediaItemId,
  defaultKind = 'movie',
  onClose,
  onAdded,
}) => {
  const platform = getPlatform();
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [sourceKind, setSourceKind] = useState<SourceKind>(
    defaultKind === 'manga' ? 'authorized_https_chapter' : 'authorized_https_video',
  );
  const [allowDownload, setAllowDownload] = useState(false);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const backdropMouseDownRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !busyRef.current) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyRef.current) return;
    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      setError('Enter a web address first.');
      return;
    }
    if (!rightsConfirmed) {
      setError('Confirm that you have permission to open this link first.');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    const resolvedKind: MediaKind | undefined = mediaItemId
      ? undefined
      : sourceKind === 'authorized_https_chapter'
        ? 'manga'
        : defaultKind === 'manga'
          ? 'movie'
          : defaultKind;
    try {
      const res = await platform.addAuthorizedSource({
        mediaItemId,
        title: title.trim() || undefined,
        kind: resolvedKind,
        url: trimmedUrl,
        sourceKind,
        allowPlay: true,
        allowDownload,
        rightsConfirmed,
      });
      if (!mountedRef.current) return;
      onAdded(res);
    } catch (err) {
      if (mountedRef.current) setError(humanizeError(err).message);
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Add web link"
      onMouseDown={(e) => {
        backdropMouseDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (backdropMouseDownRef.current && e.target === e.currentTarget && !busyRef.current) {
          onClose();
        }
      }}
    >
      <div className="modal-card">
        <div className="modal-header">
          <div>
            <h2>Add a web media link</h2>
            <p className="muted-copy">
              Link a direct video, open-license stream, or manga chapter you have permission to view.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="Close dialog"
            disabled={busy}
            onClick={() => {
              if (!busyRef.current) onClose();
            }}
          >
            <X size={16} strokeWidth={ICON_STROKE} />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="modal-form">
          {error && (
            <div className="notice-bar tone-danger" role="alert" style={{ marginBottom: 0 }}>
              <div className="notice-bar-body">{error}</div>
            </div>
          )}

          <label className="form-field">
            <span>Web address</span>
            <input
              type="url"
              required
              className="text-input"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.org/videos/short-film.mp4"
            />
          </label>

          <div className="form-grid">
            {!mediaItemId && (
              <label className="form-field">
                <span>Title</span>
                <input
                  type="text"
                  className="text-input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Short Film"
                />
              </label>
            )}
            <div className="form-field">
              <span>Format</span>
              <Select
                ariaLabel="Format"
                value={sourceKind}
                options={WEB_FORMAT_OPTIONS}
                onChange={(val) => setSourceKind(val as SourceKind)}
              />
            </div>
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={allowDownload}
              onChange={(e) => setAllowDownload(e.target.checked)}
            />
            <span>This source allows saving a copy for offline viewing</span>
          </label>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={rightsConfirmed}
              onChange={(e) => setRightsConfirmed(e.target.checked)}
            />
            <span>I have permission to watch or read this media link in Ruvie</span>
          </label>

          <div className="modal-actions">
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => {
                if (!busyRef.current) onClose();
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || !rightsConfirmed}
            >
              {busy ? 'Checking link…' : 'Add link'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface ImportMangaModalProps {
  mediaItemId?: string;
  onClose: () => void;
  onImported: (result: ImportResult) => void;
}

export const ImportMangaModal: React.FC<ImportMangaModalProps> = ({
  mediaItemId,
  onClose,
  onImported,
}) => {
  const platform = getPlatform();
  const [path, setPath] = useState('');
  const [title, setTitle] = useState('');
  const [chapterLabel, setChapterLabel] = useState('');
  const [genresRaw, setGenresRaw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const backdropMouseDownRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !busyRef.current) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const pickCbz = async () => {
    try {
      const selected = await platform.pickLocalFile({
        title: 'Choose a comic archive',
        filters: [{ name: 'Comic archive', extensions: ['cbz', 'zip'] }],
      });
      if (selected && mountedRef.current) setPath(selected);
    } catch (err) {
      if (mountedRef.current) setError(humanizeError(err).message);
    }
  };

  const pickFolder = async () => {
    try {
      const selected = await platform.pickLocalFile({
        title: 'Choose an image folder',
        directory: true,
      });
      if (selected && mountedRef.current) setPath(selected);
    } catch (err) {
      if (mountedRef.current) setError(humanizeError(err).message);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyRef.current) return;
    if (!path.trim()) {
      setError('Choose a comic archive (.cbz) or folder of page images first.');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const genres = genresRaw
        .split(',')
        .map((g) => g.trim())
        .filter(Boolean);
      const res = await platform.importLocalManga({
        path: path.trim(),
        mediaItemId,
        title: title.trim() || undefined,
        chapterLabel: chapterLabel.trim() || undefined,
        genres: genres.length ? genres : undefined,
      });
      if (!mountedRef.current) return;
      onImported(res);
    } catch (err) {
      if (mountedRef.current) setError(humanizeError(err).message);
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Add manga"
      onMouseDown={(e) => {
        backdropMouseDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (backdropMouseDownRef.current && e.target === e.currentTarget && !busyRef.current) {
          onClose();
        }
      }}
    >
      <div className="modal-card">
        <div className="modal-header">
          <div>
            <h2>{mediaItemId ? 'Attach manga chapter' : 'Add manga'}</h2>
            <p className="muted-copy">
              Choose a .cbz comic archive or a folder containing page images.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="Close dialog"
            disabled={busy}
            onClick={() => {
              if (!busyRef.current) onClose();
            }}
          >
            <X size={16} strokeWidth={ICON_STROKE} />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="modal-form">
          {error && (
            <div className="notice-bar tone-danger" role="alert" style={{ marginBottom: 0 }}>
              <div className="notice-bar-body">{error}</div>
            </div>
          )}

          <div className="form-field">
            <span>Archive or image folder</span>
            <div className="input-with-btn">
              <input
                type="text"
                className="text-input"
                value={path}
                onChange={(e) => setPath(e.target.value)}
                placeholder="Choose a file or folder"
              />
              <button type="button" className="btn" onClick={() => void pickCbz()}>
                File
              </button>
              <button type="button" className="btn" onClick={() => void pickFolder()}>
                <FolderOpen size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
                Folder
              </button>
            </div>
          </div>

          {!mediaItemId && (
            <>
              <label className="form-field">
                <span>Series title (optional)</span>
                <input
                  type="text"
                  className="text-input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Uses folder or file name if left blank"
                />
              </label>
              <label className="form-field">
                <span>Genres (optional)</span>
                <input
                  type="text"
                  className="text-input"
                  value={genresRaw}
                  onChange={(e) => setGenresRaw(e.target.value)}
                  placeholder="Adventure, Fantasy"
                />
              </label>
            </>
          )}

          <label className="form-field">
            <span>Chapter name (optional)</span>
            <input
              type="text"
              className="text-input"
              value={chapterLabel}
              onChange={(e) => setChapterLabel(e.target.value)}
              placeholder="Chapter 1"
            />
          </label>

          <div className="modal-actions">
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => {
                if (!busyRef.current) onClose();
              }}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Adding…' : 'Add to library'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
