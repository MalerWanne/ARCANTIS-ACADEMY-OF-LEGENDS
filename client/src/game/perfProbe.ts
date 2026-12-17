// Leistungsmessung der Weltszene (nur DEV-Testschnittstelle `__arcantisTest.perfStats()` / `perfFactor()`,
// Werkzeug tools/perf/profile-world.mjs). Liest Zählerstände und schaltet für Ursachenmessungen einzelne
// Darstellungsfaktoren ab. Im Spiel selbst wird nichts davon aufgerufen.
import Phaser from 'phaser';

export interface PerfStats {
  fps: number;
  /** Gezeichnete Bilder (Spielschritte der Szene; ohne Bildratenbegrenzung = game.loop.frame) und Zeitpunkt (performance.now) – für eigene Bildraten über ein Fenster. */
  loopFrame: number;
  now: number;
  /** Mittlere WebGL-Zeichenaufrufe je Bild seit dem letzten perfStats()-Aufruf (null = kein WebGL oder erster Aufruf). */
  drawCalls: number | null;
  /** Mittlere gezeichnete Pixel-Flächen je Bild (Summe sichtbarer Objektflächen auf dem Bildschirm, ohne Clipping) / Bildschirmfläche. */
  overdraw: number;
  /** Überdeckung je Objektart (lights, overlay, particles, ground, actors, labels, props = übrige Bilder). */
  overdrawBy: Record<string, number>;
  objects: number;
  visible: number;
  /** Sichtbar, aber vollständig außerhalb des Kameraausschnitts. */
  offscreen: number;
  emitters: number;
  particles: number;
  /** Additive Lichtbilder (Lichtflecke, Schein, Auren, Portal-Schein) und Multiplikationsflächen. */
  lights: number;
  overlays: number;
  animated: number;
  tweens: number;
  renderTextures: number;
  textures: number;
  /** Summe Breite × Höhe × 4 aller Texturquellen (Bytes). */
  textureBytes: number;
  canvas: { w: number; h: number };
  /** Tatsächlich genutztes Verhältnis Leinwandpixel / CSS-Pixel (nach DPR-Deckel und Auflösungsfaktor des Profils). */
  dpr: number;
  /** devicePixelRatio des Browsers (zum Vergleich). */
  browserDpr: number;
  /** Geltendes Grafikprofil, sein Partikelbudget und die Zahl dynamischer Lichtquellen (Rest statisch gebacken). */
  profile: string;
  particleBudget: number;
  dynamicLights: number;
  zoom: number;
  renderer: 'webgl' | 'canvas';
  heapBytes: number | null;
}

/** Abschaltbare Faktoren für Ursachenmessungen. */
export const PERF_FACTORS = ['lights', 'overlay', 'particles', 'animation', 'offscreen', 'ground', 'actors', 'labels', 'all'] as const;
export type PerfFactor = (typeof PERF_FACTORS)[number];

const LIGHT_KEYS = new Set(['fx:light', 'fx:orb', 'fx:portal']);

type Obj = Phaser.GameObjects.GameObject & Partial<Phaser.GameObjects.Components.Visible> & {
  texture?: Phaser.Textures.Texture; blendMode?: number | string; depth?: number;
  getBounds?: () => Phaser.Geom.Rectangle; anims?: Phaser.Animations.AnimationState;
};

function isEmitter(o: Obj): o is Obj & Phaser.GameObjects.Particles.ParticleEmitter {
  return o instanceof Phaser.GameObjects.Particles.ParticleEmitter;
}

export function classify(o: Obj): PerfFactor | null {
  if (isEmitter(o)) return 'particles';
  const key = o.texture?.key ?? '';
  if (key === 'fx:glint') return 'particles';
  if (LIGHT_KEYS.has(key)) return 'lights';
  if (o instanceof Phaser.GameObjects.Rectangle && o.blendMode === Phaser.BlendModes.MULTIPLY) return 'overlay';
  if (o instanceof Phaser.GameObjects.Text) return 'labels';
  if (o instanceof Phaser.GameObjects.Container || key === 'fx:shadow' || key === 'fx:cast') return 'actors';
  if ((o.depth ?? 0) <= -10000) return 'ground';
  return null;
}

/** Zählt WebGL-Zeichenaufrufe (Wrapper wird beim ersten Aufruf installiert, nur Testmodus). */
interface DrawCounter { calls: number; frameAt: number }
const counters = new WeakMap<Phaser.Game, DrawCounter>();

function drawCounter(game: Phaser.Game): DrawCounter | null {
  const r = game.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
  const gl = (r as { gl?: WebGLRenderingContext }).gl;
  if (!gl) return null;
  let c = counters.get(game);
  if (!c) {
    const counter: DrawCounter = { calls: 0, frameAt: game.loop.frame };
    c = counter;
    const de = gl.drawElements.bind(gl), da = gl.drawArrays.bind(gl);
    gl.drawElements = (...a: Parameters<WebGLRenderingContext['drawElements']>) => { counter.calls++; de(...a); };
    gl.drawArrays = (...a: Parameters<WebGLRenderingContext['drawArrays']>) => { counter.calls++; da(...a); };
    counters.set(game, c);
    return null;
  }
  return c;
}

