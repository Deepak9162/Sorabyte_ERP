import { test, expect } from '@playwright/test';
import { loginAsAdmin, saveEvidence } from '../helpers/auth.js';

async function chooseOption(combo, optionText) {
  const option = combo.locator('option').filter({ hasText: optionText }).first();
  const value = await option.getAttribute('value');
  expect(value).toBeTruthy();
  await combo.selectOption(value);
}

test('finance setup creates isolated session, fee head, structure and assignment; billing generation remains gated', async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto('/fees/setup');
  await expect(page.locator('#main-scroll-container').getByRole('heading', { name: 'Dynamic Fee Setup' })).toBeVisible();

  const runSuffix = Date.now().toString(36).toUpperCase();
  const sessionName = 'E2E-0511-' + runSuffix;
  const feeHeadName = 'E2E Tuition Fee ' + runSuffix;
  const feeHeadCode = 'E2E-TUITION-' + runSuffix;
  await page.getByLabel('Session name').fill(sessionName);
  await page.getByLabel('Start date').fill('2026-04-01');
  await page.getByLabel('End date').fill('2027-03-31');
  await page.getByRole('button', { name: 'Create session' }).click();
  await expect(page.getByText(sessionName, { exact: true })).toBeVisible();
  const createdSessionRow = page.getByText(sessionName, { exact: true }).locator('xpath=../..');
  await createdSessionRow.getByRole('button', { name: 'Activate' }).click();
  await expect(createdSessionRow.getByText('Active', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Fee Heads' }).click();
  await page.getByLabel('Name', { exact: true }).fill(feeHeadName);
  await page.getByLabel('Unique code').fill(feeHeadCode);
  await page.getByRole('button', { name: 'Save fee head' }).click();
  await expect(page.getByText(feeHeadName, { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Class Fee Structure' }).click();
  let combos = page.getByRole('combobox');
  await chooseOption(combos.nth(0), sessionName);
  await chooseOption(combos.nth(1), 'E2E-CLASS-0511');
  await chooseOption(combos.nth(2), feeHeadName);
  await page.locator('input[type="number"]').first().fill('1000');
  await page.locator('input[type="date"]').first().fill('2026-04-01');
  await page.getByRole('button', { name: 'Save new version' }).click();
  await expect(page.getByText(new RegExp(feeHeadName + '.*E2E-CLASS-0511'))).toBeVisible();

  await page.getByRole('button', { name: 'Student Assignment' }).click();
  combos = page.getByRole('combobox');
  await chooseOption(combos.nth(0), sessionName);
  await chooseOption(combos.nth(1), 'E2E-CLASS-0511');
  await chooseOption(combos.nth(2), 'Phase 05.11 Demo Student');
  await chooseOption(combos.nth(3), feeHeadName);
  await page.getByRole('button', { name: 'Assign fee' }).click();
  await expect(page.getByText(new RegExp('Phase 05.11 Demo Student.*' + feeHeadName))).toBeVisible();

  await page.getByRole('button', { name: 'Billing & Ledger' }).click();
  combos = page.getByRole('combobox');
  await chooseOption(combos.nth(0), sessionName);
  await chooseOption(combos.nth(1), 'E2E-CLASS-0511');
  await page.getByRole('button', { name: 'Preview billing' }).click();
  await expect(page.getByText(sessionName, { exact: true })).toBeVisible();
  await saveEvidence(page, 'finance-setup-and-billing-preview', { width: 1440, height: 900 });

  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Generate ledger' }).click();
  await expect(page.getByText(/Internal test API error|disabled by FEE_V2_FINANCIAL_WRITES_ENABLED/i)).toBeVisible();
});
