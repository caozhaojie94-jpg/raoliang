type IconProps = { size?: number; className?: string };

function base(size: number, className?: string) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    className,
    'aria-hidden': true as const,
    focusable: 'false' as const,
  };
}

export function PlayIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size, className)} fill="currentColor">
      <path d="M8.6 5.6v12.8c0 .86.94 1.4 1.68.96l10.1-6.4a1.12 1.12 0 0 0 0-1.92L10.28 4.64A1.12 1.12 0 0 0 8.6 5.6Z" />
    </svg>
  );
}

export function PauseIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size, className)} fill="currentColor">
      <rect x="6.5" y="4.5" width="4" height="15" rx="1.4" />
      <rect x="13.5" y="4.5" width="4" height="15" rx="1.4" />
    </svg>
  );
}

export function DownloadIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size, className)} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 4v10" />
      <path d="m7.8 10.4 4.2 4.2 4.2-4.2" />
      <path d="M5 17.5v1.2c0 .99.8 1.8 1.8 1.8h10.4c1 0 1.8-.81 1.8-1.8v-1.2" />
    </svg>
  );
}

export function TrashIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size, className)} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4.5 7h15" />
      <path d="M9.5 7V5.6c0-.6.5-1.1 1.1-1.1h2.8c.6 0 1.1.5 1.1 1.1V7" />
      <path d="M6.6 7l.8 12c0 .9.8 1.6 1.7 1.6h5.8c.9 0 1.7-.7 1.7-1.6l.8-12" />
      <path d="M10.4 11v6M13.6 11v6" />
    </svg>
  );
}

export function LoopIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size, className)} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 9.5A4.5 4.5 0 0 1 8.5 5H19" />
      <path d="m16 2 3 3-3 3" />
      <path d="M20 14.5a4.5 4.5 0 0 1-4.5 4.5H5" />
      <path d="m8 16-3 3 3 3" />
    </svg>
  );
}

export function SearchIcon({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size, className)} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
      <circle cx="10.8" cy="10.8" r="6.3" />
      <path d="m15.6 15.6 3.9 3.9" />
    </svg>
  );
}

export function ChevronIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...base(size, className)} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
      <path d="m6 9.5 6 6 6-6" />
    </svg>
  );
}

export function CloseIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...base(size, className)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  );
}

export function SparkIcon({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size, className)} fill="currentColor">
      <path d="M12 2.6l1.7 4.9a3 3 0 0 0 1.8 1.8l4.9 1.7-4.9 1.7a3 3 0 0 0-1.8 1.8L12 19.4l-1.7-4.9a3 3 0 0 0-1.8-1.8L3.6 11l4.9-1.7a3 3 0 0 0 1.8-1.8L12 2.6Z" />
      <path d="M18.8 16.2l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7.7-1.9Z" opacity=".75" />
    </svg>
  );
}

export function CheckIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...base(size, className)} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m5 12.6 4.4 4.4L19 6.9" />
    </svg>
  );
}

export function WaveIcon({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size, className)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M4 10.5v3M8 6.5v11M12 3.5v17M16 7.5v9M20 10.5v3" />
    </svg>
  );
}

export function FileAudioIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size, className)} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M13.5 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9.5L13.5 3Z" />
      <path d="M13.5 3v6.5H19" />
      <path d="M11.5 12.2v4.6" />
      <path d="M9.2 13.4v2.2M13.8 13.4v2.2" />
    </svg>
  );
}

export function SubtitleIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size, className)} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4.5" width="18" height="15" rx="3" />
      <path d="M6.5 14.5h5M13.5 14.5h4M6.5 10.5h3M11.5 10.5h6" />
    </svg>
  );
}
export function LyricsIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size, className)} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 18V6l10-2v12" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="16.5" cy="16" r="2.5" />
    </svg>
  );
}