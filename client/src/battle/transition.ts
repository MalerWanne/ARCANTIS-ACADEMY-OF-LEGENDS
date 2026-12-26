// Übergang Welt → Arena (Spec §8.1): Runenkreis unter der Figur, Energiewelle, Kamera-Zoom, Welt dunkelt ab, Arena
// blendet ein, Teilnehmer gleiten auf ihre Positionen, Banner „Runde 1“. Reine Zeitplanung, ohne Phaser.
// Voll 2,2 s, kurz 0,8 s („Kurze Animationen“), bei reduzierter Bewegung nur eine Blende (das Banner bleibt als
// Information stehen, es bewegt sich nicht).

export const TRANSITION_STEPS = ['rune', 'wave', 'zoom', 'darken', 'arena', 'glide', 'banner'] as const;
export type TransitionStep = (typeof TRANSITION_STEPS)[number];

export interface TransitionItem { step: TransitionStep; at: number; dur: number }

const FULL: readonly TransitionItem[] = [
  { step: 'rune', at: 0, dur: 500 },
  { step: 'wave', at: 300, dur: 500 },
  { step: 'zoom', at: 450, dur: 650 },
  { step: 'darken', at: 850, dur: 400 },
  { step: 'arena', at: 1150, dur: 450 },
  { step: 'glide', at: 1350, dur: 500 },
  { step: 'banner', at: 1700, dur: 500 },
];

const SHORT: readonly TransitionItem[] = [
  { step: 'rune', at: 0, dur: 180 },
  { step: 'wave', at: 80, dur: 180 },
  { step: 'zoom', at: 120, dur: 220 },
  { step: 'darken', at: 260, dur: 140 },
  { step: 'arena', at: 360, dur: 160 },
  { step: 'glide', at: 420, dur: 180 },
  { step: 'banner', at: 560, dur: 240 },
];

const FADE: readonly TransitionItem[] = [
  { step: 'arena', at: 0, dur: 400 },
  { step: 'banner', at: 400, dur: 400 },
];

export function transitionTimeline(opts: { short: boolean; reducedMotion: boolean }): TransitionItem[] {
  const src = opts.reducedMotion ? FADE : opts.short ? SHORT : FULL;
  return src.map((s) => ({ ...s }));
}

/** Ende des letzten Schritts in ms. */
export function transitionDuration(items: readonly TransitionItem[]): number {
  return items.reduce((m, s) => Math.max(m, s.at + s.dur), 0);
}
