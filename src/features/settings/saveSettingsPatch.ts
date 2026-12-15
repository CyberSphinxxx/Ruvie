import type { AppSettings, PlatformAdapter } from "../../platform";

// The platform writes the whole settings object. A change from the title bar
// must wait for any pending edits in Settings, including while it closes.
const pending = new WeakMap<PlatformAdapter, Promise<AppSettings>>();

export function saveSettingsPatch(platform: PlatformAdapter, current: AppSettings, patch: Partial<AppSettings>) {
  const previous = pending.get(platform) ?? Promise.resolve(current);
  const saved = previous.then(settings => platform.updateSettings({ ...settings, ...patch }));
  const settled = saved.catch(() => previous);
  pending.set(platform, settled);
  void settled.then(() => {
    if (pending.get(platform) === settled) pending.delete(platform);
  });
  return saved;
}
