import { afterEach, describe, expect, it, vi } from "vitest";
import { getText, getJson, createLocalMediaProxyUrl } from "./transport";
import { mangaKatanaSource } from "./sources/mangakatana";
import {
  getLocalHiAnimeStreams,
  isSafeLocalHiAnimeTitleMatch,
} from "./sources/hianime";
import { paragraphsFromHtml } from "./online";
vi.mock("./transport", () => ({
  getText: vi.fn(),
  getJson: vi.fn(),
  createLocalMediaProxyUrl: vi.fn(async (url: string) => "proxy:" + url),
}));
afterEach(() => vi.clearAllMocks());
describe("provider content boundaries", () => {
  it("prefers the main manga over an identically named side story", async () => {
    vi.mocked(getText).mockResolvedValue(
      `<div id="book_list"><div class="item"><h3 class="title"><a href="https://mangakatana.com/manga/frieren-side.1">Frieren: Another Story</a></h3><span class="chapter"><a>Chapter 1</a></span></div><div class="item"><h3 class="title"><a href="https://mangakatana.com/manga/sousou-no-frieren.2">Sousou no Frieren</a></h3><span class="chapter"><a>Chapter 140</a></span></div></div>`,
    );
    const results = await mangaKatanaSource.search("Frieren");
    expect(results[0].id).toBe("sousou-no-frieren.2");
  });
  it("reads page URLs without executing provider scripts", async () => {
    vi.mocked(getText).mockResolvedValue(
      `<script>throw new Error('must not run');var thzq=['https://images.example/one.jpg','https://images.example/two.jpg'];</script>`,
    );
    const pages = await mangaKatanaSource.getContent(
      "https://mangakatana.com/manga/test/c1",
    );
    expect(pages.map((page) => page.pageNumber)).toEqual([1, 2]);
    expect(pages[1].imageUrl).toBe("https://images.example/two.jpg");
  });
  it("preserves distinct sub and dub subtitles and original downloadable addresses", async () => {
    vi.mocked(getText).mockImplementation(async (url) => {
      if (url.endsWith(".vtt"))
        return "WEBVTT\n\n00:00.000 --> 00:01.000\nHello";
      const audio = url.endsWith("/dub") ? "dub" : "sub";
      const text = JSON.stringify({
        src: `https://video.example/${audio}/master.m3u8`,
        subtitles: [{ src: `https://subs.example/${audio}.vtt`, lang: "en" }],
      });
      const key = new TextEncoder().encode("otaku-embed-v1");
      const bytes = new TextEncoder()
        .encode(text)
        .map((byte, index) => byte ^ key[index % key.length]);
      return `window.__P="${btoa(String.fromCharCode(...bytes))}"`;
    });
    const streams = await getLocalHiAnimeStreams("Example", 1, [], 42);
    expect(streams).toHaveLength(2);
    expect(streams[0].directUrl).toBe("https://video.example/sub/master.m3u8");
    expect(streams[1].subtitles?.[0].url).toBe(
      "proxy:https://subs.example/dub.vtt",
    );
    expect(createLocalMediaProxyUrl).toHaveBeenCalled();
    expect(getJson).not.toHaveBeenCalled();
  });
  it("does not substitute another anime season or execute novel markup", () => {
    expect(isSafeLocalHiAnimeTitleMatch("Example Season 2", "Example")).toBe(
      false,
    );
    expect(
      paragraphsFromHtml(
        '<script>bad()</script><p>Hello <strong>world</strong>.</p><iframe src="https://bad.example"></iframe><p>Next.</p>',
      ),
    ).toEqual(["Hello world.", "Next."]);
  });
});
