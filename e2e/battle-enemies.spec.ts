import { test, expect, type Browser, type Page, type Route } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APPEARANCE, apiSession, uniqueEmail, uniqueName, PASSWORD, clearRateLimits } from './helpers';

// Gemalte Gegner (M3-C Task 20) in der Arena: alle acht Figuren (sieben Gegner + Arkaner Kristall) je auf 667×375,
// 844×390, 1180×820 und 1920×1080 (Pixeldichte 2, Browser-Emulation – keine echten Geräte).
//
// Gekämpft wird immer gegen die Übungspuppe der regulären Trainingsarena (der Server führt diesen Kampf). Für die
// übrigen Figuren tauscht der Test nur im Browser den Gegnerschlüssel und Namen in den Antworten von combat/start
// und combat/state (Playwright-Abfangen, reine Darstellung) – die meisten dieser Gegner stehen bis M3-D noch nicht in
// der Welt, der Arkane Kristall ist eine Beschwörung des Bosses. Die Arena folgt dem getauschten Schlüssel wie im
// echten Kampf (arenaForParticipants). Geprüft: alle gemalten Teile geladen (prozedural nur die Lichtscheine
// `veil`/`glow`), Figur sichtbar und im Bild, keine Konsolenfehler. Aufnahmen: ARCANTIS_ENEMY_OUT (Standard
// test-results/battle-enemies, nicht im Repository).

const OUT = process.env.ARCANTIS_ENEMY_OUT ?? 'test-results/battle-enemies';
const VIEWPORTS = [[667, 375], [844, 390], [1180, 820], [1920, 1080]] as const;
const AURAS = new Set(['enemy:shadow_spirit:veil', 'enemy:arcane_crystal:glow']);

interface EnemyCase { key: string; name: string; arena: string }
const CASES: EnemyCase[] = [
  { key: 'training_dummy', name: 'Arkane Trainingspuppe', arena: 'training' },
  { key: 'enchanted_broom', name: 'Verzauberter Besen', arena: 'training' },
  { key: 'book_wyrm', name: 'Magischer Bücherwurm', arena: 'library' },
  { key: 'shadow_spirit', name: 'Schattengeist', arena: 'library' },
  { key: 'frostling', name: 'Frostling', arena: 'courtyard' },
  { key: 'crystal_warden', name: 'Kristallwächter', arena: 'courtyard' },
  { key: 'rune_golem', name: 'Runengolem', arena: 'archive' },
  { key: 'arcane_crystal', name: 'Arkaner Kristall', arena: 'archive' },
];

type Probe = { arena: string; ready: boolean; missing: string[]; participants: { team: string; name: string; x: number; y: number; visible: boolean }[] };
type Hooks = {
  position(): { map: string; x: number; y: number } | null;
  walkTo(x: number, y: number): boolean;
  battle(): Probe | null;
  combatUi(): string;
  graphics(): { pixelRatio: number };
};
type Win = { __arcantisTest?: Hooks };
const position = (page: Page) => page.evaluate(() => (window as unknown as Win).__arcantisTest?.position() ?? null);
const probe = (page: Page) => page.evaluate(() => (window as unknown as Win).__arcantisTest?.battle() ?? null);

async function walk(page: Page, x: number, y: number): Promise<void> {
  await page.waitForFunction(() => !!(window as unknown as Win).__arcantisTest?.position());
  const ok = await page.evaluate(([tx, ty]) => (window as unknown as Win).__arcantisTest!.walkTo(tx!, ty!), [x, y]);
  expect(ok, `Weg nach ${x}/${y}`).toBe(true);
  await expect.poll(() => position(page), { timeout: 15_000, message: `Figur erreicht ${x}/${y}` })
    .toMatchObject({ x: expect.closeTo(x, 1), y: expect.closeTo(y, 1) });
}

/** Gegner der Antwort nur für die Darstellung austauschen (Server unverändert). */
function swapFoe(c: EnemyCase) {
  return async (route: Route) => {
    const res = await route.fetch();
    const json = await res.json() as { data?: { participants?: { team: string; enemyKey?: string; name: string }[] } };
    for (const p of json.data?.participants ?? []) {
      if (p.team === 'enemy' && p.enemyKey === 'training_dummy') { p.enemyKey = c.key; p.name = c.name; }
    }
    await route.fulfill({ response: res, json });
  };
}

