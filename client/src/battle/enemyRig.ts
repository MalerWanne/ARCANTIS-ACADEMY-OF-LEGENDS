// Teile-Rig der Gegner: eine Figur aus einzelnen Teilen (Körper, Kopf, Arme …) mit Drehpunkt, Elternteil und
// Zeichenreihenfolge, bewegt über Keyframes je Animation (acht Animationen, ENEMY_ANIMS: Leerlauf, Atmen/Schweben,
// Angriff, Zauber, Treffer, Heilung, Status, Niederlage). Atmen/Schweben (breathe) ist eine eigene Schleife, die unter
// jeder anderen Animation weiterläuft (Schweben bricht beim Angriff nicht ab), in der Niederlage friert sie ein. Die Rechnung
// (sampleAnim, composeRig) ist rein und ohne Phaser testbar; EnemyRig setzt das Ergebnis pro Bild auf Phaser-Bilder.
// Ohne gelieferte Textur malt assets.ts für jedes Teil eine prozedurale Silhouette (enemyPaint.ts).
// Koordinaten in Rig-Einheiten: Fußpunkt (0, 0), y nach oben negativ, 100 Einheiten ≈ Größe der Spielfigur. Gegner
// blicken nach links (zur Spielfigur).
import type Phaser from 'phaser';
import { schoolByKey, type SchoolKey } from '@shared/data';
import { shade } from '../ui/palette';

export const ENEMY_ANIMS = ['idle', 'breathe', 'attack', 'cast', 'hit', 'heal', 'status', 'defeat'] as const;
export type EnemyAnim = (typeof ENEMY_ANIMS)[number];
/** Schleifen: idle (Leerlauf) und breathe (Atmen/Schweben, läuft als Ebene unter allen anderen Animationen). */
const LOOPS: ReadonlySet<EnemyAnim> = new Set<EnemyAnim>(['idle', 'breathe']);
/** Virtueller Wurzelknoten: Keyframes auf ROOT bewegen die ganze Figur. */
export const ROOT = 'root';
/** Höhe der Spielfigur in Rig-Einheiten (Bezug für EnemyRigDef.scale). */
export const RIG_UNITS = 100;

/** Formen der prozeduralen Silhouette (enemyPaint.ts). */
export type PartShape =
  | 'ellipse' | 'capsule' | 'roundRect' | 'triangle' | 'flame' | 'diamond' | 'wedge' | 'crescent' | 'book' | 'ring' | 'drape' | 'spikes';
/** Verzierungen der Ersatzsilhouette; aura = nur weicher Lichtschein ohne Kontur. */
export type PartDeco = 'eyes' | 'glowEyes' | 'buttonEyes' | 'runes' | 'glow' | 'aura' | 'target';

export interface EnemyPartDef {
  id: string;
  /** Texturschlüssel (assets.ts lädt ihn über das Manifest oder malt die Ersatzsilhouette). */
  texture: string;
  /** Drehpunkt im Bild, 0..1 (wie Phaser setOrigin). */
  pivot: [number, number];
  parent?: string;
  z: number;
  /** Lage des Drehpunkts relativ zum Drehpunkt des Elternteils (bzw. zum Fußpunkt) in Rig-Einheiten. */
  at?: [number, number];
  /** Ruhedrehung in Radiant. */
  rot?: number;
  /** Größe in Rig-Einheiten (Bilder werden darauf skaliert, gelieferte wie gemalte). */
  size?: [number, number];
  shape?: PartShape;
  /** Hex-Farbe oder 'school' / 'school2' (Farben der Schule aus shared/data/schools.json). */
  color?: string;
  deco?: PartDeco[];
  /** Zierteile (Lichtschein, Heiligenschein): im Profil Niedrig weggelassen. */
  minProfile?: 'high';
}

export interface Keyframe { t: number; part: string; x?: number; y?: number; rot?: number; sx?: number; sy?: number; alpha?: number }

export interface EnemyRigDef {
  key: string;
  parts: EnemyPartDef[];
  anims: Record<EnemyAnim, Keyframe[]>;
  /** Größe relativ zur Spielfigur (1 = gleich groß). */
  scale?: number;
  /** Schule wie in content/enemies.json (Farben der Ersatzsilhouette). */
  school?: SchoolKey | 'neutral';
}

