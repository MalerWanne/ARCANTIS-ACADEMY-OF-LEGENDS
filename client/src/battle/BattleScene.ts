// Arena-Szene: liegt über der Weltszene im selben Spiel. Spielt den Übergang (transition.ts), baut die Arena aus
// Texturen (assets.ts, prozeduraler Ersatz je fehlendem Bild) und stellt die Teilnehmer auf ihre Kampfpositionen
// (layout.ts). Angezeigt wird nur, was CombatView und die Ereignisse liefern; die Szene rechnet keine Werte.
import { LoadGeneration } from './loadGeneration';
import { safeTween } from './tweenSafety';
import Phaser from 'phaser';
import type { SchoolKey } from '@shared/data';
import type { GraphicsProfile, ProfileParams } from '../state/graphicsProfile';
import { ARENAS, type ArenaDef, type ArenaKey } from './arenas';
import { loadBattleAssets, type TextureSource } from './assets';
import { summonsForSchool } from './summonManifest';
import { fxForSchool } from './assets';
import { ACTOR_BOX, BOSS_HUD_ROWS, bossFormation, fitFigure, hudBand, slotPosition, unstackPlates, type SlotPos } from './layout';
import { BossFx, type BossFxProbe } from './bossFx';
import { BOSS_SUMMONS, bossHold, bossParticipant, introDuration, judgmentIn, type BossCue } from './bossStaging';
import { transitionDuration, transitionTimeline, type TransitionItem } from './transition';
import { StepRunner, castsOf, eventTypesOf, type Point } from './stepRunner';
import { ArenaFx, FONT_BODY, FONT_DISPLAY } from './arenaFx';
import { FeedbackMirror } from './feedback';
import { createFighterFigure, type FighterFigure } from './participantView';
import type { RigCue } from './playerBattleAnim';
import { planDuration, planPlayback, spellNamesOf, STAGGER, type PlaybackSpeed } from './eventPlayer';
import { playbackSpeed, useSettings } from '../state/settings';
import { loadChoreographies } from './vfx/choreography';
import { castShadows, coverToCanvas, DEFAULT_SHADOW } from './arenaThemes/common';
import { shieldChangeOf, shieldSlotsOf } from './shieldState';
import { useCombat } from './combatStore';
import { combatAudio, cuesForEvents, enterBattleAudio, leaveBattleAudio, resultAudio } from '../audio/combatAudio';
import { isCueKey, type CueKey } from '../audio/cues';
import { reportClientError } from '../net/clientErrors';
import type { CombatEvent, CombatParticipant, CombatView } from './types';

export const BATTLE_SCENE_KEY = 'battle';

export interface BattleInit {
  view: CombatView;
  arena: ArenaKey;
  /** Fußpunkt der Spielfigur in der Welt (Leinwandpixel) – dort erscheint der Runenkreis. */
  focus: Point | null;
  profile: GraphicsProfile;
  graphics: ProfileParams;
  pixelRatio: number;
  short: boolean;
  reducedMotion: boolean;
  playerSchool: SchoolKey;
  /** Wiedereinstieg (Neuladen während eines Kampfes): nur Blende, keine Wiedergabe alter Ereignisse. */
  resume?: boolean;
  /** Kamerafahrt der Weltszene (Schritt „zoom“). */
  worldZoom?: (factor: number, ms: number) => void;
  /** Arena deckt den Bildschirm: die Welt darf schlafen (kein Zeichnen, keine Aktualisierung). */
  onCovered?: () => void;
}

/** Zustand für die DEV-Testschnittstelle (E2E): Arena, Übergang fertig, sichtbare Teilnehmer, fehlende Grafiken. */
export interface BattleProbe {
  arena: ArenaKey; arenaName: string; ready: boolean; participants: { slot: number; team: string; name: string; x: number; y: number; visible: boolean }[]; missing: string[];
  /** Plätze mit sichtbarer Schildblase; laufende Beschwörungen (Choreografie). */
  shields: number[]; summons: number;
  /** Beginn der abgespielten Zauber (performance.now(), höchstens die letzten 20) – Zeitbezug für Aufnahmen im Gate-Test. */
  casts: { seq: number; spell: string; t: number }[];
  /** Beginn der abgespielten Elementarreaktionen (Schlüssel, performance.now(), höchstens die letzten 20; Task 23). */
  reactions: { seq: number; key: string; t: number }[];
  /** Kamera und Zeitlupe (Aufnahmen: zeigt, ob Beben und Zeitlupe gerade laufen). */
  camera: { shaking: boolean; zoom: number; timeScale: number };
  /**
   * Robustheit (Task 26): Objekte in der Überlagerung (Zahlen, Banner, Blitze – nach dem Abspielen 0, auch nach einer
   * Größenänderung mitten in der Wiedergabe), laufende Wiedergabe, Geschwindigkeit der letzten Wiedergabe und wie oft
   * eine Choreografie wegen App-Wechsel oder Abgleich übersprungen wurde.
   */
  overlay: number; playing: boolean; speed: PlaybackSpeed | null; skipped: number;
  /** Bosskampf (Task 24): angezeigter Bossstand und was die Bossbühne gerade zeigt; null = kein Bosskampf. */
  boss: { slot: number; phase: number; phaseName: string | null; shieldSchool: string | null; judgmentIn: number | null; crystals: number[]; defeated: boolean; fx: BossFxProbe } | null;
}

interface Fighter {
  p: CombatParticipant;
  team: 0 | 1;
  index: number;
  count: number;
  node: Phaser.GameObjects.Container;
  body: Phaser.GameObjects.Container;
  /** Rig-Figur (participantView.ts); null = schlichte Ersatzform. */
  figure: FighterFigure | null;
  /** Anker über der Figur (Zahlen, Zielmarker) relativ zum Fußpunkt in Leinwandpixeln, unter der Kampfleiste (layout.ts fitFigure). */
  anchor: number;
  /** Namensschild relativ zum Fußpunkt (Leinwandpixel); das Schild liegt über allen Figuren (nicht im node). */
  plateDy: number;
  shadow: Phaser.GameObjects.Ellipse;
  cast: Phaser.GameObjects.Ellipse | null;
  plate: Phaser.GameObjects.Text;
  slot: SlotPos;
  /** Besiegte Beschwörung ausgeblendet (Figur, Schatten, Schild; Task 24: zersprungene Kristalle). */
  gone?: boolean;
}

const hex = (c: string): number => parseInt(c.slice(1), 16);

function reportChoreography(file: string, e: Error): void {
  void reportClientError({ kind: 'scene', asset: `vfx:${file.slice(0, 64)}`, message: e.message.slice(0, 200) });
}

