// Erzeugt die Karten in content/maps/*.json im Tiled-Format (orientation "isometric").
// Quelle sind die ASCII-Grundrisse unten; die erzeugten Dateien lassen sich mit dem Tiled-Editor öffnen.
// Aufruf: node tools/content/build-maps.mjs
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'content', 'maps');
const TW = 64;
const TH = 32;

// Kachelsatz: Böden (begehbar außer Wasser/Leere) und Blöcke (immer blockierend).
const TILES = [
  // id, name, kind, walkable, ascii
  [1, 'marble', 'ground', true, '.'],
  [2, 'stone', 'ground', true, ','],
  [3, 'grass', 'ground', true, '"'],
  [4, 'path', 'ground', true, ':'],
  [5, 'carpet', 'ground', true, '='],
  [6, 'water', 'ground', false, '~'],
  [7, 'wood', 'ground', true, '_'],
  [8, 'rune', 'ground', true, '*'],
  [20, 'wall', 'block', false, 'W'],
  [21, 'bookshelf', 'block', false, 'B'],
  [22, 'hedge', 'block', false, 'H'],
  [23, 'pillar', 'block', false, 'P'],
  [24, 'tree', 'block', false, 'T'],
  [25, 'lamp', 'block', false, 'L'],
  [26, 'railing', 'block', false, 'R'],
  [27, 'fountain', 'block', false, 'F'],
  [28, 'statue', 'block', false, 'S'],
  [29, 'desk', 'block', false, 'K'],
  [30, 'dais', 'block', false, 'O'],
  [31, 'crates', 'block', false, 'X'],
  [32, 'orrery', 'block', false, 'Q'],
  [33, 'gate', 'block', false, 'G'],
  [34, 'flowerbed', 'block', false, 'Y'],
  [35, 'crystal', 'block', false, 'C'],
  [36, 'barrier', 'block', false, '#'],
  // Übungspuppe: steht auf einem eigenen Block (niemand läuft hindurch); dazu gehört je ein enemy_spawn (siehe buildMap).
  [37, 'dummy', 'block', false, 'D'],
  // Gegnerplatz (M3-C Task 25): flacher Runenkreis, auf dem ein Standardgegner wartet (der Client zeichnet die Figur
  // darüber); blockierend wie die Puppe, dazu gehört je ein enemy_spawn eines anderen Gegners als der Puppe.
  [38, 'enemy_post', 'block', false, 'E'],
];

// Versperrte Bereiche: dahinter liegt (noch) keine Karte. Die Flags setzt kein Code – der Server
// lehnt den Durchgang ab (403 portal_locked) und schickt den Sperrtext; ohne Zielkarte bleibt er auch
// mit Flag zu. Texte stehen nur hier (Karteninhalt), Server und Client lesen sie aus der Karte.
const CHAPTER1_LOCK = 'Dieser Bereich öffnet sich mit Kapitel 1 (Meilenstein M5).';
const WORLDS_LOCK = 'Andere Welten folgen nach Kapitel 1.';
/** Barriere-Portal vor einer Barrierekachel '#' in der Rückwand (y = 0); das Sprite liegt darüber. */
function barrier(name, x, w, sprite, label, area, flag, text) {
  return {
    portal: { name, x, y: 1, w, h: 1, target: `arcantis.${area}`, targetSpawn: 'entry', label, requiresFlag: flag, lockedText: text, barrier: true },
    prop: { name: `${name}_barrier`, sprite, x, y: 0, w, h: 1 },
  };
}
// Versteckte Durchgänge führen in eine echte Karte, öffnen sich aber erst nach einer Entdeckung (Flag discovered:<key>).
const SECRET_LOCK = 'Die Rückwand dieser Nische klingt hohl, doch sie gibt nicht nach. Irgendwo in den Regalen muss der Mechanismus stecken.';
const BY_CHAR = new Map(TILES.map((t) => [t[4], t]));

/**
 * @param {object} def
 * @param {string} def.key
 * @param {string} def.name
 * @param {string} def.floor  ASCII-Zeichen des Standardbodens unter Blöcken
 * @param {string[]} def.rows ASCII-Grundriss, Zeile = y, Spalte = x
 * @param {{name: string, sprite: string, x: number, y: number, w: number, h: number}[]} [def.props] mehrfeldrige Props
 * @param {{name?: string, kind?: 'crystal', x: number, y: number, color: string, radius: number}[]} [def.lights]
 *   Lichtquellen; kind 'crystal' = schwebender Kristall, steht mittig auf einer Kristallkachel 'C'
 * @param {{name: string, x: number, y: number, face: 'sw' | 'se', color: string}[]} [def.flags]
 *   Fahnen an Mauerkacheln; face = sichtbare Mauerseite ('sw' zeigt zu y+1, 'se' zu x+1)
 * @param {{x: number, y: number, w: number, h: number}} [def.creatureArea] Flugfläche für Kreaturen (nur außen)
 * @param {{zoneKey: string, x: number, y: number, w: number, h: number, minLevel: number, enemyGroup: string, requiresFlag?: string}[]} [def.combatZones]
 *   Kampfzonen (Vorbereitung M3; in M2 beginnt dort kein Kampf); optional requiresFlag (Questvoraussetzung der ganzen Zone)
 * @param {{name: string, x: number, y: number, enemyKey: string, zoneKey: string, requiresFlag?: string, cooldownSeconds?: number}[]} [def.enemySpawns]
 *   Gegner-Startpunkte (Punkt, Kachelmitte); Übungspuppen stehen auf einer Puppenkachel 'D'. Optional: requiresFlag
 *   (Voraussetzung zum Herausfordern) und cooldownSeconds (Abklingzeit nach Sieg; fehlt sie, gilt serverseitig 60 s).
 *   Der Server adressiert einen Spawn global als „<Kartenschlüssel>:<name>“ (höchstens 64 Zeichen).
 */
