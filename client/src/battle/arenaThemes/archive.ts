// Thema des Stillen Archivs (Direktive 04, Teil D): Kampfkreis als Siegelkreis (Kette aus Siegelringen um ein
// Schloss aus Ringen) mit eigenen Runen, kaltes Licht schräg aus dem Gitter oben links, Staub tanzt im Lichtstrahl,
// die gemalten Siegel an den Schränken pulsieren violett, Kerzen flackern, Kristalle schweben – je Grafikprofil.
// Lage-Angaben relativ zum gemalten Hintergrund (1536×864, „cover“). Reine Dekoration.
import { safeTween } from '../tweenSafety';
import type Phaser from 'phaser';
import type { GraphicsProfile } from '../../state/graphicsProfile';
import {
  buildCrystals, buildGlows, buildGround, buildLightPool, buildShafts, circleCanvas, glyphRing, hex, ring, shareBudget,
  type ArenaTheme, type BaseThemePlan, type Glyph, type ShadowStyle, type ThemeContext, type ThemeOptions,
} from './common';

export interface ArchiveTheme {
  circle: { spinMs: number; glowSpinMs: number; pulseMs: number; glowAlpha: [number, number] };
  runes: { count: Record<GraphicsProfile, number>; color: string; cycleMs: number };
  /** Lichtstrahl aus dem Deckengitter (Bildanteil), Neigung nach rechts unten (rad), Länge als Bildhöhenanteil. */
  light: { from: [number, number]; shafts: Record<GraphicsProfile, number>; color: string; alpha: number; tilt: number; length: number; swayMs: number };
  crystals: { at: [number, number, number][]; count: Record<GraphicsProfile, number>; tint: string; glow: string; size: number; bob: number; periodMs: number };
  /** Gemalte Siegel an den Schränken (Bildanteil, Radius); Hoch: die ersten `high`, Ultra: alle. */
  seals: { at: [number, number, number][]; high: number; color: string; alpha: number; pulseMs: number };
  /** Staub im Lichtstrahl und Glutfunken an den Kerzen; Anzahl je Profil (Budget deckelt). */
  ambient: { dust: Record<GraphicsProfile, number>; dustColor: string; motes: Record<GraphicsProfile, number>; moteColor: string };
  glows: { candles: [number, number, number][]; high: number; color: string; flickerMs: number };
  pool: { color: string; alpha: number };
  shadow: ShadowStyle;
}

export const ARCHIVE_THEME: ArchiveTheme = {
  circle: { spinMs: 90000, glowSpinMs: 120000, pulseMs: 3600, glowAlpha: [0.18, 0.45] },
  runes: { count: { low: 0, high: 8, ultra: 16 }, color: '#d2b8ff', cycleMs: 7200 },
  light: { from: [0.18, 0.02], shafts: { low: 0, high: 1, ultra: 2 }, color: '#a8c4ff', alpha: 0.13, tilt: 0.5, length: 0.62, swayMs: 8200 },
  crystals: {
    // Zwischen den Schränken über dem Kreis – nicht vor den Köpfen der Figuren.
    at: [[0.47, 0.3, 0.8], [0.62, 0.25, 0.7], [0.83, 0.27, 0.6]],
    count: { low: 0, high: 2, ultra: 3 }, tint: '#d8c4ff', glow: '#7a4cd8', size: 18, bob: 5, periodMs: 4200,
  },
  seals: {
    at: [[0.108, 0.289, 22], [0.918, 0.289, 22], [0.395, 0.35, 12], [0.545, 0.375, 11], [0.263, 0.356, 11], [0.655, 0.35, 11], [0.161, 0.36, 9]],
    high: 2, color: '#a070ff', alpha: 0.7, pulseMs: 2600,
  },
  ambient: { dust: { low: 0, high: 18, ultra: 36 }, dustColor: '#e4ecff', motes: { low: 0, high: 4, ultra: 10 }, moteColor: '#ffcf80' },
  glows: {
    // Kerzen auf den Pfeilersockeln (Hintergrund), die kleine im Gang (Ultra).
    candles: [[0.31, 0.43, 30], [0.747, 0.395, 30], [0.58, 0.46, 12]],
    high: 2, color: '#ffc870', flickerMs: 900,
  },
  pool: { color: '#7458d0', alpha: 0.13 },
  // Licht aus dem Gitter oben links: Schatten fallen nach rechts; in Ultra ein schwacher zweiter von den Kerzen.
  shadow: { main: { mode: 'dir', dir: 1 }, alpha: 0.34, length: 1.5, tilt: 7, color: '#08061a', secondary: { dir: -1, alpha: 0.1 } },
};

export interface ArchivePlan extends BaseThemePlan {
  seals: [number, number, number][];
  sealPulse: boolean;
  dust: number;
  motes: number;
  candles: number;
  glowFlicker: boolean;
}

