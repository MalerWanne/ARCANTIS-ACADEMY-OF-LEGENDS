// Erzeugt die Karten in content/maps/*.json im Tiled-Format (orientation "isometric").
// Quelle sind die ASCII-Grundrisse unten; die erzeugten Dateien lassen sich mit dem Tiled-Editor öffnen.
// Aufruf: node tools/content/build-maps.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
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
];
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
 */
function buildMap(def) {
  const height = def.rows.length;
  const width = Math.max(...def.rows.map((r) => r.length));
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
    }, p.w, p.h)),
    ...(def.lights ?? []).map((l) => obj('light', l.name ?? `light${id}`, l.x, l.y, { color: l.color, radius: l.radius, ...(l.kind ? { kind: l.kind } : {}) })),
    ...(def.flags ?? []).map((f) => obj('flag', f.name, f.x, f.y, { color: f.color, face: f.face })),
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
// Portalhalle: Ankunft, Tutorialbeginn. Hinten (oben) Wände, vorne Geländer mit Durchgang.
const portalHall = buildMap({
  key: 'arcantis.portal_hall',
  name: 'Portalhalle',
  music: 'hall',
  ambient: 'indoor',
  floor: '.',
  rows: [
    'WWWWWWWWWWWWWWWWWW',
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
  ],
  spawns: [
    { name: 'start', x: 10.5, y: 4.5, dir: 's' },
    { name: 'from_plaza', x: 10.5, y: 13.5, dir: 'n' },
  ],
  portals: [
    { name: 'to_plaza', x: 8, y: 15, w: 5, h: 1, target: 'arcantis.plaza', targetSpawn: 'from_hall', label: 'Akademieplatz',
      requiresFlag: 'met_liora', lockedText: 'Liora winkt dir zu: „He, nicht so schnell! Erst ein Hallo, dann die große Welt.“' },
  ],
  lights: [
    { name: 'portal', x: 10, y: 2, color: '#9A6CE0', radius: 6 },
    { x: 1.5, y: 1.5, color: '#FFD27A', radius: 3 }, { x: 17.5, y: 1.5, color: '#FFD27A', radius: 3 },
    { x: 1.5, y: 12.5, color: '#FFD27A', radius: 3 }, { x: 17.5, y: 12.5, color: '#FFD27A', radius: 3 },
    { name: 'crystal_west', kind: 'crystal', x: 7.5, y: 1.5, color: '#9A6CE0', radius: 2.5 },
    { name: 'crystal_east', kind: 'crystal', x: 12.5, y: 1.5, color: '#9A6CE0', radius: 2.5 },
  ],
  // Fahnensatz der Akademie: Violett und Gold an der Rückwand, Mitternachtsblau an der Seitenwand.
  flags: [
    { name: 'banner_back_1', x: 5, y: 0, face: 'sw', color: '#5A3A9A' },
    { name: 'banner_back_2', x: 14, y: 0, face: 'sw', color: '#5A3A9A' },
    { name: 'banner_side_1', x: 0, y: 6, face: 'se', color: '#2A3F7A' },
    { name: 'banner_side_2', x: 0, y: 10, face: 'se', color: '#2A3F7A' },
  ],
});

