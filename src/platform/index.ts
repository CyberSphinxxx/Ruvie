import { browserPlatformAdapter } from './browser/adapter';
import type { PlatformAdapter } from './contracts';
import { tauriPlatformAdapter } from './tauri/adapter';

export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as Window & { __TAURI_INTERNALS__?: unknown };
  return Boolean(win.__TAURI_INTERNALS__);
}

let overrideAdapter: PlatformAdapter | null = null;

export function setPlatformAdapterForTesting(adapter: PlatformAdapter | null): void {
  overrideAdapter = adapter;
}

export function getPlatform(): PlatformAdapter {
  if (overrideAdapter) return overrideAdapter;
  return isTauriRuntime() ? tauriPlatformAdapter : browserPlatformAdapter;
}

export * from './contracts';
