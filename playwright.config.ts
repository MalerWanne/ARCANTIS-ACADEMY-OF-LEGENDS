import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';

// In der Cloud-Umgebung liegt Chromium vorinstalliert hier; lokal greift der Playwright-Standard.
const executablePath = process.env.PW_CHROMIUM ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const launchOptions = executablePath ? { executablePath } : {};

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  timeout: 60_000,
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'off',
    screenshot: 'only-on-failure',
    launchOptions,
    // Feste Grafikstufe „Hoch“ statt „Automatisch“: Die Automatik würde headless (Software-Rendering) die Szene
    // während eines Tests neu aufbauen und einen Hinweis zeigen. Automatik und Profile prüft e2e/graphics.spec.ts.
    storageState: { cookies: [], origins: [{ origin: 'http://127.0.0.1:5173', localStorage: [{ name: 'arcantis.settings.v1', value: JSON.stringify({ graphicsProfile: 'high' }) }] }] },
  },
  projects: [
    // Simulierte Geräte (Browser-Emulation) – keine Tests auf echten iOS/Android-Geräten.
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, launchOptions } },
    { name: 'phone-landscape-sim', use: { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, launchOptions }, testMatch: /journey|world/ },
  ],
  webServer: [
    { command: 'php -S 127.0.0.1:8080 -t public public/router.php', url: 'http://127.0.0.1:8080/api/v1/status', reuseExistingServer: true, timeout: 20_000 },
    { command: 'npx vite --config client/vite.config.ts --host 127.0.0.1', url: 'http://127.0.0.1:5173', reuseExistingServer: true, timeout: 30_000 },
  ],
});
