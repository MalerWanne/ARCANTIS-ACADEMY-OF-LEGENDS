import { test, expect, type Page } from '@playwright/test';
import { APPEARANCE, apiSession, clearRateLimits, openTitle, uniqueEmail, uniqueName, PASSWORD } from './helpers';

// Grafikprofile Niedrig/Hoch/Ultra, Energiesparmodus, Automatik und Messanzeige ?perf=1.
// Alles im Headless-Chromium (simuliert) – geprüft werden Zustände, keine Gerätebildraten.

type Stats = {
  profile: string; particleBudget: number; particles: number; dynamicLights: number; lights: number;
  dpr: number; browserDpr: number; canvas: { w: number; h: number };
};
type Hooks = {
  perfStats(): Stats | null;
  position(): { map: string; x: number; y: number } | null;
  graphics(): { setting: string; profile: string; pixelRatio: number };
  autoSamples(fps: number): boolean;
};
const hooks = (page: Page) => ({
  stats: () => page.evaluate(() => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.perfStats()),
  position: () => page.evaluate(() => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.position()),
  autoSamples: (fps: number) => page.evaluate((f) => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.autoSamples(f), fps),
});

/** Settings so speichern, wie der Client sie ablegt (vor dem ersten Skript der Seite). */
async function storeSettings(page: Page, value: unknown): Promise<void> {
  await page.addInitScript((v) => { window.localStorage.setItem('arcantis.settings.v1', typeof v === 'string' ? v : JSON.stringify(v)); }, value);
}

async function enterWorld(page: Page, tag: string): Promise<void> {
  const api = await apiSession(page.request);
  expect((await api.post('/api/v1/auth/register', { email: uniqueEmail(tag), password: PASSWORD, acceptTerms: true })).ok()).toBe(true);
  const created = await (await api.post('/api/v1/characters', { name: uniqueName('Gina'), school: 'inferno', appearance: APPEARANCE })).json();
  await api.post(`/api/v1/characters/${created.data.character.id}/select`);
  await api.post('/api/v1/world/arrival-complete');
  await page.goto(page.url().includes('?') ? page.url() : '/');
  await page.getByRole('button', { name: /Fortsetzen/ }).click();
  await page.locator('.envelope').click({ force: true });
  await page.getByRole('button', { name: 'Zur Akademie reisen' }).click();
  await expect(page.locator('.hud-top')).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => hooks(page).stats().then((s) => s?.profile ?? null), { timeout: 15_000 }).not.toBeNull();
}

async function openSettings(page: Page) {
  await page.getByRole('button', { name: 'Menü öffnen' }).click();
  await page.getByRole('dialog', { name: 'Menü' }).getByRole('button', { name: 'Einstellungen' }).click();
  return page.getByRole('dialog', { name: 'Einstellungen' });
}

async function chooseProfile(page: Page, label: 'Automatisch' | 'Niedrig' | 'Hoch' | 'Ultra'): Promise<void> {
  const dialog = await openSettings(page);
  await dialog.getByRole('group', { name: 'Grafikprofil' }).getByText(label, { exact: true }).click();
  await expect(dialog.getByRole('radio', { name: label, exact: true })).toBeChecked();
  await dialog.getByRole('button', { name: 'Schließen' }).click();
}

test.beforeEach(() => clearRateLimits());

/** Keine Seitenausnahmen (z. B. beim Neuaufbau der Szene nach einem Profilwechsel). */
const pageErrors = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const errors: string[] = [];
  pageErrors.set(page, errors);
  page.on('pageerror', (e) => errors.push(String(e)));
});
test.afterEach(({ page }) => {
  expect(pageErrors.get(page) ?? []).toEqual([]);
});

