import { describe, expect, it, vi } from 'vitest';

// Phaser selbst braucht WebGL/Canvas; für die Effektschicht reichen Ereignisnamen und Mischmodi.
vi.mock('phaser', () => ({ default: { GameObjects: { Events: { DESTROY: 'destroy' } }, BlendModes: { ADD: 1 } } }));

import { ArenaFx, type ArenaFxDeps } from './arenaFx';
import type { Feedback } from './feedback';

/** Minimales Spielobjekt: merkt Lage, Kinder, Zerstörung. */
class Obj {
  x: number; y: number; alpha = 1; destroyed = false; width = 40; height = 24; children: Obj[] = [];
  private handlers: (() => void)[] = [];
  constructor(x = 0, y = 0) { this.x = x; this.y = y; }
  setOrigin() { return this; } setBlendMode() { return this; } setAlpha(a: number) { this.alpha = a; return this; }
  setScale() { return this; } setShadow() { return this; } setTint() { return this; } setDisplaySize() { return this; } setX(x: number) { this.x = x; return this; }
  add(o: Obj | Obj[]) { this.children.push(...(Array.isArray(o) ? o : [o])); return this; }
  bringToTop(o: Obj) { const i = this.children.indexOf(o); if (i >= 0) { this.children.splice(i, 1); this.children.push(o); } return this; }
  once(_e: string, fn: () => void) { this.handlers.push(fn); return this; }
  destroy() { if (this.destroyed) return; this.destroyed = true; for (const h of this.handlers) h(); }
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
    textures: { exists: () => false, addImage: vi.fn() },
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
