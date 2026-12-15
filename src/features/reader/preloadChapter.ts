// A reader owns just one speculative request. Navigation can use a ready
// chapter synchronously or join the request and fall back to a normal open.
export function preloadChapter<Key, Chapter>(key: Key, load: () => Promise<Chapter>) {
  let ready: Chapter | undefined;
  const pending = load().then(chapter => {
    ready = chapter;
    return chapter;
  }).catch(() => undefined);
  return { key, pending, get ready() { return ready; } };
}
