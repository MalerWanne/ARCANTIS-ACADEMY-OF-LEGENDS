// Arena-Szene: liegt über der Weltszene im selben Spiel. Spielt den Übergang (transition.ts), baut die Arena aus
// Texturen (assets.ts, prozeduraler Ersatz je fehlendem Bild) und stellt die Teilnehmer auf ihre Kampfpositionen
// (layout.ts). Angezeigt wird nur, was CombatView und die Ereignisse liefern; die Szene rechnet keine Werte.
import Phaser from 'phaser';
import type { SchoolKey } from '@shared/data';
import type { GraphicsProfile, ProfileParams } from '../state/graphicsProfile';
import { ARENAS, type ArenaDef, type ArenaKey } from './arenas';
import { loadBattleAssets, type TextureSource } from './assets';
import { ACTOR_BOX, fitFigure, hudBand, slotPosition, unstackPlates, type SlotPos } from './layout';
import { transitionDuration, transitionTimeline, type TransitionItem } from './transition';
import { StepRunner, castsOf, eventTypesOf, type Point, type StepHost, type Tone } from './stepRunner';
import { createFighterFigure, type FighterFigure } from './participantView';
import type { RigCue } from './playerBattleAnim';
import { planDuration, planPlayback } from './eventPlayer';
import { loadChoreographies } from './vfx/choreography';
import { useCombat } from './combatStore';
import { combatAudio, cuesForEvents, enterBattleAudio, leaveBattleAudio, resultAudio } from '../audio/combatAudio';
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
export interface BattleProbe { arena: ArenaKey; arenaName: string; ready: boolean; participants: { slot: number; team: string; name: string; x: number; y: number; visible: boolean }[]; missing: string[] }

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
}

const FONT_DISPLAY = "'Cinzel', Georgia, serif";
const FONT_BODY = "'Alegreya Sans', 'Segoe UI', system-ui, sans-serif";
const TONE_COLOR: Record<Tone, string> = {
  essence: '#9ad8ff', hit: '#fff1cf', miss: '#c8c0d8', crit: '#ffd25a', damage: '#ff7a6a', heal: '#8ff0a0',
  absorb: '#a8d8ff', break: '#ffd0a0', resist: '#d0c8ff', status: '#f3d891', neutral: '#fff1cf',
};
const hex = (c: string): number => parseInt(c.slice(1), 16);

