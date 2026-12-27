// Wird per dynamischem Import geladen, damit Phaser nicht im Start-Bundle landet.
import Phaser from 'phaser';
import { RIGS_REGISTRY, WorldScene, type SceneHandle, type SceneInit } from './WorldScene';
import type { RigLayouts, RigSet } from './sprites';
import { SPRITES_REGISTRY, spriteTextureKey, type SpriteEntry, type WorldSprite } from './spriteManifest';
import { BATTLE_SCENE_KEY, BattleScene, type BattleInit } from '../battle/BattleScene';
import { bus, type BattleEnter } from './bus';

/** Was die Arena außer dem Kampf selbst braucht (Grafikprofil, Einstellungen); liefert der Bildschirm. */
export type BattleOptions = Omit<BattleInit, 'view' | 'arena' | 'resume' | 'focus' | 'worldZoom' | 'onCovered'>;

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
  /** Arena-Szene, solange sie läuft (DEV-Testschnittstelle). */
  battle(): BattleScene | null;
  /**
   * WebGL-Kontext verloren (true) bzw. wiederhergestellt (false) – Task 26. Phaser hält die Zeichenschleife an und baut
   * seine GL-Objekte bei der Wiederherstellung neu auf; der Bildschirm zeigt solange einen ehrlichen Hinweis mit
   * „Neu laden“. Liefert die Abmeldung.
   */
  onContextChange(fn: (lost: boolean) => void): () => void;
  /** Nur DEV/Tests: Kontextverlust auslösen bzw. beenden (WEBGL_lose_context); false = nicht möglich (kein WebGL). */
  loseContext(lose: boolean): boolean;
  destroy(): void;
}

/**
 * rigs: Figuren-Teile je Besitzer (einmal geladen); sprites: vorgeladene Weltgrafiken (Ladeplan im WorldScreen).
 * Texturen entstehen erst nach READY, einmal je Figur bzw. Sprite.
 */
export function createGame(parent: HTMLElement, init: SceneInit, rigs: RigSet[], sprites: WorldSprite[] = [], frameLimit = 0, battleOptions: () => BattleOptions | null = () => null): GameHandle {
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
  const contextListeners = new Set<(lost: boolean) => void>();
  const emitContext = (lost: boolean) => contextListeners.forEach((fn) => { try { fn(lost); } catch { /* Anzeige blockiert nie */ } });
  game.events.on('contextlost', () => emitContext(true));
  game.events.once(Phaser.Core.Events.READY, () => {
    // Nur der WebGL-Renderer kennt die Wiederherstellung (Canvas-Renderer verliert keinen Kontext).
    const r = game.renderer as unknown as { on?: (ev: string, fn: () => void) => void } | null;
    r?.on?.('restorewebgl', () => {
      // Nach der Wiederherstellung die Szenen einmal neu ausmessen (Texturen lädt Phaser selbst wieder hoch).
      fitCanvas();
      emitContext(false);
    });
  });
  let loseExt: { loseContext(): void; restoreContext(): void } | null = null;
  const observer = new ResizeObserver(fitCanvas);
  observer.observe(parent);

  /**
   * Übergang Welt → Arena (bus battleEnter): Arena-Szene über der Welt starten. Die Welt ist bereits angehalten
   * (challenge); sobald die Arena den Bildschirm deckt, schläft sie (kein Zeichnen, keine Aktualisierung).
   */
  const enterBattle = (e: BattleEnter) => {
    const opts = battleOptions();
    if (destroyed || !ready || !opts) { e.onFail?.(); return; }
    const world = game.scene.getScene('world') as WorldScene | null;
    const worldActive = game.scene.isActive('world');
    const data: BattleInit = {
      ...opts, view: e.view, arena: e.arena, resume: e.resume,
      focus: worldActive ? world?.battleFocus() ?? null : null,
      worldZoom: (factor, ms) => { if (game.scene.isActive('world')) world?.battleZoom(factor, ms); },
      onCovered: () => { if (game.scene.isActive('world')) game.scene.sleep('world'); },
    };
    try {
      if (game.scene.getScene(BATTLE_SCENE_KEY)) game.scene.stop(BATTLE_SCENE_KEY);
      if (game.scene.getScene(BATTLE_SCENE_KEY)) game.scene.start(BATTLE_SCENE_KEY, data);
      else game.scene.add(BATTLE_SCENE_KEY, BattleScene, true, data);
      game.scene.bringToTop(BATTLE_SCENE_KEY);
    } catch {
      e.onFail?.();
    }
  };
  /** Zurück in die Welt (bus battleLeave): Arena beenden, Welt wecken, Kamera wie vorher. */
  const leaveBattle = () => {
    if (destroyed || !ready) return;
    if (game.scene.getScene(BATTLE_SCENE_KEY)) game.scene.stop(BATTLE_SCENE_KEY);
    if (game.scene.isSleeping('world')) game.scene.wake('world');
    (game.scene.getScene('world') as WorldScene | null)?.battleRestore();
  };
  const offBus = [bus.on('battleEnter', enterBattle), bus.on('battleLeave', leaveBattle)];
  return {
    scene: () => (game.scene.isActive('world') ? (game.scene.getScene('world') as WorldScene) : null),
    restart: (next) => { game.scene.getScene('world')?.scene.restart(next); },
    addRigs: (more) => { pending.push(...more); if (ready && !destroyed) install(); },
    spriteKeys: () => ((game.registry?.get(SPRITES_REGISTRY) as SpriteEntry[] | undefined) ?? []).map((e) => e.key),
    setPixelRatio: (ratio) => { if (ratio > 0 && ratio !== dpr) { dpr = ratio; fitCanvas(); } },
    setFrameLimit: (fps) => { if (!destroyed && game.loop.fpsLimit !== fps) game.loop.setFPSLimit(fps); },
    battle: () => (game.scene.isActive(BATTLE_SCENE_KEY) ? (game.scene.getScene(BATTLE_SCENE_KEY) as BattleScene) : null),
    onContextChange: (fn) => { contextListeners.add(fn); return () => contextListeners.delete(fn); },
    loseContext: (lose) => {
      const gl = (game.renderer as unknown as { gl?: WebGLRenderingContext } | null)?.gl;
      loseExt ??= (gl?.getExtension('WEBGL_lose_context') as { loseContext(): void; restoreContext(): void } | null) ?? null;
      if (!loseExt) return false;
      if (lose) loseExt.loseContext(); else loseExt.restoreContext();
      return true;
    },
    destroy: () => { destroyed = true; offBus.forEach((off) => off()); observer.disconnect(); game.destroy(true); },
  };
}
