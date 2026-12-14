// Gemeinsame Farb- und Körpertabelle der Figuren: Paperdoll (Editor-Vorschau) und Richtungs-Rig (Welt)
// lesen dieselben Werte, damit eine Wahl im Editor in der Welt genauso aussieht.
import { optionColor, schoolByKey, type Appearance, type SchoolKey } from '@shared/data';

/** Hellt (amount > 0) oder dunkelt (amount < 0) eine Hex-Farbe ab. */
export function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const f = (c: number) => clamp(amount < 0 ? c * (1 + amount) : c + (255 - c) * amount);
  const r = f((n >> 16) & 255), g = f((n >> 8) & 255), b = f(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/** Körperbau: Breite x, Höhe y, Versatz dy (Paperdoll-Koordinaten 200 × 300). */
export const BODY_SCALE: Record<string, { x: number; y: number; dy: number }> = {
  slender: { x: 0.86, y: 1.02, dy: -4 },
  average: { x: 1, y: 1, dy: 0 },
  sturdy: { x: 1.18, y: 0.98, dy: 2 },
  small: { x: 0.94, y: 0.9, dy: 22 },
};

export function bodyScale(body: string): { x: number; y: number; dy: number } {
  return BODY_SCALE[body] ?? BODY_SCALE.average!;
}

/** Feste Farben der Figur (unabhängig von der Wahl im Editor). */
export const PALETTE = {
  gold: '#DDB66B',
  goldDark: '#6b4a1c',
  eyeWhite: '#fdf8ee',
  lash: '#2a1d1a',
  highlight: '#fff',
  blush: '#e8798a',
  mouth: '#7a3b3b',
  linen: '#efe6d2',
  leather: '#5a3b1d',
  book: '#7a3b2a',
  scholarTrousers: '#2a2433',
  apprenticeTrousers: '#3a2f2a',
  boots: '#4a2f1c',
  beard: '#e8e4dc',
  beardShade: '#cfc9bd',
  glasses: '#c9a85e',
  staffGem: '#9fd4ff',
} as const;

export interface FigureColors {
  skin: string; skinDark: string; hair: string; hairDark: string; brow: string;
  robe: string; robeDark: string; eye: string; glow: string; trim: string;
}

/** Leitfarbe einer Schule (Zauberglanz, Funken des magischen Leerlaufs). */
export function schoolColor(school: SchoolKey): string {
  return schoolByKey(school).colors[0]!;
}

/** Aufgelöste Farben einer Figur aus der Editor-Wahl (Werte aus character-options.json und schools.json). */
export function figureColors(appearance: Appearance, school: SchoolKey): FigureColors {
  const skin = optionColor('skin', appearance.skin);
  const hair = optionColor('hairColor', appearance.hairColor);
  const robe = optionColor('robeColor', appearance.robeColor);
  const glow = schoolColor(school);
  return {
    skin,
    skinDark: shade(skin, -0.18),
    hair,
    hairDark: shade(hair, -0.35),
    brow: shade(hair, -0.25),
    robe,
    robeDark: shade(robe, -0.35),
    eye: optionColor('eyeColor', appearance.eyeColor),
    glow,
    trim: glow,
  };
}
