import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { APPEARANCE, apiSession, uniqueEmail, uniqueName, PASSWORD, clearRateLimits } from './helpers';

// Die Figur wird über die DEV-Testschnittstelle (window.__arcantisTest) mit derselben Wegfindung
// gesteuert wie beim Antippen. Bewegung und Fortschritt prüft ausschließlich der Server.

async function walk(page: Page, x: number, y: number): Promise<void> {
  await page.waitForFunction(() => !!(window as unknown as { __arcantisTest?: { position(): unknown } }).__arcantisTest?.position());
  const ok = await page.evaluate(([tx, ty]) => (window as unknown as { __arcantisTest: { walkTo(x: number, y: number): boolean } }).__arcantisTest.walkTo(tx!, ty!), [x, y]);
  expect(ok, `Weg nach ${x}/${y}`).toBe(true);
  await expect.poll(
    () => page.evaluate(() => (window as unknown as { __arcantisTest: { position(): unknown } }).__arcantisTest.position()),
    { timeout: 15_000, message: `Figur erreicht ${x}/${y}` },
  ).toMatchObject({ x: expect.closeTo(x, 1), y: expect.closeTo(y, 1) });
}

/** Läuft in ein Portal (ohne auf das Ankommen zu warten – die Karte wechselt). */
async function enter(page: Page, x: number, y: number): Promise<void> {
  await page.evaluate(([tx, ty]) => (window as unknown as { __arcantisTest: { walkTo(x: number, y: number): boolean } }).__arcantisTest.walkTo(tx!, ty!), [x, y]);
}

async function answer(page: Page, npc: string, answers: (string | RegExp)[]): Promise<void> {
  const dialog = page.getByRole('dialog', { name: `Gespräch mit ${npc}` });
  await expect(dialog).toBeVisible();
  for (const a of answers) {
    await dialog.locator('.npc-text').click(); // Schreibmaschineneffekt überspringen
    await dialog.getByRole('button', { name: a }).click();
  }
  await expect(dialog).toBeHidden();
}

async function converse(page: Page, npc: string, answers: (string | RegExp)[]): Promise<void> {
  await page.locator('.hud-interact').click();
  await answer(page, npc, answers);
}

type Npc = { x: number; y: number; mode: string };
type Hooks = { npc(key: string): Npc | null; marker(): { npc: string; kind: string } | null; approachNpc(key: string): boolean };
const marker = (page: Page) => page.evaluate(() => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.marker());
const npcOf = (page: Page, key: string) => page.evaluate((k) => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.npc(k), key);
const approachNpc = (page: Page, key: string) => page.evaluate((k) => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.approachNpc(k), key);

/** Wandernde NPCs: neben die aktuelle Position laufen; erst wenn die Figur steht, zählt der Interaktionsknopf. */
async function approach(page: Page, key: string, name: string): Promise<void> {
  const interact = page.locator('.hud-interact');
  const pos = () => page.evaluate(() => (window as unknown as { __arcantisTest: { position(): { x: number; y: number } } }).__arcantisTest.position());
  for (let i = 0; i < 6; i++) {
    expect(await approachNpc(page, key)).toBe(true);
    await page.waitForTimeout(350);
    let last = await pos();
    await expect.poll(async () => { const p = await pos(); const still = p.x === last.x && p.y === last.y; last = p; return still; }, { timeout: 15_000, intervals: [300] }).toBe(true);
    if ((await interact.count()) > 0 && (await interact.getAttribute('aria-label')) === `Sprechen: ${name}`) return;
  }
  await expect(interact).toHaveAttribute('aria-label', `Sprechen: ${name}`);
}

const ARRIVAL_ANSWERS = ['Wo bin ich hier?', 'Was soll ich als Erstes tun?', 'Ich mache mich auf den Weg.'];

type Api = Awaited<ReturnType<typeof apiSession>>;
async function newCharacter(api: Api, school: string, tag: string): Promise<void> {
  expect((await api.post('/api/v1/auth/register', { email: uniqueEmail(tag), password: PASSWORD, acceptTerms: true })).ok()).toBe(true);
  const created = await (await api.post('/api/v1/characters', { name: uniqueName('Wanda'), school, appearance: APPEARANCE })).json();
  await api.post(`/api/v1/characters/${created.data.character.id}/select`);
}
async function flags(api: Api): Promise<string[]> {
  return (await (await api.get('/api/v1/world/state')).json()).data.flags as string[];
}
/**
 * Zeichnet ab sofort alle 30 ms den Animationszustand der Figur auf. Einzelschüsse wie `interact` dauern nur
 * 900 ms; ein einmaliges Auslesen nach mehreren Warteschritten verpasst sie (früher flackernder Test).
 * Liefert eine Funktion, die die Aufzeichnung beendet und die gesehenen Zustände zurückgibt.
 */
