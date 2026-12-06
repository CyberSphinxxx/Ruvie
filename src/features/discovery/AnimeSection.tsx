import { useSyncExternalStore } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { Bell, Compass } from "lucide-react";
import { followingSnapshot, subscribeFollowing } from "./following";

export function AnimeSection() {
  const data = useSyncExternalStore(subscribeFollowing, followingSnapshot);
  const unread = data.notices.filter((notice) => !notice.read).length;
  return (
    <div className="anime-section">
      <nav className="anime-section-nav" aria-label="Anime sections">
        <NavLink to="/anime" end>
          <Compass size={16} aria-hidden="true" />
          Browse
        </NavLink>
        <NavLink to="/anime/updates">
          <Bell size={16} aria-hidden="true" />
          Title updates
          {unread > 0 && (
            <span className="anime-update-count" aria-label={`${unread} unread`}>
              {unread}
            </span>
          )}
        </NavLink>
      </nav>
      <Outlet />
    </div>
  );
}
