import { describe, expect, it, vi } from 'vitest';

// Phaser selbst braucht WebGL/Canvas; für die Effektschicht reichen Ereignisnamen und Mischmodi.
vi.mock('phaser', () => ({ default: { GameObjects: { Events: { DESTROY: 'destroy' } }, BlendModes: { ADD: 1 } } }));

import { ArenaFx, type ArenaFxDeps } from './arenaFx';
import type { Feedback } from './feedback';

/** Minimales Spielobjekt: merkt Lage, Kinder, Zerstörung. */
class Obj {
  x: number; y: number; alpha = 1; destroyed = false; active = true; width = 40; height = 24; children: Obj[] = [];
  rotation = 0; scaleX = 1; scaleY = 1;
  setRotation(r: number) { this.rotation = r; return this; }
  setStrokeStyle() { return this; }
  private handlers: (() => void)[] = [];
  constructor(x = 0, y = 0) { this.x = x; this.y = y; }
  setOrigin() { return this; } setBlendMode() { return this; } setAlpha(a: number) { this.alpha = a; return this; }
  setScale() { return this; } setShadow() { return this; } setTint() { return this; } setDisplaySize() { return this; } setX(x: number) { this.x = x; return this; } setY(y: number) { this.y = y; return this; }
  add(o: Obj | Obj[]) { this.children.push(...(Array.isArray(o) ? o : [o])); return this; }
  bringToTop(o: Obj) { const i = this.children.indexOf(o); if (i >= 0) { this.children.splice(i, 1); this.children.push(o); } return this; }
  once(_e: string, fn: () => void) { this.handlers.push(fn); return this; }
  destroy() { if (this.destroyed) return; this.destroyed = true; this.active = false; for (const h of this.handlers) h(); }
}

function fakeScene() {
  const made: Obj[] = [];
  const mk = (x = 0, y = 0) => { const o = new Obj(x, y); made.push(o); return o; };
  const tweens: { configs: Record<string, unknown>[]; timeScale: number; add: (c: Record<string, unknown>) => void } = {
    configs: [], timeScale: 1, add(c) { this.configs.push(c); },
  };
  const cam = { zoom: 1, cx: 0, cy: 0, resetFX: vi.fn(), setZoom(z: number) { this.zoom = z; return this; }, centerOn(x: number, y: number) { this.cx = x; this.cy = y; return this; }, zoomTo: vi.fn(), pan: vi.fn(), shake: vi.fn(), setBounds: vi.fn(), removeBounds: vi.fn() };
  const scene = {
    scale: { width: 1000, height: 600 },
    textures: { exists: (k: string): boolean => k.length < 0, addImage: vi.fn() },
    cameras: { main: cam },
    tweens,
    add: {
      container: (x: number, y: number) => mk(x, y),
      text: (x: number, y: number) => mk(x, y),
      image: (x: number, y: number) => mk(x, y),
      graphics: (o?: { x?: number; y?: number }) => Object.assign(mk(o?.x, o?.y), { lineStyle() { return this; }, strokeEllipse() { return this; }, lineBetween() { return this; }, fillStyle() { return this; }, fillEllipse() { return this; } }),
      circle: (x: number, y: number) => mk(x, y),
      rectangle: (x: number, y: number) => mk(x, y),
      ellipse: (x: number, y: number) => mk(x, y),
    },
  };
  return { scene, made, tweens, cam };
}

function fx(over: Partial<ArenaFxDeps> = {}) {
  const f = fakeScene();
  const overlay = new Obj(), stage = new Obj(), shade = new Obj();
  shade.alpha = 0.6;
  const deps: ArenaFxDeps = {
    scene: f.scene as unknown as ArenaFxDeps['scene'], overlay: overlay as unknown as ArenaFxDeps['overlay'], stage: () => stage as unknown as ArenaFxDeps['overlay'],
    shade: shade as unknown as ArenaFxDeps['shade'],
    fighter: (slot) => (slot === 1 ? { x: 700, y: 400, anchor: -200, body: new Obj() as unknown as never, team: 1, scale: 1 } : null),
    unit: () => 1, hudBottom: () => 150, motion: true, colors: { rune: '#ffcc66', accent: '#88ccff', glow: '#aa88ff' },
    later: () => undefined, sfx: vi.fn(), rigCue: vi.fn(), ...over,
  };
  return { ...f, overlay, stage, shade, deps, fx: new ArenaFx(deps) };
}

const fb = (o: Partial<Feedback> = {}): Feedback => ({ kind: 'damage', text: '−12', tone: 'damage', slot: 1, seq: 1, strong: false, icon: null, side: null, ...o });

