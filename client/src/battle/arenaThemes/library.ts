// Thema der Bibliothek der Geheimnisse (Direktive 04, Teil D): Kampfkreis mit Rosette wie das Maßwerkfenster und
// eigenen Runen (Bögen und Punkte), Mondlicht aus dem großen Fenster, Kerzenschein der Leuchter, schwebende Bücher mit
// violettem Schein, Funken und Staub, Kristalle – je Grafikprofil abgestuft. Lage-Angaben relativ zum gemalten
// Hintergrund (1536×864, „cover“ skaliert), damit Schein und Licht an Fenster, Leuchtern und Lesepult sitzen.
// Reine Dekoration: keine Kampfinformation hängt daran, Niedrig darf sie weglassen.
import { safeTween } from '../tweenSafety';
import type Phaser from 'phaser';
import type { GraphicsProfile } from '../../state/graphicsProfile';
import {
  buildCrystals, buildGlows, buildGround, buildLightPool, buildShafts, circleCanvas, glyphRing, hex, ring, shareBudget,
  type ArenaTheme, type BaseThemePlan, type Glyph, type ShadowStyle, type ThemeContext, type ThemeOptions,
} from './common';

export interface LibraryTheme {
  circle: { spinMs: number; glowSpinMs: number; pulseMs: number; glowAlpha: [number, number] };
  runes: { count: Record<GraphicsProfile, number>; color: string; cycleMs: number };
  /** Mondlicht aus dem Maßwerkfenster (Mitte hinten) auf den Kreis: Bahnen je Profil. */
  light: { shafts: Record<GraphicsProfile, number>; from: [number, number]; color: string; alpha: number; swayMs: number };
  crystals: { at: [number, number, number][]; count: Record<GraphicsProfile, number>; tint: string; glow: string; size: number; bob: number; periodMs: number };
  /** Schwebende Bücher: Bahnmitte (Bildanteil) und Größenfaktor; Anzahl je Profil; Schweben, Blättern. */
  books: { at: [number, number, number][]; count: Record<GraphicsProfile, number>; glow: string; size: number; bob: number; periodMs: number; flapMs: number };
  /** Kerzenschein: Leuchter (ab Hoch) und Wandkerzen (nur Ultra), Lesepult-Kristall; Radius in Entwurfspixeln. */
  glows: { chandeliers: [number, number, number][]; sconces: [number, number, number][]; lamp: [number, number, number]; candle: string; lampColor: string; flickerMs: number };
  /** Funken unter den Büchern und Staub im Kerzenlicht; Anzahl je Profil (gedeckelt durch das Budget). */
  ambient: { sparkles: Record<GraphicsProfile, number>; sparkleColor: string; dust: Record<GraphicsProfile, number>; dustColor: string };
  pool: { color: string; alpha: number };
  shadow: ShadowStyle;
}

export const LIBRARY_THEME: LibraryTheme = {
  circle: { spinMs: 56000, glowSpinMs: 72000, pulseMs: 2400, glowAlpha: [0.18, 0.45] },
  runes: { count: { low: 0, high: 8, ultra: 16 }, color: '#c8b0ff', cycleMs: 6400 },
  light: { shafts: { low: 0, high: 2, ultra: 3 }, from: [0.5, 0.12], color: '#9ab8ff', alpha: 0.085, swayMs: 8000 },
  crystals: {
    // Zu beiden Seiten des Fensters über dem Boden, nicht vor den Regalgalerien.
    at: [[0.4, 0.4, 0.9], [0.6, 0.37, 0.8], [0.17, 0.4, 0.65]],
    count: { low: 0, high: 2, ultra: 3 }, tint: '#c8b0ff', glow: '#8056cc', size: 18, bob: 5, periodMs: 3600,
  },
  books: {
    // Außen über den Regalen und vor dem Fenster – nicht über den Figuren (Spieler links vorn, Gegner rechts hinten).
    at: [[0.11, 0.3, 1], [0.89, 0.27, 0.95], [0.46, 0.33, 0.7], [0.2, 0.2, 0.75], [0.81, 0.36, 0.85], [0.6, 0.24, 0.65]],
    count: { low: 0, high: 4, ultra: 6 }, glow: '#9a6cff', size: 62, bob: 9, periodMs: 4200, flapMs: 1700,
  },
  glows: {
    chandeliers: [[0.172, 0.06, 70], [0.356, 0.18, 54], [0.755, 0.095, 70]],
    sconces: [[0.052, 0.5, 24], [0.177, 0.5, 24], [0.31, 0.52, 22], [0.604, 0.53, 22], [0.75, 0.52, 24], [0.94, 0.49, 24]],
    lamp: [0.947, 0.2, 46], candle: '#ffcf8a', lampColor: '#a070ff', flickerMs: 900,
  },
  ambient: { sparkles: { low: 0, high: 12, ultra: 26 }, sparkleColor: '#c8a8ff', dust: { low: 4, high: 14, ultra: 28 }, dustColor: '#ffe7b0' },
  pool: { color: '#6a5ad8', alpha: 0.16 },
  // Licht kommt aus dem Fenster hinten in der Mitte: Schatten fallen nach außen; in Ultra ein schwacher zweiter
  // Schatten vom Kerzenlicht der Leuchter (nach innen).
  shadow: { main: { mode: 'away' }, alpha: 0.32, length: 1.5, tilt: 6, color: '#0a0618', secondary: { dir: 0, alpha: 0.12 } },
};

