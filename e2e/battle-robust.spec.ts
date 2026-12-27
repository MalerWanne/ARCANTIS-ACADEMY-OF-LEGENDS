import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { APPEARANCE, apiSession, uniqueEmail, uniqueName, PASSWORD, clearRateLimits } from './helpers';

// Mobile Robustheit (M3-C Task 26) gegen den echten Server: App-Wechsel mitten in der Choreografie, Netzabbruch und
// Wiederverbindung, Geschwindigkeitswahl im Einstellungsmenü, Notausgang (E2), Größenwechsel während der Wiedergabe,
// Safe Areas, Asset-Ausfall, WebGL-Kontextverlust, Energiesparmodus. Alle Viewports sind Browser-Emulation
// (Playwright), keine echten Geräte; die Notch ist über CDP simuliert. Netzabbruch = Playwright setOffline,
// App-Wechsel = nachgestelltes visibilitychange (document.hidden überschrieben), Kontextverlust = WEBGL_lose_context.

type Probe = {
  ready: boolean; missing: string[]; overlay: number; playing: boolean; speed: 1 | 2 | 'short' | null; skipped: number;
  participants: { slot: number; team: string; visible: boolean }[];
};
type Hooks = {
  position(): { map: string; x: number; y: number } | null;
  walkTo(x: number, y: number): boolean;
  battle(): Probe | null;
  combatUi(): string;
  invalidRef(): string | null;
  audioState(): string;
  loseContext(lose: boolean): boolean;
  graphics(): { setting: string; profile: string; pixelRatio: number };
};
type Api = Awaited<ReturnType<typeof apiSession>>;
type State = { inCombat: boolean; invalid?: boolean; combatRef?: string; you: { essence: number }; participants: { slot: number; team: string; hp: number; name: string }[] };

const SHOTS = process.env.ROBUST_SHOTS ?? '';
const combatUi = (page: Page) => page.evaluate(() => (window as unknown as { __arcantisTest?: Hooks }).__arcantisTest?.combatUi() ?? 'none');
const probe = (page: Page) => page.evaluate(() => (window as unknown as { __arcantisTest?: Hooks }).__arcantisTest?.battle() ?? null);
const position = (page: Page) => page.evaluate(() => (window as unknown as { __arcantisTest?: Hooks }).__arcantisTest?.position() ?? null);
const corrupt = (email: string) => execFileSync('php', ['e2e/fixtures/corrupt-combat.php', email], { encoding: 'utf8' });
const expireRound = (email: string) => execFileSync('php', ['e2e/fixtures/expire-round.php', email], { encoding: 'utf8' });

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

async function walk(page: Page, x: number, y: number): Promise<void> {
  await page.waitForFunction(() => !!(window as unknown as { __arcantisTest?: Hooks }).__arcantisTest?.position());
  const ok = await page.evaluate(([tx, ty]) => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.walkTo(tx!, ty!), [x, y]);
  expect(ok, `Weg nach ${x}/${y}`).toBe(true);
  await expect.poll(() => position(page), { timeout: 15_000 }).toMatchObject({ x: expect.closeTo(x, 1), y: expect.closeTo(y, 1) });
}

async function newCharacter(api: Api, school = 'inferno'): Promise<string> {
  const email = uniqueEmail('robust');
  expect((await api.post('/api/v1/auth/register', { email, password: PASSWORD, acceptTerms: true })).ok()).toBe(true);
  const created = await (await api.post('/api/v1/characters', { name: uniqueName('Robusta'), school, appearance: APPEARANCE })).json();
  await api.post(`/api/v1/characters/${created.data.character.id}/select`);
  await api.post('/api/v1/world/arrival-complete');
  return email;
}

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

async function challenge(page: Page): Promise<void> {
  await page.locator('.hud-interact').click();
  await expect.poll(() => combatUi(page), { timeout: 30_000, message: 'Arena bereit, Spieler am Zug' }).toBe('choosing');
  await expect(page.locator('.bt-card').first()).toBeVisible();
  await page.waitForTimeout(900); // Zieh-Animation der Hand
}

