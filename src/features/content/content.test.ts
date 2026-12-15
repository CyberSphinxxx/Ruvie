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
afterEach(() => {
  vi.resetAllMocks();
  vi.mocked(createLocalMediaProxyUrl).mockImplementation(async (url) => 'proxy:' + url);
});
describe("provider content boundaries", () => {
  it('tries the next anime server when the preferred embed is unavailable', async () => {
    vi.mocked(getText).mockImplementation(async (url) => {
      if (url.includes('/search')) return '<div class="film-detail"><div class="film-name"><a href="/example-42">Example</a></div></div>';
      if (url.includes('failed.example')) throw new Error('Server unavailable');
      const text = JSON.stringify({ src: 'https://video.example/backup.m3u8', subtitles: [{ src: 'https://subs.example/broken.vtt', lang: 'en' }] });
      const key = new TextEncoder().encode('otaku-embed-v1');
      const bytes = new TextEncoder().encode(text).map((byte, index) => byte ^ key[index % key.length]);
      return `window.__P="${btoa(String.fromCharCode(...bytes))}"`;
    });
    vi.mocked(getJson).mockImplementation(async (url) => ({ html: url.includes('/list/')
      ? '<a class="ep-item" data-number="1" data-id="ep1"></a>'
      : `<div class="server-item" data-type="sub" data-server-name="Zoko" data-hash="${btoa('https://failed.example/embed')}"></div><div class="server-item" data-type="sub" data-server-name="Backup" data-hash="${btoa('https://backup.example/embed')}"></div>` }));
    vi.mocked(createLocalMediaProxyUrl).mockImplementation(async (url) => {
      if (url.endsWith('.vtt')) throw new Error('Subtitle unavailable');
      return 'proxy:' + url;
    });
    const streams = await getLocalHiAnimeStreams('Example', 1, [], 42, undefined, 'hianime');
    expect(streams).toHaveLength(1);
    expect(streams[0].directUrl).toBe('https://video.example/backup.m3u8');
    expect(streams[0].subtitles).toEqual([]);
    expect(getText).not.toHaveBeenCalledWith(expect.stringContaining('/stream/mal/'), expect.anything());
  });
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
    let finishDub!: () => void;
    const waitingForDub = new Promise<void>(resolve => { finishDub = resolve; });
    vi.mocked(getText).mockImplementation(async (url) => {
      if (url.endsWith(".vtt"))
        return "WEBVTT\n\n00:00.000 --> 00:01.000\nHello";
      const audio = url.endsWith("/dub") ? "dub" : "sub";
      if (audio === "dub") await waitingForDub;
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
    const ready = vi.fn();
    const pending = getLocalHiAnimeStreams("Example", 1, [], 42, undefined, "auto", ready);
    await vi.waitFor(() => expect(ready).toHaveBeenCalledOnce());
    finishDub();
    const streams = await pending;
    expect(ready.mock.calls[0][0]).toBe(streams[0]);
    expect(streams).toHaveLength(2);
    expect(streams[0].directUrl).toBe("https://video.example/sub/master.m3u8");
    expect(streams[1].subtitles?.[0].url).toBe(
      "proxy:https://subs.example/dub.vtt",
    );
    expect(getText).toHaveBeenCalledTimes(2);
    expect(getText).not.toHaveBeenCalledWith(expect.stringContaining(".vtt"), expect.anything());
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