async function recordAnims(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const w = window as unknown as { __animSeen: Set<string>; __animRec: number; __arcantisTest: { anim(): { state: string } | null } };
    w.__animSeen = new Set();
    w.__animRec = window.setInterval(() => { const a = w.__arcantisTest.anim(); if (a) w.__animSeen.add(a.state); }, 30);
  });
  return () => page.evaluate(() => {
    const w = window as unknown as { __animSeen: Set<string>; __animRec: number };
    window.clearInterval(w.__animRec);
    return [...w.__animSeen];
  });
}

/** Gewünschter Weltklang (music/ambient der aktuellen Karte, Rezept) – Anhören ist nicht automatisierbar. */
const sound = (page: Page) => page.evaluate(() => (window as unknown as { __arcantisTest: { sound(): unknown } }).__arcantisTest.sound());
const cutStep = (page: Page) => page.evaluate(() => (window as unknown as { __arcantisTest?: { cutStep(): string | null } }).__arcantisTest?.cutStep() ?? null);

/** Vom Titel über den Prolog-Brief in die Welt (ohne Vorwissen, ob die Ankunft folgt). */
async function travel(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /Fortsetzen/ }).click();
  await page.locator('.envelope').click({ force: true });
  await page.getByRole('button', { name: 'Zur Akademie reisen' }).click();
}

test.beforeEach(() => clearRateLimits());

/**
 * Browser-Konsole ohne Fehler: jeder Test sammelt Konsolenfehler und Seitenausnahmen. Erlaubt ist nur der
 * dokumentierte 401 von /api/v1/auth/me beim Start ohne Sitzung (KNOWN_ISSUES #11).
 */
const consoleErrors = new WeakMap<Page, { errors: string[]; allowed: RegExp[] }>();
/** Erwartete Serverablehnung, die der Browser als Ladefehler meldet (z. B. 403 an einer versperrten Barriere). */
const allowConsole = (page: Page, re: RegExp) => consoleErrors.get(page)?.allowed.push(re);
test.beforeEach(({ page }) => {
  const log = { errors: [] as string[], allowed: [] as RegExp[] };
  consoleErrors.set(page, log);
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const line = `${m.text()} @ ${m.location().url ?? ''}`;
    if (/status of 401 .* @ \S+\/api\/v1\/auth\/me$/.test(line)) return;
    if (log.allowed.some((re) => re.test(line))) return;
    log.errors.push(line);
  });
  page.on('pageerror', (e) => log.errors.push(`pageerror: ${e.message}`));
});
test.afterEach(({ page }) => {
  expect(consoleErrors.get(page)?.errors ?? [], 'Browser-Konsole ohne Fehler (außer dem dokumentierten 401)').toEqual([]);
});

test('Ankunft: überspringbar und nur einmal', async ({ page }) => {
  test.setTimeout(120_000);
  const api = await apiSession(page.request);
  await newCharacter(api, 'nature', 'arrival');

  await travel(page);
  const skip = page.getByRole('button', { name: 'Überspringen' });
  await expect(skip).toBeVisible();
  await expect(skip).toBeFocused();
  await expect(page.locator('.hud-top'), 'HUD ruht während der Sequenz').toHaveCount(0);
  await expect(page.locator('.hud-banner'), 'kein Kartenbanner über der Sequenz').toHaveCount(0);
  await expect.poll(() => cutStep(page)).not.toBeNull();
  await skip.click();
  // Übersprungen: Vaelorians Begrüßung kommt trotzdem, der Knopf ist weg.
  await expect(page.getByRole('dialog', { name: 'Gespräch mit Erzmagister Vaelorian' })).toBeVisible();
  await expect(skip).toHaveCount(0);
  expect(await flags(api), 'Flag erst nach dem Dialog').not.toContain('arrival_seen');
  await answer(page, 'Erzmagister Vaelorian', ARRIVAL_ANSWERS);
  await expect.poll(async () => (await flags(api)).filter((f) => f === 'arrival_seen').length).toBe(1);
  await expect(page.getByRole('region', { name: 'Aktuelles Ziel' })).toContainText('Triff Liora');
  await expect(skip).toHaveCount(0);
  await expect(page.locator('.hud-banner'), 'Banner erst nach der Sequenz').toHaveText('Akademieplatz');

  // Nach dem Neuladen keine Sequenz mehr.
  await page.goto('/');
  await page.getByRole('button', { name: /Fortsetzen/ }).click();
  await expect(page.locator('.hud-top')).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(skip).toHaveCount(0);
  expect(await cutStep(page)).toBeNull();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Neuer Account, ohne Überspringen: Neuladen mitten in der Sequenz → die Sequenz kommt wieder.
  await page.context().clearCookies();
  const api2 = await apiSession(page.request);
  await newCharacter(api2, 'astral', 'arrival2');
  await travel(page);
  await expect(skip).toBeVisible();
  await expect.poll(() => cutStep(page), { timeout: 10_000 }).toBe('pan');
  await page.goto('/');
  await page.getByRole('button', { name: /Fortsetzen/ }).click();
  await expect(skip).toBeVisible();
  expect(await flags(api2)).not.toContain('arrival_seen');
  // Escape überspringt ebenfalls.
  await page.keyboard.press('Escape');
  await answer(page, 'Erzmagister Vaelorian', ARRIVAL_ANSWERS);
  await expect.poll(async () => (await flags(api2)).filter((f) => f === 'arrival_seen').length).toBe(1);
  await expect(page.getByRole('dialog', { name: 'Menü' }), 'Escape öffnet nicht zusätzlich das Menü').toHaveCount(0);
});

