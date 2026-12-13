import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { openTitle, registerViaUi, uniqueEmail, totpCode, PASSWORD } from './helpers';

test('Anmeldung mit zweitem Faktor: Code wird verlangt, falscher Code abgelehnt, richtiger akzeptiert', async ({ page }) => {
  const email = uniqueEmail('totp');
  await openTitle(page);
  await registerViaUi(page, email);
  await expect(page.getByRole('heading', { name: 'Wähle deinen Magier' })).toBeVisible();
  await page.getByRole('button', { name: 'Abmelden' }).click();

  const secret = execFileSync('php', ['e2e/fixtures/enable-totp.php', email], { encoding: 'utf8' }).trim();
  expect(secret).toMatch(/^[A-Z2-7]{16,}$/);

  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('E-Mail-Adresse').fill(email);
  await dlg.getByLabel('Passwort').fill(PASSWORD);
  await dlg.getByRole('button', { name: 'Anmelden' }).click();

  const codeField = dlg.getByLabel('Code aus der Authenticator-App');
  await expect(codeField).toBeVisible();
  const valid = await totpCode(secret);
  await codeField.fill(valid === '000000' ? '111111' : '000000');
  await dlg.getByRole('button', { name: 'Anmelden' }).click();
  await expect(dlg.getByText('Der Code ist ungültig oder wurde bereits verwendet.')).toBeVisible();

  await codeField.fill(await totpCode(secret));
  await dlg.getByRole('button', { name: 'Anmelden' }).click();
  await expect(page.getByRole('heading', { name: 'Wähle deinen Magier' })).toBeVisible();
});
