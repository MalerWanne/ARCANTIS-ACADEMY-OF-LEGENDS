import { api, ApiError } from '../net/api';
import type { ActionRequest, CombatView, ExchangeRequest, NoCombat } from './types';

/** Wartezeiten vor Wiederholung 1–3 nach Netzfehler (Spec: 0,5 / 1 / 2 s). */
export const RETRY_DELAYS_MS = [500, 1000, 2000] as const;

/** UUID v4 in Kleinbuchstaben (der Server verlangt dieses Format). */
export function uuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') crypto.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = ((b[6] ?? 0) & 0x0f) | 0x40;
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Schreibender Aufruf: ein Schlüssel je logischer Aktion, bei Netzfehler bis zu 3 Wiederholungen mit demselben
 * Schlüssel (der Server liefert dann die gespeicherte Antwort statt die Wirkung zu wiederholen).
 */
async function write<T>(path: string, body: unknown): Promise<T> {
  const key = uuidV4();
  for (let attempt = 0; ; attempt++) {
    try {
      return await api<T>('POST', path, body, undefined, { 'Idempotency-Key': key });
    } catch (e) {
      if (!(e instanceof ApiError) || !e.isNetwork || attempt >= RETRY_DELAYS_MS.length) throw e;
      await sleep(RETRY_DELAYS_MS[attempt] ?? 0);
    }
  }
}

export const combatApi = {
  start: (spawnKey: string) => write<CombatView>('/combat/start', { spawnKey }),
  action: (a: ActionRequest) => write<CombatView>('/combat/action', a),
  exchange: (a: ExchangeRequest) => write<CombatView>('/combat/exchange', a),
  /** Sofortige Flucht (eigener Endpunkt, ohne Rundenprüfung; Body laut API.md `{ combatRef, expectedVersion }`). */
  flee: (a: { combatRef: string; expectedVersion: number }) => write<CombatView>('/combat/flee', a),
  resume: (combatRef: string) => write<CombatView>('/combat/resume', { combatRef }),
  abandon: (combatRef: string) => write<CombatView>('/combat/abandon', { combatRef }),
  /** Rein lesend; ohne Kampf `{ inCombat: false }`. */
  state: (since?: number) => api<CombatView | NoCombat>('GET', `/combat/state${since ? `?since=${since}` : ''}`),
};
