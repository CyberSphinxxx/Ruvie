import React, { useEffect, useRef, useState } from 'react';
import { BookmarkPlus, Plus, RotateCcw, Trash2, Upload, X } from 'lucide-react';
import { ICON_STROKE } from '../../components/Icons';
import { Select } from '../../components/Select';
import { formatDuration } from '../../lib/humanize';
import type { SubtitleTrack, VideoBookmark } from '../../platform';
import {
  DEFAULT_AUDIO_PROCESSING,
  EQ_FREQUENCIES,
  EQ_PRESETS,
  type EqPresetId,
  type PlayerAudioProcessingState,
} from './audioEngine';
import {
  DEFAULT_SUBTITLE_STYLE,
  type SubtitleStyleSettings,
  formatOffsetLabel,
} from './subtitleEngine';

export interface LoadedSubtitleTrack extends SubtitleTrack {
  isDropped?: boolean;
}

export type FramingMode = 'contain' | 'cover' | '16_9' | '4_3' | '21_9';

export interface PictureSettings {
  framing: FramingMode;
  zoomPct: number;
  rotateDeg: number;
  flipHorizontal: boolean;
  brightness: number;
  contrast: number;
  saturation: number;
  gamma: number;
}

export const DEFAULT_PICTURE_SETTINGS: PictureSettings = {
  framing: 'contain',
  zoomPct: 100,
  rotateDeg: 0,
  flipHorizontal: false,
  brightness: 100,
  contrast: 100,
  saturation: 100,
  gamma: 100,
};

interface PlayerSettingsDrawerProps {
  open: boolean;
  tracks: LoadedSubtitleTrack[];
  primaryTrackId: string;
  secondaryTrackId: string;
  subtitleOffsetMs: number;
  subtitleStyle: SubtitleStyleSettings;
  audioState: PlayerAudioProcessingState;
  picture: PictureSettings;
  abLoop: { a: number | null; b: number | null };
  sleepMode: 'off' | 'episode' | '15' | '30' | '60';
  autoPlayNext: boolean;
  quickSkipSeconds: number;
  showStats: boolean;
  bookmarks: VideoBookmark[];
  currentTime: number;
  supportsNative: boolean;
  audioProcessingSupported: boolean;
  onClose: () => void;
  onSelectPrimaryTrack: (id: string) => void;
  onSelectSecondaryTrack: (id: string) => void;
  onAttachSubtitleFile: () => void;
  onChangeSubOffset: (offsetMs: number) => void;
  onChangeSubStyle: (next: SubtitleStyleSettings) => void;
  onChangeAudio: (next: PlayerAudioProcessingState) => void;
  onChangePicture: (next: PictureSettings) => void;
  onSetLoopA: () => void;
  onSetLoopB: () => void;
  onClearLoop: () => void;
  onChangeSleepMode: (mode: 'off' | 'episode' | '15' | '30' | '60') => void;
  onToggleAutoPlayNext: (enabled: boolean) => void;
  onChangeQuickSkip: (seconds: number) => void;
  onToggleStats: () => void;
  onAddBookmark: (label: string) => void;
  onJumpToTime: (seconds: number) => void;
  onDeleteBookmark: (id: string) => void;
}

const COLOR_OPTIONS = [
  { value: '#ffffff', label: 'White' },
  { value: '#ffd866', label: 'Warm gold' },
  { value: '#9ee6ff', label: 'Soft cyan' },
  { value: '#a6f4c5', label: 'Mint' },
];

const FRAMING_OPTIONS = [
  { value: 'contain', label: 'Original fit' },
  { value: 'cover', label: 'Fill frame (crop bars)' },
  { value: '21_9', label: '21:9 ultrawide crop' },
  { value: '16_9', label: '16:9 widescreen' },
  { value: '4_3', label: '4:3 classic' },
];

