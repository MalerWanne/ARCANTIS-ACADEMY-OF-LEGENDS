/* global window, document, requestAnimationFrame */ // Browser-Globale innerhalb von page.evaluate.
// Leistungsmessung des Kampfes (M3-C Task 28). ALLES SIMULIERT: Headless-Chromium im Container, WebGL über SwiftShader
// (Software-Rasterung), CPU-/Netzdrosselung per CDP – kein Wert stammt von einem echten Gerät.
//
//   node tools/perf/profile-battle.mjs load  --net 4g|fast3g [--runs 3] [--compress none|gzip] [--out datei.json]
//   node tools/perf/profile-battle.mjs prodidle [--profiles low] [--runs 1]   (Arena-Leerlauf im Produktions-Build;
//                                            PERFORMANCE.md-Messung mit --runs 3)
//   node tools/perf/profile-battle.mjs fps   --scenario inferno|frost|tempest|nature|umbra|celestial|astral|chronos|boss
//                                            [--profiles low,high,ultra] [--runs 1] [--cpu 4] [--dpr 2] [--out datei.json]
//
// load: Ladezeit bis zum ersten Kampf gegen den Produktions-Build (`npm run build` → public/). Ein kleiner lokaler
//   Dateiserver dieses Werkzeugs liefert public/ aus (nur statische Dateien, kein PHP, optional gzip wie mod_deflate)
//   und reicht /api an die Entwicklungs-API (ARCANTIS_API, Standard http://127.0.0.1:8080) weiter. Die Figur steht –
//   NUR für dieses Messwerkzeug und nur in der lokalen Dev-Datenbank gesetzt (wie profile-world.mjs) – in der
//   Trainingsarena neben der Übungspuppe (regulärer Inhalt). Gemessen in einem frischen Browserkontext (leerer Cache,
//   Service Worker blockiert) bei 4× CPU-Drosselung und dem gewählten Netzprofil (Werte in NET unten):
//   Titel sichtbar, Welt bereit (Knopf „Herausfordern“), Kampf bereit (Kartenhand + „Wirken“) und Bytes je Abschnitt.
// fps: Bilder/s und JS-Heap je Grafikprofil gegen die Gate-Instanz der E2E-Tests (Vite 5174 mit Testinhalt, API 8081 –
//   wie e2e/battle-signatures.spec.ts und e2e/battle-boss.spec.ts, dieselben Fixtures und gepinnten Seeds). Die
//   Drosselung 4× (Emulation.setCPUThrottlingRate) gilt nur in den Messfenstern; Aufbau und Aussetz-Runden laufen
//   ungedrosselt, damit ein Lauf nicht eine Stunde dauert. Fenster: Arena-Leerlauf (3 × 3 s, Spieler am Zug),
//   normaler Zauber (Wirken bis 2,0 s nach Beginn der Choreografie), Signaturzauber (bis 6,0 s), Bossphase 3
//   (Leerlauf 3 × 3 s mit Urteil und Aura, dazu zwei Runden Abspielen vom Wirken bis zum nächsten Zug).
//   Bildabstände per requestAnimationFrame, Heap per performance.memory (Chromium mit --enable-precise-memory-info).
import { chromium, request as pwRequest } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGzip } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PASSWORD = 'Mondlicht über der Akademie';
const APPEARANCE = { body: 'average', skin: 's2', face: 'round', eyes: 'bright', eyeColor: 'amber', hair: 'tousled', hairColor: 'chestnut', outfit: 'novice', robeColor: 'midnight' };
const executablePath = process.env.PW_CHROMIUM ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);

const args = process.argv.slice(2);
const mode = args[0];
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const outFile = opt('out', '');
const runs = Number(opt('runs', mode === 'load' ? '3' : '1'));

/**
 * Netzprofile (Chrome DevTools, Network.emulateNetworkConditions; Durchsatz in Byte/s, Latenz = zusätzliche RTT in ms).
 * fast3g = DevTools-Voreinstellung „Fast 3G“ (heute „Slow 4G“): 1,6 Mbit/s × 0,9 ab, 750 kbit/s × 0,9 auf, 150 ms × 3,75.
 * 4g     = DevTools-Voreinstellung „Fast 4G“: 9 Mbit/s × 0,9 ab, 1,5 Mbit/s × 0,9 auf, 60 ms × 2,75.
 */
const NET = {
  fast3g: { offline: false, latency: 562.5, downloadThroughput: (1.6 * 1000 * 1000 * 0.9) / 8, uploadThroughput: (750 * 1000 * 0.9) / 8 },
  '4g': { offline: false, latency: 165, downloadThroughput: (9 * 1000 * 1000 * 0.9) / 8, uploadThroughput: (1.5 * 1000 * 1000 * 0.9) / 8 },
};
/** CPU-Drosselung (Standard 4×); --cpu 1 nur als Vergleichslauf zur Ursachenbestimmung. */
const CPU_RATE = Number(opt('cpu', '4'));
const VIEWPORT = { width: 844, height: 390 };
const DPR = Number(opt('dpr', '2'));

