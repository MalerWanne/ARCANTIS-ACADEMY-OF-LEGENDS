import { create } from 'zustand';
import type { DialogueNode, DiscoverResult, TutorialState, WorldState } from '../net/api';
import type { NearDiscovery, NearEnemy, NearPortal } from '../game/bus';

interface WorldStore {
  state: WorldState | null;
  flags: string[];
  tutorial: TutorialState;
  dialogue: DialogueNode | null;
  /** Geöffnetes Lesefenster (Antwort von /world/discover); null = geschlossen. */
  reading: DiscoverResult | null;
  busy: boolean;
  toast: string | null;
  nearNpc: { key: string; name: string } | null;
  /** Nächster Durchgang in Reichweite (Szene meldet ihn, nur für den Interaktionsknopf). */
  nearPortal: NearPortal | null;
  /** Nächste Entdeckung in Reichweite (Szene meldet sie, nur für den Interaktionsknopf). */
  nearDiscovery: NearDiscovery | null;
  /** Nächste Übungspuppe in Reichweite (nur für den Interaktionsknopf). */
  nearEnemy: NearEnemy | null;
  setState: (s: WorldState) => void;
  setProgress: (flags: string[], tutorial: TutorialState) => void;
  setDialogue: (d: DialogueNode | null) => void;
  /**
   * Server hat eine Entdeckung bestätigt: Lesefenster öffnen, Flag discovered:<key> und Zähler übernehmen
   * (genau das, was der Server gerade gespeichert hat – kein lokaler Speicher).
   */
  openReading: (r: DiscoverResult) => void;
  closeReading: () => void;
  setBusy: (b: boolean) => void;
  showToast: (t: string | null) => void;
  setNearNpc: (n: { key: string; name: string } | null) => void;
  setNearPortal: (p: NearPortal | null) => void;
  setNearDiscovery: (d: NearDiscovery | null) => void;
  setNearEnemy: (e: NearEnemy | null) => void;
  reset: () => void;
}

export const useWorld = create<WorldStore>((set) => ({
  state: null,
  flags: [],
  tutorial: { current: null, done: [] },
  dialogue: null,
  reading: null,
  busy: false,
  toast: null,
  nearNpc: null,
  nearPortal: null,
  nearDiscovery: null,
  nearEnemy: null,
  setState: (state) => set({ state, flags: state.flags, tutorial: state.tutorial }),
  setProgress: (flags, tutorial) => set({ flags, tutorial }),
  setDialogue: (dialogue) => set({ dialogue }),
  openReading: (reading) => set((s) => {
    const flag = `discovered:${reading.discovery.key}`;
    const flags = s.flags.includes(flag) ? s.flags : [...s.flags, flag];
    const state = s.state ? { ...s.state, flags, discoveries: { ...s.state.discoveries, found: reading.count } } : null;
    return { reading, flags, state };
  }),
  closeReading: () => set({ reading: null }),
  setBusy: (busy) => set({ busy }),
  showToast: (toast) => set({ toast }),
  setNearNpc: (nearNpc) => set({ nearNpc }),
  setNearPortal: (nearPortal) => set({ nearPortal }),
  setNearDiscovery: (nearDiscovery) => set({ nearDiscovery }),
  setNearEnemy: (nearEnemy) => set({ nearEnemy }),
  reset: () => set({ state: null, flags: [], tutorial: { current: null, done: [] }, dialogue: null, reading: null, busy: false, toast: null, nearNpc: null, nearPortal: null, nearDiscovery: null, nearEnemy: null }),
}));