function buildMap(def) {
  const height = def.rows.length;
  const width = Math.max(...def.rows.map((r) => r.length));
  def.rows.forEach((r, y) => { if (r.length !== width) throw new Error(`${def.key}: Zeile ${y} hat ${r.length} statt ${width} Zeichen`); });
  const ground = [];
  const blocks = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const ch = def.rows[y][x] ?? ' ';
      if (ch === ' ') { ground.push(0); blocks.push(0); continue; }
      const t = BY_CHAR.get(ch);
      if (!t) throw new Error(`${def.key}: unbekanntes Zeichen '${ch}' bei ${x},${y}`);
      if (t[2] === 'ground') { ground.push(t[0]); blocks.push(0); }
      else { ground.push(BY_CHAR.get(def.floor)[0]); blocks.push(t[0]); }
    }
  }
  let id = 1;
  const obj = (type, name, x, y, props = {}, w = 1, h = 1) => ({
    id: id++, name, type, x: x * TH, y: y * TH, width: w * TH, height: h * TH, rotation: 0, visible: true,
    properties: Object.entries(props).map(([pname, value]) => ({
      name: pname, type: typeof value === 'number' ? (Number.isInteger(value) ? 'int' : 'float') : typeof value === 'boolean' ? 'bool' : 'string', value,
    })),
  });
  const objects = [
    ...def.spawns.map((s) => obj('spawn', s.name, s.x, s.y, { dir: s.dir })),
    ...def.portals.map((p) => obj('portal', p.name, p.x, p.y, {
      target: p.target, targetSpawn: p.targetSpawn, label: p.label, ...(p.requiresFlag ? { requiresFlag: p.requiresFlag, lockedText: p.lockedText } : {}),
      ...(p.barrier ? { barrier: true } : {}),
    }, p.w, p.h)),
    ...(def.lights ?? []).map((l) => obj('light', l.name ?? `light${id}`, l.x, l.y, { color: l.color, radius: l.radius, ...(l.kind ? { kind: l.kind } : {}) })),
    ...(def.flags ?? []).map((f) => obj('flag', f.name, f.x, f.y, { color: f.color, face: f.face })),
    ...(def.combatZones ?? []).map((z) => obj('combat_zone', z.zoneKey, z.x, z.y, {
      zoneKey: z.zoneKey, minLevel: z.minLevel, enemyGroup: z.enemyGroup, ...(z.requiresFlag ? { requiresFlag: z.requiresFlag } : {}),
    }, z.w, z.h)),
    ...(def.enemySpawns ?? []).map((e) => ({ ...obj('enemy_spawn', e.name, e.x, e.y, {
      enemyKey: e.enemyKey, zoneKey: e.zoneKey,
      ...(e.requiresFlag ? { requiresFlag: e.requiresFlag } : {}),
      ...(e.cooldownSeconds !== undefined ? { cooldownSeconds: e.cooldownSeconds } : {}),
    }, 0, 0), point: true })),
    ...(def.creatureArea ? [obj('creature_path', 'sky', def.creatureArea.x, def.creatureArea.y, {}, def.creatureArea.w, def.creatureArea.h)] : []),
    // Mehrfeldrige Props: ein Sprite (Schlüssel aus client/public/world/manifest.json) über dem Fußabdruck.
    // Die Blockkacheln darunter bleiben für die Kollision bestehen; der Client zeichnet sie nicht einzeln.
    ...(def.props ?? []).map((p) => {
      for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) {
        if (x >= width || y >= height) throw new Error(`${def.key}: Prop ${p.name} ragt aus der Karte`);
      }
      return obj('prop', p.name, p.x, p.y, { sprite: p.sprite }, p.w, p.h);
    }),
  ];
  // Kristalle: jede Kristallkachel braucht genau ein Kristalllicht in ihrer Mitte (und umgekehrt).
  const charAt = (x, y) => def.rows[y]?.[x] ?? ' ';
  const crystalLights = (def.lights ?? []).filter((l) => l.kind === 'crystal');
  for (const l of crystalLights) {
    if (l.x % 1 !== 0.5 || l.y % 1 !== 0.5 || charAt(Math.floor(l.x), Math.floor(l.y)) !== 'C') {
      throw new Error(`${def.key}: Kristalllicht ${l.x},${l.y} steht nicht mittig auf einer Kristallkachel`);
    }
  }
  def.rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === 'C' && !crystalLights.some((l) => Math.floor(l.x) === x && Math.floor(l.y) === y)) throw new Error(`${def.key}: Kristallkachel ${x},${y} ohne Kristalllicht`);
  }));
  for (const f of def.flags ?? []) {
    const [fx, fy] = f.face === 'sw' ? [f.x, f.y + 1] : [f.x + 1, f.y];
    if (charAt(f.x, f.y) !== 'W' || charAt(fx, fy) === 'W') throw new Error(`${def.key}: Fahne ${f.name} hängt nicht an einer freien Mauerseite`);
  }
  for (const p of def.portals.filter((q) => q.barrier)) {
    for (let x = p.x; x < p.x + p.w; x++) if (charAt(x, p.y - 1) !== '#') throw new Error(`${def.key}: Barriere ${p.name} ohne Barrierekachel bei ${x},${p.y - 1}`);
  }
  // Kampfzonen: eindeutige Schlüssel, Spawns liegen in ihrer Zone; jede Puppenkachel hat genau einen Puppen-Spawn.
  const zones = new Map((def.combatZones ?? []).map((z) => [z.zoneKey, z]));
  if (zones.size !== (def.combatZones ?? []).length) throw new Error(`${def.key}: doppelte Kampfzone`);
  for (const z of def.combatZones ?? []) {
    if (z.requiresFlag !== undefined && !/^[a-z0-9_.:]{1,64}$/.test(z.requiresFlag)) throw new Error(`${def.key}: Zone ${z.zoneKey} mit ungültigem requiresFlag`);
  }
  for (const e of def.enemySpawns ?? []) {
    const z = zones.get(e.zoneKey);
    if (!z) throw new Error(`${def.key}: Spawn ${e.name} ohne Zone ${e.zoneKey}`);
    if (!/^[a-z0-9_]{1,48}$/.test(e.name) || `${def.key}:${e.name}`.length > 64) throw new Error(`${def.key}: ungültiger Spawn-Name ${e.name}`);
    if (e.cooldownSeconds !== undefined && (!Number.isInteger(e.cooldownSeconds) || e.cooldownSeconds < 0)) {
      throw new Error(`${def.key}: Spawn ${e.name} mit ungültiger Abklingzeit`);
    }
    if (e.requiresFlag !== undefined && !/^[a-z0-9_.:]{1,64}$/.test(e.requiresFlag)) throw new Error(`${def.key}: Spawn ${e.name} mit ungültigem requiresFlag`);
    if (e.x < z.x || e.y < z.y || e.x > z.x + z.w || e.y > z.y + z.h) throw new Error(`${def.key}: Spawn ${e.name} liegt nicht in ${e.zoneKey}`);
    if (e.enemyKey === 'training_dummy' && (e.x % 1 !== 0.5 || e.y % 1 !== 0.5 || charAt(Math.floor(e.x), Math.floor(e.y)) !== 'D')) {
      throw new Error(`${def.key}: Übungspuppe ${e.name} steht nicht mittig auf einer Puppenkachel`);
    }
  }
  for (const e of def.enemySpawns ?? []) {
    if (e.enemyKey !== 'training_dummy' && (e.x % 1 !== 0.5 || e.y % 1 !== 0.5 || charAt(Math.floor(e.x), Math.floor(e.y)) !== 'E')) {
      throw new Error(`${def.key}: Gegner ${e.name} steht nicht mittig auf einem Gegnerplatz`);
    }
  }
  def.rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === 'D' && !(def.enemySpawns ?? []).some((e) => e.enemyKey === 'training_dummy' && Math.floor(e.x) === x && Math.floor(e.y) === y)) {
      throw new Error(`${def.key}: Puppenkachel ${x},${y} ohne Spawn`);
    }
    if (ch === 'E' && !(def.enemySpawns ?? []).some((e) => e.enemyKey !== 'training_dummy' && Math.floor(e.x) === x && Math.floor(e.y) === y)) {
      throw new Error(`${def.key}: Gegnerplatz ${x},${y} ohne Spawn`);
    }
  }));
  if (def.creatureArea && def.ambient !== 'outdoor') throw new Error(`${def.key}: Kreaturen nur über Außenkarten`);
  return {
    compressionlevel: -1,
    type: 'map',
    version: '1.10',
    tiledversion: '1.11.0',
    orientation: 'isometric',
    renderorder: 'right-down',
    infinite: false,
    width, height, tilewidth: TW, tileheight: TH,
    nextlayerid: 4, nextobjectid: id,
    properties: [
      { name: 'key', type: 'string', value: def.key },
      { name: 'name', type: 'string', value: def.name },
      { name: 'music', type: 'string', value: def.music },
      { name: 'ambient', type: 'string', value: def.ambient },
    ],
    layers: [
      { id: 1, name: 'ground', type: 'tilelayer', width, height, x: 0, y: 0, opacity: 1, visible: true, data: ground },
      { id: 2, name: 'blocks', type: 'tilelayer', width, height, x: 0, y: 0, opacity: 1, visible: true, data: blocks },
      { id: 3, name: 'objects', type: 'objectgroup', draworder: 'topdown', x: 0, y: 0, opacity: 1, visible: true, objects },
    ],
    tilesets: [{
      firstgid: 1,
      name: 'arcantis-procedural',
      tilewidth: TW, tileheight: TH * 3, tilecount: TILES.length, columns: 0, margin: 0, spacing: 0,
      grid: { orientation: 'isometric', width: TW, height: TH },
      tiles: TILES.map(([tid, name, kind, walkable]) => ({
        id: tid - 1,
        // Grafiken entstehen im Client prozedural; das Bild dient nur der Anzeige im Tiled-Editor.
        image: `../../tools/content/tiled-preview/${name}.png`, imagewidth: TW, imageheight: TH * 3,
        properties: [
          { name: 'name', type: 'string', value: name },
          { name: 'kind', type: 'string', value: kind },
          { name: 'walkable', type: 'bool', value: walkable },
        ],
      })),
    }],
  };
}


