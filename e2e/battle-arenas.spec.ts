import { test, expect, type Browser, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APPEARANCE, apiSession, uniqueEmail, uniqueName, PASSWORD, clearRateLimits } from './helpers';

// Arenen aus Teil D (M3-C Task 18) in einem echten Kampf: Bibliothek der Geheimnisse (Bücherwurm), Verzauberter
// Innenhof (Frostling), Stilles Archiv (Runengolem). Bis M3-D/Task 25 stehen diese Gegner nicht in der regulären Welt
// (Entscheidung E3); der Lauf nutzt deshalb die Gate-Instanz (Projekt `gate`: API 8081 mit Testinhalt
// backend/tests/Support/fixtures/content-gate/, dort ersetzen drei Testspawns Übungspuppen der Trainingsarena –
// reine Testumgebung, keine Hintertür in content/, Ruling 4).
//
// Je Arena und Grafikprofil (Niedrig, Hoch, Ultra) ein Kampf; darin wird die Arena auf 667×375, 844×390, 1180×820 und
// 1920×1080 (Pixeldichte 2) neu aufgebaut und aufgenommen. Geprüft: richtige Arena, gemalte Ebenen geladen (kein
// prozeduraler Ersatz), beide Figuren sichtbar und im Bild, keine Konsolenfehler. Aufnahmen landen in
// ARCANTIS_ARENA_OUT (Standard test-results/battle-arenas, nicht im Repository). Alles Browser-Emulation.

const OUT = process.env.ARCANTIS_ARENA_OUT ?? 'test-results/battle-arenas';
const VIEWPORTS = [[667, 375], [844, 390], [1180, 820], [1920, 1080]] as const;

interface ArenaCase { key: 'library' | 'courtyard' | 'archive'; name: string; foe: string; spawn: [number, number]; stand: [number, number] }
const CASES: ArenaCase[] = [
  { key: 'library', name: 'Bibliothek der Geheimnisse', foe: 'Magischer Bücherwurm', spawn: [17.5, 6.5], stand: [16.5, 6.5] },
  { key: 'courtyard', name: 'Verzauberter Innenhof', foe: 'Frostling', spawn: [6.5, 11.5], stand: [7.5, 11.5] },
  { key: 'archive', name: 'Stilles Archiv', foe: 'Runengolem', spawn: [17.5, 11.5], stand: [16.5, 11.5] },
];

type Probe = { arena: string; arenaName: string; ready: boolean; missing: string[]; participants: { team: string; name: string; x: number; y: number; visible: boolean }[] };
type Hooks = {
  position(): { map: string; x: number; y: number } | null;
  walkTo(x: number, y: number): boolean;
  battle(): Probe | null;
  combatUi(): string;
  graphics(): { setting: string; profile: string; pixelRatio: number };
};
type Win = { __arcantisTest?: Hooks };
const hooks = (page: Page) => page.evaluate(() => !!(window as unknown as Win).__arcantisTest);
const position = (page: Page) => page.evaluate(() => (window as unknown as Win).__arcantisTest?.position() ?? null);
const probe = (page: Page) => page.evaluate(() => (window as unknown as Win).__arcantisTest?.battle() ?? null);

async function walk(page: Page, x: number, y: number): Promise<void> {
  await expect.poll(() => hooks(page)).toBe(true);
  await page.waitForFunction(() => !!(window as unknown as Win).__arcantisTest?.position());
  const ok = await page.evaluate(([tx, ty]) => (window as unknown as Win).__arcantisTest!.walkTo(tx!, ty!), [x, y]);
  expect(ok, `Weg nach ${x}/${y}`).toBe(true);
  await expect.poll(() => position(page), { timeout: 15_000, message: `Figur erreicht ${x}/${y}` })
    .toMatchObject({ x: expect.closeTo(x, 1), y: expect.closeTo(y, 1) });
}

