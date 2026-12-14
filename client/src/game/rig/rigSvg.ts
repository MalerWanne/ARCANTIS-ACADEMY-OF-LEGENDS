// Richtungs-Rig der Figur (eigene Kunst): jede Ansicht und jedes Teil entsteht als eigenständiges SVG
// aus einem kleinen 3D-Modell (Körperquerschnitte, Kopf-Ellipsoid, Haarsträhnen), das je Ansicht gedreht
// und mit leichter Aufsicht projiziert wird. Farben und Körperbau kommen aus derselben Tabelle wie die
// Paperdoll des Editors (ui/palette.ts).
import type { Appearance, SchoolKey } from '@shared/data';
import { PALETTE, bodyScale, figureColors, shade, type FigureColors } from '../../ui/palette';
import { FOOT_X, FOOT_Y, VIEW_ANGLE, type PartLayout, type RigPart, type View } from './views';

export interface NpcExtras { beard?: string; staff?: boolean; glasses?: boolean }

export interface RigPartOut { svg: string; layout: PartLayout; empty: boolean }

/* ------------------------------------------------------------------ Grundlagen */

/** Aufsicht: Punkte, die zum Betrachter zeigen, rutschen um T × Tiefe nach unten. */
const T = 0.26;
/** Kopfmitte (Rahmenkoordinaten, vor Körperbau-Verschiebung). */
const HY = 63;
const DEG = Math.PI / 180;

interface P { x: number; y: number }
interface V3 { s: number; f: number; y: number }

interface Ctx {
  view: View; th: number; cos: number; sin: number;
  bx: number; by: number; headDy: number;
  col: FigureColors; ap: Appearance;
}

const fmt = (n: number): string => {
  const r = Math.round(n * 10) / 10;
  return Object.is(r, -0) ? '0' : String(r);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** Winkel auf (−180, 180]. */
const norm = (deg: number) => { let d = ((deg + 180) % 360 + 360) % 360 - 180; if (d === -180) d = 180; return d; };

/** Zeigt die Körperstelle mit Azimut phi (0 = vorn, +90 = linke Körperseite) zum Betrachter? (−1 … 1) */
function facing(c: Ctx, phi: number): number {
  return Math.cos((phi + c.th) * DEG);
}

/** Körperraum: Querschnittskoordinaten → Rahmen, Körperbau skaliert um den Fußpunkt. */
function bodyP(c: Ctx, p: V3): P & { d: number } {
  const x0 = p.s * c.cos + p.f * c.sin;
  const d = -p.s * c.sin + p.f * c.cos;
  const y0 = p.y + T * d;
  return { x: FOOT_X + x0 * c.bx, y: FOOT_Y + (y0 - FOOT_Y) * c.by, d };
}

/** Kopfraum: unskaliert, nur mit dem Hals verschoben. */
function headP(c: Ctx, p: V3): P & { d: number } {
  const x0 = p.s * c.cos + p.f * c.sin;
  const d = -p.s * c.sin + p.f * c.cos;
  return { x: FOOT_X + x0, y: p.y + T * d + c.headDy, d };
}

/** Zeichenstift eines Teils: sammelt Elemente, Verläufe und die Ausdehnung. */
class Pen {
  body: string[] = [];
  defs: string[] = [];
  minX = Infinity; minY = Infinity; maxX = -Infinity; maxY = -Infinity;
  private n = 0;
  constructor(private readonly prefix: string) {}
  id(): string { return `${this.prefix}${this.n++}`; }
  track(pts: readonly P[], pad = 1): void {
    for (const p of pts) {
      this.minX = Math.min(this.minX, p.x - pad); this.maxX = Math.max(this.maxX, p.x + pad);
      this.minY = Math.min(this.minY, p.y - pad); this.maxY = Math.max(this.maxY, p.y + pad);
    }
  }
  add(el: string): void { this.body.push(el); }
  get empty(): boolean { return this.body.length === 0; }
}

/** Catmull-Rom → kubische Bézier-Kurve. */
function curve(pen: Pen | null, pts: readonly P[], closed: boolean): string {
  if (pts.length < 2) return '';
  const n = pts.length;
  const at = (i: number) => (closed ? pts[(i + n) % n]! : pts[clamp(i, 0, n - 1)]!);
  let d = `M${fmt(pts[0]!.x)} ${fmt(pts[0]!.y)}`;
  const ctrl: P[] = [];
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    ctrl.push(c1, c2);
    d += `C${fmt(c1.x)} ${fmt(c1.y)} ${fmt(c2.x)} ${fmt(c2.y)} ${fmt(p2.x)} ${fmt(p2.y)}`;
  }
  pen?.track(pts);
  pen?.track(ctrl);
  return closed ? `${d}Z` : d;
}

function poly(pen: Pen | null, pts: readonly P[], closed = true): string {
  pen?.track(pts);
  return pts.map((p, i) => `${i ? 'L' : 'M'}${fmt(p.x)} ${fmt(p.y)}`).join('') + (closed ? 'Z' : '');
}

/** Umriss einer Punktwolke als sternförmiges Polygon um (cx, cy): größter Abstand je Winkelsektor. */
function polarOutline(pts: readonly P[], cx: number, cy: number, bins = 56): P[] {
  const r = new Array<number>(bins).fill(-1);
  for (const p of pts) {
    const a = Math.atan2(p.y - cy, p.x - cx);
    const i = ((Math.round((a / (2 * Math.PI)) * bins) % bins) + bins) % bins;
    r[i] = Math.max(r[i]!, Math.hypot(p.x - cx, p.y - cy));
  }
  for (let i = 0; i < bins; i++) {
    if (r[i]! >= 0) continue;
    let a = i, b = i;
    while (r[(a + bins) % bins]! < 0 && i - a < bins) a--;
    while (r[b % bins]! < 0 && b - i < bins) b++;
    const ra = r[(a + bins) % bins]!, rb = r[b % bins]!;
    r[i] = ra < 0 ? Math.max(rb, 0) : rb < 0 ? ra : lerp(ra, rb, (i - a) / (b - a));
  }
  return r.map((rad, i) => {
    const a = (i / bins) * 2 * Math.PI;
    return { x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad };
  });
}

/** Band entlang einer Linie mit wechselnder halber Breite; Ende spitz (tip) oder rund. */
function ribbon(pts: readonly P[], half: readonly number[], tip = 0): P[] {
  const left: P[] = [], right: P[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)]!, b = pts[Math.min(pts.length - 1, i + 1)]!;
    let nx = -(b.y - a.y), ny = b.x - a.x;
    const len = Math.hypot(nx, ny) || 1;
    nx /= len; ny /= len;
    const w = half[Math.min(i, half.length - 1)]!;
    left.push({ x: pts[i]!.x + nx * w, y: pts[i]!.y + ny * w });
    right.push({ x: pts[i]!.x - nx * w, y: pts[i]!.y - ny * w });
  }
  const end = pts[pts.length - 1]!, prev = pts[pts.length - 2] ?? end;
  const dl = Math.hypot(end.x - prev.x, end.y - prev.y) || 1;
  const cap = { x: end.x + ((end.x - prev.x) / dl) * (tip || half[half.length - 1]! * 0.7), y: end.y + ((end.y - prev.y) / dl) * (tip || half[half.length - 1]! * 0.7) };
  const start = pts[0]!, next = pts[1] ?? start;
  const ds = Math.hypot(next.x - start.x, next.y - start.y) || 1;
  const head = { x: start.x - ((next.x - start.x) / ds) * half[0]! * 0.6, y: start.y - ((next.y - start.y) / ds) * half[0]! * 0.6 };
  return [head, ...left, cap, ...right.reverse()];
}

