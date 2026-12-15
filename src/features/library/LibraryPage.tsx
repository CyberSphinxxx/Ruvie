import { usePageState } from "../../lib/usePageState";
import { downloadedMangaIds } from "../content/online";
import { DisplayPicker, type DisplayMode } from "../../components/DisplayPicker";
import { resources } from "../../lib/resources";
import { useDetailOrigin } from "../../lib/useDetailOrigin";
import { libraryTitles, useLibraryProgress, type LibraryTitle } from "./useLibraryWatching";
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Edit3,
  Heart,
  ListPlus,
  Play,
  BookOpen,
  Trash2,
  Search,
  Bell,
  FolderDown,
  X,
} from "lucide-react";
import { ICON_STROKE } from "../../components/Icons";
import { Dialog } from "../../components/Dialog";
import { usePageToast } from "../../components/RuiToast";
import { MediaCard } from "../../components/MediaCard";
import { Select } from "../../components/Select";
import { Rui } from "../../components/Rui";
import { announceLibraryChange, LIBRARY_CHANGE, useLibraryRestoreVersion, type LibraryChange } from "../../lib/libraryEvents";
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

function removeFrom({ activity, entry }: LibraryTitle) {
  if (activity?.kind === "manga" || entry?.status === "reading") return "Reading";
  return activity || entry?.status === "watching" ? "Watching" : "Library";
}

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

