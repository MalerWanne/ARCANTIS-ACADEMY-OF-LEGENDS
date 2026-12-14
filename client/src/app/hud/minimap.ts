// Minimap: Kartenbild einmal je Karte (Kachelraster), Darstellung als Raute wie die Iso-Ansicht.
import type { MapData } from '../../game/map';

type Rgba = readonly [number, number, number, number];

/** Palettenfarben (Arkane Buchmalerei: Nachtblau, Gold; Barriere gedämpftes Karmesin = versperrt). */
export const MINIMAP_COLORS = {
  void: [0, 0, 0, 0],
  floor: [62, 72, 120, 240],
  /** Mauern in gedämpftem Steinbraun: heben sich vom nachtblauen Rahmengrund und vom Boden ab. */
  wall: [138, 118, 86, 255],
  water: [44, 111, 143, 240],
  portal: [221, 182, 107, 255],
  barrier: [176, 72, 94, 255],
} as const satisfies Record<string, Rgba>;

const WATER = new Set(['water', 'fountain']);

function tileColor(map: MapData, x: number, y: number, hidden?: ReadonlySet<string>): Rgba {
  for (const p of map.portals) {
    if (hidden?.has(p.name)) continue;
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

/**
 * Kartenbild im Kachelraster: (width·scale) × (height·scale) Pixel, je Kachel scale×scale.
 * hidden = Namen noch nicht entdeckter versteckter Durchgänge (als Boden gezeichnet).
 */
export function minimapImage(map: MapData, scale: number, hidden?: ReadonlySet<string>): ImageData {
  const w = map.width * scale, h = map.height * scale;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let ty = 0; ty < map.height; ty++) {
    for (let tx = 0; tx < map.width; tx++) {
      const c = tileColor(map, tx, ty, hidden);
      for (let py = 0; py < scale; py++) {
        let i = ((ty * scale + py) * w + tx * scale) * 4;
        for (let px = 0; px < scale; px++, i += 4) { data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = c[3]; }
      }
    }
  }
  if (typeof ImageData !== 'undefined') return new ImageData(data, w, h);
  return { width: w, height: h, data, colorSpace: 'srgb' } as ImageData;
}

export interface Bounds { x: number; y: number; width: number; height: number }

/** Rechteck der nicht leeren Kacheln (leere Ränder werden nicht mit abgebildet). */
export function minimapBounds(map: MapData): Bounds {
  let x0 = map.width, y0 = map.height, x1 = -1, y1 = -1;
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (!map.ground[y]![x] && !map.blocks[y]![x]) continue;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
  }
  return x1 < 0 ? { x: 0, y: 0, width: map.width, height: map.height } : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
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

/**
 * k = Pixel je Kachel entlang der Rautenbreite (halbe Breite einer Kachel). size = abgebildeter Ausschnitt
 * (x/y = linke obere Kachel, Standard 0), z. B. minimapBounds(map).
 */
export function minimapLayout(size: { x?: number; y?: number; width: number; height: number }, k: number): MinimapLayout {
  const bx = size.x ?? 0, by = size.y ?? 0;
  const ox = size.height * k;
  return {
    w: (size.width + size.height) * k,
    h: ((size.width + size.height) * k) / 2,
    toPx: (x, y) => ({ x: ox + ((x - bx) - (y - by)) * k, y: (((x - bx) + (y - by)) * k) / 2 }),
    matrix: (scale) => [k / scale, k / (2 * scale), -k / scale, k / (2 * scale), ox + (by - bx) * k, (-(bx + by) * k) / 2],
  };
}
