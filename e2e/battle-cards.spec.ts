import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { APPEARANCE, apiSession, uniqueEmail, uniqueName, PASSWORD, clearRateLimits } from './helpers';

// Kartenhand, Zielwahl, Wirken, Aussetzen, Tausch, Flucht (M3-C Task 10) gegen den echten Server.
// Sechs simulierte Viewports (Browser-Emulation, keine echten Geräte).

type Hooks = {
  position(): { map: string; x: number; y: number } | null;
  walkTo(x: number, y: number): boolean;
  battle(): { ready: boolean } | null;
  combatUi(): string;
};
const combatUi = (page: Page) => page.evaluate(() => (window as unknown as { __arcantisTest?: Hooks }).__arcantisTest?.combatUi() ?? 'none');
const position = (page: Page) => page.evaluate(() => (window as unknown as { __arcantisTest?: Hooks }).__arcantisTest?.position() ?? null);

async function walk(page: Page, x: number, y: number): Promise<void> {
  await page.waitForFunction(() => !!(window as unknown as { __arcantisTest?: Hooks }).__arcantisTest?.position());
  const ok = await page.evaluate(([tx, ty]) => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.walkTo(tx!, ty!), [x, y]);
  expect(ok, `Weg nach ${x}/${y}`).toBe(true);
  await expect.poll(() => position(page), { timeout: 15_000, message: `Figur erreicht ${x}/${y}` })
    .toMatchObject({ x: expect.closeTo(x, 1), y: expect.closeTo(y, 1) });
}

type Api = Awaited<ReturnType<typeof apiSession>>;
async function newCharacter(api: Api, school: string): Promise<string> {
  const email = uniqueEmail('cards');
  expect((await api.post('/api/v1/auth/register', { email, password: PASSWORD, acceptTerms: true })).ok()).toBe(true);
  const created = await (await api.post('/api/v1/characters', { name: uniqueName('Kartia'), school, appearance: APPEARANCE })).json();
  await api.post(`/api/v1/characters/${created.data.character.id}/select`);
  await api.post('/api/v1/world/arrival-complete');
  return email;
}

/** Titel → Welt → Trainingsarena, neben die Puppe dummy_nw. */
async function toDummy(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /Fortsetzen/ }).click();
  await page.locator('.envelope').click({ force: true });
  await page.getByRole('button', { name: 'Zur Akademie reisen' }).click();
  await expect(page.locator('.hud-top')).toBeVisible();
  await walk(page, 6, 2.5);
  await page.evaluate(() => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.walkTo(6, 1.2));
  await expect.poll(async () => (await position(page))?.map, { timeout: 15_000 }).toBe('arcantis.arena');
  await walk(page, 7.5, 6.5);
  await expect(page.locator('.hud-interact')).toHaveAttribute('data-kind', 'challenge');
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

async function challenge(page: Page): Promise<void> {
  await page.locator('.hud-interact').click();
  await expect.poll(() => combatUi(page), { timeout: 20_000, message: 'Arena bereit, Spieler am Zug' }).toBe('choosing');
  await expect(page.locator('.bt-card').first()).toBeVisible();
}

/** Nach einer Aktion: Antwort abwarten, Ereignisse abspielen lassen, wieder am Zug (oder Ende). */
async function settle(page: Page, until: string[] = ['choosing']): Promise<void> {
  await expect.poll(() => combatUi(page), { timeout: 20_000, message: `Ereignisse abgespielt (${until.join('/')})` }).toMatch(new RegExp(`^(${until.join('|')})$`));
}

type State = { inCombat: boolean; you: { essence: number; hp: number; exchangesLeft: number; slot: number }; participants: { slot: number; team: string; hp: number; name: string }[] };
async function serverState(api: Api): Promise<State> {
  return (await (await api.get('/api/v1/combat/state')).json()).data as State;
}

