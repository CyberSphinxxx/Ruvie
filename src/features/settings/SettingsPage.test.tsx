import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SettingsPage } from './SettingsPage';
import {
  DEFAULT_APP_SETTINGS,
  setPlatformAdapterForTesting,
} from '../../platform';
import { browserPlatformAdapter } from '../../platform/browser/adapter';

const renderSettings = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>);

afterEach(() => {
  setPlatformAdapterForTesting(null);
});

describe('SettingsPage Credentials & Visual Theme Gallery (T02.1 / R18–R19)', () => {
  it('explains keyless AniList browsing and lets existing users remove an unused key', async () => {
    const removeCredential = vi.fn().mockResolvedValue({ provider: 'anilist', configured: false });
    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      supportsNativeFeatures: true,
      listCredentials: vi.fn().mockResolvedValue([{ provider: 'anilist', configured: true }]),
      removeCredential,
    });
    renderSettings(<SettingsPage settings={DEFAULT_APP_SETTINGS} onSettingsChanged={vi.fn()} />);
    expect(screen.getAllByText('No setup needed')).toHaveLength(2);
    expect(screen.queryByLabelText('AniList access key')).not.toBeInTheDocument();
    expect(screen.queryByText('Allow searching anime and manga info on AniList')).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove unused AniList key' }));
    await waitFor(() => expect(removeCredential).toHaveBeenCalledWith('anilist'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove unused AniList key' })).not.toBeInTheDocument());
  });

  it('works without key entry and keeps theme preferences working', async () => {
    const updateSettings = vi.fn().mockImplementation(async (settings) => settings);
    const setCredential = vi.fn();
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, supportsNativeFeatures: true, updateSettings, setCredential });
    renderSettings(<SettingsPage settings={DEFAULT_APP_SETTINGS} onSettingsChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Archival Paper/i }));
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith(expect.objectContaining({ theme: 'paper' })));
    expect(screen.queryByLabelText(/access key/i)).not.toBeInTheDocument();
    expect(setCredential).not.toHaveBeenCalled();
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
