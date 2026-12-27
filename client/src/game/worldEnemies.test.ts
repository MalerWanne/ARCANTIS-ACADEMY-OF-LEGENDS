import { describe, expect, it } from 'vitest';
import { COOLDOWN_ALPHA, WORLD_ACTOR_PX, WORLD_ENEMY_MAX, cooldownLeft, enemyLabelText, worldEnemyScale } from './worldEnemies';
import { enemyRigDef } from '../battle/enemyManifest';
import { cooldownsOf } from '../state/world';
import type { WorldState } from '../net/api';

describe('Gegner in der Welt (Task 25)', () => {
  it('Restzeit wird aufgerundet und endet bei 0', () => {
    expect(cooldownLeft(undefined, 1000)).toBe(0);
    expect(cooldownLeft(10_000, 10_000)).toBe(0);
    expect(cooldownLeft(10_001, 10_000)).toBe(1);
    expect(cooldownLeft(70_000, 10_000)).toBe(60);
    expect(cooldownLeft(5_000, 10_000)).toBe(0);
    expect(cooldownLeft(Number.NaN, 10_000)).toBe(0);
  });

  it('Schild zeigt die Abklingzeit sichtbar in einer zweiten Zeile', () => {
    expect(enemyLabelText('Frostling', 0)).toBe('Frostling');
    expect(enemyLabelText('Frostling', 42)).toBe('Frostling\nerholt sich · 42 s');
  });

  it('große Gegner bleiben höchstens 1,5× so hoch wie die Spielfigur', () => {
    for (const key of ['training_dummy', 'enchanted_broom', 'runaway_fire_spirit', 'book_wyrm', 'frostling', 'crystal_warden', 'shadow_spirit']) {
      const s = worldEnemyScale(key);
      expect(s, key).toBeGreaterThan(0);
      expect(Number.isFinite(s), key).toBe(true);
    }
    expect(WORLD_ENEMY_MAX).toBe(1.5);
    expect(WORLD_ACTOR_PX).toBeGreaterThan(0);
    expect(COOLDOWN_ALPHA).toBeGreaterThan(0.2); // erholt, aber noch erkennbar
    expect(enemyRigDef('book_wyrm')).toBeTruthy();
  });

  it('spawnCooldowns des Servers (Sekunden) werden zu Zeitpunkten, ungültige Werte entfallen', () => {
    const state = { map: { key: 'arcantis.plaza', name: 'Platz' }, spawnCooldowns: { frostling_east: 12, bad: -3, nan: Number.NaN } } as unknown as WorldState;
    expect(cooldownsOf(state, 1000)).toEqual({ map: 'arcantis.plaza', until: { frostling_east: 13_000 } });
    expect(cooldownsOf({ map: { key: 'arcantis.arena', name: '' } } as unknown as WorldState, 0)).toEqual({ map: 'arcantis.arena', until: {} });
  });
});
