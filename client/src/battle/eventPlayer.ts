// Ereignis-Abspieler: wandelt Serverereignisse (combat_events) in einen zeitlich geplanten Ablauf. Reine Planung,
// keine Phaser-Aufrufe. Der Client erfindet keine Ereignisse und keine Werte: jede Zahl und jeder Text stammt aus der
// Payload. Jedes Ereignis erzeugt mindestens ein informationstragendes Element (number, status_icon, banner), das auf
// allen Grafikprofilen gleich bleibt; nur die Effekte der Choreografie werden nach Profil und Bewegung gefiltert.
import { reportClientError } from '../net/clientErrors';
import type { GraphicsProfile } from '../state/graphicsProfile';
import { FALLBACK_KEY, PROFILE_RANK, type Choreography, type Step, type StepKind } from './vfx/choreography';
import type { CombatEvent } from './types';
import { reactionLabel, statusLabel } from './labels';

export type PlaybackSpeed = 1 | 2 | 'short';

export interface PlaybackContext {
  speed: PlaybackSpeed;
  profile: GraphicsProfile;
  reducedMotion: boolean;
  choreos: Map<string, Choreography>;
  /** Anzeigenamen der Zauber (aus CombatView.cards); ohne Eintrag erscheint der Schlüssel. */
  spellNames?: Record<string, string>;
  /** Meldung für unbekannte Ereignistypen; Standard: Fehlerprotokoll des Clients. */
  onUnknownEvent?: (event: CombatEvent) => void;
}

export interface PlaybackItem {
  /** `seq` des Ereignisses, aus dem der Eintrag stammt (bei Choreografieschritten das `cast`). */
  seq: number;
  /** Nummer der Gruppe (ein Zauber samt Folgeereignissen). */
  group: number;
  /** Startzeit in ms ab Beginn des Abspielens, bereits um die Geschwindigkeit skaliert. */
  at: number;
  dur: number;
  kind: StepKind;
  params: Record<string, unknown>;
  /** true = trägt Information aus einem Ereignis (profilunabhängig); false = Effekt der Choreografie. */
  info: boolean;
}

const MOTION_KINDS: ReadonlySet<StepKind> = new Set<StepKind>(['shake', 'slowmo', 'camera_zoom', 'camera_focus']);

export function reportUnknownEvent(event: CombatEvent): void {
  void reportClientError({ kind: 'scene', asset: `combat_event:${String(event.type).slice(0, 64)}`, message: 'Unbekannter Ereignistyp' });
}

