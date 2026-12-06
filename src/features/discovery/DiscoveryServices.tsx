import { useEffect, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { Bell } from "lucide-react";
import { startBatches } from "../content/batches";
import {
  checkFollowing,
  loadFollowing,
  followingSnapshot,
  subscribeFollowing,
} from "./following";
import type { AppSettings } from "../../platform";
export function DiscoveryServices({ settings }: { settings: AppSettings }) {
  const data = useSyncExternalStore(subscribeFollowing, followingSnapshot);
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
  const count = data.notices.filter((n) => !n.read).length;
  return (
    <Link
      className="btn btn-ghost notification-bell"
      to="/following"
      aria-label={`Title updates${count ? `, ${count} unread` : ""}`}
    >
      <Bell size={18} />
      {count > 0 && <span>{count}</span>}
    </Link>
  );
}
