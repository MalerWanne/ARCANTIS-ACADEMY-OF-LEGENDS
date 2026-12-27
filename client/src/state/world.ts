import { create } from 'zustand';
import type { DialogueNode, DiscoverResult, TutorialState, WorldState } from '../net/api';
import type { RewardsGranted } from '../battle/types';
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
  /**
   * Abklingzeiten der Gegner der aktuellen Karte als Zeitpunkt (Date.now()-Millisekunden), umgerechnet beim Empfang aus
   * spawnCooldowns (Sekunden laut Server). Überdauert so einen Neuaufbau der Szene ohne neue Serverantwort (Task 25).
   */
  cooldowns: { map: string; until: Record<string, number> };
  /** Vom Server in einer Antwort gemeldete, eben ausgezahlte ausstehende Belohnung (E1); null = keine Anzeige. */
  granted: RewardsGranted | null;
  setState: (s: WorldState) => void;
  setGranted: (g: RewardsGranted | null) => void;
  /**
   * Fortschritt (Stufe, Werte, Gold) aus einem frischen Serverzustand übernehmen, ohne Position, Karte, Flags oder
   * Abklingzeiten anzufassen – z. B. nach der Auszahlung einer ausstehenden Belohnung (Fix-Runde 1 zu Task 25).
   */
  applyProgress: (fresh: WorldState) => void;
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
  cooldowns: { map: '', until: {} },
  granted: null,
  setState: (state) => set({ state, flags: state.flags, tutorial: state.tutorial, cooldowns: cooldownsOf(state, Date.now()) }),
  setGranted: (granted) => set({ granted }),
  applyProgress: (fresh) => set((s) => (s.state
    ? { state: { ...s.state, character: { ...s.state.character, level: fresh.character.level }, stats: fresh.stats, gold: fresh.gold, rewardPending: fresh.rewardPending } }
    : {})),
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
  reset: () => set({ state: null, flags: [], tutorial: { current: null, done: [] }, dialogue: null, reading: null, busy: false, toast: null, nearNpc: null, nearPortal: null, nearDiscovery: null, nearEnemy: null, cooldowns: { map: '', until: {} }, granted: null }),
}));

/** spawnCooldowns (Sekunden) → Zeitpunkte ab nowMs; ungültige Werte entfallen. */
export function cooldownsOf(state: WorldState, nowMs: number): { map: string; until: Record<string, number> } {
  const until: Record<string, number> = {};
  for (const [name, sec] of Object.entries(state.spawnCooldowns ?? {})) {
    if (typeof sec === 'number' && Number.isFinite(sec) && sec > 0) until[name] = nowMs + sec * 1000;
  }
  return { map: state.map?.key ?? state.position?.map ?? '', until };
}
