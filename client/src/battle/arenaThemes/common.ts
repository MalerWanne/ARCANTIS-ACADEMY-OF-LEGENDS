// Gemeinsame Bausteine der Arenathemen (Direktive 04, Teil D): Schnittstelle eines Themas (Planung je Profil ohne
// Phaser, Aufbau in Phaser), Schattenstil, Partikelbudget, Runenzeichen des Kampfkreises und Aufbau-Helfer für
// Lichtbahnen, Kampfkreis mit Runenlichtern, schwebende Kristalle und flackernde Lichthöfe. Die Themen selbst liegen in
// arenaThemes/<key>.ts (Ruling 1). Alles hier ist Dekoration: keine Kampfinformation hängt daran.
import { safeTween } from '../tweenSafety';
import type Phaser from 'phaser';
import type { GraphicsProfile } from '../../state/graphicsProfile';
import { shaftTexture } from '../softTextures';

export interface ThemeOptions {
  profile: GraphicsProfile;
  /** Bewegung erlaubt (nicht „Reduzierte Bewegung“). */
  motion: boolean;
  /** Hintergrundanimation des Profils (Niedrig: aus). */
  backgroundAnimation: boolean;
  /** Partikelbudget des Profils (profileParams().particles; 0 bei reduzierter Bewegung). */
  particles: number;
}

/** Was jedes Thema je Profil plant (Grundlage der profilübergreifenden Tests). */
export interface BaseThemePlan {
  circleSpin: boolean;
  circlePulse: boolean;
  runeLights: number;
  runePulse: boolean;
  shafts: number;
  shaftSway: boolean;
  /** Kristalle: Bildanteil x/y und Größenfaktor. */
  crystals: [number, number, number][];
  crystalFloat: boolean;
  /** Summe aller Umgebungspartikel (gleichzeitig lebend) – nie über dem Budget des Profils. */
  particles: number;
}

/** Aufbau-Umgebung, die BattleScene jedem Thema gibt. */
export interface ThemeContext {
  scene: Phaser.Scene;
  /** Bühnen-Container (hinter den Figuren). */
  stage: Phaser.GameObjects.Container;
  width: number;
  height: number;
  /** Grundmaßstab Leinwandpixel je Entwurfspixel (Figur vorn). */
  unit: number;
  /** Mitte und Größe des Kampfkreises in Leinwandpixeln (vor der Bodenstauchung). */
  circle: { x: number; y: number; size: number; squash: number };
  /** Bildanteil (0..1 des gemalten Hintergrunds) → Leinwandpixel (cover). */
  toCanvas: (u: number, v: number) => { x: number; y: number };
  /** Kampfkreis-Textur vorhanden (sonst kein Ring, nur Lichter). */
  circleKey: string | null;
  colors: { rune: string; glow: string };
}

/**
 * Schatten der Figuren je Grafikprofil (blob = nur Fußschatten; soft = zusätzlich Schlagschatten weg vom Hauptlicht;
 * dynamic = dazu ein schwacher zweiter Schatten vom Gegenlicht). `away`: weg von der Arenamitte (Licht hinten in der
 * Mitte), `dir`: feste Richtung (−1 nach links … 1 nach rechts, Hauptlicht auf der Gegenseite).
 */
export interface ShadowStyle {
  main: { mode: 'away' } | { mode: 'dir'; dir: number };
  /** Deckkraft und Länge (× Figurenbreite) des Schlagschattens; Neigung in Grad. */
  alpha: number;
  length: number;
  tilt: number;
  /** Farbe des Schattens (Raumlicht färbt ihn: kühl im Innenhof, violett im Archiv). */
  color: string;
  /** Zweiter Schatten nur in Ultra (dynamic): Richtung wie `main`, Deckkraft. */
  secondary?: { dir: number; alpha: number };
}

/** Bisheriges Verhalten der Trainingsarena (Gate): weg von der Mitte, schwarz, 28 %. */
export const DEFAULT_SHADOW: ShadowStyle = { main: { mode: 'away' }, alpha: 0.28, length: 1.4, tilt: 8, color: '#000000' };

export interface CastShadow {
  /** Versatz zur Figurmitte in Figurenbreiten (× ACTOR_BOX.w × Maßstab). */
  dx: number;
  /** Breite in Figurenbreiten, Höhe in Figurenbreiten. */
  w: number;
  h: number;
  angle: number;
  alpha: number;
  color: string;
}

