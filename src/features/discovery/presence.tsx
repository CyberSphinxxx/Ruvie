import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime, type AppSettings } from "../../platform";
import { useIncognito } from "../../lib/privacy";
export interface PresenceInfo {
  identity: string;
  title: string;
  kind: "watching" | "reading";
  state: string;
  cover?: string | null;
  active: boolean;
  paused?: boolean;
}
const slots = new Map<symbol, PresenceInfo & { startedAt: number }>();
const listeners = new Set<() => void>();
let connection = "inactive";
function announce() {
  for (const fn of listeners) fn();
}
export function usePresence(info: PresenceInfo) {
  const token = useRef(Symbol());
  const encoded = JSON.stringify(info);
  useEffect(() => {
    const value = JSON.parse(encoded) as PresenceInfo;
    const previous = slots.get(token.current);
    slots.set(token.current, {
      ...value,
      startedAt:
        previous?.identity === value.identity
          ? previous.startedAt
          : Math.floor(Date.now() / 1000),
    });
    announce();
  }, [encoded]);
  useEffect(() => {
    const id = token.current;
    return () => {
      slots.delete(id);
      announce();
    };
  }, []);
}
export function useDiscordStatus() {
  const [status, setStatus] = useState(connection);
  useEffect(() => {
    const listener = () => setStatus(connection);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return status;
}
export function PresenceController({ settings }: { settings: AppSettings }) {
  const incognito = useIncognito();
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let alive = true;
    let busy = false;
    let again = false;
    let last = "";
    let lastAt = 0;
    let lastInteraction = Date.now();
    const interact = () => {
      lastInteraction = Date.now();
    };
    for (const event of ["pointerdown", "keydown", "scroll"])
      window.addEventListener(event, interact, { passive: true });
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const send = async (force = false) => {
      if (busy) {
        again = true;
        return;
      }
      const eligible = [...slots.values()].filter((p) => p.active);
      const selected =
        eligible.find((p) => p.kind === "watching" && !p.paused) ??
        eligible.find((p) => p.kind === "reading") ??
        eligible[0];
      const idle =
        selected &&
        (selected.kind === "reading" || selected.paused) &&
        Date.now() - lastInteraction > 120000;
      const input =
        settings.discordPresenceEnabled && !incognito && selected && !idle
          ? {
              title: selected.title,
              kind: selected.kind,
              state: selected.state,
              cover: selected.cover ?? null,
              startedAt: selected.paused ? null : selected.startedAt,
            }
          : null;
      const key = JSON.stringify(input);
      if (!force && key === last && Date.now() - lastAt < 45000) return;
      busy = true;
      try {
        const status = await invoke<string>("discord_presence", { input });
        if (alive) {
          connection = status;
          announce();
          last = key;
          lastAt = Date.now();
        }
      } catch {
        if (alive) {
          connection = "unavailable";
          announce();
        }
      } finally {
        busy = false;
        if (again && alive) {
          again = false;
          void send();
        }
      }
    };
    const changed = () => {
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => void send(), 1000);
    };
    listeners.add(changed);
    void send(true);
    const timer = setInterval(() => void send(), 15000);
    const hide = () => {
      void invoke("discord_presence", { input: null }).catch(() => {});
    };
    window.addEventListener("pagehide", hide);
    return () => {
      alive = false;
      for (const event of ["pointerdown", "keydown", "scroll"])
        window.removeEventListener(event, interact);
      listeners.delete(changed);
      clearInterval(timer);
      clearTimeout(debounce);
      window.removeEventListener("pagehide", hide);
      void invoke("discord_presence", { input: null }).catch(() => {});
    };
  }, [
    settings.discordPresenceEnabled,
    settings.discordApplicationId,
    incognito,
  ]);
  return null;
}
