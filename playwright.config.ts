import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// In der Cloud-Umgebung liegt Chromium vorinstalliert hier; lokal greift der Playwright-Standard.
const executablePath = process.env.PW_CHROMIUM ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const launchOptions = executablePath ? { executablePath } : {};
const settingsFor = (origin: string) => ({ cookies: [], origins: [{ origin, localStorage: [{ name: 'arcantis.settings.v1', value: JSON.stringify({ graphicsProfile: 'high' }) }] }] });
/** Gate-Ausschnitt (M3-C Task 16): eigene API mit Testinhalt (e2e/fixtures/gate-config.php) und eigener Vite-Server. */
const GATE_CONFIG = fileURLToPath(new URL('./e2e/fixtures/gate-config.php', import.meta.url));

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
    storageState: settingsFor('http://127.0.0.1:5173'),
  },
  projects: [
    // Simulierte Geräte (Browser-Emulation) – keine Tests auf echten iOS/Android-Geräten.
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, launchOptions }, testIgnore: /battle-(gate|arenas|signatures|reactions|boss)/ },
    { name: 'phone-landscape-sim', use: { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, launchOptions }, testMatch: /journey|world/ },
    // Gate-Ausschnitt gegen die Gate-Instanz (Feuergeist nur im Testinhalt, fester Test-Seed); Viewports im Spec.
    { name: 'gate', use: { ...devices['Desktop Chrome'], baseURL: 'http://127.0.0.1:5174', storageState: settingsFor('http://127.0.0.1:5174'), launchOptions }, testMatch: /battle-(gate|arenas|signatures|reactions|boss)/ },
  ],
  webServer: [
    { command: 'php -S 127.0.0.1:8080 -t public public/router.php', url: 'http://127.0.0.1:8080/api/v1/status', reuseExistingServer: true, timeout: 20_000 },
    { command: 'npx vite --config client/vite.config.ts --host 127.0.0.1', url: 'http://127.0.0.1:5173', reuseExistingServer: true, timeout: 30_000 },
    { command: 'php -S 127.0.0.1:8081 -t public public/router.php', env: { ARCANTIS_CONFIG: GATE_CONFIG }, url: 'http://127.0.0.1:8081/api/v1/status', reuseExistingServer: true, timeout: 20_000 },
    { command: 'npx vite --config e2e/gate.vite.config.ts', url: 'http://127.0.0.1:5174', reuseExistingServer: true, timeout: 30_000 },
  ],
});
