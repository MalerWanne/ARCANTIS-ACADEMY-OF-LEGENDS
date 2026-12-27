// Zeichenmittel der Choreografie-Engine in Phaser (StepHost aus stepRunner.ts): Treffer-Rückmeldung (Zahlen, Krit,
// Statussymbole), Banner, Runenkreis, Geschoss, Strahl, Partikel, Fläche, Portal, Beschwörung, Bodeneffekt, Blitz,
// Abdunkeln, Wackeln, Zeitlupe, Kamerafokus und -zoom, Klang und Trefferzucken. Alles ist kurzlebig und wird hier
// verwaltet: clear() räumt bei einer Größenänderung (Neuaufbau der Arena) und beim Szenenende alles ab, damit keine
// stehengebliebenen Zahlen oder eine verschobene Kamera übrig bleiben. Gezeichnet wird nur, was der Schritt sagt.
import { safeTween } from './tweenSafety';
import Phaser from 'phaser';
import { SCHOOLS } from '@shared/data';
import { bannerX, clampLabelX, feedbackSide, labelSize, placeInColumn, type ColumnItem, type Feedback, type Tone } from './feedback';
import { iconTextureKey, STATUS_ICON_URLS } from './icons';
import type { Anchor, CameraMove, FxStyle, HitStyle, LightMood, MinorFx, Point, ShakePattern, StepHost, SummonSpec } from './stepRunner';
import { MinorSpellFx } from './spellFx';
import { SignatureFx, type SigKit } from './signatureFx';
import type { RigCue } from './playerBattleAnim';
import { RIG_UNITS, animDuration, createEnemyRig, rigTop, type EnemyAnim, type EnemyRig } from './enemyRig';
import { summonEmitPoint, summonRigDef } from './summonManifest';
import { ACTOR_BOX, smallFxBoost } from './layout';
import { SUMMON_ANIMS, type MinorStepKind } from './vfx/choreography';
import { shaftTexture } from './softTextures';

export const FONT_DISPLAY = "'Cinzel', Georgia, serif";
export const FONT_BODY = "'Alegreya Sans', 'Segoe UI', system-ui, sans-serif";

const TONE_COLOR: Record<Tone, string> = {
  essence: '#9ad8ff', hit: '#fff1cf', miss: '#c8c0d8', crit: '#ffd25a', damage: '#ff7a6a', heal: '#8ff0a0',
  absorb: '#a8d8ff', break: '#ffd0a0', resist: '#d0c8ff', status: '#f3d891', neutral: '#fff1cf',
};
const SIDE_TINT = { buff: 0x9ff0b0, debuff: 0xff9a8a } as const;
const hex = (c: string): number => parseInt(c.slice(1), 16);

/** Was die Szene der Effektschicht über eine Figur verrät (Leinwandpixel). */
export interface FxFighter {
  x: number;
  y: number;
  /** Anker über dem Kopf relativ zum Fußpunkt (negativ, unter der Kampfleiste). */
  anchor: number;
  body: Phaser.GameObjects.Container;
  team: 0 | 1;
  scale: number;
}

export interface ArenaFxDeps {
  scene: Phaser.Scene;
  /** Ebene über den Figuren (Zahlen, Geschosse, Blitz). */
  overlay: Phaser.GameObjects.Container;
  /** Bühne (Bodeneffekte hinter den Figuren). */
  stage: () => Phaser.GameObjects.Container;
  shade: Phaser.GameObjects.Rectangle;
  fighter: (slot: number) => FxFighter | null;
  /** Grundmaßstab in Leinwandpixeln (Figur vorn, Mannschaft mit einem Mitglied). */
  unit: () => number;
  /** Unterkante der Kampfleiste in Leinwandpixeln: keine Rückmeldung ragt darüber. */
  hudBottom: () => number;
  /** Leinwandpixel je CSS-Pixel (Mindestschriftgröße); fehlt = 1. */
  cssPx?: () => number;
  motion: boolean;
  /** Profil Niedrig: weniger Zungen/Splitter, keine Zierteile der Beschwörung, schlichte Schildblase. */
  quality?: 'low' | 'high';
  colors: { rune: string; accent: string; glow: string };
  later: (ms: number, fn: () => void) => void;
  /** Klang eines Cue-Schlüssels; false = unbekannter Schlüssel oder schon zu diesem Cast erklungen. */
  sfx: (sound: string, seq: number) => void;
  rigCue: (cue: RigCue) => void;
  /** Plätze aller Figuren (Flächenzauber: alle derselben Seite); fehlt = nur das Ziel. */
  slots?: () => number[];
}

/** Laufende Beschwörung eines Casts (Rig im Effektlayer, Maßstab k Leinwandpixel je Rig-Einheit). */
interface LiveSummon { rig: EnemyRig; holder: Phaser.GameObjects.Container; k: number; facing: 1 | -1 }

/** Schildblase über einer Figur (Zustandsanzeige, bleibt bis Bruch/Ablauf; siehe shieldState.ts). */
interface Bubble { root: Phaser.GameObjects.Container; body: Phaser.GameObjects.Container }

const ICE = 0xbfe8ff, ICE_DEEP = 0x6ac4f0;

export class ArenaFx implements StepHost {
  private readonly live = new Set<Phaser.GameObjects.GameObject>();
  /** Texte in der Überlagerung (Banner, Rückmeldungen), die über allen Effekten stehen. */
  private readonly labels = new Set<Phaser.GameObjects.GameObject>();
  private readonly summons = new Map<number, LiveSummon>();
  /** Zuletzt gezeigte Banner mit Figur („Besiegt“): Leinwand-x und Ende der Sichtbarkeit (performance.now). */
  private anchoredBanners: { x: number; until: number }[] = [];
  private readonly bubbles = new Map<number, Bubble>();
  private readonly lanes = new Map<number, { item: ColumnItem; until: number }[]>();
  private iconsRequested = false;
  /** Zähler der Kamerafokusse: nur der zuletzt begonnene löst am Ende die Kameragrenzen (überlappende Fokusse). */
  private focusGen = 0;
  /** Aufbau-Generation: clear() zählt hoch, verzögerte Schritte älterer Generationen verfallen. */
  private gen = 0;

  /** Zeichenmittel der Signaturzauber aus Teil D (signatureFx.ts). */
  private readonly sig: SignatureFx;
  /** Zeichenmittel der Grund-/Zweitzauber und Elementarreaktionen (Task 23, spellFx.ts). */
  private readonly minor: MinorSpellFx;

  constructor(private readonly d: ArenaFxDeps) {
    const kit: SigKit = {
      scene: d.scene, overlay: d.overlay, stage: d.stage, unit: d.unit, fxUnit: () => this.fxUnit(), hudBottom: d.hudBottom, fighter: d.fighter,
      color: (style, fallback) => this.color(style, fallback), track: (o, layer) => this.track(o, layer), ground: (o) => this.ground(o), later: (ms, fn) => this.later(ms, fn),
      motion: d.motion, low: d.quality === 'low',
      cameraBounds: (releaseAfter) => {
        const gen = ++this.focusGen;
        d.later(releaseAfter, () => { if (gen === this.focusGen) d.scene.cameras.main.removeBounds(); });
      },
    };
    this.sig = new SignatureFx(kit);
    this.minor = new MinorSpellFx(kit);
  }

