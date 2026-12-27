// Thema des Verzauberten Innenhofs (Direktive 04, Teil D): Kampfkreis als Frostblume mit eigenen Runen (Blüte, Halo,
// Frostwelle), kühles Mondlicht von oben links, Eisnebel über den Fliesen, fallende Blütenblätter aus den beiden
// Bäumen und dem Zweig im Vordergrund, glitzernder Brunnen, Laternenschein, Eiskristalle – je Grafikprofil abgestuft.
// Lage-Angaben relativ zum gemalten Hintergrund (1536×864, „cover“). Reine Dekoration.
import { safeTween } from '../tweenSafety';
import type Phaser from 'phaser';
import type { GraphicsProfile } from '../../state/graphicsProfile';
import {
  buildCrystals, buildGlows, buildGround, buildLightPool, buildShafts, circleCanvas, glyphRing, hex, ring, shareBudget,
  type ArenaTheme, type BaseThemePlan, type Glyph, type GlyphPart, type ShadowStyle, type ThemeContext, type ThemeOptions,
} from './common';

export interface CourtyardTheme {
  circle: { spinMs: number; glowSpinMs: number; pulseMs: number; glowAlpha: [number, number] };
  runes: { count: Record<GraphicsProfile, number>; color: string; cycleMs: number };
  /** Mondlicht von oben links (Mond im Bild oben links). */
  light: { shafts: Record<GraphicsProfile, number>; color: string; alpha: number; tilt: number; swayMs: number };
  crystals: { at: [number, number, number][]; count: Record<GraphicsProfile, number>; tint: string; glow: string; size: number; bob: number; periodMs: number };
  /** Eisnebel: Schwaden (Bildanteil, Breite in Entwurfspixeln), Anzahl je Profil, Driftweg, Dauer. */
  mist: { at: [number, number, number][]; count: Record<GraphicsProfile, number>; color: string; alpha: number; drift: number; driftMs: number };
  /** Blütenblätter fallen aus den Kronen (Bildanteil); Glitzern am Brunnen. Anzahl je Profil (Budget deckelt). */
  ambient: { petals: Record<GraphicsProfile, number>; petalSources: [number, number][]; glints: Record<GraphicsProfile, number>; glintAt: [number, number]; glintColor: string };
  glows: { lanterns: [number, number, number][]; high: number; fountain: [number, number, number]; lantern: string; fountainColor: string; flickerMs: number };
  pool: { color: string; alpha: number };
  shadow: ShadowStyle;
}

export const COURTYARD_THEME: CourtyardTheme = {
  circle: { spinMs: 60000, glowSpinMs: 80000, pulseMs: 2800, glowAlpha: [0.2, 0.5] },
  runes: { count: { low: 0, high: 6, ultra: 12 }, color: '#e0fbff', cycleMs: 5600 },
  light: { shafts: { low: 0, high: 2, ultra: 3 }, color: '#b8d8ff', alpha: 0.08, tilt: 0.42, swayMs: 7600 },
  crystals: {
    // Über dem Brunnen und zwischen den Bögen – nicht vor den Köpfen der Figuren.
    at: [[0.42, 0.29, 0.8], [0.58, 0.27, 0.75], [0.36, 0.22, 0.6]],
    count: { low: 0, high: 2, ultra: 3 }, tint: '#e0fbff', glow: '#6ad8e8', size: 19, bob: 6, periodMs: 3400,
  },
  mist: {
    // Kalter Nebel am Fuß der Bögen und über den hinteren Fliesen (hinter den Figuren).
    at: [[0.2, 0.46, 520], [0.78, 0.47, 560], [0.5, 0.43, 480], [0.33, 0.53, 640], [0.68, 0.55, 640], [0.08, 0.56, 420], [0.92, 0.57, 420], [0.5, 0.6, 760]],
    count: { low: 2, high: 5, ultra: 8 }, color: '#bfe6ff', alpha: 0.24, drift: 46, driftMs: 9000,
  },
  ambient: {
    petals: { low: 0, high: 16, ultra: 34 }, petalSources: [[0.28, 0.12], [0.79, 0.2], [0.9, 0.08]],
    glints: { low: 0, high: 8, ultra: 16 }, glintAt: [0.5, 0.31], glintColor: '#dff4ff',
  },
  glows: {
    // Laternen an den Bögen; Hoch zeigt die ersten `high` (Vordergrund-Laterne zuerst), Ultra alle.
    lanterns: [[0.137, 0.28, 40], [0.054, 0.24, 26], [0.956, 0.23, 26], [0.167, 0.33, 20], [0.842, 0.33, 20], [0.213, 0.4, 16], [0.38, 0.37, 14], [0.625, 0.37, 14], [0.76, 0.4, 16]],
    high: 3, fountain: [0.5, 0.33, 70], lantern: '#ffcf8a', fountainColor: '#8fe6ff', flickerMs: 1100,
  },
  pool: { color: '#5ab8e8', alpha: 0.14 },
  // Mond oben links: Schatten fallen nach rechts, kühl getönt; in Ultra ein schwacher zweiter von den Laternen rechts.
  shadow: { main: { mode: 'dir', dir: 1 }, alpha: 0.3, length: 1.6, tilt: 9, color: '#06142a', secondary: { dir: -1, alpha: 0.1 } },
};

