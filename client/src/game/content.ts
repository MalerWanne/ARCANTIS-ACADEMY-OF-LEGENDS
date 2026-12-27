// Spielinhalte aus content/ – dieselben Dateien liest der Server. Texte von Dialogen und Entdeckungen kommen
// nur vom Server; hier liegen Karten, NPC-Platzierungen, Orte der Entdeckungen und die Tutorialschritte.
import npcsJson from '@content/npcs.json';
import tutorialJson from '@content/tutorial.json';
import discoveriesJson from 'virtual:arcantis/discoveries';
import { parseTiled, type Area, type MapData, type TiledMap } from './map';
import type { Appearance, SchoolKey } from '@shared/data';

const rawMaps = import.meta.glob<TiledMap>('../../../content/maps/*.json', { eager: true, import: 'default' });

export const MAPS: Record<string, MapData> = {};
for (const json of Object.values(rawMaps)) {
  const map = parseTiled(json);
  MAPS[map.key] = map;
}

/**
 * x/y/dir = Heimatpunkt. wander = optionaler Wanderbereich in Kacheln (npcBrain.ts, rein kosmetisch);
 * der Server rechnet die Gesprächsreichweite gegen den ganzen Bereich (ohne wander: gegen den Heimatpunkt).
 */
export interface NpcDef {
  key: string; short: string; name: string; title: string; map: string; x: number; y: number; dir: string; wander?: Area;
  school: SchoolKey; portrait?: string; appearance: Appearance;
  extras: { beard?: string; staff?: boolean; glasses?: boolean };
}
export const NPCS = npcsJson.npcs as NpcDef[];

/**
 * Entdeckung (content/discoveries.json): Buch, Inschrift, Kristall, Aussichtspunkt oder Geheimnis an einem Ort der Karte.
 * Der Server prüft Karte und Abstand (≤ range) und liefert den Text; ob sie gefunden ist, steht nur in den Flags
 * (discovered:<key>). Das Lesefenster zeigt nur Titel und Text aus der Serverantwort. Der Client bekommt die Datei
 * ohne `text` (virtuelles Modul aus client/build/publicContent.ts), damit die Texte nicht vorab im Bundle stehen.
 */
export type DiscoveryKind = 'book' | 'inscription' | 'crystal' | 'viewpoint' | 'secret';
export interface DiscoveryDef { key: string; map: string; x: number; y: number; range: number; kind: DiscoveryKind; title: string }
export const DISCOVERIES = discoveriesJson as DiscoveryDef[];
export const DISCOVERY_FLAG = 'discovered:';

/** Entdeckungen einer Karte. */
export function discoveriesForMap(mapKey: string): DiscoveryDef[] {
  return DISCOVERIES.filter((d) => d.map === mapKey);
}

/** Schlüssel der gefundenen Entdeckungen – nur aus den Serverflags. */
export function foundDiscoveries(flags: readonly string[]): string[] {
  return flags.filter((f) => f.startsWith(DISCOVERY_FLAG)).map((f) => f.slice(DISCOVERY_FLAG.length));
}

/**
 * Versteckte Durchgänge einer Karte (requiresFlag discovered:<key>), deren Entdeckung laut Serverflags noch fehlt.
 * Der Client zeigt sie nicht an (kein Wegweiser, kein Knopf, nicht auf der Minimap); der Server lehnt sie ohnehin ab.
 */
export function hiddenPortals(map: { portals: readonly { name: string; requiresFlag: string | null }[] }, flags: readonly string[]): string[] {
  return map.portals.filter((p) => p.requiresFlag?.startsWith(DISCOVERY_FLAG) && !flags.includes(p.requiresFlag)).map((p) => p.name);
}

/** NPCs einer Karte (nur deren Figuren werden beim Betreten geladen und gezeichnet). */
export function npcsForMap(mapKey: string): NpcDef[] {
  return NPCS.filter((n) => n.map === mapKey);
}

