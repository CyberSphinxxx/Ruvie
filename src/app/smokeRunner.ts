import { invoke } from "@tauri-apps/api/core";
import { getPlatform } from "../platform";

export interface SmokeConfig {
  active: boolean;
  phase: string;
  fixturesDir?: string;
  mp4Url?: string;
  webmUrl?: string;
  vttUrl?: string;
  hlsUrl?: string;
}

interface SmokeReport {
  phase: string;
  appInfoOk: boolean;
  unauthorizedCmdDenied: boolean;
  mp4Loaded: boolean;
  mp4Duration: number;
  mp4SeekedTime: number;
  webmLoaded: boolean;
  webmDuration: number;
  vttCueCount: number;
  hlsLoaded: boolean;
  hlsDuration: number;
  hlsSeekedTime: number;
  range206Ok: boolean;
  range416Ok: boolean;
  traversalDeniedOk: boolean;
  importAndMangaOk: boolean;
  libraryAndPlaylistOk: boolean;
  exportAllowlistOk: boolean;
  restartPersistedOk: boolean;
  errors: string[];
  playerExtractionOk?: boolean;
  contentResults?: Record<string, unknown>;
}

async function testVideoElement(
  src: string,
  vttUrl?: string,
): Promise<{
  loaded: boolean;
  duration: number;
  seekedTime: number;
  cueCount: number;
}> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.muted = true;
    video.preload = "auto";
    video.crossOrigin = "anonymous";
    video.style.position = "fixed";
    video.style.width = "320px";
    video.style.height = "180px";
    video.style.opacity = "0.01";
    video.style.pointerEvents = "none";

    if (vttUrl) {
      const trackEl = document.createElement("track");
      trackEl.kind = "captions";
      trackEl.label = "English";
      trackEl.srclang = "en";
      trackEl.src = vttUrl;
      trackEl.default = true;
      video.appendChild(trackEl);
    }

    document.body.appendChild(video);

    const cleanup = () => {
      clearTimeout(timer);
      video.pause();
      video.removeAttribute("src");
      video.load();
      video.remove();
    };

    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error(`Timeout loading video: ${src}`));
    }, 15000);

    video.addEventListener(
      "error",
      () => {
        const code = video.error?.code ?? -1;
        cleanup();
        reject(new Error(`Video element error code=${code} for ${src}`));
      },
      { once: true },
    );

    video.addEventListener(
      "loadedmetadata",
      async () => {
        try {
          if (video.textTracks.length > 0) {
            video.textTracks[0].mode = "showing";
          }
          const duration = Number.isFinite(video.duration) ? video.duration : 0;
          await new Promise<void>((resSeek, rejSeek) => {
            video.addEventListener("seeked", () => resSeek(), { once: true });
            video.addEventListener(
              "error",
              () => rejSeek(new Error("Seek failed")),
              {
                once: true,
              },
            );
            video.currentTime = Math.min(3.0, Math.max(0.5, duration / 2));
          });
          await new Promise((r) => setTimeout(r, 350));
          const cueCount = video.textTracks[0]?.cues?.length ?? 0;
          const seekedTime = video.currentTime;
          cleanup();
          resolve({ loaded: true, duration, seekedTime, cueCount });
        } catch (err) {
          cleanup();
          reject(err);
        }
      },
      { once: true },
    );

    video.src = src;
    video.load();
  });
}

