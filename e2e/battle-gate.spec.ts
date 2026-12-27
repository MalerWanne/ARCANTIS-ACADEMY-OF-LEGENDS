import { test, expect, type Browser, type BrowserContext, type CDPSession, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APPEARANCE, apiSession, uniqueEmail, uniqueName, PASSWORD, clearRateLimits } from './helpers';

// Spielbarer Gate-Ausschnitt (M3-C Task 16): Herausfordern → Sieg mit Glutfunke, Kristallschild und Ruf des Feuerwyrms →
// Rückkehr in die Welt, gegen die Gate-Instanz (Projekt `gate`: API 8081 mit Testinhalt
// backend/tests/Support/fixtures/content-gate/, dort steht der Feuergeist am Spawn gate_fire_spirit der Trainingsarena;
// in content/ ist er bis M3-D nicht erreichbar, Entscheidung E3). Der Kampf läuft mit festem Test-Seed (Kopf
// X-Arcantis-Test-Seed, gilt nur dort, app.env testing) und ist damit reproduzierbar: Inferno-Magier Stufe 3, Deck aus
// den drei Gate-Karten, Plan PLAN unten (Engine-Simulation des Seeds: Sieg in Runde 8 durch den Feueratem).
//
// Alle Viewports sind Browser-Emulation, keine echten Geräte. Aufnahmen (Video, Bilder, Messwerte) landen in
// ARCANTIS_GATE_OUT (Standard test-results/battle-gate, nicht im Repository).
// ARCANTIS_GATE_EVIDENCE=1 schaltet zusätzlich die Bildmatrix je Phase (667×375, 844×390, 1180×820, 1920×1080 bei
// deviceScaleFactor 2, Profil Hoch und Niedrig) und die Leistungsmessung (4× CPU-Drosselung) ein – lange Läufe.

/** sha256("gate:14") – mit CombatEngine für diesen Plan geprüft (Spielerfigur überlebt, der Wyrm entscheidet). */
const SEED = '2690414cdfd7b7e57eae6af1a7066b2a5955102e86577e6ec5df20953675e7c8';
const GLUT = 'Glutfunke', SHIELD = 'Kristallschild', WYRM = 'Ruf des Feuerwyrms';
const SPELL_KEY: Record<string, string> = { [GLUT]: 'inferno.glutfunke', [SHIELD]: 'frost.kristallschild', [WYRM]: 'inferno.ruf_des_feuerwyrms' };
/** Aktion je Runde: Glutfunke, fünfmal Aussetzen (Essenz sparen), Kristallschild, Ruf des Feuerwyrms. */
const PLAN: (string | 'pass')[] = [GLUT, 'pass', 'pass', 'pass', 'pass', 'pass', SHIELD, WYRM];
const OUT = process.env.ARCANTIS_GATE_OUT ?? 'test-results/battle-gate';
const EVIDENCE = process.env.ARCANTIS_GATE_EVIDENCE === '1';

/** Phasen und Zeitpunkt der Aufnahme (ms nach Beginn des jeweiligen Zaubers, aus den Choreografien in client/src/battle/vfx). */
const PHASE_AT = { glutfunke: 800, schildkuppel: 950, portal: 1250, atem: 3200 } as const;

type Hooks = {
  position(): { map: string; x: number; y: number } | null;
  walkTo(x: number, y: number): boolean;
  battle(): { ready: boolean; summons: number; shields: number[]; casts: { seq: number; spell: string; t: number }[] } | null;
  combatUi(): string;
  graphics(): { setting: string; profile: string; pixelRatio: number };
};
type Win = { __arcantisTest?: Hooks; __gateFrames?: number[] };
const combatUi = (page: Page) => page.evaluate(() => (window as unknown as Win).__arcantisTest?.combatUi() ?? 'none');
const position = (page: Page) => page.evaluate(() => (window as unknown as Win).__arcantisTest?.position() ?? null);

interface Vp { width: number; height: number; touch: boolean; dpr: number }
interface FightOptions {
  tag: string;
  vp: Vp;
  profile: 'high' | 'low';
  video?: boolean;
  shots?: boolean;
  /** CPU-Drosselung (CDP Emulation.setCPUThrottlingRate) ab der ersten Kampfrunde. */
  throttle?: number;
}
interface FightReport {
  tag: string; shots: { phase: string; file: string; offsetMs: number | null; doneMs: number | null }[]; video: string | null;
  wyrm: { frames: number; meanFps: number; medianFps: number; low1Fps: number; worstFrameMs: number; heapUsedMB: number | null } | null;
  assetBytes: { battle: number; audio: number; files: number };
  rounds: number; result: string; hpLeft: number; profile: string; leadMs?: number;
}

