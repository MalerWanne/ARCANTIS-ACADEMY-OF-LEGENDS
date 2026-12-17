// Lebendige Umgebung: Brunnengischt, schwebende Kristalle, Fahnen, wiegende Bäume, vorbeifliegende
// Kreaturen (nur außen), Staub im Lampenlicht (nur innen) und Lichtreflexe auf Wasser und Marmor.
// Rein clientseitige Dekoration: keine Serveranfrage, keine Zuweisung neuer Objekte pro Bild.
// Die reinen Funktionen (Flugplan, Partikelzahlen, Schatten) sind in ambience.test.ts getestet.
import type Phaser from 'phaser';
import { toScreen } from './iso';
import type { Light, MapData } from './map';
import { spriteDepth } from './depth';
import { SPRITES_REGISTRY, spriteTextureKey, type SpriteEntry } from './spriteManifest';
import {
  BANNER_FRAME, BANNER_FRAMES, CREATURE_FRAME, CREATURE_FRAMES,
  bannerCanvas, creatureCanvas, dropCanvas, glintCanvas, moteCanvas, orbCanvas,
} from './textures';

export type Quality = 'low' | 'high';
export type CreatureKind = 'owl' | 'wisp' | 'moth';
export interface Flight { atMs: number; path: [number, number][]; kind: CreatureKind }
export interface Ambience { update(dtMs: number): void; destroy(): void }

/* ------------------------------------------------------------------ Reine Funktionen */

export const PARTICLE_KINDS = ['spray', 'glint', 'sparkle', 'dust'] as const;
export type ParticleKind = (typeof PARTICLE_KINDS)[number];
/** Partikel bei hoher Qualität (gerade Zahlen: 'low' halbiert exakt); sparkle gilt je Kristall. */
const PARTICLES_HIGH: Record<ParticleKind, number> = { spray: 40, glint: 24, sparkle: 8, dust: 36 };

export function particleCount(kind: ParticleKind, quality: Quality): number {
  const n = PARTICLES_HIGH[kind];
  return quality === 'low' ? n / 2 : n;
}

/** Fluggeschwindigkeit in Flugflächen-Breiten pro Sekunde. */
const CREATURE_SPEED: Record<CreatureKind, number> = { owl: 0.17, wisp: 0.1, moth: 0.12 };
const KINDS: readonly CreatureKind[] = ['owl', 'wisp', 'moth'];

function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pathLength(path: readonly [number, number][]): number {
  let len = 0;
  for (let i = 1; i < path.length; i++) len += Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1]);
  return len;
}

export function flightDurationMs(f: Flight): number {
  return Math.round((pathLength(f.path) / CREATURE_SPEED[f.kind]) * 1000);
}

/**
 * Deterministischer Flugplan. Pfade in Flugflächen-Koordinaten (0..1 = Fläche): Start und Ende liegen
 * außerhalb, zwei Zwischenpunkte innen. Flüge überschneiden sich nie und enden vor durationMs.
 */
export function creatureSchedule(seed: number, durationMs: number, kinds: readonly CreatureKind[] = KINDS): Flight[] {
  if (kinds.length === 0) return [];
  const r = mulberry32(seed);
  const out: Flight[] = [];
  const edgePoint = (edge: number): [number, number] => {
    const along = 0.15 + r() * 0.7, off = -(0.15 + r() * 0.12);
    // 0 = oben (v<0), 1 = rechts (u>1), 2 = unten (v>1), 3 = links (u<0)
    if (edge === 0) return [along, off];
    if (edge === 1) return [1 - off, along];
    if (edge === 2) return [along, 1 - off];
    return [off, along];
  };
  let t = 1500 + r() * 4500;
  while (t < durationMs) {
    const kind = kinds[Math.floor(r() * kinds.length)]!;
    const from = Math.floor(r() * 4);
    const to = (from + 1 + Math.floor(r() * 3)) % 4; // nie dieselbe Kante
    const inner = (): [number, number] => [0.15 + r() * 0.7, 0.15 + r() * 0.7];
    const flight: Flight = { atMs: Math.round(t), path: [edgePoint(from), inner(), inner(), edgePoint(to)], kind };
    const dur = flightDurationMs(flight);
    if (flight.atMs + dur > durationMs) break;
    out.push(flight);
    t = flight.atMs + dur + 5000 + r() * 12000;
  }
  return out;
}

