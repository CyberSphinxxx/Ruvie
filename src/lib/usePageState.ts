import { useEffect, useState } from "react";

let scopes = new WeakMap<object, Map<string, unknown>>();
if (typeof window !== "undefined") window.addEventListener("ruvie:privacy-changed", () => { scopes = new WeakMap(); });

/** Retain small UI preferences across route unmounts without retaining page trees. */
export function usePageState<T>(scope: object, key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    const saved = scopes.get(scope);
    return saved?.has(key) ? saved.get(key) as T : initial;
  });
  useEffect(() => {
    let saved = scopes.get(scope);
    if (!saved) { saved = new Map(); scopes.set(scope, saved); }
    saved.set(key, value);
    if (saved.size > 30) saved.delete(saved.keys().next().value!);
  }, [scope, key, value]);
  return [value, setValue] as const;
}
