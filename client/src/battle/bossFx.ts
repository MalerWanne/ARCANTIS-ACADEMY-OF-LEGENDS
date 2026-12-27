// Bossbühne (M3-C Task 24): Erwachen aus dem Bücherregal mit Titelband, großes Schulsiegel des Runenschilds (Phase 1),
// Kristallbeschwörung mit Verbindungsstrahl Kristall → Wächter (Phase 2), Phasen-Zwischenspiele mit Aura, Urteils-
// Zeichen mit Rundenzähler und Bruch beim Abbruch (Phase 3), Zerfall in Buchseiten. Alles prozedural gezeichnet.
// Gesteuert ausschließlich über Boss-Hinweise (bossStaging.ts) aus Serverereignissen bzw. den Bossstand aus
// CombatView – hier wird nichts entschieden und keine Zahl erfunden. Profil Niedrig: weniger Teile, keine Aura-
// Partikel; reduzierte Bewegung: nichts fliegt, dreht oder bebt, Formen blenden still ein und aus.
import Phaser from 'phaser';
import { safeTween } from './tweenSafety';
import { SCHOOLS } from '@shared/data';
import { FONT_BODY, FONT_DISPLAY } from './arenaFx';
import { judgmentIn, SHIELD_SIGIL, type BossCue, type BossShown } from './bossStaging';
import { drawSigil } from './spellFx';
import { rng } from './sigKit';

/** Was die Szene der Bossbühne über eine Figur verrät (Leinwandpixel; anchor negativ = Höhe bis über den Kopf). */
export interface BossFighter { x: number; y: number; anchor: number; node: Phaser.GameObjects.Container; scale: number }

export interface BossFxDeps {
  scene: Phaser.Scene;
  stage: () => Phaser.GameObjects.Container;
  overlay: Phaser.GameObjects.Container;
  fighter: (slot: number) => BossFighter | null;
  /** Unterkante der Kampfleiste in Leinwandpixeln. */
  hudBottom: () => number;
  /** Leinwandpixel je CSS-Pixel. */
  cssPx: () => number;
  motion: boolean;
  low: boolean;
  /** Partikelbudget des Grafikprofils (profileParams.particles). */
  particles: number;
  /** Kamerabeben erlaubt (Grafikprofil). */
  shake: boolean;
  later: (ms: number, fn: () => void) => void;
  /** Animation einer Figur (Rig): Wirken beim Zwischenspiel. */
  anim: (slot: number, anim: 'cast' | 'hit') => void;
}

/** Zustand für die Testschnittstelle: was die Bühne gerade zeigt. */
export interface BossFxProbe {
  shield: string | null;
  beams: number[];
  aura: number;
  judgement: string | null;
  intro: boolean;
  /** Zuletzt gezeigte Hinweise (Art, performance.now(), höchstens 40). */
  log: { kind: string; t: number }[];
}

const GOLD = 0xddb66b, GOLD_HOT = 0xffe7a8, CANDLE = 0xfff1cf, BEAM = 0xb48cff, BEAM_CORE = 0xf3eaff, PAGE = 0xeadcb8, INK = 0x0b1020;
const WOOD = 0x4a3020, WOOD_DARK = 0x24150e, WRATH = 0xff6a3a;
const BOOKS = [0x7a2e2a, 0x2f4a6e, 0x5b3a78, 0x3d5e3a, 0x8a6a2a, 0x6e2f50, 0x2e5e5e];
const hex = (c: string): number => parseInt(c.slice(1), 16);
const schoolColor = (school: string | null): number => hex(SCHOOLS.find((s) => s.key === school)?.colors[0] ?? '#DDB66B');

type Obj = Phaser.GameObjects.GameObject & { alpha: number; setAlpha(a: number): unknown; destroy(): void };

export class BossFx {
  private readonly live = new Set<Phaser.GameObjects.GameObject>();
  private gen = 0;
  private state: BossShown | null = null;
  private shield: { root: Phaser.GameObjects.Container; school: string } | null = null;
  private readonly beams = new Map<number, { g: Phaser.GameObjects.Graphics; born: number }>();
  private readonly pulses: { from: number; start: number; dur: number }[] = [];
  private aura: { root: Phaser.GameObjects.Container; phase: number } | null = null;
  private emblem: { root: Phaser.GameObjects.Container; num: Phaser.GameObjects.Text; label: Phaser.GameObjects.Text; ring: Phaser.GameObjects.Graphics } | null = null;
  private introRunning = false;
  private clock = 0;
  private logs: { kind: string; t: number }[] = [];

  constructor(private readonly d: BossFxDeps) {}

  /* ------------------------------------------------------------ Verwaltung */

  private track<T extends Phaser.GameObjects.GameObject>(o: T, layer: Phaser.GameObjects.Container = this.d.overlay): T {
    layer.add(o);
    this.live.add(o);
    o.once(Phaser.GameObjects.Events.DESTROY, () => this.live.delete(o));
    return o;
  }

  private later(ms: number, fn: () => void): void {
    const gen = this.gen;
    this.d.later(ms, () => { if (gen === this.gen) fn(); });
  }

  /** Jeder Tween der Bossbühne endet mit seinem Ziel (tweenSafety.ts; Schildring, Wappen, Aura laufen endlos). */
  private tw(cfg: Phaser.Types.Tweens.TweenBuilderConfig): void {
    safeTween(this.d.scene, cfg);
  }

  private fadeOut(o: Obj, dur: number, share = 0.3): void {
    const t = Math.max(60, dur * share);
    this.tw({ targets: o, alpha: 0, delay: Math.max(0, dur - t), duration: t, onComplete: () => o.destroy() });
  }

  private note(kind: string): void {
    this.logs = [...this.logs.slice(-39), { kind, t: performance.now() }];
  }

  /** Alles abräumen (Szenenende, Neuaufbau nach Größenänderung); danach stellt sync() den Dauerzustand wieder her. */
  clear(): void {
    this.gen++;
    for (const o of [...this.live]) o.destroy();
    this.live.clear();
    this.shield = null;
    this.beams.clear();
    this.pulses.length = 0;
    this.aura = null;
    this.emblem = null;
    this.introRunning = false;
  }