export interface CourtyardPlan extends BaseThemePlan {
  mist: [number, number, number][];
  mistDrift: boolean;
  petals: number;
  glints: number;
  lanterns: number;
  fountain: boolean;
  glowFlicker: boolean;
}

/**
 * Was je Profil gebaut wird. Niedrig: zwei stehende Nebelschwaden (Stimmung, kostet keine Partikel), Kreis dreht;
 * keine Lichter, Kristalle, Blätter. Reduzierte Bewegung: alles steht, keine Partikel.
 */
export function courtyardThemePlan(t: CourtyardTheme, o: ThemeOptions): CourtyardPlan {
  const anim = o.motion && o.backgroundAnimation;
  const [petals, glints] = o.motion ? shareBudget(o.particles, [t.ambient.petals[o.profile], Math.min(t.ambient.glints[o.profile], Math.floor(o.particles / 4))]) : [0, 0];
  return {
    circleSpin: o.motion,
    circlePulse: anim,
    runeLights: t.runes.count[o.profile],
    runePulse: anim,
    shafts: t.light.shafts[o.profile],
    shaftSway: anim,
    crystals: t.crystals.at.slice(0, t.crystals.count[o.profile]),
    crystalFloat: anim,
    mist: t.mist.at.slice(0, t.mist.count[o.profile]),
    mistDrift: anim,
    petals: petals!,
    glints: glints!,
    lanterns: o.profile === 'ultra' ? t.glows.lanterns.length : o.profile === 'high' ? t.glows.high : 0,
    fountain: o.profile !== 'low',
    glowFlicker: anim,
    particles: petals! + glints!,
  };
}

/* ------------------------------------------------------------------ Kampfkreis */

/** Runen des Innenhofs: Blüte aus fünf Punkten, Halo über einem Ring, Frostwelle, Zwillingsringe – keine Striche. */
export const COURTYARD_GLYPHS: Glyph[] = [
  [
    ...[0, 1, 2, 3, 4].map((k): GlyphPart => ({ k: 'dot', x: Math.sin((k / 5) * Math.PI * 2) * 0.6, y: -Math.cos((k / 5) * Math.PI * 2) * 0.6, r: 0.13 })),
    { k: 'ring', x: 0, y: 0, r: 0.2 },
  ],
  [{ k: 'ring', x: 0, y: 0.15, r: 0.36 }, { k: 'arc', x: 0, y: 0.15, r: 0.72, a0: Math.PI + 0.5, a1: Math.PI * 2 - 0.5 }, { k: 'dot', x: 0, y: 0.15, r: 0.1 }],
  [{ k: 'arc', x: 0, y: -0.3, r: 0.32, a0: 0.25, a1: Math.PI - 0.25 }, { k: 'arc', x: 0, y: -0.3, r: 0.6, a0: 0.3, a1: Math.PI - 0.3 }, { k: 'arc', x: 0, y: -0.3, r: 0.88, a0: 0.45, a1: Math.PI - 0.45 }, { k: 'dot', x: 0, y: -0.3, r: 0.13 }],
  [{ k: 'ring', x: -0.42, y: 0.2, r: 0.26 }, { k: 'ring', x: 0.42, y: 0.2, r: 0.26 }, { k: 'dot', x: 0, y: -0.55, r: 0.13 }],
];

