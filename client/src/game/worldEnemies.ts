// Gegner in der Welt (M3-C Task 25): je enemy_spawn der Karte eine gemalte Figur (dasselbe Rig wie in der Arena,
// Texturen enemy:<key>:<teil>) im Leerlauf auf ihrem Platz, Schatten und Namensschild. Geladen werden nur die Gegner
// der aktuellen Karte (Ruling 16), über dieselbe Pipeline wie die Arena (gemalt laut Manifest, sonst prozeduraler
// Ersatz) – die Arena findet die Teile danach schon vor.
//
// Abklingzeit nach einem Sieg (Server: character_spawn_cooldowns, GET world/state spawnCooldowns): die Figur steht
// blass da, das Schild zeigt „erholt sich · N s“. Die Zahl stammt vom Server; der Client zählt nur herunter. Ob ein
// Kampf beginnen darf, entscheidet weiter allein der Server (409 cooldown).
import type Phaser from 'phaser';
import { ENEMY_NAMES } from './content';
import { toScreen } from './iso';
import type { EnemySpawn, MapData } from './map';
import { FOOT_Y } from './rig/views';
import { RIG_SCALE } from './rig/animator';
import { loadEnemyArt, type TextureSource } from '../battle/assets';
import { enemyRigDef } from '../battle/enemyManifest';
import { RIG_UNITS, createEnemyRig, rigTop, type EnemyRig } from '../battle/enemyRig';
import type { DomLabel } from './domLabels';

/** Höhe der Spielfigur in der Welt (Weltpixel): Maßstab für die Gegner wie ACTOR_BOX.h in der Arena. */
export const WORLD_ACTOR_PX = FOOT_Y * RIG_SCALE;
/** Große Gegner (Bücherwurm) höchstens so viel höher als die Spielfigur, damit sie keine Regalreihe verdecken. */
export const WORLD_ENEMY_MAX = 1.5;
/** Deckkraft einer Figur, die sich nach einem Sieg erholt. */
export const COOLDOWN_ALPHA = 0.42;

/** Verbleibende ganze Sekunden bis availableAtMs (aufgerundet); 0 = verfügbar. */
export function cooldownLeft(availableAtMs: number | undefined, nowMs: number): number {
  if (availableAtMs === undefined || !Number.isFinite(availableAtMs)) return 0;
  return Math.max(0, Math.ceil((availableAtMs - nowMs) / 1000 - 1e-9));
}

/** Schildtext: Name, bei laufender Abklingzeit darunter „erholt sich · N s“. */
export function enemyLabelText(name: string, left: number): string {
  return left > 0 ? `${name}\nerholt sich · ${left} s` : name;
}

/** Maßstab des Rig-Containers in der Welt; die Höhe ist auf WORLD_ENEMY_MAX × Spielfigur gedeckelt. */
export function worldEnemyScale(key: string, quality: 'low' | 'high' = 'high'): number {
  const def = enemyRigDef(key);
  const natural = (WORLD_ACTOR_PX * (def.scale ?? 1)) / RIG_UNITS;
  const top = rigTop(def, quality);
  const cap = top > 0 ? (WORLD_ACTOR_PX * WORLD_ENEMY_MAX) / top : natural;
  return Math.min(natural, cap);
}

export interface WorldEnemyProbe {
  name: string;
  enemyKey: string;
  x: number;
  y: number;
  /** Figur gebaut und sichtbar (ohne Rig: noch nicht geladen). */
  visible: boolean;
  anim: string | null;
  /** Verbleibende Abklingzeit in Sekunden (0 = bereit). */
  cooldown: number;
  alpha: number;
  label: string;
}

export interface WorldEnemiesOptions {
  motion: boolean;
  quality: 'low' | 'high';
  /** Tiefe einer Figur an (x, y) wie bei NPCs (actorDepth mit den Prop-Fußabdrücken). */
  depth: (x: number, y: number) => number;
  label: (text: string) => DomLabel;
  /** Nur für Tests: Laden ersetzen. */
  load?: typeof loadEnemyArt;
}

interface Entry {
  spawn: EnemySpawn;
  name: string;
  shadow: Phaser.GameObjects.Image;
  rig: EnemyRig | null;
  label: DomLabel;
  height: number;
  shownLeft: number;
}

export class WorldEnemies {
  private readonly entries: Entry[] = [];
  private availableAt = new Map<string, number>();
  private destroyed = false;
  private loadedKeys: string[] = [];
  readonly ready: Promise<void>;

