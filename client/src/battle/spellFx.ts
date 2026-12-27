// Zeichenmittel der Grund- und Zweitzauber und der vier Elementarreaktionen (M3-C Task 23). Bewusst kleiner als die
// Signaturzauber (signatureFx.ts): keine Beschwörung, kein Arenalicht, keine Kamerafahrt, nur Effekte an Wirker und
// Ziel – aber je Zauber eine eigene, schulgebundene Form (Blitz, Klinge, Seelenfäden, Himmelsstrahl, Siegel, Raumwelle,
// Zeitkäfig, Feuerwalze, Blätter/Ranken, Splittersalve, Lichtfunken). Reaktionen: Wildfeuer springt in Feuerbögen auf
// alle Gegner, Kristallentladung (Kristallhülle, Entladung, Bersten, Betäubungssterne), Arkane Finsternis (verfinsterte
// Sonne reißt Stärkungen ab, Lebensraub als geflochtener Strom), Raumzeitbruch (Spalt mit Sternen und Zeigern,
// Dauerpfeile ±1). Alles kurzlebig über die Effektverwaltung von ArenaFx (track/clear). Profil Niedrig: weniger Teile;
// reduzierte Bewegung: nichts fliegt, dreht oder flackert – Formen blenden still ein und aus. Kampfinformation (Zahlen,
// Status) kommt ausschließlich aus den Ereignissen, nie von hier.
import Phaser from 'phaser';
import type { FxStyle, MinorFx, Point } from './stepRunner';
import type { MinorStepKind } from './vfx/choreography';
import { jagged, rng, SigPart, V } from './sigKit';

const WHITE = 0xffffff, GOLD = 0xffd56a, VIOLET = 0x8a4fd8, SHADOW = 0x1a0a26, ICE = 0xbfe8ff, ICE_DEEP = 0x5ab4e8;
const BOLT = 0xeaf2ff, FIRE = 0xff7a2a, FIRE_HOT = 0xffd27a, LEAF = 0x7ee07a, TEAL = 0x5fe0d2, STAR = 0xd8c8ff;

type Obj = Phaser.GameObjects.GameObject & { alpha: number; setAlpha(a: number): unknown };

export class MinorSpellFx extends SigPart {
  /** Zeichnet eine Art; unbekannte Punkte (null) lassen den Effekt still entfallen. */
  draw(kind: MinorStepKind, fx: MinorFx): void {
    switch (kind) {
      case 'bolt': this.bolt(fx); break;
      case 'slash': this.slash(fx); break;
      case 'drain': this.drain(fx); break;
      case 'sky_beam': this.skyBeam(fx); break;
      case 'glyph': this.glyph(fx); break;
      case 'ripple': this.ripple(fx); break;
      case 'cage': this.cage(fx); break;
      case 'sweep': this.sweep(fx); break;
      case 'sprout': this.sprout(fx); break;
      case 'volley': this.volley(fx); break;
      case 'motes': this.motes(fx); break;
      case 'wildfire_leap': this.wildfire(fx); break;
      case 'crystal_burst': this.crystalBurst(fx); break;
      case 'stun_stars': this.stunStars(fx); break;
      case 'eclipse': this.eclipse(fx); break;
      case 'siphon': this.siphon(fx); break;
      case 'spacetime_tear': this.spacetimeTear(fx); break;
      case 'skew_marks': this.skewMarks(fx); break;
    }
  }

  /* ------------------------------------------------------------ Hilfen */

  /** Maßstab: Effektmaßstab etwas vergrößert (Bildstreifen-Sichtung: Formen auf 844×390 sonst zu klein). */
  private get s(): number { return this.k.fxUnit() * 1.3; }
  private c(style: FxStyle, fallback: string): number { return this.k.color(style, fallback); }
  private over<T extends Phaser.GameObjects.GameObject>(o: T): T { return this.k.track(o, this.k.overlay); }

  /** Kurz einblenden, halten, ausblenden und abräumen (ohne Bewegung dieselbe Hüllkurve, nur still). */
  private pulse(o: Obj, dur: number, peak = 1, inShare = 0.2): void {
    o.setAlpha(0);
    const t = Math.max(60, dur);
    this.tw({ targets: o, alpha: peak, duration: Math.max(30, t * inShare), ease: 'Sine.easeOut' });
    this.fadeOut(o, t, 0.35);
  }

  /** Lichtpunkt (Partikeltextur, sonst Kreis). */
  private mote(x: number, y: number, r: number, color: number): Phaser.GameObjects.Image | Phaser.GameObjects.Arc {
    const scene = this.k.scene;
    if (scene.textures.exists('battle:mote')) {
      // Weicher 16-px-Lichtpunkt: sichtbarer Kern etwa ein Drittel des Bildes – daher deutlich größer skaliert.
      return this.over(scene.add.image(x, y, 'battle:mote').setTint(color).setScale((r * 2.6) / 8).setBlendMode(Phaser.BlendModes.ADD));
    }
    return this.over(scene.add.circle(x, y, r, color, 0.9).setBlendMode(Phaser.BlendModes.ADD));
  }

  /** Kleiner Lichtstoß am Einschlag. */
  private burst(at: Point, radius: number, color: number, dur: number): void {
    const g = this.over(this.k.scene.add.circle(at.x, at.y, radius, color, 0.55).setBlendMode(Phaser.BlendModes.ADD));
    g.setScale(this.k.motion ? 0.3 : 1);
    this.tw({ targets: g, scale: 1.15, alpha: 0, duration: Math.max(80, dur), ease: 'Cubic.easeOut', onComplete: () => g.destroy() });
  }

  private seed(fx: MinorFx, salt: number): () => number {
    const p = fx.to ?? fx.from ?? { x: 0, y: 0 };
    return rng(Math.round(p.x * 7 + p.y * 13 + salt));
  }

  /* ------------------------------------------------------------ Grund- und Zweitzauber */

