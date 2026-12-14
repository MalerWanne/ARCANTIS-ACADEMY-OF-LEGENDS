import { describe, expect, it } from 'vitest';
import { MENUS, visibleMenus } from './menus';
import { MINIMAP_COLORS, minimapBounds, minimapImage, minimapLayout } from './minimap';
import { INTERACT_VERBS, discoveryVerb, interactionFor, interactionLabel } from './interact';
import { DISCOVERY_LABELS } from './discovery';
import { useWorld } from '../../state/world';
import type { WorldState } from '../../net/api';
import { barFraction, formatGold, xpFraction } from './format';
import { ZOOM_LEVELS, pinchStep, stepZoom } from '../../game/zoom';
import { nearestPortal, type MapData } from '../../game/map';
import { DISCOVERIES, MAPS, hiddenPortals } from '../../game/content';

/** Kleine Testkarte 4×3: Wand oben, Boden, Wasser, ein Portal und eine Barriere. */
function testMap(): MapData {
  const g = (v: string) => Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => v));
  const ground = g('stone');
  const blocks = g('');
  const walkable = Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => true));
  for (let x = 0; x < 4; x++) { blocks[0]![x] = 'wall'; walkable[0]![x] = false; }
  ground[2]![0] = 'water'; walkable[2]![0] = false;
  return {
    key: 't', name: 'T', music: '', ambient: 'indoor', width: 4, height: 3, ground, blocks, walkable,
    portals: [
      { name: 'door', x: 1, y: 1, w: 1, h: 1, target: 'x', targetSpawn: 's', label: 'Saal', requiresFlag: null, lockedText: null, barrier: false },
      { name: 'rune', x: 3, y: 1, w: 1, h: 1, target: '', targetSpawn: '', label: 'Garten', requiresFlag: null, lockedText: 'Zu.', barrier: true },
    ],
    spawns: {}, lights: [], props: [], flags: [], creatureArea: null, combatZones: [], enemySpawns: [],
  };
}

function px(img: ImageData, x: number, y: number): string {
  const i = (y * img.width + x) * 4;
  return Array.from(img.data.slice(i, i + 4)).join(',');
}

describe('Menüregister', () => {
  it('kennt die acht geplanten Menüs mit Meilenstein, keines ist verfügbar', () => {
    expect(MENUS.map((m) => m.key)).toEqual(['inventory', 'spellbook', 'character', 'quests', 'pets', 'friends', 'guild', 'mail']);
    for (const m of MENUS) {
      expect(m.available).toBe(false);
      expect(m.milestone).toMatch(/^M\d+$/);
      expect(m.label.length).toBeGreaterThan(0);
    }
  });
  it('zeigt nicht implementierte Menüs nicht an', () => {
    expect(visibleMenus(MENUS)).toEqual([]);
    expect(visibleMenus([{ key: 'mail', label: 'Post', milestone: 'M6', available: true }]).map((m) => m.key)).toEqual(['mail']);
  });
});

describe('Minimap', () => {
  it('hat die Größe width×scale und färbt Portale anders als Wände, Barrieren anders als Portale', () => {
    const img = minimapImage(testMap(), 3);
    expect(img.width).toBe(12);
    expect(img.height).toBe(9);
    const wall = px(img, 1, 1), floor = px(img, 1, 4), portal = px(img, 4, 4), barrier = px(img, 10, 4), water = px(img, 1, 7);
    expect(portal).not.toBe(wall);
    expect(portal).not.toBe(floor);
    expect(barrier).not.toBe(portal);
    expect(barrier).not.toBe(wall);
    expect(water).not.toBe(floor);
    expect(portal).toBe(MINIMAP_COLORS.portal.join(','));
    expect(barrier).toBe(MINIMAP_COLORS.barrier.join(','));
  });
  it('lässt leere Felder durchsichtig', () => {
    const m = testMap();
    m.ground[2]![3] = ''; m.walkable[2]![3] = false;
    expect(px(minimapImage(m, 2), 7, 5).split(',')[3]).toBe('0');
  });
  it('bildet Kacheln wie die Iso-Ansicht als Raute ab (Norden oben links wie im Spiel)', () => {
    const l = minimapLayout({ width: 10, height: 6 }, 4);
    expect(l.w).toBe((10 + 6) * 4);
    expect(l.h).toBe((10 + 6) * 2);
    const top = l.toPx(0, 0), right = l.toPx(10, 0), left = l.toPx(0, 6);
    expect(top.y).toBeCloseTo(0);
    expect(right.x).toBeGreaterThan(top.x);
    expect(left.x).toBeLessThan(top.x);
    expect(l.toPx(10, 6).y).toBeCloseTo(l.h);
  });
  it('passt den Maßstab an die nicht leeren Kacheln an', () => {
    const m = testMap();
    for (let x = 0; x < 4; x++) { m.ground[0]![x] = ''; m.blocks[0]![x] = ''; }
    expect(minimapBounds(m)).toEqual({ x: 0, y: 1, width: 4, height: 2 });
    const l = minimapLayout(minimapBounds(m), 4);
    expect(l.toPx(0, 1)).toEqual({ x: 2 * 4, y: 0 });
    // Matrix und toPx bilden dieselbe Kachel auf denselben Punkt ab (Bildpixel = Kachel·scale).
    const [a, b, c, d, e, f] = l.matrix(2);
    const tx = 3, ty = 2;
    expect(a * tx * 2 + c * ty * 2 + e).toBeCloseTo(l.toPx(tx, ty).x);
    expect(b * tx * 2 + d * ty * 2 + f).toBeCloseTo(l.toPx(tx, ty).y);
  });
  it('hebt Mauern vom nachtblauen Rahmen ab', () => {
    const [r, g, b] = MINIMAP_COLORS.wall;
    // Rahmengrund ≈ rgb(20, 27, 50): Helligkeitsabstand deutlich.
    expect((r + g + b) / 3 - (20 + 27 + 50) / 3).toBeGreaterThan(60);
  });
  it('erzeugt für jede echte Karte ein Bild', () => {
    for (const m of Object.values(MAPS)) {
      const img = minimapImage(m, 2);
      expect(img.width).toBe(m.width * 2);
    }
  });
});

