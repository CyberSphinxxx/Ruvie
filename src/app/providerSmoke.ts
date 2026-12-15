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

// Unlike the isolated frame check, exercise the real direct-ID form and
// distinguish a successful fallback from playback on the requested server.
export async function checkMovieRecovery(phase: string, errors: string[]) {
  const match = /^recovery-movie-([1-9]\d{0,11}|tt\d{7,12})-([\w-]+)$/.exec(phase);
  const provider = STREAM_PROVIDERS.find(p => p.id === match?.[2]);
  if (!match || !provider) throw new Error("Unknown recovery test");
  const wait = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms));
  const find = async (selector: string) => {
    const deadline = Date.now() + 8000;
    do {
      const node = document.querySelector<HTMLElement>(selector);
      if (node) return node;
      await wait(100);
    } while (Date.now() < deadline);
    throw new Error("Missing player control");
  };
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
        return { attempts, playing: attempt.server.id, id: input.value, advanced };
      }
      await wait(100);
    }
    errors.push("No confirmed playback in the recovery window");
    return { attempts, playing: null, advanced };
  } finally {
    window.removeEventListener("message", onMessage);
  }
}
