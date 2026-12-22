import { test, expect } from '@playwright/test';
import { loginAsAdmin, saveEvidence } from '../helpers/auth.js';

test('V2 reversal workspace loads and rejects an unknown payment reference', async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto('/fees/v2-reversals');
  await expect(page.locator('#main-scroll-container').getByRole('heading', { name: 'V2 Payment Reversals' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Approval queue' })).toBeVisible();
  await page.getByPlaceholder('SCH-2026-0001 or V2-...').fill('E2E-NONEXISTENT-0511');
  await page.getByRole('button', { name: 'Find payment' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await saveEvidence(page, 'v2-reversal-workspace', { width: 1440, height: 900 });
});