test('Tutorial: Ankunft → Eingangshalle → Halle der Schulen → Bibliothek, serverseitig geprüft', async ({ page }) => {
  test.setTimeout(180_000);
  const api = await apiSession(page.request);
  await newCharacter(api, 'frost', 'world');

  await travel(page);
  await page.getByRole('button', { name: 'Überspringen' }).click();
  await answer(page, 'Erzmagister Vaelorian', ARRIVAL_ANSWERS);
  const quest = page.getByRole('region', { name: 'Aktuelles Ziel' });
  await expect(quest).toContainText('Triff Liora in der Eingangshalle');
  await expect.poll(() => sound(page)).toMatchObject({ music: 'plaza', ambient: 'outdoor', recipe: 'plaza' });

  // Versperrter Bereich: Runenbarriere zum Verbotenen Garten – Text vom Server, kein Teleport.
  // Die gewollte Ablehnung (403 mit Sperrtext) meldet der Browser als Ladefehler; nur diese eine ist erlaubt.
  allowConsole(page, /status of 403 .* @ \S+\/api\/v1\/world\/portal$/);
  await walk(page, 24.5, 2.6);
  await enter(page, 24.5, 1.5);
  await expect(page.locator('.hud-toast')).toContainText('Kapitel 1 (Meilenstein M5)');
  expect((await (await api.get('/api/v1/world/state')).json()).data.map.key).toBe('arcantis.plaza');
  const anim = () => page.evaluate(() => (window as unknown as { __arcantisTest: { anim(): { state: string; alpha: number } | null } }).__arcantisTest.anim());
  // Abgelehntes Portal: weder Teleport noch Wiedererscheinen, die Figur bleibt durchgehend sichtbar.
  for (let i = 0; i < 4; i++) {
    const a = await anim();
    expect(a?.alpha, 'Figur sichtbar nach gesperrtem Portal').toBe(1);
    expect(['teleport', 'appear']).not.toContain(a?.state);
    await page.waitForTimeout(150);
  }

  // Durch die Tür hinter Vaelorian in die Eingangshalle; Liora wartet gleich hinter dem Tor.
  await walk(page, 3.6, 9.5);
  await enter(page, 2.5, 9.5);
  await expect(page.locator('.hud-banner')).toHaveText('Eingangshalle');
  // Kartenwechsel über das Portal startet den Klang der neuen Karte (Werte aus der Karte).
  await expect.poll(() => sound(page)).toMatchObject({ music: 'hall', ambient: 'indoor', recipe: 'hall', playing: true });
  // Questmarker „!“ über Liora (Ziel des aktuellen Schritts, aus dem Serverzustand).
  await expect.poll(() => marker(page)).toEqual({ npc: 'liora', kind: '!' });
  await walk(page, 17.0, 7.5);
  await converse(page, 'Liora Feywick', ['Hallo, Liora. Wo bin ich hier genau?', 'Und was mache ich jetzt?', 'Danke, Liora!']);
  await expect(quest).toContainText('Melde dich bei deiner Lehrkraft');

  // Halle der Schulen (Tor hinten links): Meister Cryon unterrichtet Frost.
  await walk(page, 6.5, 2.6);
  await enter(page, 6.5, 1.5);
  await expect(page.locator('.hud-banner')).toHaveText('Halle der Schulen');
  await expect(quest.locator('.hud-quest-target')).toContainText('Meister Cryon');
  await walk(page, 6.5, 3.5);
  await converse(page, 'Meister Cryon', ['Ich bin bereit, Meister.']);
  await expect(quest).toContainText('Wenna Quill');

  // Zurück in die Eingangshalle, dann durch das rechte hintere Tor in die Bibliothek.
  await walk(page, 16.5, 10.2);
  await enter(page, 16.5, 11.5);
  await expect(page.locator('.hud-banner')).toHaveText('Eingangshalle');
  await walk(page, 14.5, 2.6);
  await enter(page, 14.5, 1.5);
  await expect(page.locator('.hud-banner')).toHaveText('Bibliothek');
  await expect.poll(() => sound(page)).toMatchObject({ music: 'library', ambient: 'indoor', recipe: 'library', playing: true });

  // Wenna wartet auf den Siegelbrief: „?“ (Abschluss-Dialog).
  await expect.poll(() => marker(page)).toEqual({ npc: 'wenna', kind: '?' });
  await approach(page, 'wenna', 'Wenna Quill');
  await converse(page, 'Wenna Quill', ['Stell mich auf die Probe.', 'Ein Baum.', 'Noch einmal.', 'Ein Buch.', 'Was bedeutet das?', 'Bis bald, Wenna.']);
  await expect(quest).toContainText('Willkommen in Arcantis');

  // Fortschritt liegt auf dem Server: nach dem Neuladen geht es direkt in die Bibliothek, ohne Ankunft.
  const state = await (await api.get('/api/v1/world/state')).json();
  expect(state.data.map.key).toBe('arcantis.library');
  expect(state.data.tutorial.current).toBeNull();
  await page.goto('/');
  await page.getByRole('button', { name: /Fortsetzen/ }).click();
  await expect(page.locator('.hud-banner')).toHaveText('Bibliothek');
  await expect(page.getByRole('button', { name: 'Überspringen' })).toHaveCount(0);
});

