const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const PaymentReversal = require('../models/PaymentReversal');
require('../models/FeeTransaction');
const FeeTransaction = mongoose.model('FeeTransaction');

test('reversal amount above the original payment is a conflict, not an internal server error', async () => {
  const originalFindById = FeeTransaction.findById;
  const originalAggregate = PaymentReversal.aggregate;
  FeeTransaction.findById = () => ({ lean: async () => ({ _id: new mongoose.Types.ObjectId(), amountPaise: 10000 }) });
  PaymentReversal.aggregate = () => Promise.resolve([{ total: 10000 }]);
  try {
    await assert.rejects(
      PaymentReversal.assertWithinOriginalPayment(new mongoose.Types.ObjectId(), 1),
      (error) => error.statusCode === 409 && error.code === 'REVERSAL_LIMIT_EXCEEDED',
    );
  } finally {
    FeeTransaction.findById = originalFindById;
    PaymentReversal.aggregate = originalAggregate;
  }
});

test('reversal amount validator returns 400 for non-positive or unsafe paise', async () => {
  await assert.rejects(
    PaymentReversal.assertWithinOriginalPayment(new mongoose.Types.ObjectId(), 0),
    (error) => error.statusCode === 400 && error.code === 'INVALID_REVERSAL_AMOUNT',
  );
});
