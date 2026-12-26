// Fächer der Kartenhand: reine Geometrie in CSS-Pixeln (Mittelpunkt, Neigung, Maßstab je Karte). Die Hand bleibt in
// Ruhe innerhalb der unteren 28 % des Bildschirms (Global Constraints) und jede Karte zeigt mindestens 44 px Breite
// zum Antippen.

export const HAND_MAX_SHARE = 0.28;
export const MIN_TOUCH = 44;
/** Breite : Höhe einer Karte. */
export const CARD_ASPECT = 0.72;
const MAX_CARD_H = 240;
const MAX_ROT_DEG = 6;
/** Absenkung der äußeren Karten (Bogen) als Anteil der Kartenhöhe. */
const ARC_DROP = 0.05;
/** Abstand zum unteren Rand (die Safe Area addiert die Oberfläche per CSS). */
const BOTTOM_PAD = 6;
/** Größter Anteil der Breite, den der Fächer belegen darf (die Handfläche liegt schon zwischen Essenz und Aktionen). */
const WIDTH_SHARE = 0.92;
/** Abstand zwischen Kartenmitten: mindestens Touch-Breite plus Luft für die Neigung. */
const MIN_STEP = MIN_TOUCH + 4;
/** Abstand der Kartenmitten als Anteil der Kartenbreite, wenn Platz ist (kleine Überlappung). */
const STEP_SHARE = 0.96;

export interface FanSlot { x: number; y: number; rot: number; scale: number }

const rad = (deg: number) => (deg * Math.PI) / 180;
const safe = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

/** Kartengröße für einen Bildschirm (CSS-px). */
export function cardBox(width: number, height: number): { w: number; h: number } {
  const band = safe(height) * HAND_MAX_SHARE - BOTTOM_PAD;
  const r = rad(MAX_ROT_DEG);
  const fit = band / (Math.cos(r) + CARD_ASPECT * Math.sin(r) + ARC_DROP);
  const h = Math.max(MIN_TOUCH, Math.min(MAX_CARD_H, fit, safe(width) * 0.22 / CARD_ASPECT || MAX_CARD_H));
  return { w: Math.round(h * CARD_ASPECT), h: Math.round(h) };
}

/** Senkrechte Ausdehnung einer um `rot` Grad geneigten Karte. */
const extent = (box: { w: number; h: number }, rot: number) => box.h * Math.cos(rad(rot)) + box.w * Math.sin(rad(Math.abs(rot)));

export function fanLayout(count: number, width: number, height: number): FanSlot[] {
  const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  if (n === 0) return [];
  const w = safe(width), h = safe(height);
  const full = cardBox(w, h);
  const mid = (n - 1) / 2;
  const maxD = Math.max(1, mid);
  const budget = w * WIDTH_SHARE;
  // Wenig Breite: Karten etwas kleiner statt stark überlappend (rechts stehen Mana und Trefferchance), höchstens bis
  // 75 % und nie unter die Touch-Höhe.
  const fit = n === 1 ? 1 : budget / (full.w * (1 + (n - 1) * STEP_SHARE));
  const scale = Math.min(1, Math.max(0.75, MIN_TOUCH / full.h, fit));
  const box = { w: full.w * scale, h: full.h * scale };
  const step = n === 1 ? 0 : Math.max(MIN_STEP, Math.min(box.w * STEP_SHARE, (budget - box.w) / (n - 1)));
  // Weniger Karten, weniger Neigung (zwei Karten stehen fast gerade).
  const rotMax = MAX_ROT_DEG * Math.min(1, (n - 1) / 4);
  const dropMax = n === 1 ? 0 : box.h * ARC_DROP;
  const cx = w / 2;
  const out: FanSlot[] = [];
  for (let i = 0; i < n; i++) {
    const d = (i - mid) / maxD;
    const rot = d * rotMax;
    const drop = dropMax * d * d;
    // Unterkante jeder Karte liegt über BOTTOM_PAD; die äußeren sinken um `drop`, die Mitte steht am höchsten.
    const y = h - BOTTOM_PAD - dropMax + drop - extent(box, rot) / 2;
    out.push({ x: cx + (i - mid) * step, y, rot: rot === 0 ? 0 : rot, scale });
  }
  return out;
}

/** Umgebendes Rechteck aller (geneigten) Karten – für Tests und das Platzieren der Aktionen. */
export function fanBounds(slots: FanSlot[], width: number, height: number): { left: number; right: number; top: number; bottom: number } {
  const box = cardBox(width, height);
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const s of slots) {
    const r = rad(Math.abs(s.rot));
    const ex = (box.w * Math.cos(r) + box.h * Math.sin(r)) * s.scale / 2;
    const ey = extent(box, s.rot) * s.scale / 2;
    left = Math.min(left, s.x - ex);
    right = Math.max(right, s.x + ex);
    top = Math.min(top, s.y - ey);
    bottom = Math.max(bottom, s.y + ey);
  }
  return { left, right, top, bottom };
}
