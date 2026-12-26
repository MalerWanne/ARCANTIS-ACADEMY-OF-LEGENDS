import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { APPEARANCE, apiSession, uniqueEmail, uniqueName, PASSWORD, clearRateLimits } from './helpers';

// Treffer-Rückmeldung (M3-C Task 13) gegen den echten Server: jede Zahl auf dem Bildschirm stammt aus einem
// Serverereignis. Geprüft über den unsichtbaren DOM-Spiegel (role="log", `data-feedback`, `data-seq`), nicht über
// Leinwandpixel. Simulierte Viewports (Browser-Emulation), keine echten Geräte. Krit und Verfehlen hängen am
// Serverzufall: sie werden geprüft, wenn sie vorkommen (welche vorkamen, steht in den Testanmerkungen); deterministisch
// decken sie die Unit-Tests ab (feedback.test.ts, eventPlayer.test.ts).

type Hooks = {
  position(): { map: string; x: number; y: number } | null;
  walkTo(x: number, y: number): boolean;
  combatUi(): string;
};
type Ev = { seq: number; round: number; type: string; payload: Record<string, unknown> };
type Api = Awaited<ReturnType<typeof apiSession>>;
type State = { inCombat: boolean; you: { essence: number; slot: number }; participants: { slot: number; team: string; hp: number; name: string }[] };

const combatUi = (page: Page) => page.evaluate(() => (window as unknown as { __arcantisTest?: Hooks }).__arcantisTest?.combatUi() ?? 'none');
const position = (page: Page) => page.evaluate(() => (window as unknown as { __arcantisTest?: Hooks }).__arcantisTest?.position() ?? null);
const SHOTS = process.env.FEEDBACK_SHOTS ?? '';

async function walk(page: Page, x: number, y: number): Promise<void> {
  await page.waitForFunction(() => !!(window as unknown as { __arcantisTest?: Hooks }).__arcantisTest?.position());
  const ok = await page.evaluate(([tx, ty]) => (window as unknown as { __arcantisTest: Hooks }).__arcantisTest.walkTo(tx!, ty!), [x, y]);
  expect(ok, `Weg nach ${x}/${y}`).toBe(true);
  await expect.poll(() => position(page), { timeout: 15_000 }).toMatchObject({ x: expect.closeTo(x, 1), y: expect.closeTo(y, 1) });
}

