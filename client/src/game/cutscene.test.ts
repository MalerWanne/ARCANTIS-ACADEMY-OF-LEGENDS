import { describe, expect, it, vi } from 'vitest';
import { ARRIVAL, ARRIVAL_FACADE, ARRIVAL_ENTRANCE, arrivalSteps, runCutscene, type CutStep, type CutsceneHost } from './cutscene';
import { MAPS, NPCS } from './content';

/** Szene zum Testen: jeder Schritt erfüllt sich erst, wenn der Test ihn freigibt. */
function fakeHost() {
  const played: CutStep['kind'][] = [];
  let release: (() => void) | null = null;
  const cancel = vi.fn<() => void>();
  const host: CutsceneHost & { cancel: typeof cancel } = {
    play: (step) => { played.push(step.kind); return new Promise<void>((r) => { release = r; }); },
    cancel,
  };
  return { host, played, next: () => { const r = release; release = null; r?.(); } };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('Ankunftssequenz', () => {
  it('hat die festgelegte Reihenfolge', () => {
    expect(ARRIVAL.map((s) => s.kind)).toEqual(['fade', 'particles', 'portal', 'pan', 'pan', 'appear', 'dialogue']);
    expect(ARRIVAL[3]!.to).toEqual(ARRIVAL_FACADE);
    expect(ARRIVAL[4]!.to).toEqual(ARRIVAL_ENTRANCE);
    expect(ARRIVAL.every((s) => s.ms >= 0)).toBe(true);
  });

  it('Kameraziele liegen auf dem Akademieplatz bei Fassade und Eingang; Vaelorian steht vor dem Ankunftspunkt', () => {
    const plaza = MAPS['arcantis.plaza']!;
    const facade = plaza.props.find((p) => p.name === 'entrance_facade')!;
    expect(Math.abs(ARRIVAL_FACADE.x - (facade.x + facade.w / 2))).toBeLessThanOrEqual(1);
    expect(Math.abs(ARRIVAL_FACADE.y - (facade.y + facade.h / 2))).toBeLessThanOrEqual(1);
    const door = plaza.portals.find((p) => p.name === 'to_entrance')!;
    expect(Math.hypot(ARRIVAL_ENTRANCE.x - (door.x + door.w / 2), ARRIVAL_ENTRANCE.y - (door.y + door.h / 2))).toBeLessThan(2);
    const spawn = plaza.spawns.arrival!;
    expect(spawn).toBeDefined();
    const v = NPCS.find((n) => n.key === 'vaelorian')!;
    expect(v.map).toBe('arcantis.plaza');
    // Gesprächsreichweite des Servers (WorldService::TALK_RANGE = 2,2): der Dialog startet ohne Laufen.
    expect(Math.hypot(v.x - spawn.x, v.y - spawn.y)).toBeLessThanOrEqual(2.2);
    // Vaelorian steht zwischen Ankunftspunkt und Eingang.
    expect(Math.hypot(v.x - ARRIVAL_ENTRANCE.x, v.y - ARRIVAL_ENTRANCE.y)).toBeLessThan(Math.hypot(spawn.x - ARRIVAL_ENTRANCE.x, spawn.y - ARRIVAL_ENTRANCE.y));
  });

  it('reduzierte Bewegung: ohne Partikel und Kamerafahrten, Dialog bleibt', () => {
    const kinds = arrivalSteps(true).map((s) => s.kind);
    expect(kinds).not.toContain('particles');
    expect(kinds).not.toContain('pan');
    expect(kinds.at(-1)).toBe('dialogue');
    expect(kinds).toContain('appear');
    expect(arrivalSteps(false)).toEqual(ARRIVAL);
  });

  it('spielt alle Schritte nacheinander und meldet genau einmal „completed“', async () => {
    const { host, played, next } = fakeHost();
    const onDone = vi.fn();
    const run = runCutscene(host, ARRIVAL, onDone, new AbortController().signal);
    for (let i = 0; i < ARRIVAL.length; i++) { await tick(); next(); }
    await run;
    expect(played).toEqual(ARRIVAL.map((s) => s.kind));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith('completed');
    expect(host.cancel).not.toHaveBeenCalled();
  });

  it('Abbruch über das Signal ruft onDone genau einmal und räumt die Szene auf', async () => {
    const { host, played } = fakeHost();
    const onDone = vi.fn();
    const ctrl = new AbortController();
    const run = runCutscene(host, ARRIVAL, onDone, ctrl.signal);
    await tick();
    ctrl.abort();
    ctrl.abort();
    await run;
    await tick();
    expect(played).toEqual(['fade']);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith('aborted');
    expect(host.cancel).toHaveBeenCalledTimes(1);
  });

  it('schon abgebrochenes Signal: kein Schritt, onDone einmal', async () => {
    const { host, played } = fakeHost();
    const onDone = vi.fn();
    const ctrl = new AbortController();
    ctrl.abort();
    await runCutscene(host, ARRIVAL, onDone, ctrl.signal);
    expect(played).toEqual([]);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith('aborted');
  });

  it('wirft das Aufräumen (cancel), kommt onDone trotzdem genau einmal', async () => {
    const onDone = vi.fn();
    const ctrl = new AbortController();
    const host: CutsceneHost = { play: () => new Promise<void>(() => undefined), cancel: () => { throw new Error('Szene schon weg'); } };
    const run = runCutscene(host, ARRIVAL, onDone, ctrl.signal);
    await tick();
    ctrl.abort();
    await expect(run).resolves.toBeUndefined();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith('aborted');
    // Auch bei schon abgebrochenem Signal.
    const onDone2 = vi.fn();
    await expect(runCutscene(host, ARRIVAL, onDone2, ctrl.signal)).resolves.toBeUndefined();
    expect(onDone2).toHaveBeenCalledTimes(1);
  });

  it('Fehler in einem Schritt beendet die Sequenz als abgebrochen (einmal)', async () => {
    const onDone = vi.fn();
    const host: CutsceneHost = { play: () => Promise.reject(new Error('Szene weg')), cancel: vi.fn<() => void>() };
    await runCutscene(host, ARRIVAL, onDone, new AbortController().signal);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith('aborted');
  });
});
