// Eigene Vektor-Glyphen (ein einheitlicher Stil: 24er Raster, gefüllte Formen mit Gravurlinien).
import type { ReactElement } from 'react';
import type { SchoolKey } from '@shared/data';

export const RANK_GLYPHS: Record<string, ReactElement> = {
  // Arkane goldene Krone
  crown: (
    <g>
      <path d="M4 17 L3 8 L8 12 L12 5 L16 12 L21 8 L20 17 Z" />
      <rect x="4" y="18" width="16" height="2.4" rx="0.6" />
      <circle cx="12" cy="4" r="1.4" />
      <path d="M12 10.5 l1.4 2.3 -1.4 2.3 -1.4 -2.3z" fill="var(--glyph-accent)" />
    </g>
  ),
  // Magischer Sternenstab
  wand: (
    <g>
      <path d="M5 20.5 L14.2 11.3 L15.9 13 L6.7 22.2 Z" />
      <path d="M17 2.5 l1.3 3.4 3.5 .3 -2.7 2.3 .9 3.4 -3 -1.9 -3 1.9 .9 -3.4 -2.7 -2.3 3.5 -.3z" />
      <circle cx="9" cy="5" r="1" />
      <circle cx="21" cy="15" r="0.9" />
    </g>
  ),
  // Magisches Schutzschild
  shield: (
    <g>
      <path d="M12 2.5 L20 5.5 V11.5 C20 16.5 16.6 20 12 22 C7.4 20 4 16.5 4 11.5 V5.5 Z" />
      <path d="M12 7 l1.2 3 3 .2 -2.3 2 .8 3 -2.7 -1.7 -2.7 1.7 .8 -3 -2.3 -2 3 -.2z" fill="var(--glyph-accent)" />
    </g>
  ),
  // Arkaner Kristall
  crystal: (
    <g>
      <path d="M12 2 L17.5 8.5 L12 22 L6.5 8.5 Z" />
      <path d="M12 2 L12 22 M6.5 8.5 H17.5" stroke="var(--glyph-accent)" strokeWidth="1" fill="none" />
      <path d="M19.5 3 l.6 1.5 1.5 .6 -1.5 .6 -.6 1.5 -.6 -1.5 -1.5 -.6 1.5 -.6z" />
    </g>
  ),
  // Saphirkristall
  sapphire: (
    <g>
      <path d="M6 4 H18 L22 9 L12 21.5 L2 9 Z" />
      <path d="M2 9 H22 M8.5 4 L12 9 L15.5 4 M12 9 V21" stroke="var(--glyph-accent)" strokeWidth="1" fill="none" />
    </g>
  ),
  // Magierhut
  hat: (
    <g>
      <path d="M12.5 2.5 C11 6 9 12 7.5 16.5 H17.5 C16.2 12.5 15.6 8.5 17.5 5.5 C15.5 6 14 4.5 12.5 2.5 Z" />
      <ellipse cx="12" cy="18" rx="10" ry="2.6" />
      <path d="M8 15.2 H17" stroke="var(--glyph-accent)" strokeWidth="1.4" />
    </g>
  ),
};

export const SCHOOL_GLYPHS: Record<SchoolKey, ReactElement> = {
  inferno: <path d="M12 2.5 C13 6.5 17.5 8 17.5 13.5 A5.5 5.5 0 0 1 6.5 13.5 C6.5 10.5 8.5 9 9 6.5 C10.5 8 10.5 9.5 10.8 10.8 C11.8 8.5 12.5 5.5 12 2.5 Z M12 21 A3 3 0 0 0 15 18 C15 15.5 12.8 15 12.4 12.6 C11 14.2 9 15.2 9 18 A3 3 0 0 0 12 21 Z" fillRule="evenodd" />,
  frost: <g strokeWidth="1.8" stroke="currentColor" fill="none" strokeLinecap="round"><path d="M12 2.5 V21.5 M3.8 7.2 L20.2 16.8 M3.8 16.8 L20.2 7.2" /><path d="M9.5 4 L12 6.5 L14.5 4 M9.5 20 L12 17.5 L14.5 20 M4.5 10.3 L7.8 9.4 L6.9 6.1 M19.5 13.7 L16.2 14.6 L17.1 17.9 M4.5 13.7 L7.8 14.6 L6.9 17.9 M19.5 10.3 L16.2 9.4 L17.1 6.1" /></g>,
  tempest: <path d="M13.5 2 L5.5 13.5 H11 L9.5 22 L18.5 9.5 H13 L15.5 2 Z" />,
  nature: <g><path d="M19.5 3.5 C11 3.5 5 8 5 15 C5 17 5.6 18.6 6.4 19.8 C9 13.5 12.5 10.5 16 8.6 C12.8 11.3 10 15 8.4 20.8 C9.5 21.4 10.6 21.6 12 21.6 C18 21.6 20.5 15 19.5 3.5 Z" /></g>,
  umbra: <g><path d="M15.5 2.8 A9.5 9.5 0 1 0 21.2 15.6 A7.6 7.6 0 1 1 15.5 2.8 Z" /><circle cx="15.8" cy="10.8" r="1.6" /></g>,
  celestial: <g><circle cx="12" cy="12" r="4.4" /><path d="M12 1.5 L13.2 6 H10.8 Z M12 22.5 L10.8 18 H13.2 Z M1.5 12 L6 10.8 V13.2 Z M22.5 12 L18 13.2 V10.8 Z M4.6 4.6 L8.5 7 L7 8.5 Z M19.4 19.4 L15.5 17 L17 15.5 Z M19.4 4.6 L17 8.5 L15.5 7 Z M4.6 19.4 L7 15.5 L8.5 17 Z" /></g>,
  astral: <g><path d="M12 5.5 l1.8 4.7 4.7 1.8 -4.7 1.8 -1.8 4.7 -1.8 -4.7 -4.7 -1.8 4.7 -1.8z" /><ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(-25 12 12)" fill="none" stroke="currentColor" strokeWidth="1.3" /><circle cx="20.4" cy="7.6" r="1.3" /></g>,
  chronos: <g><path d="M6 2.5 H18 V4.5 C18 8 14.5 10 13.3 12 C14.5 14 18 16 18 19.5 V21.5 H6 V19.5 C6 16 9.5 14 10.7 12 C9.5 10 6 8 6 4.5 Z M8.2 4.5 C8.5 6.8 11 8.5 12 10 C13 8.5 15.5 6.8 15.8 4.5 Z M8.5 19.5 H15.5 C15 17.5 13 16.3 12 15.3 C11 16.3 9 17.5 8.5 19.5 Z" fillRule="evenodd" /></g>,
};
