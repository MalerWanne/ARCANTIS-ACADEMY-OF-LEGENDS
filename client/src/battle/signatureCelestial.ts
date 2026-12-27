// Himmlisch – „Ruf des Sonnenphönix“ (M3-C Task 22, Direktive 06: „Ein majestätischer goldener Phönix erscheint
// zwischen Lichtstrahlen und magischen Federn“). Eigene Zeichenmittel: Licht, das in Strahlenbündeln von oben in die
// Arena fällt (light.mood radiant), Kamera, die vom Himmel mit dem Phönix herabsinkt (sky_descend), Lichtpuls statt
// Beben (flare), Versengen als Trefferreaktion (sear), Lichtsäulen (sun_rays), Federwirbel (feather_storm), Sturzflug
// mit Sonnenstoß (sun_dive) und Sonnenring auf dem Wirker (sun_halo). Profil Niedrig: weniger Teile, keine Zierteile;
// reduzierte Bewegung: nichts fliegt oder wandert – Formen blenden nur ein und aus. Keine Kampfinformation hier.
import Phaser from 'phaser';
import { ACTOR_BOX } from './layout';
import { puffTexture, shaftTexture, vignetteTexture } from './softTextures';
import type { FxStyle, Point } from './stepRunner';
import type { FxFighter } from './arenaFx';
import { rng, SigPart, V } from './sigKit';

const GOLD = 0xffd36a, SUN_WHITE = 0xfff4d6, SUN_DEEP = 0xffa83a, WARM = 0xffe2a0;
const FEATHER = 'fx:light_feather';

export class CelestialFx extends SigPart {
  /* ------------------------------------------------------------ Licht, Kamera, Puls, Treffer */

