import { describe, expect, it } from 'vitest';
import { WALK_SPEED } from '../movement';
import {
  ANIM_STATES, MAGIC_IDLE_MS, STEP_TILES, WALK_PHASES, advanceWalk, nextAnimState, walkFrame, walkPose,
  type AnimState,
} from './animator';

const ev = (o: Partial<{ moving: boolean; idleMs: number; interacting: boolean; oneShotDone: boolean }> = {}) => ({
  moving: false, idleMs: 0, interacting: false, oneShotDone: false, ...o,
});

describe('nextAnimState', () => {
  it('idle wird ab 6000 ms Stillstand zum magischen Leerlauf, vorher nicht', () => {
    expect(MAGIC_IDLE_MS).toBe(6000);
    expect(nextAnimState('idle', ev({ idleMs: 5999 }))).toBe('idle');
    expect(nextAnimState('idle', ev({ idleMs: 6000 }))).toBe('magicIdle');
    expect(nextAnimState('magicIdle', ev({ idleMs: 9000 }))).toBe('magicIdle');
  });

  it('jede Bewegung führt aus idle, magicIdle, walk und interact zu walk', () => {
    for (const s of ['idle', 'magicIdle', 'walk', 'interact'] as AnimState[]) {
      expect(nextAnimState(s, ev({ moving: true, idleMs: 7000 }))).toBe('walk');
      expect(nextAnimState(s, ev({ moving: true, interacting: true }))).toBe('walk');
    }
  });

  it('nach dem Laufen folgt idle', () => {
    expect(nextAnimState('walk', ev({ idleMs: 0 }))).toBe('idle');
  });

  it('appear, teleport und interact laufen bis oneShotDone, danach idle', () => {
    for (const s of ['appear', 'teleport', 'interact'] as AnimState[]) {
      expect(nextAnimState(s, ev())).toBe(s);
      expect(nextAnimState(s, ev({ idleMs: 8000 }))).toBe(s);
      expect(nextAnimState(s, ev({ oneShotDone: true }))).toBe('idle');
    }
  });

  it('Bewegung bricht interact ab, aber nicht appear oder teleport', () => {
    expect(nextAnimState('interact', ev({ moving: true }))).toBe('walk');
    expect(nextAnimState('appear', ev({ moving: true }))).toBe('appear');
    expect(nextAnimState('teleport', ev({ moving: true }))).toBe('teleport');
    expect(nextAnimState('appear', ev({ moving: true, oneShotDone: true }))).toBe('walk');
  });

  it('interacting startet interact aus dem Stand, nicht während appear/teleport', () => {
    expect(nextAnimState('idle', ev({ interacting: true }))).toBe('interact');
    expect(nextAnimState('magicIdle', ev({ interacting: true, idleMs: 7000 }))).toBe('interact');
    expect(nextAnimState('appear', ev({ interacting: true }))).toBe('appear');
    expect(nextAnimState('teleport', ev({ interacting: true }))).toBe('teleport');
  });

  it('liefert für jeden Zustand und jede Eingabe einen gültigen Zustand', () => {
    for (const s of ANIM_STATES) {
      for (const moving of [false, true]) for (const interacting of [false, true]) for (const oneShotDone of [false, true]) {
        expect(ANIM_STATES).toContain(nextAnimState(s, { moving, interacting, oneShotDone, idleMs: 7000 }));
      }
    }
  });
});

describe('Laufzyklus', () => {
  it('8 Phasen pro Schritt, an die tatsächlich gelaufene Strecke gekoppelt', () => {
    expect(WALK_PHASES).toBe(8);
    expect(walkFrame(advanceWalk(0, STEP_TILES))).toBe(8);
    expect(walkFrame(advanceWalk(0, STEP_TILES / 2))).toBe(4);
    // Eine Sekunde mit WALK_SPEED: Schritte = Strecke / Schrittlänge, unabhängig von der Bildrate.
    let a = 0, b = 0;
    for (let i = 0; i < 60; i++) a = advanceWalk(a, WALK_SPEED / 60);
    for (let i = 0; i < 20; i++) b = advanceWalk(b, WALK_SPEED / 20);
    expect(a).toBeCloseTo(WALK_SPEED / STEP_TILES, 6);
    expect(b).toBeCloseTo(a, 6);
    // Halbe Geschwindigkeit (Joystick halb ausgelenkt) → halb so viele Phasen.
    expect(advanceWalk(0, WALK_SPEED / 2)).toBeCloseTo(a / 2, 6);
  });

  it('ein Zyklus sind zwei Schritte (16 Bilder), danach wiederholt er sich', () => {
    for (let f = 0; f < 2 * WALK_PHASES; f++) expect(walkFrame(f / WALK_PHASES)).toBe(f);
    expect(walkFrame(2)).toBe(0);
    expect(walkFrame(2.5)).toBe(4);
  });

  it('Beine und Arme schwingen gegenphasig', () => {
    let maxLeg = 0;
    for (let f = 0; f < 2 * WALK_PHASES; f++) {
      const p = walkPose(f);
      expect(p.legR).toBeCloseTo(-p.legL, 9);
      expect(p.armR).toBeCloseTo(-p.armL, 9);
      // Arm einer Seite gegen das Bein derselben Seite.
      if (Math.abs(p.legL) > 1e-9) expect(Math.sign(p.armL)).toBe(-Math.sign(p.legL));
      expect(p.bob).toBeGreaterThanOrEqual(0);
      maxLeg = Math.max(maxLeg, Math.abs(p.legL));
    }
    expect(maxLeg).toBeGreaterThan(0.2);
    // Nach einem Schritt hat das andere Bein vorn.
    expect(walkPose(2).legL).toBeCloseTo(-walkPose(2 + WALK_PHASES).legL, 9);
    // Schwung bleibt klein genug, dass keine Lücken am Rumpf aufgehen.
    expect(maxLeg).toBeLessThan(0.5);
  });

  it('walkPose schreibt in einen wiederverwendeten Puffer (keine Zuweisung pro Bild)', () => {
    const out = { legL: 0, legR: 0, armL: 0, armR: 0, bob: 0 };
    for (let f = 0; f < 2 * WALK_PHASES; f++) {
      expect(walkPose(f, out)).toBe(out);
      expect(out).toEqual(walkPose(f));
    }
  });
});
