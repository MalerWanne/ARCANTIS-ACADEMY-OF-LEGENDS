// Ladeaufgaben mit Zeitlimit, einer automatischen Wiederholung und Gesamtlimit. Kein Laden darf in einem
// endlos schwarzen Bildschirm enden: kritische Fehler werden als LoadFailure geworfen (→ Fehlerseite),
// entbehrliche Aufgaben werden gesammelt und gemeldet (Ersatzgrafik).

/** Zeitlimit je Asset (ein Versuch). */
export const ASSET_TIMEOUT_MS = 15_000;
/** Zeitlimit für den gesamten Ladevorgang. */
export const TOTAL_TIMEOUT_MS = 60_000;
/** Automatische Wiederholungen je Asset. */
export const LOAD_RETRIES = 1;

/** scene: Spielgrafik ließ sich nicht starten (Szenenaufbau warf, kein WebGL) – Szenen-Wächter im WorldScreen. */
export type LoadFailureKind = 'timeout' | 'http' | 'decode' | 'scene';

const KINDS: readonly LoadFailureKind[] = ['timeout', 'http', 'decode', 'scene'];

/** Endgültig gescheiterte Ladeaufgabe. */
export class LoadFailure extends Error {
  constructor(
    public readonly label: string,
    public readonly kind: LoadFailureKind,
    public readonly attempts: number,
    message?: string,
  ) {
    super(message ?? `${label}: ${kind}`);
    this.name = 'LoadFailure';
  }
}

/** Fehlerart eines beliebigen Fehlers: eigene Angabe (`kind`), JSON-/Formatfehler → decode, sonst http. */
export function failureKind(e: unknown): LoadFailureKind {
  if (e instanceof LoadFailure) return e.kind;
  const kind = (e as { kind?: unknown } | null)?.kind;
  if (typeof kind === 'string' && (KINDS as readonly string[]).includes(kind)) return kind as LoadFailureKind;
  if (e instanceof SyntaxError) return 'decode';
  if ((e as { code?: unknown } | null)?.code === 'bad_response') return 'decode';
  return 'http';
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Ein Versuch mit Zeitlimit; die hängende Aufgabe selbst läuft weiter, ihr Ergebnis wird verworfen. */
function attemptOnce<T>(task: () => Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error(`Zeitlimit ${timeoutMs} ms überschritten`), { kind: 'timeout' })), timeoutMs);
    let started: Promise<T>;
    try {
      started = task();
    } catch (e) {
      clearTimeout(timer);
      reject(e);
      return;
    }
    started.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e: unknown) => { clearTimeout(timer); reject(e); },
    );
  });
}

async function withRetries<T>(task: () => Promise<T>, opts: { timeoutMs: number; retries: number; label: string }, onAttempt?: (n: number) => void): Promise<T> {
  const max = 1 + Math.max(0, Math.floor(opts.retries));
  let last: unknown = null;
  for (let n = 1; n <= max; n++) {
    onAttempt?.(n);
    try {
      return await attemptOnce(task, opts.timeoutMs);
    } catch (e) {
      last = e;
    }
  }
  throw new LoadFailure(opts.label, failureKind(last), max, errorText(last));
}

/**
 * Führt eine Ladeaufgabe mit Zeitlimit je Versuch aus und wiederholt sie bei Fehler oder Zeitüberschreitung
 * `retries`-mal. Wirft danach `LoadFailure { label, kind, attempts }` (kind des letzten Versuchs).
 */
export function loadWithTimeout<T>(task: () => Promise<T>, opts: { timeoutMs: number; retries: number; label: string }): Promise<T> {
  return withRetries(task, opts);
}

export interface LoadItem {
  /** Asset-Schlüssel für Fehlerseite und Fehlerprotokoll, z. B. „phaser“, „world/desk.webp“. */
  label: string;
  run: () => Promise<unknown>;
  /** Standard: ASSET_TIMEOUT_MS bzw. assetTimeoutMs des Plans. */
  timeoutMs?: number;
  /** Standard: LOAD_RETRIES. */
  retries?: number;
}

export interface LoadPlanResult {
  /** Labels der gescheiterten optionalen Aufgaben (Ersatzgrafik aktiv). */
  failedOptional: string[];
  /** Dieselben Fehler mit Art und Versuchen – für das Fehlerprotokoll. */
  optionalFailures: LoadFailure[];
}