  probe(): BossFxProbe {
    return {
      shield: this.shield?.school ?? null, beams: [...this.beams.keys()].sort((a, b) => a - b), aura: this.aura?.phase ?? 0,
      judgement: this.emblem ? this.emblem.num.text : null, intro: this.introRunning, log: [...this.logs],
    };
  }

  /** Grundmaß: Höhe der Bossfigur in Leinwandpixeln (Fußpunkt bis Anker über dem Kopf). */
  private height(f: BossFighter): number {
    return Math.max(40 * this.d.cssPx(), -f.anchor);
  }

  private boss(): BossFighter | null {
    return this.state ? this.d.fighter(this.state.slot) : null;
  }

  private get budget(): number {
    if (!this.d.motion) return 0;
    return Math.max(4, Math.min(this.d.low ? 10 : 40, Math.floor(this.d.particles / 4)));
  }

  /* ------------------------------------------------------------ Dauerzustand */

  /** Dauerzustand nach dem Bossstand (ohne Übergänge): Schild, Strahlen, Aura, Urteils-Zeichen. */
  sync(state: BossShown | null): void {
    this.state = state;
    if (!state || state.defeated) {
      this.dropShield(false);
      for (const slot of [...this.beams.keys()]) this.dropBeam(slot, false);
      this.setAura(0);
      this.setEmblem(null, false);
      return;
    }
    if (state.shieldSchool !== (this.shield?.school ?? null)) this.setShield(state.shieldSchool, false);
    for (const slot of [...this.beams.keys()]) if (!state.crystals.includes(slot)) this.dropBeam(slot, false);
    for (const slot of state.crystals) if (!this.beams.has(slot)) this.addBeam(slot);
    this.setAura(state.phase >= 2 ? state.phase : 0);
    this.setEmblem(judgmentIn(state), false);
  }