  /** Blitzschlag/Donnerkette: verzweigter Blitz vom Wirker ins Ziel; `chain` springt danach von Ziel zu Ziel. */
  private bolt(fx: MinorFx): void {
    if (!fx.from) return;
    const hops: [Point, Point][] = [];
    const ends = fx.targets.length > 0 ? fx.targets : fx.to ? [fx.to] : [];
    if (ends.length === 0) return;
    hops.push([fx.from, ends[0]!]);
    if (fx.chain) for (let i = 1; i < ends.length; i++) hops.push([ends[i - 1]!, ends[i]!]);
    // Kette auf einen einzelnen Gegner: der Blitz zuckt noch zweimal über ihm (die Folgetreffer der Karte).
    if (fx.chain && ends.length === 1) { const e = ends[0]!; hops.push([{ x: e.x - 50 * this.s, y: e.y - 70 * this.s }, e], [{ x: e.x + 50 * this.s, y: e.y - 60 * this.s }, e]); }
    const color = this.c(fx.style, '#9ad0ff');
    const r = this.seed(fx, 3);
    const leg = fx.dur / (hops.length + 1);
    hops.forEach(([a, b], i) => this.k.later(i * leg * 0.8, () => {
      const g = this.over(this.k.scene.add.graphics()).setBlendMode(Phaser.BlendModes.ADD);
      const main = jagged(a, b, 5, Math.max(14, Math.hypot(b.x - a.x, b.y - a.y) * 0.12), r);
      g.lineStyle(12 * this.s, color, 0.3).strokePoints(V(main));
      g.lineStyle(5 * this.s, color, 0.7).strokePoints(V(main));
      g.lineStyle(2.4 * this.s, BOLT, 1).strokePoints(V(main));
      for (let f = 0; f < Math.max(0, fx.count - 1); f++) {
        const from = main[2 + Math.floor(r() * Math.max(1, main.length - 4))] ?? a;
        const tip = { x: from.x + (r() - 0.3) * 60 * this.s, y: from.y + (r() - 0.5) * 50 * this.s };
        g.lineStyle(1.4 * this.s, BOLT, 0.8).strokePoints(V(jagged(from, tip, 3, 10 * this.s, r)));
      }
      const life = Math.max(120, leg * 1.6);
      if (this.k.motion) {
        g.setAlpha(1);
        this.tw({ targets: g, alpha: 0.25, duration: 50, yoyo: true, repeat: 1 });
        this.tw({ targets: g, alpha: 0, delay: life * 0.6, duration: life * 0.4, onComplete: () => g.destroy() });
      } else this.pulse(g, life);
      this.burst(b, 26 * this.s, color, life);
    }));
  }

  /** Schattenklinge: sichelförmige Hiebe über dem Ziel, über Kreuz, mit dunklem Nachschein. */
  private slash(fx: MinorFx): void {
    const color = this.c(fx.style, '#8a4fd8');
    for (const at of fx.targets) {
      for (let i = 0; i < fx.count; i++) {
        this.k.later((i * fx.dur) / (fx.count + 2), () => {
          const g = this.over(this.k.scene.add.graphics({ x: at.x, y: at.y }));
          const R = 62 * this.s * fx.size;
          const dir = i % 2 === 0 ? 1 : -1;
          // Sichel: Fläche zwischen zwei Bögen, außen dunkel, innen helle Schneide.
          const pts: Point[] = [];
          for (let k = 0; k <= 16; k++) { const a = -1.1 + (2.2 * k) / 16; pts.push({ x: Math.cos(a) * R, y: Math.sin(a) * R }); }
          for (let k = 16; k >= 0; k--) { const a = -1.1 + (2.2 * k) / 16; const w = 0.78 + 0.12 * Math.sin((k / 16) * Math.PI); pts.push({ x: Math.cos(a) * R * w + R * 0.12, y: Math.sin(a) * R * w }); }
          g.fillStyle(SHADOW, 0.7).fillPoints(V(pts), true);
          g.lineStyle(3 * this.s, color, 1).strokePoints(V(pts.slice(0, 17)));
          g.lineStyle(1.4 * this.s, 0xe8d8ff, 0.95).strokePoints(V(pts.slice(0, 17)));
          g.setRotation(dir * 0.7 + (dir < 0 ? Math.PI : 0)).setScale(this.k.motion ? 0.55 : 1);
          const life = Math.max(160, fx.dur * 0.55);
          if (this.k.motion) this.tw({ targets: g, scale: 1.05, rotation: g.rotation + dir * 0.6, duration: life * 0.45, ease: 'Cubic.easeOut' });
          this.pulse(g, life, 1, 0.1);
        });
      }
    }
  }

  /** Seelenraub: blasse Seelenfäden ziehen in Bögen vom Ziel zum Wirker. */
  private drain(fx: MinorFx): void {
    if (!fx.from) return;
    const color = this.c(fx.style, '#b48cff');
    const r = this.seed(fx, 11);
    const home = fx.from;
    for (const src of fx.targets) {
      for (let i = 0; i < fx.count; i++) {
        const delay = (i / fx.count) * fx.dur * 0.55;
        this.k.later(delay, () => {
          const m = this.mote(src.x, src.y, (5 + r() * 4) * this.s, i % 3 === 0 ? 0xf0e6ff : color);
          const bend = (r() - 0.5) * 140 * this.s;
          const travel = Math.max(120, fx.dur * 0.45);
          if (!this.k.motion) { m.setPosition(home.x, home.y); this.pulse(m as unknown as Obj, travel); return; }
          const st = { u: 0 };
          this.tw({
            targets: st, u: 1, duration: travel, ease: 'Sine.easeIn',
            onUpdate: () => {
              const u = st.u, mx = (src.x + home.x) / 2, my = (src.y + home.y) / 2 - 40 * this.s + bend;
              m.setPosition((1 - u) * (1 - u) * src.x + 2 * (1 - u) * u * mx + u * u * home.x, (1 - u) * (1 - u) * src.y + 2 * (1 - u) * u * my + u * u * home.y);
            },
            onComplete: () => m.destroy(),
          });
        });
      }
    }
    this.k.later(fx.dur * 0.7, () => this.burst(home, 30 * this.s, color, fx.dur * 0.3));
  }

  /** Lichtstrahl: Säule aus dem Himmel (Unterkante der Kampfleiste) auf das Ziel, Lichtkranz am Boden. */
  private skyBeam(fx: MinorFx): void {
    const color = this.c(fx.style, '#ffe8a0');
    const top = this.k.hudBottom();
    for (const foot of fx.feet) {
      const h = Math.max(40, foot.y - top);
      const w = 30 * this.s * fx.size;
      const glow = this.over(this.k.scene.add.rectangle(foot.x, top, w * 2.2, h, color, 0.32).setOrigin(0.5, 0).setBlendMode(Phaser.BlendModes.ADD));
      const core = this.over(this.k.scene.add.rectangle(foot.x, top, w * 0.55, h, WHITE, 0.95).setOrigin(0.5, 0).setBlendMode(Phaser.BlendModes.ADD));
      const pool = this.over(this.k.scene.add.ellipse(foot.x, foot.y, w * 4, w * 1.1, color, 0.5).setBlendMode(Phaser.BlendModes.ADD));
      if (this.k.motion) {
        for (const o of [glow, core]) { o.setScale(1, 0); this.tw({ targets: o, scaleY: 1, duration: Math.max(60, fx.dur * 0.18), ease: 'Cubic.easeIn' }); }
        this.tw({ targets: core, scaleX: 0.4, duration: fx.dur * 0.5, delay: fx.dur * 0.3 });
      }
      for (const o of [glow, core, pool]) this.fadeOut(o, fx.dur, 0.4);
      // Lichtfunken sinken in der Säule herab.
      for (let i = 0; i < fx.count; i++) {
        const m = this.mote(foot.x + (i % 2 ? 1 : -1) * w * 0.4 * ((i % 3) + 1) / 3, top + (h * i) / fx.count, 4 * this.s, GOLD);
        if (this.k.motion) this.tw({ targets: m, y: foot.y, alpha: 0, duration: fx.dur * 0.7, delay: i * 30, onComplete: () => m.destroy() });
        else this.pulse(m as unknown as Obj, fx.dur);
      }
    }
  }

