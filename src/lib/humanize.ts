import {
  type DownloadJobKind,
  type DownloadState,
  type LibraryStatus,
  type MediaKind,
  type MediaOrigin,
  type SourceKind,
  normalizePlatformError,
} from '../platform';

/**
 * Turns internal technical error codes/messages into clear, calm everyday guidance.
 */
export function humanizeError(err: unknown): {
  title: string;
  message: string;
  needsSettings: boolean;
} {
  const pe = normalizePlatformError(err);
  const raw = pe.message || '';

  if (pe.code === 'AUTH_REQUIRED') {
    const lower = raw.toLowerCase();
    if (lower.includes('vault') || lower.includes('keyring') || lower.includes('credential store')) {
      return {
        title: 'Secure storage unavailable',
        message: 'Could not access your system credential vault. Check OS keyring permissions and try again.',
        needsSettings: false,
      };
    }
    if (lower.includes('download') || lower.includes('media server')) {
      return {
        title: 'Access denied',
        message: 'The media server denied access to this file or link.',
        needsSettings: false,
      };
    }
    if (lower.includes('anilist')) {
      if (lower.includes('rejected') || lower.includes('token')) {
        return {
          title: 'AniList key rejected',
          message: 'Update or remove your personal AniList key in Settings, then try again.',
          needsSettings: true,
        };
      }
      return {
        title: 'AniList is turned off',
        message: 'Turn on AniList catalog search in Settings to browse online anime and manga.',
        needsSettings: true,
      };
    }
    return {
      title: 'Online catalog key needed',
      message: 'Add your free TMDB access key in Settings to search online movies and shows.',
      needsSettings: true,
    };
  }

  if (pe.code === 'RATE_LIMIT') {
    return {
      title: 'Too many requests',
      message: 'The online catalog is busy right now. Please wait a moment and try again.',
      needsSettings: false,
    };
  }

  if (pe.code === 'OFFLINE') {
    return {
      title: 'You appear to be offline',
      message: 'Connect to the internet to browse online catalogs, or switch back to My Library.',
      needsSettings: false,
    };
  }

  if (pe.code === 'UNSUPPORTED_FORMAT') {
    return {
      title: 'Format not supported',
      message:
        'This file format cannot be played here. Use standard MP4, WebM, clear video playlists, or CBZ/image folders for manga.',
      needsSettings: false,
    };
  }

  if (pe.code === 'DOWNLOAD_NOT_ALLOWED') {
    const lower = raw.toLowerCase();
    if (lower.includes('drm') || lower.includes('encrypted')) {
      return {
        title: 'Encrypted streams not supported',
        message: 'This stream uses encryption or DRM and cannot be played or saved here.',
        needsSettings: false,
      };
    }
    if (lower.includes('confirm') || lower.includes('permission')) {
      return {
        title: 'Permission confirmation required',
        message: 'Confirm that you have permission to access this link before adding it.',
        needsSettings: false,
      };
    }
    return {
      title: 'Offline saving not allowed',
      message: 'This source is marked for streaming only and does not permit saving an offline copy.',
      needsSettings: false,
    };
  }

  if (pe.code === 'DISK_FULL') {
    return {
      title: 'Not enough storage space',
      message: 'Free up some space on your drive, then retry the download.',
      needsSettings: false,
    };
  }

  if (pe.code === 'SOURCE_UNAVAILABLE') {
    const lower = raw.toLowerCase();
    if (lower.includes('desktop')) {
      return {
        title: 'Available in the desktop app',
        message:
          'Open the Ruvie desktop app to play local files, save downloads, and store catalog keys.',
        needsSettings: false,
      };
    }
    if (
      lower.includes('http') ||
      lower.includes('remote') ||
      lower.includes('manifest') ||
      lower.includes('redirect') ||
      lower.includes('server') ||
      (lower.includes('not found') && lower.includes('title'))
    ) {
      return {
        title: 'Link unavailable',
        message: raw || 'The remote source could not be reached right now.',
        needsSettings: false,
      };
    }
    if (
      lower.includes('missing') ||
      lower.includes('moved') ||
      lower.includes('no such file') ||
      lower.includes('cannot find the file') ||
      lower.includes('cannot find the path') ||
      lower.includes('local file') ||
      lower.includes('not on disk')
    ) {
      return {
        title: 'File or link unavailable',
        message: 'We could not open this media. If the file moved, use Locate file to reconnect it.',
        needsSettings: false,
      };
    }
    return {
      title: 'Unavailable',
      message: raw || 'The requested item or link is no longer available.',
      needsSettings: false,
    };
  }

  if (pe.code === 'INVALID_INPUT') {
    const friendly = raw
      .replace(/\ban HTTPS\b/gi, 'a web')
      .replace(/HTTPS/g, 'web')
      .replace(/CBZ/g, 'comic archive (.cbz)')
      .replace(/SQLite/g, 'library')
      .trim();
    return {
      title: 'Please check your entry',
      message: friendly || 'Please check your entry and try again.',
      needsSettings: false,
    };
  }

  return {
    title: 'Something went wrong',
    message: raw || 'Please try again in a moment.',
    needsSettings: false,
  };
}

