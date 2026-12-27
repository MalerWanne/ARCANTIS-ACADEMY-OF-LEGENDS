// Inszenierung des Bosskampfs (M3-C Task 24) als reine Abbildung: Serverereignis → Boss-Hinweis (BossCue) und
// angezeigter Bossstand (BossShown). Keine Phaser-Aufrufe, keine Regeln: jede Schule, jede Phase, jeder Kristall und
// jeder Rundenzähler stammt aus einer Payload oder aus CombatView.boss. bossFx.ts zeichnet nur, was hier steht.
import enemiesJson from '@content/enemies.json';
import type { CombatEvent, CombatParticipant, CombatView } from './types';

/** Urteils-Zauber je Boss (Zauberschlüssel wie in content/enemies.json, Fähigkeit mit Tag `announce`). */
export const JUDGEMENT_SPELLS: Readonly<Record<string, string>> = {
  forgotten_guardian: 'enemy.forgotten_guardian.urteil_der_ewigkeit',
};

/** Beschwörungen je Boss (content/enemies.json `boss.summon.enemy`): ihre Texturen lädt der Kampf mit dem Boss vorab. */
export const BOSS_SUMMONS: Readonly<Record<string, readonly string[]>> = {
  forgotten_guardian: ['arcane_crystal'],
};

/**
 * Phasen je Boss aus dem statischen Inhalt (content/enemies.json `boss.phases`: Nummer, Schlüssel, Anzeigename). Der
 * Server nennt den Namen nur im Ereignis `phase_change`; Phase 1 („Versiegelt“) hat keins, und nach dem Neuladen fehlt
 * das Ereignis. Der Name wird deshalb nach der Phasennummer (CombatView.boss.phase) nachgeschlagen – nichts erfunden.
 */
export const BOSS_PHASES: Readonly<Record<string, Readonly<Record<number, { key: string; name: string }>>>> = (() => {
  const out: Record<string, Record<number, { key: string; name: string }>> = {};
  const list = (enemiesJson as { enemies?: { key?: unknown; boss?: { phases?: unknown } }[] }).enemies ?? [];
  for (const e of list) {
    const phases = Array.isArray(e.boss?.phases) ? (e.boss.phases as { phase?: unknown; key?: unknown; name?: unknown }[]) : [];
    for (const ph of phases) {
      if (typeof e.key !== 'string' || typeof ph.phase !== 'number' || typeof ph.key !== 'string' || typeof ph.name !== 'string') continue;
      (out[e.key] ??= {})[ph.phase] = { key: ph.key, name: ph.name };
    }
  }
  return out;
})();

/** Schlüssel und Anzeigename einer Bossphase laut Inhalt; null = unbekannt. */
export function bossPhaseOf(enemyKey: string, phase: number): { key: string; name: string } | null {
  return (Object.hasOwn(BOSS_PHASES, enemyKey) ? BOSS_PHASES[enemyKey]![phase] : undefined) ?? null;
}

/** Angezeigter Bossstand bis zum zuletzt abgespielten Ereignis. */
export interface BossShown {
  slot: number;
  enemyKey: string;
  /** Phase 1–3 (CombatView.boss.phase, phase_change.to). */
  phase: number;
  /** Anzeigename der Phase: aus dem letzten phase_change, sonst nach Phasennummer aus dem Inhalt (bossPhaseOf). */
  phaseName: string | null;
  phaseKey: string | null;
  /** Schule des Runenschilds (announce mechanic rune_shield, CombatView.boss.shieldSchool); null = kein Schild. */
  shieldSchool: string | null;
  /** Runde, in der das Urteil fällt (announce.round bzw. round + CombatView.boss.judgmentIn). */
  judgementRound: number | null;
  /** Zuletzt begonnene Runde (round_start, CombatView.round). */
  round: number | null;
  /** Stehende Kristalle (Beschwörungen des Bosses) in Reihenfolge ihres Platzes. */
  crystals: number[];
  defeated: boolean;
}

export type BossCue =
  | { kind: 'shield'; school: string }
  | { kind: 'absorb'; school: string | null; amount: number | null }
  | { kind: 'phase'; from: number; to: number; name: string | null; key: string | null }
  | { kind: 'summon'; slot: number; enemyKey: string | null; name: string | null }
  | { kind: 'crystal_down'; slot: number; bound: boolean }
  | { kind: 'beam_pulse'; from: number }
  | { kind: 'round'; round: number }
  | { kind: 'judgement_announce'; inRounds: number; due: number | null }
  | { kind: 'judgement_strike'; target: number | null }
  | { kind: 'judgement_cancel'; reason: string | null }
  | { kind: 'boss_defeat' };

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/** Platz des Bosses: im Bosskampf der erste Gegner, der keine Beschwörung ist. */
export function bossParticipant(view: Pick<CombatView, 'kind' | 'participants'> | null | undefined): CombatParticipant | null {
  if (view?.kind !== 'boss') return null;
  return (view.participants ?? []).filter((p) => p.team === 'enemy' && p.kind !== 'summon' && typeof p.enemyKey === 'string')
    .sort((a, b) => a.slot - b.slot)[0] ?? null;
}

