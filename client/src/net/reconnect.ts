// Exponentielles Backoff für Wiederverbindungen (geteilt mit dem späteren Sync-Polling).
export function backoffDelay(attempt: number, baseMs = 1000, maxMs = 30000): number {
  const exp = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt));
  const jitter = exp * 0.2 * Math.random();
  return Math.round(exp - jitter);
}
