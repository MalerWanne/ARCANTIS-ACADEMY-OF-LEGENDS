import { test, expect, type Browser, type CDPSession, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { APPEARANCE, apiSession, uniqueEmail, uniqueName, PASSWORD } from './helpers';

// Bosskampf „The Forgotten Guardian“ (M3-C Task 24) – ein echter Serverkampf gegen die Gate-Instanz (Projekt `gate`,
// Testinhalt backend/tests/Support/fixtures/content-gate/, Bossspawn gate_forgotten_guardian; Ruling 4: nur Testinhalt,
// in der Welt ist der Boss erst ab M3-D erreichbar). Eine Chronos-Figur der Stufe 5 (Zeitimpuls, Zeitgefängnis,
// Zerbrochene Ewigkeit; Meilenstein tutorial.combat per Fixture) spielt dieselbe feste Strategie wie
// backend/tests/Unit/Combat/BossStagingFixtureTest.php (dort ist der Seed gepinnt): kündigt die letzte Antwort das Urteil
// an und hat es schon einmal zugeschlagen, zuerst Zeitgefängnis; sonst Zerbrochene Ewigkeit, Zeitimpuls, Zeitgefängnis,
// die erste wirkbare Karte; Zeitimpuls auf den ersten stehenden Kristall, sonst den Boss. Der Kampf durchläuft alle drei
// Phasen, ein Urteil wird durch Betäubung abgebrochen, er endet mit dem Sieg (16 Runden).
// Alle Viewports sind Browser-Emulation, keine echten Geräte.
// Ausgabe: ARCANTIS_BOSS_OUT (Standard test-results/battle-boss, nicht im Repository).
// ARCANTIS_BOSS_EVIDENCE=1: Schlüsselbilder (Erwachen, jede Phase, Urteil, Abbruch, Zerfall) und je Phasenwechsel ein
// Bildstreifen auf 667×375, 844×390, 1180×820 und 1920×1080, dazu ein Lauf mit Profil Niedrig und reduzierter Bewegung
// bis Phase 2. Ohne die Variable: ein Lauf auf 1180×820 mit allen Prüfungen.

const OUT = process.env.ARCANTIS_BOSS_OUT ?? 'test-results/battle-boss';
const EVIDENCE = process.env.ARCANTIS_BOSS_EVIDENCE === '1';
/** Wie BossStagingFixtureTest (Seed sha256("boss:chronos:28")). */
const SEED = createHash('sha256').update('boss:chronos:28').digest('hex');
const LEVEL = '5';
const SPELLS = ['chronos.zeitimpuls', 'chronos.zeitgefaengnis', 'chronos.zerbrochene_ewigkeit'];
const NAMES: Record<string, string> = { 'chronos.zeitimpuls': 'Zeitimpuls', 'chronos.zeitgefaengnis': 'Zeitgefängnis', 'chronos.zerbrochene_ewigkeit': 'Zerbrochene Ewigkeit' };
const PRIORITY = ['chronos.zerbrochene_ewigkeit', 'chronos.zeitimpuls', 'chronos.zeitgefaengnis'];
const STUN = 'chronos.zeitgefaengnis';
const CRYSTAL_SPELL = 'chronos.zeitimpuls';
const JUDGEMENT = 'enemy.forgotten_guardian.urteil_der_ewigkeit';

interface BossProbe {
  slot: number; phase: number; phaseName: string | null; shieldSchool: string | null; judgmentIn: number | null; crystals: number[]; defeated: boolean;
  fx: { shield: string | null; beams: number[]; aura: number; judgement: string | null; intro: boolean; log: { kind: string; t: number }[] };
}
interface Probe { ready: boolean; participants: { slot: number; team: string; x: number; y: number; visible: boolean }[]; boss: BossProbe | null }
type Hooks = { position(): { map: string; x: number; y: number } | null; walkTo(x: number, y: number): boolean; battle(): Probe | null; combatUi(): string };
type Win = { __arcantisTest?: Hooks };
type Ev = { type: string; payload: Record<string, unknown> };
const combatUi = (page: Page) => page.evaluate(() => (window as unknown as Win).__arcantisTest?.combatUi() ?? 'none');
const position = (page: Page) => page.evaluate(() => (window as unknown as Win).__arcantisTest?.position() ?? null);
const probe = (page: Page) => page.evaluate(() => (window as unknown as Win).__arcantisTest?.battle() ?? null);

interface Vp { width: number; height: number; touch: boolean; dpr: number }
interface Options { tag: string; vp: Vp; profile: 'high' | 'low'; reducedMotion?: boolean; frames: boolean; strips: boolean; untilPhase?: number }

async function walk(page: Page, x: number, y: number): Promise<void> {
  await page.waitForFunction(() => !!(window as unknown as Win).__arcantisTest?.position());
  const ok = await page.evaluate(([tx, ty]) => (window as unknown as Win).__arcantisTest!.walkTo(tx!, ty!), [x, y]);
  expect(ok, `Weg nach ${x}/${y}`).toBe(true);
  await expect.poll(() => position(page), { timeout: 15_000 }).toMatchObject({ x: expect.closeTo(x, 1), y: expect.closeTo(y, 1) });
}

/**
 * Wartet im Browser, bis der n-te (0-basiert) Boss-Hinweis `kind` seit `offset` ms läuft (Protokoll von BossFx.probe()),
 * und liefert die tatsächliche Zeit seit dem Hinweis.
 */
function atCue(page: Page, kind: string, nth: number, offset: number): Promise<number> {
  return page.evaluate(([k, n, off]) => new Promise<number>((resolve, reject) => {
    const until = performance.now() + 30000;
    const tick = () => {
      const log = (window as unknown as Win).__arcantisTest?.battle()?.boss?.fx.log ?? [];
      const c = log.filter((x) => x.kind === k)[n as number];
      if (c && performance.now() >= c.t + (off as number)) { resolve(performance.now() - c.t); return; }
      if (performance.now() > until) { reject(new Error(`Boss-Hinweis ${String(k)} #${String(n)} nicht abgespielt`)); return; }
      requestAnimationFrame(tick);
    };
    tick();
  }), [kind, nth, offset] as const);
}

interface Seen { phases: number[]; summons: number; crystalDown: number; absorb: number; shieldSchools: string[]; announces: number; strikes: number; cancels: number; result: string | null; rounds: number }

async function fight(browser: Browser, o: Options): Promise<{ seen: Seen; frames: string[] }> {
  const dir = join(OUT, o.tag);
  mkdirSync(dir, { recursive: true });
  const settings = { graphicsProfile: o.profile, ...(o.reducedMotion ? { reducedMotion: true } : {}) };
  const ctx = await browser.newContext({
    baseURL: 'http://127.0.0.1:5174', viewport: { width: o.vp.width, height: o.vp.height }, deviceScaleFactor: o.vp.dpr, hasTouch: o.vp.touch, isMobile: o.vp.touch,
    storageState: { cookies: [], origins: [{ origin: 'http://127.0.0.1:5174', localStorage: [{ name: 'arcantis.settings.v1', value: JSON.stringify(settings) }] }] },
  });
  await ctx.route('**/api/v1/combat/start', (route) => route.continue({ headers: { ...route.request().headers(), 'x-arcantis-test-seed': SEED } }));
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 401 .*\/api\/v1\/auth\/me/.test(`${m.text()} ${m.location().url}`)) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

  // Chronos-Figur, Stufe 5, Deck aus den drei Zaubern, Meilenstein tutorial.combat (e2e/fixtures, nur e2e-Testkonten, nur Shell).
  const api = await apiSession(page.request, 'http://127.0.0.1:5174');
  const email = uniqueEmail('boss-chronos');
  expect((await api.post('/api/v1/auth/register', { email, password: PASSWORD, acceptTerms: true })).ok()).toBe(true);
  const created = await (await api.post('/api/v1/characters', { name: uniqueName('Boss'), school: 'chronos', appearance: APPEARANCE })).json();
  await api.post(`/api/v1/characters/${created.data.character.id}/select`);
  await api.post('/api/v1/world/arrival-complete');
  execFileSync('php', ['e2e/fixtures/set-level.php', email, LEVEL], { stdio: 'ignore' });
  execFileSync('php', ['e2e/fixtures/set-spells.php', email, ...SPELLS], { stdio: 'ignore' });
  execFileSync('php', ['e2e/fixtures/set-milestone.php', email, 'tutorial.combat'], { stdio: 'ignore' });

  await page.goto('/');
  await page.getByRole('button', { name: /Fortsetzen/ }).click();
  await page.locator('.envelope').click({ force: true });
  await page.getByRole('button', { name: 'Zur Akademie reisen' }).click();
  await expect(page.locator('.hud-top')).toBeVisible();
  await walk(page, 6, 2.5);
  await page.evaluate(() => (window as unknown as Win).__arcantisTest!.walkTo(6, 1.2));
  await expect.poll(async () => (await position(page))?.map, { timeout: 15_000 }).toBe('arcantis.arena');
  // Bossspawn bei (384, 384) Kartenpixeln = Kachel (12, 12), südlich der Sternbild-Entdeckung (12, 9); daneben stehen.
  await walk(page, 12, 13);
  const interact = page.locator('.hud-interact');
  await expect(interact).toHaveAttribute('data-kind', 'challenge');

  let cdp: CDPSession | null = null;
  const grab = async (file: string) => {
    cdp ??= await ctx.newCDPSession(page);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 88, optimizeForSpeed: true, clip: { x: 0, y: 0, width: o.vp.width, height: o.vp.height, scale: o.vp.dpr } });
    writeFileSync(file, Buffer.from(data, 'base64'));
  };
  // Erste CDP-Aufnahme vor dem Kampf (löst in der Emulation einmal einen Neuaufbau aus, siehe Signatur-Spec).
  await grab(join(dir, 'warmup.jpg'));
  await page.waitForTimeout(300);
  const frames: string[] = [];
  const vpTag = `${o.vp.width}x${o.vp.height}`;
  const key = async (name: string, kind: string, nth: number, offset: number) => {
    const t = await atCue(page, kind, nth, offset);
    if (!o.frames) return;
    const file = join(dir, `key-${name}-${vpTag}-${Math.round(t)}ms.jpg`);
    await grab(file);
    frames.push(file);
  };
  const strip = async (name: string, kind: string, nth: number, span: number, step: number) => {
    const files: string[] = [];
    for (let i = 0; i * step <= span; i++) {
      const t = await atCue(page, kind, nth, i * step);
      if (t > span + 200) break;
      const file = join(dir, `${name}-f${String(i).padStart(2, '0')}-${Math.round(t)}ms.jpg`);
      await grab(file);
      files.push(file);
    }
    if (files.length > 0) await contactSheet(files, join(dir, `strip-${name}-${vpTag}.jpg`), o.vp);
  };

  await interact.click();
  // Erwachen: Regal, Augen, Titelband – Schlüsselbild nach dem Aufbrechen des Regals.
  await key('intro-shelf', 'intro', 0, o.reducedMotion ? 200 : 1100);
  await key('intro-title', 'intro', 0, o.reducedMotion ? 600 : 2500);
  await expect.poll(() => combatUi(page), { timeout: 30_000, message: 'Bosskampf bereit' }).toBe('choosing');
  let b = (await probe(page))?.boss;
  expect(b, 'Bossstand in der Arena').toBeTruthy();
  expect(b!.phase).toBe(1);
  expect(b!.fx.intro).toBe(false);
  expect(b!.fx.log.some((x) => x.kind === 'intro')).toBe(true);
  expect((await probe(page))!.participants.find((p) => p.slot === b!.slot)?.visible).toBe(true);
  await expect(page.locator('.bt-plate--boss')).toBeVisible();
  await expect(page.locator('.bt-boss-chip').first()).toBeVisible();

  const seen: Seen = { phases: [], summons: 0, crystalDown: 0, absorb: 0, shieldSchools: [], announces: 0, strikes: 0, cancels: 0, result: null, rounds: 0 };
  let last: Ev[] = [];
  let tookPhase1 = false, tookPhase2 = false, tookPhase3 = false;
  for (; seen.rounds < 30; seen.rounds++) {
    await expect.poll(() => combatUi(page), { timeout: 45_000 }).toMatch(/^(choosing|result)$/);
    if (await combatUi(page) === 'result') break;
    b = (await probe(page))!.boss!;
    // Dauerzustand je Phase als Schlüsselbild (Spieler am Zug): Phase 1 mit Runenschild, Phase 2 mit Kristallstrahlen, Phase 3 mit Urteil.
    if (b.phase === 1 && b.shieldSchool && !tookPhase1) {
      tookPhase1 = true;
      expect(b.fx.shield, 'Runenschild gezeichnet').toBe(b.shieldSchool);
      await expect(page.locator('.bt-boss-chip', { hasText: 'Runenschild' })).toBeVisible();
      if (o.frames) { const f = join(dir, `key-phase1-shield-${b.shieldSchool}-${vpTag}.jpg`); await page.waitForTimeout(500); await grab(f); frames.push(f); }
    }
    if (b.phase === 2 && b.crystals.length === 2 && !tookPhase2) {
      tookPhase2 = true;
      expect(b.fx.beams, 'Strahl je stehendem Kristall').toEqual(b.crystals);
      expect(b.fx.shield, 'kein Runenschild in Phase 2').toBeNull();
      if (o.frames) { const f = join(dir, `key-phase2-beams-${vpTag}.jpg`); await page.waitForTimeout(500); await grab(f); frames.push(f); }
    }
    if (b.phase === 3 && b.judgmentIn !== null && !tookPhase3) {
      tookPhase3 = true;
      expect(b.fx.judgement, 'Urteilszähler').toBe(b.judgmentIn === 0 ? '!' : String(b.judgmentIn));
      await expect(page.locator('.bt-boss-chip', { hasText: 'Urteil' })).toBeVisible();
      // Zersprungene Kristalle sind samt Schild aus Arena und Kampfleiste verschwunden.
      const crystals = (await probe(page))!.participants.filter((p) => p.team === 'enemy' && p.slot !== b!.slot);
      expect(crystals.length).toBe(2);
      expect(crystals.every((p) => !p.visible), 'keine Kristallreste').toBe(true);
      await expect(page.locator('.bt-plate--minor')).toHaveCount(0);
      if (o.frames) { const f = join(dir, `key-phase3-judgement-${vpTag}.jpg`); await page.waitForTimeout(500); await grab(f); frames.push(f); }
    }
    if (o.untilPhase && b.phase >= o.untilPhase && (o.untilPhase < 2 || tookPhase2)) break;

    // Strategie wie BossStagingFixtureTest::choose.
    const announced = last.some((e) => e.type === 'announce' && e.payload.inRounds !== undefined);
    const order = announced && seen.strikes >= 1 ? [STUN, ...PRIORITY] : PRIORITY;
    let chosen: string | null = null;
    for (const spell of order) {
      const card = page.locator('.bt-card', { hasText: NAMES[spell]! }).first();
      if ((await card.count()) > 0 && (await card.getAttribute('data-blocked')) === null) { chosen = spell; break; }
    }
    const action = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/action') && r.request().method() === 'POST');
    if (chosen === null) {
      await page.getByRole('button', { name: /Aussetzen/ }).click();
    } else {
      await page.locator('.bt-card', { hasText: NAMES[chosen]! }).first().click();
      const target = chosen === CRYSTAL_SPELL && b.crystals.length > 0 ? b.crystals[0]! : b.slot;
      const marker = page.locator(`[data-target-slot="${target}"]`);
      if (await page.locator('.bt-hint').textContent() !== `Bereit: ${NAMES[chosen]}`) await marker.click();
      await expect(page.locator('.bt-hint')).toHaveText(`Bereit: ${NAMES[chosen]}`);
      await page.locator('.bt-cast').click();
    }
    const res = await action;
    expect(res.status()).toBe(200);
    last = ((await res.json()) as { data?: { events?: Ev[] } }).data?.events ?? [];
    const before = { phase: seen.phases.length, cancels: seen.cancels, crystalDown: seen.crystalDown };
    for (const e of last) {
      const p = e.payload;
      if (e.type === 'phase_change') seen.phases.push(Number(p.to));
      if (e.type === 'summon') seen.summons++;
      if (e.type === 'absorb' && p.key === 'rune_shield') seen.absorb++;
      if (e.type === 'announce' && p.mechanic === 'rune_shield') seen.shieldSchools.push(String(p.school));
      if (e.type === 'announce' && p.inRounds !== undefined) seen.announces++;
      if (e.type === 'cast' && p.spell === JUDGEMENT) seen.strikes++;
      if (e.type === 'announce_cancel') seen.cancels++;
      if (e.type === 'defeat' && Number(p.slot) >= 2 && p.by === 0) seen.crystalDown++;
      if (e.type === 'result') seen.result = String(p.result);
    }
    // Phasenwechsel: Bildstreifen des Zwischenspiels (alle ~200 ms) bzw. Schlüsselbild der Mitte.
    for (let n = before.phase; n < seen.phases.length; n++) {
      const name = `phase${seen.phases[n]}`;
      if (o.strips) await strip(`interlude-${name}`, 'phase', n, o.reducedMotion ? 1000 : 2600, o.reducedMotion ? 250 : 200);
      else await key(`interlude-${name}`, 'phase', n, o.reducedMotion ? 300 : 1100);
      if (seen.phases[n] === 2) {
        await atCue(page, 'summon', 1, 0);
        await key('summon', 'summon', 1, o.reducedMotion ? 200 : 600);
      }
    }
    if (seen.cancels > before.cancels) await key('judgement-cancel', 'judgement_cancel', seen.cancels - 1, o.reducedMotion ? 150 : 380);
    if (seen.crystalDown > before.crystalDown && seen.crystalDown === 1) await key('crystal-down', 'crystal_down', 0, 250);
    if (seen.result === 'victory') {
      await key('defeat-crumble', 'boss_defeat', 0, o.reducedMotion ? 300 : 900);
      await key('defeat-pages', 'boss_defeat', 0, o.reducedMotion ? 600 : 1600);
    }
  }
  if (!o.untilPhase) {
    await expect.poll(() => combatUi(page), { timeout: 45_000 }).toBe('result');
    expect(seen.result).toBe('victory');
    expect(seen.phases).toEqual([2, 3]);
    expect(seen.summons).toBe(2);
    expect(seen.crystalDown).toBe(2);
    expect(seen.absorb).toBeGreaterThanOrEqual(1);
    expect(seen.cancels).toBe(1);
    expect(seen.strikes).toBeGreaterThanOrEqual(1);
    expect(tookPhase1 && tookPhase2 && tookPhase3, 'jede Phase im Dauerzustand gesehen').toBe(true);
    const log = (await probe(page))?.boss?.fx.log.map((x) => x.kind) ?? [];
    for (const k of ['shield', 'absorb', 'phase', 'summon', 'crystal_down', 'judgement_announce', 'judgement_strike', 'judgement_cancel', 'boss_defeat']) {
      expect(log, `Hinweis ${k} abgespielt`).toContain(k);
    }
  } else {
    expect(seen.phases[0]).toBe(2);
  }
  expect(errors).toEqual([]);
  await ctx.close();
  return { seen, frames };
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

