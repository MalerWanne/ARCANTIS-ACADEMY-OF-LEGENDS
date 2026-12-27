import { test, expect, type Browser, type CDPSession, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { APPEARANCE, apiSession, uniqueEmail, uniqueName, PASSWORD, clearRateLimits } from './helpers';

// Grund- und Zweitzauber und Elementarreaktionen (M3-C Task 23) – je Reaktion ein echter Kampf gegen die Gate-Instanz
// (Projekt `gate`, Testinhalt backend/tests/Support/fixtures/content-gate/, Feuergeist am Spawn gate_fire_spirit;
// Ruling 4: nur Testinhalt). Eine Figur der Stufe 3 mit genau zwei Karten (Auslöser- und Partner-Grundzauber) spielt
// dieselbe feste Strategie wie backend/tests/Unit/Combat/ReactionStagingFixtureTest.php (dort sind die Seeds gepinnt):
// trägt der Feuergeist den Auslöser, Partnerzauber, sonst Auslöserzauber, sonst der andere, sonst Aussetzen.
// Aufgenommen werden ein Bildstreifen ab Beginn der Reaktion (alle ~150 ms) und ein Schlüsselbild des Auslöserzaubers.
// Alle Viewports sind Browser-Emulation, keine echten Geräte.
// Ausgabe: ARCANTIS_REACT_OUT (Standard test-results/battle-reactions, nicht im Repository).
// ARCANTIS_REACT_EVIDENCE=1 schaltet Schlüsselbilder der Reaktion auf 667×375, 844×390, 1180×820, 1920×1080, Profil Niedrig
// und reduzierte Bewegung ein.

const OUT = process.env.ARCANTIS_REACT_OUT ?? 'test-results/battle-reactions';
const EVIDENCE = process.env.ARCANTIS_REACT_EVIDENCE === '1';

interface Fight {
  key: string; name: string; school: string; applier: [string, string]; reactor: [string, string]; trigger: string; n: number;
  /** Schlüsselbild der Reaktion (ms nach ihrem Beginn): der sichtbarste Moment ihrer Inszenierung. */
  keyFrameMs: number;
}
/** Wie ReactionStagingFixtureTest::FIGHTS (Seed sha256("react:<reaktion>:<n>")). */
const FIGHTS: Fight[] = [
  { key: 'wildfire', name: 'Wildfeuer', school: 'nature', applier: ['inferno.glutfunke', 'Glutfunke'], reactor: ['nature.lebensfunke', 'Lebensfunke'], trigger: 'burn', n: 1, keyFrameMs: 650 },
  { key: 'crystal_discharge', name: 'Kristallentladung', school: 'frost', applier: ['frost.eissplitter', 'Eissplitter'], reactor: ['tempest.blitzschlag', 'Blitzschlag'], trigger: 'chilled', n: 4, keyFrameMs: 450 },
  { key: 'arcane_eclipse', name: 'Arkane Finsternis', school: 'umbra', applier: ['umbra.schattenklinge', 'Schattenklinge'], reactor: ['celestial.lichtstrahl', 'Lichtstrahl'], trigger: 'umbral_veil', n: 1, keyFrameMs: 850 },
  { key: 'spacetime_rift', name: 'Raumzeitbruch', school: 'chronos', applier: ['chronos.zeitimpuls', 'Zeitimpuls'], reactor: ['astral.sternenfunke', 'Sternenfunke'], trigger: 'time_runes', n: 1, keyFrameMs: 450 },
];
const LEVEL = '3';
const seedOf = (f: Fight) => createHash('sha256').update(`react:${f.key}:${f.n}`).digest('hex');

type Hooks = {
  position(): { map: string; x: number; y: number } | null;
  walkTo(x: number, y: number): boolean;
  battle(): { ready: boolean; casts: { seq: number; spell: string; t: number }[]; reactions: { seq: number; key: string; t: number }[] } | null;
  combatUi(): string;
  statuses(slot: number): string[];
};
type Win = { __arcantisTest?: Hooks };
const combatUi = (page: Page) => page.evaluate(() => (window as unknown as Win).__arcantisTest?.combatUi() ?? 'none');
const position = (page: Page) => page.evaluate(() => (window as unknown as Win).__arcantisTest?.position() ?? null);

interface Vp { width: number; height: number; touch: boolean; dpr: number }
interface Options { tag: string; f: Fight; vp: Vp; profile: 'high' | 'low' | 'ultra'; strip?: boolean; keyFrame?: boolean; applierFrame?: boolean; reducedMotion?: boolean; /** Nach der Reaktion mit derselben Strategie weiterkämpfen bis zum Sieg (Spec §14.3, Task 27). */ toVictory?: boolean }

async function walk(page: Page, x: number, y: number): Promise<void> {
  await page.waitForFunction(() => !!(window as unknown as Win).__arcantisTest?.position());
  const ok = await page.evaluate(([tx, ty]) => (window as unknown as Win).__arcantisTest!.walkTo(tx!, ty!), [x, y]);
  expect(ok, `Weg nach ${x}/${y}`).toBe(true);
  await expect.poll(() => position(page), { timeout: 15_000 }).toMatchObject({ x: expect.closeTo(x, 1), y: expect.closeTo(y, 1) });
}

/** Wartet im Browser, bis das Ereignis (Reaktion `kind: reactions` bzw. Zauber `casts`) seit `offset` ms läuft. */
function atEvent(page: Page, list: 'casts' | 'reactions', key: string, offset: number): Promise<number> {
  return page.evaluate(([which, k, off]) => new Promise<number>((resolve, reject) => {
    const until = performance.now() + 30000;
    const tick = () => {
      const b = (window as unknown as Win).__arcantisTest?.battle();
      const c = which === 'casts' ? b?.casts.findLast((x) => x.spell === k) : b?.reactions.find((x) => x.key === k);
      if (c && performance.now() >= c.t + (off as number)) { resolve(performance.now() - c.t); return; }
      if (performance.now() > until) { reject(new Error(`${String(which)} ${String(k)} nicht abgespielt`)); return; }
      requestAnimationFrame(tick);
    };
    tick();
  }), [list, key, offset] as const);
}

async function fight(browser: Browser, o: Options): Promise<{ frames: string[]; keyFrame: string | null; applierFrame: string | null; rounds: number }> {
  const dir = join(OUT, o.tag);
  mkdirSync(dir, { recursive: true });
  const settings = { graphicsProfile: o.profile, ...(o.reducedMotion ? { reducedMotion: true } : {}) };
  const ctx = await browser.newContext({
    baseURL: 'http://127.0.0.1:5174', viewport: { width: o.vp.width, height: o.vp.height }, deviceScaleFactor: o.vp.dpr, hasTouch: o.vp.touch, isMobile: o.vp.touch,
    storageState: { cookies: [], origins: [{ origin: 'http://127.0.0.1:5174', localStorage: [{ name: 'arcantis.settings.v1', value: JSON.stringify(settings) }] }] },
  });
  await ctx.route('**/api/v1/combat/start', (route) => route.continue({ headers: { ...route.request().headers(), 'x-arcantis-test-seed': seedOf(o.f) } }));
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 401 .*\/api\/v1\/auth\/me/.test(`${m.text()} ${m.location().url}`)) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

  // Figur der Schule, Stufe 3, Deck aus den zwei Grundzaubern (e2e/fixtures, nur e2e-Testkonten, nur Shell).
  const api = await apiSession(page.request, 'http://127.0.0.1:5174');
  const email = uniqueEmail(`react-${o.f.school}`);
  expect((await api.post('/api/v1/auth/register', { email, password: PASSWORD, acceptTerms: true })).ok()).toBe(true);
  const created = await (await api.post('/api/v1/characters', { name: uniqueName('Rea'), school: o.f.school, appearance: APPEARANCE })).json();
  await api.post(`/api/v1/characters/${created.data.character.id}/select`);
  await api.post('/api/v1/world/arrival-complete');
  execFileSync('php', ['e2e/fixtures/set-level.php', email, LEVEL], { stdio: 'ignore' });
  execFileSync('php', ['e2e/fixtures/set-spells.php', email, o.f.applier[0], o.f.reactor[0]], { stdio: 'ignore' });

  await page.goto('/');
  await page.getByRole('button', { name: /Fortsetzen/ }).click();
  await page.locator('.envelope').click({ force: true });
  await page.getByRole('button', { name: 'Zur Akademie reisen' }).click();
  await expect(page.locator('.hud-top')).toBeVisible();
  await walk(page, 6, 2.5);
  await page.evaluate(() => (window as unknown as Win).__arcantisTest!.walkTo(6, 1.2));
  await expect.poll(async () => (await position(page))?.map, { timeout: 15_000 }).toBe('arcantis.arena');
  await walk(page, 7.5, 6.5);
  const interact = page.locator('.hud-interact');
  await expect(interact).toHaveAttribute('data-kind', 'challenge');
  await interact.click();
  await expect.poll(() => combatUi(page), { timeout: 20_000, message: 'Arena bereit' }).toBe('choosing');

  let cdp: CDPSession | null = null;
  const grab = async (file: string) => {
    cdp ??= await ctx.newCDPSession(page);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 88, optimizeForSpeed: true, clip: { x: 0, y: 0, width: o.vp.width, height: o.vp.height, scale: o.vp.dpr } });
    writeFileSync(file, Buffer.from(data, 'base64'));
  };
  // Erste CDP-Aufnahme vor dem Kampfgeschehen (löst in der Emulation einmal einen Neuaufbau aus, siehe Signatur-Spec).
  await grab(join(dir, 'warmup.jpg'));
  await page.waitForTimeout(400);

  const frames: string[] = [];
  let keyFrame: string | null = null;
  let applierFrame: string | null = null;
  let reacted = false;
  let rounds = 0;
  for (; rounds < 10 && !reacted; rounds++) {
    await expect.poll(() => combatUi(page), { timeout: 30_000 }).toMatch(/^(choosing|result)$/);
    if (await combatUi(page) === 'result') break;
    const primed = (await page.evaluate(() => (window as unknown as Win).__arcantisTest!.statuses(1))).includes(o.f.trigger);
    let chosen: [string, string] | null = null;
    for (const spell of primed ? [o.f.reactor, o.f.applier] : [o.f.applier, o.f.reactor]) {
      const card = page.locator('.bt-card', { hasText: spell[1] }).first();
      if ((await card.count()) > 0 && (await card.getAttribute('data-blocked')) === null) { chosen = spell; break; }
    }
    const action = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/action') && r.request().method() === 'POST');
    if (chosen === null) {
      await page.getByRole('button', { name: /Aussetzen/ }).click();
      expect((await action).status()).toBe(200);
      continue;
    }
    await page.locator('.bt-card', { hasText: chosen[1] }).first().click();
    await expect(page.locator('.bt-hint')).toHaveText(`Bereit: ${chosen[1]}`);
    await page.locator('.bt-cast').click();
    const res = await action;
    expect(res.status()).toBe(200);
    const body = await res.json() as { data?: { events?: { type: string; payload: Record<string, unknown> }[] } };
    reacted = (body.data?.events ?? []).some((e) => e.type === 'reaction' && e.payload.key === o.f.key);
    if (!reacted && o.applierFrame && chosen[0] === o.f.applier[0] && applierFrame === null) {
      // Schlüsselbild des Auslöserzaubers im Treffermoment (Grundzauber-Choreografie).
      const t = await atEvent(page, 'casts', chosen[0], 700);
      applierFrame = join(dir, `applier-${o.f.applier[0]}-${o.vp.width}x${o.vp.height}-${Math.round(t)}ms.jpg`);
      await grab(applierFrame);
    }
    if (!reacted) continue;
    if (o.strip) {
      // Bildstreifen ab Beginn der Reaktion: alle ~150 ms ein Bild bis 2,1 s (Inszenierung voll ≤ 2 s).
      const step = 150;
      for (let i = 0; i < Math.ceil(2100 / step); i++) {
        const t = await atEvent(page, 'reactions', o.f.key, i * step);
        if (t > 2200) break;
        const file = join(dir, `f${String(i).padStart(2, '0')}-${Math.round(t)}ms.jpg`);
        await grab(file);
        frames.push(file);
      }
    } else if (o.keyFrame) {
      const t = await atEvent(page, 'reactions', o.f.key, o.f.keyFrameMs);
      keyFrame = join(dir, `key-${o.f.key}-${o.vp.width}x${o.vp.height}-${Math.round(t)}ms.jpg`);
      await grab(keyFrame);
    } else {
      await atEvent(page, 'reactions', o.f.key, 0);
    }
    await expect.poll(() => combatUi(page), { timeout: 30_000 }).toMatch(/^(choosing|result)$/);
  }
  expect(reacted, `${o.f.name} ausgelöst (Seed ${o.f.n})`).toBe(true);
  const played = await page.evaluate((key) => (window as unknown as Win).__arcantisTest!.battle()?.reactions.some((r) => r.key === key) ?? false, o.f.key);
  expect(played, `${o.f.name} wurde abgespielt`).toBe(true);
  if (o.toVictory) {
    // Spec §14.3: ein vollständiger Kampf vom Start bis zum Sieg. Dieselbe Strategie wie oben und wie im
    // Seed-Test (ReactionStagingFixtureTest::testSeedsReachVictory) – der Seed macht den Ausgang reproduzierbar.
    let result: string | undefined;
    for (let more = 0; more < 15 && (await combatUi(page)) !== 'result'; more++) {
      const primed = (await page.evaluate(() => (window as unknown as Win).__arcantisTest!.statuses(1))).includes(o.f.trigger);
      let chosen: [string, string] | null = null;
      for (const spell of primed ? [o.f.reactor, o.f.applier] : [o.f.applier, o.f.reactor]) {
        const card = page.locator('.bt-card', { hasText: spell[1] }).first();
        if ((await card.count()) > 0 && (await card.getAttribute('data-blocked')) === null) { chosen = spell; break; }
      }
      const action = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/action') && r.request().method() === 'POST');
      if (chosen === null) await page.getByRole('button', { name: /Aussetzen/ }).click();
      else {
        await page.locator('.bt-card', { hasText: chosen[1] }).first().click();
        await page.locator('.bt-cast').click();
      }
      const res = await action;
      expect(res.status()).toBe(200);
      result = ((await res.json()) as { data?: { result?: string } }).data?.result ?? result;
      await expect.poll(() => combatUi(page), { timeout: 30_000 }).toMatch(/^(choosing|result)$/);
    }
    expect(await combatUi(page), `${o.f.name}: Kampf beendet`).toBe('result');
    // Endete schon der Reaktionszug den Kampf, zeigt nur der Ergebnisbildschirm den Ausgang.
    if (result !== undefined) expect(result, `${o.f.name}: Sieg (Seed ${o.f.n})`).toBe('victory');
    await expect(page.locator('.br-title')).toHaveText('Sieg');
  }
  expect(errors).toEqual([]);
  if (frames.length > 0) await contactSheet(frames, join(dir, `strip-${o.tag}.jpg`), o.vp);
  await ctx.close();
  return { frames, keyFrame, applierFrame, rounds };
}

