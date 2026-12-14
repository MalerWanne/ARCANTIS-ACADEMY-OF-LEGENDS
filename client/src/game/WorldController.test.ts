import { afterEach, describe, expect, it, vi } from 'vitest';
import { Api, type DiscoverResult } from '../net/api';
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
