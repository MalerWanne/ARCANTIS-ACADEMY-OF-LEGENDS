import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyBossCue, BOSS_HOLD, BOSS_PHASES, bossPhaseOf, BOSS_SUMMONS, bossBefore, bossCueOf, bossHold, bossParticipant, bossShownOf, introDuration, JUDGEMENT_SPELLS, judgmentIn,
  SHIELD_SIGIL, type BossShown,
} from './bossStaging';
import { planDuration, planPlayback } from './eventPlayer';
import { useCombat } from './combatStore';
import { loadChoreographies } from './vfx/choreography';
import { SCHOOLS } from '@shared/data';
import enemiesJson from '@content/enemies.json';
import type { CombatEvent, CombatParticipant, CombatView } from './types';

const JUDGE = 'enemy.forgotten_guardian.urteil_der_ewigkeit';
const ev = (seq: number, type: CombatEvent['type'], payload: Record<string, unknown> = {}, round = 1): CombatEvent => ({ seq, round, type, payload });
const part = (slot: number, extra: Partial<CombatParticipant> = {}): CombatParticipant => ({
  slot, team: slot === 0 ? 'player' : 'enemy', kind: slot === 0 ? 'player' : 'enemy', name: slot === 0 ? 'Elara' : 'The Forgotten Guardian',
  school: 'astral', level: 5, hp: 100, hpMax: 135, defeated: false, statuses: [], ...(slot === 0 ? {} : { enemyKey: 'forgotten_guardian' }), ...extra,
});
const crystal = (slot: number, extra: Partial<CombatParticipant> = {}) => part(slot, { kind: 'summon', name: 'Arkaner Kristall', enemyKey: 'arcane_crystal', hp: 20, hpMax: 20, ...extra });
const view = (extra: Partial<CombatView> = {}): CombatView => ({
  inCombat: true, combatRef: 'ref-boss', kind: 'boss', status: 'active', round: 4, stateVersion: 3,
  participants: [part(0), part(1)], boss: { phase: 1, shieldSchool: 'chronos', judgmentIn: null },
  you: { slot: 0, hp: 60, hpMax: 60, mana: 10, manaMax: 10, essence: 2, hand: [], deckCount: 5, discardCount: 0, exchangesLeft: 1 },
  ...extra,
});
const B = (extra: Partial<BossShown> = {}): BossShown => ({
  slot: 1, enemyKey: 'forgotten_guardian', phase: 1, phaseName: null, phaseKey: null, shieldSchool: null, judgementRound: null, round: 1, crystals: [], defeated: false, ...extra,
});

