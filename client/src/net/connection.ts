// Verbindungszustand zum Spielserver (M3-C Task 26): eine Quelle für die Anzeige in Welt und Arena. „Offline“ meldet
// api() bei einem Netzfehler (onConnectionChange) und der Browser (Ereignis `offline`); „wieder da“ jede erfolgreiche
// Antwort. Solange offline, prüft eine Wiederverbindung mit exponentiellem Backoff (reconnect.ts) GET status – ohne
// Spielwirkung. Wer nach der Wiederverbindung etwas abgleichen muss (Kampf: GET combat/state?since), hört auf
// `restoredAt`.
import { create } from 'zustand';
import { Api, onConnectionChange } from './api';
import { backoffDelay } from './reconnect';

interface ConnectionStore {
  online: boolean;
  /** Sekunden bis zum nächsten Verbindungsversuch (nur offline). */
  retryIn: number;
  /** Zeitpunkt (performance.now) der letzten Wiederverbindung; null = noch keine. */
  restoredAt: number | null;
  /**
   * Die Arena zeigt den Zustand selbst (BattleHud, kompakt neben dem Hinweis): dann kein zweites Banner oben über dem
   * Rundentimer. Zähler, weil mehrere Stellen unterdrücken können.
   */
  suppressBanner: number;
  setSuppressed: (delta: 1 | -1) => void;
}

export const useConnection = create<ConnectionStore>((set) => ({
  online: true, retryIn: 0, restoredAt: null, suppressBanner: 0,
  setSuppressed: (delta) => set((s) => ({ suppressBanner: Math.max(0, s.suppressBanner + delta) })),
}));

let started = false;
let attempt = 0;
let timer = 0;
let countdown = 0;

function stopRetry(): void {
  window.clearTimeout(timer);
  window.clearInterval(countdown);
  timer = 0;
  countdown = 0;
}

function scheduleRetry(): void {
  stopRetry();
  const delay = backoffDelay(attempt++);
  let left = Math.ceil(delay / 1000);
  useConnection.setState({ retryIn: left });
  countdown = window.setInterval(() => { left = Math.max(0, left - 1); useConnection.setState({ retryIn: left }); }, 1000);
  timer = window.setTimeout(() => {
    window.clearInterval(countdown);
    // Erfolg meldet api() selbst (notify(true) → setOnline); ein Fehlschlag plant den nächsten Versuch.
    Api.status().catch(() => { if (!useConnection.getState().online) scheduleRetry(); });
  }, delay);
}

function setOnline(online: boolean): void {
  const was = useConnection.getState().online;
  if (online === was) return;
  if (online) {
    stopRetry();
    attempt = 0;
    useConnection.setState({ online: true, retryIn: 0, restoredAt: performance.now() });
  } else {
    useConnection.setState({ online: false });
    scheduleRetry();
  }
}

/** Einmal beim Start der App: Netzmeldungen von api() und dem Browser verfolgen. */
export function startConnectionWatch(): () => void {
  if (started) return () => undefined;
  started = true;
  const off = onConnectionChange(setOnline);
  const onOffline = () => setOnline(false);
  // Der Browser meldet „online“ nur als Hinweis: erst eine echte Antwort des Servers gilt als wiederverbunden.
  const onOnline = () => { if (!useConnection.getState().online) { stopRetry(); attempt = 0; scheduleRetryNow(); } };
  window.addEventListener('offline', onOffline);
  window.addEventListener('online', onOnline);
  return () => {
    off();
    window.removeEventListener('offline', onOffline);
    window.removeEventListener('online', onOnline);
    stopRetry();
    started = false;
  };
}

function scheduleRetryNow(): void {
  Api.status().catch(() => { if (!useConnection.getState().online) scheduleRetry(); });
}

/** Nur für Tests. */
export function resetConnection(): void {
  stopRetry();
  attempt = 0;
  started = false;
  useConnection.setState({ online: true, retryIn: 0, restoredAt: null, suppressBanner: 0 });
}
