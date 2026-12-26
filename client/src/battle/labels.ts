// Deutsche Anzeigenamen für Kampfbegriffe. Status- und Reaktionsnamen stammen aus dem Content (statuses.json,
// reactions.json: nur `key` und `name` werden gelesen); alles andere ist eine kleine feste Tabelle. Reine Anzeige:
// hier wird nichts berechnet, nur formuliert, was CombatView strukturiert liefert.
import statusesJson from '@content/statuses.json';
import reactionsJson from '@content/reactions.json';
import { SCHOOLS } from '@shared/data';
import type { CardDef, CardEffect } from './types';

const byKey = (list: { key: string; name: string }[]): Record<string, string> =>
  Object.fromEntries(list.map((x) => [x.key, x.name]));

/** Statusnamen aus dem Content plus Engine-Schlüssel, die kein Content-Status sind. */
export const STATUS_NAMES: Readonly<Record<string, string>> = {
  ...byKey((statusesJson as { statuses: { key: string; name: string }[] }).statuses),
  rune_shield: 'Runenschild',
};
export const REACTION_NAMES: Readonly<Record<string, string>> = byKey((reactionsJson as { reactions: { key: string; name: string }[] }).reactions);

/** Status, deren Ticks heilen (Kategorie `heal` im Content, z. B. Regeneration); alle anderen Ticks mit Betrag schaden. */
const HEALING_STATUSES: ReadonlySet<string> = new Set(
  (statusesJson as { statuses: { key: string; category?: string }[] }).statuses.filter((s) => s.category === 'heal').map((s) => s.key),
);
export const statusHeals = (key: string | null | undefined): boolean => typeof key === 'string' && HEALING_STATUSES.has(key);

const has = (o: Readonly<Record<string, string>>, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

export function statusLabel(key: string | null | undefined): string {
  return typeof key === 'string' && has(STATUS_NAMES, key) ? (STATUS_NAMES[key] as string) : 'Effekt';
}

export function reactionLabel(key: string | null | undefined): string {
  return typeof key === 'string' && has(REACTION_NAMES, key) ? (REACTION_NAMES[key] as string) : 'Reaktion';
}

export function schoolLabel(key: string): string {
  return SCHOOLS.find((s) => s.key === key)?.name ?? key;
}

export const TARGET_LABELS: Readonly<Record<string, string>> = {
  enemy: 'Ein Gegner', all_enemies: 'Alle Gegner', self: 'Selbst', ally: 'Verbündeter', random_enemy: 'Zufälliger Gegner',
};
export const targetLabel = (t: string): string => (has(TARGET_LABELS, t) ? (TARGET_LABELS[t] as string) : 'Ziel');

export const SPEED_LABELS: Readonly<Record<string, string>> = { fast: 'Schnell', normal: 'Normal', slow: 'Langsam' };
export const speedLabel = (s: string): string => (has(SPEED_LABELS, s) ? (SPEED_LABELS[s] as string) : 'Normal');

export const RARITY_LABELS: Readonly<Record<CardDef['rarity'], string>> = { common: 'Gewöhnlich', rare: 'Selten', signature: 'Signatur' };

const VALUE_NOUN: Record<CardDef['value']['kind'], string> = { damage: 'Schaden', heal: 'Heilung', shield: 'Schild', none: '' };

/** Hauptwert, z. B. „28 Schaden“; ohne Hauptwert null. */
export function valueText(card: Pick<CardDef, 'value'>): string | null {
  const v = card.value;
  if (v.kind === 'none' || !Number.isFinite(v.amount)) return null;
  return `${v.amount} ${VALUE_NOUN[v.kind]}`;
}

/** Zusatz zum Wirkungsziel eines Effekts; leer, wenn er das Kartenziel trifft. */
function onTarget(effectTarget: string, cardTarget: string): string {
  if (effectTarget === cardTarget) return '';
  switch (effectTarget) {
    case 'self': return ' auf dich';
    case 'ally': return ' auf Verbündeten';
    case 'all_enemies': return ' auf alle Gegner';
    case 'random_enemy': return ' an zufälligem Gegner';
    case 'enemy': return ' am Ziel';
    default: return '';
  }
}

/** Adjektivform für Bedingungen „gegen … Ziele“. */
const STATUS_TARGET: Record<string, string> = {
  burn: 'brennende Ziele', poison: 'vergiftete Ziele', chilled: 'unterkühlte Ziele', stun: 'betäubte Ziele',
  slow: 'verlangsamte Ziele', weaken: 'geschwächte Ziele', curse: 'verfluchte Ziele', elemental_vulnerability: 'verwundbare Ziele',
};

/** Bedingung eines Effekts in Worten, z. B. „bei Resonanz ≥ 1“, „gegen brennende Ziele“; unbekannt → „unter Bedingung“. */
export function conditionText(c: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(c)) {
    if (k === 'resonance_at_least' && typeof v === 'number') parts.push(`bei Resonanz ≥ ${v}`);
    else if (k === 'hp_below_pct' && typeof v === 'number') parts.push(`bei LP unter ${v} %`);
    else if (k === 'target_has_status' && typeof v === 'string') parts.push(`gegen ${STATUS_TARGET[v] ?? `Ziele mit ${statusLabel(v)}`}`);
    else parts.push('unter Bedingung');
  }
  return parts.join(' und ');
}