describe('bossStaging: Bossstand aus CombatView', () => {
  it('Boss = erster Gegner ohne Beschwörung, nur im Bosskampf', () => {
    expect(bossParticipant(view())?.slot).toBe(1);
    expect(bossParticipant(view({ participants: [part(0), crystal(1), part(2)] }))?.slot).toBe(2);
    expect(bossParticipant(view({ kind: 'pve' }))).toBeNull();
    expect(bossShownOf(view({ kind: 'pve' }))).toBeNull();
  });

  it('übernimmt Phase, Schildschule, Urteil (Runde + judgmentIn) und stehende Kristalle; Phasenname bleibt bei gleicher Phase', () => {
    const v = view({ round: 9, boss: { phase: 3, shieldSchool: null, judgmentIn: 2 }, participants: [part(0), part(1), crystal(2, { defeated: true }), crystal(3)] });
    const b = bossShownOf(v)!;
    expect(b).toMatchObject({ slot: 1, phase: 3, shieldSchool: null, judgementRound: 11, round: 9, crystals: [3], defeated: false, phaseName: 'Zorn des Archivs' });
    expect(judgmentIn(b)).toBe(2);
    expect(bossShownOf(v, { ...b, phaseName: 'Zorn des Archivs' })!.phaseName).toBe('Zorn des Archivs');
    // Anderer Phasenname im alten Stand (andere Phase): gilt nicht, der Name kommt nach Phasennummer aus dem Inhalt.
    expect(bossShownOf(v, { ...b, phase: 2, phaseName: 'Erwacht' })!.phaseName).toBe('Zorn des Archivs');
  });

  it('Phasenname nach Nummer aus content/enemies.json: Phase 1 „Versiegelt“ ab Kampfbeginn, nach Neuladen erhalten (Task 26)', () => {
    const g = (enemiesJson as { enemies: { key: string; boss?: { phases: { phase: number; key: string; name: string }[] } }[] }).enemies.find((e) => e.key === 'forgotten_guardian')!;
    for (const ph of g.boss!.phases) expect(bossPhaseOf('forgotten_guardian', ph.phase)).toEqual({ key: ph.key, name: ph.name });
    expect(Object.keys(BOSS_PHASES)).toEqual(['forgotten_guardian']);
    expect(bossPhaseOf('forgotten_guardian', 9)).toBeNull();
    expect(bossPhaseOf('training_dummy', 1)).toBeNull();
    // Kampfbeginn: Phase 1 trägt ihren Namen, obwohl es kein phase_change gab.
    expect(bossShownOf(view({ round: 1 }))).toMatchObject({ phase: 1, phaseName: 'Versiegelt', phaseKey: 'sealed' });
    // Neuladen in Phase 2 (kein Ereignis mehr in der Antwort): Name trotzdem da.
    expect(bossShownOf(view({ boss: { phase: 2, shieldSchool: null, judgmentIn: null } }))).toMatchObject({ phase: 2, phaseName: 'Erwacht' });
    // Vor einem noch abzuspielenden Phasenwechsel zeigt der Stand die alte Phase mit ihrem Namen.
    const later = view({ boss: { phase: 2, shieldSchool: null, judgmentIn: null } });
    expect(bossBefore(later, [ev(5, 'phase_change', { slot: 1, from: 1, to: 2 })])).toMatchObject({ phase: 1, phaseName: 'Versiegelt' });
    // Ein phase_change ohne Namen in der Payload fällt ebenfalls auf den Inhalt zurück.
    expect(applyBossCue(B(), { kind: 'phase', from: 1, to: 3, name: null, key: null })).toMatchObject({ phase: 3, phaseName: 'Zorn des Archivs', phaseKey: 'wrath' });
  });

  it('vor den Ereignissen der Startantwort steht noch nichts, was erst angekündigt wird', () => {
    const v = view({ round: 1 });
    const events = [ev(1, 'round_start', { round: 1 }), ev(2, 'announce', { actor: 1, mechanic: 'rune_shield', school: 'chronos', round: 1 })];
    expect(bossShownOf(v)!.shieldSchool).toBe('chronos');
    expect(bossBefore(v, events)!.shieldSchool).toBeNull();
    expect(bossBefore(v, [])!.shieldSchool).toBe('chronos');
    const later = view({ boss: { phase: 2, shieldSchool: null, judgmentIn: null }, participants: [part(0), part(1), crystal(2), crystal(3)] });
    const b = bossBefore(later, [ev(5, 'phase_change', { slot: 1, from: 1, to: 2 }), ev(6, 'summon', { actor: 1, slot: 2 }), ev(7, 'summon', { actor: 1, slot: 3 })])!;
    expect(b).toMatchObject({ phase: 1, crystals: [] });
  });

  it('Inhalte: Urteil und Beschwörung stimmen mit content/enemies.json überein; jedes Schulsiegel ist gesetzt', () => {
    const enemies = (enemiesJson as { enemies: { key: string; abilities?: { key: string }[]; boss?: { summon?: { enemy: string }; judgement?: { ability: string } } }[] }).enemies;
    const g = enemies.find((e) => e.key === 'forgotten_guardian')!;
    expect(g.boss?.judgement?.ability).toBe(JUDGEMENT_SPELLS.forgotten_guardian);
    expect(BOSS_SUMMONS.forgotten_guardian).toEqual([g.boss?.summon?.enemy]);
    for (const s of SCHOOLS) expect(SHIELD_SIGIL[s.key], s.key).toBeTruthy();
  });
});