function hull(pts: readonly P[]): P[] {
  const s = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: P, a: P, b: P) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: P[] = [], upper: P[] = [];
  for (const p of s) { while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop(); lower.push(p); }
  for (const p of [...s].reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop(); upper.push(p); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Horizontaler Licht-Verlauf (Licht von links oben) mit der Grundfarbe exakt in der Mitte. */
function hGrad(pen: Pen, base: string, light = 0.14, dark = -0.34): string {
  const id = pen.id();
  pen.defs.push(`<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0.25"><stop offset="0" stop-color="${shade(base, light)}"/><stop offset="0.42" stop-color="${base}"/><stop offset="1" stop-color="${shade(base, dark)}"/></linearGradient>`);
  return `url(#${id})`;
}

function rGrad(pen: Pen, base: string, light = 0.16, dark = -0.3): string {
  const id = pen.id();
  pen.defs.push(`<radialGradient id="${id}" cx="0.36" cy="0.3" r="0.8"><stop offset="0" stop-color="${shade(base, light)}"/><stop offset="0.5" stop-color="${base}"/><stop offset="1" stop-color="${shade(base, dark)}"/></radialGradient>`);
  return `url(#${id})`;
}

const outline = (base: string) => `stroke="${shade(base, -0.62)}" stroke-width="1.3" stroke-linejoin="round"`;

/* ------------------------------------------------------------------ Körper */

interface Section { y: number; a: number; b: number; c?: number }

const TORSO: Section[] = [
  { y: 101, a: 9, b: 8 },
  { y: 106, a: 21, b: 11 },
  { y: 114, a: 28.5, b: 13 },
  { y: 130, a: 26.5, b: 15, c: 1 },
  { y: 160, a: 21.5, b: 13 },
  { y: 182, a: 25.5, b: 16 },
];

function secAt(secs: readonly Section[], y: number): Section {
  if (y <= secs[0]!.y) return secs[0]!;
  for (let i = 1; i < secs.length; i++) {
    const a = secs[i - 1]!, b = secs[i]!;
    if (y <= b.y) {
      const t = (y - a.y) / (b.y - a.y);
      return { y, a: lerp(a.a, b.a, t), b: lerp(a.b, b.b, t), c: lerp(a.c ?? 0, b.c ?? 0, t) };
    }
  }
  return secs[secs.length - 1]!;
}

/** Punkt auf dem Querschnitt bei Azimut phi, optional nach außen versetzt. */
function surf(sec: Section, phi: number, out = 0): V3 {
  return { s: (sec.a + out) * Math.sin(phi * DEG), f: (sec.b + out) * Math.cos(phi * DEG) + (sec.c ?? 0), y: sec.y };
}

function halfWidth(c: Ctx, sec: Section): number {
  return Math.hypot(sec.a * c.cos, sec.b * c.sin);
}

/** Sichtbarer vorderer Bogen eines Querschnitts von links nach rechts (Saum). */
function frontArc(c: Ctx, sec: Section, wave = 0, steps = 28): P[] {
  const pts: (P & { d: number })[] = [];
  for (let i = 0; i < steps; i++) {
    const phi = (i / steps) * 360;
    const p = bodyP(c, surf(sec, phi));
    p.y += wave * Math.sin(phi * DEG * 7) * c.by;
    pts.push(p);
  }
  let li = 0, ri = 0;
  pts.forEach((p, i) => { if (p.x < pts[li]!.x) li = i; if (p.x > pts[ri]!.x) ri = i; });
  const walk = (dir: 1 | -1) => {
    const out: (P & { d: number })[] = [];
    for (let i = li; ; i = (i + dir + steps) % steps) { out.push(pts[i]!); if (i === ri) break; }
    return out;
  };
  const a = walk(1), b = walk(-1);
  const avg = (arr: { d: number }[]) => arr.reduce((s, p) => s + p.d, 0) / arr.length;
  return avg(a) >= avg(b) ? a : b;
}

/** Umriss eines Gewands aus Querschnitten: linke Kante, Saumbogen, rechte Kante. */
function garment(c: Ctx, secs: readonly Section[], wave = 0): P[] {
  const left: P[] = [], right: P[] = [];
  for (const s of secs.slice(0, -1)) {
    const hw = halfWidth(c, s), cx = (s.c ?? 0) * c.sin;
    left.push(bodyP(c, { s: 0, f: 0, y: s.y }));
    left[left.length - 1]!.x = FOOT_X + (cx - hw) * c.bx;
    right.push({ x: FOOT_X + (cx + hw) * c.bx, y: left[left.length - 1]!.y });
  }
  return [...left, ...frontArc(c, secs[secs.length - 1]!, wave), ...right.reverse()];
}

/** Linie über die Oberfläche bei festem Azimut (Falten, Kanten); nur sichtbare Stücke. */
function meridian(c: Ctx, secs: readonly Section[], phi: number, y0: number, y1: number, out = 0, n = 6): P[] {
  const pts: P[] = [];
  for (let i = 0; i <= n; i++) pts.push(bodyP(c, surf(secAt(secs, lerp(y0, y1, i / n)), phi, out)));
  return pts;
}

/** Band um den Körper zwischen zwei Höhen (Gürtel) als sichtbare Vorderseite. */
function band(c: Ctx, secs: readonly Section[], y0: number, y1: number): P[] {
  return [...frontArc(c, secAt(secs, y0)), ...frontArc(c, secAt(secs, y1)).reverse()];
}

/** Azimut auf den sichtbaren Bereich begrenzen (für Kragen und Säume am Rand). */
function clampVisible(c: Ctx, phi: number): number {
  const lo = -90 - c.th, hi = 90 - c.th;
  const p = norm(phi - (lo + hi) / 2) + (lo + hi) / 2;
  return clamp(p, lo + 2, hi - 2);
}

function torsoOutline(c: Ctx): P[] {
  return garment(c, TORSO);
}

function drawBody(c: Ctx, pen: Pen): void {
  const col = c.col;
  // Unterkleid füllt Lücken zwischen den Teilen, wenn Arme/Robe später animiert werden.
  pen.add(`<path d="${curve(pen, torsoOutline(c), true)}" fill="${col.robeDark}"/>`);
  const top = HY + 20 + c.headDy, bottom = bodyP(c, { s: 0, f: 0, y: 108 }).y;
  const nw = 8.2 * Math.min(1.08, c.bx);
  const neck: P[] = [{ x: FOOT_X - nw, y: top }, { x: FOOT_X + nw, y: top }, { x: FOOT_X + nw + 1, y: bottom }, { x: FOOT_X - nw - 1, y: bottom }];
  pen.add(`<path d="${poly(pen, neck)}" fill="${hGrad(pen, col.skin, 0.05, -0.3)}"/>`);
  pen.add(`<ellipse cx="${fmt(FOOT_X + 1.5 * c.sin)}" cy="${fmt(top + 3)}" rx="${fmt(nw)}" ry="4" fill="${col.skinDark}" opacity="0.85"/>`);
}

/* ------------------------------------------------------------------ Gewänder */

const SKIRTS: Record<string, Section[]> = {
  novice: [...TORSO, { y: 205, a: 28, b: 18 }, { y: 244, a: 33, b: 21 }, { y: 283, a: 39, b: 24 }],
  traveler: [...TORSO, { y: 205, a: 28, b: 18 }, { y: 244, a: 32, b: 20 }, { y: 281, a: 36, b: 22 }],
  scholar: [...TORSO, { y: 205, a: 28, b: 18 }, { y: 238, a: 31, b: 20 }],
  apprentice: [...TORSO, { y: 206, a: 28, b: 17.5 }, { y: 228, a: 30, b: 18.5 }],
};

const CLOAK: Section[] = [
  { y: 101, a: 12, b: 10 }, { y: 106, a: 23, b: 13 }, { y: 114, a: 32, b: 16 }, { y: 150, a: 31, b: 19 },
  { y: 205, a: 33, b: 22 }, { y: 284, a: 41, b: 27 },
];
const CAPELET: Section[] = [{ y: 100, a: 11, b: 10 }, { y: 105, a: 23, b: 13 }, { y: 114, a: 34, b: 18 }, { y: 146, a: 37, b: 22 }];

function stroke(pen: Pen, pts: readonly P[], color: string, w: number, extra = ''): void {
  if (pts.length < 2) return;
  pen.add(`<path d="${curve(pen, pts, false)}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" ${extra}/>`);
}

/** Falten: dunkle Rinne mit hellem Grat daneben, nur auf der sichtbaren Seite. */
function folds(c: Ctx, pen: Pen, secs: readonly Section[], base: string, phis: readonly number[], y0: number, y1: number): void {
  for (const phi of phis) {
    const f = facing(c, phi);
    if (f < 0.12) continue;
    const pts = meridian(c, secs, phi, y0, y1, 0.3);
    stroke(pen, pts, shade(base, -0.42), 2.2, `opacity="${fmt(0.35 + 0.4 * f)}"`);
    stroke(pen, pts.map((p) => ({ x: p.x - 2.2, y: p.y })), shade(base, 0.22), 1.2, `opacity="${fmt(0.25 + 0.3 * f)}"`);
  }
}

function hemTrim(c: Ctx, pen: Pen, sec: Section, color: string, w: number, lift: number, wave = 0): void {
  const arc = frontArc(c, { ...sec, y: sec.y - lift }, wave);
  stroke(pen, arc, color, w);
}

/** V-Ausschnitt: Füllung + Saumkante in der Schulfarbe. */
function vNeck(c: Ctx, pen: Pen, secs: readonly Section[], spread: number, depth: number, fill: string, edge: string | null, w = 2.4): void {
  if (facing(c, 0) < -0.05) return;
  const l = clampVisible(c, -spread), r = clampVisible(c, spread), m = clampVisible(c, 0);
  const pts = [
    bodyP(c, surf(secAt(secs, 104), l, 0.5)),
    bodyP(c, surf(secAt(secs, lerp(104, depth, 0.5)), lerp(l, m, 0.5), 0.5)),
    bodyP(c, surf(secAt(secs, depth), m, 0.5)),
    bodyP(c, surf(secAt(secs, lerp(104, depth, 0.5)), lerp(r, m, 0.5), 0.5)),
    bodyP(c, surf(secAt(secs, 104), r, 0.5)),
  ];
  pen.add(`<path d="${poly(pen, pts)}" fill="${fill}"/>`);
  if (edge) {
    stroke(pen, pts.slice(0, 3), edge, w);
    stroke(pen, pts.slice(2), edge, w);
  }
}

function belt(c: Ctx, pen: Pen, secs: readonly Section[], y: number, h: number, fill: string, buckle: string | null): void {
  pen.add(`<path d="${poly(pen, band(c, secs, y, y + h))}" fill="${fill}" ${outline(fill)}/>`);
  if (buckle && facing(c, 0) > 0.25) {
    const p = bodyP(c, surf(secAt(secs, y + h / 2), 0, 1));
    const w = 6 * (0.4 + 0.6 * facing(c, 0));
    pen.track([{ x: p.x - w, y: p.y - 5 }, { x: p.x + w, y: p.y + 5 }]);
    pen.add(`<rect x="${fmt(p.x - w / 2)}" y="${fmt(p.y - h / 2 - 1)}" width="${fmt(w)}" height="${fmt(h + 2)}" rx="1" fill="${buckle}" stroke="${PALETTE.goldDark}" stroke-width="1"/>`);
  }
}

function hood(c: Ctx, pen: Pen, color: string, trim: string): void {
  if (facing(c, 180) < -0.05) return;
  const top = secAt(CLOAK, 104);
  const pts: P[] = [];
  for (let phi = 118; phi <= 242; phi += 12) pts.push(bodyP(c, surf(top, phi, 4)));
  const tipSec = secAt(CLOAK, 138);
  pts.push(bodyP(c, surf(tipSec, 180, 1.5)));
  const fill = hGrad(pen, color, 0.08, -0.4);
  pen.add(`<path d="${curve(pen, pts, true)}" fill="${fill}" ${outline(color)}/>`);
  stroke(pen, pts.slice(0, -1), trim, 2);
}

function drawRobe(c: Ctx, pen: Pen): void {
  const { col } = c;
  const outfit = SKIRTS[c.ap.outfit] ? c.ap.outfit : 'novice';
  const secs = SKIRTS[outfit]!;
  const hem = secs[secs.length - 1]!;
  const foldPhis = [-62, -28, 8, 40, 72, 118, 150, -150, -118, 180];

  if (outfit === 'traveler') {
    const cloakFill = hGrad(pen, col.robe, 0.12, -0.42);
    pen.add(`<path d="${curve(pen, garment(c, CLOAK, 1.2), true)}" fill="${cloakFill}" ${outline(col.robe)}/>`);
    folds(c, pen, CLOAK, col.robe, foldPhis, 160, 282);
    // Offene Vorderseite: Unterrobe und Hemd.
    const open = 30;
    if (facing(c, 0) > -0.2) {
      const l = clampVisible(c, -open), r = clampVisible(c, open);
      if (r - l > 6) {
        const inner = shade(col.robe, -0.55);
        const left = meridian(c, CLOAK, l, 112, 282, 0.4), right = meridian(c, CLOAK, r, 112, 282, 0.4);
        const bottom: P[] = [];
        for (let i = 1; i < 6; i++) bottom.push(bodyP(c, surf(secAt(CLOAK, 282), lerp(l, r, i / 6), 0.4)));
        pen.add(`<path d="${poly(pen, [...left, ...bottom, ...right.reverse()])}" fill="${hGrad(pen, inner, 0.1, -0.3)}"/>`);
        vNeck(c, pen, CLOAK, 22, 136, PALETTE.linen, null);
        stroke(pen, meridian(c, CLOAK, l, 112, 282, 0.6), col.trim, 2.2);
        stroke(pen, meridian(c, CLOAK, r, 112, 282, 0.6), col.trim, 2.2);
      }
    }
    belt(c, pen, CLOAK, 164, 5, PALETTE.leather, PALETTE.gold);
    hemTrim(c, pen, secAt(CLOAK, 284), col.trim, 2.6, 2, 1.2);
    // Schulterumhang mit Saum in der Schulfarbe.
    const capFill = hGrad(pen, col.robeDark, 0.1, -0.35);
    pen.add(`<path d="${curve(pen, garment(c, CAPELET), true)}" fill="${capFill}" ${outline(col.robeDark)}/>`);
    hemTrim(c, pen, CAPELET[CAPELET.length - 1]!, col.trim, 2.4, 1.2);
    hood(c, pen, col.robeDark, col.trim);
    if (facing(c, 0) > 0.1) {
      const p = bodyP(c, surf(secAt(CAPELET, 108), 0, 1.5));
      pen.track([p], 6);
      pen.add(`<circle cx="${fmt(p.x)}" cy="${fmt(p.y)}" r="3.6" fill="${PALETTE.gold}" stroke="${PALETTE.goldDark}" stroke-width="1"/>`);
    }
    return;
  }

  const fill = hGrad(pen, col.robe, 0.13, -0.4);
  pen.add(`<path d="${curve(pen, garment(c, secs, outfit === 'novice' ? 1.2 : 0.6), true)}" fill="${fill}" ${outline(col.robe)}/>`);

  if (outfit === 'novice') {
    folds(c, pen, secs, col.robe, foldPhis, 168, 280);
    // Schatten unter der Brust/Taille für Volumen.
    pen.add(`<path d="${poly(pen, band(c, secs, 158, 166))}" fill="${col.robeDark}" opacity="0.35"/>`);
    vNeck(c, pen, secs, 26, 138, col.robeDark, col.trim, 2.6);
    if (facing(c, 0) > 0.1) stroke(pen, meridian(c, secs, clampVisible(c, 0), 140, 281, 0.5), col.trim, 2.2, 'opacity="0.9"');
    // Goldene Kordel.
    stroke(pen, frontArc(c, secAt(secs, 162)), PALETTE.gold, 2.2);
    if (facing(c, -25) > 0.2) {
      const k = bodyP(c, surf(secAt(secs, 162), -25, 1));
      stroke(pen, [k, { x: k.x - 1, y: k.y + 12 }, { x: k.x + 1, y: k.y + 22 }], PALETTE.gold, 1.6);
      stroke(pen, [k, { x: k.x + 3, y: k.y + 10 }, { x: k.x + 4, y: k.y + 18 }], PALETTE.gold, 1.6);
    }
    hemTrim(c, pen, hem, col.trim, 4.2, 2.4, 1.2);
    hemTrim(c, pen, hem, PALETTE.gold, 1.1, 6, 1.2);
    hood(c, pen, col.robeDark, col.trim);
    return;
  }

  if (outfit === 'scholar') {
    folds(c, pen, secs, col.robe, [-50, -12, 30, 64, 130, 170, -140], 182, 236);
    vNeck(c, pen, secs, 34, 142, PALETTE.linen, shade(col.robe, -0.45), 1.6);
    // Knopfleiste.
    if (facing(c, 0) > 0.2) {
      for (const y of [128, 140, 152, 196, 212]) {
        const p = bodyP(c, surf(secAt(secs, y), clampVisible(c, 0), 0.8));
        pen.track([p], 3);
        pen.add(`<circle cx="${fmt(p.x)}" cy="${fmt(p.y)}" r="1.5" fill="${PALETTE.gold}"/>`);
      }
    }
    belt(c, pen, secs, 166, 7, PALETTE.leather, PALETTE.gold);
    hemTrim(c, pen, hem, col.trim, 3.6, 1.8, 0.6);
    // Buch am Gürtel (linke Körperseite).
    const f = facing(c, 88);
    if (f > -0.25) {
      const p = bodyP(c, surf(secAt(secs, 186), 88, 3));
      const w = 7 + 5 * Math.abs(Math.sin((88 + c.th) * DEG));
      pen.track([{ x: p.x - w / 2, y: p.y - 9 }, { x: p.x + w / 2, y: p.y + 11 }]);
      pen.add(`<rect x="${fmt(p.x - w / 2)}" y="${fmt(p.y - 9)}" width="${fmt(w)}" height="19" rx="1.5" fill="${PALETTE.book}" stroke="${PALETTE.gold}" stroke-width="1.1"/>`);
    }
    return;
  }

  // apprentice: Tunika mit Schärpe in der Schulfarbe.
  folds(c, pen, secs, col.robe, [-40, 0, 40, 150, -150], 188, 226);
  const collar = frontArc(c, secAt(secs, 104));
  stroke(pen, collar, PALETTE.linen, 3.4);
  const runs: P[][] = [];
  let cur: P[] = [];
  const sash = (phi: number, y: number) => {
    if (facing(c, phi) <= 0.02) { if (cur.length) { runs.push(cur); cur = []; } return; }
    cur.push(bodyP(c, surf(secAt(secs, y), phi, 1)));
  };
  for (let i = 0; i <= 16; i++) sash(lerp(-62, 70, i / 16), lerp(110, 184, i / 16));
  if (cur.length) { runs.push(cur); cur = []; }
  for (let i = 0; i <= 16; i++) sash(lerp(110, 298, i / 16), lerp(184, 110, i / 16));
  if (cur.length) runs.push(cur);
  for (const run of runs) {
    stroke(pen, run, shade(col.trim, -0.35), 7.4);
    stroke(pen, run, col.trim, 5.6);
    stroke(pen, run.map((p) => ({ x: p.x, y: p.y - 2.4 })), PALETTE.gold, 0.9, 'opacity="0.85"');
  }
  belt(c, pen, secs, 184, 5, PALETTE.leather, PALETTE.gold);
  hemTrim(c, pen, hem, col.robeDark, 3, 1.6);
}

/* ------------------------------------------------------------------ Arme und Beine */

interface SleeveStyle { half: number[]; cuff: string; cuffW: number }

function sleeveStyle(c: Ctx): SleeveStyle {
  switch (c.ap.outfit) {
    case 'traveler': return { half: [8, 7.5, 7, 6.8], cuff: PALETTE.gold, cuffW: 1.6 };
    case 'scholar': return { half: [7.6, 7, 6.6, 6.4], cuff: PALETTE.linen, cuffW: 3 };
    case 'apprentice': return { half: [7.6, 7, 6.4, 6], cuff: PALETTE.linen, cuffW: 3 };
    default: return { half: [8, 8.4, 10, 12.5], cuff: c.col.trim, cuffW: 3.2 };
  }
}

const ARM = { shoulder: { s: 24, f: 0, y: 113 }, elbow: { s: 29, f: 1.5, y: 148 }, wrist: { s: 31, f: 3.5, y: 180 }, hand: { s: 31, f: 4.5, y: 189 } };

function armJoints(c: Ctx, side: 1 | -1) {
  const m = (p: V3) => bodyP(c, { ...p, s: p.s * side });
  return { top: m({ s: 23, f: 0, y: 107 }), shoulder: m(ARM.shoulder), elbow: m(ARM.elbow), wrist: m(ARM.wrist), hand: m(ARM.hand) };
}

function drawArm(c: Ctx, pen: Pen, side: 1 | -1): P {
  const j = armJoints(c, side);
  const st = sleeveStyle(c);
  const pts = [j.top, j.shoulder, j.elbow, j.wrist];
  const k = Math.min(1.15, c.bx);
  const shape = ribbon(pts, st.half.map((h) => h * k), 0.1);
  const fill = hGrad(pen, c.col.robe, 0.12, -0.42);
  // Hand zuerst: die Manschette überdeckt das Handgelenk.
  const h = j.hand;
  pen.track([h], 8);
  pen.add(`<ellipse cx="${fmt(h.x)}" cy="${fmt(h.y)}" rx="5" ry="5.8" fill="${rGrad(pen, c.col.skin, 0.12, -0.25)}" ${outline(c.col.skin)}/>`);
  pen.add(`<path d="${curve(pen, shape, true)}" fill="${fill}" ${outline(c.col.robe)}/>`);
  // Innenschatten des Ärmels zur Körperseite.
  stroke(pen, [j.shoulder, j.elbow, j.wrist].map((p) => ({ x: p.x - side * 2.5 * c.cos, y: p.y })), c.col.robeDark, 2, 'opacity="0.45"');
  // Manschette quer zum Unterarm.
  const dx = j.wrist.x - j.elbow.x, dy = j.wrist.y - j.elbow.y, len = Math.hypot(dx, dy) || 1;
  const w = st.half[st.half.length - 1]! * k;
  const nx = -dy / len, ny = dx / len;
  const cuff = [{ x: j.wrist.x + nx * w, y: j.wrist.y + ny * w }, { x: j.wrist.x - (dx / len) * 1.5, y: j.wrist.y + 1.2 }, { x: j.wrist.x - nx * w, y: j.wrist.y - ny * w }];
  stroke(pen, cuff, st.cuff, st.cuffW);
  // Zauberstab in der linken Hand (wie die Paperdoll).
  if (side === 1) {
    const tip = bodyP(c, { s: 39, f: 12, y: 156 });
    const base = bodyP(c, { s: 30, f: 3, y: 196 });
    stroke(pen, [base, tip], PALETTE.leather, 2.6);
    pen.track([tip], 9);
    pen.add(`<circle cx="${fmt(tip.x)}" cy="${fmt(tip.y)}" r="7" fill="${c.col.glow}" opacity="0.28"/><circle cx="${fmt(tip.x)}" cy="${fmt(tip.y)}" r="2.6" fill="${c.col.glow}"/>`);
    pen.add(`<ellipse cx="${fmt(h.x)}" cy="${fmt(h.y + 1)}" rx="4.2" ry="3.4" fill="${c.col.skin}"/>`);
  }
  return j.shoulder;
}

function legColors(c: Ctx): { leg: string; shoe: string; boot: boolean } {
  if (c.ap.outfit === 'apprentice') return { leg: PALETTE.apprenticeTrousers, shoe: PALETTE.boots, boot: true };
  return { leg: PALETTE.scholarTrousers, shoe: shade(PALETTE.boots, -0.25), boot: false };
}

function drawLeg(c: Ctx, pen: Pen, side: 1 | -1): P {
  const m = (p: V3) => bodyP(c, { ...p, s: p.s * side });
  const hip = m({ s: 10, f: 0, y: 184 }), knee = m({ s: 10.5, f: 1.5, y: 236 }), ankle = m({ s: 10, f: 0, y: 280 });
  const { leg, shoe, boot } = legColors(c);
  const k = Math.min(1.12, c.bx);
  pen.add(`<path d="${curve(pen, ribbon([hip, knee, ankle], [8 * k, 6.4 * k, 5.2 * k]), true)}" fill="${hGrad(pen, leg, 0.12, -0.3)}" ${outline(leg)}/>`);
  if (boot) {
    const top = m({ s: 10.3, f: 1, y: 250 });
    pen.add(`<path d="${curve(pen, ribbon([top, ankle], [6.6 * k, 5.8 * k]), true)}" fill="${hGrad(pen, shoe, 0.15, -0.3)}" ${outline(shoe)}/>`);
    stroke(pen, [{ x: top.x - 6.4 * k, y: top.y + 1 }, { x: top.x + 6.4 * k, y: top.y + 1 }], shade(shoe, 0.25), 2);
  }
  // Schuh: Quader um den Knöchel, nach vorn verlängert.
  const corners: P[] = [];
  for (const s of [-4.6, 4.6]) for (const f of [-4.5, 11]) for (const y of [279, 290]) corners.push(m({ s: 10 + s * side, f, y: y - (f > 6 && y === 279 ? -4 : 0) }));
  const h = hull(corners);
  pen.add(`<path d="${curve(pen, h, true)}" fill="${hGrad(pen, shoe, 0.18, -0.35)}" ${outline(shoe)}/>`);
  return hip;
}

/* ------------------------------------------------------------------ Kopf */

/** w = Breite, jaw/p = Verjüngung des Kiefers, low = Kinnhöhe, chin = Kinn nach vorn, cw = Kinnbreite. */
interface FaceShape { w: number; jaw: number; p: number; low: number; chin: number; cw: number }
const FACES: Record<string, FaceShape> = {
  soft: { w: 1, jaw: 0.5, p: 1.5, low: 31, chin: 13, cw: 9 },
  angular: { w: 1.03, jaw: 0.62, p: 3.2, low: 31, chin: 15, cw: 14 },
  round: { w: 1.08, jaw: 0.66, p: 1.3, low: 28.5, chin: 11, cw: 12 },
  long: { w: 0.92, jaw: 0.5, p: 1.5, low: 35, chin: 14, cw: 8 },
  heart: { w: 1.04, jaw: 0.32, p: 1.05, low: 32, chin: 12, cw: 4.5 },
  freckled: { w: 1, jaw: 0.5, p: 1.5, low: 31, chin: 13, cw: 9 },
};
/** Kopfgröße: rund vier Kopflängen Gesamthöhe – gestreckt, aber in Spielgröße noch lesbar. */
const HS = 1.07;
const HEAD_A = 24.5 * HS, HEAD_B = 25.5 * HS, HEAD_UP = 30 * HS;

/** Kopfoberfläche (Azimut phi, Höhenwinkel e in Grad), out = Aufschlag nach außen (Haar). */
function headPt(face: FaceShape, phi: number, e: number, out = 0): V3 {
  const sp = Math.sin(phi * DEG), cp = Math.cos(phi * DEG);
  const ce = Math.cos(e * DEG), se = Math.sin(e * DEG);
  if (e >= 0) {
    return { s: (HEAD_A * face.w + out) * sp * ce, f: (HEAD_B + out) * cp * ce, y: HY - (HEAD_UP + out) * se };
  }
  const k = 1 - (1 - face.jaw) * Math.pow(Math.abs(se), face.p) * (0.55 + 0.45 * Math.max(0, cp));
  const front = Math.max(0, cp);
  const low = face.low * HS * (0.68 + 0.32 * front) + out;
  return {
    s: ((HEAD_A * face.w * k + out) * ce + face.cw * se * se) * sp,
    f: (HEAD_B * k + out) * cp * ce + face.chin * Math.pow(front, 3) * Math.sqrt(Math.abs(se)),
    y: HY + low * Math.abs(se),
  };
}

function faceOf(c: Ctx): FaceShape { return FACES[c.ap.face] ?? FACES.soft!; }

function headCenter(c: Ctx): P { return { x: FOOT_X, y: HY + 2 + c.headDy }; }

function headOutline(c: Ctx, out = 0): P[] {
  const face = faceOf(c);
  const pts: P[] = [];
  for (let phi = -180; phi < 180; phi += 7.5) for (let e = -88; e <= 90; e += 6) pts.push(headP(c, headPt(face, phi, e, out)));
  // Stirn, Nase und Lippen ragen im Profil heraus; der Kopf ist konvex (Hülle statt Sternumriss).
  pts.push(
    headP(c, { s: 0, f: HEAD_B + 0.8, y: HY - 2 }),
    headP(c, { s: 0, f: HEAD_B + 4.6, y: HY + 11 }),
    headP(c, { s: 0, f: HEAD_B + 1.2, y: HY + 21 }),
  );
  return hull(pts);
}

function eye(c: Ctx, pen: Pen, phi: number, mirror: 1 | -1): void {
  const f = facing(c, phi);
  if (f < 0.18) return;
  const face = faceOf(c);
  const p = headP(c, headPt(face, phi, -12, 0.2));
  const style = c.ap.eyes;
  const fs = clamp(f, 0.3, 1);
  const tilt = (style === 'sly' ? -8 : style === 'sharp' ? -12 : 0) * mirror;
  const ry = style === 'wide' ? 4.9 : style === 'sharp' ? 3.1 : style === 'sleepy' ? 2.8 : 4.1;
  const rx = style === 'wide' ? 4.6 : 4.3;
  const ir = style === 'wide' ? 3.3 : 2.9;
  const iy = style === 'sleepy' ? 1 : 0.4;
  pen.track([p], 8);
  let g = `<g transform="translate(${fmt(p.x)} ${fmt(p.y)}) scale(${fmt(fs)} 1) rotate(${tilt})">`;
  g += `<ellipse rx="${rx}" ry="${ry}" fill="${PALETTE.eyeWhite}"/>`;
  g += `<circle cx="${fmt(c.sin * 0.8)}" cy="${iy}" r="${ir}" fill="${c.col.eye}"/>`;
  g += `<circle cx="${fmt(c.sin * 0.9)}" cy="${iy}" r="1.4" fill="${shade(c.col.eye, -0.6)}"/>`;
  g += `<circle cx="-1.1" cy="-1.2" r="1" fill="${PALETTE.highlight}"/>`;
  if (style === 'calm' || style === 'sleepy') g += `<path d="M${-rx - 0.6} ${fmt(-ry * 0.15)}Q0 ${fmt(-ry - 2)} ${rx + 0.6} ${fmt(-ry * 0.15)}L${rx + 0.6} ${-ry - 3}L${-rx - 0.6} ${-ry - 3}Z" fill="${c.col.skin}"/>`;
  g += `<path d="M${fmt(-rx - 0.8)} ${fmt(-ry * 0.2)}Q0 ${fmt(-ry - 1.8)} ${fmt(rx + 0.8)} ${fmt(-ry * 0.2)}" stroke="${PALETTE.lash}" stroke-width="1.5" fill="none" stroke-linecap="round"/>`;
  g += '</g>';
  pen.add(g);
  // Braue
  const by = style === 'wide' ? -8.2 : style === 'sharp' ? -6.2 : -7.2;
  const bt = style === 'sharp' || style === 'sly' ? 2.2 : style === 'sleepy' ? -1 : 0;
  const bw = 5.2 * fs;
  const inner = -mirror * bw, outer = mirror * bw;
  const brow = [{ x: p.x + inner, y: p.y + by + bt }, { x: p.x, y: p.y + by - 1.6 }, { x: p.x + outer, y: p.y + by + 0.4 }];
  stroke(pen, brow, c.col.brow, 1.8);
}

function drawHead(c: Ctx, pen: Pen): P {
  const face = faceOf(c);
  const col = c.col;
  const ear = (phi: number) => {
    const f = facing(c, phi);
    if (f < -0.55) return { draw: () => undefined, front: false };
    const p = headP(c, headPt(face, phi, -6, -1));
    const w = 2.6 + 2.4 * Math.abs(Math.sin((phi + c.th) * DEG)) * (f > 0.3 ? 1 : 0.6);
    return {
      front: f > 0.3,
      draw: () => {
        pen.track([p], 9);
        pen.add(`<ellipse cx="${fmt(p.x)}" cy="${fmt(p.y)}" rx="${fmt(w)}" ry="6.2" fill="${f > 0.3 ? col.skin : col.skinDark}" ${outline(col.skin)}/>`);
        if (f > 0.3) pen.add(`<path d="M${fmt(p.x - w * 0.3)} ${fmt(p.y - 3.4)}Q${fmt(p.x + w * 0.5)} ${fmt(p.y)} ${fmt(p.x - w * 0.2)} ${fmt(p.y + 3.4)}" stroke="${shade(col.skin, -0.35)}" stroke-width="1.1" fill="none"/>`);
      },
    };
  };
  const ears = [ear(-96), ear(96)];
  for (const e of ears) if (!e.front) e.draw();
  const shape = headOutline(c);
  pen.add(`<path d="${curve(pen, shape, true)}" fill="${rGrad(pen, col.skin, 0.1, -0.22)}" ${outline(col.skin)}/>`);
  for (const e of ears) if (e.front) e.draw();
  if (c.th <= 90) {
    let g = '<g data-part="face">';
    const inner = new Pen('x');
    // Wangenröte
    for (const phi of [-40, 40]) {
      const f = facing(c, phi);
      if (f < 0.25) continue;
      const p = headP(c, headPt(face, phi, -32, 0.2));
      inner.add(`<ellipse cx="${fmt(p.x)}" cy="${fmt(p.y)}" rx="${fmt(4.4 * f)}" ry="2.4" fill="${PALETTE.blush}" opacity="0.3"/>`);
    }
    if (c.ap.face === 'freckled') {
      for (const [phi, e] of [[-34, -24], [-28, -30], [-40, -30], [-22, -25], [34, -24], [28, -30], [40, -30], [22, -25]] as const) {
        if (facing(c, phi) < 0.25) continue;
        const p = headP(c, headPt(face, phi, e, 0.3));
        inner.add(`<circle cx="${fmt(p.x)}" cy="${fmt(p.y)}" r="0.85" fill="${shade(col.skin, -0.38)}" opacity="0.8"/>`);
      }
    }
    eye(c, inner, -27, 1);
    eye(c, inner, 27, -1);
    // Nase
    const tip = headP(c, { s: 0, f: HEAD_B + 3.5, y: HY + 11 });
    if (c.th < 20) {
      inner.add(`<path d="M${fmt(tip.x - 1.8)} ${fmt(tip.y + 0.6)}Q${fmt(tip.x)} ${fmt(tip.y + 2.4)} ${fmt(tip.x + 1.8)} ${fmt(tip.y + 0.6)}" stroke="${col.skinDark}" stroke-width="1.4" fill="none" stroke-linecap="round"/>`);
    } else {
      const bridge = headP(c, { s: 0, f: HEAD_B + 0.6, y: HY + 2 });
      inner.add(`<path d="M${fmt(bridge.x - 1)} ${fmt(bridge.y)}L${fmt(tip.x - 0.4)} ${fmt(tip.y)}L${fmt(tip.x - 2.8)} ${fmt(tip.y + 2)}" stroke="${col.skinDark}" stroke-width="1.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`);
    }
    // Mund
    const mouth: P[] = [];
    for (let i = 0; i <= 4; i++) {
      const phi = lerp(-13, 13, i / 4);
      if (facing(c, phi) < 0.15) continue;
      const p = headP(c, headPt(face, phi, -47, 0.2));
      mouth.push({ x: p.x, y: p.y + (i === 2 ? 1.2 : 0) });
    }
    if (mouth.length >= 2) stroke(inner, mouth, PALETTE.mouth, 1.7);
    g += inner.body.join('') + '</g>';
    pen.add(g);
  }
  return { x: FOOT_X, y: HY + 24 + c.headDy };
}

/* ------------------------------------------------------------------ Haar */

interface HairStyle {
  /** Haaransatz als Höhenwinkel je Azimut. */
  line(phi: number): number;
  /** Haardicke über der Kopfhaut, optional je Stelle. */
  vol(phi: number, e: number): number;
  opacity?: number;
  /** Abstand der Strähnenlinien in Grad (0 = keine). */
  strands: number;
}

const tri = (x: number) => { const t = ((x % 2) + 2) % 2; return 1 - Math.abs(t - 1); };
/** Weicher Übergang von a (vorn, |phi| ≤ p0) nach b (|phi| ≥ p1). */
const ramp = (phi: number, p0: number, p1: number, a: number, b: number) => {
  const t = clamp((Math.abs(phi) - p0) / (p1 - p0), 0, 1);
  return lerp(a, b, t * t * (3 - 2 * t));
};
/** Front → Seite → Hinterkopf. */
const around = (phi: number, front: number, side: number, back: number, frontEnd = 40) =>
  Math.abs(phi) <= 90 ? ramp(phi, frontEnd, 90, front, side) : ramp(phi, 90, 150, side, back);

const HAIR: Record<string, HairStyle> = {
  short: { line: (p) => around(p, 34 + (p > 0 ? 5 : -3) * Math.sin(Math.abs(p) * 3 * DEG), 4, -34), vol: () => 2.6, strands: 20 },
  tousled: {
    line: (p) => around(p, 27, 2, -30) - (Math.abs(p) < 120 ? 12 : 7) * tri(p / 13),
    vol: (p, e) => 3.4 + (e > 0 ? 7.5 * tri((p * 0.5 + e) / 15) ** 1.5 : 0),
    strands: 16,
  },
  long: { line: (p) => around(p, 32, -22, -45, 34), vol: () => 3, strands: 14 },
  braid: { line: (p) => around(p, 36, -4, -30), vol: () => 2.4, strands: 12 },
  bun: { line: (p) => around(p, 40, -2, -30), vol: () => 2, strands: 12 },
  curls: {
    line: (p) => around(p, 24, -18, -42) - 6 * tri(p / 11),
    vol: (p, e) => 6 + 3 * Math.cos(e * 12 * DEG) * Math.cos(p * 10 * DEG) + (e < 0 ? 2 : 0),
    strands: 0,
  },
  mohawk: { line: (p) => around(p, 38, 0, -30), vol: () => 0.9, opacity: 0.4, strands: 0 },
  bob: { line: (p) => (Math.abs(p) <= 44 ? 15 : ramp(p, 44, 74, 15, -52)), vol: (_p, e) => 3.4 + (e < 10 ? (10 - e) * 0.09 : 0), strands: 14 },
  ponytail: { line: (p) => around(p, 40, -4, -28), vol: () => 2.2, strands: 12 },
  shaved: { line: (p) => around(p, 38, 2, -30), vol: () => 0.8, opacity: 0.55, strands: 0 },
};

interface Strand { pts: V3[]; half: number[]; tip?: number; kind?: 'beads' }

/** Haarteile außerhalb der Kappe (Zopf, Pferdeschwanz, lange Strähnen) in Kopfkoordinaten. */
function strandsOf(style: string, face: FaceShape): Strand[] {
  switch (style) {
    case 'long': {
      const out: Strand[] = [];
      for (const phi of [-120, -142, -164, 180, 164, 142, 120, -100, 100]) {
        const top = headPt(face, phi, 0, 2);
        const sp = Math.sin(phi * DEG), cp = Math.cos(phi * DEG);
        out.push({
          pts: [top, { s: sp * 26, f: cp * 19 - 3, y: 94 }, { s: sp * 30, f: cp * 17 - 2, y: 118 }, { s: sp * 28.5, f: cp * 17 - 2, y: 140 + Math.abs(Math.sin(phi * 3 * DEG)) * 8 }],
          half: [7.5, 8.5, 8.5, 6.5],
          tip: 7,
        });
      }
      for (const side of [-1, 1]) {
        const top = headPt(face, 80 * side, -6, 2);
        out.push({ pts: [top, { s: 25 * side, f: 9, y: 96 }, { s: 25 * side, f: 14, y: 118 }, { s: 23 * side, f: 16, y: 140 }], half: [4.5, 5.2, 5.4, 4.2], tip: 7 });
      }
      return out;
    }
    case 'ponytail':
      return [{ pts: [{ s: 0, f: -28, y: HY - 10 }, { s: -4, f: -39, y: HY + 2 }, { s: -12, f: -35, y: HY + 30 }, { s: -16, f: -28, y: HY + 62 }], half: [6, 7.5, 6.5, 3.5], tip: 8 }];
    case 'braid':
      return [{ pts: [headPt(face, -122, -18, 2), { s: -25, f: -4, y: 92 }, { s: -23, f: 12, y: 114 }, { s: -20, f: 17, y: 140 }, { s: -19, f: 18, y: 164 }], half: [5.4, 5, 4.6, 4.2, 3.6], kind: 'beads' }];
    default:
      return [];
  }
}

/** Azimut eines Punkts im Kopf-/Körperraum. */
const azimuth = (p: V3) => Math.atan2(p.s, p.f) / DEG;

function drawHair(c: Ctx, pen: Pen): P {
  const styleKey = HAIR[c.ap.hair] ? c.ap.hair : 'short';
  const st = HAIR[styleKey]!;
  const face = faceOf(c);
  const col = c.col;
  const ctr = headCenter(c);
  const fill = rGrad(pen, col.hair, 0.2, -0.38);
  const hairStroke = outline(col.hair);

  // Haarteile hinter Kopf und Rumpf werden mit deren Umriss maskiert (echte Verdeckung).
  const maskId = pen.id();
  pen.defs.push(`<mask id="${maskId}" maskUnits="userSpaceOnUse" x="0" y="0" width="200" height="300"><rect width="200" height="300" fill="#fff"/>`
    + `<path d="${curve(null, headOutline(c), true)}" fill="#000"/><path d="${curve(null, torsoOutline(c), true)}" fill="#000"/></mask>`);
  const back: string[] = [], front: string[] = [];
  const backLayers = { edge: [] as string[], fill: [] as string[], tex: [] as string[] };
  const frontLayers = { edge: [] as string[], fill: [] as string[], tex: [] as string[] };

  const drawStrand = (s: Strand, target: string[], into: Pen) => {
    const pts = s.pts.map((p) => (p.y > 86 ? bodyP(c, p) : headP(c, p)));
    if (s.kind === 'beads') {
      // Geflochtener Zopf: Glieder entlang der Linie, Band in der Schulfarbe.
      const beads: string[] = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i]!, b = pts[i + 1]!;
        for (let t = 0; t < 0.99; t += 0.25) {
          const x = lerp(a.x, b.x, t), y = lerp(a.y, b.y, t);
          const ang = Math.atan2(b.y - a.y, b.x - a.x) / DEG - 90;
          const w = lerp(s.half[i]!, s.half[i + 1]!, t);
          into.track([{ x, y }], w + 3);
          beads.push(`<ellipse cx="${fmt(x + (Math.round(t * 4) % 2 ? 0.9 : -0.9))}" cy="${fmt(y)}" rx="${fmt(w)}" ry="4.2" transform="rotate(${fmt(ang)} ${fmt(x)} ${fmt(y)})" fill="${fill}" ${hairStroke}/>`);
        }
      }
      const end = pts[pts.length - 1]!;
      into.track([end], 10);
      beads.push(`<path d="M${fmt(end.x - 3)} ${fmt(end.y)}L${fmt(end.x)} ${fmt(end.y + 10)}L${fmt(end.x + 3)} ${fmt(end.y)}Z" fill="${col.hair}" ${hairStroke}/>`);
      beads.push(`<rect x="${fmt(end.x - 3.6)}" y="${fmt(end.y - 2.2)}" width="7.2" height="3.4" rx="1.2" fill="${col.trim}"/>`);
      target.push(beads.join(''));
      return;
    }
    // Strähnen einer Gruppe verschmelzen: erst alle Umrisse, dann alle Flächen, dann die Linien.
    const d = curve(into, ribbon(pts, s.half, s.tip ?? 0), true);
    const layer = target === front ? frontLayers : backLayers;
    layer.edge.push(`<path d="${d}" fill="none" stroke="${shade(col.hair, -0.62)}" stroke-width="2.6" stroke-linejoin="round"/>`);
    layer.fill.push(`<path d="${d}" fill="${fill}"/>`);
    for (const off of [-0.35, 0.3]) {
      const line = pts.map((p, i) => ({ x: p.x + off * s.half[Math.min(i, s.half.length - 1)]! * (i ? 1 : 0.3), y: p.y + (i === pts.length - 1 ? 3 : 0) }));
      layer.tex.push(`<path d="${curve(null, line, false)}" fill="none" stroke="${col.hairDark}" stroke-width="1" opacity="0.45"/>`);
    }
  };
  const flushLayers = (l: { edge: string[]; fill: string[]; tex: string[] }, target: string[]) => { target.unshift(...l.edge, ...l.fill, ...l.tex); };

  for (const s of strandsOf(styleKey, face)) {
    if (s.kind === 'beads') {
      // Zopf stückweise: vor oder hinter dem Körper je nach Lage des Glieds.
      let run: V3[] = [], halfs: number[] = [], runFront: boolean | null = null;
      const flush = () => {
        if (run.length >= 2) drawStrand({ pts: run, half: halfs, kind: 'beads' }, runFront ? front : back, pen);
      };
      s.pts.forEach((p, i) => {
        const isFront = facing(c, azimuth(p)) > -0.05;
        if (runFront !== null && isFront !== runFront) { flush(); run = run.slice(-1); halfs = halfs.slice(-1); }
        runFront = isFront; run.push(p); halfs.push(s.half[i]!);
      });
      flush();
      continue;
    }
    const isFront = facing(c, azimuth(s.pts[s.pts.length - 1]!)) > 0;
    drawStrand(s, isFront ? front : back, pen);
  }

  flushLayers(backLayers, back);
  flushLayers(frontLayers, front);

  if (styleKey === 'ponytail') {
    const tie = headP(c, { s: 0, f: -28.5, y: HY - 10 });
    pen.track([tie], 6);
    const tieEl = `<ellipse cx="${fmt(tie.x)}" cy="${fmt(tie.y)}" rx="${fmt(2.4 + 2.4 * Math.abs(c.cos))}" ry="3.4" fill="${col.trim}" ${outline(col.trim)}/>`;
    (facing(c, 180) > 0 ? front : back).push(tieEl);
  }
  if (styleKey === 'bun') {
    const b = headP(c, headPt(face, 180, 40, 9));
    pen.track([b], 14);
    const bun = `<circle cx="${fmt(b.x)}" cy="${fmt(b.y)}" r="11" fill="${fill}" ${hairStroke}/>`
      + `<path d="M${fmt(b.x - 8)} ${fmt(b.y - 2)}Q${fmt(b.x)} ${fmt(b.y - 9)} ${fmt(b.x + 8)} ${fmt(b.y - 1)}M${fmt(b.x - 7)} ${fmt(b.y + 4)}Q${fmt(b.x + 1)} ${fmt(b.y - 2)} ${fmt(b.x + 8)} ${fmt(b.y + 5)}" stroke="${col.hairDark}" stroke-width="1.2" fill="none"/>`
      + `<path d="M${fmt(b.x - 13)} ${fmt(b.y + 6)}L${fmt(b.x + 12)} ${fmt(b.y - 8)}" stroke="${PALETTE.gold}" stroke-width="1.6" stroke-linecap="round"/>`;
    (facing(c, 180) > 0 ? front : back).push(bun);
  }

  if (back.length) pen.add(`<g mask="url(#${maskId})">${back.join('')}</g>`);

  // Kappe: alle bedeckten Punkte der aufgepolsterten Kopfoberfläche, oben vom Umriss, unten vom sichtbaren Haaransatz begrenzt.
  const covered: P[] = [];
  for (let phi = -180; phi < 180; phi += 4) {
    const hl = st.line(phi);
    for (let e = 90; e >= hl; e -= 4) covered.push(headP(c, headPt(face, phi, e, st.vol(phi, e))));
    covered.push(headP(c, headPt(face, phi, hl, st.vol(phi, hl))));
  }
  const cap = polarOutline(covered, ctr.x, ctr.y, 72);
  const lo = -90 - c.th, hi = 90 - c.th;
  const line: P[] = [];
  for (let phi = lo; phi <= hi + 0.01; phi += 3) {
    const hl = st.line(norm(phi));
    line.push(headP(c, headPt(face, norm(phi), hl, Math.min(1.2, st.vol(phi, hl)))));
  }
  const first = line[0]!, last = line[line.length - 1]!;
  const clipPts = [{ x: first.x - 60, y: first.y }, ...line, { x: last.x + 60, y: last.y }, { x: last.x + 60, y: -40 }, { x: first.x - 60, y: -40 }];
  const clipId = pen.id();
  pen.defs.push(`<clipPath id="${clipId}"><path d="${poly(null, clipPts)}"/></clipPath>`);
  const op = st.opacity ? ` fill-opacity="${st.opacity}"` : '';
  let capEl = `<g clip-path="url(#${clipId})"><path d="${curve(pen, cap, true)}" fill="${st.opacity ? col.hair : fill}"${op} ${hairStroke}/>`;
  // Strähnen und Glanz auf der Kappe.
  if (st.strands > 0) {
    for (let phi = lo + 8; phi < hi - 4; phi += st.strands) {
      const p = norm(phi);
      if (facing(c, p) < 0.3) continue;
      const hl = Math.max(st.line(p), -10);
      const pts: P[] = [];
      for (let i = 0; i <= 4; i++) pts.push(headP(c, headPt(face, p, lerp(84, hl + 11, i / 4), st.vol(p, 60) - 0.6)));
      capEl += `<path d="${curve(null, pts, false)}" fill="none" stroke="${col.hairDark}" stroke-width="1" opacity="0.45"/>`;
    }
    const shine: P[] = [];
    for (let phi = -70; phi <= 15; phi += 8) if (facing(c, phi) > 0.2 && st.line(phi) < 50) shine.push(headP(c, headPt(face, phi, 54, st.vol(phi, 54))));
    if (shine.length >= 2) capEl += `<path d="${curve(null, shine, false)}" fill="none" stroke="${PALETTE.highlight}" stroke-opacity="0.3" stroke-width="2.6" stroke-linecap="round"/>`;
  }
  if (styleKey === 'curls') {
    // Locken: unregelmäßig verteilte Kringel mit Glanz oben.
    let k = 0;
    for (let e = 76; e > -40; e -= 19) {
      for (let phi = -180 + (k++ % 2) * 17; phi < 180; phi += 34) {
        const ph = phi + 7 * Math.sin(e * 0.7);
        if (e < st.line(ph) + 6 || facing(c, ph) < 0.15) continue;
        const p = headP(c, headPt(face, ph, e, st.vol(ph, e) - 1.5));
        const r = 3.2 + 1.2 * Math.sin(ph * 0.9 + e);
        capEl += `<path d="M${fmt(p.x - r)} ${fmt(p.y + 1)}A${fmt(r)} ${fmt(r)} 0 1 1 ${fmt(p.x + r * 0.6)} ${fmt(p.y + r * 0.6)}" stroke="${col.hairDark}" stroke-width="1.1" fill="none" opacity="0.5"/>`;
        if (e > 30) capEl += `<path d="M${fmt(p.x - r * 0.7)} ${fmt(p.y - r * 0.4)}Q${fmt(p.x - r * 0.2)} ${fmt(p.y - r)} ${fmt(p.x + r * 0.4)} ${fmt(p.y - r * 0.8)}" stroke="${PALETTE.highlight}" stroke-opacity="0.28" stroke-width="1.1" fill="none"/>`;
      }
    }
  }
  if (styleKey === 'shaved' || styleKey === 'mohawk') {
    for (let phi = -180; phi < 180; phi += 18) {
      for (let e = 70; e > st.line(phi) + 4; e -= 16) {
        if (facing(c, phi) < 0.2) continue;
        const p = headP(c, headPt(face, phi + (e % 32 ? 9 : 0), e, 0.6));
        capEl += `<circle cx="${fmt(p.x)}" cy="${fmt(p.y)}" r="0.5" fill="${col.hairDark}" opacity="0.35"/>`;
      }
    }
  }
  capEl += '</g>';
  pen.add(capEl);

  if (styleKey === 'mohawk') {
    // Kamm: zackiges Band entlang der Mittellinie; von vorn als breiter Streifen (Strichbreite je Ansicht).
    const inner: P[] = [], outer: P[] = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const phi = t < 0.5 ? 0 : 180;
      const e = t < 0.5 ? lerp(36, 90, t * 2) : lerp(90, 4, (t - 0.5) * 2);
      const h = (5 + 15 * Math.sin(t * Math.PI) ** 0.6) * (i % 2 ? 0.8 : 1);
      inner.push(headP(c, headPt(face, phi, e, 0)));
      outer.push(headP(c, headPt(face, phi, e, h)));
    }
    const w = 3 + 4 * Math.abs(c.cos);
    let d = poly(pen, [...inner, ...[...outer].reverse()]);
    if (Math.abs(c.cos) > 0.9) {
      // Von vorn/hinten: Flammenform, unten breit, oben gezackt schmal.
      const top = outer.reduce((m, p) => (p.y < m.y ? p : m), outer[0]!);
      // Unten bis zum sichtbaren Ende des Streifens auf der Kopfhaut (Stirn vorn, Nacken hinten).
      const base = Math.max(...inner.filter((_, i) => facing(c, i / 14 < 0.5 ? 0 : 180) > 0).map((p) => p.y)) - 2;
      const k = Math.abs(c.cos);
      const left: P[] = [], right: P[] = [];
      for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        const hw = (6.5 * (1 - t) ** 0.5 + 1.2) * k + (i % 2 ? -1.4 : 0.6) * (t > 0.1 ? 1 : 0);
        const y = lerp(base, top.y, t);
        left.push({ x: top.x - hw, y });
        right.push({ x: top.x + hw, y });
      }
      const flame = poly(pen, [...left, ...right.reverse()]);
      d = flame;
    }
    pen.track(outer, w / 2 + 1);
    pen.add(`<path d="${d}" fill="none" stroke="${shade(col.hair, -0.62)}" stroke-width="${fmt(w + 2.6)}" stroke-linejoin="round"/>`);
    pen.add(`<path d="${d}" fill="${fill}" stroke="${col.hair}" stroke-width="${fmt(w)}" stroke-linejoin="round"/>`);
    if (Math.abs(c.cos) < 0.9) pen.add(`<path d="${curve(null, outer, false)}" fill="none" stroke="${shade(col.hair, 0.3)}" stroke-width="1.2" opacity="0.6"/>`);
  }

  if (front.length) pen.add(front.join(''));
  return { x: FOOT_X, y: HY + 24 + c.headDy };
}