describe('Interaktion', () => {
  it('beschriftet nach Kontext', () => {
    expect(INTERACT_VERBS.npc).toBe('Sprechen');
    expect(INTERACT_VERBS.portal).toBe('Betreten');
    expect(INTERACT_VERBS.read).toBe('Lesen');
    expect(INTERACT_VERBS.examine).toBe('Untersuchen');
  });
  it('bevorzugt Gespräche vor Durchgängen; Barrieren werden untersucht', () => {
    const npc = { key: 'liora', name: 'Liora Feywick' };
    const door = { name: 'door', label: 'Saal', barrier: false, x: 1.5, y: 1.5 };
    const rune = { name: 'rune', label: 'Garten', barrier: true, x: 3.5, y: 1.5 };
    expect(interactionFor(npc, door)?.kind).toBe('npc');
    expect(interactionFor(null, door)).toMatchObject({ kind: 'portal', verb: 'Betreten' });
    expect(interactionFor(null, rune)).toMatchObject({ kind: 'examine', verb: 'Untersuchen' });
    expect(interactionFor(null, null)).toBeNull();
    expect(interactionLabel(interactionFor(null, door)!)).toBe('Betreten: Saal');
  });
  it('„Untersuchen“ an Barrieren wird immer abgelehnt: Barrieren haben keine Zielkarte und einen Sperrtext', () => {
    // Der Knopf schickt eine Portalanfrage; WorldService::portal antwortet 403 portal_locked, wenn die Zielkarte fehlt.
    // Diese Invariante hält den Knopf ehrlich – gäbe es die Zielkarte, würde „Untersuchen“ die Figur hindurchschicken.
    const barriers = Object.values(MAPS).flatMap((m) => m.portals.filter((p) => p.barrier));
    expect(barriers.length).toBeGreaterThan(0);
    for (const p of barriers) {
      expect(MAPS[p.target], `${p.name} → ${p.target}`).toBeUndefined();
      expect(p.lockedText, `${p.name} Sperrtext`).toBeTruthy();
      expect(interactionFor(null, { name: p.name, label: p.label, barrier: true, x: 0, y: 0 })?.kind).toBe('examine');
    }
    // Umgekehrt: offene Durchgänge führen auf eine vorhandene Karte und heißen „Betreten“.
    for (const p of Object.values(MAPS).flatMap((m) => m.portals.filter((q) => !q.barrier))) expect(MAPS[p.target], p.name).toBeDefined();
  });
  it('Entdeckungen: Bücher und Inschriften „Lesen“, Kristalle, Aussichtspunkte und Geheimnisse „Untersuchen“', () => {
    expect(discoveryVerb('book')).toBe('read');
    expect(discoveryVerb('inscription')).toBe('read');
    for (const k of ['crystal', 'viewpoint', 'secret'] as const) expect(discoveryVerb(k)).toBe('examine');
    const book = { key: 'b', title: 'Wennas Ausleihbuch', kind: 'book' as const, x: 2.5, y: 8.5, found: false };
    const crystal = { ...book, key: 'c', title: 'Der kalte Kristall', kind: 'crystal' as const };
    const npc = { key: 'wenna', name: 'Wenna Quill' };
    const door = { name: 'door', label: 'Saal', barrier: false, x: 1.5, y: 1.5 };
    const rune = { name: 'rune', label: 'Garten', barrier: true, x: 3.5, y: 1.5 };
    expect(interactionLabel(interactionFor(null, null, book)!)).toBe('Lesen: Wennas Ausleihbuch');
    expect(interactionLabel(interactionFor(null, null, crystal)!)).toBe('Untersuchen: Der kalte Kristall');
    // Vorrang: Gespräch vor Entdeckung vor Durchgang; Barrieren bleiben „Untersuchen“ mit Portalanfrage.
    expect(interactionFor(npc, door, book)?.kind).toBe('npc');
    expect(interactionFor(null, door, book)).toMatchObject({ kind: 'read', discovery: { key: 'b' } });
    expect(interactionFor(null, rune, null)).toMatchObject({ kind: 'examine', portal: { name: 'rune' } });
    for (const d of DISCOVERIES) expect(DISCOVERY_LABELS[d.kind], d.key).toBeTruthy();
  });
  it('versteckte Durchgänge erscheinen erst nach der Entdeckung (Minimap, Knopf)', () => {
    const library = MAPS['arcantis.library']!;
    expect(hiddenPortals(library, [])).toEqual(['to_quiet_archive']);
    expect(hiddenPortals(library, ['discovered:library_lending_book'])).toEqual(['to_quiet_archive']);
    expect(hiddenPortals(library, ['discovered:library_hollow_shelf'])).toEqual([]);
    const niche = library.portals.find((p) => p.name === 'to_quiet_archive')!;
    expect(nearestPortal(library, niche.x + 0.5, niche.y + 1.5, 1.4)?.name).toBe('to_quiet_archive');
    expect(nearestPortal(library, niche.x + 0.5, niche.y + 1.5, 1.4, new Set(['to_quiet_archive']))).toBeNull();
    // Minimap: versteckt = Bodenfarbe statt Portalfarbe.
    const tile = (img: ImageData) => px(img, (niche.x) * 2, (niche.y) * 2);
    expect(tile(minimapImage(library, 2))).toBe(MINIMAP_COLORS.portal.join(','));
    expect(tile(minimapImage(library, 2, new Set(['to_quiet_archive'])))).toBe(MINIMAP_COLORS.floor.join(','));
  });
  it('Lesefenster übernimmt Flag und Zähler nur aus der Serverantwort', () => {
    const store = useWorld.getState();
    store.reset();
    store.setState({ flags: ['arrival_seen'], tutorial: { current: null, done: [] }, discoveries: { found: 0, total: 13 } } as unknown as WorldState);
    const reading = { discovery: { key: 'plaza_fountain', title: 'T', text: 'x', kind: 'inscription' as const }, firstTime: true, count: 1 };
    useWorld.getState().openReading(reading);
    expect(useWorld.getState().flags).toEqual(['arrival_seen', 'discovered:plaza_fountain']);
    expect(useWorld.getState().state?.discoveries).toEqual({ found: 1, total: 13 });
    useWorld.getState().openReading({ ...reading, firstTime: false });
    expect(useWorld.getState().flags.filter((f) => f === 'discovered:plaza_fountain')).toHaveLength(1);
    useWorld.getState().closeReading();
    expect(useWorld.getState().reading).toBeNull();
    store.reset();
  });
  it('findet den nächsten Durchgang in Reichweite', () => {
    const m = testMap();
    expect(nearestPortal(m, 1.5, 2.4, 1.2)?.name).toBe('door');
    expect(nearestPortal(m, 0.2, 2.9, 0.3)).toBeNull();
    expect(nearestPortal(m, 3.5, 2.5, 1.2)?.name).toBe('rune');
  });
});