describe('bossStaging: Ereignis → Boss-Hinweis', () => {
  it('Runenschild: announce mechanic rune_shield mit Schule; absorb rune_shield am Boss', () => {
    expect(bossCueOf(ev(1, 'announce', { actor: 1, mechanic: 'rune_shield', school: 'frost', round: 2 }), B())).toEqual({ kind: 'shield', school: 'frost' });
    expect(bossCueOf(ev(1, 'announce', { actor: 2, mechanic: 'rune_shield', school: 'frost' }), B())).toBeNull();
    expect(bossCueOf(ev(2, 'absorb', { target: 1, key: 'rune_shield', amount: 9, school: 'frost' }), B())).toEqual({ kind: 'absorb', school: 'frost', amount: 9 });
    expect(bossCueOf(ev(2, 'absorb', { target: 1, key: 'shield', amount: 9 }), B())).toBeNull();
  });

  it('Phasenwechsel mit Name und Schlüssel aus der Payload; Beschwörung; Kristall fällt (auch gebunden); Strahl-Puls bei Kristallheilung', () => {
    expect(bossCueOf(ev(3, 'phase_change', { slot: 1, from: 1, to: 2, key: 'awakened', name: 'Erwacht' }), B())).toEqual({ kind: 'phase', from: 1, to: 2, name: 'Erwacht', key: 'awakened' });
    expect(bossCueOf(ev(3, 'phase_change', { slot: 5, from: 1, to: 2 }), B())).toBeNull();
    expect(bossCueOf(ev(4, 'summon', { actor: 1, slot: 2, enemyKey: 'arcane_crystal', name: 'Arkaner Kristall', hp: 20, hpMax: 20, team: 'enemy' }), B()))
      .toEqual({ kind: 'summon', slot: 2, enemyKey: 'arcane_crystal', name: 'Arkaner Kristall' });
    const b = B({ crystals: [2, 3] });
    expect(bossCueOf(ev(5, 'defeat', { slot: 2, by: 0 }), b)).toEqual({ kind: 'crystal_down', slot: 2, bound: false });
    expect(bossCueOf(ev(5, 'defeat', { slot: 3, by: null, reason: 'bound' }), b)).toEqual({ kind: 'crystal_down', slot: 3, bound: true });
    expect(bossCueOf(ev(5, 'defeat', { slot: 0 }), b)).toBeNull();
    expect(bossCueOf(ev(6, 'heal', { source: 2, target: 1, amount: 2, hp: 80, reason: 'crystal' }), b)).toEqual({ kind: 'beam_pulse', from: 2 });
    expect(bossCueOf(ev(6, 'heal', { source: 1, target: 1, amount: 2, hp: 80 }), b)).toBeNull();
  });

  it('Urteil: Ankündigung mit Rundenzähler, Rundenbeginn, Schlag, Abbruch (Betäubung), Niederlage des Bosses', () => {
    expect(bossCueOf(ev(7, 'announce', { actor: 1, spell: JUDGE, round: 9, inRounds: 1 }), B())).toEqual({ kind: 'judgement_announce', inRounds: 1, due: 9 });
    expect(bossCueOf(ev(7, 'announce', { actor: 1, spell: 'enemy.x.y', round: 9, inRounds: 1 }), B())).toBeNull();
    expect(bossCueOf(ev(8, 'round_start', { round: 9 }, 9), B())).toEqual({ kind: 'round', round: 9 });
    expect(bossCueOf(ev(9, 'cast', { actor: 1, spell: JUDGE, target: 0 }), B())).toEqual({ kind: 'judgement_strike', target: 0 });
    expect(bossCueOf(ev(9, 'cast', { actor: 1, spell: 'enemy.forgotten_guardian.archivschlag', target: 0 }), B())).toBeNull();
    expect(bossCueOf(ev(10, 'announce_cancel', { source: 1, spell: JUDGE, reason: 'stunned' }), B())).toEqual({ kind: 'judgement_cancel', reason: 'stunned' });
    expect(bossCueOf(ev(10, 'announce_cancel', { source: 1, spell: 'enemy.x', reason: 'phase_change' }), B())).toBeNull();
    expect(bossCueOf(ev(11, 'defeat', { slot: 1, by: 0 }), B())).toEqual({ kind: 'boss_defeat' });
    expect(bossCueOf(ev(11, 'damage', { target: 1, amount: 3 }), B())).toBeNull();
    expect(bossCueOf(ev(11, 'defeat', { slot: 1 }), null)).toBeNull();
  });

  it('Bossstand folgt den Hinweisen; Zähler aus angekündigter Runde und Rundenbeginn', () => {
    let b = B({ round: 7 });
    b = applyBossCue(b, { kind: 'shield', school: 'umbra' });
    expect(b.shieldSchool).toBe('umbra');
    b = applyBossCue(b, { kind: 'phase', from: 1, to: 2, name: 'Erwacht', key: 'awakened' });
    expect(b).toMatchObject({ phase: 2, phaseName: 'Erwacht', shieldSchool: null });
    b = applyBossCue(applyBossCue(b, { kind: 'summon', slot: 3, enemyKey: null, name: null }), { kind: 'summon', slot: 2, enemyKey: null, name: null });
    expect(b.crystals).toEqual([2, 3]);
    b = applyBossCue(b, { kind: 'crystal_down', slot: 2, bound: false });
    expect(b.crystals).toEqual([3]);
    b = applyBossCue(b, { kind: 'judgement_announce', inRounds: 1, due: 8 });
    expect(judgmentIn(b)).toBe(1);
    b = applyBossCue(b, { kind: 'round', round: 8 });
    expect(judgmentIn(b)).toBe(0);
    expect(judgmentIn(applyBossCue(b, { kind: 'judgement_strike', target: 0 }))).toBeNull();
    expect(judgmentIn(applyBossCue(b, { kind: 'judgement_cancel', reason: 'stunned' }))).toBeNull();
    expect(applyBossCue(b, { kind: 'boss_defeat' })).toMatchObject({ defeated: true, judgementRound: null, shieldSchool: null });
  });

  it('Haltezeiten der Zwischenspiele und Dauer des Erwachens (kurz, reduzierte Bewegung)', () => {
    expect(bossHold({ kind: 'phase', from: 1, to: 2, name: null, key: null }, false)).toBe(BOSS_HOLD.phase.full);
    expect(bossHold({ kind: 'boss_defeat' }, true)).toBe(BOSS_HOLD.boss_defeat.short);
    expect(bossHold({ kind: 'absorb', school: null, amount: null }, false)).toBe(0);
    expect(bossHold(null, false)).toBe(0);
    expect(introDuration({ short: false, reducedMotion: false })).toBeGreaterThan(introDuration({ short: true, reducedMotion: false }));
    expect(introDuration({ short: false, reducedMotion: true })).toBeLessThan(1000);
  });
});

