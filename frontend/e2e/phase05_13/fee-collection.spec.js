import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const apiBase = 'http://127.0.0.1:5003';
const evidenceDir = path.resolve(process.cwd(), 'e2e', 'screenshots');

async function capture(page, name, width, height) {
  fs.mkdirSync(evidenceDir, { recursive: true });
  await page.screenshot({
    path: path.join(evidenceDir, `phase05-13-${name}-${width}x${height}.png`),
    fullPage: true,
  });
}

test('Fee Collection dashboard uses the isolated actual V2 backend and remains responsive', async ({ page, request }) => {
  page.on('dialog', (dialog) => dialog.accept());
  page.on('pageerror', (error) => console.log('BROWSER_PAGE_ERROR', error.message));
  page.on('console', (message) => { if (message.type() === 'error') { console.log('BROWSER_CONSOLE_ERROR', message.text()); if (message.text().includes('Received NaN') || message.text().includes('unique "key"')) console.log('BROWSER_WARNING_LOCATION', JSON.stringify(message.location())); } });
  page.on('response', (response) => { if (response.status() >= 400) console.log('BROWSER_HTTP_ERROR', response.status(), response.url()); });
  const fixtureResponse = await request.get(apiBase + '/__e2e__/fixture');
  expect(fixtureResponse.ok()).toBeTruthy();
  const fixture = await fixtureResponse.json();
  await page.setViewportSize({ width: 1440, height: 900 });

  const loginResponse = await page.request.post(apiBase + '/api/auth/login', {
    data: { email: fixture.adminEmail, password: process.env.PHASE_05_13_TEST_ADMIN_PASSWORD },
  });
  expect(loginResponse.status()).toBe(200);

  await page.goto('/login');
  await page.getByPlaceholder('Enter your email').fill(fixture.adminEmail);
  await page.locator('input[type="password"]').fill(process.env.PHASE_05_13_TEST_ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Sign In Securely' }).click();
  await page.waitForURL('**/dashboard');

  const dashboardResponsePromise = page.waitForResponse((response) =>
    response.url().includes('/api/fees/v2/reports/dashboard') && response.request().method() === 'GET');
  const classRosterResponsePromise = page.waitForResponse((response) =>
    response.url().includes('/api/admin/classes/' + fixture.classId + '/students') && response.status() === 200);
  await page.goto('/fees');
  await expect(page.getByRole('heading', { name: 'Fee Collection' })).toBeVisible();
  const dashboardResponse = await dashboardResponsePromise;
  expect(dashboardResponse.status()).toBe(200);
  const dashboardPayload = await dashboardResponse.json();
  expect(dashboardPayload.data.ledgerScope).toBe('V2_PAISE');
  expect(dashboardPayload.data.studentCount).toBe(1);
  expect(dashboardPayload.data.withBackDueCount).toBe(1);
  expect(dashboardPayload.data.noBackDueCount).toBe(0);
  expect(dashboardPayload.data.outstandingPaise).toBe(25000);
  expect(dashboardPayload.data.students).toEqual(expect.arrayContaining([
    expect.objectContaining({ studentId: fixture.studentId, ledgerVersion: 'V2_PAISE', outstandingPaise: 25000, status: 'DUE' }),
  ]));
  expect(dashboardPayload.data.netCollection).toBe('50.00');
  expect(dashboardPayload.data.successfulPaymentCount).toBe(1);

  const adminToken = await page.evaluate(() => localStorage.getItem('token'));
  const classDashboardResponse = await request.get(apiBase + '/api/fees/v2/reports/dashboard', {
    params: { academicSessionId: fixture.sessionId, className: fixture.className },
    headers: { Authorization: 'Bearer ' + adminToken },
  });
  expect(classDashboardResponse.status()).toBe(200);
  expect((await classDashboardResponse.json()).data.studentCount).toBe(1);
  const classRosterResponse = await classRosterResponsePromise;
  expect((await classRosterResponse.json()).data[0]._id).toBe(fixture.studentId);
  await expect(page.getByRole('combobox', { name: 'Academic Class' })).toContainText(fixture.className);
  await expect(page.getByText('Student Roster')).toBeVisible();
  await expect(page.getByText(fixture.studentName, { exact: true }).first()).toBeVisible();
  const invalidClassScope = await request.get(apiBase + '/api/fees/v2/reports/dashboard', {
    params: { academicSessionId: fixture.sessionId, className: 'NO-SUCH-CLASS-0513' },
    headers: { Authorization: 'Bearer ' + adminToken },
  });
  expect(invalidClassScope.status()).toBe(404);
  const invalidSessionScope = await request.get(apiBase + '/api/fees/v2/reports/dashboard', {
    params: { academicSessionId: 'aaaaaaaaaaaaaaaaaaaaaaaa' },
    headers: { Authorization: 'Bearer ' + adminToken },
  });
  expect(invalidSessionScope.status()).toBe(404);

  const search = page.getByPlaceholder('Name / Roll / Admission No / Student ID');
  await search.fill(fixture.rollNumber);
  const studentLookup = page.waitForResponse((response) =>
    response.url().includes('/api/admin/classes/' + fixture.classId + '/students') && response.request().method() === 'GET');
  const classificationResponsePromise = page.waitForResponse((response) =>
    response.url().includes('/api/fees/v2/ledger-classification/') && response.request().method() === 'GET');
  const activityResponsePromise = page.waitForResponse((response) =>
    response.url().includes('/api/fees/v2/activity/') && response.request().method() === 'GET');
  await search.press('Enter');
  await studentLookup;
  const classificationResponse = await classificationResponsePromise;
  expect(classificationResponse.status()).toBe(200);
  expect((await classificationResponse.json()).data.ledgerVersion).toBe('V2_PAISE');
  const activityResponse = await activityResponsePromise;
  expect(activityResponse.status()).toBe(200);
  expect(Array.isArray((await activityResponse.json()).data.items)).toBe(true);
  await expect(page.getByText(fixture.studentName, { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Recent Lookups')).toBeVisible();
  await expect(page.getByText('V2 Paise-Based Payment Workspace')).toBeVisible();
  await page.getByRole('button', { name: 'Waiver & Settlement Management' }).click();
  const waiverDialog = page.getByRole('dialog', { name: 'Waiver and settlement management' });
  await expect(waiverDialog).toBeVisible();
  await waiverDialog.getByRole('button', { name: 'Close' }).click();
  await expect(waiverDialog).toHaveCount(0);
  if (fixture.writeMode) await expect(page.getByText(/Payment safety lock/i)).toHaveCount(0);
  else await expect(page.getByText(/Payment safety lock/i)).toBeVisible();
  await expect(page.getByText(/Assigned ·/i)).toBeVisible();
  const transportDialogPromise = page.getByRole('button', { name: 'Edit Transport Fee' });
  await transportDialogPromise.click();
  const transportDialog = page.getByRole('dialog', { name: 'Amend Transport Assignment' });
  await expect(transportDialog).toBeVisible();
  await transportDialog.getByLabel('Reason (required)').fill('Annual transport rate review');
  await expect(transportDialog.getByRole('button', { name: 'Save version' })).toBeEnabled();
  if (fixture.writeMode) {
    const transportSavePromise = page.waitForResponse((response) => response.url().includes('/api/finance-setup/transport') && response.request().method() === 'POST');
    await transportDialog.getByRole('button', { name: 'Save version' }).click();
    const transportSaveResponse = await transportSavePromise;
    expect(transportSaveResponse.status()).toBe(200);
    await expect(transportDialog).toHaveCount(0);
  } else {
    await transportDialog.getByRole('button', { name: 'Cancel' }).click();
  }
  await page.getByRole('button', { name: 'Previous Back Dues' }).click();
  await expect(page.getByText('E2E Transport Fee', { exact: false }).first()).toBeVisible();
  await page.getByRole('button', { name: 'April–March' }).click();
  const transportToggle = page.getByLabel(/Include eligible transport dues in this payment/);
  await expect(transportToggle).not.toBeChecked();
  await transportToggle.check();
  await expect(transportToggle).toBeChecked();
  await page.getByLabel('Amount (₹)').fill('250.00');
  const allocationPreviewPromise = page.waitForResponse((response) =>
    response.url().includes('/api/fees/v2/preview') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Preview allocation' }).click();
  const allocationPreviewResponse = await allocationPreviewPromise;
  expect(allocationPreviewResponse.status()).toBe(200);
  const allocationPreview = (await allocationPreviewResponse.json()).data;
  expect(allocationPreview.allocationTotalPaise).toBe(25000);
  expect(allocationPreview.selectedItems).toHaveLength(2);
  await expect(page.getByText('Current allocation: ₹150.00')).toBeVisible();
  await expect(page.getByText('Current allocation: ₹100.00')).toBeVisible();
  if (fixture.writeMode) {
    await expect(page.getByRole('button', { name: 'Confirm V2 payment' })).toBeEnabled();
    const collectPromise = page.waitForResponse((response) => response.url().includes('/api/fees/v2/collect') && response.request().method() === 'POST');
    await page.getByRole('button', { name: 'Confirm V2 payment' }).click();
    const collectResponse = await collectPromise;
    expect(collectResponse.status()).toBe(200);
    const collectPayload = (await collectResponse.json()).data;
    expect(collectPayload.transaction.status).toBe('Paid');
    expect(collectPayload.transaction.receiptNumber).toBeTruthy();
    await expect(page.getByText(collectPayload.transaction.receiptNumber, { exact: true }).first()).toBeVisible();
  } else {
    await expect(page.getByRole('button', { name: 'Confirm V2 payment' })).toBeDisabled();
  }
  const lookupBox = await page.getByText('Lookup Controller').boundingBox();
  const profileBox = await page.getByTestId('fee-collection-student-profile-column').boundingBox();
  const paymentBox = await page.getByTestId('fee-collection-v2-payment-column').boundingBox();
  expect(lookupBox).not.toBeNull();
  expect(profileBox).not.toBeNull();
  expect(paymentBox).not.toBeNull();
  expect(profileBox.x).toBeGreaterThan(lookupBox.x);
  expect(paymentBox.x).toBeGreaterThan(profileBox.x);
  expect(Math.abs(profileBox.y - paymentBox.y)).toBeLessThan(80);
  await page.getByRole('button', { name: 'Waive Fee' }).click();
  await expect(page.getByText('Waiver, Concession & Settlement')).toBeVisible();
  const reliefFeeHead = page.getByLabel('Fee head (database driven)');
  await reliefFeeHead.selectOption(fixture.feeHeadId);
  await page.getByLabel('Mandatory reason').fill('Browser E2E concession preview only');
  const waiverPreviewPromise = page.waitForResponse((response) =>
    response.url().includes('/api/fees/v2/relief/waivers/preview') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Preview balance' }).click();
  const waiverPreviewResponse = await waiverPreviewPromise;
  expect(waiverPreviewResponse.status()).toBe(200);
  await expect(page.getByText('Requested concession')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit waiver request' })).toBeDisabled();
  await page.getByRole('dialog', { name: 'Waiver and settlement management' }).getByRole('button', { name: 'Close' }).click();
  const sessionSelector = page.getByLabel('Dashboard academic session');
  const nextDashboardPromise = page.waitForResponse((response) => response.url().includes('/api/fees/v2/reports/dashboard') && response.url().includes(fixture.nextSessionId));
  const nextClassificationPromise = page.waitForResponse((response) => response.url().includes('/api/fees/v2/ledger-classification/') && response.url().includes(fixture.nextSessionId));
  await sessionSelector.selectOption(fixture.nextSessionId);
  const nextDashboard = await nextDashboardPromise;
  expect((await nextDashboard.json()).data.studentCount).toBe(0);
  const nextClassification = await nextClassificationPromise;
  expect((await nextClassification.json()).data.ledgerVersion).toBe('MIXED_OR_INVALID');
  await expect(page.getByText(/both blocked for this student\/session/i)).toBeVisible();
  const originalDashboardPromise = page.waitForResponse((response) => response.url().includes('/api/fees/v2/reports/dashboard') && response.url().includes(fixture.sessionId));
  const originalClassificationPromise = page.waitForResponse((response) => response.url().includes('/api/fees/v2/ledger-classification/') && response.url().includes(fixture.sessionId));
  await sessionSelector.selectOption(fixture.sessionId);
  const originalDashboard = await originalDashboardPromise;
  expect((await originalDashboard.json()).data.studentCount).toBe(1);
  const originalClassification = await originalClassificationPromise;
  expect((await originalClassification.json()).data.ledgerVersion).toBe('V2_PAISE');
  await expect(page.getByText('V2 Paise-Based Payment Workspace')).toBeVisible();
  await expect(page.getByText('E2E Tuition Fee', { exact: true })).toBeVisible();
  await expect(page.getByText(fixture.receiptNumber, { exact: true })).toBeVisible();
  const receiptDownloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'PDF' }).first().click();
  const receiptDownload = await receiptDownloadPromise;
  expect(receiptDownload.suggestedFilename()).toContain(fixture.receiptNumber);
  await page.getByRole('button', { name: 'Request reversal' }).first().click();
  const reversalDialog = page.getByRole('dialog', { name: 'Request Payment Reversal' });
  await expect(reversalDialog).toBeVisible();
  await reversalDialog.getByLabel('Reason (required)').fill('Duplicate payment entry for testing');
  const reversalPreviewPromise = page.waitForResponse((response) =>
    response.url().includes('/api/fees/v2/reversals/preview') && response.request().method() === 'POST');
  await reversalDialog.getByRole('button', { name: 'Preview reversal' }).click();
  const reversalPreviewResponse = await reversalPreviewPromise;
  expect(reversalPreviewResponse.status()).toBe(200);
  await expect(reversalDialog.getByRole('button', { name: 'Submit reversal request' })).toBeDisabled();
  await reversalDialog.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: '+ Add Custom Fee' }).click();
  const customDialog = page.getByRole('dialog', { name: 'Add Custom V2 Fee' });
  await customDialog.getByLabel('Description').fill('Browser test materials fee');
  await customDialog.getByLabel('Amount (₹)').fill('25.00');
  await customDialog.getByLabel('Billing period').fill('2026-12');
  await customDialog.getByLabel('Due date').fill('2026-12-25');
  const customPreviewPromise = page.waitForResponse((response) =>
    response.url().includes('/api/fees/v2/custom-fees/preview') && response.request().method() === 'POST');
  await customDialog.getByRole('button', { name: 'Preview' }).click();
  const customPreviewResponse = await customPreviewPromise;
  expect(customPreviewResponse.status()).toBe(200);
  await expect(customDialog.getByText('Preview confirmed by backend')).toBeVisible();
  if (fixture.writeMode) {
    await expect(customDialog.getByRole('button', { name: 'Create fee' })).toBeEnabled();
    const customCreatePromise = page.waitForResponse((response) => response.url().includes('/api/fees/v2/custom-fees') && response.request().method() === 'POST');
    await customDialog.getByRole('button', { name: 'Create fee' }).click();
    const customCreateResponse = await customCreatePromise;
    expect(customCreateResponse.status()).toBe(201);
  } else {
    await expect(customDialog.getByRole('button', { name: 'Create fee' })).toBeDisabled();
  }
  await customDialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Waived Fees' }).click();
  await expect(page.getByText('Fee Activity & Adjustments')).toBeVisible();
  await page.getByRole('button', { name: 'All Activity' }).click();
  await expect(page.getByRole('link', { name: 'Receipt correction / reversal' })).toHaveAttribute('href', '/fees/v2-reversals');
  const csvDownloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export V2 CSV' }).click();
  const csvDownload = await csvDownloadPromise;
  expect(csvDownload.suggestedFilename()).toContain('v2_fee_allocations_');
  await capture(page, 'fee-collection-desktop', 1440, 900);

  const unauthenticated = await request.get(apiBase + '/api/fees/v2/reports/dashboard', {
    params: { academicSessionId: fixture.sessionId },
  });
  expect(unauthenticated.status()).toBe(401);
  const teacher = await request.get(apiBase + '/api/fees/v2/reports/dashboard', {
    params: { academicSessionId: fixture.sessionId },
    headers: { Authorization: 'Bearer ' + fixture.teacherToken },
  });
  expect(teacher.status()).toBe(403);

  for (const viewport of [
    { width: 1366, height: 768 },
    { width: 1024, height: 768 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(150);
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
    }));
    expect(dimensions.document, `horizontal overflow at ${viewport.width}x${viewport.height}`).toBeLessThanOrEqual(viewport.width + 1);
    expect(dimensions.body, `body overflow at ${viewport.width}x${viewport.height}`).toBeLessThanOrEqual(viewport.width + 1);
    await capture(page, 'responsive', viewport.width, viewport.height);
  }
});
