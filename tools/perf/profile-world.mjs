/* global window, document, requestAnimationFrame */ // Browser-Globale innerhalb von page.evaluate.
// Leistungsprofil einer Weltkarte im Headless-Chromium (SIMULIERT, Software-Rendering – kein Gerätewert).
//
//   node tools/perf/profile-world.mjs <karte> <breite> <höhe> [--off f1,f2] [--factors f1,f2,…] [--dpr 1]
//                                     [--shot datei.png] [--idle 4000] [--sample 5000] [--hud off] [--unthrottled] [--cpuprofile datei.cpuprofile]
//                                     [--profile low|high|ultra|auto] [--power-saver]
//
// <karte>: Kartenschlüssel mit oder ohne „arcantis.“ (z. B. quiet_archive). Ausgabe: JSON auf stdout.
// Ablauf: neues Testkonto + Figur über die API (Dev-Server 5173/8080 müssen laufen), dann – NUR für dieses
// Messwerkzeug und nur in der lokalen Dev-Datenbank – Flags arrival_seen und alle discovered:<key> setzen
// (versteckte Karten werden begehbar, keine Ankunftssequenz, Funkeln einheitlich „gefunden“) und die Figur
// per characters.map_key an den ersten Startpunkt der Zielkarte stellen (Server legt die Position an).
// Messung: Karte laden, <idle> ms Ruhe, dann <sample> ms Messfenster. Hauptwert `fpsLoop` = gezeichnete Bilder
// (Spielschritte der Szene, perfStats().loopFrame; ohne Bildratenbegrenzung gleich game.loop.frame) / Fensterdauer; gegengeprüft mit `fpsFrames` (eigene requestAnimationFrame-Zählung) und
// Bildzeiten (Median, P95). `fpsMedian` = Median von `__arcantisTest.fps()` alle 250 ms (Phasers geglättetes
// actualFps) – nur zum Vergleich mit älteren Messungen: es liegt bei niedrigen Bildraten deutlich zu hoch
// (docs/PERFORMANCE.md). Dazu `__arcantisTest.perfStats()` am Fensterende (Zeichenaufrufe = Mittel im Fenster).
// --off: Faktoren vor der Messung abschalten; --factors: je Faktor eine eigene Messung in derselben Sitzung
// (Faktor ab → messen → Faktor wieder an), zuerst eine Referenzmessung „none“.
import { chromium, request as pwRequest } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASE = process.env.ARCANTIS_URL ?? 'http://127.0.0.1:5173';
const PASSWORD = 'Mondlicht über der Akademie';
const APPEARANCE = { body: 'average', skin: 's2', face: 'round', eyes: 'bright', eyeColor: 'amber', hair: 'tousled', hairColor: 'chestnut', outfit: 'novice', robeColor: 'midnight' };

const args = process.argv.slice(2);
const FLAGS = new Set(['--unthrottled', '--power-saver']);
const positional = args.filter((a, i) => !a.startsWith('--') && !((args[i - 1] ?? '').startsWith('--') && !FLAGS.has(args[i - 1])));
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const [mapArg, w = '844', h = '390'] = positional;
if (!mapArg) { console.error('Aufruf: node tools/perf/profile-world.mjs <karte> <breite> <höhe> [--off …] [--factors …] [--dpr n] [--shot datei]'); process.exit(2); }
const mapKey = mapArg.startsWith('arcantis.') ? mapArg : `arcantis.${mapArg}`;
if (!/^[a-z_.]+$/.test(mapKey) || !existsSync(join(root, 'content/maps', `${mapKey}.json`))) { console.error(`Unbekannte Karte: ${mapKey}`); process.exit(2); }
const off = (opt('off', '') || '').split(',').filter(Boolean);
const factors = (opt('factors', '') || '').split(',').filter(Boolean);
const dpr = Number(opt('dpr', '1'));
const idleMs = Number(opt('idle', '4000'));
const sampleMs = Number(opt('sample', '5000'));
const shot = opt('shot', '');
/** --hud off: alle DOM-Ebenen über der Leinwand ausblenden (HUD, Vignette) – nur zur Ursachenmessung. */
const hud = opt('hud', 'on');
/** --profile: Grafikprofil vor dem Laden in die gespeicherten Einstellungen schreiben (Standard 'high'). */
const profile = opt('profile', 'high');
if (!['low', 'high', 'ultra', 'auto'].includes(profile)) { console.error(`Unbekanntes Profil: ${profile}`); process.exit(2); }
const powerSaver = args.includes('--power-saver');