describe('Wiedergabe: Bossereignisse tragen ihren Hinweis, Zwischenspiele verlängern', () => {
  const choreos = loadChoreographies();
  const events = [
    ev(1, 'cast', { actor: 0, spell: 'chronos.zeitimpuls', target: 1, school: 'chronos' }),
    ev(2, 'hit', { target: 1 }),
    ev(3, 'damage', { target: 1, amount: 12, hp: 90 }),
    ev(4, 'phase_change', { slot: 1, from: 1, to: 2, key: 'awakened', name: 'Erwacht' }),
    ev(5, 'summon', { actor: 1, slot: 2, enemyKey: 'arcane_crystal', name: 'Arkaner Kristall', hp: 20, hpMax: 20, team: 'enemy' }),
    ev(6, 'summon', { actor: 1, slot: 3, enemyKey: 'arcane_crystal', name: 'Arkaner Kristall', hp: 20, hpMax: 20, team: 'enemy' }),
    ev(7, 'defeat', { slot: 2, by: 0 }),
  ];
  const ctx = { speed: 1 as const, profile: 'high' as const, reducedMotion: false, choreos, youSlot: 0 };

  it('ohne Bossbühne wie bisher; mit Bossbühne Hinweise am ersten Element, Phasenbanner gezeichnet von der Bühne, längere Wiedergabe', () => {
    const plain = planPlayback(events, ctx);
    const staged = planPlayback(events, { ...ctx, boss: B({ shieldSchool: 'chronos' }) });
    expect(plain.some((i) => i.params.boss !== undefined)).toBe(false);
    const cues = staged.filter((i) => i.info && i.params.boss).map((i) => (i.params.boss as { kind: string }).kind);
    expect(cues).toEqual(['phase', 'summon', 'summon', 'crystal_down']);
    const phase = staged.find((i) => i.seq === 4)!;
    expect(phase.params.staged).toBe(true);
    expect(phase.params.text).toBe('Erwacht');
    expect(planDuration(staged) - planDuration(plain)).toBe(BOSS_HOLD.phase.full + 2 * BOSS_HOLD.summon.full);
    // Der Kristall fällt erst nach dem Zwischenspiel und den Beschwörungen.
    expect(staged.find((i) => i.seq === 7)!.at).toBeGreaterThan(phase.at + BOSS_HOLD.phase.full);
  });

  it('Texte: Runenschild mit Schule, Urteil mit Rundenzähler, gebundener Kristall „Zerfällt“', () => {
    const plan = planPlayback([
      ev(1, 'round_start', { round: 8 }, 8),
      ev(2, 'announce', { actor: 1, mechanic: 'rune_shield', school: 'astral', round: 8 }, 8),
      ev(3, 'announce', { actor: 1, spell: JUDGE, round: 9, inRounds: 1 }, 8),
      ev(4, 'defeat', { slot: 3, by: null, reason: 'bound' }, 8),
    ], { ...ctx, spellNames: { [JUDGE]: 'Urteil der Ewigkeit' }, boss: B({ crystals: [3] }) });
    const text = (seq: number) => plan.find((i) => i.info && i.seq === seq)!.params.text;
    expect(text(2)).toBe('Runenschild: Astral');
    expect(text(3)).toBe('Ankündigung: Urteil der Ewigkeit – in 1 Runde');
    expect(text(4)).toBe('Zerfällt');
  });

  it('das Urteil hat eine eigene Choreografie (kein Rückfall), Schlag nur sichtbar, wenn er trifft', () => {
    const c = choreos.get(JUDGE)!;
    expect(c).toBeDefined();
    expect(c.full.some((s) => s.kind === 'sky_beam')).toBe(true);
    expect(c.full.filter((s) => s.kind === 'hit_react').every((s) => (s.params.when as { event: string }).event === 'damage')).toBe(true);
  });
});

