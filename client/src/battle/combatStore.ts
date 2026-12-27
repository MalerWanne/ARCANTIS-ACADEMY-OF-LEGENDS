import { create } from 'zustand';
import { ApiError } from '../net/api';
import { applyBossCue, bossBefore, bossCueOf, bossShownOf, type BossShown } from './bossStaging';
import type { CardDef, CombatEvent, CombatParticipant, CombatUi, CombatView } from './types';

/** Was der Spieler gerade an den Server geschickt hat. */
export type PendingAction = 'cast' | 'pass' | 'flee' | 'exchange' | 'resume';

interface CombatStore {
  view: CombatView | null;
  /**
   * Angezeigter Stand für HUD und Hand: folgt `view` erst, wenn die Ereignisse bis dorthin abgespielt sind
   * (playbackDone). So springen LP-Leisten und Hand nicht vor der Choreografie auf den neuen Wert.
   */
  shown: CombatView | null;
  /**
   * Angezeigter Bossstand (bossStaging.ts) zu `shown`: Phase, Runenschild, Urteil, stehende Kristalle. Folgt den
   * Bossereignissen der Wiedergabe (markPlayed) und nach der Wiedergabe CombatView.boss. null = kein Bosskampf.
   */
  boss: BossShown | null;
  /** Noch nicht abgespielte Ereignisse, in Reihenfolge von `seq`. */
  queue: CombatEvent[];
  /** Höchste `seq`, die der Client je übernommen hat (Grundlage für `GET state?since=`). */
  lastSeq: number;
  ui: CombatUi;
  /**
   * Die Wiedergabe hat das letzte eigene Ziehen (draw/mercy_draw) erreicht: die Hand zeigt schon den neuen Stand
   * (`view.you.hand`) und fährt ein, bevor der Zug ganz abgespielt ist (nicht wählbar bis `choosing`).
   */
  handRevealed: boolean;
  selectedCard: string | null;
  selectedTarget: number | null;
  pending: PendingAction | null;
  /** Meldung der letzten gescheiterten Aktion (Servertext oder Netzfehler); nur Anzeige. */
  error: string | null;
  setUi: (ui: CombatUi) => void;
  selectCard: (id: string | null) => void;
  selectTarget: (slot: number | null) => void;
  /**
   * Spieler bestätigt eine Aktion: nur aus `choosing`; Wirken und Tauschen brauchen eine gewählte Karte, Aussetzen,
   * Flucht und Fortsetzen nicht. true = ui `confirming`, die Anfrage darf raus.
   */
  confirm: (kind?: PendingAction) => boolean;
  /** Übernimmt einen Zustand (Start, Wiedereinstieg, `since`-Delta). Ändert `confirming` nicht. */
  applyResponse: (v: CombatView) => void;
  /** Antwort auf die eigene Aktion: Zustand übernehmen, dann `resolving` (die Szene spielt die Ereignisse ab). */
  applyActionResponse: (v: CombatView) => void;
  /** Übernimmt `error.details.state` einer abgelehnten Anfrage (409 stale_state u. a.). true, wenn ein Zustand vorlag. */
  applyError: (e: unknown) => boolean;
  /** Aktion ohne Zustand gescheitert (Netz, 5xx): zurück zur Auswahl mit Meldung. */
  failAction: (message: string) => void;
  dequeue: (n: number) => void;
  /** Zieh-Ereignis der eigenen Figur abgespielt: Hand nach Serverstand zeigen (siehe handRevealed). */
  revealHand: () => void;
  /** Die Szene hat `n` Ereignisse abgespielt: anzeigen, was der Server sagt, und weiter zu Auswahl bzw. Ergebnis. */
  playbackDone: (n: number) => void;
  /**
   * Die Wiedergabe hat das Ereignis `seq` (aus `queue`) erreicht: trägt es einen LP-Stand (damage, heal, status_tick
   * mit `target` und `hp`), zeigt `shown` ihn sofort – HUD-Leiste und Namensschild der Arena laufen gleich. Der Wert
   * stammt unverändert aus der Payload des Serverereignisses; der Client rechnet nichts. Ebenso die Statuschips:
   * `status_add` setzt den Status mit `turns`/`stacks` aus der Payload, `shield_break` und `status_expire` nehmen ihn weg
   * (sonst stünde z. B. „Schild“ nach dem Bruch noch bis zum Ende der Wiedergabe im HUD).
   */
  markPlayed: (seq: number) => void;
  clearError: () => void;
  /**
   * Der Server meldet den laufenden Kampf als nicht ladbar (GET state `invalid: true`): Referenz für den Notausgang
   * (Entscheidung E2). Der Dialog erscheint nur auf diese Serverantwort hin; null = kein beschädigter Kampf bekannt.
   */
  invalidRef: string | null;
  markInvalid: (combatRef: string) => void;
  clearInvalid: () => void;
  /**
   * Der Server führt keinen Kampf mehr (GET state `inCombat: false`, z. B. von der Wiederherstellung beendet, während der
   * Client offline war): Ergebnis unbekannt, also kein Sieg-/Niederlagebildschirm, sondern der neutrale Abschluss.
   */
  endedOnServer: boolean;
  endOnServer: () => void;
  reset: () => void;
}