const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pct = (xs, p) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]; };
const r1 = (x) => (x === null || x === undefined ? null : Math.round(x * 10) / 10);

function sql(query) {
  const cfg = JSON.parse(execFileSync('php', ['-r', 'echo json_encode((require "config/config.php")["db"]);'], { cwd: root }).toString());
  return execFileSync('mysql', ['-h', cfg.host, '-P', String(cfg.port), '-u', cfg.user, `-p${cfg.password}`, '-N', cfg.name, '-e', query]).toString();
}
const clearRateLimits = () => execFileSync('php', ['backend/bin/arcantis', 'ratelimit:clear'], { cwd: root, stdio: 'ignore' });

/**
 * Testkonto mit Figur über die API (CSRF, Registrierung, Figur, Auswahl, Ankunft abgeschlossen).
 * `request`: vorhandener Playwright-Anfragekontext (z. B. page.request, Cookies landen dann im Seitenkontext); fehlt er,
 * wird ein eigener mit `baseURL` angelegt. `prefix`: Anfang der E-Mail (die E2E-Fixtures verlangen „e2e-“).
 */
async function newAccount(baseURL, origin, school, { request = null, prefix = 'perf-battle' } = {}) {
  const ctx = request ?? (await pwRequest.newContext({ baseURL }));
  const url = (path) => (request ? baseURL + path : path);
  await ctx.get(url('/api/v1/auth/csrf'));
  const token = (await ctx.storageState()).cookies.find((c) => c.name === 'arc_csrf')?.value ?? '';
  const headers = { 'X-CSRF-Token': token, Origin: origin, 'Content-Type': 'application/json' };
  const email = `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@arcantis.test`;
  const reg = await ctx.post(url('/api/v1/auth/register'), { headers, data: { email, password: PASSWORD, acceptTerms: true } });
  if (!reg.ok()) throw new Error(`Registrierung fehlgeschlagen: ${reg.status()} ${await reg.text()}`);
  const name = 'Perf' + [...(String(Date.now()).slice(-6) + Math.floor(Math.random() * 10))].map((d) => 'abcdefghij'[Number(d)]).join('');
  const created = await (await ctx.post(url('/api/v1/characters'), { headers, data: { name, school, appearance: APPEARANCE } })).json();
  const id = Number(created?.data?.character?.id);
  if (!Number.isInteger(id) || id <= 0) throw new Error(`Figur nicht angelegt: ${JSON.stringify(created).slice(0, 200)}`);
  await ctx.post(url(`/api/v1/characters/${id}/select`), { headers });
  await ctx.post(url('/api/v1/world/arrival-complete'), { headers });
  return { ctx, email, id };
}

// ---------------------------------------------------------------------------------------------------------------- load

