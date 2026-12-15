/** Disposable metadata only. Media payloads, credentials and stream URLs stay outside this cache. */
interface Entry {
  value?: unknown;
  updated: number;
  generation: number;
  pending?: Promise<unknown>;
}
export class ResourceCache {
  private entries = new Map<string, Entry>();
  constructor(private readonly limit = 80) {}
  snapshot<T>(key: string, maxAge?: number): T | undefined {
    const entry = this.entries.get(key);
    if (entry && maxAge !== undefined && (!entry.updated || Date.now() - entry.updated >= maxAge)) return;
    if (entry) { this.entries.delete(key); this.entries.set(key, entry); }
    return entry?.value as T | undefined;
  }
  seed<T>(key: string, value: T, updated = Date.now()) {
    const entry = this.entries.get(key);
    if (entry?.pending) return;
    this.entries.delete(key);
    this.entries.set(key, { value, updated, generation: 0 });
    this.trim();
  }
  private trim() {
    for (const [oldKey, old] of this.entries) {
      if (this.entries.size <= this.limit) break;
      if (!old.pending) this.entries.delete(oldKey);
    }
  }
  invalidate(prefix = "") {
    for (const [key, entry] of this.entries) {
      if (!key.startsWith(prefix)) continue;
      entry.generation++;
      entry.updated = 0;
      entry.pending = undefined;
    }
  }
  clear() { this.invalidate(); this.entries.clear(); }
  load<T>(key: string, loader: () => Promise<T>, ttl = 15_000, refresh = false): Promise<T> {
    let entry = this.entries.get(key);
    if (entry?.pending) return entry.pending as Promise<T>;
    if (entry?.value !== undefined && !refresh && Date.now() - entry.updated < ttl)
      return Promise.resolve(entry.value as T);
    if (!entry) { entry = { updated: 0, generation: 0 }; this.entries.set(key, entry); }
    const target = entry;
    const generation = target.generation;
    const request = Promise.resolve().then(loader).then(value => {
      if (target.generation === generation) {
        target.value = value;
        target.updated = Date.now();
      }
      return value;
    }).finally(() => {
      if (target.pending === request) target.pending = undefined;
      this.trim();
    });
    target.pending = request;
    return request;
  }
}
let scopes = new WeakMap<object, ResourceCache>();
let publicScopes = new WeakMap<object, ResourceCache>();
function cacheFor(map: WeakMap<object, ResourceCache>, scope: object) {
  let cache = map.get(scope);
  if (!cache) { cache = new ResourceCache(); map.set(scope, cache); }
  return cache;
}
export function resources(scope: object) { return cacheFor(scopes, scope); }
// Public landing pages survive watchlist and reading progress changes.
export function publicResources(scope: object) { return cacheFor(publicScopes, scope); }
// High-volume metadata gets its own eviction budget, with the same privacy
// and catalog lifetime as the public landing pages.
export function publicCache(limit: number) {
  const caches = new WeakMap<ResourceCache, ResourceCache>();
  return (platform: object) => {
    const scope = publicResources(platform);
    let cache = caches.get(scope);
    if (!cache) { cache = new ResourceCache(limit); caches.set(scope, cache); }
    return cache;
  };
}
function clearLocalResources() { scopes = new WeakMap(); }
export function clearResourceScopes() { clearLocalResources(); publicScopes = new WeakMap(); }

// Mutation notifications also cover pages which are currently unmounted.
if (typeof window !== "undefined") {
  window.addEventListener("ruvie:library-change", clearLocalResources);
  window.addEventListener("ruvie:offline-changed", clearLocalResources);
  window.addEventListener("ruvie:privacy-changed", clearResourceScopes);
  window.addEventListener("ruvie:catalog-change", clearResourceScopes);
  window.addEventListener("ruvie:cache-cleared", clearResourceScopes);
}