export interface PartPose { x: number; y: number; rot: number; sx: number; sy: number; alpha: number }

type Channel = 'x' | 'y' | 'rot' | 'sx' | 'sy' | 'alpha';
const CHANNELS: readonly Channel[] = ['x', 'y', 'rot', 'sx', 'sy', 'alpha'];
const REST: PartPose = { x: 0, y: 0, rot: 0, sx: 1, sy: 1, alpha: 1 };
/** Kanäle, die reduzierte Bewegung in der Ruhelage hält (Ausblenden bleibt). */
const MOTION_CHANNELS: ReadonlySet<Channel> = new Set<Channel>(['x', 'y', 'rot', 'sx', 'sy']);

const smoothstep = (u: number) => u * u * (3 - 2 * u);

/** Dauer einer Animation in ms (letzter Keyframe). */
export function animDuration(def: EnemyRigDef, anim: EnemyAnim): number {
  let d = 0;
  for (const k of def.anims[anim] ?? []) d = Math.max(d, k.t);
  return d;
}

function sampleChannel(keys: readonly Keyframe[], part: string, ch: Channel, t: number): number {
  // Letzter Keyframe bis t und erster danach (Reihenfolge im Manifest egal).
  let prev: Keyframe | null = null, next: Keyframe | null = null;
  for (const k of keys) {
    if (k.part !== part || k[ch] === undefined) continue;
    if (k.t <= t) { if (!prev || k.t >= prev.t) prev = k; } else if (!next || k.t < next.t) next = k;
  }
  if (!prev) return next ? next[ch]! : REST[ch];
  if (!next) return prev[ch]!;
  const u = (t - prev.t) / (next.t - prev.t);
  return prev[ch]! + (next[ch]! - prev[ch]!) * smoothstep(u);
}

/**
 * Lokale Pose aller Teile (und ROOT) zur Zeit tMs. idle und breathe laufen in Schleife, alles andere hält den letzten
 * Wert. Unter jeder Animation außer breathe selbst liegt die Ebene Atmen/Schweben zur Zeit breatheMs (Standard: bei
 * idle dieselbe Zeit, sonst 0 = Ruhelage): Lage und Drehung addieren sich, Maßstab und Deckkraft multiplizieren sich.
 * reducedMotion: idle und breathe stehen in der Pose bei t = 0 (kein Schweben), Einmal-Animationen bewegen nichts –
 * nur die Deckkraft folgt (defeat blendet weiterhin aus).
 */
export function sampleAnim(
  def: EnemyRigDef, anim: EnemyAnim, tMs: number, opts: { reducedMotion?: boolean; breatheMs?: number } = {}, out = new Map<string, PartPose>(),
): Map<string, PartPose> {
  const keys = def.anims[anim] ?? [];
  const calm = !!opts.reducedMotion;
  const loopTime = (a: EnemyAnim, ms: number) => {
    const dur = animDuration(def, a);
    return calm || dur <= 0 ? 0 : Math.max(0, ms) % dur;
  };
  const t = LOOPS.has(anim) ? loopTime(anim, tMs) : Math.max(0, tMs);
  const layer = anim === 'breathe' ? null : def.anims.breathe ?? null;
  const bt = layer ? loopTime('breathe', opts.breatheMs ?? (anim === 'idle' ? tMs : 0)) : 0;
  const ids = [ROOT, ...def.parts.map((p) => p.id)];
  for (const id of ids) {
    const pose = out.get(id) ?? { ...REST };
    for (const ch of CHANNELS) {
      let v = calm && !LOOPS.has(anim) && MOTION_CHANNELS.has(ch) ? REST[ch] : sampleChannel(keys, id, ch, t);
      if (layer && layer.length > 0) {
        const b = sampleChannel(layer, id, ch, bt);
        v = ch === 'sx' || ch === 'sy' || ch === 'alpha' ? v * b : v + b;
      }
      pose[ch] = v;
    }
    out.set(id, pose);
  }
  return out;
}

/** 2D-Affinmatrix (a b c d tx ty) wie Canvas. */
interface Mat { a: number; b: number; c: number; d: number; tx: number; ty: number; alpha: number }