/**
 * Lädt kritische und optionale Aufgaben parallel. Fortschritt = tatsächlich abgeschlossene Aufgaben
 * (gescheiterte optionale zählen als abgeschlossen). Kritischer Fehler oder überschrittenes Gesamtlimit bei noch
 * offener kritischer Aufgabe → wirft LoadFailure; optionale Fehler werden gesammelt. Sind beim Gesamtlimit nur noch
 * optionale Aufgaben offen, gelten sie als gescheitert (timeout) und der Plan endet regulär (Ersatzgrafik, Spec 6.4).
 */
export function runLoadPlan(
  plan: { critical: LoadItem[]; optional: LoadItem[] },
  onProgress: (done: number, total: number) => void,
  opts: { totalTimeoutMs: number; assetTimeoutMs?: number },
): Promise<LoadPlanResult> {
  const items = [...plan.critical.map((item) => ({ item, critical: true })), ...plan.optional.map((item) => ({ item, critical: false }))];
  const total = items.length;
  const attempts = new Map<string, number>();
  const pending = new Set<string>(items.map(({ item }) => item.label));
  const failures: LoadFailure[] = [];
  let done = 0;
  let finished = false;
  onProgress(0, total);
  if (total === 0) return Promise.resolve({ failedOptional: [], optionalFailures: [] });

  return new Promise<LoadPlanResult>((resolve, reject) => {
    const finish = (fn: () => void) => {
      if (finished) return;
      finished = true;
      clearTimeout(deadline);
      fn();
    };
    const deadline = setTimeout(() => {
      const message = `Gesamtzeit ${Math.round(opts.totalTimeoutMs)} ms überschritten`;
      // Gesamtlimit mit offener kritischer Aufgabe → Fehlerseite (die erste offene kritische benennen).
      const openCritical = items.find(({ item, critical }) => critical && pending.has(item.label));
      if (openCritical) {
        const label = openCritical.item.label;
        finish(() => reject(new LoadFailure(label, 'timeout', attempts.get(label) ?? 1, message)));
        return;
      }
      // Nur noch optionale Aufgaben offen → Ersatzgrafik und weiter (Spec 6.4); sie gelten als gescheitert.
      finish(() => {
        for (const { item } of items) {
          if (!pending.has(item.label)) continue;
          pending.delete(item.label);
          failures.push(new LoadFailure(item.label, 'timeout', attempts.get(item.label) ?? 1, message));
        }
        onProgress(total, total);
        resolve({ failedOptional: failures.map((f) => f.label), optionalFailures: failures });
      });
    }, opts.totalTimeoutMs);
    const step = () => {
      if (finished) return;
      done++;
      onProgress(done, total);
      if (done === total) finish(() => resolve({ failedOptional: failures.map((f) => f.label), optionalFailures: failures }));
    };
    for (const { item, critical } of items) {
      const run = withRetries(item.run, {
        timeoutMs: item.timeoutMs ?? opts.assetTimeoutMs ?? ASSET_TIMEOUT_MS,
        retries: item.retries ?? LOAD_RETRIES,
        label: item.label,
      }, (n) => attempts.set(item.label, n));
      run.then(
        () => { pending.delete(item.label); step(); },
        (e: unknown) => {
          pending.delete(item.label);
          const failure = e instanceof LoadFailure ? e : new LoadFailure(item.label, failureKind(e), attempts.get(item.label) ?? 1, errorText(e));
          if (critical) { finish(() => reject(failure)); return; }
          if (!finished) failures.push(failure);
          step();
        },
      );
    }
  });
}

/**
 * Zeitlimits mit Testparameter `?loadTimeout=<ms>`: darf die Grenzen nur verkürzen (Minimum aus Standard und
 * Parameter), nie verlängern oder abschalten. Ungültige Werte werden ignoriert.
 */
export function loadTimeouts(search: string): { assetMs: number; totalMs: number } {
  const raw = new URLSearchParams(search).get('loadTimeout') ?? '';
  const ms = /^\d{1,9}$/.test(raw) ? Number(raw) : 0;
  if (!(ms > 0)) return { assetMs: ASSET_TIMEOUT_MS, totalMs: TOTAL_TIMEOUT_MS };
  return { assetMs: Math.min(ASSET_TIMEOUT_MS, ms), totalMs: Math.min(TOTAL_TIMEOUT_MS, ms) };
}