  /** Schulsiegel über dem Kopf (Zeitrune, Stern, Sonne, Blatt, Schneeflocke, Flamme, Auge, Funke): erscheint, dreht, vergeht. */
  private glyph(fx: MinorFx): void {
    const color = this.c(fx.style, '#f3d891');
    const R = 22 * this.s * fx.size;
    for (let n = 0; n < fx.heads.length; n++) {
      // Auf dem Oberkörper (Mal auf der Figur), nicht über dem Kopf: dort stehen Name und LP.
      const head = fx.heads[n]!, body = fx.targets[n] ?? head;
      const g = this.over(this.k.scene.add.graphics({ x: body.x, y: (body.y * 2 + head.y) / 3 })).setBlendMode(Phaser.BlendModes.ADD);
      g.fillStyle(color, 0.18).fillCircle(0, 0, R * 1.3);
      g.lineStyle(2.4 * this.s, color, 0.95).strokeCircle(0, 0, R * 1.25);
      g.lineStyle(2.6 * this.s, WHITE, 0.95);
      drawSigil(g, fx.mode ?? 'spark', R, color);
      g.setScale(this.k.motion ? 0.4 : 1);
      if (this.k.motion) {
        this.tw({ targets: g, scale: 1, duration: Math.max(60, fx.dur * 0.25), ease: 'Back.easeOut' });
        this.tw({ targets: g, rotation: fx.mode === 'clock' ? -Math.PI / 3 : Math.PI / 5, duration: fx.dur, ease: fx.mode === 'clock' ? 'Stepped' : 'Sine.easeInOut', easeParams: fx.mode === 'clock' ? [6] : undefined });
      }
      this.pulse(g, fx.dur, 1, 0.15);
    }
  }

  /** Kosmische Verzerrung: der Raum wellt sich – Ringe laufen auseinander, die Mitte dunkelt wie eine Linse. */
  private ripple(fx: MinorFx): void {
    const color = this.c(fx.style, '#b89cff');
    for (const at of fx.targets) {
      const lens = this.over(this.k.scene.add.ellipse(at.x, at.y, 90 * this.s * fx.size, 110 * this.s * fx.size, 0x120a2a, 0.55));
      this.pulse(lens, fx.dur, 0.6);
      const halo = this.over(this.k.scene.add.ellipse(at.x, at.y, 130 * this.s * fx.size, 150 * this.s * fx.size, color, 0.35)).setBlendMode(Phaser.BlendModes.ADD);
      this.pulse(halo, fx.dur, 0.5);
      for (let i = 0; i < fx.count; i++) {
        this.k.later((i * fx.dur) / (fx.count + 1.5), () => {
          const ring = this.over(this.k.scene.add.graphics({ x: at.x, y: at.y })).setBlendMode(Phaser.BlendModes.ADD);
          ring.lineStyle(9 * this.s, color, 0.3).strokeEllipse(0, 0, 100 * this.s * fx.size, 120 * this.s * fx.size);
          ring.lineStyle(3.2 * this.s, i % 2 ? STAR : WHITE, 0.95).strokeEllipse(0, 0, 100 * this.s * fx.size, 120 * this.s * fx.size);
          ring.setScale(this.k.motion ? 0.2 : 0.8);
          const t = Math.max(140, fx.dur * 0.55);
          this.tw({ targets: ring, scale: this.k.motion ? 1.5 : 0.8, alpha: { from: 1, to: 0 }, duration: t, ease: 'Sine.easeOut', onComplete: () => ring.destroy() });
        });
      }
    }
  }

