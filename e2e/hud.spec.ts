import { test, expect, type Page, type Locator } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { APPEARANCE, apiSession, uniqueEmail, uniqueName, PASSWORD, clearRateLimits } from './helpers';

// Spiel-HUD (Task 8): Plakette mit Serverwerten, Minimap, Zoom, kontextabhängiger Interaktionsknopf,
// Layoutprüfung kleiner Querformate. Mobile Viewports sind Browser-Emulation (simuliert), keine echten Geräte.

type Api = Awaited<ReturnType<typeof apiSession>>;
type T = { walkTo(x: number, y: number): boolean; position(): { x: number; y: number } | null; zoom(): number | null; approachNpc(key: string): boolean };
const t = (page: Page) => page.evaluate.bind(page);

async function newCharacter(api: Api, tag: string): Promise<string> {
  expect((await api.post('/api/v1/auth/register', { email: uniqueEmail(tag), password: PASSWORD, acceptTerms: true })).ok()).toBe(true);
  const name = uniqueName('Hudo');
  const created = await (await api.post('/api/v1/characters', { name, school: 'tempest', appearance: APPEARANCE })).json();
  await api.post(`/api/v1/characters/${created.data.character.id}/select`);
  return name;
}

/** Titel → Brief → Welt, Ankunft überspringen und Vaelorians Begrüßung beenden. */
async function enterWorld(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /Fortsetzen/ }).click();
  await page.locator('.envelope').click({ force: true });
  await page.getByRole('button', { name: 'Zur Akademie reisen' }).click();
  await page.getByRole('button', { name: 'Überspringen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Gespräch mit Erzmagister Vaelorian' });
  for (const a of ['Wo bin ich hier?', 'Was soll ich als Erstes tun?', 'Ich mache mich auf den Weg.']) {
    await dialog.locator('.npc-text').click();
    await dialog.getByRole('button', { name: a }).click();
  }
  await expect(dialog).toBeHidden();
  await expect(page.locator('.hud-plate')).toBeVisible();
}

async function walk(page: Page, x: number, y: number): Promise<void> {
  await page.waitForFunction(() => !!(window as unknown as { __arcantisTest?: T }).__arcantisTest?.position());
  expect(await t(page)(([tx, ty]) => (window as unknown as { __arcantisTest: T }).__arcantisTest.walkTo(tx!, ty!), [x, y])).toBe(true);
  await expect.poll(() => t(page)(() => (window as unknown as { __arcantisTest: T }).__arcantisTest.position()), { timeout: 15_000 })
    .toMatchObject({ x: expect.closeTo(x, 1), y: expect.closeTo(y, 1) });
}

/**
 * Wandernde NPCs: neben die aktuelle Position laufen (in Reichweite bleibt der NPC stehen und schaut her).
 * Erst wenn die Figur steht, zählt der Knopf – unterwegs kann er kurz auftauchen, während der NPC noch weitergeht.
 */
async function approach(page: Page, key: string, name: string): Promise<void> {
  const interact = page.locator('.hud-interact');
  const pos = () => t(page)(() => (window as unknown as { __arcantisTest: T }).__arcantisTest.position());
  for (let i = 0; i < 6; i++) {
    expect(await t(page)((k) => (window as unknown as { __arcantisTest: T }).__arcantisTest.approachNpc(k), key)).toBe(true);
    await page.waitForTimeout(350);
    let last = await pos();
    await expect.poll(async () => { const p = await pos(); const still = p!.x === last!.x && p!.y === last!.y; last = p; return still; }, { timeout: 15_000, intervals: [300] }).toBe(true);
    if ((await interact.count()) > 0 && (await interact.getAttribute('aria-label')) === `Sprechen: ${name}`) return;
  }
  await expect(interact).toHaveAttribute('aria-label', `Sprechen: ${name}`);
}

const zoom = (page: Page) => t(page)(() => (window as unknown as { __arcantisTest: T }).__arcantisTest.zoom());
const de = (n: number) => n.toLocaleString('de-DE');

test.beforeEach(() => clearRateLimits());

