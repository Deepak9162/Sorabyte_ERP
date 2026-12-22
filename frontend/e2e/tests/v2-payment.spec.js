import { test, expect } from '@playwright/test';
import { loginAsAdmin, saveEvidence } from '../helpers/auth.js';

test('V2 payment writes remain blocked with financial feature flags unset', async ({ page, request }) => {
  await loginAsAdmin(page);
  const token = await page.evaluate(() => localStorage.getItem('token'));
  const status = await request.get('http://127.0.0.1:5001/api/fees/v2/status', { headers: { Authorization: `Bearer ${token}` } });
  expect(status.ok()).toBeTruthy();
  const readiness = (await status.json()).data;
  expect(readiness.featureFlagEnabled).toBe(false);
  expect(readiness.canAcceptPayments).toBe(false);
  const blocked = await request.post('http://127.0.0.1:5001/api/fees/v2/collect', {
    headers: { Authorization: `Bearer ${token}` },
    data: { amountPaise: 100, feeItemKeys: ['e2e-item'], idempotencyKey: 'E2E-0511-KEY-0001' },
  });
  expect(blocked.status()).toBe(503);
  const missingReceipt = await request.get('http://127.0.0.1:5001/api/fees/v2/receipt/E2E-NOT-FOUND-0511/pdf', {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(missingReceipt.status()).toBe(404);
  expect((await missingReceipt.json()).message).toMatch(/receipt not found/i);
  await page.goto('/fees');
  await expect(page.getByText('V2 Paise-Based Payment Workspace')).toHaveCount(0);
  await saveEvidence(page, 'v2-payment-disabled-by-policy', { width: 1440, height: 900 });
});