const SLEEP_OPTIONS = [
  { value: 'off', label: 'Off' },
  { value: 'episode', label: 'Pause at end of episode' },
  { value: '15', label: 'Pause in 15 minutes' },
  { value: '30', label: 'Pause in 30 minutes' },
  { value: '60', label: 'Pause in 60 minutes' },
];

export const PlayerSettingsDrawer: React.FC<PlayerSettingsDrawerProps> = ({
  open,
  tracks,
  primaryTrackId,
  secondaryTrackId,
  subtitleOffsetMs,
  subtitleStyle,
  audioState,
  picture,
  abLoop,
  sleepMode,
  autoPlayNext,
  quickSkipSeconds,
  showStats,
  bookmarks,
  currentTime,
  supportsNative,
  audioProcessingSupported,
  onClose,
  onSelectPrimaryTrack,
  onSelectSecondaryTrack,
  onAttachSubtitleFile,
  onChangeSubOffset,
  onChangeSubStyle,
  onChangeAudio,
  onChangePicture,
  onSetLoopA,
  onSetLoopB,
  onClearLoop,
  onChangeSleepMode,
  onToggleAutoPlayNext,
  onChangeQuickSkip,
  onToggleStats,
  onAddBookmark,
  onJumpToTime,
  onDeleteBookmark,
}) => {
  const [tab, setTab] = useState<'subtitles' | 'audio' | 'picture' | 'tools'>('subtitles');
  const [bmLabel, setBmLabel] = useState('');
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) closeButton.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const trackOptions = [
    { value: '', label: 'Off' },
    ...tracks.map((t) => ({ value: t.id, label: t.label })),
  ];

  const eqPresetOptions = [
    ...Object.entries(EQ_PRESETS).map(([k, v]) => ({ value: k, label: v.label })),
    ...(audioState.eqPreset === 'custom' ? [{ value: 'custom', label: 'Custom' }] : []),
  ];

  return (
    <aside
      className="player-drawer"
      role="dialog"
      aria-label="Player studio settings"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="reader-drawer-head">
        <h3>Playback studio</h3>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          ref={closeButton}
          aria-label="Close playback studio"
          onClick={onClose}
        >
          <X size={16} strokeWidth={ICON_STROKE} />
        </button>
      </div>

      <div className="underline-tabs" style={{ marginBottom: 12 }}>
        <button
          type="button"
          className={`underline-tab${tab === 'subtitles' ? ' active' : ''}`}
          aria-pressed={tab === 'subtitles'}
          onClick={() => setTab('subtitles')}
        >
          Subtitles
        </button>
        <button
          type="button"
          className={`underline-tab${tab === 'audio' ? ' active' : ''}`}
          aria-pressed={tab === 'audio'}
          onClick={() => setTab('audio')}
        >
          Audio
        </button>
        <button
          type="button"
          className={`underline-tab${tab === 'picture' ? ' active' : ''}`}
          aria-pressed={tab === 'picture'}
          onClick={() => setTab('picture')}
        >
          Picture
        </button>
        <button
          type="button"
          className={`underline-tab${tab === 'tools' ? ' active' : ''}`}
          aria-pressed={tab === 'tools'}
          onClick={() => setTab('tools')}
        >
          Tools
        </button>
      </div>

      <div className="reader-drawer-body">
        {tab === 'subtitles' && (
          <>
            <div className="form-field">
              <span>Primary track (bottom)</span>
              <Select
                size="sm"
                ariaLabel="Primary subtitle track"
                value={primaryTrackId}
                options={trackOptions}
                onChange={onSelectPrimaryTrack}
              />
            </div>

            <div className="form-field">
              <span>Secondary dual track (top)</span>
              <Select
                size="sm"
                ariaLabel="Secondary subtitle track"
                value={secondaryTrackId}
                options={trackOptions}
                onChange={onSelectSecondaryTrack}
              />
            </div>

            {supportsNative && (
              <button type="button" className="btn btn-sm" onClick={onAttachSubtitleFile}>
                <Upload size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
                Load subtitle file (.vtt, .srt, .ass)
              </button>
            )}

            <div className="reader-drawer-block">
              <div className="reader-drawer-row">
                <span className="caption-copy">
                  Sync offset: <strong className="mono">{formatOffsetLabel(subtitleOffsetMs)}</strong>
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => onChangeSubOffset(0)}
                >
                  Reset
                </button>
              </div>
              <div className="header-actions" style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onChangeSubOffset(subtitleOffsetMs - 500)}
                >
                  -0.5s
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onChangeSubOffset(subtitleOffsetMs - 100)}
                >
                  -100ms
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onChangeSubOffset(subtitleOffsetMs + 100)}
                >
                  +100ms
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onChangeSubOffset(subtitleOffsetMs + 500)}
                >
                  +0.5s
                </button>
              </div>
            </div>

            <label className="form-field">
              <span>Text size ({subtitleStyle.fontSizePct}%)</span>
              <input
                type="range"
                min={70}
                max={180}
                step={5}
                value={subtitleStyle.fontSizePct}
                onChange={(e) =>
                  onChangeSubStyle({ ...subtitleStyle, fontSizePct: Number(e.target.value) })
                }
                style={{ accentColor: 'var(--accent)' }}
              />
            </label>

            <label className="form-field">
              <span>Backdrop opacity ({subtitleStyle.bgOpacityPct}%)</span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={subtitleStyle.bgOpacityPct}
                onChange={(e) =>
                  onChangeSubStyle({ ...subtitleStyle, bgOpacityPct: Number(e.target.value) })
                }
                style={{ accentColor: 'var(--accent)' }}
              />
            </label>

            <label className="form-field">
              <span>Bottom position ({subtitleStyle.bottomMarginPct}%)</span>
              <input
                type="range"
                min={2}
                max={25}
                step={1}
                value={subtitleStyle.bottomMarginPct}
                onChange={(e) =>
                  onChangeSubStyle({ ...subtitleStyle, bottomMarginPct: Number(e.target.value) })
                }
                style={{ accentColor: 'var(--accent)' }}
              />
            </label>

            <div className="reader-drawer-row">
              <div className="form-field" style={{ flex: 1 }}>
                <span>Text color</span>
                <Select
                  size="sm"
                  ariaLabel="Subtitle text color"
                  value={subtitleStyle.textColor}
                  options={COLOR_OPTIONS}
                  onChange={(val) => onChangeSubStyle({ ...subtitleStyle, textColor: val })}
                />
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onChangeSubStyle({ ...DEFAULT_SUBTITLE_STYLE })}
              >
                <RotateCcw size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                Default style
              </button>
            </div>
          </>
        )}

        {tab === 'audio' && (
          <>
            {!audioProcessingSupported && (
              <div className="notice-bar" role="status" style={{ marginBottom: 4 }}>
                <div className="notice-bar-body">
                  Volume boost, equalizer, and audio delay are available for local and downloaded videos.
                </div>
              </div>
            )}

            <label className="form-field">
              <span>Volume boost ({audioState.gainPct}%)</span>
              <input
                type="range"
                min={100}
                max={200}
                step={5}
                disabled={!audioProcessingSupported}
                value={audioState.gainPct}
                onChange={(e) => onChangeAudio({ ...audioState, gainPct: Number(e.target.value) })}
                style={{ accentColor: 'var(--accent)' }}
              />
            </label>

            <label className="checkbox-row">
              <input
                type="checkbox"
                disabled={!audioProcessingSupported}
                checked={audioState.normalize}
                onChange={(e) => onChangeAudio({ ...audioState, normalize: e.target.checked })}
              />
              <span>Late-night dialogue leveling (reduce loud peaks)</span>
            </label>

            <label className="form-field">
              <span>Audio sync delay ({audioState.delayMs} ms)</span>
              <input
                type="range"
                min={0}
                max={500}
                step={25}
                disabled={!audioProcessingSupported}
                value={audioState.delayMs}
                onChange={(e) => onChangeAudio({ ...audioState, delayMs: Number(e.target.value) })}
                style={{ accentColor: 'var(--accent)' }}
              />
            </label>

            <div className="reader-drawer-block">
              <div className="reader-drawer-row" style={{ marginBottom: 10 }}>
                <div className="form-field" style={{ flex: 1 }}>
                  <span>Equalizer preset</span>
                  <Select
                    size="sm"
                    disabled={!audioProcessingSupported}
                    ariaLabel="Audio equalizer preset"
                    value={audioState.eqPreset}
                    options={eqPresetOptions}
                    onChange={(val) => {
                      const preset = EQ_PRESETS[val as EqPresetId];
                      if (!preset) return;
                      onChangeAudio({
                        ...audioState,
                        eqPreset: val as EqPresetId,
                        eqGains: [...preset.gains],
                      });
                    }}
                  />
                </div>
                <button
                  type="button"
                  disabled={!audioProcessingSupported}
                  className="btn btn-ghost btn-sm"
                  onClick={() => onChangeAudio({ ...DEFAULT_AUDIO_PROCESSING, eqGains: [...EQ_PRESETS.flat.gains] })}
                >
                  <RotateCcw size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  Reset audio
                </button>
              </div>

              <div className="eq-grid">
                {EQ_FREQUENCIES.map((freq, idx) => (
                  <label key={freq} className="eq-band">
                    <span className="mono">{freq >= 1000 ? `${freq / 1000}k` : freq}</span>
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={1}
                      disabled={!audioProcessingSupported}
                      aria-label={`${freq} Hz band`}
                      value={audioState.eqGains[idx] ?? 0}
                      onChange={(e) => {
                        const nextGains = [...audioState.eqGains];
                        nextGains[idx] = Number(e.target.value);
                        onChangeAudio({ ...audioState, eqPreset: 'custom', eqGains: nextGains });
                      }}
                      style={{ accentColor: 'var(--accent)' }}
                    />
                  </label>
                ))}
              </div>
            </div>
          </>
        )}

        {tab === 'picture' && (
          <>
            <div className="form-field">
              <span>Aspect &amp; crop framing</span>
              <Select
                size="sm"
                ariaLabel="Aspect and crop framing"
                value={picture.framing}
                options={FRAMING_OPTIONS}
                onChange={(val) => onChangePicture({ ...picture, framing: val as FramingMode })}
              />
            </div>

            <label className="form-field">
              <span>Zoom ({picture.zoomPct}%)</span>
              <input
                type="range"
                min={100}
                max={200}
                step={5}
                value={picture.zoomPct}
                onChange={(e) => onChangePicture({ ...picture, zoomPct: Number(e.target.value) })}
                style={{ accentColor: 'var(--accent)' }}
              />
            </label>

            <div className="header-actions">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  onChangePicture({ ...picture, rotateDeg: (picture.rotateDeg + 90) % 360 })
                }
              >
                Rotate 90° ({picture.rotateDeg}°)
              </button>
              <button
                type="button"
                className={`btn btn-sm${picture.flipHorizontal ? ' btn-accent' : ''}`}
                onClick={() =>
                  onChangePicture({ ...picture, flipHorizontal: !picture.flipHorizontal })
                }
              >
                Mirror flip
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onChangePicture({ ...DEFAULT_PICTURE_SETTINGS })}
              >
                Reset
              </button>
            </div>

            <label className="form-field">
              <span>Brightness ({picture.brightness}%)</span>
              <input
                type="range"
                min={50}
                max={160}
                step={5}
                value={picture.brightness}
                onChange={(e) =>
                  onChangePicture({ ...picture, brightness: Number(e.target.value) })
                }
                style={{ accentColor: 'var(--accent)' }}
              />
            </label>

            <label className="form-field">
              <span>Contrast ({picture.contrast}%)</span>
              <input
                type="range"
                min={60}
                max={160}
                step={5}
                value={picture.contrast}
                onChange={(e) => onChangePicture({ ...picture, contrast: Number(e.target.value) })}
                style={{ accentColor: 'var(--accent)' }}
              />
            </label>

            <label className="form-field">
              <span>Saturation ({picture.saturation}%)</span>
              <input
                type="range"
                min={0}
                max={180}
                step={5}
                value={picture.saturation}
                onChange={(e) =>
                  onChangePicture({ ...picture, saturation: Number(e.target.value) })
                }
                style={{ accentColor: 'var(--accent)' }}
              />
            </label>
          </>
        )}

        {tab === 'tools' && (
          <>
            <div className="reader-drawer-block">
              <span className="caption-copy">
                A-B Scene Loop:{' '}
                <strong className="mono">
                  {abLoop.a !== null ? formatDuration(abLoop.a) : '--:--'} →{' '}
                  {abLoop.b !== null ? formatDuration(abLoop.b) : '--:--'}
                </strong>
              </span>
              <div className="header-actions" style={{ marginTop: 8 }}>
                <button type="button" className="btn btn-sm" onClick={onSetLoopA}>
                  Mark A
                </button>
                <button type="button" className="btn btn-sm" onClick={onSetLoopB}>
                  Mark B
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={onClearLoop}>
                  Clear loop
                </button>
              </div>
            </div>

            <div className="form-field">
              <span>Sleep timer</span>
              <Select
                size="sm"
                ariaLabel="Sleep timer"
                value={sleepMode}
                options={SLEEP_OPTIONS}
                onChange={(val) =>
                  onChangeSleepMode(val as 'off' | 'episode' | '15' | '30' | '60')
                }
              />
            </div>

            <label className="form-field">
              <span>Quick-skip intro jump ({quickSkipSeconds}s)</span>
              <input
                type="range"
                min={15}
                max={150}
                step={5}
                value={quickSkipSeconds}
                onChange={(e) => onChangeQuickSkip(Number(e.target.value))}
                style={{ accentColor: 'var(--accent)' }}
              />
            </label>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={autoPlayNext}
                onChange={(e) => onToggleAutoPlayNext(e.target.checked)}
              />
              <span>Auto-play next episode countdown</span>
            </label>

            <label className="checkbox-row">
              <input type="checkbox" checked={showStats} onChange={onToggleStats} />
              <span>Show playback stats inspector (I)</span>
            </label>

            <div className="reader-drawer-block">
              <span className="caption-copy">
                Scene bookmarks ({formatDuration(currentTime)})
              </span>
              <form
                className="input-with-btn"
                style={{ marginTop: 8 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  onAddBookmark(bmLabel.trim() || `Scene at ${formatDuration(currentTime)}`);
                  setBmLabel('');
                }}
              >
                <input
                  type="text"
                  className="text-input"
                  value={bmLabel}
                  onChange={(e) => setBmLabel(e.target.value)}
                  placeholder="Optional label for this moment"
                />
                <button type="submit" className="btn btn-primary btn-sm" aria-label="Save scene bookmark">
                  <Plus size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  Save
                </button>
              </form>

              <ul className="hairline-list" style={{ marginTop: 8 }}>
                {bookmarks.map((bm) => (
                  <li key={bm.id} className="hairline-row" style={{ padding: '8px 2px' }}>
                    <button
                      type="button"
                      className="playlist-select-btn"
                      onClick={() => onJumpToTime(bm.positionSeconds)}
                    >
                      <BookmarkPlus size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                      <span>{bm.label}</span>
                      <span className="mono caption-copy">{formatDuration(bm.positionSeconds)}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      aria-label={`Delete bookmark ${bm.label}`}
                      onClick={() => onDeleteBookmark(bm.id)}
                    >
                      <Trash2 size={13} strokeWidth={ICON_STROKE} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
      </div>
    </aside>
  );
};