/** Catmull-Rom durch alle Punkte, t ∈ [0, 1] gleichmäßig je Abschnitt; schreibt in out. */
export function samplePath(path: readonly [number, number][], t: number, out: { x: number; y: number }): void {
  const n = path.length - 1;
  const ft = Math.min(Math.max(t, 0), 1) * n;
  const i = Math.min(Math.floor(ft), n - 1);
  const u = ft - i;
  const p0 = path[Math.max(i - 1, 0)]!, p1 = path[i]!, p2 = path[i + 1]!, p3 = path[Math.min(i + 2, n)]!;
  const u2 = u * u, u3 = u2 * u;
  const cr = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u2 + (-a + 3 * b - 3 * c + d) * u3);
  out.x = cr(p0[0], p1[0], p2[0], p3[0]);
  out.y = cr(p0[1], p1[1], p2[1], p3[1]);
}

export interface ShadowOut { dx: number; dy: number; alpha: number }

/** Mondschatten fern aller Lichter: kurz, blass, nach vorn (Bildschirm unten). */
const MOON = { len: 0.45, alpha: 0.16 };

/**
 * Schlagschatten einer Figur in Kacheln: Spitze (dx, dy) relativ zum Fußpunkt, weg von der nächsten
 * Lichtquelle; je weiter entfernt, desto länger und blasser. Außerhalb von 1,6 × Radius gilt das Mondlicht.
 */
export function shadowFor(x: number, y: number, lights: readonly Light[], out: ShadowOut): ShadowOut {
  let best: Light | null = null, bestD = Infinity;
  for (const l of lights) {
    const d = Math.hypot(x - l.x, y - l.y);
    if (d < l.radius * 1.6 && d < bestD) { best = l; bestD = d; }
  }
  if (!best || bestD < 1e-3) {
    out.dx = MOON.len * Math.SQRT1_2;
    out.dy = MOON.len * Math.SQRT1_2;
    out.alpha = MOON.alpha;
    return out;
  }
  const t = bestD / (best.radius * 1.6);
  const len = 0.5 + 1.3 * t;
  out.dx = ((x - best.x) / bestD) * len;
  out.dy = ((y - best.y) / bestD) * len;
  out.alpha = 0.42 * (1 - t) + MOON.alpha * t;
  return out;
}

/* ------------------------------------------------------------------ Szene */

/** Brunnenbild (Einzelbild 550×609): Auftreffpunkte der Wasserstrahlen und Spitzenkristall. */
const FOUNTAIN_SPLASH: readonly [number, number][] = [[190, 190], [352, 195], [148, 345], [270, 405], [405, 355]];
const FOUNTAIN_TOP: [number, number] = [268, 30];
const FOUNTAIN_BASIN = { cx: 275, cy: 335, rx: 205, ry: 92 };
/** Kristallbild: oberhalb dieser Zeile (Anteil der Höhe) liegt der schwebende Kristall, darunter der Sockel. */
const CRYSTAL_SPLIT = 0.49;
/** Mitte des Kristalls (Anteil der Bildhöhe) für Aura und Funken. */
const CRYSTAL_CORE = 0.25;
const SCHEDULE_MS = 600000;
const CREATURE_ALTITUDE = 95;
const DEPTH_GROUND_FX = -9990;
const DEPTH_CREATURE = 7900;
const DEPTH_WISP = 9100;
const DEPTH_DUST = 9500;

interface Hover { top: Phaser.GameObjects.Image; aura: Phaser.GameObjects.Image; baseY: number; phase: number }
interface Sway { img: Phaser.GameObjects.Image; phase: number; speed: number }
/** peak = höchste Deckkraft, size = Endgröße (Becken kräftiger als Boden). */
interface Glint { img: Phaser.GameObjects.Image; life: number; age: number; peak: number; size: number }