async function newCharacter(api: Api, school: string): Promise<string> {
  const email = uniqueEmail('feedback');
  expect((await api.post('/api/v1/auth/register', { email, password: PASSWORD, acceptTerms: true })).ok()).toBe(true);
  const created = await (await api.post('/api/v1/characters', { name: uniqueName('Funkia'), school, appearance: APPEARANCE })).json();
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

/** Alle Ereignisse aus den Antworten des Servers (Start, Aktionen), nach seq. */
function collectEvents(page: Page): Map<number, Ev> {
  const events = new Map<number, Ev>();
  page.on('response', async (r) => {
    if (!/\/api\/v1\/combat\/(start|action|exchange|state)/.test(r.url()) || !r.ok()) return;
    try {
      const body = (await r.json()) as { data?: { events?: Ev[] } };
      for (const e of body.data?.events ?? []) events.set(e.seq, e);
    } catch { /* keine JSON-Antwort */ }
  });
  return events;
}

async function serverState(api: Api): Promise<State> {
  return (await (await api.get('/api/v1/combat/state')).json()).data as State;
}

const num = (v: unknown): number | null => (typeof v === 'number' ? v : null);

/** Erwartete Rückmeldung je Serverereignis: [data-feedback, Text, Slot]; null = keine Zahl/kein Symbol (Banner). */
function expected(e: Ev): [string, string, number | null] | null {
  const p = e.payload;
  switch (e.type) {
    case 'damage': return ['damage', `−${num(p.amount)}`, num(p.target)];
    case 'heal': return ['heal', `+${num(p.amount)}`, num(p.target)];
    case 'crit': return ['crit', 'Kritisch!', num(p.target)];
    case 'hit': return ['hit', 'Treffer', num(p.target)];
    case 'miss': return p.reason === 'roll' ? ['miss', 'Verfehlt', num(p.target) ?? num(p.actor)] : null;
    case 'absorb': return ['absorb', `Absorbiert ${num(p.amount)}`, num(p.target)];
    case 'shield_break': return ['shield_break', 'Schild gebrochen', num(p.target)];
    case 'status_resist': return [p.reason === 'immune' ? 'immune' : 'resist', p.reason === 'immune' ? 'Immun' : 'Wirkung verworfen', num(p.target)];
    case 'essence_gain': {
      const a = num(p.amount)!;
      return [a < 0 ? 'essence_loss' : 'essence_gain', `${a < 0 ? '−' : '+'}${Math.abs(a)} Essenz`, num(p.slot)];
    }
    case 'cast': return num(p.essence) ? ['essence_spend', `−${num(p.essence)} Essenz`, num(p.actor)] : null;
    case 'status_add': return ['status_add', '', num(p.target)];
    case 'status_tick':
      if (num(p.amount) === null) return null;
      return p.key === 'regeneration' ? ['heal', `+${num(p.amount)}`, num(p.target)] : ['damage', `−${num(p.amount)}`, num(p.target)];
    case 'status_expire': return ['status_expire', '', num(p.target)];
    default: return null;
  }
}

/** Jede erwartete Rückmeldung steht im DOM-Spiegel, mit dem Text aus dem Ereignis; liefert die geprüften Arten. */
async function expectFeedbackMatchesEvents(page: Page, events: Map<number, Ev>, checked: Set<number>, seen: Set<string>): Promise<void> {
  for (const e of [...events.values()].sort((a, b) => a.seq - b.seq)) {
    if (checked.has(e.seq)) continue;
    const exp = expected(e);
    checked.add(e.seq);
    if (!exp) continue;
    const [kind, text, slot] = exp;
    const el = page.locator(`[data-battle-feedback] [data-feedback="${kind}"][data-seq="${e.seq}"]`);
    await expect(el, `${e.type} seq ${e.seq}`).toHaveCount(1);
    if (text !== '') await expect(el, `${e.type} seq ${e.seq}`).toHaveText(text);
    else await expect(el).toHaveText(/^[+−] \S/); // Status: Vorzeichen + deutscher Name
    if (slot !== null) await expect(el).toHaveAttribute('data-slot', String(slot));
    if (e.type === 'damage' && e.payload.crit === true) await expect(el).toHaveAttribute('data-crit', 'true');
    if (e.type === 'status_add') await expect(el).toHaveAttribute('data-icon', /\w+/);
    seen.add(kind);
  }
}

const VIEWPORTS = [{ width: 667, height: 375, touch: true }, { width: 1920, height: 1080, touch: false }];

test.beforeEach(() => clearRateLimits());

for (const vp of VIEWPORTS) {
  test.describe(`${vp.width}×${vp.height}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch, isMobile: vp.touch });

    test('Schaden, Essenz und Status erscheinen genau wie in den Serverereignissen; LP-Leiste = Server', async ({ page }) => {
      test.setTimeout(300_000);
      const errors = watchConsole(page);
      const api = await apiSession(page.request);
      const email = await newCharacter(api, 'inferno');
      // Festes Deck: nur Glutfunke (1 Essenz, Schaden + Verbrennung) – jede Runde wirkbar.
      execFileSync('php', ['e2e/fixtures/set-spells.php', email, 'inferno.glutfunke'], { stdio: 'ignore' });
      const events = collectEvents(page);
      await toDummy(page);
      await page.locator('.hud-interact').click();
      await expect.poll(() => combatUi(page), { timeout: 20_000 }).toBe('choosing');

      const log = page.locator('[data-battle-feedback]');
      await expect(log).toHaveAttribute('role', 'log');
      await expect(log).toHaveAttribute('aria-live', 'polite');
      const checked = new Set<number>();
      const seen = new Set<string>();
      await expectFeedbackMatchesEvents(page, events, checked, seen);
      if (SHOTS) mkdirSync(SHOTS, { recursive: true });

      let shotHit = false, shotStatus = false, shotRare = false;
      for (let round = 0; round < 12 && (await combatUi(page)) === 'choosing'; round++) {
        const card = page.locator('.bt-card:not([data-blocked])').first();
        const damageBefore = await log.locator('[data-feedback="damage"]').count();
        const statusBefore = await log.locator('[data-feedback="status_add"]').count();
        const missBefore = await log.locator('[data-feedback="miss"]').count();
        const critBefore = await log.locator('[data-feedback="crit"]').count();
        if (await card.count() === 0) await page.getByRole('button', { name: /Aussetzen/ }).click();
        else { await card.click(); await page.locator('.bt-cast').click(); }
        // Bildschirmfotos im Moment der Rückmeldung: sobald sie im Spiegel steht, steht sie auch auf der Leinwand.
        const appeared = (kind: string, before: number, timeout: number) => page.waitForFunction(
          ([k, n]) => document.querySelectorAll(`[data-battle-feedback] [data-feedback="${k}"]`).length > Number(n),
          [kind, String(before)], { polling: 'raf', timeout },
        ).then(() => true, () => false);
        // Verfehlen/Krit hängen am Serverzufall: Foto nur, wenn es in diesem Zug vorkommt (parallel zum Abspielen).
        const rare = SHOTS && !shotRare ? Promise.race([
          appeared('miss', missBefore, 12_000).then((ok) => (ok ? 'miss' : null)),
          appeared('crit', critBefore, 12_000).then((ok) => (ok ? 'crit' : null)),
        ]).then(async (kind) => {
          if (!kind) return;
          await page.screenshot({ path: `${SHOTS}/${kind}-${vp.width}x${vp.height}.png` });
          shotRare = true;
        }) : Promise.resolve();
        if (SHOTS && !shotHit && await appeared('damage', damageBefore, 15_000)) {
          await page.screenshot({ path: `${SHOTS}/hit-${vp.width}x${vp.height}.png` });
          shotHit = true;
        }
        if (SHOTS && !shotStatus && await appeared('status_add', statusBefore, 4_000)) {
          await page.screenshot({ path: `${SHOTS}/status-${vp.width}x${vp.height}.png` });
          shotStatus = true;
        }
        await rare;
        await expect.poll(() => combatUi(page), { timeout: 25_000 }).toMatch(/^(choosing|result)$/);
        await expectFeedbackMatchesEvents(page, events, checked, seen);
        if ((await combatUi(page)) === 'choosing') {
          // LP-Leisten nach dem Abspielen = Server, und die letzte Schadenszahl je Ziel passt zur LP aus dem Ereignis.
          const st = await serverState(api);
          for (const p of st.participants) {
            await expect(page.getByRole('meter', { name: `Lebenspunkte ${p.name}` })).toHaveAttribute('aria-valuenow', String(p.hp));
            const last = [...events.values()].filter((e) => (e.type === 'damage' || e.type === 'heal' || (e.type === 'status_tick' && num(e.payload.hp) !== null)) && e.payload.target === p.slot).sort((a, b) => b.seq - a.seq)[0];
            if (last) expect(num(last.payload.hp), `LP im letzten Ereignis von ${p.name}`).toBe(p.hp);
          }
        }
      }
      // Ein Kampf aus mehreren Runden zeigt mindestens Schaden, Essenzgewinn, Essenzverbrauch und einen Status.
      for (const kind of ['damage', 'essence_gain', 'essence_spend', 'status_add']) expect(seen, `Art ${kind} kam vor`).toContain(kind);
      test.info().annotations.push({ type: 'Rückmeldungen geprüft', description: [...seen].sort().join(', ') });
      // Gegnerzauber erscheint mit Namen aus dem Server, nie als Rohschlüssel.
      const banners = await log.locator('[data-feedback="banner"]').allTextContents();
      expect(banners.some((b) => /enemy\.|ENEMY\./.test(b)), banners.join(' | ')).toBe(false);
      test.info().annotations.push({ type: 'Banner', description: [...new Set(banners)].join(' | ') });
      expect(errors()).toEqual([]);
    });
  });
}
