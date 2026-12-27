// Sieg-/Niederlagenbildschirm (Spec 9.4, M3-C Task 25): reine Helfer ohne React. Alle Zahlen stammen aus der
// Serverantwort (rewards, rewardsGranted, summary); hier wird nur für die Anzeige umgerechnet, nichts erfunden.
import type { CardDef, CombatRewards, CombatSummary, RewardsGranted, XpProgress } from './types';

/** Füllstand der Erfahrungsleiste in Prozent innerhalb der Stufe (0–100). */
export function xpPct(p: XpProgress): number {
  const span = p.xpNext - p.xpLevelStart;
  if (span <= 0) return 100; // Höchststufe: Leiste voll
  return Math.max(0, Math.min(100, ((p.xp - p.xpLevelStart) / span) * 100));
}

/**
 * Ablauf der Leiste: von `fromPct` (vorher) nach `toPct` (nachher). Bei einem Stufenaufstieg läuft sie zuerst bis 100 %
 * der alten Stufe (`levelUp`), dann in der neuen von 0 auf den neuen Stand.
 */
export interface XpBarPlan {
  fromPct: number;
  toPct: number;
  levelUp: boolean;
  levelFrom: number;
  levelTo: number;
  /** Anzeige nach dem Sieg: EP innerhalb der Stufe / benötigt bis zur nächsten. */
  inLevel: number;
  needed: number;
  /** Stand vor dem Sieg innerhalb der alten Stufe. */
  beforeIn: number;
  beforeNeeded: number;
}

export function xpBarPlan(progress: { before: XpProgress; after: XpProgress } | undefined): XpBarPlan | null {
  if (!progress) return null;
  const { before, after } = progress;
  return {
    fromPct: xpPct(before),
    toPct: xpPct(after),
    levelUp: after.level > before.level,
    levelFrom: before.level,
    levelTo: after.level,
    inLevel: Math.max(0, after.xp - after.xpLevelStart),
    needed: Math.max(0, after.xpNext - after.xpLevelStart),
    beforeIn: Math.max(0, before.xp - before.xpLevelStart),
    beforeNeeded: Math.max(0, before.xpNext - before.xpLevelStart),
  };
}

/** Freigeschaltete Zauber in der Reihenfolge des Servers; ohne Kartendefinition nur mit Schlüssel (kein Name erfunden). */
export function unlockedList(keys: readonly string[], cards: Record<string, CardDef> | undefined): { key: string; card: CardDef | null }[] {
  return keys.map((key) => ({ key, card: cards && Object.hasOwn(cards, key) ? cards[key]! : null }));
}

/** Zeilen der Kampfstatistik (Spec 9.4: Runden, Schaden, Heilung, Krits, Reaktionen; dazu erlittener Schaden). */
export function summaryRows(s: CombatSummary | undefined): { key: keyof CombatSummary; label: string; value: number }[] {
  if (!s) return [];
  return [
    { key: 'rounds', label: 'Runden', value: s.rounds },
    { key: 'damageDealt', label: 'Schaden verursacht', value: s.damageDealt },
    { key: 'damageTaken', label: 'Schaden erlitten', value: s.damageTaken },
    { key: 'healing', label: 'Heilung', value: s.healing },
    { key: 'crits', label: 'Kritische Treffer', value: s.crits },
    { key: 'reactions', label: 'Reaktionen', value: s.reactions },
  ];
}

/** Stufen der Enthüllung (Spec 9.4: nacheinander): Banner → EP → Gold → Zauber → Statistik → Knopf. */
export const REVEAL_STEPS = ['banner', 'xp', 'gold', 'unlocks', 'stats', 'actions'] as const;
export type RevealStep = (typeof REVEAL_STEPS)[number];

/**
 * Zeitpunkte (ms nach Erscheinen) je Stufe. Reduzierte Bewegung: alles sofort (keine Information fehlt, nur die
 * Abfolge entfällt). Kurze Animationen: ein Drittel. Ein Stufenaufstieg verlängert die EP-Stufe um den Lichtstrahl.
 */
export function revealTimes(opts: { reducedMotion: boolean; short: boolean; levelUp: boolean }): Record<RevealStep, number> {
  if (opts.reducedMotion) return { banner: 0, xp: 0, gold: 0, unlocks: 0, stats: 0, actions: 0 };
  const k = opts.short ? 1 / 3 : 1;
  const xpExtra = opts.levelUp ? 1400 : 0;
  const t = { banner: 0, xp: 700, gold: 1500 + xpExtra, unlocks: 2000 + xpExtra, stats: 2700 + xpExtra, actions: 3100 + xpExtra };
  return Object.fromEntries(Object.entries(t).map(([s, ms]) => [s, Math.round(ms * k)])) as Record<RevealStep, number>;
}

/** Einheitliche Sicht auf eine Kampfbelohnung bzw. eine ausstehende, eben ausgezahlte (E1). */
export interface RewardShown {
  xp: number;
  gold: number;
  /** Neue Stufe; null ohne Aufstieg. Bei rewardsGranted (nur bool) aus progress.after. */
  levelUp: number | null;
  /** Stufenaufstieg laut Server (auch wenn die neue Stufe nicht genannt ist). */
  leveled: boolean;
  unlocks: string[];
  unlockedCards?: Record<string, CardDef>;
  progress?: { before: XpProgress; after: XpProgress };
}

export function rewardFromCombat(r: CombatRewards | undefined): RewardShown | null {
  if (!r || r.alreadyDone) return null;
  const levelUp = typeof r.levelUp === 'number' ? r.levelUp : null;
  return { xp: r.xp, gold: r.gold, levelUp, leveled: levelUp !== null, unlocks: r.unlocks ?? [], unlockedCards: r.unlockedCards, progress: r.progress };
}

export function rewardFromGrant(g: RewardsGranted | null | undefined): RewardShown | null {
  if (!g || typeof g.xp !== 'number' || typeof g.gold !== 'number') return null;
  const level = g.levelUp ? g.progress?.after.level ?? null : null;
  return { xp: g.xp, gold: g.gold, levelUp: level, leveled: g.levelUp === true, unlocks: Array.isArray(g.unlocked) ? g.unlocked : [], unlockedCards: g.unlockedCards, progress: g.progress };
}
