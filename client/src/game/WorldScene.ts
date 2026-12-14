import Phaser from 'phaser';
import type { MovePayload, WorldPosition } from '../net/api';
import { bus } from './bus';
import type { NpcDef } from './content';
import { dirFromDelta, screenDirToWorld, toScreen, toWorld, type Dir } from './iso';
import { isWalkable, portalAt, type MapData, type MapProp } from './map';
import { MoveRecorder } from './movement';
import { findPath, nearestWalkable } from './pathfinding';
import { actorDepth, occludes, spriteDepth, type PropBox } from './depth';
import { SPRITES_REGISTRY, spriteTextureKey, type SpriteEntry } from './spriteManifest';
import { createAmbience, shadowFor, type Ambience, type Quality, type ShadowOut } from './ambience';
import { FOOT_X, FOOT_Y, LAYERS, rigTextureKey, viewForDir, type RigPart, type View } from './rig/views';
import type { RigLayouts } from './sprites';
import { CAST_SHADOW, OCCLUDES, blockCanvas, castShadowCanvas, groundCanvas, lightCanvas, markerCanvas, moteCanvas, portalRingCanvas, shadowCanvas, tapRingCanvas } from './textures';

/** Laufgeschwindigkeit in Kacheln/s – der Server erlaubt bis 4,725 (inkl. Toleranz). */
export const WALK_SPEED = 3.2;
const NPC_TALK_RANGE = 1.9;
const SPRITE_SCALE = 0.24;
/** Registry-Schlüssel: Teil-Lagen aller Figuren (owner → RigLayouts), gesetzt von createGame. */
export const RIGS_REGISTRY = 'rigs';
/** Bodenvarianten: 4×4-Raster einer nahtlosen Textur (siehe tools/assets/build-world-sprites.mjs). */
const GROUND_GRID = 4;

export interface SceneInit {
  map: MapData;
  position: WorldPosition;
  playerName: string;
  /** Rig-Besitzer der Spielfigur (Texturen rig:<owner>:…). */
  playerRig: string;
  npcs: NpcDef[];
  targetNpc: string | null;
  particles: number;
  /** Qualität der lebendigen Umgebung (Energiesparmodus → 'low', siehe settings.ambienceQuality). */
  quality: Quality;
  pixelRatio: number;
}

export interface SceneHandle {
  takeMove(): MovePayload | null;
  mark(): void;
  snap(pos: { x: number; y: number; dir?: string }): void;
  stepBack(): void;
  setFrozen(frozen: boolean): void;
  setTarget(npc: string | null): void;
  position(): { map: string; x: number; y: number; dir: Dir };
  walkTo(x: number, y: number, npc?: string): boolean;
}

/**
 * Figur aus Rig-Teilen: sprite ist der Container am Fußpunkt, parts die Einzelbilder (je Teil eine Textur,
 * Ursprung = Drehpunkt). shadow = Kontaktschatten, cast = Schlagschatten weg von der nächsten Lichtquelle.
 */
interface Actor {
  sprite: Phaser.GameObjects.Container;
  parts: Map<RigPart, Phaser.GameObjects.Image>;
  owner: string;
  view: View | null;
  flip: boolean;
  shadow: Phaser.GameObjects.Image;
  cast: Phaser.GameObjects.Image;
  label?: Phaser.GameObjects.Text;
}

export class WorldScene extends Phaser.Scene implements SceneHandle {
  private cfg!: SceneInit;
  private map!: MapData;
  private px = 0;
  private py = 0;
  private dir: Dir = 's';
  private player!: Actor;
  private npcActors = new Map<string, Actor & { def: NpcDef }>();
  private recorder!: MoveRecorder;
  private path: { x: number; y: number }[] = [];
  private pathNpc: string | null = null;
  private joy = { x: 0, y: 0 };
  private keys!: Record<'up' | 'down' | 'left' | 'right' | 'w' | 'a' | 's' | 'd', Phaser.Input.Keyboard.Key>;
  private frozen = false;
  private portalLock: string | null = null;
  private lastOutside = { x: 0, y: 0 };
  private nearNpc: string | null = null;
  private walkPhase = 0;
  /** Verdeckende Aufbauten; size = halbe Fußabdruck-Summe (1×1 → 1). */
  private occluders: { img: Phaser.GameObjects.Image; x: number; y: number; size: number }[] = [];
  private marker: Phaser.GameObjects.Image | null = null;
  private tapRing!: Phaser.GameObjects.Image;
  private offBus: (() => void)[] = [];
  private labels: Phaser.GameObjects.Text[] = [];
  private lastFrameAt = 0;
  /** Geladene Weltgrafiken: Schlüssel → Eintrag, Block-/Bodenkachel → Eintrag. */
  private sprites = new Map<string, SpriteEntry>();
  private blockSprites = new Map<string, SpriteEntry>();
  private groundSprites = new Map<string, SpriteEntry>();
  /** Fußabdrücke mehrfeldriger Props mit ihrer Tiefe (für die Sortierung von Figuren davor). */
  private propBoxes: PropBox[] = [];
  private ambience: Ambience | null = null;
  /** Wiederverwendeter Puffer für shadowFor (keine Zuweisung pro Bild). */
  private shadowOut: ShadowOut = { dx: 0, dy: 0, alpha: 0 };

