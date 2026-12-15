import { getLocalHiAnimeStreams, type AnimeSource } from "../features/content/sources/hianime";
import { mangaKatanaSource } from "../features/content/sources/mangakatana";
import { novelBinSource } from "../features/content/sources/novelbin";
import { createLocalMediaProxyUrl } from "../features/content/transport";
import {
  downloadMangaChapter,
  openOnlineManga,
  mangaReaderPath,
  novelReaderPath,
  downloadNovelChapter,
  loadOnlineNovel,
} from "../features/content/online";
import type { NovelBook } from "../platform";
import { invoke } from "@tauri-apps/api/core";

// Explicit local smoke mode only; uses an isolated app data directory supplied by the harness.
export function animeSmokeStreams(source: AnimeSource) {
  return getLocalHiAnimeStreams(
    "Frieren: Beyond Journey’s End",
    1,
    ["Sousou no Frieren"],
    52991,
    154587,
    source,
  );
}

export async function runContentSmoke(
  playHls: (url: string) => Promise<{ loaded: boolean; duration: number }>,
) {
  const results: Record<string, unknown> = {};
  const errors: string[] = [];
  const run = async (name: string, action: () => Promise<unknown>) => {
    try {
      results[name] = await action();
    } catch (error) {
      errors.push(
        `${name}: ${error instanceof Error ? error.message : JSON.stringify(error)}`,
      );
    }
  };
  await run("offlineAudioAndFmp4", async () => {
    const url = await invoke<string>("smoke_download_renditions");
    const result = await playHls(url);
    if (!result.loaded || result.duration < 5)
      throw new Error("Saved multi-track fixture did not decode");
    return result;
  });
  await run("anime", async () => {
    const streams = await animeSmokeStreams("auto");
    if (!streams.length) throw new Error("No streams returned");
    const playback = await playHls(streams[0].url);
    if (!playback.loaded || playback.duration < 120)
      throw new Error("No long-form video loaded");
    return {
      streams: streams.map((s) => ({
        audio: s.audio,
        subtitles: s.subtitles?.length ?? 0,
      })),
      loaded: playback.loaded,
      duration: playback.duration,
    };
  });
  await run("manga", async () => {
    const matches = await mangaKatanaSource.search("Frieren");
    const selected =
      matches.find((match) => match.id === "sousou-no-frieren.24578") ??
      matches[0];
    if (!selected) throw new Error("No search match");
    const details = await mangaKatanaSource.getDetails(selected.id);
    const chapter = details.chapters.at(-1);
    if (!chapter) throw new Error("No chapters");
    const pages = await mangaKatanaSource.getContent(chapter.url);
    if (!pages.length) throw new Error("No pages");
    const first = await fetch(
      await createLocalMediaProxyUrl(
        pages[0].imageUrl,
        "https://mangakatana.com/",
      ),
    );
    const blob = await first.blob();
    if (!first.ok || !blob.type.startsWith("image/"))
      throw new Error(
        `Image proxy failed: status ${first.status}, type ${blob.type}, body ${(await blob.text()).slice(0, 200)}`,
      );
    const session = {
      mediaId: "smoke-manga",
      sourceId: selected.id,
      title: details.title,
      chapterUrl: chapter.url,
    };
    await downloadMangaChapter(session);
    const sourceId = decodeURIComponent(
      mangaReaderPath(session).split("/").at(-1)!,
    );
    const offline = await openOnlineManga(sourceId);
    const offlineImage = await fetch(offline.pages[0].imageUrl);
    const offlineBlob = await offlineImage.blob();
    for (const page of offline.pages) URL.revokeObjectURL(page.imageUrl);
    if (!offline.isOffline || offlineBlob.size !== blob.size)
      throw new Error("Saved pages did not reopen");
    return {
      title: details.title,
      chapters: details.chapters.length,
      pages: pages.length,
      imageBytes: blob.size,
      offline: true,
    };
  });
  await run("novel", async () => {
    const matches = await novelBinSource.search("Lord of the Mysteries");
    const selected = matches[0];
    if (!selected) throw new Error("No source match");
    const details = await novelBinSource.getDetails(selected.id);
    if (!details.chapters.length) throw new Error("No chapters");
    const book: NovelBook = {
      id: "smoke-novel",
      title: details.title,
      author: details.author,
      description: null,
      coverUrl: null,
      backdropUrl: null,
      genres: [],
      releaseYear: null,
      chapterCount: details.chapters.length,
      importedAt: null,
    };
    const id = decodeURIComponent(
      novelReaderPath(book, selected.id).split("/").at(-1)!.split("?")[0],
    );
    await downloadNovelChapter(id, 0);
    const offline = await loadOnlineNovel(id, 0);
    if (!offline.chapters[0].paragraphs.length)
      throw new Error("Saved text did not reopen");
    return {
      title: details.title,
      chapters: details.chapters.length,
      paragraphs: offline.chapters[0].paragraphs.length,
      offline: true,
    };
  });
  return { ...results, errors };
}

export async function runNovelBatchSmoke() {
  const { addBatch, batchSnapshot } =
    await import("../features/content/batches");
  const selected = (await novelBinSource.search("Lord of the Mysteries"))[0];
  if (!selected) throw new Error("No novel source");
  const details = await novelBinSource.getDetails(selected.id);
  const book: NovelBook = {
    id: "batch-smoke-novel",
    title: details.title,
    author: details.author,
    description: null,
    coverUrl: null,
    backdropUrl: null,
    genres: [],
    releaseYear: null,
    chapterCount: details.chapters.length,
    importedAt: null,
  };
  const readerId = decodeURIComponent(
    novelReaderPath(book, selected.id).split("/").at(-1)!.split("?")[0],
  );
  await addBatch(
    [0, 1].map((index) => ({
      label: `Batch verification chapter ${index + 1}`,
      payload: { kind: "novel" as const, readerId, index },
    })),
  );
  const deadline = Date.now() + 180000;
  while (
    batchSnapshot().some((task) =>
      ["pending", "working"].includes(task.state),
    ) &&
    Date.now() < deadline
  )
    await new Promise((resolve) => setTimeout(resolve, 100));
  const tasks = batchSnapshot().filter(
    (task) =>
      task.payload.kind === "novel" && task.payload.readerId === readerId,
  );
  if (tasks.length !== 2 || tasks.some((task) => task.state !== "done"))
    throw new Error(
      JSON.stringify(
        tasks.map((task) => ({ state: task.state, error: task.error })),
      ),
    );
  const docs = await Promise.all([
    loadOnlineNovel(readerId, 0),
    loadOnlineNovel(readerId, 1),
  ]);
  return {
    prepared: tasks.length,
    paragraphCounts: docs.map(
      (doc, index) => doc.chapters[index].paragraphs.length,
    ),
    offline: true,
  };
}