describe('HUD-Formatierung (nur Darstellung der Serverwerte)', () => {
  it('rechnet Balken und XP-Anteil aus den Serverwerten', () => {
    expect(barFraction(30, 120)).toBeCloseTo(0.25);
    expect(barFraction(5, 0)).toBe(0);
    expect(barFraction(200, 100)).toBe(1);
    expect(xpFraction({ xp: 150, xpLevelStart: 100, xpNext: 300 })).toBeCloseTo(0.25);
    expect(xpFraction({ xp: 0, xpLevelStart: 0, xpNext: 0 })).toBe(0);
  });
  it('formatiert Gold deutsch', () => {
    expect(formatGold(0)).toBe('0');
    expect(formatGold(12345)).toBe('12.345');
  });
});

describe('Zoom', () => {
  it('hat drei Stufen und bleibt an den Enden stehen', () => {
    expect(ZOOM_LEVELS).toEqual([0.75, 1, 1.35]);
    expect(stepZoom(1, 1)).toBe(1.35);
    expect(stepZoom(1.35, 1)).toBe(1.35);
    expect(stepZoom(1, -1)).toBe(0.75);
    expect(stepZoom(0.75, -1)).toBe(0.75);
    expect(stepZoom(0.9, 1)).toBe(1);
  });
  it('erkennt Spreizen und Zusammenziehen erst ab einer Schwelle', () => {
    expect(pinchStep(100, 105)).toBe(0);
    expect(pinchStep(100, 130)).toBe(1);
    expect(pinchStep(100, 70)).toBe(-1);
  });
});
