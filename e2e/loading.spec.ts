import { test, expect, type Page, type Request } from '@playwright/test';
import { APPEARANCE, apiSession, clearRateLimits, uniqueEmail, uniqueName, PASSWORD } from './helpers';

// Ladefehler der Welt: Weltgrafiken fehlen (404) → prozeduraler Rückfall + eine Meldung ans Fehlerprotokoll;
// Spielgrafik-Modul hängt → Fehlerseite spätestens nach dem Gesamtlimit (per ?loadTimeout= verkürzt).

type Api = Awaited<ReturnType<typeof apiSession>>;

async function newCharacter(api: Api, tag: string): Promise<void> {
  expect((await api.post('/api/v1/auth/register', { email: uniqueEmail(tag), password: PASSWORD, acceptTerms: true })).ok()).toBe(true);
  const created = await (await api.post('/api/v1/characters', { name: uniqueName('Lada'), school: 'tempest', appearance: APPEARANCE })).json();
  expect((await api.post(`/api/v1/characters/${created.data.character.id}/select`)).ok()).toBe(true);
}

/** Vom Titel über den Prolog-Brief in die Welt. */
async function travel(page: Page, query = ''): Promise<void> {
  await page.goto(`/${query}`);
  await page.getByRole('button', { name: /Fortsetzen/ }).click();
  await page.locator('.envelope').click({ force: true });
  await page.getByRole('button', { name: 'Zur Akademie reisen' }).click();
}

/** Zeichnet alle Meldungen an das Fehlerprotokoll auf (Anfrage + Antwortstatus). */
function recordReports(page: Page): { body: Record<string, string>; status: () => Promise<number> }[] {
  const reports: { body: Record<string, string>; status: () => Promise<number> }[] = [];
  page.on('request', (req: Request) => {
    if (!req.url().endsWith('/api/v1/client-errors') || req.method() !== 'POST') return;
    reports.push({ body: req.postDataJSON() as Record<string, string>, status: async () => (await req.response())?.status() ?? 0 });
  });
  return reports;
}

test.beforeEach(() => clearRateLimits());

test('Weltgrafiken 404: Welt startet prozedural, genau eine Meldung ans Fehlerprotokoll', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  const api = await apiSession(page.request);
  await newCharacter(api, 'load404');
  let blocked = 0;
  await page.route('**/world/*.webp', (route) => { blocked++; return route.fulfill({ status: 404, body: 'nicht da' }); });
  const reports = recordReports(page);

  await travel(page);
  // Die Szene läuft (Figur hat eine Position), keine Fehlerseite.
  await expect.poll(() => page.evaluate(() => (window as unknown as { __arcantisTest?: { position(): unknown } }).__arcantisTest?.position() ?? null), { timeout: 30_000 }).not.toBeNull();
  await expect(page.getByRole('alertdialog', { name: 'Die Welt konnte nicht geladen werden' })).toHaveCount(0);
  expect(blocked, 'Weltgrafiken wurden angefragt').toBeGreaterThan(0);
  const keys = await page.evaluate(() => (window as unknown as { __arcantisTest: { spriteKeys(): string[] } }).__arcantisTest.spriteKeys());
  expect(keys, 'keine Weltgrafik als Textur – alles prozedural').toEqual([]);

  await expect.poll(() => reports.length).toBe(1);
  await page.waitForTimeout(1500);
  expect(reports, 'genau eine gesammelte Meldung').toHaveLength(1);
  const r = reports[0]!;
  expect(await r.status()).toBe(204);
  expect(r.body).toMatchObject({ kind: 'http', profile: expect.any(String), build: expect.any(String) });
  expect(r.body.asset).toMatch(/^world\/[a-z0-9_-]+\.webp( \(\+\d+\))?$/);
  expect(r.body.viewport).toMatch(/^\d+x\d+$/);
  expect(Object.keys(r.body).sort()).toEqual(['asset', 'build', 'kind', 'message', 'profile', 'viewport']);
  expect(pageErrors).toEqual([]);
});

