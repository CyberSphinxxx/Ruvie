import { useCallback, useEffect, useRef, useState } from "react";
import { humanizeError } from "../../lib/humanize";
import {
  type AppSettings,
  type UpdateCheckResult,
  type UpdateProgressEvent,
  type UpdaterConfigStatus,
  getPlatform,
} from "../../platform";

export type UpdatePhase =
  | "idle"
  | "checking"
  | "up_to_date"
  | "available"
  | "downloading"
  | "installing"
  | "ready"
  | "not_configured"
  | "error";

export interface AutoUpdaterState {
  configStatus: UpdaterConfigStatus | null;
  checkResult: UpdateCheckResult | null;
  phase: UpdatePhase;
  availableVersion: string | null;
  releaseNotes: string | null;
  downloadedBytes: number;
  totalBytes: number | null;
  errorMessage: string | null;
  dismissedVersion: string | null;
}

export interface AutoUpdaterController {
  state: AutoUpdaterState;
  checkNow: (opts?: { background?: boolean }) => Promise<void>;
  installNow: (opts?: { autoRestart?: boolean }) => Promise<void>;
  restartNow: () => Promise<void>;
  dismissBanner: () => void;
}

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours

function isEnjoyingMedia() {
  const path = window.location.pathname;
  // Settings changes the browser URL while keeping the underlying route alive.
  if (document.querySelector('[data-media-active="true"], .persistent-playback.is-mini')) return true;
  return (
    ["/player/", "/reader/", "/novels/read/", "/stream/", "/anime/watch/"].some(
      (prefix) => path.startsWith(prefix),
    ) || path === "/stream"
  );
}