// ---------------------------------------------------------------------------
// Zehn Gebiete: sieben begehbare Karten, drei sichtbar versperrte Bereiche (nur als Barriere-Portal).
//   Portalhalle ↔ Eingangshalle ↔ Akademieplatz ↔ Marktplatz / Trainingsarena
//                 Eingangshalle ↔ Halle der Schulen, Bibliothek
//   Versperrt: Verbotener Garten (Platz), Wohnviertel (Markt), Katakomben-Eingang (Bibliothek),
//   dazu die schlafenden Weltportale der Portalhalle.
// Sprites schauen nach Südwest (Tore, Bögen, Türen: Rückwand y = 0) bzw. Südost (Fassaden: Westwand x = 0).

const SCHOOL_KEYS = ['inferno', 'frost', 'tempest', 'nature', 'umbra', 'celestial', 'astral', 'chronos'];
const SCHOOLS = new Map(JSON.parse(readFileSync(join(ROOT, 'shared', 'data', 'schools.json'), 'utf8')).schools.map((s) => [s.key, s]));
const schoolColor = (key) => SCHOOLS.get(key).colors[0];

// Portalhalle: Ankunft, Tutorialbeginn. Hinten der Portalring mit zwei schlafenden Weltportalen, vorne der Ausgang.
const worldWest = barrier('to_world_west', 4, 2, 'barrier_arch', 'Schlafendes Weltportal', 'worlds', 'chapter1.complete', WORLDS_LOCK);
const worldEast = barrier('to_world_east', 13, 2, 'barrier_arch', 'Schlafendes Weltportal', 'worlds', 'chapter1.complete', WORLDS_LOCK);
const portalHall = buildMap({
  key: 'arcantis.portal_hall',
  name: 'Portalhalle',
  music: 'hall',
  ambient: 'indoor',
  floor: '.',
  rows: [
    'WWWW##WWWWWWW##WWW',
    'WL.....COOOOC....L',
    'W..P....OOOO...P.R',
    'W.......*==*.....R',
    'W..P....====...P.R',
    'W.......====.....R',
    'W..P.....==....P.R',
    'W.........=......R',
    'WK........=......K',
    'W.........=......R',
    'W..P......=....P.R',
    'W.........=......R',
    'WL........=......L',
    'W.........=......R',
    'RRRRRRRR..=..RRRRR',
    '        ..=..     ',
  ],
  props: [
    { name: 'portal_dais', sprite: 'dais', x: 8, y: 1, w: 4, h: 2 },
    worldWest.prop, worldEast.prop,
  ],
  spawns: [
    { name: 'start', x: 10.5, y: 4.5, dir: 's' },
    { name: 'from_entrance', x: 10.5, y: 13.5, dir: 'n' },
  ],
  portals: [
    // Seit der Ankunft auf dem Akademieplatz (Task 7) wartet Liora in der Eingangshalle: der Ausgang ist frei.
    { name: 'to_entrance', x: 8, y: 15, w: 5, h: 1, target: 'arcantis.entrance_hall', targetSpawn: 'from_portal_hall', label: 'Eingangshalle' },
    worldWest.portal, worldEast.portal,
  ],
  lights: [
    { name: 'portal', x: 10, y: 2, color: '#9A6CE0', radius: 6 },
    { x: 1.5, y: 1.5, color: '#FFD27A', radius: 3 }, { x: 17.5, y: 1.5, color: '#FFD27A', radius: 3 },
    { x: 1.5, y: 12.5, color: '#FFD27A', radius: 3 }, { x: 17.5, y: 12.5, color: '#FFD27A', radius: 3 },
    { name: 'crystal_west', kind: 'crystal', x: 7.5, y: 1.5, color: '#9A6CE0', radius: 2.5 },
    { name: 'crystal_east', kind: 'crystal', x: 12.5, y: 1.5, color: '#9A6CE0', radius: 2.5 },
    { name: 'world_west', x: 5, y: 1.3, color: '#9FD4FF', radius: 2.2 },
    { name: 'world_east', x: 14, y: 1.3, color: '#9FD4FF', radius: 2.2 },
  ],
  // Fahnensatz der Akademie: Violett an der Rückwand, Mitternachtsblau an der Seitenwand.
  flags: [
    { name: 'banner_back_1', x: 2, y: 0, face: 'sw', color: '#5A3A9A' },
    { name: 'banner_back_2', x: 16, y: 0, face: 'sw', color: '#5A3A9A' },
    { name: 'banner_side_1', x: 0, y: 6, face: 'se', color: '#2A3F7A' },
    { name: 'banner_side_2', x: 0, y: 10, face: 'se', color: '#2A3F7A' },
  ],
});