test('Lebendige NPCs: Cassian wandert nur im Client in seinem Bereich, das Gespräch gelingt dort', async ({ page }) => {
  test.setTimeout(120_000);
  const api = await apiSession(page.request);
  await newCharacter(api, 'umbra', 'wander');
  await travel(page);
  await page.getByRole('button', { name: 'Überspringen' }).click();
  await answer(page, 'Erzmagister Vaelorian', ARRIVAL_ANSWERS);
  // Aktueller Schritt „Triff Liora“: auf dem Platz kein Questmarker (Ziel in der Eingangshalle).
  expect(await marker(page)).toBeNull();
  const home = { x: 21.5, y: 6.5 };
  const seen: Npc[] = [];
  await expect.poll(async () => {
    const n = (await npcOf(page, 'cassian'))!;
    seen.push(n);
    return Math.hypot(n.x - home.x, n.y - home.y);
  }, { timeout: 30_000, intervals: [500] }).toBeGreaterThan(0.5);
  for (const n of seen) {
    expect(n.x).toBeGreaterThanOrEqual(19); expect(n.x).toBeLessThanOrEqual(24);
    expect(n.y).toBeGreaterThanOrEqual(4); expect(n.y).toBeLessThanOrEqual(9);
  }
  await approach(page, 'cassian', 'Cassian Drey');
  const talk = page.waitForResponse((r) => r.url().endsWith('/api/v1/world/talk'));
  await page.locator('.hud-interact').click();
  const res = await talk;
  expect(res.status()).toBe(200);
  // Die Anfrage nennt nur den NPC und die eigenen Wegpunkte – keine NPC-Position (der Server rechnet mit dem Bereich).
  expect(Object.keys(JSON.parse(res.request().postData() ?? '{}')).sort()).toEqual(expect.arrayContaining(['npc']));
  expect(Object.keys(JSON.parse(res.request().postData() ?? '{}')).every((k) => ['npc', 'map', 'path', 'dir'].includes(k))).toBe(true);
  await expect(page.getByRole('dialog', { name: 'Gespräch mit Cassian Drey' })).toBeVisible();
  // In Reichweite bleibt er stehen und schaut zur Figur.
  expect((await npcOf(page, 'cassian'))!.mode).toBe('face');
});

type Sparkle = { key: string; found: boolean; particles: boolean };
const sparkles = (page: Page) => page.evaluate(() => (window as unknown as { __arcantisTest: { discoveries(): Sparkle[] } }).__arcantisTest.discoveries());