/** Zerlegt in Gruppen: ein `cast` oder `round_start` beginnt eine neue Gruppe. */
export function groupEvents(events: CombatEvent[]): CombatEvent[][] {
  const groups: CombatEvent[][] = [];
  for (const e of [...events].sort((a, b) => a.seq - b.seq)) {
    let current = groups[groups.length - 1];
    if (current === undefined || e.type === 'cast' || e.type === 'round_start') {
      current = [];
      groups.push(current);
    }
    current.push(e);
  }
  return groups;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

const MISS_REASONS: Record<string, string> = {
  roll: 'Verfehlt', no_target: 'Kein Ziel', insufficient_essence: 'Zu wenig Essenz', insufficient_mana: 'Zu wenig Mana', invalid_card: 'Ungültige Karte',
};
const RESIST_REASONS: Record<string, string> = { immune: 'Immun', depth_guard: 'Wirkung verworfen' };
const CANCEL_REASONS: Record<string, string> = {
  source_defeated: 'Angriff abgebrochen: Wirker gefallen', stunned: 'Angriff abgebrochen: betäubt', phase_change: 'Angriff abgebrochen: Phasenwechsel',
};
const RESULT_TEXT: Record<string, string> = { victory: 'Sieg', defeat: 'Niederlage', fled: 'Geflohen', aborted: 'Kampf abgebrochen' };

interface Info { kind: 'number' | 'status_icon' | 'banner'; params: Record<string, unknown> }

/** Profilunabhängige Darstellung eines Ereignisses; null nur für unbekannte Typen. */
function infoFor(e: CombatEvent, spellNames: Record<string, string>): Info | null {
  const p = e.payload ?? {};
  const target = num(p.target);
  const slot = num(p.slot);
  const school = str(p.school);
  const signed = (n: number | null, sign: string) => (n === null ? '' : `${sign}${n}`);
  switch (e.type) {
    case 'round_start': return { kind: 'banner', params: { text: `Runde ${num(p.round) ?? e.round}` } };
    case 'essence_gain': return { kind: 'number', params: { slot, text: `${signed(num(p.amount), '+')} Essenz`.trim(), tone: 'essence' } };
    case 'draw': return { kind: 'banner', params: { slot, text: `${num(p.count) ?? ''} Karte(n) gezogen`.trim() } };
    case 'mercy_draw': return { kind: 'banner', params: { slot, text: 'Notkarte gezogen' } };
    case 'exchange': return { kind: 'banner', params: { slot, text: 'Karte getauscht' } };
    case 'cast': {
      const spell = str(p.spell);
      return { kind: 'banner', params: { slot: num(p.actor), spell, school, text: spell === null ? 'Zauber' : (spellNames[spell] ?? spell) } };
    }
    case 'hit': return { kind: 'number', params: { slot: target, text: 'Treffer', tone: 'hit' } };
    case 'miss': return { kind: 'number', params: { slot: target ?? num(p.actor), text: MISS_REASONS[str(p.reason) ?? 'roll'] ?? 'Verfehlt', tone: 'miss' } };
    case 'crit': return { kind: 'number', params: { slot: target, text: 'Kritischer Treffer', tone: 'crit' } };
    case 'damage': return { kind: 'number', params: { slot: target, text: signed(num(p.amount), '−'), amount: num(p.amount), hp: num(p.hp), school, tone: 'damage' } };
    case 'heal': return { kind: 'number', params: { slot: target, text: signed(num(p.amount), '+'), amount: num(p.amount), hp: num(p.hp), tone: 'heal' } };
    case 'absorb': return { kind: 'number', params: { slot: target, text: `Absorbiert ${num(p.amount) ?? ''}`.trim(), amount: num(p.amount), key: str(p.key), tone: 'absorb' } };
    case 'shield_break': return { kind: 'number', params: { slot: target, text: 'Schild zerbrochen', key: str(p.key), tone: 'break' } };
    case 'status_add': return { kind: 'status_icon', params: { slot: target, key: str(p.key), label: statusLabel(str(p.key)), turns: num(p.turns), stacks: num(p.stacks), school, change: 'add' } };
    case 'status_tick': return { kind: 'status_icon', params: { slot: target, key: str(p.key), label: statusLabel(str(p.key)), effect: str(p.effect), delta: num(p.delta), change: 'tick' } };
    case 'status_expire': return { kind: 'status_icon', params: { slot: target, key: str(p.key), label: statusLabel(str(p.key)), reason: str(p.reason), change: 'expire' } };
    case 'status_resist': return { kind: 'number', params: { slot: target, status: str(p.status), text: RESIST_REASONS[str(p.reason) ?? ''] ?? 'Wirkung verworfen', tone: 'resist' } };
    case 'reaction': return { kind: 'banner', params: { slot: target, key: str(p.key), text: `Reaktion: ${reactionLabel(str(p.key))}` } };
    case 'summon': return { kind: 'banner', params: { slot, text: `${str(p.name) ?? 'Beschwörung'} erscheint` } };
    case 'phase_change': return { kind: 'banner', params: { slot, key: str(p.key), text: str(p.name) ?? `Phase ${num(p.to) ?? ''}`.trim() } };
    case 'announce': {
      const what = str(p.spell) ?? str(p.mechanic);
      return { kind: 'banner', params: { slot: num(p.actor), spell: str(p.spell), inRounds: num(p.inRounds), text: `Ankündigung${what === null ? '' : `: ${spellNames[what] ?? what}`}` } };
    }
    case 'announce_cancel': return { kind: 'banner', params: { slot: num(p.source), text: CANCEL_REASONS[str(p.reason) ?? ''] ?? 'Angriff abgebrochen' } };
    case 'defeat': return { kind: 'banner', params: { slot, text: 'Besiegt' } };
    case 'flee': return { kind: 'banner', params: { slot, text: 'Flucht' } };
    case 'pause': return { kind: 'banner', params: { text: 'Kampf pausiert' } };
    case 'resume': return { kind: 'banner', params: { text: 'Kampf fortgesetzt' } };
    case 'timeout': return { kind: 'banner', params: { text: 'Zeit abgelaufen: Runde ausgesetzt' } };
    case 'result': return { kind: 'banner', params: { text: RESULT_TEXT[str(p.result) ?? ''] ?? 'Kampfende', result: str(p.result) } };
    case 'reward': return { kind: 'banner', params: { text: 'Belohnung', xp: num(p.xp), gold: num(p.gold) } };
    default: return null;
  }
}

export function stepVisible(step: Step, ctx: Pick<PlaybackContext, 'profile' | 'reducedMotion'>): boolean {
  if (ctx.reducedMotion && MOTION_KINDS.has(step.kind)) return false;
  return step.minProfile === undefined || PROFILE_RANK[ctx.profile] >= PROFILE_RANK[step.minProfile];
}

const INFO_DUR = { full: { number: 900, status_icon: 900, banner: 1200 }, short: { number: 500, status_icon: 500, banner: 700 } } as const;
const STAGGER = { full: 150, short: 80 } as const;

/**
 * Plant die Wiedergabe. Je Gruppe (Zauber): Choreografieschritte ab Gruppenbeginn, informationstragende Elemente der
 * Ereignisse ab dem Treffermoment (`wait_for_event`, sonst Gruppenbeginn), gestaffelt. Gruppen laufen nacheinander.
 */
export function planPlayback(events: CombatEvent[], ctx: PlaybackContext): PlaybackItem[] {
  const items: PlaybackItem[] = [];
  const variant = ctx.speed === 'short' ? 'short' : 'full';
  const scale = ctx.speed === 2 ? 0.5 : 1;
  const names = ctx.spellNames ?? {};
  let cursor = 0;

  groupEvents(events).forEach((group, gi) => {
    const cast = group.find((e) => e.type === 'cast');
    const spell = cast === undefined ? null : str(cast.payload?.spell);
    const choreo = cast === undefined ? undefined : ((spell !== null ? ctx.choreos.get(spell) : undefined) ?? ctx.choreos.get(FALLBACK_KEY));
    const steps = (choreo?.[variant] ?? []).filter((s) => stepVisible(s, ctx));
    let end = 0;
    let impact = 0;
    let impactFound = false;
    for (const s of steps) {
      end = Math.max(end, s.at + s.dur);
      if (s.kind === 'wait_for_event' && !impactFound) { impact = s.at; impactFound = true; }
      items.push({ seq: (cast ?? group[0])?.seq ?? 0, group: gi, at: cursor + s.at * scale, dur: s.dur * scale, kind: s.kind, params: s.params, info: false });
    }
    let t = impact;
    for (const e of group) {
      let info = infoFor(e, names);
      if (info === null) {
        (ctx.onUnknownEvent ?? reportUnknownEvent)(e);
        info = { kind: 'banner', params: { text: 'Unbekanntes Ereignis', type: String(e.type).slice(0, 64) } };
      }
      const dur = INFO_DUR[variant][info.kind];
      // Die Ankündigungs- und Ergebnisbanner stehen am Anfang bzw. Ende, alles andere hängt am Treffermoment.
      const start = e.type === 'cast' || e.type === 'round_start' ? 0 : t;
      items.push({ seq: e.seq, group: gi, at: cursor + start * scale, dur: dur * scale, kind: info.kind, params: info.params, info: true });
      if (start === t && e.type !== 'cast' && e.type !== 'round_start') t += STAGGER[variant];
      end = Math.max(end, start + dur);
    }
    cursor += end * scale;
  });
  return items;
}

/** Gesamtdauer eines Plans in ms. */
export function planDuration(items: PlaybackItem[]): number {
  return items.reduce((m, i) => Math.max(m, i.at + i.dur), 0);
}
