import React from 'react';
import ruvieLogoUrl from '../assets/ruvie-logo.png';

export const ICON_STROKE = 1.5;

interface CustomIconProps {
  size?: number;
  className?: string;
}

/**
 * Original Ruvie Brand Logo — dark obsidian squircle with champagne-gold hairline border
 * and sculpted tungsten-amber "R" cinema play monogram.
 */
export const RuvieMark: React.FC<CustomIconProps> = ({ size = 24, className }) => (
  <img
    src={ruvieLogoUrl}
    alt=""
    width={size}
    height={size}
    className={className}
    style={{ display: 'block', objectFit: 'contain' }}
    aria-hidden="true"
  />
);

/**
 * Refined 1.5px-stroke Anime emblem (cel-frame with minimalist 4-point aperture star)
 * matching Lucide's 24x24 optical grid without generic AI sparkle clutter.
 */
export const AnimeCelIcon: React.FC<CustomIconProps> = ({ size = 18, className }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <rect
      x="3"
      y="4.5"
      width="18"
      height="15"
      rx="2.5"
      stroke="currentColor"
      strokeWidth={ICON_STROKE}
    />
    <path
      d="M12 8.2L13.1 10.9L15.8 12L13.1 13.1L12 15.8L10.9 13.1L8.2 12L10.9 10.9L12 8.2Z"
      stroke="currentColor"
      strokeWidth={ICON_STROKE}
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * Architectural cinema screening illustration for the Home onboarding moment.
 * Calm hairline line-art — zero blobs, zero gradients, strictly derived from Ruvie's world.
 */
export const ScreeningRoomIllustration: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 420 260"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Outer cinema frame */}
    <rect
      x="16"
      y="16"
      width="388"
      height="228"
      rx="10"
      fill="var(--bg-surface)"
      stroke="var(--border-control)"
      strokeWidth="1"
    />
    {/* Top window rail */}
    <line x1="16" y1="48" x2="404" y2="48" stroke="var(--border-hairline)" strokeWidth="1" />
    <circle cx="34" cy="32" r="3" fill="var(--text-muted)" fillOpacity="0.45" />
    <circle cx="46" cy="32" r="3" fill="var(--text-muted)" fillOpacity="0.45" />
    <circle cx="58" cy="32" r="3" fill="var(--text-muted)" fillOpacity="0.45" />
    <rect x="160" y="27" width="100" height="10" rx="4" fill="var(--bg-raised)" />

    {/* Left miniature video stage */}
    <rect
      x="32"
      y="64"
      width="232"
      height="130"
      rx="6"
      fill="var(--bg-illustration-stage, var(--bg-stage))"
      stroke="var(--border-hairline)"
      strokeWidth="1"
    />
    {/* Film corner registration marks */}
    <path d="M44 82V74H52" stroke="var(--text-muted)" strokeWidth="1.2" strokeOpacity="0.55" />
    <path d="M252 82V74H244" stroke="var(--text-muted)" strokeWidth="1.2" strokeOpacity="0.55" />
    <path d="M44 176V184H52" stroke="var(--text-muted)" strokeWidth="1.2" strokeOpacity="0.55" />
    <path d="M252 176V184H244" stroke="var(--text-muted)" strokeWidth="1.2" strokeOpacity="0.55" />
    {/* Center play ring */}
    <circle cx="148" cy="126" r="20" fill="var(--bg-surface)" stroke="var(--border-control)" strokeWidth="1" />
    <path d="M144 118.5L156 126L144 133.5V118.5Z" fill="var(--accent)" />
    {/* Signature tungsten timeline hairline */}
    <rect x="44" y="182" width="208" height="2" rx="1" fill="var(--border-control)" />
    <rect x="44" y="182" width="128" height="2" rx="1" fill="var(--accent)" />

    {/* Subtitle caption bar below stage */}
    <rect x="32" y="206" width="136" height="8" rx="3" fill="var(--bg-raised)" />
    <rect x="32" y="220" width="90" height="6" rx="3" fill="var(--border-hairline)" />
    <rect x="218" y="208" width="46" height="16" rx="4" fill="var(--bg-raised)" stroke="var(--border-hairline)" />

    {/* Right manga/episodes shelf preview */}
    <rect
      x="280"
      y="64"
      width="108"
      height="162"
      rx="6"
      fill="var(--bg-canvas)"
      stroke="var(--border-hairline)"
      strokeWidth="1"
    />
    <rect x="292" y="78" width="60" height="7" rx="3" fill="var(--text-muted)" fillOpacity="0.4" />
    {/* Three tidy chapter/episode rows */}
    <rect x="292" y="98" width="84" height="28" rx="4" fill="var(--bg-surface)" stroke="var(--border-hairline)" />
    <rect x="292" y="98" width="3" height="28" rx="1.5" fill="var(--accent)" />
    <rect x="302" y="106" width="52" height="5" rx="2" fill="var(--text-primary)" fillOpacity="0.65" />
    <rect x="302" y="115" width="34" height="4" rx="2" fill="var(--text-muted)" fillOpacity="0.45" />

    <rect x="292" y="134" width="84" height="28" rx="4" fill="var(--bg-surface)" stroke="var(--border-hairline)" />
    <rect x="302" y="142" width="48" height="5" rx="2" fill="var(--text-secondary)" fillOpacity="0.5" />
    <rect x="302" y="151" width="38" height="4" rx="2" fill="var(--text-muted)" fillOpacity="0.35" />

    <rect x="292" y="170" width="84" height="28" rx="4" fill="var(--bg-surface)" stroke="var(--border-hairline)" />
    <rect x="302" y="178" width="56" height="5" rx="2" fill="var(--text-secondary)" fillOpacity="0.5" />
    <rect x="302" y="187" width="30" height="4" rx="2" fill="var(--text-muted)" fillOpacity="0.35" />
  </svg>
);
