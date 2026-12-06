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
    const check = () => void checkFollowing().catch(() => {});
    check();
    const timer = setInterval(check, 15 * 60 * 1000);
    window.addEventListener("online", check);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", check);
    };
  }, [settings.titleNotifications, settings.incognitoMode]);
  return null;
}
