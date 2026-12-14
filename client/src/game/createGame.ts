// Wird per dynamischem Import geladen, damit Phaser nicht im Start-Bundle landet.
import Phaser from 'phaser';
import { WorldScene, type SceneHandle, type SceneInit } from './WorldScene';

export interface GameHandle {
  scene(): SceneHandle | null;
  restart(init: SceneInit): void;
  destroy(): void;
}

export function createGame(parent: HTMLElement, init: SceneInit, images: Record<string, HTMLImageElement>): GameHandle {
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
  game.events.once(Phaser.Core.Events.READY, () => {
    for (const [key, img] of Object.entries(images)) if (!game.textures.exists(key)) game.textures.addImage(key, img);
    fitCanvas();
    game.scene.add('world', WorldScene, true, init);
  });
  const observer = new ResizeObserver(fitCanvas);
  observer.observe(parent);
  return {
    scene: () => (game.scene.isActive('world') ? (game.scene.getScene('world') as WorldScene) : null),
    restart: (next) => { game.scene.getScene('world')?.scene.restart(next); },
    destroy: () => { observer.disconnect(); game.destroy(true); },
  };
}