const initial = {
  view: null, shown: null, boss: null as BossShown | null, queue: [], lastSeq: 0, ui: 'idle' as CombatUi, handRevealed: false, selectedCard: null, selectedTarget: null,
  pending: null as PendingAction | null, error: null as string | null, invalidRef: null as string | null, endedOnServer: false,
};

const asNames = (v: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, n] of Object.entries(v)) if (typeof n === 'string') out[k] = n;
  return out;
};

/** Ereignisse, die einen Statuschip setzen (status_add) oder wegnehmen. */
const STATUS_EVENTS: ReadonlySet<string> = new Set(['status_add', 'shield_break', 'status_expire']);

/**
 * Bossereignis abgespielt: Bossstand fortschreiben; eine Beschwörung des Bosses erscheint mit Name und LP aus der
 * `summon`-Payload in `shown` (Stufe und Schule erst mit dem Serverstand nach der Wiedergabe), eine Niederlage
 * (Kristall zerfällt, Boss fällt) markiert den Teilnehmer als besiegt. null = kein Bossereignis.
 */
function playBoss(s: Pick<CombatStore, 'shown' | 'boss'>, e: CombatEvent): Partial<CombatStore> | null {
  const cue = bossCueOf(e, s.boss);
  if (!cue || !s.boss) return null;
  const boss = applyBossCue(s.boss, cue);
  if (!s.shown) return { boss };
  let participants = s.shown.participants ?? [];
  const p = e.payload ?? {};
  if (cue.kind === 'summon' && !participants.some((x) => x.slot === cue.slot)) {
    const hp = typeof p.hp === 'number' ? p.hp : 0, hpMax = typeof p.hpMax === 'number' ? p.hpMax : hp;
    const add: CombatParticipant = {
      slot: cue.slot, team: p.team === 'player' ? 'player' : 'enemy', kind: 'summon', name: cue.name ?? 'Beschwörung', school: '', level: 0,
      hp, hpMax, defeated: false, statuses: [], ...(cue.enemyKey ? { enemyKey: cue.enemyKey } : {}),
    };
    participants = [...participants, add];
  }
  if (cue.kind === 'crystal_down' || cue.kind === 'boss_defeat') {
    const slot = cue.kind === 'boss_defeat' ? s.boss.slot : cue.slot;
    participants = participants.map((x) => (x.slot === slot ? { ...x, hp: 0, defeated: true, statuses: [] } : x));
  }
  return { boss, shown: { ...s.shown, participants } };
}

/** LP-Stand (damage, heal, status_tick) und Statuschips aus der Payload eines abgespielten Ereignisses in `shown`. */
function playValues(s: Pick<CombatStore, 'shown'>, e: CombatEvent | undefined): Partial<CombatStore> {
  const slot = e?.payload?.target, value = e?.payload?.hp;
  if (s.shown && e && typeof slot === 'number' && STATUS_EVENTS.has(e.type)) {
    const key = e.payload?.key;
    if (typeof key !== 'string' || key === '') return {};
    const turns = e.payload?.turns, stacks = e.payload?.stacks;
    const add = e.type === 'status_add';
    if (add && (typeof turns !== 'number' || typeof stacks !== 'number')) return {};
    const participants = (s.shown.participants ?? []).map((p) => {
      if (p.slot !== slot) return p;
      const rest = p.statuses.filter((x) => x.key !== key);
      const at = p.statuses.findIndex((x) => x.key === key);
      if (!add) return at < 0 ? p : { ...p, statuses: rest };
      const next = { key, turns: turns as number, stacks: stacks as number };
      return { ...p, statuses: at < 0 ? [...p.statuses, next] : p.statuses.map((x) => (x.key === key ? next : x)) };
    });
    return { shown: { ...s.shown, participants } };
  }
  if (!s.shown || !e || !['damage', 'heal', 'status_tick'].includes(e.type)) return {};
  if (typeof slot !== 'number' || typeof value !== 'number' || !Number.isFinite(value)) return {};
  const participants = (s.shown.participants ?? []).map((p) => (p.slot === slot ? { ...p, hp: value } : p));
  const you = s.shown.you && s.shown.you.slot === slot ? { ...s.shown.you, hp: value } : s.shown.you;
  return { shown: { ...s.shown, participants, ...(you ? { you } : {}) } };
}

const inHand = (v: CombatView | null, id: string | null) => id !== null && (v?.you?.hand ?? []).some((c) => c.id === id);