/** Bossstand aus CombatView (Kampfbeginn, Wiedereinstieg, Ende einer Wiedergabe); `prev` behält den Phasennamen. */
export function bossShownOf(view: CombatView | null | undefined, prev: BossShown | null = null): BossShown | null {
  const boss = bossParticipant(view);
  if (!boss || !view?.boss) return null;
  const phase = num(view.boss.phase) ?? 1;
  const round = num(view.round);
  const inRounds = num(view.boss.judgmentIn);
  const keepName = prev !== null && prev.slot === boss.slot && prev.phase === phase && prev.phaseName !== null;
  const known = bossPhaseOf(boss.enemyKey ?? '', phase);
  return {
    slot: boss.slot,
    enemyKey: boss.enemyKey ?? '',
    phase,
    phaseName: keepName ? prev.phaseName : known?.name ?? null,
    phaseKey: keepName ? prev.phaseKey : known?.key ?? null,
    shieldSchool: str(view.boss.shieldSchool),
    judgementRound: inRounds !== null && round !== null ? round + inRounds : null,
    round,
    crystals: (view.participants ?? []).filter((p) => p.team === boss.team && p.kind === 'summon' && !p.defeated).map((p) => p.slot).sort((a, b) => a - b),
    defeated: boss.defeated,
  };
}

/**
 * Bossstand vor noch abzuspielenden Ereignissen (Kampfbeginn): CombatView zeigt den Stand danach. Was die Ereignisse
 * erst herbeiführen (Runenschild-Ankündigung, Urteils-Ankündigung, Beschwörung, Phasenwechsel), steht vorher noch
 * nicht da – sonst wäre z. B. das Schulsiegel schon vor seiner Ankündigung zu sehen. Die Wiedergabe setzt es dann.
 */
export function bossBefore(view: CombatView | null | undefined, events: readonly CombatEvent[]): BossShown | null {
  const end = bossShownOf(view);
  if (!end || events.length === 0) return end;
  let b = end;
  const mine = (v: unknown) => num(v) === end.slot;
  const firstPhase = events.find((e) => e.type === 'phase_change' && mine(e.payload?.slot));
  if (firstPhase) {
    const phase = num(firstPhase.payload?.from) ?? b.phase;
    const known = bossPhaseOf(b.enemyKey, phase);
    b = { ...b, phase, phaseName: known?.name ?? null, phaseKey: known?.key ?? null };
  }
  if (events.some((e) => e.type === 'announce' && mine(e.payload?.actor) && str(e.payload?.mechanic) === 'rune_shield')) b = { ...b, shieldSchool: null };
  if (events.some((e) => e.type === 'announce' && mine(e.payload?.actor) && num(e.payload?.inRounds) !== null) || firstPhase) b = { ...b, judgementRound: null };
  const summoned = new Set(events.filter((e) => e.type === 'summon' && mine(e.payload?.actor)).map((e) => num(e.payload?.slot)));
  b = { ...b, crystals: b.crystals.filter((s) => !summoned.has(s)) };
  if (events.some((e) => e.type === 'defeat' && mine(e.payload?.slot))) b = { ...b, defeated: false };
  return b;
}

/** Runden bis zum Urteil (0 = diese Runde); null = keins angesetzt. */
export function judgmentIn(b: Pick<BossShown, 'judgementRound' | 'round'> | null): number | null {
  if (!b || b.judgementRound === null || b.round === null || b.judgementRound < b.round) return null;
  return b.judgementRound - b.round;
}

/**
 * Boss-Hinweis eines Ereignisses; null = das Ereignis betrifft die Bossinszenierung nicht (dann bleibt es bei der
 * allgemeinen Darstellung aus eventPlayer.ts).
 */
