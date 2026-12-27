// Tweens, die ihr Ziel nicht überleben (M3-C Task 26, Befund Task 24): Phaser 4 entfernt einen Tween NICHT, wenn sein
// Ziel zerstört wird – ein endloser Tween (repeat: -1) eines abgeräumten Schildrings, Wappens oder einer Aura liefe
// sonst bis zum Szenenende weiter und schriebe in ein totes Objekt. safeTween hängt an jedes Spielobjekt-Ziel einen
// einmaligen Destroy-Haken, der dessen Tweens beendet. Ohne Phaser-Import (Phaser.GameObjects.Events.DESTROY = 'destroy'),
// damit die Hilfe ohne Leinwand testbar bleibt.

/** Name des Phaser-Ereignisses beim Zerstören eines Spielobjekts (Phaser.GameObjects.Events.DESTROY). */
export const DESTROY_EVENT = 'destroy';

interface Destroyable { once(event: string, fn: () => void): unknown }
export interface TweenHost<T> {
  tweens: { add(cfg: never): T; killTweensOf(target: unknown): unknown };
}

const destroyable = (t: unknown): t is Destroyable => !!t && typeof t === 'object' && typeof (t as Destroyable).once === 'function';

/**
 * Wie scene.tweens.add(cfg), aber die Tweens jedes Spielobjekt-Ziels enden mit dessen Zerstörung (auch wenn ein
 * Container mit seinen Kindern abgeräumt wird: jedes Kind meldet sein eigenes Destroy).
 */
export function safeTween<T, C extends { targets?: unknown }>(scene: TweenHost<T>, cfg: C): T {
  const tween = scene.tweens.add(cfg as never);
  const targets = Array.isArray(cfg.targets) ? cfg.targets : [cfg.targets];
  for (const t of targets) {
    if (!destroyable(t)) continue;
    t.once(DESTROY_EVENT, () => {
      // Beim Szenenende ist der Tween-Manager womöglich schon abgebaut: dann gibt es nichts mehr zu beenden.
      try { scene.tweens.killTweensOf(t); } catch { /* Szene beendet */ }
    });
  }
  return tween;
}
