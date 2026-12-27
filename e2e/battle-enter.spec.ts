import { test, expect, type Page } from '@playwright/test';
import { APPEARANCE, apiSession, uniqueEmail, uniqueName, PASSWORD, clearRateLimits } from './helpers';

// Herausfordern → Übergang → Arena (M3-C Task 9). Simulierte Viewports (Browser-Emulation), keine echten Geräte.
// Die Figur läuft über die DEV-Testschnittstelle (window.__arcantisTest) mit derselben Wegfindung wie beim Antippen.

type Probe = { arena: string; arenaName: string; ready: boolean; participants: { slot: number; team: string; name: string; x: number; y: number; visible: boolean }[]; missing: string[] };
type Hooks = {
  position(): { map: string; x: number; y: number } | null;
  walkTo(x: number, y: number): boolean;
  battle(): Probe | null;
  combatUi(): string;
};
const battle = (page: Page) => page.evaluate(() => (window as unknown as { __arcantisTest?: Hooks }).__arcantisTest?.battle() ?? null);
const combatUi = (page: Page) => page.evaluate(() => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.combatUi());

async function walk(page: Page, x: number, y: number): Promise<void> {
  await page.waitForFunction(() => !!(window as unknown as { __arcantisTest?: Hooks }).__arcantisTest?.position());
  const ok = await page.evaluate(([tx, ty]) => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.walkTo(tx!, ty!), [x, y]);
  expect(ok, `Weg nach ${x}/${y}`).toBe(true);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.position()), { timeout: 15_000, message: `Figur erreicht ${x}/${y}` })
    .toMatchObject({ x: expect.closeTo(x, 1), y: expect.closeTo(y, 1) });
}

type Api = Awaited<ReturnType<typeof apiSession>>;
async function newCharacter(api: Api, school: string): Promise<void> {
  expect((await api.post('/api/v1/auth/register', { email: uniqueEmail('duel'), password: PASSWORD, acceptTerms: true })).ok()).toBe(true);
  const created = await (await api.post('/api/v1/characters', { name: uniqueName('Duella'), school, appearance: APPEARANCE })).json();
  await api.post(`/api/v1/characters/${created.data.character.id}/select`);
  await api.post('/api/v1/world/arrival-complete');
}

/** Titel → Prolog-Brief → Welt, dann durch den Arenabogen in die Trainingsarena und neben die Puppe dummy_nw (6.5|6.5). */
async function toDummy(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /Fortsetzen/ }).click();
  await page.locator('.envelope').click({ force: true });
  await page.getByRole('button', { name: 'Zur Akademie reisen' }).click();
  await expect(page.locator('.hud-top')).toBeVisible();
  await walk(page, 6, 2.5);
  await page.evaluate(() => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.walkTo(6, 1.2));
  await expect.poll(() => page.evaluate(() => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.position()?.map), { timeout: 15_000 }).toBe('arcantis.arena');
  await walk(page, 7.5, 6.5);
  await expect(page.locator('.hud-interact')).toHaveAttribute('aria-label', 'Herausfordern: Übungspuppe');
  await expect(page.locator('.hud-interact')).toHaveAttribute('data-kind', 'challenge');
}

/** Konsole ohne Fehler; erlaubt sind der dokumentierte 401 von auth/me und ausdrücklich erwartete Antworten. */
function watchConsole(page: Page, allowed: RegExp[] = []): () => string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const line = `${m.text()} @ ${m.location().url ?? ''}`;
    if (/status of 401 .* @ \S+\/api\/v1\/auth\/me$/.test(line) || allowed.some((re) => re.test(line))) return;
    errors.push(line);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return () => errors;
}

test.beforeEach(() => clearRateLimits());