export class BattleScene extends Phaser.Scene implements StepHost {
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
  /** Spielt gerade Ereignisse ab (Startantwort oder Antwort auf eine Aktion). */
  private playing = false;
  private unsubscribe: (() => void) | null = null;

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
  }

  create(): void {
    const { width: w, height: h } = this.scale;
    this.runner = new StepRunner(this, { cameraShake: this.cfg.graphics.cameraShake });
    this.fx = this.add.container(0, 0).setDepth(10);
    this.dim = this.add.rectangle(0, 0, w, h, hex(this.def.colors.skyTop), 1).setOrigin(0).setAlpha(0).setDepth(20);
    this.stage = this.add.container(0, 0).setDepth(30).setAlpha(0);
    this.shade = this.add.rectangle(0, 0, w, h, 0x000000, 1).setOrigin(0).setAlpha(0).setDepth(40);
    this.overlay = this.add.container(0, 0).setDepth(50);
    const enemies = (this.cfg.view.participants ?? []).flatMap((p) => (p.team === 'enemy' && p.enemyKey ? [p.enemyKey] : []));
    this.assets = loadBattleAssets(this.cfg.arena, { install: (key, src) => this.install(key, src) }, enemies)
      .then((res) => { this.missing = res.missing; })
      .catch(() => undefined)
      .then(() => { if (this.sys.isActive()) this.build(); });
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
    });
    this.runTransition(transitionTimeline({ short: this.cfg.short || !!this.cfg.resume, reducedMotion: this.cfg.reducedMotion || !!this.cfg.resume }));
  }

  /** Zustand für Tests (Phaser-frei auslesbar). */
  probe(): BattleProbe {
    return {
      arena: this.def.key, arenaName: this.def.name, ready: this.ready, missing: [...this.missing],
      participants: this.fighters.map((f) => ({ slot: f.p.slot, team: f.p.team, name: f.p.name, x: f.node.x, y: f.node.y, visible: f.node.visible && f.node.alpha > 0.5 && this.stage.alpha > 0.5 })),
    };
  }

  override update(_t: number, delta: number): void {
    for (const f of this.fighters) {
      f.figure?.update(delta);
      // Schilder folgen ihrer Figur (Gleiten, Einblenden), liegen aber über allen Figuren – kein Verdecken durch große Gegner.
      f.plate.setPosition(f.node.x, f.node.y + f.plateDy).setAlpha(f.node.alpha).setVisible(f.node.visible);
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
    const bg = this.textures.exists(`arena:${this.def.key}:backdrop`) ? this.add.image(w / 2, h / 2, `arena:${this.def.key}:backdrop`) : null;
    if (bg) bg.setScale(Math.max(w / bg.width, h / bg.height));
    else this.stage.add(this.add.rectangle(0, 0, w, h, hex(c.skyBottom)).setOrigin(0));
    if (bg) this.stage.add(bg);

    const floorKey = `arena:${this.def.key}:floor`;
    if (this.textures.exists(floorKey)) {
      const floor = this.add.image(w / 2, h * 0.6, floorKey);
      floor.setScale((w * 1.08) / floor.width);
      this.stage.add(floor);
    } else {
      this.stage.add(this.add.ellipse(w / 2, h * 0.6, w * 1.0, h * 0.42, hex(c.floor)));
    }

    // Kampfkreis flach auf dem Boden: Container gestaucht, darin dreht sich der Kreis.
    const circleKey = `arena:${this.def.key}:circle`;
    const ground = this.add.container(w / 2, h * 0.58).setScale(1, 0.36);
    if (this.textures.exists(circleKey)) {
      const glow = this.add.image(0, 0, circleKey).setTint(hex(c.glow)).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.35);
      const ring = this.add.image(0, 0, circleKey).setTint(hex(c.rune)).setAlpha(0.85);
      const size = Math.min(w * 0.62, h * 1.5);
      glow.setScale((size * 1.06) / glow.width);
      ring.setScale(size / ring.width);
      ground.add([glow, ring]);
      if (this.motion) {
        this.tweens.add({ targets: ring, angle: 360, duration: 48000, repeat: -1 });
        this.tweens.add({ targets: glow, angle: -360, duration: 64000, repeat: -1 });
        if (this.cfg.graphics.backgroundAnimation) this.tweens.add({ targets: glow, alpha: { from: 0.2, to: 0.5 }, duration: 1800, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      }
    }
    this.stage.add(ground);

    this.buildCrystals(w, h, s);
    this.buildMotes(w, h);

    // Teilnehmer
    // Nach einem Neuaufbau (Größenänderung) gilt der zuletzt angezeigte Stand, nicht der vom Kampfbeginn.
    const parts = [...(useCombat.getState().shown?.participants ?? this.cfg.view.participants ?? [])].sort((a, b) => a.slot - b.slot);
    const teams: [CombatParticipant[], CombatParticipant[]] = [parts.filter((p) => p.team === 'player'), parts.filter((p) => p.team !== 'player')];
    teams.forEach((list, t) => {
      // Index 0 = hinterste Figur; die eigene Figur (erste des Spielerteams) steht vorn.
      const ordered = [...list].reverse().slice(-4);
      ordered.forEach((p, i) => this.fighters.push(this.makeFighter(p, t as 0 | 1, i, ordered.length)));
    });
    this.fighters.sort((a, b) => a.slot.y - b.slot.y).forEach((f) => this.stage.add(f.node));
    // Gedeckelte Schilder benachbarter Figuren nicht übereinander, sondern untereinander.
    const ys = unstackPlates(this.fighters.map((f) => ({ x: f.slot.x, y: f.slot.y + f.plateDy, w: f.plate.width, h: f.plate.height })));
    this.fighters.forEach((f, i) => { f.plateDy = ys[i]! - f.slot.y; });
    for (const f of this.fighters) this.stage.add(f.plate.setPosition(f.node.x, f.node.y + f.plateDy));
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
      if (float) this.tweens.add({ targets: [glow, crystal], y: y - 10 * s, duration: 2200 + i * 260, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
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

  private makeFighter(p: CombatParticipant, team: 0 | 1, index: number, count: number): Fighter {
    const slot = this.slotFor(team, index, count);
    const node = this.add.container(slot.x, slot.y);
    const body = this.add.container(0, 0);
    const shadows = this.cfg.graphics.shadows;
    const shadow = this.add.ellipse(0, 0, ACTOR_BOX.w * slot.scale, ACTOR_BOX.w * slot.scale * 0.3, 0x000000, 0.5);
    let cast: Phaser.GameObjects.Ellipse | null = null;
    if (shadows !== 'blob') {
      // Schlagschatten weg vom Licht in der Arenamitte.
      const away = team === 0 ? -1 : 1;
      cast = this.add.ellipse(away * ACTOR_BOX.w * 0.5 * slot.scale, -2 * slot.scale, ACTOR_BOX.w * 1.4 * slot.scale, ACTOR_BOX.w * 0.24 * slot.scale, 0x000000, 0.28)
        .setAngle(away * -8);
    }
    node.add(cast ? [cast, shadow, body] : [shadow, body]);
    const d = this.dpr, css = { x: slot.x / d, y: slot.y / d, scale: slot.scale / d };
    const foes = (this.cfg.view.participants ?? []).filter((x) => x.team === 'enemy').length;
    const hud = hudBand(this.scale.width / d, this.scale.height / d, foes);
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
    // Einfach und robust: Arena neu aufbauen, Figuren direkt an ihren Plätzen (kein erneutes Gleiten).
    this.tweens.killAll();
    for (const f of this.fighters) f.figure?.destroy();
    this.fighters = [];
    this.stage.removeAll(true);
    this.built = false;
    this.build();
    this.stage.setAlpha(1);
  }

  /* ------------------------------------------------------------ Übergang */

  private runTransition(items: TransitionItem[]): void {
    for (const it of items) this.later(it.at, () => this.step(it));
    const end = transitionDuration(items);
    // Fertig, wenn Zeitplan abgelaufen UND Arena gebaut ist.
    const done = new Promise<void>((resolve) => this.later(end, resolve));
    void Promise.all([done, this.assets]).then(() => {
      if (!this.sys.isActive()) return;
      // Ohne Gleiten (reduzierte Bewegung, Wiedereinstieg): Figuren stehen schon.
      for (const f of this.fighters) f.node.setPosition(f.slot.x, f.slot.y).setAlpha(1);
      this.stage.setAlpha(1);
      this.dim.setAlpha(1);
      this.cfg.onCovered?.();
      this.fx.removeAll(true);
      this.later(900, () => this.hideBanner());
      this.playStartEvents();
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
            f.node.setPosition(glide ? f.slot.x + off : f.slot.x, f.slot.y).setAlpha(glide ? 0 : 1);
          }
          this.tweens.add({ targets: this.stage, alpha: 1, duration: it.dur, ease: 'Sine.easeOut' });
        });
        break;
      case 'glide':
        void this.assets.then(() => {
          if (!this.sys.isActive()) return;
          this.fighters.forEach((f, i) => {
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

  /** Ereignisse der Startantwort (round_start, essence_gain, draw …) abspielen, dann ist der Spieler am Zug. */
  private playStartEvents(): void {
    if (this.cfg.resume) {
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
    const finish = () => {
      if (!this.sys.isActive()) return;
      this.playing = false;
      this.ready = true;
      useCombat.getState().playbackDone(queue.length);
      if (useCombat.getState().ui === 'result') resultAudio(useCombat.getState().view);
      this.refreshFighters();
      // Während des Abspielens eingetroffene Ereignisse (z. B. verpasste Runden) folgen direkt.
      const after = useCombat.getState();
      if (after.queue.length > 0 && after.ui === 'choosing') after.setUi('resolving');
      this.maybePlay();
    };
    if (queue.length === 0) { finish(); return; }
    const spellNames: Record<string, string> = {};
    for (const c of Object.values(store.view?.cards ?? {})) spellNames[c.key] = c.name;
    const bySeq = new Map<number, CombatEvent>(queue.map((e) => [e.seq, e]));
    const plan = planPlayback(queue, {
      speed: this.cfg.short ? 'short' : 1, profile: this.cfg.profile, reducedMotion: this.cfg.reducedMotion,
      choreos: loadChoreographies(), spellNames,
    }).filter((it) => {
      const e = bySeq.get(it.seq);
      return !(announcedRound !== null && it.info && e?.type === 'round_start' && (typeof e.payload?.round === 'number' ? e.payload.round : e.round) === announcedRound);
    });
    this.runner.setCasts(castsOf(queue));
    this.runner.setEventTypes(eventTypesOf(queue));
    // Klang je Ereignis: erklingt mit seinem informationstragenden Element (Wirken am Gruppenbeginn, Treffer im
    // Treffermoment). Die Choreografieschritte `sfx` bleiben bis Task 13 stumm, damit nichts doppelt klingt.
    const cues = cuesForEvents(queue, store.view);
    for (const it of plan) {
      this.later(it.at, () => {
        if (it.info) for (const key of cues.get(it.seq) ?? []) combatAudio.playCue(key);
        void this.runner.run(it);
        // LP im Namensschild folgen dem Wert aus der Payload (damage/heal tragen `hp`), keiner eigenen Rechnung.
        const slot = it.params.slot, hp = it.params.hp;
        if (it.info && typeof slot === 'number' && typeof hp === 'number') this.setPlateHp(slot, hp);
      });
    }
    this.later(planDuration(plan), finish);
  }

  /** Namensschilder und Besiegte nach dem Serverstand (CombatView). */
  private refreshFighters(): void {
    const parts = useCombat.getState().view?.participants ?? [];
    for (const f of this.fighters) {
      const p = parts.find((x) => x.slot === f.p.slot);
      if (!p) continue;
      f.p = p;
      f.plate.setText(this.plateText(p));
      if (f.figure) f.figure.settle(p);
      else f.body.setAlpha(p.defeated ? 0.35 : 1);
    }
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

  /* ------------------------------------------------------------ StepHost (stepRunner.ts) */

  slotPoint(slot: number): Point | null {
    const f = this.fighters.find((x) => x.p.slot === slot);
    return f ? { x: f.node.x, y: f.node.y + f.anchor } : null;
  }

  floatText(at: Point, text: string, tone: Tone, dur: number): void {
    const s = this.slotFor(0, 0, 1).scale;
    const t = this.add.text(at.x, at.y, text, {
      fontFamily: FONT_DISPLAY, fontSize: `${Math.round((tone === 'damage' || tone === 'crit' ? 30 : 20) * s)}px`, color: TONE_COLOR[tone],
      stroke: '#0a0a16', strokeThickness: Math.round(5 * s),
    }).setOrigin(0.5, 1);
    this.overlay.add(t);
    this.tweens.add({ targets: t, y: at.y - (this.motion ? 36 * s : 0), alpha: { from: 1, to: 0 }, duration: Math.max(300, dur), ease: 'Cubic.easeOut', onComplete: () => t.destroy() });
  }

  banner(text: string, dur: number): void {
    const { width: w, height: h } = this.scale;
    const s = this.slotFor(0, 0, 1).scale;
    // Unter der oberen Kampfleiste (Teilnehmer, Timer) der Oberfläche.
    const t = this.add.text(w / 2, h * 0.26, text, {
      fontFamily: FONT_DISPLAY, fontSize: `${Math.round(22 * s)}px`, color: '#f3d891', stroke: '#0a0a16', strokeThickness: Math.round(5 * s),
    }).setOrigin(0.5);
    this.overlay.add(t);
    this.tweens.add({ targets: t, alpha: { from: 1, to: 0 }, duration: Math.max(400, dur), delay: Math.max(0, dur - 300), onComplete: () => t.destroy() });
  }

  ring(at: Point, dur: number, scale: number): void {
    const s = this.slotFor(0, 0, 1).scale;
    const g = this.add.graphics({ x: at.x, y: at.y + ACTOR_BOX.h * s });
    g.lineStyle(3 * s, hex(this.def.colors.rune), 1).strokeEllipse(0, 0, 110 * s * scale, 38 * s * scale);
    g.setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
    this.stage.add(g);
    this.tweens.add({ targets: g, alpha: { from: 0, to: 1 }, duration: dur / 2, yoyo: true, onComplete: () => g.destroy() });
  }

  projectile(from: Point, to: Point, dur: number): void {
    const s = this.slotFor(0, 0, 1).scale;
    const dot = this.add.circle(from.x, from.y + 50 * s, 9 * s, hex(this.def.colors.accent)).setBlendMode(Phaser.BlendModes.ADD);
    this.overlay.add(dot);
    this.tweens.add({ targets: dot, x: to.x, y: to.y + 50 * s, duration: Math.max(80, dur), ease: 'Quad.easeIn', onComplete: () => dot.destroy() });
  }

  flash(dur: number, alpha: number): void {
    const { width: w, height: h } = this.scale;
    const r = this.add.rectangle(0, 0, w, h, 0xffffff, 1).setOrigin(0).setAlpha(Math.min(0.6, alpha));
    this.overlay.add(r);
    this.tweens.add({ targets: r, alpha: 0, duration: Math.max(60, dur), onComplete: () => r.destroy() });
  }

  shake(dur: number, intensity: number): void {
    if (this.motion) this.cameras.main.shake(dur, intensity);
  }

  darken(dur: number, alpha: number): void {
    this.tweens.add({ targets: this.shade, alpha: Math.min(0.7, alpha), duration: dur / 2, yoyo: true });
  }

  hitReact(slot: number, dur: number): void {
    const f = this.fighters.find((x) => x.p.slot === slot);
    if (!f) return;
    if (!this.motion) {
      this.tweens.add({ targets: f.body, alpha: 0.5, duration: dur / 2, yoyo: true });
      return;
    }
    const dx = (f.team === 0 ? -1 : 1) * 8 * f.slot.scale;
    this.tweens.add({ targets: f.body, x: dx, duration: Math.max(40, dur / 4), yoyo: true, repeat: 1, ease: 'Sine.easeInOut', onComplete: () => f.body.setX(0) });
  }

  wait(ms: number): Promise<void> {
    return new Promise((resolve) => this.later(ms, resolve));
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
