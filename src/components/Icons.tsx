import React from 'react';

interface IconProps {
  size?: number;
  className?: string;
}

export const PlayIcon: React.FC<IconProps> = ({ size = 16, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className={className}>
    <path d="M4 2.5L13.5 8L4 13.5V2.5Z" />
  </svg>
);

export const PauseIcon: React.FC<IconProps> = ({ size = 16, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className={className}>
    <rect x="3.5" y="2.5" width="3" height="11" />
    <rect x="9.5" y="2.5" width="3" height="11" />
  </svg>
);

export const UploadIcon: React.FC<IconProps> = ({ size = 16, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" className={className}>
    <path d="M8 10.5V2.5M8 2.5L4.5 6M8 2.5L11.5 6" strokeLinecap="square" />
    <path d="M2.5 11.5V13.5H13.5V11.5" strokeLinecap="square" />
  </svg>
);

export const RecordIcon: React.FC<IconProps> = ({ size = 16, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className={className}>
    <circle cx="8" cy="8" r="5" />
  </svg>
);

export const PlusIcon: React.FC<IconProps> = ({ size = 16, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" className={className}>
    <path d="M8 3V13M3 8H13" strokeLinecap="square" />
  </svg>
);

export const TrashIcon: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" className={className}>
    <path d="M3 4.5H13M6 4.5V2.5H10V4.5M5 4.5V13.5H11V4.5" strokeLinecap="square" />
  </svg>
);

export const SyncIcon: React.FC<IconProps> = ({ size = 16, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" className={className}>
    <circle cx="8" cy="8" r="5.5" />
    <path d="M8 5V8.5L10.5 10" strokeLinecap="square" />
  </svg>
);

export const EyeIcon: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" className={className}>
    <path d="M1.5 8C3 4.8 5.2 3.5 8 3.5C10.8 3.5 13 4.8 14.5 8C13 11.2 10.8 12.5 8 12.5C5.2 12.5 3 11.2 1.5 8Z" />
    <circle cx="8" cy="8" r="2" fill="currentColor" />
  </svg>
);

export const EyeOffIcon: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" className={className}>
    <path d="M2 2L14 14M6.2 4.1C6.8 3.8 7.4 3.5 8 3.5C10.8 3.5 13 4.8 14.5 8C13.9 9.2 13.1 10.2 12.2 10.9M9.8 11.9C9.2 12.3 8.6 12.5 8 12.5C5.2 12.5 3 11.2 1.5 8C2.2 6.6 3.1 5.5 4.1 4.7" strokeLinecap="square" />
  </svg>
);

export const ArrowUpIcon: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" className={className}>
    <path d="M8 12.5V3.5M8 3.5L4 7.5M8 3.5L12 7.5" strokeLinecap="square" />
  </svg>
);

export const ArrowDownIcon: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" className={className}>
    <path d="M8 3.5V12.5M8 12.5L4 8.5M8 12.5L12 8.5" strokeLinecap="square" />
  </svg>
);

export const ImageIcon: React.FC<IconProps> = ({ size = 15, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" className={className}>
    <rect x="2" y="2.5" width="12" height="11" />
    <path d="M2.5 11.5L6 8L9 11L11.5 8.5L13.5 11" strokeLinecap="square" />
    <circle cx="5.5" cy="5.5" r="1" fill="currentColor" />
  </svg>
);