function hashKey(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Arten dekorativer Kreaturen eines Profils (graphicsProfile `creatures`: 0 = keine, Infinity = alle). */
export function creatureKinds(count: number): CreatureKind[] {
  return count > 0 ? KINDS.slice(0, Math.min(KINDS.length, Math.floor(count))) : [];
}

export interface AmbienceOptions {
  /** 'low' (Profil Niedrig) halbiert jede Partikelart (danach kürzt das Partikelbudget der Szene weiter). */
  quality: Quality;
  /** false = reduzierte Bewegung: keine Partikel, keine Kreaturen, nichts bewegt sich. */
  motion: boolean;
  /** Hintergrundanimation (Profil): Kristalle schweben, Fahnen wehen, Bäume wiegen, Glitzern auf Wasser/Marmor. */
  backgroundAnimation: boolean;
  /** Arten vorbeifliegender Kreaturen (Profil). */
  creatures: number;
}

/**
 * Baut die lebendige Umgebung einer Karte nach den Profilwerten (AmbienceOptions). Ohne Bewegung bzw. ohne
 * Hintergrundanimation stehen Kristalle und Fahnen still; Partikel gibt es nur mit Bewegung.
 */
export function createAmbience(scene: Phaser.Scene, map: MapData, opts: AmbienceOptions): Ambience {
  const { quality, motion } = opts;
  const animate = motion && opts.backgroundAnimation;
  const tex = scene.textures;
  const addTex = (key: string, make: () => HTMLCanvasElement) => { if (!tex.exists(key)) tex.addCanvas(key, make()); };
  addTex('fx:orb', orbCanvas);
  addTex('fx:glint', glintCanvas);
  addTex('fx:drop', dropCanvas);
  addTex('fx:mote', moteCanvas);
  const entries = new Map<string, SpriteEntry>();
  for (const e of (scene.registry.get(SPRITES_REGISTRY) as SpriteEntry[] | undefined) ?? []) {
    if (tex.exists(spriteTextureKey(e.key))) entries.set(e.key, e);
  }
  const owned: Phaser.GameObjects.GameObject[] = [];
  const own = <T extends Phaser.GameObjects.GameObject>(o: T): T => { owned.push(o); return o; };
  const hovers: Hover[] = [];
  const sways: Sway[] = [];
  const glints: Glint[] = [];
  let clock = 0;

  /* --- Schwebende Kristalle (Lichttyp crystal) --- */
  const crystal = entries.get('crystal');
  for (const l of map.lights) {
    if (l.kind !== 'crystal') continue;
    const tx = Math.floor(l.x), ty = Math.floor(l.y);
    const depth = spriteDepth(tx, ty, 1, 1);
    const front = toScreen(tx + 1, ty + 1);
    const color = parseInt(l.color.slice(1), 16);
    let coreY: number;
    let top: Phaser.GameObjects.Image | null = null;
    if (crystal) {
      const key = spriteTextureKey('crystal');
      const split = Math.round(crystal.h * CRYSTAL_SPLIT);
      own(scene.add.image(front.x, front.y, key).setOrigin(crystal.anchorX, crystal.anchorY).setScale(0.5).setDepth(depth)
        .setCrop(0, split, crystal.w, crystal.h - split));
      top = own(scene.add.image(front.x, front.y, key).setOrigin(crystal.anchorX, crystal.anchorY).setScale(0.5).setDepth(depth + 0.001)
        .setCrop(0, 0, crystal.w, split));
      coreY = front.y - (crystal.anchorY - CRYSTAL_CORE) * crystal.h * 0.5;
    } else {
      coreY = front.y - 16 - 60; // prozeduraler Rückfall (textures.ts, BLOCKS.crystal)
    }
    const cx = toScreen(l.x, l.y).x;
    const aura = own(scene.add.image(cx, coreY, 'fx:orb').setTint(color).setBlendMode('ADD').setScale(0.9).setAlpha(0.6).setDepth(depth + 0.002));
    if (top && animate) hovers.push({ top, aura, baseY: front.y, phase: (tx * 1.7 + ty * 0.9) % (Math.PI * 2) });
    if (motion) {
      const n = particleCount('sparkle', quality);
      own(scene.add.particles(cx, coreY, 'fx:mote', {
        x: { min: -14, max: 14 }, y: { min: -26, max: 26 },
        lifespan: { min: 1400, max: 2400 }, speedY: { min: -16, max: -6 }, speedX: { min: -4, max: 4 },
        scale: { start: 0.45, end: 0 }, alpha: { start: 0.95, end: 0 }, tint: [color, 0xffffff],
        blendMode: 'ADD', frequency: 1900 / n, maxAliveParticles: n,
      }).setDepth(depth + 0.003));
    }
  }

  /* --- Fahnen an den Mauern (Bildstreifen) --- */
  for (const f of map.flags) {
    const key = `fx:banner:${f.color}:${f.face}`;
    if (!tex.exists(key)) {
      const t = tex.addCanvas(key, bannerCanvas(f.color, f.face));
      for (let i = 0; i < BANNER_FRAMES; i++) t?.add(i, 0, i * BANNER_FRAME.w, 0, BANNER_FRAME.w, BANNER_FRAME.h);
    }
    const anchor = f.face === 'sw' ? toScreen(f.x + 0.5, f.y + 1) : toScreen(f.x + 1, f.y + 0.5);
    const start = (f.x * 5 + f.y * 3) % BANNER_FRAMES;
    const img = own(scene.add.sprite(anchor.x, anchor.y - 66, key, start)
      .setOrigin(0.5, 24 / BANNER_FRAME.h).setScale(0.5).setDepth(f.x + f.y + 1 + 0.02));
    if (animate) {
      const anim = `anim:${key}`;
      if (!scene.anims.exists(anim)) {
        scene.anims.create({ key: anim, frames: Array.from({ length: BANNER_FRAMES }, (_, i) => ({ key, frame: i })), frameRate: 5, repeat: -1 });
      }
      img.play({ key: anim, startFrame: start });
    }
  }

  /* --- Bäume wiegen sich (Drehung um den Fußpunkt statt Vertex-Verzerrung) --- */
  if (animate) {
    for (const obj of scene.children.list) {
      const img = obj as Phaser.GameObjects.Image;
      const key = img.texture?.key ?? '';
      if (key === spriteTextureKey('tree') || key.startsWith('b:tree:')) {
        sways.push({ img, phase: (img.x * 0.013 + img.y * 0.029) % (Math.PI * 2), speed: 0.0013 + ((img.x + img.y) % 7) * 0.00005 });
      }
    }
  }

  /* --- Brunnen: Gischt an den Auftreffpunkten, Funken am Spitzenkristall --- */
  const fountainProp = map.props.find((p) => p.sprite === 'fountain');
  const fountain = fountainProp ? entries.get('fountain') : undefined;
  let fountainAt: { x: number; y: number; depth: number } | null = null;
  if (fountainProp && fountain) {
    const foot = toScreen(fountainProp.x + fountainProp.w, fountainProp.y + fountainProp.h);
    const ox = foot.x - fountain.anchorX * fountain.w * 0.5, oy = foot.y - fountain.anchorY * fountain.h * 0.5;
    fountainAt = { x: ox, y: oy, depth: spriteDepth(fountainProp.x, fountainProp.y, fountainProp.w, fountainProp.h) + 0.015 };
    if (motion) {
      const n = particleCount('spray', quality);
      const splash = {
        getRandomPoint(p: Phaser.Types.Math.Vector2Like) {
          const s = FOUNTAIN_SPLASH[Math.floor(Math.random() * FOUNTAIN_SPLASH.length)]!;
          p.x = s[0] * 0.5 + (Math.random() - 0.5) * 8;
          p.y = s[1] * 0.5 + (Math.random() - 0.5) * 3;
        },
      };
      own(scene.add.particles(ox, oy, 'fx:drop', {
        emitZone: { type: 'random', source: splash },
        lifespan: { min: 450, max: 750 }, speedY: { min: -46, max: -20 }, speedX: { min: -16, max: 16 }, gravityY: 120,
        scale: { start: 0.55, end: 0.2 }, alpha: { start: 0.85, end: 0 }, tint: [0xd8f4ff, 0xb9a4ff],
        blendMode: 'ADD', frequency: 650 / n, maxAliveParticles: n,
      }).setDepth(fountainAt.depth));
      own(scene.add.particles(ox + FOUNTAIN_TOP[0] * 0.5, oy + FOUNTAIN_TOP[1] * 0.5, 'fx:mote', {
        x: { min: -5, max: 5 }, y: { min: -6, max: 6 },
        lifespan: 1800, speedY: { min: -14, max: -6 }, speedX: { min: -5, max: 5 },
        scale: { start: 0.4, end: 0 }, alpha: { start: 0.9, end: 0 }, tint: 0xc9b4ff,
        blendMode: 'ADD', frequency: 1800 / (n / 4), maxAliveParticles: n / 4,
      }).setDepth(fountainAt.depth));
    }
  }

  /* --- Lichtreflexe: Glitzern auf freiem Wasser, Marmor und im Brunnenbecken --- */
  const covered = new Set<number>();
  for (const p of map.props) for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) covered.add(y * map.width + x);
  const shiny: number[] = [];
  for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) {
    const g = map.ground[y]![x]!;
    if ((g === 'water' || g === 'marble') && !map.blocks[y]![x] && !covered.has(y * map.width + x)) shiny.push(y * map.width + x);
  }
  const placeGlint = (gl: Glint): void => {
    gl.age = 0;
    gl.life = 900 + Math.random() * 1500;
    if (fountainAt && (shiny.length === 0 || Math.random() < 0.5)) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random());
      const bx = FOUNTAIN_BASIN.cx + Math.cos(a) * r * FOUNTAIN_BASIN.rx, by = FOUNTAIN_BASIN.cy + Math.sin(a) * r * FOUNTAIN_BASIN.ry;
      // Säule in der Beckenmitte auslassen.
      const onColumn = Math.abs(bx - FOUNTAIN_BASIN.cx) < 75 && by < FOUNTAIN_BASIN.cy + 45;
      gl.img.setPosition(fountainAt.x + bx * 0.5, fountainAt.y + (onColumn ? by + 60 : by) * 0.5).setDepth(fountainAt.depth);
      gl.peak = 0.75; gl.size = 0.22 + Math.random() * 0.12;
    } else {
      const i = shiny[Math.floor(Math.random() * shiny.length)]!;
      const x = (i % map.width) + 0.2 + Math.random() * 0.6, y = Math.floor(i / map.width) + 0.2 + Math.random() * 0.6;
      gl.img.setPosition((x - y) * 32, (x + y) * 16).setDepth(DEPTH_GROUND_FX);
      gl.peak = map.ground[Math.floor(y)]![Math.floor(x)] === 'water' ? 0.7 : 0.45; gl.size = 0.14 + Math.random() * 0.1;
    }
    gl.img.setRotation(Math.random() * 0.6 - 0.3);
  };
  if (animate && (shiny.length > 0 || fountainAt)) {
    const n = particleCount('glint', quality);
    for (let i = 0; i < n; i++) {
      const gl: Glint = { img: own(scene.add.image(0, 0, 'fx:glint').setBlendMode('ADD').setAlpha(0).setTint(0xdff4ff)), life: 1, age: 0, peak: 0, size: 0 };
      placeGlint(gl);
      gl.age = Math.random() * gl.life; // versetzt starten
      glints.push(gl);
    }
  }

  /* --- Innen: Staub im Lampenlicht --- */
  if (motion && map.ambient === 'indoor') {
    const lamps = map.lights.filter((l) => l.kind === 'point');
    if (lamps.length > 0) {
      const n = particleCount('dust', quality);
      const zone = {
        getRandomPoint(p: Phaser.Types.Math.Vector2Like) {
          const l = lamps[Math.floor(Math.random() * lamps.length)]!;
          const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * l.radius * 0.8;
          const s = toScreen(l.x + Math.cos(a) * r, l.y + Math.sin(a) * r);
          p.x = s.x;
          p.y = s.y - 20 - Math.random() * 60;
        },
      };
      own(scene.add.particles(0, 0, 'fx:mote', {
        emitZone: { type: 'random', source: zone },
        lifespan: { min: 3500, max: 6000 }, speedY: { min: -5, max: 4 }, speedX: { min: -5, max: 5 },
        scale: { start: 0.22, end: 0.08 },
        // Ein- und Ausblenden über die Lebenszeit (t = 0..1).
        alpha: { onEmit: () => 0, onUpdate: (_p: Phaser.GameObjects.Particles.Particle, _k: string, t: number) => Math.sin(t * Math.PI) * 0.7 },
        tint: 0xffe2a8, blendMode: 'ADD', frequency: 4800 / n, maxAliveParticles: n,
      }).setDepth(DEPTH_DUST));
    }
  }

  /* --- Außen: vorbeifliegende Kreaturen --- */
  const area = map.creatureArea;
  const kinds = motion ? creatureKinds(opts.creatures) : [];
  const flights = area && kinds.length > 0 ? creatureSchedule(hashKey(map.key), SCHEDULE_MS, kinds) : [];
  const creatures = new Map<CreatureKind, Phaser.GameObjects.Image>();
  if (flights.length > 0) {
    for (const kind of kinds) {
      const key = `fx:creature:${kind}`;
      if (!tex.exists(key)) {
        const t = tex.addCanvas(key, creatureCanvas(kind));
        for (let i = 0; i < CREATURE_FRAMES; i++) t?.add(i, 0, i * CREATURE_FRAME, 0, CREATURE_FRAME, CREATURE_FRAME);
      }
      const img = own(scene.add.image(0, 0, key, 0).setVisible(false).setScale(kind === 'owl' ? 0.62 : 0.45)
        .setDepth(kind === 'wisp' ? DEPTH_WISP : DEPTH_CREATURE));
      if (kind === 'wisp') img.setBlendMode('ADD');
      creatures.set(kind, img);
    }
  }
  const durations = flights.map(flightDurationMs);
  let flightIdx = 0;
  let shown: Phaser.GameObjects.Image | null = null;
  const pos = { x: 0, y: 0 };
  let lastSx = 0;

  const updateCreatures = (): void => {
    if (!area || flights.length === 0) return;
    const t = clock % SCHEDULE_MS;
    if (t < flights[flightIdx]!.atMs && flightIdx > 0 && t < flights[flightIdx - 1]!.atMs) flightIdx = 0; // neuer Umlauf
    while (flightIdx < flights.length - 1 && t >= flights[flightIdx]!.atMs + durations[flightIdx]!) flightIdx++;
    const f = flights[flightIdx]!;
    const active = t >= f.atMs && t < f.atMs + durations[flightIdx]!;
    const img = active ? creatures.get(f.kind)! : null;
    if (shown && shown !== img) shown.setVisible(false);
    shown = img;
    if (!img) return;
    samplePath(f.path, (t - f.atMs) / durations[flightIdx]!, pos);
    const wx = area.x + pos.x * area.w, wy = area.y + pos.y * area.h;
    const sx = (wx - wy) * 32, sy = (wx + wy) * 16 - CREATURE_ALTITUDE - Math.sin(clock * 0.004) * 6;
    if (!img.visible) lastSx = sx;
    if (Math.abs(sx - lastSx) > 0.01) img.setFlipX(sx < lastSx);
    lastSx = sx;
    const flap = f.kind === 'owl' ? 190 : f.kind === 'moth' ? 90 : 140;
    img.setVisible(true).setPosition(sx, sy).setFrame(Math.floor(clock / flap) % CREATURE_FRAMES);
  };

  return {
    update(dtMs: number): void {
      if (!motion) return;
      const dt = Math.min(dtMs, 250);
      clock += dt;
      for (const h of hovers) {
        const lift = 5 + Math.sin(clock * 0.0021 + h.phase) * 3.5;
        h.top.y = h.baseY - lift;
        h.aura.setAlpha(0.55 + Math.sin(clock * 0.0021 + h.phase + 0.6) * 0.15);
      }
      for (const s of sways) s.img.rotation = Math.sin(clock * s.speed + s.phase) * 0.016;
      for (const gl of glints) {
        gl.age += dt;
        if (gl.age >= gl.life) placeGlint(gl);
        const k = Math.sin((gl.age / gl.life) * Math.PI);
        gl.img.setAlpha(k * k * gl.peak).setScale(gl.size * (0.4 + k * 0.6));
      }
      updateCreatures();
    },
    destroy(): void {
      for (const o of owned) o.destroy();
      owned.length = 0;
      hovers.length = 0;
      sways.length = 0;
      glints.length = 0;
    },
  };
}
