import { describe, expect, it } from 'vitest';
import { StepRunner, castsOf, type StepHost } from './stepRunner';
import type { PlaybackItem } from './eventPlayer';

function host() {
  const calls: string[] = [];
  const h: StepHost = {
    slotPoint: (slot) => (slot >= 0 && slot < 4 ? { x: slot * 100, y: 50 } : null),
    floatText: (at, text, tone) => calls.push(`float ${at.x} ${text} ${tone}`),
    banner: (text) => calls.push(`banner ${text}`),
    ring: (at) => calls.push(`ring ${at.x}`),
    projectile: (a, b) => calls.push(`projectile ${a.x}->${b.x}`),
    flash: () => calls.push('flash'),
    shake: () => calls.push('shake'),
    darken: () => calls.push('darken'),
    hitReact: (slot) => calls.push(`hit ${slot}`),
    wait: (ms) => { calls.push(`wait ${ms}`); return Promise.resolve(); },
  };
  return { h, calls };
}

const item = (kind: PlaybackItem['kind'], params: Record<string, unknown>, seq = 1, dur = 300): PlaybackItem => ({ seq, group: 0, at: 0, dur, kind, params, info: kind === 'number' || kind === 'banner' || kind === 'status_icon' });

describe('StepRunner', () => {
  it('Zahl erscheint über dem Ziel mit dem Text der Payload und wartet die Dauer ab', async () => {
    const { h, calls } = host();
    await new StepRunner(h, { cameraShake: true }).run(item('number', { slot: 1, text: '−12', tone: 'damage' }));
    expect(calls).toEqual(['float 100 −12 damage', 'wait 300']);
  });

  it('Statussymbol zeigt den deutschen Namen', async () => {
    const { h, calls } = host();
    await new StepRunner(h, { cameraShake: true }).run(item('status_icon', { slot: 1, key: 'burn', label: 'Verbrennung', change: 'add' }));
    expect(calls[0]).toBe('float 100 + Verbrennung status');
  });

  it('Zahl ohne bekannten Platz geht nicht verloren: sie erscheint als Banner', async () => {
    const { h, calls } = host();
    await new StepRunner(h, { cameraShake: true }).run(item('number', { slot: 9, text: 'Verfehlt', tone: 'miss' }));
    expect(calls[0]).toBe('banner Verfehlt');
  });

  it('Choreografieschritte nutzen Wirker und Ziel des Casts', async () => {
    const { h, calls } = host();
    const r = new StepRunner(h, { cameraShake: true });
    r.setCasts(castsOf([{ seq: 5, type: 'cast', payload: { actor: 0, target: 2 } }]));
    await r.run(item('projectile', {}, 5));
    await r.run(item('hit_react', {}, 5));
    await r.run(item('rune_circle', { scale: 1 }, 5));
    expect(calls.filter((c) => !c.startsWith('wait'))).toEqual(['projectile 0->200', 'hit 2', 'ring 0']);
  });

  it('Kamerawackeln nur, wenn das Profil es erlaubt', async () => {
    const off = host();
    await new StepRunner(off.h, { cameraShake: false }).run(item('shake', { intensity: 0.01 }));
    expect(off.calls).toEqual(['wait 300']);
    const on = host();
    await new StepRunner(on.h, { cameraShake: true }).run(item('shake', { intensity: 0.01 }));
    expect(on.calls[0]).toBe('shake');
  });

  it('ein Zeichenfehler hält den Ablauf nicht an', async () => {
    const { h, calls } = host();
    h.banner = () => { throw new Error('kaputt'); };
    await expect(new StepRunner(h, { cameraShake: true }).run(item('banner', { text: 'Runde 2' }))).resolves.toBeUndefined();
    expect(calls).toEqual(['wait 300']);
  });
});
