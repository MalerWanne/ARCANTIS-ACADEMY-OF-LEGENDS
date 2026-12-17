import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ASSET_TIMEOUT_MS, LoadFailure, TOTAL_TIMEOUT_MS, failureKind, loadTimeouts, loadWithTimeout, runLoadPlan, type LoadItem } from './loadTasks';

/** Nie erfüllte Aufgabe (hängende Anfrage). */
const hang = () => new Promise<never>(() => undefined);

/** Fängt die Ablehnung sofort ab, damit Fake-Timer sie nicht als unbehandelt melden. */
function settle<T>(p: Promise<T>): { result: () => { ok: true; value: T } | { ok: false; error: unknown } | null } {
  let r: { ok: true; value: T } | { ok: false; error: unknown } | null = null;
  p.then((value) => { r = { ok: true, value }; }, (error: unknown) => { r = { ok: false, error }; });
  return { result: () => r };
}

describe('loadWithTimeout', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('Grenzwerte: 15 s je Asset, 60 s gesamt', () => {
    expect(ASSET_TIMEOUT_MS).toBe(15_000);
    expect(TOTAL_TIMEOUT_MS).toBe(60_000);
  });

  it('liefert das Ergebnis einer rechtzeitigen Aufgabe', async () => {
    await expect(loadWithTimeout(() => Promise.resolve(7), { timeoutMs: 1000, retries: 1, label: 'x' })).resolves.toBe(7);
  });

  it('Zeitlimit greift erst nach timeoutMs; mit einer Wiederholung nach 2 × timeoutMs', async () => {
    const task = vi.fn(hang);
    const s = settle(loadWithTimeout(task, { timeoutMs: 15_000, retries: 1, label: 'phaser' }));
    await vi.advanceTimersByTimeAsync(14_999);
    expect(s.result()).toBeNull();
    expect(task).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(task, 'Wiederholung gestartet').toHaveBeenCalledTimes(2);
    expect(s.result()).toBeNull();
    await vi.advanceTimersByTimeAsync(15_000);
    const r = s.result();
    expect(r?.ok).toBe(false);
    const err = (r as { error: unknown }).error;
    expect(err).toBeInstanceOf(LoadFailure);
    expect(err).toMatchObject({ label: 'phaser', kind: 'timeout', attempts: 2 });
  });

  it('wiederholt genau einmal und gibt dann auf', async () => {
    const task = vi.fn(() => Promise.reject(new Error('404')));
    await expect(loadWithTimeout(task, { timeoutMs: 1000, retries: 1, label: 'karte' })).rejects.toMatchObject({ label: 'karte', kind: 'http', attempts: 2 });
    expect(task).toHaveBeenCalledTimes(2);
  });

  it('Erfolg im zweiten Versuch zählt als Erfolg', async () => {
    let n = 0;
    const task = vi.fn(() => (++n === 1 ? Promise.reject(new Error('kurz weg')) : Promise.resolve('ok')));
    await expect(loadWithTimeout(task, { timeoutMs: 1000, retries: 1, label: 'x' })).resolves.toBe('ok');
    expect(task).toHaveBeenCalledTimes(2);
  });

  it('retries 0: kein zweiter Versuch', async () => {
    const task = vi.fn(() => Promise.reject(new Error('weg')));
    await expect(loadWithTimeout(task, { timeoutMs: 1000, retries: 0, label: 'x' })).rejects.toMatchObject({ attempts: 1 });
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('übernimmt die Fehlerart des letzten Versuchs (decode)', async () => {
    const task = () => Promise.reject(new SyntaxError('Unexpected token <'));
    await expect(loadWithTimeout(task, { timeoutMs: 1000, retries: 1, label: 'manifest' })).rejects.toMatchObject({ kind: 'decode' });
  });
});

describe('failureKind', () => {
  it('ordnet Fehler den drei Arten zu', () => {
    expect(failureKind(new LoadFailure('a', 'timeout', 1))).toBe('timeout');
    expect(failureKind(new SyntaxError('json'))).toBe('decode');
    expect(failureKind(Object.assign(new Error('bild'), { kind: 'decode' }))).toBe('decode');
    expect(failureKind(new TypeError('Failed to fetch'))).toBe('http');
    expect(failureKind('irgendwas')).toBe('http');
  });
});

describe('runLoadPlan', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const ok = (label: string, ms = 0): LoadItem => ({ label, run: () => (ms ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve()) });
  const bad = (label: string): LoadItem => ({ label, run: () => Promise.reject(new Error(`${label} 404`)) });

  it('Fortschritt zählt tatsächlich abgeschlossene Aufgaben (auch fehlgeschlagene optionale)', async () => {
    const seen: [number, number][] = [];
    const p = runLoadPlan(
      { critical: [ok('figur', 100), ok('karte', 300)], optional: [bad('prop'), ok('npc', 200)] },
      (done, total) => seen.push([done, total]),
      { totalTimeoutMs: 60_000 },
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(seen[0]).toEqual([0, 4]);
    // prop scheitert zweimal (eine Wiederholung) und zählt dann als erledigt.
    expect(seen.at(-1)).toEqual([1, 4]);
    await vi.advanceTimersByTimeAsync(100);
    expect(seen.at(-1)).toEqual([2, 4]);
    await vi.advanceTimersByTimeAsync(100);
    expect(seen.at(-1)).toEqual([3, 4]);
    await vi.advanceTimersByTimeAsync(100);
    expect(seen.at(-1)).toEqual([4, 4]);
    const res = await p;
    expect(res.failedOptional).toEqual(['prop']);
    expect(res.optionalFailures[0]).toMatchObject({ label: 'prop', kind: 'http', attempts: 2 });
    // Kein Rücksprung und kein künstlicher Zwischenstand.
    expect(seen.map(([d]) => d)).toEqual([0, 1, 2, 3, 4]);
  });

  it('optionale Fehler brechen nicht ab', async () => {
    const res = await runLoadPlan({ critical: [ok('figur')], optional: [bad('a'), bad('b')] }, () => undefined, { totalTimeoutMs: 60_000 });
    expect(res.failedOptional.sort()).toEqual(['a', 'b']);
  });

  it('kritischer Fehler wirft LoadFailure mit Label', async () => {
    const p = runLoadPlan({ critical: [ok('figur', 50), bad('karte')], optional: [] }, () => undefined, { totalTimeoutMs: 60_000 });
    await expect(p).rejects.toMatchObject({ label: 'karte', kind: 'http', attempts: 2 });
  });

  it('Gesamtlimit 60 s: wirft auch, wenn jede Aufgabe für sich noch im Zeitlimit wäre', async () => {
    // Vier nacheinander scheiternde Versuche à 15 s wären 60 s + Wiederholung; das Gesamtlimit greift vorher.
    const slow: LoadItem = { label: 'phaser', run: hang, timeoutMs: 50_000, retries: 1 };
    const s = settle(runLoadPlan({ critical: [slow], optional: [] }, () => undefined, { totalTimeoutMs: TOTAL_TIMEOUT_MS }));
    await vi.advanceTimersByTimeAsync(59_999);
    expect(s.result()).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    const r = s.result();
    expect(r?.ok).toBe(false);
    expect((r as { error: unknown }).error).toMatchObject({ kind: 'timeout', label: 'phaser' });
  });

  it('hängende Aufgabe: je Asset 15 s, eine Wiederholung → Fehler nach 30 s', async () => {
    const s = settle(runLoadPlan({ critical: [{ label: 'phaser', run: hang }], optional: [] }, () => undefined, { totalTimeoutMs: 60_000 }));
    await vi.advanceTimersByTimeAsync(29_999);
    expect(s.result()).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect((s.result() as { error: unknown }).error).toMatchObject({ label: 'phaser', kind: 'timeout', attempts: 2 });
  });

  it('hängende optionale Aufgabe hält den Plan nicht über ihr Zeitlimit auf', async () => {
    const s = settle(runLoadPlan({ critical: [ok('figur')], optional: [{ label: 'prop', run: hang }] }, () => undefined, { totalTimeoutMs: 60_000 }));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(s.result()).toEqual({ ok: true, value: expect.objectContaining({ failedOptional: ['prop'] }) });
  });

  it('Gesamtlimit, nur optionale offen: Ersatzgrafik statt Fehlerseite (Spec 6.4)', async () => {
    // Kritisches nach 1 s fertig; optionales Asset hängt mit großzügigem Einzellimit über das Gesamtlimit hinaus.
    const seen: [number, number][] = [];
    const slowOptional: LoadItem = { label: 'world/prop.webp', run: hang, timeoutMs: 50_000, retries: 1 };
    const s = settle(runLoadPlan({ critical: [ok('figur', 1000)], optional: [slowOptional, ok('npc')] }, (d, t) => seen.push([d, t]), { totalTimeoutMs: TOTAL_TIMEOUT_MS }));
    await vi.advanceTimersByTimeAsync(59_999);
    expect(s.result()).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    const r = s.result();
    expect(r?.ok).toBe(true);
    const value = (r as { value: { failedOptional: string[]; optionalFailures: LoadFailure[] } }).value;
    expect(value.failedOptional).toEqual(['world/prop.webp']);
    expect(value.optionalFailures[0]).toBeInstanceOf(LoadFailure);
    expect(value.optionalFailures[0]).toMatchObject({ label: 'world/prop.webp', kind: 'timeout', attempts: 2 }); // 2. Versuch lief seit 50 s
    // Fortschritt endet bei 100 %.
    expect(seen.at(-1)).toEqual([3, 3]);
  });

  it('Gesamtlimit mit kritischer und optionaler Aufgabe offen: Fehlerseite benennt die kritische', async () => {
    const s = settle(runLoadPlan(
      { critical: [{ label: 'karte', run: hang, timeoutMs: 50_000 }], optional: [{ label: 'world/prop.webp', run: hang, timeoutMs: 50_000 }] },
      () => undefined,
      { totalTimeoutMs: TOTAL_TIMEOUT_MS },
    ));
    await vi.advanceTimersByTimeAsync(TOTAL_TIMEOUT_MS);
    const r = s.result();
    expect(r?.ok).toBe(false);
    expect((r as { error: unknown }).error).toMatchObject({ label: 'karte', kind: 'timeout' });
  });

  it('leerer Plan meldet 0/0 und endet sofort', async () => {
    const seen: [number, number][] = [];
    await expect(runLoadPlan({ critical: [], optional: [] }, (d, t) => seen.push([d, t]), { totalTimeoutMs: 1000 })).resolves.toEqual({ failedOptional: [], optionalFailures: [] });
    expect(seen).toEqual([[0, 0]]);
  });
});

describe('loadTimeouts (?loadTimeout=)', () => {
  it('Standard ohne Parameter', () => {
    expect(loadTimeouts('')).toEqual({ assetMs: 15_000, totalMs: 60_000 });
  });
  it('darf nur verkürzen', () => {
    expect(loadTimeouts('?loadTimeout=3000')).toEqual({ assetMs: 3000, totalMs: 3000 });
    expect(loadTimeouts('?loadTimeout=20000')).toEqual({ assetMs: 15_000, totalMs: 20_000 });
    expect(loadTimeouts('?loadTimeout=999999')).toEqual({ assetMs: 15_000, totalMs: 60_000 });
  });
  it('ignoriert ungültige, null und negative Werte (kein Abschalten)', () => {
    for (const v of ['0', '-5', 'abc', 'Infinity', '1e9', '']) {
      expect(loadTimeouts(`?loadTimeout=${v}`)).toEqual({ assetMs: 15_000, totalMs: 60_000 });
    }
  });
});

describe('runTasks (Startbildschirm)', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('hängende Startaufgabe blockiert den Titel nicht: spätestens nach dem Gesamtlimit 100 %', async () => {
    const { runTasks } = await import('../preload');
    const seen: [number, number][] = [];
    const p = runTasks([() => Promise.resolve(), hang, () => Promise.reject(new Error('404'))], (d, t) => seen.push([d, t]));
    await vi.advanceTimersByTimeAsync(0);
    expect(seen.at(-1)).toEqual([2, 3]);
    await vi.advanceTimersByTimeAsync(TOTAL_TIMEOUT_MS);
    await p;
    expect(seen.at(-1)).toEqual([3, 3]);
  });
});
