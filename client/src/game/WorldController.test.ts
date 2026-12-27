import { afterEach, describe, expect, it, vi } from 'vitest';
import { Api, type DiscoverResult, type WorldState } from '../net/api';
import { combatApi } from '../battle/combatApi';
import { useCombat } from '../battle/combatStore';
import { useWorld } from '../state/world';
import { WorldController } from './WorldController';
import type { SceneHandle } from './WorldScene';

const READING: DiscoverResult = {
  discovery: { key: 'plaza_fountain', title: 'Inschrift am Brunnenrand', text: 'Text', kind: 'inscription' },
  firstTime: true, count: 1,
};

function sceneStub(): SceneHandle {
  return {
    interact: vi.fn(), interactAt: vi.fn(), mark: vi.fn(), takeMove: vi.fn(() => null), setFrozen: vi.fn(),
  } as unknown as SceneHandle;
}

describe('WorldController: nie zwei Modale übereinander', () => {
  afterEach(() => { useWorld.getState().reset(); vi.restoreAllMocks(); });

  it('talk spricht nicht an, solange das Lesefenster offen ist', async () => {
    const talk = vi.spyOn(Api, 'worldTalk').mockResolvedValue({ dialogue: null } as never);
    const scene = sceneStub();
    const ctrl = new WorldController({ scene: () => scene, changeMap: vi.fn(), lost: vi.fn() });
    useWorld.getState().openReading(READING);
    await ctrl.talk('wenna');
    expect(talk).not.toHaveBeenCalled();
    expect(scene.setFrozen).not.toHaveBeenCalled();
    expect(useWorld.getState().reading).toEqual(READING);
  });

  it('discover öffnet kein Lesefenster über einem Dialog', async () => {
    const discover = vi.spyOn(Api, 'worldDiscover').mockResolvedValue(READING);
    const scene = sceneStub();
    const ctrl = new WorldController({ scene: () => scene, changeMap: vi.fn(), lost: vi.fn() });
    useWorld.getState().setDialogue({ npc: 'wenna' } as never);
    await ctrl.discover('plaza_fountain', { x: 14.5, y: 6.5 });
    expect(discover).not.toHaveBeenCalled();
    expect(useWorld.getState().reading).toBeNull();
  });
});

