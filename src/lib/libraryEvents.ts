import type { LibraryEntry } from "../platform";
import { useSyncExternalStore } from "react";

// A backup can change many entries, playlists and progress records at once.
// Settings leaves the underlying page mounted, so it needs a fresh read.
const restored = "ruvie:library-restored";
let restoreVersion = 0;
export const libraryRestoreVersion = () => restoreVersion;
function subscribeToRestore(listener: () => void) {
  window.addEventListener(restored, listener);
  return () => window.removeEventListener(restored, listener);
}
export function useLibraryRestoreVersion() {
  return useSyncExternalStore(subscribeToRestore, libraryRestoreVersion);
}
export function announceLibraryRestore() {
  restoreVersion++;
  window.dispatchEvent(new Event(restored));
}

export const LIBRARY_CHANGE = "ruvie:library-change";
export interface LibraryChange {
  mediaItemId: string;
  entry: LibraryEntry | null;
}
export function announceLibraryChange(
  mediaItemId: string,
  entry: LibraryEntry | null,
) {
  window.dispatchEvent(
    new CustomEvent<LibraryChange>(LIBRARY_CHANGE, {
      detail: { mediaItemId, entry },
    }),
  );
}
