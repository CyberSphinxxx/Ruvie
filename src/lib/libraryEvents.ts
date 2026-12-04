import type { LibraryEntry } from "../platform";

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
