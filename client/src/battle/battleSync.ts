// Abgleich des Kampfes mit dem Server nach einer Unterbrechung (M3-C Task 26): App im Hintergrund
// (visibilitychange), Verbindung weg und wieder da. Der Client holt nur, was der Server sagt – GET combat/state mit
// `since` (verpasste Ereignisse) – und zeigt danach genau diesen Stand. Er erfindet nichts: ein beschädigter Kampf
// (`invalid`) öffnet den Notausgang erst auf diese Antwort hin, ein vom Server beendeter Kampf (`inCombat: false`) den
// neutralen Abschluss.
import { ApiError } from '../net/api';
import { combatApi } from './combatApi';
import { useCombat } from './combatStore';
import type { CombatView } from './types';

export type SyncOutcome =
  /** Zustand übernommen (ggf. mit verpassten Ereignissen in der Warteschlange). */
  | 'synced'
  /** Server meldet den Kampf als nicht ladbar → Notausgang (markInvalid). */
  | 'invalid'
  /** Server führt keinen Kampf mehr → neutraler Abschluss (endOnServer). */
  | 'ended'
  /** Keine Verbindung: später erneut. */
  | 'offline'
  /** Nichts zu tun (kein Kampf, Ergebnis steht, eigene Anfrage unterwegs). */
  | 'skipped'
  /** Andere Ablehnung (z. B. abgemeldet); die Meldung steht in `error`. */
  | 'error';

/** Läuft gerade ein Abgleich? Zweite Anstöße (Sichtbarkeit + Verbindung gleichzeitig) warten auf denselben. */
let running: Promise<SyncOutcome> | null = null;

/**
 * GET combat/state?since=<lastSeq> und übernehmen. Nicht während einer eigenen Anfrage (`confirming`: deren Antwort bzw.
 * Wiederholung mit demselben Idempotency-Key bringt den Stand) und nicht nach dem Ergebnis.
 */
export function resyncCombat(): Promise<SyncOutcome> {
  running ??= (async () => {
    try {
      return await syncOnce();
    } finally {
      running = null;
    }
  })();
  return running;
}

async function syncOnce(): Promise<SyncOutcome> {
  const before = useCombat.getState();
  if (!before.view || before.ui === 'idle' || before.ui === 'leaving' || before.ui === 'result' || before.ui === 'confirming') return 'skipped';
  const ref = before.view.combatRef;
  let res: CombatView | { inCombat: false; combatRef?: undefined };
  try {
    res = await combatApi.state(before.lastSeq > 0 ? before.lastSeq : undefined);
  } catch (e) {
    if (e instanceof ApiError && e.isNetwork) return 'offline';
    useCombat.getState().failAction(e instanceof Error ? e.message : 'Der Kampf konnte nicht abgeglichen werden.');
    return 'error';
  }
  const now = useCombat.getState();
  // Während des Wartens hat eine eigene Aktion begonnen oder der Kampf endete: deren Antwort gilt.
  if (now.view?.combatRef !== ref || now.ui === 'confirming' || now.ui === 'result' || now.ui === 'leaving' || now.ui === 'idle') return 'skipped';
  if (!res.inCombat) { now.endOnServer(); return 'ended'; }
  if (res.invalid) { now.markInvalid(res.combatRef); return 'invalid'; }
  now.applyResponse(res);
  // Eine Meldung von vor dem Abgleich (meist „Keine Verbindung …“) ist überholt: der Stand kommt jetzt vom Server.
  useCombat.getState().clearError();
  return 'synced';
}

/** Nur für Tests. */
export function resetBattleSync(): void {
  running = null;
}
