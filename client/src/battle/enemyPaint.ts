// Prozedurale Silhouette je Rig-Teil eines Gegners (Ersatz, bis Task 14/20 gemalte Teile liefert): Form aus dem
// Manifest, weicher Verlauf von Licht oben zu Schatten unten, dunkle gemalte Kontur und Kerzenlicht-Kante (Stilbibel:
// Lichtkanten statt harter Schatten), dazu Augen, Runen (Rauten und Bögen, keine lesbare Schrift) oder Lichtschein.
import { schoolByKey, type SchoolKey } from '@shared/data';
import { shade } from '../ui/palette';
import type { EnemyPartDef, EnemyRigDef } from './enemyRig';

/** Bildpunkte je Rig-Einheit: 100 Einheiten → 400 px, scharf bis 1920×1080 bei großen Gegnern. */
export const PAINT_RES = 4;

const FALLBACK = { school: '#8056CC', school2: '#DDB66B' } as const;

export function partColor(def: EnemyRigDef, color: string | undefined): string {
  const s = def.school && def.school !== 'neutral' ? schoolByKey(def.school as SchoolKey).colors : null;
  if (color === 'school') return s?.[0] ?? FALLBACK.school;
  if (color === 'school2') return s?.[1] ?? FALLBACK.school2;
  return color && /^#[0-9a-f]{6}$/i.test(color) ? color : FALLBACK.school;
}

function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

type Ctx = CanvasRenderingContext2D;

/** Umriss der Form im Rechteck (0, 0, w, h) als Pfad. */
function shapePath(ctx: Ctx, shape: NonNullable<EnemyPartDef['shape']>, w: number, h: number): void {
  ctx.beginPath();
  switch (shape) {
    case 'ellipse':
    case 'ring':
      ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      break;
    case 'capsule':
      ctx.roundRect(0, 0, w, h, Math.min(w, h) / 2);
      break;
    case 'roundRect':
      ctx.roundRect(0, 0, w, h, Math.min(w, h) * 0.22);
      break;
    case 'triangle':
      ctx.moveTo(w / 2, 0); ctx.lineTo(w, h); ctx.quadraticCurveTo(w / 2, h * 0.9, 0, h); ctx.closePath();
      break;
    case 'flame':
      ctx.moveTo(w * 0.55, 0);
      ctx.bezierCurveTo(w * 0.7, h * 0.25, w * 1.05, h * 0.45, w * 0.95, h * 0.72);
      ctx.bezierCurveTo(w * 0.88, h * 0.95, w * 0.6, h, w * 0.5, h);
      ctx.bezierCurveTo(w * 0.3, h, w * 0.05, h * 0.92, w * 0.04, h * 0.7);
      ctx.bezierCurveTo(w * 0.02, h * 0.5, w * 0.25, h * 0.4, w * 0.3, h * 0.18);
      ctx.bezierCurveTo(w * 0.4, h * 0.3, w * 0.42, h * 0.12, w * 0.55, 0);
      break;
    case 'diamond':
      ctx.moveTo(w / 2, 0); ctx.lineTo(w, h * 0.42); ctx.lineTo(w / 2, h); ctx.lineTo(0, h * 0.42); ctx.closePath();
      break;
    case 'wedge':
      ctx.moveTo(0, 0); ctx.quadraticCurveTo(w * 0.6, h * 0.2, w, h / 2); ctx.quadraticCurveTo(w * 0.6, h * 0.8, 0, h); ctx.closePath();
      break;
    case 'crescent':
      ctx.moveTo(0, h * 0.35); ctx.quadraticCurveTo(w / 2, -h * 0.2, w, h * 0.35);
      ctx.lineTo(w * 0.9, h); ctx.quadraticCurveTo(w / 2, h * 0.45, w * 0.1, h); ctx.closePath();
      break;
    case 'book':
      // Aufgeschlagenes Buch: zwei Seitenflügel, die sich am Rücken unten treffen.
      ctx.moveTo(w / 2, h); ctx.lineTo(0, h * 0.78); ctx.lineTo(w * 0.04, h * 0.05); ctx.quadraticCurveTo(w * 0.3, 0, w / 2, h * 0.18);
      ctx.quadraticCurveTo(w * 0.7, 0, w * 0.96, h * 0.05); ctx.lineTo(w, h * 0.78); ctx.closePath();
      break;
    case 'drape': {
      // Glocke mit zerfranstem Saum.
      ctx.moveTo(w * 0.32, 0); ctx.lineTo(w * 0.68, 0);
      ctx.bezierCurveTo(w * 0.9, h * 0.3, w, h * 0.7, w, h * 0.92);
      const teeth = 6;
      for (let i = 1; i <= teeth; i++) {
        const x = w - (w * i) / teeth;
        ctx.lineTo(x + w / teeth / 2, i % 2 ? h : h * 0.86);
        ctx.lineTo(x, h * (i % 2 ? 0.88 : 0.98));
      }
      ctx.bezierCurveTo(0, h * 0.7, w * 0.1, h * 0.3, w * 0.32, 0);
      break;
    }
    case 'spikes': {
      const n = 5;
      ctx.moveTo(0, h);
      for (let i = 0; i < n; i++) {
        const x0 = (w * i) / n, x1 = (w * (i + 1)) / n;
        const tip = i === 2 ? 0 : i % 2 ? h * 0.3 : h * 0.15;
        ctx.lineTo((x0 + x1) / 2, tip); ctx.lineTo(x1, h * 0.8);
      }
      ctx.lineTo(w, h); ctx.closePath();
      break;
    }
  }
}

