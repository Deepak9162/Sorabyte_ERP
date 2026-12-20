const test = require('node:test');
const assert = require('node:assert/strict');
const router = require('../routes/feeReliefV2Routes');
const { protect, isAdmin } = require('../middleware/auth');

test('fee relief routes are authenticated and admin restricted', () => {
  const middleware = router.stack.filter((layer) => !layer.route);
  assert.equal(middleware[0].handle, protect);
  assert.equal(middleware[1].handle, isAdmin);
  const paths = router.stack.filter((layer) => layer.route).map((layer) => layer.route.path);
  for (const path of [
    '/status', '/waivers/preview', '/waivers', '/waivers/:waiverId',
    '/waivers/:waiverId/submit', '/waivers/:waiverId/approve', '/waivers/:waiverId/reject', '/waivers/:waiverId/cancel',
    '/students/:studentId/history', '/reports', '/settlements', '/settlements/:settlementId/submit', '/settlements/:settlementId/approve',
    '/settlements/:settlementId/reject', '/settlements/:settlementId/cancel', '/adjustments',
  ]) assert.ok(paths.includes(path), 'missing fee relief route ' + path);
});
