import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Edit3,
  Heart,
  ListPlus,
  Trash2,
  Search,
  LayoutGrid,
  List,
  X,
} from "lucide-react";
import { ICON_STROKE } from "../../components/Icons";
import { MediaCard } from "../../components/MediaCard";
import { Select } from "../../components/Select";
import { Rui } from "../../components/Rui";
import { Artwork } from "../../components/Artwork";
import { LIBRARY_CHANGE, type LibraryChange } from "../../lib/libraryEvents";
import {
  formatLibraryStatus,
  formatMediaKind,
  humanizeError,
} from "../../lib/humanize";
import {
  type LibraryEntryWithMedia,
  type LibraryStatus,
  type MediaKind,
  type Playlist,
  type PlaylistItem,
  getPlatform,
} from "../../platform";

type LibraryTab = "all" | LibraryStatus | "favorites" | "playlists";

const TABS: Array<{ id: LibraryTab; label: string }> = [
  { id: "all", label: "All" },
  { id: "watching", label: "Watching" },
  { id: "reading", label: "Reading" },
  { id: "planned", label: "Plan to watch" },
  { id: "completed", label: "Completed" },
  { id: "on_hold", label: "On hold" },
  { id: "dropped", label: "Dropped" },
  { id: "favorites", label: "Favorites" },
  { id: "playlists", label: "Playlists" },
];

