// Clientseitige Sicht auf eine Tiled-Karte – spiegelt backend/src/Domain/World/MapGrid.php,
// damit Wegfindung und Server-Prüfung dieselben Wände kennen.

/**
 * Durchgang. barrier = versperrter Bereich ohne Karte dahinter (Runenwand/verschlossene Tür): der Server lehnt ihn
 * immer ab (403 portal_locked mit lockedText); der Client zeigt dort ein Schild statt eines Wegweisers.
 */
export interface Portal {
  name: string; x: number; y: number; w: number; h: number; target: string; targetSpawn: string; label: string;
  requiresFlag: string | null; lockedText: string | null; barrier: boolean;
}
export interface Spawn { x: number; y: number; dir: string }
/** kind 'crystal' = schwebender Kristall auf einer Kristallkachel (Licht + Sprite, siehe ambience.ts). */
export interface Light { name: string; kind: 'point' | 'crystal'; x: number; y: number; color: string; radius: number }
/** Fahne an einer Mauerkachel (x, y); face = sichtbare Mauerseite: 'sw' (zu y+1) oder 'se' (zu x+1). */
export interface MapFlag { name: string; x: number; y: number; color: string; face: 'sw' | 'se' }
/** Fläche in Kacheln, über der Kreaturen fliegen (nur Außenkarten). */
export interface Area { x: number; y: number; w: number; h: number }
/** Mehrfeldriges Objekt mit einem Sprite; x/y = hintere (obere) Ecke, w/h = Fußabdruck in Kacheln. */
export interface MapProp { name: string; sprite: string; x: number; y: number; w: number; h: number }
/** Kampfzone (Tiled-Rechteck combat_zone, Vorbereitung M3); key = zoneKey. In M2 beginnt dort kein Kampf. */
export interface CombatZone { key: string; x: number; y: number; w: number; h: number; minLevel: number; enemyGroup: string }
/** Gegner-Startpunkt (Tiled-Punkt enemy_spawn) in einer Kampfzone; Übungspuppen stehen auf einer Puppenkachel. */
export interface EnemySpawn { name: string; x: number; y: number; enemyKey: string; zoneKey: string }

export interface MapData {
  key: string;
  name: string;
  music: string;
  ambient: 'indoor' | 'outdoor';
  width: number;
  height: number;
  /** Bodenkachel-Name je Feld ([y][x]); '' = leer. */
  ground: string[][];
  /** Aufbau-Name je Feld ([y][x]); '' = keiner. */
  blocks: string[][];
  walkable: boolean[][];
  portals: Portal[];
  spawns: Record<string, Spawn>;
  lights: Light[];
  props: MapProp[];
  flags: MapFlag[];
  creatureArea: Area | null;
  combatZones: CombatZone[];
  enemySpawns: EnemySpawn[];
}

interface TiledProp { name: string; value: unknown }
interface TiledObject { name: string; type: string; x: number; y: number; width: number; height: number; properties?: TiledProp[] }
interface TiledLayer { name: string; type: string; data?: number[]; objects?: TiledObject[] }
export interface TiledMap {
  width: number; height: number; tileheight: number; orientation: string;
  properties?: TiledProp[];
  layers: TiledLayer[];
  tilesets: { firstgid: number; tiles?: { id: number; properties?: TiledProp[] }[] }[];
}

function props(list: TiledProp[] | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const p of list ?? []) out[p.name] = p.value;
  return out;
}