async function walk(page: Page, x: number, y: number): Promise<void> {
  await page.waitForFunction(() => !!(window as unknown as Win).__arcantisTest?.position());
  const ok = await page.evaluate(([tx, ty]) => (window as unknown as Win).__arcantisTest!.walkTo(tx!, ty!), [x, y]);
  expect(ok, `Weg nach ${x}/${y}`).toBe(true);
  await expect.poll(() => position(page), { timeout: 15_000, message: `Figur erreicht ${x}/${y}` })
    .toMatchObject({ x: expect.closeTo(x, 1), y: expect.closeTo(y, 1) });
}

type Api = Awaited<ReturnType<typeof apiSession>>;
type State = { inCombat: boolean; result?: string; you?: { essence: number; hp: number }; participants: { slot: number; team: string; hp: number; name: string }[] };
const serverState = async (api: Api): Promise<State> => (await (await api.get('/api/v1/combat/state')).json()).data as State;

/** Inferno-Magier Stufe 3 mit genau den drei Gate-Karten (e2e/fixtures, nur e2e-Testkonten, nur Shell). */
async function gateCharacter(api: Api): Promise<void> {
  const email = uniqueEmail('gate');
  expect((await api.post('/api/v1/auth/register', { email, password: PASSWORD, acceptTerms: true })).ok()).toBe(true);
  const created = await (await api.post('/api/v1/characters', { name: uniqueName('Glutia'), school: 'inferno', appearance: APPEARANCE })).json();
  await api.post(`/api/v1/characters/${created.data.character.id}/select`);
  await api.post('/api/v1/world/arrival-complete');
  execFileSync('php', ['e2e/fixtures/set-level.php', email, '3'], { stdio: 'ignore' });
  execFileSync('php', ['e2e/fixtures/set-spells.php', email, ...Object.values(SPELL_KEY)], { stdio: 'ignore' });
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

async function newGateContext(browser: Browser, o: FightOptions): Promise<BrowserContext> {
  const dir = join(OUT, o.tag);
  mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({
    baseURL: 'http://127.0.0.1:5174',
    viewport: { width: o.vp.width, height: o.vp.height },
    deviceScaleFactor: o.vp.dpr,
    hasTouch: o.vp.touch,
    isMobile: o.vp.touch,
    storageState: { cookies: [], origins: [{ origin: 'http://127.0.0.1:5174', localStorage: [{ name: 'arcantis.settings.v1', value: JSON.stringify({ graphicsProfile: o.profile }) }] }] },
    ...(o.video ? { recordVideo: { dir, size: { width: o.vp.width, height: o.vp.height } } } : {}),
  });
  // Bildzeitstempel für die Leistungsmessung (requestAnimationFrame, ein Ring von höchstens 20 000 Werten).
  await ctx.addInitScript(() => {
    const w = window as unknown as Win;
    w.__gateFrames = [];
    const tick = (t: number) => { const f = w.__gateFrames!; f.push(t); if (f.length > 20000) f.splice(0, 5000); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  // Fester Kampf-Seed nur für den Kampfbeginn; die Gate-API wertet ihn aus, weil sie im Testmodus läuft.
  await ctx.route('**/api/v1/combat/start', (route) => route.continue({ headers: { ...route.request().headers(), 'x-arcantis-test-seed': SEED } }));
  return ctx;
}

/** Wartet im Browser, bis der Zauber `spell` seit `offset` ms abgespielt wird (Zeitbezug: BattleScene.probe().casts). */
function atSpell(page: Page, spell: string, offset: number, sinceSeq: number): Promise<number> {
  return page.evaluate(([key, off, since]) => new Promise<number>((resolve, reject) => {
    const until = performance.now() + 30000;
    const tick = () => {
      const c = (window as unknown as Win).__arcantisTest?.battle()?.casts.find((x) => x.spell === key && x.seq > (since as number));
      if (c && performance.now() >= c.t + (off as number)) { resolve(performance.now() - c.t); return; }
      if (performance.now() > until) { reject(new Error(`Zauber ${key} nicht abgespielt`)); return; }
      requestAnimationFrame(tick);
    };
    tick();
  }), [spell, offset, sinceSeq] as const);
}

async function lastCastSeq(page: Page): Promise<number> {
  return page.evaluate(() => Math.max(0, ...((window as unknown as Win).__arcantisTest?.battle()?.casts ?? []).map((c) => c.seq)));
}

async function fight(browser: Browser, o: FightOptions): Promise<FightReport> {
  const dir = join(OUT, o.tag);
  const ctx = await newGateContext(browser, o);
  const page = await ctx.newPage();
  const errors = watchConsole(page);
  const report: FightReport = { tag: o.tag, shots: [], video: null, wyrm: null, assetBytes: { battle: 0, audio: 0, files: 0 }, rounds: 0, result: '', hpLeft: 0, profile: o.profile };
  page.on('response', async (r) => {
    const path = new URL(r.url()).pathname;
    const kind = path.startsWith('/battle/') ? 'battle' : path.startsWith('/audio/') ? 'audio' : null;
    if (!kind || !r.ok()) return;
    const body = await r.body().catch(() => null);
    if (!body) return;
    report.assetBytes[kind] += body.length;
    report.assetBytes.files++;
  });
  // JPEG (Qualität 92) statt PNG: bei 1920×1080 @2x braucht ein PNG ≈ 2 s – der Zeitpunkt wäre längst vorbei.
  // offsetMs = Beginn der Aufnahme, doneMs = Ende (beide ms nach Beginn des Zaubers), damit die Bilder ehrlich datiert sind.
  // Headless-Chromium rendert 1920×1080 @2x per Software langsam (Aufnahme ≈ 0,9 s); wann darin das Bild entsteht,
  // ist nicht genau bekannt (beobachtet: im ersten Drittel bis zur Mitte). Zeitgebundene Phasen starten die Aufnahme
  // deshalb um die halbe Dauer der Handaufnahme früher (`lead`); offsetMs/doneMs im Bericht nennen das echte Fenster.
  let lead = 0;
  let shotCdp: CDPSession | null = null;
  const shot = async (phase: string, offsetMs: number | null = null) => {
    if (!o.shots) return 0;
    const file = join(dir, `${phase}.jpg`);
    const t0 = Date.now();
    // Direkt über CDP (optimizeForSpeed): schneller als page.screenshot, das vorher u. a. auf Schriften wartet.
    shotCdp ??= await ctx.newCDPSession(page);
    const clip = { x: 0, y: 0, width: o.vp.width, height: o.vp.height, scale: o.vp.dpr };
    const { data } = await shotCdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92, optimizeForSpeed: true, clip });
    writeFileSync(file, Buffer.from(data, 'base64'));
    const took = Date.now() - t0;
    const off = offsetMs === null ? null : Math.round(offsetMs);
    report.shots.push({ phase, file, offsetMs: off, doneMs: off === null ? null : off + took });
    return took;
  };
  const at = (ms: number) => Math.max(0, ms - lead);

  const api = await apiSession(page.request, 'http://127.0.0.1:5174');
  await gateCharacter(api);

  // Titel → Welt → Trainingsarena, neben den Feuergeist (Spawn gate_fire_spirit, Kachel 6,5/6,5).
  await page.goto('/');
  await page.getByRole('button', { name: /Fortsetzen/ }).click();
  await page.locator('.envelope').click({ force: true });
  await page.getByRole('button', { name: 'Zur Akademie reisen' }).click();
  await expect(page.locator('.hud-top')).toBeVisible();
  expect((await page.evaluate(() => (window as unknown as Win).__arcantisTest!.graphics())).profile).toBe(o.profile);
  await walk(page, 6, 2.5);
  await page.evaluate(() => (window as unknown as Win).__arcantisTest!.walkTo(6, 1.2));
  await expect.poll(async () => (await position(page))?.map, { timeout: 15_000 }).toBe('arcantis.arena');
  await walk(page, 7.5, 6.5);
  const interact = page.locator('.hud-interact');
  await expect(interact).toHaveAttribute('data-kind', 'challenge');
  await expect(interact).toContainText('Feuergeist');
  const startPos = (await position(page))!;
  await page.waitForTimeout(600);
  await shot('0-welt');

  // Herausfordern: Übergang (2,2 s voll), dann die Hand.
  await interact.click();
  await page.waitForTimeout(900); // Übergang voll: Runen/Welle/Zoom in der Welt, ab 0,85 s Abdunkeln, ab 1,15 s die Arena
  await shot('1-uebergang');
  await expect.poll(() => combatUi(page), { timeout: 20_000, message: 'Arena bereit, Spieler am Zug' }).toBe('choosing');
  const st0 = await serverState(api);
  const foe = st0.participants.find((p) => p.team === 'enemy')!;
  expect(foe.name).toBe('Entlaufener Feuergeist');
  await expect(page.locator('.bt-card')).toHaveCount(5);
  await page.waitForTimeout(900);
  lead = Math.round((await shot('2-hand')) / 2);
  report.leadMs = lead;
  if (o.vp.touch) {
    // Tippflächen des Kampf-HUDs (Flucht, Aussetzen, Tauschen, Wirken) ≥ 44×44 CSS-px; Karten prüft battle-cards.spec.
    const sizes = await page.locator('.bt button:not(.bt-card):visible').evaluateAll((els) => els.map((e) => {
      const r = e.getBoundingClientRect(); return { name: e.textContent?.trim() ?? '', w: r.width, h: r.height };
    }));
    expect(sizes.length).toBeGreaterThanOrEqual(4);
    for (const b of sizes) expect(Math.min(b.w, b.h), `Tippfläche „${b.name}“`).toBeGreaterThanOrEqual(44);
  }
  const cdp = o.throttle ? await ctx.newCDPSession(page) : null;
  if (cdp) await cdp.send('Emulation.setCPUThrottlingRate', { rate: o.throttle! });

  let wyrmWindow: { from: number; to: number } | null = null;
  let lastView: State | null = null;
  for (const [i, step] of PLAN.entries()) {
    expect(await combatUi(page), `Runde ${i + 1}: am Zug`).toBe('choosing');
    const since = await lastCastSeq(page);
    const action = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/action') && r.request().method() === 'POST');
    let pending: Promise<number> | null = null, pending2: Promise<number> | null = null;
    if (step === 'pass') {
      await page.getByRole('button', { name: /Aussetzen/ }).click();
    } else {
      const card = page.locator('.bt-card', { hasText: step }).first();
      await expect(card, `Runde ${i + 1}: ${step} auf der Hand`).toBeVisible();
      await expect(card).not.toHaveAttribute('data-blocked', /.+/);
      await card.click();
      await expect(page.locator('.bt-hint')).toHaveText(`Bereit: ${step}`);
      if (step === GLUT) { await page.waitForTimeout(350); await shot('3-zielwahl'); }
      const key = SPELL_KEY[step]!;
      if (step === GLUT) pending = atSpell(page, key, at(PHASE_AT.glutfunke), since);
      if (step === SHIELD) pending = atSpell(page, key, at(PHASE_AT.schildkuppel), since);
      if (step === WYRM) { pending = atSpell(page, key, at(PHASE_AT.portal), since); pending2 = atSpell(page, key, at(PHASE_AT.atem), since); }
      await page.locator('.bt-cast').click();
    }
    const res = await action;
    expect(res.status(), `Runde ${i + 1}: Antwort`).toBe(200);
    lastView = (await res.json()).data as State;
    expect(res.request().postDataJSON()).toMatchObject(step === 'pass' ? { action: 'pass' } : { action: 'cast' });
    if (pending) {
      const name = step === GLUT ? '4-glutfunke-einschlag' : step === SHIELD ? '5-schildkuppel' : '6-wyrm-portal';
      await shot(name, await pending);
    }
    if (pending2) await shot('7-flammenatem', await pending2);
    if (step === WYRM) {
      const casts = (await page.evaluate(() => (window as unknown as Win).__arcantisTest!.battle()!.casts));
      const c = casts.find((x) => x.spell === SPELL_KEY[WYRM] && x.seq > since)!;
      wyrmWindow = { from: c.t, to: c.t + 5600 };
    }
    report.rounds = i + 1;
    await expect.poll(() => combatUi(page), { timeout: 30_000, message: `Runde ${i + 1}: Ereignisse abgespielt` })
      .toMatch(i === PLAN.length - 1 ? /^result$/ : /^choosing$/);
  }

  // Leistung während des Wyrms (Bildabstände aus requestAnimationFrame) und JS-Heap.
  if (wyrmWindow) {
    const w = wyrmWindow;
    const frames = await page.evaluate(([a, b]) => ((window as unknown as Win).__gateFrames ?? []).filter((t) => t >= a! && t <= b!), [w.from, w.to]);
    const gaps = frames.slice(1).map((t, k) => t - frames[k]!).sort((a, b) => a - b);
    const pick = (q: number) => gaps[Math.min(gaps.length - 1, Math.floor(q * gaps.length))] ?? 0;
    const heap = await page.evaluate(() => (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? null);
    report.wyrm = {
      frames: frames.length,
      meanFps: frames.length > 1 ? Math.round(((frames.length - 1) * 10000) / (frames[frames.length - 1]! - frames[0]!)) / 10 : 0,
      medianFps: gaps.length ? Math.round(10000 / pick(0.5)) / 10 : 0,
      low1Fps: gaps.length ? Math.round(10000 / pick(0.99)) / 10 : 0,
      worstFrameMs: Math.round((gaps[gaps.length - 1] ?? 0) * 10) / 10,
      heapUsedMB: heap === null ? null : Math.round(heap / 1e5) / 10,
    };
  }
  if (cdp) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });

  // Sieg laut Server, HUD = Server, Endpanel mit Belohnung, zurück in die Welt.
  // Ergebnis und LP aus der Serverantwort der letzten Aktion (combat/state meldet nach dem Ende keinen Kampf mehr).
  report.result = lastView?.result ?? 'unknown';
  report.hpLeft = lastView?.you?.hp ?? -1;
  // HUD-Leisten zeigen den Serverstand der letzten Antwort (der Client rechnet keine Werte).
  for (const p of lastView?.participants ?? []) {
    await expect(page.getByRole('meter', { name: `Lebenspunkte ${p.name}` }), `LP ${p.name}`).toHaveAttribute('aria-valuenow', String(p.hp));
  }
  await expect(page.getByRole('dialog')).toContainText('Sieg');
  await expect(page.getByRole('dialog')).toContainText(/\+\d+ EP/);
  await expect(page.getByRole('dialog')).toContainText(/\+\d+ Gold/, { timeout: 8_000 });
  await page.waitForTimeout(500);
  await shot('8-sieg');
  await page.getByRole('button', { name: 'Zurück in die Welt' }).click();
  await expect(page.locator('.hud-top')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.bt')).toHaveCount(0);
  expect(await combatUi(page)).toBe('idle');
  const back = await position(page);
  expect(back?.map).toBe(startPos.map);
  expect((await serverState(api)).inCombat).toBe(false);
  await page.waitForTimeout(800);
  await shot('9-welt-zurueck');
  expect(errors()).toEqual([]);

  const video = page.video();
  await ctx.close();
  if (video) {
    report.video = join(dir, `${o.tag}.webm`);
    await video.saveAs(report.video);
    await video.delete();
  }
  writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 2));
  return report;
}