async function serverState(api: Api): Promise<State> {
  return (await (await api.get('/api/v1/combat/state')).json()).data as State;
}

async function expectHudMatchesServer(page: Page, api: Api): Promise<void> {
  const st = await serverState(api);
  for (const p of st.participants) {
    await expect(page.getByRole('meter', { name: `Lebenspunkte ${p.name}` }), `LP ${p.name}`).toHaveAttribute('aria-valuenow', String(p.hp));
  }
  await expect(page.getByRole('meter', { name: 'Essenz' })).toHaveAttribute('aria-valuenow', String(st.you.essence));
}

/** Erste bezahlbare Karte wählen und wirken; wartet auf die Serverantwort. */
async function castFirst(page: Page): Promise<void> {
  // Nach einer gescheiterten Anfrage bleibt die Wahl stehen: dann nicht erneut antippen (das hebt sie auf).
  if (await page.locator('.bt-card[aria-pressed="true"]').count() === 0) await page.locator('.bt-card:not([data-blocked])').first().click();
  await expect(page.locator('.bt-cast')).toBeEnabled();
  const action = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/action') && r.request().method() === 'POST');
  await page.locator('.bt-cast').click();
  expect((await action).status()).toBe(200);
}

/** Nachgestellter App-Wechsel: document.hidden/visibilityState überschreiben und visibilitychange senden. */
async function setHidden(page: Page, hidden: boolean): Promise<void> {
  await page.evaluate((h) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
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

test.beforeEach(() => clearRateLimits());

test.describe('667×375 (Emulation, Touch)', () => {
  test.use({ viewport: { width: 667, height: 375 }, hasTouch: true, isMobile: true });

  test('App-Wechsel mitten in der Choreografie: Rest übersprungen, Anzeige = GET combat/state, Klang ruht und kehrt zurück', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = watchConsole(page);
    const api = await apiSession(page.request);
    await newCharacter(api);
    await toDummy(page);
    await challenge(page);
    expect(await page.evaluate(() => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.audioState())).toBe('running');

    await castFirst(page);
    await expect.poll(async () => (await probe(page))?.playing ?? false, { timeout: 5_000, message: 'Choreografie läuft' }).toBe(true);
    const skippedBefore = (await probe(page))!.skipped;
    await setHidden(page, true);
    // Im Hintergrund: Choreografie sofort abgebrochen, Überlagerung leer, Audiokontext angehalten (App.tsx).
    const hiddenProbe = (await probe(page))!;
    expect(hiddenProbe.playing).toBe(false);
    expect(hiddenProbe.skipped).toBe(skippedBefore + 1);
    expect(hiddenProbe.overlay).toBe(0);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.audioState())).toBe('suspended');

    // Zurück: Abgleich mit since, danach genau der Serverstand; Klang läuft wieder.
    const sync = page.waitForRequest((r) => /\/api\/v1\/combat\/state\?since=\d+$/.test(r.url()));
    await setHidden(page, false);
    await sync;
    await expect.poll(() => combatUi(page), { timeout: 10_000 }).toBe('choosing');
    await expectHudMatchesServer(page, api);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.audioState())).toBe('running');
    expect((await probe(page))!.overlay).toBe(0);
    expect(errors()).toEqual([]);
  });

  test('Rückkehr nach abgelaufener Frist: POST combat/resume holt nach und öffnet die pausierte Runde, Anzeige = Server', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = watchConsole(page);
    const api = await apiSession(page.request);
    const email = await newCharacter(api);
    await toDummy(page);
    await challenge(page);
    await expect(page.locator('.bt-timer')).toContainText('Runde 1');

    // App eine Stunde im Hintergrund (Kampfuhr per Fixture zurückgestellt): GET allein schreibt nichts …
    await setHidden(page, true);
    expect(expireRound(email)).toBe('ok');
    const stale = (await (await api.get('/api/v1/combat/state')).json()).data as { round: number; deadlinePassed: boolean; paused: boolean };
    expect(stale).toMatchObject({ round: 1, deadlinePassed: true, paused: false });

    // … zurück im Vordergrund meldet sich der Client per resume zurück (mit Idempotency-Key), dann state(since).
    const resume = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/resume') && r.request().method() === 'POST');
    const sync = page.waitForRequest((r) => /\/api\/v1\/combat\/state\?since=\d+$/.test(r.url()));
    await setHidden(page, false);
    const res = await resume;
    expect(res.status()).toBe(200);
    expect(res.request().headers()['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
    const resumed = (await res.json()).data as { events: { type: string }[] };
    // Der Server hat beide verpassten Runden als Zeitüberschreitung nachgeholt, pausiert und sofort wieder geöffnet.
    expect(resumed.events.map((e) => e.type)).toEqual(expect.arrayContaining(['timeout', 'pause', 'resume']));
    await sync;
    const server = (await (await api.get('/api/v1/combat/state')).json()).data as { round: number; deadlinePassed: boolean; paused: boolean; phase: string };
    expect(server).toMatchObject({ round: 3, deadlinePassed: false, paused: false, phase: 'SELECT_ACTION' });
    await expect.poll(() => combatUi(page), { timeout: 15_000 }).toBe('choosing');
    await expect(page.locator('.bt-timer')).toContainText(`Runde ${server.round}`);
    await expect(page.getByRole('button', { name: /Fortsetzen/ })).toHaveCount(0);
    await expectHudMatchesServer(page, api);
    await shot(page, 'resume-after-expiry-667x375');
    // Weiter spielbar.
    await castFirst(page);
    await expect.poll(() => combatUi(page), { timeout: 20_000 }).toMatch(/^(choosing|result)$/);
    await expectHudMatchesServer(page, api);
    expect(errors()).toEqual([]);
  });

  test('Netzabbruch im Kampf: Anzeige mit Countdown, Wiederverbindung gleicht ab; Welt-Banner ruht in der Arena', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = watchConsole(page, [/Failed to load resource: net::ERR_INTERNET_DISCONNECTED/]);
    const api = await apiSession(page.request);
    await newCharacter(api);
    await toDummy(page);
    await challenge(page);

    await page.context().setOffline(true);
    const pill = page.locator('.bt-conn');
    await expect(pill).toHaveAttribute('data-online', 'false', { timeout: 5_000 });
    await expect(pill).toContainText(/Verbindung unterbrochen · neuer Versuch in \d+ s/);
    await expect(page.locator('.conn-banner')).toHaveCount(0);
    // Wirken offline: der Client sendet mit demselben Idempotency-Key erneut und meldet am Ende den Netzfehler.
    await page.locator('.bt-card:not([data-blocked])').first().click();
    await page.locator('.bt-cast').click();
    await shot(page, 'net-lost-667x375');
    // Nach allen Wiederholungen (gleicher Idempotency-Key) zurück in die Wahl; die Verbindungsanzeige erklärt den Fehler,
    // keine zweite Meldung darunter (Review: gestapelte Hinweise).
    await expect.poll(() => combatUi(page), { timeout: 15_000 }).toBe('choosing');
    await expect(pill).toBeVisible();
    await expect(page.locator('.bt-toast')).toHaveCount(0);
    await shot(page, 'net-lost-cast-667x375');

    const sync = page.waitForRequest((r) => r.url().includes('/api/v1/combat/state'), { timeout: 40_000 });
    await page.context().setOffline(false);
    await expect(pill).toHaveAttribute('data-online', 'true', { timeout: 40_000 });
    await expect(pill).toContainText('Wieder verbunden');
    await sync;
    await shot(page, 'net-reconnected-667x375');
    // Die alte Netzmeldung ist nach dem Abgleich überholt.
    await expect(page.locator('.bt-toast')).toHaveCount(0);
    await expect(pill).toHaveCount(0, { timeout: 6_000 });
    await expect.poll(() => combatUi(page), { timeout: 10_000 }).toBe('choosing');
    // Kein erfundener Zug: der Server hat die Aktion nie bekommen (Runde 1) – oder, falls doch, zeigt die Oberfläche
    // seinen Stand.
    await expectHudMatchesServer(page, api);
    await castFirst(page);
    await expect.poll(() => combatUi(page), { timeout: 20_000 }).toMatch(/^(choosing|result)$/);
    await expectHudMatchesServer(page, api);
    expect(errors()).toEqual([]);
  });

  test('Einstellungen im Kampf (Zahnrad): Geschwindigkeit 1×/2×/Kurz wirkt auf die Wiedergabe', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = watchConsole(page);
    const api = await apiSession(page.request);
    await newCharacter(api);
    await toDummy(page);
    await challenge(page);

    await page.getByRole('button', { name: /Einstellungen/ }).click();
    const dlg = page.getByRole('dialog');
    await page.waitForTimeout(600); // Einblenden des Fensters
    await shot(page, 'settings-open-667x375');
    // Rahmenecken bleiben Ecken, auch wenn die Arena-Stile geladen sind (Befund: `.br` des Ergebnisfensters traf `svg.br`).
    for (const w of await dlg.locator('.frame-corner').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width))) expect(w).toBeLessThanOrEqual(40);
    const group = dlg.getByRole('group', { name: 'Kampfgeschwindigkeit' });
    await expect(group).toBeVisible();
    await expect(group.getByRole('radio', { name: '1×' })).toBeChecked();
    await group.getByText('2×').click();
    await expect(group.getByRole('radio', { name: '2×' })).toBeChecked();
    await dlg.getByRole('switch', { name: /Kurze Animationen/ }).scrollIntoViewIfNeeded();
    await shot(page, 'settings-speed-667x375');
    await dlg.getByRole('button', { name: /Schließen|Fertig|Zurück/ }).first().click();
    await expect(dlg).toHaveCount(0);

    const t0 = Date.now();
    await castFirst(page);
    await expect.poll(async () => (await probe(page))?.speed, { timeout: 5_000 }).toBe(2);
    await expect.poll(() => combatUi(page), { timeout: 20_000 }).toBe('choosing');
    const fast = Date.now() - t0;
    test.info().annotations.push({ type: 'Dauer 2×', description: `${fast} ms` });

    // Kurz: über das Menü; der Schalter „Kurze Animationen“ zeigt dieselbe Einstellung.
    await page.getByRole('button', { name: /Einstellungen/ }).click();
    await page.getByRole('group', { name: 'Kampfgeschwindigkeit' }).getByText('Kurz').click();
    await expect(page.getByRole('switch', { name: /Kurze Animationen/ })).toBeChecked();
    await page.getByRole('dialog').getByRole('button', { name: /Schließen|Fertig|Zurück/ }).first().click();
    await castFirst(page);
    await expect.poll(async () => (await probe(page))?.speed, { timeout: 5_000 }).toBe('short');
    await expect.poll(() => combatUi(page), { timeout: 20_000 }).toMatch(/^(choosing|result)$/);
    await expectHudMatchesServer(page, api);
    // Bleibt nach dem Neuladen (localStorage).
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('arcantis.settings.v1') ?? '{}') as Record<string, unknown>);
    expect(saved).toMatchObject({ shortAnimations: true });
    expect(errors()).toEqual([]);
  });

  test('Notausgang (E2): nur nach Serverantwort invalid; „Kampf beenden“ → Server bricht als combat_invalid ab', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = watchConsole(page);
    const api = await apiSession(page.request);
    const email = await newCharacter(api);
    await toDummy(page);
    await challenge(page);
    // Gesunder Kampf: kein Notausgang.
    await expect(page.locator('.bt-exit')).toHaveCount(0);

    expect(corrupt(email)).toBe('ok');
    expect((await serverState(api)).invalid).toBe(true);
    // Neu laden: statt einer leeren Arena erscheint der Notausgang – erst nach der Antwort von GET combat/state.
    const stateRes = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/state'));
    await page.goto('/');
    await page.getByRole('button', { name: /Fortsetzen/ }).click();
    const body = (await (await stateRes).json()).data as State;
    expect(body.invalid).toBe(true);
    const dlg = page.getByRole('alertdialog', { name: 'Kampf kann nicht fortgesetzt werden' });
    await expect(dlg).toBeVisible({ timeout: 15_000 });
    expect(await probe(page)).toBeNull();
    await shot(page, 'emergency-exit-667x375');

    const abandon = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/abandon'));
    await dlg.getByRole('button', { name: 'Kampf beenden' }).click();
    const res = await abandon;
    expect(res.status()).toBe(200);
    expect(res.request().headers()['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
    expect((await res.json()).data).toMatchObject({ inCombat: false, status: 'aborted', reason: 'combat_invalid' });
    await expect(dlg).toHaveCount(0);
    await expect(page.locator('.hud-top')).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'ohne Belohnung und ohne Verlust' })).toBeVisible();
    expect((await serverState(api)).inCombat).toBe(false);
    // Die Welt läuft wieder.
    await walk(page, 9, 6.5);
    expect(errors()).toEqual([]);
  });

  test('Notausgang bei gesundem Kampf: Server antwortet not_abandonable → zurück in den Kampf', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = watchConsole(page, [/status of 409/]);
    const api = await apiSession(page.request);
    await newCharacter(api);
    await toDummy(page);
    await challenge(page);
    const ref = (await serverState(api)).combatRef!;

    // Simuliert NUR die Leseantwort (Playwright-Abfangen) als „invalid“; POST combat/abandon geht an den echten Server,
    // der den Kampf selbst prüft und ihn als fehlerfrei ablehnt.
    await page.route('**/api/v1/combat/state*', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ ok: true, data: { inCombat: true, combatRef: ref, status: 'active', invalid: true } }),
    }));
    await setHidden(page, true);
    await setHidden(page, false);
    const dlg = page.getByRole('alertdialog', { name: 'Kampf kann nicht fortgesetzt werden' });
    await expect(dlg).toBeVisible({ timeout: 10_000 });
    await page.unroute('**/api/v1/combat/state*');
    const abandon = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/abandon'));
    await dlg.getByRole('button', { name: 'Kampf beenden' }).click();
    const res = await abandon;
    expect(res.status()).toBe(409);
    expect((await res.json()).error.code).toBe('not_abandonable');
    await expect(dlg).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: 'läuft fehlerfrei weiter' })).toBeVisible();
    await expect.poll(() => combatUi(page), { timeout: 10_000 }).toBe('choosing');
    expect((await serverState(api)).inCombat).toBe(true);
    await castFirst(page);
    await expect.poll(() => combatUi(page), { timeout: 20_000 }).toMatch(/^(choosing|result)$/);
    await expectHudMatchesServer(page, api);
    expect(errors()).toEqual([]);
  });

  test('Größenwechsel mitten in der Wiedergabe: keine hängenden Zahlen, HUD wieder bedienbar', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = watchConsole(page);
    const api = await apiSession(page.request);
    await newCharacter(api);
    await toDummy(page);
    await challenge(page);
    await castFirst(page);
    await expect.poll(async () => (await probe(page))?.playing ?? false, { timeout: 5_000 }).toBe(true);
    await page.setViewportSize({ width: 844, height: 390 });
    await expect.poll(() => combatUi(page), { timeout: 20_000 }).toBe('choosing');
    await expect.poll(async () => (await probe(page))?.overlay, { timeout: 4_000, message: 'Überlagerung leer' }).toBe(0);
    await page.setViewportSize({ width: 667, height: 375 });
    await page.waitForTimeout(600);
    expect((await probe(page))!.overlay).toBe(0);
    await expectHudMatchesServer(page, api);
    await expect(page.locator('.bt-card').first()).toBeVisible();
    expect(errors()).toEqual([]);
  });
});

