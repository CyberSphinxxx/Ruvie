import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Bell, ChartNoAxesColumn, Download, EyeOff, FolderDown, HardDrive, History, Menu, Settings,
} from "lucide-react";
import { RuvieMark } from "../components/Icons";
import { batchSnapshot, subscribeBatches } from "../features/content/batches";
import { followingSnapshot, subscribeFollowing } from "../features/discovery/following";
import { matchesBatchTask } from "../features/downloads/downloadFilters";
import { saveSettingsPatch } from "../features/settings/saveSettingsPatch";
import { APP_VERSION } from "../features/updates/releases";
import { getPlatform, type AppSettings } from "../platform";

interface QuickMenuProps {
  disabled: boolean;
  settings: AppSettings;
  onSettingsChanged?: (settings: AppSettings) => void;
  downloadedOnly: boolean;
  onFilterLibrary?: (enabled: boolean) => void;
  activeDownloads: number;
}

function ActivityLinks({ activeDownloads, go }: Pick<QuickMenuProps, "activeDownloads"> & {
  go: (path: string) => void;
}) {
  const tasks = useSyncExternalStore(subscribeBatches, batchSnapshot);
  const { notices } = useSyncExternalStore(subscribeFollowing, followingSnapshot);
  const queued = activeDownloads + tasks.filter(task => matchesBatchTask(task, "active", "all")).length;
  const unread = notices.filter(notice => !notice.read).length;
  return <>
    <button type="button" role="menuitem" tabIndex={-1} onClick={() => go("/downloads")}>
      <Download /><span>Download queue</span>
      {queued > 0 && <span className="quick-count" aria-label={`${queued} active`}>{queued}</span>}
    </button>
    <button type="button" role="menuitem" tabIndex={-1} onClick={() => go("/history")}>
      <History /><span>History</span>
    </button>
    <button type="button" role="menuitem" tabIndex={-1} onClick={() => go("/following")}>
      <Bell /><span>Title updates</span>
      {unread > 0 && <span className="quick-count" aria-label={`${unread} unread`}>{unread}</span>}
    </button>
    <button type="button" role="menuitem" tabIndex={-1} onClick={() => go("/settings/statistics")}>
      <ChartNoAxesColumn /><span>Statistics</span>
    </button>
  </>;
}

export function QuickMenu({ disabled, settings, onSettingsChanged, downloadedOnly, onFilterLibrary, activeDownloads }: QuickMenuProps) {
  const { key } = useLocation();
  const navigate = useNavigate();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const incognito = settings.incognitoMode ?? false;
  const open = openedOn === key && !disabled;
  const startAtEnd = useRef(false);

  useLayoutEffect(() => {
    if (!open) {
      setOpenedOn(null);
      return;
    }
    const buttons = panel.current?.querySelectorAll("button");
    buttons?.[startAtEnd.current ? buttons.length - 1 : 0]?.focus();
  }, [open, key]);

  useEffect(() => {
    if (!open) return;
    const dismiss = () => setOpenedOn(null);
    const outside = (event: Event) => {
      if (event.target instanceof Node && !trigger.current?.contains(event.target) && !panel.current?.contains(event.target)) dismiss();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    window.addEventListener("blur", dismiss);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      window.removeEventListener("blur", dismiss);
    };
  }, [open]);

  function close() {
    setOpenedOn(null);
    trigger.current?.focus({ preventScroll: true });
  }
  function go(path: string) {
    close();
    navigate(path, path === "/downloads" ? { state: { showQueue: true } } : {});
  }
  async function toggleIncognito() {
    if (saving || !onSettingsChanged) return;
    setError(false);
    setSaving(true);
    try {
      onSettingsChanged(await saveSettingsPatch(getPlatform(), settings, { incognitoMode: !incognito }));
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  return <>
    <button ref={trigger} type="button" className="quick-menu-trigger" aria-label="Quick menu"
      aria-expanded={open} aria-haspopup="menu" aria-controls={open ? id : undefined}
      aria-disabled={disabled} tabIndex={disabled ? -1 : 0}
      onClick={() => {
        if (disabled) return;
        startAtEnd.current = false;
        setOpenedOn(open ? null : key);
      }}
      onKeyDown={event => {
        if (disabled || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
        event.preventDefault();
        startAtEnd.current = event.key === "ArrowUp";
        setOpenedOn(key);
      }}>
      <Menu size={17} strokeWidth={1.8} aria-hidden="true" />
    </button>
    {open && <div ref={panel} id={id} className="quick-menu" role="menu" aria-label="Quick menu"
      onKeyDown={event => {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        // Keep menu keys out of the player and reader shortcut handlers.
        event.stopPropagation();
        if (event.key === "Escape") {
          event.preventDefault();
          close();
        } else if (event.key === "Tab") {
          close();
        } else if (["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) {
          event.preventDefault();
          const items = [...event.currentTarget.querySelectorAll("button")];
          const index = items.findIndex(item => item === document.activeElement);
          const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
            : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
          items[next].focus();
        }
      }}>
      <button type="button" role="menuitemcheckbox" tabIndex={-1} aria-checked={downloadedOnly}
        aria-labelledby={id + "-downloaded"} aria-describedby={id + "-library"} aria-disabled={!onFilterLibrary}
        onClick={() => onFilterLibrary?.(!downloadedOnly)}>
        <FolderDown />
        <span><span id={id + "-downloaded"}>Downloaded only</span><small id={id + "-library"}>Show offline titles in Library</small></span>
        <span className="quick-switch" aria-hidden="true" />
      </button>
      <button type="button" role="menuitemcheckbox" tabIndex={-1} aria-checked={incognito}
        aria-labelledby={id + "-incognito"} aria-describedby={id + "-privacy"} aria-disabled={saving || !onSettingsChanged}
        onClick={() => void toggleIncognito()}>
        <EyeOff />
        <span><span id={id + "-incognito"}>Incognito mode</span><small id={id + "-privacy"}>Pause history and Discord sharing</small></span>
        <span className="quick-switch" aria-hidden="true" />
      </button>
      {error && <p role="alert">Couldn’t change Incognito mode. Try again.</p>}
      <div role="separator" />
      <ActivityLinks activeDownloads={activeDownloads} go={go} />
      <div role="separator" />
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => go("/settings/storage")}>
        <HardDrive /><span>Storage</span>
      </button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => go("/settings")}>
        <Settings /><span>Settings</span><kbd aria-hidden="true">Ctrl ,</kbd>
      </button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => go("/settings/credits")}>
        <RuvieMark size={19} /><span>About Ruvie</span><small>v{APP_VERSION}</small>
      </button>
    </div>}
  </>;
}