  /**
   * Strahlen von oben (LIGHT_BEHAVIOUR radiant: beams/above): Die Arena dämpft sich leicht, dann gießt sich warmes Licht
   * von oben herein, und drei breite Strahlenbündel senken sich schräg (Licht von oben links) herab und wandern langsam.
   */
  light(dur: number, strength: number): void {
    const { scene } = this.k;
    const { width: w, height: h } = scene.scale;
    const fadeIn = Math.max(80, Math.min(600, dur * 0.15));
    const veil = this.k.ground(scene.add.rectangle(0, 0, w, h, 0x140c02, 1).setOrigin(0).setAlpha(0));
    this.tw({ targets: veil, alpha: Math.min(0.5, 0.3 * (strength / 0.5)), duration: fadeIn });
    this.fadeOut(veil, dur, 0.2);
    const shaft = shaftTexture(scene);
    if (shaft) {
      // Warmes Licht ergießt sich vom oberen Rand in die Arena.
      const pour = this.k.ground(scene.add.image(w / 2, 0, shaft).setOrigin(0.5, 0).setDisplaySize(w * 1.3, h * 0.95).setTint(WARM).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0));
      if (this.k.motion) { pour.setScale(pour.scaleX, 0); this.tw({ targets: pour, scaleY: (h * 0.95) / 256, duration: dur * 0.3, ease: 'Sine.easeOut' }); }
      this.tw({ targets: pour, alpha: 0.32 * Math.min(1.4, strength / 0.5), duration: fadeIn * 1.5 });
      this.fadeOut(pour, dur, 0.22);
      const n = this.k.low ? 2 : 3;
      for (let i = 0; i < n; i++) {
        const x = w * (0.18 + (i / Math.max(1, n - 1)) * 0.64);
        const beam = this.k.ground(scene.add.image(x, -h * 0.05, shaft).setOrigin(0.5, 0).setTint(i % 2 ? SUN_WHITE : GOLD).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0));
        beam.setDisplaySize(w * 0.14, h * 1.2).setRotation(-0.22 + i * 0.04);
        const full = beam.scaleY;
        if (this.k.motion) {
          // Bündel senken sich nacheinander herab und wandern danach langsam (die Sonne zieht).
          beam.setScale(beam.scaleX, 0);
          this.tw({ targets: beam, scaleY: full, duration: dur * 0.25, delay: i * 180, ease: 'Cubic.easeOut' });
          this.tw({ targets: beam, rotation: beam.rotation + 0.09, x: x + w * 0.03, duration: dur * 0.7, delay: dur * 0.2, ease: 'Sine.easeInOut' });
        }
        this.tw({ targets: beam, alpha: 0.42, duration: fadeIn * 1.5, delay: i * 120 });
        this.fadeOut(beam, dur, 0.22);
      }
    }
    const vig = vignetteTexture(scene);
    if (vig) {
      const img = this.k.ground(scene.add.image(w / 2, h / 2, vig).setDisplaySize(w * 1.02, h * 1.02).setTint(SUN_DEEP).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0));
      this.tw({ targets: img, alpha: 0.28, duration: fadeIn * 2 });
      this.fadeOut(img, dur, 0.2);
    }
  }

  /** Vom Himmel herab (sky_descend): Blick nach oben in die Strahlen, dann sinkt die Kamera mit dem Phönix zum Ziel. */
  cameraPath(at: Point, dur: number): void {
    const cam = this.k.scene.cameras.main;
    const { width: w, height: h } = this.k.scene.scale;
    const z = 1.12;
    const cx = (x: number) => Math.min(w - w / (2 * z), Math.max(w / (2 * z), x));
    const cy = (y: number) => Math.min(h - h / (2 * z), Math.max(h / (2 * z), y));
    const back = Math.max(120, dur * 0.18);
    this.k.cameraBounds(dur + 40);
    cam.setBounds(0, 0, w, h);
    cam.zoomTo(z, dur * 0.15, 'Sine.easeOut', true);
    cam.pan(cx(w / 2), cy(0), dur * 0.15, 'Sine.easeOut', true);
    this.k.later(dur * 0.25, () => cam.pan(cx(w / 2 + (at.x - w / 2) * 0.3), cy(h / 2 + (at.y - h / 2) * 0.35), dur * 0.5, 'Sine.easeInOut', true));
    this.k.later(dur - back, () => { const sc = this.k.scene.scale; cam.pan(sc.width / 2, sc.height / 2, back, 'Sine.easeInOut', true); cam.zoomTo(1, back, 'Sine.easeInOut', true); });
  }

  /** Lichtpuls (flare): ein kurzer Zoomstoß nach vorn, der weich ausläuft, mit einem hellen, waagerechten Zittern. */
  shake(dur: number, intensity: number): void {
    const cam = this.k.scene.cameras.main;
    const z0 = cam.zoom;
    cam.zoomTo(z0 * (1 + intensity * 4), Math.max(50, dur * 0.12), 'Expo.easeOut', true);
    this.k.later(Math.max(50, dur * 0.12), () => cam.zoomTo(z0, Math.max(80, dur * 0.6), 'Sine.easeOut', true));
    cam.shake(Math.max(60, dur * 0.3), { x: intensity, y: intensity * 0.15 } as unknown as Phaser.Math.Vector2, true);
  }

  /** Versengen (sear): die Figur wird von Licht erfasst, hebt sich leicht, glüht weiß-golden, Funken steigen auf. */
  hitReact(f: FxFighter, dur: number, restore: () => void): void {
    const body = f.body;
    const { scene, overlay } = this.k;
    const sx0 = body.scaleX, sy0 = body.scaleY, y0 = body.y;
    this.tw({ targets: body, y: y0 - 6 * f.scale, scaleX: sx0 * 1.03, scaleY: sy0 * 1.03, duration: dur * 0.25, yoyo: true, hold: dur * 0.35, ease: 'Sine.easeOut', onComplete: restore });
    const h = Math.max(40, -f.anchor);
    const glow = this.k.track(scene.add.ellipse(f.x, f.y - h * 0.5, ACTOR_BOX.w * f.scale * 1.4, h * 1.2, SUN_WHITE, 0.55).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0), overlay);
    this.tw({ targets: glow, alpha: 0.7, duration: dur * 0.15, yoyo: true, hold: dur * 0.3, onComplete: () => glow.destroy() });
    const r = rng(f.x + dur);
    for (let i = 0; i < (this.k.low ? 3 : 7); i++) {
      const sp = this.k.track(scene.add.star(f.x + (r() - 0.5) * ACTOR_BOX.w * f.scale, f.y - r() * h, 4, 1.2 * f.scale, 5 * f.scale, GOLD, 1).setBlendMode(Phaser.BlendModes.ADD), overlay);
      this.tw({ targets: sp, y: sp.y - (30 + r() * 40) * f.scale, alpha: 0, duration: dur * (0.6 + r() * 0.4), delay: r() * dur * 0.3, onComplete: () => sp.destroy() });
    }
  }

  /* ------------------------------------------------------------ Lichtsäulen, Federn, Sturzflug, Sonnenring */

  /** Lichtsäulen fallen nacheinander schräg vom Himmel auf den Erscheinungsort, darunter ein heller Lichtsee. */
  sunRays(at: Point, count: number, dur: number, style: FxStyle): void {
    const { scene, overlay } = this.k;
    const s = this.k.unit();
    const c = this.k.color(style, '#ffd36a');
    const shaft = shaftTexture(scene);
    const r = rng(at.x * 3 + count);
    const n = this.k.low ? Math.max(2, Math.ceil(count / 2)) : count;
    const top = this.k.hudBottom();
    // Lichtsee: weicher Fleck (ohne Textur eine schwache Ellipse – nie eine harte Scheibe).
    const puff = puffTexture(scene);
    const pool = this.k.ground(puff
      ? scene.add.image(at.x, at.y, puff).setDisplaySize(260 * s, 70 * s).setTint(c)
      : scene.add.ellipse(at.x, at.y, 220 * s, 60 * s, c, 0.5));
    pool.setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
    this.tw({ targets: pool, alpha: puff ? 0.7 : 0.25, duration: Math.max(80, dur * 0.2) });
    if (this.k.motion) this.tw({ targets: pool, scaleX: pool.scaleX * 1.15, duration: 700, yoyo: true, repeat: Math.max(0, Math.floor(dur / 1400) - 1), delay: dur * 0.2 });
    this.fadeOut(pool, dur, 0.25);
    for (let i = 0; i < n; i++) {
      const off = (i - (n - 1) / 2) * 46 * s + (r() - 0.5) * 18 * s;
      const len = at.y - top + 40 * s;
      const x = at.x + off;
      const wide = (i === Math.floor(n / 2) ? 64 : 30 + r() * 18) * s;
      const ray: Phaser.GameObjects.Image | Phaser.GameObjects.Rectangle = shaft
        ? scene.add.image(x, top - 20 * s, shaft).setOrigin(0.5, 0).setDisplaySize(wide, len)
        : scene.add.rectangle(x, top - 20 * s, wide * 0.6, len, c, 0.25).setOrigin(0.5, 0);
      ray.setRotation(-0.12 + (r() - 0.5) * 0.06).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
      if (ray instanceof Phaser.GameObjects.Image) ray.setTint(i % 2 ? SUN_WHITE : c);
      this.k.track(ray, overlay);
      const delay = i * Math.min(160, dur * 0.06);
      if (this.k.motion) {
        const full = ray.scaleY;
        ray.setScale(ray.scaleX, 0);
        this.tw({ targets: ray, scaleY: full, duration: Math.max(80, dur * 0.18), delay, ease: 'Cubic.easeIn' });
      }
      this.tw({ targets: ray, alpha: 0.75, duration: Math.max(60, dur * 0.12), delay });
      if (this.k.motion && !this.k.low) this.tw({ targets: ray, alpha: 0.45, duration: 380, yoyo: true, repeat: Math.max(0, Math.floor(dur / 760) - 2), delay: delay + dur * 0.2 });
      this.fadeOut(ray, dur, 0.25);
    }
  }

  /** Federn wirbeln in einer aufsteigenden Spirale um `at` und sinken danach schaukelnd herab. */
  featherStorm(at: Point, count: number, dur: number, style: FxStyle): void {
    const { scene, overlay } = this.k;
    const s = this.k.fxUnit();
    const c = this.k.color(style, '#ffe08a');
    const tex = scene.textures.exists(FEATHER) ? FEATHER : null;
    const n = this.k.low ? Math.max(3, Math.ceil(count / 3)) : count;
    const r = rng(at.x + count * 7);
    for (let i = 0; i < n; i++) {
      const size = (22 + r() * 16) * s;
      const f: Phaser.GameObjects.Image | Phaser.GameObjects.Ellipse = tex
        ? scene.add.image(at.x, at.y, tex).setScale(size / 256)
        : scene.add.ellipse(at.x, at.y, size * 0.35, size, c, 0.9);
      f.setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
      if (i % 3 === 1 && f instanceof Phaser.GameObjects.Image) f.setTint(c);
      this.k.track(f, overlay);
      const a0 = (i / n) * Math.PI * 2, spin = (r() > 0.5 ? 1 : -1) * (1.2 + r() * 0.8) * Math.PI;
      const rad = (50 + r() * 70) * s, lift = (90 + r() * 90) * s;
      const delay = r() * dur * 0.25;
      const rise = dur * (0.45 + r() * 0.15);
      if (!this.k.motion) {
        f.setPosition(at.x + Math.cos(a0) * rad, at.y - lift * 0.6 + Math.sin(a0) * rad * 0.35).setRotation(a0);
        this.tw({ targets: f, alpha: 0.85, duration: dur * 0.2, delay, yoyo: true, hold: dur * 0.4, onComplete: () => f.destroy() });
        continue;
      }
      const st = { u: 0 };
      const place = () => {
        const a = a0 + spin * st.u;
        const rr = rad * (0.3 + st.u * 0.7);
        f.setPosition(at.x + Math.cos(a) * rr, at.y - lift * st.u + Math.sin(a) * rr * 0.35).setRotation(a + Math.PI / 2);
      };
      place();
      this.tw({ targets: f, alpha: 1, duration: 160, delay });
      this.tw({
        targets: st, u: 1, duration: rise, delay, ease: 'Sine.easeOut', onUpdate: place,
        onComplete: () => {
          if (!f.active) return;
          // Herabsinken: pendelnd wie eine echte Feder.
          const fall = Math.max(200, dur - delay - rise);
          this.tw({ targets: f, y: f.y + (60 + r() * 60) * s, x: f.x + (r() - 0.5) * 50 * s, duration: fall, ease: 'Sine.easeIn' });
          this.tw({ targets: f, rotation: f.rotation + 0.6, duration: Math.max(120, fall / 3), yoyo: true, repeat: 1, ease: 'Sine.easeInOut' });
          this.tw({ targets: f, alpha: 0, duration: fall * 0.5, delay: fall * 0.5, onComplete: () => f.destroy() });
        },
      });
    }
  }

  /** Sturzflug: goldene Flammenspur im Bogen vom Phönix zum Ziel, dahinter fallen Federn, am Ziel ein Sonnenstoß. */
  sunDive(from: Point, to: Point, dur: number, width: number, style: FxStyle): void {
    const { scene, overlay } = this.k;
    const s = this.k.unit();
    const c = this.k.color(style, '#ffd36a');
    const ctrl = { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - 90 * s };
    const pts: Point[] = [];
    for (let k = 0; k <= 24; k++) {
      const u = k / 24;
      pts.push({ x: (1 - u) * (1 - u) * from.x + 2 * (1 - u) * u * ctrl.x + u * u * to.x, y: (1 - u) * (1 - u) * from.y + 2 * (1 - u) * u * ctrl.y + u * u * to.y });
    }
    const g = this.k.track(scene.add.graphics(), overlay).setBlendMode(Phaser.BlendModes.ADD);
    const travel = Math.max(120, dur * 0.45);
    const draw = (u: number) => {
      g.clear();
      const upto = Math.max(1, Math.floor(u * 24));
      const tail = Math.max(0, upto - 10);
      const part = pts.slice(tail, upto + 1);
      // Goldene Flammenspur: breiter, schwacher Schein, darin Gold und ein schmaler heller Kern.
      g.lineStyle(width * s * 1.2, c, 0.18).strokePoints(V(part));
      g.lineStyle(width * s * 0.55, GOLD, 0.6).strokePoints(V(part));
      g.lineStyle(width * s * 0.18, WARM, 0.95).strokePoints(V(part));
    };
    if (this.k.motion) {
      const st = { u: 0 };
      draw(0);
      this.tw({ targets: st, u: 1, duration: travel, ease: 'Quad.easeIn', onUpdate: () => draw(st.u) });
    } else {
      draw(1);
      g.setAlpha(0);
      this.tw({ targets: g, alpha: 1, duration: travel * 0.5 });
    }
    this.tw({ targets: g, alpha: 0, delay: travel, duration: Math.max(80, dur * 0.25), onComplete: () => g.destroy() });
    // Federn lösen sich von der Spur.
    const tex = scene.textures.exists(FEATHER) ? FEATHER : null;
    const r = rng(from.x + to.x);
    if (tex && this.k.motion) {
      for (let i = 0; i < (this.k.low ? 2 : 5); i++) {
        const p = pts[4 + Math.floor(r() * 18)]!;
        this.k.later(travel * (i / 5), () => {
          const f = this.k.track(scene.add.image(p.x, p.y, tex).setScale((20 * this.k.fxUnit()) / 256).setBlendMode(Phaser.BlendModes.ADD).setRotation(r() * Math.PI), overlay);
          this.tw({ targets: f, y: p.y + 70 * s, rotation: f.rotation + 1.2, alpha: 0, duration: 800, ease: 'Sine.easeIn', onComplete: () => f.destroy() });
        });
      }
    }
    // Sonnenstoß am Ziel: Strahlenstern dreht sich und verglüht, dazu ein heller Ring.
    this.k.later(travel, () => {
      const burst = this.k.track(scene.add.graphics({ x: to.x, y: to.y }), overlay).setBlendMode(Phaser.BlendModes.ADD);
      const rays = this.k.low ? 8 : 14;
      for (let k = 0; k < rays; k++) {
        const a = (k / rays) * Math.PI * 2, len = (k % 2 ? 50 : 80) * s;
        burst.fillStyle(k % 2 ? GOLD : SUN_WHITE, 0.85).fillTriangle(Math.cos(a - 0.08) * 12 * s, Math.sin(a - 0.08) * 12 * s, Math.cos(a) * len, Math.sin(a) * len, Math.cos(a + 0.08) * 12 * s, Math.sin(a + 0.08) * 12 * s);
      }
      burst.fillStyle(SUN_WHITE, 0.9).fillCircle(0, 0, 16 * s);
      burst.setScale(this.k.motion ? 0.3 : 1);
      const rest = Math.max(120, dur - travel);
      this.tw({ targets: burst, scale: 1.1, rotation: this.k.motion ? 0.6 : 0, duration: rest * 0.5, ease: 'Cubic.easeOut' });
      this.tw({ targets: burst, alpha: 0, duration: rest * 0.5, delay: rest * 0.5, onComplete: () => burst.destroy() });
      const ring = this.k.track(scene.add.ellipse(to.x, to.y, 60 * s, 60 * s).setStrokeStyle(4 * s, SUN_WHITE, 0.9).setBlendMode(Phaser.BlendModes.ADD), overlay);
      this.tw({ targets: ring, scale: this.k.motion ? 3 : 1.4, alpha: 0, duration: rest * 0.7, ease: 'Cubic.easeOut', onComplete: () => ring.destroy() });
    });
  }

  /** Sonnenring: senkt sich von oben auf die Figur, legt sich um ihre Füße und verglüht (Heilung/Schild des Wirkers). */
  sunHalo(slot: number, dur: number, style: FxStyle): void {
    const f = this.k.fighter(slot);
    if (!f) return;
    const { scene, overlay } = this.k;
    const c = this.k.color(style, '#ffd36a');
    const h = Math.max(40, -f.anchor), w = ACTOR_BOX.w * f.scale * 1.3;
    const ring = this.k.track(scene.add.ellipse(f.x, f.y - h * 1.15, w, w * 0.32).setStrokeStyle(4 * f.scale, c, 1).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0), overlay);
    const inner = this.k.track(scene.add.ellipse(f.x, f.y - h * 1.15, w * 0.8, w * 0.24).setStrokeStyle(2 * f.scale, SUN_WHITE, 0.9).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0), overlay);
    const shaft = shaftTexture(scene, true);
    const column = shaft ? this.k.track(scene.add.image(f.x, f.y, shaft).setOrigin(0.5, 1).setDisplaySize(w * 0.9, h * 1.3).setTint(WARM).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0), overlay) : null;
    const settle = Math.max(100, dur * 0.4);
    this.tw({ targets: [ring, inner], alpha: 1, duration: Math.max(60, dur * 0.12) });
    if (this.k.motion) this.tw({ targets: [ring, inner], y: f.y - 4 * f.scale, duration: settle, ease: 'Sine.easeInOut' });
    else { ring.setY(f.y - 4 * f.scale); inner.setY(f.y - 4 * f.scale); }
    if (column) { this.tw({ targets: column, alpha: 0.45, duration: settle, yoyo: true, hold: dur * 0.2 }); this.fadeOut(column, dur, 0.3); }
    if (this.k.motion) this.tw({ targets: [ring, inner], scaleX: 1.25, scaleY: 1.25, delay: settle, duration: dur - settle, ease: 'Sine.easeOut' });
    this.fadeOut(ring, dur, 0.35);
    this.fadeOut(inner, dur, 0.35);
  }
}