// Eingangshalle: Verteiler im Inneren. Hinten die Tore zur Halle der Schulen und zur Bibliothek,
// rechts vorne das große Tor auf den Platz, vorne der Gang zur Portalhalle.
const entranceHall = buildMap({
  key: 'arcantis.entrance_hall',
  name: 'Eingangshalle',
  music: 'hall',
  ambient: 'indoor',
  floor: '.',
  rows: [
    'WWWWWGGGWWWWWGGGWWWW ',
    'WL....=.......=...LR ',
    'W.....=.......=....R ',
    'W..P..=.......=..P.R ',
    'W.....=...S...=....R ',
    'W.....=.......=....R ',
    'W.....=.......=......',
    'W.....===============',
    'W.........=..........',
    'W.........=........R ',
    'W.........=........R ',
    'W..P......=......P.R ',
    'WL......C.=.C.....LR ',
    'RRRRRRRRR.=.RRRRRRRR ',
    '         .=.         ',
  ],
  props: [
    { name: 'school_gate', sprite: 'gate', x: 5, y: 0, w: 3, h: 1 },
    { name: 'library_gate', sprite: 'gate', x: 13, y: 0, w: 3, h: 1 },
  ],
  spawns: [
    { name: 'from_portal_hall', x: 10.5, y: 12.5, dir: 'n' },
    { name: 'from_plaza', x: 18.5, y: 7.5, dir: 'nw' },
    { name: 'from_school_hall', x: 6.5, y: 2.5, dir: 's' },
    { name: 'from_library', x: 14.5, y: 2.5, dir: 's' },
  ],
  portals: [
    { name: 'to_school_hall', x: 5, y: 1, w: 3, h: 1, target: 'arcantis.school_hall', targetSpawn: 'from_entrance', label: 'Halle der Schulen' },
    { name: 'to_library', x: 13, y: 1, w: 3, h: 1, target: 'arcantis.library', targetSpawn: 'from_entrance', label: 'Bibliothek' },
    { name: 'to_plaza', x: 20, y: 6, w: 1, h: 3, target: 'arcantis.plaza', targetSpawn: 'from_entrance', label: 'Akademieplatz' },
    { name: 'to_portal_hall', x: 9, y: 14, w: 3, h: 1, target: 'arcantis.portal_hall', targetSpawn: 'from_entrance', label: 'Portalhalle' },
  ],
  lights: [
    { x: 1.5, y: 1.5, color: '#FFD27A', radius: 3 }, { x: 18.5, y: 1.5, color: '#FFD27A', radius: 3 },
    { x: 1.5, y: 12.5, color: '#FFD27A', radius: 3 }, { x: 18.5, y: 12.5, color: '#FFD27A', radius: 3 },
    { name: 'founders', x: 10.5, y: 6, color: '#E8C15A', radius: 4 },
    { name: 'crystal_west', kind: 'crystal', x: 8.5, y: 12.5, color: '#9A6CE0', radius: 2.5 },
    { name: 'crystal_east', kind: 'crystal', x: 12.5, y: 12.5, color: '#9A6CE0', radius: 2.5 },
  ],
  flags: [
    { name: 'banner_back_1', x: 3, y: 0, face: 'sw', color: '#5A3A9A' },
    { name: 'banner_back_2', x: 10, y: 0, face: 'sw', color: '#7A2433' },
    { name: 'banner_back_3', x: 17, y: 0, face: 'sw', color: '#5A3A9A' },
    { name: 'banner_side_1', x: 0, y: 4, face: 'se', color: '#2A3F7A' },
    { name: 'banner_side_2', x: 0, y: 9, face: 'se', color: '#2A3F7A' },
  ],
});