export function useAutoUpdater(
  settings: AppSettings,
  options?: { startupDelayMs?: number; enabled?: boolean },
): AutoUpdaterController {
  const platform = getPlatform();
  const enabled = options?.enabled ?? true;
  const startupDelayMs = options?.startupDelayMs ?? 3500;
  const mountedRef = useRef(true);
  const autoInstallRef = useRef(false);
  autoInstallRef.current = enabled && settings.autoCheckUpdates && settings.autoInstallUpdates;
  const installingRef = useRef(false);
  const downloadedRef = useRef(false);
  const checkVersionRef = useRef(0);
  const checkingRef = useRef(false);

  const [state, setState] = useState<AutoUpdaterState>({
    configStatus: null,
    checkResult: null,
    phase: "idle",
    availableVersion: null,
    releaseNotes: null,
    downloadedBytes: 0,
    totalBytes: null,
    errorMessage: null,
    dismissedVersion: null,
  });
  const phaseRef = useRef<UpdatePhase>(state.phase);
  phaseRef.current = state.phase;

  useEffect(() => {
    mountedRef.current = true;
    if (!enabled) {
      return () => {
        mountedRef.current = false;
      };
    }
    let active = true;
    let unlisten: (() => void) | null = null;

    platform
      .getUpdaterStatus()
      .then((status) => {
        if (!active) return;
        setState((prev) => ({
          ...prev,
          configStatus: status,
          phase: status.configured ? prev.phase : "not_configured",
        }));
      })
      .catch(() => {});

    platform
      .onUpdateProgress((evt: UpdateProgressEvent) => {
        if (!active) return;
        setState((prev) => {
          if (evt.phase === "started") {
            return {
              ...prev,
              phase: "downloading",
              availableVersion: evt.version || prev.availableVersion,
              downloadedBytes: 0,
              totalBytes: evt.totalBytes,
              errorMessage: null,
            };
          }
          if (evt.phase === "progress") {
            return {
              ...prev,
              phase: "downloading",
              availableVersion: evt.version || prev.availableVersion,
              downloadedBytes: evt.downloadedBytes,
              totalBytes: evt.totalBytes ?? prev.totalBytes,
            };
          }
          if (evt.phase === "installing") {
            return {
              ...prev,
              phase: "installing",
              availableVersion: evt.version || prev.availableVersion,
            };
          }
          if (evt.phase === "ready") {
            return {
              ...prev,
              phase: "ready",
              availableVersion: evt.version || prev.availableVersion,
            };
          }
          if (evt.phase === "error") {
            return {
              ...prev,
              phase: "error",
              errorMessage: evt.message ?? "Update could not be completed.",
            };
          }
          return prev;
        });
      })
      .then((fn) => {
        if (!active) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});

    return () => {
      active = false;
      mountedRef.current = false;
      if (unlisten) unlisten();
    };
  }, [platform, enabled]);

  const restartNow = useCallback(async () => {
    try {
      await platform.restartForUpdate();
    } catch (err) {
      if (!mountedRef.current) return;
      setState((prev) => ({
        ...prev,
        phase: prev.phase === "ready" ? "ready" : "error",
        errorMessage: humanizeError(err).message,
      }));
    }
  }, [platform]);

  const installNow = useCallback(
    async (opts?: { autoRestart?: boolean; background?: boolean }) => {
      if (installingRef.current || phaseRef.current === "ready") return;
      // Windows installers exit the app during install, before restartNow can run.
      // Defer the entire automatic install while someone is watching or reading.
      const shouldDefer = () =>
        (opts?.background && !autoInstallRef.current) || (opts?.autoRestart && isEnjoyingMedia());
      if (shouldDefer()) return;
      installingRef.current = true;
      let installedOk = false;
      setState((prev) => ({
        ...prev,
        phase: "downloading",
        downloadedBytes: 0,
        totalBytes: null,
        errorMessage: null,
        dismissedVersion: null,
      }));
      try {
        const downloaded = downloadedRef.current || await platform.downloadUpdate();
        if (!mountedRef.current) return;
        if (!downloaded) {
          phaseRef.current = "up_to_date";
          setState((prev) => ({ ...prev, phase: "up_to_date" }));
          return;
        }
        downloadedRef.current = true;
        if (shouldDefer()) {
          phaseRef.current = "available";
          setState((prev) => ({ ...prev, phase: "available" }));
          return;
        }
        downloadedRef.current = false;
        const installed = await platform.installUpdate();
        if (!mountedRef.current) return;
        if (!installed) {
          phaseRef.current = "up_to_date";
          setState((prev) => ({ ...prev, phase: "up_to_date" }));
          return;
        }
        installedOk = true;
        phaseRef.current = "ready";
        setState((prev) => ({ ...prev, phase: "ready" }));
        if (opts?.autoRestart && !shouldDefer()) {
          await platform.restartForUpdate();
        }
      } catch (err) {
        if (!mountedRef.current) return;
        setState((prev) => ({
          ...prev,
          phase: installedOk ? "ready" : "error",
          errorMessage: humanizeError(err).message,
        }));
      } finally {
        installingRef.current = false;
      }
    },
    [platform],
  );

  const checkNow = useCallback(
    async (opts?: { background?: boolean }) => {
      const background = Boolean(opts?.background);
      const isReadyOrInstalling = () =>
        installingRef.current ||
        downloadedRef.current ||
        phaseRef.current === "ready";
      if (isReadyOrInstalling() || (background && checkingRef.current)) return;
      if (background && typeof navigator !== "undefined" && !navigator.onLine) {
        return;
      }

      const checkVer = ++checkVersionRef.current;
      checkingRef.current = true;
      if (!background) {
        setState((prev) => ({
          ...prev,
          phase: "checking",
          errorMessage: null,
        }));
      }

      try {
        const result = await platform.checkForUpdates();
        if (!mountedRef.current || checkVer !== checkVersionRef.current) return;
        if (isReadyOrInstalling()) return;

        if (result.status === "not_configured") {
          setState((prev) => ({
            ...prev,
            checkResult: result,
            phase: "not_configured",
            errorMessage: null,
          }));
          return;
        }

        if (result.status === "available" && result.version) {
          setState((prev) => ({
            ...prev,
            checkResult: result,
            phase: "available",
            availableVersion: result.version,
            releaseNotes: result.notes,
            errorMessage: null,
            dismissedVersion: background ? prev.dismissedVersion : null,
          }));

          if (background && autoInstallRef.current) {
            await installNow({ autoRestart: true, background: true });
          }
          return;
        }

        setState((prev) => ({
          ...prev,
          checkResult: result,
          phase: "up_to_date",
          availableVersion: null,
          releaseNotes: null,
          errorMessage: null,
        }));
      } catch (err) {
        if (!mountedRef.current || checkVer !== checkVersionRef.current || isReadyOrInstalling()) return;
        // Background startup checks stay silent when offline or unreachable
        if (background) return;
        setState((prev) => ({
          ...prev,
          phase: "error",
          errorMessage: humanizeError(err).message,
        }));
      } finally {
        if (checkVer === checkVersionRef.current) checkingRef.current = false;
      }
    },
    [platform, installNow],
  );

  // Automatic background startup check + periodic 6-hour check when enabled on desktop
  useEffect(() => {
    if (
      !enabled ||
      !platform.supportsNativeFeatures ||
      !settings.autoCheckUpdates
    )
      return;
    if (!state.configStatus?.configured) return;

    const timer = window.setTimeout(() => {
      void checkNow({ background: true });
    }, startupDelayMs);

    const interval = window.setInterval(() => {
      void checkNow({ background: true });
    }, CHECK_INTERVAL_MS);

    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
    };
  }, [
    enabled,
    platform.supportsNativeFeatures,
    settings.autoCheckUpdates,
    state.configStatus?.configured,
    startupDelayMs,
    checkNow,
  ]);

  useEffect(() => {
    if (
      !enabled ||
      !platform.supportsNativeFeatures ||
      !settings.autoCheckUpdates ||
      !settings.autoInstallUpdates
    )
      return;
    const resume = window.setInterval(() => {
      if (phaseRef.current === "available" && !isEnjoyingMedia()) {
        void installNow({ autoRestart: true, background: true });
      }
    }, 30_000);
    return () => window.clearInterval(resume);
  }, [
    enabled,
    platform.supportsNativeFeatures,
    settings.autoCheckUpdates,
    settings.autoInstallUpdates,
    installNow,
  ]);

  const dismissBanner = useCallback(() => {
    setState((prev) => ({
      ...prev,
      dismissedVersion: prev.availableVersion,
    }));
  }, []);

  return {
    state,
    checkNow,
    installNow,
    restartNow,
    dismissBanner,
  };
}