export interface LibraryPlan extends BaseThemePlan {
  books: [number, number, number][];
  bookFloat: boolean;
  chandeliers: number;
  sconces: number;
  lamp: boolean;
  glowFlicker: boolean;
  sparkles: number;
  dust: number;
}

/**
 * Was je Profil gebaut wird. Niedrig: Kreis dreht, sonst still – keine Lichter, Bücher, Kristalle; wenig Staub.
 * Reduzierte Bewegung: alles steht, keine Partikel. Partikel zusammen nie über dem Budget des Profils.
 */
export function libraryThemePlan(t: LibraryTheme, o: ThemeOptions): LibraryPlan {
  const anim = o.motion && o.backgroundAnimation;
  const [sparkles, dust] = o.motion ? shareBudget(o.particles, [Math.min(t.ambient.sparkles[o.profile], Math.floor(o.particles / 3)), t.ambient.dust[o.profile]]) : [0, 0];
  const glowsOn = o.profile !== 'low';
  return {
    circleSpin: o.motion,
    circlePulse: anim,
    runeLights: t.runes.count[o.profile],
    runePulse: anim,
    shafts: t.light.shafts[o.profile],
    shaftSway: anim,
    crystals: t.crystals.at.slice(0, t.crystals.count[o.profile]),
    crystalFloat: anim,
    books: t.books.at.slice(0, t.books.count[o.profile]),
    bookFloat: anim,
    chandeliers: glowsOn ? t.glows.chandeliers.length : 0,
    sconces: o.profile === 'ultra' ? t.glows.sconces.length : 0,
    lamp: glowsOn,
    glowFlicker: anim,
    sparkles: sparkles!,
    dust: dust!,
    particles: sparkles! + dust!,
  };
}

/* ------------------------------------------------------------------ Kampfkreis */

/** Runen der Bibliothek: Bögen, Ringe und Punkte (Buchrücken, Siegel mit drei Sternen, Gewölbe, Vierstern). Keine Punktpaare über einem Bogen (läse sich als Gesicht), keine gekreuzten Bögen (in der Bodenstauchung ein „X“). */
export const LIBRARY_GLYPHS: Glyph[] = [
  [{ k: 'arc', x: 0.3, y: 0, r: 0.62, a0: Math.PI - 0.95, a1: Math.PI + 0.95 }, { k: 'arc', x: -0.3, y: 0, r: 0.62, a0: -0.95, a1: 0.95 }, { k: 'dot', x: 0, y: 0, r: 0.14 }],
  [{ k: 'ring', x: 0, y: 0, r: 0.4 }, { k: 'dot', x: 0, y: -0.78, r: 0.12 }, { k: 'dot', x: 0.68, y: 0.39, r: 0.12 }, { k: 'dot', x: -0.68, y: 0.39, r: 0.12 }],
  [{ k: 'arc', x: 0, y: 0.35, r: 0.75, a0: Math.PI + 0.3, a1: Math.PI * 2 - 0.3 }, { k: 'arc', x: 0, y: 0.35, r: 0.45, a0: Math.PI + 0.4, a1: Math.PI * 2 - 0.4 }, { k: 'dot', x: 0, y: 0.35, r: 0.13 }],
  [{ k: 'dot', x: 0, y: -0.62, r: 0.11 }, { k: 'dot', x: 0.62, y: 0, r: 0.11 }, { k: 'dot', x: 0, y: 0.62, r: 0.11 }, { k: 'dot', x: -0.62, y: 0, r: 0.11 }, { k: 'ring', x: 0, y: 0, r: 0.22 }],
];

