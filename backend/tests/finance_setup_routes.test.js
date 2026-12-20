const test = require('node:test');
const assert = require('node:assert/strict');
const router = require('../routes/financeSetupRoutes');

test('finance setup API registers admin-protected session, configuration, assignment and ledger routes', () => {
  const middlewareNames = router.stack.filter((layer) => !layer.route).map((layer) => layer.name);
  assert.ok(middlewareNames.includes('protect'));
  assert.equal(middlewareNames.length, 2, 'both authentication and admin authorization middleware must be registered');
  const paths = router.stack.filter((layer) => layer.route).map((layer) => layer.route.path);
  for (const path of [
    '/sessions', '/sessions/:sessionId/activate', '/fee-heads', '/structures',
    '/assignments', '/assignments/bulk', '/transport', '/billing/preview',
    '/billing/generate', '/ledger/student/:studentId/session/:sessionId',
    '/ledger/class/:classId/session/:sessionId',
  ]) assert.ok(paths.includes(path), 'missing route ' + path);

  const { isAdmin } = require('../middleware/auth');
  const response = {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  let teacherPassed = false;
  isAdmin({ user: { role: 'teacher' } }, response, () => { teacherPassed = true; });
  assert.equal(teacherPassed, false);
  assert.equal(response.statusCode, 403);
  let adminPassed = false;
  isAdmin({ user: { role: 'admin' } }, response, () => { adminPassed = true; });
  assert.equal(adminPassed, true);
});
