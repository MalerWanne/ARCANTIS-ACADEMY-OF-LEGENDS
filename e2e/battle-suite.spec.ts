import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { APPEARANCE, apiSession, uniqueEmail, uniqueName, PASSWORD, clearRateLimits } from './helpers';

// Lücken der M3-C-E2E-Suite (Task 27, Direktive 12; Abdeckungsmatrix in docs/TESTING.md).
// Gleichzeitige und wiederholte Anfragen gegen den echten Server (Review-Fokus 1 und 5):
// verlorene Antwort → Wiederholung mit demselben Idempotency-Key (eine Wirkung, Ereignisse genau einmal abgespielt),
// doppeltes Antippen von „Wirken“, zweiter Tab desselben Charakters (409 stale_state, verpasste Ereignisse per `since`,
// keine veraltete Hand) sowie ein ganzer Kampf in reduzierter Grafik (Profil Niedrig, reduzierte Bewegung, kurze
// Animationen) und Kampfgrafiken, deren Abruf abbricht (Route-Abbruch). Viewports sind Browser-Emulation (Playwright), keine echten Geräte. Die verlorene Antwort ist über
// Playwright-Routing nachgestellt: die Anfrage erreicht den Server (route.fetch), die Antwort wird dem Client verworfen.

type Hooks = {
  position(): { map: string; x: number; y: number } | null;
  walkTo(x: number, y: number): boolean;
  battle(): { ready: boolean; missing: string[]; casts: { seq: number; spell: string }[]; participants: { visible: boolean }[] } | null;
  combatUi(): string;
  graphics(): { setting: string; profile: string };
};
type Win = { __arcantisTest?: Hooks };
type Api = Awaited<ReturnType<typeof apiSession>>;
type Ev = { seq: number; round: number; type: string; payload: Record<string, unknown> };
type State = {
  inCombat: boolean; round: number; stateVersion: number; events?: Ev[];
  you: { essence: number; hand: { id: string; spell: string }[] }; participants: { slot: number; hp: number; name: string }[];
};

const combatUi = (page: Page) => page.evaluate(() => (window as unknown as Win).__arcantisTest?.combatUi() ?? 'none');
const position = (page: Page) => page.evaluate(() => (window as unknown as Win).__arcantisTest?.position() ?? null);

async function walk(page: Page, x: number, y: number): Promise<void> {
  await page.waitForFunction(() => !!(window as unknown as Win).__arcantisTest?.position());
  const ok = await page.evaluate(([tx, ty]) => (window as unknown as Win).__arcantisTest!.walkTo(tx!, ty!), [x, y]);
  expect(ok, `Weg nach ${x}/${y}`).toBe(true);
  await expect.poll(() => position(page), { timeout: 15_000 }).toMatchObject({ x: expect.closeTo(x, 1), y: expect.closeTo(y, 1) });
}

/** Figur der Schule Inferno, Deck nur aus Glutfunke (1 Essenz, jede Runde wirkbar; e2e/fixtures, nur Testkonten). */
async function newCharacter(api: Api): Promise<string> {
  const email = uniqueEmail('conc');
  expect((await api.post('/api/v1/auth/register', { email, password: PASSWORD, acceptTerms: true })).ok()).toBe(true);
  const created = await (await api.post('/api/v1/characters', { name: uniqueName('Konkurra'), school: 'inferno', appearance: APPEARANCE })).json();
  await api.post(`/api/v1/characters/${created.data.character.id}/select`);
  await api.post('/api/v1/world/arrival-complete');
  execFileSync('php', ['e2e/fixtures/set-spells.php', email, 'inferno.glutfunke'], { stdio: 'ignore' });
  return email;
}

async function toDummy(page: Page): Promise<void> {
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
}

async function challenge(page: Page): Promise<void> {
  await page.locator('.hud-interact').click();
  await expect.poll(() => combatUi(page), { timeout: 30_000, message: 'Arena bereit, Spieler am Zug' }).toBe('choosing');
  await expect(page.locator('.bt-card').first()).toBeVisible();
  await page.waitForTimeout(900); // Zieh-Animation der Hand
}

async function serverState(api: Api, since?: number): Promise<State> {
  return (await (await api.get(`/api/v1/combat/state${since !== undefined ? `?since=${since}` : ''}`)).json()).data as State;
}

