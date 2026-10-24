import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement>;
const base = { width: 18, height: 18, viewBox: '0 0 24 24', 'aria-hidden': true, focusable: false } as const;

export const IconRecord = (p: P) => (
  <svg {...base} {...p}>
    <circle cx="12" cy="12" r="6.5" fill="currentColor" />
  </svg>
);
export const IconPlay = (p: P) => (
  <svg {...base} {...p}>
    <path d="M8 5.5v13a.8.8 0 0 0 1.2.7l10.4-6.5a.8.8 0 0 0 0-1.4L9.2 4.8A.8.8 0 0 0 8 5.5z" fill="currentColor" />
  </svg>
);
export const IconStop = (p: P) => (
  <svg {...base} {...p}>
    <rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" />
  </svg>
);
/** Capture: a chord "snapshot" — a frame with a dot. */
export const IconCapture = (p: P) => (
  <svg {...base} {...p} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" />
    <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />
  </svg>
);
export const IconClear = (p: P) => (
  <svg {...base} {...p} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 12a8 8 0 1 0 2.4-5.7" />
    <path d="M4 4v4.5h4.5" />
  </svg>
);
export const IconDownload = (p: P) => (
  <svg {...base} {...p} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 4v11" />
    <path d="m7 10.5 5 5 5-5" />
    <path d="M5 20h14" />
  </svg>
);
export const IconMetronome = (p: P) => (
  <svg {...base} {...p} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9.2 3.5h5.6l4.2 16.5H5L9.2 3.5z" />
    <path d="m12 15 5-8" />
    <path d="M7 15.5h10" />
  </svg>
);
export const IconMidi = (p: P) => (
  <svg {...base} {...p} fill="none" stroke="currentColor" strokeWidth="1.8">
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="7.8" cy="11" r="1" fill="currentColor" stroke="none" />
    <circle cx="16.2" cy="11" r="1" fill="currentColor" stroke="none" />
    <circle cx="9.3" cy="15" r="1" fill="currentColor" stroke="none" />
    <circle cx="14.7" cy="15" r="1" fill="currentColor" stroke="none" />
    <circle cx="12" cy="16.4" r="1" fill="currentColor" stroke="none" />
  </svg>
);
export const IconClose = (p: P) => (
  <svg {...base} {...p} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);
export const IconDrive = (p: P) => (
  <svg {...base} {...p} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
    <path d="M8.5 3.5h7l6 10.5-3.5 6h-12L2.5 14l6-10.5z" />
    <path d="M8.5 3.5 15 14.5h6.5M15.5 3.5 9 14.5 6 20M2.5 14h12.3" />
  </svg>
);

export const IconSettings = (p: P) => (
  <svg {...base} {...p} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </svg>
);
export const IconHelp = (p: P) => (
  <svg {...base} {...p} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="9" />
    <path d="M9.5 9.2a2.6 2.6 0 0 1 5 .9c0 1.7-2.5 2.3-2.5 3.9" />
    <circle cx="12" cy="17.2" r="0.6" fill="currentColor" />
  </svg>
);

/** Speaker with 0–2 sound waves (0 = muted, drawn with a cross). */
export const IconVolume = ({ level, ...p }: P & { level: 0 | 1 | 2 }) => (
  <svg {...base} {...p} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z" fill="currentColor" stroke="none" />
    {level === 0 && <path d="m16 9.5 5 5m0-5-5 5" />}
    {level >= 1 && <path d="M15.5 9.2a4 4 0 0 1 0 5.6" />}
    {level >= 2 && <path d="M18.2 6.6a7.6 7.6 0 0 1 0 10.8" />}
  </svg>
);

/** The ChordScope mark: a brass disc with three staff lines and a notehead. */
export const Logo = (p: P) => (
  <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden focusable={false} {...p}>
    <defs>
      <linearGradient id="logo-g" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#f2c987" />
        <stop offset="1" stopColor="#c98a3e" />
      </linearGradient>
    </defs>
    <circle cx="16" cy="16" r="15" fill="url(#logo-g)" />
    <g stroke="#17131d" strokeWidth="1.6" strokeLinecap="round" opacity=".85">
      <path d="M7 11.5h18M7 16h18M7 20.5h18" />
    </g>
    <ellipse cx="18" cy="18.2" rx="4" ry="2.9" transform="rotate(-20 18 18.2)" fill="#17131d" />
  </svg>
);
