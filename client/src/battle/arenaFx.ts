// Zeichenmittel der Choreografie-Engine in Phaser (StepHost aus stepRunner.ts): Treffer-Rückmeldung (Zahlen, Krit,
// Statussymbole), Banner, Runenkreis, Geschoss, Strahl, Partikel, Fläche, Portal, Beschwörung, Bodeneffekt, Blitz,
// Abdunkeln, Wackeln, Zeitlupe, Kamerafokus und -zoom, Klang und Trefferzucken. Alles ist kurzlebig und wird hier
// verwaltet: clear() räumt bei einer Größenänderung (Neuaufbau der Arena) und beim Szenenende alles ab, damit keine
// stehengebliebenen Zahlen oder eine verschobene Kamera übrig bleiben. Gezeichnet wird nur, was der Schritt sagt.
import Phaser from 'phaser';
import { SCHOOLS } from '@shared/data';
import { labelSize, placeInColumn, type ColumnItem, type Feedback, type Tone } from './feedback';
import { iconTextureKey, STATUS_ICON_URLS } from './icons';
import type { Anchor, FxStyle, Point, StepHost } from './stepRunner';
import type { RigCue } from './playerBattleAnim';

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
  colors: { rune: string; accent: string; glow: string };
  later: (ms: number, fn: () => void) => void;
  /** Klang eines Cue-Schlüssels; false = unbekannter Schlüssel oder schon zu diesem Cast erklungen. */
  sfx: (sound: string, seq: number) => void;
  rigCue: (cue: RigCue) => void;
}

export class ArenaFx implements StepHost {
  private readonly live = new Set<Phaser.GameObjects.GameObject>();
  private readonly lanes = new Map<number, { item: ColumnItem; until: number }[]>();
  private iconsRequested = false;

