// Figur eines Kampfteilnehmers in der Arena: die eigene Spielfigur als RigActor mit Kampfzuständen, Gegner als
// Teile-Rig (EnemyRig, Manifest je Gegnerschlüssel). Hält BattleScene schlank: die Szene stellt nur Container und
// Platz bereit und reicht Animationen (rigCue) weiter.
import type Phaser from 'phaser';
import type { SchoolKey } from '@shared/data';
import { RigActor } from '../game/rig/animator';
import { ACTOR_BOX } from './layout';
import { RIG_UNITS, createEnemyRig, rigTop, type EnemyRig, type EnemyRigDef } from './enemyRig';
import { enemyRigDef } from './enemyManifest';
import { playPlayerAnim, type RigAnim } from './playerBattleAnim';
import type { CombatParticipant } from './types';

export interface FigureOptions {
  /** true = die eigene Figur (CombatView.you). */
  you: boolean;
  /** Maßstab des Kampfplatzes (layout.ts slotPosition, bereits in Leinwandpixeln). */
  scale: number;
  playerSchool: SchoolKey;
  reducedMotion: boolean;
  /** Profil Niedrig (Energiesparen erzwingt es, effectiveProfile): weniger Funken, keine Zierteile. */
  quality: 'low' | 'high';
  /** Deckelt die natürliche Höhe (Entwurfspixel bei Maßstab 1) auf den Platz in der Arena (layout.ts fitFigure). */
  fitHeight?: (natural: number) => number;
  /** „Kurze Animationen“: Einmal-Animationen doppelt so schnell. */
  short: boolean;
}

export interface FighterFigure {
  /** Wurzel der Figur am Fußpunkt (in den Körper-Container der Szene einhängen). */
  readonly root: Phaser.GameObjects.Container;
  /** Höhe über dem Fußpunkt in Entwurfspixeln bei Maßstab 1 (statt ACTOR_BOX.h): Namensschild, Zahlen, Zielmarker. */
  readonly height: number;
  play(anim: RigAnim): void;
  status(key: string, on: boolean): void;
  /** Serverstand übernehmen (CombatView): Niederlage ohne Animation, Statusfarben nach den aktiven Zuständen. */
  settle(p: CombatParticipant): void;
  update(dtMs: number): void;
  destroy(): void;
}

/** Die Figur misst im Welt-Rig ca. 67 Einheiten (Rahmen 280 × RIG_SCALE 0,24); in der Arena so hoch wie ACTOR_BOX. */
const PLAYER_RIG_UNITS = 67;

class PlayerFigure implements FighterFigure {
  constructor(private readonly rig: RigActor, readonly height: number) {}
  get root() { return this.rig.container; }
  play(anim: RigAnim): void { playPlayerAnim(this.rig, anim); }
  status(): void { /* Spielerfigur: Zustände zeigen HUD und Statussymbole, keine Tönung des Vektor-Rigs. */ }
  settle(p: CombatParticipant): void { if (p.defeated && this.rig.state !== 'defeat') this.rig.play('defeat'); }
  update(dtMs: number): void { this.rig.update(dtMs, 0); }
  destroy(): void { this.rig.destroy(); }
}

class EnemyFigure implements FighterFigure {
  /** Ein neuer Zustand kam während einer anderen Animation (Treffer …): Zusammenzucken folgt im Leerlauf. */
  private statusPending = false;
  constructor(private readonly rig: EnemyRig, readonly height: number, private readonly speed: number) {}
  get root() { return this.rig.container; }
  play(anim: RigAnim): void { if (anim !== 'victory') this.rig.play(anim, { speed: this.speed }); }
  status(key: string, on: boolean): void {
    this.rig.setStatusTint(key, !on);
    // Neuer Zustand: kurzes Zusammenzucken (Animation „Status“) aus dem Leerlauf – unterbricht nie Angriff, Treffer oder
    // Niederlage, sondern folgt danach. Die Information selbst trägt das Statussymbol.
    if (on) this.statusPending = true;
    this.flushStatus();
  }
  private flushStatus(): void {
    if (!this.statusPending || this.rig.anim !== 'idle') return;
    this.statusPending = false;
    this.rig.play('status', { speed: this.speed });
  }
  settle(p: CombatParticipant): void {
    // Eine laufende Niederlage darf ausspielen; sonst springt die Figur in die Endlage (Wiedereinstieg).
    this.statusPending = false;
    if (p.defeated && this.rig.anim !== 'defeat') this.rig.settle(true);
    else if (!p.defeated && this.rig.anim === 'defeat') this.rig.settle(false);
    this.rig.setStatusTint(null);
    for (const s of p.statuses ?? []) this.rig.setStatusTint(s.key);
  }
  update(dtMs: number): void {
    this.rig.update(dtMs);
    this.flushStatus();
  }
  destroy(): void { this.rig.destroy(); }
}

/**
 * Figur für einen Teilnehmer; null, wenn nichts Zeichenbares vorliegt (fremde Spielerfigur ohne Rig, Gegner ohne
 * jede Textur) – dann zeichnet die Szene ihre schlichte Ersatzform.
 */
export function createFighterFigure(scene: Phaser.Scene, p: CombatParticipant, o: FigureOptions): FighterFigure | null {
  if (p.team === 'player') {
    if (!o.you || !scene.textures.exists('rig:player:ne:body')) return null;
    // Funken aus: der Rig setzt sie in Szenenkoordinaten, die Figur steht hier in verschachtelten Containern.
    const rig = new RigActor(scene, 'player', { school: o.playerSchool, motion: !o.reducedMotion, sparks: false, quality: o.quality });
    rig.setDir('se');
    rig.play('battle_idle');
    const height = o.fitHeight ? o.fitHeight(ACTOR_BOX.h) : ACTOR_BOX.h;
    rig.container.setScale((height * o.scale) / PLAYER_RIG_UNITS);
    return new PlayerFigure(rig, height);
  }
  const def = enemyRigDef(p.enemyKey ?? `unknown_${p.slot}`);
  const rig = createEnemyRig(scene, def, { reducedMotion: o.reducedMotion, quality: o.quality });
  if (rig.container.length === 0) { rig.destroy(); return null; }
  const natural = enemyNaturalHeight(def, o.quality);
  const height = o.fitHeight ? Math.min(natural, o.fitHeight(natural)) : natural;
  // Eingepasst (hoher Gegner auf kleinem Bildschirm): die ganze Figur gleichmäßig verkleinern.
  const k = natural > 0 ? height / natural : 1;
  rig.container.setScale((ACTOR_BOX.h * o.scale * (def.scale ?? 1) * k) / RIG_UNITS);
  const figure = new EnemyFigure(rig, height, o.short ? 2 : 1);
  figure.settle(p);
  return figure;
}

/** Natürliche Höhe eines Gegners über dem Fußpunkt in Entwurfspixeln bei Maßstab 1 (ACTOR_BOX.h = Spielfigur). */
export function enemyNaturalHeight(def: EnemyRigDef, quality: 'low' | 'high' = 'high'): number {
  return (ACTOR_BOX.h * (def.scale ?? 1) * rigTop(def, quality)) / RIG_UNITS;
}