test('Entdeckung: hinlaufen, lesen, schließen – Zähler und Funkeln aus dem Serverzustand', async ({ page }) => {
  test.setTimeout(120_000);
  const api = await apiSession(page.request);
  await newCharacter(api, 'celestial', 'discover');
  await api.post('/api/v1/world/arrival-complete');
  const before = (await (await api.get('/api/v1/world/state')).json()).data;
  expect(before.discoveries.found).toBe(0);
  const total = before.discoveries.total as number;
  expect(total).toBeGreaterThanOrEqual(10);

  await travel(page);
  await expect(page.locator('.hud-top')).toBeVisible();
  await expect.poll(async () => (await sparkles(page)).find((s) => s.key === 'plaza_fountain')?.found).toBe(false);

  // Vor die Brunneninschrift (14.5|6.5): Knopf „Lesen“.
  await walk(page, 14.5, 5.5);
  const interact = page.locator('.hud-interact');
  await expect(interact).toHaveAttribute('aria-label', 'Lesen: Inschrift am Brunnenrand');
  await expect(interact).toHaveAttribute('data-kind', 'read');
  const discover = page.waitForResponse((r) => r.url().endsWith('/api/v1/world/discover'));
  const seenAnims = await recordAnims(page);
  await interact.click();
  const res = await discover;
  expect(res.status()).toBe(200);
  expect(Object.keys(JSON.parse(res.request().postData() ?? '{}')).every((k) => ['key', 'map', 'path', 'dir'].includes(k))).toBe(true);

  const book = page.getByRole('dialog', { name: 'Inschrift am Brunnenrand' });
  await expect(book).toBeVisible();
  await expect(book).toContainText('acht Quellen');
  await expect(book).toContainText('Neu entdeckt');
  await expect(book).toContainText(`Entdeckungen: 1 von ${total}`);
  await expect(page.getByRole('button', { name: 'Schließen', exact: true })).toBeFocused();
  await expect(interact, 'kein Interaktionsknopf hinter dem Buch').toHaveCount(0);
  // Lesen/Untersuchen spielt die Interaktionsanimation (seit dem Klick aufgezeichnet).
  expect(await seenAnims()).toContain('interact');

  // Escape schließt das Buch – und öffnet nicht zusätzlich das Menü.
  await page.keyboard.press('Escape');
  await expect(book).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Menü' })).toHaveCount(0);
  // Fokus zurück auf den (neu eingehängten) Interaktionsknopf – Tastaturnutzer müssen nicht neu durchs HUD tabben.
  await expect(interact, 'Fokus zurück auf den Interaktionsknopf').toBeFocused();
  await expect.poll(async () => (await sparkles(page)).find((s) => s.key === 'plaza_fountain')?.found, { message: 'Funkeln gedämpft' }).toBe(true);
  const after = (await (await api.get('/api/v1/world/state')).json()).data;
  expect(after.discoveries).toEqual({ found: 1, total });
  expect(after.flags).toContain('discovered:plaza_fountain');
  expect(after.gold).toBe(0);

  // Erneut lesen: gleicher Text, „Bereits entdeckt“, Zähler unverändert; Schließen per Knopf.
  await interact.click();
  await expect(book).toContainText('Bereits entdeckt');
  await expect(book).toContainText(`Entdeckungen: 1 von ${total}`);
  await page.getByRole('button', { name: 'Schließen', exact: true }).click();
  await expect(book).toHaveCount(0);
  expect((await (await api.get('/api/v1/world/state')).json()).data.discoveries.found).toBe(1);

  // Nach dem Neuladen bleibt das Funkeln gedämpft (Serverflags, kein lokaler Speicher).
  await page.evaluate(() => localStorage.clear());
  await page.goto('/');
  await page.getByRole('button', { name: /Fortsetzen/ }).click();
  await expect(page.locator('.hud-top')).toBeVisible();
  await expect.poll(async () => (await sparkles(page)).find((s) => s.key === 'plaza_fountain')?.found).toBe(true);
});

test('Trainingsarena: Übungspuppen sichtbar, Untersuchen sagt ehrlich „Übungskämpfe folgen mit M3.“', async ({ page }) => {
  test.setTimeout(90_000);
  const api = await apiSession(page.request);
  await newCharacter(api, 'inferno', 'arena');
  await api.post('/api/v1/world/arrival-complete');
  await travel(page);
  await expect(page.locator('.hud-top')).toBeVisible();

  // Vom Ankunftspunkt durch den Arenabogen (4..8|1) in die Trainingsarena.
  await walk(page, 6, 2.5);
  await enter(page, 6, 1.2);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __arcantisTest: { position(): { map: string } | null } }).__arcantisTest.position()?.map), { timeout: 15_000 })
    .toBe('arcantis.arena');

  // Neben die Puppe dummy_nw (6.5|6.5): Knopf „Untersuchen: Übungspuppe“; Klick fragt den Server nichts, zeigt aber den Hinweis.
  const worldCalls: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/v1/') && !r.url().endsWith('/world/sync')) worldCalls.push(r.url()); });
  await walk(page, 7.5, 6.5);
  const interact = page.locator('.hud-interact');
  await expect(interact).toHaveAttribute('aria-label', 'Untersuchen: Übungspuppe');
  await expect(interact).toHaveAttribute('data-kind', 'examine');
  const seenAnims = await recordAnims(page);
  await interact.click();
  await expect(page.getByRole('status').filter({ hasText: 'Übungskämpfe folgen mit M3.' })).toBeVisible();
  expect(await seenAnims()).toContain('interact');
  expect(worldCalls, 'kein Kampf-/Belohnungsaufruf').toEqual([]);

  // Kein Kampf, keine Belohnung: Serverzustand bleibt idle, Gold 0.
  const state = (await (await api.get('/api/v1/world/state')).json()).data;
  expect(state.combat).toEqual({ status: 'idle' });
  expect(state.gold).toBe(0);
  expect(state.position.map).toBe('arcantis.arena');
});