  /** Zeitgefängnis: Zeitringe schließen sich wie ein Käfig um das Ziel, Gitterstäbe aus Licht, Einrasten. */
  private cage(fx: MinorFx): void {
    const color = this.c(fx.style, '#5fe0d2');
    for (let n = 0; n < fx.targets.length; n++) {
      const at = fx.targets[n]!, foot = fx.feet[n] ?? at;
      const h = Math.max(60 * this.s, (foot.y - at.y) * 2.3);
      const w = h * 0.55;
      const root = this.over(this.k.scene.add.container(at.x, at.y));
      const bars = this.k.scene.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
      for (let i = 0; i < 6; i++) { const x = -w / 2 + (w * i) / 5; bars.lineStyle(2 * this.s, color, 0.75).lineBetween(x, -h / 2, x, h / 2); }
      bars.lineStyle(3 * this.s, WHITE, 0.9).strokeEllipse(0, -h / 2, w * 1.05, w * 0.3).strokeEllipse(0, h / 2, w * 1.05, w * 0.3);
      root.add(bars);
      const rings: Phaser.GameObjects.Graphics[] = [];
      for (let i = 0; i < fx.count; i++) {
        const ring = this.k.scene.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
        ring.lineStyle(2.6 * this.s, i % 2 ? WHITE : color, 0.95).strokeEllipse(0, 0, w * 1.3, h * 0.95);
        // Ziffern-Striche auf dem Ring (Zeitbezug).
        for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; ring.lineBetween(Math.cos(a) * w * 0.6, Math.sin(a) * h * 0.44, Math.cos(a) * w * 0.66, Math.sin(a) * h * 0.48); }
        ring.setRotation((i * Math.PI) / fx.count);
        root.add(ring);
        rings.push(ring);
      }
      if (this.k.motion) {
        root.setScale(1.7).setAlpha(0);
        this.tw({ targets: root, scale: 1, alpha: 1, duration: Math.max(80, fx.dur * 0.35), ease: 'Cubic.easeIn' });
        rings.forEach((ring, i) => this.tw({ targets: ring, scaleX: { from: 1, to: 0.35 }, duration: Math.max(120, fx.dur * 0.3), yoyo: true, repeat: 1, delay: i * 60, ease: 'Sine.easeInOut' }));
        this.k.later(fx.dur * 0.4, () => this.burst(at, 34 * this.s, color, 220));
      } else this.pulse(root, fx.dur);
      if (this.k.motion) this.fadeOut(root, fx.dur, 0.25);
    }
  }

  /** Flammensturm: eine Feuerwalze rollt vom Wirker über den Boden durch alle Gegner, an jedem lodert es auf. */
  private sweep(fx: MinorFx): void {
    if (!fx.from || fx.feet.length === 0) return;
    const scene = this.k.scene;
    const color = this.c(fx.style, '#ff8a3a');
    const y = fx.feet.reduce((m, p) => m + p.y, 0) / fx.feet.length;
    const dir = fx.feet[0]!.x >= fx.from.x ? 1 : -1;
    const far = fx.feet.reduce((m, p) => (dir > 0 ? Math.max(m, p.x) : Math.min(m, p.x)), fx.feet[0]!.x) + dir * 60 * this.s;
    const startX = fx.from.x + dir * 40 * this.s;
    const tex = scene.textures.exists('fx:flame_tongue') ? 'fx:flame_tongue' : null;
    const travel = Math.max(120, fx.dur * 0.6);
    for (let i = 0; i < fx.count; i++) {
      const lane = ((i % 3) - 1) * 14 * this.s;
      const delay = (i / fx.count) * fx.dur * 0.25;
      this.k.later(delay, () => {
        const o = tex
          ? scene.add.image(startX, y + lane, tex).setOrigin(0.85, 0.5).setRotation(dir > 0 ? -Math.PI / 2 + 0.25 : -Math.PI / 2 - 0.25).setScale((70 * this.s) / 256, (60 * this.s) / 96)
          : scene.add.ellipse(startX, y + lane, 22 * this.s, 54 * this.s, color, 0.8).setOrigin(0.5, 1);
        o.setBlendMode(Phaser.BlendModes.ADD);
        if (i % 2 && o instanceof Phaser.GameObjects.Image) o.setTint(FIRE_HOT);
        this.over(o);
        if (this.k.motion) this.tw({ targets: o, x: far, duration: travel, ease: 'Sine.easeIn' });
        else o.setX((startX + far) / 2);
        this.fadeOut(o, travel + 60, 0.3);
      });
    }
    // Glutstreifen am Boden und ein Aufflammen, wenn die Walze eine Figur erreicht.
    const scorch = this.k.ground(scene.add.rectangle(Math.min(startX, far), y, Math.abs(far - startX), 18 * this.s, color, 0.35).setOrigin(0, 0.5).setBlendMode(Phaser.BlendModes.ADD));
    this.pulse(scorch, fx.dur, 0.6);
    for (const foot of fx.feet) {
      const k = Math.abs(foot.x - startX) / Math.max(1, Math.abs(far - startX));
      this.k.later(travel * k, () => {
        this.burst({ x: foot.x, y: foot.y - 30 * this.s }, 44 * this.s, FIRE, 320);
        this.flames(foot, 3, 360);
      });
    }
  }

  /** Lodernde Zungen an einem Fußpunkt (gemalte Flammenzunge, sonst Ellipsen). */
  private flames(foot: Point, n: number, dur: number): void {
    const scene = this.k.scene;
    const tex = scene.textures.exists('fx:flame_tongue') ? 'fx:flame_tongue' : null;
    for (let i = 0; i < n; i++) {
      const x = foot.x + (i - (n - 1) / 2) * 16 * this.s;
      const o = tex
        ? scene.add.image(x, foot.y, tex).setOrigin(0.9, 0.5).setRotation(-Math.PI / 2 + (i - 1) * 0.2).setScale((60 * this.s) / 256, (40 * this.s) / 96)
        : scene.add.ellipse(x, foot.y, 16 * this.s, 44 * this.s, FIRE, 0.85).setOrigin(0.5, 1);
      o.setBlendMode(Phaser.BlendModes.ADD);
      if (i % 2 === 0 && o instanceof Phaser.GameObjects.Image) o.setTint(FIRE_HOT);
      this.over(o);
      if (this.k.motion) { o.setScale(o.scaleX * 0.4, o.scaleY * 0.4); this.tw({ targets: o, scaleX: o.scaleX * 2.5, scaleY: o.scaleY * 2.5, duration: dur * 0.4, ease: 'Back.easeOut' }); }
      this.pulse(o, dur, 1, 0.15);
    }
  }

  /** Lebensfunke/Heilende Wurzeln: Blätter wirbeln spiralförmig empor (leaves) oder junge Ranken sprießen (vines). */
  private sprout(fx: MinorFx): void {
    const color = this.c(fx.style, '#7ee07a');
    const r = this.seed(fx, 23);
    fx.feet.forEach((foot, n) => {
      const top = fx.heads[n] ?? { x: foot.x, y: foot.y - 120 * this.s };
      if (fx.mode === 'vines') {
        for (let i = 0; i < fx.count; i++) {
          const side = i % 2 ? 1 : -1;
          const x0 = foot.x + side * (14 + r() * 30) * this.s;
          const hgt = (foot.y - top.y) * (0.55 + r() * 0.35);
          const pts: Point[] = [];
          for (let k = 0; k <= 10; k++) { const u = k / 10; pts.push({ x: x0 + Math.sin(u * 5 + i) * 10 * this.s * u - side * u * 12 * this.s, y: foot.y - hgt * u }); }
          // Abwechselnd hinter und vor der Figur: die Ranken umschließen sie.
          const g = i % 2 ? this.over(this.k.scene.add.graphics()) : this.k.ground(this.k.scene.add.graphics());
          const grow = { n: 1 };
          const paint = () => {
            g.clear();
            const part = pts.slice(0, Math.max(2, Math.round(grow.n)));
            g.lineStyle(5 * this.s, 0x2f6a22, 1).strokePoints(V(part));
            g.lineStyle(2 * this.s, color, 1).strokePoints(V(part));
            for (let q = 3; q < part.length; q += 3) { const p = part[q]!; g.fillStyle(color, 0.95).fillEllipse(p.x + (q % 2 ? 6 : -6) * this.s, p.y, 11 * this.s, 5 * this.s); }
            const tip = part[part.length - 1]!;
            g.fillStyle(0xc8ffb0, 1).fillEllipse(tip.x + side * 5 * this.s, tip.y, 13 * this.s, 6 * this.s);
          };
          if (this.k.motion) this.tw({ targets: grow, n: pts.length, duration: Math.max(80, fx.dur * 0.45), delay: i * 40, onUpdate: paint, onStart: paint });
          else { grow.n = pts.length; paint(); }
          this.pulse(g, fx.dur, 1, 0.05);
        }
        return;
      }
      for (let i = 0; i < fx.count; i++) {
        const leaf = this.over(this.k.scene.add.ellipse(foot.x, foot.y, 16 * this.s, 7 * this.s, i % 3 === 0 ? 0xc8ffb0 : color, 0.95)).setBlendMode(Phaser.BlendModes.ADD);
        const a0 = (i / fx.count) * Math.PI * 2;
        const life = Math.max(140, fx.dur * 0.75);
        if (!this.k.motion) { leaf.setPosition(foot.x + Math.cos(a0) * 30 * this.s, (foot.y + top.y) / 2 + Math.sin(a0) * 20 * this.s); this.pulse(leaf, life); continue; }
        const st = { u: 0 };
        this.tw({
          targets: st, u: 1, duration: life, delay: i * 25, ease: 'Sine.easeOut',
          onUpdate: () => {
            const a = a0 + st.u * Math.PI * 2.2, rad = (34 - 14 * st.u) * this.s;
            leaf.setPosition(foot.x + Math.cos(a) * rad, foot.y - (foot.y - top.y) * st.u * 1.05 + Math.sin(a) * rad * 0.3).setRotation(a);
            leaf.setAlpha(st.u < 0.8 ? 1 : (1 - st.u) * 5);
          },
          onComplete: () => leaf.destroy(),
        });
      }
    });
  }

  /** Eissplitter: Salve aus mehreren Splittern im Fächer vom Wirker ins Ziel. */
  private volley(fx: MinorFx): void {
    if (!fx.from || !fx.to) return;
    const scene = this.k.scene;
    const from = fx.from, to = fx.to;
    const tex = fx.style.texture && scene.textures.exists(fx.style.texture) ? fx.style.texture : null;
    const color = this.c(fx.style, '#bfe8ff');
    const travel = Math.max(100, fx.dur * 0.5);
    const ang = Math.atan2(to.y - from.y, to.x - from.x);
    for (let i = 0; i < fx.count; i++) {
      const off = (i - (fx.count - 1) / 2) * 18 * this.s;
      const sx = from.x - Math.sin(ang) * off, sy = from.y + Math.cos(ang) * off;
      const ex = to.x - Math.sin(ang) * off * 0.25, ey = to.y + Math.cos(ang) * off * 0.25;
      this.k.later((i / fx.count) * (fx.dur - travel), () => {
        const o = tex
          ? scene.add.image(sx, sy, tex).setScale((48 * this.s) / Math.max(1, scene.textures.getFrame(tex)?.width ?? 512))
          : scene.add.ellipse(sx, sy, 32 * this.s, 9 * this.s, color, 0.95);
        o.setRotation(Math.atan2(ey - sy, ex - sx)).setBlendMode(Phaser.BlendModes.ADD);
        this.over(o);
        if (this.k.motion) this.tw({ targets: o, x: ex, y: ey, duration: travel, ease: 'Quad.easeIn', onComplete: () => { o.destroy(); this.burst({ x: ex, y: ey }, 18 * this.s, color, 220); } });
        else { o.setPosition(ex, ey); this.pulse(o, travel); }
      });
    }
  }

  /** Lichtfunken: steigen um die Figur auf (rise, z. B. Kraft sammeln) oder sinken auf sie herab (fall, Segen). */
  private motes(fx: MinorFx): void {
    const color = this.c(fx.style, '#ffe8a0');
    const r = this.seed(fx, 31);
    fx.feet.forEach((foot, n) => {
      const top = fx.heads[n] ?? { x: foot.x, y: foot.y - 120 * this.s };
      for (let i = 0; i < fx.count; i++) {
        const x = foot.x + (r() - 0.5) * 70 * this.s;
        const lo = foot.y - 8 * this.s, hi = top.y - 30 * this.s;
        const [y0, y1] = fx.mode === 'fall' ? [hi - 40 * this.s, (lo + top.y) / 2] : [lo, hi];
        const m = this.mote(x, y0, (3 + r() * 3) * this.s, i % 4 === 0 ? WHITE : color);
        const life = Math.max(120, fx.dur * (0.5 + r() * 0.4));
        if (this.k.motion) {
          m.setAlpha(0);
          this.tw({ targets: m, alpha: 1, duration: life * 0.2, delay: i * 18 });
          this.tw({ targets: m, y: y1, x: x + (r() - 0.5) * 20 * this.s, duration: life, delay: i * 18, ease: 'Sine.easeInOut' });
          this.tw({ targets: m, alpha: 0, duration: life * 0.3, delay: i * 18 + life * 0.7, onComplete: () => m.destroy() });
        } else { m.setY((y0 + y1) / 2); this.pulse(m as unknown as Obj, life); }
      }
    });
  }

  /* ------------------------------------------------------------ Elementarreaktionen */

  /**
   * Wildfeuer: aus dem brennenden Ziel springen Feuerbögen auf jeden Gegner (auch zurück auf das Ziel selbst, es lodert
   * auf) – sichtbar „die Verbrennung springt auf alle Gegner über“.
   */
  private wildfire(fx: MinorFx): void {
    const origin = fx.to ?? fx.targets[0];
    if (!origin) return;
    const scene = this.k.scene;
    this.burst(origin, 60 * this.s, FIRE, fx.dur * 0.4);
    const base = fx.feet.find((_f, i) => fx.targets[i]?.x === origin.x) ?? { x: origin.x, y: origin.y + 50 * this.s };
    this.flames(base, 4, fx.dur * 0.5);
    // Feuerring läuft am Boden vom Ziel nach außen (über alle Gegner hinweg): die Glut breitet sich aus.
    const reach = Math.max(170 * this.s, ...fx.feet.map((f) => Math.abs(f.x - base.x) + 80 * this.s));
    const ringN = this.k.low ? 8 : 16;
    for (let i = 0; i < ringN; i++) {
      const a = (i / ringN) * Math.PI * 2;
      const tongue = scene.textures.exists('fx:flame_tongue')
        ? scene.add.image(base.x, base.y, 'fx:flame_tongue').setOrigin(0.9, 0.5).setRotation(-Math.PI / 2).setScale((46 * this.s) / 256, (30 * this.s) / 96)
        : scene.add.ellipse(base.x, base.y, 12 * this.s, 34 * this.s, FIRE, 0.85).setOrigin(0.5, 1);
      tongue.setBlendMode(Phaser.BlendModes.ADD);
      this.k.ground(tongue);
      const tx = base.x + Math.cos(a) * reach, ty = base.y + Math.sin(a) * reach * 0.22;
      if (this.k.motion) this.tw({ targets: tongue, x: tx, y: ty, duration: fx.dur * 0.55, delay: fx.dur * 0.1, ease: 'Cubic.easeOut' });
      else tongue.setPosition((base.x + tx) / 2, (base.y + ty) / 2);
      this.pulse(tongue, fx.dur * 0.75, 0.9, 0.15);
    }
    const travel = Math.max(120, fx.dur * 0.35);
    fx.feet.forEach((foot, n) => {
      const dest = fx.targets[n] ?? foot;
      const delay = fx.dur * 0.15 + n * 70;
      // Mehrere Glutfunken je Bogen: der Kopf groß, die Schweife kleiner.
      for (let i = 0; i < Math.max(2, Math.round(fx.count / Math.max(1, fx.feet.length))); i++) {
        this.k.later(delay + i * 45, () => {
          const m = this.mote(origin.x, origin.y, (i === 0 ? 11 : 6) * this.s, i === 0 ? FIRE_HOT : FIRE);
          const lift = 90 * this.s + Math.abs(dest.x - origin.x) * 0.25;
          if (!this.k.motion) { m.setPosition(dest.x, dest.y); this.pulse(m as unknown as Obj, travel); return; }
          const st = { u: 0 };
          this.tw({
            targets: st, u: 1, duration: travel, ease: 'Sine.easeInOut',
            onUpdate: () => m.setPosition(origin.x + (dest.x - origin.x) * st.u, origin.y + (dest.y - origin.y) * st.u - Math.sin(st.u * Math.PI) * lift),
            onComplete: () => m.destroy(),
          });
        });
      }
      this.k.later(delay + travel, () => {
        this.flames(foot, 3, fx.dur * 0.5);
        const ring = this.k.ground(scene.add.ellipse(foot.x, foot.y, 90 * this.s, 26 * this.s, FIRE, 0.5).setBlendMode(Phaser.BlendModes.ADD));
        this.pulse(ring, fx.dur * 0.5, 0.8);
      });
    });
  }

  /** Kristallentladung: Kristallhülle schließt sich um das Ziel, Blitze knistern darüber, dann birst sie in Splitter. */
  private crystalBurst(fx: MinorFx): void {
    const scene = this.k.scene;
    const r = this.seed(fx, 41);
    for (let n = 0; n < fx.targets.length; n++) {
      const at = fx.targets[n]!, foot = fx.feet[n] ?? at;
      const h = Math.max(80 * this.s, (foot.y - at.y) * 2.9), w = h * 0.62;
      const shell = this.over(scene.add.graphics({ x: at.x, y: at.y }));
      const facets: Point[] = [{ x: 0, y: -h / 2 }, { x: w / 2, y: -h * 0.22 }, { x: w * 0.44, y: h * 0.3 }, { x: 0, y: h / 2 }, { x: -w * 0.44, y: h * 0.3 }, { x: -w / 2, y: -h * 0.22 }];
      shell.fillStyle(ICE, 0.28).fillPoints(V(facets), true);
      shell.lineStyle(2.6 * this.s, ICE, 0.95).strokePoints(V(facets), true);
      shell.lineStyle(1.2 * this.s, ICE_DEEP, 0.8);
      for (const p of facets) shell.lineBetween(0, 0, p.x * 0.7, p.y * 0.7);
      const close = Math.max(60, fx.dur * 0.25);
      if (this.k.motion) { shell.setScale(0.3, 0.1); this.tw({ targets: shell, scaleX: 1, scaleY: 1, duration: close, ease: 'Back.easeOut' }); }
      shell.setAlpha(1);
      // Entladung: kurze gezackte Blitze laufen über die Hülle.
      const arcs = this.over(scene.add.graphics({ x: at.x, y: at.y })).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
      for (let i = 0; i < 5; i++) {
        const a = facets[i]!, b = facets[(i + 2) % facets.length]!;
        const line = jagged(a, b, 3, 10 * this.s, r);
        arcs.lineStyle(5 * this.s, 0x9ad0ff, 0.35).strokePoints(V(line));
        arcs.lineStyle(1.8 * this.s, BOLT, 1).strokePoints(V(line));
      }
      this.k.later(close, () => {
        if (this.k.motion) this.tw({ targets: arcs, alpha: { from: 1, to: 0.2 }, duration: 60, yoyo: true, repeat: 2, onComplete: () => arcs.setAlpha(0) });
        else this.pulse(arcs, close);
      });
      this.k.later(Math.max(close * 2.2, fx.dur * 0.55), () => {
        arcs.destroy();
        shell.destroy();
        this.burst(at, 70 * this.s, ICE, 300);
        const shardTex = scene.textures.exists('fx:ice_shard') ? 'fx:ice_shard' : null;
        for (let i = 0; i < fx.count; i++) {
          const a = (i / fx.count) * Math.PI * 2 + r() * 0.3;
          const o = shardTex
            ? scene.add.image(at.x, at.y, shardTex).setScale((30 * this.s) / Math.max(1, scene.textures.getFrame(shardTex)?.width ?? 512))
            : scene.add.ellipse(at.x, at.y, 20 * this.s, 6 * this.s, ICE, 0.95);
          o.setRotation(a).setBlendMode(Phaser.BlendModes.ADD);
          this.over(o);
          const d = (60 + r() * 50) * this.s;
          if (this.k.motion) this.tw({ targets: o, x: at.x + Math.cos(a) * d, y: at.y + Math.sin(a) * d * 0.8, alpha: 0, duration: 420, ease: 'Cubic.easeOut', onComplete: () => o.destroy() });
          else { o.setPosition(at.x + Math.cos(a) * d * 0.5, at.y + Math.sin(a) * d * 0.4); this.pulse(o, 400); }
        }
      });
    }
  }

  /** Betäubungssterne: kleine Sterne kreisen über dem Kopf (nur wenn die Reaktion wirklich betäubt hat, params.when). */
  private stunStars(fx: MinorFx): void {
    const color = this.c(fx.style, '#fff1a8');
    for (const head of fx.heads) {
      // Auf Kopfhöhe, unter dem Namensschild (das über dem Kopfpunkt beginnt).
      const root = this.over(this.k.scene.add.container(head.x, head.y + 14 * this.s));
      const stars: Phaser.GameObjects.Graphics[] = [];
      for (let i = 0; i < fx.count; i++) {
        const g = this.k.scene.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
        g.fillStyle(i % 2 ? WHITE : color, 1).fillPoints(V(starPoints(5, 8 * this.s, 3.4 * this.s)), true);
        root.add(g);
        stars.push(g);
      }
      const ring = this.k.scene.add.graphics();
      ring.lineStyle(1.4 * this.s, color, 0.5).strokeEllipse(0, 0, 70 * this.s, 16 * this.s);
      root.addAt(ring, 0);
      const st = { a: 0 };
      const place = () => stars.forEach((g, i) => { const a = st.a + (i / stars.length) * Math.PI * 2; g.setPosition(Math.cos(a) * 35 * this.s, Math.sin(a) * 8 * this.s).setScale(0.75 + 0.25 * Math.sin(a)); });
      place();
      if (this.k.motion) this.tw({ targets: st, a: Math.PI * 4, duration: fx.dur, onUpdate: place });
      this.pulse(root, fx.dur, 1, 0.15);
    }
  }

  /**
   * Arkane Finsternis. mode disc: eine schwarze Sonne mit goldener Korona schiebt sich über das Ziel. mode purge
   * (nur wenn der Server entfernte Stärkungen meldet): goldene Splitter werden vom Körper gerissen und von ihr verschluckt.
   */
  private eclipse(fx: MinorFx): void {
    const scene = this.k.scene;
    for (let n = 0; n < fx.heads.length; n++) {
      const head = fx.heads[n]!, body = fx.targets[n] ?? head;
      // Die schwarze Sonne schiebt sich vor den Oberkörper des Ziels (nicht über Namensschild und LP).
      const R = Math.max(26 * this.s, Math.min(60 * this.s, (body.y - head.y) * 0.55)) * fx.size;
      const cx = body.x, cy = (body.y + head.y) / 2;
      if (fx.mode === 'purge') {
        const fly = Math.max(120, fx.dur * 0.7);
        for (let i = 0; i < fx.count; i++) {
          this.k.later(Math.min(i * 50, Math.max(0, fx.dur - fly)), () => {
            const sx = body.x + ((i % 3) - 1) * 22 * this.s, sy = body.y + ((i % 2) - 0.5) * 30 * this.s;
            const shard = this.over(scene.add.rectangle(sx, sy, 8 * this.s, 8 * this.s, GOLD, 1).setRotation(Math.PI / 4).setBlendMode(Phaser.BlendModes.ADD));
            if (this.k.motion) this.tw({ targets: shard, x: cx, y: cy, scale: 0.2, rotation: Math.PI * 2, duration: fly, ease: 'Cubic.easeIn', onComplete: () => shard.destroy() });
            else this.pulse(shard, fx.dur * 0.8);
          });
        }
        continue;
      }
      const corona = this.over(scene.add.circle(cx, cy, R * 1.45, GOLD, 0.55).setBlendMode(Phaser.BlendModes.ADD));
      const disc = this.over(scene.add.circle(cx, cy, R, SHADOW, 1));
      const rim = this.over(scene.add.graphics({ x: cx, y: cy })).setBlendMode(Phaser.BlendModes.ADD);
      rim.lineStyle(2.4 * this.s, 0xfff1cf, 0.95).strokeCircle(0, 0, R * 1.04);
      rim.lineStyle(2 * this.s, VIOLET, 0.9).strokeCircle(0, 0, R * 1.2);
      if (this.k.motion) {
        disc.setX(cx - R * 1.6);
        this.tw({ targets: disc, x: cx, duration: Math.max(80, fx.dur * 0.3), ease: 'Cubic.easeOut' });
        this.tw({ targets: corona, scale: { from: 0.7, to: 1.1 }, duration: fx.dur * 0.5, yoyo: true });
      }
      for (const o of [corona, disc, rim] as Obj[]) this.pulse(o, fx.dur, o === corona ? 0.6 : 1, 0.15);
    }
  }

  /** Lebensraub der Arkanen Finsternis: geflochtener Strom aus Schatten und Licht vom Ziel zum Wirker. */
  private siphon(fx: MinorFx): void {
    if (!fx.from || !fx.to) return;
    const a = fx.to, b = fx.from;
    const travel = Math.max(140, fx.dur * 0.5);
    // Zwei sich umwindende Bänder (Schatten und Licht) zeigen die Bahn, die Lichtpunkte strömen darauf zum Wirker.
    const len0 = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx0 = -(b.y - a.y) / len0, ny0 = (b.x - a.x) / len0;
    const ribbon = this.over(this.k.scene.add.graphics()).setBlendMode(Phaser.BlendModes.ADD);
    for (const [strand, col] of [[0, VIOLET], [1, GOLD]] as const) {
      const pts: Point[] = [];
      for (let k = 0; k <= 32; k++) {
        const u = k / 32, w = Math.sin(u * Math.PI * 3 + (strand ? Math.PI : 0)) * 18 * this.s * Math.sin(u * Math.PI);
        pts.push({ x: a.x + (b.x - a.x) * u + nx0 * w, y: a.y + (b.y - a.y) * u + ny0 * w - Math.sin(u * Math.PI) * 30 * this.s });
      }
      ribbon.lineStyle(6 * this.s, col, 0.25).strokePoints(V(pts));
      ribbon.lineStyle(2 * this.s, col, 0.8).strokePoints(V(pts));
    }
    this.pulse(ribbon, fx.dur, 0.9, 0.25);
    for (let i = 0; i < fx.count; i++) {
      const strand = i % 2;
      this.k.later((i / fx.count) * (fx.dur - travel), () => {
        const m = this.mote(a.x, a.y, 6 * this.s, strand ? GOLD : VIOLET);
        if (!this.k.motion) { m.setPosition(b.x, b.y); this.pulse(m as unknown as Obj, travel); return; }
        const st = { u: 0 };
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
        this.tw({
          targets: st, u: 1, duration: travel, ease: 'Sine.easeInOut',
          onUpdate: () => {
            const w = Math.sin(st.u * Math.PI * 3 + (strand ? Math.PI : 0)) * 18 * this.s * Math.sin(st.u * Math.PI);
            m.setPosition(a.x + (b.x - a.x) * st.u + nx * w, a.y + (b.y - a.y) * st.u + ny * w - Math.sin(st.u * Math.PI) * 30 * this.s);
          },
          onComplete: () => m.destroy(),
        });
      });
    }
    this.k.later(fx.dur * 0.75, () => this.burst(b, 40 * this.s, LEAF, fx.dur * 0.25));
  }

  /**
   * Raumzeitbruch: ein linsenförmiger Spalt reißt am Ziel auf – darin Sterne (Raum) und kreisende Zeiger (Zeit), die
   * abwechselnd vor- und zurückspringen; er schnappt mit einem Lichtstoß zu.
   */
  private spacetimeTear(fx: MinorFx): void {
    const scene = this.k.scene;
    const r = this.seed(fx, 53);
    for (const at of fx.targets) {
      const H = 120 * this.s * fx.size, W = 40 * this.s * fx.size;
      const root = this.over(scene.add.container(at.x, at.y));
      // Linse mit gezackten Rändern: rechts und links je eine Bruchkante von Spitze zu Spitze.
      const topP = { x: 0, y: -H / 2 }, botP = { x: 0, y: H / 2 };
      const right = jagged(topP, botP, 3, 8 * this.s, r).map((p, i, arr) => ({ x: p.x + Math.sin((i / (arr.length - 1)) * Math.PI) * W, y: p.y }));
      const left = jagged(botP, topP, 3, 8 * this.s, r).map((p, i, arr) => ({ x: p.x - Math.sin((i / (arr.length - 1)) * Math.PI) * W, y: p.y }));
      const lens = [...right, ...left.slice(1)];
      const g = scene.add.graphics();
      g.fillStyle(0x0a0618, 0.85).fillPoints(V(lens), true);
      g.lineStyle(6 * this.s, TEAL, 0.3).strokePoints(V(lens), true);
      g.lineStyle(2.4 * this.s, 0xcff6ff, 1).strokePoints(V(lens), true);
      root.add(g);
      // Zifferring um den Spalt: zwölf Striche, pulsiert im Takt (Zeit) – außen, damit die Figur sichtbar bleibt.
      const dial = scene.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
      // Nicht höher als der Spalt selbst: darüber stehen Name und LP des Ziels.
      dial.lineStyle(1.6 * this.s, STAR, 0.8).strokeEllipse(0, 0, W * 3.2, H * 0.92);
      for (let k = 0; k < 12; k++) { const u = (k / 12) * Math.PI * 2; dial.lineStyle(2.4 * this.s, k % 3 ? STAR : WHITE, 0.95).lineBetween(Math.cos(u) * W * 1.6, Math.sin(u) * H * 0.46, Math.cos(u) * W * 1.38, Math.sin(u) * H * 0.4); }
      root.addAt(dial, 0);
      if (this.k.motion) this.tw({ targets: dial, scale: { from: 0.85, to: 1.12 }, duration: fx.dur * 0.18, yoyo: true, repeat: 1, ease: 'Stepped', easeParams: [3] });
      const stars = scene.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
      for (let i = 0; i < fx.count * 2; i++) stars.fillStyle(i % 3 ? WHITE : STAR, 0.9).fillCircle((r() - 0.5) * W * 1.1, (r() - 0.5) * H * 0.8, (0.8 + r() * 1.6) * this.s);
      root.add(stars);
      const hands = scene.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
      hands.lineStyle(2.4 * this.s, TEAL, 1).lineBetween(0, 0, 0, -H * 0.3);
      hands.lineStyle(1.6 * this.s, WHITE, 1).lineBetween(0, 0, H * 0.18, 0);
      hands.fillStyle(WHITE, 1).fillCircle(0, 0, 3 * this.s);
      root.add(hands);
      if (this.k.motion) {
        root.setScale(0.05, 1);
        this.tw({ targets: root, scaleX: 1, duration: Math.max(60, fx.dur * 0.2), ease: 'Back.easeOut' });
        // Zeiger: vorwärts, zurück, vorwärts – die Zeit verschiebt sich in beide Richtungen.
        this.tw({ targets: hands, rotation: Math.PI * 1.5, duration: fx.dur * 0.25, delay: fx.dur * 0.15, ease: 'Stepped', easeParams: [6] });
        this.tw({ targets: hands, rotation: -Math.PI, duration: fx.dur * 0.25, delay: fx.dur * 0.42, ease: 'Stepped', easeParams: [6] });
        this.tw({ targets: stars, rotation: 0.6, duration: fx.dur });
        this.tw({ targets: root, scaleX: 0.02, duration: Math.max(60, fx.dur * 0.12), delay: fx.dur * 0.72, ease: 'Cubic.easeIn' });
        this.k.later(fx.dur * 0.82, () => this.burst(at, 60 * this.s, TEAL, fx.dur * 0.18));
      }
      this.fadeOut(root, fx.dur, this.k.motion ? 0.12 : 0.35);
    }
  }

  /**
   * Dauerpfeile des Raumzeitbruchs, je Seite ein eigener Schritt (nur bei der vom Server gemeldeten Verschiebung):
   * mode debuff = Schwächungen +1 (rote Pfeile steigen links), mode buff = Stärkungen −1 (grüne sinken rechts).
   */
  private skewMarks(fx: MinorFx): void {
    const scene = this.k.scene;
    const up = fx.mode !== 'buff';
    const side = up ? -1 : 1;
    for (const head of fx.heads) {
      for (let i = 0; i < fx.count; i++) {
        const g = this.over(scene.add.graphics({ x: head.x + side * 40 * this.s, y: head.y + (up ? 10 : -30) * this.s - i * 14 * this.s })).setBlendMode(Phaser.BlendModes.ADD);
        const c = up ? 0xff8a7a : 0x9ff0b0, d = up ? -1 : 1;
        g.lineStyle(3 * this.s, c, 1).strokePoints(V([{ x: -9 * this.s, y: -d * 5 * this.s }, { x: 0, y: d * 5 * this.s }, { x: 9 * this.s, y: -d * 5 * this.s }]));
        const life = Math.max(160, fx.dur * 0.7);
        if (this.k.motion) this.tw({ targets: g, y: g.y + d * 26 * this.s, duration: life, delay: i * 90, ease: 'Sine.easeOut' });
        this.k.later(i * 90, () => this.pulse(g, life, 1, 0.2));
        g.setAlpha(0);
      }
    }
  }
}

