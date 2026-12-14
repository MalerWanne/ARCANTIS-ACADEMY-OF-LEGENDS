// Isometrische Projektion (2:1). Weltkoordinaten in Kacheln, Bildschirmkoordinaten in Pixeln.
export const TILE_W = 64;
export const TILE_H = 32;

export function toScreen(x: number, y: number): { x: number; y: number } {
  return { x: (x - y) * (TILE_W / 2), y: (x + y) * (TILE_H / 2) };
}

export function toWorld(sx: number, sy: number): { x: number; y: number } {
  return { x: (sx / (TILE_W / 2) + sy / (TILE_H / 2)) / 2, y: (sy / (TILE_H / 2) - sx / (TILE_W / 2)) / 2 };
}

/** Bildschirmrichtung (z. B. Joystick) → normierte Kachelrichtung. */
export function screenDirToWorld(vx: number, vy: number): { x: number; y: number } {
  const w = toWorld(vx, vy);
  const len = Math.hypot(w.x, w.y);
  return len < 1e-6 ? { x: 0, y: 0 } : { x: w.x / len, y: w.y / len };
}

export const DIRS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const;
export type Dir = (typeof DIRS)[number];

/** Kachelbewegung → Blickrichtung auf dem Bildschirm (Norden = oben). */
export function dirFromDelta(dx: number, dy: number, fallback: Dir = 's'): Dir {
  const s = toScreen(dx, dy);
  if (Math.hypot(s.x, s.y) < 1e-6) return fallback;
  const angle = Math.atan2(s.x, -s.y); // 0 = oben, im Uhrzeigersinn
  const idx = ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8;
  return DIRS[idx]!;
}
