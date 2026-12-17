// Wird per dynamischem Import geladen, damit Phaser nicht im Start-Bundle landet.
import Phaser from 'phaser';
import { RIGS_REGISTRY, WorldScene, type SceneHandle, type SceneInit } from './WorldScene';
import type { RigLayouts, RigSet } from './sprites';
import { SPRITES_REGISTRY, spriteTextureKey, type SpriteEntry, type WorldSprite } from './spriteManifest';

/**
 * Legt die vorgeladenen Weltgrafiken als Texturen `sprite:<key>` an. Erst nach READY aufrufen (Phaser 4 stürzt
 * ab, wenn vorher Texturen hinzugefügt werden). Nicht geladene Dateien fehlen in der Liste; die Szene zeichnet
 * dafür prozedural (Ersatzgrafik).
 */
function installWorldSprites(game: Phaser.Game, sprites: WorldSprite[]): SpriteEntry[] {
  const ok: SpriteEntry[] = [];
  for (const { entry: e, img } of sprites) {
    if (game.textures === null) break;
    const key = spriteTextureKey(e.key);
    if (!game.textures.exists(key)) {
      if ((e.frames ?? 1) > 1) game.textures.addSpriteSheet(key, img, { frameWidth: e.w, frameHeight: e.h });
      else game.textures.addImage(key, img);
    }
    ok.push(e);
  }
  return ok;
}

export interface GameHandle {
  scene(): SceneHandle | null;
  restart(init: SceneInit): void;
  /** Weitere Figuren (z. B. NPCs der nächsten Karte) – vor dem Neustart der Szene aufrufen. */
  addRigs(rigs: RigSet[]): void;
  /** Schlüssel der als Textur angelegten Weltgrafiken (fehlende zeichnet die Szene prozedural). */
  spriteKeys(): string[];
  /** Leinwandpixel je CSS-Pixel ändern (Grafikprofil); danach die Szene neu starten (fitCamera liest cfg.pixelRatio). */
  setPixelRatio(ratio: number): void;
  /** Bildratenbegrenzung (0 = keine; Energiesparmodus 30). */
  setFrameLimit(fps: number): void;
  destroy(): void;
}

/**
 * rigs: Figuren-Teile je Besitzer (einmal geladen); sprites: vorgeladene Weltgrafiken (Ladeplan im WorldScreen).
 * Texturen entstehen erst nach READY, einmal je Figur bzw. Sprite.
 */
export function createGame(parent: HTMLElement, init: SceneInit, rigs: RigSet[], sprites: WorldSprite[] = [], frameLimit = 0): GameHandle {
  let dpr = init.pixelRatio;
  const size = () => ({ w: Math.max(1, Math.round(parent.clientWidth * dpr)), h: Math.max(1, Math.round(parent.clientHeight * dpr)) });
  const start = size();
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    backgroundColor: '#0a0a16',
    scale: { mode: Phaser.Scale.NONE, width: start.w, height: start.h },
    input: { keyboard: true, touch: true },
    banner: false,
    // Kein Multisampling des WebGL-Kontexts: Es glättet nur Polygonkanten; die Welt besteht aus Bildern mit
    // transparenten Rändern (Texturfilterung bleibt linear, antialias: true). Messung: MSAA verteuert jede
    // gezeichnete Fläche deutlich (Software-Rendering 1920×1080: eine Vollbildfläche 21,6 statt 6,5 ms) – docs/PERFORMANCE.md.
    render: { antialias: true, antialiasGL: false },
    audio: { noAudio: true },
    fps: { limit: frameLimit },
    scene: [],
  });
  const fitCanvas = () => {
    const c = game.canvas;
    if (!c) return;
    c.style.width = '100%';
    c.style.height = '100%';
    const s = size();
    if (s.w !== game.scale.width || s.h !== game.scale.height) game.scale.resize(s.w, s.h);
  };
  let destroyed = false;
  let ready = false;
  const pending: RigSet[] = [...rigs];
  const layouts: Record<string, RigLayouts> = {};
  /** Texturen erst nach READY (Phaser 4 stürzt sonst ab); vorher eingereichte Figuren warten. */
  const install = () => {
    for (const rig of pending.splice(0)) {
      layouts[rig.owner] = rig.layouts;
      for (const [key, img] of Object.entries(rig.images)) if (!game.textures.exists(key)) game.textures.addImage(key, img);
    }
    game.registry.set(RIGS_REGISTRY, layouts);
  };
  game.events.once(Phaser.Core.Events.READY, () => {
    ready = true;
    install();
    fitCanvas();
    if (destroyed) return;
    game.registry.set(SPRITES_REGISTRY, installWorldSprites(game, sprites));
    // DEV-Testhaken (Playwright, nicht im Produktions-Build): ?sceneFail=hang startet die Szene nie (kein sceneReady).
    if (import.meta.env.DEV && new URLSearchParams(window.location.search).get('sceneFail') === 'hang') return;
    game.scene.add('world', WorldScene, true, init);
  });
  const observer = new ResizeObserver(fitCanvas);
  observer.observe(parent);
  return {
    scene: () => (game.scene.isActive('world') ? (game.scene.getScene('world') as WorldScene) : null),
    restart: (next) => { game.scene.getScene('world')?.scene.restart(next); },
    addRigs: (more) => { pending.push(...more); if (ready && !destroyed) install(); },
    spriteKeys: () => ((game.registry?.get(SPRITES_REGISTRY) as SpriteEntry[] | undefined) ?? []).map((e) => e.key),
    setPixelRatio: (ratio) => { if (ratio > 0 && ratio !== dpr) { dpr = ratio; fitCanvas(); } },
    setFrameLimit: (fps) => { if (!destroyed && game.loop.fpsLimit !== fps) game.loop.setFPSLimit(fps); },
    destroy: () => { destroyed = true; observer.disconnect(); game.destroy(true); },
  };
}
