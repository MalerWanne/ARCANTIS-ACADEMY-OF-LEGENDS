// Zeichenmittel der Signaturzauber aus Teil D (M3-C Task 21): Frost („Zorn des Frosttitans“), Tempest („Auge des
// Sturms“), Nature („Wächter des Weltenbaums“), Umbra („Fluch der Finsternis“). Jede Schrittart hier gehört genau
// einem Zauber (Direktive 06: eigene Bewegung, Kamera, Licht, Klang, Trefferreaktion) – geteilt wird nur der Runenkreis.
// Alles ist kurzlebig und läuft über die Effektverwaltung von ArenaFx (track/clear). Profil Niedrig: weniger Teile,
// keine Zierteile; reduzierte Bewegung: nichts fliegt, wächst oder flackert – Formen blenden nur ein und aus.
// Gezeichnet wird nur Darstellung; Kampfinformation (Zahlen, Status) kommt unverändert aus den Ereignissen.
import Phaser from 'phaser';
import { ACTOR_BOX } from './layout';
import { puffTexture, vignetteTexture } from './softTextures';
import { LIGHT_BEHAVIOUR } from './vfx/choreography';
import type { CameraMove, FxStyle, HitStyle, LightMood, Point, ShakePattern } from './stepRunner';
import type { FxFighter } from './arenaFx';

type Layer = Phaser.GameObjects.Container;

/** Was ArenaFx der Signatur-Effektschicht bereitstellt. */
export interface SigKit {
  scene: Phaser.Scene;
  overlay: Layer;
  stage: () => Layer;
  unit: () => number;
  /** Maßstab kleiner Effekte (auf kleinen Querformaten größer). */
  fxUnit: () => number;
  hudBottom: () => number;
  fighter: (slot: number) => FxFighter | null;
  color: (style: FxStyle, fallback: string) => number;
  track: <T extends Phaser.GameObjects.GameObject>(o: T, layer: Layer) => T;
  /** Auf die Bühne, direkt unter die Figuren (über Hintergrund und Boden): Licht der Arena, Bodeneffekte. */
  ground: <T extends Phaser.GameObjects.GameObject>(o: T) => T;
  later: (ms: number, fn: () => void) => void;
  motion: boolean;
  low: boolean;
  /** Startet einen Kamerafokus (Zähler gegen überlappende Fokusse) und löst die Grenzen danach. */
  cameraBounds: (releaseAfter: number) => void;
}

const ICE = 0xbfe8ff, ICE_DEEP = 0x6ac4f0, FROST_WHITE = 0xeef9ff;
const STORM = 0x1c2233, STORM_LIT = 0xa8c0ff, BOLT = 0xe8f0ff;
const BARK = 0x5a3a1e, LEAF = 0x6fe07a, LIFE = 0x9dffa8;
const VOID = 0x120818, VIOLET_DEEP = 0x4a1f7a;

/** Phaser erwartet Vector2[], liest aber nur x/y. */
const V = (pts: readonly Point[]): Phaser.Math.Vector2[] => pts as unknown as Phaser.Math.Vector2[];

/** Fester Zufall (gleiches Bild bei gleicher Eingabe: Aufnahmen und Tests bleiben vergleichbar). */
function rng(seed: number): () => number {
  let s = (Math.floor(seed) ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x6d2b79f5) >>> 0;
    return (s >>> 8) / 16777216;
  };
}

/** Gezackte Linie von a nach b (Mittelpunktverschiebung), für Blitze und Risse. */
export function jagged(a: Point, b: Point, depth: number, spread: number, r: () => number): Point[] {
  let pts = [a, b];
  let amp = spread;
  for (let d = 0; d < depth; d++) {
    const next: Point[] = [pts[0]!];
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1]!, q = pts[i]!;
      const dx = q.x - p.x, dy = q.y - p.y;
      const len = Math.hypot(dx, dy) || 1;
      const off = (r() - 0.5) * 2 * amp;
      next.push({ x: (p.x + q.x) / 2 + (-dy / len) * off, y: (p.y + q.y) / 2 + (dx / len) * off }, q);
    }
    pts = next;
    amp *= 0.55;
  }
  return pts;
}

export class SignatureFx {
  constructor(private readonly k: SigKit) {}

  private tw(cfg: Phaser.Types.Tweens.TweenBuilderConfig): void {
    this.k.scene.tweens.add(cfg);
  }

  /** Blendet ein Objekt am Ende aus und räumt es ab. */
  private fadeOut(o: Phaser.GameObjects.GameObject & { alpha: number }, dur: number, share = 0.25): void {
    const t = Math.max(60, dur * share);
    this.tw({ targets: o, alpha: 0, delay: Math.max(0, dur - t), duration: t, onComplete: () => o.destroy() });
  }

  /* ------------------------------------------------------------ Licht und Kamera */

