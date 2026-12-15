import {
  buildEmbedUrl, readPlaybackEvent, readPlayerFailure, STREAM_PROVIDERS, streamServers, validateTarget,
  type StreamProviderId, type StreamTarget,
} from "../features/streaming/providers";

// Exercise each configured embed independently. StreamPage's automatic recovery
// would otherwise let a working fallback mask the result for the chosen server.
export function checkEmbed(provider: StreamProviderId, target: StreamTarget) {
  const frame = document.createElement("iframe");
  frame.src = buildEmbedUrl(provider, target, 0, true, true);
  frame.allow = "autoplay; fullscreen; encrypted-media; picture-in-picture";
  frame.allowFullscreen = true;
  frame.referrerPolicy = "strict-origin-when-cross-origin";
  frame.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;z-index:9999";
  const start = performance.now();
  return new Promise<{ status: string; loaded: boolean; seconds: number; elapsedMs: number }>(resolve => {
    let loaded = false;
    let previous: number | undefined;
    const finish = (status: string) => {
      window.clearTimeout(timer);
      window.removeEventListener("message", message);
      frame.remove();
      resolve({ status, loaded, seconds: previous ?? 0, elapsedMs: Math.round(performance.now() - start) });
    };
    const message = (event: MessageEvent) => {
      if (readPlayerFailure(event, frame.contentWindow, provider)) return finish("missing-media");
      const progress = readPlaybackEvent(event, frame.contentWindow, target, provider);
      if (progress?.status !== "playing") return;
      const advanced = previous !== undefined && progress.position > previous;
      previous = progress.position;
      if (advanced && previous >= 2) finish("playing");
    };
    const timer = window.setTimeout(() => finish("no-progress"), 15000);
    frame.onload = () => { loaded = true; };
    frame.onerror = () => finish("frame-error");
    window.addEventListener("message", message);
    document.body.appendChild(frame);
  });
}

export async function checkProviders(phase: string, errors: string[]) {
  const match = /^providers-(movie|tv)-([1-9]\d{0,11})(?:-([\w-]+))?$/.exec(phase);
  if (!match) throw new Error("Expected a numeric TMDB ID");
  // A single-server run in a new WebView profile also isolates any resume
  // state shared across the different servers on the VidFast origin.
  const servers = streamServers.filter(server => !match[3] || server === match[3]);
  if (!servers.length) throw new Error("Unknown server");
  const target = validateTarget(match[1] === "tv"
    ? { mediaType: "tv", id: match[2], season: 1, episode: 1 }
    : { mediaType: "movie", id: match[2] });
  const results: Record<string, unknown> = {};
  for (const server of servers) {
    const result = await checkEmbed(server, target);
    results[server] = result;
    if (result.status !== "playing") errors.push(server + " " + result.status);
  }
  return results;
}

const wait = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms));
async function find(selector: string, timeout = 8000) {
  const deadline = Date.now() + timeout;
  do {
    const node = document.querySelector<HTMLElement>(selector);
    if (node) return node;
    await wait(100);
  } while (Date.now() < deadline);
  throw new Error("Missing player control");
}