/** Kampfkreis 512×512: Doppelring, Runenband, sechsarmiger Froststern mit Seitenzweigen, Blütenkranz in der Mitte. */
export function paintCourtyardCircle(): HTMLCanvasElement | null {
  const made = circleCanvas();
  if (!made) return null;
  const [c, ctx] = made;
  ring(ctx, 240, 4);
  ring(ctx, 228, 1.5);
  glyphRing(ctx, COURTYARD_GLYPHS, 12, 207, 11);
  ring(ctx, 186, 2.5);
  // Froststern: sechs Arme mit je zwei Zweigpaaren (Ornament, nicht Schrift), Spitzen als Punkte.
  ctx.lineWidth = 2.5;
  for (let k = 0; k < 6; k++) {
    ctx.save();
    ctx.rotate((k / 6) * Math.PI * 2);
    ctx.beginPath(); ctx.moveTo(0, -64); ctx.lineTo(0, -168); ctx.stroke();
    for (const [at, len] of [[96, 26], [132, 18]] as const) {
      ctx.beginPath(); ctx.moveTo(0, -at); ctx.lineTo(-len * 0.8, -at - len); ctx.moveTo(0, -at); ctx.lineTo(len * 0.8, -at - len); ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(0, -174, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  ring(ctx, 58, 2.5);
  // Blütenkranz: fünf Blütenblätter (Ellipsen) um einen Ring.
  ctx.lineWidth = 2;
  for (let k = 0; k < 5; k++) {
    ctx.save();
    ctx.rotate((k / 5) * Math.PI * 2);
    ctx.beginPath(); ctx.ellipse(0, -30, 9, 17, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  ring(ctx, 9, 2);
  return c;
}

/* ------------------------------------------------------------------ Blütenblatt */

const PETAL_TEXTURE = 'battle:courtyard:petal';

/** Blütenblatt 16×10: blassrosa, zur Spitze heller, leicht weich (Farbe fest, nicht getönt). */
function petalTexture(scene: Phaser.Scene): string | null {
  if (scene.textures.exists(PETAL_TEXTURE)) return PETAL_TEXTURE;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 10;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createLinearGradient(1, 5, 15, 5);
  g.addColorStop(0, '#e89ab8'); g.addColorStop(0.6, '#f6c6d8'); g.addColorStop(1, '#fff0f4');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(1, 5); ctx.quadraticCurveTo(6, -1, 15, 4); ctx.quadraticCurveTo(13, 6, 15, 7); ctx.quadraticCurveTo(6, 11, 1, 5); ctx.fill();
  scene.textures.addCanvas(PETAL_TEXTURE, c);
  return PETAL_TEXTURE;
}

/* ------------------------------------------------------------------ Aufbau */

/** Baut das Thema (Reihenfolge: Mondlicht, Lichtteich, Nebel, Kreis, Laternen und Brunnen, Kristalle, Partikel). */
export function buildCourtyardTheme(ctx: ThemeContext, plan: CourtyardPlan, t: CourtyardTheme = COURTYARD_THEME): void {
  const { scene, stage, width: w, height: h, unit: s } = ctx;
  const mote = scene.textures.exists('battle:mote') ? 'battle:mote' : null;

  buildShafts(ctx, plan.shafts, plan.shaftSway, {
    color: t.light.color, alpha: t.light.alpha, swayMs: t.light.swayMs,
    at: (i) => ({ x: w * (0.1 + i * 0.15), y: -h * 0.05, w: w * (0.08 + (i % 2) * 0.04), h: h * 1.05, tilt: t.light.tilt }),
  });
  buildLightPool(ctx, t.pool.color, t.pool.alpha);

  // Eisnebel: breite, flache, weiche Schwaden; driften langsam hin und her und atmen in der Deckkraft.
  if (mote) {
    plan.mist.forEach(([u, v, width], i) => {
      const p = ctx.toCanvas(u, v);
      // Additiv: Nebel hellt den Boden kalt auf (normal gemischt verschwand er auf den blauen Fliesen).
      const img = scene.add.image(p.x, p.y, mote).setTint(hex(t.mist.color)).setAlpha(t.mist.alpha).setBlendMode('ADD');
      img.setScale((width * s) / 16, (width * 0.22 * s) / 16);
      stage.add(img);
      if (plan.mistDrift) {
        const dir = i % 2 ? -1 : 1;
        safeTween(scene, { targets: img, x: p.x + dir * t.mist.drift * s, duration: t.mist.driftMs + i * 1300, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        safeTween(scene, { targets: img, alpha: t.mist.alpha * 0.5, duration: t.mist.driftMs * 0.6 + i * 700, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      }
    });
  }

  buildGround(ctx, plan, { ...t.circle, runeColor: t.runes.color, runeCycleMs: t.runes.cycleMs, ringAlpha: 0.72 });

  buildGlows(ctx, t.glows.lanterns.slice(0, plan.lanterns), { color: t.glows.lantern, alpha: 0.38, flicker: plan.glowFlicker, flickerMs: t.glows.flickerMs });
  if (plan.fountain) buildGlows(ctx, [t.glows.fountain], { color: t.glows.fountainColor, alpha: 0.32, flicker: plan.glowFlicker, flickerMs: 3200 });

  buildCrystals(ctx, plan, { tint: t.crystals.tint, glow: t.crystals.glow, core: '#ffffff', size: t.crystals.size, bob: t.crystals.bob, periodMs: t.crystals.periodMs });

  // Blütenblätter: lösen sich aus den Kronen, trudeln drehend und seitlich schwingend zu Boden.
  const petal = plan.petals > 0 ? petalTexture(scene) : null;
  if (petal) {
    const src = t.ambient.petalSources.map(([u, v]) => ctx.toCanvas(u, v));
    const zone = { getRandomPoint(q: Phaser.Types.Math.Vector2Like) { const p = src[Math.floor(Math.random() * src.length)]!; q.x = p.x + (Math.random() - 0.5) * 120 * s; q.y = p.y + (Math.random() - 0.5) * 40 * s; } };
    stage.add(scene.add.particles(0, 0, petal, {
      emitZone: { type: 'random', source: zone },
      lifespan: { min: 4800, max: 7600 }, speedY: { min: 22 * s, max: 46 * s },
      // Wind trägt die Blätter zur Hofmitte: aus den Kronen rechts nach links, aus der linken Krone nach rechts.
      speedX: { onEmit: (p?: Phaser.GameObjects.Particles.Particle) => ((p?.x ?? 0) > w / 2 ? -1 : 1) * (12 + Math.random() * 30) * s },
      rotate: { start: 0, end: 540 }, scale: { min: 1.2 * s, max: 2 * s },
      alpha: { onEmit: () => 0, onUpdate: (_p: Phaser.GameObjects.Particles.Particle, _k: string, k: number) => Math.min(1, k * 6, (1 - k) * 4) * 0.95 },
      frequency: 5200 / plan.petals, maxAliveParticles: plan.petals,
      // Vorlauf: Die Arena beginnt mit Blättern in der Luft (auch nach einem Neuaufbau bei Größenänderung).
      advance: 6000,
    }));
  }
  // Glitzern am Eis des Brunnens.
  if (mote && plan.glints > 0) {
    const f = ctx.toCanvas(t.ambient.glintAt[0], t.ambient.glintAt[1]);
    stage.add(scene.add.particles(f.x, f.y, mote, {
      x: { min: -70 * s, max: 70 * s }, y: { min: -40 * s, max: 30 * s },
      lifespan: { min: 600, max: 1200 }, speed: 0,
      scale: { start: 0.1 * s, end: 0.9 * s, ease: 'Sine.easeOut' }, alpha: { start: 1, end: 0 }, tint: hex(t.ambient.glintColor), blendMode: 'ADD',
      frequency: 1000 / plan.glints, maxAliveParticles: plan.glints,
    }));
  }
}

export const COURTYARD_ARENA: ArenaTheme = {
  plan: (o) => courtyardThemePlan(COURTYARD_THEME, o),
  build: (ctx, o) => buildCourtyardTheme(ctx, courtyardThemePlan(COURTYARD_THEME, o)),
  shadow: COURTYARD_THEME.shadow,
};
