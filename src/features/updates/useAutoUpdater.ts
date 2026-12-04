import { useCallback, useEffect, useRef, useState } from 'react';
import { humanizeError } from '../../lib/humanize';
import {
  type AppSettings,
  type UpdateCheckResult,
  type UpdateProgressEvent,
  type UpdaterConfigStatus,
  getPlatform,
} from '../../platform';

export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'up_to_date'
  | 'available'
  | 'downloading'
  | 'installing'
  | 'ready'
  | 'not_configured'
  | 'error';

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

export function useAutoUpdater(
  settings: AppSettings,
  options?: { startupDelayMs?: number; enabled?: boolean },
): AutoUpdaterController {
  const platform = getPlatform();
  const enabled = options?.enabled ?? true;
  const startupDelayMs = options?.startupDelayMs ?? 3500;
  const mountedRef = useRef(true);
  const autoInstallRef = useRef(settings.autoInstallUpdates);
  autoInstallRef.current = settings.autoInstallUpdates;
  const installingRef = useRef(false);
  const checkVersionRef = useRef(0);

  const [state, setState] = useState<AutoUpdaterState>({
    configStatus: null,
    checkResult: null,
    phase: 'idle',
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
          phase: status.configured ? prev.phase : 'not_configured',
        }));
      })
      .catch(() => {});

    platform
      .onUpdateProgress((evt: UpdateProgressEvent) => {
        if (!active) return;
        setState((prev) => {
          if (evt.phase === 'started') {
            return {
              ...prev,
              phase: 'downloading',
              availableVersion: evt.version || prev.availableVersion,
              downloadedBytes: 0,
              totalBytes: evt.totalBytes,
              errorMessage: null,
            };
          }
          if (evt.phase === 'progress') {
            return {
              ...prev,
              phase: 'downloading',
              availableVersion: evt.version || prev.availableVersion,
              downloadedBytes: evt.downloadedBytes,
              totalBytes: evt.totalBytes ?? prev.totalBytes,
            };
          }
          if (evt.phase === 'installing') {
            return {
              ...prev,
              phase: 'installing',
              availableVersion: evt.version || prev.availableVersion,
            };
          }
          if (evt.phase === 'ready') {
            return {
              ...prev,
              phase: 'ready',
              availableVersion: evt.version || prev.availableVersion,
            };
          }
          if (evt.phase === 'error') {
            return {
              ...prev,
              phase: 'error',
              errorMessage: evt.message ?? 'Update could not be completed.',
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
        phase: prev.phase === 'ready' ? 'ready' : 'error',
        errorMessage: humanizeError(err).message,
      }));
    }
  }, [platform]);

  const installNow = useCallback(
    async (opts?: { autoRestart?: boolean }) => {
      if (installingRef.current) return;
      installingRef.current = true;
      let installedOk = false;
      setState((prev) => ({
        ...prev,
        phase: 'downloading',
        downloadedBytes: 0,
        totalBytes: null,
        errorMessage: null,
        dismissedVersion: null,
      }));
      try {
        const installed = await platform.installUpdate();
        if (!mountedRef.current) return;
        if (!installed) {
          phaseRef.current = 'up_to_date';
          setState((prev) => ({ ...prev, phase: 'up_to_date' }));
          return;
        }
        installedOk = true;
        phaseRef.current = 'ready';
        setState((prev) => ({ ...prev, phase: 'ready' }));
        const pathname = typeof window !== 'undefined' ? window.location.pathname : '';
        const isActivelyWatchingOrReading =
          pathname.startsWith('/player/') || pathname.startsWith('/novels/read/') || pathname.startsWith('/reader/') || pathname === '/stream' || pathname.startsWith('/stream/');
        if (opts?.autoRestart && !isActivelyWatchingOrReading) {
          await platform.restartForUpdate();
        }
      } catch (err) {
        if (!mountedRef.current) return;
        setState((prev) => ({
          ...prev,
          phase: installedOk ? 'ready' : 'error',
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
        installingRef.current || phaseRef.current === 'ready';
      if (isReadyOrInstalling()) return;
      if (background && typeof navigator !== 'undefined' && !navigator.onLine) {
        return;
      }

      const checkVer = ++checkVersionRef.current;
      if (!background) {
        setState((prev) => ({ ...prev, phase: 'checking', errorMessage: null }));
      }

      try {
        const result = await platform.checkForUpdates();
        if (!mountedRef.current || checkVer !== checkVersionRef.current) return;
        if (isReadyOrInstalling()) return;

        if (result.status === 'not_configured') {
          setState((prev) => ({
            ...prev,
            checkResult: result,
            phase: 'not_configured',
            errorMessage: null,
          }));
          return;
        }

        if (result.status === 'available' && result.version) {
          setState((prev) => ({
            ...prev,
            checkResult: result,
            phase: 'available',
            availableVersion: result.version,
            releaseNotes: result.notes,
            errorMessage: null,
            dismissedVersion: background ? prev.dismissedVersion : null,
          }));

          if (background && autoInstallRef.current) {
            await installNow({ autoRestart: true });
          }
          return;
        }

        setState((prev) => ({
          ...prev,
          checkResult: result,
          phase: 'up_to_date',
          availableVersion: null,
          releaseNotes: null,
          errorMessage: null,
        }));
      } catch (err) {
        if (!mountedRef.current) return;
        // Background startup checks stay silent when offline or unreachable
        if (background) return;
        setState((prev) => ({
          ...prev,
          phase: 'error',
          errorMessage: humanizeError(err).message,
        }));
      }
    },
    [platform, installNow],
  );

  // Automatic background startup check + periodic 6-hour check when enabled on desktop
  useEffect(() => {
    if (!enabled || !platform.supportsNativeFeatures || !settings.autoCheckUpdates) return;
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