/** Kampfkreis 512×512: Doppelring, Runenband, Rosette aus acht Bögen (wie das Maßwerkfenster), innere Ringe. */
export function paintLibraryCircle(): HTMLCanvasElement | null {
  const made = circleCanvas();
  if (!made) return null;
  const [c, ctx] = made;
  ring(ctx, 240, 5);
  ring(ctx, 226, 2);
  glyphRing(ctx, LIBRARY_GLYPHS, 16, 205, 11);
  ring(ctx, 186, 2.5);
  // Rosette: acht nach außen gewölbte Bögen um r = 120.
  ctx.lineWidth = 3;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * 112, Math.sin(a) * 112, 46, a - Math.PI * 0.62, a + Math.PI * 0.62);
    ctx.stroke();
  }
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) / 8) * Math.PI * 2;
    ctx.beginPath(); ctx.arc(Math.cos(a) * 168, Math.sin(a) * 168, 4, 0, Math.PI * 2); ctx.fill();
  }
  ring(ctx, 66, 2.5);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    ctx.beginPath(); ctx.arc(Math.cos(a) * 36, Math.sin(a) * 36, 5, 0, Math.PI * 2); ctx.fill();
  }
  ring(ctx, 14, 2);
  return c;
}

/* ------------------------------------------------------------------ Schwebendes Buch */

const BOOK_TEXTURE = 'battle:library:book';

/**
 * Aufgeschlagenes, schwebendes Buch von schräg vorn, 120×76: violette Einbanddeckel mit Goldkante, darauf ein
 * gewölbter Seitenblock (Pergament, zur Bindung hin schattiert, ein paar Seitenkanten) – ohne Schrift.
 */
function bookTexture(scene: Phaser.Scene): string | null {
  if (scene.textures.exists(BOOK_TEXTURE)) return BOOK_TEXTURE;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 120;
  c.height = 76;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.lineJoin = 'round';
  // Leicht weichgezeichnet, damit das Buch neben den gemalten Büchern des Hintergrunds nicht wie Vektorgrafik wirkt.
  ctx.filter = 'blur(0.7px)';
  // Deckel: zwei Flügel, an der Bindung unten zusammen.
  for (const side of [-1, 1]) {
    const cg = ctx.createLinearGradient(60, 66, 60 + side * 54, 24);
    cg.addColorStop(0, '#2a163f'); cg.addColorStop(1, side < 0 ? '#5a3380' : '#6a3d92');
    ctx.fillStyle = cg;
    ctx.strokeStyle = '#c9a35a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(60, 66); ctx.lineTo(60 + side * 56, 40); ctx.lineTo(60 + side * 52, 22); ctx.lineTo(60, 44); ctx.closePath();
    ctx.fill(); ctx.stroke();
  }
  // Seitenblock: je Seite ein gewölbtes Blatt, Pergament mit Schatten zur Bindung.
  for (const side of [-1, 1]) {
    const g = ctx.createLinearGradient(60, 0, 60 + side * 48, 0);
    g.addColorStop(0, '#8e7350'); g.addColorStop(0.35, '#cdb68a'); g.addColorStop(1, '#e4d1a8');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(60, 58); ctx.quadraticCurveTo(60 + side * 24, 44, 60 + side * 49, 34);
    ctx.quadraticCurveTo(60 + side * 50, 22, 60 + side * 46, 14);
    ctx.quadraticCurveTo(60 + side * 22, 20, 60, 34); ctx.closePath();
    ctx.fill();
    // Seitenkanten am Schnitt (Bögen, keine Zeilen).
    ctx.strokeStyle = 'rgba(120,90,55,0.55)';
    ctx.lineWidth = 1;
    for (let k = 1; k <= 3; k++) {
      ctx.beginPath(); ctx.moveTo(60 + side * (46 - k * 1.5), 14 + k * 3); ctx.quadraticCurveTo(60 + side * (49 - k), 24 + k * 2, 60 + side * (49 - k * 1.2), 34 + k * 1.2); ctx.stroke();
    }
  }
  ctx.strokeStyle = 'rgba(70,45,30,0.7)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(60, 34); ctx.lineTo(60, 58); ctx.stroke();
  scene.textures.addCanvas(BOOK_TEXTURE, c);
  return BOOK_TEXTURE;
}

/* ------------------------------------------------------------------ Aufbau */