test.describe('667×375 mit simulierter Notch (CDP-Safe-Area, Emulation)', () => {
  test.use({ viewport: { width: 667, height: 375 }, hasTouch: true, isMobile: true });

  test('Hand, Ziele, „Wirken“, Timer und LP-Leisten liegen vollständig außerhalb der Safe-Area-Ränder', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = watchConsole(page);
    const api = await apiSession(page.request);
    await newCharacter(api);
    const INSET = { top: 0, left: 47, right: 47, bottom: 21 };
    let how = 'CDP Emulation.setSafeAreaInsetsOverride';
    try {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setSafeAreaInsetsOverride' as never, { insets: INSET } as never);
    } catch {
      // Ersatz, falls der Browser den Befehl nicht kennt: dieselben Werte direkt als --safe-* setzen.
      how = 'CSS-Variablen --safe-* (Ersatz)';
      await page.addInitScript((i) => {
        document.addEventListener('DOMContentLoaded', () => {
          const s = document.documentElement.style;
          s.setProperty('--safe-t', `${i.top}px`); s.setProperty('--safe-l', `${i.left}px`);
          s.setProperty('--safe-r', `${i.right}px`); s.setProperty('--safe-b', `${i.bottom}px`);
        });
      }, INSET);
    }
    test.info().annotations.push({ type: 'Safe Area', description: how });
    await toDummy(page);
    await challenge(page);
    // Die Einlage greift wirklich (Kampfleiste oben rückt um den linken Rand ein).
    const top = await page.locator('.bt-top').boundingBox();
    expect(top!.x).toBeGreaterThanOrEqual(INSET.left);

    const W = 667, H = 375;
    const inside = async (sel: string, label: string) => {
      const boxes = await page.locator(sel).evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetParent !== null).map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }));
      expect(boxes.length, `${label} vorhanden`).toBeGreaterThan(0);
      for (const b of boxes) {
        expect(b.x, `${label} links frei`).toBeGreaterThanOrEqual(INSET.left - 0.5);
        expect(b.x + b.w, `${label} rechts frei`).toBeLessThanOrEqual(W - INSET.right + 0.5);
        expect(b.y, `${label} oben frei`).toBeGreaterThanOrEqual(INSET.top - 0.5);
        expect(b.y + b.h, `${label} unten frei`).toBeLessThanOrEqual(H - INSET.bottom + 0.5);
      }
    };
    await inside('.bt-card', 'Karte');
    await inside('.bt-cast', '„Wirken“');
    await inside('.bt-timer', 'Rundentimer');
    await inside('.bt [role="meter"]', 'LP-/Essenzleiste');
    await page.locator('.bt-card:not([data-blocked])').first().click();
    await inside('.bt-target', 'Ziel');
    await expect(page.locator('.bt-cast')).toBeEnabled();
    await shot(page, 'safe-area-notch-667x375');
    await expectHudMatchesServer(page, api);
    expect(errors()).toEqual([]);
  });
});