/** Lokaler Dateiserver nur für die Messung: statische Dateien aus public/ (ohne .php), /api → API, optional gzip. */
function startStaticServer(port, apiTarget, apiOrigin, compress) {
  const pub = join(root, 'public');
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.avif': 'image/avif', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.opus': 'audio/ogg' };
  const compressible = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.svg']);
  const api = new URL(apiTarget);
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname.startsWith('/api/')) {
      const headers = { ...req.headers, host: api.host };
      if (headers.origin) headers.origin = apiOrigin;
      if (headers.referer) headers.referer = apiOrigin + '/';
      const p = http.request({ hostname: api.hostname, port: api.port, path: req.url, method: req.method, headers }, (pr) => { res.writeHead(pr.statusCode ?? 502, pr.headers); pr.pipe(res); });
      p.on('error', () => { res.writeHead(502); res.end(); });
      req.pipe(p);
      return;
    }
    let file = normalize(join(pub, decodeURIComponent(url.pathname)));
    if (!file.startsWith(pub + sep) || file.endsWith('.php') || file.includes(`${pub}/api`)) { res.writeHead(404); res.end(); return; }
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(pub, 'index.html');
    const ext = extname(file);
    const headers = { 'Content-Type': types[ext] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' };
    if (compress === 'gzip' && compressible.has(ext) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
      res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
      createReadStream(file).pipe(createGzip({ level: 6 })).pipe(res);
    } else {
      res.writeHead(200, { ...headers, 'Content-Length': statSync(file).size });
      createReadStream(file).pipe(res);
    }
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

const categoryOf = (u) => {
  const p = new URL(u).pathname;
  if (p.startsWith('/api/')) return 'api';
  if (p.startsWith('/battle/')) return p.endsWith('.json') ? 'battle-manifest' : 'battle-art';
  if (p.startsWith('/audio/')) return 'audio';
  if (p.startsWith('/world/') || p.startsWith('/art/')) return 'world-art';
  if (/\.js$/.test(p)) return 'js';
  if (/\.css$/.test(p)) return 'css';
  if (/\.woff2?$/.test(p)) return 'font';
  return 'other';
};

/**
 * Ein Lauf bis zum ersten Zug im Produktions-Build. `netKey` null (Modus prodidle): ohne Netz- und CPU-Drosselung
 * beim Laden; `idle`: danach Arena-Leerlauf 3 × 3 s bei 4× CPU messen (wie im Modus fps, ohne Testschnittstelle).
 */
async function loadRun(netKey, compress, port, { profile = 'high', idle = false } = {}) {
  const base = `http://127.0.0.1:${port}`;
  clearRateLimits();
  const { ctx: api, id } = await newAccount(base, base, 'frost');
  const discoveries = JSON.parse(readFileSync(join(root, 'content/discoveries.json'), 'utf8'));
  const keys = (Array.isArray(discoveries) ? discoveries : discoveries.discoveries ?? []).map((d) => d.key).filter((k) => /^[a-z0-9_]+$/.test(k));
  const flagRows = ['arrival_seen', ...keys.map((k) => `discovered:${k}`)].map((f) => `(${id}, '${f}', UTC_TIMESTAMP(3))`).join(',');
  // Neben der Übungspuppe dummy_nw (208/208 Kartenpixel) – dieselbe Stelle, an die e2e/battle-gate.spec.ts läuft (7,5/6,5).
  sql(`INSERT IGNORE INTO character_flags (character_id, flag_key, set_at) VALUES ${flagRows};
       UPDATE characters SET map_key = 'arcantis.arena' WHERE id = ${id};
       REPLACE INTO character_positions (character_id, map_key, instance_id, x, y, dir, move_clock, updated_at)
         VALUES (${id}, 'arcantis.arena', 1, 7.5, 6.5, 4, UNIX_TIMESTAMP(NOW(3)), UTC_TIMESTAMP(3));`);
  const storageState = await api.storageState();
  await api.dispose();

  const browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), ...(idle ? { args: ['--enable-precise-memory-info'] } : {}) });
  const context = await browser.newContext({
    storageState: { cookies: storageState.cookies, origins: [{ origin: base, localStorage: [{ name: 'arcantis.settings.v1', value: JSON.stringify({ graphicsProfile: profile }) }] }] },
    viewport: VIEWPORT, deviceScaleFactor: DPR, isMobile: true, hasTouch: true, serviceWorkers: 'block',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  if (netKey) {
    await cdp.send('Network.emulateNetworkConditions', NET[netKey]);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU_RATE });
  }
  const reqs = new Map();
  let phase = 'boot';
  cdp.on('Network.requestWillBeSent', (e) => /^https?:/.test(e.request.url) && reqs.set(e.requestId, { url: e.request.url, phase, start: e.timestamp }));
  cdp.on('Network.loadingFinished', (e) => { const r = reqs.get(e.requestId); if (r) { r.bytes = e.encodedDataLength; r.end = e.timestamp; } });
  cdp.on('Network.loadingFailed', (e) => { const r = reqs.get(e.requestId); if (r) { r.failed = e.errorText; r.end = e.timestamp; } });

  const t0 = Date.now();
  await page.goto(base + '/', { waitUntil: 'commit' });
  const cont = page.getByRole('button', { name: /Fortsetzen/ });
  await cont.waitFor({ timeout: 120_000 });
  const tTitle = Date.now() - t0;
  const paints = await page.evaluate(() => performance.getEntriesByType('paint').map((p) => [p.name, Math.round(p.startTime)]));
  phase = 'world';
  const tw0 = Date.now();
  await cont.click();
  const envelope = page.locator('.envelope');
  const interact = page.locator('.hud-interact[data-kind="challenge"]');
  // Beide Warter fangen ihren Fehler ab, damit der unterlegene nach browser.close() nicht unbehandelt abbricht.
  await Promise.race([envelope.waitFor({ timeout: 180_000 }).catch(() => null), interact.waitFor({ timeout: 180_000 }).catch(() => null)]);
  if (await envelope.count()) { await envelope.click({ force: true }); await page.getByRole('button', { name: 'Zur Akademie reisen' }).click(); }
  await interact.waitFor({ timeout: 180_000 });
  const tWorld = Date.now() - tw0;
  await page.waitForTimeout(1500); // Welt kommt zur Ruhe (Nachladen der Kartengrafik, erste Synchronisation)
  phase = 'battle';
  const tb0 = Date.now();
  await interact.click();
  // Spieler am Zug: Kampfoberfläche im Zustand „choosing“ (data-ui, auch im Produktions-Build), Hand sichtbar.
  await page.locator('.bt[data-ui="choosing"] .bt-card').first().waitFor({ timeout: 180_000 });
  const tBattle = Date.now() - tb0;
  // Bis alle im Kampfabschnitt angefragten Dateien fertig sind (Kampfbilder können nach der Hand fertig werden).
  const until = Date.now() + 120_000;
  while (Date.now() < until && [...reqs.values()].some((r) => r.phase === 'battle' && r.end === undefined && categoryOf(r.url) !== 'api')) await page.waitForTimeout(250);
  await page.waitForTimeout(500);
  const battleReqs = [...reqs.values()].filter((r) => r.phase === 'battle' && categoryOf(r.url) !== 'api');
  const firstStart = Math.min(...[...reqs.values()].filter((r) => r.phase === 'battle').map((r) => r.start));
  const lastEnd = Math.max(...battleReqs.map((r) => r.end ?? 0));
  const byPhase = {};
  for (const r of reqs.values()) {
    const c = categoryOf(r.url);
    byPhase[r.phase] ??= {};
    byPhase[r.phase][c] ??= { n: 0, bytes: 0 };
    byPhase[r.phase][c].n++;
    byPhase[r.phase][c].bytes += r.bytes ?? 0;
  }
  const failed = [...reqs.values()].filter((r) => r.failed).map((r) => `${r.url} ${r.failed}`);
  let idleStats = null;
  if (idle) {
    await page.waitForTimeout(1200);
    idleStats = await idleWindows(page, cdp, 'prod-idle');
  }
  // Gespeicherte Einstellung und tatsächliches Leinwandverhältnis (ohne Testschnittstelle: Leinwand-Pixel / CSS-Pixel).
  const gfxProfile = await page.evaluate(() => {
    const c = document.querySelector('canvas');
    return { setting: JSON.parse(localStorage.getItem('arcantis.settings.v1') ?? '{}').graphicsProfile ?? null, canvasRatio: c ? Math.round((c.width / c.clientWidth) * 100) / 100 : null };
  });
  await browser.close();
  return {
    profile, storedProfile: gfxProfile, idle: idleStats, net: netKey, compress, msTitle: tTitle, msWorldAfterContinue: tWorld, msBattleReadyAfterChallenge: tBattle,
    msBattleFilesDoneAfterFirstBattleRequest: battleReqs.length ? Math.round((lastEnd - firstStart) * 1000) : null,
    paints, byPhase, battleFiles: battleReqs.map((r) => [new URL(r.url).pathname, r.bytes ?? null]), failed, errors,
  };
}