async function expectHudMatchesServer(page: Page, api: Api): Promise<void> {
  const st = await serverState(api);
  for (const p of st.participants) {
    await expect(page.getByRole('meter', { name: `Lebenspunkte ${p.name}` }), `LP ${p.name}`).toHaveAttribute('aria-valuenow', String(p.hp));
  }
  await expect(page.getByRole('meter', { name: 'Essenz' })).toHaveAttribute('aria-valuenow', String(st.you.essence));
}

/** Hand im DOM = Hand des Servers (Karteninstanzen). */
async function expectHandMatchesServer(page: Page, api: Api): Promise<void> {
  const ids = (await serverState(api)).you.hand.map((h) => h.id).sort();
  await expect.poll(async () => (await page.locator('.bt-card').evaluateAll((els) => els.map((e) => e.getAttribute('data-card-id') ?? ''))).sort(), { timeout: 10_000 })
    .toEqual(ids);
}

/** Rückmeldungen im DOM-Spiegel, die mehr als einmal für dasselbe Ereignis (seq, Art, Figur) erschienen = doppelt abgespielt. */
function mirrorDuplicates(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const n = new Map<string, number>();
    for (const el of document.querySelectorAll('[data-battle-feedback] [data-feedback]')) {
      const k = `${el.getAttribute('data-seq')}:${el.getAttribute('data-feedback')}:${el.getAttribute('data-slot') ?? ''}`;
      n.set(k, (n.get(k) ?? 0) + 1);
    }
    return [...n].filter(([, c]) => c > 1).map(([k, c]) => `${k}×${c}`);
  });
}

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

const isAction = (url: string, method: string) => url.endsWith('/api/v1/combat/action') && method === 'POST';

test.beforeEach(() => clearRateLimits());