/** Was je Profil gebaut wird. Niedrig: nur Kreis (dreht), keine Lichter, Siegel, Partikel. Reduzierte Bewegung: steht. */
export function archiveThemePlan(t: ArchiveTheme, o: ThemeOptions): ArchivePlan {
  const anim = o.motion && o.backgroundAnimation;
  const [dust, motes] = o.motion ? shareBudget(o.particles, [t.ambient.dust[o.profile], t.ambient.motes[o.profile]]) : [0, 0];
  return {
    circleSpin: o.motion,
    circlePulse: anim,
    runeLights: t.runes.count[o.profile],
    runePulse: anim,
    shafts: t.light.shafts[o.profile],
    shaftSway: anim,
    crystals: t.crystals.at.slice(0, t.crystals.count[o.profile]),
    crystalFloat: anim,
    seals: o.profile === 'ultra' ? t.seals.at : o.profile === 'high' ? t.seals.at.slice(0, t.seals.high) : [],
    sealPulse: anim,
    dust: dust!,
    motes: motes!,
    candles: o.profile === 'ultra' ? t.glows.candles.length : o.profile === 'high' ? t.glows.high : 0,
    glowFlicker: anim,
    particles: dust! + motes!,
  };
}

/* ------------------------------------------------------------------ Kampfkreis */

/** Runen des Archivs: Siegel (Doppelring mit Kern), Kettenglied, versiegelte Rolle, Wächterauge – keine Striche. */
export const ARCHIVE_GLYPHS: Glyph[] = [
  [{ k: 'ring', x: 0, y: 0, r: 0.72 }, { k: 'ring', x: 0, y: 0, r: 0.42 }, { k: 'dot', x: 0, y: 0, r: 0.14 }],
  [{ k: 'ring', x: -0.3, y: 0, r: 0.42 }, { k: 'ring', x: 0.3, y: 0, r: 0.42 }, { k: 'dot', x: 0, y: -0.75, r: 0.12 }, { k: 'dot', x: 0, y: 0.75, r: 0.12 }],
  [{ k: 'ring', x: 0, y: 0, r: 0.3 }, ...[0, 1, 2, 3].map((k) => ({ k: 'dot' as const, x: Math.cos(Math.PI / 4 + (k * Math.PI) / 2) * 0.72, y: Math.sin(Math.PI / 4 + (k * Math.PI) / 2) * 0.72, r: 0.12 }))],
  [{ k: 'arc', x: 0, y: 0.35, r: 0.75, a0: Math.PI + 0.49, a1: Math.PI * 2 - 0.49 }, { k: 'arc', x: 0, y: -0.35, r: 0.75, a0: 0.49, a1: Math.PI - 0.49 }, { k: 'dot', x: 0, y: 0, r: 0.17 }],
];

/** Kampfkreis 512×512: Doppelring, Runenband, Kette aus acht Siegelringen, darin das Schloss aus Ringen und Punkten. */
export function paintArchiveCircle(): HTMLCanvasElement | null {
  const made = circleCanvas();
  if (!made) return null;
  const [c, ctx] = made;
  ring(ctx, 242, 3);
  ring(ctx, 232, 1.5);
  glyphRing(ctx, ARCHIVE_GLYPHS, 16, 210, 10);
  ring(ctx, 188, 2.5);
  // Kette: acht Siegelringe auf r = 140, verbunden durch nach außen gewölbte Kettenbögen.
  const n = 8, rr = 140;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(x, y, 20, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, y, 12, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
    // Bogen zum nächsten Siegel (Kettenglied), etwas außerhalb der Siegelringe.
    ctx.lineWidth = 2;
    const a1 = a + Math.PI * 2 / n;
    ctx.beginPath(); ctx.arc(0, 0, rr + 6, a + 0.17, a1 - 0.17); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, rr - 6, a + 0.17, a1 - 0.17); ctx.stroke();
  }
  ring(ctx, 96, 2.5);
  // Schloss: vier Bögen um die Mitte (Riegel), dazwischen Punkte, innen Doppelring mit Kern.
  ctx.lineWidth = 2;
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    ctx.beginPath(); ctx.arc(Math.cos(a) * 58, Math.sin(a) * 58, 22, a + Math.PI * 0.6, a + Math.PI * 1.4); ctx.stroke();
    const b = a + Math.PI / 4;
    ctx.beginPath(); ctx.arc(Math.cos(b) * 64, Math.sin(b) * 64, 4, 0, Math.PI * 2); ctx.fill();
  }
  ring(ctx, 26, 2.5);
  ring(ctx, 14, 1.5);
  ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill();
  return c;
}

/* ------------------------------------------------------------------ Aufbau */