for (const vp of [{ width: 667, height: 375, mobile: true }, { width: 1920, height: 1080, mobile: false }]) {
  test.describe(`${vp.width}×${vp.height}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.mobile, isMobile: vp.mobile });

    test('Herausfordern → Übergang → Arena mit beiden Teilnehmern', async ({ page }) => {
      test.setTimeout(90_000);
      const errors = watchConsole(page);
      const api = await apiSession(page.request);
      await newCharacter(api, 'inferno');
      await toDummy(page);

      const start = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/start') && r.request().method() === 'POST');
      await page.locator('.hud-interact').click();
      const res = await start;
      expect(res.status(), 'Server startet den Kampf (201 Created)').toBe(201);
      expect(res.request().headers()['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
      const body = (await res.json()).data;

      // Übergang läuft, die Welt-Oberfläche verschwindet; danach steht die Arena mit beiden Seiten.
      await expect(page.locator('.hud-top')).toHaveCount(0);
      await expect.poll(async () => (await battle(page))?.ready ?? false, { timeout: 15_000, message: 'Übergang abgeschlossen' }).toBe(true);
      const probe = (await battle(page))!;
      expect(probe.arena).toBe('training');
      expect(probe.arenaName).toBe('Akademie-Trainingsarena');
      expect(probe.participants).toHaveLength(2);
      for (const p of probe.participants) {
        expect(p.visible, `${p.name} sichtbar`).toBe(true);
        // Innerhalb der Leinwand (Leinwandpixel ≥ CSS-Pixel).
        expect(p.x).toBeGreaterThan(0);
        expect(p.y).toBeGreaterThan(0);
      }
      const you = probe.participants.find((p) => p.team === 'player')!, foe = probe.participants.find((p) => p.team === 'enemy')!;
      expect(you.x, 'Spieler links').toBeLessThan(foe.x);
      // Namen stammen aus der Serverantwort.
      expect(probe.participants.map((p) => p.name).sort()).toEqual((body.participants as { name: string }[]).map((p) => p.name).sort());
      expect(await combatUi(page)).toBe('choosing');
      // Gemalte Trainingsarena (Task 14) und gemalte Übungspuppe (Task 20) geladen, kein prozeduraler Ersatz.
      expect(probe.missing).not.toContain('arena:training:backdrop');
      expect(probe.missing).not.toContain('arena:training:foreground');
      expect(probe.missing.filter((k) => k.startsWith('enemy:training_dummy:'))).toEqual([]);

      // Der Server führt den Kampf.
      const state = (await (await api.get('/api/v1/combat/state')).json()).data;
      expect(state.inCombat).toBe(true);
      expect(state.combatRef).toBe(body.combatRef);

      // Neu laden mitten im Kampf: zurück in dieselbe Arena (nur Blende), die Welt-Oberfläche bleibt weg.
      await page.goto('/');
      await page.getByRole('button', { name: /Fortsetzen/ }).click();
      await expect.poll(async () => (await battle(page))?.ready ?? false, { timeout: 20_000, message: 'Wiedereinstieg in die Arena' }).toBe(true);
      expect((await battle(page))!.participants).toHaveLength(2);
      await expect(page.locator('.hud-top')).toHaveCount(0);
      expect(errors()).toEqual([]);
    });

    test('Serverfehler beim Start → Meldung, die Welt bleibt und läuft weiter', async ({ page }) => {
      test.setTimeout(90_000);
      const errors = watchConsole(page, [/status of 500/]);
      const api = await apiSession(page.request);
      await newCharacter(api, 'frost');
      await toDummy(page);

      // Simuliert nur die Netzantwort (Playwright-Abfangen), der echte Server wird nicht gefragt.
      await page.route('**/api/v1/combat/start', (route) => route.fulfill({
        status: 500, contentType: 'application/json',
        body: JSON.stringify({ ok: false, error: { code: 'server_error', message: 'Der Kampf konnte gerade nicht beginnen. Bitte versuche es erneut.' } }),
      }));
      await page.locator('.hud-interact').click();
      await expect(page.getByRole('status').filter({ hasText: 'Der Kampf konnte gerade nicht beginnen.' })).toBeVisible();
      expect(await battle(page)).toBeNull();
      expect(await combatUi(page)).toBe('idle');
      await expect(page.locator('.hud-top')).toBeVisible();
      await expect(page.locator('.hud-interact')).toBeEnabled();
      // Die Welt ist nicht eingefroren: die Figur läuft weiter.
      await walk(page, 12, 8.5);
      const world = (await (await api.get('/api/v1/world/state')).json()).data;
      expect(world.combat).toEqual({ status: 'idle' });
      expect(errors()).toEqual([]);
    });
  });
}

// Abschlussreview M3-C (Wichtig 1): jeder der sieben regulären Gegner wird in der regulären Welt (content/, keine
// Gate-Instanz, keine Fixture) herausgefordert – Arena mit genau diesem Gegner laut Server und Szene, dann Flucht
// zurück in die Welt. Eine Figur, ein Viewport (844×390, Emulation); Weg Platz → Arena → Platz → Eingangshalle → Bibliothek.
interface WorldFoe { map: string; key: string; label: RegExp; stand: [number, number]; arena: string }
const WORLD_FOES: WorldFoe[] = [
  { map: 'arcantis.plaza', key: 'crystal_warden', label: /Kristallwächter/, stand: [6.5, 14.5], arena: 'courtyard' },
  { map: 'arcantis.plaza', key: 'frostling', label: /Frostling/, stand: [21.5, 13.5], arena: 'courtyard' },
  { map: 'arcantis.arena', key: 'training_dummy', label: /Übungspuppe/, stand: [7.5, 6.5], arena: 'training' },
  { map: 'arcantis.arena', key: 'enchanted_broom', label: /Verzauberter Besen/, stand: [16.5, 6.5], arena: 'training' },
  { map: 'arcantis.arena', key: 'runaway_fire_spirit', label: /Feuergeist/, stand: [16.5, 11.5], arena: 'training' },
  { map: 'arcantis.library', key: 'book_wyrm', label: /Bücherwurm/, stand: [4.5, 4.5], arena: 'library' },
  { map: 'arcantis.library', key: 'shadow_spirit', label: /Schattengeist/, stand: [18.5, 6.5], arena: 'library' },
];

test.describe('844×390 alle sieben regulären Gegner', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  test('jeder reguläre Gegner der Welt lässt sich herausfordern (Arena mit diesem Gegner, Flucht zurück)', async ({ page }) => {
    test.setTimeout(300_000);
    const errors = watchConsole(page);
    const api = await apiSession(page.request);
    await newCharacter(api, 'frost');
    await page.goto('/');
    await page.getByRole('button', { name: /Fortsetzen/ }).click();
    await page.locator('.envelope').click({ force: true });
    await page.getByRole('button', { name: 'Zur Akademie reisen' }).click();
    await expect(page.locator('.hud-top')).toBeVisible();
    const mapNow = () => page.evaluate(() => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.position()?.map ?? null);
    const through = async (from: [number, number], into: [number, number], map: string) => {
      await walk(page, from[0], from[1]);
      await page.evaluate(([x, y]) => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.walkTo(x!, y!), into);
      await expect.poll(mapNow, { timeout: 15_000, message: `Kartenwechsel nach ${map}` }).toBe(map);
    };
    const challenged: string[] = [];
    for (const foe of WORLD_FOES) {
      if (await mapNow() !== foe.map) {
        if (foe.map === 'arcantis.arena') await through([6, 2.5], [6, 1.2], 'arcantis.arena');
        if (foe.map === 'arcantis.library') {
          await through([12, 2.5], [12, 1.2], 'arcantis.plaza');
          await through([3.6, 9.5], [2.5, 9.5], 'arcantis.entrance_hall');
          await through([14.5, 2.6], [14.5, 1.5], 'arcantis.library');
        }
      }
      await walk(page, foe.stand[0], foe.stand[1]);
      const btn = page.locator('.hud-interact');
      await expect(btn).toHaveAttribute('data-kind', 'challenge');
      await expect(btn).toHaveAttribute('aria-label', new RegExp(`^Herausfordern: .*${foe.label.source}`));
      const start = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/start') && r.request().method() === 'POST');
      await btn.click();
      const res = await start;
      expect(res.status(), `${foe.key}: Server startet den Kampf`).toBe(201);
      const body = (await res.json()).data as { participants: { team: string; enemyKey?: string; name: string }[] };
      const enemy = body.participants.filter((p) => p.team === 'enemy');
      expect(enemy.map((p) => p.enemyKey), `${foe.key}: Gegner laut Server`).toEqual([foe.key]);
      await expect.poll(() => combatUi(page), { timeout: 20_000, message: `${foe.key}: Arena bereit` }).toBe('choosing');
      const probe = (await battle(page))!;
      expect(probe.arena, `${foe.key}: Arena`).toBe(foe.arena);
      expect(probe.participants.find((p) => p.team === 'enemy')?.name).toBe(enemy[0]!.name);
      challenged.push(foe.key);
      // Flucht: Rückfrage, Server beendet den Kampf, zurück in die Welt (Startkarte).
      await page.getByRole('button', { name: /Flucht/ }).click();
      const flee = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/flee') && r.request().method() === 'POST');
      await page.getByRole('button', { name: 'Fliehen' }).click();
      expect((await flee).status()).toBe(200);
      await expect(page.locator('.hud-top')).toBeVisible({ timeout: 15_000 });
      await expect.poll(() => combatUi(page)).toBe('idle');
      expect(await mapNow()).toBe(foe.map);
    }
    expect(challenged.sort()).toEqual(['book_wyrm', 'crystal_warden', 'enchanted_broom', 'frostling', 'runaway_fire_spirit', 'shadow_spirit', 'training_dummy']);
    expect(errors()).toEqual([]);
  });
});
