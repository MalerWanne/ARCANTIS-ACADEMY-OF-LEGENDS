import { isWalkable, type MapData } from './map';

/**
 * A* auf dem Kachelraster (8 Richtungen, keine Abkürzung über Ecken), danach
 * Glättung per Sichtlinie mit derselben Abtastregel wie der Server.
 * Liefert Wegpunkte (Kachelmitten bzw. Ziel) ohne den Startpunkt.
 */
export function findPath(map: MapData, sx: number, sy: number, tx: number, ty: number, maxNodes = 4000): { x: number; y: number }[] | null {
  const start = { x: Math.floor(sx), y: Math.floor(sy) };
  const goal = { x: Math.floor(tx), y: Math.floor(ty) };
  if (!isWalkable(map, tx, ty)) return null;
  if (start.x === goal.x && start.y === goal.y) return [{ x: tx, y: ty }];
  const W = map.width;
  const idx = (x: number, y: number) => y * W + x;
  const cell = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < map.height && map.walkable[y]![x]!;
  const g = new Map<number, number>([[idx(start.x, start.y), 0]]);
  const came = new Map<number, number>();
  const open: { i: number; f: number }[] = [{ i: idx(start.x, start.y), f: 0 }];
  const closed = new Set<number>();
  const h = (x: number, y: number) => {
    const dx = Math.abs(x - goal.x), dy = Math.abs(y - goal.y);
    return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
  };
  let found = false;
  while (open.length > 0 && closed.size < maxNodes) {
    let best = 0;
    for (let k = 1; k < open.length; k++) if (open[k]!.f < open[best]!.f) best = k;
    const { i } = open.splice(best, 1)[0]!;
    if (closed.has(i)) continue;
    closed.add(i);
    const cx = i % W, cy = Math.floor(i / W);
    if (cx === goal.x && cy === goal.y) { found = true; break; }
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = cx + dx, ny = cy + dy;
        if (!cell(nx, ny)) continue;
        if (dx !== 0 && dy !== 0 && (!cell(cx + dx, cy) || !cell(cx, cy + dy))) continue;
        const ni = idx(nx, ny);
        if (closed.has(ni)) continue;
        const cost = (g.get(i) ?? 0) + (dx !== 0 && dy !== 0 ? Math.SQRT2 : 1);
        if (cost < (g.get(ni) ?? Infinity)) {
          g.set(ni, cost);
          came.set(ni, i);
          open.push({ i: ni, f: cost + h(nx, ny) });
        }
      }
    }
  }
  if (!found) return null;
  const tiles: { x: number; y: number }[] = [];
  for (let i: number | undefined = idx(goal.x, goal.y); i !== undefined && i !== idx(start.x, start.y); i = came.get(i)) {
    tiles.unshift({ x: (i % W) + 0.5, y: Math.floor(i / W) + 0.5 });
  }
  tiles[tiles.length - 1] = { x: tx, y: ty };
  return smooth(map, { x: sx, y: sy }, tiles);
}

/**
 * Strenger als die Serverregel: feine Abtastung mit Sicherheitsabstand zu Wänden,
 * damit eine geglättete Linie nie die Ecke einer gesperrten Kachel streift.
 */
export function corridorClear(map: MapData, ax: number, ay: number, bx: number, by: number, margin = 0.2): boolean {
  const dist = Math.hypot(bx - ax, by - ay);
  const steps = Math.max(1, Math.ceil(dist / 0.05));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
    if (!isWalkable(map, x - margin, y - margin) || !isWalkable(map, x + margin, y - margin)
      || !isWalkable(map, x - margin, y + margin) || !isWalkable(map, x + margin, y + margin)) return false;
  }
  return true;
}

function smooth(map: MapData, from: { x: number; y: number }, pts: { x: number; y: number }[]): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  let anchor = from;
  let k = 0;
  while (k < pts.length) {
    let far = k;
    for (let j = pts.length - 1; j > k; j--) {
      if (corridorClear(map, anchor.x, anchor.y, pts[j]!.x, pts[j]!.y)) { far = j; break; }
    }
    out.push(pts[far]!);
    anchor = pts[far]!;
    k = far + 1;
  }
  return out;
}

/** Nächstgelegene begehbare Position um (x, y), z. B. neben einem NPC. */
export function nearestWalkable(map: MapData, x: number, y: number, radius = 2.5, from?: { x: number; y: number }): { x: number; y: number } | null {
  let best: { x: number; y: number; d: number } | null = null;
  for (let ty = Math.floor(y - radius); ty <= Math.ceil(y + radius); ty++) {
    for (let tx = Math.floor(x - radius); tx <= Math.ceil(x + radius); tx++) {
      const cx = tx + 0.5, cy = ty + 0.5;
      if (!isWalkable(map, cx, cy)) continue;
      const d = Math.hypot(cx - x, cy - y);
      if (d > radius || d < 0.6) continue;
      const score = d + (from ? Math.hypot(cx - from.x, cy - from.y) * 0.05 : 0);
      if (!best || score < best.d) best = { x: cx, y: cy, d: score };
    }
  }
  return best ? { x: best.x, y: best.y } : null;
}
