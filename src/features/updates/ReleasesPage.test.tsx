import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ReleasesPage } from './ReleasesPage';
import type { AutoUpdaterController } from './useAutoUpdater';
import { APP_VERSION, fetchReleases } from './releases';

afterEach(() => vi.unstubAllGlobals());

function controller(): AutoUpdaterController {
  return {
    state: { configStatus: { configured: true, currentVersion: APP_VERSION, endpoint: null, repoSlug: null, reason: null },
      checkResult: null, phase: 'idle', availableVersion: null, releaseNotes: null, downloadedBytes: 0,
      totalBytes: null, errorMessage: null, dismissedVersion: null },
    checkNow: vi.fn().mockResolvedValue(undefined), installNow: vi.fn().mockResolvedValue(undefined),
    restartNow: vi.fn().mockResolvedValue(undefined), dismissBanner: vi.fn(),
  };
}

const release = (id: number, extra = {}) => ({ id, tag_name: `v${APP_VERSION}`, name: 'A better movie night',
  body: "## What's new\n- Find your release history in Settings.\n<script>alert('no')</script>",
  published_at: '2026-12-06T00:00:00Z', draft: false, prerelease: false, ...extra });

describe('Release history', () => {
  it('shows readable notes, installed version, and shared update controls without rendering remote HTML', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => [release(1)] });
    vi.stubGlobal('fetch', fetch);
    const updater = controller();
    const { container } = render(<MemoryRouter><ReleasesPage updater={updater} /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'A better movie night' })).toBeInTheDocument();
    expect(screen.getByText('Installed')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: "What's new" })).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
    fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));
    expect(updater.checkNow).toHaveBeenCalledOnce();
  });

  it('recovers from a network error and handles an empty release history', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('You appear to be offline.'))
      .mockResolvedValueOnce({ ok: true, json: async () => [] }));
    render(<MemoryRouter><ReleasesPage updater={controller()} /></MemoryRouter>);
    expect(await screen.findByRole('alert')).toHaveTextContent('offline');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/No releases have been published yet/)).toBeInTheDocument();
  });

  it('paginates older releases and keeps existing notes visible', async () => {
    const fetch = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => Array.from({ length: 10 }, (_, index) => release(index + 1, { name: `Release ${index + 1}` })) })
      .mockResolvedValueOnce({ ok: true, json: async () => [release(11, { name: 'Older release' })] });
    vi.stubGlobal('fetch', fetch);
    render(<MemoryRouter><ReleasesPage updater={controller()} /></MemoryRouter>);
    fireEvent.click(await screen.findByText('Browse older releases'));
    fireEvent.click(await screen.findByRole('button', { name: 'Load older releases' }));
    expect(await screen.findByText('Older release')).toBeInTheDocument();
    expect(document.querySelectorAll('.release-entry')).toHaveLength(2);
    fireEvent.click(screen.getByText('Older release'));
    expect(screen.getByRole('heading', { name: 'Release 1' })).toBeInTheDocument();
    await waitFor(() => expect(fetch).toHaveBeenLastCalledWith(expect.stringContaining('page=2'), expect.anything()));
  });

  it('excludes drafts, previews, and malformed entries', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [release(1), release(2, { prerelease: true }), release(3, { draft: true }), { id: 4 }] }));
    const result = await fetchReleases(1, new AbortController().signal);
    expect(result.releases.map((item) => item.id)).toEqual([1]);
  });
});
