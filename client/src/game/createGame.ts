// Wird per dynamischem Import geladen, damit Phaser nicht im Start-Bundle landet.
import Phaser from 'phaser';
import { RIGS_REGISTRY, WorldScene, type SceneHandle, type SceneInit } from './WorldScene';
import type { RigLayouts, RigSet } from './sprites';
import { SPRITES_REGISTRY, loadManifest, spriteTextureKey, type SpriteEntry } from './spriteManifest';

function loadImg(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * Lädt Manifest und Weltgrafiken und legt sie als Texturen `sprite:<key>` an. Erst nach READY aufrufen
 * (Phaser 4 stürzt ab, wenn vorher Texturen hinzugefügt werden). Fehlende Dateien (404) werden
 * übersprungen; die Szene zeichnet dann prozedural.
 */
async function loadWorldSprites(game: Phaser.Game): Promise<SpriteEntry[]> {
  const entries = await loadManifest();
  const loaded = await Promise.all(entries.map(async (e) => ({ e, img: await loadImg(`/world/${e.file}`) })));
  const ok: SpriteEntry[] = [];
  for (const { e, img } of loaded) {
    if (!img || game.textures === null) continue;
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
  destroy(): void;
}

/** rigs: Figuren-Teile je Besitzer (einmal geladen); Texturen entstehen erst nach READY, einmal je Figur. */
export function createGame(parent: HTMLElement, init: SceneInit, rigs: RigSet[]): GameHandle {
  const dpr = init.pixelRatio;
  const size = () => ({ w: Math.max(1, Math.round(parent.clientWidth * dpr)), h: Math.max(1, Math.round(parent.clientHeight * dpr)) });
  const start = size();
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    backgroundColor: '#0a0a16',
    scale: { mode: Phaser.Scale.NONE, width: start.w, height: start.h },
    input: { keyboard: true, touch: true },
    banner: false,
    audio: { noAudio: true },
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
    void loadWorldSprites(game).catch(() => []).then((sprites) => {
      if (destroyed) return;
      game.registry.set(SPRITES_REGISTRY, sprites);
      game.scene.add('world', WorldScene, true, init);
    });
  });
  const observer = new ResizeObserver(fitCanvas);
  observer.observe(parent);
  return {
    scene: () => (game.scene.isActive('world') ? (game.scene.getScene('world') as WorldScene) : null),
    restart: (next) => { game.scene.getScene('world')?.scene.restart(next); },
    addRigs: (more) => { pending.push(...more); if (ready && !destroyed) install(); },
    destroy: () => { destroyed = true; observer.disconnect(); game.destroy(true); },
  };
}
