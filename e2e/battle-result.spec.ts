import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { APPEARANCE, apiSession, uniqueEmail, uniqueName, PASSWORD } from './helpers';

// M3-C Task 25: Gegner sichtbar in der Welt (Leerlauf, Abklingzeit), Sieg mit Stufenaufstieg, ausstehende Belohnung
// (E1) beim nächsten Betreten, Niederlage, Rückkehr auf die Serverposition. Simulierte Viewports (Playwright-Emulation),
// keine echten Geräte. Kampfzustände stellt e2e/fixtures/battle-result.php her (nur Testaccounts, nur Shell); Sieg,
// Niederlage, Belohnung und Nachhol-Lauf laufen über die echten Serverwege.

const SHOTS = process.env.T25_SHOTS ?? '/tmp/claude-0/s/671263307895/scratchpad/m3c-t25';
mkdirSync(SHOTS, { recursive: true });

type Enemy = { name: string; enemyKey: string; visible: boolean; anim: string | null; cooldown: number; alpha: number; label: string };
type Hooks = {
  position(): { map: string; x: number; y: number } | null;
  walkTo(x: number, y: number): boolean;
  combatUi(): string;
  worldEnemies(): Enemy[];
  granted(): unknown;
};
const combatUi = (page: Page) => page.evaluate(() => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.combatUi());
const enemies = (page: Page) => page.evaluate(() => (window as unknown as { __arcantisTest?: Hooks }).__arcantisTest?.worldEnemies() ?? []);
const position = (page: Page) => page.evaluate(() => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.position());

async function walk(page: Page, x: number, y: number): Promise<void> {
  await page.waitForFunction(() => !!(window as unknown as { __arcantisTest?: Hooks }).__arcantisTest?.position());
  const ok = await page.evaluate(([tx, ty]) => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.walkTo(tx!, ty!), [x, y]);
  expect(ok, `Weg nach ${x}/${y}`).toBe(true);
  await expect.poll(() => position(page), { timeout: 20_000, message: `Figur erreicht ${x}/${y}` })
    .toMatchObject({ x: expect.closeTo(x, 1), y: expect.closeTo(y, 1) });
}

type Api = Awaited<ReturnType<typeof apiSession>>;
async function newCharacter(api: Api): Promise<string> {
  const email = uniqueEmail('result');
  expect((await api.post('/api/v1/auth/register', { email, password: PASSWORD, acceptTerms: true })).ok()).toBe(true);
  const created = await (await api.post('/api/v1/characters', { name: uniqueName('Siegrun'), school: 'frost', appearance: APPEARANCE })).json();
  await api.post(`/api/v1/characters/${created.data.character.id}/select`);
  await api.post('/api/v1/world/arrival-complete');
  return email;
}
const fixture = (email: string, mode: string) => execFileSync('php', ['e2e/fixtures/battle-result.php', email, mode], { encoding: 'utf8' });

async function enterWorld(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /Fortsetzen/ }).click();
  await page.locator('.envelope').click({ force: true });
  await page.getByRole('button', { name: 'Zur Akademie reisen' }).click();
  await expect(page.locator('.hud-top')).toBeVisible();
}

async function toArena(page: Page): Promise<void> {
  await walk(page, 6, 2.5);
  await page.evaluate(() => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.walkTo(6, 1.2));
  await expect.poll(() => position(page).then((p) => p?.map), { timeout: 15_000 }).toBe('arcantis.arena');
}

/** Alle Gegner der Karte gebaut und in Leerlaufanimation. */
async function expectIdleEnemies(page: Page, count: number): Promise<Enemy[]> {
  await expect.poll(async () => (await enemies(page)).filter((e) => e.visible && e.anim === 'idle').length, { timeout: 15_000, message: 'Gegner sichtbar im Leerlauf' }).toBe(count);
  return enemies(page);
}

async function challenge(page: Page, label: RegExp): Promise<void> {
  await expect(page.locator('.hud-interact')).toHaveAttribute('aria-label', label);
  await page.locator('.hud-interact').click();
  await expect.poll(() => combatUi(page), { timeout: 20_000, message: 'Arena bereit' }).toBe('choosing');
}

async function castFirst(page: Page): Promise<void> {
  const card = page.locator('.bt-card:not([data-blocked])').first();
  if (await card.count() === 0) await page.getByRole('button', { name: /Aussetzen/ }).click();
  else { await card.click(); await page.locator('.bt-cast').click(); }
}

function watchConsole(page: Page): () => string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const line = `${m.text()} @ ${m.location().url ?? ''}`;
    if (/status of 401 .* @ \S+\/api\/v1\/auth\/me$/.test(line)) return;
    errors.push(line);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return () => errors;
}

