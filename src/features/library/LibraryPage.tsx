import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bookmark,
  Edit3,
  Heart,
  ListPlus,
  Trash2,
} from 'lucide-react';
import { ICON_STROKE } from '../../components/Icons';
import { MediaCard } from '../../components/MediaCard';
import { formatLibraryStatus, formatMediaKind, humanizeError } from '../../lib/humanize';
import {
  type LibraryEntryWithMedia,
  type LibraryStatus,
  type Playlist,
  type PlaylistItem,
  getPlatform,
} from '../../platform';

type LibraryTab = 'all' | LibraryStatus | 'favorites' | 'playlists';

const TABS: Array<{ id: LibraryTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'watching', label: 'Watching' },
  { id: 'reading', label: 'Reading' },
  { id: 'planned', label: 'Plan to watch' },
  { id: 'completed', label: 'Completed' },
  { id: 'on_hold', label: 'On hold' },
  { id: 'dropped', label: 'Dropped' },
  { id: 'favorites', label: 'Favorites' },
  { id: 'playlists', label: 'Playlists' },
];

export const LibraryPage: React.FC = () => {
  const platform = getPlatform();
  const [activeTab, setActiveTab] = useState<LibraryTab>('all');
  const [entries, setEntries] = useState<LibraryEntryWithMedia[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [playlistItems, setPlaylistItems] = useState<PlaylistItem[]>([]);

  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [playlistBusy, setPlaylistBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const playlistLoadVersionRef = useRef(0);
  const playlistMutatingRef = useRef(false);
  const selectedPlaylistIdRef = useRef<string | null>(selectedPlaylistId);
  selectedPlaylistIdRef.current = selectedPlaylistId;

  const loadLibrary = useCallback(
    async (preferredPlaylistId?: string) => {
      setError(null);
      try {
        const [allEntries, pls] = await Promise.all([
          platform.listLibraryEntries(),
          platform.listPlaylists(),
        ]);
        setEntries(allEntries);
        setPlaylists(pls);
        if (pls.length === 0) {
          setSelectedPlaylistId(null);
          setPlaylistItems([]);
        } else {
          setSelectedPlaylistId((prev) => {
            const target = preferredPlaylistId ?? prev;
            if (target && pls.some((p) => p.id === target)) {
              return target;
            }
            return pls[0].id;
          });
        }
      } catch (err) {
        setError(humanizeError(err).message);
      }
    },
    [platform],
  );

  const loadSelectedPlaylist = useCallback(async () => {
    const version = ++playlistLoadVersionRef.current;
    if (!selectedPlaylistId) {
      setPlaylistItems([]);
      return;
    }
    const targetId = selectedPlaylistId;
    try {
      const items = await platform.getPlaylistItems(targetId);
      if (
        version !== playlistLoadVersionRef.current ||
        selectedPlaylistIdRef.current !== targetId
      ) {
        return;
      }
      setPlaylistItems(items);
    } catch (err) {
      if (version === playlistLoadVersionRef.current) {
        setError(humanizeError(err).message);
      }
    }
  }, [platform, selectedPlaylistId]);

  useEffect(() => {
    void loadLibrary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void loadSelectedPlaylist();
  }, [loadSelectedPlaylist]);

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newPlaylistName.trim();
    if (!name) return;
    setError(null);
    try {
      const created = await platform.createPlaylist(name, null);
      setNewPlaylistName('');
      await loadLibrary(created.id);
    } catch (err) {
      setError(humanizeError(err).message);
    }
  };

  const handleRenamePlaylist = async (playlistId: string) => {
    const trimmed = renameValue.trim();
    if (!trimmed) return;
    setError(null);
    try {
      await platform.renamePlaylist(playlistId, trimmed, null);
      setRenamingId(null);
      await loadLibrary();
    } catch (err) {
      setError(humanizeError(err).message);
    }
  };

  const handleDeletePlaylist = async (playlistId: string) => {
    setError(null);
    try {
      await platform.deletePlaylist(playlistId);
      await loadLibrary();
    } catch (err) {
      setError(humanizeError(err).message);
    }
  };

  const handleMoveItem = async (index: number, delta: -1 | 1) => {
    if (!selectedPlaylistId || playlistMutatingRef.current) return;
    const target = index + delta;
    if (target < 0 || target >= playlistItems.length) return;
    const playlistId = selectedPlaylistId;
    playlistMutatingRef.current = true;
    setPlaylistBusy(true);
    const moveVersion = ++playlistLoadVersionRef.current;
    const copy = [...playlistItems];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    setPlaylistItems(copy);
    setError(null);
    try {
      const saved = await platform.reorderPlaylist(
        playlistId,
        copy.map((i) => i.id),
      );
      if (
        selectedPlaylistIdRef.current === playlistId &&
        playlistLoadVersionRef.current === moveVersion
      ) {
        setPlaylistItems(saved);
      }
    } catch (err) {
      setError(humanizeError(err).message);
      await loadSelectedPlaylist();
    } finally {
      playlistMutatingRef.current = false;
      setPlaylistBusy(false);
    }
  };

  const handleRemovePlaylistItem = async (playlistItemId: string) => {
    if (!selectedPlaylistId || playlistMutatingRef.current) return;
    const playlistId = selectedPlaylistId;
    playlistMutatingRef.current = true;
    setPlaylistBusy(true);
    setError(null);
    try {
      await platform.removePlaylistItem(playlistId, playlistItemId);
      await loadSelectedPlaylist();
      await loadLibrary();
    } catch (err) {
      setError(humanizeError(err).message);
    } finally {
      playlistMutatingRef.current = false;
      setPlaylistBusy(false);
    }
  };

  const filteredEntries = entries.filter(({ entry }) => {
    if (activeTab === 'all') return true;
    if (activeTab === 'favorites') return entry.isFavorite;
    if (activeTab === 'playlists') return false;
    return entry.status === activeTab;
  });

  const selectedPlaylist = playlists.find((p) => p.id === selectedPlaylistId) ?? null;

  return (
    <section>
      <div className="page-header">
        <div>
          <h1 className="page-title">Library</h1>
          <p className="page-subtitle">
            Keep track of what you are watching, reading, and saving in personal lists
          </p>
        </div>
      </div>

      {error && (
        <div className="notice-bar tone-danger" role="alert">
          <AlertTriangle size={16} strokeWidth={ICON_STROKE} aria-hidden="true" />
          <div className="notice-bar-body">{error}</div>
        </div>
      )}

      <div className="tab-bar" role="tablist" aria-label="Library sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={activeTab === t.id}
            className={`tab-btn${activeTab === t.id ? ' active' : ''}`}
            onClick={() => setActiveTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'playlists' ? (
        <div className="playlists-layout">
          <div>
            <div className="section-header" style={{ marginBottom: 12 }}>
              <h2 className="section-title">Your playlists</h2>
              <span className="section-meta tabular">{playlists.length}</span>
            </div>

            <form
              onSubmit={(e) => void handleCreatePlaylist(e)}
              className="input-with-btn"
              style={{ marginBottom: 16 }}
            >
              <label htmlFor="new-playlist-name" className="sr-only">
                New playlist name
              </label>
              <input
                id="new-playlist-name"
                type="text"
                className="text-input"
                placeholder="Create a new playlist"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
              />
              <button type="submit" className="btn btn-primary">
                <ListPlus size={15} strokeWidth={ICON_STROKE} aria-hidden="true" />
                Create
              </button>
            </form>

            {playlists.length === 0 ? (
              <p className="muted-copy">
                No playlists yet. Create one above, then add any movie, show, or manga from its
                title page. Removing a playlist never deletes your media files.
              </p>
            ) : (
              <ul className="hairline-list">
                {playlists.map((pl) => (
                  <li key={pl.id} className="hairline-row">
                    {renamingId === pl.id ? (
                      <div className="input-with-btn" style={{ flex: 1 }}>
                        <input
                          type="text"
                          aria-label="Rename playlist"
                          className="text-input"
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => void handleRenamePlaylist(pl.id)}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => setRenamingId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="playlist-select-btn"
                          aria-pressed={selectedPlaylistId === pl.id}
                          onClick={() => setSelectedPlaylistId(pl.id)}
                        >
                          <strong style={{ fontWeight: 500 }}>{pl.name}</strong>
                          <span className="caption-copy tabular">
                            {pl.itemCount} {pl.itemCount === 1 ? 'item' : 'items'}
                          </span>
                        </button>
                        <div className="header-actions">
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            aria-label={`Rename ${pl.name}`}
                            onClick={() => {
                              setRenamingId(pl.id);
                              setRenameValue(pl.name);
                            }}
                          >
                            <Edit3 size={14} strokeWidth={ICON_STROKE} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-icon"
                            aria-label={`Delete playlist ${pl.name}`}
                            onClick={() => void handleDeletePlaylist(pl.id)}
                          >
                            <Trash2 size={14} strokeWidth={ICON_STROKE} />
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <div className="section-header" style={{ marginBottom: 12 }}>
              <h2 className="section-title">
                {selectedPlaylist ? selectedPlaylist.name : 'Select a playlist'}
              </h2>
              {selectedPlaylist && (
                <span className="section-meta tabular">{playlistItems.length} titles</span>
              )}
            </div>

            {selectedPlaylist && playlistItems.length === 0 ? (
              <div className="empty-block">
                <h2>This playlist is empty</h2>
                <p>Open any movie, series, anime, or manga page and add it to this playlist.</p>
              </div>
            ) : playlistItems.length > 0 ? (
              <ol className="hairline-list">
                {playlistItems.map((pi, idx) => (
                  <li key={pi.id} className="hairline-row">
                    <div className="hairline-row-main">
                      <div className="hairline-row-title">
                        <span className="mono caption-copy" style={{ minWidth: 22 }}>
                          {idx + 1}
                        </span>
                        <Link to={`/details/${pi.mediaItemId}`}>{pi.mediaTitle}</Link>
                        <span className="caption-copy">· {formatMediaKind(pi.mediaKind)}</span>
                      </div>
                    </div>
                    <div className="header-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        aria-label={`Move ${pi.mediaTitle} up`}
                        disabled={playlistBusy || idx === 0}
                        onClick={() => void handleMoveItem(idx, -1)}
                      >
                        <ArrowUp size={14} strokeWidth={ICON_STROKE} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        aria-label={`Move ${pi.mediaTitle} down`}
                        disabled={playlistBusy || idx === playlistItems.length - 1}
                        onClick={() => void handleMoveItem(idx, 1)}
                      >
                        <ArrowDown size={14} strokeWidth={ICON_STROKE} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-icon"
                        aria-label={`Remove ${pi.mediaTitle} from playlist`}
                        disabled={playlistBusy}
                        onClick={() => void handleRemovePlaylistItem(pi.id)}
                      >
                        <Trash2 size={14} strokeWidth={ICON_STROKE} />
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
            ) : null}
          </div>
        </div>
      ) : filteredEntries.length === 0 ? (
        <div className="empty-block">
          <div className="empty-block-icon" aria-hidden="true">
            <Bookmark size={18} strokeWidth={ICON_STROKE} />
          </div>
          <h2>Nothing in this list yet</h2>
          <p>
            Open any title from Movies, Series, Anime, or Manga to mark it as Watching, Reading,
            Plan to watch, or Favorite.
          </p>
        </div>
      ) : (
        <div className="media-grid">
          {filteredEntries.map(({ entry, item }) => (
            <div key={item.id} className="library-card-wrap">
              <MediaCard
                item={item}
                savedOverride={true}
                onSavedChange={(_id, nextSaved) => {
                  if (!nextSaved) {
                    setEntries((prev) => prev.filter((e) => e.item.id !== item.id));
                  }
                }}
              />
              <div className="library-card-sub">
                <span>{formatLibraryStatus(entry.status)}</span>
                {entry.isFavorite && (
                  <span
                    style={{ color: 'var(--accent)', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    aria-label="Favorite"
                  >
                    <Heart size={12} strokeWidth={ICON_STROKE} fill="currentColor" aria-hidden="true" />
                    Favorite
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