test.describe('Gleichzeitige und wiederholte Anfragen (1280×800, echter Server)', () => {
  test('Antwort geht verloren: Wiederholung mit demselben Idempotency-Key, eine Wirkung, Ereignisse genau einmal abgespielt', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = watchConsole(page, [/Failed to load resource: net::ERR_CONNECTION_RESET/]);
    const api = await apiSession(page.request);
    await newCharacter(api);
    await toDummy(page);
    await challenge(page);
    const before = await serverState(api);

    // Erste Zustellung: der Server löst die Runde auf, der Client erhält nur einen Verbindungsabbruch.
    const sent: { key: string; body: string }[] = [];
    let lost: { status: number; events: Ev[] } | null = null;
    await page.route('**/api/v1/combat/action', async (route) => {
      sent.push({ key: route.request().headers()['idempotency-key'] ?? '', body: route.request().postData() ?? '' });
      if (sent.length === 1) {
        const r = await route.fetch();
        lost = { status: r.status(), events: ((await r.json()) as { data: { events: Ev[] } }).data.events };
        await route.abort('connectionreset');
        return;
      }
      await route.continue();
    });
    const replay = page.waitForResponse((r) => isAction(r.url(), r.request().method()) && r.status() !== 0);
    await page.locator('.bt-card:not([data-blocked])').first().click();
    await page.locator('.bt-cast').click();
    const res = await replay;
    expect(res.status(), 'gespeicherte Antwort').toBe(200);
    expect(lost, 'erste Zustellung erreichte den Server').not.toBeNull();
    expect(lost!.status).toBe(200);
    // Wiederholung: derselbe Schlüssel, derselbe Inhalt (kein neuer Zug), Antwort = die verlorene.
    expect(sent).toHaveLength(2);
    expect(sent[0]!.key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(sent[1]!.key).toBe(sent[0]!.key);
    expect(sent[1]!.body).toBe(sent[0]!.body);
    const replayed = ((await res.json()) as { data: { events: Ev[] } }).data.events;
    expect(replayed.map((e) => e.seq)).toEqual(lost!.events.map((e) => e.seq));
    await page.unroute('**/api/v1/combat/action');

    await expect.poll(() => combatUi(page), { timeout: 25_000 }).toMatch(/^(choosing|result)$/);
    // Eine Wirkung: genau ein eigener Zauber in dieser Runde, die Runde ist genau eine weiter.
    const all = (await serverState(api, 0)).events ?? [];
    const myCasts = all.filter((e) => e.type === 'cast' && e.payload.actor === 0 && e.round === before.round);
    expect(myCasts, 'genau ein eigener Zauber in der Runde').toHaveLength(1);
    const after = await serverState(api);
    if (after.inCombat) expect(after.round).toBe(before.round + 1);
    // Genau einmal abgespielt: Zauber einmal im Protokoll der Arena, keine Rückmeldung doppelt.
    const casts = (await page.evaluate(() => (window as unknown as Win).__arcantisTest!.battle()?.casts ?? []));
    expect(casts.filter((c) => c.seq === myCasts[0]!.seq)).toHaveLength(1);
    await expect(page.locator(`[data-battle-feedback] [data-feedback="essence_spend"][data-seq="${myCasts[0]!.seq}"]`)).toHaveCount(1);
    expect(await mirrorDuplicates(page)).toEqual([]);
    if (after.inCombat) {
      await expectHudMatchesServer(page, api);
      await expectHandMatchesServer(page, api);
    }
    expect(errors()).toEqual([]);
  });

  test('doppeltes Antippen von „Wirken“: genau eine Anfrage, eine Wirkung', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = watchConsole(page);
    const api = await apiSession(page.request);
    await newCharacter(api);
    await toDummy(page);
    await challenge(page);
    const before = await serverState(api);
    const keys: string[] = [];
    page.on('request', (r) => { if (isAction(r.url(), r.method())) keys.push(r.headers()['idempotency-key'] ?? ''); });

    await page.locator('.bt-card:not([data-blocked])').first().click();
    await expect(page.locator('.bt-cast')).toBeEnabled();
    const action = page.waitForResponse((r) => isAction(r.url(), r.request().method()));
    await page.locator('.bt-cast').dblclick();
    expect((await action).status()).toBe(200);
    await expect.poll(() => combatUi(page), { timeout: 25_000 }).toMatch(/^(choosing|result)$/);
    await page.waitForTimeout(500);
    expect(keys, 'nur eine Anfrage trotz Doppeltipp').toHaveLength(1);
    const all = (await serverState(api, 0)).events ?? [];
    expect(all.filter((e) => e.type === 'cast' && e.payload.actor === 0 && e.round === before.round)).toHaveLength(1);
    expect(await mirrorDuplicates(page)).toEqual([]);
    await expectHudMatchesServer(page, api);
    expect(errors()).toEqual([]);
  });

  test('zweiter Tab wirkt: erster Tab erhält stale_state, spielt die verpassten Ereignisse ab, zeigt keine veraltete Hand', async ({ page, context }) => {
    test.setTimeout(150_000);
    // Die 409 steht als erwartete Antwort in der Konsole des ersten Tabs.
    const errors = watchConsole(page, [/status of 409 .* @ \S+\/api\/v1\/combat\/action$/]);
    const api = await apiSession(page.request);
    await newCharacter(api);
    await toDummy(page);
    await challenge(page);
    const handA = await page.locator('.bt-card').evaluateAll((els) => els.map((e) => e.getAttribute('data-card-id') ?? ''));

    // Tab B: dieselbe Sitzung, Wiedereinstieg in denselben Kampf, wirkt einen Zauber.
    const tabB = await context.newPage();
    const errorsB = watchConsole(tabB);
    await tabB.goto('/');
    await tabB.getByRole('button', { name: /Fortsetzen/ }).click();
    await expect.poll(() => combatUi(tabB), { timeout: 30_000, message: 'Tab B im Kampf' }).toBe('choosing');
    await expect(tabB.locator('.bt-card').first()).toBeVisible();
    await tabB.locator('.bt-card:not([data-blocked])').first().click();
    const actB = tabB.waitForResponse((r) => isAction(r.url(), r.request().method()));
    await tabB.locator('.bt-cast').click();
    const resB = await actB;
    expect(resB.status()).toBe(200);
    const eventsB = ((await resB.json()) as { data: { events: Ev[] } }).data.events;
    const castB = eventsB.find((e) => e.type === 'cast' && e.payload.actor === 0);
    expect(castB, 'Tab B hat gewirkt').toBeDefined();
    await expect.poll(() => combatUi(tabB), { timeout: 25_000 }).toMatch(/^(choosing|result)$/);
    expect(errorsB()).toEqual([]);
    await tabB.close();
    test.skip((await serverState(api)).inCombat === false, 'Kampf endete schon mit dem Zug von Tab B');

    // Tab A weiß davon nichts: dieselbe (alte) Hand, wirkt mit veralteter Version → 409 stale_state mit aktuellem Zustand.
    expect(await page.locator('.bt-card').evaluateAll((els) => els.map((e) => e.getAttribute('data-card-id') ?? ''))).toEqual(handA);
    const since = page.waitForRequest((r) => /\/api\/v1\/combat\/state\?since=\d+$/.test(r.url()), { timeout: 15_000 });
    const actA = page.waitForResponse((r) => isAction(r.url(), r.request().method()));
    await page.locator('.bt-card:not([data-blocked])').first().click();
    await page.locator('.bt-cast').click();
    const resA = await actA;
    expect(resA.status()).toBe(409);
    const err = ((await resA.json()) as { error: { code: string; details: { state: State } } }).error;
    expect(err.code).toBe('stale_state');
    expect(err.details.state.you.hand.length).toBeGreaterThan(0);
    // Verpasste Ereignisse werden per GET combat/state?since nachgeholt und abgespielt (Zauber von Tab B, genau einmal).
    await since;
    await expect.poll(async () => (await page.evaluate(() => (window as unknown as Win).__arcantisTest!.battle()?.casts ?? [])).some((c) => c.seq === castB!.seq), {
      timeout: 25_000, message: 'Zauber von Tab B in Tab A abgespielt',
    }).toBe(true);
    await expect(page.locator(`[data-battle-feedback] [data-feedback="essence_spend"][data-seq="${castB!.seq}"]`)).toHaveCount(1);
    await expect.poll(() => combatUi(page), { timeout: 25_000 }).toBe('choosing');
    expect(await mirrorDuplicates(page)).toEqual([]);
    // Keine veraltete Hand, Anzeige = Server; danach wirkt Tab A regulär weiter.
    await expectHandMatchesServer(page, api);
    await expectHudMatchesServer(page, api);
    const again = page.waitForResponse((r) => isAction(r.url(), r.request().method()));
    await page.locator('.bt-card:not([data-blocked])').first().click();
    await page.locator('.bt-cast').click();
    expect((await again).status()).toBe(200);
    await expect.poll(() => combatUi(page), { timeout: 25_000 }).toMatch(/^(choosing|result)$/);
    expect(await mirrorDuplicates(page)).toEqual([]);
    if ((await combatUi(page)) === 'choosing') await expectHudMatchesServer(page, api);
    expect(errors()).toEqual([]);
  });
});