export interface SceneProfileInfo { steps: number; renderDpr: number; profile: string; particleBudget: number; dynamicLights: number }

export function perfStats(scene: Phaser.Scene, info: SceneProfileInfo): PerfStats {
  const game = scene.game;
  const cam = scene.cameras.main;
  const view = cam.worldView;
  let visible = 0, offscreen = 0, emitters = 0, particles = 0, lights = 0, overlays = 0, animated = 0, renderTextures = 0;
  let area = 0;
  const areaBy: Record<string, number> = {};
  for (const raw of scene.children.list) {
    const o = raw as Obj;
    if (o.anims?.isPlaying) animated++;
    if (raw instanceof Phaser.GameObjects.RenderTexture) renderTextures++;
    if (isEmitter(o)) { emitters++; particles += o.getAliveParticleCount(); }
    const kind = classify(o);
    if (!o.visible || (o as { alpha?: number }).alpha === 0) continue;
    visible++;
    if (kind === 'lights') lights++;
    if (kind === 'overlay') overlays++;
    if (o.getBounds && !isEmitter(o)) {
      const b = o.getBounds();
      const ix = Math.max(0, Math.min(b.right, view.right) - Math.max(b.x, view.x));
      const iy = Math.max(0, Math.min(b.bottom, view.bottom) - Math.max(b.y, view.y));
      if (ix * iy === 0) offscreen++;
      area += ix * iy;
      const k = kind ?? 'props';
      areaBy[k] = (areaBy[k] ?? 0) + ix * iy;
    }
  }
  let textures = 0, textureBytes = 0;
  for (const key of game.textures.getTextureKeys()) {
    const t = game.textures.get(key);
    textures++;
    for (const s of t.source) textureBytes += s.width * s.height * 4;
  }
  const c = drawCounter(game);
  let drawCalls: number | null = null;
  if (c) {
    const frames = game.loop.frame - c.frameAt;
    drawCalls = frames > 0 ? Math.round((c.calls / frames) * 10) / 10 : null;
    c.calls = 0;
    c.frameAt = game.loop.frame;
  }
  const mem = (performance as { memory?: { usedJSHeapSize: number } }).memory;
  return {
    fps: Math.round(game.loop.actualFps),
    loopFrame: info.steps,
    now: performance.now(),
    drawCalls,
    overdraw: Math.round((area / Math.max(1, view.width * view.height)) * 100) / 100,
    overdrawBy: Object.fromEntries(Object.entries(areaBy).map(([k, v]) => [k, Math.round((v / Math.max(1, view.width * view.height)) * 100) / 100])),
    objects: scene.children.list.length,
    visible, offscreen, emitters, particles, lights, overlays, animated,
    tweens: scene.tweens.getTweens().length,
    renderTextures, textures, textureBytes,
    canvas: { w: game.scale.width, h: game.scale.height },
    dpr: Math.round(info.renderDpr * 1000) / 1000,
    browserDpr: window.devicePixelRatio || 1,
    profile: info.profile,
    particleBudget: info.particleBudget,
    dynamicLights: info.dynamicLights,
    zoom: Math.round(cam.zoom * 100) / 100,
    renderer: game.renderer.type === Phaser.WEBGL ? 'webgl' : 'canvas',
    heapBytes: mem?.usedJSHeapSize ?? null,
  };
}

/**
 * Schaltet einen Faktor für eine Ursachenmessung ab (off = true) bzw. wieder an. Abschalten = unsichtbar
 * (kein Zeichnen); 'animation' hält Tweens und Bildfolgen an; 'offscreen' blendet alles außerhalb des
 * Kameraausschnitts aus. Liefert die Zahl der betroffenen Objekte.
 */
export function setPerfFactor(scene: Phaser.Scene, factor: PerfFactor, off: boolean): number {
  if (factor === 'animation') {
    if (off) { scene.tweens.pauseAll(); scene.anims.pauseAll(); } else { scene.tweens.resumeAll(); scene.anims.resumeAll(); }
    return scene.tweens.getTweens().length;
  }
  const view = scene.cameras.main.worldView;
  let n = 0;
  for (const raw of scene.children.list) {
    const o = raw as Obj & { __perfHidden?: boolean };
    if (!o.setVisible) continue;
    let hit: boolean;
    if (factor === 'all') hit = true;
    else if (factor === 'offscreen') {
      if (!o.getBounds || isEmitter(o)) continue;
      const b = o.getBounds();
      hit = b.right < view.x || b.x > view.right || b.bottom < view.y || b.y > view.bottom;
    } else hit = classify(o) === factor;
    if (!hit) continue;
    if (off && o.visible) { o.setVisible(false); o.__perfHidden = true; n++; }
    else if (!off && o.__perfHidden) { o.setVisible(true); o.__perfHidden = false; n++; }
  }
  return n;
}
