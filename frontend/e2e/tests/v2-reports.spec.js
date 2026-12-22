import { test, expect } from '@playwright/test';
import { loginAsAdmin, saveEvidence } from '../helpers/auth.js';

test('V2 reports page loads all report tabs and filters from isolated database', async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto('/reports/fees-v2');
  await expect(page.locator('#main-scroll-container').getByRole('heading', { name: 'V2 Financial Reports' })).toBeVisible();
  const sessionFilter = page.getByRole('combobox', { name: 'Academic session' });
  expect(await sessionFilter.locator('option').count()).toBeGreaterThan(1);
  await sessionFilter.selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Apply filters' }).click();
  for (const label of ['Collection Summary', 'Monthly Collection', 'Outstanding', 'Payment Allocations']) {
    await expect(page.getByRole('button', { name: label })).toBeVisible();
    await page.getByRole('button', { name: label }).click();
  }
  await expect(page.getByText(/No V2 payment allocations found|Payment allocation register/).first()).toBeVisible();
  await saveEvidence(page, 'v2-reports', { width: 1440, height: 900 });
});
