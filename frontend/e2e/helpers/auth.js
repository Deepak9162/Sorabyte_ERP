export async function loginAsAdmin(page) {
  await page.goto('/login');
  await page.getByPlaceholder('Enter your email').fill(process.env.PHASE_05_11_TEST_ADMIN_EMAIL || 'phase05.11.admin@example.test');
  await page.locator('input[type="password"]').fill(process.env.PHASE_05_11_TEST_ADMIN_PASSWORD || 'Phase0511-Test-Only!');
  await page.getByRole('button', { name: 'Sign In Securely' }).click();
  await page.waitForURL('**/dashboard');
}

import fs from 'node:fs';
import path from 'node:path';

export async function saveEvidence(page, name, viewport) {
  const directory = path.resolve(process.cwd(), 'e2e', 'screenshots');
  fs.mkdirSync(directory, { recursive: true });
  await page.screenshot({ path: path.join(directory, `${name}-${viewport.width}x${viewport.height}.png`), fullPage: true });
}