// ----------------------------------------------------------------------------------------------------------------- fps

const GATE = 'http://127.0.0.1:5174';
const sha = (s) => createHash('sha256').update(s).digest('hex');
/** Wie e2e/battle-signatures.spec.ts (Seeds sha256("sig:<schule>:<n>"), geprüft in SignatureFixtureTest). */
const SIGS = {
  frost: { key: 'frost.zorn_des_frosttitans', name: 'Zorn des Frosttitans', basic: 'frost.eissplitter', seed: 1 },
  tempest: { key: 'tempest.auge_des_sturms', name: 'Auge des Sturms', basic: 'tempest.blitzschlag', seed: 1 },
  nature: { key: 'nature.waechter_des_weltenbaums', name: 'Wächter des Weltenbaums', basic: 'nature.lebensfunke', seed: 5 },
  umbra: { key: 'umbra.fluch_der_finsternis', name: 'Fluch der Finsternis', basic: 'umbra.schattenklinge', seed: 10 },
  celestial: { key: 'celestial.ruf_des_sonnenphoenix', name: 'Ruf des Sonnenphönix', basic: 'celestial.lichtstrahl', seed: 1 },
  astral: { key: 'astral.sternenkatastrophe', name: 'Sternenkatastrophe', basic: 'astral.sternenfunke', seed: 3 },
  chronos: { key: 'chronos.zerbrochene_ewigkeit', name: 'Zerbrochene Ewigkeit', basic: 'chronos.zeitimpuls', seed: 5 },
};
/** Wie e2e/battle-gate.spec.ts (Seed sha256("gate:14")): Glutfunke, fünfmal Aussetzen, Kristallschild, Ruf des Feuerwyrms. */
const INFERNO = { seed: '2690414cdfd7b7e57eae6af1a7066b2a5955102e86577e6ec5df20953675e7c8', plan: ['Glutfunke', 'pass', 'pass', 'pass', 'pass', 'pass', 'Kristallschild', 'Ruf des Feuerwyrms'],
  keys: { Glutfunke: 'inferno.glutfunke', Kristallschild: 'frost.kristallschild', 'Ruf des Feuerwyrms': 'inferno.ruf_des_feuerwyrms' } };
