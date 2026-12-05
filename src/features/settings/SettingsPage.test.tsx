import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SettingsPage } from './SettingsPage';
import {
  DEFAULT_APP_SETTINGS,
  type PlatformAdapter,
  setPlatformAdapterForTesting,
} from '../../platform';
import { browserPlatformAdapter } from '../../platform/browser/adapter';

const renderSettings = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>);

afterEach(() => {
  setPlatformAdapterForTesting(null);
});

describe('SettingsPage Credentials & Visual Theme Gallery (T02.1 / R18–R19)', () => {
  it('saves catalog key via masked input, clears it after saving, and switches themes', async () => {
    const setCredential = vi.fn().mockResolvedValue({
      provider: 'tmdb',
      configured: true,
      maskedHint: '••••9999',
      lastValidatedAt: null,
      vaultBackend: 'windows-credential-manager',
    });
    const updateSettings = vi.fn().mockImplementation(async (s) => s);
    const onSettingsChanged = vi.fn();

    const mockAdapter: PlatformAdapter = {
      ...browserPlatformAdapter,
      runtime: 'tauri',
      supportsNativeFeatures: true,
      listCredentials: vi.fn().mockResolvedValue([
        {
          provider: 'tmdb',
          configured: false,
          maskedHint: null,
          lastValidatedAt: null,
          vaultBackend: 'windows-credential-manager',
        },
      ]),
      setCredential,
      updateSettings,
    };
    setPlatformAdapterForTesting(mockAdapter);

    renderSettings(
      <SettingsPage settings={DEFAULT_APP_SETTINGS} onSettingsChanged={onSettingsChanged} />,
    );

    // Visual theme gallery switches cleanly across themes
    fireEvent.click(screen.getByRole('button', { name: /Archival Paper/i }));
    await waitFor(() => {
      expect(updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ theme: 'paper' }),
      );
    });

    const input = (await screen.findByLabelText(/The Movie Database \(TMDB\) access key/i)) as HTMLInputElement;
    expect(input.type).toBe('password');

    fireEvent.change(input, { target: { value: 'FAKE_SECRET_TOKEN_9999' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));

    await waitFor(() => {
      expect(setCredential).toHaveBeenCalledWith('tmdb', 'FAKE_SECRET_TOKEN_9999');
    });
    await waitFor(() => expect(input.value).toBe(''));
    expect(await screen.findByText(/Connected \(••••9999\)/i)).toBeInTheDocument();
  });

  it('skips duplicate updater subscriptions when an external updater controller is provided', async () => {
    const getUpdaterStatus = vi.fn().mockResolvedValue({
      configured: false,
      currentVersion: '0.1.0',
      endpoint: null,
      repoSlug: null,
      reason: null,
    });
    const onUpdateProgress = vi.fn().mockResolvedValue(() => {});

    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      runtime: 'tauri',
      supportsNativeFeatures: true,
      listCredentials: vi.fn().mockResolvedValue([]),
      getUpdaterStatus,
      onUpdateProgress,
    });

    renderSettings(
      <SettingsPage
        settings={DEFAULT_APP_SETTINGS}
        onSettingsChanged={vi.fn()}
        updater={{
          state: {
            configStatus: {
              configured: false,
              currentVersion: '0.1.0',
              endpoint: null,
              repoSlug: null,
              reason: null,
            },
            checkResult: null,
            phase: 'not_configured',
            availableVersion: null,
            releaseNotes: null,
            downloadedBytes: 0,
            totalBytes: null,
            errorMessage: null,
            dismissedVersion: null,
          },
          checkNow: vi.fn(),
          installNow: vi.fn(),
          restartNow: vi.fn(),
          dismissBanner: vi.fn(),
        }}
      />,
    );

    await screen.findByText('Settings');
    expect(getUpdaterStatus).not.toHaveBeenCalled();
    expect(onUpdateProgress).not.toHaveBeenCalled();
  });

  it('rolls back settings and clears status banner when updateSettings rejects', async () => {
    const updateSettings = vi.fn().mockRejectedValue(new Error('Disk write error'));
    const onSettingsChanged = vi.fn();

    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      runtime: 'tauri',
      supportsNativeFeatures: true,
      listCredentials: vi.fn().mockResolvedValue([]),
      updateSettings,
    });

    renderSettings(
      <SettingsPage settings={DEFAULT_APP_SETTINGS} onSettingsChanged={onSettingsChanged} />,
    );

    const paperCard = await screen.findByRole('button', { name: /Archival Paper/i });
    const cinemaCard = screen.getByRole('button', { name: /Midnight Cinema/i });
    expect(cinemaCard).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(paperCard);
    expect(await screen.findByText('Disk write error')).toBeInTheDocument();
    expect(cinemaCard).toHaveAttribute('aria-pressed', 'true');
    expect(onSettingsChanged).not.toHaveBeenCalled();
  });
});