  light(mood: LightMood, dur: number, strength: number): void {
    const { scene } = this.k;
    const { width: w, height: h } = scene.scale;
    const { curve } = LIGHT_BEHAVIOUR[mood];
    const tint = { frost: 0x0a2440, storm: 0x05070f, verdant: 0x06200c, eclipse: 0x05000a }[mood];
    const veil = Math.min(0.75, { frost: 0.32, storm: 0.55, verdant: 0.22, eclipse: 0.62 }[mood] * (strength / 0.5));
    // Licht und Rand liegen unter den Figuren: die Arena verdunkelt sich, Figuren und Zahlen bleiben lesbar.
    const rect = this.k.ground(scene.add.rectangle(0, 0, w, h, tint, 1).setOrigin(0).setAlpha(0));
    const fadeIn = Math.max(80, Math.min(700, dur * 0.18));
    const move = this.k.motion;
    if (curve === 'creep' && move) {
      // Reif senkt sich von oben herab (Schleier wächst nach unten), danach still und klar.
      rect.setScale(1, 0);
      this.tw({ targets: rect, alpha: veil, duration: fadeIn, ease: 'Sine.easeOut' });
      this.tw({ targets: rect, scaleY: 1, duration: Math.max(fadeIn, dur * 0.35), ease: 'Cubic.easeOut' });
    } else if (curve === 'swell' && move) {
      // Lebensenergie steigt vom Boden auf (Schleier wächst von unten nach oben).
      rect.setOrigin(0, 1).setY(h).setScale(1, 0);
      this.tw({ targets: rect, alpha: veil, duration: fadeIn, ease: 'Sine.easeOut' });
      this.tw({ targets: rect, scaleY: 1, duration: Math.max(fadeIn, dur * 0.4), ease: 'Sine.easeInOut' });
    } else {
      this.tw({ targets: rect, alpha: veil, duration: fadeIn, ease: 'Sine.easeOut' });
    }
    if (curve === 'flicker' && move) {
      // Wetterleuchten: der Schleier lichtet sich kurz, unregelmäßig, höchstens etwa alle 0,65 s.
      const r = rng(w + h + dur);
      for (let t = fadeIn + 250; t < dur * 0.8; t += 650 + r() * 450) {
        this.k.later(t, () => {
          if (!rect.active) return;
          this.tw({ targets: rect, alpha: veil * 0.45, duration: 60, yoyo: true, hold: 40, ease: 'Quad.easeOut' });
        });
      }
    }
    this.fadeOut(rect, dur, 0.2);
    const vig = vignetteTexture(scene);
    if (vig) {
      // Rand: Frost = Reif (hell, additiv), Sturm/Finsternis = Dunkel, Natur = grüner Schein.
      const edge = { frost: 0xdff4ff, storm: 0x000000, verdant: 0x2aff6a, eclipse: 0x000000 }[mood];
      const img = this.k.ground(scene.add.image(w / 2, h / 2, vig).setDisplaySize(w * 1.02, h * 1.02).setTint(edge).setAlpha(0));
      if (mood === 'frost' || mood === 'verdant') img.setBlendMode(Phaser.BlendModes.ADD);
      const peak = { frost: 0.55, storm: 0.75, verdant: 0.35, eclipse: 0.95 }[mood];
      if (curve === 'close' && move) {
        // Die Finsternis zieht sich von den Rändern zusammen.
        img.setDisplaySize(w * 1.9, h * 1.9);
        this.tw({ targets: img, displayWidth: w * 1.02, displayHeight: h * 1.02, duration: dur * 0.45, ease: 'Sine.easeInOut' });
      }
      this.tw({ targets: img, alpha: peak, duration: fadeIn * 1.4 });
      this.fadeOut(img, dur, 0.2);
    }
    if (curve === 'swell' && !this.k.low) {
      // Grüner Schein über der Arena, der langsam atmet (nur mit Bewegung).
      const glow = this.k.ground(scene.add.rectangle(0, 0, w, h, 0x2aff6a, 1).setOrigin(0).setAlpha(0).setBlendMode(Phaser.BlendModes.ADD));
      this.tw({ targets: glow, alpha: 0.1, duration: fadeIn * 2 });
      const breaths = Math.floor((dur * 0.75 - fadeIn * 2) / 1600);
      // Endlich viele Atemzüge, damit das Ausblenden am Ende nicht mit einer Endlosschleife ringt.
      if (move && breaths > 0) this.tw({ targets: glow, alpha: 0.05, duration: 800, yoyo: true, repeat: breaths - 1, delay: fadeIn * 2, ease: 'Sine.easeInOut' });
      this.fadeOut(glow, dur, 0.25);
    }
  }

  cameraPath(move: CameraMove, at: Point, dur: number): void {
    if (!this.k.motion) return;
    const cam = this.k.scene.cameras.main;
    const { width: w, height: h } = this.k.scene.scale;
    const clampX = (x: number, z: number) => Math.min(w - w / (2 * z), Math.max(w / (2 * z), x));
    const clampY = (y: number, z: number) => Math.min(h - h / (2 * z), Math.max(h / (2 * z), y));
    const back = Math.max(120, dur * 0.18);
    const home = () => { const sc = this.k.scene.scale; cam.pan(sc.width / 2, sc.height / 2, back, 'Sine.easeInOut', true); cam.zoomTo(1, back, 'Sine.easeInOut', true); };
    if (move === 'dutch_tilt') {
      // Gekippter Horizont (Finsternis): Zoom genug, dass die gedrehten Ecken in der Arena bleiben.
      const z = 1.14, tilt = (at.x < w / 2 ? -1 : 1) * 0.035;
      cam.zoomTo(z, dur * 0.3, 'Sine.easeInOut', true);
      cam.rotateTo(tilt, false, dur * 0.35, 'Sine.easeInOut', true);
      this.k.later(dur - back, () => { cam.rotateTo(0, false, back, 'Sine.easeInOut', true); cam.zoomTo(1, back, 'Sine.easeInOut', true); });
      return;
    }
    this.k.cameraBounds(dur + 40);
    cam.setBounds(0, 0, w, h);
    if (move === 'crane_up') {
      // Tief am gefrorenen Boden beginnen, dann mit dem Titanen nach oben.
      const z = 1.12;
      cam.zoomTo(z, dur * 0.2, 'Sine.easeOut', true);
      cam.pan(clampX(w / 2 + (at.x - w / 2) * 0.3, z), clampY(h, z), dur * 0.2, 'Sine.easeOut', true);
      this.k.later(dur * 0.22, () => cam.pan(clampX(w / 2 + (at.x - w / 2) * 0.3, z), clampY(0, z), dur * 0.45, 'Cubic.easeInOut', true));
      this.k.later(dur - back, home);
    } else if (move === 'storm_sway') {
      // Die Kamera schwankt im Sturm hin und her.
      const z = 1.1, amp = w * 0.04, leg = (dur - back) / 4;
      cam.zoomTo(z, leg, 'Sine.easeInOut', true);
      [-1, 1, -1, 0.5].forEach((dir, i) => this.k.later(leg * i, () => cam.pan(clampX(w / 2 + dir * amp, z), clampY(h / 2 - h * 0.03, z), leg, 'Sine.easeInOut', true)));
      this.k.later(dur - back, home);
    } else {
      // dolly_in: langsame Fahrt auf den Wächter zu.
      const z = 1.18;
      cam.zoomTo(z, dur * 0.55, 'Sine.easeInOut', true);
      cam.pan(clampX(w / 2 + (at.x - w / 2) * 0.35, z), clampY(h / 2 + (at.y - h / 2) * 0.25, z), dur * 0.55, 'Sine.easeInOut', true);
      this.k.later(dur - back, home);
    }
  }

