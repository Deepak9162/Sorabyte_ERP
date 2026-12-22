const test = require('node:test');
const assert = require('node:assert/strict');
const router = require('../routes/feePaymentV2Routes');
const { isAdmin } = require('../middleware/auth');

test('V2 payment routes expose preview, collect, history, receipt and reversal endpoints', () => {
  const paths = router.stack.filter((layer) => layer.route).map((layer) => layer.route.path);
  for (const path of [
    '/status', '/ledger-classification/:studentId/:academicSessionId', '/activity/:studentId/:academicSessionId', '/custom-fees/preview', '/custom-fees', '/custom-fees/:studentId/:academicSessionId/:itemKey/cancel', '/ledger/:studentId/:academicSessionId', '/preview', '/collect',
    '/history/:studentId/:academicSessionId', '/payment/:reference',
    '/receipt/:receiptNumber/pdf', '/receipt/:receiptNumber',
    '/reversals', '/reversals/preview', '/reversals/:reversalId/approve', '/reversals/:reversalId/reject',
    '/reports/dashboard', '/reports/collection-summary', '/reports/monthly-collection', '/reports/outstanding', '/reports/allocations',
  ]) assert.ok(paths.includes(path), 'missing V2 payment route ' + path);
  const guards = router.stack.filter((layer) => !layer.route);
  assert.equal(guards.length, 2, 'V2 routes must register authentication and role authorization middleware');
  assert.ok(guards.some((layer) => layer.name === 'protect'));
});

test('V2 payment authorization rejects teachers and permits admins', () => {
  const response = { status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  let teacherPassed = false;
  isAdmin({ user: { role: 'teacher' } }, response, () => { teacherPassed = true; });
  assert.equal(teacherPassed, false);
  assert.equal(response.statusCode, 403);
  let adminPassed = false;
  isAdmin({ user: { role: 'admin' } }, response, () => { adminPassed = true; });
  assert.equal(adminPassed, true);
});