async function testHlsPlayback(
  hlsUrl: string,
  play = false,
): Promise<{ loaded: boolean; duration: number; seekedTime: number; playedSeconds?: number }> {
  const { default: Hls } = await import("hls.js");
  return new Promise((resolve, reject) => {
    if (!Hls.isSupported()) {
      reject(new Error("hls.js is not supported in this WebView"));
      return;
    }
    const video = document.createElement("video");
    video.muted = true;
    video.style.position = "fixed";
    video.style.width = "320px";
    video.style.height = "180px";
    video.style.opacity = "0.01";
    video.style.pointerEvents = "none";
    document.body.appendChild(video);

    const hls = new Hls({ enableWorker: false });
    const cleanup = () => {
      clearTimeout(timer);
      video.ontimeupdate = null;
      hls.destroy();
      video.pause();
      video.removeAttribute("src");
      video.load();
      video.remove();
    };
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error("Timeout loading HLS"));
    }, 15000);

    hls.on(Hls.Events.ERROR, (_evt, data) => {
      if (data.fatal) {
        cleanup();
        reject(new Error(`Fatal HLS error: ${data.type} / ${data.details}`));
      }
    });

    video.addEventListener(
      "loadedmetadata",
      async () => {
        try {
          const duration = Number.isFinite(video.duration) ? video.duration : 0;
          if (play) {
            const start = video.currentTime;
            video.ontimeupdate = () => {
              const playedSeconds = video.currentTime - start;
              if (video.paused || video.seeking || playedSeconds < 2) return;
              cleanup();
              resolve({ loaded: true, duration, seekedTime: 0, playedSeconds });
            };
            await video.play();
            return;
          }
          await new Promise<void>((resSeek, rejSeek) => {
            const onSeeked = () => {
              video.removeEventListener("error", onSeekErr);
              resSeek();
            };
            const onSeekErr = () => {
              video.removeEventListener("seeked", onSeeked);
              rejSeek(new Error("HLS seek failed"));
            };
            video.addEventListener("seeked", onSeeked, { once: true });
            video.addEventListener("error", onSeekErr, { once: true });
            video.currentTime = Math.min(3.0, Math.max(0.5, duration / 2));
          });
          const seekedTime = video.currentTime;
          cleanup();
          resolve({ loaded: true, duration, seekedTime });
        } catch (err) {
          cleanup();
          reject(err);
        }
      },
      { once: true },
    );

    hls.loadSource(hlsUrl);
    hls.attachMedia(video);
  });
}

