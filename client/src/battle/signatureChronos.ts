// Chronos – „Zerbrochene Ewigkeit“ (M3-C Task 22, Direktive 06: „Eine gigantische magische Uhr erscheint. Zahnräder
// und Zeitfragmente schweben durch die Arena, bevor das Ziffernblatt zerbricht“). Eigene Zeichenmittel: die Zeit
// gefriert – Farbe weicht aus der Arena, im Takt der Uhr pulsiert sie stufenweise (light.mood stasis), Kamera, die im
// Sekundentakt ruckweise näher springt (tick_push), Zerspringen statt Beben (shatter: ein Schlag, Stillstand, Nachbeben),
// Stocken als Trefferreaktion (stutter: die Figur springt zwischen Zeitpunkten hin und her), schwebende Zahnräder
// (gear_drift), Zeitfragmente (time_shards) und Sprünge im Zifferblatt (dial_crack). Profil Niedrig: weniger Teile;
// reduzierte Bewegung: nichts dreht, springt oder fliegt – Formen blenden still ein und aus. Keine Kampfinformation hier.
import Phaser from 'phaser';
import type { FxStyle, Point } from './stepRunner';
import type { FxFighter } from './arenaFx';
import { jagged, rng, SigPart, V } from './sigKit';

const STILL = 0x8e97a8, STILL_DEEP = 0x1a2030, BRASS = 0xd9b45a, BRASS_DARK = 0x8a6a2a, TEAL = 0x5fe0d2, GLASS = 0xcff6ff;

export class ChronosFx extends SigPart {
  /* ------------------------------------------------------------ Licht, Kamera, Zerspringen, Treffer */

  /**
   * Zeitstillstand (LIGHT_BEHAVIOUR stasis: tick/center): ein graublauer Schleier legt sich über die Arena und nimmt ihr
   * die Farbe (Annäherung an Entsättigung: Mischfarbe Grau statt Farbfilter, läuft auf jedem Renderer). Er pulsiert nicht
   * weich, sondern springt im Uhrtakt stufenweise; mit jedem Schlag läuft ein Ring vom Mittelpunkt aus.
   */
  light(dur: number, strength: number): void {
    const { scene } = this.k;
    const { width: w, height: h } = scene.scale;
    const base = Math.min(0.6, 0.38 * (strength / 0.5));
    const grey = this.k.ground(scene.add.rectangle(0, 0, w, h, STILL, 1).setOrigin(0).setAlpha(0));
    const deep = this.k.ground(scene.add.rectangle(0, 0, w, h, STILL_DEEP, 1).setOrigin(0).setAlpha(0));
    this.tw({ targets: grey, alpha: base * 0.55, duration: Math.max(80, dur * 0.1) });
    this.tw({ targets: deep, alpha: base * 0.6, duration: Math.max(80, dur * 0.1) });
    this.fadeOut(grey, dur, 0.15);
    this.fadeOut(deep, dur, 0.15);
    if (!this.k.motion) return;
    // Uhrtakt: alle 500 ms ein Schlag – der Schleier springt (ohne Übergang) heller und fällt zurück, ein Ring läuft.
    const tick = 500;
    const ticks = Math.max(1, Math.floor((dur * 0.8) / tick));
    for (let i = 1; i <= ticks; i++) {
      this.k.later(i * tick, () => {
        if (!grey.active) return;
        grey.setAlpha(base * (i % 2 ? 0.85 : 0.55));
        const ring = this.k.ground(scene.add.ellipse(w / 2, h * 0.62, 40, 14).setStrokeStyle(1.5, GLASS, 0.22).setBlendMode(Phaser.BlendModes.ADD));
        this.tw({ targets: ring, scale: w / 50, alpha: 0, duration: tick * 0.9, ease: 'Cubic.easeOut', onComplete: () => ring.destroy() });
      });
    }
  }