/** Sternpunkte (n Zacken, Außen-/Innenradius). */
function starPoints(n: number, outer: number, inner: number): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    const r = i % 2 === 0 ? outer : inner;
    pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
  }
  return pts;
}

/** Zeichnet ein Schulsiegel in den Grafikpinsel (Ursprung = Mitte, Radius R); `bolt` (Sturm) nutzt der Runenschild des Bosses. */
export function drawSigil(g: Phaser.GameObjects.Graphics, sigil: string, R: number, color: number): void {
  switch (sigil) {
    case 'clock':
      for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; g.lineBetween(Math.cos(a) * R * 0.8, Math.sin(a) * R * 0.8, Math.cos(a) * R, Math.sin(a) * R); }
      g.lineBetween(0, 0, 0, -R * 0.7);
      g.lineBetween(0, 0, R * 0.45, R * 0.2);
      break;
    case 'star':
      g.fillStyle(color, 0.6).fillPoints(V(starPoints(5, R, R * 0.42)), true);
      g.strokePoints(V(starPoints(5, R, R * 0.42)), true);
      break;
    case 'sun':
      g.fillStyle(color, 0.55).fillCircle(0, 0, R * 0.45);
      for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; g.lineBetween(Math.cos(a) * R * 0.6, Math.sin(a) * R * 0.6, Math.cos(a) * R, Math.sin(a) * R); }
      break;
    case 'leaf': {
      const pts: Point[] = [];
      for (let k = 0; k <= 12; k++) { const u = k / 12; pts.push({ x: Math.sin(u * Math.PI) * R * 0.5, y: R - 2 * R * u }); }
      for (let k = 12; k >= 0; k--) { const u = k / 12; pts.push({ x: -Math.sin(u * Math.PI) * R * 0.5, y: R - 2 * R * u }); }
      g.fillStyle(color, 0.5).fillPoints(V(pts), true);
      g.strokePoints(V(pts), true);
      g.lineBetween(0, R, 0, -R * 0.8);
      break;
    }
    case 'snowflake':
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        g.lineBetween(0, 0, c * R, s * R);
        const mx = c * R * 0.6, my = s * R * 0.6;
        g.lineBetween(mx, my, mx + Math.cos(a + 0.7) * R * 0.3, my + Math.sin(a + 0.7) * R * 0.3);
        g.lineBetween(mx, my, mx + Math.cos(a - 0.7) * R * 0.3, my + Math.sin(a - 0.7) * R * 0.3);
      }
      break;
    case 'flame': {
      const pts: Point[] = [];
      for (let k = 0; k <= 20; k++) { const u = (k / 20) * Math.PI * 2; pts.push({ x: Math.sin(u) * R * 0.55 * (1 - 0.5 * Math.max(0, -Math.cos(u))), y: -Math.cos(u) * R * (Math.cos(u) > 0 ? 1 : 0.6) }); }
      g.fillStyle(color, 0.55).fillPoints(V(pts), true);
      g.strokePoints(V(pts), true);
      break;
    }
    case 'bolt': {
      const pts: Point[] = [{ x: R * 0.15, y: -R }, { x: -R * 0.45, y: R * 0.1 }, { x: -R * 0.02, y: R * 0.1 }, { x: -R * 0.2, y: R }, { x: R * 0.45, y: -R * 0.15 }, { x: R * 0.02, y: -R * 0.15 }];
      g.fillStyle(color, 0.6).fillPoints(V(pts), true);
      g.strokePoints(V(pts), true);
      break;
    }
    case 'eye':
      g.strokeEllipse(0, 0, R * 2, R * 0.9);
      g.fillStyle(color, 0.8).fillCircle(0, 0, R * 0.3);
      break;
    default:
      g.fillStyle(color, 0.7).fillPoints(V(starPoints(4, R, R * 0.25)), true);
  }
}
