import Phaser from 'phaser';
import type { MovePayload, WorldPosition } from '../net/api';
import { bus } from './bus';
import { ENEMY_NAMES, type DiscoveryDef, type NpcDef, type QuestMarkerKind } from './content';
import { initialNpcState, npcStep, type NpcSpec, type NpcState } from './npcBrain';
import { dirFromDelta, screenDirToWorld, toScreen, toWorld, type Dir } from './iso';
import { isWalkable, nearestPortal, portalAt, type EnemySpawn, type Light, type MapData, type MapProp } from './map';
import { MAX_ZOOM, MIN_ZOOM, ZOOM_LEVELS, pinchStep, stepZoom } from './zoom';
import { MoveRecorder, WALK_SPEED } from './movement';
import { findPath, nearestWalkable } from './pathfinding';
import { actorDepth, occludes, spriteDepth, type PropBox } from './depth';
import { SPRITES_REGISTRY, spriteTextureKey, type SpriteEntry } from './spriteManifest';
import { createAmbience, shadowFor, type Ambience, type Quality, type ShadowOut } from './ambience';
import { distributeParticles, type GraphicsProfile, type ProfileParams } from '../state/graphicsProfile';
import { FOOT_Y, RIGS_REGISTRY } from './rig/views';
import { ONE_SHOT_MS, RIG_SCALE, RigActor, type AnimState } from './rig/animator';
import type { SchoolKey } from '@shared/data';
import type { CutStep } from './cutscene';
import { CAST_SHADOW, OCCLUDES, blockCanvas, castShadowCanvas, columnCanvas, groundCanvas, lightCanvas, markerCanvas, moteCanvas, portalRingCanvas, shadowCanvas, sparkleCanvas, tapRingCanvas } from './textures';
import { NPC_TALK_RANGE, PORTAL_RANGE, discoveryInReach, enemyInReach } from './reach';
import { perfStats, setPerfFactor, type PerfFactor, type PerfStats } from './perfProbe';
import { DomLabelLayer, type DomLabel } from './domLabels';
import { WorldEnemies, type WorldEnemyProbe } from './worldEnemies';

export { RIGS_REGISTRY };
/** NPC-Positionen an HUD (Minimap) höchstens so oft melden – kein React-Rendern pro Bild. */
const NPC_REPORT_MS = 150;
/** Funkeln: Gold = noch nicht gefunden, gedämpftes Silberblau = schon gefunden (laut Serverflags). */
const SPARKLE_NEW = 0xffe3a0;
const SPARKLE_FOUND = 0x9fb8e0;
/** Bodenvarianten: 4×4-Raster einer nahtlosen Textur (siehe tools/assets/build-world-sprites.mjs). */
const GROUND_GRID = 4;
/**
 * Gebackener Boden: Texturpixel je Weltpixel (2 = Auflösung der Kachelquellen, 132×68 für 64×32) und Rand um die Rauten.
 * Profil Niedrig (Auflösungsfaktor < 1) backt mit 1: ein Viertel des Texturspeichers (docs/PERFORMANCE.md).
 */
const GROUND_BAKE_RES = 2;
const GROUND_BAKE_RES_LOW = 1;
/** Deckkraft eines Lichtflecks am Boden (dynamisch: Mitte des Flackerns). */
const LIGHT_POOL_ALPHA = 0.5;
/**
 * Statisch gebackener Fleck: kräftiger, weil der Schein über allem (Deckkraft 0,3, nach der Abdunkelung) fehlt –
 * so bleibt der Boden um die Lampe etwa gleich hell (optischer Vergleich in docs/PERFORMANCE.md).
 */
const STATIC_POOL_ALPHA = 0.85;
const GROUND_PAD = { x: 34, y: 18 };

/** Größe des Lichtbilds (fx:light, 256 px) einer Lichtquelle. */
function lightScale(l: Light): number {
  return (l.radius * 64) / 256 * 1.6;
}

export interface SceneInit {
  map: MapData;
  position: WorldPosition;
  playerName: string;
  /** Rig-Besitzer der Spielfigur (Texturen rig:<owner>:…). */
  playerRig: string;
  /** Schule der Spielfigur (Funkenfarbe im magischen Leerlauf). */
  playerSchool: SchoolKey;
  npcs: NpcDef[];
  /** Entdeckungen dieser Karte (content/discoveries.json). */
  discoveries: DiscoveryDef[];
  /** Schlüssel gefundener Entdeckungen – nur aus den Serverflags (discovered:<key>). */
  found: string[];
  targetNpc: string | null;
  /** Art des Questmarkers über targetNpc (content.ts questMarker): „!“ oder „?“. */
  targetMarker?: QuestMarkerKind;
  /** Geltendes Grafikprofil (Energiesparen → 'low') und seine Werte (state/graphicsProfile.ts profileParams). */
  profile: GraphicsProfile;
  graphics: ProfileParams;
  /** Leinwandpixel je CSS-Pixel (renderPixelRatio: gedeckeltes DPR × Auflösungsfaktor). */
  pixelRatio: number;
  /** Neuaufbau derselben Karte (Profilwechsel): kein Erscheinen der Figur. */
  resume?: boolean;
  /** Figur startet angehalten (z. B. Menü offen beim Profilwechsel). */
  frozen?: boolean;
  /**
   * Ankunftssequenz folgt: Bild beginnt schwarz, die Figur ist noch nicht da (kein automatisches Erscheinen) –
   * ihr Erscheinen ist der Schritt „appear“ der Sequenz (playCut).
   */
  arrival?: boolean;
  /** Abklingzeiten der Gegner dieser Karte als Date.now()-Zeitpunkte (state/world.ts cooldowns, Task 25). */
  enemyCooldowns?: Record<string, number>;
}

export interface SceneHandle {
  takeMove(): MovePayload | null;
  mark(): void;
  snap(pos: { x: number; y: number; dir?: string }): void;
  stepBack(): void;
  setFrozen(frozen: boolean): void;
  /** Questmarker über einem NPC (folgt ihm beim Wandern); null = keiner. */
  setTarget(npc: string | null, kind?: QuestMarkerKind): void;
  /** Aktuelle (kosmetische) Position eines NPCs dieser Karte (DEV-Testschnittstelle, Minimap, Ansprechen). */
  npcState(key: string): NpcState | null;
  /** Aktueller Questmarker (DEV-Testschnittstelle). */
  markerInfo(): { npc: string; kind: QuestMarkerKind } | null;
  /** Läuft neben die aktuelle Position eines NPCs, ohne ihn anzusprechen (DEV-Testschnittstelle). */
  approachNpc(key: string): boolean;
  position(): { map: string; x: number; y: number; dir: Dir };
  walkTo(x: number, y: number, npc?: string): boolean;
  /**
   * Portalwechsel vom Server bestätigt: Teleport abspielen. Erfüllt sich nach ONE_SHOT_MS.teleport, spätestens
   * beim Szenenende oder nach einer Sicherheitsfrist – hält den Kartenwechsel nie länger auf.
   */
  teleport(): Promise<void>;
  /** Animationszustand der Spielfigur (DEV-Testschnittstelle). */
  playerAnim(): { state: AnimState; alpha: number };
  /** Gespräch beginnt: Spielfigur hebt den Arm, beide wenden sich einander zu (nur Darstellung). */
  interact(npc: string): void;
  /** Ein Schritt einer Zwischensequenz (cutscene.ts); erfüllt sich nach step.ms, spätestens beim Szenenende oder cancelCut. */
  playCut(step: CutStep): Promise<void>;
  /** Zwischensequenz abgebrochen: Effekte weg, Kamera folgt wieder der Figur, Figur sichtbar. */
  cancelCut(): void;
  /** Zoomstufe (ZOOM_LEVELS) relativ zum Grundzoom; bleibt über Kartenwechsel und Größenänderungen erhalten. */
  setZoom(level: number): void;
  zoomLevel(): number;
  /** Läuft in den Durchgang (Interaktionsknopf „Betreten“/„Untersuchen“); der Server entscheidet beim Betreten. */
  enterPortal(name: string): boolean;
  /**
   * Gefundene Entdeckungen (aus den Serverflags): Funkeln gedämpft, versteckte Durchgänge mit
   * requiresFlag discovered:<key> werden sichtbar (Wegweiser, Knopf).
   */
  setFound(keys: readonly string[]): void;
  /** Lesen/Untersuchen: Figur wendet sich dem Ort zu und hebt den Arm (nur Darstellung). */
  interactAt(x: number, y: number): void;
  /** Funkeln der Karte mit Fundzustand (DEV-Testschnittstelle). */
  discoveryState(): { key: string; found: boolean; particles: boolean }[];
  /** Seitenkoordinaten (CSS-Pixel) eines Kachelpunkts (DEV-Testschnittstelle: Antippen in E2E-Tests). */
  pagePoint(x: number, y: number): { x: number; y: number };
  /** Seitenkoordinaten der Robenmitte der Spielfigur (DEV-Testschnittstelle: Pixelprobe der Robenfarbe). */
  robePoint(): { x: number; y: number } | null;
  /** Gezeichnete Bilder (gezählte Bildrate für Automatik und Messanzeige). */
  frameCount(): number;
  /** Übergang in die Arena: Fußpunkt der Spielfigur in Leinwandpixeln (für den Runenkreis), null ohne Leinwand. */
  battleFocus(): { x: number; y: number } | null;
  /** Übergang in die Arena: Kamera fährt auf die Figur zu (Faktor auf den aktuellen Zoom). */
  battleZoom(factor: number, ms: number): void;
  /** Zurück aus der Arena: Kamerazoom wie vorher, Kamera folgt der Figur. */
  battleRestore(): void;
  /** Lebende Partikel und Objekte der Szene (Messanzeige ?perf=1). */
  liveCounts(): { particles: number; objects: number };
  /** Abklingzeiten der Gegner (Date.now()-Zeitpunkte je Spawnname) vom Server übernehmen (Task 25). */
  setEnemyCooldowns(until: Record<string, number>): void;
  /** Gegner der Karte mit Figur, Animation und Abklingzeit (DEV-Testschnittstelle). */
  enemies(): WorldEnemyProbe[];
  /** Prozedural ersetzte Gegnerteile dieser Karte (DEV-Testschnittstelle). */
  enemyArtMissing(): string[];
}