/** Schlagschatten einer Figur (team 0 = Spieler links, 1 = Gegner rechts) für das Schattenprofil. */
export function castShadows(style: ShadowStyle, shadows: 'blob' | 'soft' | 'dynamic', team: 0 | 1): CastShadow[] {
  if (shadows === 'blob') return [];
  const dir = style.main.mode === 'away' ? (team === 0 ? -1 : 1) : Math.sign(style.main.dir) || 1;
  const out: CastShadow[] = [{
    dx: dir * 0.5 * (style.length / 1.4), w: style.length, h: 0.24, angle: dir * -style.tilt, alpha: style.alpha, color: style.color,
  }];
  if (shadows === 'dynamic' && style.secondary) {
    const d2 = Math.sign(style.secondary.dir) || -dir;
    out.push({ dx: d2 * 0.32, w: style.length * 0.7, h: 0.2, angle: d2 * -style.tilt * 0.6, alpha: style.secondary.alpha, color: style.color });
  }
  return out;
}

/** Partikel auf Quellen verteilen: der Reihe nach je höchstens die gewünschte Zahl, zusammen nie über `budget`. */
export function shareBudget(budget: number, wants: readonly number[]): number[] {
  let left = Math.max(0, Math.floor(Number.isFinite(budget) ? budget : 0));
  return wants.map((w) => {
    const n = Math.max(0, Math.min(Math.floor(w), left));
    left -= n;
    return n;
  });
}

/* ------------------------------------------------------------------ Runenzeichen des Kampfkreises */

/**
 * Bausteine eines Runenzeichens in einem Feld von −1..1: Punkte, Ringe und Bögen (Winkel in Bogenmaß). Bewusst ohne
 * gerade Striche – so liest sich kein Zeichen als Buchstabe (Gate-Review: „A“/„H“ im prozeduralen Kreis).
 */
export type GlyphPart =
  | { k: 'dot'; x: number; y: number; r: number }
  | { k: 'ring'; x: number; y: number; r: number }
  | { k: 'arc'; x: number; y: number; r: number; a0: number; a1: number };

export type Glyph = GlyphPart[];

/** Zeichnet ein Runenzeichen (Mittelpunkt 0/0 des aktuellen Koordinatensystems, Feldgröße `size`). */
export function drawGlyph(ctx: CanvasRenderingContext2D, g: Glyph, size: number): void {
  for (const p of g) {
    ctx.beginPath();
    if (p.k === 'dot') { ctx.arc(p.x * size, p.y * size, Math.max(1, p.r * size), 0, Math.PI * 2); ctx.fill(); continue; }
    if (p.k === 'ring') ctx.arc(p.x * size, p.y * size, p.r * size, 0, Math.PI * 2);
    else ctx.arc(p.x * size, p.y * size, p.r * size, p.a0, p.a1);
    ctx.stroke();
  }
}

/** Leinwand 512×512 für einen Kampfkreis (weiß auf transparent, im Spiel getönt), Ursprung in der Mitte. */
export function circleCanvas(): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.translate(256, 256);
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.shadowColor = 'rgba(255,255,255,0.8)';
  ctx.shadowBlur = 10;
  ctx.lineCap = 'round';
  return [c, ctx];
}

export function ring(ctx: CanvasRenderingContext2D, r: number, width: number): void {
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();
}

/** Zeichen im Kreis verteilen: `n` Felder auf Radius `r`, Zeichen i % glyphs.length, zur Mitte ausgerichtet. */
export function glyphRing(ctx: CanvasRenderingContext2D, glyphs: readonly Glyph[], n: number, r: number, size: number, width = 2.2): void {
  ctx.lineWidth = width;
  for (let i = 0; i < n; i++) {
    ctx.save();
    ctx.rotate((i / n) * Math.PI * 2);
    ctx.translate(0, -r);
    drawGlyph(ctx, glyphs[i % glyphs.length]!, size);
    ctx.restore();
  }
}

/* ------------------------------------------------------------------ Aufbau-Helfer (Phaser) */

export const hex = (c: string): number => parseInt(c.slice(1), 16);