export function formatMediaKind(kind: MediaKind): string {
  switch (kind) {
    case 'movie':
      return 'Movie';
    case 'series':
      return 'Series';
    case 'anime':
      return 'Anime';
    case 'manga':
      return 'Manga';
  }
}

export function formatOrigin(origin: MediaOrigin): string {
  switch (origin) {
    case 'local':
      return 'Your device';
    case 'tmdb':
      return 'The Movie Database';
    case 'anilist':
      return 'AniList';
    case 'authorized_url':
      return 'Web link';
  }
}

export function formatSourceFormat(mimeType: string | null, sourceKind: SourceKind): string {
  const mime = (mimeType || '').toLowerCase();
  if (mime.includes('mp4')) return 'MP4 video';
  if (mime.includes('webm')) return 'WebM video';
  if (mime.includes('mpegurl') || sourceKind === 'local_hls' || sourceKind === 'authorized_https_hls') {
    return 'Streaming playlist';
  }
  if (sourceKind === 'local_cbz') return 'Comic archive';
  if (sourceKind === 'local_manga_dir') return 'Image folder';
  if (sourceKind === 'authorized_https_chapter') return 'Online chapter';
  if (sourceKind === 'local_video' || sourceKind === 'authorized_https_video') return 'Video file';
  return 'Media file';
}

export function formatDownloadKind(jobKind: DownloadJobKind): string {
  switch (jobKind) {
    case 'direct_video':
      return 'Video';
    case 'hls_vod':
      return 'Video stream';
    case 'manga_chapter':
      return 'Manga chapter';
  }
}

export function formatDownloadState(state: DownloadState): string {
  switch (state) {
    case 'queued':
      return 'Waiting';
    case 'downloading':
      return 'Downloading';
    case 'paused':
      return 'Paused';
    case 'verifying':
      return 'Checking file';
    case 'completed':
      return 'Saved offline';
    case 'failed':
      return 'Failed';
    case 'cancelled':
      return 'Cancelled';
  }
}

export function formatLibraryStatus(status: LibraryStatus): string {
  switch (status) {
    case 'unlisted': return 'Saved';
    case 'watching':
      return 'Watching';
    case 'reading':
      return 'Reading';
    case 'planned':
      return 'Plan to watch';
    case 'completed':
      return 'Completed';
    case 'on_hold':
      return 'On hold';
    case 'dropped':
      return 'Dropped';
  }
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Strips Windows/POSIX invalid filename characters and collapses whitespace cleanly.
 */
export function sanitizeFilename(name: string, fallback = 'ruvie-export'): string {
  const withoutControls = Array.from(name)
    .map((ch) => {
      const code = ch.charCodeAt(0);
      return code < 32 || code === 127 ? ' ' : ch;
    })
    .join('');
  const cleaned = withoutControls
    .replace(/[<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100)
    .replace(/[. ]+$/, '')
    .trim();
  if (!cleaned) return fallback;
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(cleaned)) {
    return `_${cleaned}`;
  }
  return cleaned;
}