export const LibraryPage: React.FC = () => {
  const platform = getPlatform();
  const [activeTab, setActiveTab] = useState<LibraryTab>("all");
  const [entries, setEntries] = useState<LibraryEntryWithMedia[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(
    null,
  );
  const [playlistItems, setPlaylistItems] = useState<PlaylistItem[]>([]);

  const [newPlaylistName, setNewPlaylistName] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [playlistBusy, setPlaylistBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const playlistLoadVersionRef = useRef(0);
  const playlistMutatingRef = useRef(false);
  const selectedPlaylistIdRef = useRef<string | null>(selectedPlaylistId);
  selectedPlaylistIdRef.current = selectedPlaylistId;
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [format, setFormat] = useState<MediaKind | "all">("all");
  const [sort, setSort] = useState("recent");
  const [display, setDisplay] = useState<"grid" | "list">("grid");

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
      } finally {
        setLoading(false);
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
    const refresh = (event: Event) => {
      const change = (event as CustomEvent<LibraryChange>).detail;
      if (!change.entry) {
        setEntries((previous) =>
          previous.filter((value) => value.item.id !== change.mediaItemId),
        );
      } else void loadLibrary();
    };
    window.addEventListener(LIBRARY_CHANGE, refresh);
    return () => window.removeEventListener(LIBRARY_CHANGE, refresh);
  }, [loadLibrary]);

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
      setNewPlaylistName("");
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

  const filteredEntries = entries
    .filter(({ entry, item }) => {
      if (format !== "all" && item.kind !== format) return false;
      if (
        query.trim() &&
        !`${item.title} ${item.genres.join(" ")}`
          .toLocaleLowerCase()
          .includes(query.trim().toLocaleLowerCase())
      )
        return false;
      if (activeTab === "all") return true;
      if (activeTab === "favorites") return entry.isFavorite;
      if (activeTab === "playlists") return false;
      return entry.status === activeTab;
    })
    .sort((a, b) =>
      sort === "title"
        ? a.item.title.localeCompare(b.item.title)
        : sort === "year"
          ? (b.item.releaseYear ?? 0) - (a.item.releaseYear ?? 0)
          : b.entry.addedAt.localeCompare(a.entry.addedAt),
    );

  const selectedPlaylist =
    playlists.find((p) => p.id === selectedPlaylistId) ?? null;

  return (
    <section className="collection-page">
      <div className="page-header collection-header">
        <div>
          <p className="eyebrow">PERSONAL, BY DESIGN</p>
          <h1 className="page-title">Library</h1>
          <p className="page-subtitle">
            All the stories you’ve kept close. Ready for whenever.
          </p>
        </div>
        {entries.length > 0 && (
          <div className="collection-covers" aria-hidden="true">
            {entries.slice(0, 3).map(({ item }) => (
              <Artwork key={item.id} src={item.posterUrl} title={item.title} />
            ))}
          </div>
        )}
      </div>
      {entries.length > 0 && (
        <div
          className="collection-insights"
          aria-label="Your collection at a glance"
        >
          <span>
            <strong>{entries.length}</strong> saved{" "}
            {entries.length === 1 ? "story" : "stories"}
          </span>
          <span>
            <strong>
              {
                entries.filter(
                  ({ entry }) =>
                    entry.status === "watching" || entry.status === "reading",
                ).length
              }
            </strong>{" "}
            in progress
          </span>
          <span>
            <strong>
              {
                entries.filter(({ entry }) => entry.status === "completed")
                  .length
              }
            </strong>{" "}
            completed
          </span>
        </div>
      )}

      {error && (
        <div className="notice-bar tone-danger" role="alert">
          <AlertTriangle
            size={16}
            strokeWidth={ICON_STROKE}
            aria-hidden="true"
          />
          <div className="notice-bar-body">{error}</div>
        </div>
      )}

      <div className="tab-bar" role="tablist" aria-label="Library sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`library-tab-${t.id}`}
            aria-controls="library-results"
            tabIndex={activeTab === t.id ? 0 : -1}
            aria-selected={activeTab === t.id}
            className={`tab-btn${activeTab === t.id ? " active" : ""}`}
            onClick={() => setActiveTab(t.id)}
            onKeyDown={(event) => {
              const index = TABS.findIndex((tab) => tab.id === t.id);
              const next =
                event.key === "ArrowRight"
                  ? (index + 1) % TABS.length
                  : event.key === "ArrowLeft"
                    ? (index - 1 + TABS.length) % TABS.length
                    : event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? TABS.length - 1
                        : -1;
              if (next < 0) return;
              event.preventDefault();
              setActiveTab(TABS[next].id);
              document.getElementById(`library-tab-${TABS[next].id}`)?.focus();
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div
        id="library-results"
        role="tabpanel"
        aria-labelledby={`library-tab-${activeTab}`}
      >
        {activeTab !== "playlists" && entries.length > 0 && (
          <div className="collection-tools">
            <label className="collection-search">
              <Search size={17} aria-hidden="true" />
              <input
                type="search"
                aria-label="Search your library"
                placeholder="Find a saved story…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <Select
              ariaLabel="Library format"
              value={format}
              options={[
                { value: "all", label: "All formats" },
                { value: "movie", label: "Movies" },
                { value: "series", label: "Series" },
                { value: "anime", label: "Anime" },
                { value: "manga", label: "Manga" },
              ]}
              onChange={(value) => setFormat(value as MediaKind | "all")}
            />
            <Select
              ariaLabel="Sort library"
              value={sort}
              options={[
                { value: "recent", label: "Recently saved" },
                { value: "title", label: "Title A–Z" },
                { value: "year", label: "Release year" },
              ]}
              onChange={setSort}
            />
            <div
              className="collection-display"
              role="group"
              aria-label="Library display"
            >
              <button
                type="button"
                aria-label="Poster grid"
                aria-pressed={display === "grid"}
                onClick={() => setDisplay("grid")}
              >
                <LayoutGrid size={17} />
              </button>
              <button
                type="button"
                aria-label="Compact list"
                aria-pressed={display === "list"}
                onClick={() => setDisplay("list")}
              >
                <List size={19} />
              </button>
            </div>
            <p className="collection-result-count" role="status">
              {filteredEntries.length}{" "}
              {filteredEntries.length === 1 ? "title" : "titles"}
              {query || format !== "all" ? " found" : ""}
            </p>
            {(query || format !== "all") && (
              <button
                type="button"
                className="text-link"
                onClick={() => {
                  setQuery("");
                  setFormat("all");
                }}
              >
                <X size={14} />
                Clear filters
              </button>
            )}
          </div>
        )}
        {activeTab === "playlists" ? (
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
                  <ListPlus
                    size={15}
                    strokeWidth={ICON_STROKE}
                    aria-hidden="true"
                  />
                  Create
                </button>
              </form>

              {playlists.length === 0 ? (
                <p className="muted-copy">
                  No playlists yet. Create one above, then add any movie, show,
                  or manga from its title page. Removing a playlist never
                  deletes your media files.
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
                            <strong style={{ fontWeight: 500 }}>
                              {pl.name}
                            </strong>
                            <span className="caption-copy tabular">
                              {pl.itemCount}{" "}
                              {pl.itemCount === 1 ? "item" : "items"}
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
                  {selectedPlaylist
                    ? selectedPlaylist.name
                    : "Select a playlist"}
                </h2>
                {selectedPlaylist && (
                  <span className="section-meta tabular">
                    {playlistItems.length} titles
                  </span>
                )}
              </div>

              {selectedPlaylist && playlistItems.length === 0 ? (
                <div className="empty-block">
                  <h2>This playlist is empty</h2>
                  <p>
                    Open any movie, series, anime, or manga page and add it to
                    this playlist.
                  </p>
                </div>
              ) : playlistItems.length > 0 ? (
                <ol className="hairline-list">
                  {playlistItems.map((pi, idx) => (
                    <li key={pi.id} className="hairline-row">
                      <div className="hairline-row-main">
                        <div className="hairline-row-title">
                          <span
                            className="mono caption-copy"
                            style={{ minWidth: 22 }}
                          >
                            {idx + 1}
                          </span>
                          <Link to={`/details/${pi.mediaItemId}`}>
                            {pi.mediaTitle}
                          </Link>
                          <span className="caption-copy">
                            · {formatMediaKind(pi.mediaKind)}
                          </span>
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
        ) : loading ? (
          <p className="muted-copy" aria-busy="true">
            Opening your collection…
          </p>
        ) : filteredEntries.length === 0 ? (
          <div className="empty-block">
            <Rui pose="resting" className="empty-rui" />
            <h2>
              {query || format !== "all"
                ? "No stories match those filters"
                : "Your next favorite belongs here."}
            </h2>
            <p>
              {query || format !== "all"
                ? "Try a different title or format, or clear the filters to see your saved stories."
                : "Save a film, follow a series, or keep a manga close. Rui will save you a seat."}
            </p>
            <Link to="/movies?catalog=tmdb" className="btn btn-primary">
              Discover a story
            </Link>
          </div>
        ) : (
          <div
            className={`media-grid collection-grid${display === "list" ? " library-list-mode" : ""}`}
          >
            {filteredEntries.map(({ entry, item }) => (
              <div key={item.id} className="library-card-wrap">
                <MediaCard
                  item={item}
                  savedOverride={true}
                  onSavedChange={(_id, saved) => {
                    if (!saved)
                      setEntries((previous) =>
                        previous.filter((value) => value.item.id !== item.id),
                      );
                  }}
                />
                <div className="library-card-sub">
                  <span>{formatLibraryStatus(entry.status)}</span>
                  {entry.isFavorite && (
                    <span
                      style={{
                        color: "var(--accent)",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                      }}
                      aria-label="Favorite"
                    >
                      <Heart
                        size={12}
                        strokeWidth={ICON_STROKE}
                        fill="currentColor"
                        aria-hidden="true"
                      />
                      Favorite
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
