import { isIncognito } from "./privacy";

export function canPrefetch() {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return navigator.onLine && !isIncognito() && !document.hidden && !connection?.saveData &&
    !["slow-2g", "2g"].includes(connection?.effectiveType ?? "");
}
