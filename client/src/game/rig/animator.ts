// Animationszustände der Figuren: reine Zustandslogik (nextAnimState, Laufzyklus) und RigActor, der die
// Rig-Teile einer Figur in einem Container hält und pro Bild Pose, Atmen und Effekte setzt.
// update/applyPose legen pro Bild keine neuen Objekte oder Arrays an (wiederverwendete Puffer); Phaser wird nur als Typ importiert (Tests laufen ohne Phaser).
import type Phaser from 'phaser';
import type { SchoolKey } from '@shared/data';
import type { Dir } from '../iso';
import type { RigLayouts } from '../sprites';
import { schoolColor } from '../../ui/palette';
import { FOOT_X, FOOT_Y, LAYERS, RIGS_REGISTRY, VIEW_ANGLE, rigTextureKey, viewForDir, type PartLayout, type RigPart, type View } from './views';

/* ------------------------------------------------------------------ Reine Zustandslogik */

export type AnimState =
  | 'idle' | 'walk' | 'magicIdle' | 'interact' | 'appear' | 'teleport'
  | 'battle_idle' | 'cast' | 'hit' | 'victory' | 'defeat';
/** Kampfzustände (Arena): von der Szene gesetzt, unabhängig von Bewegung und Stillstand in der Welt. */
export const BATTLE_STATES = ['battle_idle', 'cast', 'hit', 'victory', 'defeat'] as const;
export type BattleState = (typeof BATTLE_STATES)[number];
export const ANIM_STATES: readonly AnimState[] = ['idle', 'walk', 'magicIdle', 'interact', 'appear', 'teleport', ...BATTLE_STATES];

export interface AnimEvent { moving: boolean; idleMs: number; interacting: boolean; oneShotDone: boolean }

/** Stillstand, ab dem der magische Leerlauf beginnt. */
export const MAGIC_IDLE_MS = 6000;
type OneShot = 'interact' | 'appear' | 'teleport';
/** Dauer der einmaligen Animationen. Teleport bleibt kurz: der bestätigte Kartenwechsel wartet darauf (begrenzt per Zeitgeber in WorldScene.teleport). */
export const ONE_SHOT_MS: Record<OneShot, number> = { interact: 900, appear: 700, teleport: 450 };
/** Dauer der zeitgesteuerten Kampfzustände; cast/hit kehren danach in battle_idle zurück, victory/defeat halten die Endpose. */
export const BATTLE_MS = { cast: 800, hit: 450, victory: 900, defeat: 1000 } as const;

function isOneShot(s: AnimState): s is OneShot {
  return s === 'interact' || s === 'appear' || s === 'teleport';
}

function isBattle(s: AnimState): s is BattleState {
  return (BATTLE_STATES as readonly string[]).includes(s);
}

/** Dauer eines zeitgesteuerten Zustands in ms, null für Dauerzustände (idle, walk, magicIdle, battle_idle). */
export function stateDuration(s: AnimState): number | null {
  if (isOneShot(s)) return ONE_SHOT_MS[s];
  if (s === 'cast' || s === 'hit' || s === 'victory' || s === 'defeat') return BATTLE_MS[s];
  return null;
}

/**
 * Nächster Zustand. appear/teleport laufen bis zum Ende, auch wenn sich die Figur bewegt;
 * interact bricht Bewegung ab. Jede Bewegung sonst → walk, Stillstand ab MAGIC_IDLE_MS → magicIdle.
 * Kampfzustände reagieren nicht auf Weltereignisse: cast/hit enden in battle_idle, der Rest hält.
 */
export function nextAnimState(cur: AnimState, ev: AnimEvent): AnimState {
  if (isBattle(cur)) {
    if (cur === 'cast' || cur === 'hit') return ev.oneShotDone ? 'battle_idle' : cur;
    return cur;
  }
  if (cur === 'appear' || cur === 'teleport') {
    if (!ev.oneShotDone) return cur;
    return ev.moving ? 'walk' : 'idle';
  }
  if (ev.moving) return 'walk';
  if (cur === 'interact') return ev.oneShotDone ? 'idle' : 'interact';
  if (ev.interacting) return 'interact';
  if (cur === 'walk') return 'idle';
  return cur === 'magicIdle' || ev.idleMs >= MAGIC_IDLE_MS ? 'magicIdle' : 'idle';
}