/** Wie e2e/battle-boss.spec.ts (Seed sha256("boss:chronos:28"), Strategie wie BossStagingFixtureTest::choose). */
const BOSS = { seed: sha('boss:chronos:28'), spells: ['chronos.zeitimpuls', 'chronos.zeitgefaengnis', 'chronos.zerbrochene_ewigkeit'],
  names: { 'chronos.zeitimpuls': 'Zeitimpuls', 'chronos.zeitgefaengnis': 'Zeitgefängnis', 'chronos.zerbrochene_ewigkeit': 'Zerbrochene Ewigkeit' },
  priority: ['chronos.zerbrochene_ewigkeit', 'chronos.zeitimpuls', 'chronos.zeitgefaengnis'], stun: 'chronos.zeitgefaengnis', crystalSpell: 'chronos.zeitimpuls',
  judgement: 'enemy.forgotten_guardian.urteil_der_ewigkeit' };

const combatUi = (page) => page.evaluate(() => window.__arcantisTest?.combatUi() ?? 'none');
const position = (page) => page.evaluate(() => window.__arcantisTest?.position() ?? null);

async function pollUntil(fn, ok, timeout, what) {
  const until = Date.now() + timeout;
  for (;;) {
    const v = await fn();
    if (ok(v)) return v;
    if (Date.now() > until) throw new Error(`Zeitüberschreitung: ${what} (zuletzt ${JSON.stringify(v)})`);
    await new Promise((r) => setTimeout(r, 150));
  }
}

async function walk(page, x, y) {
  await page.waitForFunction(() => !!window.__arcantisTest?.position());
  const ok = await page.evaluate(([tx, ty]) => window.__arcantisTest.walkTo(tx, ty), [x, y]);
  if (!ok) throw new Error(`Weg nach ${x}/${y}`);
  await pollUntil(() => position(page), (p) => p && Math.abs(p.x - x) < 1 && Math.abs(p.y - y) < 1, 20_000, `Position ${x}/${y}`);
}