async function enemyFight(browser: Browser, c: EnemyCase): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const [w0, h0] = VIEWPORTS[0];
  const ctx = await browser.newContext({
    viewport: { width: w0, height: h0 }, deviceScaleFactor: 2,
    storageState: { cookies: [], origins: [{ origin: 'http://127.0.0.1:5173', localStorage: [{ name: 'arcantis.settings.v1', value: JSON.stringify({ graphicsProfile: 'high' }) }] }] },
  });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const line = `${m.text()} @ ${m.location().url ?? ''}`;
    if (/status of 401 .* @ \S+\/api\/v1\/auth\/me$/.test(line)) return;
    errors.push(line);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  if (c.key !== 'training_dummy') {
    await page.route('**/api/v1/combat/start', swapFoe(c));
    await page.route('**/api/v1/combat/state', swapFoe(c));
  }

  const api = await apiSession(page.request);
  expect((await api.post('/api/v1/auth/register', { email: uniqueEmail('foes'), password: PASSWORD, acceptTerms: true })).ok()).toBe(true);
  const created = await (await api.post('/api/v1/characters', { name: uniqueName('Gegner'), school: 'frost', appearance: APPEARANCE })).json();
  await api.post(`/api/v1/characters/${created.data.character.id}/select`);
  await api.post('/api/v1/world/arrival-complete');

  await page.goto('/');
  await page.getByRole('button', { name: /Fortsetzen/ }).click();
  await page.locator('.envelope').click({ force: true });
  await page.getByRole('button', { name: 'Zur Akademie reisen' }).click();
  await expect(page.locator('.hud-top')).toBeVisible();
  await walk(page, 6, 2.5);
  await page.evaluate(() => (window as unknown as Win).__arcantisTest!.walkTo(6, 1.2));
  await expect.poll(async () => (await position(page))?.map, { timeout: 15_000 }).toBe('arcantis.arena');
  await walk(page, 7.5, 6.5);
  await expect(page.locator('.hud-interact')).toHaveAttribute('data-kind', 'challenge');
  await page.locator('.hud-interact').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__arcantisTest?.combatUi() ?? 'none'), { timeout: 20_000, message: 'Arena bereit, Spieler am Zug' }).toBe('choosing');

  const report: Record<string, unknown>[] = [];
  const ratio = async () => (await page.evaluate(() => (window as unknown as Win).__arcantisTest!.graphics())).pixelRatio;
  for (const [w, h] of VIEWPORTS) {
    await page.setViewportSize({ width: w, height: h });
    await expect.poll(async () => {
      const p = await probe(page);
      const foe = p?.participants.find((x) => x.team === 'enemy');
      const d = await ratio();
      return !!foe && foe.visible && foe.x / d > w * 0.5 && foe.x / d < w;
    }, { timeout: 10_000, message: `${w}×${h}: Neuaufbau` }).toBe(true);
    await page.waitForTimeout(1500);
    const p = (await probe(page))!;
    const d = await ratio();
    expect(p.arena).toBe(c.arena);
    expect(p.ready).toBe(true);
    expect(p.missing.filter((k) => k.startsWith(`enemy:${c.key}:`) && !AURAS.has(k)), 'alle gemalten Teile geladen').toEqual([]);
    const foe = p.participants.find((x) => x.team === 'enemy')!;
    expect(foe.name).toBe(c.name);
    expect(foe.visible).toBe(true);
    expect(foe.x / d).toBeLessThan(w);
    expect(foe.y / d, `${w}×${h}: Fußpunkt über der Kartenhand`).toBeLessThan(h * 0.72 + 1);
    const file = join(OUT, `${c.key}-${w}x${h}.jpg`);
    await page.screenshot({ path: file, type: 'jpeg', quality: 88 });
    report.push({ viewport: `${w}x${h}`, file, missing: p.missing, foe });
  }
  writeFileSync(join(OUT, `report-${c.key}.json`), JSON.stringify(report, null, 1));
  expect(errors, 'keine Konsolenfehler').toEqual([]);
  await ctx.close();
}

test.describe('Gemalte Gegner in der Arena (Browser-Emulation)', () => {
  test.describe.configure({ timeout: 180_000 });
  // Acht Konten je Lauf: mehr als das Registrierungslimit (5 pro Stunde und IP) erlaubt.
  test.beforeEach(() => clearRateLimits());
  for (const c of CASES) {
    test(`${c.name}: vier Viewports`, async ({ browser }) => {
      await enemyFight(browser, c);
    });
  }
});