export const useCombat = create<CombatStore>((set, get) => ({
  ...initial,
  setUi: (ui) => set({ ui }),
  selectCard: (selectedCard) => set({ selectedCard, selectedTarget: null }),
  selectTarget: (selectedTarget) => set({ selectedTarget }),
  confirm: (kind = 'cast') => {
    const s = get();
    if (s.ui !== 'choosing') return false;
    if ((kind === 'cast' || kind === 'exchange') && s.selectedCard === null) return false;
    set({ ui: 'confirming', pending: kind, error: null });
    return true;
  },
  applyResponse: (v) =>
    set((s) => {
      const sameCombat = s.view !== null && s.view.combatRef === v.combatRef;
      const lastSeq = sameCombat ? s.lastSeq : 0;
      const fresh = (v.events ?? []).filter((e) => e.seq > lastSeq);
      const newest = fresh.reduce((m, e) => Math.max(m, e.seq), lastSeq);
      // Deltas (`since`) tragen keine Kartendefinitionen: die bekannten bleiben erhalten.
      const cards: Record<string, CardDef> | undefined = v.cards ?? (sameCombat ? s.view?.cards : undefined);
      // Zaubernamen aus Ereignissen sammeln sich über Antworten hinweg (ein Delta nennt nur seine eigenen).
      const names = { ...(sameCombat ? asNames(s.view?.spellNames) : {}), ...asNames(v.spellNames) };
      // Beendeter Kampf ohne Sicht (CombatView::ended: inCombat false, status, result): bisherige Teilnehmer und Hand
      // bleiben stehen, damit der Abschluss (BattleEnd) über dem letzten bekannten Stand erscheint.
      const base = sameCombat && v.inCombat === false && s.view ? { ...s.view, ...v } : v;
      const view: CombatView = { ...base, ...(cards ? { cards } : {}), spellNames: names };
      if (!sameCombat) {
        return { ...initial, view, shown: view, boss: bossBefore(view, fresh), queue: fresh, lastSeq: newest, ui: 'entering' as CombatUi };
      }
      return { view, queue: [...s.queue, ...fresh], lastSeq: newest };
    }),
  applyActionResponse: (v) => {
    get().applyResponse(v);
    if (get().ui === 'confirming') set({ ui: 'resolving', pending: null, selectedCard: null, selectedTarget: null, handRevealed: false });
  },
  applyError: (e) => {
    if (!(e instanceof ApiError)) return false;
    const state = e.details.state;
    if (typeof state !== 'object' || state === null) return false;
    const before = get();
    const wasConfirming = before.ui === 'confirming';
    const queued = before.queue.length;
    get().applyResponse(state as CombatView);
    const after = get();
    if (!wasConfirming) return true;
    // Abgelehnte Aktion: ohne verpasste Ereignisse und ohne Ende zurück zur Auswahl, sonst erst abspielen.
    if (after.queue.length === queued && after.view?.result === undefined) {
      set({
        ui: 'choosing', pending: null, error: e.message, shown: after.view, boss: bossShownOf(after.view, after.boss),
        selectedCard: inHand(after.view, after.selectedCard) ? after.selectedCard : null,
      });
    } else {
      set({ ui: 'resolving', pending: null, error: e.message, selectedCard: null, selectedTarget: null });
    }
    return true;
  },
  failAction: (message) => set((s) => (s.ui === 'confirming' ? { ui: 'choosing', pending: null, error: message } : { error: message })),
  dequeue: (n) => set((s) => ({ queue: s.queue.slice(Math.max(0, n)) })),
  revealHand: () =>
    set((s) => {
      const hand = s.view?.you?.hand;
      if (!s.shown?.you || !hand || s.view?.result !== undefined) return {};
      return { handRevealed: true, shown: { ...s.shown, you: { ...s.shown.you, hand, deckCount: s.view?.you?.deckCount ?? s.shown.you.deckCount } } };
    }),
  playbackDone: (n) =>
    set((s) => {
      const queue = s.queue.slice(Math.max(0, n));
      const ended = s.view?.result !== undefined;
      let ui = s.ui;
      if (ended) ui = 'result';
      else if (queue.length === 0 && (ui === 'entering' || ui === 'resolving')) ui = 'choosing';
      // Während der Eröffnung eingetroffene Ereignisse (z. B. per `since`): weiter abspielen statt in `entering` zu
      // verharren – dort zeigt das HUD weder Hand noch Aktionen (Befund Task 10, behoben in Task 26).
      else if (queue.length > 0 && ui === 'entering') ui = 'resolving';
      return {
        queue, ui, shown: s.view, boss: bossShownOf(s.view, s.boss), handRevealed: false,
        selectedCard: inHand(s.view, s.selectedCard) ? s.selectedCard : null,
      };
    }),
  markPlayed: (seq) =>
    set((s0) => {
      const e = s0.queue.find((x) => x.seq === seq);
      const boss = e ? playBoss(s0, e) : null;
      const s = boss ? { ...s0, ...boss } : s0;
      return { ...(boss ?? {}), ...playValues(s, e) };
    }),
  clearError: () => set({ error: null }),
  markInvalid: (invalidRef) => set({ invalidRef }),
  clearInvalid: () => set({ invalidRef: null }),
  endOnServer: () => set((s) => (s.view ? { endedOnServer: true, ui: 'result' as CombatUi, queue: [], pending: null, shown: s.view } : {})),
  reset: () => set({ ...initial }),
}));