function local(m: Mat, x: number, y: number, rot: number, sx: number, sy: number): Mat {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  // Lokal = T(x, y) · R(rot) · S(sx, sy), danach mit der Elternmatrix verkettet.
  const la = cos * sx, lb = sin * sx, lc = -sin * sy, ld = cos * sy;
  return {
    a: m.a * la + m.c * lb, b: m.b * la + m.d * lb,
    c: m.a * lc + m.c * ld, d: m.b * lc + m.d * ld,
    tx: m.a * x + m.c * y + m.tx, ty: m.b * x + m.d * y + m.ty,
    alpha: m.alpha,
  };
}

/**
 * Weltpose (Rig-Einheiten, Fußpunkt = 0) jedes sichtbaren Teils: Eltern vererben Lage, Drehung, Maßstab und
 * Deckkraft. Ungleichmäßig gestauchte Eltern mit gedrehten Kindern ergäben eine Scherung; die wird zu
 * Drehung + Maßstab vereinfacht (bei den kleinen Stauchungen der Animationen unsichtbar).
 */
export function composeRig(def: EnemyRigDef, poses: Map<string, PartPose>, opts: { quality?: 'low' | 'high' } = {}): Map<string, PartPose> {
  const out = new Map<string, PartPose>();
  const r = poses.get(ROOT) ?? REST;
  const root = local({ a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0, alpha: 1 }, r.x, r.y, r.rot, r.sx, r.sy);
  root.alpha = r.alpha;
  const mats = new Map<string, Mat>();
  const byId = new Map(def.parts.map((p) => [p.id, p]));
  const resolve = (id: string, depth: number): Mat | null => {
    const known = mats.get(id);
    if (known) return known;
    const part = byId.get(id);
    if (!part || depth > 32) return null;
    const parent = part.parent ? resolve(part.parent, depth + 1) : root;
    if (!parent) return null;
    const p = poses.get(id) ?? REST;
    const [ax, ay] = part.at ?? [0, 0];
    const m = local(parent, ax + p.x, ay + p.y, (part.rot ?? 0) + p.rot, p.sx, p.sy);
    m.alpha = parent.alpha * p.alpha;
    mats.set(id, m);
    return m;
  };
  for (const part of def.parts) {
    if (part.minProfile === 'high' && opts.quality === 'low') continue;
    const m = resolve(part.id, 0);
    if (!m) continue;
    const sx = Math.hypot(m.a, m.b);
    const sy = sx > 0 ? (m.a * m.d - m.b * m.c) / sx : 0;
    out.set(part.id, { x: m.tx, y: m.ty, rot: Math.atan2(m.b, m.a), sx, sy, alpha: m.alpha });
  }
  return out;
}

/* ------------------------------------------------------------------ Statusfarben */

const pale = (hex: string) => parseInt(shade(hex, 0.6).slice(1), 16);
const school = (k: SchoolKey, i = 0) => schoolByKey(k).colors[i] ?? '#ffffff';
/** Tönung je Zustand (Schulfarben aus shared/data); die Information selbst steht immer im Statussymbol. */
const STATUS_TINT: Record<string, () => number> = {
  burn: () => pale(school('inferno')),
  chilled: () => pale(school('frost')),
  slow: () => pale(school('frost')),
  poison: () => pale(school('nature', 1)),
  regeneration: () => pale(school('nature')),
  curse: () => pale(school('umbra')),
  weaken: () => pale(school('umbra')),
  umbral_veil: () => pale(school('umbra')),
  stun: () => pale(school('tempest', 1)),
  empower: () => pale(school('celestial')),
  time_runes: () => pale(school('chronos')),
};

export function statusTintColor(key: string | null): number | null {
  if (!key) return null;
  const f = Object.hasOwn(STATUS_TINT, key) ? STATUS_TINT[key] : undefined;
  return f ? f() : null;
}

/** Kurzes Aufleuchten je Animation: hält Angriff, Treffer und Heilung auch ohne Bewegung lesbar. */
const FLASH: Partial<Record<EnemyAnim, () => number>> = {
  hit: () => 0xff9a8a,
  heal: () => pale(school('nature')),
  cast: () => 0xfff1cf,
  attack: () => 0xfff1cf,
};

