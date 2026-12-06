import {usePresence} from '../discovery/presence';
import {
  openOnlineManga,
  saveOnlineReadProgress,
  onlineMangaBookmarks,
  toggleOnlineMangaBookmark,
  deleteOnlineMangaBookmark,
} from "../content/online";
import { useActivity } from "../statistics/activity";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Columns,
  Copy,
  Download,
  Eye,
  EyeOff,
  Image as ImageIcon,
  List,
  Maximize,
  Minimize,
  Play,
  RotateCcw,
  Rows,
  SlidersHorizontal,
  Square,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { ICON_STROKE } from "../../components/Icons";
import { humanizeError, sanitizeFilename } from "../../lib/humanize";
import {
  type AppSettings,
  type MangaBookmark,
  type MangaChapterView,
  type ReaderSeriesPrefs,
  getPlatform,
} from "../../platform";
import { ReaderChapterDrawer } from "./ReaderChapterDrawer";
import { ReaderSettingsDrawer } from "./ReaderSettingsDrawer";
import {
  buildSeriesCoverDataUrl,
  exportPageAsPngBytes,
  inspectPageImage,
  processPageImage,
} from "./imageProcessing";
import {
  type EffectiveReaderConfig,
  type PageSpread,
  buildReaderFilterCss,
  buildToPersistedMode,
  computeSpreads,
  isWebtoonMode,
  resolveEffectiveReaderConfig,
  resolveReaderCanvasBackground,
} from "./readerTypes";

interface ReaderPageProps {
  settings: AppSettings;
}