/** Bild- und Heap-Rekorder im Browser: rAF-Zeitstempel und alle ~250 ms performance.memory.usedJSHeapSize. */
async function startRecorder(page) {
  await page.evaluate(() => {
    const st = { times: [], heap: [], on: true, lastHeap: 0 };
    window.__perfRec = st;
    const tick = (t) => {
      if (!st.on) return;
      st.times.push(t);
      if (t - st.lastHeap >= 250 && performance.memory) { st.heap.push([t, performance.memory.usedJSHeapSize]); st.lastHeap = t; }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}
const stopRecorder = (page) => page.evaluate(() => { window.__perfRec.on = false; return { times: window.__perfRec.times, heap: window.__perfRec.heap }; });

/** Kennzahlen eines Fensters [from, to] (performance.now()-Zeit). */
function windowStats(rec, from, to, label) {
  const times = rec.times.filter((t) => t >= from && t <= to);
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  const span = times.length > 1 ? times[times.length - 1] - times[0] : 0;
  const heap = rec.heap.filter(([t]) => t >= from && t <= to).map(([, b]) => b / (1024 * 1024));
  return {
    label, frames: times.length, spanMs: Math.round(span),
    fps: span > 0 ? r1(((times.length - 1) / span) * 1000) : null,
    frameMsMedian: r1(median(gaps)), frameMsP95: r1(pct(gaps, 95)), frameMsMax: r1(gaps.length ? Math.max(...gaps) : null),
    /** „5-%-Tief“: Bildrate, die 95 % der Bilder mindestens erreichen (1000 / P95 der Bildabstände). */
    fpsP5: gaps.length ? r1(1000 / pct(gaps, 95)) : null,
    heapMBMedian: r1(median(heap)), heapMBMax: r1(heap.length ? Math.max(...heap) : null),
  };
}

async function throttle(cdp, rate) { await cdp.send('Emulation.setCPUThrottlingRate', { rate }); }

async function idleWindows(page, cdp, label, n = 3, ms = 3000) {
  const out = [];
  await throttle(cdp, CPU_RATE);
  await page.waitForTimeout(800); // Drosselung greift, Hand ist eingeblendet
  for (let i = 0; i < n; i++) {
    await startRecorder(page);
    const from = await page.evaluate(() => performance.now());
    await page.waitForTimeout(ms);
    const rec = await stopRecorder(page);
    out.push(windowStats(rec, from, from + ms, `${label}#${i + 1}`));
  }
  await throttle(cdp, 1);
  return out;
}

/** Wirkt die Karte `name` (Ziel: Standard oder `targetSlot`) gedrosselt und misst [Beginn der Choreografie, +durMs]. */
async function castMeasured(page, cdp, name, spellKey, durMs, label, targetSlot = null) {
  const since = await page.evaluate(() => Math.max(0, ...(window.__arcantisTest.battle()?.casts ?? []).map((c) => c.seq)));
  await selectCard(page, name, targetSlot);
  await throttle(cdp, CPU_RATE);
  await startRecorder(page);
  const action = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/action') && r.request().method() === 'POST', { timeout: 60_000 });
  await page.locator('.bt-cast').click();
  const res = await action;
  if (res.status() !== 200) throw new Error(`${name}: Antwort ${res.status()}`);
  const body = await res.json();
  const cast = await pollUntil(() => page.evaluate(([k, s]) => (window.__arcantisTest.battle()?.casts ?? []).find((c) => c.spell === k && c.seq > s) ?? null, [spellKey, since]), (c) => !!c, 60_000, `Choreografie ${name}`);
  const now = await page.evaluate(() => performance.now());
  if (now < cast.t + durMs) await page.waitForTimeout(cast.t + durMs - now + 100);
  const rec = await stopRecorder(page);
  await throttle(cdp, 1);
  return { stats: windowStats(rec, cast.t, cast.t + durMs, label), events: body?.data?.events ?? [] };
}

async function passRound(page) {
  const action = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/action') && r.request().method() === 'POST', { timeout: 60_000 });
  await page.getByRole('button', { name: /Aussetzen/ }).click();
  const res = await action;
  if (res.status() !== 200) throw new Error(`Aussetzen: ${res.status()}`);
  return (await res.json())?.data?.events ?? [];
}

const waitTurn = (page, timeout = 90_000) => pollUntil(() => combatUi(page), (u) => u === 'choosing' || u === 'result', timeout, 'am Zug');

async function gateFight(browser, { school, level, spells, seed, profile, spot }) {
  const context = await browser.newContext({
    baseURL: GATE, viewport: VIEWPORT, deviceScaleFactor: DPR, isMobile: true, hasTouch: true,
    storageState: { cookies: [], origins: [{ origin: GATE, localStorage: [{ name: 'arcantis.settings.v1', value: JSON.stringify({ graphicsProfile: profile }) }] }] },
  });
  await context.route('**/api/v1/combat/start', (route) => route.continue({ headers: { ...route.request().headers(), 'x-arcantis-test-seed': seed } }));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 401/.test(m.text())) errors.push(m.text()); });
  // Alle in der Sitzung geladenen Kampfbilder (/battle/…, Welt und Kampf) mit Größe – Vergleich mit Ruling 16.
  const battleFiles = new Map();
  page.on('requestfinished', (req) => {
    const path = new URL(req.url()).pathname;
    if (path.startsWith('/battle/') && !path.endsWith('.json')) void req.sizes().then((z) => battleFiles.set(path, z.responseBodySize)).catch(() => undefined);
  });
  // Konto wie in den E2E-Specs: API-Sitzung im Seitenkontext, Fixtures nur per Shell.
  const { email } = await newAccount(GATE, GATE, school, { request: page.request, prefix: `e2e-perf-battle-${school}` });
  execFileSync('php', ['e2e/fixtures/set-level.php', email, String(level)], { cwd: root, stdio: 'ignore' });
  execFileSync('php', ['e2e/fixtures/set-spells.php', email, ...spells], { cwd: root, stdio: 'ignore' });
  execFileSync('php', ['e2e/fixtures/set-milestone.php', email, 'tutorial.combat'], { cwd: root, stdio: 'ignore' });

  await page.goto('/');
  await page.getByRole('button', { name: /Fortsetzen/ }).click();
  await page.locator('.envelope').click({ force: true });
  await page.getByRole('button', { name: 'Zur Akademie reisen' }).click();
  await page.locator('.hud-top').waitFor();
  const gfx = await page.evaluate(() => window.__arcantisTest.graphics());
  if (gfx.profile !== profile) throw new Error(`Profil ${gfx.profile} statt ${profile}`);
  await walk(page, 6, 2.5);
  await page.evaluate(() => window.__arcantisTest.walkTo(6, 1.2));
  await pollUntil(async () => (await position(page))?.map, (m) => m === 'arcantis.arena', 20_000, 'Trainingsarena');
  await walk(page, spot[0], spot[1]);
  const interact = page.locator('.hud-interact[data-kind="challenge"]');
  await interact.waitFor({ timeout: 15_000 });
  const cdp = await context.newCDPSession(page);
  await interact.click();
  await pollUntil(() => combatUi(page), (u) => u === 'choosing', 60_000, 'Arena bereit');
  return { context, page, cdp, errors, gfx, battleFiles };
}

