import { test, expect } from '@playwright/test';
import { saveEvidence } from '../helpers/auth.js';

test('login page, invalid credentials, valid admin login and refresh persistence', async ({ page }) => {
  const consoleErrors = [];
  page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Welcome Back' })).toBeVisible();
  await page.getByPlaceholder('Enter your email').fill('wrong@example.test');
  await page.locator('input[type="password"]').fill('incorrect-password');
  await page.getByRole('button', { name: 'Sign In Securely' }).click();
  await expect(page.getByText('Invalid email or password')).toBeVisible();

  await page.getByPlaceholder('Enter your email').fill(process.env.PHASE_05_11_TEST_ADMIN_EMAIL || 'phase05.11.admin@example.test');
  await page.locator('input[type="password"]').fill(process.env.PHASE_05_11_TEST_ADMIN_PASSWORD || 'Phase0511-Test-Only!');
  await page.getByRole('button', { name: 'Sign In Securely' }).click();
  await page.waitForURL('**/dashboard');
  await expect(page.getByText(/Dashboard/i).first()).toBeVisible();
  const token = await page.evaluate(() => localStorage.getItem('token'));
  expect(token).toBeTruthy();
  expect(consoleErrors.join(' ')).not.toContain(token);
  await saveEvidence(page, 'login-success', { width: 1440, height: 900 });
  await page.reload();
  await expect(page).toHaveURL(/dashboard/);
  await page.getByRole('button', { name: 'Secure Logout' }).click();
  await expect(page).toHaveURL(/login/);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('token'))).toBeNull();
});

test('unauthenticated direct finance route redirects to login', async ({ page }) => {
  await page.goto('/fees/setup');
  await expect(page).toHaveURL(/login/);
  await saveEvidence(page, 'access-denied-login', { width: 1440, height: 900 });
});