describe('ArenaFx', () => {
  it('Zahlen steigen nicht über die Kampfleiste', () => {
    const t = fx();
    // Anker knapp unter der Leiste (150): Start und Ziel bleiben unter ihr, Oberkante ≥ 150.
    t.fx.feedback(fb(), { x: 700, y: 160 }, 900);
    const container = t.overlay.children[0]!;
    expect(container.y - 24).toBeGreaterThanOrEqual(150);
    const tween = t.tweens.configs.find((c) => c.targets === container && 'y' in c)!;
    expect((tween.y as number) - 24).toBeGreaterThanOrEqual(150);
    expect(tween.y as number).toBeLessThanOrEqual(container.y);
  });

  it('ohne Platz wird die Rückmeldung zum Banner unter der Leiste', () => {
    const t = fx();
    t.fx.feedback(fb({ slot: null }), null, 900);
    const banner = t.overlay.children[0]!;
    expect(banner.y).toBeGreaterThanOrEqual(150);
  });

  it('clear() räumt stehengebliebene Rückmeldungen und Effekte ab und setzt Kamera, Zeitlupe und Abdunkeln zurück', () => {
    const t = fx();
    t.fx.feedback(fb(), { x: 700, y: 300 }, 900);
    t.fx.banner('Runde 2', 900);
    t.fx.ring({ x: 1, y: 1 }, 400, 1, { color: null, school: 'frost' });
    t.fx.projectile({ x: 0, y: 0 }, { x: 9, y: 9 }, 300, { color: null, school: null });
    t.fx.slowmo(500, 0.4);
    expect(t.tweens.timeScale).toBe(0.4);
    t.cam.setZoom(1.3);
    expect(t.fx.liveCount).toBeGreaterThanOrEqual(5);
    // Größenänderung: die Szene stoppt alle Tweens (onComplete läuft nie) und ruft clear().
    t.fx.clear();
    expect(t.fx.liveCount).toBe(0);
    expect(t.made.filter((o) => t.overlay.children.includes(o) || t.stage.children.includes(o)).every((o) => o.destroyed)).toBe(true);
    expect(t.cam.zoom).toBe(1);
    expect([t.cam.cx, t.cam.cy]).toEqual([500, 300]);
    expect(t.tweens.timeScale).toBe(1);
    expect(t.shade.alpha).toBe(0);
  });

  it('reduzierte Bewegung: kein Aufstieg, keine Kamerafahrt, keine Zeitlupe', () => {
    const t = fx({ motion: false });
    t.fx.feedback(fb(), { x: 700, y: 300 }, 900);
    const container = t.overlay.children[0]!;
    const tween = t.tweens.configs.find((c) => c.targets === container && 'y' in c)!;
    expect(tween.y).toBe(container.y);
    t.fx.cameraZoom(500, 1.3);
    t.fx.cameraFocus({ x: 0, y: 0 }, 500);
    t.fx.slowmo(500, 0.3);
    expect(t.cam.zoomTo).not.toHaveBeenCalled();
    expect(t.cam.pan).not.toHaveBeenCalled();
    expect(t.tweens.timeScale).toBe(1);
  });

  it('gleichzeitige Rückmeldungen über einer Figur stehen untereinander, nicht übereinander', () => {
    const t = fx();
    t.fx.feedback(fb({ kind: 'hit', text: 'Treffer', tone: 'hit' }), { x: 700, y: 300 }, 900);
    t.fx.feedback(fb(), { x: 700, y: 300 }, 900);
    t.fx.feedback(fb({ kind: 'status_add', text: '+ Verbrennung', tone: 'status' }), { x: 700, y: 300 }, 900);
    // Gemessene Höhe 24 (Attrappe) plus 4 px Abstand: jede beginnt unter der vorigen.
    const ys = t.overlay.children.map((c) => c.y);
    expect(ys).toEqual([300, 328, 356]);
  });

  it('hoher Anker über der Leiste: die Spalte wird als Ganzes darunter geklemmt, nichts fällt auf eine Zeile', () => {
    const t = fx({ hudBottom: () => 290 });
    for (let i = 0; i < 3; i++) t.fx.feedback(fb({ text: `−${i}` }), { x: 700, y: 280 }, 900);
    const ys = t.overlay.children.map((c) => c.y);
    expect(ys).toEqual([314, 342, 370]);
    for (const c of t.overlay.children) {
      const tween = t.tweens.configs.find((x) => x.targets === c && 'y' in x)!;
      expect((tween.y as number) - 24).toBeGreaterThanOrEqual(290);
    }
  });

  it('abgelaufene Rückmeldungen geben ihren Platz in der Spalte frei', () => {
    const now = vi.spyOn(performance, 'now');
    const t = fx();
    now.mockReturnValue(1000);
    t.fx.feedback(fb(), { x: 700, y: 300 }, 900);
    now.mockReturnValue(2000);
    t.fx.feedback(fb(), { x: 700, y: 300 }, 900);
    expect(t.overlay.children.map((c) => c.y)).toEqual([300, 300]);
    now.mockRestore();
  });

  it('Banner und Zahlen bleiben über später erscheinenden Effekten (Zaubername nicht hinter dem Wyrm)', () => {
    const t = fx();
    t.fx.banner('Ruf des Feuerwyrms', 900);
    const banner = t.overlay.children[0]!;
    t.fx.feedback(fb(), { x: 700, y: 300 }, 900);
    const number = t.overlay.children[1]!;
    // Danach erscheinende Effekte in der Überlagerung (hier Geschoss) landen unter den Texten.
    t.fx.projectile({ x: 0, y: 0 }, { x: 9, y: 9 }, 300, { color: null, school: null });
    const kids = t.overlay.children;
    expect(kids.slice(-2)).toEqual([banner, number]);
    // Abgeräumte Texte werden nicht mehr nach oben geholt.
    banner.destroy();
    t.fx.area({ x: 0, y: 0 }, 40, 300, { color: null, school: null });
    expect(t.overlay.children.at(-1)).toBe(number);
  });

  it('überlappende Kamerafokusse: nur der letzte löst die Kameragrenzen', () => {
    const pending: { ms: number; fn: () => void }[] = [];
    const t = fx({ later: (ms, fn) => { pending.push({ ms, fn }); } });
    t.fx.cameraFocus({ x: 700, y: 300 }, 1000);
    t.fx.cameraFocus({ x: 700, y: 300 }, 1000);
    for (const p of pending) p.fn();
    expect(t.cam.removeBounds).toHaveBeenCalledTimes(1);
  });
});