const VIEWPORTS: Vp[] = [
  { width: 667, height: 375, touch: true, dpr: 2 },
  { width: 844, height: 390, touch: true, dpr: 2 },
  { width: 1180, height: 820, touch: true, dpr: 1 },
  { width: 1920, height: 1080, touch: false, dpr: 1 },
];

test.describe('Bosskampf The Forgotten Guardian (Gate-Instanz, Testinhalt)', () => {
  test.describe.configure({ mode: 'serial' });

  test('alle drei Phasen, Urteilsabbruch durch Betäubung, Sieg mit Zerfall (1180×820)', async ({ browser }) => {
    test.setTimeout(600_000);
    if (EVIDENCE) test.skip(true, 'im Nachweismodus übernimmt die Viewportreihe');
    await fight(browser, { tag: 'run-1180', vp: VIEWPORTS[2]!, profile: 'high', frames: true, strips: false });
  });

  for (const vp of VIEWPORTS) {
    test(`Nachweis ${vp.width}×${vp.height}`, async ({ browser }) => {
      test.skip(!EVIDENCE, 'nur mit ARCANTIS_BOSS_EVIDENCE=1');
      test.setTimeout(600_000);
      await fight(browser, { tag: `evidence-${vp.width}x${vp.height}`, vp, profile: 'high', frames: true, strips: true });
    });
  }

  test('Nachweis Profil Niedrig + reduzierte Bewegung bis Phase 2 (844×390)', async ({ browser }) => {
    test.skip(!EVIDENCE, 'nur mit ARCANTIS_BOSS_EVIDENCE=1');
    test.setTimeout(600_000);
    await fight(browser, { tag: 'evidence-low-reduced', vp: VIEWPORTS[1]!, profile: 'low', reducedMotion: true, frames: true, strips: true, untilPhase: 2 });
  });
});
