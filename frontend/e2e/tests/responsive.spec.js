import { test, expect } from '@playwright/test';
import { loginAsAdmin, saveEvidence } from '../helpers/auth.js';

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1366, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
]) {
  test(`V2 reports responsive layout ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await loginAsAdmin(page);
    await page.goto('/reports/fees-v2');
    await expect(page.locator('#main-scroll-container').getByRole('heading', { name: 'V2 Financial Reports' })).toBeVisible();
    const dimensions = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth,
    }));
    expect(dimensions.documentWidth).toBeLessThanOrEqual(dimensions.viewportWidth + 1);
    await saveEvidence(page, 'responsive-reports', viewport);
  });
}