describe('ArenaFx: Neuaufbau während eines Zaubers (Resize, Ausrichtungswechsel)', () => {
  /** later sammelt verzögerte Schritte; run() spielt sie wie die Szene nachträglich ab. */
  function withTimers() {
    const pending: (() => void)[] = [];
    const t = fx({ later: (_ms, fn) => { pending.push(fn); } });
    const run = () => { for (const fn of pending.splice(0)) fn(); };
    return { ...t, run };
  }

  it('Kamerafokus: nach clear() schwenkt die Kamera nicht mit den alten Maßen zurück', () => {
    const t = withTimers();
    t.fx.cameraFocus({ x: 900, y: 300 }, 1000);
    expect(t.cam.pan).toHaveBeenCalledTimes(1);
    t.scene.scale.width = 800; t.scene.scale.height = 400;
    t.fx.clear();
    t.run();
    expect(t.cam.pan).toHaveBeenCalledTimes(1);
    expect(t.cam.cx).toBe(400);
    expect(t.cam.cy).toBe(200);
  });

  it('Kamerafokus ohne Neuaufbau: der Rückweg misst die Größe erst beim Auslösen', () => {
    const t = withTimers();
    t.fx.cameraFocus({ x: 900, y: 300 }, 1000);
    t.scene.scale.width = 800; t.scene.scale.height = 400;
    t.run();
    expect(t.cam.pan).toHaveBeenLastCalledWith(400, 200, expect.any(Number), 'Sine.easeInOut', true);
  });

  it('Kamerafahrt eines Signaturzaubers (Sturm): nach clear() keine Schwenks und kein Heimweg mehr', () => {
    const t = withTimers();
    t.fx.cameraPath('storm_sway', { x: 700, y: 300 }, 3000);
    const before = t.cam.pan.mock.calls.length;
    t.fx.clear();
    t.run();
    expect(t.cam.pan.mock.calls.length).toBe(before);
    expect(t.cam.cx).toBe(500);
  });

  it('Kamerafahrt ohne Neuaufbau kehrt zur aktuellen Mitte zurück', () => {
    const t = withTimers();
    t.fx.cameraPath('dolly_in', { x: 700, y: 300 }, 3000);
    t.scene.scale.width = 800; t.scene.scale.height = 400;
    t.run();
    expect(t.cam.pan).toHaveBeenLastCalledWith(400, 200, expect.any(Number), 'Sine.easeInOut', true);
  });
});

