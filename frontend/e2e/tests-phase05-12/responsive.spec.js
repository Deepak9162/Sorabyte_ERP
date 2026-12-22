import { test, expect } from '@playwright/test';
import { login12, save12 } from './helpers.js';

const viewports = [
  { width: 1440, height: 900 },
  { width: 1366, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
];
const pages = [
  { path: '/fees/setup', heading: 'Dynamic Fee Setup' },
  { path: '/fees/billing-authority', heading: 'Billing Authority Management' },
  { path: '/fees', heading: 'Analytics Overview' },
  { path: '/fees/v2-reversals', heading: 'V2 Payment Reversals' },
  { path: '/reports/fees-v2', heading: 'V2 Financial Reports' },
];

test('Finance Setup, Billing Authority, Payment, Reversal and Reports are responsive at all required viewports', async ({ page }) => {
  test.setTimeout(120_000);
  await login12(page);
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    for (const target of pages) {
      await page.goto(target.path);
      await expect(page.locator('#main-scroll-container')).toBeVisible();
      await expect(page.locator('#main-scroll-container')).toContainText(target.heading);
      const dimensions = await page.evaluate(() => ({ width: window.innerWidth, documentWidth: document.documentElement.scrollWidth, bodyWidth: document.body.scrollWidth }));
      expect(dimensions.documentWidth, `${target.path} at ${viewport.width}x${viewport.height}`).toBeLessThanOrEqual(viewport.width + 1);
      expect(dimensions.bodyWidth, `${target.path} body at ${viewport.width}x${viewport.height}`).toBeLessThanOrEqual(viewport.width + 1);
      await save12(page, target.path.replaceAll('/', '-').replace(/^-/, '') , viewport.width, viewport.height);
    }
  }
});