/** Dunkelblau der Abblende (wie der Hintergrund der Außenkarten). */
const FADE_RGB = [6, 8, 20] as const;

/**
 * Figur: rig = Rig-Teile mit Animationszuständen (rig/animator.ts), rig.container trägt Tiefe und Alpha.
 * shadow = Kontaktschatten, cast = Schlagschatten weg von der nächsten Lichtquelle.
 */
interface Actor {
  rig: RigActor;
  shadow: Phaser.GameObjects.Image;
  cast: Phaser.GameObjects.Image;
  label?: DomLabel;
}

export class WorldScene extends Phaser.Scene implements SceneHandle {
  private cfg!: SceneInit;
  private map!: MapData;
  private px = 0;
  private py = 0;
  private dir: Dir = 's';
  private player!: Actor;
  /** NPCs: brain = aktueller Zustand (npcBrain.ts, nur Darstellung), spec = Heimat und Wanderbereich. */
  private npcActors = new Map<string, Actor & { def: NpcDef; brain: NpcState; spec: NpcSpec }>();
  private lastNpcReport = 0;
  private npcsDirty = false;
  private recorder!: MoveRecorder;
  private path: { x: number; y: number }[] = [];
  private pathNpc: string | null = null;
  private joy = { x: 0, y: 0 };
  private keys!: Record<'up' | 'down' | 'left' | 'right' | 'w' | 'a' | 's' | 'd', Phaser.Input.Keyboard.Key>;
  private frozen = false;
  private portalLock: string | null = null;
  private lastOutside = { x: 0, y: 0 };
  private nearNpc: string | null = null;
  /** Verdeckende Aufbauten; size = halbe Fußabdruck-Summe (1×1 → 1). */
  private occluders: { img: Phaser.GameObjects.Image; x: number; y: number; size: number }[] = [];
  private marker: { img: Phaser.GameObjects.Image; npc: string; kind: QuestMarkerKind } | null = null;
  private tapRing!: Phaser.GameObjects.Image;
  private offBus: (() => void)[] = [];
  /** Namens- und Sperrschilder (DOM über der Leinwand, domLabels.ts); je Szenenlauf neu. */
  private labels: DomLabelLayer | null = null;
  private lastFrameAt = 0;
  /** Geladene Weltgrafiken: Schlüssel → Eintrag, Block-/Bodenkachel → Eintrag. */
  private sprites = new Map<string, SpriteEntry>();
  private blockSprites = new Map<string, SpriteEntry>();
  private groundSprites = new Map<string, SpriteEntry>();
  /** Fußabdrücke mehrfeldriger Props mit ihrer Tiefe (für die Sortierung von Figuren davor). */
  private propBoxes: PropBox[] = [];
  private ambience: Ambience | null = null;
  /** Lichtquellen mit eigenem Fleck/Schein (Profil dynamicLights); die übrigen sind in den Boden gebacken. */
  private dynamicLightCount = 0;
  private staticLights: Light[] = [];
  /** Partikelbudget: Ausgangswerte je Emitter (Obergrenze, Takt); neu verteilt, sobald ein Emitter hinzukommt. */
  private emitterBase = new WeakMap<Phaser.GameObjects.Particles.ParticleEmitter, { max: number; frequency: number; emitting: boolean; muted: boolean }>();
  private budgetDirty = false;
  /**
   * Ausgeführte Spielschritte (= gezeichnete Bilder). Nicht game.loop.frame: das zählt mit Bildratenbegrenzung
   * (Energiesparen) jeden requestAnimationFrame-Aufruf, auch übersprungene. Wird nie zurückgesetzt.
   */
  private steps = 0;
  /** Wiederverwendeter Puffer für shadowFor (keine Zuweisung pro Bild). */
  private shadowOut: ShadowOut = { dx: 0, dy: 0, alpha: 0 };
  /** Zoom ohne Kamerafahrt (fitCamera); Zwischensequenzen zoomen relativ dazu. */
  private baseZoom = 1;
  /** Vom Spieler gewählte Stufe (ZOOM_LEVELS); wird in create nicht zurückgesetzt und überdauert so Kartenwechsel. */
  private zoomStep = 1;
  private nearPortalName: string | null = null;
  /** Funkeln je Entdeckung (Objekte zum Neuaufbau beim Fundwechsel). */
  private sparkles = new Map<string, { def: DiscoveryDef; found: boolean; objects: Phaser.GameObjects.GameObject[]; particles: boolean }>();
  private found = new Set<string>();
  /** Noch nicht entdeckte versteckte Durchgänge: kein Wegweiser, kein Knopf. */
  private hiddenPortals = new Set<string>();
  /** Wegweiser/Schein je Durchgang (versteckte entstehen erst nach dem Fund). */
  private portalDecor = new Map<string, Phaser.GameObjects.GameObject[]>();
  private nearDiscovery: { key: string; found: boolean } | null = null;
  /** Name des nächsten Gegner-Startpunkts (Übungspuppe) in Reichweite. */
  private nearEnemy: string | null = null;
  /** Gegnerfiguren der Karte (worldEnemies.ts, Task 25). */
  private worldEnemies: WorldEnemies | null = null;
  /** Zwei-Finger-Geste: Abstand beim Start (bzw. nach der letzten Stufe); null = keine Geste. */
  private pinch: { startDist: number } | null = null;
  private lastWheelAt = 0;
  /** Laufende Zwischensequenz: eigene Objekte, offene Wartezeiten, Zahl der Kamerafahrten. */
  private cut = { objects: [] as Phaser.GameObjects.GameObject[], waits: new Set<() => void>(), calls: [] as Phaser.Time.TimerEvent[], pans: 0 };

  constructor() {
    super('world');
  }

  /** Bewegung erlaubt (reduzierte Bewegung → Profil ohne Partikel). */
  private get motion(): boolean {
    return this.cfg.graphics.particles > 0;
  }

  /** Hintergrundanimation des Profils (und nicht reduzierte Bewegung). */
  private get animate(): boolean {
    return this.motion && this.cfg.graphics.backgroundAnimation;
  }

  /** Partikelmengen der Umgebung/Figuren: Profil Niedrig halbiert (danach kürzt das Partikelbudget). */
  private get quality(): Quality {
    return this.cfg.profile === 'low' ? 'low' : 'high';
  }