export function LibraryPage({ downloadedOnly = false, onClearDownloadFilter }: {
  downloadedOnly?: boolean;
  onClearDownloadFilter?: () => void;
}) {
  const platform = getPlatform();
  const restoreVersion = useLibraryRestoreVersion();
  const { progress, hideProgress, failed: progressFailed, retry: retryProgress } = useLibraryProgress(platform, restoreVersion);
  const [target, setTarget] = useState<{ id: string; from: "Watching" | "Reading" | "Library" } | null>(null);
  const [removing, setRemoving] = useState(false);
  const [notice, showNotice] = usePageToast();
  const origin = useDetailOrigin();
  const [activeTab, setActiveTab] = usePageState<LibraryTab>(platform, "library-tab", "all");
  const [entries, setEntries] = useState<LibraryEntryWithMedia[]>(() => resources(platform).snapshot<LibraryEntryWithMedia[]>("library") ?? []);
  const [playlists, setPlaylists] = useState<Playlist[]>(() => resources(platform).snapshot<Playlist[]>("playlists") ?? []);
  const [selectedPlaylistId, setSelectedPlaylistId] = usePageState<string | null>(
    platform, "library-playlist", null,
  );
  const [playlistItems, setPlaylistItems] = useState<PlaylistItem[]>([]);
  const [offlineManga, setOfflineManga] = useState({ ids: new Set<string>(), chapters: new Set<string>() });

  const [newPlaylistName, setNewPlaylistName] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [playlistBusy, setPlaylistBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const playlistLoadVersionRef = useRef(0);
  const playlistMutatingRef = useRef(false);
  const selectedPlaylistIdRef = useRef<string | null>(selectedPlaylistId);
  selectedPlaylistIdRef.current = selectedPlaylistId;
  const [loading, setLoading] = useState(!resources(platform).snapshot("library"));
  const [query, setQuery] = usePageState(platform, "library-query", "");
  const [format, setFormat] = usePageState<MediaKind | "all">(platform, "library-format", "all");
  const [sort, setSort] = usePageState(platform, "library-sort", "recent");
  const [display, setDisplay] = usePageState<DisplayMode>(platform, "library-display", "grid");

  const libraryVersion = useRef(0);
  const loadLibrary = useCallback(
    async (preferredPlaylistId?: string) => {
      const version = ++libraryVersion.current;
      setError(null);
      try {
        const [allEntries, pls] = await Promise.all([
          resources(platform).load("library", () => platform.listLibraryEntries()),
          resources(platform).load("playlists", () => platform.listPlaylists()),
        ]);
        if (version !== libraryVersion.current) return;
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
        if (version === libraryVersion.current) setError(humanizeError(err).message);
      } finally {
        if (version === libraryVersion.current) setLoading(false);
      }
    },
    [platform, setSelectedPlaylistId],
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
    const requests = libraryVersion;
    void loadLibrary();
    const refresh = (event: Event) => {
      const change = (event as CustomEvent<LibraryChange>).detail;
      const { entry, mediaItemId } = change;
      if (!entry) {
        libraryVersion.current++;
        setLoading(false);
        setEntries(previous => previous.filter(value => value.item.id !== mediaItemId));
      } else void loadLibrary();
    };
    window.addEventListener(LIBRARY_CHANGE, refresh);
    return () => { requests.current++; window.removeEventListener(LIBRARY_CHANGE, refresh); };
  }, [loadLibrary, restoreVersion]);

  useEffect(() => {
    setPlaylistItems([]);
    void loadSelectedPlaylist();
  }, [loadSelectedPlaylist, restoreVersion]);

  useEffect(() => {
    if (!downloadedOnly) return;
    let version = 0;
    const loadChapters = async () => {
      const request = ++version;
      try {
        const ids = await downloadedMangaIds();
        if (request === version) setOfflineManga(ids);
      } catch {
        if (request === version) setError("Couldn’t check downloaded manga chapters.");
      }
    };
    void loadChapters();
    window.addEventListener("ruvie:offline-changed", loadChapters);
    return () => {
      version++;
      window.removeEventListener("ruvie:offline-changed", loadChapters);
    };
  }, [downloadedOnly]);

  useEffect(() => {
    const refresh = () => {
      void loadLibrary();
      void loadSelectedPlaylist();
    };
    window.addEventListener("ruvie:download-completed", refresh);
    return () => window.removeEventListener("ruvie:download-completed", refresh);
  }, [loadLibrary, loadSelectedPlaylist]);

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newPlaylistName.trim();
    if (!name) return;
    setError(null);
    try {
      const created = await platform.createPlaylist(name, null);
      setNewPlaylistName("");
      resources(platform).invalidate("playlists");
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
      resources(platform).invalidate("playlists");
      await loadLibrary();
    } catch (err) {
      setError(humanizeError(err).message);
    }
  };

  const handleDeletePlaylist = async (playlistId: string) => {
    setError(null);
    try {
      await platform.deletePlaylist(playlistId);
      resources(platform).invalidate("playlists");
      await loadLibrary();
    } catch (err) {
      setError(humanizeError(err).message);
    }
  };

  const visiblePlaylist = downloadedOnly
    ? playlistItems.filter(item => item.hasOfflineCopy || offlineManga.ids.has(item.mediaItemId))
    : playlistItems;
  const handleMoveItem = async (index: number, delta: -1 | 1) => {
    if (!selectedPlaylistId || playlistMutatingRef.current) return;
    // Swap the visible neighbors in the full order so hidden titles stay put.
    const source = playlistItems.indexOf(visiblePlaylist[index]);
    const target = playlistItems.indexOf(visiblePlaylist[index + delta]);
    if (source < 0 || target < 0) return;
    const playlistId = selectedPlaylistId;
    playlistMutatingRef.current = true;
    setPlaylistBusy(true);
    const moveVersion = ++playlistLoadVersionRef.current;
    const copy = [...playlistItems];
    [copy[source], copy[target]] = [copy[target], copy[source]];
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
      resources(platform).invalidate("playlists");
      await loadLibrary();
    } catch (err) {
      setError(humanizeError(err).message);
    } finally {
      playlistMutatingRef.current = false;
      setPlaylistBusy(false);
    }
  };

  const titles = React.useMemo(() => libraryTitles(platform, entries, progress ?? [], downloadedOnly ? offlineManga.chapters : undefined),
    [platform, entries, progress, downloadedOnly, offlineManga]);
  const visibleEntries = downloadedOnly
    ? titles.filter(({ item, activity }) => activity?.offline || item.hasOfflineCopy || offlineManga.ids.has(item.id))
    : titles;
  const savedCount = visibleEntries.filter(({ entry }) => entry).length;
  // Never switch a pending confirmation from hiding progress to deleting a saved entry.
  const removal = target && titles.find(title => title.item.id === target.id && removeFrom(title) === target.from);
  const removalActivity = progress?.find(activity => activity.id === target?.id);
  const removeTitle = async ({ item, entry }: LibraryTitle) => {
    if (removing) return;
    setRemoving(true);
    try {
      if (target?.from === "Library") {
        await platform.removeLibraryEntry(item.id);
        announceLibraryChange(item.id, null);
        showNotice("I removed it from your Library.", "remove");
        return;
      }
      if (entry && (entry.status === "watching" || entry.status === "reading")) {
        const { mediaItemId, isFavorite, notes, userRating } = entry;
        const updated = await platform.upsertLibraryEntry({ mediaItemId, isFavorite, notes, userRating, status: "unlisted" });
        setEntries(previous => previous.map(value => value.item.id === mediaItemId ? { ...value, entry: updated } : value));
        announceLibraryChange(item.id, updated);
      }
      if (removalActivity) hideProgress(removalActivity);
      showNotice(removalActivity ? `I removed it from ${target?.from}. Your place is saved.` : `I cleared its ${target?.from} status.`, "hidden");
    } catch (err) {
      showNotice(humanizeError(err).message, "error");
    } finally {
      setRemoving(false);
      setTarget(null);
    }
  };
  const search = query.trim().toLocaleLowerCase();
  const filteredEntries = visibleEntries
    .filter(({ entry, item, activity }) => {
      if (format !== "all" && item.kind !== format) return false;
      if (
        search && ![item.title, "originalTitle" in item && item.originalTitle, activity?.unit, ...item.genres]
          .filter(Boolean).join(" ").toLocaleLowerCase().includes(search)
      )
        return false;
      if (activeTab === "all") return true;
      if (activity && activeTab === (activity.kind === "manga" ? "reading" : "watching")) return true;
      if (activeTab === "favorites") return entry?.isFavorite;
      if (activeTab === "playlists") return false;
      return entry?.status === activeTab;
    })
    .sort((a, b) =>
      sort === "title"
        ? a.item.title.localeCompare(b.item.title)
        : sort === "year"
          ? (b.item.releaseYear ?? 0) - (a.item.releaseYear ?? 0)
          : lastActivity(b) - lastActivity(a),
    );

  const selectedPlaylist =
    playlists.find((p) => p.id === selectedPlaylistId) ?? null;

  return (
    <section className="collection-page">
      {notice}
      {target && removal && <Dialog className="collection-confirm" label={`Remove from ${target.from}`} onDismiss={() => { if (!removing) setTarget(null); }}>
        <h2>Remove from {target.from}?</h2>
        {target.from === "Library" ? <p>
          <strong>{removal.item.title}</strong> will leave your Library{removal.entry?.isFavorite && " and Favorites"}.
          {(removal.entry?.notes || removal.entry?.userRating != null) && " This also clears any notes and rating."}
          {" "}Your history and downloads will stay on this device.
        </p> : <p>
          <strong>{removal.item.title}</strong>
          {removal.entry?.status === target.from.toLowerCase() ? ` will stay saved without a ${target.from} status.` :
            removal.entry ? " will stay in your saved list." : " will leave your Library."}
          {removalActivity && " Your progress and history will stay on this device."}
        </p>}
        <div className="modal-actions">
          <button type="button" className="btn" disabled={removing} onClick={() => setTarget(null)}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={removing}
            onClick={() => void removeTitle(removal)}>Remove from {target.from}</button>
        </div>
      </Dialog>}
      <div className="page-header collection-header">
        <div>
          <h1 className="page-title">Library</h1>
          <p className="page-subtitle">
            Saved titles, playlists, and your progress.
          </p>
        </div>
        <div className="header-actions">
          {downloadedOnly && <button className="btn btn-sm" type="button" onClick={onClearDownloadFilter}
            aria-label="Clear Downloaded only filter">
            <FolderDown size={16} color="var(--accent)" />Downloaded only<X size={14} />
          </button>}
          <Link to="/following" className="btn btn-sm"><Bell size={16} aria-hidden="true" />Title updates</Link>
        </div>
      </div>
      {visibleEntries.length > 0 && (
        <div
          className="collection-insights"
          aria-label="Your collection at a glance"
        >
          <span>
            <strong>{savedCount}</strong> saved{" "}
            {savedCount === 1 ? "story" : "stories"}
          </span>
          <span>
            <strong>
              {
                visibleEntries.filter(
                  ({ entry, activity }) =>
                    activity || entry?.status === "watching" || entry?.status === "reading",
                ).length
              }
            </strong>{" "}
            in progress
          </span>
          <span>
            <strong>
              {
                visibleEntries.filter(({ entry }) => entry?.status === "completed")
                  .length
              }
            </strong>{" "}
            completed
          </span>
        </div>
      )}

      {progressFailed && activeTab !== "playlists" && (
        <div className="notice-bar" role="alert">
          <div className="notice-bar-body">Some watch or reading progress couldn’t be loaded.</div>
          <button type="button" className="btn btn-sm" onClick={retryProgress}>Retry</button>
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
        {activeTab !== "playlists" && (titles.length > 0 || query !== "" || format !== "all") && (
          <div className="collection-tools">
            <label className="collection-search">
              <Search size={17} aria-hidden="true" />
              <input
                type="search"
                aria-label="Search your library"
                placeholder="Title, episode, chapter or genre…"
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
                { value: "recent", label: "Recent activity" },
                { value: "title", label: "Title A–Z" },
                { value: "year", label: "Release year" },
              ]}
              onChange={setSort}
            />
            <DisplayPicker label="Library display" value={display} onChange={setDisplay} />
            <p className="collection-result-count" role="status">
              {filteredEntries.length}{" "}
              {filteredEntries.length === 1 ? "title" : "titles"}
              {query || format !== "all" || downloadedOnly ? " found" : ""}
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

            {playlists.length > 0 && <div>
              <div className="section-header" style={{ marginBottom: 12 }}>
                <h2 className="section-title">
                  {selectedPlaylist
                    ? selectedPlaylist.name
                    : "Select a playlist"}
                </h2>
                {selectedPlaylist && (
                  <span className="section-meta tabular">
                    {visiblePlaylist.length} titles
                  </span>
                )}
              </div>

              {selectedPlaylist && downloadedOnly && visiblePlaylist.length === 0 ? (
                <p className="muted-copy">No downloaded titles in this playlist.</p>
              ) : selectedPlaylist && playlistItems.length === 0 ? (
                <div className="empty-block">
                  <h2>This playlist is empty</h2>
                  <p>
                    Open any movie, series, anime, or manga page and add it to
                    this playlist.
                  </p>
                </div>
              ) : visiblePlaylist.length > 0 ? (
                <ol className="hairline-list">
                  {visiblePlaylist.map((pi, idx) => (
                    <li key={pi.id} className="hairline-row" data-media-id={pi.mediaItemId}>
                      <div className="hairline-row-main">
                        <div className="hairline-row-title">
                          <span
                            className="mono caption-copy"
                            style={{ minWidth: 22 }}
                          >
                            {idx + 1}
                          </span>
                          <Link to={`/details/${pi.mediaItemId}`} state={{ ...origin, returnFocus: pi.mediaItemId, mediaKind: pi.mediaKind }}>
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
                          disabled={playlistBusy || idx === visiblePlaylist.length - 1}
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
            </div>}
          </div>
        ) : loading || (!progress && !progressFailed && !filteredEntries.length) ? (
          <p className="muted-copy" aria-busy="true">
            Opening your collection…
          </p>
        ) : downloadedOnly && filteredEntries.length === 0 && !search && format === "all" ? (
          <div className="empty-block">
            <FolderDown size={24} aria-hidden="true" />
            <h2>No downloaded titles here</h2>
            <p>Only titles with a local copy or a saved chapter are showing.</p>
            <button type="button" className="btn btn-sm" onClick={onClearDownloadFilter}>Turn off Downloaded only</button>
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="empty-block">
            <Rui pose="resting" className="empty-rui" />
            <h2>
              {query || format !== "all"
                ? "No stories match those filters"
                : activeTab === "watching" ? "Nothing in Watching"
                : activeTab === "reading" ? "Nothing in Reading" : "Your next favorite belongs here."}
            </h2>
            <p>
              {query || format !== "all"
                ? "Try a different title or format, or clear the filters to see your saved stories."
                : activeTab === "watching" ? "Start a movie or episode to see it here. You can pick up previous titles in History."
                : activeTab === "reading" ? "Open a manga chapter to see the series here and pick up where you left off."
                : "Save a film, follow a series, or keep a manga close. Rui will save you a seat."}
            </p>
            {(activeTab === "watching" || activeTab === "reading") && <Link to="/history" className="btn">View history</Link>}
            <Link to={activeTab === "reading" ? "/manga" : "/movies?catalog=tmdb"} className="btn btn-primary">
              Discover a story
            </Link>
          </div>
        ) : (
          <div
            className="media-grid collection-grid" data-display={display}
          >
            {filteredEntries.map(title => {
              const { entry, item, activity } = title;
              const from = removeFrom(title);
              return <div key={item.id} className="library-card-wrap">
                <MediaCard
                  item={item}
                  activity={activity}
                  savedOverride={Boolean(entry)}
                  showWatchlistButton={from !== "Library"}
                  cornerAction={
                    <button type="button" className="library-remove"
                      aria-label={`Remove ${item.title} from ${from}`}
                      aria-haspopup="dialog"
                      disabled={!progress && !progressFailed}
                      data-tooltip={`Remove from ${from}`}
                      onClick={() => setTarget({ id: item.id, from })}>
                      <X size={17} aria-hidden="true" />
                    </button>
                  }
                />
                <div className="library-card-sub">
                  {activity && activity.resumePath !== activity.detailsPath ? (
                    <Link className="library-resume" to={activity.resumePath}
                      state={{ ...origin, mediaItemId: item.id, returnFocus: item.id }}
                      aria-label={`Resume ${item.title}`}>
                      {activity.kind === "manga" ? <BookOpen size={14} aria-hidden="true" /> : <Play size={12} fill="currentColor" aria-hidden="true" />}
                      {activity.progressLabel}
                    </Link>
                  ) : <span>{activity?.progressLabel ?? (entry && formatLibraryStatus(entry.status))}</span>}
                  {entry?.isFavorite && (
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
                      {!activity && entry.status !== "watching" && "Favorite"}
                    </span>
                  )}
                </div>
              </div>;
            })}
          </div>
        )}
      </div>
    </section>
  );
}

function lastActivity({ entry, activity }: LibraryTitle) {
  return Math.max(Date.parse(entry?.updatedAt || entry?.addedAt || "") || 0,
    Date.parse(activity?.updatedAt ?? "") || 0);
}
