import { test, expect, type Browser, type CDPSession, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { APPEARANCE, apiSession, uniqueEmail, uniqueName, PASSWORD, clearRateLimits } from './helpers';

// Signaturzauber Teil D (M3-C Task 21 und 22): Zorn des Frosttitans, Auge des Sturms, Wächter des Weltenbaums, Fluch der
// Finsternis, Ruf des Sonnenphönix, Sternenkatastrophe, Zerbrochene Ewigkeit – je ein echter Kampf gegen die Gate-Instanz (Projekt `gate`, Testinhalt
// backend/tests/Support/fixtures/content-gate/, Feuergeist am Spawn gate_fire_spirit; Ruling 4: nur Testinhalt).
// Eine Figur der Schule (Stufe 5, Deck: Signaturzauber + Grundzauber) setzt aus, bis der Signaturzauber bezahlbar ist,
// und wirkt ihn dann. Aufgenommen werden ein Bildstreifen (alle ~300 ms ein Bild über die ganze Choreografie) und ein
// Video bzw. ein Schlüsselbild je Viewport. Alle Viewports sind Browser-Emulation, keine echten Geräte.
// Ausgabe: ARCANTIS_SIG_OUT (Standard test-results/battle-signatures, nicht im Repository).
// ARCANTIS_SIG_EVIDENCE=1 schaltet die Bildmatrix (667×375, 844×390, 1180×820, 1920×1080), Profil Niedrig und (ab
// Task 22) ein Schlüsselbild mit reduzierter Bewegung ein.

const OUT = process.env.ARCANTIS_SIG_OUT ?? 'test-results/battle-signatures';
const EVIDENCE = process.env.ARCANTIS_SIG_EVIDENCE === '1';

interface Sig { school: string; key: string; name: string; basic: string; keyFrameMs: number; summon: boolean; seed: number }
/** Fester Test-Seed je Schule: sha256("sig:<schule>:<n>") – mit CombatEngine geprüft (backend/tests/Unit/Combat/
 * SignatureFixtureTest.php): Aussetzen, bis der Signaturzauber bezahlbar ist, die Figur lebt beim Wirken. */
const seedOf = (sig: Sig) => createHash('sha256').update(`sig:${sig.school}:${sig.seed}`).digest('hex');
const SIGS: Sig[] = [
  { school: 'frost', key: 'frost.zorn_des_frosttitans', name: 'Zorn des Frosttitans', basic: 'frost.eissplitter', keyFrameMs: 2500, summon: true, seed: 1 },
  { school: 'tempest', key: 'tempest.auge_des_sturms', name: 'Auge des Sturms', basic: 'tempest.blitzschlag', keyFrameMs: 2700, summon: false, seed: 1 },
  { school: 'nature', key: 'nature.waechter_des_weltenbaums', name: 'Wächter des Weltenbaums', basic: 'nature.lebensfunke', keyFrameMs: 2700, summon: true, seed: 5 },
  { school: 'umbra', key: 'umbra.fluch_der_finsternis', name: 'Fluch der Finsternis', basic: 'umbra.schattenklinge', keyFrameMs: 2450, summon: true, seed: 10 },
  // Task 22: Schlüsselbild Sturzflug des Phönix, Einschlag der Sternenfragmente, Zerspringen des Zifferblatts.
  { school: 'celestial', key: 'celestial.ruf_des_sonnenphoenix', name: 'Ruf des Sonnenphönix', basic: 'celestial.lichtstrahl', keyFrameMs: 3150, summon: true, seed: 1 },
  { school: 'astral', key: 'astral.sternenkatastrophe', name: 'Sternenkatastrophe', basic: 'astral.sternenfunke', keyFrameMs: 2750, summon: false, seed: 3 },
  { school: 'chronos', key: 'chronos.zerbrochene_ewigkeit', name: 'Zerbrochene Ewigkeit', basic: 'chronos.zeitimpuls', keyFrameMs: 3350, summon: true, seed: 5 },
];
/** Neue Schulen aus Task 22 (zusätzlich ein Schlüsselbild mit reduzierter Bewegung). */
const TASK22 = new Set(['celestial', 'astral', 'chronos']);

type Hooks = {
  position(): { map: string; x: number; y: number } | null;
  walkTo(x: number, y: number): boolean;
  battle(): { ready: boolean; summons: number; casts: { seq: number; spell: string; t: number }[]; camera?: { shaking: boolean; zoom: number; timeScale: number } } | null;
  combatUi(): string;
};
type Win = { __arcantisTest?: Hooks };
const combatUi = (page: Page) => page.evaluate(() => (window as unknown as Win).__arcantisTest?.combatUi() ?? 'none');
const position = (page: Page) => page.evaluate(() => (window as unknown as Win).__arcantisTest?.position() ?? null);

interface Vp { width: number; height: number; touch: boolean; dpr: number }
interface Options {
  tag: string; sig: Sig; vp: Vp; profile: 'high' | 'low' | 'ultra'; video?: boolean; strip?: boolean; keyFrame?: boolean; reducedMotion?: boolean;
  /** Abstand der Bildstreifen-Aufnahmen (Standard 300 ms; Ultra dichter, damit kurze Beben getroffen werden). */
  stepMs?: number;
}
/** Kamerazustand je Aufnahme (Ultra-Streifen): Beben läuft, Zoom, Zeitlupe (Tween-Zeitmaß). */
interface CamSample { t: number; shaking: boolean; zoom: number; timeScale: number }

async function walk(page: Page, x: number, y: number): Promise<void> {
  await page.waitForFunction(() => !!(window as unknown as Win).__arcantisTest?.position());
  const ok = await page.evaluate(([tx, ty]) => (window as unknown as Win).__arcantisTest!.walkTo(tx!, ty!), [x, y]);
  expect(ok, `Weg nach ${x}/${y}`).toBe(true);
  await expect.poll(() => position(page), { timeout: 15_000 }).toMatchObject({ x: expect.closeTo(x, 1), y: expect.closeTo(y, 1) });
}

/** Wartet im Browser, bis der Zauber seit `offset` ms abgespielt wird; liefert die tatsächliche Verspätung. */
function atSpell(page: Page, spell: string, offset: number): Promise<number> {
  return page.evaluate(([key, off]) => new Promise<number>((resolve, reject) => {
    const until = performance.now() + 30000;
    const tick = () => {
      const c = (window as unknown as Win).__arcantisTest?.battle()?.casts.find((x) => x.spell === key);
      if (c && performance.now() >= c.t + (off as number)) { resolve(performance.now() - c.t); return; }
      if (performance.now() > until) { reject(new Error(`Zauber ${key} nicht abgespielt`)); return; }
      requestAnimationFrame(tick);
    };
    tick();
  }), [spell, offset] as const);
}

async function fight(browser: Browser, o: Options): Promise<{ rounds: number; frames: string[]; keyFrame: string | null; video: string | null; summonsSeen: number; cams: CamSample[] }> {
  const dir = join(OUT, o.tag);
  mkdirSync(dir, { recursive: true });
  const settings = { graphicsProfile: o.profile, ...(o.reducedMotion ? { reducedMotion: true } : {}) };
  const ctx = await browser.newContext({
    baseURL: 'http://127.0.0.1:5174', viewport: { width: o.vp.width, height: o.vp.height }, deviceScaleFactor: o.vp.dpr, hasTouch: o.vp.touch, isMobile: o.vp.touch,
    storageState: { cookies: [], origins: [{ origin: 'http://127.0.0.1:5174', localStorage: [{ name: 'arcantis.settings.v1', value: JSON.stringify(settings) }] }] },
    ...(o.video ? { recordVideo: { dir, size: { width: o.vp.width, height: o.vp.height } } } : {}),
  });
  await ctx.route('**/api/v1/combat/start', (route) => route.continue({ headers: { ...route.request().headers(), 'x-arcantis-test-seed': seedOf(o.sig) } }));
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 401 .*\/api\/v1\/auth\/me/.test(`${m.text()} ${m.location().url}`)) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

  // Figur der Schule, Stufe 5, Deck aus Signatur- und Grundzauber (e2e/fixtures, nur e2e-Testkonten, nur Shell).
  const api = await apiSession(page.request, 'http://127.0.0.1:5174');
  const email = uniqueEmail(`sig-${o.sig.school}`);
  expect((await api.post('/api/v1/auth/register', { email, password: PASSWORD, acceptTerms: true })).ok()).toBe(true);
  const created = await (await api.post('/api/v1/characters', { name: uniqueName('Sigma'), school: o.sig.school, appearance: APPEARANCE })).json();
  await api.post(`/api/v1/characters/${created.data.character.id}/select`);
  await api.post('/api/v1/world/arrival-complete');
  execFileSync('php', ['e2e/fixtures/set-level.php', email, '5'], { stdio: 'ignore' });
  execFileSync('php', ['e2e/fixtures/set-spells.php', email, o.sig.key, o.sig.basic], { stdio: 'ignore' });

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
  // Erste CDP-Aufnahme vor dem Zauber: Sie löst in der Emulation einmal ein Resize/orientationchange aus, und der
  // Neuaufbau der Arena räumt laufende Effekte ab (ArenaFx.clear) – mitten im Zauber würde das die Aufnahme verfälschen.
  await grab(join(dir, 'warmup.jpg'));
  await page.waitForTimeout(400);
  const frames: string[] = [];
  let keyFrame: string | null = null;
  let summonsSeen = 0;
  let rounds = 0;
  const cams: CamSample[] = [];
  for (; rounds < 14; rounds++) {
    await expect.poll(() => combatUi(page), { timeout: 30_000 }).toMatch(/^(choosing|result)$/);
    if (await combatUi(page) === 'result') break;
    const card = page.locator('.bt-card', { hasText: o.sig.name }).first();
    const ready = (await card.count()) > 0 && (await card.getAttribute('data-blocked')) === null;
    const action = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/action') && r.request().method() === 'POST');
    if (!ready) {
      await page.getByRole('button', { name: /Aussetzen/ }).click();
      expect((await action).status()).toBe(200);
      continue;
    }
    await card.click();
    await expect(page.locator('.bt-hint')).toHaveText(`Bereit: ${o.sig.name}`);
    await page.locator('.bt-cast').click();
    expect((await action).status()).toBe(200);
    if (o.strip) {
      // Bildstreifen: ab Beginn des Zaubers alle ~300 ms ein Bild (Aufnahme dauert selbst Zeit; Zeitstempel im Namen).
      // Im Dateinamen stehen Zeit und Kamerazustand (S = Beben läuft, Z = Zoom, T = Zeitlupe < 1).
      await atSpell(page, o.sig.key, 0);
      const step = o.stepMs ?? 300;
      for (let i = 0; i < Math.ceil(6400 / step); i++) {
        const t = await atSpell(page, o.sig.key, i * step);
        if (t > 6400) break;
        const cam = await page.evaluate(() => (window as unknown as Win).__arcantisTest!.battle()?.camera ?? null);
        const tag = cam ? `${cam.shaking ? '-S' : ''}${cam.zoom > 1.001 ? `-Z${cam.zoom.toFixed(2)}` : ''}${cam.timeScale < 0.999 ? `-T${cam.timeScale.toFixed(2)}` : ''}` : '';
        if (cam) cams.push({ t: Math.round(t), ...cam });
        const file = join(dir, `f${String(i).padStart(2, '0')}-${Math.round(t)}ms${tag}.jpg`);
        await grab(file);
        frames.push(file);
        summonsSeen = Math.max(summonsSeen, await page.evaluate(() => (window as unknown as Win).__arcantisTest!.battle()?.summons ?? 0));
      }
      if (cams.length > 0) writeFileSync(join(dir, 'camera.json'), JSON.stringify(cams, null, 1));
    } else if (o.keyFrame) {
      const t = await atSpell(page, o.sig.key, o.sig.keyFrameMs);
      keyFrame = join(dir, `key-${o.vp.width}x${o.vp.height}-${Math.round(t)}ms.jpg`);
      await grab(keyFrame);
      summonsSeen = await page.evaluate(() => (window as unknown as Win).__arcantisTest!.battle()?.summons ?? 0);
    } else {
      for (let t = 0; t < 5000; t += 500) {
        await atSpell(page, o.sig.key, t);
        summonsSeen = Math.max(summonsSeen, await page.evaluate(() => (window as unknown as Win).__arcantisTest!.battle()?.summons ?? 0));
      }
    }
    // Choreografie vollständig abspielen lassen (Video), danach endet der Test.
    await expect.poll(() => combatUi(page), { timeout: 30_000 }).toMatch(/^(choosing|result)$/);
    rounds++;
    break;
  }
  const cast = await page.evaluate((key) => (window as unknown as Win).__arcantisTest!.battle()?.casts.some((c) => c.spell === key) ?? false, o.sig.key);
  expect(cast, `${o.sig.name} wurde gewirkt und abgespielt`).toBe(true);
  expect(errors).toEqual([]);
  if (frames.length > 0) await contactSheet(frames, join(dir, `strip-${o.tag}.jpg`), o.vp);
  const video = page.video();
  await ctx.close();
  let videoFile: string | null = null;
  if (video) { videoFile = join(dir, `${o.tag}.webm`); await video.saveAs(videoFile); await video.delete(); }
  return { rounds, frames, keyFrame, video: videoFile, summonsSeen, cams };
}