test.describe('Ausfälle der Grafik (1280×800)', () => {
  test('Asset fehlt (404), hängt (Zeitüberschreitung) oder ist kaputt → prozeduraler Ersatz, gemeldet, kein schwarzes Bild', async ({ page }) => {
    test.setTimeout(150_000);
    const errors = watchConsole(page, [/status of 404/]);
    const api = await apiSession(page.request);
    await newCharacter(api);
    // Simulierte Ausfälle (Playwright-Abfangen) für drei Arena-Dateien.
    await page.route('**/battle/training/backdrop.webp', (r) => r.fulfill({ status: 404, body: 'nicht da' }));
    await page.route('**/battle/training/foreground.webp', () => { /* nie beantwortet → Zeitüberschreitung (8 s) */ });
    await page.route('**/battle/fx/ember.webp', (r) => r.fulfill({ status: 200, contentType: 'image/webp', body: 'kein bild' }));
    const reports: { asset?: string; message?: string }[] = [];
    page.on('request', (r) => { if (r.url().endsWith('/api/v1/client-errors') && r.method() === 'POST') reports.push(r.postDataJSON() as { asset?: string }); });
    await toDummy(page);
    await page.locator('.hud-interact').click();
    await expect.poll(() => combatUi(page), { timeout: 40_000 }).toBe('choosing');
    const p = (await probe(page))!;
    expect(p.ready).toBe(true);
    expect(p.missing).toEqual(expect.arrayContaining(['arena:training:backdrop', 'arena:training:foreground', 'fx:ember']));
    for (const f of p.participants) expect(f.visible).toBe(true);
    await expect.poll(() => reports.some((r) => /Kampfgrafik ersetzt: .*arena:training:backdrop/.test(r.message ?? '')), { timeout: 5_000 }).toBe(true);
    const msg = reports.find((r) => /Kampfgrafik ersetzt/.test(r.message ?? ''))!.message!;
    expect(msg).toContain('arena:training:foreground');
    expect(msg).toContain('fx:ember');
    // Kampf bleibt bedienbar.
    await expect(page.locator('.bt-card').first()).toBeVisible();
    await page.waitForTimeout(900);
    await shot(page, 'asset-fallback-1280x800');
    await castFirst(page);
    await expect.poll(() => combatUi(page), { timeout: 20_000 }).toMatch(/^(choosing|result)$/);
    await expectHudMatchesServer(page, api);
    expect(errors()).toEqual([]);
  });

  test('WebGL-Kontextverlust: ehrlicher Hinweis, Wiederherstellung oder funktionierendes „Neu laden“ zurück in den Kampf', async ({ page }) => {
    test.setTimeout(150_000);
    const errors = watchConsole(page, [/WebGL/i, /CONTEXT_LOST/]);
    const api = await apiSession(page.request);
    await newCharacter(api);
    await toDummy(page);
    await challenge(page);

    const lost = await page.evaluate(() => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.loseContext(true));
    test.skip(!lost, 'Kein WebGL-Renderer im Testbrowser (Canvas-Renderer verliert keinen Kontext).');
    const dlg = page.locator('.world-context-lost');
    await expect(dlg).toBeVisible();
    await expect(dlg).toContainText('Grafik wird wiederhergestellt');
    await expect(dlg.getByRole('button', { name: 'Neu laden' })).toBeVisible();
    await shot(page, 'webgl-context-lost-1280x800');
    // Wiederherstellung: Hinweis verschwindet, Kampf läuft weiter.
    await page.evaluate(() => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.loseContext(false));
    await expect(dlg).toHaveCount(0, { timeout: 10_000 });
    expect((await probe(page))!.ready).toBe(true);

    // Kein Wiederherstellen: nach 6 s ehrlich „konnte nicht wiederhergestellt werden“; „Neu laden“ führt zurück.
    await page.evaluate(() => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.loseContext(true));
    await expect(dlg).toContainText('konnte nicht wiederhergestellt werden', { timeout: 10_000 });
    await shot(page, 'webgl-context-failed-1280x800');
    await dlg.getByRole('button', { name: 'Neu laden' }).click();
    await page.getByRole('button', { name: /Fortsetzen/ }).click();
    await expect.poll(async () => (await probe(page))?.ready ?? false, { timeout: 25_000, message: 'zurück in der Arena' }).toBe(true);
    await expect.poll(() => combatUi(page), { timeout: 10_000 }).toBe('choosing');
    await expectHudMatchesServer(page, api);
    expect(errors()).toEqual([]);
  });

  test('Energiesparmodus: Arena im Profil Niedrig, alle Kampfinformationen bleiben', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = watchConsole(page);
    const api = await apiSession(page.request);
    await newCharacter(api);
    await page.addInitScript(() => localStorage.setItem('arcantis.settings.v1', JSON.stringify({ graphicsProfile: 'ultra', powerSaver: true })));
    await toDummy(page);
    await challenge(page);
    const g = await page.evaluate(() => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.graphics());
    expect(g.profile).toBe('low');
    const p = (await probe(page))!;
    expect(p.participants.every((f) => f.visible)).toBe(true);
    await expect(page.locator('.bt-timer')).toBeVisible();
    await expect(page.locator('.bt-card')).toHaveCount(5);
    await expectHudMatchesServer(page, api);
    await castFirst(page);
    // Zahlen der Treffer stehen weiter im DOM-Spiegel (role=log), auch im Profil Niedrig.
    await expect.poll(() => page.locator('[data-feedback]').count(), { timeout: 10_000 }).toBeGreaterThan(0);
    await expect.poll(() => combatUi(page), { timeout: 20_000 }).toMatch(/^(choosing|result)$/);
    await expectHudMatchesServer(page, api);
    expect(errors()).toEqual([]);
  });
});