export function parseTiled(json: TiledMap): MapData {
  const { width, height } = json;
  const unit = json.tileheight || 32;
  const mp = props(json.properties);
  const names = new Map<number, { name: string; walkable: boolean }>();
  for (const ts of json.tilesets) {
    for (const t of ts.tiles ?? []) {
      const tp = props(t.properties);
      names.set(ts.firstgid + t.id, { name: String(tp.name ?? ''), walkable: tp.walkable === true });
    }
  }
  const grid = <T,>(v: T) => Array.from({ length: height }, () => Array.from({ length: width }, () => v));
  const ground = grid('');
  const blocks = grid('');
  const walkable = grid(false);
  const portals: Portal[] = [];
  const spawns: Record<string, Spawn> = {};
  const lights: Light[] = [];
  const mapProps: MapProp[] = [];
  const flags: MapFlag[] = [];
  let creatureArea: Area | null = null;
  const combatZones: CombatZone[] = [];
  const enemySpawns: EnemySpawn[] = [];
  for (const layer of json.layers) {
    if (layer.type === 'tilelayer' && layer.data) {
      if (layer.data.length !== width * height) throw new Error(`Ebene ${layer.name} passt nicht zur Kartengröße`);
      const isGround = layer.name === 'ground';
      layer.data.forEach((gid, i) => {
        const x = i % width, y = Math.floor(i / width);
        const info = names.get(gid);
        if (isGround) {
          ground[y]![x] = info?.name ?? '';
          walkable[y]![x] = gid !== 0 && (info?.walkable ?? false);
        } else if (gid !== 0) {
          blocks[y]![x] = info?.name ?? '';
          if (!(info?.walkable ?? false)) walkable[y]![x] = false;
        }
      });
    } else if (layer.type === 'objectgroup') {
      for (const o of layer.objects ?? []) {
        const op = props(o.properties);
        const x = o.x / unit, y = o.y / unit;
        if (o.type === 'spawn') spawns[o.name] = { x, y, dir: String(op.dir ?? 's') };
        else if (o.type === 'portal') {
          portals.push({
            name: o.name, x, y, w: o.width / unit, h: o.height / unit,
            target: String(op.target ?? ''), targetSpawn: String(op.targetSpawn ?? ''), label: String(op.label ?? ''),
            requiresFlag: op.requiresFlag ? String(op.requiresFlag) : null,
            lockedText: op.lockedText ? String(op.lockedText) : null,
            barrier: op.barrier === true,
          });
        } else if (o.type === 'light') {
          lights.push({ name: o.name, kind: op.kind === 'crystal' ? 'crystal' : 'point', x, y, color: String(op.color ?? '#FFD27A'), radius: Number(op.radius ?? 3) });
        } else if (o.type === 'flag') {
          flags.push({ name: o.name, x: Math.round(x), y: Math.round(y), color: String(op.color ?? '#5A3A9A'), face: op.face === 'se' ? 'se' : 'sw' });
        } else if (o.type === 'creature_path') {
          creatureArea = { x, y, w: o.width / unit, h: o.height / unit };
        }
        else if (o.type === 'combat_zone') {
          combatZones.push({
            key: String(op.zoneKey ?? ''), x, y, w: o.width / unit, h: o.height / unit,
            minLevel: Math.max(1, Math.trunc(Number(op.minLevel ?? 1)) || 1), enemyGroup: String(op.enemyGroup ?? ''),
          });
        } else if (o.type === 'enemy_spawn') {
          enemySpawns.push({ name: o.name, x, y, enemyKey: String(op.enemyKey ?? ''), zoneKey: String(op.zoneKey ?? '') });
        }
        else if (o.type === 'prop' && op.sprite) {
          mapProps.push({ name: o.name, sprite: String(op.sprite), x: Math.round(x), y: Math.round(y), w: Math.max(1, Math.round(o.width / unit)), h: Math.max(1, Math.round(o.height / unit)) });
        }
      }
    }
  }
  return {
    key: String(mp.key ?? ''), name: String(mp.name ?? ''), music: String(mp.music ?? ''),
    ambient: mp.ambient === 'outdoor' ? 'outdoor' : 'indoor',
    width, height, ground, blocks, walkable, portals, spawns, lights, props: mapProps, flags, creatureArea,
    combatZones, enemySpawns,
  };
}

export function isWalkable(map: MapData, x: number, y: number): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
  return map.walkable[Math.floor(y)]![Math.floor(x)]!;
}

/** Gleiche Regel wie der Server: Abtastung alle 0,25 Kacheln. */
export function segmentClear(map: MapData, ax: number, ay: number, bx: number, by: number): boolean {
  const dist = Math.hypot(bx - ax, by - ay);
  const steps = Math.max(1, Math.ceil(dist / 0.25));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (!isWalkable(map, ax + (bx - ax) * t, ay + (by - ay) * t)) return false;
  }
  return true;
}

export function portalAt(map: MapData, x: number, y: number): Portal | null {
  return map.portals.find((p) => x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h) ?? null;
}

/**
 * Nächster Durchgang, dessen Fläche höchstens range Kacheln entfernt ist (für den Interaktionsknopf).
 * hidden = Namen noch nicht entdeckter versteckter Durchgänge (werden nicht angeboten).
 */
export function nearestPortal(map: MapData, x: number, y: number, range: number, hidden?: ReadonlySet<string>): Portal | null {
  let best: Portal | null = null, bestD = range;
  for (const p of map.portals) {
    if (hidden?.has(p.name)) continue;
    const dx = Math.max(p.x - x, 0, x - (p.x + p.w)), dy = Math.max(p.y - y, 0, y - (p.y + p.h));
    const d = Math.hypot(dx, dy);
    if (d <= bestD) { best = p; bestD = d; }
  }
  return best;
}
