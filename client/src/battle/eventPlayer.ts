// Ereignis-Abspieler: wandelt Serverereignisse (combat_events) in einen zeitlich geplanten Ablauf. Reine Planung,
// keine Phaser-Aufrufe. Der Client erfindet keine Ereignisse und keine Werte: jede Zahl und jeder Text stammt aus der
// Payload. Jedes Ereignis erzeugt mindestens ein informationstragendes Element (number, status_icon, banner), das auf
// allen Grafikprofilen gleich bleibt; nur die Effekte der Choreografie werden nach Profil und Bewegung gefiltert.
import { reportClientError } from '../net/clientErrors';
import type { GraphicsProfile } from '../state/graphicsProfile';
import { FALLBACK_KEY, PROFILE_RANK, REACTION_PREFIX, stepWhen, type Choreography, type Step, type StepKind } from './vfx/choreography';
import type { CombatEvent, CombatView } from './types';
import { reactionLabel, schoolLabel, statusHeals, statusLabel } from './labels';
import { applyBossCue, bossCueOf, bossHold, type BossShown } from './bossStaging';

export type PlaybackSpeed = 1 | 2 | 'short';

export interface PlaybackContext {
  speed: PlaybackSpeed;
  profile: GraphicsProfile;
  reducedMotion: boolean;
  choreos: Map<string, Choreography>;
  /**
   * Anzeigenamen der Zauber (CombatView.cards und CombatView.spellNames). Ohne Eintrag erscheint nie der Rohschlüssel,
   * sondern „Zauber“ (eigene Figur) bzw. „Gegnerzauber“.
   */
  spellNames?: Readonly<Record<string, string>>;
  /** Slot der eigenen Figur (CombatView.you.slot) für die Ersatzbezeichnung unbekannter Zauber. */
  youSlot?: number | null;
  /** Meldung für unbekannte Ereignistypen; Standard: Fehlerprotokoll des Clients. */
  onUnknownEvent?: (event: CombatEvent) => void;
  /**
   * Bossstand vor der Wiedergabe (bossStaging.ts, nur im Bosskampf mit Bossbühne): Ereignisse des Bosses tragen dann
   * ihren Hinweis in `params.boss` am ersten Informationselement, Zwischenspiele verlängern die Wiedergabe, und das
   * Phasenbanner zeichnet die Bossbühne selbst (`params.staged`; der DOM-Spiegel bekommt den Text trotzdem).
   */
  boss?: BossShown | null;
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

const MOTION_KINDS: ReadonlySet<StepKind> = new Set<StepKind>(['shake', 'slowmo', 'camera_zoom', 'camera_focus', 'camera_path']);

const reportedUnknown = new Set<string>();

/** Meldet einen unbekannten Ereignistyp ins Fehlerprotokoll – je Typ nur einmal je Sitzung (Neuplanung wiederholt nicht). */
export function reportUnknownEvent(event: CombatEvent): void {
  const type = String(event.type).slice(0, 64);
  if (reportedUnknown.has(type)) return;
  reportedUnknown.add(type);
  void reportClientError({ kind: 'scene', asset: `combat_event:${type}`, message: 'Unbekannter Ereignistyp' });
}

/** Nur für Tests: vergisst die schon gemeldeten Typen. */
export function resetUnknownEventReports(): void {
  reportedUnknown.clear();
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
/** Eigener Eintrag einer festen Tabelle; Prototyp-Schlüssel („constructor“, „__proto__“) zählen nicht. */
const own = (table: Readonly<Record<string, string>>, key: string | null): string | null =>
  key !== null && Object.hasOwn(table, key) ? (table[key] as string) : null;

const MISS_REASONS: Record<string, string> = {
  roll: 'Verfehlt', no_target: 'Kein Ziel', insufficient_essence: 'Zu wenig Essenz', insufficient_mana: 'Zu wenig Mana', invalid_card: 'Ungültige Karte',
};
const RESIST_REASONS: Record<string, string> = { immune: 'Immun', depth_guard: 'Wirkung verworfen' };
const CANCEL_REASONS: Record<string, string> = {
  source_defeated: 'Angriff abgebrochen: Wirker gefallen', stunned: 'Angriff abgebrochen: betäubt', phase_change: 'Angriff abgebrochen: Phasenwechsel',
  not_castable: 'Angriff abgebrochen: nicht ausführbar',
};
const RESULT_TEXT: Record<string, string> = { victory: 'Sieg', defeat: 'Niederlage', fled: 'Geflohen', aborted: 'Kampf abgebrochen' };

interface Info { kind: 'number' | 'status_icon' | 'banner'; params: Record<string, unknown> }

/** Anzeigename eines Zaubers: Name aus den Serverdaten, sonst eine deutsche Ersatzbezeichnung, nie der Rohschlüssel. */
export function spellLabel(spell: string | null, actor: number | null, names: Readonly<Record<string, string>>, youSlot: number | null | undefined): string {
  const name = own(names, spell);
  if (name !== null) return name;
  return actor !== null && youSlot !== undefined && youSlot !== null && actor !== youSlot ? 'Gegnerzauber' : 'Zauber';
}

/**
 * Anzeigenamen aller Zauber, die der Server nennt: Handkarten (`cards`) und Zauber aus Ereignissen (`spellNames`).
 * Nur eigene, nichtleere Zeichenketten; eine leere PHP-Tabelle (`[]`) zählt als keine.
 */
export function spellNamesOf(view: Pick<CombatView, 'cards' | 'spellNames'> | null | undefined): Record<string, string> {
  const names: Record<string, string> = {};
  const extra: unknown = view?.spellNames;
  if (extra && typeof extra === 'object' && !Array.isArray(extra)) {
    for (const [k, v] of Object.entries(extra)) if (typeof v === 'string' && v !== '') names[k] = v;
  }
  for (const c of Object.values(view?.cards ?? {})) if (typeof c?.name === 'string' && c.name !== '') names[c.key] = c.name;
  return names;
}

const essenceText = (n: number): string => `${n < 0 ? '−' : '+'}${Math.abs(n)} Essenz`;
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** Text eines Status-Ticks: Wirkung aus der Payload (Betäubung setzt aus, Dauer geändert), sonst der Statusname. */
function tickText(p: Record<string, unknown>): string {
  const effect = str(p.effect);
  if (effect === 'skip_action') return `${statusLabel(str(p.key))}: setzt aus`;
  const delta = num(p.delta);
  if (effect === 'modify_duration' && delta !== null) {
    const side = str(p.side) === 'buff' ? 'Stärkungen' : 'Schwächungen';
    return `${side} ${delta < 0 ? '−' : '+'}${plural(Math.abs(delta), 'Runde', 'Runden')}`;
  }
  return statusLabel(str(p.key));
}

/**
 * Profilunabhängige Darstellung eines Ereignisses (mindestens ein Element); null nur für unbekannte Typen.
 * `params.feedback` benennt die Art der Treffer-Rückmeldung (feedback.ts, DOM-Spiegel `data-feedback`).
 */
function infoFor(e: CombatEvent, names: Readonly<Record<string, string>>, youSlot: number | null | undefined): Info[] | null {
  const p = e.payload ?? {};
  const target = num(p.target);
  const slot = num(p.slot);
  const school = str(p.school);
  const signed = (n: number | null, sign: string) => (n === null ? '' : `${sign}${n}`);
  const one = (kind: Info['kind'], params: Record<string, unknown>): Info[] => [{ kind, params }];
  switch (e.type) {
    case 'round_start': return one('banner', { text: `Runde ${num(p.round) ?? e.round}` });
    case 'essence_gain': {
      const amount = num(p.amount);
      return one('number', { slot, text: amount === null ? 'Essenz' : essenceText(amount), amount, tone: 'essence', feedback: amount !== null && amount < 0 ? 'essence_loss' : 'essence_gain' });
    }
    case 'draw': return one('banner', { slot, text: `${plural(num(p.count) ?? 1, 'Karte', 'Karten')} gezogen`, draw: true });
    case 'mercy_draw': return one('banner', { slot, text: 'Notkarte gezogen', draw: true });
    case 'exchange': return one('banner', { slot, text: 'Karte getauscht' });
    case 'cast': {
      const spell = str(p.spell);
      const actor = num(p.actor);
      const out: Info[] = [{ kind: 'banner', params: { slot: actor, spell, school, text: spellLabel(spell, actor, names, youSlot) } }];
      const paid = num(p.essence);
      if (paid !== null && paid > 0) out.push({ kind: 'number', params: { slot: actor, text: essenceText(-paid), amount: -paid, tone: 'essence', feedback: 'essence_spend' } });
      return out;
    }
    case 'hit': return one('number', { slot: target, text: 'Treffer', tone: 'hit', feedback: 'hit' });
    case 'miss': return one('number', { slot: target ?? num(p.actor), text: own(MISS_REASONS, str(p.reason) ?? 'roll') ?? 'Verfehlt', tone: 'miss', feedback: 'miss' });
    case 'crit': return one('number', { slot: target, text: 'Kritisch!', tone: 'crit', feedback: 'crit' });
    case 'damage': {
      const crit = p.crit === true;
      return one('number', { slot: target, text: signed(num(p.amount), '−'), amount: num(p.amount), hp: num(p.hp), school, crit, tone: crit ? 'crit' : 'damage', feedback: 'damage' });
    }
    case 'heal': return one('number', { slot: target, text: signed(num(p.amount), '+'), amount: num(p.amount), hp: num(p.hp), tone: 'heal', feedback: 'heal' });
    case 'absorb': return one('number', { slot: target, text: `Absorbiert ${num(p.amount) ?? ''}`.trim(), amount: num(p.amount), key: str(p.key), tone: 'absorb', feedback: 'absorb' });
    case 'shield_break': return one('number', { slot: target, text: 'Schild gebrochen', key: str(p.key), tone: 'break', feedback: 'shield_break' });
    case 'status_add': {
      const stacks = num(p.stacks);
      return one('status_icon', { slot: target, key: str(p.key), label: `${statusLabel(str(p.key))}${stacks !== null && stacks > 1 ? ` ×${stacks}` : ''}`, turns: num(p.turns), stacks, school, change: 'add', feedback: 'status_add' });
    }
    case 'status_tick': {
      // Ticks mit Betrag (Verbrennung, Gift, Fluch, Zeitrunen, Regeneration) tragen `amount` und `hp` wie damage/heal.
      const amount = num(p.amount), key = str(p.key);
      if (amount !== null) {
        const heal = statusHeals(key);
        return one('number', {
          slot: target, text: signed(amount, heal ? '+' : '−'), amount, hp: num(p.hp), status: key, school, tone: heal ? 'heal' : 'damage', feedback: heal ? 'heal' : 'damage', tick: true,
        });
      }
      return one('status_icon', { slot: target, key: str(p.key), label: tickText(p), effect: str(p.effect), delta: num(p.delta), change: 'tick', feedback: 'status_tick' });
    }
    case 'status_expire': return one('status_icon', { slot: target, key: str(p.key), label: statusLabel(str(p.key)), reason: str(p.reason), change: 'expire', feedback: 'status_expire' });
    case 'status_resist': {
      const reason = str(p.reason);
      return one('number', { slot: target, status: str(p.status), text: own(RESIST_REASONS, reason) ?? 'Wirkung verworfen', tone: 'resist', feedback: reason === 'immune' ? 'immune' : 'resist' });
    }
    case 'reaction': return one('banner', { slot: target, key: str(p.key), text: `Reaktion: ${reactionLabel(str(p.key))}` });
    case 'summon': return one('banner', { slot, text: `${str(p.name) ?? 'Beschwörung'} erscheint` });
    case 'phase_change': return one('banner', { slot, key: str(p.key), text: str(p.name) ?? `Phase ${num(p.to) ?? ''}`.trim() });
    case 'announce': {
      // Runenschild des Bosses (Mechanik mit Schule aus der Payload) und Urteil mit Rundenzähler (inRounds).
      if (str(p.mechanic) === 'rune_shield' && school !== null) {
        return one('banner', { slot: num(p.actor), mechanic: 'rune_shield', school, text: `Runenschild: ${schoolLabel(school)}` });
      }
      const what = str(p.spell) ?? str(p.mechanic);
      const name = own(names, what);
      const inRounds = num(p.inRounds);
      const when = inRounds === null ? '' : inRounds <= 0 ? ' – diese Runde' : ` – in ${plural(inRounds, 'Runde', 'Runden')}`;
      return one('banner', { slot: num(p.actor), spell: str(p.spell), inRounds, text: `Ankündigung${name === null ? '' : `: ${name}`}${when}` });
    }
    case 'announce_cancel': return one('banner', { slot: num(p.source), text: own(CANCEL_REASONS, str(p.reason)) ?? 'Angriff abgebrochen' });
    case 'defeat': return one('banner', { slot, text: str(p.reason) === 'bound' ? 'Zerfällt' : 'Besiegt', anchored: true });
    case 'flee': return one('banner', { slot, text: 'Flucht' });
    case 'pause': return one('banner', { text: 'Kampf pausiert' });
    case 'resume': return one('banner', { text: 'Kampf fortgesetzt' });
    case 'timeout': return one('banner', { text: 'Zeit abgelaufen: Runde ausgesetzt' });
    case 'result': return one('banner', { text: own(RESULT_TEXT, str(p.result)) ?? 'Kampfende', result: str(p.result) });
    case 'reward': return one('banner', { text: 'Belohnung', xp: num(p.xp), gold: num(p.gold) });
    default: return null;
  }
}

export function stepVisible(step: Step, ctx: Pick<PlaybackContext, 'profile' | 'reducedMotion'>): boolean {
  if (ctx.reducedMotion && MOTION_KINDS.has(step.kind)) return false;
  return step.minProfile === undefined || PROFILE_RANK[ctx.profile] >= PROFILE_RANK[step.minProfile];
}

const INFO_DUR = { full: { number: 900, status_icon: 900, banner: 1200 }, short: { number: 500, status_icon: 500, banner: 700 } } as const;
/** Abstand der Rückmeldungen eines Ereignisses; exportiert für die Bossbühne (Zeit bis zum nächsten Element). */
export const STAGGER = { full: 150, short: 80 } as const;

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
  let boss = ctx.boss ?? null;

  groupEvents(events).forEach((group, gi) => {
    const cast = group.find((e) => e.type === 'cast');
    const spell = cast === undefined ? null : str(cast.payload?.spell);
    const choreo = cast === undefined ? undefined : ((spell !== null ? ctx.choreos.get(spell) : undefined) ?? ctx.choreos.get(FALLBACK_KEY));
    // Abschnitt des Zaubers: bis zur ersten Reaktion (deren Folgen gehören zur Reaktionsinszenierung).
    const firstReaction = group.findIndex((e) => e.type === 'reaction');
    const castSection = firstReaction < 0 ? group : group.slice(0, firstReaction);
    const steps = (choreo?.[variant] ?? []).filter((s) => stepVisible(s, ctx) && whenMet(s, castSection));
    let end = 0;
    let impact = 0;
    let impactFound = false;
    for (const s of steps) {
      end = Math.max(end, s.at + s.dur);
      if (s.kind === 'wait_for_event' && !impactFound) { impact = s.at; impactFound = true; }
      items.push({ seq: (cast ?? group[0])?.seq ?? 0, group: gi, at: cursor + s.at * scale, dur: s.dur * scale, kind: s.kind, params: s.params, info: false });
    }
    let t = impact;
    group.forEach((e, ei) => {
      let infos = infoFor(e, names, ctx.youSlot);
      if (infos === null) {
        (ctx.onUnknownEvent ?? reportUnknownEvent)(e);
        infos = [{ kind: 'banner', params: { text: 'Unbekanntes Ereignis', type: String(e.type).slice(0, 64) } }];
      }
      // Elementarreaktion: eigene Inszenierung ab ihrem Platz in der Folge; ihre Folgen (Schaden, Ausbreitung,
      // Betäubung, Dauern) erscheinen erst mit ihrem Treffermoment. Ohne Datei nur das Banner.
      let reactionImpact: number | null = null;
      if (e.type === 'reaction') {
        const rc = ctx.choreos.get(`${REACTION_PREFIX}${str(e.payload?.key) ?? ''}`);
        if (rc !== undefined) {
          const next = group.findIndex((x, xi) => xi > ei && x.type === 'reaction');
          const section = group.slice(ei + 1, next < 0 ? undefined : next);
          const rsteps = rc[variant].filter((s) => stepVisible(s, ctx) && whenMet(s, section));
          const start = t;
          let hit: number | null = null;
          for (const s of rsteps) {
            end = Math.max(end, start + s.at + s.dur);
            if (s.kind === 'wait_for_event' && hit === null) hit = s.at;
            items.push({ seq: e.seq, group: gi, at: cursor + (start + s.at) * scale, dur: s.dur * scale, kind: s.kind, params: s.params, info: false });
          }
          reactionImpact = start + (hit ?? 0);
        }
      }
      // Bossinszenierung: Hinweis am ersten Element, Zwischenspiel als Haltezeit danach.
      const cue = bossCueOf(e, boss);
      if (cue !== null && boss !== null) {
        boss = applyBossCue(boss, cue);
        infos = infos.map((info, i) => (i === 0 ? { ...info, params: { ...info.params, boss: cue, ...(cue.kind === 'phase' ? { staged: true } : {}) } } : info));
      }
      // Das Wirken (Name, Essenzverbrauch) steht am Gruppenanfang, alles andere hängt am Treffermoment.
      const head = e.type === 'cast' || e.type === 'round_start';
      for (const info of infos) {
        const dur = INFO_DUR[variant][info.kind];
        const start = head ? 0 : t;
        items.push({ seq: e.seq, group: gi, at: cursor + start * scale, dur: dur * scale, kind: info.kind, params: info.params, info: true });
        if (!head) t += STAGGER[variant];
        end = Math.max(end, start + dur);
      }
      const hold = bossHold(cue, variant === 'short');
      if (hold > 0) {
        const from = head ? 0 : t;
        if (!head) t += hold;
        end = Math.max(end, from + hold);
      }
      if (reactionImpact !== null) t = Math.max(t, reactionImpact);
    });
    cursor += end * scale;
  });
  return items;
}

/** Erfüllt der Abschnitt die Bedingung des Schritts (`params.when`)? Ohne Bedingung immer. */
function whenMet(step: Step, section: readonly CombatEvent[]): boolean {
  const w = stepWhen(step);
  if (w === null) return true;
  return section.some((e) => e.type === w.event
    && (w.key === undefined || e.payload?.key === w.key)
    && (w.reason === undefined || e.payload?.reason === w.reason)
    && (w.effect === undefined || e.payload?.effect === w.effect)
    && (w.side === undefined || e.payload?.side === w.side));
}

/** Gesamtdauer eines Plans in ms. */
export function planDuration(items: PlaybackItem[]): number {
  return items.reduce((m, i) => Math.max(m, i.at + i.dur), 0);
}