async function arenaFight(browser: Browser, c: ArenaCase, profile: 'low' | 'high' | 'ultra'): Promise<void> {
  const dir = join(OUT, c.key);
  mkdirSync(dir, { recursive: true });
  const [w0, h0] = VIEWPORTS[0];
  const ctx = await browser.newContext({
    baseURL: 'http://127.0.0.1:5174', viewport: { width: w0, height: h0 }, deviceScaleFactor: 2,
    storageState: { cookies: [], origins: [{ origin: 'http://127.0.0.1:5174', localStorage: [{ name: 'arcantis.settings.v1', value: JSON.stringify({ graphicsProfile: profile }) }] }] },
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

  const api = await apiSession(page.request, 'http://127.0.0.1:5174');
  expect((await api.post('/api/v1/auth/register', { email: uniqueEmail('arena'), password: PASSWORD, acceptTerms: true })).ok()).toBe(true);
  const created = await (await api.post('/api/v1/characters', { name: uniqueName('Arena'), school: 'frost', appearance: APPEARANCE })).json();
  await api.post(`/api/v1/characters/${created.data.character.id}/select`);
  await api.post('/api/v1/world/arrival-complete');

  await page.goto('/');
  await page.getByRole('button', { name: /Fortsetzen/ }).click();
  await page.locator('.envelope').click({ force: true });
  await page.getByRole('button', { name: 'Zur Akademie reisen' }).click();
  await expect(page.locator('.hud-top')).toBeVisible();
  expect((await page.evaluate(() => (window as unknown as Win).__arcantisTest!.graphics())).profile).toBe(profile);
  await walk(page, 6, 2.5);
  await page.evaluate(() => (window as unknown as Win).__arcantisTest!.walkTo(6, 1.2));
  await expect.poll(async () => (await position(page))?.map, { timeout: 15_000 }).toBe('arcantis.arena');
  await walk(page, c.stand[0], c.stand[1]);
  const interact = page.locator('.hud-interact');
  await expect(interact).toHaveAttribute('data-kind', 'challenge');
  await expect(interact).toContainText(c.foe.split(' ').pop()!);
  await interact.click();
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__arcantisTest?.combatUi() ?? 'none'), { timeout: 20_000, message: 'Arena bereit, Spieler am Zug' }).toBe('choosing');

  const report: Record<string, unknown>[] = [];
  // Leinwandpixel je CSS-Pixel (Grafikprofil: Auflösungsfaktor und Pixeldichte-Deckel).
  const ratio = async () => (await page.evaluate(() => (window as unknown as Win).__arcantisTest!.graphics())).pixelRatio;
  for (const [w, h] of VIEWPORTS) {
    await page.setViewportSize({ width: w, height: h });
    // Neuaufbau nach der Größenänderung abwarten (Figuren am neuen Platz), dann Ruhe für Tweens und Partikel.
    await expect.poll(async () => {
      const p = await probe(page);
      const foe = p?.participants.find((x) => x.team === 'enemy');
      const d = await ratio();
      return !!foe && foe.visible && foe.x / d > w * 0.5 && foe.x / d < w;
    }, { timeout: 10_000, message: `${w}×${h}: Neuaufbau` }).toBe(true);
    await page.waitForTimeout(1500);
    const p = (await probe(page))!;
    const d = await ratio();
    expect(p.arena).toBe(c.key);
    expect(p.arenaName).toBe(c.name);
    expect(p.ready).toBe(true);
    expect(p.missing.filter((k) => k.startsWith(`arena:${c.key}:`) && !k.endsWith(':floor') && !k.endsWith(':circle')), 'gemalte Ebenen geladen').toEqual([]);
    expect(p.participants.map((x) => x.team).sort()).toEqual(['enemy', 'player']);
    for (const f of p.participants) {
      expect(f.visible, `${w}×${h}: ${f.name} sichtbar`).toBe(true);
      expect(f.x / d, `${w}×${h}: ${f.name} x`).toBeGreaterThan(0);
      expect(f.x / d, `${w}×${h}: ${f.name} x`).toBeLessThan(w);
      // Fußpunkt über der Kartenhand (unten ≥ 28 % frei).
      expect(f.y / d, `${w}×${h}: ${f.name} y`).toBeLessThan(h * 0.72 + 1);
    }
    expect(p.participants.find((x) => x.team === 'enemy')!.name).toBe(c.foe);
    const file = join(dir, `${c.key}-${w}x${h}-${profile}.jpg`);
    await page.screenshot({ path: file, type: 'jpeg', quality: 90 });
    report.push({ viewport: `${w}x${h}`, profile, file, participants: p.participants });
  }
  writeFileSync(join(dir, `report-${profile}.json`), JSON.stringify(report, null, 1));
  expect(errors, 'keine Konsolenfehler').toEqual([]);
  await ctx.close();
}

test.describe('Arenen Teil D (Gate-Instanz, Browser-Emulation)', () => {
  test.describe.configure({ timeout: 240_000 });
  // Neun Konten je Lauf: mehr als das Registrierungslimit (5 pro Stunde und IP) erlaubt.
  test.beforeEach(() => clearRateLimits());
  for (const c of CASES) {
    for (const profile of ['low', 'high', 'ultra'] as const) {
      test(`${c.name}: ${profile}, vier Viewports`, async ({ browser }) => {
        await arenaFight(browser, c, profile);
      });
    }
  }
});
