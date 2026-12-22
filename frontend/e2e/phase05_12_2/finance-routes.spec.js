import { test, expect } from '@playwright/test';
import { loginAsAdmin, saveEvidence } from '../helpers/auth.js';

test('Finance Setup and Billing Authority use actual isolated backend routes', async ({ page }) => {
  const observed = [];
  page.on('response', response => {
    if (response.url().includes('/api/finance-setup/') || response.url().includes('/api/finance/billing-authority/')) {
      observed.push({ method: response.request().method(), path: new URL(response.url()).pathname, status: response.status() });
    }
  });
  await loginAsAdmin(page);
  await page.goto('/fees/setup');
  await expect(page.locator('#main-scroll-container').getByRole('heading', { name: 'Dynamic Fee Setup' })).toBeVisible();
  await expect.poll(() => observed.some(x => x.path.endsWith('/fee-heads') && x.method === 'GET' && x.status === 200)).toBe(true);
  const suffix = Date.now().toString(36).toUpperCase();
  const headName = `Phase 05.12.2 Test Fee ${suffix}`;
  const headCode = `P5122-${suffix}`;
  await page.getByRole('button', { name: 'Fee Heads' }).click();
  await page.getByLabel('Name', { exact: true }).fill(headName);
  await page.getByLabel('Unique code').fill(headCode);
  const createResponse = page.waitForResponse(r => r.url().includes('/api/finance-setup/fee-heads') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Save fee head' }).click();
  expect((await createResponse).status()).toBe(201);
  await expect(page.getByText(headName, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByText(headName, { exact: true })).toBeVisible();
  await saveEvidence(page, 'phase05-12-2-finance-fee-heads', { width: 1440, height: 900 });

  const fixture = await (await page.request.get('http://127.0.0.1:5002/__e2e__/fixture')).json();
  const sessionName = `E2E-05122-${suffix}`;
  await page.getByRole('button', { name: 'Academic Sessions' }).click();
  await page.getByLabel('Session name').fill(sessionName);
  await page.getByLabel('Start date').fill('2026-04-01');
  await page.getByLabel('End date').fill('2027-03-31');
  const sessionResponse = page.waitForResponse(r => r.url().includes('/api/finance-setup/sessions') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Create session' }).click();
  expect((await sessionResponse).status()).toBe(201);
  const sessions = await page.evaluate(async () => (await (await fetch('http://127.0.0.1:5002/api/finance-setup/sessions', { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } })).json()).data);
  const session = sessions.find(x => x.sessionName === sessionName);
  expect(session?._id).toBeTruthy();

  const auth = `Bearer ${await page.evaluate(() => localStorage.getItem('token'))}`;
  const apiCall = async (path, method = 'GET', body) => page.evaluate(async ({ path, method, body, auth }) => {
    const r = await fetch('http://127.0.0.1:5002' + path, { method, headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  }, { path, method, body, auth });
  const setupChecks = await Promise.all([
    apiCall('/api/finance-setup/sessions'),
    apiCall('/api/finance-setup/structures'),
    apiCall('/api/finance-setup/assignments'),
    apiCall('/api/finance-setup/transport'),
    apiCall(`/api/finance-setup/ledger/student/${fixture.studentId}/session/${session._id}`),
    apiCall(`/api/finance-setup/ledger/class/${fixture.classId}/session/${session._id}`),
  ]);
  expect(setupChecks.map(x => x.status)).toEqual([200, 200, 200, 200, 200, 200]);

  await page.goto('/fees/billing-authority');
  await expect(page.locator('#main-scroll-container').getByRole('heading', { name: 'Billing Authority Management' })).toBeVisible();
  await expect(page.getByText('No registered billing identities found.')).toBeVisible();
  const overview = await apiCall('/api/finance/billing-authority/overview');
  const eligibility = await apiCall('/api/finance/billing-authority/eligibility/preview', 'POST', { studentId: fixture.studentId, academicSessionId: session._id });
  const transitionPreview = await apiCall('/api/finance/billing-authority/transition/preview', 'POST', { identityId: '000000000000000000000000', operation: 'ASSIGN_PRIMARY', effectiveAt: '2026-12-21', reason: 'Synthetic route verification only' });
  const transition = await apiCall('/api/finance/billing-authority/transition', 'POST', { identityId: '000000000000000000000000', operation: 'ASSIGN_PRIMARY', effectiveAt: '2026-12-21', reason: 'Synthetic route verification only' });
  const history = await apiCall('/api/finance/billing-authority/history?identityId=000000000000000000000000');
  expect(overview.status).toBe(200);
  expect(Array.isArray(overview.body.data)).toBe(true);
  expect(overview.body.data).toHaveLength(0);
  expect(eligibility.status).toBe(200);
  expect(transitionPreview.status).toBe(404);
  expect(transition.status).toBe(404);
  expect(history.status).toBe(200);
  await saveEvidence(page, 'phase05-12-2-billing-authority', { width: 1440, height: 900 });

  const noAuth = await page.request.get('http://127.0.0.1:5002/api/finance-setup/fee-heads');
  const teacher = await page.request.get('http://127.0.0.1:5002/api/finance/billing-authority/overview', { headers: { Authorization: `Bearer ${fixture.teacherToken}` } });
  expect(noAuth.status()).toBe(401);
  expect(teacher.status()).toBe(403);
  expect(transitionPreview.body.message).not.toMatch(/route not found/i);
  expect(transition.body.message).not.toMatch(/route not found/i);
  await page.evaluate(rows => { window.__phase05122NetworkEvidence = rows; }, observed);
});