  shake(dur: number, intensity: number, pattern: ShakePattern): void {
    if (!this.k.motion) return;
    const cam = this.k.scene.cameras.main;
    const vec = (x: number, y: number) => ({ x, y }) as unknown as Phaser.Math.Vector2;
    if (pattern === 'quake') cam.shake(dur, vec(intensity * 0.35, intensity), true);
    else if (pattern === 'rumble') cam.shake(dur, vec(intensity * 0.6, intensity * 0.25), true);
    else if (pattern === 'thunder') {
      cam.shake(Math.max(80, dur * 0.25), intensity, true);
      this.k.later(dur * 0.55, () => cam.shake(Math.max(80, dur * 0.3), intensity * 1.2, true));
    } else {
      for (let i = 0; i < 3; i++) this.k.later((dur / 3) * i, () => cam.shake(Math.max(60, dur * 0.14), intensity * (1 - i * 0.2), true));
    }
  }

  hitReact(slot: number, dur: number, style: HitStyle): void {
    const f = this.k.fighter(slot);
    if (!f) return;
    const body = f.body;
    const sx0 = body.scaleX, sy0 = body.scaleY, y0 = body.y, a0 = body.alpha;
    const restore = () => { body.setX(0); body.setY(y0); body.setScale(sx0, sy0); body.setAlpha(a0); };
    if (!this.k.motion) {
      // Ohne Bewegung: kurzes Abdunkeln bzw. Aufhellen, nichts zittert.
      this.tw({ targets: body, alpha: a0 * (style === 'wither' ? 0.45 : 0.6), duration: Math.max(30, dur / 2), yoyo: true, onComplete: restore });
      return;
    }
    const dir = f.team === 0 ? -1 : 1;
    if (style === 'freeze') {
      // Erstarren: kein Zurückweichen, nur ein feines Zittern vor Kälte, Figur zieht sich zusammen.
      this.tw({ targets: body, scaleX: sx0 * 0.97, duration: dur * 0.15, yoyo: true, hold: dur * 0.6 });
      this.tw({ targets: body, x: 1.6 * f.scale, duration: 36, yoyo: true, repeat: Math.max(2, Math.floor(dur / 72) - 1), onComplete: restore });
    } else if (style === 'jolt') {
      // Stromschlag: harte, unregelmäßige Zuckungen.
      const r = rng(slot * 97 + dur);
      const n = Math.max(4, Math.min(10, Math.floor(dur / 45)));
      for (let i = 0; i < n; i++) this.k.later((dur / n) * i, () => body.setX((r() - 0.5) * 12 * f.scale));
      this.k.later(dur, restore);
      this.arcs(f, dur);
    } else if (style === 'entangle') {
      // Umschlungen: zu Boden gezogen und gestaucht, dann wieder frei.
      this.tw({ targets: body, scaleY: sy0 * 0.9, scaleX: sx0 * 1.04, y: y0 + 5 * f.scale, duration: dur * 0.3, yoyo: true, hold: dur * 0.35, ease: 'Sine.easeInOut', onComplete: restore });
    } else {
      // Verdorren: sinkt zusammen und verblasst, kriecht zurück.
      this.tw({ targets: body, y: y0 + 7 * f.scale, scaleX: sx0 * 0.95, scaleY: sy0 * 0.95, alpha: a0 * 0.55, x: dir * 4 * f.scale, duration: dur * 0.35, yoyo: true, hold: dur * 0.25, ease: 'Cubic.easeOut', onComplete: restore });
    }
  }

  /** Elektrische Bögen um eine getroffene Figur (Trefferreaktion jolt). */
  private arcs(f: FxFighter, dur: number): void {
    const { scene, overlay } = this.k;
    const r = rng(f.x + dur);
    const h = Math.max(40, -f.anchor), w = ACTOR_BOX.w * f.scale * 0.6;
    const n = this.k.low ? 2 : 4;
    for (let i = 0; i < n; i++) {
      this.k.later((dur / n) * i, () => {
        const g = this.k.track(scene.add.graphics(), overlay);
        const a = { x: f.x + (r() - 0.5) * w * 2, y: f.y - r() * h };
        const b = { x: f.x + (r() - 0.5) * w * 2, y: f.y - r() * h };
        const pts = jagged(a, b, 3, 10 * f.scale, r);
        g.lineStyle(4 * f.scale, STORM_LIT, 0.5).strokePoints(V(pts));
        g.lineStyle(1.5 * f.scale, BOLT, 1).strokePoints(V(pts));
        g.setBlendMode(Phaser.BlendModes.ADD);
        this.tw({ targets: g, alpha: 0, duration: 140, onComplete: () => g.destroy() });
      });
    }
  }

  /* ------------------------------------------------------------ Frost: Zorn des Frosttitans */

