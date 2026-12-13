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

/** API-Sitzung wie ein Browser: CSRF-Cookie holen und als Header spiegeln. */
export async function apiSession(request: APIRequestContext) {
  await request.get('/api/v1/auth/csrf');
  const state = await request.storageState();
  const token = state.cookies.find((c) => c.name === 'arc_csrf')?.value ?? '';
  const headers = { 'X-CSRF-Token': token, Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json' };
  return {
    post: (url: string, data: unknown = {}) => request.post(url, { headers, data }),
    get: (url: string) => request.get(url),
  };
}

export const APPEARANCE = {
  body: 'average', skin: 's2', face: 'round', eyes: 'bright', eyeColor: 'amber',
  hair: 'tousled', hairColor: 'chestnut', outfit: 'novice', robeColor: 'midnight',
};
