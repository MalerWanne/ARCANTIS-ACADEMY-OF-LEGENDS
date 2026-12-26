// Kontextabhängiger Interaktionsknopf: was liegt in Reichweite, und wie heißt die Handlung?
// Angezeigt wird nur, was die Szene tatsächlich in Reichweite meldet.

export type InteractKind = 'npc' | 'portal' | 'read' | 'examine' | 'challenge';

export const INTERACT_VERBS: Record<InteractKind, string> = {
  npc: 'Sprechen',
  portal: 'Betreten',
  read: 'Lesen',
  examine: 'Untersuchen',
  challenge: 'Herausfordern',
};

import type { NearDiscovery, NearEnemy, NearPortal } from '../../game/bus';

export type { NearDiscovery, NearEnemy, NearPortal };

export interface NearNpc { key: string; name: string }

export type Interaction =
  | { kind: 'npc'; verb: string; npc: string; name: string }
  | { kind: 'portal' | 'examine'; verb: string; portal: NearPortal; name: string }
  | { kind: 'read' | 'examine'; verb: string; discovery: NearDiscovery; name: string }
  | { kind: 'challenge'; verb: string; enemy: NearEnemy; name: string };

/** Bücher und Inschriften werden gelesen; Kristalle, Aussichtspunkte und Geheimnisse untersucht. */
export function discoveryVerb(kind: NearDiscovery['kind']): 'read' | 'examine' {
  return kind === 'book' || kind === 'inscription' ? 'read' : 'examine';
}

/**
 * Vorrang: Gespräch → Entdeckung → Gegner → Durchgang. Einen Gegner „herausfordern“: Die Figur wendet sich ihm zu, die Welt
 * hält an, der Server startet den Kampf (POST combat/start) – erst nach seiner Zusage folgt der Übergang in die Arena, bei
 * Ablehnung erscheint seine Meldung und die Welt läuft weiter. Entdeckungen lassen sich nur über den Knopf (bzw. E) öffnen, Durchgänge
 * auch durch Hineinlaufen; die Inhalte halten beide ohnehin auseinander (discoveries.test.ts: Standplätze).
 * Ein offener Durchgang wird betreten; ein versperrter (Barriere) wird „untersucht“: Die Figur läuft hinein, der Server
 * lehnt IMMER ab (403 portal_locked mit dem Sperrtext), weil Barrieren keine Zielkarte haben (abgesichert in hud.test.ts).
 */
export function interactionFor(npc: NearNpc | null, portal: NearPortal | null, discovery: NearDiscovery | null = null, enemy: NearEnemy | null = null): Interaction | null {
  if (npc) return { kind: 'npc', verb: INTERACT_VERBS.npc, npc: npc.key, name: npc.name };
  if (discovery) {
    const kind = discoveryVerb(discovery.kind);
    return { kind, verb: INTERACT_VERBS[kind], discovery, name: discovery.title };
  }
  if (enemy) return { kind: 'challenge', verb: INTERACT_VERBS.challenge, enemy, name: enemy.label };
  if (portal) {
    const kind = portal.barrier ? 'examine' : 'portal';
    return { kind, verb: INTERACT_VERBS[kind], portal, name: portal.label };
  }
  return null;
}

export function interactionLabel(i: Interaction): string {
  return i.name ? `${i.verb}: ${i.name}` : i.verb;
}