/* ------------------------------------------------------------------ Extras */

function drawExtras(c: Ctx, pen: Pen, extras: NpcExtras): P {
  const face = faceOf(c);
  const hand = armJoints(c, -1).hand;
  if (extras.staff) {
    // Stab leicht nach vorn geneigt, Kristall auf Kinnhöhe: verdeckt in keiner Ansicht das Gesicht.
    const foot = bodyP(c, { s: -31, f: 1, y: 288 });
    const top = bodyP(c, { s: -34, f: 21, y: 84 });
    pen.add(`<path d="${poly(pen, [foot, top], false)}" stroke="${PALETTE.leather}" stroke-width="4.6" stroke-linecap="round"/>`);
    pen.add(`<path d="${poly(null, [foot, top], false)}" stroke="${shade(PALETTE.leather, 0.3)}" stroke-width="1.2" stroke-linecap="round" transform="translate(-1 0)"/>`);
    pen.track([top], 16);
    pen.add(`<circle cx="${fmt(top.x)}" cy="${fmt(top.y - 6)}" r="14" fill="${PALETTE.staffGem}" opacity="0.28"/>`
      + `<path d="M${fmt(top.x - 5)} ${fmt(top.y + 1)}Q${fmt(top.x)} ${fmt(top.y - 16)} ${fmt(top.x + 5)} ${fmt(top.y + 1)}" stroke="${PALETTE.gold}" stroke-width="2" fill="none"/>`
      + `<circle cx="${fmt(top.x)}" cy="${fmt(top.y - 6)}" r="5.6" fill="${PALETTE.staffGem}" stroke="${shade(PALETTE.staffGem, -0.4)}" stroke-width="1"/>`
      + `<circle cx="${fmt(top.x - 1.6)}" cy="${fmt(top.y - 8)}" r="1.6" fill="${PALETTE.highlight}"/>`);
    pen.track([hand], 7);
    pen.add(`<ellipse cx="${fmt(hand.x)}" cy="${fmt(hand.y - 1)}" rx="4.8" ry="4.4" fill="${c.col.skin}" ${outline(c.col.skin)}/>`);
  }
  if (extras.beard === 'long' && c.th <= 90) {
    const top: P[] = [], bottom: P[] = [];
    for (let phi = -74; phi <= 74; phi += 6) {
      const f = facing(c, phi);
      if (f < -0.05) continue;
      const eTop = ramp(phi, 12, 72, -37, -18);
      top.push(headP(c, headPt(face, phi, eTop, 1)));
      const sp = Math.sin(phi * DEG), cp = Math.cos(phi * DEG);
      const drop = 34 * Math.max(0, Math.cos(phi * 1.15 * DEG)) ** 1.4;
      bottom.push(headP(c, { s: sp * 18, f: cp * 17 + 8, y: HY + 30 + drop }));
    }
    if (top.length >= 2) {
      const shape = [...top, ...bottom.reverse()];
      pen.add(`<g data-extra="beard"><path d="${curve(pen, shape, true)}" fill="${hGrad(pen, PALETTE.beard, 0.2, -0.2)}" ${outline(PALETTE.beard)}/>`);
      for (const phi of [-44, -28, -14, 0, 14, 28, 44]) {
        if (facing(c, phi) < 0.2) continue;
        const a = headP(c, headPt(face, phi, -52, 1)), m = headP(c, { s: Math.sin(phi * DEG) * 13, f: 21, y: HY + 46 }), b = headP(c, { s: Math.sin(phi * DEG) * 6, f: 20, y: HY + 58 });
        pen.add(`<path d="${curve(null, [a, m, b], false)}" fill="none" stroke="${PALETTE.beardShade}" stroke-width="1.1" opacity="0.9"/>`);
      }
      const m: P[] = [];
      for (const phi of [-16, -6, 0, 6, 16]) if (facing(c, phi) > 0.15) m.push(headP(c, headPt(face, phi, phi === 0 ? -41 : -44, 1.5)));
      if (m.length >= 2) pen.add(`<path d="${curve(pen, m, false)}" stroke="${PALETTE.beardShade}" stroke-width="2.6" fill="none" stroke-linecap="round"/>`);
      pen.add('</g>');
    }
  }
  if (extras.glasses && c.th <= 90) {
    const rings: P[] = [];
    for (const phi of [-27, 27]) {
      const f = facing(c, phi);
      if (f < 0.18) continue;
      const p = headP(c, headPt(face, phi, -12, 1.4));
      rings.push(p);
      pen.track([p], 8);
      pen.add(`<ellipse cx="${fmt(p.x)}" cy="${fmt(p.y)}" rx="${fmt(5.6 * clamp(f, 0.3, 1))}" ry="5.2" fill="none" stroke="${PALETTE.glasses}" stroke-width="1.5"/>`);
    }
    if (rings.length === 2) pen.add(`<path d="M${fmt(rings[0]!.x + 4)} ${fmt(rings[0]!.y - 1)}Q${fmt((rings[0]!.x + rings[1]!.x) / 2)} ${fmt(rings[0]!.y - 3)} ${fmt(rings[1]!.x - 4)} ${fmt(rings[1]!.y - 1)}" stroke="${PALETTE.glasses}" stroke-width="1.4" fill="none"/>`);
    if (c.th >= 45 && rings[0]) {
      const ear = headP(c, headPt(face, -96, -6, 0));
      pen.add(`<path d="M${fmt(rings[0].x - 4)} ${fmt(rings[0].y - 1)}L${fmt(ear.x)} ${fmt(ear.y - 2)}" stroke="${PALETTE.glasses}" stroke-width="1.3"/>`);
    }
  }
  return extras.staff ? hand : { x: FOOT_X, y: HY + 24 + c.headDy };
}