export class BattleScene extends Phaser.Scene {
  private cfg!: BattleInit;
  private def!: ArenaDef;
  private fx!: Phaser.GameObjects.Container;
  private dim!: Phaser.GameObjects.Rectangle;
  private stage!: Phaser.GameObjects.Container;
  private overlay!: Phaser.GameObjects.Container;
  private shade!: Phaser.GameObjects.Rectangle;
  private fighters: Fighter[] = [];
  private built = false;
  private ready = false;
  private missing: string[] = [];
  private assets: Promise<void> = Promise.resolve();
  private bannerText: Phaser.GameObjects.Text | null = null;
  private timers = new Set<number>();
  private runner!: StepRunner;
  /** Effekte und Treffer-Rückmeldung der Choreografie-Engine (arenaFx.ts). */
  private effects!: ArenaFx;
  /** Unsichtbarer DOM-Spiegel der Rückmeldungen (Bildschirmleser, Tests). */
  private mirror: FeedbackMirror | null = null;
  /** Klänge der laufenden Wiedergabe je seq (Ereignis-Cues), damit `sfx`-Schritte nichts doppelt spielen. */
  private cues = new Map<number, CueKey[]>();
  /** Spielt gerade Ereignisse ab (Startantwort oder Antwort auf eine Aktion). */
  private playing = false;
  private castLog: { seq: number; spell: string; t: number }[] = [];
  private reactionLog: { seq: number; key: string; t: number }[] = [];
  private unsubscribe: (() => void) | null = null;
  /**
   * Plätze mit Schild laut Server: Start aus dem angezeigten Stand, während der Wiedergabe aus den Ereignissen
   * (shieldState.ts), nach der Wiedergabe aus CombatView. Überlebt den Neuaufbau bei Größenänderungen.
   */
  private shields = new Set<number>();
  /** Bossbühne (bossFx.ts); im Bosskampf der Platz des Bosses, sonst null. */
  private bossFx: BossFx | null = null;
  private bossSlot: number | null = null;
  /** Das Erwachen des Bosses steht noch aus: seine Figur bleibt bis dahin verborgen. */
  private introPending = false;
  /** Wiedergabe-Generation: catchUp() zählt hoch, geplante Schritte und das Ende älterer Wiedergaben verfallen. */
  private playGen = 0;
  /** Anzahl der Ereignisse der laufenden Wiedergabe (für das vorzeitige Ende in catchUp). */
  private playingCount = 0;
  /** Übergang oder Erwachen läuft noch, als abgeglichen wurde: die Startereignisse danach nicht mehr abspielen. */
  private skipStart = false;
  private lastSpeed: PlaybackSpeed | null = null;
  private skipCount = 0;
  /** Ladegeneration über alle Kämpfe dieses Szenenobjekts (nicht in init() zurückgesetzt). */
  private readonly loadGen = new LoadGeneration();

  constructor() {
    super({ key: BATTLE_SCENE_KEY });
  }

  init(data: BattleInit): void {
    this.cfg = data;
    this.def = ARENAS[data.arena] ?? ARENAS.training;
    this.fighters = [];
    this.built = false;
    this.ready = false;
    this.missing = [];
    this.bannerText = null;
    this.playing = false;
    this.playGen = 0;
    this.playingCount = 0;
    this.skipStart = false;
    this.lastSpeed = null;
    this.skipCount = 0;
    this.shields = shieldSlotsOf(useCombat.getState().shown?.participants ?? data.view.participants);
    this.bossSlot = bossParticipant(data.view)?.slot ?? null;
    this.introPending = this.bossSlot !== null && !data.resume && data.view.result === undefined;
  }

