import { test, expect } from '@playwright/test';
import { openTitle, registerViaUi, uniqueEmail, uniqueName, PASSWORD, clearRateLimits } from './helpers';

test.beforeEach(() => clearRateLimits());

test('Spielerweg: Registrieren → Charakter erschaffen → Prolog → Abmelden → Anmelden → Löschen', async ({ page }) => {
  const email = uniqueEmail('journey');
  const name = uniqueName('Elara');

  await openTitle(page);
  await registerViaUi(page, email);
  await expect(page.getByRole('heading', { name: 'Wähle deinen Magier' })).toBeVisible();
  await expect(page.getByText('0 von 3 Charakterplätzen belegt')).toBeVisible();

  // Editor
  await page.getByText('Freier Platz').first().click();
  await page.getByRole('tab', { name: 'Haare' }).click();
  await page.getByRole('button', { name: 'Weiter zur Magieschule' }).click();
  await page.getByRole('radio', { name: /Frost/ }).click();
  await expect(page.locator('.school-detail h2')).toContainText('Frost');
  await page.getByRole('button', { name: 'Weiter zum Namen' }).click();

  // Ungültiger Name wird clientseitig blockiert, serverseitig geprüft
  await page.getByLabel('Name deines Magiers').fill('ab');
  await expect(page.getByRole('button', { name: 'Magier erschaffen' })).toBeDisabled();
  await page.getByLabel('Name deines Magiers').fill(name);
  await page.getByRole('button', { name: 'Magier erschaffen' }).click();

  // Auswahl zeigt den neuen Charakter
  await expect(page.locator('.stage-info h2')).toHaveText(name);
  await expect(page.getByText('1 von 3 Charakterplätzen belegt')).toBeVisible();

  // Prolog
  await page.getByRole('button', { name: 'Spielen', exact: true }).click();
  await page.locator('.envelope').click({ force: true });
  await page.getByRole('button', { name: 'Zur Akademie reisen' }).click();
  // Der Prolog führt in die Ankunftssequenz auf dem Akademieplatz; Überspringen führt zu Vaelorians Begrüßung.
  await page.getByRole('button', { name: 'Überspringen' }).click();
  await expect(page.getByRole('dialog', { name: /Erzmagister Vaelorian/ })).toBeVisible();

  // Abmelden über das Titelmenü
  await page.goto('/');
  await page.locator('.title-menu').waitFor();
  await expect(page.getByRole('button', { name: /Fortsetzen/ })).toContainText(name);
  await page.getByRole('button', { name: 'Abmelden' }).click();
  await expect(page.getByRole('button', { name: 'Anmelden', exact: true })).toBeVisible();

  // Falsches Passwort → neutrale Fehlermeldung
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await page.getByLabel('E-Mail-Adresse').fill(email);
  await page.getByLabel('Passwort').fill('falsches passwort 123');
  await page.getByRole('dialog').getByRole('button', { name: 'Anmelden' }).click();
  await expect(page.getByRole('alert')).toBeVisible();

  await page.getByLabel('Passwort').fill(PASSWORD);
  await page.getByRole('dialog').getByRole('button', { name: 'Anmelden' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();

  // Nach der Anmeldung führt der Weg direkt zur Charakterauswahl
  await expect(page.getByRole('heading', { name: 'Wähle deinen Magier' })).toBeVisible();
  // Löschen mit Namensbestätigung
  await expect(page.locator('.stage-info h2')).toHaveText(name);
  await page.getByRole('button', { name: 'Löschen' }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByRole('button', { name: 'Endgültig löschen' })).toBeDisabled();
  await dlg.getByRole('textbox').fill(name);
  await dlg.getByRole('button', { name: 'Endgültig löschen' }).click();
  await expect(page.getByText('0 von 3 Charakterplätzen belegt')).toBeVisible();
});

test('Titelmenü: Panels zeigen echte Serverdaten', async ({ page }) => {
  await openTitle(page);
  await page.getByRole('button', { name: 'Serverstatus' }).click();
  await expect(page.locator('.status-orb')).toContainText('Online');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await expect(page.getByRole('dialog', { name: 'Einstellungen' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
});
