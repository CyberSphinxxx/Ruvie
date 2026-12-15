import { useSyncExternalStore } from "react";
let incognito = false;
const listeners = new Set<() => void>();
export function isIncognito() {
  return incognito;
}
export function setIncognito(value: boolean) {
  if (incognito === value) return;
  incognito = value;
  window.dispatchEvent(new Event("ruvie:privacy-changed"));
  for (const listener of listeners) listener();
}
export function useIncognito() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, isIncognito);
}
