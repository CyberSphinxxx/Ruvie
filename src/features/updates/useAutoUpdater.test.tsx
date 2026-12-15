import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { useAutoUpdater } from './useAutoUpdater';
import { MemoryRouter } from 'react-router-dom';
import { SettingsPage } from '../settings/SettingsPage';
import {
  DEFAULT_APP_SETTINGS,
  type PlatformAdapter,
  type UpdateProgressEvent,
  setPlatformAdapterForTesting,
} from '../../platform';
import { browserPlatformAdapter } from '../../platform/browser/adapter';

afterEach(() => {
  setPlatformAdapterForTesting(null);
  vi.useRealTimers();
});

describe('GitHub Releases Auto-Updater (useAutoUpdater + SettingsPage)', () => {
  it('keeps a session behind Settings safe until the player or reader closes', async () => {
    vi.useFakeTimers();
    window.history.replaceState({}, '', '/settings/statistics');
    const downloadUpdate = vi.fn().mockResolvedValue(true);
    const installUpdate = vi.fn().mockResolvedValue(true);
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, supportsNativeFeatures: true,
      getUpdaterStatus: vi.fn().mockResolvedValue({ configured: true }),
      checkForUpdates: vi.fn().mockResolvedValue({ status: 'available', version: '2.0.0' }),
      downloadUpdate, installUpdate, restartForUpdate: vi.fn() });
    const view = render(<main data-media-active="true" inert />);
    const { result } = renderHook(() => useAutoUpdater(DEFAULT_APP_SETTINGS, { startupDelayMs: 10 }));
    await act(async () => {});
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(result.current.state.phase).toBe('available');
    expect(downloadUpdate).not.toHaveBeenCalled();
    view.rerender(<div className="persistent-playback is-mini" />);
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(installUpdate).not.toHaveBeenCalled();
    view.unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(installUpdate).toHaveBeenCalledOnce();
  });

  it.each(['autoInstallUpdates', 'autoCheckUpdates'] as const)('honors disabling %s during an automatic download', async key => {
    vi.useFakeTimers();
    window.history.replaceState({}, '', '/settings');
    let finish!: (downloaded: boolean) => void;
    const downloadUpdate = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve; }));
    const installUpdate = vi.fn().mockResolvedValue(true);
    const restartForUpdate = vi.fn();
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, supportsNativeFeatures: true,
      getUpdaterStatus: vi.fn().mockResolvedValue({ configured: true }),
      checkForUpdates: vi.fn().mockResolvedValue({ status: 'available', version: '2.0.0' }),
      downloadUpdate, installUpdate, restartForUpdate });
    const { result, rerender } = renderHook(settings => useAutoUpdater(settings, { startupDelayMs: 10 }),
      { initialProps: DEFAULT_APP_SETTINGS });
    await act(async () => {});
    await act(async () => { await vi.advanceTimersByTimeAsync(11); });
    expect(downloadUpdate).toHaveBeenCalledOnce();
    rerender({ ...DEFAULT_APP_SETTINGS, [key]: false });
    await act(async () => { finish(true); });
    expect(installUpdate).not.toHaveBeenCalled();
    expect(restartForUpdate).not.toHaveBeenCalled();
    expect(result.current.state.phase).toBe('available');
    await act(async () => { await result.current.installNow({ autoRestart: true }); });
    expect(downloadUpdate).toHaveBeenCalledOnce();
    expect(installUpdate).toHaveBeenCalledOnce();
    expect(restartForUpdate).toHaveBeenCalledOnce();
  });

  it('does not let the scheduled check replace an in-flight manual check', async () => {
    vi.useFakeTimers();
    let finish!: () => void;
    const checkForUpdates = vi.fn().mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ status: 'up_to_date' });
    })).mockRejectedValue(new Error('offline'));
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, supportsNativeFeatures: true,
      getUpdaterStatus: vi.fn().mockResolvedValue({ configured: true }), checkForUpdates });
    const { result } = renderHook(() => useAutoUpdater(DEFAULT_APP_SETTINGS, { startupDelayMs: 10 }));
    await act(async () => { void result.current.checkNow(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(11); finish(); });
    expect(result.current.state.phase).toBe('up_to_date');
    expect(checkForUpdates).toHaveBeenCalledOnce();
  });

  it('holds a verified download if playback starts during download, then resumes after leaving', async () => {
    vi.useFakeTimers();
    window.history.pushState({}, '', '/settings');
    const installUpdate = vi.fn().mockResolvedValue(true);
    const restartForUpdate = vi.fn().mockResolvedValue(undefined);
    const downloadUpdate = vi.fn().mockImplementationOnce(async () => {
      window.history.pushState({}, '', '/player/film');
      return true;
    }).mockResolvedValue(true);
    const checkForUpdates = vi.fn().mockResolvedValue({ status: 'available', version: '0.2.0', notes: 'A smoother movie night.' });
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, supportsNativeFeatures: true,
      getUpdaterStatus: vi.fn().mockResolvedValue({ configured: true, currentVersion: '0.1.0' }),
      checkForUpdates, downloadUpdate, installUpdate, restartForUpdate });
    const { result } = renderHook(() => useAutoUpdater(DEFAULT_APP_SETTINGS, { startupDelayMs: 10 }));
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(11); });
    expect(downloadUpdate).toHaveBeenCalledOnce();
    expect(installUpdate).not.toHaveBeenCalled();
    expect(result.current.state.phase).toBe('available');
    // Do not replace the cached update or its displayed notes with another check.
    await act(async () => { await result.current.checkNow(); });
    expect(checkForUpdates).toHaveBeenCalledOnce();
    window.history.pushState({}, '', '/settings');
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(installUpdate).toHaveBeenCalledOnce();
    expect(restartForUpdate).toHaveBeenCalledOnce();
    expect(result.current.state.phase).toBe('ready');
  });
  it('checks for updates, streams progress, installs, and restarts on manual or automatic update', async () => {
    let progressCb: ((evt: UpdateProgressEvent) => void) | null = null;
    const restartForUpdate = vi.fn().mockResolvedValue(undefined);
    const installUpdate = vi.fn().mockImplementation(async () => {
      progressCb?.({
        phase: 'started',
        version: '0.2.0',
        downloadedBytes: 0,
        totalBytes: 1000,
        message: null,
      });
      progressCb?.({
        phase: 'progress',
        version: '0.2.0',
        downloadedBytes: 500,
        totalBytes: 1000,
        message: null,
      });
      progressCb?.({
        phase: 'ready',
        version: '0.2.0',
        downloadedBytes: 1000,
        totalBytes: 1000,
        message: null,
      });
      return true;
    });

    const checkForUpdates = vi.fn().mockResolvedValue({
      status: 'available',
      currentVersion: '0.1.0',
      version: '0.2.0',
      publishedAt: '2026-12-03T12:00:00Z',
      notes: 'Faster HLS seeking and new Velvet Theatre polish.',
      endpoint: 'https://github.com/acme/RuvieMoviePlayer/releases/latest/download/latest.json',
      reason: null,
    });

    const mockAdapter: PlatformAdapter = {
      ...browserPlatformAdapter,
      runtime: 'tauri',
      supportsNativeFeatures: true,
      getUpdaterStatus: vi.fn().mockResolvedValue({
        configured: true,
        currentVersion: '0.1.0',
        endpoint: 'https://github.com/acme/RuvieMoviePlayer/releases/latest/download/latest.json',
        repoSlug: 'acme/RuvieMoviePlayer',
        reason: null,
      }),
      checkForUpdates,
      installUpdate,
      downloadUpdate: vi.fn().mockResolvedValue(true),
      restartForUpdate,
      onUpdateProgress: vi.fn().mockImplementation(async (cb) => {
        progressCb = cb;
        return () => {
          progressCb = null;
        };
      }),
    };
    setPlatformAdapterForTesting(mockAdapter);

    render(
      <MemoryRouter>
        <SettingsPage
          settings={{ ...DEFAULT_APP_SETTINGS, autoCheckUpdates: false, autoInstallUpdates: false }}
          onSettingsChanged={() => {}}
        />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/GitHub \(acme\/RuvieMoviePlayer\)/i)).toBeInTheDocument();

    // Check for updates manually -> displays available version & release notes
    fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));
    expect(await screen.findByText(/Faster HLS seeking/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Install v0\.2\.0/i })).toBeInTheDocument();

    // Click Install -> downloads, verifies, installs, and invokes restartForUpdate
    fireEvent.click(screen.getByRole('button', { name: /Install v0\.2\.0/i }));
    await waitFor(() => expect(installUpdate).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(restartForUpdate).toHaveBeenCalledTimes(1));
  });

  it('auto-checks, downloads, installs, and restarts on startup when auto-install is enabled', async () => {
    const restartForUpdate = vi.fn().mockResolvedValue(undefined);
    const installUpdate = vi.fn().mockResolvedValue(true);
    const checkForUpdates = vi.fn().mockResolvedValue({
      status: 'available',
      currentVersion: '0.1.0',
      version: '0.2.0',
      publishedAt: '2026-12-03T12:00:00Z',
      notes: 'Automatic background update.',
      endpoint: 'https://github.com/acme/RuvieMoviePlayer/releases/latest/download/latest.json',
      reason: null,
    });

    const mockAdapter: PlatformAdapter = {
      ...browserPlatformAdapter,
      runtime: 'tauri',
      supportsNativeFeatures: true,
      getUpdaterStatus: vi.fn().mockResolvedValue({
        configured: true,
        currentVersion: '0.1.0',
        endpoint: 'https://github.com/acme/RuvieMoviePlayer/releases/latest/download/latest.json',
        repoSlug: 'acme/RuvieMoviePlayer',
        reason: null,
      }),
      checkForUpdates,
      installUpdate,
      downloadUpdate: vi.fn().mockResolvedValue(true),
      restartForUpdate,
      onUpdateProgress: vi.fn().mockResolvedValue(() => {}),
    };
    setPlatformAdapterForTesting(mockAdapter);

    // Ensure window location is not /player/ or /reader/
    window.history.pushState({}, '', '/settings');

    const { useAutoUpdater } = await import('./useAutoUpdater');
    const Harness = () => {
      const updater = useAutoUpdater(
        { ...DEFAULT_APP_SETTINGS, autoCheckUpdates: true, autoInstallUpdates: true },
        { startupDelayMs: 10 },
      );
      return <div data-testid="phase">{updater.state.phase}</div>;
    };

    render(<Harness />);
    await waitFor(() => expect(checkForUpdates).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(installUpdate).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(restartForUpdate).toHaveBeenCalledTimes(1));
  });

  it.each(['/player/video', '/reader/src-chapter-1', '/novels/read/chapter', '/stream', '/stream/catalog-title'])('defers the entire automatic install during playback or reading at %s', async (path) => {
    const restartForUpdate = vi.fn().mockResolvedValue(undefined);
    const installUpdate = vi.fn().mockResolvedValue(true);
    const checkForUpdates = vi.fn().mockResolvedValue({
      status: 'available',
      currentVersion: '0.1.0',
      version: '0.2.0',
      publishedAt: '2026-12-03T12:00:00Z',
      notes: 'Deferred restart test.',
      endpoint: 'https://github.com/acme/RuvieMoviePlayer/releases/latest/download/latest.json',
      reason: null,
    });

    const mockAdapter: PlatformAdapter = {
      ...browserPlatformAdapter,
      runtime: 'tauri',
      supportsNativeFeatures: true,
      getUpdaterStatus: vi.fn().mockResolvedValue({
        configured: true,
        currentVersion: '0.1.0',
        endpoint: 'https://github.com/acme/RuvieMoviePlayer/releases/latest/download/latest.json',
        repoSlug: 'acme/RuvieMoviePlayer',
        reason: null,
      }),
      checkForUpdates,
      installUpdate,
      downloadUpdate: vi.fn().mockResolvedValue(true),
      restartForUpdate,
      onUpdateProgress: vi.fn().mockResolvedValue(() => {}),
    };
    setPlatformAdapterForTesting(mockAdapter);

    window.history.pushState({}, '', path);
    try {
      const { useAutoUpdater } = await import('./useAutoUpdater');
      const Harness = () => {
        const updater = useAutoUpdater(
          { ...DEFAULT_APP_SETTINGS, autoCheckUpdates: true, autoInstallUpdates: true },
          { startupDelayMs: 10 },
        );
        return <div data-testid="phase">{updater.state.phase}</div>;
      };

      render(<Harness />);
      await waitFor(() => expect(screen.getByTestId('phase')).toHaveTextContent('available'));
      expect(installUpdate).not.toHaveBeenCalled();
      expect(restartForUpdate).not.toHaveBeenCalled();
    } finally {
      window.history.pushState({}, '', '/');
    }
  });

  it('preserves ready phase if restart fails after install and ignores subsequent checks', async () => {
    const restartForUpdate = vi.fn().mockRejectedValue(new Error('Active downloads paused — retry restart'));
    const installUpdate = vi.fn().mockResolvedValue(true);
    const checkForUpdates = vi.fn().mockResolvedValue({
      status: 'up_to_date',
      currentVersion: '0.1.0',
      version: null,
      publishedAt: null,
      notes: null,
      endpoint: null,
      reason: null,
    });

    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      runtime: 'tauri',
      supportsNativeFeatures: true,
      getUpdaterStatus: vi.fn().mockResolvedValue({
        configured: true,
        currentVersion: '0.1.0',
        endpoint: 'https://github.com/acme/RuvieMoviePlayer/releases/latest/download/latest.json',
        repoSlug: 'acme/RuvieMoviePlayer',
        reason: null,
      }),
      checkForUpdates,
      installUpdate,
      downloadUpdate: vi.fn().mockResolvedValue(true),
      restartForUpdate,
      onUpdateProgress: vi.fn().mockResolvedValue(() => {}),
    });

    window.history.pushState({}, '', '/settings');
    const { useAutoUpdater } = await import('./useAutoUpdater');
    const Harness = () => {
      const updater = useAutoUpdater(
        { ...DEFAULT_APP_SETTINGS, autoCheckUpdates: false, autoInstallUpdates: false },
      );
      return (
        <div>
          <div data-testid="phase">{updater.state.phase}</div>
          <div data-testid="err">{updater.state.errorMessage ?? ''}</div>
          <button type="button" onClick={() => void updater.installNow({ autoRestart: true })}>
            install
          </button>
          <button type="button" onClick={() => void updater.checkNow({ background: false })}>
            check
          </button>
        </div>
      );
    };

    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'install' }));
    await waitFor(() => expect(screen.getByTestId('phase')).toHaveTextContent('ready'));
    expect(screen.getByTestId('err')).toHaveTextContent(/Active downloads paused/);

    // Subsequent checkForUpdates calls must be skipped once ready
    fireEvent.click(screen.getByRole('button', { name: 'check' }));
    expect(checkForUpdates).not.toHaveBeenCalled();
    expect(screen.getByTestId('phase')).toHaveTextContent('ready');
    window.history.pushState({}, '', '/');
  });
});