  constructor() {
    super('world');
  }

  create(data: SceneInit): void {
    this.cfg = data;
    this.map = data.map;
    this.px = data.position.x;
    this.py = data.position.y;
    this.dir = (data.position.dir as Dir) ?? 's';
    this.lastOutside = { x: this.px, y: this.py };
    this.path = [];
    this.pathNpc = null;
    this.frozen = false;
    this.portalLock = null;
    this.nearNpc = null;
    this.occluders = [];
    this.npcActors.clear();
    this.labels = [];
    this.lastFrameAt = 0;
    this.recorder = new MoveRecorder(this.map, this.px, this.py);
    this.indexSprites();
    this.propBoxes = [];
    this.ensureTextures();

    const outdoor = this.map.ambient === 'outdoor';
    this.cameras.main.setBackgroundColor(outdoor ? '#0d1226' : '#0a0a16');
    this.buildMap();
    this.buildLights(outdoor);
    for (const npc of data.npcs) this.addNpc(npc);
    this.player = this.addActor(data.playerRig, null, false);
    this.setView(this.player, this.dir);
    this.buildPortals();
    this.tapRing = this.add.image(0, 0, 'fx:tap').setScale(0.5).setAlpha(0).setDepth(-5000);
    this.setTarget(data.targetNpc);
    this.buildMotes(outdoor);
    this.ambience = createAmbience(this, this.map, data.quality, data.particles > 0);
    this.setupCamera();
    this.setupInput();

    this.offBus.push(
      bus.on('joystick', (v) => { this.joy = v; if (v.x || v.y) this.cancelPath(); }),
      bus.on('walkTo', (t) => { this.walkTo(t.x, t.y, t.npc); }),
    );
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.offBus.forEach((off) => off());
      this.offBus = [];
      this.destroyParts();
      this.ambience?.destroy();
      this.ambience = null;
      this.scale.off(Phaser.Scale.Events.RESIZE, this.fitCamera, this);
    });
    this.placeActor(this.player, this.px, this.py);
    bus.emit('sceneReady', this.map.key);
    bus.emit('playerMoved', { x: this.px, y: this.py, dir: this.dir });
  }

  /* ---------------------------------------------------------------- Aufbau */

  private indexSprites(): void {
    this.sprites.clear(); this.blockSprites.clear(); this.groundSprites.clear();
    const list = (this.registry.get(SPRITES_REGISTRY) as SpriteEntry[] | undefined) ?? [];
    for (const e of list) {
      if (!this.textures.exists(spriteTextureKey(e.key))) continue;
      this.sprites.set(e.key, e);
      if (e.tile && e.kind === 'ground') this.groundSprites.set(e.tile, e);
      else if (e.tile) this.blockSprites.set(e.tile, e);
    }
  }

  /** Props, deren Sprite geladen ist; nur deren Blockkacheln entfallen beim Zeichnen. */
  private drawnProps(): { prop: MapProp; entry: SpriteEntry }[] {
    const out: { prop: MapProp; entry: SpriteEntry }[] = [];
    for (const prop of this.map.props) {
      const entry = this.sprites.get(prop.sprite);
      if (entry) out.push({ prop, entry });
    }
    return out;
  }

  private ensureTextures(): void {
    const tex = this.textures;
    const add = (key: string, make: () => HTMLCanvasElement) => { if (!tex.exists(key)) tex.addCanvas(key, make()); };
    add('fx:light', lightCanvas);
    add('fx:shadow', shadowCanvas);
    add('fx:cast', castShadowCanvas);
    add('fx:mote', moteCanvas);
    add('fx:marker', markerCanvas);
    add('fx:tap', tapRingCanvas);
    add('fx:portal', portalRingCanvas);
    for (let y = 0; y < this.map.height; y++) {
      for (let x = 0; x < this.map.width; x++) {
        const g = this.map.ground[y]![x]!;
        if (g && !this.groundSprites.has(g)) add(`g:${g}:${(x * 7 + y * 13) % 4}`, () => groundCanvas(g, (x * 7 + y * 13) % 4));
        const b = this.map.blocks[y]![x]!;
        if (b && !this.blockSprites.has(b) && !tex.exists(`b:${b}:${(x + y) % 2}`)) {
          const { canvas, originY } = blockCanvas(b, (x + y) % 2);
          tex.addCanvas(`b:${b}:${(x + y) % 2}`, canvas);
          this.blockOrigins.set(`b:${b}:${(x + y) % 2}`, originY);
        }
      }
    }
  }

  private static origins = new Map<string, number>();
  private get blockOrigins(): Map<string, number> {
    return WorldScene.origins;
  }

  private buildMap(): void {
    const props = this.drawnProps();
    const covered = new Set<string>();
    for (const { prop } of props) {
      for (let y = prop.y; y < prop.y + prop.h; y++) for (let x = prop.x; x < prop.x + prop.w; x++) covered.add(`${x},${y}`);
    }
    for (let y = 0; y < this.map.height; y++) {
      for (let x = 0; x < this.map.width; x++) {
        const s = toScreen(x + 0.5, y + 0.5);
        const g = this.map.ground[y]![x]!;
        const gs = g ? this.groundSprites.get(g) : undefined;
        if (gs) {
          // Benachbarte Kacheln lesen benachbarte Texturbereiche → Muster laufen nahtlos weiter.
          this.add.image(s.x, s.y, spriteTextureKey(gs.key), (x % GROUND_GRID) + GROUND_GRID * (y % GROUND_GRID)).setScale(0.5).setDepth(-10000);
        } else if (g) {
          this.add.image(s.x, s.y, `g:${g}:${(x * 7 + y * 13) % 4}`).setScale(0.5).setDepth(-10000);
        }
        const b = this.map.blocks[y]![x]!;
        if (!b || covered.has(`${x},${y}`)) continue;
        // Schwebende Kristalle zeichnet ambience.ts (Sockel + schwebender Teil); ohne Sprite der Rückfall hier.
        if (b === 'crystal' && this.sprites.has('crystal')) continue;
        const bs = this.blockSprites.get(b);
        let img: Phaser.GameObjects.Image;
        if (bs) {
          img = this.placeSprite(bs, x, y, 1, 1);
        } else {
          const key = `b:${b}:${(x + y) % 2}`;
          img = this.add.image(s.x, s.y, key).setOrigin(0.5, this.blockOrigins.get(key) ?? 0.8).setScale(0.5).setDepth(x + y + 1);
        }
        if (OCCLUDES.has(b)) this.occluders.push({ img, x: x + 0.5, y: y + 0.5, size: 1 });
      }
    }
    for (const { prop, entry } of props) {
      const img = this.placeSprite(entry, prop.x, prop.y, prop.w, prop.h);
      this.propBoxes.push({ x: prop.x, y: prop.y, w: prop.w, h: prop.h });
      let occludes = false;
      for (let y = prop.y; y < prop.y + prop.h; y++) for (let x = prop.x; x < prop.x + prop.w; x++) occludes ||= OCCLUDES.has(this.map.blocks[y]![x]!);
      if (occludes) this.occluders.push({ img, x: prop.x + prop.w / 2, y: prop.y + prop.h / 2, size: (prop.w + prop.h) / 2 });
    }
  }

  /** Zeichnet ein Sprite, verankert an der vorderen (unteren) Ecke des Fußabdrucks; Tiefe = Mitte des Fußabdrucks (depth.ts). */
  private placeSprite(e: SpriteEntry, x: number, y: number, w: number, h: number): Phaser.GameObjects.Image {
    const front = toScreen(x + w, y + h);
    const depth = spriteDepth(x, y, w, h);
    const key = spriteTextureKey(e.key);
    let img: Phaser.GameObjects.Image;
    if ((e.frames ?? 1) > 1 && e.fps && this.cfg.particles > 0) {
      const anim = `anim:${e.key}`;
      if (!this.anims.exists(anim)) this.anims.create({ key: anim, frames: this.anims.generateFrameNumbers(key, {}), frameRate: e.fps, repeat: -1 });
      img = this.add.sprite(front.x, front.y, key).play({ key: anim, startFrame: (x * 3 + y) % (e.frames ?? 1) });
    } else {
      img = this.add.image(front.x, front.y, key, 0);
    }
    img.setOrigin(e.anchorX, e.anchorY).setScale(0.5).setDepth(depth);
    return img;
  }

  private mapBounds(): { x: number; y: number; w: number; h: number } {
    const left = toScreen(0, this.map.height).x, right = toScreen(this.map.width, 0).x;
    const bottom = toScreen(this.map.width, this.map.height).y;
    const pad = 160;
    return { x: left - pad, y: -pad - 120, w: right - left + pad * 2, h: bottom + pad * 2 + 120 };
  }

  private buildLights(outdoor: boolean): void {
    // Nachtstimmung: Abdunkeln per Multiplikation, Lichtquellen additiv darüber.
    const b = this.mapBounds();
    this.add.rectangle(b.x, b.y, b.w, b.h, outdoor ? 0x7480c0 : 0x8a7fb0).setOrigin(0).setBlendMode(Phaser.BlendModes.MULTIPLY).setDepth(8000);
    // Jede Lichtquelle zweifach: ein Lichtfleck direkt über dem Boden (unter Figuren und deren Schlagschatten,
    // damit Schatten das Licht sichtbar abdecken) und ein schwächerer Schein über allem für die Stimmung.
    for (const l of this.map.lights) {
      const s = toScreen(l.x, l.y);
      const color = Phaser.Display.Color.HexStringToColor(l.color).color;
      const scale = (l.radius * 64) / 256 * 1.6;
      const pool = this.add.image(s.x, s.y, 'fx:light').setTint(color).setBlendMode(Phaser.BlendModes.ADD)
        .setScale(scale).setAlpha(0.5).setDepth(-9500);
      const img = this.add.image(s.x, s.y, 'fx:light').setTint(color).setBlendMode(Phaser.BlendModes.ADD)
        .setScale(scale).setAlpha(0.3).setDepth(9000);
      if (this.cfg.particles > 0) {
        const duration = 900 + Math.random() * 900;
        this.tweens.add({ targets: img, alpha: { from: 0.25, to: 0.36 }, duration, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        this.tweens.add({ targets: pool, alpha: { from: 0.42, to: 0.56 }, duration, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      }
    }
  }

  private buildMotes(outdoor: boolean): void {
    if (this.cfg.particles <= 0) return;
    const b = this.mapBounds();
    this.add.particles(0, 0, 'fx:mote', {
      x: { min: b.x + 160, max: b.x + b.w - 160 },
      y: { min: b.y + 200, max: b.y + b.h - 160 },
      lifespan: 5000,
      speedY: { min: -14, max: -4 },
      speedX: { min: -6, max: 6 },
      scale: { start: 0.5, end: 0.1 },
      alpha: { start: 0.8, end: 0 },
      tint: outdoor ? 0xbfe6ff : 0xffd98a,
      blendMode: Phaser.BlendModes.ADD,
      frequency: Math.max(60, 6000 / this.cfg.particles),
      maxAliveParticles: this.cfg.particles,
    }).setDepth(9500);
  }

  private makeLabel(text: string, color: string): Phaser.GameObjects.Text {
    const label = this.add.text(0, 0, text, {
      fontFamily: 'Alegreya Sans, sans-serif',
      fontSize: '28px',
      color,
      stroke: '#120d1c',
      strokeThickness: 6,
    }).setOrigin(0.5, 1).setScale(this.labelScale()).setDepth(7000);
    this.labels.push(label);
    return label;
  }

  private addActor(owner: string, name: string | null, isNpc: boolean): Actor {
    const cast = this.add.image(0, 0, 'fx:cast').setOrigin(CAST_SHADOW.footX / CAST_SHADOW.w, 0.5);
    const shadow = this.add.image(0, 0, 'fx:shadow').setScale(0.7).setAlpha(0.8);
    const sprite = this.add.container(0, 0);
    // Teilbilder entstehen erst, wenn eine Ansicht sie braucht (setView); Abbau beim Szenenende (destroyParts).
    const parts = new Map<RigPart, Phaser.GameObjects.Image>();
    const actor: Actor = { sprite, parts, owner, view: null, flip: false, shadow, cast };
    if (name) actor.label = this.makeLabel(name, isNpc ? '#f2cf7a' : '#f4ecdd');
    return actor;
  }

  /**
   * Setzt die gezeichnete Ansicht für eine Blickrichtung: Texturen, Drehpunkte und Zeichenreihenfolge der
   * Teile; Westen ist der gespiegelte Osten. Nur bei Wechsel der Ansicht, nicht pro Bild.
   */
  /** Teilbilder, die gerade in keinem Container hängen, zerstört Phaser nicht selbst. */
  private destroyParts(): void {
    for (const a of [this.player, ...this.npcActors.values()]) {
      if (!a) continue;
      for (const img of a.parts.values()) img.destroy();
      a.parts.clear();
    }
  }

  private setView(a: Actor, dir: Dir): void {
    const { view, flip } = viewForDir(dir);
    if (flip !== a.flip) { a.flip = flip; a.sprite.scaleX = Math.abs(a.sprite.scaleX) * (flip ? -1 : 1); }
    if (view === a.view) return;
    a.view = view;
    const layouts = (this.registry.get(RIGS_REGISTRY) as Record<string, RigLayouts> | undefined)?.[a.owner]?.[view] ?? {};
    a.sprite.removeAll(false);
    for (const part of LAYERS[view]) {
      const l = layouts[part];
      const key = rigTextureKey(a.owner, view, part);
      if (!l || !this.textures.exists(key)) continue;
      let img = a.parts.get(part);
      if (!img) { img = this.make.image({ x: 0, y: 0, key, add: false }).setScale(SPRITE_SCALE); a.parts.set(part, img); }
      img.setTexture(key)
        .setOrigin((l.px - l.x) / l.w, (l.py - l.y) / l.h)
        .setPosition((l.px - FOOT_X) * SPRITE_SCALE, (l.py - FOOT_Y) * SPRITE_SCALE);
      a.sprite.add(img);
    }
  }

  /** Durchgänge: Lichtschein am Boden und ein Schild mit dem Ziel. */
  private buildPortals(): void {
    for (const p of this.map.portals) {
      const c = toScreen(p.x + p.w / 2, p.y + p.h / 2);
      const glow = this.add.image(c.x, c.y, 'fx:light').setTint(0xf2cf7a).setBlendMode(Phaser.BlendModes.ADD)
        .setScale(Math.max(p.w, p.h) * 0.42).setAlpha(0.5).setDepth(9000);
      if (this.cfg.particles > 0) this.tweens.add({ targets: glow, alpha: { from: 0.35, to: 0.6 }, duration: 1400, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      this.makeLabel(`› ${p.label}`, '#f3d891').setPosition(c.x, c.y - 18);
    }
    const ring = this.map.lights.find((l) => l.name === 'portal');
    if (ring) {
      const s = toScreen(ring.x + 0.5, ring.y + 0.5);
      // Steht der Ring auf einem Prop (Podest), muss er vor dessen Sprite liegen.
      const base = this.drawnProps().find(({ prop: p }) => ring.x >= p.x && ring.x < p.x + p.w && ring.y >= p.y && ring.y < p.y + p.h);
      const d = base ? spriteDepth(base.prop.x, base.prop.y, base.prop.w, base.prop.h) : ring.x + ring.y;
      const back = this.add.image(s.x, s.y - 40, 'fx:portal').setScale(0.5).setDepth(d + 0.5).setBlendMode(Phaser.BlendModes.ADD);
      const front = this.add.image(s.x, s.y - 40, 'fx:portal').setScale(0.42, 0.5).setDepth(d + 0.6).setAlpha(0.6).setBlendMode(Phaser.BlendModes.ADD);
      if (this.cfg.particles > 0) {
        this.tweens.add({ targets: front, scaleX: { from: 0.18, to: 0.5 }, duration: 2600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        this.tweens.add({ targets: back, alpha: { from: 0.7, to: 1 }, duration: 1300, yoyo: true, repeat: -1 });
      }
    }
  }

  private addNpc(def: NpcDef): void {
    const actor = this.addActor(`npc-${def.key}`, def.name, true);
    this.setView(actor, (def.dir as Dir) ?? 's');
    // Trefferfläche in Container-Koordinaten (Fußpunkt = 0,0): Figurenrahmen ohne Ränder.
    const hit = new Phaser.Geom.Rectangle(-34 * SPRITE_SCALE * 1.4, -(FOOT_Y - 24) * SPRITE_SCALE, 68 * SPRITE_SCALE * 1.4, (FOOT_Y - 20) * SPRITE_SCALE);
    actor.sprite.setInteractive({ hitArea: hit, hitAreaCallback: Phaser.Geom.Rectangle.Contains, useHandCursor: true });
    actor.sprite.on('pointerdown', () => { this.walkToNpc(def.key); });
    this.placeActor(actor, def.x, def.y);
    this.npcActors.set(def.key, { ...actor, def });
    if (this.cfg.particles > 0) {
      this.tweens.add({ targets: actor.sprite, scaleY: 1.012, duration: 1600 + Math.random() * 500, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }
  }

  private placeActor(a: Actor, x: number, y: number, bob = 0): void {
    const s = toScreen(x, y);
    const depth = actorDepth(x, y, this.propBoxes);
    a.shadow.setPosition(s.x, s.y).setDepth(depth - 0.01);
    // Schlagschatten: Spitze in Kacheln → Bildschirm (toScreen ohne Zuweisung), Breite fest, Länge aus dem Abstand.
    const sh = shadowFor(x, y, this.map.lights, this.shadowOut);
    const ex = (sh.dx - sh.dy) * 32, ey = (sh.dx + sh.dy) * 16;
    a.cast.setPosition(s.x, s.y).setDepth(depth - 0.02).setRotation(Math.atan2(ey, ex))
      .setScale((18 + Math.hypot(ex, ey) * 1.8) / (CAST_SHADOW.w - CAST_SHADOW.footX), 0.62).setAlpha(Math.min(1, sh.alpha * 2.4));
    a.sprite.setPosition(s.x, s.y - bob).setDepth(depth);
    a.label?.setPosition(s.x, s.y - 74 - bob).setDepth(7000);
  }

  private setupCamera(): void {
    const b = this.mapBounds();
    const cam = this.cameras.main;
    cam.setBounds(b.x, b.y, b.w, b.h);
    cam.setRoundPixels(true);
    this.fitCamera();
    cam.startFollow(this.player.sprite, true, 0.14, 0.14, 0, 30);
    cam.centerOn(this.player.sprite.x, this.player.sprite.y - 30);
    this.scale.on(Phaser.Scale.Events.RESIZE, this.fitCamera, this);
  }

  /** Namensschilder bleiben unabhängig vom Zoom etwa 13 CSS-Pixel hoch. */
  private labelScale(): number {
    return (13 * this.cfg.pixelRatio) / (28 * this.cameras.main.zoom);
  }

  private fitCamera(): void {
    const dpr = this.cfg.pixelRatio;
    const cssH = this.scale.height / dpr, cssW = this.scale.width / dpr;
    const zoom = Phaser.Math.Clamp(Math.min(cssH / 430, cssW / 700), 1, 2) * dpr;
    this.cameras.main.setZoom(zoom);
    for (const l of this.labels) l.setScale(this.labelScale());
  }

  private setupInput(): void {
    const kb = this.input.keyboard!;
    const K = Phaser.Input.Keyboard.KeyCodes;
    this.keys = {
      up: kb.addKey(K.UP, false), down: kb.addKey(K.DOWN, false), left: kb.addKey(K.LEFT, false), right: kb.addKey(K.RIGHT, false),
      w: kb.addKey(K.W, false), a: kb.addKey(K.A, false), s: kb.addKey(K.S, false), d: kb.addKey(K.D, false),
    };
    this.input.on('pointerdown', (p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) => {
      if (over.length > 0 || this.frozen) return;
      const w = toWorld(p.worldX, p.worldY);
      let target: { x: number; y: number } | null = { x: w.x, y: w.y };
      if (!isWalkable(this.map, w.x, w.y)) target = nearestWalkable(this.map, w.x, w.y, 1.5, { x: this.px, y: this.py });
      if (target) this.walkTo(target.x, target.y);
    });
  }

  /* ---------------------------------------------------------------- Steuerung */

  walkTo(x: number, y: number, npc?: string): boolean {
    if (this.frozen) return false;
    const path = findPath(this.map, this.px, this.py, x, y);
    if (!path) return false;
    this.path = path;
    this.pathNpc = npc ?? null;
    const s = toScreen(x, y);
    this.tapRing.setPosition(s.x, s.y).setAlpha(1);
    this.tweens.killTweensOf(this.tapRing);
    this.tweens.add({ targets: this.tapRing, alpha: 0, duration: 700, delay: 200 });
    return true;
  }

  private walkToNpc(key: string): void {
    const a = this.npcActors.get(key);
    if (!a || this.frozen) return;
    if (Math.hypot(a.def.x - this.px, a.def.y - this.py) <= NPC_TALK_RANGE) {
      bus.emit('arrivedAtNpc', key);
      return;
    }
    const spot = nearestWalkable(this.map, a.def.x, a.def.y, 1.6, { x: this.px, y: this.py });
    if (spot) this.walkTo(spot.x, spot.y, key);
  }

  private cancelPath(): void {
    this.path = [];
    this.pathNpc = null;
  }

  override update(time: number): void {
    // Echte vergangene Zeit statt Phasers geglättetem delta (das bei ungleichmäßigen Bildern zu klein ausfällt).
    // Bewegung in kleinen Teilschritten: gleiche Geschwindigkeit auch bei niedriger Bildrate,
    // ohne dass ein großer Schritt eine Wand überspringt.
    const now = performance.now();
    const deltaMs = this.lastFrameAt === 0 ? 16 : now - this.lastFrameAt;
    this.lastFrameAt = now;
    this.ambience?.update(deltaMs);
    const total = Math.min(deltaMs, 250) / 1000;
    const slices = Math.max(1, Math.ceil(total / 0.034));
    const dt = total / slices;
    let moved = false;
    for (let i = 0; i < slices && !this.frozen; i++) {
      const kx = (this.keys.right.isDown || this.keys.d.isDown ? 1 : 0) - (this.keys.left.isDown || this.keys.a.isDown ? 1 : 0);
      const ky = (this.keys.down.isDown || this.keys.s.isDown ? 1 : 0) - (this.keys.up.isDown || this.keys.w.isDown ? 1 : 0);
      const sx = kx || this.joy.x, sy = ky || this.joy.y;
      let stepped = false;
      if (sx || sy) {
        if (kx || ky) this.cancelPath();
        const d = screenDirToWorld(sx, sy);
        const mag = kx || ky ? 1 : Math.min(1, Math.hypot(this.joy.x, this.joy.y));
        stepped = this.step(d.x * WALK_SPEED * mag * dt, d.y * WALK_SPEED * mag * dt);
      } else if (this.path.length > 0) {
        stepped = this.followPath(WALK_SPEED * dt);
      }
      if (!stepped) break;
      moved = true;
      this.recorder.track(this.px, this.py, time + (i + 1) * dt * 1000 - total * 1000);
      if (this.checkPortal()) break;
    }
    const dtAll = total;
    if (moved) {
      this.walkPhase += dtAll * 11;
      bus.emit('playerMoved', { x: this.px, y: this.py, dir: this.dir });
    } else {
      this.walkPhase = 0;
    }
    const bob = moved ? Math.abs(Math.sin(this.walkPhase)) * 3 : 0;
    this.player.sprite.setRotation(moved ? Math.sin(this.walkPhase) * 0.04 : 0);
    this.placeActor(this.player, this.px, this.py, bob);
    this.updateNearNpc();
    this.updateOcclusion();
  }

  /** Prüft das Betreten eines Durchgangs; true = Bewegung für dieses Bild anhalten. */
  private checkPortal(): boolean {
    const portal = portalAt(this.map, this.px, this.py);
    if (!portal) {
      this.lastOutside = { x: this.px, y: this.py };
      this.portalLock = null;
      return false;
    }
    if (this.portalLock === portal.name) return false;
    this.portalLock = portal.name;
    this.cancelPath();
    this.recorder.mark(this.px, this.py);
    bus.emit('enteredPortal', portal.name);
    return true;
  }

  /** Tatsächliche Bildrate (für Leistungsmessungen). */
  fps(): number {
    return Math.round(this.game.loop.actualFps);
  }

  private step(dx: number, dy: number): boolean {
    const nx = this.px + dx, ny = this.py + dy;
    const ok = (x: number, y: number) => isWalkable(this.map, x, y)
      && isWalkable(this.map, x + 0.18 * Math.sign(dx), y) && isWalkable(this.map, x, y + 0.18 * Math.sign(dy));
    let fx = this.px, fy = this.py;
    if (ok(nx, ny)) { fx = nx; fy = ny; } else if (ok(nx, this.py)) { fx = nx; } else if (ok(this.px, ny)) { fy = ny; }
    if (fx === this.px && fy === this.py) return false;
    this.dir = dirFromDelta(fx - this.px, fy - this.py, this.dir);
    this.face(this.dir);
    this.px = fx;
    this.py = fy;
    return true;
  }

  private followPath(budget: number): boolean {
    let moved = false;
    while (budget > 0 && this.path.length > 0) {
      const t = this.path[0]!;
      const dist = Math.hypot(t.x - this.px, t.y - this.py);
      if (dist < 1e-4) { this.path.shift(); continue; }
      const k = Math.min(1, budget / dist);
      const dx = (t.x - this.px) * k, dy = (t.y - this.py) * k;
      this.dir = dirFromDelta(dx, dy, this.dir);
      this.face(this.dir);
      this.px += dx;
      this.py += dy;
      moved = true;
      // Budget nicht per Subtraktion abbauen: budget − dist·(budget/dist) kann durch Rundung
      // dauerhaft minimal positiv bleiben und die Schleife nie verlassen.
      if (k < 1) break;
      budget -= dist;
      this.path.shift();
      this.recorder.mark(this.px, this.py);
    }
    if (this.path.length === 0 && this.pathNpc) {
      const npc = this.pathNpc;
      this.pathNpc = null;
      const a = this.npcActors.get(npc);
      if (a) this.dir = dirFromDelta(a.def.x - this.px, a.def.y - this.py, this.dir);
      this.face(this.dir);
      bus.emit('arrivedAtNpc', npc);
    }
    return moved;
  }

  private face(dir: Dir): void {
    this.setView(this.player, dir);
  }

  private updateNearNpc(): void {
    let best: string | null = null, bestD = NPC_TALK_RANGE;
    for (const [key, a] of this.npcActors) {
      const d = Math.hypot(a.def.x - this.px, a.def.y - this.py);
      if (d <= bestD) { best = key; bestD = d; }
    }
    if (best !== this.nearNpc) {
      this.nearNpc = best;
      const a = best ? this.npcActors.get(best) : null;
      bus.emit('nearNpc', a ? { key: a.def.key, name: a.def.name } : null);
    }
  }

  private updateOcclusion(): void {
    for (const o of this.occluders) {
      const hidden = occludes(o, this.px, this.py);
      const target = hidden ? 0.42 : 1;
      if (o.img.alpha !== target) {
        const next = Phaser.Math.Linear(o.img.alpha, target, 0.25);
        o.img.setAlpha(Math.abs(next - target) < 0.02 ? target : next);
      }
    }
  }

  /* ---------------------------------------------------------------- Schnittstelle für den Controller */

  takeMove(): MovePayload | null {
    if (this.recorder.pending === 0) return null;
    return { map: this.map.key, path: this.recorder.take(), dir: this.dir };
  }

  mark(): void {
    this.recorder.mark(this.px, this.py);
  }

  snap(pos: { x: number; y: number; dir?: string }): void {
    this.px = pos.x;
    this.py = pos.y;
    if (pos.dir) this.dir = pos.dir as Dir;
    this.face(this.dir);
    this.cancelPath();
    this.recorder.reset(this.map, this.px, this.py);
    this.lastOutside = { x: this.px, y: this.py };
    this.placeActor(this.player, this.px, this.py);
  }

  stepBack(): void {
    this.px = this.lastOutside.x;
    this.py = this.lastOutside.y;
    this.cancelPath();
    this.recorder.mark(this.px, this.py);
    this.placeActor(this.player, this.px, this.py);
    // Portal bleibt gesperrt, bis die Figur das Feld wirklich verlassen hat.
    this.portalLock = portalAt(this.map, this.px, this.py)?.name ?? null;
  }

  setFrozen(frozen: boolean): void {
    this.frozen = frozen;
    if (frozen) {
      this.cancelPath();
      this.joy = { x: 0, y: 0 };
    }
  }

  setTarget(npc: string | null): void {
    this.marker?.destroy();
    this.marker = null;
    const a = npc ? this.npcActors.get(npc) : undefined;
    if (!a) return;
    const s = toScreen(a.def.x, a.def.y);
    this.marker = this.add.image(s.x, s.y - 92, 'fx:marker').setScale(0.5).setDepth(7100);
    this.tweens.add({ targets: this.marker, y: s.y - 98, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
  }

  position(): { map: string; x: number; y: number; dir: Dir } {
    return { map: this.map.key, x: this.px, y: this.py, dir: this.dir };
  }
}
