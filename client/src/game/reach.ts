// Reichweiten des Interaktionsknopfs im Client (Kacheln). Die Serverprüfung ist maßgeblich
// (WorldService: TALK_RANGE 2,2, PORTAL_RANGE 1,0 bis zur Fläche, Entdeckung ≤ range).

/** Ab dieser Nähe zu einer Person bietet der Knopf „Sprechen“ an. */
export const NPC_TALK_RANGE = 1.9;
/** Reichweite (Kacheln bis zur Portalfläche), ab der der Knopf „Betreten“/„Untersuchen“ anbietet. */
export const PORTAL_RANGE = 1.4;
/** Entdeckungen: Der Knopf erscheint etwas innerhalb der Serverreichweite, damit gerundete Wegpunkte nie am Rand scheitern. */
export const DISCOVERY_RANGE_MARGIN = 0.15;

export function discoveryInReach(d: { x: number; y: number; range: number }, x: number, y: number): boolean {
  return Math.hypot(d.x - x, d.y - y) <= d.range - DISCOVERY_RANGE_MARGIN;
}