describe('WorldController: Kampf', () => {
  afterEach(() => { useWorld.getState().reset(); useCombat.getState().reset(); vi.restoreAllMocks(); });
  const enemy = { name: 'dummy_nw', key: 'training_dummy', x: 6.5, y: 6.5 } as never;
  const sceneWith = (map = 'arcantis.arena') => ({
    ...sceneStub(), position: vi.fn(() => ({ map, x: 7.5, y: 6.5, dir: 's' })), snap: vi.fn(), setEnemyCooldowns: vi.fn(),
  }) as unknown as SceneHandle & { snap: ReturnType<typeof vi.fn> };

  it('zweite Herausforderung (Doppelklick) startet keinen zweiten Kampf', async () => {
    const view = { inCombat: true, combatRef: '0b8f4f0e-6a57-4b43-9a53-1f0a8c1f7a11', status: 'active', events: [] };
    const start = vi.spyOn(combatApi, 'start').mockResolvedValue(view as never);
    const scene = sceneWith();
    const ctrl = new WorldController({ scene: () => scene, changeMap: vi.fn(), lost: vi.fn() });
    const enter = vi.fn((v) => useCombat.getState().applyResponse(v));
    await Promise.all([ctrl.challenge(enemy, enter), ctrl.challenge(enemy, enter)]);
    expect(start).toHaveBeenCalledTimes(1);
    expect(enter).toHaveBeenCalledTimes(1);
  });

  it('afterBattle übernimmt den Weltzustand und setzt die Figur auf die Serverposition', async () => {
    const state = { position: { map: 'arcantis.arena', x: 3, y: 4, dir: 'n' }, flags: [], tutorial: {} } as unknown as WorldState;
    vi.spyOn(Api, 'worldState').mockResolvedValue(state);
    const scene = sceneWith();
    const changeMap = vi.fn();
    const ctrl = new WorldController({ scene: () => scene, changeMap, lost: vi.fn() });
    await ctrl.afterBattle();
    expect(useWorld.getState().state).toBe(state);
    expect(scene.snap).toHaveBeenCalledWith(state.position);
    expect(changeMap).not.toHaveBeenCalled();
  });

  it('afterBattle auf einer anderen Karte (Niederlage → Spawn) wechselt die Karte', async () => {
    const state = { position: { map: 'arcantis.plaza', x: 3, y: 4, dir: 'n' }, flags: [], tutorial: {} } as unknown as WorldState;
    vi.spyOn(Api, 'worldState').mockResolvedValue(state);
    const scene = sceneWith();
    const changeMap = vi.fn();
    const ctrl = new WorldController({ scene: () => scene, changeMap, lost: vi.fn() });
    await ctrl.afterBattle();
    expect(changeMap).toHaveBeenCalledWith(state);
  });

  it('afterBattle übergibt die Abklingzeiten des Servers an die Szene (Task 25)', async () => {
    const state = { map: { key: 'arcantis.arena', name: 'Arena' }, position: { map: 'arcantis.arena', x: 3, y: 4, dir: 'n' }, flags: [], tutorial: {}, spawnCooldowns: { broom_ne: 30 } } as unknown as WorldState;
    vi.spyOn(Api, 'worldState').mockResolvedValue(state);
    vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const scene = sceneWith() as ReturnType<typeof sceneWith> & { setEnemyCooldowns: ReturnType<typeof vi.fn> };
    const ctrl = new WorldController({ scene: () => scene, changeMap: vi.fn(), lost: vi.fn() });
    await ctrl.afterBattle();
    expect(scene.setEnemyCooldowns).toHaveBeenCalledWith({ broom_ne: 1_030_000 });
    expect(useWorld.getState().cooldowns).toEqual({ map: 'arcantis.arena', until: { broom_ne: 1_030_000 } });
  });

  it('ausstehende Belohnung: afterBattle holt sie mit einem leeren Abgleich ab (E1)', async () => {
    const state = { map: { key: 'arcantis.arena', name: 'Arena' }, position: { map: 'arcantis.arena', x: 3, y: 4, dir: 'n' }, flags: [], tutorial: {}, rewardPending: true } as unknown as WorldState;
    vi.spyOn(Api, 'worldState').mockResolvedValue(state);
    const sync = vi.spyOn(Api, 'worldSync').mockResolvedValue({ position: state.position, corrected: false } as never);
    const scene = sceneWith();
    (scene as unknown as { takeMove: () => null }).takeMove = () => null;
    const ctrl = new WorldController({ scene: () => scene, changeMap: vi.fn(), lost: vi.fn() });
    await ctrl.afterBattle();
    expect(sync).toHaveBeenCalledWith({ map: 'arcantis.arena', path: [], dir: 's' });
  });

  it('ohne ausstehende Belohnung kein zusätzlicher Abgleich', async () => {
    const state = { map: { key: 'arcantis.arena', name: 'Arena' }, position: { map: 'arcantis.arena', x: 3, y: 4, dir: 'n' }, flags: [], tutorial: {}, rewardPending: false } as unknown as WorldState;
    vi.spyOn(Api, 'worldState').mockResolvedValue(state);
    const sync = vi.spyOn(Api, 'worldSync');
    const ctrl = new WorldController({ scene: () => sceneWith(), changeMap: vi.fn(), lost: vi.fn() });
    await ctrl.afterBattle();
    expect(sync).not.toHaveBeenCalled();
  });

  it('nach der Auszahlung zeigt die Anzeige Stufe, Werte und Gold laut Server (Fix-Runde 1)', async () => {
    const pos = { map: 'arcantis.arena', x: 3, y: 4, dir: 'n' };
    const before = { character: { id: 1, name: 'A', school: 'frost', level: 1, appearance: {} }, map: { key: 'arcantis.arena', name: 'Arena' }, position: pos, flags: [], tutorial: {}, stats: { xp: 99, xpNext: 100 }, gold: 0, rewardPending: true } as unknown as WorldState;
    const after = { ...before, character: { ...before.character, level: 2 }, stats: { xp: 101, xpNext: 250 }, gold: 6, rewardPending: false } as unknown as WorldState;
    const ws = vi.spyOn(Api, 'worldState').mockResolvedValueOnce(before).mockResolvedValueOnce(after);
    vi.spyOn(Api, 'worldSync').mockResolvedValue({ position: pos, corrected: false, rewardsGranted: { xp: 2, gold: 6 } } as never);
    const scene = sceneWith();
    (scene as unknown as { takeMove: () => null }).takeMove = () => null;
    const ctrl = new WorldController({ scene: () => scene, changeMap: vi.fn(), lost: vi.fn() });
    await ctrl.afterBattle();
    expect(ws).toHaveBeenCalledTimes(2);
    const st = useWorld.getState().state!;
    expect(st.character.level).toBe(2);
    expect(st.gold).toBe(6);
    expect(st.stats).toEqual(after.stats);
    expect(st.rewardPending).toBe(false);
    expect(st.position).toBe(pos); // Position bleibt die des ersten Zustands
    expect(ctrl.isClaiming).toBe(false);
  });

  it('refreshProgress übernimmt nur den Fortschritt aus GET world/state', async () => {
    const pos = { map: 'arcantis.arena', x: 3, y: 4, dir: 'n' };
    const base = { character: { id: 1, name: 'A', school: 'frost', level: 1, appearance: {} }, map: { key: 'arcantis.arena', name: 'Arena' }, position: pos, flags: ['f'], tutorial: {}, stats: { xp: 1 }, gold: 0 } as unknown as WorldState;
    useWorld.getState().setState(base);
    vi.spyOn(Api, 'worldState').mockResolvedValue({ ...base, character: { ...base.character, level: 3 }, gold: 40, flags: [], position: { ...pos, x: 9 } } as unknown as WorldState);
    const ctrl = new WorldController({ scene: () => sceneWith(), changeMap: vi.fn(), lost: vi.fn() });
    await ctrl.refreshProgress();
    const st = useWorld.getState().state!;
    expect([st.character.level, st.gold]).toEqual([3, 40]);
    expect(st.position.x).toBe(3);
    expect(st.flags).toEqual(['f']);
  });
});
