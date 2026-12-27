import { describe, expect, it } from 'vitest';
import { revealTimes, rewardFromCombat, rewardFromGrant, summaryRows, unlockedList, xpBarPlan, xpPct } from './result';
import type { CardDef } from './types';

const p = (level: number, xp: number, xpLevelStart: number, xpNext: number) => ({ level, xp, xpLevelStart, xpNext });

describe('Siegbildschirm: Helfer (Task 25)', () => {
  it('EP-Leiste in Prozent der Stufe', () => {
    expect(xpPct(p(1, 50, 0, 100))).toBe(50);
    expect(xpPct(p(2, 100, 100, 250))).toBe(0);
    expect(xpPct(p(20, 9999, 9999, 9999))).toBe(100);
  });

  it('Plan ohne und mit Stufenaufstieg', () => {
    expect(xpBarPlan(undefined)).toBeNull();
    expect(xpBarPlan({ before: p(1, 0, 0, 100), after: p(1, 2, 0, 100) })).toEqual({ fromPct: 0, toPct: 2, levelUp: false, levelFrom: 1, levelTo: 1, inLevel: 2, needed: 100, beforeIn: 0, beforeNeeded: 100 });
    const up = xpBarPlan({ before: p(1, 90, 0, 100), after: p(2, 115, 100, 250) })!;
    expect(up.levelUp).toBe(true);
    expect(up.fromPct).toBe(90);
    expect(up.toPct).toBe(10);
    expect([up.levelFrom, up.levelTo, up.inLevel, up.needed]).toEqual([1, 2, 15, 150]);
  });

  it('freigeschaltete Zauber in Serverreihenfolge, ohne Definition nur der Schlüssel', () => {
    const card = { key: 'frost.a', name: 'Frostnadel' } as CardDef;
    expect(unlockedList(['frost.a', 'frost.b'], { 'frost.a': card })).toEqual([{ key: 'frost.a', card }, { key: 'frost.b', card: null }]);
  });

  it('Statistik: alle sechs Werte aus summary, ohne summary nichts', () => {
    expect(summaryRows(undefined)).toEqual([]);
    const rows = summaryRows({ rounds: 6, damageDealt: 110, damageTaken: 29, healing: 12, crits: 1, reactions: 1 });
    expect(rows.map((r) => r.value)).toEqual([6, 110, 29, 12, 1, 1]);
    expect(rows.map((r) => r.label)).toContain('Kritische Treffer');
  });

  it('reduzierte Bewegung zeigt alles sofort, kurze Animationen kürzen', () => {
    expect(Object.values(revealTimes({ reducedMotion: true, short: false, levelUp: true })).every((t) => t === 0)).toBe(true);
    const full = revealTimes({ reducedMotion: false, short: false, levelUp: false });
    const short = revealTimes({ reducedMotion: false, short: true, levelUp: false });
    const up = revealTimes({ reducedMotion: false, short: false, levelUp: true });
    expect(short.actions).toBeLessThan(full.actions);
    expect(up.gold).toBeGreaterThan(full.gold);
    expect(full.banner).toBe(0);
  });

  it('Belohnung aus Kampf und aus ausstehender Auszahlung', () => {
    expect(rewardFromCombat(undefined)).toBeNull();
    expect(rewardFromCombat({ alreadyDone: true } as never)).toBeNull();
    expect(rewardFromCombat({ xp: 2, gold: 1, levelUp: null, unlocks: [], milestones: [] })).toMatchObject({ xp: 2, gold: 1, levelUp: null, leveled: false });
    expect(rewardFromCombat({ xp: 20, gold: 1, levelUp: 2, unlocks: ['x'], milestones: [] })).toMatchObject({ levelUp: 2, leveled: true, unlocks: ['x'] });
    expect(rewardFromGrant(null)).toBeNull();
    const g = rewardFromGrant({ combatRefs: ['a'], xp: 9, gold: 3, unlocked: [], levelUp: true, milestones: [], progress: { before: p(1, 95, 0, 100), after: p(2, 104, 100, 250) } });
    expect(g).toMatchObject({ xp: 9, gold: 3, levelUp: 2, leveled: true });
  });
});