  iceFloor(at: Point, radius: number, dur: number, style: FxStyle): void {
    const { scene } = this.k;
    const s = this.k.unit();
    const c = this.k.color(style, '#bfe8ff');
    const rx = radius * s, ry = radius * 0.3 * s;
    const root = this.k.ground(scene.add.container(at.x, at.y));
    const sheet = scene.add.ellipse(0, 0, rx * 2, ry * 2, c, 0.32);
    const inner = scene.add.ellipse(0, 0, rx * 1.3, ry * 1.3, FROST_WHITE, 0.22);
    const rim = scene.add.graphics();
    rim.lineStyle(2.5 * s, FROST_WHITE, 0.85).strokeEllipse(0, 0, rx * 2, ry * 2);
    // Risse im Eis: gezackte Strahlen von der Mitte (gestaucht wie der Boden).
    const cracks = scene.add.graphics();
    const r = rng(at.x * 13 + radius);
    const n = this.k.low ? 7 : 14;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r() * 0.3;
      const len = 0.55 + r() * 0.45;
      const pts = jagged({ x: 0, y: 0 }, { x: Math.cos(a) * rx * len, y: Math.sin(a) * ry * len }, 3, 9 * s, r);
      cracks.lineStyle(1.6 * s, FROST_WHITE, 0.9).strokePoints(V(pts));
    }
    root.add([sheet, inner, cracks, rim]);
    root.setAlpha(0);
    if (!this.k.low && this.k.motion) {
      // Reif glitzert: kleine Sterne blitzen auf.
      for (let i = 0; i < 8; i++) {
        const gx = (r() - 0.5) * rx * 1.6, gy = (r() - 0.5) * ry * 1.6;
        const glint = scene.add.star(gx, gy, 4, 1 * s, 6 * s, 0xffffff, 1).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
        root.add(glint);
        this.tw({ targets: glint, alpha: { from: 0, to: 1 }, duration: 220, delay: dur * 0.25 + r() * dur * 0.5, yoyo: true });
      }
    }
    const grow = Math.max(80, dur * 0.3);
    if (this.k.motion) {
      root.setScale(0.08);
      this.tw({ targets: root, scale: 1, alpha: 1, duration: grow, ease: 'Cubic.easeOut' });
    } else {
      this.tw({ targets: root, alpha: 1, duration: grow });
    }
    this.fadeOut(root, dur, 0.2);
  }

  crystalSpikes(mode: 'erupt' | 'wave', from: Point, to: Point | null, count: number, dur: number, style: FxStyle): void {
    const { scene, overlay } = this.k;
    const s = this.k.fxUnit();
    const c = this.k.color(style, '#bfe8ff');
    const r = rng(from.x * 7 + count + (to?.x ?? 0));
    const n = this.k.low ? Math.max(3, Math.ceil(count / 2)) : count;
    const pop = Math.max(60, dur * 0.18);
    for (let i = 0; i < n; i++) {
      let x: number, y: number, hgt: number, lean: number, delay: number;
      if (mode === 'wave' && to) {
        const u = (i + 1) / n;
        x = from.x + (to.x - from.x) * u + (r() - 0.5) * 16 * s;
        y = from.y + (to.y - from.y) * u + (r() - 0.5) * 8 * s;
        hgt = (36 + 70 * u + r() * 20) * s;
        lean = (r() - 0.5) * 0.4 + (to.x > from.x ? 0.12 : -0.12);
        delay = u * dur * 0.4;
      } else {
        const a = r() * Math.PI * 2, d = Math.sqrt(r());
        x = from.x + Math.cos(a) * 70 * s * d;
        y = from.y + Math.sin(a) * 18 * s * d;
        hgt = (60 + r() * 80) * s * (1 - d * 0.4);
        lean = Math.cos(a) * 0.45 * d;
        delay = r() * dur * 0.2;
      }
      const wBase = hgt * (0.22 + r() * 0.08);
      const g = scene.add.graphics({ x, y });
      // Kristall: schlanke Spitze mit Licht- und Schattenfacette, Kante hell.
      g.fillStyle(ICE_DEEP, 0.92).fillTriangle(-wBase / 2, 0, 0, -hgt, 0, 0);
      g.fillStyle(c, 0.95).fillTriangle(0, 0, 0, -hgt, wBase / 2, 0);
      g.lineStyle(1.4 * s, FROST_WHITE, 0.9).strokeTriangle(-wBase / 2, 0, 0, -hgt, wBase / 2, 0);
      g.setRotation(lean);
      this.k.track(g, overlay);
      const hold = Math.max(0, dur - delay - pop * 2.2);
      if (this.k.motion) {
        g.setScale(1, 0.02);
        this.tw({ targets: g, scaleY: 1, duration: pop, delay, ease: 'Back.easeOut' });
        // Zerspringen: Spitze kippt, schrumpft und verblasst.
        this.tw({ targets: g, alpha: 0, scaleY: 0.3, y: y + 6 * s, duration: pop * 1.2, delay: delay + pop + hold, ease: 'Cubic.easeIn', onComplete: () => g.destroy() });
      } else {
        g.setAlpha(0);
        this.tw({ targets: g, alpha: 1, duration: pop, delay });
        this.tw({ targets: g, alpha: 0, duration: pop, delay: delay + pop + hold, onComplete: () => g.destroy() });
      }
    }
    // Wo die Welle ankommt bzw. das Büschel ausbricht: Frostnebel am Boden.
    const end = mode === 'wave' && to ? to : from;
    const mist = this.k.track(scene.add.ellipse(end.x, end.y, 180 * s, 44 * s, FROST_WHITE, 0.35).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0), overlay);
    this.tw({ targets: mist, alpha: 0.8, duration: pop, delay: mode === 'wave' ? dur * 0.4 : 0, yoyo: true, hold: pop, onComplete: () => mist.destroy() });
  }

  encase(slot: number, dur: number, style: FxStyle): void {
    const f = this.k.fighter(slot);
    if (!f) return;
    const { scene, overlay } = this.k;
    const c = this.k.color(style, '#bfe8ff');
    const h = Math.max(40, -f.anchor) * 1.05, w = ACTOR_BOX.w * f.scale * 1.15;
    const root = this.k.track(scene.add.container(f.x, f.y), overlay);
    const g = scene.add.graphics();
    // Eisblock: sechseckiges Prisma mit Facetten und Glanzkante oben links.
    const pts = [{ x: -w / 2, y: 0 }, { x: -w * 0.55, y: -h * 0.7 }, { x: -w * 0.2, y: -h }, { x: w * 0.3, y: -h * 0.95 }, { x: w * 0.55, y: -h * 0.6 }, { x: w / 2, y: 0 }];
    g.fillStyle(c, 0.38).fillPoints(V(pts), true);
    g.lineStyle(2.5 * f.scale, FROST_WHITE, 0.9).strokePoints(V(pts), true);
    g.lineStyle(1.2 * f.scale, ICE_DEEP, 0.6);
    g.lineBetween(-w * 0.2, -h, -w * 0.1, -h * 0.35).lineBetween(w * 0.3, -h * 0.95, w * 0.1, -h * 0.4).lineBetween(-w * 0.1, -h * 0.35, w * 0.1, -h * 0.4);
    g.lineStyle(3 * f.scale, 0xffffff, 0.7).lineBetween(-w * 0.45, -h * 0.65, -w * 0.25, -h * 0.9);
    root.add(g);
    const form = Math.max(80, dur * 0.22);
    if (this.k.motion) {
      root.setScale(1, 0.05);
      this.tw({ targets: root, scaleY: 1, duration: form, ease: 'Back.easeOut' });
    } else {
      root.setAlpha(0);
      this.tw({ targets: root, alpha: 1, duration: form });
    }
    const breakAt = Math.max(form, dur * 0.72);
    this.k.later(breakAt, () => {
      if (!root.active) return;
      if (this.k.motion) this.burst(f.x, f.y - h * 0.5, this.k.low ? 4 : 9, 70 * f.scale, ICE);
      this.tw({ targets: root, alpha: 0, duration: Math.max(60, dur - breakAt), onComplete: () => root.destroy() });
    });
  }

  /** Splitter fliegen von (x, y) auseinander (Eisblock zerspringt). */
  private burst(x: number, y: number, n: number, dist: number, color: number): void {
    const { scene, overlay } = this.k;
    const tex = scene.textures.exists('fx:ice_shard') ? 'fx:ice_shard' : null;
    const s = this.k.fxUnit();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + 0.3;
      const p: Phaser.GameObjects.Image | Phaser.GameObjects.Ellipse = tex
        ? scene.add.image(x, y, tex).setScale((30 * s) / 512).setRotation(a)
        : scene.add.ellipse(x, y, 16 * s, 5 * s, color, 0.9).setRotation(a);
      p.setBlendMode(Phaser.BlendModes.ADD);
      this.k.track(p, overlay);
      this.tw({ targets: p, x: x + Math.cos(a) * dist, y: y + Math.sin(a) * dist * 0.8 + 18 * s, alpha: 0, duration: 520, ease: 'Cubic.easeOut', onComplete: () => p.destroy() });
    }
  }

  /* ------------------------------------------------------------ Tempest: Auge des Sturms */

  stormClouds(dur: number, count: number, style: FxStyle): void {
    const { scene, overlay } = this.k;
    const puff = puffTexture(scene);
    const { width: w, height: h } = scene.scale;
    const s = this.k.unit();
    const top = this.k.hudBottom();
    const r = rng(w + count);
    const n = this.k.low ? Math.max(2, Math.ceil(count / 2)) : count;
    const tint = style.color ? this.k.color(style, '#1c2233') : STORM;
    const clouds: Phaser.GameObjects.Container[] = [];
    // Zwei Reihen (Profil Niedrig: eine): oben dicht, darunter tiefer hängende Ballen – die Wolkendecke füllt den Himmel.
    const rows = this.k.low ? 1 : 2;
    for (let i = 0; i < n * rows; i++) {
      const row = Math.floor(i / n), col = i % n;
      const cx = (w * (col + 0.5 + row * 0.5)) / n + (r() - 0.5) * (w / n) * 0.5;
      const cy = top + h * (row === 0 ? 0.02 + r() * 0.08 : 0.16 + r() * 0.08);
      const cloud = this.k.track(scene.add.container(cx, cy), overlay);
      const bw = (w / n) * (row === 0 ? 1.7 : 1.3);
      // Ein Wolkenballen aus mehreren weichen Ballen, unten dunkler.
      for (let k = 0; k < (this.k.low || row > 0 ? 3 : 5); k++) {
        const px = (r() - 0.5) * bw * 0.7, py = (r() - 0.5) * 30 * s;
        const size = bw * (0.45 + r() * 0.35);
        const part = puff
          ? scene.add.image(px, py, puff).setDisplaySize(size, size * 0.62).setTint(k % 2 ? tint : k === 0 ? 0x080a12 : 0x2a3148)
          : scene.add.ellipse(px, py, size, size * 0.55, tint, 0.85);
        part.setAlpha(row === 0 ? 0.96 : 0.8);
        cloud.add(part);
      }
      cloud.setAlpha(0);
      clouds.push(cloud);
      const fromX = cx + (col < n / 2 ? -1 : 1) * w * 0.35;
      if (this.k.motion) {
        cloud.setX(fromX);
        this.tw({ targets: cloud, x: cx, alpha: 1, duration: dur * 0.3, delay: col * 40 + row * 160, ease: 'Sine.easeOut' });
        this.tw({ targets: cloud, x: cx + (r() - 0.5) * 30 * s, duration: dur * 0.6, delay: dur * 0.3, ease: 'Sine.easeInOut' });
      } else {
        this.tw({ targets: cloud, alpha: 1, duration: dur * 0.2 });
      }
      this.fadeOut(cloud, dur, 0.2);
    }
    // Wetterleuchten in den Wolken (nur mit Bewegung, höchstens alle 0,4 s ein Aufleuchten).
    if (this.k.motion && puff && !this.k.low) {
      for (let t = dur * 0.2; t < dur * 0.8; t += 420) {
        this.k.later(t, () => {
          const cl = clouds[Math.floor(r() * clouds.length)];
          if (!cl?.active) return;
          const glow = this.k.track(scene.add.image(cl.x, cl.y + 10 * s, puff).setDisplaySize(120 * s, 70 * s).setTint(STORM_LIT).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0), overlay);
          this.tw({ targets: glow, alpha: 0.6, duration: 70, yoyo: true, onComplete: () => glow.destroy() });
        });
      }
    }
  }

  lightning(targets: Point[], dur: number, extra: number, style: FxStyle): void {
    const { scene, overlay } = this.k;
    const { width: w, height: h } = scene.scale;
    const s = this.k.unit();
    const c = this.k.color(style, '#a8c0ff');
    const sky = this.k.hudBottom() + h * 0.08;
    const r = rng(targets.reduce((n, p) => n + p.x, 0) + extra);
    const strike = (to: Point, at: number, main: boolean) => this.k.later(at, () => {
      const from = { x: to.x + (r() - 0.5) * 120 * s, y: sky };
      const pts = jagged(from, to, 5, Math.abs(to.y - from.y) * 0.18, r);
      const g = this.k.track(scene.add.graphics(), overlay);
      g.lineStyle((main ? 12 : 7) * s, c, 0.4).strokePoints(V(pts));
      g.lineStyle((main ? 4 : 2.5) * s, BOLT, 1).strokePoints(V(pts));
      // Ein Seitenarm.
      if (!this.k.low) {
        const k = Math.floor(pts.length * (0.3 + r() * 0.3));
        const p = pts[k]!;
        const fork = jagged(p, { x: p.x + (r() - 0.5) * 140 * s, y: p.y + (to.y - p.y) * 0.5 }, 3, 16 * s, r);
        g.lineStyle(2 * s, BOLT, 0.8).strokePoints(V(fork));
      }
      g.setBlendMode(Phaser.BlendModes.ADD);
      // Flackern (bei reduzierter Bewegung: nur einmal ein- und ausblenden).
      if (this.k.motion) this.tw({ targets: g, alpha: { from: 1, to: 0.25 }, duration: 60, yoyo: true, repeat: 1, onComplete: () => this.tw({ targets: g, alpha: 0, duration: 160, onComplete: () => g.destroy() }) });
      else this.tw({ targets: g, alpha: 0, duration: 380, onComplete: () => g.destroy() });
      // Einschlag: heller Fleck am Ziel.
      const hit = this.k.track(scene.add.ellipse(to.x, to.y, 90 * s, 50 * s, BOLT, 0.7).setBlendMode(Phaser.BlendModes.ADD), overlay);
      this.tw({ targets: hit, alpha: 0, scale: 1.6, duration: 320, onComplete: () => hit.destroy() });
      if (main) {
        // Aufhellung des ganzen Bildes (mild bei reduzierter Bewegung; höchstens zwei je Zauber).
        const flash = this.k.track(scene.add.rectangle(0, 0, w, h, 0xdfe8ff, 1).setOrigin(0).setAlpha(this.k.motion ? 0.28 : 0.1), overlay);
        this.tw({ targets: flash, alpha: 0, duration: 220, onComplete: () => flash.destroy() });
      }
    });
    // Jedes Ziel wird zweimal getroffen: zum Einschlag und noch einmal nach knapp der Hälfte.
    targets.forEach((p, i) => { strike(p, i * 70, i === 0); strike(p, dur * 0.45 + i * 60, i === 0); });
    for (let i = 0; i < extra; i++) strike({ x: w * (0.1 + r() * 0.8), y: h * (0.62 + r() * 0.2) }, (dur * (i + 0.5)) / Math.max(1, extra), false);
  }

  vortex(at: Point, radius: number, dur: number, count: number, style: FxStyle): void {
    const { scene, overlay } = this.k;
    const s = this.k.unit();
    const c = this.k.color(style, '#bcd0ff');
    // Windbänder: Bögen auf gestauchten Kreisen, die sich um das Auge drehen (Halter gestaucht, Ring darin gedreht).
    const holder = this.k.track(scene.add.container(at.x, at.y), overlay).setScale(1, 0.42);
    const ring = scene.add.container(0, 0);
    holder.add(ring);
    const r = rng(at.x + count);
    const bands = this.k.low ? Math.max(3, Math.ceil(count / 3)) : Math.ceil(count / 2);
    for (let i = 0; i < bands; i++) {
      const g = scene.add.graphics();
      const rad = radius * s * (0.45 + (i / bands) * 0.75);
      const a0 = r() * Math.PI * 2;
      g.lineStyle((3 + r() * 4) * s, i % 3 === 0 ? 0xffffff : c, 0.35 + r() * 0.35);
      g.beginPath().arc(0, 0, rad, a0, a0 + 0.9 + r() * 1.4).strokePath();
      g.setBlendMode(Phaser.BlendModes.ADD);
      ring.add(g);
    }
    // Das Auge: ruhiger, heller Kern.
    const eye = scene.add.ellipse(0, 0, radius * 0.5 * s, radius * 0.5 * s, 0xe8f0ff, 0.25).setBlendMode(Phaser.BlendModes.ADD);
    holder.add(eye);
    holder.setAlpha(0);
    this.tw({ targets: holder, alpha: 1, duration: Math.max(80, dur * 0.2) });
    if (this.k.motion) {
      ring.setScale(1.6);
      this.tw({ targets: ring, rotation: -Math.PI * 3, duration: dur, ease: 'Sine.easeIn' });
      this.tw({ targets: ring, scale: 0.85, duration: dur * 0.7, ease: 'Sine.easeInOut' });
    }
    this.fadeOut(holder, dur, 0.2);
    // Sturmregen quer über die Arena (Profil Hoch, nur mit Bewegung).
    if (this.k.low || !this.k.motion) return;
    const { width: w, height: h } = scene.scale;
    const top = this.k.hudBottom();
    for (let i = 0; i < count; i++) {
      const x = r() * w * 1.2 - w * 0.1, len = (40 + r() * 40) * s;
      const drop = this.k.track(scene.add.rectangle(x, top, 1.6 * s, len, 0xcfe0ff, 0.45).setRotation(0.35), overlay);
      this.tw({ targets: drop, x: x - h * 0.36, y: h, duration: 380 + r() * 160, delay: r() * 300, repeat: Math.max(0, Math.floor(dur / 480) - 1) });
      this.k.later(dur, () => drop.destroy());
    }
  }

  /* ------------------------------------------------------------ Nature: Wächter des Weltenbaums */

  roots(mode: 'weave' | 'bind', from: Point, targets: Point[], count: number, dur: number, style: FxStyle): void {
    const { scene } = this.k;
    const s = this.k.unit();
    const glow = this.k.color(style, '#7dff8a');
    const r = rng(from.x * 3 + count + targets.length);
    const n = this.k.low ? Math.max(2, Math.ceil(count / 2)) : count;
    const paths: { pts: Point[]; width: number }[] = [];
    if (mode === 'weave') {
      // Wurzeln brechen im Kreis aus dem Boden und winden sich nach innen empor (Kokon des Wächters).
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const bx = from.x + Math.cos(a) * 64 * s, by = from.y + Math.sin(a) * 16 * s;
        const hgt = (110 + r() * 60) * s;
        const pts: Point[] = [];
        for (let k = 0; k <= 16; k++) {
          const u = k / 16;
          const pull = Math.sin(u * Math.PI * 0.9);
          pts.push({ x: bx + (from.x - bx) * pull * 0.85 + Math.sin(u * 7 + i) * 8 * s, y: by - hgt * u });
        }
        paths.push({ pts, width: (7 + r() * 4) * s });
      }
    } else {
      // Wurzeln schlängeln sich über den Boden zu jedem Ziel und winden sich in einer Spirale an ihm hoch.
      targets.forEach((to, ti) => {
        for (let i = 0; i < Math.max(1, Math.round(n / targets.length)); i++) {
          const pts: Point[] = [];
          const side = i % 2 ? 1 : -1;
          for (let k = 0; k <= 14; k++) {
            const u = k / 14;
            pts.push({ x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u + Math.sin(u * Math.PI * 3 + i + ti) * 10 * s });
          }
          const hgt = 120 * s;
          for (let k = 1; k <= 18; k++) {
            const u = k / 18, a = u * Math.PI * 3.2 + (side > 0 ? 0 : Math.PI);
            pts.push({ x: to.x + Math.cos(a) * 30 * s * (1 - u * 0.3), y: to.y - hgt * u * 0.75 + Math.sin(a) * 6 * s });
          }
          paths.push({ pts, width: (6 + r() * 3) * s });
        }
      });
    }
    const place = <T extends Phaser.GameObjects.GameObject>(o: T): T => (mode === 'weave' ? this.k.ground(o) : this.k.track(o, this.k.overlay));
    const growFor = Math.max(100, dur * (mode === 'weave' ? 0.45 : 0.5));
    for (const [i, p] of paths.entries()) {
      const g = place(scene.add.graphics());
      const draw = (u: number) => {
        g.clear();
        const upto = Math.max(1, Math.floor(u * (p.pts.length - 1)));
        // Wurzel verjüngt sich zur Spitze; darüber eine leuchtende Ader (Lebensenergie).
        for (let k = 1; k <= upto; k++) {
          const taper = 1 - (k / p.pts.length) * 0.75;
          g.lineStyle(p.width * taper, BARK, 1).lineBetween(p.pts[k - 1]!.x, p.pts[k - 1]!.y, p.pts[k]!.x, p.pts[k]!.y);
        }
        for (let k = 1; k <= upto; k++) {
          g.lineStyle(Math.max(1, p.width * 0.22), glow, 0.85).lineBetween(p.pts[k - 1]!.x, p.pts[k - 1]!.y, p.pts[k]!.x, p.pts[k]!.y);
        }
        if (!this.k.low && upto >= p.pts.length - 1) {
          const tip = p.pts[p.pts.length - 1]!;
          g.fillStyle(LEAF, 1).fillEllipse(tip.x + 5 * s, tip.y - 2 * s, 12 * s, 6 * s).fillEllipse(tip.x - 4 * s, tip.y - 5 * s, 10 * s, 5 * s);
        }
      };
      if (this.k.motion) {
        const st = { u: 0 };
        this.tw({ targets: st, u: 1, duration: growFor, delay: i * 40, ease: 'Sine.easeOut', onUpdate: () => draw(st.u) });
        draw(0);
      } else {
        draw(1);
        g.setAlpha(0);
        this.tw({ targets: g, alpha: 1, duration: growFor * 0.5 });
      }
      this.fadeOut(g, dur, 0.22);
    }
  }

  lifeBloom(dur: number, count: number, style: FxStyle): void {
    const { scene, overlay } = this.k;
    const { width: w, height: h } = scene.scale;
    const s = this.k.unit();
    const c = this.k.color(style, '#9dffa8');
    const r = rng(w * 3 + count);
    const mote = scene.textures.exists('battle:mote') ? 'battle:mote' : null;
    const puff = puffTexture(scene);
    const n = this.k.low ? Math.max(4, Math.ceil(count / 3)) : count;
    const floorY = h * 0.62;
    // Grüner Schein über dem ganzen Boden.
    const pool = this.k.ground(scene.add.ellipse(w / 2, floorY + h * 0.1, w * 1.2, h * 0.42, 0x3aff6a, 1).setAlpha(0).setBlendMode(Phaser.BlendModes.ADD));
    this.tw({ targets: pool, alpha: 0.17, duration: dur * 0.3 });
    if (this.k.motion && !this.k.low) this.tw({ targets: pool, scaleX: 1.05, duration: 900, yoyo: true, repeat: -1, delay: dur * 0.3 });
    this.fadeOut(pool, dur, 0.25);
    // Lichtpunkte und Blätter steigen aus dem Boden auf.
    for (let i = 0; i < n; i++) {
      const x = r() * w, y = floorY + r() * h * 0.28;
      const leaf = i % 3 === 0 && !this.k.low;
      const o: Phaser.GameObjects.Image | Phaser.GameObjects.Ellipse = leaf
        ? scene.add.ellipse(x, y, 14 * s, 6 * s, LEAF, 0.95).setRotation(r() * Math.PI)
        : mote ? scene.add.image(x, y, mote).setScale((0.8 + r()) * s).setTint(i % 2 ? c : LIFE).setBlendMode(Phaser.BlendModes.ADD)
          : puff ? scene.add.image(x, y, puff).setDisplaySize((14 + r() * 14) * s, (14 + r() * 14) * s).setTint(i % 2 ? c : LIFE).setBlendMode(Phaser.BlendModes.ADD)
            : scene.add.ellipse(x, y, 8 * s, 8 * s, c, 0.9).setBlendMode(Phaser.BlendModes.ADD);
      o.setAlpha(0);
      this.k.track(o, overlay);
      const delay = r() * dur * 0.5;
      const life = Math.max(300, dur * (0.4 + r() * 0.3));
      if (this.k.motion) {
        this.tw({ targets: o, y: y - (120 + r() * 160) * s, x: x + (r() - 0.5) * 60 * s, duration: life, delay, ease: 'Sine.easeOut' });
        this.tw({ targets: o, alpha: { from: 0, to: 1 }, duration: life * 0.3, delay, yoyo: true, hold: life * 0.3, onComplete: () => o.destroy() });
        if (leaf) this.tw({ targets: o, rotation: o.rotation + Math.PI * 2, duration: life, delay });
      } else {
        this.tw({ targets: o, alpha: 0.8, duration: life * 0.3, delay, yoyo: true, hold: life * 0.3, onComplete: () => o.destroy() });
      }
    }
  }

  /* ------------------------------------------------------------ Umbra: Fluch der Finsternis */

  voidRift(at: Point, dur: number, scale: number, style: FxStyle): void {
    const { scene } = this.k;
    const s = this.k.unit() * scale;
    const c = this.k.color(style, '#9a5cff');
    const rx = 72 * s, ry = 22 * s;
    const r = rng(at.x * 5 + scale * 10);
    const root = this.k.ground(scene.add.container(at.x, at.y));
    // Gezackter Riss im Boden: schwarzer Schlund, violetter Glutrand (kein Lichtstrahl – Licht wird verschluckt).
    const edge: Point[] = [];
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2, k = 0.78 + r() * 0.3;
      edge.push({ x: Math.cos(a) * rx * k, y: Math.sin(a) * ry * k });
    }
    const halo = scene.add.ellipse(0, 0, rx * 2.8, ry * 3, VIOLET_DEEP, 0.5).setBlendMode(Phaser.BlendModes.ADD);
    const pit = scene.add.graphics();
    pit.fillStyle(VOID, 0.97).fillPoints(V(edge), true);
    pit.lineStyle(3.5 * s, c, 1).strokePoints(V(edge), true);
    pit.setBlendMode(Phaser.BlendModes.NORMAL);
    const rimGlow = scene.add.graphics();
    rimGlow.lineStyle(9 * s, c, 0.3).strokePoints(V(edge), true);
    rimGlow.setBlendMode(Phaser.BlendModes.ADD);
    root.add([halo, pit, rimGlow]);
    // Nach innen strudelnde Schattenschlieren (gestauchter Halter, darin gedreht).
    if (!this.k.low) {
      const swirl = scene.add.container(0, 0);
      for (let i = 0; i < 5; i++) {
        const g = scene.add.graphics();
        const a0 = (i / 5) * Math.PI * 2;
        g.lineStyle(2.5 * s, i % 2 ? c : 0xd8b8ff, 0.6);
        g.beginPath();
        for (let k = 0; k <= 12; k++) {
          const u = k / 12, a = a0 + u * 2.4, rad = rx * (1.15 - u * 0.9);
          if (k === 0) g.moveTo(Math.cos(a) * rad, Math.sin(a) * rad); else g.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
        }
        g.strokePath();
        g.setBlendMode(Phaser.BlendModes.ADD);
        swirl.add(g);
      }
      root.add(scene.add.container(0, 0, [swirl]).setScale(1, ry / rx));
      if (this.k.motion) this.tw({ targets: swirl, rotation: Math.PI * 2.5, duration: dur, ease: 'Linear' });
    }
    // Dunkler Rauch quillt empor (statt Lichtsäule).
    const puff = puffTexture(scene);
    if (puff && this.k.motion) {
      for (let i = 0; i < (this.k.low ? 3 : 7); i++) {
        this.k.later(dur * 0.08 + (i * dur * 0.5) / 7, () => {
          if (!root.active) return;
          const p = scene.add.image((r() - 0.5) * rx, 0, puff).setDisplaySize(60 * s, 60 * s).setTint(i % 2 ? 0x1a0b2a : 0x2e1450).setAlpha(0.8);
          root.add(p);
          this.tw({ targets: p, y: -(120 + r() * 80) * s, displayWidth: 110 * s, displayHeight: 110 * s, alpha: 0, duration: 1100, ease: 'Sine.easeOut', onComplete: () => p.destroy() });
        });
      }
    }
    const open = Math.max(80, Math.min(600, dur * 0.2));
    if (this.k.motion) {
      root.setScale(0.1, 0.4).setAlpha(0);
      // Der Riss reißt ruckartig auf (zwei Stöße statt gleichmäßigem Öffnen).
      this.tw({ targets: root, scaleX: 0.55, scaleY: 0.7, alpha: 1, duration: open * 0.4, ease: 'Expo.easeOut' });
      this.tw({ targets: root, scaleX: 1, scaleY: 1, duration: open * 0.6, delay: open * 0.55, ease: 'Expo.easeOut' });
      this.tw({ targets: [halo, rimGlow], alpha: { from: 0.55, to: 0.2 }, duration: 520, yoyo: true, repeat: -1 });
    } else {
      root.setAlpha(0);
      this.tw({ targets: root, alpha: 1, duration: open });
    }
    this.tw({ targets: root, scaleX: this.k.motion ? 0.05 : 1, alpha: 0, delay: Math.max(open, dur - open), duration: open, ease: 'Cubic.easeIn', onComplete: () => root.destroy() });
  }

  shadowTendrils(from: Point, targets: Point[], count: number, dur: number, style: FxStyle): void {
    const { scene, overlay } = this.k;
    const s = this.k.unit();
    const c = this.k.color(style, '#9a5cff');
    const r = rng(from.x + targets.length * 31 + count);
    const n = this.k.low ? Math.max(1, Math.ceil(count / 2)) : count;
    const reach = Math.max(100, dur * 0.4);
    targets.forEach((to, ti) => {
      for (let i = 0; i < n; i++) {
        // Ranke: Bogen mit Wellen vom Wirker (Hand) zum Ziel.
        const lift = (40 + r() * 80) * s * (i % 2 ? 1 : -1);
        const pts: Point[] = [];
        for (let k = 0; k <= 20; k++) {
          const u = k / 20;
          pts.push({ x: from.x + (to.x - from.x) * u + Math.sin(u * Math.PI * 4 + i) * 6 * s, y: from.y + (to.y - from.y) * u - Math.sin(u * Math.PI) * lift });
        }
        const g = this.k.track(scene.add.graphics(), overlay);
        const draw = (u: number) => {
          g.clear();
          const upto = Math.max(1, Math.floor(u * 20));
          const part = pts.slice(0, upto + 1);
          g.lineStyle(9 * s, VOID, 0.85).strokePoints(V(part));
          g.lineStyle(3 * s, c, 0.9).strokePoints(V(part));
        };
        if (this.k.motion) {
          const st = { u: 0 };
          draw(0);
          this.tw({ targets: st, u: 1, duration: reach, delay: ti * 60 + i * 50, ease: 'Cubic.easeIn', onUpdate: () => draw(st.u) });
        } else {
          draw(1);
          g.setAlpha(0);
          this.tw({ targets: g, alpha: 1, duration: reach * 0.5 });
        }
        this.fadeOut(g, dur, 0.3);
      }
      // Fluch: dunkle Schwaden hüllen das Ziel ein, darüber ein violettes Fluchsiegel.
      this.k.later(reach, () => this.miasma(to, Math.max(200, dur - reach), c));
    });
  }

  private miasma(at: Point, dur: number, c: number): void {
    const { scene, overlay } = this.k;
    const s = this.k.unit();
    const puff = puffTexture(scene);
    const r = rng(at.x + dur);
    if (puff) {
      for (let i = 0; i < (this.k.low ? 3 : 6); i++) {
        const p = this.k.track(scene.add.image(at.x + (r() - 0.5) * 70 * s, at.y + (r() - 0.5) * 80 * s, puff).setDisplaySize(70 * s, 70 * s).setTint(i % 2 ? 0x1a0b2a : 0x3a1a60).setAlpha(0), overlay);
        this.tw({ targets: p, alpha: 0.75, duration: dur * 0.25, delay: i * 40 });
        if (this.k.motion) this.tw({ targets: p, y: p.y - 30 * s, displayWidth: 100 * s, displayHeight: 100 * s, duration: dur });
        this.fadeOut(p, dur, 0.35);
      }
    }
    const sigil = this.k.track(scene.add.graphics({ x: at.x, y: at.y - 95 * s }), overlay);
    sigil.lineStyle(2.5 * s, c, 1).strokeCircle(0, 0, 18 * s).strokeCircle(0, 0, 11 * s);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      sigil.lineBetween(Math.cos(a) * 18 * s, Math.sin(a) * 18 * s, Math.cos(a) * 27 * s, Math.sin(a) * 27 * s);
    }
    sigil.setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
    this.tw({ targets: sigil, alpha: 1, duration: Math.min(300, dur * 0.3) });
    if (this.k.motion) this.tw({ targets: sigil, rotation: Math.PI, duration: dur });
    this.fadeOut(sigil, dur, 0.35);
  }
}