test.describe('alte Einstellungen (0.3.0)', () => {
  const cases: [string, unknown, string][] = [
    ['„medium“ → Hoch', { musicVolume: 40, graphics: 'medium', effects: 'medium', reducedMotion: false, powerSaver: false }, 'Hoch'],
    ['„low“ → Niedrig', { graphics: 'low', effects: 'low' }, 'Niedrig'],
    ['„high“ → Automatisch', { graphics: 'high', effects: 'high' }, 'Automatisch'],
    ['Müll → Automatisch', { graphicsProfile: 'mega', graphics: 7 }, 'Automatisch'],
    ['kaputtes JSON → Automatisch', '{nicht json', 'Automatisch'],
  ];
  for (const [name, stored, expected] of cases) {
    test(`${name}, ohne Absturz`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await storeSettings(page, stored);
      await openTitle(page);
      await page.locator('.title-menu').getByRole('button', { name: 'Einstellungen' }).click();
      const dialog = page.getByRole('dialog', { name: 'Einstellungen' });
      await expect(dialog.getByRole('radio', { name: expected, exact: true })).toBeChecked();
      expect(errors).toEqual([]);
    });
  }
});

test('Profilwechsel wirkt ohne Neuladen: Partikelbudget, Lichter, Auflösung; Energiesparen erzwingt Niedrig', async ({ page }) => {
  test.setTimeout(120_000);
  await enterWorld(page, 'gfx');
  const h = hooks(page);
  const start = await h.stats();
  expect(start).toMatchObject({ profile: 'high', particleBudget: 60, dpr: 1, canvas: { w: 1280, h: 800 } });
  expect(start!.dynamicLights).toBeLessThanOrEqual(6);
  const before = await h.position();

  await chooseProfile(page, 'Niedrig');
  await expect.poll(() => h.stats().then((s) => s?.profile), { timeout: 15_000 }).toBe('low');
  const low = (await h.stats())!;
  expect(low).toMatchObject({ particleBudget: 15, dynamicLights: 0, dpr: 0.75, canvas: { w: 960, h: 600 } });
  // Partikel bleiben im Budget (über mehrere Sekunden).
  for (let i = 0; i < 4; i++) {
    expect((await h.stats())!.particles).toBeLessThanOrEqual(15);
    await page.waitForTimeout(500);
  }
  // Gleiche Karte und Stelle, kein Neuladen der Seite.
  const after = await h.position();
  expect(after).toMatchObject({ map: before!.map, x: expect.closeTo(before!.x, 1), y: expect.closeTo(before!.y, 1) });

  await chooseProfile(page, 'Ultra');
  await expect.poll(() => h.stats().then((s) => s?.profile), { timeout: 15_000 }).toBe('ultra');
  const ultra = (await h.stats())!;
  expect(ultra).toMatchObject({ particleBudget: 120, dpr: 1, canvas: { w: 1280, h: 800 } });
  expect(ultra.dynamicLights).toBeGreaterThan(low.dynamicLights);
  expect(ultra.lights).toBeGreaterThan(low.lights);
  expect(ultra.particles).toBeLessThanOrEqual(120);

  // Energiesparmodus: erzwingt Niedrig, das Menü sagt es.
  const dialog = await openSettings(page);
  await dialog.getByRole('switch', { name: /Energiesparmodus/ }).check({ force: true });
  await expect(dialog.getByText('erzwingt „Niedrig“', { exact: false }).first()).toBeVisible();
  await expect.poll(() => h.stats().then((s) => s?.profile), { timeout: 15_000 }).toBe('low');
  expect(await h.stats()).toMatchObject({ particleBudget: 15, dpr: 0.75 });
  // Die gewählte Stufe bleibt gespeichert; ohne Energiesparen gilt wieder Ultra.
  await expect(dialog.getByRole('radio', { name: 'Ultra', exact: true })).toBeChecked();
  await dialog.getByRole('switch', { name: /Energiesparmodus/ }).uncheck({ force: true });
  await expect.poll(() => h.stats().then((s) => s?.profile), { timeout: 15_000 }).toBe('ultra');
});

test.describe('hohe Pixeldichte (deviceScaleFactor 2, simuliert)', () => {
  test.use({ deviceScaleFactor: 2, viewport: { width: 844, height: 390 } });
  test('DPR-Deckel je Profil: Hoch 1,5 · Ultra 2 · Niedrig 0,75', async ({ page }) => {
    test.setTimeout(120_000);
    await enterWorld(page, 'gfxdpr');
    const h = hooks(page);
    expect(await h.stats()).toMatchObject({ profile: 'high', dpr: 1.5, browserDpr: 2, canvas: { w: 1266, h: 585 } });
    await chooseProfile(page, 'Ultra');
    await expect.poll(() => h.stats().then((s) => s?.dpr), { timeout: 15_000 }).toBe(2);
    expect((await h.stats())!.canvas).toEqual({ w: 1688, h: 780 });
    await chooseProfile(page, 'Niedrig');
    await expect.poll(() => h.stats().then((s) => s?.dpr), { timeout: 15_000 }).toBe(0.75);
    expect((await h.stats())!.canvas).toEqual({ w: 633, h: 293 });
  });
});

