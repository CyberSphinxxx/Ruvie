import { useEffect } from "react";
import { startBatches } from "../content/batches";
import {
  checkFollowing,
  loadFollowing,
} from "./following";
import type { AppSettings } from "../../platform";
export function DiscoveryServices({ settings }: { settings: AppSettings }) {
  useEffect(() => {
    void startBatches().catch(() => {});
    void loadFollowing().catch(() => {});
  }, []);
  useEffect(() => {
    if (settings.titleNotifications === false || settings.incognitoMode) return;
    // Spread automatic checks across devices after launch and reconnection.
    let pending: number | undefined;
    let active = true;
    const run = async () => {
      await checkFollowing().catch(() => {});
      if (active) {
        clearTimeout(pending);
        pending = window.setTimeout(run, 15 * 60 * 1000);
      }
    };
    const schedule = () => {
      clearTimeout(pending);
      if (navigator.onLine) pending = window.setTimeout(run, 5000 + Math.random() * 25000);
    };
    schedule();
    window.addEventListener("online", schedule);
    return () => {
      active = false;
      clearTimeout(pending);
      window.removeEventListener("online", schedule);
    };
  }, [settings.titleNotifications, settings.incognitoMode]);
  return null;
}
