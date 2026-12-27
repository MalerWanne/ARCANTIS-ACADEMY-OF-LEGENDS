// Spiegel der Server-Verträge (CombatView.php, EventLog::TYPES, docs/API.md). Der Client zeigt nur an.

export const COMBAT_EVENT_TYPES = [
  'round_start', 'essence_gain', 'draw', 'mercy_draw', 'exchange', 'cast', 'hit', 'miss', 'crit', 'damage',
  'absorb', 'heal', 'status_add', 'status_tick', 'status_expire', 'reaction', 'summon', 'shield_break',
  'phase_change', 'announce', 'defeat', 'flee', 'pause', 'resume', 'timeout', 'result', 'reward',
  'status_resist', 'announce_cancel',
] as const;
export type CombatEventType = (typeof COMBAT_EVENT_TYPES)[number];

export interface CombatEvent {
  seq: number;
  round: number;
  type: CombatEventType;
  payload: Record<string, unknown>;
}

export type CombatKind = 'pve' | 'boss' | 'tutorial';
export type CombatStatus = 'active' | 'paused' | 'victory' | 'defeat' | 'fled' | 'aborted';
export type CombatResult = 'victory' | 'defeat' | 'fled' | 'aborted';

export interface CombatStatusEffect { key: string; turns: number; stacks: number }

export interface CombatParticipant {
  slot: number;
  team: 'player' | 'enemy';
  kind: string;
  name: string;
  school: string;
  level: number;
  hp: number;
  hpMax: number;
  defeated: boolean;
  statuses: CombatStatusEffect[];
  enemyKey?: string;
  announce?: { spell: string; round: number };
}

export interface CombatYou {
  slot: number;
  hp: number;
  hpMax: number;
  mana: number;
  manaMax: number;
  essence: number;
  hand: { id: string; spell: string }[];
  deckCount: number;
  discardCount: number;
  exchangesLeft: number;
}

export interface CardEffect {
  kind: string;
  target: string;
  status?: string;
  turns?: number;
  amount?: number;
  stacks?: number;
  school?: string;
  side?: string;
  /** Strukturiert wie im Content; der Client formuliert den Text. */
  condition?: Record<string, unknown>;
}

export interface CardDef {
  key: string;
  name: string;
  school: string;
  rarity: 'common' | 'rare' | 'signature';
  essence: number;
  mana: number;
  accuracy: number;
  target: string;
  speed: string;
  value: { kind: 'damage' | 'heal' | 'shield' | 'none'; amount: number };
  effects: CardEffect[];
  text: string;
}

/** Stand der Erfahrungsleiste (RewardService::progressOf): Stufe, EP und Schwellen der Stufe. */
export interface XpProgress { level: number; xp: number; xpLevelStart: number; xpNext: number }
/** levelUp: neue Stufe (Zahl) oder null. progress/unlockedCards seit Task 25. */
export interface CombatRewards {
  xp: number; gold: number; levelUp: number | null; unlocks: string[]; milestones: string[];
  progress?: { before: XpProgress; after: XpProgress };
  unlockedCards?: Record<string, CardDef>;
  alreadyDone?: true;
}
export interface RewardsGranted {
  combatRefs: string[]; xp: number; gold: number; unlocked: string[]; levelUp: boolean; milestones: string[];
  progress?: { before: XpProgress; after: XpProgress };
  unlockedCards?: Record<string, CardDef>;
}
/** Kampfstatistik (CombatSummary.php) in der Antwort, die das Ende (Sieg/Niederlage) trägt. */
export interface CombatSummary { rounds: number; damageDealt: number; damageTaken: number; healing: number; crits: number; reactions: number }

export interface CombatView {
  inCombat: boolean;
  combatRef: string;
  kind?: CombatKind;
  status: CombatStatus;
  phase?: string;
  round?: number;
  stateVersion?: number;
  deadlineAt?: number | null;
  deadlinePassed?: boolean;
  paused?: boolean;
  you?: CombatYou | null;
  participants?: CombatParticipant[];
  boss?: { phase: unknown; shieldSchool: string | null; judgmentIn: number | null };
  events?: CombatEvent[];
  lastSeq?: number;
  result?: CombatResult;
  rewards?: CombatRewards;
  rewardPending?: true;
  rewardsGranted?: RewardsGranted;
  summary?: CombatSummary;
  /** Nur bei vollem Zustand, nicht bei `since`-Deltas. */
  cards?: Record<string, CardDef>;
  /** Anzeigenamen der Zauber aus den ausgelieferten Ereignissen und offenen Ankündigungen (auch Gegnerzauber). */
  spellNames?: Record<string, string>;
  /** Beschädigter Zustand bei GET state. */
  invalid?: boolean;
  /** abandon: Grund. */
  reason?: string;
}

/** `GET state` ohne Kampf. */
export interface NoCombat { inCombat: false; combatRef?: undefined }

export interface ActionRequest {
  combatRef: string;
  round: number;
  expectedVersion: number;
  action: 'cast' | 'pass' | 'flee';
  cardInstance?: string;
  targetSlot?: number;
}

export interface ExchangeRequest {
  combatRef: string;
  round: number;
  expectedVersion: number;
  cardInstance: string;
}

export type CombatUi = 'idle' | 'entering' | 'choosing' | 'confirming' | 'resolving' | 'result' | 'leaving';
