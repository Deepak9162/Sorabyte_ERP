const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const AcademicSession = require('../models/AcademicSession');
const FeeHead = require('../models/FeeHead');
const FeeStructure = require('../models/FeeStructure');
const StudentFeeAssignment = require('../models/StudentFeeAssignment');
const TransportFeeAssignment = require('../models/TransportFeeAssignment');
const { makePeriods, selectUnbilledItems, withCurrentBillingStatuses } = require('../services/financialSetupService');

const id = () => new mongoose.Types.ObjectId();

test('academic session enforces valid dates and only one-active-session index', async () => {
  const session = new AcademicSession({
    instituteKey: 'test', sessionName: 'Test Session', startDate: new Date('2026-04-01'),
    endDate: new Date('2027-03-31'), isActive: false, status: 'PLANNED',
  });
  await session.validate();
  assert.ok(AcademicSession.schema.indexes().some(([keys, options]) => options.name === 'uq_one_active_session_per_institute' && keys.isActive === 1));
  session.endDate = new Date('2026-03-31');
  await assert.rejects(session.validate(), /end date must be after start date/i);
});

test('fee head enforces unique institute code index and supported configuration', async () => {
  const head = new FeeHead({ instituteKey: 'test', name: 'Tuition', code: 'TUI', category: 'TUITION', frequency: 'RECURRING' });
  await head.validate();
  assert.ok(FeeHead.schema.indexes().some(([keys, options]) => options.name === 'uq_fee_head_code_per_institute' && keys.code === 1));
});

test('fee structure validates integer paise and installment totals', async () => {
  const structure = new FeeStructure({
    instituteKey: 'test', academicSession: id(), class: id(), feeHead: id(),
    amountPaise: 10000, frequency: 'CUSTOM', effectiveFrom: new Date('2026-04-01'),
    installments: [
      { name: 'First', amountPaise: 5000, dueDate: new Date('2026-04-10'), sequence: 1 },
      { name: 'Second', amountPaise: 5000, dueDate: new Date('2026-10-10'), sequence: 2 },
    ],
  });
  await structure.validate();
  structure.amountPaise = 100.5;
  await assert.rejects(structure.validate());
  const missingInstallments = new FeeStructure({ instituteKey: 'test', academicSession: id(), class: id(), feeHead: id(), amountPaise: 10000, frequency: 'CUSTOM', effectiveFrom: new Date('2026-04-01') });
  await assert.rejects(missingInstallments.validate(), /at least one installment/i);
});

test('student assignment requires valid paise and approved full concession snapshot', async () => {
  const assignment = new StudentFeeAssignment({
    instituteKey: 'test', student: id(), academicSession: id(), class: id(), feeStructure: id(), feeHead: id(),
    assignedAmountPaise: 25000, effectiveFrom: new Date('2026-04-01'),
    concession: { type: 'FULL', percentage: 100, reason: 'Approved', approvedBy: id(), approvedAt: new Date() },
  });
  await assignment.validate();
  assignment.assignedAmountPaise = -1;
  await assert.rejects(assignment.validate());
});

test('transport assignment requires integer paise and keeps a session/student version', async () => {
  const transport = new TransportFeeAssignment({
    instituteKey: 'test', student: id(), academicSession: id(), class: id(), feeHead: id(),
    isEnabled: true, amountPaise: 45000, effectiveFrom: new Date('2026-04-01'), snapshot: { amountPaise: 45000 },
  });
  await transport.validate();
  transport.amountPaise = 1.2;
  await assert.rejects(transport.validate());
  assert.ok(TransportFeeAssignment.schema.indexes().some(([keys, options]) => options.name === 'uq_active_transport_assignment'));
});

test('monthly billing periods follow session cycle and mid-session admission date', () => {
  const session = { startDate: new Date('2026-04-01'), endDate: new Date('2027-03-31'), billingConfig: { cycleStartMonth: 4, dueDateDay: 10 } };
  const structure = { amountPaise: 25000, frequency: 'MONTHLY', dueDate: null, installments: [] };
  const full = makePeriods(structure, session, session.startDate, null);
  assert.equal(full.length, 12);
  assert.equal(full[0].key, '2026-04');
  assert.equal(full[11].key, '2027-03');
  const midYear = makePeriods(structure, session, new Date('2026-11-15'), new Date('2026-11-15'));
  assert.equal(midYear.length, 5);
  assert.equal(midYear[0].key, '2026-11');
  const quarterly = makePeriods({ amountPaise: 75000, frequency: 'QUARTERLY', dueDate: null, installments: [] }, session, new Date('2026-11-15'), new Date('2026-11-15'));
  assert.equal(quarterly[0].key, '2027-01-2027-03');
});

