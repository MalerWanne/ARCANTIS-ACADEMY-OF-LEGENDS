---
name: mobile-performance-testing
description: Misst und bewertet Ladezeit, Bundle-Größe, Bildrate, Speicher und Netzlast des ARCANTIS-Clients unter simulierten Mobilbedingungen (Playwright-Emulation, CPU-/Netzdrosselung) und kennzeichnet Ergebnisse ehrlich als simuliert oder auf echtem Gerät gemessen. Wird ausgelöst bei Performance-Fragen, nach größeren Client-/Asset-Änderungen und vor Releases.
---

# Mobile-Performance-Tests

## Grundsatz Ehrlichkeit
Alles, was in diesem Container läuft, ist **Browser-Emulation in Chromium** (Desktop-CPU, ggf. gedrosselt). Ergebnisse immer so beschriften: „simuliert: Chromium, Viewport 844×390, CPU-Drosselung 4×, Netz ‚Fast 3G‘“. Aussagen wie „läuft flüssig auf iPhone“ nur, wenn ein Mensch auf einem echten Gerät gemessen hat – dann Gerät, OS, Browser und Datum angeben.

## Zielwerte (Richtwerte, mobil quer)
- Erster sichtbarer Titelbildschirm < 3 s bei simuliertem „Fast 3G“ und 4× CPU-Drosselung
- Initiales JS (gzip) möglichst < 300 KB; Phaser erst laden, wenn die Welt betreten wird
- Welt/Kampf ≥ 50 FPS bei 4× Drosselung; keine Long Tasks > 200 ms während Interaktion
- Netzlast: Sync-Polling laut Plan (1,5 s / 4 s / 10 s, Pause bei verstecktem Tab)

## 1. Bundle-Größe
```bash
npm run build
ls -la public/assets/ | sort -k5 -n | tail -15
gzip -c public/assets/<größte-datei>.js | wc -c
```
- [ ] Größte Chunks benennen; Phaser/Audio/Art per dynamischem `import()` nachladen?
- [ ] Bilder als WebP/AVIF, Fonts nur benötigte Schnitte (`@fontsource`)
- [ ] `public/assets` ist Build-Ausgabe (gitignored) – nicht committen

## 2. Visuelle Schnellprüfung (simuliert)
```bash
npm run dev:api & npm run dev &
node tools/screenshot.mjs http://127.0.0.1:5173/ screenshots/perf-667.png 667 375
node tools/screenshot.mjs http://127.0.0.1:5173/ screenshots/perf-844.png 844 390
```
Das Tool meldet Konsolenfehler. Hintergrundprozesse danach beenden.

## 3. Ladezeit und Drosselung (simuliert)
Ein dediziertes Performance-Skript existiert **noch nicht**. Ersatz: temporäres Skript im Scratchpad (nicht im Repo), das Playwright mit CDP nutzt:
```js
// <scratchpad>/perf.mjs – node <scratchpad>/perf.mjs http://127.0.0.1:5173/
import { chromium } from '@playwright/test';
const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
const cdp = await p.context().newCDPSession(p);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 });
const t0 = Date.now(); await p.goto(process.argv[2], { waitUntil: 'load' });
console.log('load ms', Date.now() - t0, await p.evaluate(() => JSON.stringify(performance.getEntriesByType('paint'))));
await b.close();
```
Im Container ggf. `PW_CHROMIUM=/opt/pw-browsers/chromium` setzen (wie in `playwright.config.ts`). Das Skript aus dem Projektverzeichnis starten, damit `@playwright/test` aufgelöst wird (ggf. vorübergehend nach `tools/` kopieren und danach wieder löschen).

## 4. Bildrate und Long Tasks (sobald Phaser-Szenen existieren)
`client/src/game/` ist derzeit leer – FPS-Messung erst ab M2 sinnvoll. Dann:
- [ ] Per `page.evaluate` über `requestAnimationFrame` 5 s lang Frames zählen, bei 4× CPU-Drosselung
- [ ] `PerformanceObserver` für `longtask` registrieren
- [ ] Allokationen pro Frame vermeiden (Objekt-Pools), Texturatlanten statt Einzelbilder

## 5. Netz- und Polling-Verhalten
- [ ] In Playwright `page.on('request')` zählen: Requests pro Minute allein / in Gruppe / Tab versteckt
- [ ] Backoff bei Fehlern (bis 30 s) mit `page.route` simulieren
- [ ] Vitest mit Fake-Timern für den Scheduler (`client/src/net/`), `npm test`

## 6. E2E unter Emulation
```bash
npm run e2e   # Projekt phone-landscape-sim (844×390, Touch) läuft die journey-Specs
```

## 7. Echte Geräte
Sind nicht automatisiert verfügbar. Wenn der Nutzer auf einem Gerät testet, Protokoll anfordern: Gerät, OS-Version, Browser, Netz, beobachtete FPS/Ladezeit, Auffälligkeiten.

## Bericht
1. Tabelle: Messgröße | Wert | Bedingungen | „simuliert“/„echtes Gerät“.
2. Vergleich mit Zielwerten, größte Verursacher (Datei/Chunk/Asset).
3. Konkrete Maßnahmen mit erwarteter Wirkung.
4. Nicht gemessen (z. B. FPS, weil Phaser-Szenen fehlen).
