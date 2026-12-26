// Kampfpositionen in der Arena: bis zu vier gegen vier, Spieler links vorn, Gegner rechts hinten (Diagonale für
// Tiefenwirkung). Reine Rechnung in Leinwandpixeln, ohne Phaser.

/** Umriss einer Figur in Entwurfspixeln (Fußpunkt unten Mitte) bei scale = 1. */
export const ACTOR_BOX = { w: 84, h: 150 } as const;

export interface SlotPos { x: number; y: number; scale: number }

/** Mitte der Mannschaften (Anteil von Breite/Höhe, Fußpunkt). Unten bleiben ≥ 28 % für die Kartenhand frei. */
const ANCHOR = { 0: { x: 0.3, y: 0.62 }, 1: { x: 0.7, y: 0.52 } } as const;
/** Abstand benachbarter Figuren in Entwurfspixeln (≥ ACTOR_BOX.w, damit sich die Umrisse nicht berühren). */
const STEP_X = 104;
const STEP_Y = 22;
/** Tiefe: vorderste Figur bis +6 %, hinterste bis −6 %. */
const DEPTH = 0.06;

/** Grundmaßstab: Entwurf 1280×720, gedeckelt auf 0,45–1,5. */
export function baseScale(w: number, h: number): number {
  const s = Math.min(w / 1280, h / 720);
  return Number.isFinite(s) ? Math.min(1.5, Math.max(0.45, s)) : 0.45;
}

/**
 * Position und Maßstab der Figur `index` (0 = hinterste) einer Mannschaft mit `count` Mitgliedern.
 * Die Mannschaft steht auf einer Diagonale: nach hinten weiter oben und weiter außen.
 */
export function slotPosition(team: 0 | 1, index: number, count: number, w: number, h: number): SlotPos {
  const n = Math.min(4, Math.max(1, Math.floor(Number.isFinite(count) ? count : 1)));
  const i = Math.min(n - 1, Math.max(0, Math.floor(Number.isFinite(index) ? index : 0)));
  const W = w > 0 ? w : 1280, H = h > 0 ? h : 720;
  const s = baseScale(W, H);
  const a = ANCHOR[team];
  // t < 0 = hinten, t > 0 = vorn.
  const t = n === 1 ? 0 : i - (n - 1) / 2;
  const outward = team === 0 ? -1 : 1;
  const depth = n === 1 ? 0 : t / ((n - 1) / 2);
  return {
    x: a.x * W - outward * t * STEP_X * s,
    y: a.y * H + t * STEP_Y * s,
    scale: s * (1 + depth * DEPTH),
  };
}
