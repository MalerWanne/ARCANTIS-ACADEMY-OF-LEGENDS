// Aktionen der Kampfoberfläche: bestätigen (Store), senden (combatApi, ein Idempotency-Key je Aktion samt
// Wiederholung), Antwort bzw. Fehlerzustand übernehmen. Der Client schickt nur Referenz, Runde, Version, Karte und
// Ziel – Kosten, Werte und Zufall entscheidet der Server.
import { ApiError } from '../net/api';
import { playCue } from '../audio/combatAudio';
import { combatApi } from './combatApi';
import { useCombat, type PendingAction } from './combatStore';
import type { CombatView } from './types';

const NETWORK_TEXT = 'Keine Verbindung zum Server. Bitte versuche es noch einmal.';

async function run(kind: PendingAction, send: (v: CombatView) => Promise<CombatView>): Promise<boolean> {
  const store = useCombat.getState();
  const view = store.view;
  if (!view || !store.confirm(kind)) return false;
  playCue('ui.confirm');
  if (kind === 'cast') playCue('ui.essence_spend');
  try {
    const res = await send(view);
    useCombat.getState().applyActionResponse(res);
    return true;
  } catch (e) {
    if (useCombat.getState().applyError(e)) return false;
    useCombat.getState().failAction(e instanceof ApiError && !e.isNetwork ? e.message : NETWORK_TEXT);
    return false;
  }
}

const turn = (v: CombatView) => ({ combatRef: v.combatRef, round: v.round ?? 0, expectedVersion: v.stateVersion ?? 0 });

export const combatActions = {
  /** Gewählte Karte wirken; `targetSlot` nur bei Gegner-/Verbündetenzaubern (cardRules.castReadiness). */
  cast: (targetSlot: number | null) => {
    const card = useCombat.getState().selectedCard;
    return run('cast', (v) => combatApi.action({ ...turn(v), action: 'cast', cardInstance: card ?? '', ...(targetSlot !== null ? { targetSlot } : {}) }));
  },
  pass: () => run('pass', (v) => combatApi.action({ ...turn(v), action: 'pass' })),
  exchange: () => {
    const card = useCombat.getState().selectedCard;
    return run('exchange', (v) => combatApi.exchange({ ...turn(v), cardInstance: card ?? '' }));
  },
  flee: () => run('flee', (v) => combatApi.flee({ combatRef: v.combatRef, expectedVersion: v.stateVersion ?? 0 })),
  resume: () => run('resume', (v) => combatApi.resume(v.combatRef)),
};
