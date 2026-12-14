// Register der Spielmenüs. Ein Menü erscheint erst als Bedienelement, wenn es wirklich umgesetzt ist
// (available: true) – bis dahin steht hier nur, in welchem Meilenstein es geplant ist (docs/ROADMAP.md).

export type MenuKey = 'inventory' | 'spellbook' | 'character' | 'quests' | 'pets' | 'friends' | 'guild' | 'mail';

export interface MenuEntry {
  key: MenuKey;
  label: string;
  /** Geplanter Meilenstein laut docs/ROADMAP.md. */
  milestone: string;
  available: boolean;
}

export const MENUS: readonly MenuEntry[] = [
  { key: 'inventory', label: 'Inventar', milestone: 'M4', available: false },
  { key: 'spellbook', label: 'Zauberbuch', milestone: 'M4', available: false },
  { key: 'character', label: 'Charakter', milestone: 'M4', available: false },
  { key: 'quests', label: 'Aufgaben', milestone: 'M5', available: false },
  { key: 'pets', label: 'Begleiter', milestone: 'M9', available: false },
  { key: 'friends', label: 'Freunde', milestone: 'M6', available: false },
  { key: 'guild', label: 'Gilde', milestone: 'M9', available: false },
  { key: 'mail', label: 'Post', milestone: 'M6', available: false },
];

/** Nur umgesetzte Menüs werden angezeigt (keine funktionslosen Knöpfe). */
export function visibleMenus(menus: readonly MenuEntry[]): MenuEntry[] {
  return menus.filter((m) => m.available);
}