// Halle der Schulen: acht Stationen an der Rückwand (Fahne in Schulfarbe, Pult, Runenfeld für die
// Lehrkraft, siehe content/npcs.json), in der Mitte ein Lehrpodium.
const schoolHall = buildMap({
  key: 'arcantis.school_hall',
  name: 'Halle der Schulen',
  music: 'hall',
  ambient: 'indoor',
  floor: '.',
  rows: [
    'W'.repeat(33),
    'W' + '...P'.repeat(7) + '...' + 'R',
    'W' + 'K*..'.repeat(7) + 'K*.' + 'R',
    'W' + '.'.repeat(31) + 'R',
    'W' + '.'.repeat(31) + 'R',
    'W' + '='.repeat(31) + 'R',
    'W' + '.'.repeat(13) + 'OOOO' + '.'.repeat(14) + 'R',
    'W' + '.'.repeat(7) + 'S' + '.'.repeat(5) + 'OOOO' + '.'.repeat(6) + 'S' + '.'.repeat(7) + 'R',
    'W' + '.'.repeat(15) + '=' + '.'.repeat(15) + 'R',
    'WL' + '.'.repeat(12) + 'C.=.C' + '.'.repeat(12) + 'LR',
    'R'.repeat(15) + '.=.' + 'R'.repeat(15),
    ' '.repeat(15) + '.=.' + ' '.repeat(15),
  ],
  props: [
    { name: 'teaching_dais', sprite: 'dais', x: 14, y: 6, w: 4, h: 2 },
  ],
  spawns: [
    { name: 'from_entrance', x: 16.5, y: 8.5, dir: 'n' },
  ],
  portals: [
    { name: 'to_entrance', x: 15, y: 11, w: 3, h: 1, target: 'arcantis.entrance_hall', targetSpawn: 'from_school_hall', label: 'Eingangshalle' },
  ],
  lights: [
    // Station i: Runenfeld (2 + 4i, 2) im Licht der Schulfarbe.
    ...SCHOOL_KEYS.map((key, i) => ({ name: `station_${key}`, x: 2.5 + 4 * i, y: 2.5, color: schoolColor(key), radius: 2.2 })),
    { name: 'dais', x: 16, y: 7, color: '#9A6CE0', radius: 4 },
    { x: 1.5, y: 9.5, color: '#FFD27A', radius: 3 }, { x: 31.5, y: 9.5, color: '#FFD27A', radius: 3 },
    { name: 'crystal_west', kind: 'crystal', x: 14.5, y: 9.5, color: '#9A6CE0', radius: 2.5 },
    { name: 'crystal_east', kind: 'crystal', x: 18.5, y: 9.5, color: '#9A6CE0', radius: 2.5 },
  ],
  flags: SCHOOL_KEYS.map((key, i) => ({ name: `banner_${key}`, x: 2 + 4 * i, y: 0, face: 'sw', color: schoolColor(key) })),
});

