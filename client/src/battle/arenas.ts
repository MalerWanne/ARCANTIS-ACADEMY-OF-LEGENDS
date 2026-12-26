// Die vier Kampfarenen (Direktive 04, Spec §8.1): Name, Stimmung (Farben, Licht, schwebende Kristalle) und welcher
// Gegner in welcher Arena kämpft. Reine Daten (Registry); gezeichnet wird in BattleScene. Arenen mit eigenem Thema
// (arenaThemes/<key>.ts: Kreis, Runen, Licht, Kristalle, Umgebung je Profil) tragen es in `theme`; die übrigen nutzen
// den schlichten Aufbau aus Farben und `crystals`, bis Teil D ihre Bilder liefert.
import type { ArenaTheme } from './arenaThemes/common';
import { TRAINING_ARENA } from './arenaThemes/training';
import { LIBRARY_ARENA } from './arenaThemes/library';
import { COURTYARD_ARENA } from './arenaThemes/courtyard';
import { ARCHIVE_ARENA } from './arenaThemes/archive';

export type ArenaKey = 'training' | 'library' | 'courtyard' | 'archive';

export interface ArenaDef {
  key: ArenaKey;
  name: string;
  /** Himmel oben → unten, Boden, Bodenkante, Runenlicht, Lichtschein, Akzent (Kristalle, Funken). */
  colors: { skyTop: string; skyBottom: string; floor: string; floorEdge: string; rune: string; glow: string; accent: string };
  /** Grundzahl schwebender Kristalle (Profil Niedrig halbiert, reduzierte Bewegung lässt sie stehen). */
  crystals: number;
  /** Silhouetten im Hintergrund: Säulen der Arena, Regale der Bibliothek, Bögen des Innenhofs, Archivgewölbe. */
  backdrop: 'pillars' | 'shelves' | 'arches' | 'vaults';
  /** Eigenes Thema (Training Task 15, die übrigen Task 18); ohne Angabe der schlichte Aufbau. */
  theme?: ArenaTheme;
}

export const ARENAS: Record<ArenaKey, ArenaDef> = {
  training: {
    key: 'training', name: 'Akademie-Trainingsarena', backdrop: 'pillars', crystals: 4, theme: TRAINING_ARENA,
    colors: { skyTop: '#1a1430', skyBottom: '#3a2a4a', floor: '#5a4a3a', floorEdge: '#2e241c', rune: '#f2c86a', glow: '#ffb35a', accent: '#ffd98a' },
  },
  library: {
    key: 'library', name: 'Bibliothek der Geheimnisse', backdrop: 'shelves', crystals: 5, theme: LIBRARY_ARENA,
    colors: { skyTop: '#0e1028', skyBottom: '#2a2050', floor: '#3a2e44', floorEdge: '#1c1626', rune: '#9ab8ff', glow: '#7a8aff', accent: '#c8b0ff' },
  },
  courtyard: {
    key: 'courtyard', name: 'Verzauberter Innenhof', backdrop: 'arches', crystals: 6, theme: COURTYARD_ARENA,
    colors: { skyTop: '#0c1e34', skyBottom: '#2e5a6e', floor: '#4a5a5e', floorEdge: '#22302f', rune: '#a8f0ff', glow: '#6ad8e8', accent: '#e0fbff' },
  },
  archive: {
    key: 'archive', name: 'Stilles Archiv', backdrop: 'vaults', crystals: 7, theme: ARCHIVE_ARENA,
    colors: { skyTop: '#08080e', skyBottom: '#1e1a2a', floor: '#2e2a34', floorEdge: '#121016', rune: '#d0c2ff', glow: '#8a6aff', accent: '#f0e6ff' },
  },
};

export const ARENA_KEYS = Object.keys(ARENAS) as ArenaKey[];

/** Tabelle Spec §8.1; der Arkane Kristall erscheint nur als Beschwörung des Bosses im Archiv. */
const ENEMY_ARENA = new Map<string, ArenaKey>([
  ['training_dummy', 'training'], ['enchanted_broom', 'training'], ['runaway_fire_spirit', 'training'],
  ['book_wyrm', 'library'], ['shadow_spirit', 'library'],
  ['frostling', 'courtyard'], ['crystal_warden', 'courtyard'],
  ['rune_golem', 'archive'], ['forgotten_guardian', 'archive'], ['arcane_crystal', 'archive'],
]);

/** Arena eines Gegners; unbekannte Gegner kämpfen in der Trainingsarena (nie ohne Arena). */
export function arenaForEnemy(enemyKey: string): ArenaKey {
  return ENEMY_ARENA.get(enemyKey) ?? 'training';
}

/** Arena eines Kampfes: der erste Gegner mit Schlüssel (Beschwörungen zählen nicht, sie kommen später hinzu). */
export function arenaForParticipants(list: readonly { team: string; enemyKey?: string; kind?: string }[] | undefined): ArenaKey {
  const first = (list ?? []).find((p) => p.team === 'enemy' && typeof p.enemyKey === 'string' && p.kind !== 'summon');
  return first?.enemyKey ? arenaForEnemy(first.enemyKey) : 'training';
}