test('quarterly, half-yearly and yearly billing periods follow the configured session cycle', () => {
  const session = {
    startDate: new Date('2026-04-01T00:00:00.000Z'),
    endDate: new Date('2027-03-31T23:59:59.999Z'),
    billingConfig: { cycleStartMonth: 4, dueDateDay: 10 },
  };
  const halfYearly = makePeriods({ amountPaise: 60000, frequency: 'HALF_YEARLY', dueDate: null, installments: [] }, session, session.startDate, session.startDate);
  assert.equal(halfYearly.length, 2);
  assert.deepEqual(halfYearly.map((period) => period.key), ['2026-04-2026-09', '2026-10-2027-03']);
  const yearly = makePeriods({ amountPaise: 120000, frequency: 'YEARLY', dueDate: null, installments: [] }, session, session.startDate, session.startDate);
  assert.equal(yearly.length, 1);
  assert.equal(yearly[0].key, 'ONCE');
});

test('UTC end-of-day session boundaries do not generate an extra local-time billing month', () => {
  const session = {
    startDate: new Date('2026-04-01T00:00:00.000Z'),
    endDate: new Date('2027-03-31T23:59:59.999Z'),
    billingConfig: { cycleStartMonth: 4, dueDateDay: 10 },
  };
  const periods = makePeriods(
    { amountPaise: 12000, frequency: 'MONTHLY', dueDate: null, installments: [] },
    session,
    session.startDate,
    session.startDate,
  );
  assert.equal(periods.length, 12);
  assert.equal(periods[0].key, '2026-04');
  assert.equal(periods.at(-1).key, '2027-03');
  assert.ok(!periods.some((period) => period.key === '2027-04'));
});

test('custom installments and one-time fees produce deterministic billing keys', () => {
  const session = { startDate: new Date('2026-04-01'), endDate: new Date('2027-03-31'), billingConfig: { cycleStartMonth: 4, dueDateDay: 10 } };
  const custom = makePeriods({
    amountPaise: 10000, frequency: 'CUSTOM',
    installments: [
      { name: 'I', amountPaise: 5000, dueDate: new Date('2026-06-10'), sequence: 1 },
      { name: 'II', amountPaise: 5000, dueDate: new Date('2026-12-10'), sequence: 2 },
    ],
  }, session, session.startDate, null);
  assert.deepEqual(custom.map((p) => p.key), ['INST-1', 'INST-2']);
  const once = makePeriods({ amountPaise: 30000, frequency: 'ONE_TIME', dueDate: new Date('2026-05-01'), installments: [] }, session, session.startDate, null);
  assert.equal(once.length, 1);
  assert.equal(once[0].key, 'ONCE');
});

test('upcoming billing items become UNPAID when their due date passes', () => {
  const ledger = { feeItems: [
    { itemKey: 'x', billingStatus: 'UPCOMING', dueDate: new Date('2026-04-10'), paidAmountPaise: 0, waivedAmountPaise: 0, outstandingAmountPaise: 100 },
    { itemKey: 'y', billingStatus: 'UNPAID', dueDate: new Date('2026-04-20'), paidAmountPaise: 50, waivedAmountPaise: 0, outstandingAmountPaise: 50 },
    { itemKey: 'z', billingStatus: 'UNPAID', dueDate: new Date('2026-04-20'), paidAmountPaise: 100, waivedAmountPaise: 0, outstandingAmountPaise: 0 },
    { itemKey: 'w', billingStatus: 'UNPAID', dueDate: new Date('2026-04-20'), paidAmountPaise: 0, waivedAmountPaise: 100, outstandingAmountPaise: 0 },
  ] };
  const result = withCurrentBillingStatuses(ledger, new Date('2026-04-11'));
  assert.deepEqual(result.feeItems.map((item) => item.billingStatus), ['UNPAID', 'PARTIAL', 'PAID', 'WAIVED']);
  assert.equal(ledger.feeItems[0].billingStatus, 'UPCOMING');
});

test('billing generator excludes overlapping already-billed periods when frequency changes', () => {
  const feeHead = id();
  const existing = [{ feeHead, billingMonth: '2026-04', snapshot: { coverageMonths: ['2026-04'] } }];
  const candidates = [
    { feeHead, itemKey: String(feeHead) + ':2026-04-2026-06', billingMonth: '2026-04-2026-06', snapshot: { coverageMonths: ['2026-04', '2026-05', '2026-06'] } },
    { feeHead, itemKey: String(feeHead) + ':2026-07-2026-09', billingMonth: '2026-07-2026-09', snapshot: { coverageMonths: ['2026-07', '2026-08', '2026-09'] } },
  ];
  const selected = selectUnbilledItems(candidates, existing);
  assert.equal(selected.length, 1);
  assert.equal(selected[0].billingMonth, '2026-07-2026-09');
});
