/**
 * Automated Verification Suite — Student Fee Calculation & Reconciliation Rules
 * Pure integer-paise math & policy checks (zero production DB writes).
 */
const assert = require('assert');

const toPaise = (rupees) => {
  const num = Number(rupees);
  if (!Number.isFinite(num)) throw new Error(`Invalid money amount: ${rupees}`);
  return Math.round(num * 100);
};
const toRupees = (paise) => paise / 100;

function calculatePeriodCharges({ classFee, transportActive, transportRate = 0, customFees = [], openingBackDue = 0 }) {
  if (classFee === undefined || classFee === null) {
    throw new Error('Missing required class fee schedule');
  }
  const classP = toPaise(classFee);
  if (classP < 0) throw new Error('Class fee cannot be negative');

  const transportP = transportActive ? toPaise(transportRate) : 0;
  const customP = customFees.reduce((sum, item) => sum + toPaise(item.amount || 0), 0);
  const backDueP = toPaise(openingBackDue);

  const currentChargesP = classP + transportP + customP;
  const totalPayableP = currentChargesP + backDueP;

  return {
    classFee: toRupees(classP),
    transport: toRupees(transportP),
    customFee: toRupees(customP),
    backDue: toRupees(backDueP),
    currentCharges: toRupees(currentChargesP),
    totalPayable: toRupees(totalPayableP),
  };
}

function allocateOldestFirst(lines, paymentAmount) {
  let pool = toPaise(paymentAmount);
  if (pool < 0) throw new Error('Negative payment amount rejected');

  const allocated = lines.map((line) => {
    const remainingP = Math.max(0, toPaise(line.amount) - toPaise(line.paid || 0));
    const appliedP = Math.min(remainingP, pool);
    pool -= appliedP;
    const afterPaidP = toPaise(line.paid || 0) + appliedP;
    return {
      ...line,
      applied: toRupees(appliedP),
      paid: toRupees(afterPaidP),
      remaining: toRupees(Math.max(0, toPaise(line.amount) - afterPaidP)),
    };
  });

  return {
    lines: allocated,
    unappliedCredit: toRupees(pool),
  };
}

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

test('Class 1 example totals 1,300 (A=1,000, B=300)', () => {
  const a = calculatePeriodCharges({
    classFee: 300,
    transportActive: true,
    transportRate: 400,
    customFees: [{ name: 'Custom', amount: 200 }],
    openingBackDue: 100,
  });
  const b = calculatePeriodCharges({
    classFee: 300,
    transportActive: false,
    transportRate: 400, // ignored because transportActive is false
    customFees: [],
    openingBackDue: 0,
  });
  assert.strictEqual(a.totalPayable, 1000);
  assert.strictEqual(b.transport, 0);
  assert.strictEqual(b.totalPayable, 300);
  assert.strictEqual(a.totalPayable + b.totalPayable, 1300);
});

test('Class 2 example totals 1,400 (C=800, D=600)', () => {
  const c = calculatePeriodCharges({
    classFee: 500,
    transportActive: true,
    transportRate: 200,
    customFees: [],
    openingBackDue: 100,
  });
  const d = calculatePeriodCharges({
    classFee: 500,
    transportActive: false,
    customFees: [{ name: 'Activity', amount: 100 }],
    openingBackDue: 0,
  });
  assert.strictEqual(c.totalPayable, 800);
  assert.strictEqual(d.totalPayable, 600);
  assert.strictEqual(c.totalPayable + d.totalPayable, 1400);
});

test('Worked reconciliation: Jan 700 - 600 = 100; Feb 800 -> opening 900 -> pay 150 -> 750 remaining', () => {
  const jan = calculatePeriodCharges({ classFee: 300, transportActive: true, transportRate: 400 });
  assert.strictEqual(jan.currentCharges, 700);

  const afterJanPay = allocateOldestFirst([{ period: 'Jan', amount: 700, paid: 0 }], 600);
  const janBackDue = afterJanPay.lines[0].remaining;
  assert.strictEqual(janBackDue, 100);

  const feb = calculatePeriodCharges({
    classFee: 350,
    transportActive: true,
    transportRate: 450,
    openingBackDue: janBackDue,
  });
  assert.strictEqual(feb.currentCharges, 800);
  assert.strictEqual(feb.totalPayable, 900);

  // Opening figure stays immutable; payment allocated oldest-first
  const afterFebPay = allocateOldestFirst(
    [
      { period: 'Jan', amount: 700, paid: 600 },
      { period: 'Feb', amount: 800, paid: 0 },
    ],
    150
  );
  assert.strictEqual(afterFebPay.lines[0].remaining, 0);
  assert.strictEqual(afterFebPay.lines[1].paid, 50);
  assert.strictEqual(afterFebPay.lines[1].remaining, 750);
  assert.strictEqual(feb.totalPayable, 900);
});

test('Explicit zero class fee works; missing class fee throws configuration error', () => {
  const zeroClass = calculatePeriodCharges({ classFee: 0, transportActive: false });
  assert.strictEqual(zeroClass.totalPayable, 0);
  assert.throws(
    () => calculatePeriodCharges({ classFee: undefined, transportActive: false }),
    /Missing required class fee schedule/
  );
});

test('Decimal precision reconciles cleanly via integer paise (no floating-point drift)', () => {
  const res = allocateOldestFirst(
    [
      { period: 'Apr', amount: 0.1, paid: 0 },
      { period: 'May', amount: 0.2, paid: 0 },
    ],
    0.3
  );
  assert.strictEqual(res.lines[0].remaining, 0);
  assert.strictEqual(res.lines[1].remaining, 0);
  assert.strictEqual(res.unappliedCredit, 0);
});

test('Negative payment amounts are rejected', () => {
  assert.throws(
    () => allocateOldestFirst([{ period: 'Jan', amount: 500, paid: 0 }], -50),
    /Negative payment amount rejected/
  );
});

console.log(`\nALL ${passed} FEE CALCULATION CHECKS PASSED`);
