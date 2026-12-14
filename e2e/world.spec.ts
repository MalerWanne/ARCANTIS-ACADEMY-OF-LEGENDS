import { test, expect, type Page } from '@playwright/test';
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

async function converse(page: Page, npc: string, answers: (string | RegExp)[]): Promise<void> {
  await page.locator('.hud-interact').click();
  const dialog = page.getByRole('dialog', { name: `Gespräch mit ${npc}` });
  await expect(dialog).toBeVisible();
  for (const answer of answers) {
    await dialog.locator('.npc-text').click(); // Schreibmaschineneffekt überspringen
    await dialog.getByRole('button', { name: answer }).click();
  }
  await expect(dialog).toBeHidden();
}

test.beforeEach(() => clearRateLimits());

test('Tutorial: Portalhalle → Eingangshalle → Akademieplatz → Bibliothek, serverseitig geprüft', async ({ page }) => {
  test.setTimeout(150_000);
  const api = await apiSession(page.request);
  expect((await api.post('/api/v1/auth/register', { email: uniqueEmail('world'), password: PASSWORD, acceptTerms: true })).ok()).toBe(true);
  const created = await (await api.post('/api/v1/characters', { name: uniqueName('Wanda'), school: 'frost', appearance: APPEARANCE })).json();
  await api.post(`/api/v1/characters/${created.data.character.id}/select`);

  await page.goto('/');
  await page.getByRole('button', { name: /Fortsetzen/ }).click();
  await page.locator('.envelope').click({ force: true });
  await page.getByRole('button', { name: 'Zur Akademie reisen' }).click();
  await page.locator('.npc-text').click();
  await page.getByRole('button', { name: 'Ich bin bereit.' }).click();

  const quest = page.getByRole('region', { name: 'Aktuelles Ziel' });
  await expect(quest).toContainText('Sprich mit Liora');

  // Der Ausgang ist gesperrt, bis Liora begrüßt wurde.
  await walk(page, 10.5, 14.5);
  await enter(page, 10.5, 15.5);
  await expect(page.locator('.hud-toast')).toContainText('nicht so schnell');
  const anim = () => page.evaluate(() => (window as unknown as { __arcantisTest: { anim(): { state: string; alpha: number } | null } }).__arcantisTest.anim());
  // Abgelehntes Portal: weder Teleport noch Wiedererscheinen, die Figur bleibt durchgehend sichtbar.
  for (let i = 0; i < 4; i++) {
    const a = await anim();
    expect(a?.alpha, 'Figur sichtbar nach gesperrtem Portal').toBe(1);
    expect(['teleport', 'appear']).not.toContain(a?.state);
    await page.waitForTimeout(150);
  }

  await walk(page, 11.5, 5.0);
  await converse(page, 'Liora Feywick', ['Hallo, Liora. Wo bin ich hier genau?', 'Und was mache ich jetzt?', 'Danke, Liora!']);
  await expect(quest).toContainText('Betritt den Akademieplatz');

  await walk(page, 10.5, 14.5);
  await enter(page, 10.5, 15.5);
  await expect(page.locator('.hud-banner')).toHaveText('Eingangshalle');
  await expect(quest).toContainText('Betritt den Akademieplatz');

  // Eingangshalle: das Tor auf den Platz liegt rechts vorne.
  await walk(page, 18.5, 7.5);
  await enter(page, 20.5, 7.5);
  await expect(page.locator('.hud-banner')).toHaveText('Akademieplatz');
  await expect(quest).toContainText('Erzmagister Vaelorian');

  await walk(page, 13.5, 12.6);
  await converse(page, 'Erzmagister Vaelorian', [/Rechtzeitig/, /Was habe ich/, /Welche Bitte/, 'Ich bin unterwegs.']);
  await expect(quest).toContainText('Wenna Quill');

  // Versperrter Bereich: Runenbarriere zum Verbotenen Garten – Text vom Server, kein Teleport.
  await walk(page, 24.5, 2.6);
  await enter(page, 24.5, 1.5);
  await expect(page.locator('.hud-toast')).toContainText('Kapitel 1 (Meilenstein M5)');
  expect((await (await api.get('/api/v1/world/state')).json()).data.map.key).toBe('arcantis.plaza');

  // Zurück durch die Fassade der Eingangshalle, dann durch das rechte hintere Tor in die Bibliothek.
  await walk(page, 3.6, 9.5);
  await enter(page, 2.5, 9.5);
  await expect(page.locator('.hud-banner')).toHaveText('Eingangshalle');
  await walk(page, 14.5, 2.6);
  await enter(page, 14.5, 1.5);
  await expect(page.locator('.hud-banner')).toHaveText('Bibliothek');

  await walk(page, 12.5, 12.6);
  await converse(page, 'Wenna Quill', ['Stell mich auf die Probe.', 'Ein Baum.', 'Noch einmal.', 'Ein Buch.', 'Was bedeutet das?', 'Bis bald, Wenna.']);
  await expect(quest).toContainText('Willkommen in Arcantis');

  // Fortschritt liegt auf dem Server: nach dem Neuladen geht es direkt in die Bibliothek.
  const state = await (await api.get('/api/v1/world/state')).json();
  expect(state.data.map.key).toBe('arcantis.library');
  expect(state.data.tutorial.current).toBeNull();
  await page.goto('/');
  await page.getByRole('button', { name: /Fortsetzen/ }).click();
  await expect(page.locator('.hud-banner')).toHaveText('Bibliothek');
});

test('Bewegung außerhalb der Regeln wird korrigiert', async ({ page }) => {
  const api = await apiSession(page.request);
  await api.post('/api/v1/auth/register', { email: uniqueEmail('cheat'), password: PASSWORD, acceptTerms: true });
  const created = await (await api.post('/api/v1/characters', { name: uniqueName('Tamo'), school: 'umbra', appearance: APPEARANCE })).json();
  await api.post(`/api/v1/characters/${created.data.character.id}/select`);
  const tele = await (await api.post('/api/v1/world/sync', { map: 'arcantis.portal_hall', path: [[16.5, 13.5], [1.5, 13.5]], dir: 's' })).json();
  expect(tele.data.corrected).toBe(true);
  expect(tele.data.position).toMatchObject({ x: 16.5, y: 13.5 });
  const wall = await (await api.post('/api/v1/world/sync', { map: 'arcantis.portal_hall', path: [[10.5, 0.5]], dir: 'n' })).json();
  expect(wall.data.corrected).toBe(true);
  expect(wall.data.position).toMatchObject({ map: 'arcantis.portal_hall' });
  const portal = await api.post('/api/v1/world/portal', { portal: 'to_entrance' });
  expect(portal.status()).toBe(409);
});