const turns = (n: number | undefined): string => (n === undefined ? '' : ` · ${n} ${n === 1 ? 'Runde' : 'Runden'}`);
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** Ein Effekt als deutscher Satzteil (Detailansicht). */
export function effectText(e: CardEffect, cardTarget: string): string {
  const amount = e.amount;
  const where = onTarget(e.target, cardTarget);
  const cond = e.condition && Object.keys(e.condition).length > 0 ? ` ${conditionText(e.condition)}` : '';
  const bonus = cond !== '' ? '+' : '';
  switch (e.kind) {
    case 'damage': return `${bonus}${amount ?? '?'} Schaden${where}${cond}`;
    case 'heal': return `${bonus}${amount ?? '?'} Heilung${where}${cond}`;
    case 'shield': return `Schild ${amount ?? '?'}${where}${turns(e.turns)}${cond}`;
    case 'heal_pct': return `Heilt dich um ${amount ?? '?'} % des Schadens${cond}`;
    case 'status': {
      const stacks = e.stacks !== undefined && e.stacks > 1 ? ` ×${e.stacks}` : '';
      const val = amount !== undefined ? ` ${amount}` : '';
      return `${statusLabel(e.status)}${val}${stacks}${where}${turns(e.turns)}${cond}`;
    }
    case 'cleanse': return `Entfernt ${plural(amount ?? 1, 'negativen Effekt', 'negative Effekte')}${where}${cond}`;
    case 'draw': return `Ziehe ${plural(amount ?? 1, 'Karte', 'Karten')}${cond}`;
    case 'essence': return `${(amount ?? 0) >= 0 ? '+' : ''}${amount ?? 0} Essenz${cond}`;
    case 'modify_duration': {
      const n = amount ?? 0;
      const sign = n >= 0 ? '+' : '−';
      const which = e.side === 'buffs' ? 'Positive Effekte' : 'Negative Effekte';
      const whose = e.target === 'self' ? ' (du)' : e.target === 'ally' ? ' (Verbündeter)' : ' (Ziel)';
      return `${which}${whose} ${sign}${plural(Math.abs(n), 'Runde', 'Runden')}${cond}`;
    }
    default: return `Weiterer Effekt${cond}`;
  }
}

/** Effektsymbol je Art (CSS-Klasse in battle.css). */
export function effectIcon(e: CardEffect): string {
  switch (e.kind) {
    case 'damage': return 'damage';
    case 'heal': case 'heal_pct': return 'heal';
    case 'shield': return 'shield';
    case 'cleanse': return 'cleanse';
    case 'draw': return 'draw';
    case 'essence': return 'essence';
    case 'modify_duration': return 'time';
    case 'status': return e.status === 'stun' || e.status === 'slow' || e.status === 'chilled' ? 'control' : 'status';
    default: return 'other';
  }
}

/** Eine Zeile der Detailansicht: Text und der Effekt, zu dem sie gehört (null = Hauptwert der Karte). */
export interface CardDetailItem { text: string; effect: CardEffect | null }

/** Alle Zeilen der Detailansicht (ohne Kartentext) samt Effekt – für das Symbol vor der Zeile. */
export function cardDetailItems(card: CardDef): CardDetailItem[] {
  const items: CardDetailItem[] = [];
  const v = valueText(card);
  if (v) items.push({ text: card.target === 'self' || card.target === 'enemy' ? v : `${v}${onTarget(card.target, '')}`, effect: null });
  for (const e of card.effects) items.push({ text: effectText(e, card.target), effect: e });
  return items;
}

/** Alle Zeilen der Detailansicht (ohne Kartentext). */
export function cardDetailLines(card: CardDef): string[] {
  return cardDetailItems(card).map((i) => i.text);
}
