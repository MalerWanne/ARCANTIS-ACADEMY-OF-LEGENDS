import { create } from 'zustand';
import { Api, type Account, type Character } from '../net/api';

export type Screen = 'loading' | 'title' | 'characters' | 'create' | 'enter' | 'world';

interface SessionStore {
  screen: Screen;
  account: Account | null;
  characters: Character[];
  slots: number;
  selectedId: number | null;
  authDialog: 'login' | 'register' | null;
  go: (screen: Screen) => void;
  openAuth: (mode: 'login' | 'register' | null) => void;
  setAccount: (account: Account | null) => void;
  refreshCharacters: () => Promise<void>;
  select: (id: number | null) => void;
  logout: () => Promise<void>;
}

export const useSession = create<SessionStore>((set, get) => ({
  screen: 'loading',
  account: null,
  characters: [],
  slots: 0,
  selectedId: null,
  authDialog: null,
  go: (screen) => set({ screen }),
  openAuth: (authDialog) => set({ authDialog }),
  setAccount: (account) => set({ account }),
  refreshCharacters: async () => {
    const data = await Api.characters();
    const keep = get().selectedId;
    const selected = data.characters.some((c) => c.id === keep) ? keep : (data.lastCharacterId ?? data.characters[0]?.id ?? null);
    set({ characters: data.characters, slots: data.slots, selectedId: selected });
  },
  select: (selectedId) => set({ selectedId }),
  logout: async () => {
    try {
      await Api.logout();
    } finally {
      set({ account: null, characters: [], slots: 0, selectedId: null, screen: 'title' });
    }
  },
}));