  create(data: SceneInit): void {
    // DEV-Testhaken (Playwright, nicht im Produktions-Build): ?sceneFail=create wirft im Aufbau (hang: createGame).
    if (import.meta.env.DEV && new URLSearchParams(window.location.search).get('sceneFail') === 'create') throw new Error('Testfehler: WorldScene.create');
    this.cfg = data;
    this.budgetDirty = false;
    // Jeder neue Emitter (auch später: Funkeln, Teleport, Zwischensequenz) löst eine Neuverteilung des Budgets aus.
    const onAdded = (obj: Phaser.GameObjects.GameObject) => { if (obj instanceof Phaser.GameObjects.Particles.ParticleEmitter) this.budgetDirty = true; };
    this.events.on(Phaser.Scenes.Events.ADDED_TO_SCENE, onAdded);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.events.off(Phaser.Scenes.Events.ADDED_TO_SCENE, onAdded));
    this.map = data.map;
    this.px = data.position.x;
    this.py = data.position.y;
    this.dir = (data.position.dir as Dir) ?? 's';
    this.lastOutside = { x: this.px, y: this.py };
    this.path = [];
    this.pathNpc = null;
    this.frozen = data.frozen ?? false;
    this.portalLock = null;
    this.nearNpc = null;
    this.nearPortalName = null;
    this.nearDiscovery = null;
    this.nearEnemy = null;
    this.pinch = null;
    bus.emit('nearNpc', null);
    bus.emit('nearPortal', null);
    bus.emit('nearDiscovery', null);
    bus.emit('nearEnemy', null);
    this.sparkles.clear();
    this.portalDecor.clear();
    this.found = new Set(data.found);
    this.hiddenPortals = this.computeHidden();
    this.occluders = [];
    this.npcActors.clear();
    this.labels?.destroy();
    this.labels = new DomLabelLayer(this.game.canvas.parentElement ?? document.body);
    this.lastFrameAt = 0;
    this.lastNpcReport = 0;
    this.npcsDirty = true;
    // Objekte der vorigen Szene sind abgebaut: Marker neu anlegen (setTarget unten).
    this.marker = null;
    this.recorder = new MoveRecorder(this.map, this.px, this.py);
    this.indexSprites();
    this.propBoxes = [];
    this.ensureTextures();

    const outdoor = this.map.ambient === 'outdoor';
    this.chooseLights();
    // Hintergrund als Löschfarbe des Renderers statt Kamera-Füllung: gleiche Farbe, aber keine zusätzliche
    // bildschirmfüllende Zeichenfläche je Bild (docs/PERFORMANCE.md).
    const bg = Phaser.Display.Color.HexStringToColor(outdoor ? '#0d1226' : '#0a0a16');
    this.game.config.backgroundColor.setTo(bg.red, bg.green, bg.blue, 255);
    this.buildMap();
    this.worldEnemies = new WorldEnemies(this, this.map, {
      motion: this.motion, quality: this.quality,
      depth: (x, y) => actorDepth(x, y, this.propBoxes),
      label: (text) => this.labels!.add('name', text, '#ffc7a8'),
    });
    this.worldEnemies.setCooldowns(data.enemyCooldowns ?? {}, Date.now());
    this.buildLights(outdoor);
    for (const npc of data.npcs) this.addNpc(npc);
    this.player = this.addActor(data.playerRig, null, false, data.playerSchool);
    this.player.rig.setDir(this.dir);
    this.cut = { objects: [], waits: new Set(), calls: [], pans: 0 };
    // Ankunft (Spielstart, Portal, Neuladen): Lichtsäule und Einblenden; blockiert nichts.
    // Mit Ankunftssequenz erscheint die Figur erst in deren Schritt „appear“ (kein doppeltes Erscheinen).
    if (data.arrival) this.player.rig.vanish();
    else if (!data.resume) this.player.rig.play('appear');
    this.buildPortals();
    for (const d of data.discoveries) this.buildSparkle(d);
    this.tapRing = this.add.image(0, 0, 'fx:tap').setScale(0.5).setAlpha(0).setDepth(-5000);
    this.setTarget(data.targetNpc, data.targetMarker ?? '!');
    this.buildMotes(outdoor);
    this.ambience = createAmbience(this, this.map, {
      quality: this.quality, motion: this.motion, backgroundAnimation: data.graphics.backgroundAnimation, creatures: data.graphics.creatures,
    });
    this.setupCamera();
    if (data.arrival) this.cameras.main.fadeOut(1, ...FADE_RGB);
    this.setupInput();