describe('ArenaFx: Licht der Signaturzauber hat je Stimmung eigenes Verhalten', () => {
  const tweensOf = (t: ReturnType<typeof fx>, o: unknown) => t.tweens.configs.filter((c) => c.targets === o);
  it('Frost senkt sich von oben, Natur steigt vom Boden, Sturm flackert, Finsternis schließt sich von den Rändern', () => {
    const run = (mood: 'frost' | 'storm' | 'verdant' | 'eclipse') => {
      const pending: (() => void)[] = [];
      const t = fx({ later: (_ms, fn) => { pending.push(fn); } });
      t.fx.light(mood, 5000, 0.5);
      const veil = t.stage.children[0]!;
      return { t, veil, pending };
    };
    const frost = run('frost');
    expect(tweensOf(frost.t, frost.veil).some((c) => c.scaleY === 1)).toBe(true);
    expect(frost.veil.y).toBe(0);
    expect(frost.pending).toHaveLength(0);
    const verdant = run('verdant');
    expect(tweensOf(verdant.t, verdant.veil).some((c) => c.scaleY === 1)).toBe(true);
    expect(verdant.veil.y).toBe(600);
    const storm = run('storm');
    expect(tweensOf(storm.t, storm.veil).some((c) => 'scaleY' in c)).toBe(false);
    expect(storm.pending.length).toBeGreaterThanOrEqual(3);
    for (const fn of storm.pending) fn();
    expect(tweensOf(storm.t, storm.veil).filter((c) => c.yoyo === true).length).toBe(storm.pending.length);
    const eclipse = run('eclipse');
    expect(tweensOf(eclipse.t, eclipse.veil).some((c) => 'scaleY' in c)).toBe(false);
    expect(eclipse.pending).toHaveLength(0);
  });

  it('Task 22: Himmlisch fällt in wandernden Strahlen von oben, Astral blitzt und versinkt im All, Chronos springt im Uhrtakt', () => {
    const run = (mood: 'radiant' | 'cosmic' | 'stasis') => {
      const pending: (() => void)[] = [];
      const t = fx({ later: (_ms, fn) => { pending.push(fn); } });
      t.scene.textures.exists = (k: string) => k === 'battle:shaft';
      t.fx.light(mood, 5000, 0.5);
      return { t, pending, kids: t.stage.children };
    };
    // Strahlen: Lichtbahnen (Bilder) senken sich von oben (scaleY wächst) und wandern danach (Drehung, x).
    const radiant = run('radiant');
    const beams = radiant.kids.filter((o) => radiant.t.tweens.configs.some((c) => c.targets === o && 'rotation' in c));
    expect(beams.length).toBe(3);
    for (const b of beams) {
      expect(b.y).toBeLessThanOrEqual(0);
      expect(tweensOf(radiant.t, b).some((c) => 'scaleY' in c)).toBe(true);
    }
    expect(radiant.pending).toHaveLength(0);
    // Kosmischer Blitz (kurz, hin und zurück), danach verzögert das Dunkel des Alls, Sterne glimmen.
    const cosmic = run('cosmic');
    const [dark, flash] = cosmic.kids;
    expect(tweensOf(cosmic.t, flash).some((c) => c.yoyo === true && (c.duration as number) < 150)).toBe(true);
    expect(tweensOf(cosmic.t, dark).some((c) => (c.delay as number) > 0 && (c.alpha as number) > 0.5)).toBe(true);
    expect(cosmic.kids.filter((o) => tweensOf(cosmic.t, o).some((c) => c.yoyo === true && c.repeat !== undefined)).length).toBeGreaterThanOrEqual(14);
    // Zeitstillstand: grauer Schleier, im Takt (alle 500 ms) springt er ohne Übergang, je Schlag ein Ring.
    const stasis = run('stasis');
    const grey = stasis.kids[0]!;
    expect(tweensOf(stasis.t, grey).some((c) => 'scaleY' in c || c.yoyo === true)).toBe(false);
    expect(stasis.pending).toHaveLength(8);
    const before = stasis.kids.length;
    const alphas: number[] = [];
    for (const fn of stasis.pending) { fn(); alphas.push(grey.alpha); }
    expect(new Set(alphas).size).toBe(2);
    expect(stasis.kids.length - before).toBe(8);
  });

  it('ohne Bewegung: kein Flackern, kein Wachsen – nur Ein- und Ausblenden', () => {
    for (const mood of ['frost', 'storm', 'verdant', 'eclipse', 'radiant', 'cosmic', 'stasis'] as const) {
      const pending: (() => void)[] = [];
      const t = fx({ motion: false, later: (_ms, fn) => { pending.push(fn); } });
      t.fx.light(mood, 5000, 0.5);
      const veil = t.stage.children[0]!;
      expect(pending, mood).toHaveLength(0);
      expect(tweensOf(t, veil).some((c) => 'scaleY' in c || c.yoyo === true), mood).toBe(false);
    }
  });
});