test('HUD: Plakette zeigt Serverwerte, Minimap, Zoom und kontextabhängige Interaktion', async ({ page }) => {
  test.setTimeout(120_000);
  const api = await apiSession(page.request);
  const name = await newCharacter(api, 'hud');
  await enterWorld(page);

  const state = (await (await api.get('/api/v1/world/state')).json()).data;
  const plate = page.getByRole('region', { name: 'Charakter' });
  await expect(plate).toContainText(name);
  await expect(plate).toContainText('Stufe 1');
  await expect(plate.getByRole('meter', { name: 'Lebenspunkte' })).toContainText(`${de(state.stats.hp)} / ${de(state.stats.hpMax)}`);
  await expect(plate.getByRole('meter', { name: 'Mana' })).toContainText(`${de(state.stats.mana)} / ${de(state.stats.manaMax)}`);
  await expect(plate.getByRole('meter', { name: 'Erfahrung' })).toHaveAttribute('aria-valuetext', `${de(state.stats.xp)} von ${de(state.stats.xpNext)} Erfahrungspunkten`);
  expect(state.gold).toBe(0);
  await expect(plate.locator('.hud-gold-value')).toHaveText('0');

  // Keine Bedienelemente für nicht umgesetzte Menüs.
  for (const label of ['Inventar', 'Zauberbuch', 'Charakter', 'Aufgaben', 'Begleiter', 'Freunde', 'Gilde', 'Post']) {
    await expect(page.getByRole('button', { name: label, exact: true })).toHaveCount(0);
  }

  // Minimap: reine Anzeige (keine Knopfrolle, kein Zeiger-Cursor), zeigt den Kartennamen.
  const minimap = page.locator('.hud-minimap');
  await expect(minimap).toContainText('Akademieplatz');
  await expect(minimap.locator('button, [role=button]')).toHaveCount(0);
  expect(await minimap.evaluate((el) => getComputedStyle(el).cursor)).not.toBe('pointer');
  // Das Kartenbild ist wirklich gezeichnet (nicht leer).
  expect(await minimap.locator('canvas').evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]! > 0) n++;
    return n;
  })).toBeGreaterThan(500);

  // Zoom: drei Stufen, Knöpfe an den Enden gesperrt; Mausrad wirkt ebenso.
  const zin = page.getByRole('button', { name: 'Heranzoomen' }), zout = page.getByRole('button', { name: 'Herauszoomen' });
  expect(await zoom(page)).toBe(1);
  await zout.click();
  expect(await zoom(page)).toBe(0.75);
  await expect(zout).toBeDisabled();
  await zin.click();
  await zin.click();
  expect(await zoom(page)).toBe(1.35);
  await expect(zin).toBeDisabled();
  const box = (await page.locator('.world-canvas canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 200);
  await expect.poll(() => zoom(page)).toBe(1);

  // Interaktion: Gespräch, offener Durchgang, Barriere.
  const interact = page.locator('.hud-interact');
  await approach(page, 'cassian', 'Cassian Drey');
  await walk(page, 24.5, 2.6);
  await expect(interact).toHaveAttribute('aria-label', 'Untersuchen: Verbotener Garten');
  await interact.click();
  await expect(page.locator('.hud-toast')).toContainText('Kapitel 1 (Meilenstein M5)');
  expect((await (await api.get('/api/v1/world/state')).json()).data.map.key).toBe('arcantis.plaza');
  await walk(page, 19.5, 2.6);
  await expect(interact).toHaveAttribute('aria-label', 'Betreten: Marktplatz');
  await zin.click();
  expect(await zoom(page)).toBe(1.35);
  const portalRes = page.waitForResponse((r) => r.url().endsWith('/api/v1/world/portal') && r.request().method() === 'POST');
  await interact.click();
  const portal = (await (await portalRes).json()).data;
  expect(portal.map.key).toBe('arcantis.market');
  await expect(page.locator('.hud-banner')).toHaveText('Marktplatz');
  // Nach dem Kartenwechsel: Zoomstufe bleibt, Minimap zeigt die neue Karte, Werte kommen aus der Portal-Antwort.
  await expect(minimap).toContainText('Marktplatz');
  expect(await zoom(page)).toBe(1.35);
  await expect(zin).toBeDisabled();
  // Plakette zeigt die Werte der Portal-Antwort, und diese stimmen mit einem frischen /world/state überein.
  const fresh = (await (await api.get('/api/v1/world/state')).json()).data;
  expect(fresh.map.key).toBe('arcantis.market');
  expect(portal.stats).toEqual(fresh.stats);
  await expect(plate.getByRole('meter', { name: 'Lebenspunkte' })).toContainText(`${de(portal.stats.hp)} / ${de(portal.stats.hpMax)}`);
  await expect(plate.getByRole('meter', { name: 'Mana' })).toContainText(`${de(portal.stats.mana)} / ${de(portal.stats.manaMax)}`);
  await expect(plate.locator('.hud-gold-value')).toHaveText(de(portal.gold));
});

async function rect(l: Locator, name: string) {
  const b = await l.boundingBox();
  expect(b, `${name} sichtbar`).not.toBeNull();
  return { name, ...b! };
}

const tutorial = JSON.parse(readFileSync('content/tutorial.json', 'utf8')) as { steps: { title: string; hint: string }[]; completed: { hint: string } };