test.beforeEach(() => clearRateLimits());

test.describe('Gate-Ausschnitt', () => {
  test('1280×720 Hoch: Herausfordern → Glutfunke, Kristallschild, Ruf des Feuerwyrms → Sieg → Welt (Video)', async ({ browser }) => {
    test.setTimeout(240_000);
    const r = await fight(browser, { tag: 'video-1280x720-high', vp: { width: 1280, height: 720, touch: false, dpr: 1 }, profile: 'high', video: true });
    expect(r.result).toBe('victory');
    expect(r.rounds).toBe(PLAN.length);
    expect(r.video).not.toBeNull();
  });

  test('844×390 (simuliert) Hoch: derselbe Kampf (Video)', async ({ browser }) => {
    test.setTimeout(240_000);
    const r = await fight(browser, { tag: 'video-844x390-high', vp: { width: 844, height: 390, touch: true, dpr: 1 }, profile: 'high', video: true });
    expect(r.result).toBe('victory');
  });
});

test.describe('Gate-Aufnahmen (ARCANTIS_GATE_EVIDENCE=1)', () => {
  test.skip(!EVIDENCE, 'nur mit ARCANTIS_GATE_EVIDENCE=1 (Bildmatrix und Leistungsmessung)');
  const VPS: Vp[] = [{ width: 667, height: 375, touch: true, dpr: 2 }, { width: 844, height: 390, touch: true, dpr: 2 }, { width: 1180, height: 820, touch: true, dpr: 2 }, { width: 1920, height: 1080, touch: false, dpr: 2 }];
  for (const profile of ['high', 'low'] as const) {
    for (const vp of VPS) {
      test(`Phasenbilder ${vp.width}×${vp.height} @2x, Profil ${profile}`, async ({ browser }) => {
        test.setTimeout(300_000);
        const r = await fight(browser, { tag: `shots-${vp.width}x${vp.height}-${profile}`, vp, profile, shots: true });
        expect(r.result).toBe('victory');
        expect(r.shots.map((s) => s.phase)).toEqual(['0-welt', '1-uebergang', '2-hand', '3-zielwahl', '4-glutfunke-einschlag', '5-schildkuppel', '6-wyrm-portal', '7-flammenatem', '8-sieg', '9-welt-zurueck']);
      });
    }
  }

  test('Leistung 844×390, 4× CPU-Drosselung (Emulation): Bilder/s während des Wyrms, Heap, Assetgröße', async ({ browser }) => {
    test.setTimeout(360_000);
    const r = await fight(browser, { tag: 'perf-844x390-cpu4', vp: { width: 844, height: 390, touch: true, dpr: 1 }, profile: 'high', throttle: 4 });
    expect(r.result).toBe('victory');
    expect(r.wyrm?.frames ?? 0).toBeGreaterThan(10);
  });
});