test('Bewegung außerhalb der Regeln wird korrigiert', async ({ page }) => {
  const api = await apiSession(page.request);
  await api.post('/api/v1/auth/register', { email: uniqueEmail('cheat'), password: PASSWORD, acceptTerms: true });
  const created = await (await api.post('/api/v1/characters', { name: uniqueName('Tamo'), school: 'umbra', appearance: APPEARANCE })).json();
  await api.post(`/api/v1/characters/${created.data.character.id}/select`);
  // Neue Figuren beginnen auf dem Akademieplatz am Ankunftspunkt (7.5|8.5).
  const tele = await (await api.post('/api/v1/world/sync', { map: 'arcantis.plaza', path: [[9.5, 12.5], [25.5, 12.5]], dir: 's' })).json();
  expect(tele.data.corrected).toBe(true);
  expect(tele.data.position).toMatchObject({ x: 9.5, y: 12.5 });
  const wall = await (await api.post('/api/v1/world/sync', { map: 'arcantis.plaza', path: [[7.5, 0.5]], dir: 'n' })).json();
  expect(wall.data.corrected).toBe(true);
  expect(wall.data.position).toMatchObject({ map: 'arcantis.plaza' });
  const portal = await api.post('/api/v1/world/portal', { portal: 'to_entrance' });
  expect(portal.status()).toBe(409);
});

/* ------------------------------------------------------------------ Abnahme (Task 15) */

type Point = { x: number; y: number };
type ProbeHooks = { pagePoint(x: number, y: number): Point | null; robePoint(): Point | null; position(): { map: string; x: number; y: number } | null };
const probe = (page: Page) => ({
  pagePoint: (x: number, y: number) => page.evaluate(([a, b]) => (window as unknown as { __arcantisTest: ProbeHooks }).__arcantisTest.pagePoint(a!, b!), [x, y]),
  robePoint: () => page.evaluate(() => (window as unknown as { __arcantisTest: ProbeHooks }).__arcantisTest.robePoint()),
  position: () => page.evaluate(() => (window as unknown as { __arcantisTest: ProbeHooks }).__arcantisTest.position()),
});

/** Wartet, bis die Figur seit `ms` nicht mehr läuft. */
async function settle(page: Page, ms = 600): Promise<void> {
  let last = await probe(page).position();
  await expect.poll(async () => {
    const p = await probe(page).position();
    const still = !!p && !!last && p.x === last.x && p.y === last.y;
    last = p;
    return still;
  }, { timeout: 15_000, intervals: [ms] }).toBe(true);
}

/** Mittlere Farbe eines 5×5-Ausschnitts der Seite (Bildschirmfoto, im Browser dekodiert). */
async function sampleColor(page: Page, at: Point): Promise<[number, number, number]> {
  const png = await page.screenshot({ clip: { x: Math.round(at.x) - 2, y: Math.round(at.y) - 2, width: 5, height: 5 } });
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let r = 0, gr = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]!; gr += d[i + 1]!; b += d[i + 2]!; }
    const n = d.length / 4;
    return [r / n, gr / n, b / n] as [number, number, number];
  }, png.toString('base64'));
}

const hex = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) as [number, number, number];

