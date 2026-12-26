import { create } from 'zustand';
import { ApiError } from '../net/api';
import type { CardDef, CombatEvent, CombatUi, CombatView } from './types';

interface CombatStore {
  view: CombatView | null;
  /** Noch nicht abgespielte Ereignisse, in Reihenfolge von `seq`. */
  queue: CombatEvent[];
  /** Höchste `seq`, die der Client je übernommen hat (Grundlage für `GET state?since=`). */
  lastSeq: number;
  ui: CombatUi;
  selectedCard: string | null;
  selectedTarget: number | null;
  setUi: (ui: CombatUi) => void;
  selectCard: (id: string | null) => void;
  selectTarget: (slot: number | null) => void;
  /** Spieler bestätigt „Wirken“: wartet auf die Serverantwort. */
  confirm: () => void;
  applyResponse: (v: CombatView) => void;
  /** Übernimmt `error.details.state` einer abgelehnten Anfrage (409 stale_state u. a.). true, wenn ein Zustand vorlag. */
  applyError: (e: unknown) => boolean;
  dequeue: (n: number) => void;
  reset: () => void;
}

const initial = { view: null, queue: [], lastSeq: 0, ui: 'idle' as CombatUi, selectedCard: null, selectedTarget: null };

export const useCombat = create<CombatStore>((set, get) => ({
  ...initial,
  setUi: (ui) => set({ ui }),
  selectCard: (selectedCard) => set({ selectedCard }),
  selectTarget: (selectedTarget) => set({ selectedTarget }),
  confirm: () => set((s) => (s.ui === 'choosing' && s.selectedCard !== null ? { ui: 'confirming' } : {})),
  applyResponse: (v) =>
    set((s) => {
      const sameCombat = s.view !== null && s.view.combatRef === v.combatRef;
      const lastSeq = sameCombat ? s.lastSeq : 0;
      const fresh = (v.events ?? []).filter((e) => e.seq > lastSeq);
      const newest = fresh.reduce((m, e) => Math.max(m, e.seq), lastSeq);
      // Deltas (`since`) tragen keine Kartendefinitionen: die bekannten bleiben erhalten.
      const cards: Record<string, CardDef> | undefined = v.cards ?? (sameCombat ? s.view?.cards : undefined);
      const view: CombatView = cards ? { ...v, cards } : v;
      let ui = s.ui;
      if (!sameCombat) ui = 'entering';
      else if (ui === 'confirming') ui = 'resolving';
      const keepSelection = sameCombat && ui !== 'resolving';
      return {
        view,
        queue: sameCombat ? [...s.queue, ...fresh] : fresh,
        lastSeq: newest,
        ui,
        selectedCard: keepSelection ? s.selectedCard : null,
        selectedTarget: keepSelection ? s.selectedTarget : null,
      };
    }),
  applyError: (e) => {
    if (!(e instanceof ApiError)) return false;
    const state = e.details.state;
    if (typeof state !== 'object' || state === null) return false;
    const before = get();
    const wasConfirming = before.ui === 'confirming';
    const queued = before.queue.length;
    get().applyResponse(state as CombatView);
    const after = get();
    // Abgelehnte Aktion: ohne verpasste Ereignisse und ohne Ende zurück zur Auswahl, sonst erst abspielen.
    if (wasConfirming && after.queue.length === queued && after.view?.result === undefined) set({ ui: 'choosing' });
    return true;
  },
  dequeue: (n) => set((s) => ({ queue: s.queue.slice(Math.max(0, n)) })),
  reset: () => set({ ...initial }),
}));