async function fpsInferno(browser, profile) {
  const f = await gateFight(browser, { school: 'inferno', level: 3, spells: Object.values(INFERNO.keys), seed: INFERNO.seed, profile, spot: [7.5, 6.5] });
  const { page, cdp } = f;
  const windows = { idle: [], normal: [], signature: [] };
  await page.waitForTimeout(1200);
  windows.idle.push(...(await idleWindows(page, cdp, 'idle')));
  for (const step of INFERNO.plan) {
    if ((await waitTurn(page)) === 'result') break;
    if (step === 'pass') { await passRound(page); continue; }
    const sig = step === 'Ruf des Feuerwyrms';
    const r = await castMeasured(page, cdp, step, INFERNO.keys[step], sig ? 5600 : 2000, step);
    (sig ? windows.signature : windows.normal).push(r.stats);
  }
  return finish(f, windows);
}

async function fpsSignature(browser, profile, school) {
  const s = SIGS[school];
  const f = await gateFight(browser, { school, level: 5, spells: [s.key, s.basic], seed: sha(`sig:${school}:${s.seed}`), profile, spot: [7.5, 6.5] });
  const { page, cdp } = f;
  const windows = { signature: [] };
  for (let round = 0; round < 14; round++) {
    if ((await waitTurn(page)) === 'result') break;
    const card = page.locator('.bt-card', { hasText: s.name }).first();
    const ready = (await card.count()) > 0 && (await card.getAttribute('data-blocked')) === null;
    if (!ready) { await passRound(page); continue; }
    windows.signature.push((await castMeasured(page, cdp, s.name, s.key, 6000, s.name)).stats);
    break;
  }
  return finish(f, windows);
}

/** Karte `name` wählen, Ziel `targetSlot` antippen, falls es nicht vorausgewählt ist, und auf „Bereit: …“ warten. */
async function selectCard(page, name, targetSlot = null) {
  await page.locator('.bt-card', { hasText: name }).first().click();
  if (targetSlot !== null && (await page.locator('.bt-hint').textContent()) !== `Bereit: ${name}`) await page.locator(`[data-target-slot="${targetSlot}"]`).click();
  await pollUntil(() => page.locator('.bt-hint').textContent(), (t) => t === `Bereit: ${name}`, 10_000, `Bereit: ${name}`);
}

/** Wie selectCard, dann wirken; `name` null = Aussetzen. */
async function chooseAndCast(page, name, targetSlot) {
  if (name === null) { await page.getByRole('button', { name: /Aussetzen/ }).click(); return; }
  await selectCard(page, name, targetSlot);
  await page.locator('.bt-cast').click();
}

async function fpsBoss(browser, profile) {
  const f = await gateFight(browser, { school: 'chronos', level: 5, spells: BOSS.spells, seed: BOSS.seed, profile, spot: [12, 13] });
  const { page, cdp } = f;
  const windows = { bossPhase3Idle: [], bossPhase3Round: [] };
  let last = [];
  let strikes = 0;
  let phase3Rounds = 0;
  for (let round = 0; round < 30; round++) {
    if ((await waitTurn(page)) === 'result') break;
    const b = (await page.evaluate(() => window.__arcantisTest.battle()))?.boss;
    if (!b) throw new Error('kein Bossstand');
    const inPhase3 = b.phase === 3 && b.judgmentIn !== null;
    if (inPhase3 && windows.bossPhase3Idle.length === 0) { await page.waitForTimeout(800); windows.bossPhase3Idle.push(...(await idleWindows(page, cdp, 'boss-p3-idle'))); }
    if (inPhase3 && phase3Rounds >= 2) break;
    const announced = last.some((e) => e.type === 'announce' && e.payload.inRounds !== undefined);
    const order = announced && strikes >= 1 ? [BOSS.stun, ...BOSS.priority] : BOSS.priority;
    let chosen = null;
    for (const spell of order) {
      const card = page.locator('.bt-card', { hasText: BOSS.names[spell] }).first();
      if ((await card.count()) > 0 && (await card.getAttribute('data-blocked')) === null) { chosen = spell; break; }
    }
    const target = chosen === BOSS.crystalSpell && b.crystals.length > 0 ? b.crystals[0] : b.slot;
    if (inPhase3) {
      // Runde in Phase 3 gedrosselt: vom Wirken/Aussetzen bis der Spieler wieder am Zug ist (Bossantwort, Urteil, Aura).
      await throttle(cdp, CPU_RATE);
      await startRecorder(page);
      const from = await page.evaluate(() => performance.now());
      const action = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/action') && r.request().method() === 'POST', { timeout: 60_000 });
      await chooseAndCast(page, chosen === null ? null : BOSS.names[chosen], target);
      last = (await (await action).json())?.data?.events ?? [];
      await pollUntil(() => combatUi(page), (u) => u === 'choosing' || u === 'result', 120_000, 'Runde abgespielt');
      const to = await page.evaluate(() => performance.now());
      const rec = await stopRecorder(page);
      await throttle(cdp, 1);
      windows.bossPhase3Round.push({ ...windowStats(rec, from, to, `boss-p3-round#${phase3Rounds + 1}`), events: [...new Set(last.map((e) => e.type))] });
      phase3Rounds++;
    } else {
      const action = page.waitForResponse((r) => r.url().endsWith('/api/v1/combat/action') && r.request().method() === 'POST', { timeout: 60_000 });
      await chooseAndCast(page, chosen === null ? null : BOSS.names[chosen], target);
      last = (await (await action).json())?.data?.events ?? [];
    }
    strikes += last.filter((e) => e.type === 'cast' && e.payload.spell === BOSS.judgement).length;
  }
  return finish(f, windows);
}