  /** Lädt die Statussymbole als Texturen (fehlende Symbole: nur Text, keine Information geht verloren). */
  loadIcons(): void {
    if (this.iconsRequested) return;
    this.iconsRequested = true;
    const textures = this.d.scene.textures;
    for (const [icon, url] of Object.entries(STATUS_ICON_URLS)) {
      const key = iconTextureKey(icon);
      if (textures.exists(key)) continue;
      const img = new Image(64, 64);
      img.onload = () => { if (!textures.exists(key)) textures.addImage(key, img); };
      img.src = url;
    }
  }

  /** Räumt alle laufenden Effekte und Rückmeldungen ab und setzt Kamera, Abdunkeln und Zeitlupe zurück. */
  clear(): void {
    // Verzögerte Zeichen- und Kameraschritte gehören zum alten Aufbau: verwerfen (siehe later).
    this.gen++;
    for (const s of this.summons.values()) s.rig.destroy();
    this.summons.clear();
    // Schildblasen hängen an den Figuren: beim Neuaufbau setzt die Szene sie aus ihrem Zustand neu (setShield).
    for (const b of this.bubbles.values()) b.root.destroy();
    this.bubbles.clear();
    for (const o of this.live) o.destroy();
    this.live.clear();
    this.labels.clear();
    this.lanes.clear();
    const cam = this.d.scene.cameras?.main;
    if (cam) {
      cam.resetFX();
      cam.setZoom(1);
      cam.setRotation?.(0);
      cam.removeBounds?.();
      cam.centerOn(this.d.scene.scale.width / 2, this.d.scene.scale.height / 2);
    }
    this.d.scene.tweens.timeScale = 1;
    this.d.shade.setAlpha(0);
  }

  /** Bewegt laufende Beschwörungen (je Bild aus der Szene). */
  update(dtMs: number): void {
    for (const s of this.summons.values()) s.rig.update(dtMs);
  }

  /** Plätze mit sichtbarer Schildblase (Probe, Tests). */
  get shieldSlots(): number[] {
    return [...this.bubbles.keys()].sort((a, b) => a - b);
  }

  /** Anzahl laufender Beschwörungen (Probe). */
  get summonCount(): number {
    return this.summons.size;
  }

  /** Anzahl noch lebender Effektobjekte (Tests, Probe). */
  get liveCount(): number {
    return this.live.size;
  }

  /**
   * Hängt ein Effektobjekt an eine Ebene. Texte (Banner, Rückmeldungen; `label`) bleiben in der Überlagerung immer
   * oben: ein später erscheinendes Effektobjekt (Beschwörung, Atem) schiebt sich nicht über den Zaubernamen
   * (Gate-Review M3-C: Banner hinter dem Kopf des Feuerwyrms).
   */
  private track<T extends Phaser.GameObjects.GameObject>(o: T, layer: Phaser.GameObjects.Container, label = false): T {
    layer.add(o);
    this.live.add(o);
    if (label) this.labels.add(o);
    else if (layer === this.d.overlay) for (const l of this.labels) layer.bringToTop(l);
    o.once(Phaser.GameObjects.Events.DESTROY, () => { this.live.delete(o); this.labels.delete(o); });
    return o;
  }

  /**
   * Verzögerter Effekt- oder Kameraschritt, der nur im aktuellen Aufbau gilt: Nach clear() (Resize, Ausrichtungswechsel,
   * Szenenende) verfällt er, damit keine Kamerafahrt mit den alten Maßen nachläuft und nichts nach dem Abräumen zeichnet.
   */
  private later(ms: number, fn: () => void): void {
    const gen = this.gen;
    this.d.later(ms, () => { if (gen === this.gen) fn(); });
  }

  /** Auf die Bühne direkt unter die unterste Figur (über Hintergrund, Boden und Kampfkreis). */
  private ground<T extends Phaser.GameObjects.GameObject>(o: T): T {
    const stage = this.d.stage();
    this.track(o, stage);
    let idx = -1;
    for (const slot of this.d.slots?.() ?? []) {
      let n: Phaser.GameObjects.GameObject | null = this.d.fighter(slot)?.body ?? null;
      while (n && n.parentContainer && n.parentContainer !== stage) n = n.parentContainer;
      const i = n ? stage.getIndex(n) : -1;
      if (i >= 0 && (idx < 0 || i < idx)) idx = i;
    }
    if (idx >= 0) stage.moveTo(o, idx);
    return o;
  }

  /** Maßstab kleiner Zaubereffekte (Geschoss, Einschlag, Funken, Splitter): auf kleinen Querformaten größer, siehe smallFxBoost. */
  private fxUnit(): number {
    const px = this.d.cssPx?.() ?? 1;
    return this.d.unit() * smallFxBoost(this.d.scene.scale.height / (px > 0 ? px : 1));
  }

  private color(style: FxStyle, fallback: string): number {
    if (style.color) return hex(style.color);
    const school = style.school ? SCHOOLS.find((s) => s.key === style.school) : undefined;
    return hex(school?.colors[0] ?? fallback);
  }

  /* ------------------------------------------------------------ StepHost */

  slotPoint(slot: number, anchor: Anchor = 'head'): Point | null {
    const f = this.d.fighter(slot);
    if (!f) return null;
    const k = anchor === 'foot' ? 0 : anchor === 'center' ? 0.5 : anchor === 'upper' ? 0.72 : 1;
    const y = f.y + f.anchor * k;
    return { x: f.x, y };
  }

  center(): Point {
    return { x: this.d.scene.scale.width / 2, y: this.d.scene.scale.height * 0.5 };
  }

  feedback(fb: Feedback, at: Point | null, dur: number): void {
    if (at === null || fb.kind === 'banner') { this.banner(fb.text, dur); return; }
    const s = this.d.unit();
    const px = this.d.cssPx?.() ?? 1;
    const size = labelSize(fb, s, px);
    // Neben die Figur zur Arenamitte hin versetzt, nicht mitten auf den (getönten) Körper: lesbar vor Figur und Effekt.
    // Steht eine Beschwörung im Feld, weicht die Rückmeldung von ihr weg aus (nicht auf Atem oder Kopf des Wyrms).
    const owner = fb.slot === null ? null : this.d.fighter(fb.slot);
    const summonXs = [...this.summons.values()].map((m) => m.holder.x);
    const side = owner ? feedbackSide(owner.team, owner.x, summonXs) * ACTOR_BOX.w * 0.42 * owner.scale : 0;
    const container = this.d.scene.add.container(at.x + side, at.y);
    const label = this.d.scene.add.text(0, 0, fb.text, {
      fontFamily: FONT_DISPLAY, fontSize: `${size.font}px`, color: TONE_COLOR[fb.tone], stroke: '#0a0a16', strokeThickness: size.stroke,
      fontStyle: fb.strong || fb.kind === 'crit' ? 'bold' : 'normal',
    }).setOrigin(0.5, 1);
    // Schatten hebt die Zahl von der (getönten) Figur ab.
    label.setShadow?.(0, Math.round(2 * px), '#000000', Math.round(6 * px), true, true);
    container.add(label);
    let height = label.height;
    // Statussymbol links neben dem Text (wenn als Textur geladen); der Text allein trägt die Information.
    if (fb.icon !== null && this.d.scene.textures.exists(iconTextureKey(fb.icon))) {
      const iconSize = Math.round(size.font * 1.15);
      const icon = this.d.scene.add.image(-label.width / 2 - iconSize * 0.6, -label.height / 2, iconTextureKey(fb.icon)).setDisplaySize(iconSize, iconSize);
      if (fb.side) icon.setTint(SIDE_TINT[fb.side]);
      container.add(icon);
      container.x += iconSize * 0.3;
      height = Math.max(height, iconSize);
    }
    // Ganz auf der Leinwand (nach außen versetzte Rückmeldungen am Rand kleiner Bildschirme).
    container.x = clampLabelX(container.x, label.width + (fb.icon !== null ? label.height * 1.4 : 0), this.d.scene.scale.width, Math.round(6 * px));
    // Gleichzeitig stehende Rückmeldungen über derselben Figur bilden eine Spalte: jede unter der vorigen, nach
    // gemessener Höhe; die Spalte als Ganzes bleibt unter der Kampfleiste.
    const column = this.column(fb.slot ?? -1);
    const path = placeInColumn(column.map((c) => c.item), at.y, height, this.d.motion ? 40 * s : 0, this.d.hudBottom(), Math.round(4 * px));
    column.push({ item: { ...path, height }, until: performance.now() + Math.max(300, dur) });
    container.y = path.from;
    this.track(container, this.d.overlay, true);
    if (fb.strong && this.d.motion) {
      container.setScale(1.5);
      this.d.scene.tweens.add({ targets: container, scale: 1, duration: Math.min(220, dur / 3), ease: 'Back.easeOut' });
    }
    this.d.scene.tweens.add({
      targets: container, y: path.to, alpha: { from: 1, to: 0 }, duration: Math.max(300, dur), ease: 'Cubic.easeIn',
      onComplete: () => container.destroy(),
    });
  }