function eyes(ctx: Ctx, w: number, h: number, kind: 'eyes' | 'glowEyes' | 'buttonEyes', glow: string, r: number): void {
  // Blick nach links (zur Spielfigur): Augen leicht links der Mitte.
  const y = h * 0.48, xs = [w * 0.34, w * 0.6], rx = Math.max(1.5 * r, w * 0.09), ry = Math.max(2 * r, h * 0.12);
  for (const x of xs) {
    ctx.save();
    if (kind === 'glowEyes') {
      ctx.shadowColor = glow; ctx.shadowBlur = 6 * r;
      ctx.fillStyle = shade(glow, 0.5);
      ctx.beginPath(); ctx.ellipse(x, y, rx, ry * 0.6, 0, 0, Math.PI * 2); ctx.fill();
    } else if (kind === 'buttonEyes') {
      ctx.fillStyle = '#2a1d1a';
      ctx.beginPath(); ctx.arc(x, y, rx, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,241,207,0.6)'; ctx.lineWidth = 0.6 * r;
      ctx.beginPath(); ctx.moveTo(x - rx * 0.5, y); ctx.lineTo(x + rx * 0.5, y); ctx.moveTo(x, y - rx * 0.5); ctx.lineTo(x, y + rx * 0.5); ctx.stroke();
    } else {
      ctx.fillStyle = '#fdf8ee';
      ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#2a1d1a';
      ctx.beginPath(); ctx.ellipse(x - rx * 0.3, y + ry * 0.1, rx * 0.55, ry * 0.6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(x - rx * 0.45, y - ry * 0.25, rx * 0.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  if (kind === 'buttonEyes') {
    // Genähter Mund.
    ctx.strokeStyle = 'rgba(42,29,26,0.8)'; ctx.lineWidth = 0.7 * r;
    ctx.beginPath(); ctx.moveTo(w * 0.32, h * 0.72); ctx.quadraticCurveTo(w * 0.47, h * 0.8, w * 0.62, h * 0.72); ctx.stroke();
    for (let i = 0; i < 4; i++) { const x = w * (0.35 + i * 0.08); ctx.beginPath(); ctx.moveTo(x, h * 0.69); ctx.lineTo(x, h * 0.79); ctx.stroke(); }
  }
}

function runes(ctx: Ctx, w: number, h: number, color: string, r: number): void {
  // Rauten, Kreise und Bögen in lockerer Reihe – Runenornament ohne Buchstabenform.
  ctx.save();
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 0.8 * r; ctx.shadowColor = color; ctx.shadowBlur = 3 * r;
  const n = 3, y = h * 0.5, step = w / (n + 1), s = Math.min(step, h) * 0.22;
  for (let i = 1; i <= n; i++) {
    const x = step * i;
    if (i % 2) { ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.7, y); ctx.lineTo(x, y + s); ctx.lineTo(x - s * 0.7, y); ctx.closePath(); ctx.stroke(); }
    else { ctx.beginPath(); ctx.arc(x, y, s * 0.7, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.arc(x, y, s * 0.2, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.beginPath(); ctx.arc(w / 2, y, w * 0.42, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
  ctx.restore();
}

/** Ersatzsilhouette eines Teils als Leinwand; null ohne DOM (Tests ohne Canvas) oder bei unbekanntem Teil. */
export function paintEnemyPart(def: EnemyRigDef, partId: string): HTMLCanvasElement | null {
  const part = def.parts.find((p) => p.id === partId);
  if (!part || typeof document === 'undefined') return null;
  const r = PAINT_RES;
  const [uw, uh] = part.size ?? [20, 20];
  const W = Math.max(4, Math.round(uw * r)), H = Math.max(4, Math.round(uh * r));
  const c = document.createElement('canvas');
  // Leinwand = size × PAINT_RES (das Rig skaliert jedes Bild auf size); die Form sitzt leicht eingerückt, damit Kontur
  // und Schein nicht abgeschnitten werden.
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const inset = Math.min(1.2 * r, W * 0.12, H * 0.12);
  const w = W - inset * 2, h = H - inset * 2;
  const color = partColor(def, part.color);
  const deco = new Set(part.deco ?? []);
  const glowColor = def.school && def.school !== 'neutral' ? partColor(def, 'school') : '#b9a6ff';
  ctx.translate(inset, inset);

  if (deco.has('aura')) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const g = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.min(W, H) / 2);
    g.addColorStop(0, rgba(color, 0.55)); g.addColorStop(0.55, rgba(color, 0.22)); g.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    return c;
  }

  const shape = part.shape ?? 'ellipse';
  if (shape === 'ring') {
    ctx.save();
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.5 * r, Math.min(w, h) * 0.16);
    if (deco.has('glow')) { ctx.shadowColor = color; ctx.shadowBlur = 5 * r; }
    ctx.beginPath(); ctx.ellipse(w / 2, h / 2, w / 2 - ctx.lineWidth / 2, h / 2 - ctx.lineWidth / 2, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    if (deco.has('target')) {
      ctx.fillStyle = '#fff1cf'; ctx.beginPath(); ctx.ellipse(w / 2, h / 2, w * 0.26, h * 0.26, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(w / 2, h / 2, w * 0.12, h * 0.12, 0, 0, Math.PI * 2); ctx.fill();
    }
    return c;
  }

  ctx.save();
  if (deco.has('glow')) { ctx.shadowColor = color; ctx.shadowBlur = 6 * r; }
  shapePath(ctx, shape, w, h);
  const g = ctx.createLinearGradient(w * 0.2, 0, w * 0.8, h);
  g.addColorStop(0, shade(color, 0.28)); g.addColorStop(0.5, color); g.addColorStop(1, shade(color, -0.38));
  ctx.fillStyle = g; ctx.fill();
  ctx.restore();
  // Gemalte Kontur (dunkel, halbtransparent) und warme Lichtkante oben links.
  shapePath(ctx, shape, w, h);
  ctx.strokeStyle = 'rgba(10,10,22,0.55)'; ctx.lineWidth = 1.2 * r; ctx.stroke();
  ctx.save();
  shapePath(ctx, shape, w, h);
  ctx.clip();
  const rim = ctx.createLinearGradient(0, 0, w * 0.6, h * 0.6);
  rim.addColorStop(0, 'rgba(255,241,207,0.35)'); rim.addColorStop(0.35, 'rgba(255,241,207,0)');
  ctx.fillStyle = rim; ctx.fillRect(0, 0, w, h);
  ctx.restore();

  if (deco.has('runes')) runes(ctx, w, h, shape === 'roundRect' && def.key === 'rune_golem' ? '#3CC7B8' : '#DDB66B', r);
  if (deco.has('eyes')) eyes(ctx, w, h, 'eyes', glowColor, r);
  if (deco.has('glowEyes')) eyes(ctx, w, h, 'glowEyes', def.key === 'forgotten_guardian' ? '#8056CC' : glowColor, r);
  if (deco.has('buttonEyes')) eyes(ctx, w, h, 'buttonEyes', glowColor, r);
  return c;
}