/** LP-Leisten und Essenz der Oberfläche entsprechen dem Server. */
async function expectHudMatchesServer(page: Page, api: Api): Promise<void> {
  const st = await serverState(api);
  for (const p of st.participants) {
    await expect(page.getByRole('meter', { name: `Lebenspunkte ${p.name}` }), `LP ${p.name}`).toHaveAttribute('aria-valuenow', String(p.hp));
  }
  await expect(page.getByRole('meter', { name: 'Essenz' })).toHaveAttribute('aria-valuenow', String(st.you.essence));
}

async function openDetail(page: Page, card: ReturnType<Page['locator']>, touch: boolean): Promise<void> {
  if (touch) await card.click({ delay: 650 }); // Langdruck
  else await card.click({ button: 'right' });
  await expect(page.getByRole('dialog')).toBeVisible();
}

const VIEWPORTS = [
  { width: 667, height: 375, touch: true }, { width: 740, height: 360, touch: true }, { width: 844, height: 390, touch: true },
  { width: 932, height: 430, touch: true }, { width: 1180, height: 820, touch: true }, { width: 1920, height: 1080, touch: false },
];

test.beforeEach(() => clearRateLimits());

for (const vp of VIEWPORTS) {
  test.describe(`${vp.width}×${vp.height}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch, isMobile: vp.touch });

    test('Karte wählen → Ziel → Wirken → Ereignisse → LP wie Server; Aussetzen; Tausch; Flucht zurück in die Welt', async ({ page }) => {
      test.setTimeout(150_000);
      const errors = watchConsole(page);
      const api = await apiSession(page.request);
      await newCharacter(api, 'inferno');
      await toDummy(page);
      const startPos = (await position(page))!;
      await challenge(page);

      // Hand: fünf Karten, in Ruhe in den unteren 28 %, jede mit ≥ 44 px Breite zum Antippen.
      const cards = page.locator('.bt-card');
      await expect(cards).toHaveCount(5);
      await page.waitForTimeout(900); // Zieh-Animation
      const boxes = (await cards.evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })));
      for (const b of boxes) {
        expect(b.y, 'Karte oberhalb der 28-%-Linie').toBeGreaterThanOrEqual(vp.height * 0.72 - 1);
        expect(b.y + b.h).toBeLessThanOrEqual(vp.height + 0.5);
        expect(b.h).toBeGreaterThanOrEqual(44);
      }
      const xs = boxes.map((b) => b.x).sort((a, b) => a - b);
      for (let i = 1; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!, 'sichtbare Breite je Karte').toBeGreaterThanOrEqual(44);
      await expect(page.locator('.bt-hint')).toContainText('Aussetzen spart Essenz');
      await expect(page.locator('.bt-cast')).toBeDisabled();

      // Detail (Langdruck bzw. Rechtsklick) aus den strukturierten Daten.
      const first = cards.first();
      await openDetail(page, first, vp.touch);
      await expect(page.getByRole('dialog')).toContainText('Glutfunke');
      await expect(page.getByRole('dialog')).toContainText('28 Schaden');
      await expect(page.getByRole('dialog')).toContainText('Verbrennung 6 · 2 Runden');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);

      // Karte wählen: genau ein Gegner → Ziel automatisch markiert, „Wirken“ bereit.
      await first.click();
      await expect(first).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.bt-target.is-picked')).toHaveCount(1);
      await expect(page.locator('.bt-hint')).toHaveText('Bereit: Glutfunke');
      const st0 = await serverState(api);
      const foe = st0.participants.find((p) => p.team === 'enemy')!;
      const action = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/action') && r.request().method() === 'POST');
      await page.locator('.bt-cast').click();
      const res = await action;
      expect(res.status()).toBe(200);
      const sent = res.request().postDataJSON() as Record<string, unknown>;
      expect(sent).toMatchObject({ action: 'cast', targetSlot: foe.slot, round: 1 });
      expect(String(sent.cardInstance)).toMatch(/^c-\d+$/);
      expect(res.request().headers()['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
      // Hand fährt während der Auflösung weg, danach wieder am Zug; Anzeige = Server.
      await settle(page);
      await expectHudMatchesServer(page, api);
      const st1 = await serverState(api);
      expect(st1.participants.find((p) => p.slot === foe.slot)!.hp).toBeLessThanOrEqual(foe.hp);

      // Aussetzen (Essenz bleibt laut Server erhalten).
      const pass = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/action') && r.request().method() === 'POST');
      await page.getByRole('button', { name: /Aussetzen/ }).click();
      expect((await pass).request().postDataJSON()).toMatchObject({ action: 'pass' });
      await settle(page);
      await expectHudMatchesServer(page, api);

      // Tausch: zeigt die verbleibenden Täusche, danach 0 und deaktiviert mit Grund.
      const exchangeBtn = page.locator('.bt-seal--exchange');
      await expect(exchangeBtn).toBeDisabled(); // ohne gewählte Karte
      await expect(exchangeBtn).toContainText('Karte wählen');
      const left = Number(await exchangeBtn.getAttribute('data-left'));
      expect(left).toBe((await serverState(api)).you.exchangesLeft);
      expect(left).toBeGreaterThan(0);
      await cards.nth(1).click();
      await expect(exchangeBtn).toBeEnabled();
      const exch = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/exchange') && r.request().method() === 'POST');
      await exchangeBtn.click();
      expect((await exch).status()).toBe(200);
      await settle(page);
      await expect(exchangeBtn).toHaveAttribute('data-left', String((await serverState(api)).you.exchangesLeft));
      if ((await serverState(api)).you.exchangesLeft === 0) {
        await expect(exchangeBtn).toBeDisabled();
        await expect(exchangeBtn).toContainText('Kein Tausch mehr übrig');
      }
      await expect(cards).toHaveCount(5);

      // Flucht: Rückfrage, dann zurück in die Welt an der Startposition.
      await page.getByRole('button', { name: /Flucht/ }).click();
      await expect(page.getByRole('alertdialog')).toContainText('Fliehen?');
      const flee = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/flee') && r.request().method() === 'POST');
      await page.getByRole('button', { name: 'Fliehen' }).click();
      expect((await flee).status()).toBe(200);
      await expect(page.locator('.hud-top')).toBeVisible({ timeout: 15_000 });
      await expect(page.locator('.bt')).toHaveCount(0);
      expect(await combatUi(page)).toBe('idle');
      await expect.poll(() => position(page), { timeout: 10_000 }).toMatchObject({ map: startPos.map, x: expect.closeTo(startPos.x, 0), y: expect.closeTo(startPos.y, 0) });
      expect((await serverState(api)).inCombat).toBe(false);
      // Welt läuft wieder.
      await walk(page, 9, 6.5);
      expect(errors()).toEqual([]);
    });

    test('nicht bezahlbare Karte zeigt den Grund; nach Aussetzen bezahlbar und gewirkt', async ({ page }) => {
      test.setTimeout(150_000);
      const errors = watchConsole(page);
      const api = await apiSession(page.request);
      const email = await newCharacter(api, 'inferno');
      // Festes Deck: nur Zeitgefängnis (4 Essenz) – in Runde 1 nicht bezahlbar.
      execFileSync('php', ['e2e/fixtures/set-spells.php', email, 'chronos.zeitgefaengnis'], { stdio: 'ignore' });
      await toDummy(page);
      await challenge(page);

      const card = page.locator('.bt-card').first();
      const missing = 4 - (await serverState(api)).you.essence;
      expect(missing).toBe(1);
      await expect(card).toHaveAttribute('data-blocked', '1 Essenz fehlt');
      await expect(card.locator('.sc-block')).toHaveText('1 Essenz fehlt');
      await card.click();
      await expect(card).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.bt-cast')).toBeDisabled();
      await expect(page.locator('.bt-hint')).toHaveText('1 Essenz fehlt');
      await openDetail(page, card, vp.touch);
      await expect(page.getByRole('dialog')).toContainText('Gerade nicht wirkbar: 1 Essenz fehlt');
      await page.getByRole('button', { name: 'Schließen' }).click();

      const pass = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/action') && r.request().method() === 'POST');
      await page.getByRole('button', { name: /Aussetzen/ }).click();
      await pass;
      await settle(page);
      await expectHudMatchesServer(page, api);
      expect((await serverState(api)).you.essence).toBeGreaterThanOrEqual(4);

      await expect(card).not.toHaveAttribute('data-blocked', /.+/);
      await card.click();
      await expect(page.locator('.bt-target.is-auto')).toHaveCount(1);
      const action = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/action') && r.request().method() === 'POST');
      await page.locator('.bt-cast').click();
      const sent = (await action).request().postDataJSON() as Record<string, unknown>;
      expect(sent.action).toBe('cast');
      expect(sent.targetSlot).toBe((await serverState(api)).participants.find((p) => p.team === 'enemy')!.slot);
      await settle(page, ['choosing', 'result']);
      await expectHudMatchesServer(page, api);
      expect(errors()).toEqual([]);
    });
  });
}

test.describe('844×390 Kampfende', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  test('bis zum Sieg kämpfen → Endpanel mit Serverbelohnung → zurück in die Welt', async ({ page }) => {
    test.setTimeout(180_000);
    const errors = watchConsole(page);
    const api = await apiSession(page.request);
    await newCharacter(api, 'inferno');
    await toDummy(page);
    await challenge(page);
    let last: { result?: string; rewards?: { xp: number; gold: number } } = {};
    page.on('response', async (r) => {
      if (r.url().endsWith('/api/v1/combat/action') && r.ok()) last = (await r.json()).data;
    });
    for (let round = 0; round < 20 && (await combatUi(page)) !== 'result'; round++) {
      const card = page.locator('.bt-card:not([data-blocked])').first();
      if (await card.count() === 0) {
        await page.getByRole('button', { name: /Aussetzen/ }).click();
      } else {
        await card.click();
        await page.locator('.bt-cast').click();
      }
      await settle(page, ['choosing', 'result']);
    }
    expect(await combatUi(page)).toBe('result');
    const end = page.getByRole('dialog');
    await expect(end).toContainText('Sieg');
    // Ergebnis und Belohnung stammen aus der Serverantwort der letzten Aktion.
    expect(last.result).toBe('victory');
    expect(last.rewards).toBeDefined();
    await expect(end).toContainText(`+${last.rewards!.xp} EP`);
    await expect(end).toContainText(`+${last.rewards!.gold} Gold`);
    expect((await serverState(api)).inCombat).toBe(false);
    await page.getByRole('button', { name: 'Zurück in die Welt' }).click();
    await expect(page.locator('.hud-top')).toBeVisible({ timeout: 15_000 });
    expect(await combatUi(page)).toBe('idle');
    await walk(page, 9, 6.5);
    expect(errors()).toEqual([]);
  });
});

test.describe('667×375 alle Karten bebildert', () => {
  test.use({ viewport: { width: 667, height: 375 }, hasTouch: true, isMobile: true });

  test('Hand einer Umbra-Schülerin: jede Karte zeigt ihre Illustration (geladen), Detail mit Effektsymbolen', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = watchConsole(page);
    const api = await apiSession(page.request);
    await newCharacter(api, 'umbra');
    await toDummy(page);
    await challenge(page);
    const cards = page.locator('.bt-card');
    const n = await cards.count();
    expect(n).toBeGreaterThan(0);
    const st = (await (await api.get('/api/v1/combat/state')).json()).data as { cards: Record<string, { effects: unknown[] }> };
    for (let i = 0; i < n; i++) {
      const card = cards.nth(i);
      const spell = (await card.getAttribute('data-spell'))!;
      expect(Object.keys(st.cards), spell).toContain(spell);
      const img = card.locator('.sc-art img');
      await expect(img, spell).toHaveAttribute('src', `/battle/cards/${spell}.webp`);
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth), { message: `${spell} geladen` }).toBe(512);
    }
    await openDetail(page, cards.first(), true);
    const spell = (await cards.first().getAttribute('data-spell'))!;
    // Je Effekt aus der Serverantwort eine Zeile mit Symbol (plus Hauptwert).
    await expect(page.locator('.bt-detail-lines--icons li .sc-effect')).toHaveCount(st.cards[spell]!.effects.length + 1);
    expect(errors()).toEqual([]);
  });
});