  /** Noch stehende Rückmeldungen über `slot` (abgelaufene fallen heraus). */
  private column(slot: number): { item: ColumnItem; until: number }[] {
    const now = performance.now();
    const list = (this.lanes.get(slot) ?? []).filter((c) => c.until > now);
    this.lanes.set(slot, list);
    return list;
  }

  banner(text: string, dur: number, x: number | null = null): void {
    const { width: w, height: h } = this.d.scene.scale;
    const s = this.d.unit();
    // Unter der oberen Kampfleiste der Oberfläche.
    const y = Math.max(h * 0.26, this.d.hudBottom() + 18 * s);
    const t = this.d.scene.add.text(w / 2, y, text, {
      fontFamily: FONT_DISPLAY, fontSize: `${Math.round(22 * s)}px`, color: '#f3d891', stroke: '#0a0a16', strokeThickness: Math.round(5 * s),
    }).setOrigin(0.5);
    // Banner mit Figur über deren Spalte; sonst die Mitte, außer dort steht eine Beschwörung oder ein solches Banner.
    const now = performance.now();
    this.anchoredBanners = this.anchoredBanners.filter((b) => b.until > now);
    const cx = x ?? bannerX(w, [...[...this.summons.values()].map((m) => m.holder.x), ...this.anchoredBanners.map((b) => b.x)]);
    t.setX(clampLabelX(cx, t.width, w, Math.round(6 * (this.d.cssPx?.() ?? 1))));
    if (x !== null) this.anchoredBanners.push({ x: t.x, until: now + Math.max(400, dur) + Math.max(0, dur - 300) });
    this.track(t, this.d.overlay, true);
    this.d.scene.tweens.add({ targets: t, alpha: { from: 1, to: 0 }, duration: Math.max(400, dur), delay: Math.max(0, dur - 300), onComplete: () => t.destroy() });
  }