async function finish(f, windows) {
  const probe = await f.page.evaluate(() => { const b = window.__arcantisTest.battle(); return b ? { arena: b.arena ?? null, fallback: b.fallback ?? b.procedural ?? null, summons: b.summons } : null; });
  await f.context.close();
  const files = [...f.battleFiles.entries()].sort();
  return { graphics: f.gfx, probe, windows, errors: f.errors, battleArt: { files: files.length, bytes: files.reduce((a, [, b]) => a + b, 0), list: files } };
}

// ---------------------------------------------------------------------------------------------------------------- main

const meta = {
  tool: 'tools/perf/profile-battle.mjs', mode, date: new Date().toISOString(), label: 'simuliert (Chromium-Emulation im Container, headless)',
  viewport: VIEWPORT, deviceScaleFactor: DPR, isMobile: true, cpuThrottlingRate: CPU_RATE,
};
let result;
if (mode === 'load') {
  const netKey = opt('net', 'fast3g');
  if (!NET[netKey]) throw new Error(`Unbekanntes Netzprofil ${netKey}`);
  const compress = opt('compress', 'none');
  const port = Number(opt('port', '8090'));
  const server = await startStaticServer(port, process.env.ARCANTIS_API ?? 'http://127.0.0.1:8080', process.env.ARCANTIS_API_ORIGIN ?? 'http://127.0.0.1:5173', compress);
  const samples = [];
  try {
    for (let i = 0; i < runs; i++) { samples.push(await loadRun(netKey, compress, port)); console.error(`load ${netKey}/${compress} #${i + 1}: Titel ${samples.at(-1).msTitle} ms, Kampf ${samples.at(-1).msBattleReadyAfterChallenge} ms`); }
  } finally { server.close(); }
  result = { ...meta, network: { profile: netKey, ...NET[netKey] }, compress, samples };
} else if (mode === 'prodidle') {
  // Gegenprobe zum Dev-Build: Arena-Leerlauf im Produktions-Build (erster Kampf gegen die Übungspuppe, kein Netzprofil).
  const port = Number(opt('port', '8090'));
  const profiles = opt('profiles', 'low').split(',');
  const server = await startStaticServer(port, process.env.ARCANTIS_API ?? 'http://127.0.0.1:8080', process.env.ARCANTIS_API_ORIGIN ?? 'http://127.0.0.1:5173', 'gzip');
  const samples = [];
  try {
    for (let i = 0; i < runs; i++) {
      for (const profile of profiles) {
        const r = await loadRun(null, 'gzip', port, { profile, idle: true });
        samples.push({ run: i + 1, profile, idle: r.idle, storedProfile: r.storedProfile, errors: r.errors, failed: r.failed });
        console.error(`prodidle ${profile} #${i + 1}: ${r.idle.map((w) => w.fps).join('/')}`);
      }
    }
  } finally { server.close(); }
  result = { ...meta, server: 'Produktions-Build (public/), regulärer Inhalt, Übungspuppe', samples };
} else if (mode === 'fps') {
  const scenario = opt('scenario', 'inferno');
  const profiles = opt('profiles', 'low,high,ultra').split(',');
  const browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), args: ['--enable-precise-memory-info'] });
  const samples = [];
  try {
    for (let i = 0; i < runs; i++) {
      for (const profile of profiles) {
        clearRateLimits();
        const t = Date.now();
        const r = scenario === 'inferno' ? await fpsInferno(browser, profile) : scenario === 'boss' ? await fpsBoss(browser, profile) : await fpsSignature(browser, profile, scenario);
        samples.push({ run: i + 1, profile, ...r, wallMs: Date.now() - t });
        console.error(`fps ${scenario}/${profile} #${i + 1}: ${Object.entries(r.windows).map(([k, v]) => `${k} ${v.map((w) => w.fps).join('/')}`).join(', ')} (${Math.round((Date.now() - t) / 1000)} s)`);
      }
    }
  } finally { await browser.close(); }
  result = { ...meta, scenario, server: 'Gate-Instanz (Vite-Dev-Server 5174, API 8081, Testinhalt)', samples };
} else {
  console.error('Aufruf: node tools/perf/profile-battle.mjs load|fps …');
  process.exit(2);
}
const json = JSON.stringify(result, null, 1);
if (outFile) writeFileSync(outFile, json);
console.log(json);