/* ------------------------------------------------------------------ Schnittstelle */

function context(appearance: Appearance, school: SchoolKey, view: View): Ctx {
  const th = VIEW_ANGLE[view];
  const b = bodyScale(appearance.body);
  return {
    view, th, cos: Math.cos(th * DEG), sin: Math.sin(th * DEG),
    bx: b.x, by: b.y, headDy: (TORSO[0]!.y - 1 - FOOT_Y) * (b.y - 1),
    col: figureColors(appearance, school), ap: appearance,
  };
}

const EMPTY_LAYOUT: PartLayout = { x: FOOT_X, y: FOOT_Y, w: 1, h: 1, px: FOOT_X, py: FOOT_Y };

/** Ein Teil einer Ansicht: eigenständiges SVG, Ausschnitt im Figurenrahmen und Drehpunkt. */
export function rigPart(appearance: Appearance, school: SchoolKey, view: View, part: RigPart, extras: NpcExtras = {}): RigPartOut {
  const c = context(appearance, school, view);
  const pen = new Pen(`${part}-`);
  let pivot: P;
  switch (part) {
    case 'body': drawBody(c, pen); pivot = bodyP(c, { s: 0, f: 0, y: 182 }); break;
    case 'robe': drawRobe(c, pen); pivot = bodyP(c, { s: 0, f: 0, y: 182 }); break;
    case 'head': pivot = drawHead(c, pen); break;
    case 'hair': pivot = drawHair(c, pen); break;
    case 'armL': pivot = drawArm(c, pen, 1); break;
    case 'armR': pivot = drawArm(c, pen, -1); break;
    case 'legL': pivot = drawLeg(c, pen, 1); break;
    case 'legR': pivot = drawLeg(c, pen, -1); break;
    case 'extras': pivot = drawExtras(c, pen, extras); break;
  }
  if (pen.empty) {
    return { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1" viewBox="0 0 1 1"/>', layout: EMPTY_LAYOUT, empty: true };
  }
  pen.track([pivot], 0);
  const x = Math.floor(pen.minX - 2), y = Math.floor(pen.minY - 2);
  const w = Math.ceil(pen.maxX + 2) - x, h = Math.ceil(pen.maxY + 2) - y;
  const defs = pen.defs.length ? `<defs>${pen.defs.join('')}</defs>` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}" data-rig="${view}:${part}">${defs}${pen.body.join('')}</svg>`;
  return { svg, layout: { x, y, w, h, px: Math.round(pivot.x * 10) / 10, py: Math.round(pivot.y * 10) / 10 }, empty: false };
}

export function rigSvg(appearance: Appearance, school: SchoolKey, view: View, part: RigPart, extras?: NpcExtras): string {
  return rigPart(appearance, school, view, part, extras).svg;
}