  ring(at: Point, dur: number, scale: number, style: FxStyle): void {
    const s = this.d.unit();
    const g = this.d.scene.add.graphics({ x: at.x, y: at.y });
    const c = this.color(style, this.d.colors.rune);
    g.lineStyle(3 * s, c, 1).strokeEllipse(0, 0, 110 * s * scale, 38 * s * scale);
    g.lineStyle(1.5 * s, c, 0.7).strokeEllipse(0, 0, 84 * s * scale, 29 * s * scale);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      g.lineBetween(Math.cos(a) * 42 * s * scale, Math.sin(a) * 14.5 * s * scale, Math.cos(a) * 55 * s * scale, Math.sin(a) * 19 * s * scale);
    }
    g.setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
    this.track(g, this.d.stage());
    this.d.scene.tweens.add({ targets: g, alpha: { from: 0, to: 1 }, duration: Math.max(40, dur / 2), yoyo: true, onComplete: () => g.destroy() });
  }

  projectile(from: Point, to: Point, dur: number, style: FxStyle): void {
    const s = this.fxUnit();
    const c = this.color(style, this.d.colors.accent);
    const tex = this.tex(style);
    if (tex) { this.texturedProjectile(from, to, dur, tex, c, s); return; }
    const glow = this.d.scene.add.circle(from.x, from.y, 16 * s, c, 0.35).setBlendMode(Phaser.BlendModes.ADD);
    const dot = this.d.scene.add.circle(from.x, from.y, 8 * s, 0xffffff, 1).setBlendMode(Phaser.BlendModes.ADD);
    for (const o of [glow, dot]) {
      this.track(o, this.d.overlay);
      this.d.scene.tweens.add({ targets: o, x: to.x, y: to.y, duration: Math.max(80, dur), ease: 'Quad.easeIn', onComplete: () => o.destroy() });
    }
  }

  /** Gemalter Funke auf einem flachen Bogen, mit Lichthof und abfallender Glutspur (Spur nur ab Profil Hoch). */
  private texturedProjectile(from: Point, to: Point, dur: number, tex: string, color: number, s: number): void {
    const scene = this.d.scene;
    const t = Math.max(80, dur);
    const lift = this.d.motion ? Math.min(60 * s, Math.abs(to.x - from.x) * 0.18) : 0;
    const halo = scene.add.circle(from.x, from.y, 36 * s, color, 0.4).setBlendMode(Phaser.BlendModes.ADD);
    const core = scene.add.image(from.x, from.y, tex).setBlendMode(Phaser.BlendModes.ADD);
    core.setScale((62 * s) / Math.max(core.width, core.height, 1));
    this.track(halo, this.d.overlay);
    this.track(core, this.d.overlay);
    const trail = this.d.quality !== 'low' && this.d.motion;
    let last = 0;
    const state = { u: 0 };
    scene.tweens.add({
      targets: state, u: 1, duration: t, ease: 'Sine.easeIn',
      onUpdate: () => {
        const u = state.u;
        const x = from.x + (to.x - from.x) * u, y = from.y + (to.y - from.y) * u - Math.sin(u * Math.PI) * lift;
        halo.setPosition(x, y);
        core.setPosition(x, y).setRotation(u * 6);
        const now = scene.time.now;
        if (trail && now - last > 28) {
          last = now;
          const spark = scene.add.image(x, y, tex).setBlendMode(Phaser.BlendModes.ADD).setTint(color).setAlpha(0.8);
          spark.setScale(core.scaleX * 0.55);
          this.track(spark, this.d.overlay);
          scene.tweens.add({ targets: spark, alpha: 0, scale: 0, y: y + 8 * s, duration: 320, onComplete: () => spark.destroy() });
        }
      },
      onComplete: () => { halo.destroy(); core.destroy(); },
    });
  }

  /** Texturschlüssel eines gemalten Effekts, wenn geladen (sonst prozedural). */
  private tex(style: FxStyle): string | null {
    return style.texture && this.d.scene.textures.exists(style.texture) ? style.texture : null;
  }

  beam(from: Point, to: Point, dur: number, width: number, style: FxStyle): void {
    const s = this.d.unit();
    const c = this.color(style, this.d.colors.accent);
    const g = this.d.scene.add.graphics();
    g.lineStyle(width * s * 1.8, c, 0.35).lineBetween(from.x, from.y, to.x, to.y);
    g.lineStyle(width * s * 0.6, 0xffffff, 0.95).lineBetween(from.x, from.y, to.x, to.y);
    g.setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
    this.track(g, this.d.overlay);
    this.d.scene.tweens.add({ targets: g, alpha: { from: 0, to: 1 }, duration: Math.max(40, dur * 0.25), hold: Math.max(0, dur * 0.4), yoyo: true, onComplete: () => g.destroy() });
  }

  particles(at: Point, count: number, dur: number, style: FxStyle): void {
    const tex = this.tex(style);
    if (tex) {
      const s = this.fxUnit();
      const size = Math.max(1, ...[this.d.scene.textures.getFrame(tex)].map((f) => (f ? Math.max(f.width, f.height) : 1)));
      const k = (26 * s) / size;
      const em = this.d.scene.add.particles(at.x, at.y, tex, {
        speed: { min: 50 * s, max: 200 * s }, angle: { min: 180, max: 360 }, gravityY: -40 * s, lifespan: { min: dur * 0.5, max: dur },
        scale: { start: k, end: 0 }, alpha: { start: 1, end: 0 }, rotate: { min: 0, max: 360 }, blendMode: 'ADD', emitting: false,
      });
      this.track(em, this.d.overlay);
      em.explode(count);
      this.d.later(dur + 50, () => em.destroy());
      return;
    }
    if (!this.d.scene.textures.exists('battle:mote')) {
      // Ohne Partikeltextur: ein kurzer Lichtkranz statt der Funken.
      this.area(at, 50, dur, style);
      return;
    }
    const s = this.d.unit();
    const em = this.d.scene.add.particles(at.x, at.y, 'battle:mote', {
      speed: { min: 60 * s, max: 220 * s }, angle: { min: 0, max: 360 }, lifespan: { min: dur * 0.5, max: dur },
      scale: { start: 0.7 * s, end: 0 }, alpha: { start: 1, end: 0 }, tint: this.color(style, this.d.colors.accent),
      blendMode: 'ADD', emitting: false,
    });
    this.track(em, this.d.overlay);
    em.explode(count);
    this.d.later(dur + 50, () => em.destroy());
  }

  area(at: Point, radius: number, dur: number, style: FxStyle): void {
    const s = this.fxUnit();
    const c = this.color(style, this.d.colors.glow);
    const g = this.d.scene.add.ellipse(at.x, at.y, radius * 2 * s, radius * 0.7 * s, c, 0.45).setBlendMode(Phaser.BlendModes.ADD);
    g.setScale(this.d.motion ? 0.3 : 1).setAlpha(0.9);
    this.track(g, this.d.overlay);
    this.d.scene.tweens.add({ targets: g, scale: 1, alpha: 0, duration: Math.max(80, dur), ease: 'Cubic.easeOut', onComplete: () => g.destroy() });
  }

  portal(at: Point, dur: number, scale: number, style: FxStyle, flat = false): void {
    if (flat) { this.groundPortal(at, dur, scale, style); return; }
    const s = this.d.unit() * scale;
    const c = this.color(style, this.d.colors.rune);
    const g = this.d.scene.add.graphics({ x: at.x, y: at.y });
    g.fillStyle(0x0a0a16, 0.75).fillEllipse(0, 0, 70 * s, 100 * s);
    g.lineStyle(4 * s, c, 1).strokeEllipse(0, 0, 70 * s, 100 * s);
    g.lineStyle(2 * s, 0xffffff, 0.6).strokeEllipse(0, 0, 52 * s, 76 * s);
    g.setScale(0.05, 0.05);
    this.track(g, this.d.overlay);
    const open = Math.max(40, dur * 0.3);
    this.d.scene.tweens.add({ targets: g, scaleX: 1, scaleY: 1, duration: open, ease: 'Back.easeOut' });
    this.d.scene.tweens.add({ targets: g, scaleX: 0.05, scaleY: 0.05, alpha: 0, delay: Math.max(open, dur - open), duration: open, onComplete: () => g.destroy() });
  }

  /**
   * Glühendes Bodenportal (flach auf dem Kampfplatz): glühender Lichthof, dunkler Schlund mit Glutrand, zwei sich
   * gegenläufig drehende Runenringe (ab Hoch) und eine aufsteigende Lichtsäule. Öffnet von der Mitte, schließt am Ende.
   */
  private groundPortal(at: Point, dur: number, scale: number, style: FxStyle): void {
    const scene = this.d.scene;
    const s = this.d.unit() * scale;
    const c = this.color(style, this.d.colors.rune);
    const rx = 70 * s, ry = 20 * s;
    const root = scene.add.container(at.x, at.y);
    const halo = scene.add.ellipse(0, 0, rx * 2.9, ry * 3.1, c, 0.32).setBlendMode(Phaser.BlendModes.ADD);
    const pit = scene.add.ellipse(0, 0, rx * 2, ry * 2, 0x1a0602, 0.92);
    const rim = scene.add.graphics();
    rim.lineStyle(5 * s, c, 1).strokeEllipse(0, 0, rx * 2, ry * 2);
    rim.lineStyle(2 * s, 0xfff1cf, 0.9).strokeEllipse(0, 0, rx * 1.72, ry * 1.72);
    rim.setBlendMode(Phaser.BlendModes.ADD);
    const inner = scene.add.ellipse(0, 0, rx * 1.3, ry * 1.3, c, 0.55).setBlendMode(Phaser.BlendModes.ADD);
    root.add([halo, pit, inner, rim]);
    const fancy = this.d.quality !== 'low';
    if (fancy) {
      // Runenringe: flach gestauchte Kreise mit Strichrunen, drehen gegeneinander.
      for (const [r, dir] of [[1.25, 1], [0.95, -1]] as const) {
        const ring = scene.add.graphics();
        ring.lineStyle(1.6 * s, 0xffd98a, 0.85).strokeCircle(0, 0, rx * r);
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2;
          ring.lineBetween(Math.cos(a) * rx * (r - 0.08), Math.sin(a) * rx * (r - 0.08), Math.cos(a) * rx * (r + 0.06), Math.sin(a) * rx * (r + 0.06));
        }
        ring.setBlendMode(Phaser.BlendModes.ADD);
        // Gestaucht wird der Halter, gedreht der Ring darin: so dreht er flach auf dem Boden.
        root.add(scene.add.container(0, 0, [ring]).setScale(1, ry / rx));
        if (this.d.motion) scene.tweens.add({ targets: ring, rotation: dir * Math.PI, duration: Math.max(600, dur) });
      }
    }
    // Lichtsäule über dem Schlund (weiche Lichtbahn, unten hell, additiv): trägt das „Emporsteigen“.
    const up = shaftTexture(scene, true);
    const pillar = up ? scene.add.image(0, 0, up).setOrigin(0.5, 1).setTint(c).setAlpha(0.5) : scene.add.rectangle(0, 0, rx * 1.5, 220 * s, c, 0.22).setOrigin(0.5, 1);
    const core = up ? scene.add.image(0, 0, up).setOrigin(0.5, 1).setTint(0xfff1cf).setAlpha(0.4) : scene.add.rectangle(0, 0, rx * 0.6, 200 * s, 0xfff1cf, 0.18).setOrigin(0.5, 1);
    pillar.setDisplaySize(rx * 2.2, 240 * s).setBlendMode(Phaser.BlendModes.ADD);
    core.setDisplaySize(rx * 0.9, 210 * s).setBlendMode(Phaser.BlendModes.ADD);
    root.add([pillar, core]);
    this.track(root, this.d.stage());
    const open = Math.max(60, Math.min(500, dur * 0.25));
    root.setScale(this.d.motion ? 0.05 : 1, this.d.motion ? 0.2 : 1).setAlpha(this.d.motion ? 1 : 0);
    pillar.setScale(1, 0); core.setScale(1, 0);
    scene.tweens.add({ targets: root, scaleX: 1, scaleY: 1, alpha: 1, duration: open, ease: this.d.motion ? 'Back.easeOut' : 'Linear' });
    scene.tweens.add({ targets: [pillar, core], scaleY: 1, duration: open * 1.4, delay: open * 0.5, ease: 'Cubic.easeOut' });
    scene.tweens.add({ targets: [pillar, core], alpha: 0, duration: open * 2, delay: open * 2 });
    if (fancy && this.d.motion) safeTween(scene, { targets: [halo, inner], alpha: { from: 0.55, to: 0.25 }, duration: 260, yoyo: true, repeat: -1 });
    scene.tweens.add({
      targets: root, scaleX: this.d.motion ? 0.05 : 1, scaleY: this.d.motion ? 0.2 : 1, alpha: 0, delay: Math.max(open, dur - open), duration: open,
      ease: 'Cubic.easeIn', onComplete: () => root.destroy(),
    });
  }

  summonFx(at: Point, dur: number, style: FxStyle): void {
    const s = this.d.unit();
    const c = this.color(style, this.d.colors.glow);
    this.ring(at, dur, 1.2, style);
    const pillar = this.d.scene.add.rectangle(at.x, at.y, 46 * s, 160 * s, c, 0.5).setOrigin(0.5, 1).setBlendMode(Phaser.BlendModes.ADD);
    pillar.setScale(1, this.d.motion ? 0 : 1);
    this.track(pillar, this.d.overlay);
    this.d.scene.tweens.add({ targets: pillar, scaleY: 1, alpha: { from: 0.8, to: 0 }, duration: Math.max(80, dur), ease: 'Cubic.easeOut', onComplete: () => pillar.destroy() });
  }

  summonRig(seq: number, at: Point, dur: number, spec: SummonSpec, style: FxStyle): void {
    const def = summonRigDef(spec.rig);
    if (!def) { this.summonFx(at, dur, style); return; }
    this.summons.get(seq)?.rig.destroy();
    const scene = this.d.scene;
    const rig = createEnemyRig(scene, def, { reducedMotion: !this.d.motion, quality: this.d.quality ?? 'high' });
    if (rig.container.length === 0) { rig.destroy(); this.summonFx(at, dur, style); return; }
    const s = this.d.unit();
    // Größe: Figurengröße × Rig-Maßstab × spec.scale, aber nie über die Kampfleiste hinaus.
    let k = (ACTOR_BOX.h * s * (def.scale ?? 1) * spec.scale) / RIG_UNITS;
    const top = rigTop(def, this.d.quality ?? 'high');
    const room = at.y - this.d.hudBottom() - 6 * s;
    if (top > 0 && room > 0) k = Math.min(k, room / top);
    const holder = scene.add.container(at.x, at.y, [rig.container]);
    this.track(holder, this.d.overlay);
    rig.container.setScale(k * spec.facing, k);
    const live: LiveSummon = { rig, holder, k, facing: spec.facing };
    this.summons.set(seq, live);
    // Erscheinen (reduzierte Bewegung: nur Einblenden). rise: aus dem Bodenportal, von flach zu voller Größe (Wyrm);
    // ascend: schwer aus dem Eis empor, von unten heraufgeschoben (Titan); grow: aus den Wurzeln von klein zu groß
    // gewachsen, mit leichtem Wiegen (Wächter); reach: schnellt gestreckt aus dem Riss und federt zurück (Schattenhand);
    // descend: gleitet vom Himmel herab (Sonnenphönix); unfold: klappt im Takt aus einer Linie auf (Uhr).
    const rise = Math.max(0, spec.rise);
    if (rise > 0) {
      holder.setAlpha(0);
      const emerge = spec.emerge ?? 'rise';
      if (!this.d.motion) {
        scene.tweens.add({ targets: holder, alpha: 1, duration: rise, ease: 'Linear' });
      } else if (emerge === 'ascend') {
        const top = rigTop(def, this.d.quality ?? 'high') * k;
        holder.setScale(0.92, 0.55).setY(at.y + top * 0.35);
        scene.tweens.add({ targets: holder, alpha: 1, duration: rise * 0.25 });
        scene.tweens.add({ targets: holder, scaleX: 1, scaleY: 1, y: at.y, duration: rise, ease: 'Cubic.easeOut' });
      } else if (emerge === 'grow') {
        holder.setScale(0.12, 0.05);
        scene.tweens.add({ targets: holder, alpha: 1, duration: rise * 0.3 });
        scene.tweens.add({ targets: holder, scaleX: 1, scaleY: 1, duration: rise, ease: 'Sine.easeOut' });
        holder.setRotation(-0.04 * spec.facing);
        scene.tweens.add({ targets: holder, rotation: 0.03 * spec.facing, duration: rise * 0.5, yoyo: true, ease: 'Sine.easeInOut', onComplete: () => holder.setRotation(0) });
      } else if (emerge === 'descend') {
        // Gleitet aus dem Himmel herab und fängt sich mit einem Flügelschlag (Phönix).
        const top = rigTop(def, this.d.quality ?? 'high') * k;
        holder.setY(at.y - Math.max(top, room * 0.6)).setRotation(0.12 * spec.facing).setScale(0.85);
        scene.tweens.add({ targets: holder, alpha: 1, duration: rise * 0.3 });
        scene.tweens.add({ targets: holder, y: at.y, scaleX: 1, scaleY: 1, rotation: 0, duration: rise, ease: 'Back.easeOut', easeParams: [1.2] });
      } else if (emerge === 'unfold') {
        // Klappt aus einer waagerechten Linie auf und rastet im Takt ein (Uhr): drei harte Stufen statt Gleiten.
        holder.setScale(1, 0.04);
        scene.tweens.add({ targets: holder, alpha: 1, duration: rise * 0.2 });
        scene.tweens.add({ targets: holder, scaleY: 1, duration: rise, ease: 'Stepped', easeParams: [4] });
        scene.tweens.add({ targets: holder, scaleX: 1.06, duration: rise / 8, delay: rise, yoyo: true });
      } else if (emerge === 'reach') {
        holder.setScale(0.6, 0.05).setY(at.y + 12 * s);
        scene.tweens.add({ targets: holder, alpha: 1, duration: rise * 0.2 });
        scene.tweens.add({ targets: holder, scaleX: 1, scaleY: 1, y: at.y, duration: rise, ease: 'Back.easeOut', easeParams: [2.6] });
      } else {
        holder.setScale(0.7, 0.08).setY(at.y + 8 * s);
        scene.tweens.add({ targets: holder, alpha: 1, scaleX: 1, scaleY: 1, y: at.y, duration: rise, ease: 'Back.easeOut' });
      }
    }
    this.d.later(Math.max(0, dur), () => {
      if (this.summons.get(seq) === live) this.summons.delete(seq);
      rig.destroy();
      holder.destroy();
    });
  }

  summonAnim(seq: number, anim: string, dur: number): void {
    const live = this.summons.get(seq);
    if (!live || !(SUMMON_ANIMS as readonly string[]).includes(anim)) return;
    const a = anim as EnemyAnim;
    const natural = animDuration(live.rig.def, a);
    live.rig.play(a, { speed: dur > 0 && natural > 0 ? natural / dur : 1 });
  }

  summonPoint(seq: number, part: 'head' | 'body'): Point | null {
    const live = this.summons.get(seq);
    if (!live) return null;
    // Austrittspunkt (Maul, Faust, Hand) bzw. Leibmitte je Beschwörung (summonManifest.ts SUMMON_EMIT).
    const emit = summonEmitPoint(live.rig.def.key, part);
    const pose = live.rig.partPose(emit.part);
    if (!pose) return { x: live.holder.x, y: live.holder.y - 50 * live.k };
    const [mx, my] = emit.at;
    const cos = Math.cos(pose.rot), sin = Math.sin(pose.rot);
    const lx = pose.x + (mx * cos - my * sin) * pose.sx;
    const ly = pose.y + (mx * sin + my * cos) * pose.sy;
    return { x: live.holder.x + lx * live.k * live.facing * live.holder.scaleX, y: live.holder.y + ly * live.k * live.holder.scaleY };
  }

  breath(from: Point, to: Point, dur: number, width: number, style: FxStyle): void {
    const scene = this.d.scene;
    const s = this.d.unit();
    const c = this.color(style, this.d.colors.accent);
    const tex = this.tex(style) ?? (scene.textures.exists('fx:flame_tongue') ? 'fx:flame_tongue' : null);
    const ang = Math.atan2(to.y - from.y, to.x - from.x);
    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    if (!tex || dist < 1) { this.beam(from, to, dur, width, style); return; }
    // Glut am Maul und ein weicher, warmer Schein unter den Zungen (kein harter Lichtstrahl; trägt die Bahn auch auf Niedrig).
    const g = scene.add.graphics();
    g.lineStyle(width * s * 1.4, c, 0.22).lineBetween(from.x, from.y, to.x, to.y);
    g.lineStyle(width * s * 0.5, 0xffc070, 0.22).lineBetween(from.x, from.y, to.x, to.y);
    g.setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
    this.track(g, this.d.overlay);
    scene.tweens.add({ targets: g, alpha: { from: 0, to: 1 }, duration: Math.max(40, dur * 0.2), hold: Math.max(0, dur * 0.5), yoyo: true, onComplete: () => g.destroy() });
    if (scene.textures.exists('battle:mote')) {
      // Weicher Glutball am Maul (Lichtpunkt-Textur, keine harte Scheibe).
      const mouth = scene.add.image(from.x, from.y, 'battle:mote').setBlendMode(Phaser.BlendModes.ADD).setTint(0xffc070).setAlpha(0.9);
      const k = (width * s * 2.6) / 16;
      mouth.setScale(k * 0.3);
      this.track(mouth, this.d.overlay);
      scene.tweens.add({ targets: mouth, scale: k, duration: Math.max(40, dur * 0.15), hold: Math.max(0, dur * 0.6), yoyo: true, onComplete: () => mouth.destroy() });
    }
    // Gemalte Flammenzungen strömen vom Maul zum Ziel und wachsen dabei (Kopf der Zunge voran).
    const every = this.d.quality === 'low' ? 90 : 38;
    const travel = Math.max(120, Math.min(380, dur * 0.35));
    const n = Math.max(4, Math.floor(Math.max(0, dur - travel) / every) + 1);
    const frame = scene.textures.getFrame(tex);
    const texW = Math.max(1, frame?.width ?? 512);
    const full = Math.min(dist * 0.8, 260 * s) / texW;
    const normal = ang + Math.PI / 2;
    for (let i = 0; i < n; i++) {
      this.later(i * every, () => {
        const jitter = this.d.motion ? (Math.sin(i * 2.3) * width * 0.4) * s : 0;
        const tx = to.x + Math.cos(normal) * jitter, ty = to.y + Math.sin(normal) * jitter;
        const img = scene.add.image(from.x, from.y, tex).setFlipX(true).setRotation(ang).setBlendMode(Phaser.BlendModes.ADD).setOrigin(0.8, 0.5);
        img.setScale(full * 0.3, full * 0.45).setAlpha(1);
        if (i % 3 === 1) img.setTint(c);
        this.track(img, this.d.overlay);
        scene.tweens.add({ targets: img, x: tx, y: ty, scaleX: full, scaleY: full * 1.25, duration: travel, ease: 'Quad.easeIn' });
        scene.tweens.add({ targets: img, alpha: 0, duration: travel * 0.5, delay: travel * 0.75, onComplete: () => img.destroy() });
      });
    }
  }

  converge(at: Point, count: number, radius: number, dur: number, style: FxStyle): void {
    const scene = this.d.scene;
    const s = this.d.unit();
    const tex = this.tex(style) ?? (scene.textures.exists('fx:ice_shard') ? 'fx:ice_shard' : null);
    const c = style.color ? hex(style.color) : ICE;
    const frame = tex ? scene.textures.getFrame(tex) : null;
    // Splitterlänge nach dem Effektmaßstab (auf kleinen Querformaten größer), die Kuppel bleibt an der Figur.
    const len = 40 * this.fxUnit();
    const k = frame ? len / Math.max(1, frame.width) : 1;
    const rx = radius * 0.78 * s, ry = radius * s;
    const t = Math.max(80, dur);
    for (let i = 0; i < count; i++) {
      // Endlage auf der Kuppel (obere Hälfte und Flanken einer Ellipse um die Figur).
      const a = Math.PI * (0.95 + (1.1 * (i + 0.5)) / count);
      const ex = at.x + Math.cos(a) * rx, ey = at.y + Math.sin(a) * ry;
      const sx = at.x + Math.cos(a) * rx * 2.6, sy = at.y + Math.sin(a) * ry * 2.2;
      const rot = Math.atan2(at.y - ey, at.x - ex);
      const shard: Phaser.GameObjects.Image | Phaser.GameObjects.Ellipse = tex
        ? scene.add.image(this.d.motion ? sx : ex, this.d.motion ? sy : ey, tex).setRotation(rot).setScale(k * (0.75 + (i % 3) * 0.15))
        : scene.add.ellipse(this.d.motion ? sx : ex, this.d.motion ? sy : ey, 16 * s, 5 * s, c, 0.9).setRotation(rot);
      shard.setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
      this.track(shard, this.d.overlay);
      const delay = (i / count) * t * 0.25;
      scene.tweens.add({ targets: shard, x: ex, y: ey, alpha: 1, duration: t * 0.6, delay, ease: 'Cubic.easeIn' });
      scene.tweens.add({ targets: shard, alpha: 0, scale: shard.scale * 0.6, duration: t * 0.2, delay: t * 0.85 - 10, onComplete: () => shard.destroy() });
    }
    // Wo sich die Splitter treffen, blitzt die Kuppel kurz auf.
    const dome = scene.add.ellipse(at.x, at.y, rx * 2, ry * 2, c, 0.35).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
    this.track(dome, this.d.overlay);
    scene.tweens.add({ targets: dome, alpha: { from: 0, to: 0.8 }, duration: t * 0.12, delay: t * 0.78, yoyo: true, onComplete: () => dome.destroy() });
  }

  /**
   * Schildblase über einer Figur ein- (on) oder ausblenden. Zustandsanzeige: die Szene ruft das nur nach
   * Serverereignissen bzw. CombatView (shieldState.ts). Bruch zersplittert die Blase, Ablauf blendet sie aus.
   */
  setShield(slot: number, on: boolean, how: 'add' | 'break' | 'expire' | 'sync' = 'sync'): void {
    const existing = this.bubbles.get(slot);
    if (on) {
      if (existing && existing.root.active) return;
      const f = this.d.fighter(slot);
      if (!f) return;
      const b = this.makeBubble(f, how === 'add');
      this.bubbles.set(slot, b);
      return;
    }
    if (!existing) return;
    this.bubbles.delete(slot);
    const scene = this.d.scene;
    if (!existing.root.active) return;
    if (how === 'break' && this.d.motion) {
      const f = this.d.fighter(slot);
      if (f) this.shatter(existing, f);
      scene.tweens.add({ targets: existing.root, alpha: 0, scale: 1.12, duration: 180, onComplete: () => existing.root.destroy() });
    } else {
      scene.tweens.add({ targets: existing.root, alpha: 0, duration: how === 'sync' ? 1 : 420, onComplete: () => existing.root.destroy() });
    }
  }

  private makeBubble(f: FxFighter, animate: boolean): Bubble {
    const scene = this.d.scene;
    const h = Math.max(40, -f.anchor);
    const ry = h * 0.6, rx = Math.max(ry * 0.78, ACTOR_BOX.w * 0.6 * f.scale);
    const cy = -h * 0.5;
    const root = scene.add.container(0, cy);
    const body = scene.add.container(0, 0);
    const low = this.d.quality === 'low';
    const fill = scene.add.ellipse(0, 0, rx * 2, ry * 2, ICE, 0.12);
    const edge = scene.add.graphics();
    edge.lineStyle(Math.max(2, 3 * f.scale), ICE, 0.85).strokeEllipse(0, 0, rx * 2, ry * 2);
    // Glanzlicht oben links (Licht der Stilbibel kommt von oben links).
    edge.lineStyle(Math.max(2, 4 * f.scale), 0xffffff, 0.7).beginPath();
    edge.arc(0, 0, Math.min(rx, ry) * 0.82, Math.PI * 1.12, Math.PI * 1.42).strokePath();
    body.add([fill, edge]);
    if (!low) {
      // Facetten (zarte Kristallkanten) und ein additiver Schimmer, der langsam pulsiert.
      const facets = scene.add.graphics();
      facets.lineStyle(Math.max(1, 1.2 * f.scale), ICE_DEEP, 0.45);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        facets.lineBetween(Math.cos(a) * rx * 0.35, Math.sin(a) * ry * 0.35, Math.cos(a) * rx * 0.96, Math.sin(a) * ry * 0.96);
      }
      facets.strokeEllipse(0, 0, rx * 0.7, ry * 0.7);
      const glow = scene.add.ellipse(0, 0, rx * 2.15, ry * 2.1, ICE_DEEP, 0.18).setBlendMode(Phaser.BlendModes.ADD);
      body.addAt(glow, 0);
      body.add(facets);
      if (this.d.motion) safeTween(scene, { targets: glow, alpha: { from: 0.1, to: 0.3 }, duration: 1400, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }
    root.add(body);
    f.body.add(root);
    if (animate && this.d.motion) {
      root.setScale(0.6).setAlpha(0);
      scene.tweens.add({ targets: root, scale: 1, alpha: 1, duration: 260, ease: 'Back.easeOut' });
    } else if (animate) {
      root.setAlpha(0);
      scene.tweens.add({ targets: root, alpha: 1, duration: 200 });
    }
    return { root, body };
  }

  /** Splitter einer gebrochenen Schildblase (nur bei Bewegung). */
  private shatter(b: Bubble, f: FxFighter): void {
    const scene = this.d.scene;
    const s = f.scale;
    const n = this.d.quality === 'low' ? 4 : 9;
    const cx = f.x + b.root.x, cy = f.y + b.root.y;
    const tex = scene.textures.exists('fx:ice_shard') ? 'fx:ice_shard' : null;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const p: Phaser.GameObjects.Image | Phaser.GameObjects.Ellipse = tex
        ? scene.add.image(cx, cy, tex).setScale((26 * s) / 512).setRotation(a)
        : scene.add.ellipse(cx, cy, 14 * s, 4 * s, ICE, 0.9).setRotation(a);
      p.setBlendMode(Phaser.BlendModes.ADD);
      this.track(p, this.d.overlay);
      scene.tweens.add({ targets: p, x: cx + Math.cos(a) * 70 * s, y: cy + Math.sin(a) * 60 * s + 20 * s, alpha: 0, duration: 520, ease: 'Cubic.easeOut', onComplete: () => p.destroy() });
    }
  }

  groundEffect(at: Point, radius: number, dur: number, style: FxStyle): void {
    const s = this.fxUnit();
    const c = this.color(style, this.d.colors.glow);
    const g = this.d.scene.add.ellipse(at.x, at.y, radius * 2 * s, radius * 0.6 * s, c, 0.55).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
    this.track(g, this.d.stage());
    this.d.scene.tweens.add({ targets: g, alpha: { from: 0, to: 0.8 }, duration: Math.max(40, dur * 0.3), hold: Math.max(0, dur * 0.4), yoyo: true, onComplete: () => g.destroy() });
  }

  flash(dur: number, alpha: number, style: FxStyle): void {
    const { width: w, height: h } = this.d.scene.scale;
    const r = this.d.scene.add.rectangle(0, 0, w, h, style.color ? hex(style.color) : 0xffffff, 1).setOrigin(0).setAlpha(Math.min(0.6, alpha));
    this.track(r, this.d.overlay);
    this.d.scene.tweens.add({ targets: r, alpha: 0, duration: Math.max(60, dur), onComplete: () => r.destroy() });
  }

  shake(dur: number, intensity: number, pattern?: ShakePattern): void {
    if (pattern) { this.sig.shake(dur, intensity, pattern); return; }
    if (this.d.motion) this.d.scene.cameras.main.shake(dur, intensity);
  }

  darken(dur: number, alpha: number): void {
    this.d.scene.tweens.add({ targets: this.d.shade, alpha: Math.min(0.7, alpha), duration: Math.max(20, dur / 2), yoyo: true });
  }

  slowmo(dur: number, factor: number): void {
    // Nur sichtbare Bewegungen (Tweens) laufen langsamer; der Zeitplan der Ereignisse bleibt unverändert.
    if (!this.d.motion) return;
    const tweens = this.d.scene.tweens;
    tweens.timeScale = factor;
    this.d.later(dur, () => { tweens.timeScale = 1; });
  }

  cameraFocus(at: Point, dur: number): void {
    if (!this.d.motion) return;
    const cam = this.d.scene.cameras.main;
    const { width: w, height: h } = this.d.scene.scale;
    // Nur ein Stück zum Ziel hin, mit leichtem Heranzoomen: so bleibt der Bildausschnitt innerhalb der Arena (ohne Zoom
    // würde jede Verschiebung den leeren Rand neben dem Hintergrund zeigen).
    const z = Math.max(cam.zoom, 1.1);
    // Kameragrenzen = Bühne: während Zoom und Schwenk gleichzeitig laufen, hielte die Klemmung unten allein den
    // Ausschnitt nicht in der Arena (Gate-Aufnahme 1920×1080: dunkler Streifen rechts neben dem Hintergrund).
    cam.setBounds(0, 0, w, h);
    const hw = w / (2 * z), hh = h / (2 * z);
    const tx = Math.min(w - hw, Math.max(hw, w / 2 + (at.x - w / 2) * 0.25));
    const ty = Math.min(h - hh, Math.max(hh, h / 2 + (at.y - h / 2) * 0.25));
    const t = Math.max(60, dur * 0.35);
    cam.zoomTo(z, t, 'Sine.easeInOut', true);
    cam.pan(tx, ty, t, 'Sine.easeInOut', true);
    // Rückweg erst beim Auslösen messen und nach einem Neuaufbau (clear) verwerfen: sonst schwenkte die Kamera nach
    // einem Resize zur alten Mitte zurück und die Arena bliebe verschoben.
    this.later(Math.max(t, dur - t), () => { const sc = this.d.scene.scale; cam.pan(sc.width / 2, sc.height / 2, t, 'Sine.easeInOut', true); cam.zoomTo(1, t, 'Sine.easeInOut', true); });
    // Grenzen nach der Rückkehr wieder lösen (eine spätere Größenänderung soll keine alten Grenzen erben) – aber nur,
    // wenn inzwischen kein weiterer Fokus begonnen hat; sonst liefe dessen Zoom ohne Grenzen weiter.
    const gen = ++this.focusGen;
    this.d.later(Math.max(t, dur - t) + t + 20, () => { if (gen === this.focusGen) cam.removeBounds(); });
  }

  cameraZoom(dur: number, factor: number): void {
    if (!this.d.motion) return;
    const cam = this.d.scene.cameras.main;
    const t = Math.max(60, dur * 0.35);
    cam.zoomTo(factor, t, 'Sine.easeInOut', true);
    this.later(Math.max(t, dur - t), () => cam.zoomTo(1, t, 'Sine.easeInOut', true));
  }

  sfx(sound: string, seq: number): void {
    this.d.sfx(sound, seq);
  }

  hitReact(slot: number, dur: number, style?: HitStyle): void {
    if (style) { this.sig.hitReact(slot, dur, style); return; }
    const f = this.d.fighter(slot);
    if (!f) return;
    if (!this.d.motion) {
      this.d.scene.tweens.add({ targets: f.body, alpha: f.body.alpha * 0.5, duration: Math.max(20, dur / 2), yoyo: true });
      return;
    }
    const dx = (f.team === 0 ? -1 : 1) * 8 * f.scale;
    this.d.scene.tweens.add({ targets: f.body, x: dx, duration: Math.max(40, dur / 4), yoyo: true, repeat: 1, ease: 'Sine.easeInOut', onComplete: () => f.body.setX(0) });
  }

  /* ------------------------------------------------------------ Signaturzauber Teil D (signatureFx.ts) */

  light(mood: LightMood, dur: number, strength: number): void { this.sig.light(mood, dur, strength); }
  cameraPath(move: CameraMove, at: Point, dur: number): void { this.sig.cameraPath(move, at, dur); }
  iceFloor(at: Point, radius: number, dur: number, style: FxStyle): void { this.sig.iceFloor(at, radius, dur, style); }
  crystalSpikes(mode: 'erupt' | 'wave', from: Point, to: Point | null, count: number, dur: number, style: FxStyle): void { this.sig.crystalSpikes(mode, from, to, count, dur, style); }
  encase(slot: number, dur: number, style: FxStyle): void { this.sig.encase(slot, dur, style); }
  stormClouds(dur: number, count: number, style: FxStyle): void { this.sig.stormClouds(dur, count, style); }
  lightning(targets: Point[], dur: number, extra: number, style: FxStyle): void { this.sig.lightning(targets, dur, extra, style); }
  vortex(at: Point, radius: number, dur: number, count: number, style: FxStyle): void { this.sig.vortex(at, radius, dur, count, style); }
  roots(mode: 'weave' | 'bind', from: Point, targets: Point[], count: number, dur: number, style: FxStyle): void { this.sig.roots(mode, from, targets, count, dur, style); }
  lifeBloom(dur: number, count: number, style: FxStyle): void { this.sig.lifeBloom(dur, count, style); }
  voidRift(at: Point, dur: number, scale: number, style: FxStyle): void { this.sig.voidRift(at, dur, scale, style); }
  shadowTendrils(from: Point, targets: Point[], count: number, dur: number, style: FxStyle): void { this.sig.shadowTendrils(from, targets, count, dur, style); }
  sunRays(at: Point, count: number, dur: number, style: FxStyle): void { this.sig.celestial.sunRays(at, count, dur, style); }
  featherStorm(at: Point, count: number, dur: number, style: FxStyle): void { this.sig.celestial.featherStorm(at, count, dur, style); }
  sunDive(from: Point, to: Point, dur: number, width: number, style: FxStyle): void { this.sig.celestial.sunDive(from, to, dur, width, style); }
  sunHalo(slot: number, dur: number, style: FxStyle): void { this.sig.celestial.sunHalo(slot, dur, style); }
  cosmicRift(base: Point, lift: number, dur: number, scale: number, style: FxStyle): void { this.sig.astral.cosmicRift(base, lift, dur, scale, style); }
  constellation(points: Point[], dur: number, style: FxStyle): void { this.sig.astral.constellation(points, dur, style); }
  starFall(base: Point, lift: number, targets: Point[], count: number, dur: number, style: FxStyle): void { this.sig.astral.starFall(base, lift, targets, count, dur, style); }
  novaRing(points: Point[], radius: number, dur: number, style: FxStyle): void { this.sig.astral.novaRing(points, radius, dur, style); }
  gearDrift(dur: number, count: number, style: FxStyle): void { this.sig.chronos.gearDrift(dur, count, style); }
  timeShards(mode: 'drift' | 'burst', from: Point, to: Point | null, count: number, dur: number, style: FxStyle): void { this.sig.chronos.timeShards(mode, from, to, count, dur, style); }
  dialCrack(at: Point, radius: number, dur: number, style: FxStyle): void {
    // Steht die Uhr, folgen die Sprünge ihrem Zifferblatt (Größe aus dem Rig), sonst `radius` in Einheiten.
    const clock = [...this.summons.values()].reverse().find((l) => l.rig.def.key === 'giant_clock');
    const size = clock?.rig.def.parts.find((p) => p.id === 'dial')?.size;
    const px = clock && size ? (Math.min(size[0], size[1]) / 2) * clock.k * Math.abs(clock.holder.scaleX) : radius * this.d.unit();
    this.sig.chronos.dialCrack(at, px / this.d.unit(), dur, style);
  }

  /* ------------------------------------------------------------ Grund-/Zweitzauber, Reaktionen (spellFx.ts) */

  spellFx(kind: MinorStepKind, fx: MinorFx): void { this.minor.draw(kind, fx); }

  /** Lebende Figuren der Gegenseite von `slot` (Lebensfunke trifft alle Gegner, Wildfeuer springt auf alle). */
  foeSlots(slot: number): number[] {
    const own = this.d.fighter(slot);
    if (!own || !this.d.slots) return [];
    return this.d.slots().filter((s) => { const f = this.d.fighter(s); return f !== null && f.team !== own.team; });
  }

  /** Lebende Figuren derselben Seite wie `slot` (für Flächenzauber). */
  teamSlots(slot: number): number[] {
    const own = this.d.fighter(slot);
    if (!own || !this.d.slots) return [slot];
    return this.d.slots().filter((s) => this.d.fighter(s)?.team === own.team);
  }

  wait(ms: number): Promise<void> {
    return new Promise((resolve) => this.d.later(ms, resolve));
  }

  rigCue(cue: RigCue): void {
    this.d.rigCue(cue);
  }
}