// Akademieplatz: Knotenpunkt mit Brunnen. Westen: Fassade der Eingangshalle; Norden: Arenator, Markttor,
// Runenbarriere zum Verbotenen Garten.
const garden = barrier('to_garden', 24, 2, 'barrier_arch', 'Verbotener Garten', 'garden', 'chapter1.garden', CHAPTER1_LOCK);
const plaza = buildMap({
  key: 'arcantis.plaza',
  name: 'Akademieplatz',
  music: 'plaza',
  ambient: 'outdoor',
  floor: ',',
  rows: [
    'WWWWGGGGWWWWWWWWWWGGGWWW##WWW',
    'WT"",,,,,""""L,,,C,,,CL"""""T',
    'W""Y""::::"""",,,,,,,,""""Y"H',
    'W""""::,,::"""",,,,,,"""""""H',
    'WL"":,,,,,,:,,,,,,,,,,,,,"""H',
    'W""":,,,,,,,,,,,,,,,,,,,,:""H',
    'WH""::,,,,,,,,,,,,,,,,,,,:"TH',
    'WH"""::,,,,,,~~~,,,,,,,,::""H',
    'WW""""::,,,,~FFF~,,,,,,::"""H',
    'WW,,,,,,,,,,~FSF~,,,,,,,,,,,H',
    'WW,,,,,,,,,,~FFF~,,,,,,,,,,,H',
    'WW""""::,,,,,~~~,,,,,,,::"""H',
    'WH"""::,,,,,,,,,,,,,,,,,::""H',
    'WH""::,,,,,,,,,,,,,,,,E,,:"TH',
    'W""":E,,,,,,,,,,,,,,,,,,,:""H',
    'WL"":,,,,X,,,,,,,,,,,,,,,"""H',
    'W""""::,XX,,,,,,,,,,,,,::"""H',
    'W""Y""::,,,,::::::::,,::"""YH',
    'WT""""""""""":::""""""""""""T',
    'HHHHHHHHHHHHHHHHHHHHHHHHHHHHH',
  ],
  props: [
    // Brunnenbecken samt Wasserring (Ecken des 5×5-Felds sind Pflaster).
    { name: 'fountain', sprite: 'fountain', x: 12, y: 7, w: 5, h: 5 },
    { name: 'entrance_facade', sprite: 'facade_hall', x: 0, y: 8, w: 2, h: 4 },
    { name: 'arena_gate', sprite: 'arena_arch', x: 4, y: 0, w: 4, h: 1 },
    { name: 'market_gate', sprite: 'gate', x: 18, y: 0, w: 3, h: 1 },
    garden.prop,
  ],
  spawns: [
    // Ankunft neuer Figuren (Ankunftssequenz): Blick nach Westen auf Vaelorian (5.5|8.5, content/npcs.json) und die Fassade.
    { name: 'arrival', x: 7.5, y: 8.5, dir: 'w' },
    { name: 'from_entrance', x: 4.5, y: 9.5, dir: 'se' },
    { name: 'from_market', x: 19.5, y: 2.5, dir: 's' },
    { name: 'from_arena', x: 5.5, y: 2.5, dir: 's' },
  ],
  portals: [
    { name: 'to_entrance', x: 2, y: 9, w: 1, h: 2, target: 'arcantis.entrance_hall', targetSpawn: 'from_plaza', label: 'Eingangshalle' },
    { name: 'to_arena', x: 4, y: 1, w: 4, h: 1, target: 'arcantis.arena', targetSpawn: 'from_plaza', label: 'Trainingsarena' },
    { name: 'to_market', x: 18, y: 1, w: 3, h: 1, target: 'arcantis.market', targetSpawn: 'from_plaza', label: 'Marktplatz' },
    garden.portal,
  ],
  lights: [
    { x: 13.5, y: 1.5, color: '#FFD27A', radius: 3 }, { x: 22.5, y: 1.5, color: '#FFD27A', radius: 3 },
    { x: 1.5, y: 4.5, color: '#FFD27A', radius: 3 }, { x: 1.5, y: 15.5, color: '#FFD27A', radius: 3 },
    { name: 'fountain', x: 14.5, y: 9.5, color: '#59CBE8', radius: 4 },
    { name: 'entrance_door', x: 2.6, y: 10, color: '#FFD27A', radius: 3 },
    { name: 'arena_braziers', x: 6, y: 1.3, color: '#FF9A4A', radius: 3 },
    { name: 'garden_barrier', x: 25, y: 1.3, color: '#9FD4FF', radius: 2.5 },
    { name: 'crystal_gate_west', kind: 'crystal', x: 17.5, y: 1.5, color: '#7FD8F0', radius: 2.5 },
    { name: 'crystal_gate_east', kind: 'crystal', x: 21.5, y: 1.5, color: '#7FD8F0', radius: 2.5 },
  ],
  flags: [
    { name: 'banner_arena_west', x: 2, y: 0, face: 'sw', color: '#7A2433' },
    { name: 'banner_arena_east', x: 9, y: 0, face: 'sw', color: '#7A2433' },
    { name: 'banner_market', x: 15, y: 0, face: 'sw', color: '#1F5E5A' },
    { name: 'banner_garden', x: 27, y: 0, face: 'sw', color: '#1F5E5A' },
    { name: 'banner_west_wall', x: 0, y: 5, face: 'se', color: '#5A3A9A' },
    { name: 'banner_west_wall_2', x: 0, y: 14, face: 'se', color: '#5A3A9A' },
  ],
  creatureArea: { x: 0, y: 0, w: 29, h: 20 },
  // M3-C Task 25: Frostling (Osten, vor den Hecken) und Kristallwächter (Südwesten, bei den Kisten) – abseits der
  // Durchgänge, der Wanderbereiche von Cassian und Mirela und der Entdeckungen (Platzierungstest client/src/game/combat.test.ts).
  combatZones: [{ zoneKey: 'plaza.courtyard', x: 1, y: 1, w: 27, h: 18, minLevel: 1, enemyGroup: 'courtyard_spirits' }],
  enemySpawns: [
    { name: 'frostling_east', x: 22.5, y: 13.5, enemyKey: 'frostling', zoneKey: 'plaza.courtyard', cooldownSeconds: 60 },
    { name: 'crystal_warden_west', x: 5.5, y: 14.5, enemyKey: 'crystal_warden', zoneKey: 'plaza.courtyard', cooldownSeconds: 60 },
  ],
});

// Bibliothek: Wenna Quill, Regalreihen, Orrery. In der Rückwand die verschlossene Tür zu den Katakomben.
const catacombs = barrier('to_catacombs', 9, 2, 'locked_door', 'Katakomben-Eingang', 'catacombs', 'chapter1.catacombs', CHAPTER1_LOCK);
const library = buildMap({
  key: 'arcantis.library',
  name: 'Bibliothek',
  music: 'library',
  ambient: 'indoor',
  floor: '_',
  rows: [
    'WWWWWWWWW##WWWWWWWWWWWW',
    'WBBBBB_L____L__BBBBB_BB',
    'W_____________________R',
    'W_BBB__BBB____BBB__BBBR',
    'W__E__________________R',
    'W_BBB__BBB____BBB__BBBR',
    'W__________==______E__R',
    'WL________====________L',
    'W_K__K___==QQ==___K__KR',
    'W________==QQ==_______R',
    'W_________====________R',
    'W__________==_________R',
    'W_BBB__BBB_==_BBB__BBBR',
    'W__________==_________R',
    'W_BBB__BBB_==_BBB__BBBR',
    'WL_________==_________L',
    'RRRRRRRRRR_==_RRRRRRRRR',
    '          _==_         ',
  ],
  props: [
    { name: 'orrery', sprite: 'orrery', x: 11, y: 8, w: 2, h: 2 },
    catacombs.prop,
  ],
  spawns: [
    { name: 'from_entrance', x: 12, y: 15.5, dir: 'n' },
    { name: 'from_archive', x: 20.5, y: 2.5, dir: 's' },
  ],
  portals: [
    { name: 'to_entrance', x: 10, y: 17, w: 4, h: 1, target: 'arcantis.entrance_hall', targetSpawn: 'from_library', label: 'Eingangshalle' },
    catacombs.portal,
    // Versteckter Durchgang in der Regalnische (20|1): echte Zielkarte, aber erst nach der Entdeckung
    // „library_hollow_shelf“ (content/discoveries.json) offen. Der Client zeigt ihn vorher nicht an.
    {
      name: 'to_quiet_archive', x: 20, y: 1, w: 1, h: 1, target: 'arcantis.quiet_archive', targetSpawn: 'from_library', label: 'Stilles Archiv',
      requiresFlag: 'discovered:library_hollow_shelf', lockedText: SECRET_LOCK,
    },
  ],
  lights: [
    { name: 'orrery', x: 12, y: 9, color: '#E8C15A', radius: 5 },
    { x: 1.5, y: 7.5, color: '#FFD27A', radius: 3 }, { x: 22.5, y: 7.5, color: '#FFD27A', radius: 3 },
    { x: 1.5, y: 15.5, color: '#FFD27A', radius: 3 }, { x: 22.5, y: 15.5, color: '#FFD27A', radius: 3 },
    { x: 7.5, y: 1.5, color: '#FFD27A', radius: 2.5 }, { x: 12.5, y: 1.5, color: '#FFD27A', radius: 2.5 },
  ],
  flags: [
    { name: 'banner_back_1', x: 6, y: 0, face: 'sw', color: '#1F5E5A' },
    { name: 'banner_back_2', x: 14, y: 0, face: 'sw', color: '#1F5E5A' },
    { name: 'banner_side_1', x: 0, y: 4, face: 'se', color: '#5A3A9A' },
    { name: 'banner_side_2', x: 0, y: 11, face: 'se', color: '#5A3A9A' },
  ],
  // M3-C Task 25: Bücherwurm (Westflügel, zwischen den Regalreihen) und Schattengeist (Ostflügel, vor den Regalen), außerhalb von Wennas
  // Wanderbereich und abseits der Entdeckungen.
  combatZones: [{ zoneKey: 'library.stacks', x: 1, y: 2, w: 21, h: 14, minLevel: 1, enemyGroup: 'library_creatures' }],
  enemySpawns: [
    { name: 'book_wyrm_west', x: 3.5, y: 4.5, enemyKey: 'book_wyrm', zoneKey: 'library.stacks', cooldownSeconds: 60 },
    { name: 'shadow_spirit_east', x: 19.5, y: 6.5, enemyKey: 'shadow_spirit', zoneKey: 'library.stacks', cooldownSeconds: 60 },
  ],
});

