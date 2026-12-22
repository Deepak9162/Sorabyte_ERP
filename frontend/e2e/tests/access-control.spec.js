import { test, expect } from '@playwright/test';
import { loginAsAdmin } from '../helpers/auth.js';

test('finance APIs reject missing, malformed and expired tokens; role checks reject teacher', async ({ request }) => {
  const noToken = await request.get('http://127.0.0.1:5001/api/finance-setup/sessions');
  expect(noToken.status()).toBe(401);
  const badToken = await request.get('http://127.0.0.1:5001/api/finance-setup/sessions', { headers: { Authorization: 'Bearer not-a-jwt' } });
  expect(badToken.status()).toBe(401);
  const fixture = await (await request.get('http://127.0.0.1:5001/__e2e__/fixture')).json();
  const expiredToken = await request.get('http://127.0.0.1:5001/api/finance-setup/sessions', { headers: { Authorization: `Bearer ${fixture.expiredAdminToken}` } });
  expect(expiredToken.status()).toBe(401);
  const teacherToken = fixture.teacherToken;
  const forbidden = await request.get('http://127.0.0.1:5001/api/finance-setup/sessions', { headers: { Authorization: `Bearer ${teacherToken}` } });
  expect(forbidden.status()).toBe(403);
});

test('authenticated admin can open protected finance routes', async ({ page }) => {
  await loginAsAdmin(page);
  for (const route of ['/fees/setup', '/fees/billing-authority', '/fees/v2-reversals', '/reports/fees-v2']) {
    await page.goto(route);
    await expect(page).not.toHaveURL(/login/);
  }
});