test('Individualisierung sichtbar: Robenfarbe am Figurenmittelpunkt entspricht der Wahl', async ({ page }) => {
  test.setTimeout(150_000);
  // Robenfarben aus shared/data/character-options.json. Die Nachtbeleuchtung färbt alles ein; deshalb misst der Test
  // zuerst eine fast weiße Robe (Elfenbein) an derselben Stelle und schätzt daraus das Licht je Farbkanal.
  const options = JSON.parse(readFileSync('shared/data/character-options.json', 'utf8')) as { robeColor: { key: string; color: string }[] };
  const palette = Object.fromEntries(options.robeColor.map((r) => [r.key, hex(r.color)]));
  let light: [number, number, number] | null = null;
  for (const robe of ['ivory', 'crimson', 'emerald', 'violet']) {
    await page.context().clearCookies();
    const s = await apiSession(page.request);
    expect((await s.post('/api/v1/auth/register', { email: uniqueEmail(`robe-${robe}`), password: PASSWORD, acceptTerms: true })).ok()).toBe(true);
    const created = await (await s.post('/api/v1/characters', { name: uniqueName('Robe'), school: 'nature', appearance: { ...APPEARANCE, robeColor: robe } })).json();
    await s.post(`/api/v1/characters/${created.data.character.id}/select`);
    await s.post('/api/v1/world/arrival-complete');
    await travel(page);
    await expect(page.locator('.hud-top')).toBeVisible();
    // Freie Stelle ohne NPCs, Funkeln oder Aufbauten in der Nähe; immer dieselbe Laufrichtung (gleiche Ansicht).
    await walk(page, 10.5, 12.5);
    await walk(page, 10.5, 13.5);
    await settle(page);
    await page.waitForTimeout(800);
    const at = await probe(page).robePoint();
    expect(at, 'Robe der Figur gezeichnet').not.toBeNull();
    const rgb = await sampleColor(page, at!);
    if (robe === 'ivory') {
      light = rgb.map((v, i) => v / palette.ivory![i]!) as [number, number, number];
      continue;
    }
    const lit = (c: readonly number[]) => c.map((v, i) => v * light![i]!);
    const dist = (c: readonly number[]) => Math.hypot(...lit(c).map((v, i) => v - rgb[i]!));
    const ranked = Object.entries(palette).sort((a, b) => dist(a[1]) - dist(b[1]));
    const msg = `Pixel ${rgb.map(Math.round).join(',')} – erwartet ${robe} unter Licht ${light!.map((v) => v.toFixed(2)).join('/')}: ${lit(palette[robe]!).map(Math.round).join(',')}`;
    expect(ranked[0]![0], msg).toBe(robe);
    expect(dist(palette[robe]!), msg).toBeLessThan(20);
  }
});

test('Kollision: Antippen der Mauer und Laufen gegen die Mauer – die Figur bleibt diesseits', async ({ page }) => {
  test.setTimeout(90_000);
  const api = await apiSession(page.request);
  await newCharacter(api, 'tempest', 'wall');
  await api.post('/api/v1/world/arrival-complete');
  await travel(page);
  await expect(page.locator('.hud-top')).toBeVisible();
  await walk(page, 12.5, 3.5);
  await settle(page);

  // (1) Echtes Antippen der Nordmauer (Reihe 0): Die Figur läuft bis an die Mauer (mindestens 1,5 Kacheln nach Norden),
  // aber nicht hinein.
  const p = (await probe(page).pagePoint(12.5, 0.4))!;
  expect(await page.evaluate(([px, py]) => document.elementFromPoint(px!, py!)?.tagName, [p.x, p.y]), 'Stelle frei von HUD').toBe('CANVAS');
  if ((page.viewportSize()?.width ?? 0) < 1000) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
  await expect.poll(async () => (await probe(page).position())!.y, { timeout: 10_000, message: 'Figur läuft zur Mauer' }).toBeLessThan(2.0);
  await settle(page);
  expect((await probe(page).position())!.y, 'diesseits der Mauer').toBeGreaterThanOrEqual(1);

  // (2) Freie Bewegung ohne Wegfindung (Pfeiltaste, Bildschirm-Norden = Welt Nordwest) gegen die Mauer. Ohne Kollision
  // käme die Figur in 1,5 s rund 3 Kacheln weiter nach Norden (y < 0). Die Position wird während des Drückens alle 30 ms
  // abgetastet – eine spätere Serverkorrektur könnte einen Durchbruch sonst verdecken.
  await walk(page, 12.5, 3.5);
  await settle(page);
  const corrected: boolean[] = [];
  page.on('response', async (r) => {
    if (!r.url().endsWith('/api/v1/world/sync')) return;
    try { corrected.push(!!(await r.json()).data?.corrected); } catch { /* Antwort ohne JSON */ }
  });
  await page.evaluate(() => {
    const w = window as unknown as { __minY: number; __yRec: number; __arcantisTest: { position(): { y: number } } };
    w.__minY = Infinity;
    w.__yRec = window.setInterval(() => { w.__minY = Math.min(w.__minY, w.__arcantisTest.position().y); }, 30);
  });
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(1500);
  await page.keyboard.up('ArrowUp');
  await settle(page);
  const minY = await page.evaluate(() => { const w = window as unknown as { __minY: number; __yRec: number }; window.clearInterval(w.__yRec); return w.__minY; });
  expect(minY, 'Figur lief nach Norden bis an die Mauer').toBeLessThan(2.0);
  expect(minY, 'nie in oder hinter der Mauer').toBeGreaterThanOrEqual(1);
  await page.waitForTimeout(1300); // letzter Sync
  expect(corrected, 'Sync-Antworten gesehen').not.toHaveLength(0);
  expect(corrected.every((c) => !c), 'Server musste nichts korrigieren').toBe(true);
  await expect.poll(async () => (await (await api.get('/api/v1/world/state')).json()).data.position.y as number, { timeout: 5000 }).toBeGreaterThanOrEqual(1);
});