/* ------------------------------------------------------------------ EnemyRig (Phaser) */

export interface EnemyRigOptions {
  reducedMotion?: boolean;
  /** 'low' (Profil Niedrig) lässt Zierteile weg. */
  quality?: 'low' | 'high';
}

export interface PlayOptions {
  /** Abspieltempo (2 = doppelt so schnell, z. B. „Kurze Animationen“). */
  speed?: number;
  onComplete?: () => void;
}

interface PartImage { part: EnemyPartDef; img: Phaser.GameObjects.Image }

export class EnemyRig {
  readonly container: Phaser.GameObjects.Container;
  private readonly images: PartImage[] = [];
  private cur: EnemyAnim = 'idle';
  private t = 0;
  /** Uhr der Ebene Atmen/Schweben (läuft unabhängig von der aktiven Animation, steht in der Niederlage). */
  private breatheT = 0;
  private speed = 1;
  private onComplete: (() => void) | null = null;
  private tintKeys: string[] = [];
  private flashMs = 0;
  private flashColor = 0;
  private shown = true;
  /** Zuletzt gesetzte Tönung (undefined = noch nie gesetzt). */
  private appliedTint: number | null | undefined = undefined;
  private destroyed = false;
  private readonly local = new Map<string, PartPose>();
  private world = new Map<string, PartPose>();

  constructor(scene: Phaser.Scene, readonly def: EnemyRigDef, private readonly opts: EnemyRigOptions = {}) {
    this.container = scene.add.container(0, 0);
    const parts = [...def.parts].sort((a, b) => a.z - b.z);
    for (const part of parts) {
      if (part.minProfile === 'high' && opts.quality === 'low') continue;
      if (!scene.textures.exists(part.texture)) continue;
      const img = scene.make.image({ x: 0, y: 0, key: part.texture, add: false });
      img.setOrigin(part.pivot[0], part.pivot[1]);
      this.images.push({ part, img });
      this.container.add(img);
    }
    this.apply();
  }

  get anim(): EnemyAnim {
    return this.cur;
  }

  /** false nach abgeschlossenem defeat. */
  get visible(): boolean {
    return this.shown;
  }

  /** Letzte Weltpose eines Teils in Rig-Einheiten (Tests, Effektanker). */
  partPose(id: string): PartPose | null {
    return this.world.get(id) ?? null;
  }

  /**
   * Startet eine Animation; attack/cast/hit/heal/status kehren danach in idle zurück, defeat endet unsichtbar und bleibt
   * so. idle und breathe sind Schleifen (breathe allein zeigt nur Atmen/Schweben ohne Leerlaufbewegung).
   */
  play(anim: EnemyAnim, opts: PlayOptions = {}): void {
    if (this.destroyed) return;
    // Eine begonnene Niederlage unterbricht nichts mehr; zurück holt nur settle(false) (Serverstand).
    if (this.cur === 'defeat' && anim !== 'defeat') return;
    const prev = this.onComplete;
    this.onComplete = null;
    prev?.();
    this.cur = anim;
    this.t = 0;
    this.speed = opts.speed && opts.speed > 0 ? opts.speed : 1;
    this.onComplete = opts.onComplete ?? null;
    this.shown = true;
    this.container.setVisible(true);
    const flash = FLASH[anim];
    if (flash) { this.flashColor = flash(); this.flashMs = Math.min(260, animDuration(this.def, anim) * 0.5) / this.speed; }
    this.apply();
  }

  /**
   * Eingefrorene Pose zur Zeit tMs (Entwicklerübersicht der Animationen, client/enemies.html): Animation und Ebene
   * Atmen/Schweben stehen auf tMs, kein Abschluss, keine Rückkehr in den Leerlauf.
   */
  pose(anim: EnemyAnim, tMs: number): void {
    if (this.destroyed) return;
    this.cur = anim;
    this.t = tMs;
    this.breatheT = tMs;
    this.onComplete = null;
    this.flashMs = 0;
    this.shown = true;
    this.container.setVisible(true);
    this.apply();
  }

