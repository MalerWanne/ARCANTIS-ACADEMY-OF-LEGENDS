import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, onRewardsGranted } from './api';

const respond = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

afterEach(() => { vi.unstubAllGlobals(); });

describe('ausstehende Belohnung in Antworten (E1, Task 25)', () => {
  it('meldet rewardsGranted aus jeder erfolgreichen Antwort genau einmal', async () => {
    const granted = { combatRefs: ['r'], xp: 9, gold: 3, unlocked: [], levelUp: false, milestones: [] };
    vi.stubGlobal('fetch', respond(200, { ok: true, data: { position: {}, rewardsGranted: granted } }));
    const seen = vi.fn();
    const off = onRewardsGranted(seen);
    await api('GET', '/world/state');
    off();
    await api('GET', '/world/state');
    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen).toHaveBeenCalledWith(granted);
  });

  it('auch aus einer Ablehnung mit Zustand (details.state), aber nie ohne Meldung', async () => {
    const seen = vi.fn();
    const off = onRewardsGranted(seen);
    vi.stubGlobal('fetch', respond(409, { ok: false, error: { code: 'stale', message: 'x', details: { state: { rewardsGranted: { xp: 1, gold: 0 } } } } }));
    await expect(api('GET', '/combat/state')).rejects.toThrow();
    vi.stubGlobal('fetch', respond(200, { ok: true, data: { position: {} } }));
    await api('GET', '/world/state');
    off();
    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen).toHaveBeenCalledWith({ xp: 1, gold: 0 });
  });
});