  constructor(private readonly d: ArenaFxDeps) {}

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
    for (const o of this.live) o.destroy();
    this.live.clear();
    this.lanes.clear();
    const cam = this.d.scene.cameras?.main;
    if (cam) {
      cam.resetFX();
      cam.setZoom(1);
      cam.centerOn(this.d.scene.scale.width / 2, this.d.scene.scale.height / 2);
    }
    this.d.scene.tweens.timeScale = 1;
    this.d.shade.setAlpha(0);
  }

  /** Anzahl noch lebender Effektobjekte (Tests, Probe). */
  get liveCount(): number {
    return this.live.size;
  }

  private track<T extends Phaser.GameObjects.GameObject>(o: T, layer: Phaser.GameObjects.Container): T {
    layer.add(o);
    this.live.add(o);
    o.once(Phaser.GameObjects.Events.DESTROY, () => this.live.delete(o));
    return o;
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
    const container = this.d.scene.add.container(at.x, at.y);
    const label = this.d.scene.add.text(0, 0, fb.text, {
      fontFamily: FONT_DISPLAY, fontSize: `${size.font}px`, color: TONE_COLOR[fb.tone], stroke: '#0a0a16', strokeThickness: size.stroke,
      fontStyle: fb.strong || fb.kind === 'crit' ? 'bold' : 'normal',
    }).setOrigin(0.5, 1);
    // Schatten hebt die Zahl von der (getönten) Figur ab.
    label.setShadow?.(0, Math.round(2 * px), '#000000', Math.round(4 * px), true, true);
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
    // Gleichzeitig stehende Rückmeldungen über derselben Figur bilden eine Spalte: jede unter der vorigen, nach
    // gemessener Höhe; die Spalte als Ganzes bleibt unter der Kampfleiste.
    const column = this.column(fb.slot ?? -1);
    const path = placeInColumn(column.map((c) => c.item), at.y, height, this.d.motion ? 40 * s : 0, this.d.hudBottom(), Math.round(4 * px));
    column.push({ item: { ...path, height }, until: performance.now() + Math.max(300, dur) });
    container.y = path.from;
    this.track(container, this.d.overlay);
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

  banner(text: string, dur: number): void {
    const { width: w, height: h } = this.d.scene.scale;
    const s = this.d.unit();
    // Unter der oberen Kampfleiste der Oberfläche.
    const y = Math.max(h * 0.26, this.d.hudBottom() + 18 * s);
    const t = this.d.scene.add.text(w / 2, y, text, {
      fontFamily: FONT_DISPLAY, fontSize: `${Math.round(22 * s)}px`, color: '#f3d891', stroke: '#0a0a16', strokeThickness: Math.round(5 * s),
    }).setOrigin(0.5);
    this.track(t, this.d.overlay);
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
    const s = this.d.unit();
    const c = this.color(style, this.d.colors.accent);
    const glow = this.d.scene.add.circle(from.x, from.y, 16 * s, c, 0.35).setBlendMode(Phaser.BlendModes.ADD);
    const dot = this.d.scene.add.circle(from.x, from.y, 8 * s, 0xffffff, 1).setBlendMode(Phaser.BlendModes.ADD);
    for (const o of [glow, dot]) {
      this.track(o, this.d.overlay);
      this.d.scene.tweens.add({ targets: o, x: to.x, y: to.y, duration: Math.max(80, dur), ease: 'Quad.easeIn', onComplete: () => o.destroy() });
    }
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
    const s = this.d.unit();
    const c = this.color(style, this.d.colors.glow);
    const g = this.d.scene.add.ellipse(at.x, at.y, radius * 2 * s, radius * 0.7 * s, c, 0.45).setBlendMode(Phaser.BlendModes.ADD);
    g.setScale(this.d.motion ? 0.3 : 1).setAlpha(0.9);
    this.track(g, this.d.overlay);
    this.d.scene.tweens.add({ targets: g, scale: 1, alpha: 0, duration: Math.max(80, dur), ease: 'Cubic.easeOut', onComplete: () => g.destroy() });
  }

  portal(at: Point, dur: number, scale: number, style: FxStyle): void {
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

  summonFx(at: Point, dur: number, style: FxStyle): void {
    const s = this.d.unit();
    const c = this.color(style, this.d.colors.glow);
    this.ring(at, dur, 1.2, style);
    const pillar = this.d.scene.add.rectangle(at.x, at.y, 46 * s, 160 * s, c, 0.5).setOrigin(0.5, 1).setBlendMode(Phaser.BlendModes.ADD);
    pillar.setScale(1, this.d.motion ? 0 : 1);
    this.track(pillar, this.d.overlay);
    this.d.scene.tweens.add({ targets: pillar, scaleY: 1, alpha: { from: 0.8, to: 0 }, duration: Math.max(80, dur), ease: 'Cubic.easeOut', onComplete: () => pillar.destroy() });
  }

  groundEffect(at: Point, radius: number, dur: number, style: FxStyle): void {
    const s = this.d.unit();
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

  shake(dur: number, intensity: number): void {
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
    // Nur ein Stück zum Ziel hin (Bildmitte bleibt in der Nähe, nichts verschwindet aus dem Bild).
    const tx = w / 2 + (at.x - w / 2) * 0.25, ty = h / 2 + (at.y - h / 2) * 0.25;
    const t = Math.max(60, dur * 0.35);
    cam.pan(tx, ty, t, 'Sine.easeInOut', true);
    this.d.later(Math.max(t, dur - t), () => cam.pan(w / 2, h / 2, t, 'Sine.easeInOut', true));
  }

  cameraZoom(dur: number, factor: number): void {
    if (!this.d.motion) return;
    const cam = this.d.scene.cameras.main;
    const t = Math.max(60, dur * 0.35);
    cam.zoomTo(factor, t, 'Sine.easeInOut', true);
    this.d.later(Math.max(t, dur - t), () => cam.zoomTo(1, t, 'Sine.easeInOut', true));
  }

  sfx(sound: string, seq: number): void {
    this.d.sfx(sound, seq);
  }

  hitReact(slot: number, dur: number): void {
    const f = this.d.fighter(slot);
    if (!f) return;
    if (!this.d.motion) {
      this.d.scene.tweens.add({ targets: f.body, alpha: f.body.alpha * 0.5, duration: Math.max(20, dur / 2), yoyo: true });
      return;
    }
    const dx = (f.team === 0 ? -1 : 1) * 8 * f.scale;
    this.d.scene.tweens.add({ targets: f.body, x: dx, duration: Math.max(40, dur / 4), yoyo: true, repeat: 1, ease: 'Sine.easeInOut', onComplete: () => f.body.setX(0) });
  }

  wait(ms: number): Promise<void> {
    return new Promise((resolve) => this.d.later(ms, resolve));
  }

  rigCue(cue: RigCue): void {
    this.d.rigCue(cue);
  }
}
