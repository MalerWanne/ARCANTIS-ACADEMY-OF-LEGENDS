import { create } from 'zustand';
import type { DialogueNode, TutorialState, WorldState } from '../net/api';

interface WorldStore {
  state: WorldState | null;
  flags: string[];
  tutorial: TutorialState;
  dialogue: DialogueNode | null;
  busy: boolean;
  toast: string | null;
  nearNpc: { key: string; name: string } | null;
  setState: (s: WorldState) => void;
  setProgress: (flags: string[], tutorial: TutorialState) => void;
  setDialogue: (d: DialogueNode | null) => void;
  setBusy: (b: boolean) => void;
  showToast: (t: string | null) => void;
  setNearNpc: (n: { key: string; name: string } | null) => void;
  reset: () => void;
}

export const useWorld = create<WorldStore>((set) => ({
  state: null,
  flags: [],
  tutorial: { current: null, done: [] },
  dialogue: null,
  busy: false,
  toast: null,
  nearNpc: null,
  setState: (state) => set({ state, flags: state.flags, tutorial: state.tutorial }),
  setProgress: (flags, tutorial) => set({ flags, tutorial }),
  setDialogue: (dialogue) => set({ dialogue }),
  setBusy: (busy) => set({ busy }),
  showToast: (toast) => set({ toast }),
  setNearNpc: (nearNpc) => set({ nearNpc }),
  reset: () => set({ state: null, flags: [], tutorial: { current: null, done: [] }, dialogue: null, busy: false, toast: null, nearNpc: null }),
}));