/** Phasen (Bilder) pro Schritt; ein Zyklus = zwei Schritte (linkes und rechtes Bein vorn). */
export const WALK_PHASES = 8;
/** Schrittlänge in Kacheln: bei WALK_SPEED (3,2 Kacheln/s) also 4 Schritte bzw. 32 Phasen pro Sekunde. */
export const STEP_TILES = 0.8;
const CYCLE = 2 * WALK_PHASES;
/** Größter Schwung in Radiant (klein, damit Ärmel und Beine am Rumpf keine Lücken öffnen). */
export const LEG_SWING = 0.34;
export const ARM_SWING = 0.26;
/** Hub des Körpers im Laufen in Bildschirmpixeln. */
const BOB_PX = 2.5;

/** Laufphase (in Schritten) nach movedTiles tatsächlich gelaufener Strecke – an die Geschwindigkeit gekoppelt. */
export function advanceWalk(phaseSteps: number, movedTiles: number): number {
  return phaseSteps + movedTiles / STEP_TILES;
}

/** Ganzzahliges Bild 0..15 des Laufzyklus zur Phase in Schritten. */
export function walkFrame(phaseSteps: number): number {
  const f = Math.floor(phaseSteps * WALK_PHASES + 1e-9) % CYCLE;
  return f < 0 ? f + CYCLE : f;
}

export interface WalkPose { legL: number; legR: number; armL: number; armR: number; bob: number }

/**
 * Pose eines Bildes: Beine gegenphasig, jeder Arm gegen das Bein seiner Seite; Hub beim Durchschwingen.
 * out = wiederverwendeter Puffer (pro Bild keine Zuweisung).
 */
export function walkPose(frame: number, out: WalkPose = { legL: 0, legR: 0, armL: 0, armR: 0, bob: 0 }): WalkPose {
  const swing = Math.sin((frame / CYCLE) * Math.PI * 2);
  out.legL = swing * LEG_SWING;
  out.legR = -out.legL;
  out.armL = -swing * ARM_SWING;
  out.armR = -out.armL;
  out.bob = (1 - Math.abs(swing)) * BOB_PX;
  return out;
}

/* ------------------------------------------------------------------ RigActor */

/** Maßstab der Rig-Teile in der Welt (Figurenrahmen 200 × 300 → etwa 72 px hoch). */
export const RIG_SCALE = 0.24;
const BREATH_MS = 2600;
const BREATH_AMP = 0.012;
/**
 * Arm heben beim Ansprechen (rechter Arm, Radiant je Ansicht, positiv = Hand nach links im Bild):
 * von vorn/hinten seitlich nach außen, ab der Dreiviertelansicht nach vorn in Blickrichtung.
 */
const INTERACT_RAISE: Record<View, number> = { s: 0.8, se: -0.75, e: -0.95, ne: -0.9, n: -0.8 };
/** Zauberstabarm (links) im magischen Leerlauf leicht angehoben. */
const MAGIC_LIFT: Record<View, number> = { s: -0.3, se: -0.28, e: -0.3, ne: -0.28, n: 0.3 };
/** Bein hebt sich in Front-/Rückansicht, statt (unsichtbar) nach vorn zu schwingen – Rahmenpixel. */
const LEG_LIFT = 7;

export interface RigActorOptions {
  /** Schule der Figur: Farbe der Funken im magischen Leerlauf. */
  school?: SchoolKey;
  /** false = reduzierte Bewegung: keine Partikel, keine Lichtsäule, kein Atmen, Teleport nur Ausblenden; Zustände laufen weiter. */
  motion?: boolean;
  /** Funken im magischen Leerlauf (Standard: an; NPCs: aus – sie atmen nur). */
  sparks?: boolean;
  /** 'low' (Profil Niedrig, auch Energiesparen) halbiert die Funken wie die Umgebung. */
  quality?: 'low' | 'high';
}

/** Teile ohne eigene Pose (Ruhelage) – als Konstante, damit pro Bild kein Array entsteht. */
const STILL_PARTS: readonly RigPart[] = ['body', 'robe', 'head', 'hair', 'extras'];
const SPARKS_MAX = 10;

