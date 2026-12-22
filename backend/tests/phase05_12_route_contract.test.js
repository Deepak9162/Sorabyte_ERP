const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const setup = require('../routes/financeSetupRoutes');
const authority = require('../routes/billingAuthorityRoutes');
const payments = require('../routes/feePaymentV2Routes');
const { isAdmin } = require('../middleware/auth');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const routePaths = (router) => router.stack.filter((layer) => layer.route).map((layer) => layer.route.path);

test('normal Express server mounts Finance Setup and Billing Authority at the exact frontend API prefixes', () => {
  assert.match(source, /app\.use\(['"]\/api\/finance-setup['"],\s*financeSetupRoutes\)/);
  assert.match(source, /app\.use\(['"]\/api\/finance\/billing-authority['"],\s*billingAuthorityRoutes\)/);
  assert.ok(routePaths(setup).includes('/fee-heads'));
  assert.ok(setup.stack.some((layer) => layer.route?.path === '/fee-heads' && layer.route.methods.get));
  assert.ok(setup.stack.some((layer) => layer.route?.path === '/fee-heads' && layer.route.methods.post));
  assert.ok(routePaths(authority).includes('/overview'));
  for (const route of ['/eligibility/preview','/transition/preview','/transition','/history','/legacy/register/preview','/legacy/register']) assert.ok(routePaths(authority).includes(route), `missing ${route}`);
});

test('V2 payment lookup is a reference path and ledger-version scoped, not a payment-class query', () => {
  assert.match(source, /app\.use\(['"]\/api\/fees\/v2['"],\s*feePaymentV2Routes\)/);
  assert.ok(routePaths(payments).includes('/payment/:reference'));
  assert.ok(routePaths(payments).includes('/reports/dashboard'), 'V2 dashboard must be mounted under the existing authenticated V2 reports router');
  const service = fs.readFileSync(path.join(root,'services','feePaymentV2Service.js'),'utf8');
  const start = service.indexOf('const findPaymentByReference =');
  const end = service.indexOf('const previewReversal =',start);
  const lookup = service.slice(start,end);
  assert.match(lookup,/financialSchemaVersion:\s*2/);
  assert.match(lookup,/amountUnit:\s*'PAISE'/);
  assert.match(lookup,/ledgerVersion !== 'V2_PAISE'/);
  assert.doesNotMatch(lookup,/query\.class|class:\s*['"]v2['"]/i);
});

test('Finance Setup and Billing Authority retain authentication and admin guards', () => {
  for (const router of [setup,authority,payments]) {
    const names=router.stack.filter(layer=>!layer.route).map(layer=>layer.name);
    assert.ok(names.includes('protect'));
    const guards = router.stack.filter(layer => !layer.route);
    assert.equal(guards.length, 2);
    assert.equal(guards[1].handle, isAdmin);
  }
});