export const ReaderPage: React.FC<ReaderPageProps> = ({ settings }) => {
  const { sourceId } = useParams<{ sourceId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const platform = getPlatform();

  const rootRef = useRef<HTMLElement>(null);
  const verticalStackRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const createdUrlsRef = useRef<string[]>([]);
  const inspectedPagesRef = useRef<Set<number>>(new Set());
  const processedCacheRef = useRef<
    Map<number, { urls: string[]; created: string[] }>
  >(new Map());
  const lastProcessSignatureRef = useRef<string>("");
  const pendingInitialScrollRef = useRef<number | null>(null);
  const ignoreObserverUntilRef = useRef<number>(0);
  const lastPersistedPageRef = useRef<number>(-1);
  const initialScrollSettledRef = useRef<boolean>(true);
  const clickTurnTimerRef = useRef<number | null>(null);
  const prevWebtoonRef = useRef<boolean>(false);
  const requestedInitialPageRef = useRef<number | undefined>(undefined);
  requestedInitialPageRef.current = (
    location.state as { initialPageIndex?: number } | null
  )?.initialPageIndex;

  const [chapter, setChapter] = useState<MangaChapterView | null>(null);
  const chapterMediaIdRef = useRef<string | null>(null);
  chapterMediaIdRef.current = chapter?.mediaItemId ?? null;
  const [seriesPrefs, setSeriesPrefs] = useState<ReaderSeriesPrefs | null>(
    null,
  );
  const [bookmarks, setBookmarks] = useState<MangaBookmark[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const [pageIndex, setPageIndex] = useState(0);
  const [overrides, setOverrides] = useState<Partial<EffectiveReaderConfig>>(
    {},
  );
  const [zoom, setZoom] = useState<number>(100);
  const [zoomFocus, setZoomFocus] = useState<{
    xPct: number;
    yPct: number;
  } | null>(null);
  const [toolbarVisible, setToolbarVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpValue, setJumpValue] = useState("");
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [autoScroll, setAutoScroll] = useState(false);
  const [autoScrollSpeed, setAutoScrollSpeed] = useState(70);

  const [pageDims, setPageDims] = useState<
    Record<number, { width: number; height: number }>
  >({});
  const [edgeColor, setEdgeColor] = useState<string | null>(null);
  const [processedPages, setProcessedPages] = useState<
    Record<number, string[]>
  >({});
  const [failedPages, setFailedPages] = useState<Record<number, boolean>>({});
  const [pageRetryCounts, setPageRetryCounts] = useState<
    Record<number, number>
  >({});

  usePresence({identity:chapter?.chapterId??'',title:chapter?.mediaTitle??'',kind:'reading',state:`${chapter?.chapterLabel??'Chapter'} · Page ${pageIndex+1} of ${chapter?.pages.length??0}`,active:Boolean(chapter)});
  useActivity({
    mediaId: chapter?.mediaItemId,
    kind: "manga",
    unitId: chapter?.chapterId,
    active: () => Boolean(chapter) && document.hasFocus(),
    visibleOnly: true,
  });
  useEffect(
    () => () => {
      if (chapter?.isOffline)
        for (const page of chapter.pages)
          if (page.imageUrl.startsWith("blob:"))
            URL.revokeObjectURL(page.imageUrl);
    },
    [chapter],
  );
  const baseConfig = useMemo(
    () =>
      resolveEffectiveReaderConfig(
        settings,
        seriesPrefs,
        chapter?.comicInfo?.isMangaRtl,
      ),
    [settings, seriesPrefs, chapter?.comicInfo?.isMangaRtl],
  );
  const config: EffectiveReaderConfig = useMemo(
    () => ({ ...baseConfig, ...overrides }),
    [baseConfig, overrides],
  );

  useEffect(() => {
    if (!chapter) return;
    try {
      localStorage.setItem(
        "ruvie.reader-view:" + chapter.mediaItemId,
        JSON.stringify({
          mode: config.mode,
          direction: config.direction,
          zoom,
        }),
      );
    } catch {
      /* Display choices still apply in memory. */
    }
  }, [chapter, config.mode, config.direction, zoom]);

  const revokeCreatedUrls = useCallback(() => {
    for (const u of createdUrlsRef.current) {
      URL.revokeObjectURL(u);
    }
    createdUrlsRef.current = [];
  }, []);

  useEffect(() => {
    const syncFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", syncFs);
    return () => document.removeEventListener("fullscreenchange", syncFs);
  }, []);

  useEffect(() => {
    return () => {
      revokeCreatedUrls();
      if (clickTurnTimerRef.current !== null) {
        window.clearTimeout(clickTurnTimerRef.current);
      }
    };
  }, [revokeCreatedUrls]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!sourceId) return;
      setLoading(true);
      setError(null);
      setChapter(null);
      setSeriesPrefs(null);
      setBookmarks([]);
      setStatusNotice(null);
      setOverrides({});
      setAutoScroll(false);
      setPageDims({});
      setEdgeColor(null);
      setZoom(100);
      setZoomFocus(null);
      setJumpOpen(false);
      setFailedPages({});
      setPageRetryCounts({});
      setProcessedPages({});
      inspectedPagesRef.current.clear();
      processedCacheRef.current.clear();
      lastProcessSignatureRef.current = "";
      lastPersistedPageRef.current = -1;
      pendingInitialScrollRef.current = null;
      initialScrollSettledRef.current = true;
      revokeCreatedUrls();
      try {
        const view = await (sourceId.startsWith("online:")
          ? openOnlineManga(sourceId)
          : platform.openMangaChapter(sourceId));
        if (cancelled) {
          if (view.isOffline)
            for (const page of view.pages)
              if (page.imageUrl.startsWith("blob:"))
                URL.revokeObjectURL(page.imageUrl);
          return;
        }
        const [loadedPrefs, loadedBookmarks] = await Promise.all([
          platform.getReaderSeriesPrefs(view.mediaItemId).catch(() => null),
          (sourceId.startsWith("online:")
            ? onlineMangaBookmarks(view.mediaItemId)
            : platform.listMangaBookmarks(view.mediaItemId)
          ).catch(() => []),
        ]);
        if (cancelled) {
          if (view.isOffline)
            for (const page of view.pages)
              if (page.imageUrl.startsWith("blob:"))
                URL.revokeObjectURL(page.imageUrl);
          return;
        }
        try {
          const saved = JSON.parse(
            localStorage.getItem("ruvie.reader-view:" + view.mediaItemId) ??
              "null",
          );
          if (
            saved &&
            [
              "paged",
              "paged_vertical",
              "double",
              "webtoon",
              "webtoon_gaps",
            ].includes(saved.mode)
          ) {
            setOverrides({
              mode: saved.mode,
              direction: saved.direction === "rtl" ? "rtl" : "ltr",
            });
            if (Number.isFinite(saved.zoom))
              setZoom(Math.min(300, Math.max(25, saved.zoom)));
          }
        } catch {
          /* Keep the saved native preferences when a browser preference is invalid. */
        }
        setChapter(view);
        setSeriesPrefs(loadedPrefs);
        setBookmarks(loadedBookmarks);
        const requested =
          typeof requestedInitialPageRef.current === "number"
            ? requestedInitialPageRef.current
            : view.resumePageIndex;
        const initialPage = Math.max(
          0,
          Math.min(Math.max(0, view.pages.length - 1), requested),
        );
        setPageIndex(initialPage);
        if (initialPage > 0) {
          pendingInitialScrollRef.current = initialPage;
          initialScrollSettledRef.current = false;
        }
      } catch (err) {
        if (!cancelled) setError(humanizeError(err).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [sourceId, platform, revokeCreatedUrls]);

  // Clear status notice cleanly
  useEffect(() => {
    if (!statusNotice) return;
    const timer = window.setTimeout(() => setStatusNotice(null), 2600);
    return () => window.clearTimeout(timer);
  }, [statusNotice]);

  // Inspect page dimensions & auto edge background color (without cancelling sibling requests)
  useEffect(() => {
    if (!chapter || chapter.pages.length === 0) return;
    let cancelled = false;
    const candidates = [pageIndex, 0, pageIndex + 1];
    if (config.mode === "double") candidates.push(pageIndex + 2);
    const sampleIndices = new Set<number>(
      candidates.filter((idx) => idx >= 0 && idx < chapter.pages.length),
    );
    for (const idx of sampleIndices) {
      if (inspectedPagesRef.current.has(idx)) continue;
      const p = chapter.pages[idx];
      if (!p) continue;
      inspectedPagesRef.current.add(idx);
      inspectPageImage(p.imageUrl)
        .then((meta) => {
          if (cancelled) return;
          setPageDims((prev) => ({
            ...prev,
            [idx]: { width: meta.width, height: meta.height },
          }));
          if (idx === 0 && meta.edgeColor) {
            setEdgeColor(meta.edgeColor);
          }
        })
        .catch(() => {
          if (!cancelled) {
            inspectedPagesRef.current.delete(idx);
          }
        });
    }
    return () => {
      cancelled = true;
    };
  }, [chapter, pageIndex, config.mode]);

  // Preload upcoming pages smoothly
  useEffect(() => {
    if (!chapter || chapter.pages.length === 0) return;
    const preloaders: HTMLImageElement[] = [];
    for (let i = 1; i <= config.preloadPages; i += 1) {
      const p = chapter.pages[pageIndex + i];
      if (!p) break;
      const img = new Image();
      img.src = p.imageUrl;
      preloaders.push(img);
    }
    return () => {
      for (const img of preloaders) {
        img.src = "";
      }
    };
  }, [chapter, pageIndex, config.preloadPages]);

  // Apply cropBorders / tall image slicing incrementally on visible/upcoming pages without stalling long chapters
  const isWebtoonActive = isWebtoonMode(config.mode);

  useEffect(() => {
    const active = Boolean(
      chapter &&
      (config.cropBorders || (config.splitTallImages && isWebtoonActive)),
    );
    const sig = active
      ? `${chapter!.sourceId}|${config.cropBorders}|${config.splitTallImages && isWebtoonActive}|${isWebtoonActive}`
      : "";

    if (lastProcessSignatureRef.current !== sig) {
      lastProcessSignatureRef.current = sig;
      revokeCreatedUrls();
      processedCacheRef.current.clear();
      setProcessedPages({});
    }

    if (!active || !chapter) return;

    let cancelled = false;
    const total = chapter.pages.length;
    const targetIndices: number[] = [];
    if (isWebtoonActive) {
      const start = Math.max(0, pageIndex - 2);
      const end = Math.min(total - 1, pageIndex + config.preloadPages + 3);
      for (let i = start; i <= end; i += 1) targetIndices.push(i);
    } else {
      for (const i of [pageIndex, pageIndex + 1, pageIndex + 2]) {
        if (i >= 0 && i < total) targetIndices.push(i);
      }
    }

    const run = async () => {
      for (const idx of targetIndices) {
        if (cancelled || lastProcessSignatureRef.current !== sig) return;
        if (processedCacheRef.current.has(idx)) continue;
        const page = chapter.pages[idx];
        if (!page) continue;
        const res = await processPageImage(page.imageUrl, {
          cropBorders: config.cropBorders,
          splitTallImages: config.splitTallImages && isWebtoonActive,
        });
        if (cancelled || lastProcessSignatureRef.current !== sig) {
          for (const u of res.createdObjectUrls) URL.revokeObjectURL(u);
          return;
        }
        if (res.cropped || res.sliced) {
          processedCacheRef.current.set(idx, {
            urls: res.urls,
            created: res.createdObjectUrls,
          });
          createdUrlsRef.current.push(...res.createdObjectUrls);
          setProcessedPages((prev) => ({ ...prev, [idx]: res.urls }));
        } else {
          processedCacheRef.current.set(idx, {
            urls: [page.imageUrl],
            created: [],
          });
        }
      }
    };
    void run();

    return () => {
      cancelled = true;
    };
  }, [
    chapter,
    config.cropBorders,
    config.splitTallImages,
    config.preloadPages,
    isWebtoonActive,
    pageIndex,
    revokeCreatedUrls,
  ]);

  const persistPage = useCallback(
    (nextIdx: number) => {
      if (
        !chapter ||
        (!platform.supportsNativeFeatures &&
          !chapter.sourceId.startsWith("online:"))
      )
        return;
      if (lastPersistedPageRef.current === nextIdx) return;
      lastPersistedPageRef.current = nextIdx;
      void (
        chapter.sourceId.startsWith("online:")
          ? saveOnlineReadProgress
          : platform.saveReadProgress
      )({
        mediaItemId: chapter.mediaItemId,
        chapterId: chapter.chapterId,
        pageIndex: nextIdx,
        totalPages: chapter.pages.length,
      }).catch(() => {});
    },
    [chapter, platform],
  );

  const spreads: PageSpread[] = useMemo(() => {
    if (!chapter) return [];
    return computeSpreads(
      chapter.pages,
      pageDims,
      config.doublePageOffset,
      chapter.doublePageIndices ?? [],
    );
  }, [chapter, pageDims, config.doublePageOffset]);

  const activeSpreadIndex = useMemo(() => {
    const found = spreads.findIndex((sp) =>
      sp.pages.some((p) => p.index === pageIndex),
    );
    return found >= 0 ? found : 0;
  }, [spreads, pageIndex]);

  const goToPage = useCallback(
    (nextIdx: number) => {
      if (!chapter || chapter.pages.length === 0) return;
      const clamped = Math.max(0, Math.min(chapter.pages.length - 1, nextIdx));
      initialScrollSettledRef.current = true;
      pendingInitialScrollRef.current = null;
      setPageIndex(clamped);
      persistPage(clamped);
      if (isWebtoonMode(config.mode) && verticalStackRef.current) {
        const el = verticalStackRef.current.querySelector<HTMLElement>(
          `[data-page-index="${clamped}"]`,
        );
        if (el && typeof el.scrollIntoView === "function") {
          ignoreObserverUntilRef.current = Date.now() + 650;
          el.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }
    },
    [chapter, persistPage, config.mode],
  );

  const stepForward = useCallback(() => {
    if (!chapter) return;
    if (config.mode === "double" && spreads.length > 0) {
      const nextSpread = spreads[activeSpreadIndex + 1];
      if (nextSpread) {
        setPageIndex(nextSpread.primaryIndex);
        const furthest = Math.max(...nextSpread.pages.map((p) => p.index));
        persistPage(furthest);
      }
      return;
    }
    goToPage(pageIndex + 1);
  }, [
    chapter,
    config.mode,
    spreads,
    activeSpreadIndex,
    persistPage,
    goToPage,
    pageIndex,
  ]);

  const stepBack = useCallback(() => {
    if (!chapter) return;
    if (config.mode === "double" && spreads.length > 0) {
      const prevSpread = spreads[activeSpreadIndex - 1];
      if (prevSpread) {
        setPageIndex(prevSpread.primaryIndex);
        const furthest = Math.max(...prevSpread.pages.map((p) => p.index));
        persistPage(furthest);
      }
      return;
    }
    goToPage(pageIndex - 1);
  }, [
    chapter,
    config.mode,
    spreads,
    activeSpreadIndex,
    persistPage,
    goToPage,
    pageIndex,
  ]);

  const resolveAdjacentChapter = useCallback(
    (dir: "prev" | "next"): string | null => {
      if (!chapter) return null;
      const list = chapter.chapters ?? [];
      if (list.length === 0) {
        return dir === "next"
          ? (chapter.nextSourceId ?? null)
          : (chapter.prevSourceId ?? null);
      }
      const curIdx = list.findIndex((c) => c.chapterId === chapter.chapterId);
      if (curIdx < 0) {
        return dir === "next"
          ? (chapter.nextSourceId ?? null)
          : (chapter.prevSourceId ?? null);
      }
      if (dir === "next") {
        for (let i = curIdx + 1; i < list.length; i += 1) {
          const item = list[i];
          if (!item.sourceId) continue;
          if (config.skipReadChapters && item.completed) continue;
          return item.sourceId;
        }
      } else {
        for (let i = curIdx - 1; i >= 0; i -= 1) {
          const item = list[i];
          if (!item.sourceId) continue;
          if (config.skipReadChapters && item.completed) continue;
          return item.sourceId;
        }
      }
      return null;
    },
    [chapter, config.skipReadChapters],
  );

  const nextChapterSourceId = resolveAdjacentChapter("next");
  const prevChapterSourceId = resolveAdjacentChapter("prev");

  // Restore resumed scroll position cleanly in webtoon mode as preceding images decode, until user interacts
  useEffect(() => {
    const enteringWebtoon = isWebtoonActive && !prevWebtoonRef.current;
    prevWebtoonRef.current = isWebtoonActive;
    if (!isWebtoonActive || !chapter || !verticalStackRef.current) return;
    if (
      pendingInitialScrollRef.current === null &&
      enteringWebtoon &&
      pageIndex > 0
    ) {
      pendingInitialScrollRef.current = pageIndex;
      initialScrollSettledRef.current = false;
    }
    const targetIdx = pendingInitialScrollRef.current;
    if (targetIdx === null || targetIdx <= 0) {
      initialScrollSettledRef.current = true;
      return;
    }
    const scrollToTarget = () => {
      const stack = verticalStackRef.current;
      if (!stack || pendingInitialScrollRef.current !== targetIdx) return;
      const el = stack.querySelector<HTMLElement>(
        `[data-page-index="${targetIdx}"]`,
      );
      if (el && typeof el.scrollIntoView === "function") {
        ignoreObserverUntilRef.current = Date.now() + 450;
        el.scrollIntoView({ behavior: "auto", block: "start" });
      }
    };
    const settle = () => {
      pendingInitialScrollRef.current = null;
      initialScrollSettledRef.current = true;
    };
    scrollToTarget();
    const stack = verticalStackRef.current;
    const onImgLoad = () => {
      if (
        !initialScrollSettledRef.current &&
        pendingInitialScrollRef.current === targetIdx
      ) {
        scrollToTarget();
      }
    };
    const imgs = Array.from(
      stack.querySelectorAll<HTMLImageElement>("img[data-page-index]"),
    );
    imgs.forEach((img) => img.addEventListener("load", onImgLoad));
    const settleTimer = window.setTimeout(settle, 900);
    window.addEventListener("wheel", settle, { once: true, passive: true });
    window.addEventListener("touchstart", settle, {
      once: true,
      passive: true,
    });
    return () => {
      window.clearTimeout(settleTimer);
      window.removeEventListener("wheel", settle);
      window.removeEventListener("touchstart", settle);
      imgs.forEach((img) => img.removeEventListener("load", onImgLoad));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isWebtoonActive, chapter]);

  // Vertical webtoon intersection observer for progress tracking (uses center band so tall pages trigger reliably)
  useEffect(() => {
    if (
      !isWebtoonMode(config.mode) ||
      !chapter ||
      typeof IntersectionObserver === "undefined"
    ) {
      return;
    }
    const container = verticalStackRef.current;
    if (!container) return;
    const imgs = Array.from(
      container.querySelectorAll<HTMLImageElement>("img[data-page-index]"),
    );
    if (imgs.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (Date.now() < ignoreObserverUntilRef.current) {
          return;
        }
        if (!initialScrollSettledRef.current) {
          pendingInitialScrollRef.current = null;
          initialScrollSettledRef.current = true;
        }
        let bestIdx: number | null = null;
        let bestRatio = -1;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= bestRatio) {
            const raw = entry.target.getAttribute("data-page-index");
            const parsed = raw ? Number(raw) : NaN;
            if (Number.isInteger(parsed)) {
              bestIdx = parsed;
              bestRatio = entry.intersectionRatio;
            }
          }
        }
        if (bestIdx !== null) {
          setPageIndex(bestIdx);
          persistPage(bestIdx);
        }
      },
      { threshold: 0, rootMargin: "-40% 0px -40% 0px" },
    );

    imgs.forEach((img) => observer.observe(img));
    return () => observer.disconnect();
  }, [config.mode, chapter, persistPage, processedPages]);

  // Hands-free smooth requestAnimationFrame auto-scroll (container-aware + stops at bottom)
  useEffect(() => {
    if (
      !autoScroll ||
      !isWebtoonMode(config.mode) ||
      settingsOpen ||
      chaptersOpen
    )
      return;
    let rafId = 0;
    let lastTs = performance.now();

    const getScrollContainer = (): HTMLElement | null => {
      if (document.fullscreenElement === rootRef.current && rootRef.current) {
        return rootRef.current;
      }
      const main = rootRef.current?.closest(
        ".ruvie-content, .ruvie-main-column",
      );
      if (
        main instanceof HTMLElement &&
        /(auto|scroll)/.test(window.getComputedStyle(main).overflowY) &&
        main.scrollHeight > main.clientHeight + 2
      ) {
        return main;
      }
      return null;
    };

    const step = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      const delta = autoScrollSpeed * dt;
      const container = getScrollContainer();
      if (container) {
        const atBottom =
          container.scrollTop + container.clientHeight >=
          container.scrollHeight - 2;
        if (atBottom) {
          setAutoScroll(false);
          return;
        }
        container.scrollTop += delta;
      } else {
        const doc = document.documentElement;
        const atBottom =
          window.scrollY + window.innerHeight >= doc.scrollHeight - 2;
        if (atBottom) {
          setAutoScroll(false);
          return;
        }
        window.scrollBy({ top: delta, behavior: "auto" });
      }
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [autoScroll, config.mode, autoScrollSpeed, settingsOpen, chaptersOpen]);

  const toggleFullscreen = useCallback(async () => {
    const el = rootRef.current;
    if (!el || typeof el.requestFullscreen !== "function") return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  }, []);

  const handleToggleBookmark = useCallback(async () => {
    if (!chapter || !platform.supportsNativeFeatures) return;
    const activeMediaId = chapter.mediaItemId;
    try {
      const res = await (
        chapter.sourceId.startsWith("online:")
          ? toggleOnlineMangaBookmark
          : platform.toggleMangaBookmark
      )({
        mediaItemId: activeMediaId,
        chapterId: chapter.chapterId,
        pageIndex,
      });
      if (chapterMediaIdRef.current !== activeMediaId) return;
      const updated = await (chapter.sourceId.startsWith("online:")
        ? onlineMangaBookmarks(activeMediaId)
        : platform.listMangaBookmarks(activeMediaId));
      if (chapterMediaIdRef.current !== activeMediaId) return;
      setBookmarks(updated);
      setStatusNotice(
        res
          ? `Bookmarked page ${pageIndex + 1}`
          : `Removed page ${pageIndex + 1} bookmark`,
      );
    } catch (err) {
      if (chapterMediaIdRef.current === activeMediaId) {
        setStatusNotice(humanizeError(err).message);
      }
    }
  }, [chapter, pageIndex, platform]);

  const handleSaveSeriesPrefs = useCallback(async () => {
    if (!chapter || !platform.supportsNativeFeatures) return;
    try {
      const saved = await platform.setReaderSeriesPrefs({
        mediaItemId: chapter.mediaItemId,
        readingMode: buildToPersistedMode(config.mode),
        readingDirection: config.direction,
        fitMode: config.fitMode,
        sidePadding: config.sidePadding,
        cropBorders: config.cropBorders,
        doublePageOffset: config.doublePageOffset,
        splitTallImages: config.splitTallImages,
        backgroundMode: config.backgroundMode,
        colorFilter: config.colorFilter,
        updatedAt: "",
      });
      setSeriesPrefs(saved);
      setOverrides({});
      setStatusNotice("Saved display settings for this title");
    } catch (err) {
      setStatusNotice(humanizeError(err).message);
    }
  }, [chapter, config, platform]);

  const handleResetSeriesPrefs = useCallback(async () => {
    if (!chapter || !platform.supportsNativeFeatures) return;
    try {
      await platform.resetReaderSeriesPrefs(chapter.mediaItemId);
      setSeriesPrefs(null);
      setOverrides({});
      setStatusNotice("Reset to global reader settings");
    } catch (err) {
      setStatusNotice(humanizeError(err).message);
    }
  }, [chapter, platform]);

  const handleSavePagePng = useCallback(async () => {
    if (!chapter) return;
    const p = chapter.pages[pageIndex];
    if (!p) return;
    try {
      const safeTitle = sanitizeFilename(
        `${chapter.mediaTitle} - page ${pageIndex + 1}`,
        "ruvie-page",
      );
      const savePath = await platform.pickSaveFile({
        title: "Save page as PNG",
        defaultPath: `${safeTitle}.png`,
        filters: [{ name: "PNG Image", extensions: ["png"] }],
      });
      if (!savePath) return;
      const bytes = await exportPageAsPngBytes(p.imageUrl);
      await platform.savePngExport(savePath, bytes);
      setStatusNotice("Page saved as PNG");
    } catch (err) {
      setStatusNotice(humanizeError(err).message);
    }
  }, [chapter, pageIndex, platform]);

  const handleCopyPage = useCallback(async () => {
    if (!chapter) return;
    const p = chapter.pages[pageIndex];
    if (!p) return;
    try {
      const bytes = await exportPageAsPngBytes(p.imageUrl);
      const copyBuf = new Uint8Array(bytes.byteLength);
      copyBuf.set(bytes);
      const blob = new Blob([copyBuf], { type: "image/png" });
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new ClipboardItem({ "image/png": blob }),
        ]);
        setStatusNotice("Page copied to clipboard");
      } else {
        setStatusNotice("Clipboard image copy is unavailable here");
      }
    } catch {
      setStatusNotice("Could not copy page image");
    }
  }, [chapter, pageIndex]);

  const handleSetCover = useCallback(async () => {
    if (!chapter || !platform.supportsNativeFeatures) return;
    const p = chapter.pages[pageIndex];
    if (!p) return;
    try {
      const dataUrl = await buildSeriesCoverDataUrl(p.imageUrl);
      await platform.setMangaCover(chapter.mediaItemId, dataUrl);
      setStatusNotice("Updated series cover image");
    } catch (err) {
      setStatusNotice(humanizeError(err).message);
    }
  }, [chapter, pageIndex, platform]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === "Escape" && jumpOpen) {
        e.preventDefault();
        setJumpOpen(false);
        setJumpValue("");
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      const target = e.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLSelectElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement &&
          (target.getAttribute("role") === "combobox" ||
            target.getAttribute("role") === "listbox" ||
            target.getAttribute("role") === "option"))
      ) {
        return;
      }

      if (
        config.mode === "paged_vertical" &&
        (e.key === "ArrowDown" || e.key === "ArrowUp")
      ) {
        e.preventDefault();
        if (e.key === "ArrowDown") stepForward();
        else stepBack();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        if (config.direction === "rtl") stepBack();
        else stepForward();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (config.direction === "rtl") stepForward();
        else stepBack();
      } else if (
        e.key === "ArrowUp" &&
        autoScroll &&
        isWebtoonMode(config.mode)
      ) {
        e.preventDefault();
        setAutoScrollSpeed((s) => Math.max(20, s - 15));
      } else if (
        e.key === "ArrowDown" &&
        autoScroll &&
        isWebtoonMode(config.mode)
      ) {
        e.preventDefault();
        setAutoScrollSpeed((s) => Math.min(300, s + 15));
      } else if (e.key === " " && isWebtoonMode(config.mode)) {
        if (target instanceof HTMLButtonElement) return;
        e.preventDefault();
        setAutoScroll((a) => !a);
      } else if (e.key.toLowerCase() === "h") {
        setToolbarVisible((v) => !v);
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        void toggleFullscreen();
      } else if (e.key.toLowerCase() === "b") {
        e.preventDefault();
        void handleToggleBookmark();
      } else if (e.key.toLowerCase() === "g") {
        e.preventDefault();
        setJumpOpen((j) => !j);
      } else if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        setOverrides((prev) => ({
          ...prev,
          doublePageOffset: !(prev.doublePageOffset ?? config.doublePageOffset),
        }));
      } else if (e.key.toLowerCase() === "c") {
        e.preventDefault();
        setOverrides((prev) => ({
          ...prev,
          cropBorders: !(prev.cropBorders ?? config.cropBorders),
        }));
      } else if (e.key === "[" && prevChapterSourceId) {
        e.preventDefault();
        navigate(`/reader/${encodeURIComponent(prevChapterSourceId)}`);
      } else if (e.key === "]" && nextChapterSourceId) {
        e.preventDefault();
        navigate(`/reader/${encodeURIComponent(nextChapterSourceId)}`);
      } else if (e.key === "+" || e.key === "=") {
        setZoom((z) => Math.min(300, z + 15));
      } else if (e.key === "-") {
        const next = Math.max(25, zoom - 15);
        setZoom(next);
        if (next <= 100) setZoomFocus(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    config.direction,
    config.mode,
    config.doublePageOffset,
    config.cropBorders,
    autoScroll,
    jumpOpen,
    stepForward,
    stepBack,
    toggleFullscreen,
    handleToggleBookmark,
    prevChapterSourceId,
    nextChapterSourceId,
    navigate,
    zoom,
  ]);

  // Scroll canvas to focal point after double-click zoom-in
  useEffect(() => {
    if (!zoomFocus || zoom <= 100) return;
    const container = canvasRef.current ?? verticalStackRef.current;
    if (!container) return;
    const raf = window.requestAnimationFrame(() => {
      const maxScrollLeft = Math.max(
        0,
        container.scrollWidth - container.clientWidth,
      );
      if (maxScrollLeft > 0) {
        container.scrollLeft = Math.round(
          maxScrollLeft * (zoomFocus.xPct / 100),
        );
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [zoom, zoomFocus]);

  if (loading) {
    return (
      <div className="muted-copy" aria-busy="true">
        Opening chapter…
      </div>
    );
  }

  if (error || !chapter) {
    return (
      <section>
        <div className="back-row">
          <Link to="/manga" className="btn btn-sm">
            <ArrowLeft size={15} strokeWidth={ICON_STROKE} aria-hidden="true" />
            Back to Manga
          </Link>
        </div>
        <div className="notice-bar tone-danger" role="alert">
          <AlertTriangle
            size={16}
            strokeWidth={ICON_STROKE}
            aria-hidden="true"
          />
          <div className="notice-bar-body">
            {error ?? "Unable to open this chapter."}
          </div>
        </div>
      </section>
    );
  }

  const webtoon = isWebtoonMode(config.mode);
  const currentSpread = spreads[activeSpreadIndex] ?? {
    pages: chapter.pages[pageIndex] ? [chapter.pages[pageIndex]] : [],
    primaryIndex: pageIndex,
  };
  const displayedPagedPages =
    config.mode !== "double"
      ? (chapter.pages[pageIndex] ? [chapter.pages[pageIndex]] : [])
      :
    config.direction === "rtl" &&
    currentSpread.pages.length === 2
      ? [currentSpread.pages[1], currentSpread.pages[0]]
      : currentSpread.pages;

  const isCurrentBookmarked = bookmarks.some(
    (b) => b.chapterId === chapter.chapterId && b.pageIndex === pageIndex,
  );
  const filterCss = buildReaderFilterCss(config.colorFilter);
  const canvasBackground = resolveReaderCanvasBackground(
    config.backgroundMode,
    edgeColor,
  );

  const isDoublePair =
    config.mode === "double" && displayedPagedPages.length === 2;
  const atFirstStep =
    config.mode === "double" ? activeSpreadIndex <= 0 : pageIndex <= 0;
  const atLastStep =
    config.mode === "double"
      ? activeSpreadIndex >= Math.max(0, spreads.length - 1)
      : pageIndex >= chapter.pages.length - 1;

  const pageImageStyle = (overrideScale?: boolean): React.CSSProperties => {
    const base: React.CSSProperties = {
      filter: filterCss,
    };
    if (overrideScale && zoom !== 100) {
      base.width = isDoublePair ? `${zoom / 2}%` : `${zoom}%`;
      base.maxWidth = isDoublePair
        ? zoom > 100
          ? `${zoom / 2}%`
          : `${Math.min(49, zoom / 2)}%`
        : `${zoom * 9}px`;
      return base;
    }
    switch (config.fitMode) {
      case "fit_height":
        base.maxHeight = webtoon ? "none" : "80vh";
        base.width = "auto";
        base.maxWidth = isDoublePair ? "49%" : "100%";
        break;
      case "fit_screen":
        base.maxHeight = webtoon ? "none" : "82vh";
        base.maxWidth = isDoublePair ? "49%" : "100%";
        base.width = "auto";
        break;
      case "original":
        base.width = "auto";
        base.maxWidth = "none";
        break;
      case "smart":
        base.maxWidth =
          config.mode === "double" ? "48%" : `${Math.min(100, zoom)}%`;
        base.width = "auto";
        break;
      case "fit_width":
      default:
        base.width = isDoublePair ? "49%" : `${zoom}%`;
        base.maxWidth = isDoublePair ? "49%" : `${zoom * 9}px`;
        break;
    }
    return base;
  };

  const renderPageImg = (
    pIdx: number,
    originalUrl: string,
    alt: string,
    isWebtoonItem: boolean,
  ) => {
    const urls = processedPages[pIdx] ?? [originalUrl];
    const hasFailed = failedPages[pIdx];
    const pageRetry = pageRetryCounts[pIdx] ?? 0;
    const isSliced = Boolean(
      processedPages[pIdx] && processedPages[pIdx].length > 1,
    );

    if (hasFailed) {
      return (
        <div
          key={`err-${pIdx}`}
          className="empty-block"
          style={{ padding: 20 }}
        >
          <p>Page {pIdx + 1} failed to load.</p>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setFailedPages((prev) => ({ ...prev, [pIdx]: false }));
              setPageRetryCounts((prev) => ({
                ...prev,
                [pIdx]: (prev[pIdx] ?? 0) + 1,
              }));
            }}
          >
            <RotateCcw size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
            Retry page
          </button>
        </div>
      );
    }

    return urls.map((u, subIdx) => (
      <img
        key={`${pIdx}-${subIdx}-${pageRetry}`}
        data-page-index={pIdx}
        src={u}
        alt={alt}
        className="reader-page-img"
        style={{
          ...pageImageStyle(true),
          borderRadius:
            isWebtoonItem && config.mode === "webtoon" ? 0 : undefined,
          boxShadow:
            isWebtoonItem && config.mode === "webtoon" ? "none" : undefined,
        }}
        onError={() => setFailedPages((prev) => ({ ...prev, [pIdx]: true }))}
        onLoad={(e) => {
          const img = e.currentTarget;
          if (!isSliced && img.naturalWidth > 0 && !pageDims[pIdx]) {
            setPageDims((prev) => ({
              ...prev,
              [pIdx]: { width: img.naturalWidth, height: img.naturalHeight },
            }));
          }
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (clickTurnTimerRef.current !== null) {
            window.clearTimeout(clickTurnTimerRef.current);
            clickTurnTimerRef.current = null;
          }
          if (zoom > 100) {
            setZoom(100);
            setZoomFocus(null);
          } else {
            const rect = e.currentTarget.getBoundingClientRect();
            const xPct = Math.max(
              0,
              Math.min(
                100,
                Math.round(
                  ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100,
                ),
              ),
            );
            const yPct = Math.max(
              0,
              Math.min(
                100,
                Math.round(
                  ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100,
                ),
              ),
            );
            setZoomFocus({ xPct, yPct });
            setZoom(175);
          }
        }}
        onClick={(e) => {
          if (isWebtoonItem && e.detail === 1) {
            if (clickTurnTimerRef.current !== null) {
              window.clearTimeout(clickTurnTimerRef.current);
            }
            clickTurnTimerRef.current = window.setTimeout(() => {
              clickTurnTimerRef.current = null;
              if (autoScroll) setAutoScroll(false);
              else setToolbarVisible((v) => !v);
            }, 180);
          }
        }}
      />
    ));
  };

  return (
    <section
      ref={rootRef}
      className="reader-root"
      style={
        isFullscreen
          ? {
              background: canvasBackground ?? "var(--bg-canvas)",
              padding: 16,
              overflowY: "auto",
            }
          : undefined
      }
    >
      {toolbarVisible ? (
        <div
          className="reader-toolbar"
          role="region"
          aria-label="Reading controls"
        >
          <div className="header-actions" style={{ gap: 12 }}>
            <Link to={`/details/${chapter.mediaItemId}`} className="btn btn-sm">
              <ArrowLeft
                size={14}
                strokeWidth={ICON_STROKE}
                aria-hidden="true"
              />
              Back
            </Link>
            <div>
              <strong style={{ fontWeight: 500 }}>{chapter.mediaTitle}</strong>
              <span className="caption-copy" style={{ marginLeft: 10 }}>
                {chapter.chapterLabel}
              </span>
            </div>
          </div>

          <div className="header-actions">
            <div className="segmented" role="group" aria-label="Page layout">
              <button
                type="button"
                className={`segmented-btn${config.mode === "paged" ? " active" : ""}`}
                aria-pressed={config.mode === "paged"}
                onClick={() => setOverrides((p) => ({ ...p, mode: "paged" }))}
              >
                <Columns
                  size={14}
                  strokeWidth={ICON_STROKE}
                  aria-hidden="true"
                />
                Single page
              </button>
              <button
                type="button"
                className={`segmented-btn${config.mode === "double" ? " active" : ""}`}
                aria-pressed={config.mode === "double"}
                onClick={() => setOverrides((p) => ({ ...p, mode: "double" }))}
              >
                <BookOpen
                  size={14}
                  strokeWidth={ICON_STROKE}
                  aria-hidden="true"
                />
                Double
              </button>
              <button
                type="button"
                className={`segmented-btn${webtoon ? " active" : ""}`}
                aria-pressed={webtoon}
                onClick={() => setOverrides((p) => ({ ...p, mode: "webtoon" }))}
              >
                <Rows size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
                Vertical
              </button>
            </div>

            <button
              type="button"
              className="btn btn-sm"
              aria-label="Toggle reading direction"
              onClick={() =>
                setOverrides((p) => ({
                  ...p,
                  direction: config.direction === "rtl" ? "ltr" : "rtl",
                }))
              }
            >
              {config.direction === "rtl" ? "Right to left" : "Left to right"}
            </button>

            {webtoon && (
              <button
                type="button"
                className={`btn btn-sm${autoScroll ? " btn-accent" : ""}`}
                aria-pressed={autoScroll}
                aria-label="Toggle auto-scroll"
                onClick={() => setAutoScroll((a) => !a)}
              >
                {autoScroll ? (
                  <Square
                    size={13}
                    strokeWidth={ICON_STROKE}
                    aria-hidden="true"
                  />
                ) : (
                  <Play
                    size={13}
                    strokeWidth={ICON_STROKE}
                    aria-hidden="true"
                  />
                )}
                Auto-scroll
              </button>
            )}

            <div className="header-actions" style={{ gap: 4 }}>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="Zoom out"
                onClick={() => {
                  const next = Math.max(25, zoom - 15);
                  setZoom(next);
                  if (next <= 100) setZoomFocus(null);
                }}
              >
                <ZoomOut size={15} strokeWidth={ICON_STROKE} />
              </button>
              <span
                className="mono caption-copy"
                style={{ minWidth: 42, textAlign: "center" }}
              >
                {zoom}%
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="Zoom in"
                onClick={() => setZoom((z) => Math.min(300, z + 15))}
              >
                <ZoomIn size={15} strokeWidth={ICON_STROKE} />
              </button>
            </div>

            <button
              type="button"
              className={`btn btn-ghost btn-icon${isCurrentBookmarked ? " tone-accent" : ""}`}
              aria-label="Bookmark current page"
              aria-pressed={isCurrentBookmarked}
              data-tooltip="Bookmark page (B)"
              onClick={() => void handleToggleBookmark()}
            >
              <Bookmark
                size={15}
                strokeWidth={ICON_STROKE}
                fill={isCurrentBookmarked ? "currentColor" : "none"}
              />
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label="Chapters and page grid"
              data-tooltip="Chapters, pages & bookmarks"
              onClick={() => {
                setSettingsOpen(false);
                setChaptersOpen((o) => !o);
              }}
            >
              <List size={15} strokeWidth={ICON_STROKE} />
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label="Reader display settings"
              data-tooltip="Reader settings"
              onClick={() => {
                setChaptersOpen(false);
                setSettingsOpen((o) => !o);
              }}
            >
              <SlidersHorizontal size={15} strokeWidth={ICON_STROKE} />
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              data-tooltip="Fullscreen (F)"
              onClick={() => void toggleFullscreen()}
            >
              {isFullscreen ? (
                <Minimize size={15} strokeWidth={ICON_STROKE} />
              ) : (
                <Maximize size={15} strokeWidth={ICON_STROKE} />
              )}
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label="Hide reading toolbar"
              data-tooltip="Hide toolbar (H)"
              onClick={() => setToolbarVisible(false)}
            >
              <EyeOff size={15} strokeWidth={ICON_STROKE} />
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setToolbarVisible(true)}
          >
            <Eye size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
            Show controls
          </button>
        </div>
      )}

      {statusNotice && (
        <div className="notice-bar tone-positive" role="status">
          <div className="notice-bar-body">{statusNotice}</div>
        </div>
      )}

      {jumpOpen && (
        <form
          className="reader-toolbar"
          onSubmit={(e) => {
            e.preventDefault();
            const parsed = Number(jumpValue);
            if (
              Number.isInteger(parsed) &&
              parsed >= 1 &&
              parsed <= chapter.pages.length
            ) {
              goToPage(parsed - 1);
            }
            setJumpOpen(false);
            setJumpValue("");
          }}
        >
          <span className="caption-copy">
            Jump to page (1 – {chapter.pages.length}):
          </span>
          <div className="header-actions">
            <input
              type="number"
              min={1}
              max={chapter.pages.length}
              className="text-input"
              style={{ width: 96 }}
              value={jumpValue}
              onChange={(e) => setJumpValue(e.target.value)}
              autoFocus
            />
            <button type="submit" className="btn btn-primary btn-sm">
              Go
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setJumpOpen(false);
                setJumpValue("");
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {!webtoon ? (
        <div
          ref={canvasRef}
          className="reader-canvas"
          style={{
            background: canvasBackground,
            position: "relative",
          }}
          onClick={(e) => {
            if (zoom > 100 || e.detail > 1) return;
            if ((e.target as HTMLElement).closest("button, input, a")) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
            if (clickTurnTimerRef.current !== null) {
              window.clearTimeout(clickTurnTimerRef.current);
            }
            clickTurnTimerRef.current = window.setTimeout(() => {
              clickTurnTimerRef.current = null;
              if (relX < 0.28) {
                if (config.direction === "rtl") stepForward();
                else stepBack();
              } else if (relX > 0.72) {
                if (config.direction === "rtl") stepBack();
                else stepForward();
              } else if (zoom === 100) {
                setToolbarVisible((v) => !v);
              }
            }, 180);
          }}
        >
          {displayedPagedPages.length === 2 ? (
            <div className="reader-spread-pair">
              {displayedPagedPages.map((p) =>
                renderPageImg(
                  p.index,
                  p.imageUrl,
                  `${chapter.chapterLabel} — Page ${p.index + 1} of ${chapter.pages.length}`,
                  false,
                ),
              )}
            </div>
          ) : (
            displayedPagedPages[0] &&
            renderPageImg(
              displayedPagedPages[0].index,
              displayedPagedPages[0].imageUrl,
              `${chapter.chapterLabel} — Page ${displayedPagedPages[0].index + 1} of ${chapter.pages.length}`,
              false,
            )
          )}

          {config.showPageNumber && (
            <div className="reader-page-counter tabular">
              {pageIndex + 1} / {chapter.pages.length}
            </div>
          )}

          <div className="reader-pager">
            <button
              type="button"
              className="btn btn-sm"
              disabled={config.direction === "rtl" ? atLastStep : atFirstStep}
              onClick={config.direction === "rtl" ? stepForward : stepBack}
            >
              <ChevronLeft
                size={15}
                strokeWidth={ICON_STROKE}
                aria-hidden="true"
              />
              {config.direction === "rtl" ? "Next page" : "Previous page"}
            </button>

            <span className="mono caption-copy">
              {isDoublePair
                ? `Pages ${Math.min(...currentSpread.pages.map((p) => p.index)) + 1}–${Math.max(...currentSpread.pages.map((p) => p.index)) + 1} of ${chapter.pages.length}`
                : `Page ${pageIndex + 1} of ${chapter.pages.length}`}
            </span>

            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={config.direction === "rtl" ? atFirstStep : atLastStep}
              onClick={config.direction === "rtl" ? stepBack : stepForward}
            >
              {config.direction === "rtl" ? "Previous page" : "Next page"}
              <ChevronRight
                size={15}
                strokeWidth={ICON_STROKE}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
      ) : (
        <div
          ref={verticalStackRef}
          className={`reader-vertical-stack${config.mode === "webtoon" ? " reader-webtoon-gapless" : ""}`}
          style={{
            background: canvasBackground,
            paddingLeft: `${config.sidePadding}%`,
            paddingRight: `${config.sidePadding}%`,
            position: "relative",
          }}
        >
          {chapter.pages.map((p) => (
            <React.Fragment key={p.index}>
              {renderPageImg(
                p.index,
                p.imageUrl,
                `${chapter.chapterLabel} — Page ${p.index + 1}`,
                true,
              )}
            </React.Fragment>
          ))}

          {config.showPageNumber && (
            <div className="reader-page-counter tabular">
              {pageIndex + 1} / {chapter.pages.length}
            </div>
          )}
        </div>
      )}

      {/* Interactive RTL-Aware Page Scrubber + Quick Page Tools */}
      {chapter.pages.length > 1 && (
        <div className="reader-scrubber">
          <input
            type="range"
            aria-label="Chapter page scrubber"
            min={0}
            max={chapter.pages.length - 1}
            step={1}
            value={pageIndex}
            dir={config.direction === "rtl" ? "rtl" : "ltr"}
            style={{ flex: 1, accentColor: "var(--accent)" }}
            onChange={(e) => goToPage(Number(e.target.value))}
          />
          <div className="header-actions">
            {platform.supportsNativeFeatures && (
              <>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label="Save current page as PNG"
                  onClick={() => void handleSavePagePng()}
                >
                  <Download
                    size={14}
                    strokeWidth={ICON_STROKE}
                    aria-hidden="true"
                  />
                  Save page
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label="Set page as series cover"
                  onClick={() => void handleSetCover()}
                >
                  <ImageIcon
                    size={14}
                    strokeWidth={ICON_STROKE}
                    aria-hidden="true"
                  />
                  Use as cover
                </button>
              </>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-label="Copy current page"
              onClick={() => void handleCopyPage()}
            >
              <Copy size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
              Copy page
            </button>
          </div>
        </div>
      )}

      {/* Mihon-Style Seamless Chapter Transition Card */}
      {(prevChapterSourceId || nextChapterSourceId) && (
        <div className="reader-transition-card">
          <div>
            <strong>Finished {chapter.chapterLabel}</strong>
            <p className="muted-copy">
              {nextChapterSourceId
                ? "Continue directly to the next chapter without leaving the reader."
                : "You are on the latest available chapter."}
            </p>
          </div>
          <div className="header-actions">
            {prevChapterSourceId && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  navigate(`/reader/${encodeURIComponent(prevChapterSourceId)}`)
                }
              >
                <ChevronLeft
                  size={14}
                  strokeWidth={ICON_STROKE}
                  aria-hidden="true"
                />
                Previous chapter
              </button>
            )}
            {nextChapterSourceId && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() =>
                  navigate(`/reader/${encodeURIComponent(nextChapterSourceId)}`)
                }
              >
                Next chapter
                <ChevronRight
                  size={14}
                  strokeWidth={ICON_STROKE}
                  aria-hidden="true"
                />
              </button>
            )}
          </div>
        </div>
      )}

      <div className="player-shortcuts" aria-label="Reading shortcuts">
        <span className="shortcut-hint">
          <kbd className="kbd">←</kbd> <kbd className="kbd">→</kbd> Turn page
        </span>
        <span className="shortcut-hint">
          <kbd className="kbd">[</kbd> <kbd className="kbd">]</kbd> Chapters
        </span>
        <span className="shortcut-hint">
          <kbd className="kbd">B</kbd> Bookmark
        </span>
        <span className="shortcut-hint">
          <kbd className="kbd">M</kbd> Spread shift
        </span>
        <span className="shortcut-hint">
          <kbd className="kbd">C</kbd> Trim margins
        </span>
        <span className="shortcut-hint">
          <kbd className="kbd">+</kbd> <kbd className="kbd">-</kbd> Zoom
        </span>
        <span className="shortcut-hint">
          <kbd className="kbd">F</kbd> Fullscreen
        </span>
        <span className="shortcut-hint">
          <kbd className="kbd">H</kbd> Hide toolbar
        </span>
      </div>

      <ReaderSettingsDrawer
        open={settingsOpen}
        config={config}
        hasSeriesOverride={Boolean(seriesPrefs)}
        autoScroll={autoScroll}
        autoScrollSpeed={autoScrollSpeed}
        supportsNative={platform.supportsNativeFeatures}
        onClose={() => setSettingsOpen(false)}
        onChange={(patch) => setOverrides((prev) => ({ ...prev, ...patch }))}
        onAutoScrollChange={(enabled, speed) => {
          setAutoScroll(enabled);
          if (typeof speed === "number") setAutoScrollSpeed(speed);
        }}
        onSaveForSeries={() => void handleSaveSeriesPrefs()}
        onResetSeries={() => void handleResetSeriesPrefs()}
      />

      <ReaderChapterDrawer
        open={chaptersOpen}
        chapter={chapter}
        currentPageIndex={pageIndex}
        bookmarks={bookmarks}
        onClose={() => setChaptersOpen(false)}
        onSelectChapter={(targetSourceId, initialPage) =>
          navigate(`/reader/${encodeURIComponent(targetSourceId)}`, {
            state:
              typeof initialPage === "number"
                ? { initialPageIndex: initialPage }
                : undefined,
          })
        }
        onSelectPage={(idx) => goToPage(idx)}
        onDeleteBookmark={async (id) => {
          const ok = await (
            chapter.sourceId.startsWith("online:")
              ? deleteOnlineMangaBookmark(chapter.mediaItemId, id)
              : platform.deleteMangaBookmark(id)
          ).catch(() => false);
          if (ok) {
            setBookmarks((prev) => prev.filter((b) => b.id !== id));
          } else {
            setStatusNotice("Could not delete bookmark");
          }
        }}
      />
    </section>
  );
};