test('Phaser-Modul hängt: Fehlerseite nach Gesamtlimit, „Zum Hauptmenü“ führt zur Charakterauswahl', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  const api = await apiSession(page.request);
  await newCharacter(api, 'loadhang');
  // Weder Spielgrafik-Modul noch Phaser selbst werden je beantwortet.
  await page.route(/\/(createGame\.ts|phaser\.js)(\?|$)/, () => undefined);
  const reports = recordReports(page);

  await travel(page, '?loadTimeout=3000');
  const loading = page.getByRole('progressbar', { name: 'Ladefortschritt' });
  await expect(loading).toBeVisible();
  const started = Date.now();
  const dialog = page.getByRole('alertdialog', { name: 'Die Welt konnte nicht geladen werden' });
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  // Gesamtlimit 3 s ab Ladebeginn (der Ladebildschirm erschien kurz danach) – großzügige Toleranz für den Testrechner.
  expect(Date.now() - started).toBeLessThan(6_000);
  await expect(loading).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Erneut laden' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Zum Hauptmenü' })).toBeVisible();

  await dialog.getByText('Technische Details').click();
  const details = dialog.locator('details dd');
  await expect(details.nth(0)).toHaveText('phaser');
  await expect(details.nth(1)).toContainText('timeout');
  await expect(details.nth(3)).not.toHaveText('');

  await expect.poll(() => reports.length).toBe(1);
  expect(reports[0]!.body).toMatchObject({ kind: 'timeout', asset: 'phaser' });
  expect(await reports[0]!.status()).toBe(204);

  await dialog.getByRole('button', { name: 'Zum Hauptmenü' }).click();
  await expect(page.getByRole('heading', { name: 'Wähle deinen Magier' })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

// Szenen-Wächter (Fix-Welle M3-A, I3): Die Spielgrafik muss READY melden, sonst Fehlerseite statt schwarzem Bild.
// Erzwungen über den DEV-Testhaken ?sceneFail= (nur im Vite-Entwicklungsserver, nicht im Produktions-Build).
test('Szenenaufbau wirft: sofort Fehlerseite mit „scene“ und Meldung ans Fehlerprotokoll', async ({ page }) => {
  test.setTimeout(90_000);
  const api = await apiSession(page.request);
  await newCharacter(api, 'scenefail');
  const reports = recordReports(page);

  await travel(page, '?sceneFail=create');
  const dialog = page.getByRole('alertdialog', { name: 'Die Welt konnte nicht geladen werden' });
  // Kein Warten auf ein Zeitlimit: der Fehler im Aufbau zeigt die Seite sofort (Ladezeit headless < 15 s).
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('progressbar', { name: 'Ladefortschritt' })).toHaveCount(0);
  await expect(dialog).toContainText('Die Spielgrafik konnte auf diesem Gerät nicht gestartet werden');
  await expect(dialog.getByRole('button', { name: 'Erneut laden' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Zum Hauptmenü' })).toBeVisible();
  await dialog.getByText('Technische Details').click();
  const details = dialog.locator('details dd');
  await expect(details.nth(0)).toHaveText('scene');
  await expect(details.nth(1)).toContainText('scene');

  await expect.poll(() => reports.length).toBe(1);
  expect(reports[0]!.body).toMatchObject({ kind: 'scene', asset: 'scene' });
  expect(reports[0]!.body.message).toContain('Testfehler: WorldScene.create');
  expect(await reports[0]!.status()).toBe(204);

  await dialog.getByRole('button', { name: 'Zum Hauptmenü' }).click();
  await expect(page.getByRole('heading', { name: 'Wähle deinen Magier' })).toBeVisible();
});

test('Szene meldet nie READY: Ladebildschirm bleibt, nach dem Gesamtlimit Fehlerseite (timeout)', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  const api = await apiSession(page.request);
  await newCharacter(api, 'scenehang');
  const reports = recordReports(page);

  // Gesamtlimit auf 10 s verkürzt; das Laden selbst ist headless nach wenigen Sekunden fertig.
  await travel(page, '?sceneFail=hang&loadTimeout=10000');
  const loading = page.getByRole('progressbar', { name: 'Ladefortschritt' });
  await expect(loading).toBeVisible();
  const dialog = page.getByRole('alertdialog', { name: 'Die Welt konnte nicht geladen werden' });
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  await expect(loading).toHaveCount(0);
  await dialog.getByText('Technische Details').click();
  const details = dialog.locator('details dd');
  await expect(details.nth(0)).toHaveText('scene');
  await expect(details.nth(1)).toContainText('timeout');
  await expect.poll(() => reports.length).toBe(1);
  expect(reports[0]!.body).toMatchObject({ kind: 'timeout', asset: 'scene' });
  expect(pageErrors).toEqual([]);
});
