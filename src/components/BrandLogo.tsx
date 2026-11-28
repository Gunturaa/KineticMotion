import React from 'react';

interface BrandLogoProps {
  size?: number;
  showWordmark?: boolean;
  subtitle?: string;
  compact?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 32,
  showWordmark = true,
  subtitle,
  compact = false,
}) => {
  return (
    <span className={`kinetic-brand-lockup ${compact ? 'is-compact' : ''}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="kinetic-brand-svg"
      >
        <rect width="64" height="64" rx="12" className="kinetic-logo-bg" />
        <rect
          x="2"
          y="2"
          width="60"
          height="60"
          rx="10"
          strokeWidth="2"
          className="kinetic-logo-frame"
        />
        {/* Staggered audio waveform stem */}
        <rect x="13" y="21" width="5" height="22" rx="1.5" className="kinetic-logo-bar-muted" />
        <rect x="21" y="12" width="6" height="40" rx="1.5" className="kinetic-logo-ink" />
        {/* Upper kinetic vermilion slash */}
        <polygon points="30,31 46,12 54,12 37,33" className="kinetic-logo-accent" />
        {/* Lower forward motion kick */}
        <polygon points="30,34 38,34 54,52 45,52" className="kinetic-logo-ink" />
        {/* Playhead micro cue */}
        <rect x="30" y="28" width="5" height="3" className="kinetic-logo-accent" />
      </svg>

      {showWordmark && (
        <span className="kinetic-brand-text">
          <span className="kinetic-brand-wordmark">KINETIC</span>
          {subtitle && <span className="kinetic-brand-sub">{subtitle}</span>}
        </span>
      )}
    </span>
  );
};
