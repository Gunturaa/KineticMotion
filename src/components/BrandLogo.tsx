import React from 'react';

interface BrandLogoProps {
  size?: number;
  showWordmark?: boolean;
  subtitle?: string;
  compact?: boolean;
  boxed?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 34,
  showWordmark = true,
  subtitle,
  compact = false,
  boxed = false,
}) => {
  return (
    <span className={`kinetic-brand-lockup ${compact ? 'is-compact' : ''} ${boxed ? 'is-boxed' : ''}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="kinetic-brand-svg"
      >
        {/* Rounded-square badge (visible in dark theme and boxed/studio contexts) */}
        <rect
          x="1"
          y="1"
          width="62"
          height="62"
          rx="14"
          strokeWidth="2"
          className="kinetic-logo-badge"
        />
        {/* 3 staggered vertical audio waveform bars forming the K stem */}
        <rect x="10.25" y="23" width="4.5" height="18" className="kinetic-logo-ink" />
        <rect x="17.25" y="12" width="4.5" height="40" className="kinetic-logo-ink" />
        <rect x="24.25" y="18.5" width="4.5" height="27" className="kinetic-logo-ink" />
        {/* Upper diagonal vermilion kinetic blade */}
        <polygon points="31.25,24.5 43.75,12 53.75,12 31.25,34.5" className="kinetic-logo-accent" />
        {/* Lower diagonal anchor leg */}
        <polygon points="31.25,39 36,34.25 53.75,52 43.75,52" className="kinetic-logo-ink" />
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