  /** Ruckweise heran (tick_push): die Kamera springt im Takt in drei harten Stufen näher an das Ziel, dann schnellt sie zurück. */
  cameraPath(at: Point, dur: number): void {
    const cam = this.k.scene.cameras.main;
    const { width: w, height: h } = this.k.scene.scale;
    this.k.cameraBounds(dur + 40);
    cam.setBounds(0, 0, w, h);
    const steps = [1.05, 1.1, 1.16];
    const gap = (dur * 0.7) / steps.length;
    steps.forEach((z, i) => {
      this.k.later(i * gap, () => {
        const sc = this.k.scene.scale;
        const cx = Math.min(sc.width - sc.width / (2 * z), Math.max(sc.width / (2 * z), sc.width / 2 + (at.x - sc.width / 2) * (i + 1) / steps.length));
        const cy = Math.min(sc.height - sc.height / (2 * z), Math.max(sc.height / (2 * z), sc.height / 2 + (at.y - sc.height / 2) * (i + 1) / steps.length * 0.6));
        // Ein Sprung, kein Gleiten: sehr kurze Übergänge mit hartem Einrasten.
        cam.zoomTo(z, 70, 'Expo.easeOut', true);
        cam.pan(cx, cy, 70, 'Expo.easeOut', true);
      });
    });
    const back = Math.max(120, dur * 0.15);
    this.k.later(dur - back, () => { const sc = this.k.scene.scale; cam.zoomTo(1, back, 'Back.easeOut', true); cam.pan(sc.width / 2, sc.height / 2, back, 'Back.easeOut', true); });
  }

  /** Zerspringen (shatter): ein harter Schlag, dann Stillstand (die Zeit hält an), dann ein kurzes, splitterndes Nachbeben. */
  shake(dur: number, intensity: number): void {
    const cam = this.k.scene.cameras.main;
    cam.shake(Math.max(40, dur * 0.1), intensity * 1.4, true);
    this.k.later(dur * 0.45, () => cam.shake(Math.max(60, dur * 0.4), { x: intensity * 0.8, y: intensity * 0.5 } as unknown as Phaser.Math.Vector2, true));
  }

  /** Stocken (stutter): die Figur springt zwischen Zeitpunkten – vor, zurück, Nachbild –, als liefe ihre Zeit falsch. */
  hitReact(f: FxFighter, dur: number, restore: () => void): void {
    const body = f.body;
    const { scene, overlay } = this.k;
    const dir = f.team === 0 ? -1 : 1;
    const a0 = body.alpha;
    const jumps = [10, -4, 14, 2, 8, 0];
    const step = dur / (jumps.length + 1);
    jumps.forEach((dx, i) => this.k.later((i + 1) * step, () => {
      if (!body.active) return;
      body.setX(dir * dx * f.scale);
      body.setAlpha(i % 2 ? a0 : a0 * 0.7);
      if (i === jumps.length - 1) restore();
    }));
    // Nachbild: ein Umriss bleibt kurz am alten Ort stehen und verblasst.
    const h = Math.max(40, -f.anchor);
    const ghost = this.k.track(scene.add.ellipse(f.x, f.y - h * 0.5, 40 * f.scale, h, TEAL, 0.25).setBlendMode(Phaser.BlendModes.ADD), overlay);
    this.tw({ targets: ghost, alpha: 0, x: f.x - dir * 14 * f.scale, duration: dur, ease: 'Stepped', easeParams: [5], onComplete: () => ghost.destroy() });
  }

  /* ------------------------------------------------------------ Zahnräder, Zeitfragmente, Zifferblatt */

  /** Zahnräder (Messing, durchbrochen) schweben langsam durch die Arena und drehen sich, große langsam, kleine schnell. */
  gearDrift(dur: number, count: number, style: FxStyle): void {
    const { scene } = this.k;
    const { width: w, height: h } = scene.scale;
    const s = this.k.fxUnit();
    const c = this.k.color(style, '#d9b45a');
    const r = rng(w + count * 5);
    const top = this.k.hudBottom();
    const n = this.k.low ? Math.max(2, Math.ceil(count / 2)) : count;
    for (let i = 0; i < n; i++) {
      const rad = (14 + r() * 26) * s;
      // Auf der Bühne hinter Figuren und Namen: schwebende Zahnräder verdecken nie Lebenspunkte.
      const g = this.k.ground(scene.add.graphics({ x: w * (0.08 + r() * 0.84), y: top + (h - top) * (0.1 + r() * 0.55) }));
      drawGear(g, rad, 8 + Math.floor(rad / (5 * s)), i % 3 === 0 ? c : BRASS);
      g.setAlpha(0);
      const delay = r() * dur * 0.3;
      this.tw({ targets: g, alpha: 0.85, duration: 300, delay });
      if (this.k.motion) {
        const turn = ((r() > 0.5 ? 1 : -1) * Math.PI * 2 * (dur / 1000)) / (rad / (12 * s));
        this.tw({ targets: g, rotation: turn, duration: dur, ease: 'Linear' });
        this.tw({ targets: g, x: g.x + (r() - 0.5) * 120 * s, y: g.y - (20 + r() * 40) * s, duration: dur, ease: 'Sine.easeInOut' });
      }
      this.fadeOut(g, dur, 0.2);
    }
  }