const smooth = (a: number, b: number, t: number) => {
  const k = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

/* ------------------------------------------------------------------ Kampfposen */

/** Pose eines Kampfzustands: Armwinkel (Radiant), Neigung, Versatz (Rahmenpixel), Stauchung, Deckkraft. */
export interface BattlePose { armL: number; armR: number; tilt: number; dx: number; dy: number; sy: number; alpha: number }

/** Zauberstabarm (links) in Kampfbereitschaft angehoben, in Blickrichtung (Faktor auf MAGIC_LIFT). */
const READY_LIFT = 1.6;
const CAST_LIFT = 4.2;
const VICTORY_LIFT = 5.2;

/**
 * Pose der Kampfzustände (reine Rechnung). k = Fortschritt 0..1 des Zustands, clockMs = laufende Uhr (nur
 * battle_idle mit Bewegung), motion = false bei reduzierter Bewegung: keine Wege, kein Kippen, kein Schwingen;
 * Wirken, Sieg und Niederlage bleiben als Haltung bzw. Abblenden lesbar. out = wiederverwendeter Puffer.
 */
export function battlePose(state: AnimState, k: number, clockMs: number, motion: boolean, view: View,
  out: BattlePose = { armL: 0, armR: 0, tilt: 0, dx: 0, dy: 0, sy: 1, alpha: 1 }): BattlePose {
  const lift = MAGIC_LIFT[view];
  const t = Math.min(1, Math.max(0, k));
  out.armL = lift * READY_LIFT; out.armR = 0; out.tilt = 0; out.dx = 0; out.dy = 0; out.sy = 1; out.alpha = 1;
  switch (state) {
    case 'battle_idle':
      if (motion) out.armL *= 1 + 0.12 * Math.sin(clockMs / 420);
      break;
    case 'cast': {
      // Ausholen, Stab nach vorn oben, halten, zurück in die Bereitschaft.
      const up = smooth(0, 0.3, t) * (1 - smooth(0.75, 1, t));
      out.armL = lift * (READY_LIFT + (CAST_LIFT - READY_LIFT) * up);
      out.armR = -INTERACT_RAISE[view] * 0.25 * up;
      if (motion) { out.tilt = 0.05 * up; out.dx = 10 * up; }
      break;
    }
    case 'hit': {
      const e = 1 - smooth(0, 1, t);
      const jolt = smooth(0, 0.15, t) * e;
      if (motion) { out.tilt = -0.16 * jolt; out.dx = -22 * jolt; out.armR = INTERACT_RAISE[view] * 0.3 * jolt; }
      else out.alpha = 1 - 0.45 * Math.sin(Math.PI * t);
      break;
    }
    case 'victory': {
      const up = smooth(0, 0.5, t);
      out.armL = lift * (READY_LIFT + (VICTORY_LIFT - READY_LIFT) * up);
      out.armR = INTERACT_RAISE[view] * 1.25 * up;
      if (motion) out.dy = -14 * Math.sin(Math.PI * smooth(0.1, 0.6, t));
      break;
    }
    case 'defeat': {
      const down = smooth(0, 1, t);
      out.armL = lift * READY_LIFT * (1 - down);
      out.alpha = 1 - 0.55 * smooth(0.3, 1, t);
      if (motion) { out.tilt = 0.32 * down; out.sy = 1 - 0.14 * down; out.dy = 10 * down; }
      break;
    }
    default:
      break;
  }
  return out;
}

/**
 * Eine Figur aus Rig-Teilen. container = äußerer Container am Fußpunkt (Position, Tiefe, Alpha und
 * Trefferfläche setzt die Szene); darin body mit Spiegelung, Atmen und Hub, darin die Teile (Ursprung = Drehpunkt).
 * Teile entstehen erst, wenn eine Ansicht sie braucht; fehlende Texturen werden übersprungen.
 */
export class RigActor {
  readonly container: Phaser.GameObjects.Container;
  private readonly body: Phaser.GameObjects.Container;
  private readonly parts = new Map<RigPart, Phaser.GameObjects.Image>();
  private layouts: Partial<Record<RigPart, PartLayout>> = {};
  private view: View | null = null;
  private flip = false;
  private cur: AnimState = 'idle';
  private idleMs = 0;
  private oneShotMs = 0;
  private walk = 0;
  private clock = 0;
  private interactRequested = false;
  private vanished = false;
  private destroyed = false;
  private readonly motion: boolean;
  private sparks: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
  private burst: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
  private column: Phaser.GameObjects.Image | null = null;
  private readonly tint: number[];
  /** Wiederverwendete Puffer für nextAnimState und walkPose. */
  private readonly ev: AnimEvent = { moving: false, idleMs: 0, interacting: false, oneShotDone: false };
  private readonly walkOut: WalkPose = { legL: 0, legR: 0, armL: 0, armR: 0, bob: 0 };
  private readonly battleOut: BattlePose = { armL: 0, armR: 0, tilt: 0, dx: 0, dy: 0, sy: 1, alpha: 1 };

  constructor(private readonly scene: Phaser.Scene, readonly ownerKey: string, opts: RigActorOptions = {}) {
    this.motion = opts.motion ?? true;
    this.container = scene.add.container(0, 0);
    this.body = scene.add.container(0, 0);
    this.container.add(this.body);
    this.clock = Math.random() * BREATH_MS;
    this.tint = [parseInt(schoolColor(opts.school ?? 'inferno').slice(1), 16), 0xffffff];
    if (this.motion && (opts.sparks ?? true) && scene.textures.exists('fx:mote')) {
      this.sparks = scene.add.particles(0, 0, 'fx:mote', {
        x: { min: -3, max: 3 }, y: { min: -3, max: 3 },
        lifespan: { min: 500, max: 900 }, speed: { min: 4, max: 16 }, gravityY: -24,
        scale: { start: 0.32, end: 0 }, alpha: { start: 1, end: 0 }, tint: this.tint,
        blendMode: 'ADD', frequency: 110, emitting: false,
        maxAliveParticles: opts.quality === 'low' ? SPARKS_MAX / 2 : SPARKS_MAX,
      });
    }
    // Partikelstoß (Teleport) und Lichtsäule (Erscheinen) entstehen erst, wenn sie gebraucht werden.
    // Teile außerhalb eines Containers und Effekte zerstört Phaser beim Szenenende nicht zuverlässig selbst.
    scene.events.once('shutdown', () => this.destroy());
  }

  /** Figur ausblenden, bis sie erscheint (play('appear')) – z. B. vor ihrem Auftritt in der Ankunftssequenz. */
  vanish(): void {
    if (this.destroyed) return;
    this.enter('idle');
    this.vanished = true;
    this.applyPose();
  }

  /** Weltmitte eines sichtbaren Teils (DEV-Testschnittstelle: Pixelprobe); null, wenn das Teil fehlt. */
  partCenter(part: RigPart): { x: number; y: number } | null {
    const img = this.parts.get(part);
    if (!img || img.parentContainer !== this.body) return null;
    const b = img.getBounds();
    return { x: b.centerX, y: b.centerY };
  }

  /** Aktueller Zustand. */
  get state(): AnimState {
    return this.cur;
  }

  /** Nach einem Teleport bleibt die Figur unsichtbar, bis sie wieder erscheint (play('appear')). */
  get hidden(): boolean {
    return this.vanished;
  }

  /** Sichtbarkeit 0..1 (Schatten der Szene folgen ihr). */
  get presence(): number {
    return this.container.alpha;
  }

  /**
   * Blickrichtung: Texturen, Drehpunkte und Zeichenreihenfolge der Teile; Westen ist der gespiegelte Osten.
   * Teile werden nur beim Wechsel der Ansicht neu zugeordnet, nicht pro Bild.
   */
  setDir(d: Dir): void {
    if (this.destroyed) return;
    const { view, flip } = viewForDir(d);
    this.flip = flip;
    if (view !== this.view) {
      this.view = view;
      const all = this.scene.registry.get(RIGS_REGISTRY) as Record<string, RigLayouts> | undefined;
      this.layouts = all?.[this.ownerKey]?.[view] ?? {};
      this.body.removeAll(false);
      for (const part of LAYERS[view]) {
        const l = this.layouts[part];
        const key = rigTextureKey(this.ownerKey, view, part);
        if (!l || !this.scene.textures.exists(key)) continue;
        let img = this.parts.get(part);
        if (!img) { img = this.scene.make.image({ x: 0, y: 0, key, add: false }).setScale(RIG_SCALE); this.parts.set(part, img); }
        img.setTexture(key).setOrigin((l.px - l.x) / l.w, (l.py - l.y) / l.h);
        this.body.add(img);
      }
    }
    this.applyPose();
  }

  /**
   * Startet einen Zustand. interact ist eine Anfrage (Bewegung im selben Bild hat Vorrang, appear/teleport
   * werden nicht unterbrochen); appear und teleport beginnen sofort.
   */
  play(s: AnimState): void {
    if (this.destroyed) return;
    if (s === 'interact') { this.interactRequested = true; return; }
    this.enter(s);
    if (s === 'appear') {
      this.vanished = false;
      this.ensureColumn()?.setVisible(true);
    } else if (s === 'teleport') {
      this.ensureBurst()?.explode(18, this.container.x, this.container.y);
    }
    this.applyPose();
  }

  private ensureColumn(): Phaser.GameObjects.Image | null {
    if (!this.column && this.motion && this.scene.textures.exists('fx:column')) {
      this.column = this.scene.add.image(0, 0, 'fx:column').setOrigin(0.5, 1).setBlendMode('ADD').setAlpha(0).setVisible(false);
    }
    return this.column;
  }

  private ensureBurst(): Phaser.GameObjects.Particles.ParticleEmitter | null {
    if (!this.burst && this.motion && this.scene.textures.exists('fx:mote')) {
      this.burst = this.scene.add.particles(0, 0, 'fx:mote', {
        x: { min: -8, max: 8 }, y: { min: -34, max: 0 },
        lifespan: { min: 400, max: 750 }, speed: { min: 18, max: 64 }, gravityY: -40,
        scale: { start: 0.5, end: 0 }, alpha: { start: 1, end: 0 }, tint: this.tint,
        blendMode: 'ADD', emitting: false,
      });
    }
    return this.burst;
  }

  /** Pro Bild: dtMs echte Zeit, movedTiles tatsächlich gelaufene Strecke (koppelt den Laufzyklus an die Geschwindigkeit). */
  update(dtMs: number, movedTiles = 0): void {
    if (this.destroyed) return;
    this.clock += dtMs;
    const moving = movedTiles > 0;
    if (moving) { this.walk = advanceWalk(this.walk, movedTiles); this.idleMs = 0; } else { this.idleMs += dtMs; }
    const dur = stateDuration(this.cur);
    if (dur !== null) this.oneShotMs += dtMs;
    const done = dur !== null && this.oneShotMs >= dur;
    const prev = this.cur;
    const ev = this.ev;
    ev.moving = moving; ev.idleMs = this.idleMs; ev.interacting = this.interactRequested; ev.oneShotDone = done;
    const next = nextAnimState(prev, ev);
    // Anfrage bleibt bestehen (z. B. während appear), bis sie greift oder die Figur sich bewegt.
    if (next === 'interact' || moving) this.interactRequested = false;
    if (next !== prev) {
      if (prev === 'teleport') this.vanished = true;
      this.enter(next);
    }
    this.applyPose();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const img of this.parts.values()) img.destroy();
    this.parts.clear();
    this.sparks?.destroy();
    this.burst?.destroy();
    this.column?.destroy();
    this.sparks = this.burst = null;
    this.column = null;
    this.container.destroy();
  }

  private enter(s: AnimState): void {
    this.cur = s;
    this.oneShotMs = 0;
    if (isOneShot(s)) this.idleMs = 0;
    if (s !== 'walk') this.walk = 0;
    if (this.sparks) this.sparks.emitting = s === 'magicIdle';
    if (s !== 'appear') this.column?.setVisible(false);
  }

  /** Setzt Pose, Atmen, Ein-/Ausblenden und die Lage der Effekte (ohne Zuweisung neuer Objekte). */
  private applyPose(): void {
    const view = this.view ?? 's';
    const angle = (VIEW_ANGLE[view] * Math.PI) / 180;
    const side = Math.abs(Math.sin(angle)), front = Math.abs(Math.cos(angle));
    let legL = 0, armL = 0, bob = 0, lift = 0, raise = 0, wand = 0;
    let sx = 1, sy = 1, alpha = 1, tilt = 0;
    const dur = stateDuration(this.cur);
    const k = dur !== null ? Math.min(1, this.oneShotMs / dur) : 0;
    let dx = 0;

    if (this.cur === 'walk') {
      const p = walkPose(walkFrame(this.walk), this.walkOut);
      legL = p.legL; armL = p.armL; bob = p.bob;
      lift = (p.legL / LEG_SWING) * LEG_LIFT * front;
      tilt = (p.legL / LEG_SWING) * 0.03;
    } else if (this.motion && this.cur !== 'teleport' && this.cur !== 'defeat') {
      sy = 1 + BREATH_AMP * Math.sin((this.clock / BREATH_MS) * Math.PI * 2);
    }
    if (this.cur === 'interact') {
      // Heben, kurz grüßend wippen, senken.
      const up = smooth(0, 0.3, k) * (1 - smooth(0.7, 1, k));
      raise = INTERACT_RAISE[view] * up * (1 + 0.12 * Math.sin(this.oneShotMs / 70));
    }
    if (this.cur === 'magicIdle') wand = MAGIC_LIFT[view] * (1 + 0.15 * Math.sin(this.clock / 300));
    if (this.cur === 'appear') {
      alpha = smooth(0.15, 0.75, k);
      sy *= 0.9 + 0.1 * smooth(0, 0.8, k);
    } else if (this.cur === 'teleport') {
      const e = smooth(0, 1, k);
      if (this.motion) {
        sx = 1 - 0.85 * e; sy = 1 + 0.25 * e;
        alpha = 1 - smooth(0.55, 1, k);
      } else {
        alpha = 1 - e; // reduzierte Bewegung: nur ausblenden
      }
    }
    if (isBattle(this.cur)) {
      const b = battlePose(this.cur, k, this.clock, this.motion, view, this.battleOut);
      armL = 0; wand = b.armL; raise = b.armR;
      tilt = b.tilt; dx = b.dx; bob = -b.dy * RIG_SCALE; sy *= b.sy; alpha = b.alpha;
    }
    if (this.vanished) alpha = 0;

    const legK = 0.25 + 0.75 * side, armK = 0.35 + 0.65 * side;
    this.pose('legL', legL * legK, Math.min(0, -lift));
    this.pose('legR', -legL * legK, Math.min(0, lift));
    this.pose('armL', armL * armK + wand, 0);
    this.pose('armR', -armL * armK + raise, 0);
    for (const part of STILL_PARTS) this.pose(part, 0, 0);

    const dir = this.flip ? -1 : 1;
    this.body.setScale(sx * dir, sy).setPosition(dx * RIG_SCALE * dir, -bob).setRotation(tilt * dir);
    this.container.setAlpha(alpha);
    this.syncFx(k);
  }

  /** Teil um seinen Drehpunkt drehen, dy in Rahmenpixeln (negativ = angehoben). */
  private pose(part: RigPart, rotation: number, dy: number): void {
    const img = this.parts.get(part);
    const l = this.layouts[part];
    if (!img || !l) return;
    img.setRotation(rotation).setPosition((l.px - FOOT_X) * RIG_SCALE, (l.py + dy - FOOT_Y) * RIG_SCALE);
  }

  private syncFx(k: number): void {
    const c = this.container;
    if (this.column?.visible) {
      // Lichtsäule: schnell aufleuchten, langsam verglühen; schmal, als die Figur einblendet.
      this.column.setPosition(c.x, c.y + 2).setDepth(c.depth + 0.05)
        .setScale(0.9 + 0.5 * (1 - k), 0.25 + 0.2 * smooth(0, 0.25, k))
        .setAlpha(smooth(0, 0.2, k) * (1 - smooth(0.45, 1, k)));
    }
    if (this.sparks?.emitting) {
      // Hand des Zauberstabarms: unteres Ende des Teils, um den Schulterdrehpunkt mitgedreht.
      const l = this.layouts.armL, img = this.parts.get('armL');
      let hx = 0, hy = -36;
      if (l && img) {
        const dx = l.x + l.w / 2 - l.px, dy = l.y + l.h * 0.85 - l.py;
        const cos = Math.cos(img.rotation), sin = Math.sin(img.rotation);
        hx = (l.px - FOOT_X + dx * cos - dy * sin) * RIG_SCALE;
        hy = (l.py - FOOT_Y + dx * sin + dy * cos) * RIG_SCALE;
      }
      this.sparks.setPosition(c.x + hx * this.body.scaleX, c.y + this.body.y + hy * this.body.scaleY).setDepth(c.depth + 0.04);
    }
    this.burst?.setDepth(c.depth + 0.04);
  }
}
