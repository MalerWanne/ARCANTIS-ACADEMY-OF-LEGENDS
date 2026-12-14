// Minimap: Kartenbild einmal je Karte (Kachelraster), Darstellung als Raute wie die Iso-Ansicht.
import type { MapData } from '../../game/map';

type Rgba = readonly [number, number, number, number];

/** Palettenfarben (Arkane Buchmalerei: Nachtblau, Gold; Barriere gedämpftes Karmesin = versperrt). */
export const MINIMAP_COLORS = {
  void: [0, 0, 0, 0],
  floor: [74, 84, 128, 235],
  wall: [24, 28, 52, 245],
  water: [44, 111, 143, 240],
  portal: [221, 182, 107, 255],
  barrier: [176, 72, 94, 255],
} as const satisfies Record<string, Rgba>;

const WATER = new Set(['water', 'fountain']);

function tileColor(map: MapData, x: number, y: number): Rgba {
  for (const p of map.portals) {
    if (x + 0.5 >= p.x && x + 0.5 <= p.x + p.w && y + 0.5 >= p.y && y + 0.5 <= p.y + p.h) {
      return p.barrier ? MINIMAP_COLORS.barrier : MINIMAP_COLORS.portal;
    }
  }
  const ground = map.ground[y]![x]!, block = map.blocks[y]![x]!;
  if (WATER.has(block) || WATER.has(ground)) return MINIMAP_COLORS.water;
  if (map.walkable[y]![x]) return MINIMAP_COLORS.floor;
  if (!ground && !block) return MINIMAP_COLORS.void;
  return MINIMAP_COLORS.wall;
}

/** Kartenbild im Kachelraster: (width·scale) × (height·scale) Pixel, je Kachel scale×scale. */
export function minimapImage(map: MapData, scale: number): ImageData {
  const w = map.width * scale, h = map.height * scale;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let ty = 0; ty < map.height; ty++) {
    for (let tx = 0; tx < map.width; tx++) {
      const c = tileColor(map, tx, ty);
      for (let py = 0; py < scale; py++) {
        let i = ((ty * scale + py) * w + tx * scale) * 4;
        for (let px = 0; px < scale; px++, i += 4) { data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = c[3]; }
      }
    }
  }
  if (typeof ImageData !== 'undefined') return new ImageData(data, w, h);
  return { width: w, height: h, data, colorSpace: 'srgb' } as ImageData;
}

export interface MinimapLayout {
  /** Größe der Raute in Pixeln. */
  w: number;
  h: number;
  /** Kachelkoordinate → Pixel in der Raute (wie toScreen: x nach rechts unten, y nach links unten). */
  toPx(x: number, y: number): { x: number; y: number };
  /** Transformationsmatrix für drawImage des Kachelbilds (Bildpixel = Kachel·scale). */
  matrix(scale: number): [number, number, number, number, number, number];
}

/** k = Pixel je Kachel entlang der Rautenbreite (halbe Breite einer Kachel). */
export function minimapLayout(size: { width: number; height: number }, k: number): MinimapLayout {
  const ox = size.height * k;
  return {
    w: (size.width + size.height) * k,
    h: ((size.width + size.height) * k) / 2,
    toPx: (x, y) => ({ x: ox + (x - y) * k, y: ((x + y) * k) / 2 }),
    matrix: (scale) => [k / scale, k / (2 * scale), -k / scale, k / (2 * scale), ox, 0],
  };
}