// Marktplatz: Stände an der Rückwand (seitlich mit Kisten/Beeten abgeschlossen, damit niemand hinter einem
// Stand verschwindet), Pflanzinsel mit Laternen in der Mitte, hinten das verschlossene Tor zum Wohnviertel.
const residential = barrier('to_residential', 11, 2, 'locked_door', 'Wohnviertel', 'residential', 'chapter1.residential', CHAPTER1_LOCK);
const market = buildMap({
  key: 'arcantis.market',
  name: 'Marktplatz',
  music: 'market',
  ambient: 'outdoor',
  floor: ',',
  rows: [
    'WWWWWWWWWWW##WWWWWWWWWWW',
    'WYXXYXXL,,,,,,,,LXXYXXYH',
    'WYXXYXX,,,,,,,,,YXXYXX,H',
    'W,,,,,,,,,,::,,,,,,,,,,H',
    'W,,,,,,,,,,::,,,,,,,,,,H',
    'WT,,,,,,,,,::,,,,,,,,,TH',
    'W,,,,,,,,,,::,,,,,,,,,,H',
    'W,,,,X,,,,,::,,,,,X,,,,H',
    'W,,,,,,,,L::::L,,,,,,,,H',
    'W,,,,,,,,,:YY:,,,,,,,,,H',
    'W,,,,,,,,,:YY:,,,,,,,,,H',
    'W,,,,,,,,L::::L,,,,,,,,H',
    'W,,,,,,,,,,::,,,,,,,,,,H',
    'WT,,,,,,,,,::,,,,,,,,,TH',
    'W,,,X,,,,,,::,,,,,,X,,,H',
    'W,,,,,,,,,,::,,,,,,,,,,H',
    'HHHHHHHHHHH::HHHHHHHHHHH',
    '           ::           ',
  ],
  props: [
    { name: 'stall_potions_west', sprite: 'stall_potions', x: 2, y: 1, w: 2, h: 2 },
    { name: 'stall_books_west', sprite: 'stall_books', x: 5, y: 1, w: 2, h: 2 },
    { name: 'stall_books_east', sprite: 'stall_books', x: 17, y: 1, w: 2, h: 2 },
    { name: 'stall_potions_east', sprite: 'stall_potions', x: 20, y: 1, w: 2, h: 2 },
    residential.prop,
  ],
  spawns: [
    { name: 'from_plaza', x: 12, y: 15.5, dir: 'n' },
  ],
  portals: [
    { name: 'to_plaza', x: 11, y: 17, w: 2, h: 1, target: 'arcantis.plaza', targetSpawn: 'from_market', label: 'Akademieplatz' },
    residential.portal,
  ],
  lights: [
    { x: 7.5, y: 1.5, color: '#FFD27A', radius: 3 }, { x: 16.5, y: 1.5, color: '#FFD27A', radius: 3 },
    { x: 9.5, y: 8.5, color: '#FFD27A', radius: 3 }, { x: 14.5, y: 8.5, color: '#FFD27A', radius: 3 },
    { x: 9.5, y: 11.5, color: '#FFD27A', radius: 3 }, { x: 14.5, y: 11.5, color: '#FFD27A', radius: 3 },
    { name: 'stall_potions', x: 3, y: 3.2, color: '#C07AF0', radius: 2 },
    { name: 'stall_books', x: 18, y: 3.2, color: '#5FD0C0', radius: 2 },
  ],
  flags: [
    { name: 'banner_back_1', x: 9, y: 0, face: 'sw', color: '#8A5A1F' },
    { name: 'banner_back_2', x: 14, y: 0, face: 'sw', color: '#8A5A1F' },
    { name: 'banner_west_1', x: 0, y: 4, face: 'se', color: '#1F5E5A' },
    { name: 'banner_west_2', x: 0, y: 11, face: 'se', color: '#1F5E5A' },
  ],
  creatureArea: { x: 0, y: 0, w: 24, h: 18 },
});