/** Paarweise Überschneidungsfreiheit, alles im Bild, Tippflächen ≥ 44 px. */
async function checkLayout(page: Page, vp: { width: number; height: number }, when: string): Promise<void> {
  const boxes = [
    await rect(page.locator('.hud-plate'), 'Plakette'),
    await rect(page.locator('.hud-minimap'), 'Minimap'),
    await rect(page.locator('.hud-quest'), 'Questziel'),
    await rect(page.locator('.hud-menu'), 'Menüknopf'),
    await rect(page.locator('.joystick'), 'Joystick'),
    await rect(page.locator('.hud-interact'), 'Interaktionsknopf'),
    await rect(page.locator('.hud-zoom'), 'Zoomknöpfe'),
  ];
  for (const b of boxes) {
    expect(b.x, `${when}: ${b.name} links im Bild`).toBeGreaterThanOrEqual(0);
    expect(b.y, `${when}: ${b.name} oben im Bild`).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width, `${when}: ${b.name} rechts im Bild`).toBeLessThanOrEqual(vp.width);
    expect(b.y + b.height, `${when}: ${b.name} unten im Bild`).toBeLessThanOrEqual(vp.height);
  }
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!, b = boxes[j]!;
      const overlap = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      expect(overlap, `${when}: ${a.name} überlappt ${b.name}`).toBe(false);
    }
  }
  for (const sel of ['.hud-menu', '.hud-zoom-btn >> nth=0', '.hud-interact']) {
    const b = (await page.locator(sel).boundingBox())!;
    expect(Math.min(b.width, b.height), `${when}: ${sel} Tippfläche`).toBeGreaterThanOrEqual(44);
  }
}

/**
 * Längste echte Questtexte (content/tutorial.json): Titel des Siegelbrief-Schritts, Hinweis des Abschlusses.
 * Das Tutorial bis dorthin durchzuspielen dauert minutenlang; für die reine Layoutprüfung werden die echten
 * Texte in das Questfeld geschrieben (Zielzeile mit Pfeil bleibt).
 */
async function longestQuestText(page: Page): Promise<void> {
  const title = tutorial.steps.reduce((a, b) => (b.title.length > a.length ? b.title : a), '');
  const hint = [tutorial.completed.hint, ...tutorial.steps.map((x) => x.hint)].reduce((a, b) => (b.length > a.length ? b : a), '');
  await page.evaluate(([t1, h1]) => {
    document.querySelector('.hud-quest-title')!.textContent = t1!;
    document.querySelector('.hud-quest-hint')!.textContent = h1!;
  }, [title, hint]);
  await expect(page.locator('.hud-quest-target')).toBeVisible();
}

for (const vp of [{ width: 740, height: 360 }, { width: 667, height: 375 }]) {
  test.describe(`Layout ${vp.width}×${vp.height} (Touch, simuliert)`, () => {
    test.use({ viewport: vp, hasTouch: true, isMobile: true });
    test('HUD-Elemente überlappen nicht und liegen im Bild', async ({ page }) => {
      test.setTimeout(90_000);
      const api = await apiSession(page.request);
      await newCharacter(api, `layout${vp.width}`);
      await enterWorld(page);
      // Neben Cassian (wandert, Task 11): kurzer Knopf „Sprechen“.
      await approach(page, 'cassian', 'Cassian Drey');
      await checkLayout(page, vp, 'Sprechen');
      // Für die Zwei-Finger-Geste weg von Cassian: ein Finger auf ihm würde ihn ansprechen (Gespräch hält die Szene an).
      await walk(page, 21.5, 12.5);

      // Zwei-Finger-Geste auf der Spielfläche (CDP-Touch, simuliert): Spreizen zoomt heran, ohne Laufbefehl.
      const before = await t(page)(() => (window as unknown as { __arcantisTest: T }).__arcantisTest.position());
      const cdp = await page.context().newCDPSession(page);
      const cx = vp.width / 2, cy = vp.height / 2;
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', d: number) => cdp.send('Input.dispatchTouchEvent', {
        type, touchPoints: type === 'touchEnd' ? [] : [{ x: cx - d, y: cy, id: 1 }, { x: cx + d, y: cy, id: 2 }],
      });
      await touch('touchStart', 30);
      for (const d of [40, 50, 60, 70]) await touch('touchMove', d);
      await touch('touchEnd', 0);
      await expect.poll(() => zoom(page)).toBe(1.35);
      await page.waitForTimeout(400);
      const after = await t(page)(() => (window as unknown as { __arcantisTest: T }).__arcantisTest.position());
      expect(Math.hypot(after!.x - before!.x, after!.y - before!.y), 'Geste löst keinen Laufbefehl aus').toBeLessThan(0.3);

      // An der Gartenbarriere: langer Knopf „Untersuchen / Verbotener Garten“, dazu die längsten Questtexte.
      await walk(page, 24.5, 2.6);
      await expect(page.locator('.hud-interact')).toHaveAttribute('aria-label', 'Untersuchen: Verbotener Garten');
      await longestQuestText(page);
      await checkLayout(page, vp, 'Untersuchen + längster Questtext');
    });
  });
}