describe('Store: Bossereignisse in `shown` und im Bossstand', () => {
  beforeEach(() => useCombat.getState().reset());

  it('Beschwörung erscheint mit Name/LP aus der Payload, Kristall fällt, Boss fällt; Phase, Schild und Urteil folgen', () => {
    const start = view({ round: 3, boss: { phase: 1, shieldSchool: 'frost', judgmentIn: null }, events: [] });
    const store = useCombat.getState();
    store.applyResponse(start);
    expect(useCombat.getState().boss).toMatchObject({ slot: 1, phase: 1, shieldSchool: 'frost' });
    const events = [
      ev(10, 'phase_change', { slot: 1, from: 1, to: 2, key: 'awakened', name: 'Erwacht' }),
      ev(11, 'summon', { actor: 1, slot: 2, enemyKey: 'arcane_crystal', name: 'Arkaner Kristall', hp: 20, hpMax: 20, team: 'enemy' }),
      ev(12, 'heal', { source: 2, target: 1, amount: 2, hp: 77, reason: 'crystal' }),
      ev(13, 'defeat', { slot: 2, by: 0 }),
      ev(14, 'round_start', { round: 4 }, 4),
      ev(15, 'announce', { actor: 1, spell: JUDGE, round: 5, inRounds: 1 }, 4),
      ev(16, 'defeat', { slot: 1, by: 0 }, 4),
    ];
    store.applyResponse(view({ round: 4, boss: { phase: 2, shieldSchool: null, judgmentIn: null }, events, participants: [part(0), part(1, { hp: 0, defeated: true }), crystal(2, { defeated: true, hp: 0 })] }));
    const seen = (seq: number) => { useCombat.getState().markPlayed(seq); return useCombat.getState(); };
    expect(seen(10).boss).toMatchObject({ phase: 2, phaseName: 'Erwacht', shieldSchool: null });
    const afterSummon = seen(11);
    expect(afterSummon.boss!.crystals).toEqual([2]);
    expect(afterSummon.shown!.participants!.find((p) => p.slot === 2)).toMatchObject({ name: 'Arkaner Kristall', hp: 20, hpMax: 20, kind: 'summon', enemyKey: 'arcane_crystal', defeated: false });
    // Kristallheilung: LP aus der Payload, Bossstand unverändert.
    expect(seen(12).shown!.participants!.find((p) => p.slot === 1)!.hp).toBe(77);
    const down = seen(13);
    expect(down.boss!.crystals).toEqual([]);
    expect(down.shown!.participants!.find((p) => p.slot === 2)!.defeated).toBe(true);
    seen(14);
    expect(judgmentIn(seen(15).boss)).toBe(1);
    expect(seen(16).shown!.participants!.find((p) => p.slot === 1)!.defeated).toBe(true);
    // Nach der Wiedergabe gilt CombatView; der Phasenname aus dem Ereignis bleibt.
    useCombat.getState().playbackDone(events.length);
    expect(useCombat.getState().boss).toMatchObject({ phase: 2, phaseName: 'Erwacht', defeated: true });
  });
});