  update(dtMs: number): void {
    this.clock += dtMs;
    const f = this.boss();
    if (!f) return;
    const H = this.height(f);
    if (this.shield) this.shield.root.setPosition(...this.shieldPos(f, H));
    if (this.emblem) this.emblem.root.setPosition(...this.emblemPos(f, H));
    if (this.aura) this.aura.root.setPosition(f.x, f.y);
    const chest = { x: f.x, y: f.y - H * 0.55 };
    const now = performance.now();
    for (const [slot, b] of this.beams) {
      const c = this.d.fighter(slot);
      if (!c) { b.g.clear(); continue; }
      const from = { x: c.x, y: c.y + c.anchor * 0.5 };
      this.drawBeam(b.g, from, chest, Math.min(1, (now - b.born) / 500), slot);
    }
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i]!;
      if (now - p.start > p.dur) this.pulses.splice(i, 1);
    }
  }

  private shieldPos(f: BossFighter, H: number): [number, number] {
    return [f.x - H * 0.34, f.y - H * 0.5];
  }

  private emblemPos(f: BossFighter, H: number): [number, number] {
    const R = this.emblemRadius(H);
    return [f.x - H * 0.42, Math.max(this.d.hudBottom() + R + 6 * this.d.cssPx(), f.y - H * 0.86)];
  }

  private emblemRadius(H: number): number {
    return Math.max(20 * this.d.cssPx(), H * 0.11);
  }

  /* ------------------------------------------------------------ Hinweise */

  /** Spielt einen Boss-Hinweis; `state` = Bossstand danach, `dur` = Zeit bis zum nächsten Element (Zwischenspiel). */
  cue(cue: BossCue, state: BossShown, dur: number): void {
    this.note(cue.kind);
    const before = this.state;
    this.state = state;
    switch (cue.kind) {
      case 'shield': this.setShield(cue.school, true); break;
      case 'absorb': this.absorbPulse(); break;
      case 'phase': this.interlude(cue, dur); break;
      case 'summon': this.summonCrystal(cue.slot, dur); break;
      case 'crystal_down': this.dropBeam(cue.slot, true); break;
      case 'beam_pulse': this.pulseBeam(cue.from); break;
      case 'round': this.setEmblem(judgmentIn(state), false); break;
      case 'judgement_announce': this.setEmblem(judgmentIn(state) ?? cue.inRounds, true); break;
      case 'judgement_strike': this.strikeEmblem(); break;
      case 'judgement_cancel': this.crackEmblem(); break;
      case 'boss_defeat': this.crumble(before ?? state, dur); break;
    }
  }

  /* ------------------------------------------------------------ Erwachen */

  /**
   * Erwachen aus dem Bücherregal: ein Regal steht am Platz des Bosses, bebt, die Augen glimmen auf, das Regal bricht
   * auseinander, Bücher und Seiten fallen, der Wächter tritt hervor; dann das Titelband mit seinem Namen (CombatView).
   * `reveal` blendet die Figur ein (Szene). Ohne Bewegung: Regal blendet aus, Figur ein, Band ein und aus.
   */
  intro(state: BossShown, name: string, dur: number, reveal: (ms: number) => void): void {
    this.state = state;
    const f = this.boss();
    this.note('intro');
    if (!f) { reveal(0); return; }
    this.introRunning = true;
    const k = dur / 3800;
    const H = this.height(f);
    const px = this.d.cssPx();
    const shelfW = H * 0.62, shelfH = H * 1.02;
    const halves: Phaser.GameObjects.Container[] = [];
    const stage = this.d.stage();
    for (const side of [-1, 1] as const) {
      const c = this.track(this.d.scene.add.container(f.x, f.y), stage);
      const g = this.d.scene.add.graphics();
      this.drawShelfHalf(g, side, shelfW, shelfH, px);
      c.add(g);
      // vor der (noch unsichtbaren) Figur
      stage.moveAbove(c, f.node);
      halves.push(c);
    }
    const eyes = this.track(this.d.scene.add.graphics({ x: f.x, y: f.y - shelfH * 0.86 }));
    eyes.fillStyle(GOLD_HOT, 1).fillCircle(-H * 0.035, 0, Math.max(2 * px, H * 0.014)).fillCircle(H * 0.035, 0, Math.max(2 * px, H * 0.014));
    eyes.fillStyle(GOLD, 0.35).fillCircle(-H * 0.035, 0, H * 0.04).fillCircle(H * 0.035, 0, H * 0.04);
    eyes.setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);

    if (!this.d.motion) {
      for (const c of halves) { c.setAlpha(1); this.tw({ targets: c, alpha: 0, duration: dur * 0.5, onComplete: () => c.destroy() }); }
      eyes.destroy();
      reveal(dur * 0.5);
      this.titleBand(name, dur, 0);
      this.later(dur, () => { this.introRunning = false; });
      return;
    }
    for (const c of halves) { c.setAlpha(0); this.tw({ targets: c, alpha: 1, duration: 700 * k, ease: 'Sine.easeOut' }); }
    // Beben des Regals
    this.tw({ targets: halves, x: f.x + 2.5 * px, duration: 70, yoyo: true, repeat: Math.max(1, Math.round((800 * k) / 140)), delay: 700 * k });
    this.dust({ x: f.x, y: f.y - shelfH * 0.95 }, shelfW, Math.round(this.budget * 0.5), 1400 * k, 700 * k);
    // Augen glimmen hinter den Büchern
    this.tw({ targets: eyes, alpha: 1, duration: 260 * k, delay: 1450 * k, yoyo: true, hold: 200 * k, onComplete: () => eyes.destroy() });
    // Regal bricht auseinander
    this.later(1750 * k, () => {
      if (this.d.shake) this.d.scene.cameras.main.shake(420 * k + 120, 0.006);
      halves.forEach((c, i) => {
        const side = i === 0 ? -1 : 1;
        this.tw({ targets: c, x: f.x + side * shelfW * 0.9, rotation: side * 0.32, alpha: 0, duration: 750 * k, ease: 'Cubic.easeIn', onComplete: () => c.destroy() });
      });
      this.fallingBooks(f, shelfW, shelfH, Math.max(4, Math.round(this.budget * 0.3)), 900 * k);
      this.pages({ x: f.x, y: f.y - H * 0.6 }, H, Math.max(6, Math.round(this.budget * 0.5)), 1500 * k, 0.6);
    });
    reveal(1750 * k);
    this.titleBand(name, 1700 * k, 2100 * k);
    this.later(dur, () => { this.introRunning = false; });
  }

  private drawShelfHalf(g: Phaser.GameObjects.Graphics, side: -1 | 1, w: number, h: number, px: number): void {
    const half = w / 2;
    const x0 = side < 0 ? -half : 0;
    const r = rng(side < 0 ? 11 : 23);
    g.fillStyle(WOOD_DARK, 1).fillRect(x0, -h, half, h);
    const frame = Math.max(3 * px, w * 0.06);
    const rows = 5;
    const inner = (h - frame * 2) / rows;
    for (let row = 0; row < rows; row++) {
      const y = -h + frame + row * inner;
      let x = x0 + (side < 0 ? frame : 0);
      const end = x0 + half - (side > 0 ? frame : 0);
      while (x < end - 2) {
        const bw = Math.min(end - x, inner * (0.14 + r() * 0.12));
        const bh = inner * (0.62 + r() * 0.3);
        g.fillStyle(BOOKS[Math.floor(r() * BOOKS.length)]!, 1).fillRect(x, y + inner - bh, bw - 1, bh);
        g.fillStyle(GOLD, 0.55).fillRect(x, y + inner - bh * 0.8, bw - 1, Math.max(1, px));
        x += bw;
      }
      g.fillStyle(WOOD, 1).fillRect(x0, y + inner - frame * 0.3, half, frame * 0.6);
    }
    g.fillStyle(WOOD, 1).fillRect(x0, -h, half, frame);
    if (side < 0) g.fillRect(x0, -h, frame, h); else g.fillRect(x0 + half - frame, -h, frame, h);
    // Krone des Regals
    g.fillStyle(GOLD, 0.9).fillTriangle(x0 + (side < 0 ? half * 0.2 : half * 0.8), -h - frame * 1.6, x0 + (side < 0 ? half * 0.05 : half * 0.65), -h, x0 + (side < 0 ? half * 0.35 : half * 0.95), -h);
    g.lineStyle(Math.max(1, px), INK, 0.6).strokeRect(x0, -h, half, h);
  }

  /** Titelband: dunkles Band mit goldenen Linien, Name des Bosses aus CombatView, darunter „Bosskampf“. */
  /**
   * Höhe der Bänder (Titel, Phase): Unterkante knapp über dem Hinweis der Kampfoberfläche (≈ 0,68–0,75 der Höhe auf
   * allen vier Viewports), sodass das Band höchstens die Beine des Bosses kreuzt. Nach Sichtung der Aufnahmen: ein Band auf
   * Kopfhöhe verdeckte den Wächter, eins unter seinen Füßen lag unter dem Hinweis „Der Zug wird ausgespielt …“.
   */
  private bandY(bandH: number): number {
    return this.d.scene.scale.height * 0.655 - bandH / 2;
  }

  private titleBand(name: string, dur: number, delay: number): void {
    const { width: w, height: h } = this.d.scene.scale;
    const px = this.d.cssPx();
    const bandH = Math.max(64 * px, h * 0.15);
    const y = this.bandY(bandH);
    const c = this.track(this.d.scene.add.container(w / 2, y));
    const bg = this.d.scene.add.rectangle(0, 0, w, bandH, INK, 0.78);
    const lines = this.d.scene.add.graphics();
    lines.lineStyle(Math.max(1.5, 2 * px), GOLD, 0.95).lineBetween(-w / 2, -bandH / 2, w / 2, -bandH / 2).lineBetween(-w / 2, bandH / 2, w / 2, bandH / 2);
    const title = this.d.scene.add.text(0, -bandH * 0.08, name, {
      fontFamily: FONT_DISPLAY, fontSize: `${Math.round(Math.max(22 * px, bandH * 0.42))}px`, color: '#f3d891', stroke: '#0a0a16', strokeThickness: Math.round(4 * px),
    }).setOrigin(0.5);
    const sub = this.d.scene.add.text(0, bandH * 0.3, 'Bosskampf', {
      fontFamily: FONT_BODY, fontSize: `${Math.round(Math.max(12 * px, bandH * 0.17))}px`, color: '#fff1cf', letterSpacing: Math.round(3 * px),
    }).setOrigin(0.5);
    c.add([bg, lines, title, sub]);
    c.setAlpha(0).setName('boss-title');
    if (this.d.motion) {
      title.setScale(1.15);
      this.tw({ targets: title, scale: 1, duration: Math.min(500, dur * 0.4), delay, ease: 'Cubic.easeOut' });
    }
    this.tw({ targets: c, alpha: 1, duration: Math.min(350, dur * 0.25), delay });
    this.tw({ targets: c, alpha: 0, duration: Math.min(450, dur * 0.3), delay: delay + dur * 0.7, onComplete: () => c.destroy() });
  }

  /* ------------------------------------------------------------ Runenschild */

  private setShield(school: string | null, animate: boolean): void {
    if (school === (this.shield?.school ?? null)) {
      if (animate && this.shield) this.absorbPulse();
      return;
    }
    this.dropShield(animate);
    if (school === null) return;
    const f = this.boss();
    if (!f) return;
    const H = this.height(f);
    // Groß vor dem Wächter, zwischen ihm und dem Spieler (nach Sichtung der Aufnahmen vergrößert: H·0,17 war zu klein).
    const R = Math.max(32 * this.d.cssPx(), H * 0.24);
    const color = schoolColor(school);
    const root = this.track(this.d.scene.add.container(...this.shieldPos(f, H)));
    root.setName(`boss-shield-${school}`);
    const glow = this.d.scene.add.ellipse(0, 0, R * 2.6, R * 2.6, color, 0.16).setBlendMode(Phaser.BlendModes.ADD);
    const ring = this.d.scene.add.graphics();
    ring.lineStyle(Math.max(2, R * 0.07), color, 0.95).strokeCircle(0, 0, R);
    ring.lineStyle(Math.max(1, R * 0.03), GOLD, 0.9).strokeCircle(0, 0, R * 0.84);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      ring.lineBetween(Math.cos(a) * R * 0.84, Math.sin(a) * R * 0.84, Math.cos(a) * R * (k % 3 === 0 ? 1.12 : 0.98), Math.sin(a) * R * (k % 3 === 0 ? 1.12 : 0.98));
    }
    const sigil = this.d.scene.add.graphics();
    sigil.fillStyle(INK, 0.55).fillCircle(0, 0, R * 0.78);
    sigil.lineStyle(Math.max(2, R * 0.07), CANDLE, 0.95);
    drawSigil(sigil, SHIELD_SIGIL[school] ?? 'spark', R * 0.55, color);
    ring.setBlendMode(Phaser.BlendModes.ADD);
    root.add([glow, ring, sigil]);
    this.shield = { root, school };
    if (this.d.motion) {
      this.tw({ targets: ring, angle: 360, duration: 16000, repeat: -1 });
      this.tw({ targets: glow, alpha: { from: 0.1, to: 0.26 }, duration: 1400, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }
    if (animate) {
      root.setAlpha(0).setScale(this.d.motion ? 0.3 : 1);
      this.tw({ targets: root, alpha: 1, scale: 1, duration: 520, ease: this.d.motion ? 'Back.easeOut' : 'Linear' });
      this.flashAt(root.x, root.y, R * 2.2, color, 420);
    }
  }

  private dropShield(animate: boolean): void {
    const s = this.shield;
    if (!s) return;
    this.shield = null;
    if (!animate) { s.root.destroy(); return; }
    const color = schoolColor(s.school);
    if (this.d.motion) {
      // Splitter fliegen auseinander
      const R = (s.root.getBounds().width || 60) / 2.6;
      for (let i = 0; i < (this.d.low ? 4 : 8); i++) {
        const a = (i / 8) * Math.PI * 2 + 0.3;
        const g = this.track(this.d.scene.add.graphics({ x: s.root.x, y: s.root.y }));
        g.fillStyle(color, 0.85).fillTriangle(0, -R * 0.22, R * 0.14, R * 0.18, -R * 0.14, R * 0.12).setBlendMode(Phaser.BlendModes.ADD);
        this.tw({ targets: g, x: s.root.x + Math.cos(a) * R * 1.6, y: s.root.y + Math.sin(a) * R * 1.6 + R * 0.6, rotation: a * 2, alpha: 0, duration: 650, ease: 'Cubic.easeOut', onComplete: () => g.destroy() });
      }
      this.tw({ targets: s.root, alpha: 0, scale: 1.3, duration: 360, onComplete: () => s.root.destroy() });
    } else {
      this.tw({ targets: s.root, alpha: 0, duration: 360, onComplete: () => s.root.destroy() });
    }
  }

  private absorbPulse(): void {
    const s = this.shield;
    if (!s) return;
    const R = Math.max(26 * this.d.cssPx(), (this.boss() ? this.height(this.boss()!) : 100) * 0.17);
    this.flashAt(s.root.x, s.root.y, R * 2.4, schoolColor(s.school), 380);
    if (this.d.motion) this.tw({ targets: s.root, scale: { from: 1.18, to: 1 }, duration: 320, ease: 'Back.easeOut' });
  }

  /* ------------------------------------------------------------ Kristalle und Strahl */

  private summonCrystal(slot: number, dur: number): void {
    const c = this.d.fighter(slot);
    if (!c) return;
    const px = this.d.cssPx();
    const H = Math.max(30 * px, -c.anchor);
    const t = Math.max(400, dur);
    // Runenkreis am Boden (Bühne, unter dem Kristall)
    const circle = this.track(this.d.scene.add.graphics({ x: c.x, y: c.y }), this.d.stage());
    this.d.stage().moveBelow<Phaser.GameObjects.GameObject>(circle, c.node);
    circle.lineStyle(Math.max(2, 3 * px), BEAM, 1).strokeEllipse(0, 0, H * 1.5, H * 0.5);
    circle.lineStyle(Math.max(1, 1.5 * px), GOLD, 0.9).strokeEllipse(0, 0, H * 1.15, H * 0.38);
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      circle.lineBetween(Math.cos(a) * H * 0.58, Math.sin(a) * H * 0.19, Math.cos(a) * H * 0.75, Math.sin(a) * H * 0.25);
    }
    circle.setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
    this.tw({ targets: circle, alpha: 1, duration: t * 0.2 });
    this.fadeOut(circle, t * 1.6, 0.4);
    // Lichtsäule
    const top = this.d.hudBottom();
    const col = this.track(this.d.scene.add.rectangle(c.x, top, H * 0.55, Math.max(20, c.y - top), BEAM, 0.35).setOrigin(0.5, 0).setBlendMode(Phaser.BlendModes.ADD));
    col.setAlpha(0);
    this.tw({ targets: col, alpha: 0.9, duration: t * 0.25, delay: t * 0.1, yoyo: true, hold: t * 0.15, onComplete: () => col.destroy() });
    // Kristall steigt aus dem Kreis empor
    c.node.setAlpha(0);
    if (this.d.motion) {
      const y = c.node.y;
      c.node.y = y + H * 0.35;
      this.tw({ targets: c.node, y, alpha: 1, duration: t * 0.55, delay: t * 0.2, ease: 'Back.easeOut' });
      this.dust({ x: c.x, y: c.y }, H, Math.round(this.budget * 0.3), t, t * 0.2);
    } else {
      this.tw({ targets: c.node, alpha: 1, duration: t * 0.5, delay: t * 0.2 });
    }
    this.later(t * 0.7, () => { if (this.state?.crystals.includes(slot)) this.addBeam(slot); });
  }

  private addBeam(slot: number): void {
    if (this.beams.has(slot)) return;
    const g = this.track(this.d.scene.add.graphics().setBlendMode(Phaser.BlendModes.ADD));
    g.setName(`boss-beam-${slot}`);
    this.beams.set(slot, { g, born: performance.now() });
  }

  private dropBeam(slot: number, animate: boolean): void {
    const b = this.beams.get(slot);
    if (!b) return;
    this.beams.delete(slot);
    if (!animate) { b.g.destroy(); return; }
    const c = this.d.fighter(slot);
    this.tw({ targets: b.g, alpha: 0, duration: 260, onComplete: () => b.g.destroy() });
    if (c) {
      const H = Math.max(30 * this.d.cssPx(), -c.anchor);
      this.flashAt(c.x, c.y + c.anchor * 0.5, H * 1.4, BEAM_CORE, 360);
      this.shards({ x: c.x, y: c.y + c.anchor * 0.5 }, H, this.d.low ? 4 : 9);
    }
  }

  private pulseBeam(from: number): void {
    if (!this.beams.has(from)) return;
    this.pulses.push({ from, start: performance.now(), dur: 650 });
    const f = this.boss();
    if (f) this.later(600, () => this.flashAt(f.x, f.y - this.height(f) * 0.55, this.height(f) * 0.5, 0x9ff0b0, 320));
  }

  private drawBeam(g: Phaser.GameObjects.Graphics, a: { x: number; y: number }, b: { x: number; y: number }, grow: number, slot: number): void {
    g.clear();
    const px = this.d.cssPx();
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const lift = dist * 0.18;
    const cx = (a.x + b.x) / 2, cy = Math.min(a.y, b.y) - lift;
    const pt = (t: number) => ({ x: (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * cx + t * t * b.x, y: (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * cy + t * t * b.y });
    const n = 16;
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i <= n; i++) pts.push(pt((i / n) * grow));
    const flick = this.d.motion ? 0.85 + 0.15 * Math.sin(this.clock / 90 + slot) : 1;
    for (const [w, c, al] of [[9, BEAM, 0.16], [4, BEAM, 0.45], [1.6, BEAM_CORE, 0.9]] as const) {
      g.lineStyle(Math.max(1, w * px), c, al * flick);
      g.beginPath();
      g.moveTo(pts[0]!.x, pts[0]!.y);
      for (const p of pts.slice(1)) g.lineTo(p.x, p.y);
      g.strokePath();
    }
    if (grow < 1) return;
    // Fließende Lichtpunkte vom Kristall zum Wächter (Kraftfluss), Heilpuls als großer Punkt.
    if (this.d.motion) {
      for (let k = 0; k < 3; k++) {
        const p = pt(((this.clock / 1100 + k / 3) % 1));
        g.fillStyle(BEAM_CORE, 0.9).fillCircle(p.x, p.y, 2.2 * px);
      }
    }
    const now = performance.now();
    for (const pulse of this.pulses) {
      if (pulse.from !== slot) continue;
      const t = Math.min(1, (now - pulse.start) / pulse.dur);
      const p = pt(this.d.motion ? t : 0.5);
      g.fillStyle(0x9ff0b0, 0.35).fillCircle(p.x, p.y, 9 * px);
      g.fillStyle(BEAM_CORE, 1).fillCircle(p.x, p.y, 4 * px);
    }
  }

  /* ------------------------------------------------------------ Phasen */

  private interlude(cue: Extract<BossCue, { kind: 'phase' }>, dur: number): void {
    const f = this.boss();
    const { width: w, height: h } = this.d.scene.scale;
    const px = this.d.cssPx();
    const t = Math.max(700, dur);
    const tone = cue.to >= 3 ? WRATH : BEAM;
    // Arena verdunkelt sich
    const shade = this.track(this.d.scene.add.rectangle(0, 0, w, h, 0x05060f, 1).setOrigin(0));
    shade.setAlpha(0);
    this.d.overlay.sendToBack(shade);
    this.tw({ targets: shade, alpha: 0.5, duration: t * 0.18, yoyo: true, hold: t * 0.55, onComplete: () => shade.destroy() });
    this.dropShield(true);
    if (f) {
      const H = this.height(f);
      const chest = { x: f.x, y: f.y - H * 0.55 };
      this.d.anim(this.state?.slot ?? -1, 'cast');
      this.flashAt(chest.x, chest.y, H * 1.1, tone, 600);
      // Druckwellen
      for (let i = 0; i < (this.d.motion ? 2 : 1); i++) {
        this.later(i * 240, () => {
          const ring = this.track(this.d.scene.add.graphics({ x: f.x, y: f.y - H * 0.1 })).setBlendMode(Phaser.BlendModes.ADD);
          ring.lineStyle(Math.max(2, 5 * px), tone, 0.9).strokeEllipse(0, 0, H * 0.8, H * 0.28);
          ring.lineStyle(Math.max(1, 2 * px), CANDLE, 0.9).strokeEllipse(0, 0, H * 0.8, H * 0.28);
          if (this.d.motion) this.tw({ targets: ring, scale: (w * 1.4) / (H * 0.8), alpha: 0, duration: 900, ease: 'Cubic.easeOut', onComplete: () => ring.destroy() });
          else { ring.setAlpha(0.8); this.fadeOut(ring, 700, 0.5); }
        });
      }
      if (this.d.shake) this.d.scene.cameras.main.shake(Math.min(700, t * 0.3), cue.to >= 3 ? 0.009 : 0.006);
      if (cue.to >= 3) this.pages(chest, H, Math.max(5, Math.round(this.budget * 0.4)), t * 0.7, 0.9);
    }
    this.setAura(cue.to);
    // Phasenband: „Phase N“ (phase_change.to) und der Phasenname aus der Payload.
    const bandH = Math.max(56 * px, h * 0.13);
    const y = this.bandY(bandH);
    const c = this.track(this.d.scene.add.container(w / 2, y));
    c.setName('boss-phase-band');
    const bg = this.d.scene.add.rectangle(0, 0, w, bandH, INK, 0.8);
    const lines = this.d.scene.add.graphics();
    lines.lineStyle(Math.max(1.5, 2 * px), tone, 0.95).lineBetween(-w / 2, -bandH / 2, w / 2, -bandH / 2).lineBetween(-w / 2, bandH / 2, w / 2, bandH / 2);
    const small = this.d.scene.add.text(0, -bandH * 0.24, `Phase ${cue.to}`, {
      fontFamily: FONT_BODY, fontSize: `${Math.round(Math.max(12 * px, bandH * 0.2))}px`, color: '#fff1cf', letterSpacing: Math.round(3 * px),
    }).setOrigin(0.5);
    const big = this.d.scene.add.text(0, bandH * 0.12, cue.name ?? `Phase ${cue.to}`, {
      fontFamily: FONT_DISPLAY, fontSize: `${Math.round(Math.max(20 * px, bandH * 0.4))}px`, color: cue.to >= 3 ? '#ffb08a' : '#d9c4ff', stroke: '#0a0a16', strokeThickness: Math.round(4 * px),
    }).setOrigin(0.5);
    c.add([bg, lines, small, big]);
    c.setAlpha(0);
    if (this.d.motion) { c.setScale(1, 0.2); this.tw({ targets: c, scaleY: 1, duration: 260, delay: t * 0.12, ease: 'Back.easeOut' }); }
    this.tw({ targets: c, alpha: 1, duration: 240, delay: t * 0.12 });
    this.tw({ targets: c, alpha: 0, duration: Math.min(400, t * 0.2), delay: t * 0.8, onComplete: () => c.destroy() });
  }

  /** Aura der Phase hinter dem Boss (Phase 2 violett, Phase 3 Zornglut mit aufsteigenden Funken); 0 = keine. */
  private setAura(phase: number): void {
    if ((this.aura?.phase ?? 0) === phase) return;
    const old = this.aura;
    this.aura = null;
    if (old) this.tw({ targets: old.root, alpha: 0, duration: 400, onComplete: () => old.root.destroy() });
    const f = this.boss();
    if (phase < 2 || !f) return;
    const H = this.height(f);
    const tone = phase >= 3 ? WRATH : BEAM;
    const stage = this.d.stage();
    const root = this.track(this.d.scene.add.container(f.x, f.y), stage);
    stage.moveBelow(root, f.node);
    root.setName(`boss-aura-${phase}`);
    const pool = this.d.scene.add.ellipse(0, 0, H * 0.95, H * 0.3, tone, 0.32).setBlendMode(Phaser.BlendModes.ADD);
    const halo = this.d.scene.add.ellipse(0, -H * 0.5, H * 0.75, H * 1.05, tone, phase >= 3 ? 0.2 : 0.14).setBlendMode(Phaser.BlendModes.ADD);
    root.add([pool, halo]);
    if (this.d.motion) {
      this.tw({ targets: [pool, halo], alpha: { from: 0.1, to: phase >= 3 ? 0.34 : 0.24 }, duration: phase >= 3 ? 700 : 1300, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      const n = phase >= 3 ? this.budget : Math.round(this.budget * 0.5);
      if (n > 0 && !this.d.low && this.d.scene.textures.exists('battle:mote')) {
        const em = this.d.scene.add.particles(0, 0, 'battle:mote', {
          x: { min: -H * 0.35, max: H * 0.35 }, y: { min: -H * 0.2, max: 0 }, lifespan: { min: 1200, max: 2000 },
          speedY: { min: -H * 0.5, max: -H * 0.25 }, speedX: { min: -12, max: 12 }, scale: { start: 0.5 * this.d.cssPx(), end: 0 },
          alpha: { start: 0.9, end: 0 }, tint: phase >= 3 ? [WRATH, GOLD_HOT] : [BEAM, BEAM_CORE], blendMode: 'ADD', frequency: 1600 / n, maxAliveParticles: n,
        });
        root.add(em);
      }
    }
    root.setAlpha(0);
    this.tw({ targets: root, alpha: 1, duration: 500 });
    this.aura = { root, phase };
  }

  /* ------------------------------------------------------------ Urteil */

  /** Urteils-Zeichen mit Rundenzähler (CombatView.boss.judgmentIn bzw. announce.inRounds); null = keins. */
  private setEmblem(inRounds: number | null, pulse: boolean): void {
    if (inRounds === null) {
      const e = this.emblem;
      this.emblem = null;
      if (e) this.tw({ targets: e.root, alpha: 0, duration: 300, onComplete: () => e.root.destroy() });
      return;
    }
    const f = this.boss();
    if (!f) return;
    const H = this.height(f);
    const px = this.d.cssPx();
    const R = this.emblemRadius(H);
    if (!this.emblem) {
      const root = this.track(this.d.scene.add.container(...this.emblemPos(f, H)));
      root.setName('boss-judgement');
      const glow = this.d.scene.add.ellipse(0, 0, R * 2.8, R * 2.8, GOLD, 0.18).setBlendMode(Phaser.BlendModes.ADD);
      const disc = this.d.scene.add.graphics();
      disc.fillStyle(INK, 0.85).fillCircle(0, 0, R);
      const ring = this.d.scene.add.graphics();
      ring.lineStyle(Math.max(2, R * 0.1), GOLD, 1).strokeCircle(0, 0, R);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        ring.fillStyle(GOLD_HOT, 1).fillTriangle(Math.cos(a) * R * 1.32, Math.sin(a) * R * 1.32, Math.cos(a + 0.12) * R * 1.02, Math.sin(a + 0.12) * R * 1.02, Math.cos(a - 0.12) * R * 1.02, Math.sin(a - 0.12) * R * 1.02);
      }
      const num = this.d.scene.add.text(0, -R * 0.06, '', {
        fontFamily: FONT_DISPLAY, fontSize: `${Math.round(Math.max(16 * px, R * 1.05))}px`, color: '#ffe7a8', stroke: '#0a0a16', strokeThickness: Math.round(3 * px),
      }).setOrigin(0.5);
      const label = this.d.scene.add.text(0, R * 1.55, '', {
        fontFamily: FONT_BODY, fontSize: `${Math.round(Math.max(12 * px, R * 0.42))}px`, color: '#fff1cf', stroke: '#0a0a16', strokeThickness: Math.round(3 * px),
      }).setOrigin(0.5);
      root.add([glow, disc, ring, num, label]);
      root.setAlpha(0);
      this.tw({ targets: root, alpha: 1, duration: 360 });
      if (this.d.motion) {
        this.tw({ targets: ring, angle: 360, duration: 12000, repeat: -1 });
        this.tw({ targets: glow, alpha: { from: 0.1, to: 0.3 }, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      }
      this.emblem = { root, num, label, ring };
    }
    const e = this.emblem;
    e.num.setText(inRounds <= 0 ? '!' : String(inRounds));
    e.label.setText(inRounds <= 0 ? 'Urteil diese Runde' : `Urteil in ${inRounds} ${inRounds === 1 ? 'Runde' : 'Runden'}`);
    if (pulse) {
      this.flashAt(e.root.x, e.root.y, R * 3, GOLD_HOT, 420);
      if (this.d.motion) this.tw({ targets: e.root, scale: { from: 1.35, to: 1 }, duration: 420, ease: 'Back.easeOut' });
    }
  }

  private strikeEmblem(): void {
    const e = this.emblem;
    this.emblem = null;
    if (!e) return;
    const R = e.root.getBounds().width / 2.8 || 30;
    this.flashAt(e.root.x, e.root.y, R * 4, GOLD_HOT, 500);
    if (this.d.motion) this.tw({ targets: e.root, scale: 1.8, alpha: 0, duration: 520, ease: 'Cubic.easeIn', onComplete: () => e.root.destroy() });
    else this.tw({ targets: e.root, alpha: 0, duration: 400, onComplete: () => e.root.destroy() });
  }

  /** Abbruch (Betäubung): Risse laufen über das Zeichen, es bricht in zwei Hälften und fällt. */
  private crackEmblem(): void {
    const e = this.emblem;
    this.emblem = null;
    if (!e) return;
    const R = Math.max(20 * this.d.cssPx(), (e.root.getBounds().width || 60) / 2.8);
    const crack = this.d.scene.add.graphics();
    crack.lineStyle(Math.max(2, R * 0.08), 0xffffff, 1);
    const r = rng(7);
    let x = -R * 0.1, y = -R * 1.05;
    crack.beginPath();
    crack.moveTo(x, y);
    while (y < R * 1.05) { y += R * 0.3; x += (r() - 0.5) * R * 0.4; crack.lineTo(x, y); }
    crack.strokePath();
    e.root.add(crack);
    e.label.setText('Urteil gebrochen');
    this.flashAt(e.root.x, e.root.y, R * 2.6, 0xffffff, 300);
    if (!this.d.motion) { this.tw({ targets: e.root, alpha: 0, duration: 500, delay: 500, onComplete: () => e.root.destroy() }); return; }
    this.later(380, () => {
      this.tw({ targets: e.root, y: e.root.y + R * 1.6, rotation: 0.5, alpha: 0, duration: 600, ease: 'Cubic.easeIn', onComplete: () => e.root.destroy() });
      this.shards({ x: e.root.x, y: e.root.y }, R * 2, this.d.low ? 4 : 8, GOLD);
    });
  }

  /* ------------------------------------------------------------ Niederlage */

  /** Der Wächter zerfällt zu Buchseiten: Seiten bersten aus seinem Körper und sinken flatternd zu Boden. */
  private crumble(state: BossShown, dur: number): void {
    const f = this.d.fighter(state.slot);
    this.dropShield(true);
    for (const slot of [...this.beams.keys()]) this.dropBeam(slot, true);
    this.setAura(0);
    this.setEmblem(null, false);
    if (!f) return;
    const H = this.height(f);
    const t = Math.max(900, dur);
    this.flashAt(f.x, f.y - H * 0.5, H * 1.2, GOLD_HOT, 500);
    const n = this.d.motion ? Math.max(10, Math.min(this.d.low ? 14 : 48, Math.floor(this.d.particles / 3))) : 10;
    this.pages({ x: f.x, y: f.y - H * 0.5 }, H, n, t, 1.2);
    this.dust({ x: f.x, y: f.y }, H * 0.8, Math.round(this.budget * 0.6), t, 200);
    if (this.d.shake) this.d.scene.cameras.main.shake(Math.min(600, t * 0.3), 0.007);
  }

  /* ------------------------------------------------------------ Bausteine */

  private flashAt(x: number, y: number, size: number, color: number, dur: number): void {
    const g = this.track(this.d.scene.add.ellipse(x, y, size, size, color, 0.55).setBlendMode(Phaser.BlendModes.ADD));
    if (this.d.motion) { g.setScale(0.5); this.tw({ targets: g, scale: 1.1, alpha: 0, duration: dur, ease: 'Cubic.easeOut', onComplete: () => g.destroy() }); }
    else this.fadeOut(g, dur, 0.6);
  }

  /** Buchseiten: kleine Blätter mit Zeilen, bersten um `at` (Streuung `spread` × H) und flattern zu Boden. */
  private pages(at: { x: number; y: number }, H: number, count: number, dur: number, spread: number): void {
    const px = this.d.cssPx();
    const r = rng(Math.round(at.x + at.y));
    const floorY = at.y + H * 0.5;
    for (let i = 0; i < count; i++) {
      const w = Math.max(6 * px, H * 0.05), h = w * 1.3;
      const g = this.track(this.d.scene.add.graphics({ x: at.x + (r() - 0.5) * H * 0.35, y: at.y + (r() - 0.5) * H * 0.6 }));
      g.fillStyle(PAGE, 1).fillRect(-w / 2, -h / 2, w, h);
      g.lineStyle(Math.max(1, 0.6 * px), 0x8a7a5a, 0.8);
      for (let l = 1; l < 4; l++) g.lineBetween(-w * 0.35, -h / 2 + (h * l) / 4, w * 0.35, -h / 2 + (h * l) / 4);
      g.setName('boss-page');
      if (!this.d.motion) { g.setAlpha(0); this.tw({ targets: g, alpha: 1, duration: dur * 0.2, yoyo: true, hold: dur * 0.4, onComplete: () => g.destroy() }); continue; }
      const a = r() * Math.PI * 2;
      const out = H * spread * (0.3 + r() * 0.5);
      const midX = g.x + Math.cos(a) * out, midY = g.y - Math.abs(Math.sin(a)) * out * 0.8;
      g.setRotation(r() * 6);
      this.tw({ targets: g, x: midX, y: midY, rotation: g.rotation + (r() - 0.5) * 6, duration: dur * 0.35, ease: 'Cubic.easeOut' });
      this.tw({
        targets: g, x: midX + (r() - 0.5) * H * 0.3, y: floorY - r() * H * 0.1, rotation: g.rotation + (r() - 0.5) * 8, scaleX: { from: 1, to: 0.4 },
        duration: dur * 0.65, delay: dur * 0.35, ease: 'Sine.easeIn', yoyo: false,
      });
      this.tw({ targets: g, alpha: 0, duration: dur * 0.25, delay: dur * 0.8, onComplete: () => g.destroy() });
    }
  }

  private fallingBooks(f: BossFighter, w: number, h: number, count: number, dur: number): void {
    const r = rng(5);
    for (let i = 0; i < count; i++) {
      const bw = w * (0.06 + r() * 0.05), bh = h * (0.12 + r() * 0.06);
      const b = this.track(this.d.scene.add.rectangle(f.x + (r() - 0.5) * w * 0.8, f.y - h * (0.3 + r() * 0.6), bw, bh, BOOKS[i % BOOKS.length]!, 1));
      b.setStrokeStyle(Math.max(1, this.d.cssPx()), GOLD, 0.6);
      this.tw({ targets: b, y: f.y - bh * 0.3, x: b.x + (r() - 0.5) * w * 0.6, rotation: (r() - 0.5) * 3, duration: dur * (0.6 + r() * 0.4), ease: 'Quad.easeIn' });
      this.tw({ targets: b, alpha: 0, duration: dur * 0.4, delay: dur, onComplete: () => b.destroy() });
    }
  }

  private dust(at: { x: number; y: number }, w: number, count: number, dur: number, delay: number): void {
    if (count <= 0 || !this.d.motion) return;
    const r = rng(Math.round(at.x));
    for (let i = 0; i < count; i++) {
      const m = this.track(this.d.scene.add.ellipse(at.x + (r() - 0.5) * w, at.y - r() * w * 0.2, 4 * this.d.cssPx(), 4 * this.d.cssPx(), CANDLE, 0.7));
      m.setAlpha(0);
      this.tw({ targets: m, alpha: 0.8, y: m.y - w * (0.2 + r() * 0.3), x: m.x + (r() - 0.5) * w * 0.3, duration: dur, delay: delay + r() * dur * 0.3, ease: 'Sine.easeOut' });
      this.tw({ targets: m, alpha: 0, duration: dur * 0.3, delay: delay + dur, onComplete: () => m.destroy() });
    }
  }

  private shards(at: { x: number; y: number }, H: number, count: number, color = BEAM): void {
    if (!this.d.motion) return;
    const r = rng(Math.round(at.y));
    for (let i = 0; i < count; i++) {
      const a = r() * Math.PI * 2;
      const g = this.track(this.d.scene.add.graphics({ x: at.x, y: at.y }));
      const s = H * 0.08;
      g.fillStyle(color, 0.95).fillTriangle(0, -s, s * 0.5, s * 0.6, -s * 0.5, s * 0.4).setBlendMode(Phaser.BlendModes.ADD);
      this.tw({ targets: g, x: at.x + Math.cos(a) * H * 0.7, y: at.y + Math.sin(a) * H * 0.4 + H * 0.4, rotation: a * 3, alpha: 0, duration: 700, ease: 'Cubic.easeOut', onComplete: () => g.destroy() });
    }
  }
}