/** Lichtbahnen: je Bahn Lage (Leinwandpixel, oben), Größe, Neigung; schwanken langsam in der Deckkraft. */
export function buildShafts(
  ctx: ThemeContext, count: number, sway: boolean,
  cfg: { color: string; alpha: number; swayMs: number; at: (i: number) => { x: number; y: number; w: number; h: number; tilt: number } },
): Phaser.GameObjects.Image[] {
  const shaft = count > 0 ? shaftTexture(ctx.scene) : null;
  if (!shaft) return [];
  const out: Phaser.GameObjects.Image[] = [];
  for (let i = 0; i < count; i++) {
    const p = cfg.at(i);
    const img = ctx.scene.add.image(p.x, p.y, shaft).setOrigin(0.5, 0).setBlendMode('ADD')
      .setTint(hex(cfg.color)).setRotation(-p.tilt).setAlpha(cfg.alpha * (1 - i * 0.18));
    img.setDisplaySize(p.w, p.h);
    ctx.stage.add(img);
    if (sway) safeTween(ctx.scene, { targets: img, alpha: img.alpha * 0.45, duration: cfg.swayMs + i * 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    out.push(img);
  }
  return out;
}

/**
 * Kampfkreis flach auf dem Boden (gestauchter Container): Schein und Ring drehen gegenläufig, der Schein pulsiert;
 * darauf Runenlichter, die der Reihe nach aufleuchten. Liefert den Container (für weitere Bodenzeichen).
 */
export function buildGround(
  ctx: ThemeContext, plan: BaseThemePlan,
  cfg: { spinMs: number; glowSpinMs: number; pulseMs: number; glowAlpha: [number, number]; runeColor: string; runeCycleMs: number; runeTexture?: string | null; runeSize?: number; ringAlpha?: number },
): Phaser.GameObjects.Container {
  const { scene } = ctx;
  const ground = scene.add.container(ctx.circle.x, ctx.circle.y).setScale(1, ctx.circle.squash);
  if (ctx.circleKey) {
    const glow = scene.add.image(0, 0, ctx.circleKey).setTint(hex(ctx.colors.glow)).setBlendMode('ADD').setAlpha(0.35);
    const ringImg = scene.add.image(0, 0, ctx.circleKey).setTint(hex(ctx.colors.rune)).setAlpha(cfg.ringAlpha ?? 0.85);
    glow.setScale((ctx.circle.size * 1.06) / glow.width);
    ringImg.setScale(ctx.circle.size / ringImg.width);
    ground.add([glow, ringImg]);
    if (plan.circleSpin) {
      safeTween(scene, { targets: ringImg, angle: 360, duration: cfg.spinMs, repeat: -1 });
      safeTween(scene, { targets: glow, angle: -360, duration: cfg.glowSpinMs, repeat: -1 });
    }
    if (plan.circlePulse) {
      safeTween(scene, { targets: glow, alpha: { from: cfg.glowAlpha[0], to: cfg.glowAlpha[1] }, duration: cfg.pulseMs, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }
  }
  const tex = cfg.runeTexture ?? (scene.textures.exists('battle:mote') ? 'battle:mote' : null);
  if (tex && plan.runeLights > 0) {
    const r = ctx.circle.size * 0.47;
    const px = (cfg.runeSize ?? 14) * ctx.unit;
    for (let i = 0; i < plan.runeLights; i++) {
      const a = (i / plan.runeLights) * Math.PI * 2;
      const dot = scene.add.image(Math.cos(a) * r, Math.sin(a) * r, tex).setBlendMode('ADD').setTint(hex(cfg.runeColor));
      const k = px / Math.max(1, dot.width);
      dot.setScale(k, k / ctx.circle.squash).setAlpha(plan.runePulse ? 0.15 : 0.45);
      ground.add(dot);
      if (plan.runePulse) {
        safeTween(scene, {
          targets: dot, alpha: 0.9, duration: cfg.runeCycleMs / 8, yoyo: true, repeat: -1, repeatDelay: cfg.runeCycleMs - cfg.runeCycleMs / 4,
          delay: (i / plan.runeLights) * cfg.runeCycleMs, ease: 'Sine.easeInOut',
        });
      }
    }
  }
  ctx.stage.add(ground);
  return ground;
}

/** Schwebende Kristalle mit weichem Lichthof (getönt nach Arena), schweben langsam, wenn erlaubt. */
export function buildCrystals(
  ctx: ThemeContext, plan: BaseThemePlan,
  cfg: { tint: string; glow: string; core: string; size: number; bob: number; periodMs: number },
): void {
  const { scene } = ctx;
  if (!scene.textures.exists('battle:crystal')) return;
  const mote = scene.textures.exists('battle:mote') ? 'battle:mote' : null;
  plan.crystals.forEach(([u, v, k], i) => {
    const p = ctx.toCanvas(u, v);
    const size = cfg.size * ctx.unit * k;
    const parts: Phaser.GameObjects.Image[] = [];
    if (mote) {
      const halo = scene.add.image(p.x, p.y, mote).setBlendMode('ADD').setTint(hex(cfg.glow)).setAlpha(0.55);
      halo.setScale((size * 4.2) / 16);
      parts.push(halo);
    }
    const crystal = scene.add.image(p.x, p.y, 'battle:crystal').setTint(hex(cfg.tint)).setAlpha(0.8);
    crystal.setScale((size / Math.max(1, crystal.height)) * 1.6);
    const core = scene.add.image(p.x, p.y, 'battle:crystal').setTint(hex(cfg.core)).setBlendMode('ADD').setAlpha(0.35);
    core.setScale(crystal.scaleX * 0.6);
    parts.push(crystal, core);
    ctx.stage.add(parts);
    if (plan.crystalFloat) {
      safeTween(scene, { targets: parts, y: p.y - cfg.bob * ctx.unit, duration: cfg.periodMs + i * 420, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      if (parts[0] && mote) safeTween(scene, { targets: parts[0], alpha: 0.3, duration: cfg.periodMs * 0.7, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }
  });
}

/**
 * Weiche Lichthöfe an gemalten Lichtquellen (Kerzen, Siegel, Brunnen): Bildanteil, Radius in Entwurfspixeln,
 * Deckkraft; flackern bzw. pulsieren, wenn erlaubt (`flickerMs` je Hof leicht versetzt).
 */
export function buildGlows(
  ctx: ThemeContext, at: readonly [number, number, number][], cfg: { color: string; alpha: number; flicker: boolean; flickerMs: number; depth?: number },
): Phaser.GameObjects.Image[] {
  const { scene } = ctx;
  if (!scene.textures.exists('battle:mote') || at.length === 0) return [];
  return at.map(([u, v, r], i) => {
    const p = ctx.toCanvas(u, v);
    const img = scene.add.image(p.x, p.y, 'battle:mote').setBlendMode('ADD').setTint(hex(cfg.color)).setAlpha(cfg.alpha);
    img.setScale((r * 2 * ctx.unit) / 16);
    ctx.stage.add(img);
    if (cfg.flicker) {
      safeTween(scene, { targets: img, alpha: cfg.alpha * 0.55, duration: cfg.flickerMs + (i % 3) * 170, yoyo: true, repeat: -1, ease: 'Sine.easeInOut', delay: (i * 233) % cfg.flickerMs });
    }
    return img;
  });
}

/** Lichtteich unter dem Kampfkreis: Stimmung der Arena (weich, additiv, steht still). */
export function buildLightPool(ctx: ThemeContext, color: string, alpha: number, scaleX = 1, dy = 0): void {
  if (!ctx.scene.textures.exists('battle:mote')) return;
  const img = ctx.scene.add.image(ctx.circle.x, ctx.circle.y + dy * ctx.height, 'battle:mote').setBlendMode('ADD').setTint(hex(color)).setAlpha(alpha);
  img.setScale((ctx.circle.size * 1.3 * scaleX) / 16, (ctx.circle.size * 1.3 * ctx.circle.squash) / 16);
  ctx.stage.add(img);
}

/** Ein Arenathema: Planung je Profil (rein, testbar), Aufbau in Phaser, Schattenstil der Figuren. */
export interface ArenaTheme {
  plan(o: ThemeOptions): BaseThemePlan;
  build(ctx: ThemeContext, o: ThemeOptions): void;
  shadow: ShadowStyle;
}

/** Bildanteil des gemalten Hintergrunds (bw×bh, „cover“ auf w×h skaliert und mittig) → Leinwandpixel. */
export function coverToCanvas(w: number, h: number, bw = 1536, bh = 864): (u: number, v: number) => { x: number; y: number } {
  const k = Math.max(w / bw, h / bh);
  return (u, v) => ({ x: w / 2 + (u - 0.5) * bw * k, y: h / 2 + (v - 0.5) * bh * k });
}