/** Dev-Datenbank: Zugangsdaten aus config/config.php (gitignored), Aufruf über das mysql-Kommandozeilenwerkzeug. */
function sql(query) {
  const cfg = JSON.parse(execFileSync('php', ['-r', 'echo json_encode((require "config/config.php")["db"]);'], { cwd: root }).toString());
  return execFileSync('mysql', ['-h', cfg.host, '-P', String(cfg.port), '-u', cfg.user, `-p${cfg.password}`, '-N', cfg.name, '-e', query]).toString();
}

async function prepareCharacter() {
  execFileSync('php', ['backend/bin/arcantis', 'ratelimit:clear'], { cwd: root, stdio: 'ignore' });
  const ctx = await pwRequest.newContext({ baseURL: BASE });
  await ctx.get('/api/v1/auth/csrf');
  const token = (await ctx.storageState()).cookies.find((c) => c.name === 'arc_csrf')?.value ?? '';
  const headers = { 'X-CSRF-Token': token, Origin: BASE, 'Content-Type': 'application/json' };
  const email = `perf-${Date.now()}-${Math.floor(Math.random() * 1e6)}@arcantis.test`;
  const reg = await ctx.post('/api/v1/auth/register', { headers, data: { email, password: PASSWORD, acceptTerms: true } });
  if (!reg.ok()) throw new Error(`Registrierung fehlgeschlagen: ${reg.status()}`);
  const name = 'Perf' + [...String(Date.now()).slice(-7)].map((d) => 'abcdefghij'[Number(d)]).join('');
  const created = await (await ctx.post('/api/v1/characters', { headers, data: { name, school: 'frost', appearance: APPEARANCE } })).json();
  const id = Number(created?.data?.character?.id);
  if (!Number.isInteger(id) || id <= 0) throw new Error(`Figur nicht angelegt: ${JSON.stringify(created).slice(0, 200)}`);
  await ctx.post(`/api/v1/characters/${id}/select`, { headers });
  const discoveries = JSON.parse(readFileSync(join(root, 'content/discoveries.json'), 'utf8'));
  const keys = (Array.isArray(discoveries) ? discoveries : discoveries.discoveries ?? []).map((d) => d.key).filter((k) => /^[a-z0-9_]+$/.test(k));
  const flagRows = ['arrival_seen', ...keys.map((k) => `discovered:${k}`)].map((f) => `(${id}, '${f}', UTC_TIMESTAMP(3))`).join(',');
  sql(`INSERT IGNORE INTO character_flags (character_id, flag_key, set_at) VALUES ${flagRows};
       UPDATE characters SET map_key = '${mapKey}' WHERE id = ${id};
       DELETE FROM character_positions WHERE character_id = ${id};`);
  const state = await ctx.storageState();
  await ctx.dispose();
  return state;
}

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