  /** Endlage ohne Animation (Wiedereinstieg, Neuaufbau): besiegt = unsichtbar, sonst Leerlauf. */
  settle(defeated: boolean): void {
    if (this.destroyed) return;
    this.cur = defeated ? 'defeat' : 'idle';
    this.t = defeated ? animDuration(this.def, 'defeat') : 0;
    this.flashMs = 0;
    this.apply();
    this.shown = !defeated;
    this.container.setVisible(!defeated);
  }

  /**
   * Zustandsfarbe hinzufügen (key) bzw. entfernen (remove = true); null entfernt alle. Sichtbar ist die zuletzt
   * hinzugefügte, die noch aktiv ist.
   */
  setStatusTint(key: string | null, remove = false): void {
    if (this.destroyed) return;
    if (key === null) this.tintKeys = [];
    else {
      this.tintKeys = this.tintKeys.filter((k) => k !== key);
      if (!remove && statusTintColor(key) !== null) this.tintKeys.push(key);
    }
    this.applyTint();
  }

  update(dtMs: number): void {
    if (this.destroyed) return;
    this.t += dtMs * (LOOPS.has(this.cur) ? 1 : this.speed);
    if (this.cur !== 'defeat') this.breatheT += dtMs;
    if (this.flashMs > 0) this.flashMs = Math.max(0, this.flashMs - dtMs);
    const dur = animDuration(this.def, this.cur);
    if (!LOOPS.has(this.cur) && this.t >= dur) {
      if (this.cur === 'defeat') {
        this.t = dur;
        this.shown = false;
        this.container.setVisible(false);
      } else {
        this.cur = 'idle';
        this.t = 0;
      }
      const done = this.onComplete;
      this.onComplete = null;
      done?.();
    }
    this.apply();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const { img } of this.images) img.destroy();
    this.images.length = 0;
    this.container.destroy();
  }

  private apply(): void {
    sampleAnim(this.def, this.cur, this.t, { reducedMotion: this.opts.reducedMotion, breatheMs: this.breatheT }, this.local);
    this.world = composeRig(this.def, this.local, { quality: this.opts.quality });
    for (const { part, img } of this.images) {
      const w = this.world.get(part.id);
      if (!w) { img.setVisible(false); continue; }
      const [sw, sh] = part.size ?? [img.width, img.height];
      const bx = img.width > 0 ? sw / img.width : 1, by = img.height > 0 ? sh / img.height : 1;
      img.setVisible(w.alpha > 0.001).setPosition(w.x, w.y).setRotation(w.rot).setScale(bx * w.sx, by * w.sy).setAlpha(w.alpha);
    }
    this.applyTint();
  }

  private applyTint(): void {
    const status = statusTintColor(this.tintKeys[this.tintKeys.length - 1] ?? null);
    const color = this.flashMs > 0 ? this.flashColor : status;
    // Nur bei Wechsel der Farbe (nicht pro Bild) an die Bilder geben.
    if (color === this.appliedTint) return;
    this.appliedTint = color;
    for (const { img } of this.images) {
      if (color === null) img.clearTint();
      else img.setTint(color);
    }
  }
}

export function createEnemyRig(scene: Phaser.Scene, def: EnemyRigDef, opts: EnemyRigOptions = {}): EnemyRig {
  return new EnemyRig(scene, def, opts);
}

/**
 * Höhe der Figur in Rig-Einheiten über dem Fußpunkt in der Ruhepose (oberster Teilrand, Drehung vernachlässigt) –
 * für Namensschild und Zielmarker über dem Kopf. Ohne Lichtschein und Zierteile, daher in beiden Profilen gleich.
 */
export function rigTop(def: EnemyRigDef, quality: 'low' | 'high' = 'high'): number {
  const world = composeRig(def, sampleAnim(def, 'idle', 0, { reducedMotion: true }), { quality });
  let top = 0;
  for (const part of def.parts) {
    const w = world.get(part.id);
    // Lichtschein und Zierteile (Reif, Heiligenschein) zählen nicht: das Namensschild darf sie überdecken.
    if (!w || part.deco?.includes('aura') || part.minProfile === 'high') continue;
    const h = (part.size?.[1] ?? 0) * Math.abs(w.sy);
    top = Math.max(top, -(w.y - part.pivot[1] * h));
  }
  return top;
}