  constructor(private readonly scene: Phaser.Scene, map: MapData, private readonly opts: WorldEnemiesOptions) {
    for (const spawn of map.enemySpawns) {
      const s = toScreen(spawn.x, spawn.y);
      const shadow = scene.add.image(s.x, s.y, 'fx:shadow').setScale(0.8).setAlpha(0.7).setDepth(opts.depth(spawn.x, spawn.y) - 0.01);
      const name = ENEMY_NAMES[spawn.enemyKey] ?? 'Gegner';
      const label = opts.label(name).setPosition(s.x, s.y - WORLD_ACTOR_PX - 4);
      this.entries.push({ spawn, name, shadow, rig: null, label, height: WORLD_ACTOR_PX, shownLeft: 0 });
    }
    const keys = [...new Set(map.enemySpawns.map((e) => e.enemyKey))];
    this.ready = keys.length === 0 ? Promise.resolve() : (opts.load ?? loadEnemyArt)(keys, { install: (k, src) => this.install(k, src) })
      .then((res) => { this.loadedKeys = res.missing; this.build(); }, () => this.build());
  }

  /** Texturschlüssel, die prozedural ersetzt wurden (DEV-Testschnittstelle). */
  missing(): string[] {
    return [...this.loadedKeys];
  }

  private install(key: string, src: TextureSource): void {
    if (this.destroyed) return;
    const tex = this.scene.textures;
    if (tex.exists(key)) return;
    if (src instanceof HTMLCanvasElement) tex.addCanvas(key, src);
    else tex.addImage(key, src);
  }

  private build(): void {
    if (this.destroyed || !this.scene.sys.isActive() && !this.scene.sys.isSleeping()) return;
    for (const e of this.entries) {
      const def = enemyRigDef(e.spawn.enemyKey);
      const rig = createEnemyRig(this.scene, def, { reducedMotion: !this.opts.motion, quality: this.opts.quality });
      if (rig.container.length === 0) { rig.destroy(); continue; }
      const k = worldEnemyScale(e.spawn.enemyKey, this.opts.quality);
      const s = toScreen(e.spawn.x, e.spawn.y);
      rig.container.setPosition(s.x, s.y).setScale(k).setDepth(this.opts.depth(e.spawn.x, e.spawn.y));
      rig.play('idle');
      // Nicht alle im Gleichtakt: Startpunkt der Schleife je Platz versetzt.
      if (this.opts.motion) rig.update(((e.spawn.x * 7 + e.spawn.y * 13) % 10) * 137);
      e.rig = rig;
      e.height = rigTop(def, this.opts.quality) * k;
      e.label.setPosition(s.x, s.y - e.height - 4);
      e.shownLeft = -1;
    }
    this.refresh(Date.now());
  }

  /**
   * Abklingzeiten als Zeitpunkte (Date.now()-Millisekunden, aus spawnCooldowns des Servers, state/world.ts cooldownsOf);
   * nicht genannte Gegner sind bereit.
   */
  setCooldowns(until: Record<string, number>, nowMs: number): void {
    this.availableAt = new Map(Object.entries(until).filter(([, t]) => typeof t === 'number' && Number.isFinite(t)));
    this.refresh(nowMs);
  }

  update(dtMs: number, nowMs: number): void {
    if (this.destroyed) return;
    for (const e of this.entries) e.rig?.update(dtMs);
    this.refresh(nowMs);
  }

  private refresh(nowMs: number): void {
    for (const e of this.entries) {
      const left = cooldownLeft(this.availableAt.get(e.spawn.name), nowMs);
      if (left === e.shownLeft) continue;
      e.shownLeft = left;
      e.label.el.textContent = enemyLabelText(e.name, left);
      e.label.el.classList.toggle('world-label-resting', left > 0);
      e.rig?.container.setAlpha(left > 0 ? COOLDOWN_ALPHA : 1);
      e.shadow.setAlpha(left > 0 ? 0.35 : 0.7);
    }
  }

  probe(nowMs: number): WorldEnemyProbe[] {
    return this.entries.map((e) => ({
      name: e.spawn.name, enemyKey: e.spawn.enemyKey, x: e.spawn.x, y: e.spawn.y,
      visible: !!e.rig && e.rig.visible, anim: e.rig?.anim ?? null,
      cooldown: cooldownLeft(this.availableAt.get(e.spawn.name), nowMs), alpha: e.rig?.container.alpha ?? 0,
      label: e.label.el.textContent ?? '',
    }));
  }

  destroy(): void {
    this.destroyed = true;
    for (const e of this.entries) { e.rig?.destroy(); e.shadow.destroy(); }
    this.entries.length = 0;
  }
}