  create(): void {
    const { width: w, height: h } = this.scale;
    this.fx = this.add.container(0, 0).setDepth(10);
    this.dim = this.add.rectangle(0, 0, w, h, hex(this.def.colors.skyTop), 1).setOrigin(0).setAlpha(0).setDepth(20);
    this.stage = this.add.container(0, 0).setDepth(30).setAlpha(0);
    this.shade = this.add.rectangle(0, 0, w, h, 0x000000, 1).setOrigin(0).setAlpha(0).setDepth(40);
    this.overlay = this.add.container(0, 0).setDepth(50);
    this.effects = this.createEffects();
    this.effects.loadIcons();
    this.bossFx = this.bossSlot === null ? null : this.createBossFx();
    this.mirror = new FeedbackMirror(this.game.canvas.parentElement ?? document.body);
    this.runner = new StepRunner(this.effects, {
      cameraShake: this.cfg.graphics.cameraShake, slowMotion: this.cfg.graphics.slowMotion, particleBudget: Math.min(48, Math.floor(this.cfg.graphics.particles / 4)), mirror: this.mirror,
    });
    const keys = (this.cfg.view.participants ?? []).flatMap((p) => (p.team === 'enemy' && p.enemyKey ? [p.enemyKey] : []));
    // Bosskampf: seine Beschwörungen (Arkane Kristalle) gleich mitladen – sie erscheinen erst mitten im Kampf.
    const enemies = [...new Set([...keys, ...keys.flatMap((k) => (Object.hasOwn(BOSS_SUMMONS, k) ? [...BOSS_SUMMONS[k]!] : []))])];
    // Beschwörungen nur für die Schule der eigenen Figur (ihr Signaturzauber): je Kampf geladen, nicht alle vorab (Ruling 16).
    // Dazu die gemalten Effekte, die nur der Signaturzauber dieser Schule braucht (Lichtfeder, Sternenfragment).
    const summons = summonsForSchool(this.cfg.playerSchool);
    // Das Szenenobjekt dient jedem Kampf: ein noch laufendes Laden eines früheren Kampfes (langsames Netz) darf weder
    // dessen Fehlliste noch den Aufbau in diesen Kampf tragen (Abschlussreview M3-C, Minor 1).
    const token = this.loadGen.next();
    this.assets = loadBattleAssets(this.cfg.arena, { install: (key, src) => this.install(key, src) }, enemies, summons, fxForSchool(this.cfg.playerSchool))
      .then((res) => { this.loadGen.ifCurrent(token, () => { this.missing = res.missing; }); })
      .catch(() => undefined)
      .then(() => { this.loadGen.ifCurrent(token, () => { if (this.sys.isActive()) this.build(); }); });
    this.scale.on(Phaser.Scale.Events.RESIZE, this.relayout, this);
    // Antworten auf Aktionen (ui resolving) abspielen, sobald sie im Store ankommen.
    this.unsubscribe = useCombat.subscribe(() => this.maybePlay());
    // Kampfklang: Weltklang aus, Übergangsklang, Dateien erst jetzt laden, Musik nach Kampfart (combatAudio.ts).
    enterBattleAudio(this.cfg.view, { resume: !!this.cfg.resume });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      leaveBattleAudio();
      this.unsubscribe?.();
      this.unsubscribe = null;
      this.scale.off(Phaser.Scale.Events.RESIZE, this.relayout, this);
      for (const t of this.timers) window.clearTimeout(t);
      this.timers.clear();
      this.effects.clear();
      this.bossFx?.clear();
      this.mirror?.destroy();
      this.mirror = null;
    });
    this.runTransition(transitionTimeline({ short: this.cfg.short || !!this.cfg.resume, reducedMotion: this.cfg.reducedMotion || !!this.cfg.resume }));
  }

  /** Zustand für Tests (Phaser-frei auslesbar). */
  probe(): BattleProbe {
    return {
      arena: this.def.key, arenaName: this.def.name, ready: this.ready, missing: [...this.missing],
      shields: this.effects?.shieldSlots ?? [], summons: this.effects?.summonCount ?? 0, casts: [...this.castLog], reactions: [...this.reactionLog],
      camera: { shaking: this.cameras.main.shakeEffect.isRunning, zoom: this.cameras.main.zoom, timeScale: this.tweens.timeScale },
      participants: this.fighters.map((f) => ({ slot: f.p.slot, team: f.p.team, name: f.p.name, x: f.node.x, y: f.node.y, visible: f.node.visible && f.node.alpha > 0.5 && this.stage.alpha > 0.5 })),
      boss: this.bossProbe(),
      overlay: this.overlay?.length ?? 0, playing: this.playing, speed: this.lastSpeed, skipped: this.skipCount,
    };
  }

  private bossProbe(): BattleProbe['boss'] {
    const b = useCombat.getState().boss;
    if (!b || !this.bossFx) return null;
    return {
      slot: b.slot, phase: b.phase, phaseName: b.phaseName, shieldSchool: b.shieldSchool, judgmentIn: judgmentIn(b), crystals: [...b.crystals], defeated: b.defeated,
      fx: this.bossFx.probe(),
    };
  }

  /** Gegnerreihen der Kampfleiste: im Bosskampf Boss + Zustands- und Kristallzeile, sonst je Gegner eine. */
  private foeRows(): number {
    if (this.bossSlot !== null) return 1 + BOSS_HUD_ROWS;
    return (this.cfg.view.participants ?? []).filter((x) => x.team === 'enemy').length;
  }

  override update(_t: number, delta: number): void {
    this.effects?.update(delta);
    this.bossFx?.update(delta);
    for (const f of this.fighters) {
      f.figure?.update(delta);
      // Schilder folgen ihrer Figur (Gleiten, Einblenden), liegen aber über allen Figuren – kein Verdecken durch große Gegner.
      // Der Boss trägt sein Schild groß in der Kampfleiste (BattleHud, Task 24): kein zweites Schild über der Figur.
      f.plate.setPosition(f.node.x, f.node.y + f.plateDy).setAlpha(f.node.alpha).setVisible(f.node.visible && f.p.slot !== this.bossSlot);
    }
  }

  /* ------------------------------------------------------------ Texturen */

  private install(key: string, src: TextureSource): void {
    if (this.textures.exists(key)) return;
    if (src instanceof HTMLCanvasElement) this.textures.addCanvas(key, src);
    else this.textures.addImage(key, src);
  }

  private get motion(): boolean {
    return !this.cfg.reducedMotion;
  }

  /** Umrechnung CSS-Pixel → Leinwandpixel (Grafikprofil: Pixeldichte). */
  private get dpr(): number {
    return this.cfg.pixelRatio > 0 ? this.cfg.pixelRatio : 1;
  }

  private slotFor(team: 0 | 1, index: number, count: number): SlotPos {
    const d = this.dpr;
    const s = slotPosition(team, index, count, this.scale.width / d, this.scale.height / d);
    return { x: s.x * d, y: s.y * d, scale: s.scale * d };
  }

  /* ------------------------------------------------------------ Arena */

  private build(): void {
    if (this.built) return;
    this.built = true;
    const { width: w, height: h } = this.scale;
    const c = this.def.colors;
    const d = this.dpr;
    const s = slotPosition(0, 0, 1, w / d, h / d).scale * d;
    const backdropKey = `arena:${this.def.key}:backdrop`;
    const bg = this.textures.exists(backdropKey) ? this.add.image(w / 2, h / 2, backdropKey) : null;
    if (bg) bg.setScale(Math.max(w / bg.width, h / bg.height));
    else this.stage.add(this.add.rectangle(0, 0, w, h, hex(c.skyBottom)).setOrigin(0));
    if (bg) this.stage.add(bg);
    // Gemalter Hintergrund (nicht der prozedurale Ersatz) bringt seinen eigenen, bewusst schlichten Steinboden mit:
    // dann keine Ersatz-Bodenscheibe darüber, nur der Kampfkreis.
    const painted = !!bg && !this.missing.includes(backdropKey);

    const floorKey = `arena:${this.def.key}:floor`;
    if (!painted && this.textures.exists(floorKey)) {
      const floor = this.add.image(w / 2, h * 0.6, floorKey);
      floor.setScale((w * 1.08) / floor.width);
      this.stage.add(floor);
    } else if (!painted) {
      this.stage.add(this.add.ellipse(w / 2, h * 0.6, w * 1.0, h * 0.42, hex(c.floor)));
    }

    const circleKey = `arena:${this.def.key}:circle`;
    if (this.def.theme) {
      // Eigenes Thema (arenaThemes/<key>.ts): Licht, Kreis, Runenlichter, Kristalle, Umgebung je Profil.
      this.def.theme.build({
        scene: this, stage: this.stage, width: w, height: h, unit: s,
        circle: { x: w / 2, y: h * 0.58, size: Math.min(w * 0.62, h * 1.5), squash: 0.36 },
        toCanvas: coverToCanvas(w, h, bg?.width ?? 1536, bg?.height ?? 864),
        circleKey: this.textures.exists(circleKey) ? circleKey : null,
        colors: { rune: c.rune, glow: c.glow },
      }, {
        profile: this.cfg.profile, motion: this.motion, backgroundAnimation: this.cfg.graphics.backgroundAnimation, particles: this.cfg.graphics.particles,
      });
    } else {
      // Kampfkreis flach auf dem Boden: Container gestaucht, darin dreht sich der Kreis.
      const ground = this.add.container(w / 2, h * 0.58).setScale(1, 0.36);
      if (this.textures.exists(circleKey)) {
        const glow = this.add.image(0, 0, circleKey).setTint(hex(c.glow)).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.35);
        const ring = this.add.image(0, 0, circleKey).setTint(hex(c.rune)).setAlpha(0.85);
        const size = Math.min(w * 0.62, h * 1.5);
        glow.setScale((size * 1.06) / glow.width);
        ring.setScale(size / ring.width);
        ground.add([glow, ring]);
        if (this.motion) {
          safeTween(this, { targets: ring, angle: 360, duration: 48000, repeat: -1 });
          safeTween(this, { targets: glow, angle: -360, duration: 64000, repeat: -1 });
          if (this.cfg.graphics.backgroundAnimation) safeTween(this, { targets: glow, alpha: { from: 0.2, to: 0.5 }, duration: 1800, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        }
      }
      this.stage.add(ground);
      this.buildCrystals(w, h, s);
      this.buildMotes(w, h);
    }

    // Teilnehmer
    // Nach einem Neuaufbau (Größenänderung) gilt der zuletzt angezeigte Stand, nicht der vom Kampfbeginn.
    const parts = [...(useCombat.getState().shown?.participants ?? this.cfg.view.participants ?? [])].sort((a, b) => a.slot - b.slot);
    const teams: [CombatParticipant[], CombatParticipant[]] = [parts.filter((p) => p.team === 'player'), parts.filter((p) => p.team !== 'player')];
    teams.forEach((list, t) => {
      if (t === 1 && this.bossSlot !== null) {
        // Bosskampf: eigene Aufstellung (layout.ts bossFormation), Beschwörungen nach Platz.
        for (const p of list) this.fighters.push(this.makeFighter(p, 1, 0, 1, this.bossPos(p, list)));
        return;
      }
      // Index 0 = hinterste Figur; die eigene Figur (erste des Spielerteams) steht vorn.
      const ordered = [...list].reverse().slice(-4);
      ordered.forEach((p, i) => this.fighters.push(this.makeFighter(p, t as 0 | 1, i, ordered.length)));
    });
    // Der Boss erwacht erst (Einleitung): bis dahin unsichtbar; besiegte Beschwörungen bleiben nach einem Neuaufbau weg.
    for (const f of this.fighters) if (this.hidden(f)) { f.node.setAlpha(0); if (f.p.kind === 'summon') f.gone = true; }
    this.fighters.sort((a, b) => a.slot.y - b.slot.y).forEach((f) => this.stage.add(f.node));
    // Vordergrund (Säulen links/rechts) vor den Figuren, deckungsgleich mit dem Hintergrund skaliert; Schilder darüber.
    const frontKey = `arena:${this.def.key}:foreground`;
    if (painted && this.textures.exists(frontKey)) {
      const front = this.add.image(w / 2, h / 2, frontKey);
      front.setScale(Math.max(w / front.width, h / front.height));
      this.stage.add(front);
    }
    // Gedeckelte Schilder benachbarter Figuren nicht übereinander, sondern untereinander.
    const ys = unstackPlates(this.fighters.map((f) => ({ x: f.slot.x, y: f.slot.y + f.plateDy, w: f.plate.width, h: f.plate.height })));
    this.fighters.forEach((f, i) => { f.plateDy = ys[i]! - f.slot.y; });
    for (const f of this.fighters) this.stage.add(f.plate.setPosition(f.node.x, f.node.y + f.plateDy));
    // Schildblasen nach dem bekannten Zustand (auch nach einer Größenänderung mitten in der Wiedergabe).
    for (const slot of this.shields) this.effects.setShield(slot, true, 'sync');
    if (!this.introPending) this.bossFx?.sync(useCombat.getState().boss);
  }

  /** Platz im Bosskampf (Leinwandpixel): Boss vorn rechts, Beschwörungen nach ihrem Rang unter allen Beschwörungen. */
  private bossPos(p: CombatParticipant, foes: readonly CombatParticipant[]): SlotPos {
    const d = this.dpr;
    const form = bossFormation(this.scale.width / d, this.scale.height / d);
    const minions = foes.filter((x) => x.slot !== this.bossSlot).map((x) => x.slot).sort((a, b) => a - b);
    const pos = p.slot === this.bossSlot ? form.boss : form.minion(Math.max(0, minions.indexOf(p.slot)));
    return { x: pos.x * d, y: pos.y * d, scale: pos.scale * d };
  }

  /** Teilnehmer ohne Figur (Beschwörung mitten im Kampf) nachträglich aufstellen; liefert die neuen Figuren. */
  private ensureFighters(parts: readonly CombatParticipant[]): Fighter[] {
    if (!this.built) return [];
    const added: Fighter[] = [];
    const foes = parts.filter((x) => x.team !== 'player');
    for (const p of parts) {
      if (this.fighters.some((f) => f.p.slot === p.slot) || p.team === 'player') continue;
      const pos = this.bossSlot !== null ? this.bossPos(p, foes) : undefined;
      const f = this.makeFighter(p, 1, 0, 1, pos);
      // Tiefe: vor allen weiter hinten stehenden Figuren, hinter den vorderen; Schild ganz oben.
      this.stage.add(f.node);
      const behind = this.fighters.filter((x) => x.slot.y <= f.slot.y).sort((a, b) => b.slot.y - a.slot.y)[0];
      const front = this.fighters.filter((x) => x.slot.y > f.slot.y).sort((a, b) => a.slot.y - b.slot.y)[0];
      if (front) this.stage.moveBelow(f.node, front.node);
      else if (behind) this.stage.moveAbove(f.node, behind.node);
      this.stage.add(f.plate.setPosition(f.node.x, f.node.y + f.plateDy));
      this.fighters.push(f);
      added.push(f);
    }
    return added;
  }

  private buildCrystals(w: number, h: number, s: number): void {
    if (!this.textures.exists('battle:crystal')) return;
    const count = this.cfg.profile === 'low' ? Math.ceil(this.def.crystals / 2) : this.def.crystals;
    const float = this.motion && this.cfg.graphics.backgroundAnimation;
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const x = w * (0.08 + t * 0.84);
      const y = h * (0.3 + Math.abs(t - 0.5) * 0.18) - (i % 2) * 18 * s;
      const scale = (0.55 + (i % 3) * 0.12) * s;
      const glow = this.add.image(x, y, 'battle:crystal').setTint(hex(this.def.colors.glow)).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.45).setScale(scale * 1.5);
      const crystal = this.add.image(x, y, 'battle:crystal').setTint(hex(this.def.colors.accent)).setScale(scale);
      this.stage.add([glow, crystal]);
      if (float) safeTween(this, { targets: [glow, crystal], y: y - 10 * s, duration: 2200 + i * 260, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }
  }

  private buildMotes(w: number, h: number): void {
    const budget = Math.min(60, Math.floor(this.cfg.graphics.particles / 3));
    if (budget <= 0 || !this.motion || !this.textures.exists('battle:mote')) return;
    const em = this.add.particles(0, 0, 'battle:mote', {
      x: { min: w * 0.05, max: w * 0.95 }, y: { min: h * 0.45, max: h * 0.8 },
      lifespan: { min: 2600, max: 4200 }, speedY: { min: -26, max: -10 }, speedX: { min: -6, max: 6 },
      scale: { start: 0.55 * this.dpr, end: 0 }, alpha: { start: 0.85, end: 0 }, tint: hex(this.def.colors.accent),
      blendMode: 'ADD', frequency: 4000 / budget, maxAliveParticles: budget,
    });
    this.stage.add(em);
  }

  private makeFighter(p: CombatParticipant, team: 0 | 1, index: number, count: number, pos?: SlotPos): Fighter {
    const slot = pos ?? this.slotFor(team, index, count);
    const node = this.add.container(slot.x, slot.y);
    const body = this.add.container(0, 0);
    const shadow = this.add.ellipse(0, 0, ACTOR_BOX.w * slot.scale, ACTOR_BOX.w * slot.scale * 0.3, 0x000000, 0.5);
    // Schlagschatten weg vom Hauptlicht der Arena (Thema), in Ultra zusätzlich vom Gegenlicht; Niedrig nur Fußschatten.
    const bw = ACTOR_BOX.w * slot.scale;
    const casts = castShadows(this.def.theme?.shadow ?? DEFAULT_SHADOW, this.cfg.graphics.shadows, team)
      .map((c) => this.add.ellipse(c.dx * bw, -2 * slot.scale, c.w * bw, c.h * bw, hex(c.color), c.alpha).setAngle(c.angle));
    const cast = casts[0] ?? null;
    node.add([...casts, shadow, body]);
    const d = this.dpr, css = { x: slot.x / d, y: slot.y / d, scale: slot.scale / d };
    const hud = hudBand(this.scale.width / d, this.scale.height / d, this.foeRows());
    const figure = createFighterFigure(this, p, {
      you: p.slot === this.cfg.view.you?.slot, scale: slot.scale, playerSchool: this.cfg.playerSchool, reducedMotion: this.cfg.reducedMotion,
      quality: this.cfg.profile === 'low' ? 'low' : 'high', short: this.cfg.short, fitHeight: (n) => fitFigure(n, css, hud.top).height,
    });
    if (figure) body.add(figure.root);
    // Ohne jede Grafik: schlichte Gestalt in der Arenafarbe (die Information steht im Namensschild).
    else body.add(this.add.ellipse(0, -ACTOR_BOX.h * 0.45 * slot.scale, ACTOR_BOX.w * 0.7 * slot.scale, ACTOR_BOX.h * 0.8 * slot.scale, hex(this.def.colors.accent), 0.8));
    // Namensschild und Zahlenanker immer unter der Kampfleiste (große Gegner auf kleinen Bildschirmen).
    const fit = fitFigure(figure?.height ?? ACTOR_BOX.h, css, hud.top, team === 1 ? hud.band : hud.top);
    const anchor = (fit.anchorY - css.y) * d;
    const plateDy = (fit.plateY - css.y) * d;
    const plate = this.add.text(slot.x, slot.y + plateDy, this.plateText(p), {
      fontFamily: FONT_BODY, fontSize: `${Math.round(Math.max(12 * this.dpr, 15 * slot.scale))}px`, color: '#fff1cf', align: 'center',
      stroke: '#0a0a16', strokeThickness: Math.max(2, Math.round(4 * slot.scale)),
    }).setOrigin(0.5, 1);
    return { p, team, index, count, node, body, figure, anchor, plateDy, shadow, cast, plate, slot };
  }

  /** Namensschild: Name und Lebenspunkte aus CombatView (profilunabhängige Information). */
  private plateText(p: CombatParticipant): string {
    return `${p.name}\nLP ${p.hp} / ${p.hpMax}`;
  }

  private relayout(): void {
    if (!this.built) return;
    const { width: w, height: h } = this.scale;
    this.dim.setSize(w, h);
    this.shade.setSize(w, h);
    // Einfach und robust: Arena neu aufbauen, Figuren direkt an ihren Plätzen (kein erneutes Gleiten). Laufende
    // Rückmeldungen und Effekte verlieren mit den Tweens ihr Ende – sie werden abgeräumt statt stehen zu bleiben:
    // auch, was nicht über ArenaFx/BossFx läuft (Rundenbanner, Übergangsrunen), sonst blieben Zahlen und Banner
    // eingefroren stehen (Befund Task 9, Task 26).
    this.tweens.killAll();
    this.effects.clear();
    this.bossFx?.clear();
    this.clearOverlay();
    for (const f of this.fighters) f.figure?.destroy();
    this.fighters = [];
    this.stage.removeAll(true);
    this.built = false;
    this.build();
    this.stage.setAlpha(1);
  }

  /** Überlagerung und Übergangsebene leeren (Zahlen, Banner, Blitze, Runen); ihre Tweens zuerst. */
  private clearOverlay(): void {
    for (const layer of [this.overlay, this.fx]) {
      for (const o of [...layer.list]) this.tweens.killTweensOf(o);
      layer.removeAll(true);
    }
    this.bannerText = null;
  }

  /**
   * App-Wechsel oder Abgleich nach Unterbrechung (Task 26, Review Focus 2): laufende Choreografie abbrechen und den Stand
   * zeigen, den der Server zuletzt geliefert hat (`view`), statt den Rest nachzuspielen. Noch nicht abgespielte
   * Ereignisse werden übersprungen (Klänge und Zahlen fallen mit), LP, Status, Schilde und Bossstand folgen CombatView.
   * Läuft Übergang oder Erwachen noch, entfallen nur die Startereignisse danach. Eine eigene Anfrage (`confirming`)
   * bleibt unberührt – ihre Antwort kommt über den normalen Weg.
   */
  catchUp(): void {
    if (!this.sys.isActive()) return;
    const wasPlaying = this.playing;
    this.playGen++;
    if (wasPlaying) {
      this.playing = false;
      this.skipCount++;
      this.effects.clear();
      this.bossFx?.clear();
      this.clearOverlay();
      for (const f of this.fighters) f.node.setAlpha(this.hidden(f) ? 0 : 1);
    }
    if (!this.ready && !wasPlaying) { this.skipStart = true; return; }
    const s = useCombat.getState();
    if (s.ui === 'confirming' || s.ui === 'idle' || s.ui === 'leaving') { this.ready = true; return; }
    if (!wasPlaying && s.queue.length > 0) this.skipCount++;
    this.ready = true;
    s.playbackDone(wasPlaying ? Math.max(this.playingCount, s.queue.length) : s.queue.length);
    if (useCombat.getState().ui === 'result') resultAudio(useCombat.getState().view);
    this.refreshFighters();
  }

  /** Geschwindigkeit der Wiedergabe laut Einstellungen, live gelesen (1× / 2× / „Kurz“; Task 26). */
  private get speed(): PlaybackSpeed {
    return playbackSpeed(useSettings.getState());
  }

  /* ------------------------------------------------------------ Übergang */

  private runTransition(items: TransitionItem[]): void {
    for (const it of items) this.later(it.at, () => this.step(it));
    const end = transitionDuration(items);
    // Fertig, wenn Zeitplan abgelaufen UND Arena gebaut ist.
    const done = new Promise<void>((resolve) => this.later(end, resolve));
    void Promise.all([done, this.assets]).then(() => {
      if (!this.sys.isActive()) return;
      // Ohne Gleiten (reduzierte Bewegung, Wiedereinstieg): Figuren stehen schon (der Boss erwacht gleich).
      for (const f of this.fighters) f.node.setPosition(f.slot.x, f.slot.y).setAlpha(this.hidden(f) ? 0 : 1);
      this.stage.setAlpha(1);
      this.dim.setAlpha(1);
      this.cfg.onCovered?.();
      this.fx.removeAll(true);
      this.later(900, () => this.hideBanner());
      if (this.introPending) this.playIntro();
      else this.playStartEvents();
    });
  }

  private step(it: TransitionItem): void {
    const { width: w, height: h } = this.scale;
    const focus = this.cfg.focus ?? { x: w / 2, y: h * 0.6 };
    const s = slotPosition(0, 0, 1, w / this.dpr, h / this.dpr).scale * this.dpr;
    const rune = hex(this.def.colors.rune);
    switch (it.step) {
      case 'rune': {
        const g = this.add.graphics({ x: focus.x, y: focus.y });
        g.lineStyle(4 * s, rune, 1).strokeEllipse(0, 0, 150 * s, 54 * s);
        g.lineStyle(2 * s, rune, 0.8).strokeEllipse(0, 0, 118 * s, 42 * s);
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2;
          g.lineBetween(Math.cos(a) * 60 * s, Math.sin(a) * 22 * s, Math.cos(a) * 74 * s, Math.sin(a) * 27 * s);
        }
        g.setScale(0.2).setAlpha(0).setBlendMode(Phaser.BlendModes.ADD);
        this.fx.add(g);
        this.tweens.add({ targets: g, scale: 1, alpha: 1, duration: it.dur, ease: 'Back.easeOut' });
        break;
      }
      case 'wave': {
        const g = this.add.graphics({ x: focus.x, y: focus.y });
        g.lineStyle(6 * s, hex(this.def.colors.glow), 1).strokeEllipse(0, 0, 160 * s, 60 * s);
        g.setBlendMode(Phaser.BlendModes.ADD);
        this.fx.add(g);
        const grow = (Math.max(w, h) * 2.2) / (160 * s);
        this.tweens.add({ targets: g, scale: grow, alpha: 0, duration: it.dur, ease: 'Cubic.easeOut' });
        break;
      }
      case 'zoom':
        this.cfg.worldZoom?.(1.4, it.dur);
        break;
      case 'darken':
        this.tweens.add({ targets: this.dim, alpha: 1, duration: it.dur, ease: 'Sine.easeIn' });
        break;
      case 'arena':
        void this.assets.then(() => {
          if (!this.sys.isActive()) return;
          // Vor dem Gleiten stehen die Figuren außerhalb ihrer Plätze (bei reduzierter Bewegung direkt dort).
          const glide = !this.cfg.reducedMotion && !this.cfg.resume;
          for (const f of this.fighters) {
            const off = (f.team === 0 ? -1 : 1) * w * 0.22;
            if (this.hidden(f)) { f.node.setPosition(f.slot.x, f.slot.y).setAlpha(0); continue; }
            f.node.setPosition(glide ? f.slot.x + off : f.slot.x, f.slot.y).setAlpha(glide ? 0 : 1);
          }
          this.tweens.add({ targets: this.stage, alpha: 1, duration: it.dur, ease: 'Sine.easeOut' });
        });
        break;
      case 'glide':
        void this.assets.then(() => {
          if (!this.sys.isActive()) return;
          this.fighters.forEach((f, i) => {
            if (this.hidden(f)) return;
            this.tweens.add({ targets: f.node, x: f.slot.x, alpha: 1, duration: it.dur, delay: i * 40, ease: 'Cubic.easeOut' });
          });
        });
        break;
      case 'banner':
        this.showRoundBanner(it.dur);
        break;
    }
  }

  private showRoundBanner(dur: number): void {
    const { width: w, height: h } = this.scale;
    const s = slotPosition(0, 0, 1, w / this.dpr, h / this.dpr).scale * this.dpr;
    const round = this.cfg.view.round ?? 1;
    this.bannerText?.destroy();
    const t = this.add.text(w / 2, h * 0.2, [`Runde ${round}`, this.def.name], {
      fontFamily: FONT_DISPLAY, fontSize: `${Math.round(40 * s)}px`, color: '#fff1cf', align: 'center',
      stroke: '#0a0a16', strokeThickness: Math.round(6 * s), shadow: { offsetX: 0, offsetY: 2, color: '#000', blur: 16, fill: true },
    }).setOrigin(0.5).setAlpha(0);
    t.setLineSpacing(4 * s);
    this.overlay.add(t);
    this.bannerText = t;
    if (this.motion) {
      t.setScale(0.9);
      this.tweens.add({ targets: t, alpha: 1, scale: 1, duration: Math.min(dur, 400), ease: 'Back.easeOut' });
    } else {
      this.tweens.add({ targets: t, alpha: 1, duration: Math.min(dur, 300) });
    }
  }

  private hideBanner(): void {
    const t = this.bannerText;
    if (!t) return;
    this.tweens.add({ targets: t, alpha: 0, duration: 400, onComplete: () => t.destroy() });
    this.bannerText = null;
  }

  /**
   * Erwachen des Bosses (Bosskampf, nicht beim Wiedereinstieg): Bücherregal bricht auf, der Boss tritt hervor,
   * Titelband mit seinem Namen aus CombatView; danach die Ereignisse der Startantwort.
   */
  private playIntro(): void {
    const bossFx = this.bossFx, b = useCombat.getState().boss;
    // Nach einem Neuaufbau (Größenänderung) ist die Figur eine neue: immer die aktuelle nachschlagen.
    const boss = () => this.fighters.find((x) => x.p.slot === this.bossSlot);
    const f = boss();
    if (!bossFx || !b || !f) { this.introPending = false; this.playStartEvents(); return; }
    const dur = introDuration({ short: this.cfg.short, reducedMotion: this.cfg.reducedMotion });
    bossFx.intro(b, f.p.name, dur, (ms) => {
      this.later(ms, () => {
        const g = boss();
        this.introPending = false;
        if (!g) return;
        if (this.motion) {
          g.node.setY(g.slot.y + 10 * g.slot.scale);
          this.tweens.add({ targets: g.node, alpha: 1, y: g.slot.y, duration: Math.max(300, dur * 0.22), ease: 'Cubic.easeOut' });
        } else {
          this.tweens.add({ targets: g.node, alpha: 1, duration: Math.max(200, dur * 0.4) });
        }
        g.figure?.play('cast');
      });
    });
    this.later(dur, () => {
      this.introPending = false;
      const g = boss();
      g?.node.setPosition(g.slot.x, g.slot.y).setAlpha(1);
      bossFx.sync(useCombat.getState().boss);
      this.playStartEvents();
    });
  }

  /** Ereignisse der Startantwort (round_start, essence_gain, draw …) abspielen, dann ist der Spieler am Zug. */
  private playStartEvents(): void {
    if (this.cfg.resume || this.skipStart) {
      this.skipStart = false;
      // Wiedereinstieg: alte Ereignisse nicht noch einmal abspielen.
      useCombat.getState().playbackDone(useCombat.getState().queue.length);
      this.ready = true;
      this.refreshFighters();
      return;
    }
    this.playQueue(this.cfg.view.round ?? 1);
  }

  /** Neue Ereignisse im Store (Antwort auf Wirken/Aussetzen/Tausch/Flucht) → abspielen. */
  private maybePlay(): void {
    if (!this.ready || this.playing || !this.sys.isActive()) return;
    const s = useCombat.getState();
    if (s.ui !== 'resolving') return;
    if (s.queue.length === 0) { s.playbackDone(0); this.refreshFighters(); return; }
    this.playQueue(null);
  }

  /**
   * Spielt die eingereihten Ereignisse; danach übernimmt der Store den Serverstand (playbackDone → choosing/result).
   * `announcedRound`: „Runde N“ zeigte schon das Übergangsbanner.
   */
  private playQueue(announcedRound: number | null): void {
    const store = useCombat.getState();
    const queue = store.queue;
    this.playing = true;
    this.playingCount = queue.length;
    const gen = ++this.playGen;
    const speed = this.speed;
    this.lastSpeed = speed;
    const short = speed === 'short';
    const finish = () => {
      if (!this.sys.isActive() || gen !== this.playGen) return;
      this.playing = false;
      this.ready = true;
      useCombat.getState().playbackDone(queue.length);
      if (useCombat.getState().ui === 'result') resultAudio(useCombat.getState().view);
      this.refreshFighters();
      // Während des Abspielens eingetroffene Ereignisse (z. B. verpasste Runden per `since`) folgen direkt; aus der
      // Eröffnung (`entering`) führt playbackDone selbst nach `resolving` (Befund Task 10, combatStore.test.ts).
      const after = useCombat.getState();
      if (after.queue.length > 0 && after.ui === 'choosing') after.setUi('resolving');
      this.maybePlay();
    };
    if (queue.length === 0) { finish(); return; }
    const youSlot = store.view?.you?.slot ?? null;
    const bySeq = new Map<number, CombatEvent>(queue.map((e) => [e.seq, e]));
    const plan = planPlayback(queue, {
      speed, profile: this.cfg.profile, reducedMotion: this.cfg.reducedMotion,
      choreos: loadChoreographies(reportChoreography), spellNames: spellNamesOf(store.view), youSlot,
      boss: this.bossFx ? store.boss : null,
    }).filter((it) => {
      const e = bySeq.get(it.seq);
      return !(announcedRound !== null && it.info && e?.type === 'round_start' && (typeof e.payload?.round === 'number' ? e.payload.round : e.round) === announcedRound);
    });
    this.runner.setCasts(castsOf(queue));
    this.runner.setEventTypes(eventTypesOf(queue));
    // Klang je Ereignis: erklingt mit seinem informationstragenden Element (Wirken am Gruppenbeginn, Treffer im
    // Treffermoment). `sfx`-Schritte der Choreografie ergänzen nur Klänge, die das Ereignis nicht schon spielt.
    const cues = cuesForEvents(queue, store.view);
    this.cues = cues;
    // Neue Karten kommen mit dem letzten eigenen Ziehen der Wiedergabe in die Hand, nicht erst nach dem ganzen Zug.
    const lastDraw = [...queue].reverse().find((e) => (e.type === 'draw' || e.type === 'mercy_draw') && e.payload?.slot === youSlot)?.seq ?? null;
    const heard = new Set<number>();
    for (const it of plan) {
      this.later(it.at, () => {
        if (gen !== this.playGen) return;
        if (it.info && !heard.has(it.seq)) { heard.add(it.seq); for (const key of cues.get(it.seq) ?? []) combatAudio.playCue(key); }
        const ev = bySeq.get(it.seq);
        if (ev?.type === 'cast' && !this.castLog.some((c) => c.seq === it.seq)) {
          this.castLog = [...this.castLog.slice(-19), { seq: it.seq, spell: String(ev.payload?.spell ?? ''), t: performance.now() }];
        }
        if (ev?.type === 'reaction' && !this.reactionLog.some((c) => c.seq === it.seq)) {
          this.reactionLog = [...this.reactionLog.slice(-19), { seq: it.seq, key: String(ev.payload?.key ?? ''), t: performance.now() }];
        }
        void this.runner.run(it);
        if (it.info && it.seq === lastDraw) useCombat.getState().revealHand();
        // LP im Namensschild folgen dem Wert aus der Payload (damage/heal tragen `hp`), keiner eigenen Rechnung.
        const slot = it.params.slot, hp = it.params.hp;
        if (it.info && typeof slot === 'number' && typeof hp === 'number') this.setPlateHp(slot, hp);
        // HUD gleichzeitig mit der Arena: der Store übernimmt LP-Stand und Statuschips aus demselben Ereignis.
        if (it.info) useCombat.getState().markPlayed(it.seq);
        // Bossbühne (Task 24): Hinweis aus dem Ereignis, Bossstand danach aus dem Store.
        const cue = it.info ? (it.params.boss as BossCue | undefined) : undefined;
        if (cue) {
          // Zeit bis zum nächsten Element: mit Haltezeit (Zwischenspiel, Beschwörung …) Abstand + Haltezeit, sonst die eigene Dauer.
          const hold = bossHold(cue, short);
          this.playBossCue(cue, hold > 0 ? hold + STAGGER[short ? 'short' : 'full'] : it.dur);
        }
        // Schildblase folgt den Schild-Ereignissen (an, gebrochen, abgelaufen).
        const shield = shieldChangeOf(it);
        if (shield) this.setShield(shield.slot, shield.on, shield.how);
      });
    }
    this.later(planDuration(plan), finish);
  }

  private playBossCue(cue: BossCue, dur: number): void {
    const s = useCombat.getState();
    if (!this.bossFx || !s.boss) return;
    // Beschwörung: der Store kennt den Kristall schon (markPlayed), die Arena stellt ihn jetzt auf.
    if (cue.kind === 'summon') this.ensureFighters(s.shown?.participants ?? []);
    this.bossFx.cue(cue, s.boss, dur);
    // Zersprungener Kristall: nach seinem Zerfall (Rig „dissolve“) samt Schatten und Schild ausblenden.
    if (cue.kind === 'crystal_down') {
      const f = this.fighters.find((x) => x.p.slot === cue.slot);
      if (f) this.vanish(f, Math.max(500, Math.min(900, dur * 0.6)));
    }
  }

  /** Unsichtbar zu halten: der Boss vor seinem Erwachen, besiegte Beschwörungen. */
  private hidden(f: Fighter): boolean {
    return (this.introPending && f.p.slot === this.bossSlot) || (f.p.kind === 'summon' && f.p.defeated);
  }

  private vanish(f: Fighter, delay: number): void {
    if (f.gone) return;
    f.gone = true;
    if (delay <= 0 || !this.motion) { this.later(Math.max(0, delay), () => f.node.setAlpha(0)); return; }
    this.tweens.add({ targets: f.node, alpha: 0, delay, duration: 320, ease: 'Sine.easeIn' });
  }

  private setShield(slot: number, on: boolean, how: 'add' | 'break' | 'expire' | 'sync'): void {
    if (on) this.shields.add(slot);
    else this.shields.delete(slot);
    this.effects.setShield(slot, on, how);
  }

  /** Namensschilder, Besiegte und Schildblasen nach dem Serverstand (CombatView). */
  private refreshFighters(): void {
    const parts = useCombat.getState().view?.participants ?? [];
    this.ensureFighters(parts);
    const shields = shieldSlotsOf(parts);
    for (const slot of [...this.shields]) if (!shields.has(slot)) this.setShield(slot, false, 'expire');
    for (const slot of shields) if (!this.shields.has(slot) || !this.effects.shieldSlots.includes(slot)) this.setShield(slot, true, 'sync');
    for (const f of this.fighters) {
      const p = parts.find((x) => x.slot === f.p.slot);
      if (!p) continue;
      f.p = p;
      f.plate.setText(this.plateText(p));
      if (f.figure) f.figure.settle(p);
      else f.body.setAlpha(p.defeated ? 0.35 : 1);
      if (p.kind === 'summon' && p.defeated) this.vanish(f, 0);
    }
    if (!this.introPending) this.bossFx?.sync(useCombat.getState().boss);
  }

  private setPlateHp(slot: number, hp: number): void {
    const f = this.fighters.find((x) => x.p.slot === slot);
    if (!f) return;
    f.p = { ...f.p, hp };
    f.plate.setText(this.plateText(f.p));
  }

  /** Bildschirmposition einer Figur in CSS-Pixeln der Seite (Zielmarker der Kampfoberfläche); null = unbekannt. */
  slotScreen(slot: number): { x: number; head: number; foot: number } | null {
    const f = this.fighters.find((x) => x.p.slot === slot);
    if (!f || !this.built) return null;
    const rect = this.game.canvas.getBoundingClientRect();
    const k = this.scale.width > 0 ? rect.width / this.scale.width : 1;
    return {
      x: rect.left + f.slot.x * k,
      head: rect.top + (f.slot.y + f.anchor) * k,
      foot: rect.top + f.slot.y * k,
    };
  }

  /** Echte Zeit (wie WorldScene.cutWait): auch bei pausierter Szene garantiert, beim Szenenende aufgeräumt. */
  private later(ms: number, fn: () => void): void {
    const id = window.setTimeout(() => { this.timers.delete(id); fn(); }, Math.max(0, ms));
    this.timers.add(id);
  }

  /* ------------------------------------------------------------ Effekte (arenaFx.ts) */

  private createEffects(): ArenaFx {
    const d = () => this.dpr;
    return new ArenaFx({
      scene: this, overlay: this.overlay, stage: () => this.stage, shade: this.shade,
      fighter: (slot) => {
        const f = this.fighters.find((x) => x.p.slot === slot);
        return f ? { x: f.node.x, y: f.node.y, anchor: f.anchor, body: f.body, team: f.team, scale: f.slot.scale } : null;
      },
      unit: () => this.slotFor(0, 0, 1).scale,
      hudBottom: () => hudBand(this.scale.width / d(), this.scale.height / d(), this.foeRows()).band * d(),
      cssPx: d,
      motion: this.motion,
      quality: this.cfg.profile === 'low' ? 'low' : 'high',
      colors: this.def.colors,
      later: (ms, fn) => this.later(ms, fn),
      sfx: (sound, seq) => {
        // Nur bekannte Cues, und nicht, wenn das Ereignis denselben Klang schon spielt.
        if (isCueKey(sound) && !(this.cues.get(seq) ?? []).includes(sound)) combatAudio.playCue(sound);
      },
      rigCue: (cue) => this.rigCue(cue),
      slots: () => this.fighters.filter((f) => f.node.visible && f.node.alpha > 0.05).map((f) => f.p.slot),
    });
  }

  private createBossFx(): BossFx {
    const d = () => this.dpr;
    return new BossFx({
      scene: this, stage: () => this.stage, overlay: this.overlay,
      fighter: (slot) => {
        const f = this.fighters.find((x) => x.p.slot === slot);
        return f ? { x: f.node.x, y: f.slot.y, anchor: f.anchor, node: f.node, scale: f.slot.scale } : null;
      },
      hudBottom: () => hudBand(this.scale.width / d(), this.scale.height / d(), this.foeRows()).band * d(),
      cssPx: d,
      motion: this.motion,
      low: this.cfg.profile === 'low',
      particles: this.cfg.graphics.particles,
      shake: this.cfg.graphics.cameraShake && this.motion,
      later: (ms, fn) => this.later(ms, fn),
      anim: (slot, anim) => this.fighters.find((x) => x.p.slot === slot)?.figure?.play(anim),
    });
  }

  rigCue(cue: RigCue): void {
    if (cue.kind === 'result') {
      for (const f of this.fighters) if (f.team === 0 && f.p.slot === this.cfg.view.you?.slot) f.figure?.play(cue.result);
      return;
    }
    const f = this.fighters.find((x) => x.p.slot === cue.slot);
    if (cue.kind === 'anim') f?.figure?.play(cue.anim);
    else f?.figure?.status(cue.key, cue.on);
  }
}