// Trainingsarena: Kampffläche im Geländerring mit Sternbild-Runen in der Mitte, Fahnen aller acht Schulen.
// Zurück auf den Platz durch denselben Arenabogen (Rückwand).
const arenaBanners = [2, 4, 6, 8, 15, 17, 19, 21];
const arena = buildMap({
  key: 'arcantis.arena',
  name: 'Trainingsarena',
  music: 'arena',
  ambient: 'outdoor',
  floor: ',',
  rows: [
    'WWWWWWWWWWGGGGWWWWWWWWWW',
    'WL' + ','.repeat(20) + 'LR',
    'W' + ','.repeat(22) + 'R',
    'W,,RRRRRRRR,,RRRRRRRR,,R',
    'W,,R' + ':'.repeat(16) + 'R,,R',
    'WS,R' + ':'.repeat(16) + 'R,SR',
    'W,,R::D' + ':'.repeat(10) + 'E::R,,R',
    'W,,R' + ':'.repeat(16) + 'R,,R',
    'W,,R::::::****::::::R,,R',
    'W,,R::::::****::::::R,,R',
    'W,,R' + ':'.repeat(16) + 'R,,R',
    'W,,R::D' + ':'.repeat(10) + 'E::R,,R',
    'WS,R' + ':'.repeat(16) + 'R,SR',
    'W,,R' + ':'.repeat(16) + 'R,,R',
    'W,,RRRRRRRR,,RRRRRRRR,,R',
    'WL' + ','.repeat(20) + 'LR',
    'R'.repeat(24),
  ],
  props: [
    { name: 'arena_gate', sprite: 'arena_arch', x: 10, y: 0, w: 4, h: 1 },
  ],
  spawns: [
    { name: 'from_plaza', x: 12, y: 2.5, dir: 's' },
  ],
  portals: [
    { name: 'to_plaza', x: 10, y: 1, w: 4, h: 1, target: 'arcantis.plaza', targetSpawn: 'from_arena', label: 'Akademieplatz' },
  ],
  lights: [
    { x: 1.5, y: 1.5, color: '#FF9A4A', radius: 3 }, { x: 22.5, y: 1.5, color: '#FF9A4A', radius: 3 },
    { x: 1.5, y: 15.5, color: '#FF9A4A', radius: 3 }, { x: 22.5, y: 15.5, color: '#FF9A4A', radius: 3 },
    { name: 'arena_braziers', x: 12, y: 1.3, color: '#FF9A4A', radius: 3 },
    { name: 'constellation', x: 12, y: 9, color: '#7FA8FF', radius: 5 },
  ],
  flags: SCHOOL_KEYS.map((key, i) => ({ name: `banner_${key}`, x: arenaBanners[i], y: 0, face: 'sw', color: schoolColor(key) })),
  creatureArea: { x: 0, y: 0, w: 24, h: 17 },
  // Übungsfläche im Geländerring: an den Ecken zwei Puppen (Westseite) sowie der Verzauberte Besen und der Entlaufene
  // Feuergeist (Ostseite, M3-C Task 25); die Sternbild-Runen in der Mitte bleiben frei.
  // Übungspuppen haben keine Abklingzeit (cooldownSeconds 0), die übrigen Gegner 60 s nach einem Sieg (Spec 6.3).
  combatZones: [{ zoneKey: 'arena.training', x: 4, y: 4, w: 16, h: 10, minLevel: 1, enemyGroup: 'training_dummies' }],
  enemySpawns: [
    { name: 'dummy_nw', x: 6.5, y: 6.5, enemyKey: 'training_dummy', zoneKey: 'arena.training', cooldownSeconds: 0 },
    { name: 'broom_ne', x: 17.5, y: 6.5, enemyKey: 'enchanted_broom', zoneKey: 'arena.training', cooldownSeconds: 60 },
    { name: 'dummy_sw', x: 6.5, y: 11.5, enemyKey: 'training_dummy', zoneKey: 'arena.training', cooldownSeconds: 0 },
    { name: 'fire_spirit_se', x: 17.5, y: 11.5, enemyKey: 'runaway_fire_spirit', zoneKey: 'arena.training', cooldownSeconds: 60 },
  ],
});

// Stilles Archiv: versteckter Leseraum hinter der Regalnische der Bibliothek (nur nach der Entdeckung
// „library_hollow_shelf“ betretbar). Klein: Lesepult, Kristall, ein Orrery; der einzige Ausgang führt zurück.
const quietArchive = buildMap({
  key: 'arcantis.quiet_archive',
  name: 'Stilles Archiv',
  music: 'library',
  ambient: 'indoor',
  floor: '_',
  rows: [
    'WWWWWWWWWW',
    'WBBB_C_BBR',
    'W________R',
    'WQQ__KK_BR',
    'WQQ__==_BR',
    'WB___==__R',
    'WL______LR',
    'RRRR__RRRR',
    '    __    ',
  ],
  props: [
    // Ein kleineres Orrery der Gründer (gleiches Sprite wie in der Bibliothek).
    // An der Westwand, damit es den Kristall an der Rückwand nicht verdeckt.
    { name: 'founders_orrery', sprite: 'orrery', x: 1, y: 3, w: 2, h: 2 },
  ],
  spawns: [
    { name: 'from_library', x: 5, y: 6.5, dir: 'n' },
  ],
  portals: [
    { name: 'to_library', x: 4, y: 8, w: 2, h: 1, target: 'arcantis.library', targetSpawn: 'from_archive', label: 'Bibliothek' },
  ],
  lights: [
    { name: 'crystal_archive', kind: 'crystal', x: 5.5, y: 1.5, color: '#7FD8F0', radius: 2.5 },
    { name: 'desk', x: 6, y: 3.5, color: '#FFD27A', radius: 3 },
    { name: 'orrery', x: 2, y: 4, color: '#E8C15A', radius: 2.5 },
    { x: 1.5, y: 6.5, color: '#FFD27A', radius: 2.5 }, { x: 8.5, y: 6.5, color: '#FFD27A', radius: 2.5 },
  ],
  flags: [
    { name: 'banner_back', x: 2, y: 0, face: 'sw', color: '#1F5E5A' },
  ],
});

mkdirSync(OUT, { recursive: true });
const maps = [portalHall, entranceHall, schoolHall, plaza, library, market, arena, quietArchive];
const keys = new Set(maps.map((m) => m.properties.find((p) => p.name === 'key').value));
for (const old of readdirSync(OUT)) {
  if (old.endsWith('.json') && !keys.has(old.slice(0, -5))) throw new Error(`content/maps/${old} gehört zu keiner Karte – bitte prüfen und von Hand entfernen`);
}
for (const map of maps) {
  const key = map.properties.find((p) => p.name === 'key').value;
  writeFileSync(join(OUT, `${key}.json`), JSON.stringify(map, null, 1) + '\n');
  console.log(`geschrieben: content/maps/${key}.json (${map.width}×${map.height})`);
}
