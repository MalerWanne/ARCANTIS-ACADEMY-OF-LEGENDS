// Astral – „Sternenkatastrophe“ (M3-C Task 22, Direktive 06: „Ein kosmischer Riss öffnet sich. Sterne, Fragmente und
// magische Energie stürzen in die Arena“). Flächenzauber gegen alle Gegner, ohne Beschwörung. Eigene Zeichenmittel:
// kosmischer Blitz aus dem Riss, danach das Dunkel des Alls mit glimmenden Sternen (light.mood cosmic), Kamera, die vom
// Riss zurückweicht und die ganze Arena zeigt (rift_pullback), Einschlagsalve statt Beben (barrage), Taumeln als
// Trefferreaktion (stagger), Riss am Himmel (cosmic_rift), Sternbild über den Zielen (constellation), stürzende
// Sternenfragmente (star_fall) und Druckwellen (nova_ring). Profil Niedrig: weniger Teile; reduzierte Bewegung: nichts
// stürzt oder blitzt – Formen blenden still ein und aus. Keine Kampfinformation hier.
import Phaser from 'phaser';
import { vignetteTexture } from './softTextures';
import type { FxStyle, Point } from './stepRunner';
import type { FxFighter } from './arenaFx';
import { jagged, rng, SigPart, V } from './sigKit';

const SPACE = 0x04031a, NEBULA = 0x6a3cc8, NEBULA_PINK = 0xd66ad8, STAR = 0xf4f0ff, ASTRAL_CYAN = 0x8fe6ff;
const FRAGMENT = 'fx:star_fragment';

export class AstralFx extends SigPart {
  /* ------------------------------------------------------------ Licht, Kamera, Salve, Treffer */