    this.offBus.push(
      bus.on('joystick', (v) => { this.joy = v; if (v.x || v.y) this.cancelPath(); }),
      bus.on('walkTo', (t) => { this.walkTo(t.x, t.y, t.npc); }),
      // Herausfordern: anhalten und dem Gegner zuwenden, bis der Server antwortet (Übergang bzw. Meldung).
      bus.on('challenge', (e) => { this.setFrozen(true); this.interactAt(e.x, e.y); }),
    );
    this.game.events.on(Phaser.Core.Events.POST_RENDER, this.syncLabels, this);
    // Schläft die Welt unter der Arena, verschwinden auch ihre Namensschilder (DOM über der Leinwand).
    const hideLabels = () => this.labels?.setVisible(false), showLabels = () => this.labels?.setVisible(true);
    this.events.on(Phaser.Scenes.Events.SLEEP, hideLabels);
    this.events.on(Phaser.Scenes.Events.WAKE, showLabels);
    const dropLabels = () => {
      this.events.off(Phaser.Scenes.Events.SLEEP, hideLabels);
      this.events.off(Phaser.Scenes.Events.WAKE, showLabels);
      this.game.events.off(Phaser.Core.Events.POST_RENDER, this.syncLabels, this);
      this.labels?.destroy();
      this.labels = null;
    };
    this.events.once(Phaser.Scenes.Events.DESTROY, dropLabels);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      dropLabels();
      this.offBus.forEach((off) => off());
      this.offBus = [];
      // Offene Wartezeiten einer Zwischensequenz erfüllen (die Sequenz hängt nie an einer abgebauten Szene).
      for (const done of [...this.cut.waits]) done();
      this.ambience?.destroy();
      this.ambience = null;
      this.worldEnemies?.destroy();
      this.worldEnemies = null;
      this.scale.off(Phaser.Scale.Events.RESIZE, this.fitCamera, this);
    });
    this.placeActor(this.player, this.px, this.py);
    this.applyParticleBudget();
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
    add('fx:sparkle', sparkleCanvas);
    add('fx:column', columnCanvas);
    add('fx:marker!', () => markerCanvas('!'));
    add('fx:marker?', () => markerCanvas('?'));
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
    this.buildGround();
    for (let y = 0; y < this.map.height; y++) {
      for (let x = 0; x < this.map.width; x++) {
        const s = toScreen(x + 0.5, y + 0.5);
        const b = this.map.blocks[y]![x]!;
        if (!b || covered.has(`${x},${y}`)) continue;
        // Übungspuppen sind seit Task 25 gemalte Figuren (worldEnemies.ts) statt eines Blocks.
        if (b === 'dummy') continue;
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
        // Bannkreis des Gegnerplatzes liegt flach am Boden, unter Figuren und Schatten.
        if (b === 'enemy_post') img.setDepth(-9000);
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

  /** Bodenkachel (x, y): Textur und Bild (Sprite-Raster oder prozeduraler Rückfall); null = kein Boden. */
  private groundTile(x: number, y: number): { key: string; frame: number | undefined } | null {
    const g = this.map.ground[y]![x]!;
    if (!g) return null;
    const gs = this.groundSprites.get(g);
    // Benachbarte Kacheln lesen benachbarte Texturbereiche → Muster laufen nahtlos weiter.
    if (gs) return { key: spriteTextureKey(gs.key), frame: (x % GROUND_GRID) + GROUND_GRID * (y % GROUND_GRID) };
    return { key: `g:${g}:${(x * 7 + y * 13) % 4}`, frame: undefined };
  }

  /**
   * Boden einmal in eine statische Textur backen (Auflösung GROUND_BAKE_RES = Quellauflösung der Kacheln, also ohne
   * Schärfeverlust) und als ein Bild zeichnen. Grund (docs/PERFORMANCE.md): die rechteckigen Bildflächen der
   * Rautenkacheln überlappen sich – jedes Bodenpixel wurde etwa doppelt gezeichnet. Kachelmitten liegen auf ganzen
   * Pixeln, die Kopien sind daher texelgenau. Passt die Textur nicht in die Grafikkarte, bleibt es bei Einzelkacheln.
   */
  private buildGround(): void {
    const key = `ground:${this.map.key}`;
    if (this.textures.exists(key)) this.textures.remove(key);
    const left = toScreen(0, this.map.height).x - GROUND_PAD.x, right = toScreen(this.map.width, 0).x + GROUND_PAD.x;
    const top = -GROUND_PAD.y, bottom = toScreen(this.map.width, this.map.height).y + GROUND_PAD.y;
    const res = this.cfg.graphics.resolutionScale < 1 ? GROUND_BAKE_RES_LOW : GROUND_BAKE_RES;
    const w = (right - left) * res, h = (bottom - top) * res;
    const gl = (this.game.renderer as { gl?: WebGLRenderingContext }).gl;
    const maxSize = gl ? (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) : 4096;
    const tex = w <= maxSize && h <= maxSize ? this.textures.addDynamicTexture(key, w, h) : null;
    const stampAll = (target: Phaser.Textures.DynamicTexture | null) => {
      for (let y = 0; y < this.map.height; y++) {
        for (let x = 0; x < this.map.width; x++) {
          const t = this.groundTile(x, y);
          if (!t) continue;
          const s = toScreen(x + 0.5, y + 0.5);
          if (target) target.stamp(t.key, t.frame, (s.x - left) * res, (s.y - top) * res, { scale: 0.5 * res });
          else this.add.image(s.x, s.y, t.key, t.frame).setScale(0.5).setDepth(-10000);
        }
      }
      // Statische Lichtflecke (Profil: nicht dynamische Lichter) additiv in den Boden – gleiche Lage, Farbe und
      // Größe wie der dynamische Fleck, aber ohne Flackern und ohne eigene Zeichenfläche.
      if (target) {
        for (const l of this.staticLights) {
          const p = toScreen(l.x, l.y);
          target.stamp('fx:light', undefined, (p.x - left) * res, (p.y - top) * res, {
            scale: lightScale(l) * res, tint: Phaser.Display.Color.HexStringToColor(l.color).color, alpha: STATIC_POOL_ALPHA, blendMode: Phaser.BlendModes.ADD,
          });
        }
      }
      target?.render();
    };
    stampAll(tex);
    if (!tex) {
      // Kein gebackener Boden möglich: statische Lichter als einfache Flecke ohne Schein.
      for (const l of this.staticLights) this.addLightPool(l);
      return;
    }
    this.add.image(left, top, key).setOrigin(0).setScale(1 / res).setDepth(-10000);
    // Nach einem Verlust des WebGL-Kontexts kann der gebackene Inhalt fehlen: neu stempeln. Beim Szenenende freigeben.
    const rebake = () => { if (this.textures.exists(key)) { tex.clear(); stampAll(tex); } };
    this.game.renderer.on(Phaser.Renderer.Events.RESTORE_WEBGL, rebake);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.game.renderer.off(Phaser.Renderer.Events.RESTORE_WEBGL, rebake);
      if (this.textures.exists(key)) this.textures.remove(key);
    });
  }

  /** Zeichnet ein Sprite, verankert an der vorderen (unteren) Ecke des Fußabdrucks; Tiefe = Mitte des Fußabdrucks (depth.ts). */
  private placeSprite(e: SpriteEntry, x: number, y: number, w: number, h: number): Phaser.GameObjects.Image {
    const front = toScreen(x + w, y + h);
    const depth = spriteDepth(x, y, w, h);
    const key = spriteTextureKey(e.key);
    let img: Phaser.GameObjects.Image;
    if ((e.frames ?? 1) > 1 && e.fps && this.animate) {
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
    // Dynamische Lichtquelle zweifach: ein Lichtfleck direkt über dem Boden (unter Figuren und deren Schlagschatten,
    // damit Schatten das Licht sichtbar abdecken) und ein schwächerer Schein über allem für die Stimmung.
    // Die übrigen (Profil dynamicLights) liegen als statischer Fleck im gebackenen Boden (buildGround).
    const staticSet = new Set(this.staticLights);
    for (const l of this.map.lights) {
      if (staticSet.has(l)) continue;
      const s = toScreen(l.x, l.y);
      const color = Phaser.Display.Color.HexStringToColor(l.color).color;
      const pool = this.addLightPool(l);
      const img = this.add.image(s.x, s.y, 'fx:light').setTint(color).setBlendMode(Phaser.BlendModes.ADD)
        .setScale(lightScale(l)).setAlpha(0.3).setDepth(9000);
      if (this.animate) {
        const duration = 900 + Math.random() * 900;
        this.tweens.add({ targets: img, alpha: { from: 0.25, to: 0.36 }, duration, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        this.tweens.add({ targets: pool, alpha: { from: 0.42, to: 0.56 }, duration, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      }
    }
  }

  /**
   * Lichtbudget des Profils: die größten Lichtquellen (Radius, bei Gleichstand Kartenreihenfolge) bleiben dynamisch,
   * die übrigen werden statisch in den Boden gebacken.
   */
  private chooseLights(): void {
    const budget = this.cfg.graphics.dynamicLights;
    const ranked = this.map.lights.map((l, i) => ({ l, i })).sort((a, b) => b.l.radius - a.l.radius || a.i - b.i);
    const dynamic = new Set(ranked.slice(0, Math.max(0, Math.min(ranked.length, budget))).map((e) => e.l));
    this.dynamicLightCount = dynamic.size;
    this.staticLights = this.map.lights.filter((l) => !dynamic.has(l));
  }

  private addLightPool(l: Light): Phaser.GameObjects.Image {
    const s = toScreen(l.x, l.y);
    return this.add.image(s.x, s.y, 'fx:light').setTint(Phaser.Display.Color.HexStringToColor(l.color).color).setBlendMode(Phaser.BlendModes.ADD)
      .setScale(lightScale(l)).setAlpha(LIGHT_POOL_ALPHA).setDepth(-9500);
  }

  /**
   * Partikelbudget des Profils über alle Emitter der Szene verteilen (distributeParticles): Obergrenze anteilig
   * gekürzt, Takt im selben Verhältnis verlängert; ein Emitter mit 0 Anteil stößt nichts aus. Emitter ohne
   * Obergrenze (kurze Teleport-Stöße) zählen nicht.
   */
  private applyParticleBudget(): void {
    this.budgetDirty = false;
    const emitters: { e: Phaser.GameObjects.Particles.ParticleEmitter; base: { max: number; frequency: number; emitting: boolean; muted: boolean } }[] = [];
    for (const o of this.children.list) {
      if (!(o instanceof Phaser.GameObjects.Particles.ParticleEmitter)) continue;
      let base = this.emitterBase.get(o);
      if (!base) { base = { max: o.maxAliveParticles, frequency: o.frequency, emitting: o.emitting, muted: false }; this.emitterBase.set(o, base); }
      if (base.max > 0) emitters.push({ e: o, base });
    }
    const caps = distributeParticles(emitters.map((x) => x.base.max), this.cfg.graphics.particles);
    emitters.forEach(({ e, base }, i) => {
      const cap = caps[i]!;
      if (cap <= 0) {
        // maxAliveParticles 0 hieße „unbegrenzt“: stattdessen nichts ausstoßen.
        e.maxAliveParticles = 1;
        e.stop();
        e.setVisible(false);
        base.muted = true;
        return;
      }
      if (base.muted) {
        // Wieder Anteil (z. B. weniger Emitter nach einem Fundwechsel): Ausgangszustand herstellen.
        base.muted = false;
        e.setVisible(true);
        if (base.emitting) e.start();
      }
      e.maxAliveParticles = cap;
      if (base.frequency > 0) e.frequency = base.frequency * (base.max / cap);
    });
  }

  private buildMotes(outdoor: boolean): void {
    if (!this.motion) return;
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
      frequency: Math.max(60, 6000 / this.cfg.graphics.particles),
      maxAliveParticles: this.cfg.graphics.particles,
    }).setDepth(9500);
  }

  private makeLabel(text: string, color: string): DomLabel {
    return this.labels!.add('name', text, color);
  }

  /** Schild an einem versperrten Bereich: Name und „versperrt“ auf dunkler Tafel. */
  private makeSign(name: string, x: number, y: number): DomLabel {
    return this.labels!.add('sign', [name, 'versperrt']).setPosition(x, y);
  }

  /** Nach jedem Rendern (Kamera-Ausschnitt steht fest): Schilder auf die Leinwand legen, Kamera-Blende übernehmen. */
  private syncLabels(): void {
    const cam = this.cameras?.main;
    if (!this.labels || !cam) return;
    const canvas = this.game.canvas;
    const cssPerCanvasPx = canvas.clientWidth > 0 ? canvas.clientWidth / this.scale.width : 1 / this.cfg.pixelRatio;
    const f = cam.fadeEffect;
    // Deckkraft der Blende wie Fade.update: läuft → Fortschritt (aus) bzw. 1 − Fortschritt (ein); fertig → 1 (aus) bzw. 0.
    const fade = f.isRunning ? (f.direction ? f.progress : 1 - f.progress) : f.isComplete && f.direction ? 1 : 0;
    this.labels.sync({ x: cam.worldView.x, y: cam.worldView.y, zoom: cam.zoom, cssPerCanvasPx }, fade);
  }

  private addActor(owner: string, name: string | null, isNpc: boolean, school: SchoolKey): Actor {
    const cast = this.add.image(0, 0, 'fx:cast').setOrigin(CAST_SHADOW.footX / CAST_SHADOW.w, 0.5);
    const shadow = this.add.image(0, 0, 'fx:shadow').setScale(0.7).setAlpha(0.8);
    // Reduzierte Bewegung (Profil ohne Partikel): keine Funken, keine Lichtsäule, kein Atmen – Zustände laufen weiter.
    // NPCs atmen nur; Funken im magischen Leerlauf hat die Spielfigur (Profil Niedrig halbiert sie).
    const rig = new RigActor(this, owner, { school, motion: this.motion, sparks: !isNpc, quality: this.quality });
    // Profil Niedrig: nur der Kontaktschatten (Blob), kein Schlagschatten.
    if (this.cfg.graphics.shadows === 'blob') cast.setVisible(false);
    const actor: Actor = { rig, shadow, cast };
    if (name) actor.label = this.makeLabel(name, isNpc ? '#f2cf7a' : '#f4ecdd');
    return actor;
  }

  /**
   * Durchgänge: Lichtschein am Boden und ein Wegweiser mit dem Ziel. Versperrte Bereiche (barrier) bekommen
   * kühles Runenlicht und ein Schild „versperrt“ über der Barriere; den Grund nennt der Server beim Betreten.
   */
  private buildPortals(): void {
    for (const p of this.map.portals) if (!this.hiddenPortals.has(p.name)) this.buildPortal(p);
    const ring = this.map.lights.find((l) => l.name === 'portal');
    if (ring) {
      const s = toScreen(ring.x + 0.5, ring.y + 0.5);
      // Steht der Ring auf einem Prop (Podest), muss er vor dessen Sprite liegen.
      const base = this.drawnProps().find(({ prop: p }) => ring.x >= p.x && ring.x < p.x + p.w && ring.y >= p.y && ring.y < p.y + p.h);
      const d = base ? spriteDepth(base.prop.x, base.prop.y, base.prop.w, base.prop.h) : ring.x + ring.y;
      const back = this.add.image(s.x, s.y - 40, 'fx:portal').setScale(0.5).setDepth(d + 0.5).setBlendMode(Phaser.BlendModes.ADD);
      const front = this.add.image(s.x, s.y - 40, 'fx:portal').setScale(0.42, 0.5).setDepth(d + 0.6).setAlpha(0.6).setBlendMode(Phaser.BlendModes.ADD);
      if (this.motion) {
        this.tweens.add({ targets: front, scaleX: { from: 0.18, to: 0.5 }, duration: 2600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        this.tweens.add({ targets: back, alpha: { from: 0.7, to: 1 }, duration: 1300, yoyo: true, repeat: -1 });
      }
    }
  }

  private buildPortal(p: MapData['portals'][number]): void {
    const c = toScreen(p.x + p.w / 2, p.y + p.h / 2);
    const glow = this.add.image(c.x, c.y, 'fx:light').setTint(p.barrier ? 0x9fd4ff : 0xf2cf7a).setBlendMode(Phaser.BlendModes.ADD)
      .setScale(Math.max(p.w, p.h) * 0.42).setAlpha(p.barrier ? 0.35 : 0.5).setDepth(9000);
    if (this.animate) this.tweens.add({ targets: glow, alpha: p.barrier ? { from: 0.25, to: 0.45 } : { from: 0.35, to: 0.6 }, duration: 1400, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    // Schild der Barriere bzw. Portalname (DOM-Ebene über der Leinwand, siehe domLabels.ts).
    if (p.barrier) this.makeSign(p.label, c.x, c.y - 18);
    else this.makeLabel(`› ${p.label}`, '#f3d891').setPosition(c.x, c.y - 18);
    this.portalDecor.set(p.name, [glow]);
  }

  /** Versteckte Durchgänge (requiresFlag discovered:<key>), deren Entdeckung noch fehlt. */
  private computeHidden(): Set<string> {
    const out = new Set<string>();
    for (const p of this.map.portals) {
      if (p.requiresFlag?.startsWith('discovered:') && !this.found.has(p.requiresFlag.slice('discovered:'.length))) out.add(p.name);
    }
    return out;
  }

  /**
   * Funkeln am Ort einer Entdeckung: Schein und Stern (statisch bei reduzierter Bewegung), dazu ein kleiner Emitter mit
   * wenigen Partikeln (gefunden: weniger und gedämpft; Qualität „low“: halbiert; reduzierte Bewegung: keiner).
   * Steht der Ort auf einem Aufbau (Pult, Statue, Kristall), schwebt das Funkeln darüber.
   */
  private buildSparkle(def: DiscoveryDef): void {
    const found = this.found.has(def.key);
    const s = toScreen(def.x, def.y);
    const x = s.x, y = s.y - (isWalkable(this.map, def.x, def.y) ? 14 : 40);
    const color = found ? SPARKLE_FOUND : SPARKLE_NEW;
    const motion = this.motion;
    const glow = this.add.image(x, y, 'fx:light').setTint(color).setBlendMode(Phaser.BlendModes.ADD)
      .setScale(found ? 0.3 : 0.5).setAlpha(found ? 0.22 : 0.55).setDepth(9000);
    const star = this.add.image(x, y, 'fx:sparkle').setTint(color).setBlendMode(Phaser.BlendModes.ADD)
      .setScale(found ? 0.32 : 0.6).setAlpha(found ? 0.4 : 0.95).setDepth(9001);
    const objects: Phaser.GameObjects.GameObject[] = [glow, star];
    let particles = false;
    if (motion) {
      this.tweens.add({ targets: star, scale: found ? { from: 0.28, to: 0.34 } : { from: 0.46, to: 0.66 }, angle: { from: -8, to: 8 }, duration: found ? 2400 : 1100, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      this.tweens.add({ targets: glow, alpha: found ? { from: 0.16, to: 0.26 } : { from: 0.4, to: 0.65 }, duration: found ? 2400 : 1100, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      const max = Math.max(1, Math.round((found ? 2 : 6) * (this.quality === 'low' ? 0.5 : 1)));
      const emitter = this.add.particles(x, y, 'fx:mote', {
        x: { min: -12, max: 12 }, y: { min: -6, max: 6 },
        lifespan: 1400, speedY: { min: -26, max: -10 }, speedX: { min: -6, max: 6 },
        scale: { start: found ? 0.5 : 0.8, end: 0.1 }, alpha: { start: found ? 0.5 : 1, end: 0 },
        tint: color, blendMode: Phaser.BlendModes.ADD,
        frequency: found ? 1000 : 280, maxAliveParticles: max,
      }).setDepth(9001);
      objects.push(emitter);
      particles = true;
    }
    this.sparkles.set(def.key, { def, found, objects, particles });
  }

  setFound(keys: readonly string[]): void {
    if (!this.map) return;
    const next = new Set(keys);
    const changed = [...this.sparkles.values()].filter((s) => s.found !== next.has(s.def.key));
    this.found = next;
    for (const s of changed) {
      for (const o of s.objects) { this.tweens.killTweensOf(o); o.destroy(); }
      this.buildSparkle(s.def);
    }
    const hidden = this.computeHidden();
    for (const name of this.hiddenPortals) {
      const p = this.map.portals.find((q) => q.name === name);
      if (p && !hidden.has(name)) this.buildPortal(p);
    }
    this.hiddenPortals = hidden;
    // Knopf sofort neu bewerten und in jedem Fall melden (Fundzustand, freigelegter Durchgang). Ein bloßes Zurücksetzen
    // auf null würde ein „nichts in Reichweite“ im nächsten Bild als „kein Wechsel“ verschlucken.
    this.updateNearDiscovery(true);
    this.updateNearPortal(true);
  }

  discoveryState(): { key: string; found: boolean; particles: boolean }[] {
    return [...this.sparkles.values()].map((s) => ({ key: s.def.key, found: s.found, particles: s.particles }));
  }

  private addNpc(def: NpcDef): void {
    const actor = this.addActor(`npc-${def.key}`, def.name, true, def.school);
    actor.rig.setDir((def.dir as Dir) ?? 's');
    // Trefferfläche in Container-Koordinaten (Fußpunkt = 0,0): Figurenrahmen ohne Ränder.
    const hit = new Phaser.Geom.Rectangle(-34 * RIG_SCALE * 1.4, -(FOOT_Y - 24) * RIG_SCALE, 68 * RIG_SCALE * 1.4, (FOOT_Y - 20) * RIG_SCALE);
    actor.rig.container.setInteractive({ hitArea: hit, hitAreaCallback: Phaser.Geom.Rectangle.Contains, useHandCursor: true });
    actor.rig.container.on('pointerdown', () => { this.walkToNpc(def.key); });
    this.placeActor(actor, def.x, def.y);
    const home = { x: def.x, y: def.y, dir: (def.dir as Dir) ?? 's' };
    // Reduzierte Bewegung: Wandern bleibt (Spielzustand), aber ruhiger – längere Pausen.
    const spec: NpcSpec = { home, wander: def.wander, calm: !this.motion };
    this.npcActors.set(def.key, { ...actor, def, spec, brain: initialNpcState(home, performance.now()) });
  }

  private placeActor(a: Actor, x: number, y: number): void {
    const s = toScreen(x, y);
    const depth = actorDepth(x, y, this.propBoxes);
    // Schatten folgen der Sichtbarkeit der Figur (Erscheinen/Teleport).
    const presence = a.rig.presence;
    a.shadow.setPosition(s.x, s.y).setDepth(depth - 0.01).setAlpha(0.8 * presence);
    // Schlagschatten: Spitze in Kacheln → Bildschirm (toScreen ohne Zuweisung), Breite fest, Länge aus dem Abstand.
    const sh = shadowFor(x, y, this.map.lights, this.shadowOut);
    const ex = (sh.dx - sh.dy) * 32, ey = (sh.dx + sh.dy) * 16;
    a.cast.setPosition(s.x, s.y).setDepth(depth - 0.02).setRotation(Math.atan2(ey, ex))
      .setScale((18 + Math.hypot(ex, ey) * 1.8) / (CAST_SHADOW.w - CAST_SHADOW.footX), 0.62).setAlpha(Math.min(1, sh.alpha * 2.4) * presence);
    a.rig.container.setPosition(s.x, s.y).setDepth(depth);
    a.label?.setPosition(s.x, s.y - 74);
  }

  private setupCamera(): void {
    const b = this.mapBounds();
    const cam = this.cameras.main;
    cam.setBounds(b.x, b.y, b.w, b.h);
    cam.setRoundPixels(true);
    this.fitCamera();
    cam.startFollow(this.player.rig.container, true, 0.14, 0.14, 0, 30);
    cam.centerOn(this.player.rig.container.x, this.player.rig.container.y - 30);
    this.scale.on(Phaser.Scale.Events.RESIZE, this.fitCamera, this);
  }

  private fitCamera(): void {
    const dpr = this.cfg.pixelRatio;
    const cssH = this.scale.height / dpr, cssW = this.scale.width / dpr;
    const zoom = Phaser.Math.Clamp(Math.min(cssH / 430, cssW / 700), 1, 2) * dpr;
    this.baseZoom = zoom;
    this.cameras.main.setZoom(this.viewZoom());
  }

  /** Kamerazoom ohne Kamerafahrt: Grundzoom (Bildschirmgröße) × gewählte Stufe. */
  private viewZoom(): number {
    return this.baseZoom * this.zoomStep;
  }

  setZoom(level: number): void {
    const next = Phaser.Math.Clamp(level, MIN_ZOOM, MAX_ZOOM);
    const snapped = ZOOM_LEVELS.reduce((a, b) => (Math.abs(b - next) < Math.abs(a - next) ? b : a), ZOOM_LEVELS[1] as number);
    if (snapped === this.zoomStep) return;
    this.zoomStep = snapped;
    this.cameras.main.zoomEffect.reset();
    this.fitCamera();
    bus.emit('zoomChanged', snapped);
  }

  zoomLevel(): number {
    return this.zoomStep;
  }

  private setupInput(): void {
    const kb = this.input.keyboard!;
    const K = Phaser.Input.Keyboard.KeyCodes;
    this.keys = {
      up: kb.addKey(K.UP, false), down: kb.addKey(K.DOWN, false), left: kb.addKey(K.LEFT, false), right: kb.addKey(K.RIGHT, false),
      w: kb.addKey(K.W, false), a: kb.addKey(K.A, false), s: kb.addKey(K.S, false), d: kb.addKey(K.D, false),
    };
    // Zwei-Finger-Zoom braucht einen zweiten Touch-Zeiger (Phaser legt standardmäßig nur einen an).
    if (this.input.manager.pointersTotal < 3) this.input.addPointer(3 - this.input.manager.pointersTotal);
    this.input.on('pointermove', () => { this.updatePinch(); });
    this.input.on('pointerup', () => { if (this.downPointers().length < 2) this.pinch = null; });
    this.input.on('wheel', (_p: Phaser.Input.Pointer, _over: unknown, _dx: number, dy: number) => {
      const now = performance.now();
      if (this.frozen || dy === 0 || now - this.lastWheelAt < 180) return;
      this.lastWheelAt = now;
      this.setZoom(stepZoom(this.zoomStep, dy < 0 ? 1 : -1));
    });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) => {
      // Zweiter Finger auf der Spielfläche: Geste beginnt, der Laufbefehl des ersten Fingers entfällt.
      const down = this.downPointers();
      if (down.length >= 2) {
        this.cancelPath();
        this.tweens.killTweensOf(this.tapRing);
        this.tapRing.setAlpha(0);
        this.pinch = { startDist: Phaser.Math.Distance.Between(down[0]!.x, down[0]!.y, down[1]!.x, down[1]!.y) };
        return;
      }
      if (over.length > 0 || this.frozen) return;
      const w = toWorld(p.worldX, p.worldY);
      let target: { x: number; y: number } | null = { x: w.x, y: w.y };
      if (!isWalkable(this.map, w.x, w.y)) target = nearestWalkable(this.map, w.x, w.y, 1.5, { x: this.px, y: this.py });
      if (target) this.walkTo(target.x, target.y);
    });
  }

  private downPointers(): Phaser.Input.Pointer[] {
    return this.input.manager.pointers.filter((q) => q.isDown && q.wasTouch);
  }

  private updatePinch(): void {
    if (!this.pinch) return;
    const down = this.downPointers();
    if (down.length < 2) { this.pinch = null; return; }
    const dist = Phaser.Math.Distance.Between(down[0]!.x, down[0]!.y, down[1]!.x, down[1]!.y);
    const dir = pinchStep(this.pinch.startDist, dist);
    if (dir === 0) return;
    // Stufe gewechselt: neuer Bezugsabstand, damit eine lange Geste mehrere Stufen gehen kann.
    this.pinch.startDist = dist;
    if (!this.frozen) this.setZoom(stepZoom(this.zoomStep, dir));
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
    if (Math.hypot(a.brain.x - this.px, a.brain.y - this.py) <= NPC_TALK_RANGE) {
      bus.emit('arrivedAtNpc', key);
      return;
    }
    // Ziel = aktuelle Position; kommt die Figur näher als FACE_RANGE, bleibt der NPC stehen.
    const spot = nearestWalkable(this.map, a.brain.x, a.brain.y, 1.6, { x: this.px, y: this.py });
    if (spot) this.walkTo(spot.x, spot.y, key);
  }

  approachNpc(key: string): boolean {
    const a = this.npcActors.get(key);
    if (!a || this.frozen) return false;
    const spot = nearestWalkable(this.map, a.brain.x, a.brain.y, 1.6, { x: this.px, y: this.py });
    return spot ? this.walkTo(spot.x, spot.y) : false;
  }

  npcState(key: string): NpcState | null {
    return this.npcActors.get(key)?.brain ?? null;
  }

  markerInfo(): { npc: string; kind: QuestMarkerKind } | null {
    return this.marker ? { npc: this.marker.npc, kind: this.marker.kind } : null;
  }

  enterPortal(name: string): boolean {
    const p = this.map.portals.find((q) => q.name === name);
    if (!p || this.frozen) return false;
    // Nächster Punkt im Inneren der Portalfläche; das Betreten selbst löst checkPortal aus (wie beim Hineinlaufen).
    const x = Phaser.Math.Clamp(this.px, p.x + Math.min(0.5, p.w / 2), p.x + p.w - Math.min(0.5, p.w / 2));
    const y = Phaser.Math.Clamp(this.py, p.y + Math.min(0.5, p.h / 2), p.y + p.h - Math.min(0.5, p.h / 2));
    return this.walkTo(x, y);
  }

  private cancelPath(): void {
    this.path = [];
    this.pathNpc = null;
  }

  override update(time: number): void {
    // Echte vergangene Zeit statt Phasers geglättetem delta (das bei ungleichmäßigen Bildern zu klein ausfällt).
    // Bewegung in kleinen Teilschritten: gleiche Geschwindigkeit auch bei niedriger Bildrate,
    // ohne dass ein großer Schritt eine Wand überspringt.
    this.steps++;
    const now = performance.now();
    const deltaMs = this.lastFrameAt === 0 ? 16 : now - this.lastFrameAt;
    this.lastFrameAt = now;
    if (this.budgetDirty) this.applyParticleBudget();
    this.ambience?.update(deltaMs);
    const total = Math.min(deltaMs, 250) / 1000;
    const slices = Math.max(1, Math.ceil(total / 0.034));
    const dt = total / slices;
    let moved = false;
    const fromX = this.px, fromY = this.py;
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
    if (moved) bus.emit('playerMoved', { x: this.px, y: this.py, dir: this.dir });
    // Laufzyklus folgt der tatsächlich gelaufenen Strecke (Joystick halb ausgelenkt → halber Takt).
    this.placeActor(this.player, this.px, this.py);
    this.player.rig.update(deltaMs, moved ? Math.hypot(this.px - fromX, this.py - fromY) : 0);
    this.updateNpcs(now, deltaMs);
    this.worldEnemies?.update(deltaMs, Date.now());
    this.updateNearNpc();
    this.updateNearPortal();
    this.updateNearDiscovery();
    this.updateNearEnemy();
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

  /** Gezeichnete Bilder (für gezählte Bildraten: Automatik, Messanzeige ?perf=1). */
  frameCount(): number {
    return this.steps;
  }

  /** Lebende Partikel aller Emitter und Objektzahl der Szene (Messanzeige ?perf=1; billig genug für 2×/s). */
  setEnemyCooldowns(until: Record<string, number>): void {
    this.worldEnemies?.setCooldowns(until, Date.now());
  }

  enemies(): WorldEnemyProbe[] {
    return this.worldEnemies?.probe(Date.now()) ?? [];
  }

  enemyArtMissing(): string[] {
    return this.worldEnemies?.missing() ?? [];
  }

  liveCounts(): { particles: number; objects: number } {
    let particles = 0;
    for (const o of this.children.list) if (o instanceof Phaser.GameObjects.Particles.ParticleEmitter) particles += o.getAliveParticleCount();
    return { particles, objects: this.children.list.length };
  }

  /** Zähler für Leistungsmessungen (DEV-Testschnittstelle, perfProbe.ts). */
  perfStats(): PerfStats {
    return perfStats(this, {
      steps: this.steps, renderDpr: this.cfg.pixelRatio, profile: this.cfg.profile, particleBudget: this.cfg.graphics.particles, dynamicLights: this.dynamicLightCount,
    });
  }

  /** Schaltet einen Darstellungsfaktor für eine Ursachenmessung ab/an (DEV-Testschnittstelle). */
  perfFactor(factor: PerfFactor, off: boolean): number {
    // Schilder liegen als DOM-Ebene über der Leinwand: Faktor „labels“ bzw. „all“ blendet sie mit aus.
    if (factor === 'labels' || factor === 'all') this.labels?.setVisible(!off);
    return setPerfFactor(this, factor, off);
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
      if (a) this.dir = dirFromDelta(a.brain.x - this.px, a.brain.y - this.py, this.dir);
      this.face(this.dir);
      bus.emit('arrivedAtNpc', npc);
    }
    return moved;
  }

  private face(dir: Dir): void {
    this.player.rig.setDir(dir);
  }

  /**
   * NPCs: Verhalten (npcBrain) und Darstellung pro Bild, ohne Server und ohne Sync. Nur bewegte Figuren werden neu
   * platziert; ihre Positionen gehen gedrosselt (NPC_REPORT_MS) über den Bus an die Minimap.
   */
  private updateNpcs(now: number, deltaMs: number): void {
    // Vor dem Erscheinen (Ankunftssequenz) ist die Figur nicht da: niemand dreht sich zu einem leeren Fleck.
    const player = this.player.rig.hidden ? null : { x: this.px, y: this.py };
    for (const a of this.npcActors.values()) {
      const prev = a.brain;
      const next = npcStep(prev, { now, player, map: this.map, rng: Math.random, npc: a.spec });
      a.brain = next;
      const moved = Math.hypot(next.x - prev.x, next.y - prev.y);
      if (next.dir !== prev.dir) a.rig.setDir(next.dir);
      if (moved > 0) { this.placeActor(a, next.x, next.y); this.npcsDirty = true; }
      a.rig.update(deltaMs, moved);
    }
    if (this.marker) {
      const a = this.npcActors.get(this.marker.npc);
      if (a) {
        const s = toScreen(a.brain.x, a.brain.y);
        // Sanftes Schweben (reduzierte Bewegung: ruhig).
        const bob = this.motion ? Math.sin(now / 450) * 3 : 0;
        this.marker.img.setPosition(s.x, s.y - 95 + bob);
      }
    }
    if (this.npcsDirty && now - this.lastNpcReport >= NPC_REPORT_MS) {
      this.lastNpcReport = now;
      this.npcsDirty = false;
      bus.emit('npcsMoved', [...this.npcActors.values()].map((a) => ({ key: a.def.key, x: a.brain.x, y: a.brain.y })));
    }
  }

  private updateNearNpc(): void {
    let best: string | null = null, bestD = NPC_TALK_RANGE;
    for (const [key, a] of this.npcActors) {
      const d = Math.hypot(a.brain.x - this.px, a.brain.y - this.py);
      if (d <= bestD) { best = key; bestD = d; }
    }
    if (best !== this.nearNpc) {
      this.nearNpc = best;
      const a = best ? this.npcActors.get(best) : null;
      bus.emit('nearNpc', a ? { key: a.def.key, name: a.def.name } : null);
    }
  }

  /** force = auch ohne Wechsel melden (nach setFound). */
  private updateNearPortal(force = false): void {
    const p = nearestPortal(this.map, this.px, this.py, PORTAL_RANGE, this.hiddenPortals);
    const name = p?.name ?? null;
    if (!force && name === this.nearPortalName) return;
    this.nearPortalName = name;
    bus.emit('nearPortal', p ? { name: p.name, label: p.label, barrier: p.barrier, x: p.x + p.w / 2, y: p.y + p.h / 2 } : null);
  }

  /** Nächste Entdeckung in Reichweite (höchstens eine Handvoll je Karte); gemeldet wird nur ein Wechsel (oder force). */
  private updateNearDiscovery(force = false): void {
    let best: { def: DiscoveryDef; found: boolean } | null = null, bestD = Infinity;
    for (const s of this.sparkles.values()) {
      if (!discoveryInReach(s.def, this.px, this.py)) continue;
      const d = Math.hypot(s.def.x - this.px, s.def.y - this.py);
      if (d < bestD) { best = s; bestD = d; }
    }
    if (!force && best?.def.key === this.nearDiscovery?.key && best?.found === this.nearDiscovery?.found) return;
    this.nearDiscovery = best ? { key: best.def.key, found: best.found } : null;
    bus.emit('nearDiscovery', best ? { key: best.def.key, title: best.def.title, kind: best.def.kind, x: best.def.x, y: best.def.y, found: best.found } : null);
  }

  /** Nächste Übungspuppe (enemy_spawn) in Reichweite; gemeldet wird nur ein Wechsel. */
  private updateNearEnemy(): void {
    let best: EnemySpawn | null = null, bestD = Infinity;
    for (const e of this.map.enemySpawns) {
      if (!enemyInReach(e, this.px, this.py)) continue;
      const d = Math.hypot(e.x - this.px, e.y - this.py);
      if (d < bestD) { best = e; bestD = d; }
    }
    const name = best?.name ?? null;
    if (name === this.nearEnemy) return;
    this.nearEnemy = name;
    bus.emit('nearEnemy', best ? { name: best.name, enemyKey: best.enemyKey, label: ENEMY_NAMES[best.enemyKey] ?? 'Gegner', x: best.x, y: best.y } : null);
  }

  private updateOcclusion(): void {
    for (const o of this.occluders) {
      // Auch wandernde NPCs hinter hohen Aufbauten lassen diese durchscheinen (wie die Spielfigur).
      let hidden = occludes(o, this.px, this.py);
      if (!hidden) for (const a of this.npcActors.values()) if (a.spec.wander && occludes(o, a.brain.x, a.brain.y)) { hidden = true; break; }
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
    // Teleport spielt erst nach der Serverzusage; scheitert danach der Kartenwechsel, wird die Figur wieder sichtbar.
    if (this.player.rig.state === 'teleport' || this.player.rig.hidden) this.player.rig.play('appear');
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

  setTarget(npc: string | null, kind: QuestMarkerKind = '!'): void {
    if (this.marker && this.marker.npc === npc && this.marker.kind === kind) return;
    this.marker?.img.destroy();
    this.marker = null;
    const a = npc ? this.npcActors.get(npc) : undefined;
    if (!a || !npc) return;
    const s = toScreen(a.brain.x, a.brain.y);
    // Position folgt dem NPC in updateNpcs.
    this.marker = { img: this.add.image(s.x, s.y - 95, `fx:marker${kind}`).setScale(0.5).setDepth(7100), npc, kind };
  }

  teleport(): Promise<void> {
    this.player.rig.play('teleport');
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        this.events.off(Phaser.Scenes.Events.SHUTDOWN, finish);
        resolve();
      };
      // Echte Zeit statt Szenenuhr: auch bei pausierter/abgebauter Szene garantiert erfüllt.
      const timer = window.setTimeout(finish, ONE_SHOT_MS.teleport + 30);
      this.events.once(Phaser.Scenes.Events.SHUTDOWN, finish);
    });
  }

  playerAnim(): { state: AnimState; alpha: number } {
    return { state: this.player.rig.state, alpha: this.player.rig.presence };
  }

  interact(npc: string): void {
    const a = this.npcActors.get(npc);
    if (a) {
      this.dir = dirFromDelta(a.brain.x - this.px, a.brain.y - this.py, this.dir);
      this.face(this.dir);
      // Der NPC bleibt im Modus face, solange die Figur nah ist (npcBrain); danach schaut er wieder weg bzw. wandert weiter.
      const dir = dirFromDelta(this.px - a.brain.x, this.py - a.brain.y, a.brain.dir);
      a.brain = { x: a.brain.x, y: a.brain.y, dir, mode: 'face', until: performance.now() + 1200 };
      a.rig.setDir(dir);
      a.rig.play('interact');
    }
    this.player.rig.play('interact');
  }

  interactAt(x: number, y: number): void {
    this.dir = dirFromDelta(x - this.px, y - this.py, this.dir);
    this.face(this.dir);
    this.player.rig.play('interact');
  }

  /* ---------------------------------------------------------------- Zwischensequenz */

  playCut(step: CutStep): Promise<void> {
    const cam = this.cameras.main;
    const motion = this.motion;
    const p = toScreen(this.px, this.py);
    const depth = actorDepth(this.px, this.py, this.propBoxes);
    switch (step.kind) {
      case 'fade':
        cam.fadeIn(step.ms, ...FADE_RGB);
        break;
      case 'particles': {
        if (!motion) break;
        // Funken sammeln sich aus einem Ring dort, wo gleich das Portal aufgeht.
        const sparks = this.add.particles(p.x, p.y - 34, 'fx:mote', {
          emitZone: { type: 'edge', source: new Phaser.Geom.Circle(0, 0, 90), quantity: 36 },
          moveToX: 0, moveToY: 0,
          lifespan: 800, scale: { start: 1.6, end: 0.5 }, alpha: { start: 0.5, end: 1 },
          tint: [0xd2b8ff, 0xbfe6ff, 0xffffff], blendMode: Phaser.BlendModes.ADD,
          frequency: 24, quantity: 3, maxAliveParticles: Math.max(12, this.cfg.graphics.particles),
        }).setDepth(depth + 0.6);
        this.cut.objects.push(sparks);
        this.cut.calls.push(this.time.delayedCall(step.ms * 0.8, () => { sparks.stop(); }));
        break;
      }
      case 'portal': {
        const glow = this.add.image(p.x, p.y - 30, 'fx:light').setTint(0x9a6ce0).setBlendMode(Phaser.BlendModes.ADD).setScale(2.4).setAlpha(0).setDepth(depth + 0.4);
        const ring = this.add.image(p.x, p.y - 34, 'fx:portal').setBlendMode(Phaser.BlendModes.ADD).setDepth(depth + 0.5);
        this.cut.objects.push(glow, ring);
        if (motion) {
          ring.setScale(0.04, 0.06).setAlpha(0.2);
          this.tweens.add({ targets: ring, scaleX: 0.5, scaleY: 0.62, alpha: 1, duration: step.ms * 0.8, ease: 'Back.easeOut' });
          this.tweens.add({ targets: glow, alpha: 0.7, duration: step.ms * 0.8 });
          this.tweens.add({ targets: ring, scaleX: { from: 0.5, to: 0.44 }, duration: 900, delay: step.ms * 0.8, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        } else {
          ring.setScale(0.5, 0.62).setAlpha(0);
          this.tweens.add({ targets: [ring, glow], alpha: { from: 0, to: 0.8 }, duration: step.ms });
        }
        break;
      }
      case 'pan': {
        if (!step.to) break;
        const t = toScreen(step.to.x, step.to.y);
        // Erste Fahrt weit (Fassade im Ganzen), zweite nah an den Eingang.
        const zoom = this.viewZoom() * (this.cut.pans++ === 0 ? 0.82 : 1.12);
        cam.stopFollow();
        if (motion) {
          cam.pan(t.x, t.y - 40, step.ms, 'Sine.easeInOut', true);
          cam.zoomTo(zoom, step.ms, 'Sine.easeInOut', true);
        } else {
          cam.centerOn(t.x, t.y - 40);
        }
        break;
      }
      case 'appear': {
        // Zurück zum Portal, dann tritt die Figur heraus; das Portal schließt sich hinter ihr.
        const back = motion ? Math.min(600, step.ms * 0.45) : 0;
        if (back > 0) {
          cam.pan(p.x, p.y - 30, back, 'Sine.easeInOut', true);
          cam.zoomTo(this.viewZoom(), back, 'Sine.easeInOut', true);
        } else {
          cam.setZoom(this.viewZoom());
          cam.centerOn(p.x, p.y - 30);
        }
        this.cut.calls.push(this.time.delayedCall(back, () => {
          this.player.rig.play('appear');
          cam.startFollow(this.player.rig.container, true, 0.14, 0.14, 0, 30);
          const fx = this.cut.objects.filter((o) => o instanceof Phaser.GameObjects.Image);
          this.tweens.add({ targets: fx, alpha: 0, duration: Math.max(200, step.ms - back), delay: ONE_SHOT_MS.appear * 0.4 });
        }));
        break;
      }
      case 'dialogue':
        // Den Dialog führt der Bildschirm (Server-Gespräch); die Szene hat dafür nichts zu tun.
        return Promise.resolve();
    }
    return this.cutWait(step.ms);
  }

  /** Echte Zeit statt Szenenuhr (wie teleport): erfüllt sich auch bei abgebauter Szene; cancelCut und SHUTDOWN erfüllen offene Wartezeiten. */
  private cutWait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => { window.clearTimeout(timer); this.cut.waits.delete(done); resolve(); };
      const timer = window.setTimeout(done, ms);
      this.cut.waits.add(done);
    });
  }

  cancelCut(): void {
    // Geplante Schrittaufrufe zuerst entfernen: kein zweites Erscheinen, kein Aufruf auf zerstörten Effekten.
    for (const call of this.cut.calls) call.remove(false);
    this.cut.calls = [];
    for (const done of [...this.cut.waits]) done();
    for (const o of this.cut.objects) { this.tweens.killTweensOf(o); o.destroy(); }
    this.cut.objects = [];
    const cam = this.cameras.main;
    cam.resetFX();
    cam.zoomEffect.reset();
    this.fitCamera();
    cam.startFollow(this.player.rig.container, true, 0.14, 0.14, 0, 30);
    cam.centerOn(this.player.rig.container.x, this.player.rig.container.y - 30);
    if (this.player.rig.hidden) this.player.rig.play('appear');
  }

  position(): { map: string; x: number; y: number; dir: Dir } {
    return { map: this.map.key, x: this.px, y: this.py, dir: this.dir };
  }

  /** Weltpunkt der Szene → CSS-Pixel der Seite (Kamera-Ausschnitt, Zoom, Pixeldichte der Leinwand). */
  private worldToPage(wx: number, wy: number): { x: number; y: number } {
    const cam = this.cameras.main;
    const rect = this.game.canvas.getBoundingClientRect();
    const k = rect.width / this.scale.width;
    return { x: rect.left + (wx - cam.worldView.x) * cam.zoom * k, y: rect.top + (wy - cam.worldView.y) * cam.zoom * k };
  }

  pagePoint(x: number, y: number): { x: number; y: number } {
    const s = toScreen(x, y);
    return this.worldToPage(s.x, s.y);
  }

  robePoint(): { x: number; y: number } | null {
    const c = this.player.rig.partCenter('robe');
    return c ? this.worldToPage(c.x, c.y) : null;
  }

  /* ---------------------------------------------------------------- Übergang in die Arena */

  battleFocus(): { x: number; y: number } | null {
    const cam = this.cameras.main;
    const c = this.player.rig.container;
    if (!cam) return null;
    return { x: (c.x - cam.worldView.x) * cam.zoom, y: (c.y - cam.worldView.y) * cam.zoom };
  }

  battleZoom(factor: number, ms: number): void {
    const cam = this.cameras.main;
    if (this.motion) cam.zoomTo(this.viewZoom() * factor, ms, 'Sine.easeIn', true);
  }

  battleRestore(): void {
    const cam = this.cameras.main;
    cam.zoomEffect.reset();
    this.fitCamera();
    cam.startFollow(this.player.rig.container, true, 0.14, 0.14, 0, 30);
    cam.centerOn(this.player.rig.container.x, this.player.rig.container.y - 30);
  }
}