async function measure(page) {
  const first = await page.evaluate(() => window.__arcantisTest.perfStats()); // setzt den Zeichenaufruf-Zähler zurück
  // Bildabstände per requestAnimationFrame (ungeglättet) zusätzlich zu Phasers geglättetem actualFps.
  await page.evaluate(() => {
    const st = { times: [], on: true };
    window.__perfFrames = st;
    const tick = (t) => { if (!st.on) return; st.times.push(t); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  const samples = [];
  const t0 = Date.now();
  while (Date.now() - t0 < sampleMs) {
    await page.waitForTimeout(250);
    samples.push(await page.evaluate(() => window.__arcantisTest.fps()));
  }
  const times = await page.evaluate(() => { window.__perfFrames.on = false; return window.__perfFrames.times; });
  const stats = await page.evaluate(() => window.__arcantisTest.perfStats());
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  const span = times.length > 1 ? times[times.length - 1] - times[0] : 1;
  const sorted = [...gaps].sort((a, b) => a - b);
  const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  return {
    fpsMedian: median(samples), fpsMin: Math.min(...samples), fpsMax: Math.max(...samples),
    /** Bilder pro Sekunde aus der Zahl der Bilder im Fenster (rAF) und mittlere/95-%-Bildzeit in ms. */
    fpsLoop: Math.round(((stats.loopFrame - first.loopFrame) / (stats.now - first.now)) * 10000) / 10,
    fpsFrames: Math.round(((times.length - 1) / span) * 10000) / 10,
    frameMsMedian: Math.round(median(gaps) * 10) / 10, frameMsP95: Math.round(p95 * 10) / 10,
    ...stats,
  };
}

const storageState = await prepareCharacter();
const executablePath = process.env.PW_CHROMIUM ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
// --unthrottled: ohne VSync-Takt (Chromium-Schalter), damit Unterschiede einzelner Faktoren nicht in 16,7-ms-Stufen
// verschwinden. Nur für Ursachenmessungen; die Matrix wird mit Standardtakt gemessen.
const unthrottled = args.includes('--unthrottled');
const launchArgs = unthrottled ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [];
const browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), args: launchArgs });
const context = await browser.newContext({ storageState, viewport: { width: Number(w), height: Number(h) }, deviceScaleFactor: dpr });
await context.addInitScript(([p, ps]) => {
  window.localStorage.setItem('arcantis.settings.v1', JSON.stringify({ graphicsProfile: p, powerSaver: ps, reducedMotion: false }));
}, [profile, powerSaver]);
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(BASE + '/');
await page.getByRole('button', { name: /Fortsetzen/ }).click({ timeout: 20_000 });
const travel = page.getByRole('button', { name: 'Zur Akademie reisen' });
const envelope = page.locator('.envelope');
await Promise.race([envelope.waitFor({ timeout: 20_000 }).then(() => 'env'), page.waitForFunction(() => !!window.__arcantisTest?.position?.(), null, { timeout: 20_000 })]).catch(() => null);
if (await envelope.count()) { await envelope.click({ force: true }); await travel.click(); }
await page.waitForFunction((k) => window.__arcantisTest?.position?.()?.map === k, mapKey, { timeout: 60_000 });
await page.waitForTimeout(idleMs);
for (const f of off) await page.evaluate(([fac]) => window.__arcantisTest.perfFactor(fac, true), [f]);
if (hud === 'off') await page.addStyleTag({ content: '.world > :not(.world-canvas) { display: none !important; }' });
if (off.length || hud === 'off') await page.waitForTimeout(1000);

const out = { method: 'headless-chromium (SIMULIERT, Software-Rendering)', map: mapKey, profile, powerSaver, viewport: { w: Number(w), h: Number(h) }, deviceScaleFactor: dpr, idleMs, sampleMs, off, hud, unthrottled, userAgent: await page.evaluate(() => navigator.userAgent) };
const gl = await page.evaluate(() => {
  const c = document.createElement('canvas').getContext('webgl');
  const ext = c?.getExtension('WEBGL_debug_renderer_info');
  return c ? (ext ? c.getParameter(ext.UNMASKED_RENDERER_WEBGL) : c.getParameter(c.RENDERER)) : null;
});
out.glRenderer = gl;
if (shot) await page.screenshot({ path: shot });
const cpuProfile = opt('cpuprofile', '');
let cdp = null;
if (cpuProfile) { cdp = await context.newCDPSession(page); await cdp.send('Profiler.enable'); await cdp.send('Profiler.start'); }
out.result = await measure(page);
if (cdp) {
  const { profile } = await cdp.send('Profiler.stop');
  // Selbstzeit je Funktion (ms) über das Messfenster: zeigt, ob die Bildzeit im JS (CPU) oder außerhalb (Rasterung) liegt.
  const dt = profile.timeDeltas; const self = new Map(); const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  profile.samples.forEach((id, i) => { const n = byId.get(id); const k = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber}`; self.set(k, (self.get(k) ?? 0) + (dt[i] ?? 0) / 1000); });
  const total = [...self.values()].reduce((a, b) => a + b, 0);
  out.cpu = { totalMs: Math.round(total), idleMs: Math.round(self.get('(idle) :-1') ?? 0), top: [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => [k, Math.round(v)]) };
  writeFileSync(cpuProfile, JSON.stringify(profile));
}
if (factors.length) {
  out.factors = {};
  for (const f of factors) {
    const n = await page.evaluate(([fac]) => window.__arcantisTest.perfFactor(fac, true), [f]);
    await page.waitForTimeout(1500);
    out.factors[f] = { affected: n, ...(await measure(page)) };
    await page.evaluate(([fac]) => window.__arcantisTest.perfFactor(fac, false), [f]);
    await page.waitForTimeout(1000);
  }
}
out.errors = errors;
console.log(JSON.stringify(out, null, 2));
await browser.close();
