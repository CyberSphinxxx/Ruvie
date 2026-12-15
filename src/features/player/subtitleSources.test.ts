import { afterEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { findSubtitles, loadSubtitle, readSubtitleFile } from "./subtitleSources";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

const signal = new AbortController().signal;
const item = { id: 42, format: "srt", release_name: "Test track", language: "en", duration_s: 94, cues: 80 };
const movie = { mediaType: "movie", id: "777" } as const;
const title = { name: "Sample", media_type: "movie", tmdb_id: 777 };

describe("subtitle sources", () => {
  it("uses the desktop content transport for both IMDb lookup and the selected file", async () => {
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    const request = vi.mocked(invoke)
      .mockResolvedValueOnce(JSON.stringify({ title: { ...title, imdb: "tt1111111" }, subtitles: { items: [item] } }))
      .mockResolvedValueOnce("00:00:05,000 --> 00:00:06,000\nTest");
    const result = await findSubtitles({ ...movie, id: "tt1111111" }, "en", 0, signal);
    const track = await loadSubtitle(result.matches[0], signal);
    expect(track.cues[0].text).toBe("Test");
    expect(request).toHaveBeenNthCalledWith(1, "content_fetch_text", {
      url: "https://api.thesubtitledb.org/v1/by-imdb/tt1111111?client=ruvie&lang=en&limit=40",
      ajax: false, referer: "",
    });
    expect(request).toHaveBeenNthCalledWith(2, "content_fetch_text", {
      url: "https://api.thesubtitledb.org/get/42", ajax: false, referer: "",
    });
  });

  it("ranks full tracks near the video duration and constructs downloads from numeric IDs only", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ title, subtitles: { items: [
        { ...item, id: 1, cues: 4 },
        { ...item, id: 2, duration_s: 86 },
        { ...item, id: 3, language: "fr" },
        { ...item, id: "../test" },
        { ...item, id: 4, format: "zip" },
        { ...item, id: 5, bytes: 6 * 1024 * 1024 },
        { ...item, download_url: "http://localhost/ignore", hearing_impaired: true },
      ] } }))
      .mockResolvedValueOnce(new Response("1\n00:00:03,000 --> 00:00:06,000\n<i>First</i> &amp; second"));
    vi.stubGlobal("fetch", fetch);
    const { matches } = await findSubtitles(movie, "en", 95, signal);
    expect(matches.map(m => m.id)).toEqual([42, 2, 1]);
    expect(matches[0].sdh).toBe(true);
    const track = await loadSubtitle(matches[0], signal);
    expect(track.cues).toEqual([{ startSeconds: 3, endSeconds: 6, text: "First & second" }]);
    expect(fetch.mock.calls[1][0].href).toBe("https://api.thesubtitledb.org/get/42");
    expect(fetch.mock.calls[1][1]).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer" });
  });

  it("only uses the requested episode's lookup, including for specials", async () => {
    const series = { name: "Test Show", media_type: "tv", tmdb_id: 777, imdb: "tt1111111" };
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ title: series, subtitles: { items: [item] },
        seasons: [{ season: 0, episodes: [{ episode: 2, imdb: "tt1234567" }] }] }))
      .mockResolvedValueOnce(Response.json({ title: series, subtitles: { items: [{ ...item, id: 45 }] } }));
    vi.stubGlobal("fetch", fetch);
    const results = await findSubtitles({ mediaType: "tv", id: "777", season: 0, episode: 2 }, "en", 0, signal);
    expect(fetch.mock.calls.map(([url]) => url.pathname)).toEqual(["/v1/by-tmdb/tv/777", "/v1/by-imdb/tt1234567"]);
    expect(results.matches.map(m => m.id)).toEqual([45]);
  });

  it("prefers a similar length web release but keeps camera cuts as a fallback", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({
      title, subtitles: { items: [
        { ...item, id: 1, release_name: "Movie.2026.TELESYNC.x264", duration_s: 8695 },
        { ...item, id: 2, release_name: "Movie.2026.1080p.WEB-DL", duration_s: 8687 },
        { ...item, id: 3, release_name: "Movie.2026.BluRay", duration_s: 8100 },
      ] },
    })));
    const { matches } = await findSubtitles(movie, "en", 8700, signal);
    expect(matches.map(match => match.id)).toEqual([2, 1, 3]);
  });

  it("rejects a mismatched movie, a missing episode and unparseable subtitle content", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ title, subtitles: { items: [item] } }))
      .mockResolvedValueOnce(Response.json({ title: { ...title, media_type: "tv" }, subtitles: { items: [item] } }))
      .mockResolvedValueOnce(new Response("<html>Not a track</html>"));
    vi.stubGlobal("fetch", fetch);
    expect((await findSubtitles({ ...movie, id: "999" }, "en", 0, signal)).matches).toEqual([]);
    expect((await findSubtitles({ mediaType: "tv", id: "777", season: 1, episode: 1 }, "en", 0, signal)).matches).toEqual([]);
    await expect(loadSubtitle({ ...item, release: "Sample", sdh: false, duration: 94 }, signal)).rejects.toThrow();
  });

  it("reads ASS and rejects oversize and untimed files before changing the player", async () => {
    const arrayBuffer = vi.fn().mockResolvedValueOnce(new TextEncoder().encode(
      "[Events]\nFormat: Start, End, Text\nDialogue: 0:00:01.00,0:00:03.00,One\\NTwo",
    ).buffer).mockResolvedValueOnce(new ArrayBuffer(0));
    const file = { name: "sample.ASS", size: 100, arrayBuffer } as unknown as File;
    await expect(readSubtitleFile({ ...file, size: 6000000 })).rejects.toThrow();
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect((await readSubtitleFile(file)).cues[0].text).toBe("One\nTwo");
    await expect(readSubtitleFile(file)).rejects.toThrow();
  });
});