/**
 * target.teacher = die Lehrkraft der eigenen Schule (hängt von der Figur ab, siehe stepTarget).
 * turnInFlag = ab diesem Flag wartet beim Ziel ein Abschluss-Dialog (Questmarker „?“ statt „!“).
 * Beim Rätsel ist es der Abschluss des Vorschritts (Wenna stellt das Rätsel beim Annehmen des Briefs): dort gilt „?“ immer.
 */
export interface TutorialStep {
  key: string; title: string; hint: string; doneFlag: string; turnInFlag?: string;
  target: { map: string; npc?: string; teacher?: boolean };
}
export const TUTORIAL = tutorialJson as { steps: TutorialStep[]; completed: { title: string; hint: string } };

/** Ziel eines Tutorialschritts für eine Figur: „eigene Lehrkraft“ wird zur NPC derselben Schule auf der Zielkarte. */
export function stepTarget(step: TutorialStep, school: string): { map: string; npc?: string } {
  if (!step.target.teacher) return step.target.npc ? { map: step.target.map, npc: step.target.npc } : { map: step.target.map };
  const teacher = NPCS.find((n) => n.map === step.target.map && n.school === school);
  return teacher ? { map: step.target.map, npc: teacher.key } : { map: step.target.map };
}

export type QuestMarkerKind = '!' | '?';

/**
 * Questmarker über einem NPC, abgeleitet nur aus Serverzustand (aktueller Tutorialschritt und Flags):
 * „!“ = Ziel des aktuellen Schritts, „?“ = dort wartet ein Abschluss-Dialog (turnInFlag gesetzt), sonst keiner.
 */
export function questMarker(current: string | null, flags: readonly string[], school: string, mapKey: string): { npc: string; kind: QuestMarkerKind } | null {
  const step = TUTORIAL.steps.find((s) => s.key === current);
  if (!step) return null;
  const target = stepTarget(step, school);
  if (target.map !== mapKey || !target.npc) return null;
  return { npc: target.npc, kind: step.turnInFlag && flags.includes(step.turnInFlag) ? '?' : '!' };
}

/**
 * Wohin zeigt der Zielpfeil? Liegt das Ziel auf einer anderen Karte, wird über die
 * Portal-Verbindungen (Breitensuche) der erste Durchgang auf dem Weg dorthin gewählt.
 */
export function routeTarget(currentMap: string, target: { map: string; npc?: string | undefined }): { x: number; y: number; label: string } | null {
  if (target.map === currentMap) {
    if (!target.npc) return null;
    const npc = NPCS.find((n) => n.key === target.npc && n.map === currentMap);
    return npc ? { x: npc.x, y: npc.y, label: npc.name } : null;
  }
  const first = new Map<string, string>(); // Karte → erstes Portal ab currentMap
  const queue = [currentMap];
  const seen = new Set([currentMap]);
  while (queue.length) {
    const key = queue.shift()!;
    for (const p of MAPS[key]?.portals ?? []) {
      if (p.barrier || seen.has(p.target)) continue;
      seen.add(p.target);
      first.set(p.target, key === currentMap ? p.name : first.get(key)!);
      if (p.target === target.map) {
        const portal = MAPS[currentMap]!.portals.find((q) => q.name === first.get(p.target))!;
        return { x: portal.x + portal.w / 2, y: portal.y + portal.h / 2, label: portal.label };
      }
      queue.push(p.target);
    }
  }
  return null;
}

/**
 * Anzeigenamen der Gegner-Startpunkte (enemyKey aus den Karten, enemy_spawn). Die Puppe heißt in der Welt seit M2
 * „Übungspuppe“; alle übrigen wie in content/enemies.json (der Boss steht bis M3-D nur im Testinhalt, Entscheidung E3).
 */
export const ENEMY_NAMES: Record<string, string> = {
  training_dummy: 'Übungspuppe',
  enchanted_broom: 'Verzauberter Besen',
  runaway_fire_spirit: 'Entlaufener Feuergeist',
  book_wyrm: 'Magischer Bücherwurm',
  shadow_spirit: 'Schattengeist',
  frostling: 'Frostling',
  crystal_warden: 'Kristallwächter',
  rune_golem: 'Runengolem',
  arcane_crystal: 'Arkaner Kristall',
  forgotten_guardian: 'The Forgotten Guardian',
};