  /** Zeitfragmente: gläserne Splitter mit Ziffernglanz; drift = schweben um die Mitte, burst = schießen auf das Ziel. */
  timeShards(mode: 'drift' | 'burst', from: Point, to: Point | null, count: number, dur: number, style: FxStyle): void {
    const { scene, overlay } = this.k;
    const s = this.k.fxUnit();
    const c = this.k.color(style, '#5fe0d2');
    const r = rng(from.x + count + (mode === 'burst' ? 99 : 0));
    const { width: w } = scene.scale;
    const n = this.k.low ? Math.max(2, Math.ceil(count / 2)) : count;
    for (let i = 0; i < n; i++) {
      const size = (10 + r() * 14) * s;
      // Schwebende Splitter hinter Figuren und Namen; nur die aufs Ziel schießenden liegen darüber.
      const shard = (mode === 'burst' ? this.k.track(scene.add.graphics(), overlay) : this.k.ground(scene.add.graphics())).setBlendMode(Phaser.BlendModes.ADD);
      const tri: Point[] = [{ x: 0, y: -size }, { x: size * 0.45, y: size * (0.2 + r() * 0.5) }, { x: -size * 0.4, y: size * 0.6 }];
      shard.fillStyle(i % 2 ? GLASS : c, 0.45).fillPoints(V(tri), true);
      shard.lineStyle(1.4 * s, GLASS, 0.9).strokePoints(V(tri), true);
      shard.setAlpha(0);
      if (mode === 'burst' && to) {
        const start = { x: from.x + (r() - 0.5) * 60 * s, y: from.y + (r() - 0.5) * 60 * s };
        shard.setPosition(start.x, start.y).setRotation(Math.atan2(to.y - start.y, to.x - start.x) + Math.PI / 2);
        const delay = r() * dur * 0.3;
        const end = { x: to.x + (r() - 0.5) * 30 * s, y: to.y + (r() - 0.5) * 40 * s };
        this.tw({ targets: shard, alpha: 1, duration: 60, delay });
        if (this.k.motion) this.tw({ targets: shard, x: end.x, y: end.y, duration: dur * 0.45, delay, ease: 'Expo.easeIn', onComplete: () => shard.destroy() });
        else { shard.setPosition(end.x, end.y); this.fadeOut(shard, dur, 0.4); }
        continue;
      }
      // Schweben: Splitter treiben langsam quer durch die Arena, kippen dabei; jeder hält im Takt kurz an (Zeit stockt).
      const x0 = w * (0.1 + r() * 0.8), y0 = from.y + (r() - 0.5) * 160 * s;
      shard.setPosition(x0, y0).setRotation(r() * Math.PI);
      const delay = r() * dur * 0.3;
      this.tw({ targets: shard, alpha: 0.9, duration: 250, delay });
      if (this.k.motion) this.tw({ targets: shard, x: x0 + (r() - 0.5) * 140 * s, y: y0 - (10 + r() * 30) * s, rotation: shard.rotation + (r() - 0.5) * 2, duration: dur, delay, ease: 'Stepped', easeParams: [8] });
      this.fadeOut(shard, dur, 0.2);
    }
  }