export async function runNativeSmokeChecks(cfg: SmokeConfig): Promise<void> {
  const platform = getPlatform();
  const report: SmokeReport = {
    phase: cfg.phase,
    appInfoOk: false,
    unauthorizedCmdDenied: false,
    mp4Loaded: false,
    mp4Duration: 0,
    mp4SeekedTime: 0,
    webmLoaded: false,
    webmDuration: 0,
    vttCueCount: 0,
    hlsLoaded: false,
    hlsDuration: 0,
    hlsSeekedTime: 0,
    range206Ok: false,
    range416Ok: false,
    traversalDeniedOk: false,
    importAndMangaOk: false,
    libraryAndPlaylistOk: false,
    exportAllowlistOk: false,
    restartPersistedOk: false,
    errors: [],
  };

  if ((cfg.phase === "navigation-timing" || cfg.phase === "startup-timing") && cfg.fixturesDir) {
    report.contentResults = {};
    try {
      const { measureNavigation, measureStartup } = await import("./navigationTiming");
      report.contentResults.startup = await measureStartup();
      if (cfg.phase === "navigation-timing") {
        await measureNavigation(platform, cfg.fixturesDir, report.contentResults, report.errors);
      }
    } catch (err) {
      report.errors.push(String(err).split("http")[0].slice(0, 130));
    }
    await invoke("smoke_submit_report", { report });
    return;
  }

  if (cfg.phase === "providers-anime") {
    const { animeSmokeStreams } = await import("./contentSmoke");
    report.contentResults = {};
    for (const source of ["zoko", "hianime"] as const) {
      try {
        const streams = await animeSmokeStreams(source);
        if (!streams.length) {
          report.errors.push(source + " no streams resolved");
          continue;
        }
        const results: Record<string, unknown> = {};
        report.contentResults[source] = results;
        for (const stream of streams) {
          try {
            const { duration, playedSeconds } = await testHlsPlayback(stream.url, true);
            results[stream.audio] = { duration, playedSeconds, subtitles: stream.subtitles?.length ?? 0 };
          } catch {
            report.errors.push(source + " " + stream.audio + " playback failed");
          }
        }
      } catch {
        report.errors.push(source + " stream check failed");
      }
    }
    await invoke("smoke_submit_report", { report });
    return;
  }
  if (cfg.phase.startsWith("providers-") || /^(recovery|subtitles)-movie-/.test(cfg.phase)) {
    try {
      const { checkProviders, checkMovieRecovery } = await import("./providerSmoke");
      const check = cfg.phase.startsWith("providers-") ? checkProviders : checkMovieRecovery;
      report.contentResults = await check(cfg.phase, report.errors);
    } catch {
      report.errors.push("Unable to run the provider checks");
    }
    await invoke("smoke_submit_report", { report });
    return;
  }

  if (cfg.phase === "video-check" || cfg.phase === "movie-check" || cfg.phase === "series-check") {
    const checks: Record<string, unknown> = {};
    report.contentResults = checks;
    const open = (path: string) => {
      history.pushState({}, "", path);
      window.dispatchEvent(new PopStateEvent("popstate"));
    };
    const titles = cfg.phase === "series-check"
      ? [["Family Guy", "1434"], ["Law & Order", "549"]]
      : cfg.phase === "movie-check"
      ? [["Home Alone", "771"], ["Spider-Man: Brand New Day", "969681"]]
      : [["Frieren", "154587"], ["The Matrix", "603"]];
    for (const [title, externalId] of titles) {
      const kind = cfg.phase === "series-check" ? "series" : title === "Frieren" ? "anime" : "movie";
      try {
        const page = await platform.searchCatalog(title, kind, kind === "anime" ? "anilist" : "tmdb", 1);
        const details = await Promise.all(page.items.slice(0, 8).map(item => platform.getMediaDetails(item.id)));
        const match = details.find(item => item.externalRefs.some(ref =>
          ref.provider === (kind === "anime" ? "anilist" : "tmdb") && ref.externalId === externalId));
        if (!match) throw Error("No matching title");
        const episode = kind === "series" ? await platform.prepareStream(match.item.id, 1, 1) : null;
        open((kind === "anime" ? "/anime/watch/" : "/stream/") + encodeURIComponent(match.item.id) +
          (episode ? "?season=1&episode=1" : ""));
        const deadline = Date.now() + 37000;
        let position = 0;
        while (Date.now() < deadline && position < 2) {
          await new Promise(resolve => setTimeout(resolve, 500));
          const video = document.querySelector<HTMLVideoElement>(".anime-stage video");
          if (kind === "anime" && video) {
            video.muted = true;
            if (video.paused && video.readyState >= 2) await video.play();
            position = video.currentTime;
          }
          if (kind !== "anime") {
            position = (await platform.getWatchProgress(match.item.id, episode?.episodeId ?? null))?.positionSeconds ?? 0;
          }
        }
        const optionsOpen = document.querySelector(".watch-options-trigger")?.getAttribute("aria-expanded") === "true";
        checks[cfg.phase === "video-check" ? kind : title] = {
          position, optionsOpen,
          status: document.querySelector(".watch-status")?.textContent,
          server: document.querySelector(".stream-server-field [role=combobox]")?.textContent,
        };
        if (optionsOpen) throw Error("Player options opened automatically");
        if (position < 2) throw Error("No playback progress");
      } catch (err) { report.errors.push(title + " " + String(err).split("http")[0].slice(0,150)); }
    }
    await invoke("smoke_submit_report", {report});
    return;
  }
  if (cfg.phase === "adblock") {
    try {
      const response = await fetch(`https://doubleclick.net/ruvie-filter-check-${Date.now()}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      const body = await response.text();
      if (response.status !== 204 || body !== "")
        throw new Error("Native ad filter did not return an empty blocked response");
      const frame = document.createElement("iframe");
      frame.srcdoc = "<!doctype html><title>Ad filter fixture</title>";
      frame.hidden = true;
      let nestedStatus = 0;
      try {
        await new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(() => reject(new Error("Ad filter fixture frame timed out")), 5000);
          frame.onload = () => { clearTimeout(timer); resolve(); };
          document.body.appendChild(frame);
        });
        const nestedResponse = await frame.contentWindow!.fetch(`https://tagivi.com/ruvie-filter-check-${Date.now()}`, {
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        });
        nestedStatus = nestedResponse.status;
        if (nestedStatus !== 204 || await nestedResponse.text() !== "")
          throw new Error("Native ad filter did not block the fixture frame request");
      } finally {
        frame.remove();
      }
      const playback = await testVideoElement(cfg.mp4Url!);
      if (!playback.loaded || playback.duration <= 0)
        throw new Error("Local playback failed with ad filtering enabled");
      report.contentResults = { blockedStatus: response.status, nestedBlockedStatus: nestedStatus, ...playback };
    } catch (error) {
      report.errors.push(error instanceof Error ? error.message : JSON.stringify(error));
    }
    await invoke("smoke_submit_report", { report });
    return;
  }

  if (cfg.phase === "content-hls") {
    try {
      const url = await invoke<string>("smoke_download_renditions");
      report.contentResults = await testHlsPlayback(url);
    } catch (error) {
      report.errors.push(
        error instanceof Error ? error.message : JSON.stringify(error),
      );
    }
    await invoke("smoke_submit_report", { report });
    return;
  }

  if (cfg.phase === "discovery") {
    try {
      const settings = await platform.getSettings();
      await platform.updateSettings({
        ...settings,
        anilistEnabled: true,
        incognitoMode: true,
        discordPresenceEnabled: true,
      });
      const feed = await invoke<{
        data: {
          Page: {
            media: {
              id: number;
              ruvieId: string;
              trailer?: { id: string; site: string };
            }[];
          };
        };
      }>("discovery_anime", { mode: "feed", page: 1, ids: [] });
      const relation = await invoke<{
        data: {
          Page: {
            media: {
              id: number;
              ruvieId: string;
              relations: { edges: unknown[] };
            }[];
          };
        };
      }>("discovery_anime", { mode: "relations", ids: [154587], page: 1 });
      const root = relation.data.Page.media[0];
      const details = await platform.getMediaDetails(root.ruvieId);
      const privacy = await invoke<string>("discord_presence", {
        input: {
          title: "Synthetic privacy test",
          kind: "watching",
          state: "Playing",
          cover: null,
          startedAt: null,
        },
      });
      if (
        !feed.data.Page.media.length ||
        !details.externalRefs.some(
          (r) => r.provider === "anilist" && r.externalId === "154587",
        ) ||
        privacy !== "inactive"
      )
        throw new Error("Discovery identity or native privacy guard failed");
      await platform.updateSettings({
        ...settings,
        anilistEnabled: true,
        incognitoMode: false,
        discordPresenceEnabled: false,
      });
      const discordConnection = await invoke<string>("discord_probe");
      let discordActivity = "not_tested";
      if (discordConnection === "connected") {
        await platform.updateSettings({
          ...settings,
          anilistEnabled: true,
          incognitoMode: false,
          discordPresenceEnabled: true,
        });
        try {
          discordActivity = await invoke<string>("discord_presence", {
            input: {
              title: "Ruvie",
              kind: "watching",
              state: "Connection check",
              cover: null,
              startedAt: null,
            },
          });
        } finally {
          await invoke("discord_presence", { input: null });
          await platform.updateSettings({
            ...settings,
            anilistEnabled: true,
            incognitoMode: false,
            discordPresenceEnabled: false,
          });
        }
        if (discordActivity !== "connected")
          throw new Error(
            "Discord did not acknowledge the verification activity",
          );
      }
      report.contentResults = {
        discordActivity,
        discordConnection,
        feedCount: feed.data.Page.media.length,
        trailers: feed.data.Page.media.filter(
          (m) => m.trailer?.site === "youtube",
        ).length,
        relationEdges: root.relations.edges.length,
        exactCatalogIdentity: true,
        discordIncognitoGuard: privacy,
      };
    } catch (error) {
      report.errors.push(
        error instanceof Error ? error.message : JSON.stringify(error),
      );
    }
    await invoke("smoke_submit_report", { report });
    return;
  }
  if (cfg.phase === "batch") {
    try {
      const { runNovelBatchSmoke } = await import("./contentSmoke");
      report.contentResults = await runNovelBatchSmoke();
    } catch (error) {
      report.errors.push(
        error instanceof Error ? error.message : JSON.stringify(error),
      );
    }
    await invoke("smoke_submit_report", { report });
    return;
  }
  if (cfg.phase === "content") {
    const { runContentSmoke } = await import("./contentSmoke");
    report.contentResults = await runContentSmoke(testHlsPlayback);
    await invoke("smoke_submit_report", { report });
    return;
  }

  if (cfg.phase === "extraction") {
    const frame = document.createElement("iframe");
    frame.src = "http://127.0.0.1:8299/extraction.html";
    document.body.appendChild(frame);
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(
          () => reject(new Error("Extraction fixture did not become ready")),
          15000,
        );
        const ready = (event: MessageEvent) => {
          if (
            event.source === frame.contentWindow &&
            event.origin === "http://127.0.0.1:8299" &&
            event.data === "fixture-video-ready"
          ) {
            window.removeEventListener("message", ready);
            clearTimeout(timer);
            resolve();
          }
        };
        window.addEventListener("message", ready);
      });
      report.playerExtractionOk = await invoke<boolean>("smoke_inspect_player");
    } catch (error) {
      report.errors.push(String(error));
    }
    frame.remove();
    await invoke("smoke_submit_report", { report });
    return;
  }

  try {
    await platform.getAppInfo();
    report.appInfoOk = true;
  } catch (e) {
    report.errors.push(`app_info: ${String(e)}`);
  }

  try {
    await invoke("unauthorized_arbitrary_file_read", {
      path: "C:/Windows/win.ini",
    });
    report.errors.push("unauthorized command unexpectedly succeeded");
  } catch {
    report.unauthorizedCmdDenied = true;
  }

  if (cfg.mp4Url) {
    try {
      const r206 = await fetch(cfg.mp4Url, {
        headers: { Range: "bytes=0-1023" },
      });
      report.range206Ok =
        r206.status === 206 && (await r206.arrayBuffer()).byteLength === 1024;
      const r416 = await fetch(cfg.mp4Url, {
        headers: { Range: "bytes=99999999-100000000" },
      });
      report.range416Ok = r416.status === 416;
      const origin = new URL(cfg.mp4Url).origin;
      const rBad = await fetch(`${origin}/local-file?path=C:/Windows/win.ini`);
      report.traversalDeniedOk = rBad.status === 403 || rBad.status === 404;
    } catch (e) {
      report.errors.push(`range_checks: ${String(e)}`);
    }

    try {
      const res = await testVideoElement(cfg.mp4Url, cfg.vttUrl);
      report.mp4Loaded = res.loaded;
      report.mp4Duration = res.duration;
      report.mp4SeekedTime = res.seekedTime;
      report.vttCueCount = res.cueCount;
    } catch (e) {
      report.errors.push(`mp4: ${String(e)}`);
    }
  }

  if (cfg.webmUrl) {
    try {
      const res = await testVideoElement(cfg.webmUrl);
      report.webmLoaded = res.loaded;
      report.webmDuration = res.duration;
    } catch (e) {
      report.errors.push(`webm: ${String(e)}`);
    }
  }

  if (cfg.hlsUrl) {
    try {
      const res = await testHlsPlayback(cfg.hlsUrl);
      report.hlsLoaded = res.loaded;
      report.hlsDuration = res.duration;
      report.hlsSeekedTime = res.seekedTime;
    } catch (e) {
      report.errors.push(`hls: ${String(e)}`);
    }
  }

  // Full native app journey: Phase 1 ("seed") writes real media/manga/progress/playlist;
  // Phase 2 ("verify_restart") confirms persistence after full process restart!
  if (cfg.phase === "seed" && cfg.fixturesDir) {
    const fixturesBase = cfg.fixturesDir
      .replace(/\\/g, "/")
      .replace(/\/+$/, "");
    try {
      const vid = await platform.importLocalVideo({
        filePath: `${fixturesBase}/video/sample-bars.mp4`,
        title: "Smoke Test Movie",
        kind: "movie",
        genres: ["Sci-Fi", "Drama"],
        subtitlePath: `${fixturesBase}/video/sample-bars.vtt`,
      });
      const desc = await platform.getPlaybackDescriptor(vid.source.id);
      await platform.saveWatchProgress({
        mediaItemId: vid.mediaItem.id,
        positionSeconds: 3.25,
        durationSeconds: 6.0,
      });

      const manga = await platform.importLocalManga({
        path: `${fixturesBase}/manga/sample-chapter.cbz`,
        title: "Smoke Test Manga",
        chapterLabel: "Ch. 1",
      });
      const chView = await platform.openMangaChapter(manga.source.id);
      const pageFetch = await fetch(chView.pages[0].imageUrl);
      await platform.saveReadProgress({
        mediaItemId: manga.mediaItem.id,
        chapterId: chView.chapterId,
        pageIndex: 4,
        totalPages: chView.pages.length,
      });

      report.importAndMangaOk =
        desc.isOffline &&
        desc.subtitles.length === 1 &&
        chView.pages.length === 10 &&
        pageFetch.status === 200;

      await platform.upsertLibraryEntry({
        mediaItemId: vid.mediaItem.id,
        status: "watching",
        isFavorite: true,
      });
      const pl = await platform.createPlaylist("Native Smoke Playlist", null);
      const pi1 = await platform.addPlaylistItem(pl.id, vid.mediaItem.id);
      const pi2 = await platform.addPlaylistItem(pl.id, manga.mediaItem.id);
      const reordered = await platform.reorderPlaylist(pl.id, [pi2.id, pi1.id]);
      report.libraryAndPlaylistOk =
        reordered.length === 2 &&
        reordered[0].mediaItemId === manga.mediaItem.id;

      const exported = await platform.exportLibraryJson();
      report.exportAllowlistOk =
        exported.includes("Smoke Test Movie") &&
        !exported.includes("sample-bars.mp4") &&
        !exported.includes("sample-chapter.cbz");

      const currentSettings = await platform.getSettings();
      await platform.updateSettings({ ...currentSettings, theme: "sepia" });
    } catch (e) {
      report.errors.push(`seed_journey: ${String(e)}`);
    }
  } else if (cfg.phase === "verify_restart") {
    try {
      const cw = await platform.listContinueWatching(10);
      const cr = await platform.listContinueReading(10);
      const favs = await platform.listLibraryEntries({ favoritesOnly: true });
      const pls = await platform.listPlaylists();
      const plItems =
        pls.length > 0 ? await platform.getPlaylistItems(pls[0].id) : [];
      const persistedSettings = await platform.getSettings();

      const watchOk = cw.some(
        (c) =>
          c.mediaTitle === "Smoke Test Movie" &&
          Math.abs(c.progress.positionSeconds - 3.25) < 0.05,
      );
      const readOk = cr.some(
        (r) =>
          r.mediaTitle === "Smoke Test Manga" && r.progress.pageIndex === 4,
      );
      const favOk = favs.some(
        (f) => f.item.title === "Smoke Test Movie" && f.entry.isFavorite,
      );
      const plOk =
        pls.some((p) => p.name === "Native Smoke Playlist") &&
        plItems.length === 2 &&
        plItems[0].mediaTitle === "Smoke Test Manga";
      const themeOk = persistedSettings.theme === "sepia";

      report.restartPersistedOk = watchOk && readOk && favOk && plOk && themeOk;
      if (!report.restartPersistedOk) {
        report.errors.push(
          `restart_mismatch: watchOk=${watchOk} readOk=${readOk} favOk=${favOk} plOk=${plOk} themeOk=${themeOk}`,
        );
      }
    } catch (e) {
      report.errors.push(`verify_restart: ${String(e)}`);
    }
  }

  await invoke("smoke_submit_report", { report });
}