// Opt-in live check. Exercise the download and overlay in the actual player.
// Keep only timing and layout evidence, never dialogue or media in the report.
async function checkSubtitles(position: () => number, errors: string[]) {
  (await find(".stream-subtitle-trigger")).click();
  (await find(".subtitle-search .btn-primary")).click();
  const result = await find(".subtitle-finder [role=status], .subtitle-finder [role=alert]", 25000);
  const search = result.textContent;
  const match = document.querySelector<HTMLButtonElement>(".subtitle-results button");
  if (!match) {
    errors.push("No selectable subtitle match");
    return { search };
  }
  const release = match.title;
  const track = match.querySelector("small")?.textContent;
  match.click();
  const loaded = await find('.subtitle-current [aria-pressed="true"], .subtitle-finder [role=alert]', 25000);
  if (loaded.matches('[role="alert"]')) {
    errors.push("Subtitle download failed");
    return { search, release, track, message: loaded.textContent };
  }
  const offset = document.querySelector(".subtitle-timing strong")?.textContent;
  (await find('.stream-subtitle-drawer [aria-label="Close subtitles"]')).click();
  await find(".stream-subtitle-drawer[hidden]");
  const samples: { positionSeconds: number; characters: number; width: number; height: number }[] = [];
  const deadline = Date.now() + 120000;
  let previous = "";
  while (samples.length < 2 && Date.now() < deadline) {
    await wait(100);
    const cue = document.querySelector<HTMLElement>(".stream-subtitles .player-sub-cue");
    const frame = document.querySelector(".stream-stage iframe")?.getBoundingClientRect();
    const text = cue?.textContent?.trim();
    if (!cue || !frame || !text || text === previous ||
        !cue.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const rect = cue.getBoundingClientRect();
    if (!rect.width || !rect.height || rect.left < frame.left || rect.right > frame.right ||
        rect.top < frame.top || rect.bottom > frame.bottom || rect.top < 0 || rect.bottom > innerHeight) continue;
    const positionSeconds = position();
    if (positionSeconds <= (samples.at(-1)?.positionSeconds ?? 0)) continue;
    samples.push({ positionSeconds, characters: text.length, width: Math.round(rect.width), height: Math.round(rect.height) });
    previous = text;
  }
  if (samples.length < 2) errors.push("Did not see two distinct captions over advancing video");
  return { search, release, track, offset, samples };
}

// Unlike the isolated frame check, exercise the real direct-ID form and
// distinguish a successful fallback from playback on the requested server.
export async function checkMovieRecovery(phase: string, errors: string[]) {
  const match = /^(?:recovery|subtitles)-movie-([1-9]\d{0,11}|tt\d{7,12})-([\w-]+)$/.exec(phase);
  const provider = STREAM_PROVIDERS.find(p => p.id === match?.[2]);
  if (!match || !provider) throw new Error("Unknown recovery test");
  await find(".ruvie-shell");
  history.pushState({}, "", "/stream");
  window.dispatchEvent(new PopStateEvent("popstate"));
  const input = await find(".stream-id input") as HTMLInputElement;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, match[1]);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await wait(100);
  const picker = await find("#stream-server");
  if (picker.textContent?.trim() !== provider.label) {
    picker.click();
    await find('[role="option"]');
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')]
      .find(node => node.textContent?.trim() === provider.label);
    if (!option) throw new Error("Missing server option");
    option.click();
    await wait(100);
  }
  const attempts: string[] = [];
  let active: HTMLIFrameElement | null = null;
  let first: number | undefined;
  let advanced = 0;
  let position = 0;
  let duration = 0;
  const current = () => {
    const frame = document.querySelector<HTMLIFrameElement>(".stream-stage iframe");
    if (!frame) return null;
    const url = new URL(frame.src);
    const server = STREAM_PROVIDERS.find(p => p.origin === url.origin &&
      (!("server" in p) || p.server === url.searchParams.get("server")));
    if (!server) return null;
    if (frame !== active) {
      active = frame;
      first = undefined;
      advanced = 0;
      attempts.push(server.id);
    }
    return { frame, server };
  };
  const onMessage = (event: MessageEvent) => {
    const attempt = current();
    if (!attempt) return;
    const target = { mediaType: "movie" as const, id: input.value };
    const playback = readPlaybackEvent(event, attempt.frame.contentWindow, target, attempt.server.id);
    if (playback?.status === "playing") {
      position = playback.position;
      duration = playback.duration;
      first ??= playback.position;
      advanced = playback.position - first;
    }
  };
  window.addEventListener("message", onMessage);
  try {
    (await find(".stream-open")).click();
    const deadline = Date.now() + 55000;
    while (Date.now() < deadline) {
      const attempt = current();
      if (attempts.length && attempts[0] !== provider.id) throw new Error("Wrong initial server");
      if (attempt && advanced >= 2 && document.querySelector('.watch-status[data-playing="true"]')) {
        const result = { attempts, playing: attempt.server.id, id: input.value, advanced };
        if (!phase.startsWith("subtitles-")) return result;
        const subtitles = await checkSubtitles(() => position, errors);
        if (current()?.frame !== attempt.frame) errors.push("Player changed during subtitle check");
        return { ...result, duration, subtitles, checkedAt: new Date().toISOString() };
      }
      await wait(100);
    }
    errors.push("No confirmed playback in the recovery window");
    return { attempts, playing: null, advanced };
  } finally {
    window.removeEventListener("message", onMessage);
  }
}