test('Automatik: Median unter 28 fps → einmal eine Stufe tiefer mit Hinweis; manuelles Profil bleibt', async ({ page }) => {
  test.setTimeout(120_000);
  await enterWorld(page, 'gfxauto');
  const h = hooks(page);
  // Manuelles Profil „Hoch“: die Automatik greift nicht.
  expect(await h.autoSamples(10)).toBe(false);
  await page.waitForTimeout(500);
  expect((await h.stats())!.profile).toBe('high');

  await chooseProfile(page, 'Automatisch');
  expect((await h.stats())!.profile).toBe('high');
  expect(await h.autoSamples(29)).toBe(true);
  await page.waitForTimeout(500);
  expect((await h.stats())!.profile).toBe('high');
  expect(await h.autoSamples(20)).toBe(true);
  await expect(page.locator('.hud-toast')).toContainText('Grafik automatisch auf ‚Niedrig‘ gesenkt, um flüssig zu bleiben.');
  await expect.poll(() => h.stats().then((s) => s?.profile), { timeout: 15_000 }).toBe('low');
  // Das Menü nennt die ermittelte Stufe.
  const dialog = await openSettings(page);
  await expect(dialog.getByRole('radio', { name: 'Automatisch', exact: true })).toBeChecked();
  await expect(dialog.getByText('Aktuell: „Niedrig“.')).toBeVisible();
});

test('?perf=1 zeigt die Messanzeige (fps, Profil, DPR, Partikel, Objekte)', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/?perf=1');
  await enterWorld(page, 'gfxperf');
  const overlay = page.getByTestId('perf-overlay');
  await expect(overlay).toBeVisible();
  await expect(overlay.locator('[data-perf="profile"]')).toHaveText('Hoch');
  await expect(overlay.locator('[data-perf="fps"]')).toHaveText(/^\d+(\.\d)?$/, { timeout: 5_000 });
  await expect(overlay.locator('[data-perf="dpr"]')).toContainText('1.00');
  await expect(overlay.locator('[data-perf="objects"]')).toHaveText(/^[1-9]\d*$/);
  await expect(overlay.locator('[data-perf="particles"]')).toHaveText(/^\d+$/);
});

test('ohne ?perf=1 keine Messanzeige', async ({ page }) => {
  test.setTimeout(90_000);
  await enterWorld(page, 'gfxnoperf');
  await expect(page.getByTestId('perf-overlay')).toHaveCount(0);
});

// Fix-Welle M3-A (I2): Schilder als DOM-Ebene – in Niedrig (Leinwand 0,75×) genauso scharf und groß wie in Hoch.
test('Namensschilder in Niedrig und Hoch als DOM-Text gleicher Größe über der Leinwand', async ({ page }) => {
  test.setTimeout(90_000);
  await storeSettings(page, { graphicsProfile: 'low' });
  await enterWorld(page, 'labels');
  const label = page.locator('.world-labels .world-label', { hasText: 'Erzmagister Vaelorian' });
  await expect(label).toHaveCount(1);
  const css = () => label.evaluate((el) => ({ size: getComputedStyle(el).fontSize, transform: getComputedStyle(el).transform }));
  expect((await hooks(page).stats())?.profile).toBe('low');
  const low = await css();
  expect(low.size).toBe('13px');
  // Kein Skalieren des Texts (nur Verschiebung): matrix(1, 0, 0, 1, x, y).
  expect(low.transform).toMatch(/^matrix\(1, 0, 0, 1, /);
  await expect(page.locator('.world-labels')).toHaveAttribute('aria-hidden', 'true');
  await chooseProfile(page, 'Hoch');
  await expect.poll(() => hooks(page).stats().then((s) => s?.profile ?? null)).toBe('high');
  await expect(label).toHaveCount(1);
  expect((await css()).size).toBe('13px');
});