  /** Sprünge laufen in Stufen über das Zifferblatt, bis es zerbricht: Glasscherben fliegen auseinander, Lichtblitz. */
  dialCrack(at: Point, radius: number, dur: number, style: FxStyle): void {
    const { scene, overlay } = this.k;
    const s = this.k.unit();
    const R = radius * s;
    const c = this.k.color(style, '#cff6ff');
    const r = rng(at.x + radius);
    const cracks = this.k.track(scene.add.graphics({ x: at.x, y: at.y }), overlay);
    const arms = this.k.low ? 5 : 8;
    const paths: Point[][] = [];
    for (let k = 0; k < arms; k++) {
      const a = (k / arms) * Math.PI * 2 + r() * 0.4;
      paths.push(jagged({ x: 0, y: 0 }, { x: Math.cos(a) * R, y: Math.sin(a) * R }, 3, R * 0.12, r));
    }
    const crackPhase = dur * 0.6;
    const stages = 4;
    const draw = (upto: number) => {
      cracks.clear();
      for (const p of paths) {
        const part = p.slice(0, Math.max(2, Math.ceil(p.length * upto)));
        cracks.lineStyle(3.2 * s, 0x0a1a24, 0.6).strokePoints(V(part));
        cracks.lineStyle(1.4 * s, c, 1).strokePoints(V(part));
      }
    };
    for (let i = 1; i <= stages; i++) this.k.later((crackPhase * i) / (stages + 1), () => cracks.active && draw(i / stages));
    // Zerbrechen: Scherben aus Kreissegmenten fliegen nach außen, ein heller Blitz, dann ist das Glas fort.
    this.k.later(crackPhase, () => {
      if (!cracks.active) return;
      cracks.destroy();
      const flash = this.k.track(scene.add.circle(at.x, at.y, R * 1.1, GLASS, 0.9).setBlendMode(Phaser.BlendModes.ADD), overlay);
      this.tw({ targets: flash, alpha: 0, scale: 1.6, duration: 320, onComplete: () => flash.destroy() });
      const rest = Math.max(150, dur - crackPhase);
      for (let k = 0; k < arms; k++) {
        const a0 = (k / arms) * Math.PI * 2, a1 = ((k + 1) / arms) * Math.PI * 2;
        const g = this.k.track(scene.add.graphics({ x: at.x, y: at.y }), overlay);
        const seg: Point[] = [{ x: 0, y: 0 }, { x: Math.cos(a0) * R, y: Math.sin(a0) * R }, { x: Math.cos((a0 + a1) / 2) * R, y: Math.sin((a0 + a1) / 2) * R }, { x: Math.cos(a1) * R, y: Math.sin(a1) * R }];
        g.fillStyle(TEAL, 0.35).fillPoints(V(seg), true).lineStyle(1.5 * s, GLASS, 0.9).strokePoints(V(seg), true);
        const mid = (a0 + a1) / 2;
        if (this.k.motion) this.tw({ targets: g, x: at.x + Math.cos(mid) * R * 1.6, y: at.y + Math.sin(mid) * R * 1.6 + 30 * s, rotation: (r() - 0.5) * 2, alpha: 0, duration: rest, ease: 'Cubic.easeOut', onComplete: () => g.destroy() });
        else this.tw({ targets: g, alpha: 0, duration: rest, onComplete: () => g.destroy() });
      }
    });
  }
}

/** Zahnrad: Kranz mit Zähnen, Speichenring und Nabe (Messing). */
function drawGear(g: Phaser.GameObjects.Graphics, rad: number, teeth: number, color: number): void {
  const pts: Point[] = [];
  for (let i = 0; i < teeth * 2; i++) {
    const a0 = (i / (teeth * 2)) * Math.PI * 2, a1 = ((i + 1) / (teeth * 2)) * Math.PI * 2;
    const rr = i % 2 ? rad * 0.82 : rad;
    pts.push({ x: Math.cos(a0) * rr, y: Math.sin(a0) * rr }, { x: Math.cos(a1) * rr, y: Math.sin(a1) * rr });
  }
  g.fillStyle(color, 0.9).fillPoints(V(pts), true);
  g.lineStyle(Math.max(1, rad * 0.06), BRASS_DARK, 0.9).strokePoints(V(pts), true);
  g.fillStyle(BRASS_DARK, 0.95).fillCircle(0, 0, rad * 0.55);
  g.fillStyle(color, 0.95).fillCircle(0, 0, rad * 0.42);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    g.fillStyle(BRASS_DARK, 1).fillCircle(Math.cos(a) * rad * 0.25, Math.sin(a) * rad * 0.25, rad * 0.09);
  }
  g.fillStyle(TEAL, 0.9).fillCircle(0, 0, rad * 0.1);
}
