// Zoomstufen der Weltkamera (relativ zum Grundzoom aus fitCamera).

export const ZOOM_LEVELS = [0.75, 1, 1.35] as const;
export const MIN_ZOOM = ZOOM_LEVELS[0];
export const MAX_ZOOM = ZOOM_LEVELS[ZOOM_LEVELS.length - 1]!;

/** Nächste Stufe in Richtung dir (+1 näher, −1 weiter); an den Enden bleibt sie stehen. */
export function stepZoom(current: number, dir: 1 | -1): number {
  if (dir > 0) return ZOOM_LEVELS.find((z) => z > current + 1e-6) ?? MAX_ZOOM;
  return [...ZOOM_LEVELS].reverse().find((z) => z < current - 1e-6) ?? MIN_ZOOM;
}

/** Zwei-Finger-Geste: Abstandsverhältnis über 1,2 → näher, unter 1/1,2 → weiter, sonst nichts. */
export function pinchStep(startDist: number, dist: number): 1 | -1 | 0 {
  if (startDist <= 0) return 0;
  const r = dist / startDist;
  if (r >= 1.2) return 1;
  if (r <= 1 / 1.2) return -1;
  return 0;
}