  /**
   * Kosmischer Blitz und Dunkel (LIGHT_BEHAVIOUR cosmic: flash_dark/rift): ein greller, kalter Blitz bricht aus dem Riss
   * (oben), dann sinkt die Arena in tiefes Blauviolett, Sterne glimmen im Dunkel auf. Zum Ende hellt sie wieder auf.
   */
  light(dur: number, strength: number): void {
    const { scene } = this.k;
    const { width: w, height: h } = scene.scale;
    const dark = this.k.ground(scene.add.rectangle(0, 0, w, h, SPACE, 1).setOrigin(0).setAlpha(0));
    const deep = Math.min(0.8, 0.6 * (strength / 0.5));
    if (this.k.motion) {
      // Blitz vom Riss: weiße Fläche, die von oben nach unten ausläuft.
      // Kommt mit dem Öffnen des Risses (≈ 300 ms nach Beginn), gedämpft und kühl getönt – kein greller Vollbildblitz.
      const at = Math.min(320, dur * 0.06);
      const flash = this.k.ground(scene.add.rectangle(0, 0, w, h, 0xd8d0ff, 1).setOrigin(0).setAlpha(0).setBlendMode(Phaser.BlendModes.ADD));
      this.tw({ targets: flash, alpha: 0.42, duration: 70, delay: at, yoyo: true, hold: 60, onComplete: () => flash.destroy() });
      this.tw({ targets: dark, alpha: deep, duration: Math.max(200, dur * 0.12), delay: at + 160, ease: 'Expo.easeOut' });
    } else {
      this.tw({ targets: dark, alpha: deep * 0.85, duration: Math.max(120, dur * 0.15) });
    }
    this.fadeOut(dark, dur, 0.18);
    // Nebelschein unter dem Riss: violett, oben.
    const vig = vignetteTexture(scene);
    if (vig) {
      const neb = this.k.ground(scene.add.image(w / 2, h / 2, vig).setDisplaySize(w * 1.05, h * 1.05).setTint(NEBULA).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0));
      this.tw({ targets: neb, alpha: 0.35, duration: dur * 0.25, delay: 200 });
      this.fadeOut(neb, dur, 0.2);
    }
    // Sterne im Dunkel (fester Zufall): glimmen nacheinander auf, flackern leise.
    const r = rng(w + h);
    const n = this.k.low ? 14 : 34;
    const top = this.k.hudBottom();
    for (let i = 0; i < n; i++) {
      const st = this.k.ground(scene.add.circle(r() * w, top + r() * (h - top) * 0.75, 0.8 + r() * 1.8, i % 5 ? STAR : ASTRAL_CYAN, 1).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0));
      const delay = 250 + r() * dur * 0.3;
      this.tw({ targets: st, alpha: 0.5 + r() * 0.5, duration: 300, delay });
      if (this.k.motion) this.tw({ targets: st, alpha: 0.15, duration: 300 + r() * 500, yoyo: true, repeat: Math.max(0, Math.floor(dur / 1200)), delay: delay + 400 });
      this.fadeOut(st, dur, 0.15);
    }
  }

  /** Rückzug vom Riss (rift_pullback): nah am Riss beginnen, dann langsam zurückweichen, bis die ganze Arena im Bild ist. */
  cameraPath(at: Point, dur: number): void {
    const cam = this.k.scene.cameras.main;
    const { width: w, height: h } = this.k.scene.scale;
    const z = 1.2;
    const cx = (x: number) => Math.min(w - w / (2 * z), Math.max(w / (2 * z), x));
    const cy = (y: number) => Math.min(h - h / (2 * z), Math.max(h / (2 * z), y));
    this.k.cameraBounds(dur + 40);
    cam.setBounds(0, 0, w, h);
    // Sofort nah an den Riss (über dem Ziel), danach in einem langen, gleichmäßigen Zug zurück.
    cam.zoomTo(z, Math.max(80, dur * 0.08), 'Cubic.easeOut', true);
    cam.pan(cx(at.x), cy(this.k.hudBottom() + (at.y - this.k.hudBottom()) * 0.25), Math.max(80, dur * 0.08), 'Cubic.easeOut', true);
    this.k.later(dur * 0.2, () => {
      const sc = this.k.scene.scale;
      cam.zoomTo(1, dur * 0.75, 'Quad.easeInOut', true);
      cam.pan(sc.width / 2, sc.height / 2, dur * 0.75, 'Quad.easeInOut', true);
    });
  }

  /** Einschlagsalve (barrage): mehrere kurze, harte Stöße nach unten, unregelmäßig getaktet, jeder schwächer. */
  shake(dur: number, intensity: number): void {
    const cam = this.k.scene.cameras.main;
    const hits = this.k.low ? 3 : 5;
    const r = rng(dur + hits);
    let t = 0;
    for (let i = 0; i < hits; i++) {
      const k = 1 - i / (hits + 1);
      this.k.later(t, () => cam.shake(Math.max(50, dur / (hits * 1.6)), { x: intensity * 0.3 * k, y: intensity * 1.2 * k } as unknown as Phaser.Math.Vector2, true));
      t += (dur / hits) * (0.6 + r() * 0.6);
    }
  }

  /** Taumeln (stagger): zwei Stöße von oben – die Figur sackt ein, kippt, fängt sich, dazu kreisende Sternchen. */
  hitReact(f: FxFighter, dur: number, restore: () => void): void {
    const body = f.body;
    const { scene, overlay } = this.k;
    const dir = f.team === 0 ? -1 : 1;
    const sx0 = body.scaleX, sy0 = body.scaleY, y0 = body.y;
    const step = dur / 4;
    this.tw({ targets: body, scaleY: sy0 * 0.9, scaleX: sx0 * 1.05, y: y0 + 4 * f.scale, duration: step * 0.4, yoyo: true, ease: 'Quad.easeOut' });
    this.tw({ targets: body, x: dir * 10 * f.scale, delay: step, duration: step * 0.5, yoyo: true, ease: 'Sine.easeOut' });
    this.tw({ targets: body, scaleY: sy0 * 0.94, y: y0 + 2 * f.scale, delay: step * 2, duration: step * 0.4, yoyo: true, ease: 'Quad.easeOut', onComplete: restore });
    // Sternchen kreisen in Kopfhöhe (unter dem Namen, damit die Lebenspunkte lesbar bleiben).
    const h = Math.max(40, -f.anchor) * 0.8;
    const n = this.k.low ? 2 : 4;
    for (let i = 0; i < n; i++) {
      const s = this.k.track(scene.add.star(f.x, f.y - h, 5, 2 * f.scale, 5 * f.scale, i % 2 ? ASTRAL_CYAN : STAR, 1).setBlendMode(Phaser.BlendModes.ADD), overlay);
      const st = { a: (i / n) * Math.PI * 2 };
      const rx = 22 * f.scale;
      this.tw({ targets: st, a: st.a + Math.PI * 3, duration: dur, onUpdate: () => s.setPosition(f.x + Math.cos(st.a) * rx, f.y - h + Math.sin(st.a) * rx * 0.3) });
      this.fadeOut(s, dur, 0.3);
    }
  }

  /* ------------------------------------------------------------ Riss, Sternbild, Sternenfall, Druckwelle */

  /** Punkt am Himmel über `base`: `lift` zwischen Boden (0) und knapp unter der Kampfleiste (1). */
  private sky(base: Point, lift: number): Point {
    const top = this.k.hudBottom() + 40 * this.k.unit();
    return { x: base.x, y: base.y - Math.max(0, base.y - top) * lift };
  }

  /** Riss am Himmel: gezackter Spalt, darin Sternenfeld und Nebel, Rand glüht; öffnet sich aus einer Linie. */
  cosmicRift(base: Point, lift: number, dur: number, scale: number, style: FxStyle): void {
    const { scene } = this.k;
    const at = this.sky(base, lift);
    const s = this.k.unit() * scale;
    const c = this.k.color(style, '#a88cff');
    const r = rng(at.x + at.y);
    // Fern am Himmel: hinter den Figuren und ihren Namen (Bühne), damit Lebenspunkte lesbar bleiben.
    const root = this.k.ground(scene.add.container(at.x, at.y));
    const halfW = 130 * s, halfH = 34 * s;
    // Umriss: oben und unten gezackte Linien von links nach rechts.
    const upper = jagged({ x: -halfW, y: 0 }, { x: halfW, y: 0 }, 4, halfH * 0.4, r).map((p, i, a) => ({ x: p.x, y: p.y - Math.sin((i / (a.length - 1)) * Math.PI) * halfH }));
    const lower = jagged({ x: halfW, y: 0 }, { x: -halfW, y: 0 }, 4, halfH * 0.4, r).map((p, i, a) => ({ x: p.x, y: p.y + Math.sin((i / (a.length - 1)) * Math.PI) * halfH }));
    const edge = [...upper, ...lower];
    const glow = scene.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
    glow.fillStyle(c, 0.25).fillPoints(V(edge.map((p) => ({ x: p.x * 1.18, y: p.y * 1.7 }))), true);
    const pit = scene.add.graphics();
    pit.fillStyle(SPACE, 0.97).fillPoints(V(edge), true);
    pit.fillStyle(NEBULA, 0.5).fillEllipse(-halfW * 0.2, 0, halfW * 1.1, halfH * 0.9);
    pit.fillStyle(NEBULA_PINK, 0.3).fillEllipse(halfW * 0.3, halfH * 0.1, halfW * 0.7, halfH * 0.6);
    for (let i = 0; i < (this.k.low ? 10 : 24); i++) {
      const x = (r() - 0.5) * halfW * 1.6, y = (r() - 0.5) * halfH * 0.9;
      pit.fillStyle(i % 4 ? STAR : ASTRAL_CYAN, 0.6 + r() * 0.4).fillCircle(x, y, (0.6 + r() * 1.4) * s);
    }
    const rim = scene.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
    rim.lineStyle(3 * s, c, 0.95).strokePoints(V(edge), true);
    rim.lineStyle(1.2 * s, STAR, 0.9).strokePoints(V(edge), true);
    root.add([glow, pit, rim]);
    const open = Math.max(80, Math.min(700, dur * 0.18));
    if (this.k.motion) {
      root.setScale(0.1, 0.02);
      this.tw({ targets: root, scaleX: 1, duration: open * 0.6, ease: 'Expo.easeOut' });
      this.tw({ targets: root, scaleY: 1, duration: open, delay: open * 0.4, ease: 'Back.easeOut' });
      this.tw({ targets: glow, alpha: 0.5, duration: 600, yoyo: true, repeat: Math.max(0, Math.floor(dur / 1200) - 1), delay: open });
      this.tw({ targets: root, scaleY: 0.02, alpha: 0, delay: Math.max(0, dur - open), duration: open, ease: 'Cubic.easeIn', onComplete: () => root.destroy() });
    } else {
      root.setAlpha(0);
      this.tw({ targets: root, alpha: 1, duration: open });
      this.fadeOut(root, dur, 0.2);
    }
  }

  /** Sternbild: je Ziel ein Stern über dem Kopf, nacheinander durch Lichtlinien verbunden (zeigt, wo es einschlägt). */
  constellation(points: Point[], dur: number, style: FxStyle): void {
    // Auf der Bühne hinter Figuren und Namen: das Sternbild darf Lebenspunkte nie verdecken.
    const { scene } = this.k;
    const s = this.k.fxUnit();
    const c = this.k.color(style, '#8fe6ff');
    const lift = 26 * s;
    const pts = [...points].sort((a, b) => a.x - b.x).map((p) => ({ x: p.x, y: p.y - lift }));
    const lines = this.k.ground(scene.add.graphics()).setBlendMode(Phaser.BlendModes.ADD);
    const step = Math.max(60, Math.min(260, (dur * 0.4) / Math.max(1, pts.length)));
    pts.forEach((p, i) => {
      const star = this.k.ground(scene.add.star(p.x, p.y, 4, 2.5 * s, 9 * s, STAR, 1).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0));
      const halo = this.k.ground(scene.add.circle(p.x, p.y, 12 * s, c, 0.3).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0));
      this.tw({ targets: [star, halo], alpha: 1, duration: 140, delay: i * step });
      if (this.k.motion) this.tw({ targets: star, angle: 45, scale: 1.3, duration: 400, yoyo: true, repeat: -1, delay: i * step });
      this.fadeOut(star, dur, 0.2);
      this.fadeOut(halo, dur, 0.2);
      if (i > 0) {
        const a = pts[i - 1]!;
        this.k.later(i * step, () => {
          if (!lines.active) return;
          lines.lineStyle(2 * s, c, 0.75).lineBetween(a.x, a.y, p.x, p.y);
          lines.lineStyle(0.8 * s, STAR, 0.9).lineBetween(a.x, a.y, p.x, p.y);
        });
      }
    });
    this.fadeOut(lines, dur, 0.2);
  }

  /** Sternenfragmente stürzen aus dem Riss in jedes Ziel (Feuerschweif), dazu `count` freie Einschläge in der Arena. */
  starFall(base: Point, lift: number, targets: Point[], count: number, dur: number, style: FxStyle): void {
    const { scene, overlay } = this.k;
    const from = this.sky(base, lift);
    const s = this.k.fxUnit();
    const c = this.k.color(style, '#b89cff');
    const tex = scene.textures.exists(FRAGMENT) ? FRAGMENT : null;
    const r = rng(from.x + targets.length * 13 + count);
    const { width: w } = scene.scale;
    // Einschläge auf dem Boden: an den Füßen der Ziele, freie Einschläge auf derselben Bodenhöhe (leicht gestaffelt).
    const floorY = targets.length > 0 ? targets.reduce((m, p) => Math.max(m, p.y), 0) : scene.scale.height * 0.8;
    const drops: { to: Point; delay: number; big: boolean }[] = targets.map((to, i) => ({ to, delay: i * Math.min(140, dur * 0.08), big: true }));
    for (let i = 0; i < count; i++) drops.push({ to: { x: w * (0.1 + r() * 0.8), y: floorY - r() * 30 * s }, delay: r() * dur * 0.5, big: false });
    const travel = Math.max(120, dur * 0.35);
    for (const d of drops) {
      const start = { x: from.x + (r() - 0.5) * 120 * s, y: from.y + (r() - 0.5) * 20 * s };
      const size = (d.big ? 46 : 24 + r() * 12) * s;
      const frag: Phaser.GameObjects.Image | Phaser.GameObjects.Star = tex
        ? scene.add.image(start.x, start.y, tex).setScale(size / 384)
        : scene.add.star(start.x, start.y, 5, size * 0.2, size * 0.5, STAR, 1);
      frag.setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
      this.k.track(frag, overlay);
      const ang = Math.atan2(d.to.y - start.y, d.to.x - start.x);
      if (!this.k.motion) {
        frag.setPosition(d.to.x, d.to.y - 30 * s);
        this.tw({ targets: frag, alpha: 0.9, duration: 200, delay: d.delay, yoyo: true, hold: travel, onComplete: () => frag.destroy() });
        continue;
      }
      const trail = this.k.track(scene.add.graphics(), overlay).setBlendMode(Phaser.BlendModes.ADD);
      const st = { u: 0 };
      this.tw({ targets: frag, alpha: 1, duration: 80, delay: d.delay });
      this.tw({
        targets: st, u: 1, duration: travel * (d.big ? 1 : 0.8), delay: d.delay, ease: 'Quad.easeIn',
        onUpdate: () => {
          const x = start.x + (d.to.x - start.x) * st.u, y = start.y + (d.to.y - start.y) * st.u;
          frag.setPosition(x, y).setRotation(ang + st.u * 2);
          const back = Math.max(0, st.u - 0.25);
          const bx = start.x + (d.to.x - start.x) * back, by = start.y + (d.to.y - start.y) * back;
          trail.clear().lineStyle((d.big ? 10 : 5) * s, c, 0.35).lineBetween(bx, by, x, y).lineStyle((d.big ? 3 : 1.5) * s, STAR, 0.9).lineBetween(bx, by, x, y);
        },
        onComplete: () => {
          trail.destroy();
          frag.destroy();
          // Einschlag: Lichtblitz und Splitter.
          // Einschlag: flacher Lichtfleck auf dem Boden, darüber ein kurzer, heller Kern.
          const rr = (d.big ? 30 : 14) * s;
          const boom = this.k.ground(scene.add.ellipse(d.to.x, d.to.y, rr * 2.6, rr * 0.8, c, 0.7).setBlendMode(Phaser.BlendModes.ADD));
          this.tw({ targets: boom, scale: 1.8, alpha: 0, duration: 480, ease: 'Cubic.easeOut', onComplete: () => boom.destroy() });
          const core = this.k.track(scene.add.circle(d.to.x, d.to.y - rr * 0.2, rr * 0.45, STAR, 0.8).setBlendMode(Phaser.BlendModes.ADD), overlay);
          this.tw({ targets: core, scale: 1.6, alpha: 0, duration: 220, ease: 'Cubic.easeOut', onComplete: () => core.destroy() });
          for (let k = 0; k < (this.k.low ? 2 : d.big ? 6 : 3); k++) {
            const a = -Math.PI * (0.1 + r() * 0.8);
            const sp = this.k.track(scene.add.star(d.to.x, d.to.y, 4, 1 * s, 4 * s, k % 2 ? ASTRAL_CYAN : c, 1).setBlendMode(Phaser.BlendModes.ADD), overlay);
            this.tw({ targets: sp, x: d.to.x + Math.cos(a) * 50 * s, y: d.to.y + Math.sin(a) * 40 * s, alpha: 0, duration: 450, ease: 'Cubic.easeOut', onComplete: () => sp.destroy() });
          }
        },
      });
    }
  }

  /** Druckwelle an jedem Einschlag: zwei flache Ringe magischer Energie laufen über den Boden. */
  novaRing(points: Point[], radius: number, dur: number, style: FxStyle): void {
    const { scene } = this.k;
    const s = this.k.unit();
    const c = this.k.color(style, '#b89cff');
    for (const p of points) {
      for (let k = 0; k < (this.k.low ? 1 : 2); k++) {
        const ring = this.k.ground(scene.add.ellipse(p.x, p.y, radius * 0.3 * s, radius * 0.1 * s).setStrokeStyle((5 - k * 2) * s, k ? ASTRAL_CYAN : c, 0.9).setBlendMode(Phaser.BlendModes.ADD));
        if (this.k.motion) this.tw({ targets: ring, scale: 6, alpha: 0, duration: dur * (0.8 + k * 0.2), delay: k * dur * 0.15, ease: 'Cubic.easeOut', onComplete: () => ring.destroy() });
        else { ring.setScale(4).setAlpha(0); this.tw({ targets: ring, alpha: 0.8, duration: dur * 0.3, yoyo: true, onComplete: () => ring.destroy() }); }
      }
    }
  }
}
