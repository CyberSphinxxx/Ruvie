import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SettingsPage } from './SettingsPage';
import { LibraryPage } from '../library/LibraryPage';
import { useSavedMediaIds } from '../library/useSavedMediaIds';
import {
  DEFAULT_APP_SETTINGS,
  setPlatformAdapterForTesting,
} from '../../platform';
import { browserPlatformAdapter } from '../../platform/browser/adapter';
import { openUrl } from '@tauri-apps/plugin-opener';
import capabilities from '../../../src-tauri/capabilities/default.json';

vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn().mockResolvedValue(undefined) }));

const renderSettings = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>);

afterEach(() => {
  setPlatformAdapterForTesting(null);
});

describe('SettingsPage Credentials & Visual Theme Gallery (T02.1 / R18–R19)', () => {
  it('refreshes a mounted library and its saved badges only after a successful restore', async () => {
    const listLibraryEntries = vi.fn().mockResolvedValueOnce([]).mockResolvedValue([{
      item: { id: 'book', title: 'Restored story', kind: 'manga', genres: [], origin: 'local' },
      entry: { mediaItemId: 'book', status: 'planned', isFavorite: false, updatedAt: '2026-12-14' },
    }]);
    const importLibraryJson = vi.fn().mockRejectedValueOnce(new Error('Invalid backup')).mockResolvedValue({
      mediaItemsImported: 1, libraryEntriesImported: 1, playlistsImported: 0,
    });
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, supportsNativeFeatures: true,
      listLibraryEntries, listPlaylists: vi.fn().mockResolvedValue([]), importLibraryJson });
    function Badge() {
      const { savedIds, loaded } = useSavedMediaIds();
      return <span>{!loaded ? 'Loading badges' : savedIds.has('book') ? 'Saved badge' : 'Unsaved badge'}</span>;
    }
    renderSettings(<><LibraryPage /><Badge /><SettingsPage category="backup" settings={DEFAULT_APP_SETTINGS} onSettingsChanged={vi.fn()} /></>);
    await screen.findByText('Unsaved badge');
    const input = screen.getByLabelText('Backup text');
    fireEvent.change(input, { target: { value: '{bad}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Restore backup' }));
    const alert = await screen.findByRole('alert');
    expect(alert.querySelector('[data-reaction]')).toHaveAttribute('data-reaction', 'worried');
    expect(input).toHaveValue('{bad}');
    expect(listLibraryEntries).toHaveBeenCalledOnce();
    fireEvent.change(input, { target: { value: '{}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Restore backup' }));
    await screen.findByText("I restored 1 title, 1 saved item, and 0 playlists.");
    expect(await screen.findByRole('heading', { name: 'Restored story' })).toBeVisible();
    expect(screen.getByText('Saved badge')).toBeVisible();
    expect(listLibraryEntries).toHaveBeenCalledTimes(2);
  });

  it('links the developer and project using approved desktop URLs', async () => {
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, runtime: 'tauri' });
    renderSettings(<SettingsPage category="credits" settings={DEFAULT_APP_SETTINGS} onSettingsChanged={vi.fn()} />);
    expect(screen.getByText('John Lemar L. Gonzales')).toBeInTheDocument();
    expect(screen.queryByText(/Yorumi|Sumagang|MIT License/i)).not.toBeInTheDocument();
    const permission = capabilities.permissions.find(p => typeof p === 'object' && p.identifier === 'opener:allow-open-url');
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(3);
    for (const link of links) {
      const url = link.getAttribute('href');
      expect(permission).toMatchObject({ allow: expect.arrayContaining([{ url }]) });
      fireEvent.click(link);
      expect(openUrl).toHaveBeenCalledWith(url);
    }
    await screen.findByRole('link', { name: /GitHub profile.*CyberSphinxxx/ });
  });

  it('persists reading defaults together when changed in quick succession', async () => {
    const updateSettings = vi.fn().mockImplementation(async settings => settings);
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, updateSettings });
    renderSettings(<SettingsPage category="reading" settings={DEFAULT_APP_SETTINGS} onSettingsChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Show page numbers' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Skip finished chapters' }));
    await waitFor(() => expect(updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({
      readerShowPageNumber: false, readerSkipReadChapters: true,
    })));
  });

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

  it('starts with ambient light on and saves the appearance switch in both directions', async () => {
    const updateSettings = vi.fn(async settings => settings);
    const onSettingsChanged = vi.fn();
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, updateSettings });
    renderSettings(<SettingsPage category="appearance" settings={DEFAULT_APP_SETTINGS} onSettingsChanged={onSettingsChanged} />);
    const light = screen.getByRole('switch', { name: 'Ambient light' });
    expect(light).toBeChecked();
    for (const ambientLight of [false, true]) {
      fireEvent.click(light);
      await waitFor(() => expect(onSettingsChanged).toHaveBeenLastCalledWith({ ...DEFAULT_APP_SETTINGS, ambientLight }));
      expect(updateSettings).toHaveBeenLastCalledWith({ ...DEFAULT_APP_SETTINGS, ambientLight });
    }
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

  it('only switches to a personal TMDB token after validation and returns to keyless mode on removal', async () => {
    const testCredential = vi.fn().mockResolvedValueOnce({valid:false,message:'Invalid token'}).mockResolvedValue({valid:true,message:'Verified'});
    const setCredential = vi.fn().mockResolvedValue({provider:'tmdb',configured:true,directCatalog:true});
    const removeCredential = vi.fn().mockResolvedValue({provider:'tmdb',configured:false});
    const clearCatalogCache = vi.fn().mockResolvedValue(undefined);
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, supportsNativeFeatures:true,
      testCredential, setCredential, removeCredential, clearCatalogCache });
    renderSettings(<SettingsPage category="catalogs" settings={DEFAULT_APP_SETTINGS} onSettingsChanged={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button',{name:'Use a personal TMDB token'}));
    const field = screen.getByLabelText(/TMDB.*access key/i);
    fireEvent.change(field,{target:{value:'invalid'}});
    fireEvent.click(screen.getByRole('button',{name:'Save key'}));
    expect(await screen.findByText('Invalid token')).toBeVisible();
    expect(setCredential).not.toHaveBeenCalled();
    fireEvent.change(field,{target:{value:'new-test-token'}});
    fireEvent.click(screen.getByRole('button',{name:'Save key'}));
    expect(await screen.findByText('Using TMDB')).toBeVisible();
    expect(field).toHaveValue('');
    expect(setCredential).toHaveBeenCalledWith('tmdb','new-test-token');
    fireEvent.click(screen.getByRole('button',{name:/Remove.*TMDB.*key/}));
    expect(await screen.findByRole('button',{name:'Use a personal TMDB token'})).toBeVisible();
    expect(removeCredential).toHaveBeenCalledWith('tmdb');
    const cleared = vi.fn();
    window.addEventListener('ruvie:cache-cleared', cleared, {once:true});
    fireEvent.click(screen.getByRole('button',{name:'Clear catalog cache'}));
    await waitFor(() => expect(cleared).toHaveBeenCalledOnce());
    expect(clearCatalogCache).toHaveBeenCalledOnce();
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
    const defaultCard = screen.getByRole('button', { name: /^Default\b/ });
    expect(defaultCard).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(paperCard);
    expect(await screen.findByText('Disk write error')).toBeInTheDocument();
    expect(defaultCard).toHaveAttribute('aria-pressed', 'true');
    expect(onSettingsChanged).not.toHaveBeenCalled();
  });
});