/** Kontaktbogen: Bilder verkleinert in Zeilen zu je vier, Zeitstempel aus dem Dateinamen. */
async function contactSheet(files: string[], out: string, vp: Vp): Promise<void> {
  const w = 420, h = Math.round((420 * vp.height) / vp.width), cols = 4;
  const rows = Math.ceil(files.length / cols);
  const tiles = await Promise.all(files.map(async (f, i) => {
    const m = /-(\d+)ms((?:-[A-Z][\d.]*)*)\.jpg$/.exec(f);
    const label = m ? `${m[1]} ms${m[2] ? ` ${m[2].slice(1).replace(/-/g, ' ')}` : ''}` : '';
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect x="0" y="0" width="${Math.max(90, label.length * 9)}" height="22" fill="rgba(0,0,0,0.7)"/><text x="6" y="16" font-size="15" fill="#fff">${label}</text></svg>`);
    return { input: await sharp(f).resize(w, h).composite([{ input: svg }]).png().toBuffer(), left: (i % cols) * w, top: Math.floor(i / cols) * h };
  }));
  await sharp({ create: { width: cols * w, height: rows * h, channels: 3, background: '#000' } }).composite(tiles).jpeg({ quality: 85 }).toFile(out);
}

test.beforeEach(() => clearRateLimits());

test.describe('Signaturzauber Teil D', () => {
  for (const sig of SIGS) {
    test(`${sig.name}: wird gewirkt und vollständig abgespielt, 844×390 Hoch (Bildstreifen, Video, simuliert)`, async ({ browser }) => {
      test.setTimeout(240_000);
      const r = await fight(browser, { tag: `${sig.school}-strip-844x390-high`, sig, vp: { width: 844, height: 390, touch: true, dpr: 1 }, profile: 'high', video: true, strip: true });
      expect(r.frames.length).toBeGreaterThanOrEqual(8);
      if (sig.summon) expect(r.summonsSeen, 'Beschwörung erscheint').toBe(1);
      else expect(r.summonsSeen).toBe(0);
    });
  }
});

test.describe('Signaturzauber Teil D – Aufnahmen (ARCANTIS_SIG_EVIDENCE=1)', () => {
  test.skip(!EVIDENCE, 'nur mit ARCANTIS_SIG_EVIDENCE=1 (Bildmatrix, Profil Niedrig, reduzierte Bewegung)');
  const VPS: Vp[] = [{ width: 667, height: 375, touch: true, dpr: 1 }, { width: 844, height: 390, touch: true, dpr: 1 }, { width: 1180, height: 820, touch: true, dpr: 1 }, { width: 1920, height: 1080, touch: false, dpr: 1 }];
  for (const sig of SIGS) {
    for (const vp of VPS) {
      test(`${sig.name}: Schlüsselbild ${vp.width}×${vp.height} Hoch`, async ({ browser }) => {
        test.setTimeout(240_000);
        const r = await fight(browser, { tag: `${sig.school}-key`, sig, vp, profile: 'high', keyFrame: true });
        expect(r.keyFrame).not.toBeNull();
      });
    }
    if (TASK22.has(sig.school)) {
      test(`${sig.name}: Schlüsselbild 844×390 Hoch, reduzierte Bewegung`, async ({ browser }) => {
        test.setTimeout(240_000);
        const r = await fight(browser, { tag: `${sig.school}-key-reduced`, sig, vp: { width: 844, height: 390, touch: true, dpr: 1 }, profile: 'high', keyFrame: true, reducedMotion: true });
        expect(r.keyFrame).not.toBeNull();
        if (sig.summon) expect(r.summonsSeen, 'Beschwörung auch ohne Bewegung').toBe(1);
      });
    }
    if (TASK22.has(sig.school)) {
      // Nur Ultra erlaubt Kamerabeben und Zeitlupe (profileParams): dichter Bildstreifen mit Kamerazustand je Bild.
      test(`${sig.name}: Profil Ultra 844×390 (Bildstreifen, Beben${sig.school === 'chronos' ? ' und Zeitlupe' : ''})`, async ({ browser }) => {
        test.setTimeout(300_000);
        const r = await fight(browser, { tag: `${sig.school}-strip-844x390-ultra`, sig, vp: { width: 844, height: 390, touch: true, dpr: 1 }, profile: 'ultra', strip: true, stepMs: 150 });
        expect(r.frames.length).toBeGreaterThanOrEqual(16);
        expect(r.cams.some((c) => c.shaking), 'Beben in mindestens einer Aufnahme').toBe(true);
        if (sig.school === 'chronos') expect(r.cams.some((c) => c.timeScale < 0.999), 'Zeitlupe in mindestens einer Aufnahme').toBe(true);
      });
    }
    test(`${sig.name}: Profil Niedrig 844×390 (Bildstreifen)`, async ({ browser }) => {
      test.setTimeout(240_000);
      const r = await fight(browser, { tag: `${sig.school}-strip-844x390-low`, sig, vp: { width: 844, height: 390, touch: true, dpr: 1 }, profile: 'low', strip: true });
      expect(r.frames.length).toBeGreaterThanOrEqual(8);
    });
  }
});