// Akademieplatz: Knotenpunkt mit Brunnen. Zugänge: Portalhalle (links hinten), Bibliothek (rechts hinten).
const plaza = buildMap({
  key: 'arcantis.plaza',
  name: 'Akademieplatz',
  music: 'plaza',
  ambient: 'outdoor',
  floor: ',',
  rows: [
    'WWWWWW,,,WWWWWWWWWGGGWWWWWWWW',
    'WT"""",,,""""L,,,C,,,CL"""""T',
    'W""Y""::::"""",,,,,,,,""""Y"H',
    'W""""::,,::"""",,,,,,"""""""H',
    'WL"":,,,,,,:,,,,,,,,,,,,,"""H',
    'W""":,,,,,,,,,,,,,,,,,,,,:""H',
    'WH""::,,,,,,,,,,,,,,,,,,,:"TH',
    'WH"""::,,,,,,~~~,,,,,,,,::""H',
    'WH""""::,,,,~FFF~,,,,,,::"""H',
    'W,,,,,,,,,,,~FSF~,,,,,,,,,,,H',
    'W,,,,,,,,,,,~FFF~,,,,,,,,,,,H',
    'WH""""::,,,,,~~~,,,,,,,::"""H',
    'WH"""::,,,,,,,,,,,,,,,,,::""H',
    'WH""::,,,,,,,,,,,,,,,,,,,:"TH',
    'W""":,,,,,,,,,,,,,,,,,,,,:""H',
    'WL"":,,,,X,,,,,,,,,,,,,,,"""H',
    'W""""::,XX,,,,,,,,,,,,,::"""H',
    'W""Y""::,,,,::::::::,,::"""YH',
    'WT""""""""""":::""""""""""""T',
    'HHHHHHHHHHHHHHHHHHHHHHHHHHHHH',
  ],
  props: [
    // Brunnenbecken samt Wasserring (Ecken des 5×5-Felds sind Pflaster) und Bibliothekstor in der Mauer.
    { name: 'fountain', sprite: 'fountain', x: 12, y: 7, w: 5, h: 5 },
    { name: 'library_gate', sprite: 'gate', x: 18, y: 0, w: 3, h: 1 },
  ],
  spawns: [
    { name: 'from_hall', x: 7.5, y: 1.5, dir: 'se' },
    { name: 'from_library', x: 19.5, y: 2.5, dir: 's' },
  ],
  portals: [
    { name: 'to_hall', x: 6, y: 0, w: 3, h: 1, target: 'arcantis.portal_hall', targetSpawn: 'from_plaza', label: 'Portalhalle' },
    { name: 'to_library', x: 18, y: 1, w: 3, h: 1, target: 'arcantis.library', targetSpawn: 'from_plaza', label: 'Bibliothek' },
  ],
  lights: [
    { x: 13.5, y: 1.5, color: '#FFD27A', radius: 3 }, { x: 22.5, y: 1.5, color: '#FFD27A', radius: 3 },
    { x: 1.5, y: 4.5, color: '#FFD27A', radius: 3 }, { x: 1.5, y: 15.5, color: '#FFD27A', radius: 3 },
    { name: 'fountain', x: 14.5, y: 9.5, color: '#59CBE8', radius: 4 },
    { name: 'crystal_gate_west', kind: 'crystal', x: 17.5, y: 1.5, color: '#7FD8F0', radius: 2.5 },
    { name: 'crystal_gate_east', kind: 'crystal', x: 21.5, y: 1.5, color: '#7FD8F0', radius: 2.5 },
  ],
  flags: [
    { name: 'banner_hall_west', x: 5, y: 0, face: 'sw', color: '#5A3A9A' },
    { name: 'banner_hall_east', x: 9, y: 0, face: 'sw', color: '#5A3A9A' },
    { name: 'banner_library_west', x: 15, y: 0, face: 'sw', color: '#1F5E5A' },
    { name: 'banner_library_east', x: 25, y: 0, face: 'sw', color: '#1F5E5A' },
    { name: 'banner_west_wall', x: 0, y: 9, face: 'se', color: '#7A2433' },
    { name: 'banner_west_wall_2', x: 0, y: 10, face: 'se', color: '#7A2433' },
  ],
  creatureArea: { x: 0, y: 0, w: 29, h: 20 },
});

// Bibliothek: Wenna Quill, Regalreihen, Orrery.
const library = buildMap({
  key: 'arcantis.library',
  name: 'Bibliothek',
  music: 'library',
  ambient: 'indoor',
  floor: '_',
  rows: [
    'WWWWWWWWWWWWWWWWWWWWWWW',
    'WBBBBB_L____L__BBBBBBBB',
    'W_____________________R',
    'W_BBB__BBB____BBB__BBBR',
    'W_____________________R',
    'W_BBB__BBB____BBB__BBBR',
    'W__________==_________R',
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
  ],
  spawns: [
    { name: 'from_plaza', x: 12, y: 15.5, dir: 'n' },
  ],
  portals: [
    { name: 'to_plaza', x: 10, y: 17, w: 4, h: 1, target: 'arcantis.plaza', targetSpawn: 'from_library', label: 'Akademieplatz' },
  ],
  lights: [
    { name: 'orrery', x: 12, y: 9, color: '#E8C15A', radius: 5 },
    { x: 1.5, y: 7.5, color: '#FFD27A', radius: 3 }, { x: 22.5, y: 7.5, color: '#FFD27A', radius: 3 },
    { x: 1.5, y: 15.5, color: '#FFD27A', radius: 3 }, { x: 22.5, y: 15.5, color: '#FFD27A', radius: 3 },
  ],
  flags: [
    { name: 'banner_back_1', x: 9, y: 0, face: 'sw', color: '#1F5E5A' },
    { name: 'banner_back_2', x: 14, y: 0, face: 'sw', color: '#1F5E5A' },
    { name: 'banner_side_1', x: 0, y: 4, face: 'se', color: '#5A3A9A' },
    { name: 'banner_side_2', x: 0, y: 11, face: 'se', color: '#5A3A9A' },
  ],
});

mkdirSync(OUT, { recursive: true });
for (const map of [portalHall, plaza, library]) {
  const key = map.properties.find((p) => p.name === 'key').value;
  writeFileSync(join(OUT, `${key}.json`), JSON.stringify(map, null, 1) + '\n');
  console.log(`geschrieben: content/maps/${key}.json (${map.width}×${map.height})`);
}
