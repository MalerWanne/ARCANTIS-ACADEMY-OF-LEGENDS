// Screenshot-Werkzeug für visuelle Prüfungen: node tools/screenshot.mjs <url> <datei> [breite] [höhe] [fullPage]
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';

// Vorinstallierter Browser in der Cloud-Umgebung, sonst Playwright-Standard.
const executablePath = process.env.PW_CHROMIUM ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);

const [url, file, w = '1280', h = '800', full = 'false'] = process.argv.slice(2);
const browser = await chromium.launch(executablePath ? { executablePath } : {});
const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(url, { waitUntil: 'networkidle' });
await page.waitForTimeout(800);
await page.screenshot({ path: file, fullPage: full === 'true' });
if (errors.length) console.log('Konsolenfehler:\n' + errors.join('\n'));
await browser.close();