/** Kontaktbogen: Bilder verkleinert in Zeilen zu je vier, Zeitstempel aus dem Dateinamen. */
async function contactSheet(files: string[], out: string, vp: Vp): Promise<void> {
  const w = 420, h = Math.round((420 * vp.height) / vp.width), cols = 4;
  const rows = Math.ceil(files.length / cols);
  const tiles = await Promise.all(files.map(async (f, i) => {
    const m = /-(\d+)ms\.jpg$/.exec(f);
    const label = m ? `${m[1]} ms` : '';
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect x="0" y="0" width="90" height="22" fill="rgba(0,0,0,0.7)"/><text x="6" y="16" font-size="15" fill="#fff">${label}</text></svg>`);
    return { input: await sharp(f).resize(w, h).composite([{ input: svg }]).png().toBuffer(), left: (i % cols) * w, top: Math.floor(i / cols) * h };
  }));
  await sharp({ create: { width: cols * w, height: rows * h, channels: 3, background: '#000' } }).composite(tiles).jpeg({ quality: 85 }).toFile(out);
}

/**
 * Grundzauber-Galerie: je Grund-/Zweitzauber eine Figur seiner Schule (Stufe 5, Deck nur aus diesem Zauber), aussetzen
 * bis bezahlbar, dann wirken – Seeds wie ReactionStagingFixtureTest::GALLERY (sha256("base:<zauber>:1")).
 * `impactMs` = Treffermoment der vollen Choreografie (wait_for_event) + 120 ms für das Schlüsselbild.
 */
interface Base { key: string; name: string; impactMs: number; inReactionRun: boolean }
const GALLERY: Base[] = [
  { key: 'inferno.flammensturm', name: 'Flammensturm', impactMs: 880, inReactionRun: false },
  { key: 'frost.eissplitter', name: 'Eissplitter', impactMs: 820, inReactionRun: true },
  { key: 'tempest.blitzschlag', name: 'Blitzschlag', impactMs: 480, inReactionRun: true },
  { key: 'tempest.donnerkette', name: 'Donnerkette', impactMs: 700, inReactionRun: false },
  { key: 'nature.lebensfunke', name: 'Lebensfunke', impactMs: 780, inReactionRun: true },
  { key: 'nature.heilende_wurzeln', name: 'Heilende Wurzeln', impactMs: 820, inReactionRun: false },
  { key: 'umbra.schattenklinge', name: 'Schattenklinge', impactMs: 420, inReactionRun: true },
  { key: 'umbra.seelenraub', name: 'Seelenraub', impactMs: 1000, inReactionRun: false },
  { key: 'celestial.lichtstrahl', name: 'Lichtstrahl', impactMs: 500, inReactionRun: true },
  { key: 'celestial.himmlischer_segen', name: 'Himmlischer Segen', impactMs: 720, inReactionRun: false },
  { key: 'astral.sternenfunke', name: 'Sternenfunke', impactMs: 770, inReactionRun: true },
  { key: 'astral.kosmische_verzerrung', name: 'Kosmische Verzerrung', impactMs: 720, inReactionRun: false },
  { key: 'chronos.zeitimpuls', name: 'Zeitimpuls', impactMs: 620, inReactionRun: true },
  { key: 'chronos.zeitgefaengnis', name: 'Zeitgefängnis', impactMs: 680, inReactionRun: false },
];

async function gallery(browser: Browser, b: Base, vp: Vp, out: string, strip: boolean): Promise<string[]> {
  const school = b.key.split('.')[0]!;
  const dir = join(OUT, out);
  mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({
    baseURL: 'http://127.0.0.1:5174', viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.dpr, hasTouch: vp.touch, isMobile: vp.touch,
    storageState: { cookies: [], origins: [{ origin: 'http://127.0.0.1:5174', localStorage: [{ name: 'arcantis.settings.v1', value: JSON.stringify({ graphicsProfile: 'high' }) }] }] },
  });
  const seed = createHash('sha256').update(`base:${b.key}:1`).digest('hex');
  await ctx.route('**/api/v1/combat/start', (route) => route.continue({ headers: { ...route.request().headers(), 'x-arcantis-test-seed': seed } }));
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 401 .*\/api\/v1\/auth\/me/.test(`${m.text()} ${m.location().url}`)) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  const api = await apiSession(page.request, 'http://127.0.0.1:5174');
  const email = uniqueEmail(`base-${school}`);
  expect((await api.post('/api/v1/auth/register', { email, password: PASSWORD, acceptTerms: true })).ok()).toBe(true);
  const created = await (await api.post('/api/v1/characters', { name: uniqueName('Gal'), school, appearance: APPEARANCE })).json();
  await api.post(`/api/v1/characters/${created.data.character.id}/select`);
  await api.post('/api/v1/world/arrival-complete');
  execFileSync('php', ['e2e/fixtures/set-level.php', email, '5'], { stdio: 'ignore' });
  execFileSync('php', ['e2e/fixtures/set-spells.php', email, b.key], { stdio: 'ignore' });
  await page.goto('/');
  await page.getByRole('button', { name: /Fortsetzen/ }).click();
  await page.locator('.envelope').click({ force: true });
  await page.getByRole('button', { name: 'Zur Akademie reisen' }).click();
  await expect(page.locator('.hud-top')).toBeVisible();
  await walk(page, 6, 2.5);
  await page.evaluate(() => (window as unknown as Win).__arcantisTest!.walkTo(6, 1.2));
  await expect.poll(async () => (await position(page))?.map, { timeout: 15_000 }).toBe('arcantis.arena');
  await walk(page, 7.5, 6.5);
  await page.locator('.hud-interact').click();
  await expect.poll(() => combatUi(page), { timeout: 20_000, message: 'Arena bereit' }).toBe('choosing');
  const cdp = await ctx.newCDPSession(page);
  const grab = async (file: string) => {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 88, optimizeForSpeed: true, clip: { x: 0, y: 0, width: vp.width, height: vp.height, scale: vp.dpr } });
    writeFileSync(file, Buffer.from(data, 'base64'));
  };
  await grab(join(dir, 'warmup.jpg'));
  await page.waitForTimeout(400);
  const files: string[] = [];
  for (let round = 0; round < 14 && files.length === 0; round++) {
    await expect.poll(() => combatUi(page), { timeout: 30_000 }).toMatch(/^(choosing|result)$/);
    if (await combatUi(page) === 'result') break;
    const card = page.locator('.bt-card', { hasText: b.name }).first();
    const ready = (await card.count()) > 0 && (await card.getAttribute('data-blocked')) === null;
    const action = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/action') && r.request().method() === 'POST');
    if (!ready) { await page.getByRole('button', { name: /Aussetzen/ }).click(); expect((await action).status()).toBe(200); continue; }
    await card.click();
    await expect(page.locator('.bt-hint')).toHaveText(`Bereit: ${b.name}`);
    await page.locator('.bt-cast').click();
    expect((await action).status()).toBe(200);
    const offsets = strip ? Array.from({ length: 14 }, (_v, i) => i * 150) : [b.impactMs];
    for (const off of offsets) {
      const t = await atEvent(page, 'casts', b.key, off);
      if (t > 2200) break;
      const file = join(dir, strip ? `f${String(files.length).padStart(2, '0')}-${Math.round(t)}ms.jpg` : `key-${b.key}-${vp.width}x${vp.height}-${Math.round(t)}ms.jpg`);
      await grab(file);
      files.push(file);
    }
    await expect.poll(() => combatUi(page), { timeout: 30_000 }).toMatch(/^(choosing|result)$/);
  }
  expect(files.length, `${b.name} gewirkt und aufgenommen`).toBeGreaterThan(0);
  expect(errors).toEqual([]);
  if (strip) await contactSheet(files, join(dir, `strip-${out}.jpg`), vp);
  await ctx.close();
  return files;
}

test.beforeEach(() => clearRateLimits());

const PHONE: Vp = { width: 844, height: 390, touch: true, dpr: 1 };

test.describe('Elementarreaktionen (Task 23)', () => {
  for (const f of FIGHTS) {
    test(`${f.name}: im echten Kampf ausgelöst und inszeniert, Kampf bis zum Sieg, 844×390 Hoch (Bildstreifen, simuliert)`, async ({ browser }) => {
      test.setTimeout(240_000);
      const r = await fight(browser, { tag: `${f.key}-strip-844x390-high`, f, vp: PHONE, profile: 'high', strip: true, applierFrame: true, toVictory: true });
      expect(r.frames.length).toBeGreaterThanOrEqual(8);
    });
  }
});

test.describe('Grund- und Zweitzauber (Task 23)', () => {
  // Zauber, die kein Reaktionslauf ohnehin zeigt: je ein echter Kampf, Schlüsselbild im Treffermoment (simuliert).
  for (const b of GALLERY.filter((x) => !x.inReactionRun)) {
    test(`${b.name}: gewirkt und abgespielt, 844×390 Hoch (Schlüsselbild, simuliert)`, async ({ browser }) => {
      test.setTimeout(180_000);
      const files = await gallery(browser, b, PHONE, `base-${b.key}`, false);
      expect(files).toHaveLength(1);
    });
  }
});

test.describe('Elementarreaktionen – Aufnahmen (ARCANTIS_REACT_EVIDENCE=1)', () => {
  test.skip(!EVIDENCE, 'nur mit ARCANTIS_REACT_EVIDENCE=1 (Bildmatrix, Profil Niedrig, reduzierte Bewegung)');
  const VPS: Vp[] = [{ width: 667, height: 375, touch: true, dpr: 1 }, PHONE, { width: 1180, height: 820, touch: true, dpr: 1 }, { width: 1920, height: 1080, touch: false, dpr: 1 }];
  for (const f of FIGHTS) {
    for (const vp of VPS) {
      test(`${f.name}: Schlüsselbild ${vp.width}×${vp.height} Hoch`, async ({ browser }) => {
        test.setTimeout(240_000);
        const r = await fight(browser, { tag: `${f.key}-key`, f, vp, profile: 'high', keyFrame: true, applierFrame: true });
        expect(r.keyFrame).not.toBeNull();
      });
    }
    test(`${f.name}: Profil Niedrig 844×390 (Bildstreifen)`, async ({ browser }) => {
      test.setTimeout(240_000);
      const r = await fight(browser, { tag: `${f.key}-strip-844x390-low`, f, vp: PHONE, profile: 'low', strip: true });
      expect(r.frames.length).toBeGreaterThanOrEqual(8);
    });
    test(`${f.name}: Schlüsselbild 844×390 Hoch, reduzierte Bewegung`, async ({ browser }) => {
      test.setTimeout(240_000);
      const r = await fight(browser, { tag: `${f.key}-key-reduced`, f, vp: PHONE, profile: 'high', keyFrame: true, reducedMotion: true });
      expect(r.keyFrame).not.toBeNull();
    });
  }
  // Bildstreifen jedes Grund- und Zweitzaubers (alle ~150 ms über die volle Choreografie, 844×390 Hoch).
  for (const b of GALLERY) {
    test(`${b.name}: Bildstreifen 844×390 Hoch`, async ({ browser }) => {
      test.setTimeout(180_000);
      const files = await gallery(browser, b, PHONE, `base-strip-${b.key}`, true);
      expect(files.length).toBeGreaterThanOrEqual(8);
    });
  }
});
