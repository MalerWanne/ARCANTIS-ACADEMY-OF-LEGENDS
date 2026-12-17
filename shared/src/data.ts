// Gemeinsame Definitionen – dieselben JSON-Dateien liest auch der PHP-Server.
import ranksJson from '../data/ranks.json';
import schoolsJson from '../data/schools.json';
import optionsJson from '../data/character-options.json';
import permissionsJson from '../data/permissions.json';
import combatJson from '../data/combat.json';

export type RankKey = 'game_master' | 'game_assistant' | 'helper' | 'beta_tester' | 'premium' | 'player';
export interface Rank {
  id: number;
  key: RankKey;
  name: string;
  primary: string;
  secondary: string;
  symbol: string;
  staff: boolean;
  sort: number;
}

export type SchoolKey = 'inferno' | 'frost' | 'tempest' | 'nature' | 'umbra' | 'celestial' | 'astral' | 'chronos';
export interface School {
  key: SchoolKey;
  name: string;
  element: string;
  colors: [string, string];
  teacher: string;
  role: string;
  motto: string;
}

export interface OptionEntry {
  key: string;
  label?: string;
  color?: string;
}

export type AppearanceField = 'body' | 'skin' | 'face' | 'eyes' | 'eyeColor' | 'hair' | 'hairColor' | 'outfit' | 'robeColor';
export type Appearance = Record<AppearanceField, string>;

export const RANKS = ranksJson.ranks as Rank[];
export const SCHOOLS = schoolsJson.schools as School[];
export const CHARACTER_OPTIONS = optionsJson as unknown as { name: { min: number; max: number } } & Record<AppearanceField, OptionEntry[]>;
export const PERMISSIONS = permissionsJson.permissions;

/** Kampfkonstanten (shared/data/combat.json) – dieselben Werte nutzt die PHP-Engine. */
export interface CombatConfig {
  essence: { start: number; perRound: number; max: number };
  handSize: number;
  deckSize: number;
  decisionSeconds: number;
  initiative: { player: number; speed: { fast: number; normal: number; slow: number } };
  animationGraceMsMax: number;
  exchange: { perRound: number; perCombat: number };
  pauseAfterTimeouts: number;
  abortPausedHours: number;
  catchUpRoundsMax: number;
  sweepBatch: number;
  maxEventsPerAction: number;
  maxEffectDepth: number;
  resonancePct: [number, number, number];
  caps: { resistance: number; crit: number; additiveBonus: number };
  circle: { ring: SchoolKey[]; bonus: number };
  cooldowns: { default: number; training_dummy: number; boss: number };
  antiCheat: { fastActionMs: number; fastActionRounds: number };
}
export const COMBAT_CONFIG = combatJson as CombatConfig;

export const APPEARANCE_FIELDS: AppearanceField[] = ['body', 'skin', 'face', 'eyes', 'eyeColor', 'hair', 'hairColor', 'outfit', 'robeColor'];

export function rankByKey(key: string): Rank {
  return RANKS.find((r) => r.key === key) ?? RANKS[RANKS.length - 1]!;
}

export function schoolByKey(key: string): School {
  return SCHOOLS.find((s) => s.key === key) ?? SCHOOLS[0]!;
}

export function optionColor(field: AppearanceField, key: string): string {
  return CHARACTER_OPTIONS[field].find((o) => o.key === key)?.color ?? '#888';
}

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythic' | 'arcane' | 'ancient' | 'transcendent';
export const RARITIES: { key: Rarity; name: string; color: string }[] = [
  { key: 'common', name: 'Gewöhnlich', color: '#9AA0AE' },
  { key: 'uncommon', name: 'Ungewöhnlich', color: '#4FBF6A' },
  { key: 'rare', name: 'Selten', color: '#4A8EE8' },
  { key: 'epic', name: 'Episch', color: '#A260E8' },
  { key: 'legendary', name: 'Legendär', color: '#E6BF63' },
  { key: 'mythic', name: 'Mythisch', color: '#E0475E' },
  { key: 'arcane', name: 'Arkan', color: '#3CD6CF' },
  { key: 'ancient', name: 'Antik', color: '#B98546' },
  { key: 'transcendent', name: 'Transzendent', color: 'iridescent' },
];

export function defaultAppearance(): Appearance {
  return { body: 'average', skin: 's2', face: 'soft', eyes: 'bright', eyeColor: 'amber', hair: 'tousled', hairColor: 'chestnut', outfit: 'novice', robeColor: 'arcane' };
}