const VIEWPORTS = [
  { w: 667, h: 375, touch: true },
  { w: 844, h: 390, touch: true },
  { w: 1180, h: 820, touch: true },
  { w: 1920, h: 1080, touch: false },
];

for (const vp of VIEWPORTS) {
  test.describe(`${vp.w}×${vp.h} Ergebnis-Bildschirme`, () => {
    test.use({ viewport: { width: vp.w, height: vp.h }, hasTouch: vp.touch, isMobile: vp.touch });

    test('Gegner in der Welt → Sieg mit Stufenaufstieg → Abklingzeit → ausstehende Belohnung → Niederlage', async ({ page }) => {
      test.setTimeout(240_000);
      const tag = `${vp.w}x${vp.h}`;
      const errors = watchConsole(page);
      const api = await apiSession(page.request);
      const email = await newCharacter(api);
      fixture(email, 'xp-edge');
      await enterWorld(page);

      // Platz: Frostling und Kristallwächter stehen sichtbar im Leerlauf.
      const plaza = await expectIdleEnemies(page, 2);
      expect(plaza.map((e) => e.enemyKey).sort()).toEqual(['crystal_warden', 'frostling']);
      await walk(page, 20.5, 12.5);
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${SHOTS}/world-plaza-${tag}.png` });

      // Arena: zwei Puppen, Besen, Feuergeist; Leerlauf, keine Abklingzeit.
      await toArena(page);
      const arena = await expectIdleEnemies(page, 4);
      expect(arena.map((e) => e.enemyKey).sort()).toEqual(['enchanted_broom', 'runaway_fire_spirit', 'training_dummy', 'training_dummy']);
      expect(arena.every((e) => e.cooldown === 0 && e.alpha === 1)).toBe(true);
      await walk(page, 15.5, 7.5);
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${SHOTS}/world-arena-${tag}.png` });

      // Sieg über den Besen (Gegner per Fixture auf 1 LP; Sieg und Belohnung über den echten Ablauf).
      await walk(page, 16.5, 6.5);
      await challenge(page, /Herausfordern: Verzauberter Besen/);
      fixture(email, 'enemy-weak');
      let last: { result?: string; rewards?: { xp: number; gold: number; levelUp: number | null; progress?: { after: { level: number } } }; summary?: Record<string, number> } = {};
      page.on('response', async (r) => {
        if (r.url().endsWith('/api/v1/combat/action') && r.ok()) { const d = (await r.json()).data; if (d.result) last = d; }
      });
      for (let i = 0; i < 6 && (await combatUi(page)) !== 'result'; i++) {
        await castFirst(page);
        await expect.poll(() => combatUi(page), { timeout: 20_000 }).toMatch(/^(choosing|result)$/);
      }
      expect(await combatUi(page)).toBe('result');
      expect(last.result).toBe('victory');
      const dlg = page.getByRole('dialog');
      await expect(dlg.locator('.br-title')).toHaveText('Sieg');
      // Lichtstrahl beim Stufenaufstieg (vollständige Bewegung) – Werte aus der Serverantwort.
      expect(last.rewards!.levelUp).toBe(2);
      await expect(dlg.locator('.br-levelup-num')).toHaveText('2', { timeout: 6_000 });
      // Arena-Leiste hinter dem Panel: neue Stufe laut Server (rewards.levelUp), nicht die beim Kampfstart.
      await expect(page.locator('.bt-plate--you .bt-plate-level')).toHaveText('Stufe 2');
      await page.waitForTimeout(250);
      await page.screenshot({ path: `${SHOTS}/victory-levelup-beam-${tag}.png` });
      await expect(dlg.locator('.br-actions')).toHaveClass(/is-in/, { timeout: 8_000 });
      await expect(dlg).toContainText(`+${last.rewards!.xp} EP`);
      await expect(dlg).toContainText(`+${last.rewards!.gold} Gold`);
      await expect(dlg.locator('[data-stat="rounds"] dd')).toHaveText(String(last.summary!.rounds ?? ''));
      await expect(dlg.locator('[data-stat="damageDealt"] dd')).toHaveText((last.summary!.damageDealt ?? 0).toLocaleString('de-DE'));
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${SHOTS}/victory-${tag}.png` });

      // Rückkehr auf die Serverposition; Besen erholt sich sichtbar.
      await page.getByRole('button', { name: 'Zurück in die Welt' }).click();
      await expect(page.locator('.hud-top')).toBeVisible({ timeout: 15_000 });
      const server = (await (await api.get('/api/v1/world/state')).json()).data as { position: { map: string; x: number; y: number }; spawnCooldowns: Record<string, number> };
      await expect.poll(() => position(page), { timeout: 10_000 }).toMatchObject({ map: server.position.map, x: expect.closeTo(server.position.x, 0.6), y: expect.closeTo(server.position.y, 0.6) });
      expect(server.spawnCooldowns.broom_ne).toBeGreaterThan(30);
      await expect.poll(async () => (await enemies(page)).find((e) => e.name === 'broom_ne')?.cooldown ?? 0, { timeout: 5_000 }).toBeGreaterThan(30);
      const broom = (await enemies(page)).find((e) => e.name === 'broom_ne')!;
      expect(broom.alpha).toBeLessThan(1);
      expect(broom.label).toMatch(/erholt sich · \d+ s/);
      await page.screenshot({ path: `${SHOTS}/world-cooldown-${tag}.png` });
      // Neben dem Besen (Task 26): Knopf zeigt die Erholung statt „Herausfordern“ und ist gesperrt, Taste E ebenso.
      await walk(page, 16.5, 6.5);
      const btn = page.locator('.hud-interact');
      await expect(btn).toBeDisabled();
      await expect(btn).toHaveAttribute('aria-label', /Verzauberter Besen erholt sich noch \d+ s/);
      await expect(btn.locator('.hud-interact-verb')).toHaveText(/Erholt sich · \d+ s/);
      let started = false;
      page.on('request', (r) => { if (r.url().endsWith('/api/v1/combat/start')) started = true; });
      await page.keyboard.press('e');
      await page.waitForTimeout(400);
      expect(started, 'Taste E startet keinen Kampf, solange der Gegner sich erholt').toBe(false);

      // Ausstehende Belohnung (E1): Kampf gegen die Puppe, Spielerin geht, der Nachhol-Lauf entscheidet ihn als Sieg.
      await walk(page, 7.5, 6.5);
      await challenge(page, /Herausfordern: Übungspuppe/);
      // Spielerin verlässt das Spiel mitten im Kampf (keine weitere Anfrage des Clients).
      await page.goto('about:blank');
      const swept = JSON.parse(fixture(email, 'cron-victory')) as { caughtUp: number };
      expect(swept.caughtUp).toBeGreaterThanOrEqual(1);
      const pending = (await (await api.get('/api/v1/world/state')).json()).data as { rewardPending: boolean };
      expect(pending.rewardPending).toBe(true);
      await page.goto('/');
      await page.getByRole('button', { name: /Fortsetzen/ }).click();
      const shown = page.getByRole('dialog', { name: 'Belohnung gutgeschrieben' });
      await expect(shown).toBeVisible({ timeout: 20_000 });
      await expect(shown).toContainText('+2 EP');
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${SHOTS}/pending-reward-${tag}.png` });
      const claimed = (await (await api.get('/api/v1/world/state')).json()).data as { rewardPending: boolean; gold: number; character: { level: number }; stats: { xp: number; xpLevelStart: number } };
      expect(claimed.rewardPending).toBe(false);
      // HUD zeigt den Serverstand nach der Auszahlung (Fix-Runde 1): EP innerhalb der Stufe, Stufe, Gold.
      await expect(page.locator('.hud-xp')).toHaveAttribute('aria-valuenow', String(claimed.stats.xp - claimed.stats.xpLevelStart));
      await expect(page.locator('.hud-level')).toHaveText(`Stufe ${claimed.character.level}`);
      await expect(page.locator('.hud-gold-value')).toHaveText(String(claimed.gold));
      await shown.getByRole('button', { name: 'Weiter' }).click();
      await expect(shown).toBeHidden();

      // Niederlage: Spielerin 1 LP und Gift, Aussetzen → echte Niederlage, Rückkehr an den sicheren Ort des Servers.
      await walk(page, 7.5, 6.5);
      await challenge(page, /Herausfordern: Übungspuppe/);
      fixture(email, 'player-weak');
      await page.getByRole('button', { name: /Aussetzen/ }).click();
      await expect.poll(() => combatUi(page), { timeout: 20_000 }).toBe('result');
      const lost = page.getByRole('dialog');
      await expect(lost.locator('.br-title')).toHaveText('Niederlage');
      await expect(lost).toContainText('Du wirst ohne Verlust in Sicherheit gebracht.');
      await page.waitForTimeout(900);
      await page.screenshot({ path: `${SHOTS}/defeat-${tag}.png` });
      await page.getByRole('button', { name: 'Zurück zur Akademie' }).click();
      await expect(page.locator('.hud-top')).toBeVisible({ timeout: 15_000 });
      const safe = (await (await api.get('/api/v1/world/state')).json()).data as { position: { map: string; x: number; y: number }; stats: { hp: number; hpMax: number } };
      await expect.poll(() => position(page), { timeout: 15_000 }).toMatchObject({ map: safe.position.map, x: expect.closeTo(safe.position.x, 0.6), y: expect.closeTo(safe.position.y, 0.6) });
      expect(safe.stats.hp).toBe(safe.stats.hpMax);
      expect(errors()).toEqual([]);
    });
  });
}
