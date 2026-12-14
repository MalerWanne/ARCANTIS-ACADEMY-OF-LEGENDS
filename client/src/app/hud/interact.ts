// Kontextabhängiger Interaktionsknopf: was liegt in Reichweite, und wie heißt die Handlung?
// Weitere Arten (z. B. Entdeckungen zum Lesen/Untersuchen) kommen als neue kind hinzu; angezeigt wird nur,
// was die Szene tatsächlich in Reichweite meldet.

export type InteractKind = 'npc' | 'portal' | 'read' | 'examine';

export const INTERACT_VERBS: Record<InteractKind, string> = {
  npc: 'Sprechen',
  portal: 'Betreten',
  read: 'Lesen',
  examine: 'Untersuchen',
};

import type { NearPortal } from '../../game/bus';

export type { NearPortal };
export interface NearNpc { key: string; name: string }

export type Interaction =
  | { kind: 'npc'; verb: string; npc: string; name: string }
  | { kind: 'portal' | 'examine'; verb: string; portal: NearPortal; name: string };

/**
 * Gespräche haben Vorrang vor Durchgängen. Ein offener Durchgang wird betreten; ein versperrter (Barriere)
 * wird „untersucht“: Die Figur läuft hinein, der Server lehnt IMMER ab (403 portal_locked mit dem Sperrtext),
 * weil Barrieren keine Zielkarte haben (WorldService::portal, abgesichert in hud.test.ts). Task 12 kann das
 * durch ein echtes Untersuchen (eigene kind ohne Portalanfrage) ersetzen.
 */
export function interactionFor(npc: NearNpc | null, portal: NearPortal | null): Interaction | null {
  if (npc) return { kind: 'npc', verb: INTERACT_VERBS.npc, npc: npc.key, name: npc.name };
  if (portal) {
    const kind = portal.barrier ? 'examine' : 'portal';
    return { kind, verb: INTERACT_VERBS[kind], portal, name: portal.label };
  }
  return null;
}

export function interactionLabel(i: Interaction): string {
  return i.name ? `${i.verb}: ${i.name}` : i.verb;
}