test.describe('Reduzierte Grafik 740×360 (Touch, Emulation)', () => {
  test.use({ viewport: { width: 740, height: 360 }, hasTouch: true, isMobile: true });

  test('Profil Niedrig + reduzierte Bewegung + kurze Animationen: ganzer Kampf bis zum Sieg, alle Kampfinformationen bleiben', async ({ page }) => {
    test.setTimeout(180_000);
    const errors = watchConsole(page);
    const api = await apiSession(page.request);
    await newCharacter(api);
    await page.addInitScript(() => localStorage.setItem('arcantis.settings.v1', JSON.stringify({ graphicsProfile: 'low', reducedMotion: true, shortAnimations: true })));
    await toDummy(page);
    await challenge(page);
    expect((await page.evaluate(() => (window as unknown as Win).__arcantisTest!.graphics())).profile).toBe('low');
    await expect(page.locator('.bt')).toHaveClass(/is-still/);
    expect((await page.evaluate(() => (window as unknown as Win).__arcantisTest!.battle()))!.participants.every((p) => p.visible)).toBe(true);
    let last: { result?: string } = {};
    page.on('response', async (r) => { if (isAction(r.url(), r.request().method()) && r.ok()) last = (await r.json()).data; });
    for (let round = 0; round < 20 && (await combatUi(page)) !== 'result'; round++) {
      await expect(page.locator('.bt-timer')).toBeVisible();
      await expectHudMatchesServer(page, api);
      const card = page.locator('.bt-card:not([data-blocked])').first();
      if (await card.count() === 0) await page.getByRole('button', { name: /Aussetzen/ }).click();
      else { await card.click(); await page.locator('.bt-cast').click(); }
      await expect.poll(() => combatUi(page), { timeout: 25_000 }).toMatch(/^(choosing|result)$/);
    }
    expect(await combatUi(page)).toBe('result');
    expect(last.result).toBe('victory');
    // Zahlen, Essenz und Status stehen auch im Profil Niedrig im DOM-Spiegel (profilunabhängige Darstellung).
    for (const kind of ['damage', 'essence_spend', 'status_add']) {
      expect(await page.locator(`[data-battle-feedback] [data-feedback="${kind}"]`).count(), `Rückmeldung ${kind}`).toBeGreaterThan(0);
    }
    expect(await mirrorDuplicates(page)).toEqual([]);
    await expect(page.getByRole('dialog')).toContainText('Sieg');
    await page.getByRole('button', { name: 'Zurück in die Welt' }).click();
    await expect(page.locator('.hud-top')).toBeVisible({ timeout: 15_000 });
    expect(errors()).toEqual([]);
  });
});

