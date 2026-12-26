import { execFileSync } from 'node:child_process';
import type { Page, APIRequestContext } from '@playwright/test';

export const PASSWORD = 'Mondlicht über der Akademie';

export function uniqueEmail(tag: string): string {
  return `e2e-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@arcantis.test`;
}

/** Charakternamen erlauben nur Buchstaben – Ziffern werden auf Buchstaben abgebildet. */
export function uniqueName(prefix: string): string {
  const digits = String(Date.now()).slice(-6) + String(Math.floor(Math.random() * 10));
  return prefix + [...digits].map((d) => 'abcdefghij'[Number(d)]).join('');
}

export async function openTitle(page: Page): Promise<void> {
  await page.goto('/');
  await page.locator('.title-menu').waitFor({ timeout: 20_000 });
}

export async function registerViaUi(page: Page, email: string): Promise<void> {
  await page.getByRole('button', { name: 'Registrieren', exact: true }).first().click();
  await page.getByLabel('E-Mail-Adresse').fill(email);
  await page.getByLabel('Passwort').fill(PASSWORD);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Account erstellen' }).click();
}

/** API-Sitzung wie ein Browser: CSRF-Cookie holen und als Header spiegeln. `origin`: Herkunft des Clients (Gate: 5174). */
export async function apiSession(request: APIRequestContext, origin = 'http://127.0.0.1:5173') {
  await request.get('/api/v1/auth/csrf');
  const state = await request.storageState();
  const token = state.cookies.find((c) => c.name === 'arc_csrf')?.value ?? '';
  const headers = { 'X-CSRF-Token': token, Origin: origin, 'Content-Type': 'application/json' };
  return {
    post: (url: string, data: unknown = {}) => request.post(url, { headers, data }),
    get: (url: string) => request.get(url),
  };
}

export const APPEARANCE = {
  body: 'average', skin: 's2', face: 'round', eyes: 'bright', eyeColor: 'amber',
  hair: 'tousled', hairColor: 'chestnut', outfit: 'novice', robeColor: 'midnight',
};

/** TOTP nach RFC 6238 (SHA-1, 6 Stellen, 30 s) – Gegenstück zu backend/src/Domain/Security/Totp.php. */
export async function totpCode(secretBase32: string, timestamp = Math.floor(Date.now() / 1000)): Promise<string> {
  const { createHmac } = await import('node:crypto');
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of secretBase32.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(timestamp / 30)));
  const h = createHmac('sha1', key).update(counter).digest();
  const off = h[h.length - 1]! & 0xf;
  const bin = ((h[off]! & 0x7f) << 24) | (h[off + 1]! << 16) | (h[off + 2]! << 8) | h[off + 3]!;
  return String(bin % 1_000_000).padStart(6, '0');
}

/**
 * Hebt die Ratenbegrenzung der lokalen Testinstallation über den regulären Shell-Befehl auf.
 * Nötig, weil die Suite mehr Konten anlegt, als das Registrierungslimit (5 pro Stunde und IP) erlaubt.
 */
export function clearRateLimits(): void {
  execFileSync('php', ['backend/bin/arcantis', 'ratelimit:clear'], { stdio: 'ignore' });
}
