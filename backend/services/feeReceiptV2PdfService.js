const PDFDocument = require('pdfkit');
const path = require('path');
const fs = require('fs');
const FeeTransaction = require('../models/FeeTransaction');
const PaymentAllocation = require('../models/PaymentAllocation');
const InstituteSettings = require('../models/InstituteSettings');
const FinancialLedgerIdentity = require('../models/FinancialLedgerIdentity');
const { assertPaise, paiseToRupees } = require('../utils/money');

const rupees = (value) => {
  try { assertPaise(value, 'receipt amount'); } catch {
    throw Object.assign(new Error('Receipt contains an invalid paise amount'), { statusCode: 409 });
  }
  const [whole, fraction] = paiseToRupees(value).split('.');
  return 'Rs. ' + BigInt(whole).toLocaleString('en-IN') + '.' + fraction;
};

const buildReceiptPdf = async (receiptNumber, user) => {
  const number = String(receiptNumber || '').trim();
  if (!number || number.length > 80 || /[\\/\\\\\x00-\x1f]/.test(number)) {
    throw Object.assign(new Error('Invalid receipt number'), { statusCode: 400 });
  }
  const transaction = await FeeTransaction.findOne({
    receiptNumber: number, type: 'V2_FEE_COLLECTION', financialSchemaVersion: 2, amountUnit: 'PAISE',
    status: 'Paid', ledgerIdentity: { $ne: null },
  }).lean();
  if (!transaction) throw Object.assign(new Error('Successful V2 receipt not found'), { statusCode: 404 });
  const identity = await FinancialLedgerIdentity.findOne({
    _id: transaction.ledgerIdentity, ledgerVersion: 'V2_PAISE', ledgerModel: 'FeeLedgerV2',
  }).select('instituteKey student academicSession').lean();
  if (!identity || String(identity.student) !== String(transaction.student) || String(identity.academicSession) !== String(transaction.academicSession)) {
    throw Object.assign(new Error('Receipt ledger identity is invalid'), { statusCode: 409 });
  }
  if (String(user?.instituteKey || 'default') !== String(identity.instituteKey)) {
    throw Object.assign(new Error('Receipt is outside the authorized institute'), { statusCode: 403 });
  }

  const allocations = await PaymentAllocation.find({
    paymentTransaction: transaction._id,
    ledgerIdentity: transaction.ledgerIdentity,
    ledgerVersion: 'V2_PAISE',
    status: 'ALLOCATED',
    reversalOf: null,
  }).populate('feeHead', 'name code').sort({ allocatedAt: 1, _id: 1 }).lean();

  const total = allocations.reduce((sum, item) => {
    if (!Number.isSafeInteger(item.allocatedAmountPaise) || item.allocatedAmountPaise <= 0 || !Number.isSafeInteger(sum + item.allocatedAmountPaise)) {
      throw Object.assign(new Error('Receipt allocations contain invalid paise values'), { statusCode: 409 });
    }
    return sum + item.allocatedAmountPaise;
  }, 0);
  if (!allocations.length || total !== transaction.amountPaise) {
    throw Object.assign(new Error('Receipt amount does not reconcile with successful allocations'), { statusCode: 409 });
  }

  const snapshot = transaction.receiptSnapshot;
  if (!snapshot || !snapshot.student?.name || !snapshot.academicSession?.name ||
      snapshot.amountPaise !== transaction.amountPaise || snapshot.paymentMethod !== transaction.paymentMode ||
      !Array.isArray(snapshot.allocationItems) || !snapshot.allocationItems.length) {
    throw Object.assign(new Error('Immutable receipt snapshot is incomplete or inconsistent'), { statusCode: 409 });
  }
  const snapshotTotal = snapshot.allocationItems.reduce((sum, item) => {
    if (!Number.isSafeInteger(item.amountPaise) || item.amountPaise <= 0 || !Number.isSafeInteger(sum + item.amountPaise)) {
      throw Object.assign(new Error('Receipt snapshot contains invalid allocation amounts'), { statusCode: 409 });
    }
    return sum + item.amountPaise;
  }, 0);
  const snapshotByKey = new Map(snapshot.allocationItems.map((item) => [String(item.itemKey), item]));
  if (snapshotTotal !== transaction.amountPaise || snapshotByKey.size !== allocations.length ||
      allocations.some((item) => snapshotByKey.get(String(item.feeItemKey))?.amountPaise !== item.allocatedAmountPaise)) {
    throw Object.assign(new Error('Immutable receipt snapshot does not match successful allocations'), { statusCode: 409 });
  }

  const settings = await InstituteSettings.findOne().lean().catch(() => null);
  const doc = new PDFDocument({ size: 'A4', margin: 42, info: { Title: 'V2 Fee Receipt ' + number, Author: settings?.schoolName || 'School ERP', Subject: 'V2 fee payment receipt' } });
  const unicodeFontPath = path.join(__dirname, '../assets/Devanagari.ttf');
  const hasUnicodeFont = fs.existsSync(unicodeFontPath);
  if (hasUnicodeFont) doc.registerFont('SchoolUnicode', unicodeFontPath);
  const unicodeText = (value, options = {}) => {
    const text = String(value || '—');
    if (/[^\\x00-\\x7F]/.test(text)) {
      if (!hasUnicodeFont) throw Object.assign(new Error('Unicode receipt font is unavailable'), { statusCode: 503 });
      doc.font('SchoolUnicode').text(text, options);
    } else {
      doc.font('Helvetica').text(text, options);
    }
  };
  const chunks = [];
  const bufferPromise = new Promise((resolve, reject) => {
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const line = (label, value) => { doc.font('Helvetica-Bold').text(label, { continued: true }); unicodeText(' ' + (value || '—')); };

  doc.fontSize(17);
  unicodeText(settings?.schoolName || 'School', { align: 'center' });
  if (settings?.address) { doc.fontSize(9); unicodeText(settings.address, { align: 'center' }); }
  const contacts = [settings?.phone, settings?.email].filter(Boolean).join(' | ');
  if (contacts) doc.fontSize(9).text(contacts, { align: 'center' });
  doc.moveDown().fontSize(14).font('Helvetica-Bold').text('FEE PAYMENT RECEIPT', { align: 'center' });
  doc.moveDown(0.7).fontSize(10);
  line('Receipt No:', number);
  line('Receipt Date:', transaction.paymentDate ? new Date(transaction.paymentDate).toLocaleString('en-IN') : '—');
  line('Student:', snapshot.student.name);
  line('Admission No:', snapshot.student.admissionNumber || '—');
  line('Class:', snapshot.student.className || '—');
  line('Academic Session:', snapshot.academicSession.name);
  line('Payment Reference:', transaction.transactionId || '—');
  line('Payment Method:', transaction.paymentMode || snapshot.paymentMethod);
  line('Payment Status:', transaction.status);
  doc.moveDown().font('Helvetica-Bold').text('Fee particulars');
  const startY = doc.y + 8;
  const cols = { particular: 42, period: 205, amount: 320, discount: 405, paid: 500 };
  doc.fontSize(7.5).font('Helvetica-Bold');
  doc.text('PARTICULAR', cols.particular, startY);
  doc.text('MONTH', cols.period, startY);
  doc.text('AMOUNT', cols.amount, startY, { width: 75, align: 'right' });
  doc.text('DISCOUNT / WAIVER', cols.discount - 12, startY, { width: 80, align: 'right' });
  doc.text('PAID', cols.paid, startY, { width: 53, align: 'right' });
  doc.moveTo(42, startY + 16).lineTo(553, startY + 16).stroke();
  let y = startY + 23;
  let discountTotalPaise = 0;
  let waiverTotalPaise = 0;
  let remainingSelectedPaise = 0;
  for (const allocation of allocations) {
    if (y > 720) { doc.addPage(); y = 48; }
    doc.fontSize(8).font('Helvetica');
    const itemSnapshot = snapshotByKey.get(String(allocation.feeItemKey));
    const description = String(itemSnapshot?.description || allocation.feeHead?.name || allocation.feeHead?.code || 'Fee');
    const label = description + (itemSnapshot?.isBackDue ? ' (Back Due)' : '');
    const discount = Number(itemSnapshot?.discountPaise || 0);
    const waiver = Number(itemSnapshot?.waivedAmountPaise || 0);
    discountTotalPaise += discount;
    waiverTotalPaise += waiver;
    remainingSelectedPaise += Math.max(0, Number(itemSnapshot?.outstandingBeforePaymentPaise ?? allocation.payableAmountPaise ?? allocation.allocatedAmountPaise) - allocation.allocatedAmountPaise);
    unicodeText(label, { x: cols.particular, y, width: 155 });
    doc.text(allocation.billingMonth || itemSnapshot?.billingMonth || '—', cols.period, y, { width: 105 });
    doc.text(rupees(itemSnapshot?.originalAmountPaise ?? allocation.originalAmountPaise ?? allocation.allocatedAmountPaise), cols.amount, y, { width: 75, align: 'right' });
    doc.text(rupees(discount + waiver), cols.discount - 12, y, { width: 80, align: 'right' });
    doc.font('Helvetica-Bold').text(rupees(allocation.allocatedAmountPaise), cols.paid, y, { width: 53, align: 'right' });
    y += 22;
  }
  doc.moveTo(42, y).lineTo(553, y).stroke();
  const summary = [
    ['Discount Total', discountTotalPaise],
    ['Waiver Total', waiverTotalPaise],
    ['PAID AMOUNT', total],
    ['Remaining on selected items', remainingSelectedPaise],
  ];
  y += 10;
  for (const [label, value] of summary) {
    doc.font('Helvetica-Bold').fontSize(label === 'PAID AMOUNT' ? 10 : 8.5).text(label, 340, y, { width: 125 });
    doc.text(rupees(value), 465, y, { width: 88, align: 'right' });
    y += label === 'PAID AMOUNT' ? 20 : 16;
  }
  doc.y = y + 8;  doc.moveDown(4).font('Helvetica').fontSize(8).text('This receipt records the successful V2 payment and its fee allocations.', { align: 'center' });
  doc.end();
  return { buffer: await bufferPromise, receiptNumber: number };
};

module.exports = { buildReceiptPdf, rupees };