test.describe('Kampfgrafiken brechen ab 667×375 (Touch, Emulation)', () => {
  test.use({ viewport: { width: 667, height: 375 }, hasTouch: true, isMobile: true });

  test('jeder Bildabruf unter /battle/ bricht ab (Route-Abbruch): prozeduraler Ersatz, gemeldet, Kampf läuft weiter', async ({ page }) => {
    test.setTimeout(150_000);
    const errors = watchConsole(page, [/Failed to load resource: net::ERR_FAILED/]);
    const api = await apiSession(page.request);
    await newCharacter(api);
    // Arena, Gegner, Effekte, Kartenbilder: alle Bilder der Kampfgrafik scheitern auf Netzebene (kein 404, kein Inhalt).
    const aborted: string[] = [];
    await page.route(/\/battle\/.+\.(webp|png|jpg)(\?.*)?$/, (r) => { aborted.push(new URL(r.request().url()).pathname); return r.abort('failed'); });
    const reports: { message?: string }[] = [];
    page.on('request', (r) => { if (r.url().endsWith('/api/v1/client-errors') && r.method() === 'POST') reports.push(r.postDataJSON() as { message?: string }); });
    await toDummy(page);
    await page.locator('.hud-interact').click();
    await expect.poll(() => combatUi(page), { timeout: 40_000 }).toBe('choosing');
    const p = (await page.evaluate(() => (window as unknown as Win).__arcantisTest!.battle()))!;
    expect(p.ready).toBe(true);
    expect(p.missing).toEqual(expect.arrayContaining(['arena:training:backdrop', 'arena:training:foreground']));
    expect(p.missing.some((k) => k.startsWith('enemy:training_dummy:')), p.missing.join(', ')).toBe(true);
    for (const f of p.participants) expect(f.visible).toBe(true);
    expect(aborted.some((u) => u.startsWith('/battle/cards/')), 'Kartenbild angefragt und abgebrochen').toBe(true);
    await expect.poll(() => reports.some((r) => /Kampfgrafik ersetzt: .*arena:training:backdrop/.test(r.message ?? '')), { timeout: 5_000 }).toBe(true);
    // Karten zeigen ohne Bild den Ersatz (Schulsymbol), Name und Kosten bleiben; der Kampf bleibt bedienbar.
    await expect(page.locator('.bt-card .sc-art-img')).toHaveCount(0, { timeout: 10_000 });
    await expect(page.locator('.bt-card').first()).toContainText('Glutfunke');
    await page.waitForTimeout(900);
    for (let round = 0; round < 2 && (await combatUi(page)) === 'choosing'; round++) {
      const action = page.waitForResponse((r) => isAction(r.url(), r.request().method()));
      await page.locator('.bt-card:not([data-blocked])').first().click();
      await page.locator('.bt-cast').click();
      expect((await action).status()).toBe(200);
      await expect.poll(() => combatUi(page), { timeout: 25_000 }).toMatch(/^(choosing|result)$/);
    }
    await expect.poll(() => page.locator('[data-battle-feedback] [data-feedback="damage"]').count(), { timeout: 10_000 }).toBeGreaterThan(0);
    if ((await combatUi(page)) === 'choosing') await expectHudMatchesServer(page, api);
    expect(errors()).toEqual([]);
  });
});
