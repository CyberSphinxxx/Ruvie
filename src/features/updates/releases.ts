import config from '../../../src-tauri/tauri.conf.json';

export const APP_VERSION = config.version;
export const RELEASE_REPO = new URL(config.plugins.updater.endpoints[0]).pathname.split('/').slice(1, 3).join('/');

export interface Release {
  id: number;
  tag_name: string;
  name: string | null;
  body: string | null;
  published_at: string | null;
  draft: boolean;
  prerelease: boolean;
}

export async function fetchReleases(page: number, signal: AbortSignal): Promise<{ releases: Release[]; hasMore: boolean }> {
  const response = await fetch(`https://api.github.com/repos/${RELEASE_REPO}/releases?per_page=10&page=${page}`, {
    signal,
    headers: { Accept: 'application/vnd.github+json' },
  });
  if (!response.ok) throw new Error(response.status === 403 || response.status === 429
    ? 'Release history is busy right now. Please try again later.'
    : 'We couldn’t load release history. Check your connection and try again.');
  const data: unknown = await response.json();
  if (!Array.isArray(data)) throw new Error('Release history is temporarily unavailable.');
  const releases = data.filter((item): item is Release => item && typeof item.id === 'number' && typeof item.tag_name === 'string' &&
    (item.name === null || typeof item.name === 'string') && (item.body === null || typeof item.body === 'string') &&
    (item.published_at === null || typeof item.published_at === 'string') && item.draft === false && item.prerelease === false);
  return { releases, hasMore: data.length === 10 };
}
