// Spielinhalte aus content/ – dieselben Dateien liest der Server. Texte von Dialogen kommen
// nur vom Server; hier liegen Karten, NPC-Platzierungen und die Tutorialschritte.
import npcsJson from '@content/npcs.json';
import tutorialJson from '@content/tutorial.json';
import { parseTiled, type MapData, type TiledMap } from './map';
import type { Appearance, SchoolKey } from '@shared/data';

const rawMaps = import.meta.glob<TiledMap>('../../../content/maps/*.json', { eager: true, import: 'default' });

export const MAPS: Record<string, MapData> = {};
for (const json of Object.values(rawMaps)) {
  const map = parseTiled(json);
  MAPS[map.key] = map;
}

export interface NpcDef {
  key: string; short: string; name: string; title: string; map: string; x: number; y: number; dir: string;
  school: SchoolKey; portrait?: string; appearance: Appearance;
  extras: { beard?: string; staff?: boolean; glasses?: boolean };
}
export const NPCS = npcsJson.npcs as NpcDef[];

/** NPCs einer Karte (nur deren Figuren werden beim Betreten geladen und gezeichnet). */
export function npcsForMap(mapKey: string): NpcDef[] {
  return NPCS.filter((n) => n.map === mapKey);
}

/** target.teacher = die Lehrkraft der eigenen Schule (hängt von der Figur ab, siehe stepTarget). */
export interface TutorialStep { key: string; title: string; hint: string; doneFlag: string; target: { map: string; npc?: string; teacher?: boolean } }
export const TUTORIAL = tutorialJson as { steps: TutorialStep[]; completed: { title: string; hint: string } };

/** Ziel eines Tutorialschritts für eine Figur: „eigene Lehrkraft“ wird zur NPC derselben Schule auf der Zielkarte. */
export function stepTarget(step: TutorialStep, school: string): { map: string; npc?: string } {
  if (!step.target.teacher) return step.target.npc ? { map: step.target.map, npc: step.target.npc } : { map: step.target.map };
  const teacher = NPCS.find((n) => n.map === step.target.map && n.school === school);
  return teacher ? { map: step.target.map, npc: teacher.key } : { map: step.target.map };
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