/** Baut das Thema in die Bühne (Reihenfolge: Licht, Lichtteich, Kreis, Leuchterschein, Kristalle, Bücher, Partikel). */
export function buildLibraryTheme(ctx: ThemeContext, plan: LibraryPlan, t: LibraryTheme = LIBRARY_THEME): void {
  const { scene, stage, width: w, height: h, unit: s } = ctx;
  const mote = scene.textures.exists('battle:mote') ? 'battle:mote' : null;

  // Mondlicht aus dem Fenster: schmale Bahnen fächern vom Fenster nach vorn auf den Kreis.
  const from = ctx.toCanvas(t.light.from[0], t.light.from[1]);
  buildShafts(ctx, plan.shafts, plan.shaftSway, {
    color: t.light.color, alpha: t.light.alpha, swayMs: t.light.swayMs,
    at: (i) => ({ x: from.x + (i - (plan.shafts - 1) / 2) * w * 0.045, y: from.y, w: w * (0.09 - (i % 2) * 0.025), h: (ctx.circle.y - from.y) * 1.15, tilt: (i - (plan.shafts - 1) / 2) * -0.16 }),
  });
  buildLightPool(ctx, t.pool.color, t.pool.alpha);

  buildGround(ctx, plan, { ...t.circle, runeColor: t.runes.color, runeCycleMs: t.runes.cycleMs, ringAlpha: 0.7 });

  // Kerzenschein der Leuchter (ab Hoch), Wandkerzen (Ultra), violetter Schein der Leselampe am Pult.
  const flick = { flicker: plan.glowFlicker, flickerMs: t.glows.flickerMs };
  buildGlows(ctx, t.glows.chandeliers.slice(0, plan.chandeliers), { color: t.glows.candle, alpha: 0.3, ...flick });
  buildGlows(ctx, t.glows.sconces.slice(0, plan.sconces), { color: t.glows.candle, alpha: 0.4, ...flick });
  if (plan.lamp) buildGlows(ctx, [t.glows.lamp], { color: t.glows.lampColor, alpha: 0.5, flicker: plan.glowFlicker, flickerMs: 2600 });

  buildCrystals(ctx, plan, { tint: t.crystals.tint, glow: t.crystals.glow, core: '#f0e6ff', size: t.crystals.size, bob: t.crystals.bob, periodMs: t.crystals.periodMs });

  // Schwebende Bücher: violetter Schein darunter, schweben, neigen sich und „atmen“ (Seiten heben sich).
  const book = plan.books.length > 0 ? bookTexture(scene) : null;
  if (book) {
    plan.books.forEach(([u, v, k], i) => {
      const p = ctx.toCanvas(u, v);
      const parts: Phaser.GameObjects.Image[] = [];
      if (mote) {
        const halo = scene.add.image(p.x, p.y + 6 * s * k, mote).setBlendMode('ADD').setTint(hex(t.books.glow)).setAlpha(0.9);
        halo.setScale((t.books.size * 1.9 * s * k) / 16, (t.books.size * 1.2 * s * k) / 16);
        parts.push(halo);
      }
      const img = scene.add.image(p.x, p.y, book).setRotation((i % 2 ? 1 : -1) * 0.12).setAlpha(0.92);
      img.setScale((t.books.size * s * k) / img.width);
      parts.push(img);
      stage.add(parts);
      if (plan.bookFloat) {
        safeTween(scene, { targets: parts, y: `-=${t.books.bob * s * k}`, duration: t.books.periodMs + i * 530, yoyo: true, repeat: -1, ease: 'Sine.easeInOut', delay: i * 310 });
        safeTween(scene, { targets: img, rotation: img.rotation * -0.6, duration: t.books.periodMs * 1.3 + i * 410, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        safeTween(scene, { targets: img, scaleY: img.scaleY * 0.8, duration: t.books.flapMs + i * 120, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      }
    });
  }

  // Funken rieseln aus den Büchern, Staub tanzt im Kerzenlicht über dem Boden.
  if (mote && plan.sparkles > 0 && plan.books.length > 0) {
    const pts = plan.books.map(([u, v]) => ctx.toCanvas(u, v));
    const zone = { getRandomPoint(q: Phaser.Types.Math.Vector2Like) { const p = pts[Math.floor(Math.random() * pts.length)]!; q.x = p.x + (Math.random() - 0.5) * 30 * s; q.y = p.y + 8 * s; } };
    stage.add(scene.add.particles(0, 0, mote, {
      emitZone: { type: 'random', source: zone },
      lifespan: { min: 1600, max: 2800 }, speedY: { min: 8 * s, max: 26 * s }, speedX: { min: -6 * s, max: 6 * s },
      scale: { start: 0.6 * s, end: 0 }, alpha: { start: 0.9, end: 0 }, tint: hex(t.ambient.sparkleColor), blendMode: 'ADD',
      frequency: 2400 / plan.sparkles, maxAliveParticles: plan.sparkles, advance: 3000,
    }));
  }
  if (mote && plan.dust > 0) {
    stage.add(scene.add.particles(0, 0, mote, {
      x: { min: w * 0.05, max: w * 0.95 }, y: { min: h * 0.4, max: h * 0.78 },
      lifespan: { min: 2800, max: 4600 }, speedY: { min: -22, max: -8 }, speedX: { min: -6, max: 6 },
      scale: { start: 0.45 * s, end: 0 }, alpha: { start: 0.65, end: 0 }, tint: hex(t.ambient.dustColor),
      blendMode: 'ADD', frequency: 4000 / plan.dust, maxAliveParticles: plan.dust, advance: 4000,
    }));
  }
}

export const LIBRARY_ARENA: ArenaTheme = {
  plan: (o) => libraryThemePlan(LIBRARY_THEME, o),
  build: (ctx, o) => buildLibraryTheme(ctx, libraryThemePlan(LIBRARY_THEME, o)),
  shadow: LIBRARY_THEME.shadow,
};