/** Baut das Thema (Reihenfolge: Lichtstrahl, Lichtteich, Kreis, Siegel und Kerzen, Kristalle, Partikel). */
export function buildArchiveTheme(ctx: ThemeContext, plan: ArchivePlan, t: ArchiveTheme = ARCHIVE_THEME): void {
  const { scene, stage, height: h, unit: s } = ctx;
  const mote = scene.textures.exists('battle:mote') ? 'battle:mote' : null;

  // Lichtstrahl aus dem Gitter: breit, schräg nach rechts unten; der zweite (Ultra) schmaler und heller im Kern.
  const from = ctx.toCanvas(t.light.from[0], t.light.from[1]);
  const len = h * t.light.length;
  buildShafts(ctx, plan.shafts, plan.shaftSway, {
    color: t.light.color, alpha: t.light.alpha, swayMs: t.light.swayMs,
    at: (i) => ({ x: from.x + i * 6 * s, y: from.y, w: (i ? 70 : 140) * s, h: len, tilt: t.light.tilt }),
  });
  buildLightPool(ctx, t.pool.color, t.pool.alpha);

  buildGround(ctx, plan, { ...t.circle, runeColor: t.runes.color, runeCycleMs: t.runes.cycleMs, ringAlpha: 0.7 });

  // Siegel: violetter Schein über den gemalten Siegeln, der langsam an- und abschwillt (versetzt).
  if (mote) {
    plan.seals.forEach(([u, v, r], i) => {
      const p = ctx.toCanvas(u, v);
      const img = scene.add.image(p.x, p.y, mote).setBlendMode('ADD').setTint(hex(t.seals.color)).setAlpha(t.seals.alpha);
      img.setScale((r * 2.4 * s) / 16);
      stage.add(img);
      if (plan.sealPulse) {
        safeTween(scene, { targets: img, alpha: t.seals.alpha * 0.25, scale: img.scale * 0.8, duration: t.seals.pulseMs + i * 370, yoyo: true, repeat: -1, ease: 'Sine.easeInOut', delay: i * 450 });
      }
    });
  }
  buildGlows(ctx, t.glows.candles.slice(0, plan.candles), { color: t.glows.color, alpha: 0.42, flicker: plan.glowFlicker, flickerMs: t.glows.flickerMs });

  buildCrystals(ctx, plan, { tint: t.crystals.tint, glow: t.crystals.glow, core: '#f4eeff', size: t.crystals.size, bob: t.crystals.bob, periodMs: t.crystals.periodMs });

  // Staub im Lichtstrahl: Punkte entstehen entlang des Strahls (in seiner Breite) und treiben langsam.
  if (mote && plan.dust > 0) {
    const dx = Math.sin(t.light.tilt), dy = Math.cos(t.light.tilt);
    const zone = {
      getRandomPoint(q: Phaser.Types.Math.Vector2Like) {
        const along = (0.12 + Math.random() * 0.8) * len;
        const across = (Math.random() - 0.5) * 110 * s * (0.5 + along / len);
        q.x = from.x + dx * along + dy * across;
        q.y = from.y + dy * along - dx * across;
      },
    };
    stage.add(scene.add.particles(0, 0, mote, {
      emitZone: { type: 'random', source: zone },
      lifespan: { min: 3200, max: 5600 }, speedX: { min: -6 * s, max: 6 * s }, speedY: { min: -4 * s, max: 7 * s },
      scale: { min: 0.12 * s, max: 0.32 * s },
      alpha: { onEmit: () => 0, onUpdate: (_p: Phaser.GameObjects.Particles.Particle, _k: string, k: number) => Math.min(1, k * 4, (1 - k) * 3) * 0.8 },
      tint: hex(t.ambient.dustColor), blendMode: 'ADD', frequency: 4400 / plan.dust, maxAliveParticles: plan.dust, advance: 5000,
    }));
  }
  // Glutfunken steigen von den Kerzen auf.
  if (mote && plan.motes > 0 && plan.candles > 0) {
    const pts = t.glows.candles.slice(0, plan.candles).map(([u, v]) => ctx.toCanvas(u, v));
    const zone = { getRandomPoint(q: Phaser.Types.Math.Vector2Like) { const p = pts[Math.floor(Math.random() * pts.length)]!; q.x = p.x + (Math.random() - 0.5) * 14 * s; q.y = p.y - 6 * s; } };
    stage.add(scene.add.particles(0, 0, mote, {
      emitZone: { type: 'random', source: zone },
      lifespan: { min: 1200, max: 2200 }, speedY: { min: -26 * s, max: -12 * s }, speedX: { min: -5 * s, max: 5 * s },
      scale: { start: 0.3 * s, end: 0 }, alpha: { start: 0.9, end: 0 }, tint: hex(t.ambient.moteColor), blendMode: 'ADD',
      frequency: 1800 / plan.motes, maxAliveParticles: plan.motes, advance: 2000,
    }));
  }
}

export const ARCHIVE_ARENA: ArenaTheme = {
  plan: (o) => archiveThemePlan(ARCHIVE_THEME, o),
  build: (ctx, o) => buildArchiveTheme(ctx, archiveThemePlan(ARCHIVE_THEME, o)),
  shadow: ARCHIVE_THEME.shadow,
};
