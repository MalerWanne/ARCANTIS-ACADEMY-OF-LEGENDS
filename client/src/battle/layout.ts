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

/**
 * Aufstellung im Bosskampf (Task 24): der Boss steht allein rechts der Mitte etwas weiter vorn als eine normale
 * Gegnergruppe, seine Beschwörungen (Arkane Kristalle) davor links (Index 0) und dahinter rechts (Index 1) – so
 * verdeckt keiner den anderen, und der Strahl Kristall → Boss bleibt sichtbar. Weitere Beschwörungen wechseln ab.
 */
export function bossFormation(w: number, h: number): { boss: SlotPos; minion: (index: number) => SlotPos } {
  const W = w > 0 ? w : 1280, H = h > 0 ? h : 720;
  const s = baseScale(W, H);
  const boss = { x: 0.71 * W, y: 0.56 * H, scale: s };
  return {
    boss,
    minion: (index) => {
      const i = Math.max(0, Math.floor(Number.isFinite(index) ? index : 0));
      const front = i % 2 === 0;
      const row = Math.floor(i / 2);
      return front
        ? { x: boss.x - (150 + row * 40) * s, y: boss.y + 0.05 * H, scale: s * 1.03 }
        : { x: Math.min(W - 40 * s, boss.x + (120 + row * 30) * s), y: boss.y - 0.04 * H, scale: s * 0.95 };
    },
  };
}

/** Zusätzliche Reihe der Kampfleiste im Bosskampf: Zustandszeile des Bosses (Phase, Schild, Urteil) und schmale Kristallzeile zusammen ≈ eine Schildreihe. */
export const BOSS_HUD_ROWS = 1;

/** Unterkante der oberen Kampfleiste in CSS-Pixeln (Teilnehmerschilder und Rundentimer 58 px, 6 px Abstand, Rand). */
export const HUD_TOP = 72;

/**
 * Untere Kante der oberen Kampfleiste in CSS-Pixeln (ui/battle.css): erste Schildreihe samt Timer, darunter je
 * weiterem Gegner eine Schildreihe in der rechten Spalte. Ohne Statuszeilen (die können sie noch verlängern).
 */
export function hudBand(w: number, h: number, foes = 1): { top: number; band: number } {
  const large = h >= 700 && w >= 1100;
  const top = large ? 84 : HUD_TOP;
  const row = large ? 66 : h <= 430 ? 40 : 46;
  return { top, band: top + Math.max(0, Math.floor(foes) - 1) * row };
}

/** Höhe des zweizeiligen Namensschilds (Name, LP) in CSS-Pixeln beim Maßstab s (Schrift max(12, 15·s), Zeilenhöhe ≈ 1,25, Kontur). */
export function plateHeight(s: number): number {
  return 2 * 1.25 * Math.max(12, 15 * s) + 4;
}

/** Eingepasste Figur: Höhe in Entwurfspixeln (bei Maßstab 1) und Lagen in CSS-Pixeln. */
export interface FigureFit {
  height: number;
  /** Oberkante der Figur. */
  headY: number;
  /** Unterkante des Namensschilds. */
  plateY: number;
  /** Anker für Zahlen und Zielmarker über der Figur. */
  anchorY: number;
}

/**
 * Passt eine Figur (natürliche Höhe in Entwurfspixeln) auf ihren Platz (CSS-Pixel): Der Kopf bleibt unter der
 * Kampfleiste `top` (hohe Gegner werden gleichmäßig verkleinert), Namensschild und Anker der Zahlen bleiben
 * vollständig unter `plateTop` (Leiste samt weiterer Gegnerschilder) – notfalls überlappt das Schild den Kopf
 * einer großen Figur, statt unter der Leiste zu verschwinden.
 */
export function fitFigure(natural: number, slot: SlotPos, top = HUD_TOP, plateTop = top): FigureFit {
  const s = slot.scale > 0 ? slot.scale : 1;
  const maxH = Math.max(0, (slot.y - top - 4) / s);
  const height = Math.max(0, Math.min(natural, maxH));
  const headY = slot.y - height * s;
  const minPlate = Math.max(top, plateTop) + plateHeight(s);
  return { height, headY, plateY: Math.max(headY - 14 * s, minPlate), anchorY: Math.max(headY, minPlate) };
}

/** Namensschild: Mitte x, Unterkante y, Breite, Höhe (beliebige, aber gleiche Einheit). */
export interface PlateBox { x: number; y: number; w: number; h: number }

/**
 * Schilder, die sich überdecken (z. B. auf die Leistenkante gedeckelte Schilder benachbarter Gegner), werden
 * untereinander gestapelt: von oben nach unten rückt jedes Schild unter das letzte, mit dem es sich schneidet.
 * Liefert die neuen Unterkanten in der Eingabereihenfolge.
 */
export function unstackPlates(boxes: readonly PlateBox[]): number[] {
  const order = boxes.map((b, i) => i).sort((a, b) => boxes[a]!.y - boxes[b]!.y || a - b);
  const ys = boxes.map((b) => b.y);
  const placed: number[] = [];
  for (const i of order) {
    const b = boxes[i]!;
    for (const j of placed) {
      const o = boxes[j]!;
      const overlapX = Math.abs(b.x - o.x) < (b.w + o.w) / 2;
      const overlapY = ys[i]! - b.h < ys[j]! && ys[j]! - o.h < ys[i]!;
      if (overlapX && overlapY) ys[i] = ys[j]! + b.h;
    }
    placed.push(i);
  }
  return ys;
}

/**
 * Vergrößerung kleiner Zaubereffekte (Geschoss, Einschlag, Funken, Eissplitter) auf kleinen Querformaten: Figuren und
 * Effekte schrumpfen mit dem Grundmaßstab, auf 667×375 wirkte der Glutfunke daneben verloren (Gate-Review M3-C). Bis
 * 430 CSS-px Höhe 1,3×, ab 700 px 1×, dazwischen linear. Beschwörungen, Kreise und Schildblasen bleiben unberührt.
 */
export function smallFxBoost(cssHeight: number): number {
  if (!Number.isFinite(cssHeight) || cssHeight <= 430) return 1.3;
  if (cssHeight >= 700) return 1;
  return 1.3 - 0.3 * ((cssHeight - 430) / 270);
}