export function bossCueOf(e: CombatEvent, b: BossShown | null): BossCue | null {
  if (!b) return null;
  const p = e.payload ?? {};
  const judgement = Object.hasOwn(JUDGEMENT_SPELLS, b.enemyKey) ? JUDGEMENT_SPELLS[b.enemyKey]! : null;
  switch (e.type) {
    case 'round_start': {
      const round = num(p.round) ?? e.round;
      return { kind: 'round', round };
    }
    case 'announce': {
      if (num(p.actor) !== b.slot) return null;
      const school = str(p.school);
      if (str(p.mechanic) === 'rune_shield' && school !== null) return { kind: 'shield', school };
      const inRounds = num(p.inRounds);
      if (inRounds !== null && (judgement === null || str(p.spell) === judgement)) return { kind: 'judgement_announce', inRounds, due: num(p.round) };
      return null;
    }
    case 'absorb':
      if (num(p.target) !== b.slot || str(p.key) !== 'rune_shield') return null;
      return { kind: 'absorb', school: str(p.school), amount: num(p.amount) };
    case 'phase_change': {
      const to = num(p.to);
      if (num(p.slot) !== b.slot || to === null) return null;
      return { kind: 'phase', from: num(p.from) ?? b.phase, to, name: str(p.name), key: str(p.key) };
    }
    case 'summon': {
      const slot = num(p.slot);
      if (num(p.actor) !== b.slot || slot === null) return null;
      return { kind: 'summon', slot, enemyKey: str(p.enemyKey), name: str(p.name) };
    }
    case 'defeat': {
      const slot = num(p.slot);
      if (slot === b.slot) return { kind: 'boss_defeat' };
      if (slot !== null && b.crystals.includes(slot)) return { kind: 'crystal_down', slot, bound: str(p.reason) === 'bound' };
      return null;
    }
    case 'heal': {
      const from = num(p.source);
      if (num(p.target) !== b.slot || str(p.reason) !== 'crystal' || from === null) return null;
      return { kind: 'beam_pulse', from };
    }
    case 'cast':
      if (num(p.actor) !== b.slot || judgement === null || str(p.spell) !== judgement) return null;
      return { kind: 'judgement_strike', target: num(p.target) };
    case 'announce_cancel':
      if (num(p.source) !== b.slot || judgement === null || str(p.spell) !== judgement) return null;
      return { kind: 'judgement_cancel', reason: str(p.reason) };
    default:
      return null;
  }
}

/** Bossstand nach einem Hinweis (nur Werte aus dem Hinweis, also aus der Payload). */
export function applyBossCue(b: BossShown, cue: BossCue): BossShown {
  switch (cue.kind) {
    case 'round': return { ...b, round: cue.round };
    case 'shield': return { ...b, shieldSchool: cue.school };
    case 'phase':
      // Der Runenschild gehört zu Phase 1; der Server löscht die Schule mit dem Wechsel (BossRules::check).
      return {
        ...b, phase: cue.to, phaseName: cue.name ?? bossPhaseOf(b.enemyKey, cue.to)?.name ?? null, phaseKey: cue.key ?? bossPhaseOf(b.enemyKey, cue.to)?.key ?? null,
        shieldSchool: cue.to > 1 ? null : b.shieldSchool,
      };
    case 'summon': return b.crystals.includes(cue.slot) ? b : { ...b, crystals: [...b.crystals, cue.slot].sort((x, y) => x - y) };
    case 'crystal_down': return { ...b, crystals: b.crystals.filter((s) => s !== cue.slot) };
    case 'judgement_announce': return { ...b, judgementRound: cue.due ?? (b.round !== null ? b.round + cue.inRounds : null) };
    case 'judgement_strike':
    case 'judgement_cancel': return { ...b, judgementRound: null };
    case 'boss_defeat': return { ...b, defeated: true, shieldSchool: null, judgementRound: null };
    default: return b;
  }
}

/** Zusätzliche Haltezeit der Wiedergabe nach dem Ereignis (Zwischenspiele), volle bzw. kurze Fassung in ms. */
export const BOSS_HOLD: Readonly<Record<'phase' | 'summon' | 'judgement_announce' | 'boss_defeat' | 'judgement_cancel', { full: number; short: number }>> = {
  phase: { full: 2200, short: 900 },
  summon: { full: 900, short: 400 },
  judgement_announce: { full: 900, short: 400 },
  judgement_cancel: { full: 700, short: 300 },
  boss_defeat: { full: 1800, short: 800 },
};

/** Haltezeit eines Hinweises; 0 = keine. */
export function bossHold(cue: BossCue | null, short: boolean): number {
  if (!cue || !Object.hasOwn(BOSS_HOLD, cue.kind)) return 0;
  const h = BOSS_HOLD[cue.kind as keyof typeof BOSS_HOLD];
  return short ? h.short : h.full;
}

/** Sigil des Runenschilds je Schule (Zeichen aus spellFx.ts drawSigil). */
export const SHIELD_SIGIL: Readonly<Record<string, string>> = {
  inferno: 'flame', frost: 'snowflake', tempest: 'bolt', nature: 'leaf', umbra: 'eye', celestial: 'sun', astral: 'star', chronos: 'clock',
};

/** Dauer des Erwachens (Einleitung) in ms: voll, kurz, reduzierte Bewegung (nur Blenden). */
export function introDuration(o: { short: boolean; reducedMotion: boolean }): number {
  if (o.reducedMotion) return 900;
  return o.short ? 1600 : 3800;
}
