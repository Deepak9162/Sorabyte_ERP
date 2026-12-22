const test = require('node:test');
const assert = require('node:assert/strict');
const controller = require('../controllers/feePaymentV2Controller');
const service = require('../services/feePaymentV2Service');

const invoke = async (query) => {
  const response = { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  let nextError = null;
  await controller.findPaymentByReference({ params: { reference: 'V2-TEST-REF' }, query, user: { _id: 'test-admin', instituteKey: 'default', role: 'admin' } }, response, (error) => { nextError = error; });
  if (nextError) throw nextError;
  return response;
};

test('V2 reversal lookup explicitly rejects legacy class query values including class=v2', async () => {
  const response = await invoke({ class: 'v2' });
  assert.equal(response.statusCode, 400);
  assert.match(response.body.message, /does not accept a payment class/);
});

test('V2 reversal lookup rejects non-canonical ledger versions', async () => {
  const response = await invoke({ ledgerVersion: 'v2' });
  assert.equal(response.statusCode, 400);
  assert.match(response.body.message, /requires V2_PAISE/);
});

test('V2 reversal lookup accepts the canonical ledger version and delegates reference lookup', async () => {
  const original = service.findPaymentByReference;
  let called = null;
  service.findPaymentByReference = async (reference, user) => { called = { reference, user }; return { transaction: { _id: 'synthetic-v2-payment' } }; };
  try {
    const response = await invoke({ ledgerVersion: 'V2_PAISE' });
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.data.transaction._id, 'synthetic-v2-payment');
    assert.equal(called.reference, 'V2-TEST-REF');
  } finally { service.findPaymentByReference = original; }
});

test('V2 reversal lookup continues to accept the current frontend contract without a class query', async () => {
  const original = service.findPaymentByReference;
  service.findPaymentByReference = async (reference) => ({ transaction: { transactionId: reference } });
  try {
    const response = await invoke({});
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.data.transaction.transactionId, 'V2-TEST-REF');
  } finally { service.findPaymentByReference = original; }
});
