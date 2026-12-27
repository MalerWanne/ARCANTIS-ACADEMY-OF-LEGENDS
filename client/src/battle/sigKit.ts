// Gemeinsame Grundlage der Signatur-Zeichenmittel (signatureFx.ts für Teil D Task 21 und die Schulmodule
// signatureCelestial.ts, signatureAstral.ts, signatureChronos.ts aus Task 22): was ArenaFx bereitstellt (SigKit), fester
// Zufall, gezackte Linien und das kurzlebige Ein-/Ausblenden. Keine Schrittart lebt hier – nur Werkzeug.
import Phaser from 'phaser';
import { safeTween } from './tweenSafety';
import type { FxStyle, Point } from './stepRunner';
import type { FxFighter } from './arenaFx';

export type Layer = Phaser.GameObjects.Container;

/** Was ArenaFx der Signatur-Effektschicht bereitstellt. */
export interface SigKit {
  scene: Phaser.Scene;
  overlay: Layer;
  stage: () => Layer;
  unit: () => number;
  /** Maßstab kleiner Effekte (auf kleinen Querformaten größer). */
  fxUnit: () => number;
  hudBottom: () => number;
  fighter: (slot: number) => FxFighter | null;
  color: (style: FxStyle, fallback: string) => number;
  track: <T extends Phaser.GameObjects.GameObject>(o: T, layer: Layer) => T;
  /** Auf die Bühne, direkt unter die Figuren (über Hintergrund und Boden): Licht der Arena, Bodeneffekte. */
  ground: <T extends Phaser.GameObjects.GameObject>(o: T) => T;
  later: (ms: number, fn: () => void) => void;
  motion: boolean;
  low: boolean;
  /** Startet einen Kamerafokus (Zähler gegen überlappende Fokusse) und löst die Grenzen danach. */
  cameraBounds: (releaseAfter: number) => void;
}

/** Phaser erwartet Vector2[], liest aber nur x/y. */
export const V = (pts: readonly Point[]): Phaser.Math.Vector2[] => pts as unknown as Phaser.Math.Vector2[];

/** Fester Zufall (gleiches Bild bei gleicher Eingabe: Aufnahmen und Tests bleiben vergleichbar). */
export function rng(seed: number): () => number {
  let s = (Math.floor(seed) ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x6d2b79f5) >>> 0;
    return (s >>> 8) / 16777216;
  };
}

/** Gezackte Linie von a nach b (Mittelpunktverschiebung), für Blitze und Risse. */
export function jagged(a: Point, b: Point, depth: number, spread: number, r: () => number): Point[] {
  let pts = [a, b];
  let amp = spread;
  for (let d = 0; d < depth; d++) {
    const next: Point[] = [pts[0]!];
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1]!, q = pts[i]!;
      const dx = q.x - p.x, dy = q.y - p.y;
      const len = Math.hypot(dx, dy) || 1;
      const off = (r() - 0.5) * 2 * amp;
      next.push({ x: (p.x + q.x) / 2 + (-dy / len) * off, y: (p.y + q.y) / 2 + (dx / len) * off }, q);
    }
    pts = next;
    amp *= 0.55;
  }
  return pts;
}

/** Basis der Zeichenmittel: Tween anlegen, am Ende ausblenden und abräumen. */
export class SigPart {
  constructor(protected readonly k: SigKit) {}

  protected tw(cfg: Phaser.Types.Tweens.TweenBuilderConfig): void {
    // Endet mit dem Ziel (tweenSafety.ts): Signaturen räumen Teile ab, während ihre endlosen Tweens noch laufen.
    safeTween(this.k.scene, cfg);
  }

  /** Blendet ein Objekt am Ende aus und räumt es ab. */
  protected fadeOut(o: Phaser.GameObjects.GameObject & { alpha: number }, dur: number, share = 0.25): void {
    const t = Math.max(60, dur * share);
    this.tw({ targets: o, alpha: 0, delay: Math.max(0, dur - t), duration: t, onComplete: () => o.destroy() });
  }
}
