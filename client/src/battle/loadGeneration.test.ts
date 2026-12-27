import { describe, expect, it } from 'vitest';
import { LoadGeneration } from './loadGeneration';

describe('LoadGeneration (Kampfszene: veraltetes Laden verwerfen)', () => {
  it('nur das jüngste Zeichen ist aktuell', () => {
    const gen = new LoadGeneration();
    const a = gen.next();
    expect(gen.isCurrent(a)).toBe(true);
    const b = gen.next();
    expect(gen.isCurrent(a)).toBe(false);
    expect(gen.isCurrent(b)).toBe(true);
  });

  it('langsames Laden des ersten Kampfes endet nach dem zweiten: nur der zweite baut und meldet Fehlendes', async () => {
    const gen = new LoadGeneration();
    const built: string[] = [];
    let missing: string[] = [];
    let finishFirst: (v: string[]) => void = () => {};
    const first = new Promise<string[]>((r) => { finishFirst = r; });
    const run = (load: Promise<string[]>, name: string) => {
      const token = gen.next();
      return load.then((m) => gen.ifCurrent(token, () => { missing = m; built.push(name); }));
    };
    const p1 = run(first, 'kampf1');
    const p2 = run(Promise.resolve(['enemy.frostling']), 'kampf2');
    await p2;
    finishFirst(['arena.training']);
    await p1;
    expect(built).toEqual(['kampf2']);
    expect(missing).toEqual(['enemy.frostling']);
  });
});