test('Position bleibt nach Ab- und Anmelden erhalten', async ({ page }) => {
  test.setTimeout(120_000);
  const api = await apiSession(page.request);
  const email = uniqueEmail('relog');
  expect((await api.post('/api/v1/auth/register', { email, password: PASSWORD, acceptTerms: true })).ok()).toBe(true);
  const created = await (await api.post('/api/v1/characters', { name: uniqueName('Relog'), school: 'chronos', appearance: APPEARANCE })).json();
  await api.post(`/api/v1/characters/${created.data.character.id}/select`);
  await api.post('/api/v1/world/arrival-complete');
  await travel(page);
  await expect(page.locator('.hud-top')).toBeVisible();

  await walk(page, 20.5, 11.5);
  await settle(page);
  // Der Server kennt die Position (Sync höchstens 1×/s).
  await expect.poll(async () => (await (await api.get('/api/v1/world/state')).json()).data.position, { timeout: 5000 })
    .toMatchObject({ map: 'arcantis.plaza', x: expect.closeTo(20.5, 0.6), y: expect.closeTo(11.5, 0.6) });

  // Abmelden über das Weltmenü.
  await page.getByRole('button', { name: 'Menü öffnen' }).click();
  await page.getByRole('dialog', { name: 'Menü' }).getByRole('button', { name: 'Abmelden' }).click();
  await expect(page.getByRole('button', { name: 'Anmelden', exact: true })).toBeVisible();

  // Anmelden → Charakterauswahl → Spielen.
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await page.getByLabel('E-Mail-Adresse').fill(email);
  await page.getByLabel('Passwort').fill(PASSWORD);
  await page.getByRole('dialog').getByRole('button', { name: 'Anmelden' }).click();
  await expect(page.getByRole('heading', { name: 'Wähle deinen Magier' })).toBeVisible();
  await page.getByRole('button', { name: 'Spielen' }).click();
  await expect(page.locator('.hud-top')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Überspringen' })).toHaveCount(0);
  await expect.poll(() => probe(page).position(), { timeout: 10_000 })
    .toMatchObject({ map: 'arcantis.plaza', x: expect.closeTo(20.5, 0.6), y: expect.closeTo(11.5, 0.6) });
});

test('Steuerung: Tastatur (Desktop) und Joystick (Touch-Emulation) bewegen die Figur, der Server übernimmt die Position', async ({ page }) => {
  test.setTimeout(90_000);
  const api = await apiSession(page.request);
  await newCharacter(api, 'astral', 'controls');
  await api.post('/api/v1/world/arrival-complete');
  await travel(page);
  await expect(page.locator('.hud-top')).toBeVisible();
  await walk(page, 10.5, 12.5);
  await settle(page);
  const start = (await probe(page).position())!;
  const moved = async () => { const p = (await probe(page).position())!; return Math.hypot(p.x - start.x, p.y - start.y); };

  const joystick = page.locator('.joystick');
  const touch = test.info().project.name === 'phone-landscape-sim';
  await expect(joystick, 'Joystick genau auf dem Touch-Gerät').toHaveCount(touch ? 1 : 0);
  if (touch) {
    // Touch-Gerät: Joystick nach rechts ziehen (Zeigerereignisse wie beim Finger).
    const box = (await joystick.boundingBox())!;
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + box.width / 2, cy, { steps: 4 });
    await page.waitForTimeout(900);
    await page.mouse.up();
  } else {
    // Desktop: Pfeiltaste halten.
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(900);
    await page.keyboard.up('ArrowRight');
  }
  await settle(page);
  expect(await moved(), 'Figur hat sich bewegt').toBeGreaterThan(0.8);
  const now = (await probe(page).position())!;
  await expect.poll(async () => (await (await api.get('/api/v1/world/state')).json()).data.position, { timeout: 5000 })
    .toMatchObject({ map: 'arcantis.plaza', x: expect.closeTo(now.x, 0), y: expect.closeTo(now.y, 0) });
});
