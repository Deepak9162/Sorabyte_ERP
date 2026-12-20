const FeeWaiver = require('../models/FeeWaiver');
const FeeLedger = require('../models/FeeLedger');
const Student = require('../models/Student');
const Class = require('../models/Class');

const roundMoney = (value) => Math.round((Number(value) || 0) * 100) / 100;

const getPaidFeeAmount = (ledger) => {
  if (!ledger) return 0;
  const monthlyPaid = (ledger.monthlyFees || []).reduce((sum, month) => sum + Math.max(0, Number(month.paidAmount) || 0) + Math.max(0, Number(month.transportPaidAmount) || 0), 0);
  const customPaid = (ledger.customFees || []).reduce((sum, fee) => sum + Math.max(0, Number(fee.paidAmount) || 0), 0);
  return roundMoney(monthlyPaid + customPaid);
};

const getApplicableFeeSnapshot = async (student, academicYear, preloaded = {}) => {
  const [classDoc, ledger] = await Promise.all([
    preloaded.classDoc !== undefined
      ? Promise.resolve(preloaded.classDoc)
      : ((student.class?._id || student.class) ? Class.findById(student.class?._id || student.class).select('name tuitionFee').lean() : Class.findOne({ name: student.className }).select('name tuitionFee').lean()),
    preloaded.ledger !== undefined
      ? Promise.resolve(preloaded.ledger)
      : FeeLedger.findOne({ studentId: student._id, academicYear, financialSchemaVersion: { $ne: 2 }, amountUnit: { $ne: 'PAISE' } }).lean(),
  ]);

  const monthlyFees = Array.isArray(ledger?.monthlyFees) ? ledger.monthlyFees : [];
  const applicableMonths = monthlyFees.length
    ? monthlyFees.filter((month) => month.status !== 'EXEMPTED').length
    : 12;
  const tuitionBase = Math.max(0, Number(classDoc?.tuitionFee) || 0);
  const tuitionDiscount = Math.min(100, Math.max(0, Number(student.discountPercentage) || 0));
  const tuitionAmount = roundMoney(monthlyFees.length
    ? monthlyFees.reduce((sum, month) => sum + (month.status === 'EXEMPTED' ? 0 : Math.max(0, Number(month.amount) || 0)), 0)
    : tuitionBase * applicableMonths * (1 - tuitionDiscount / 100));
  const transportAmount = student.transportMode === 'School Bus'
    ? roundMoney(monthlyFees.length
      ? monthlyFees.reduce((sum, month) => sum + (month.transportStatus === 'EXEMPTED' ? 0 : Math.max(0, Number(month.transportAmount) || 0)), 0)
      : Math.max(0, Number(student.transportFee) || 0) * applicableMonths)
    : 0;
  const customAmount = (ledger?.customFees || []).reduce((sum, fee) => sum + Math.max(0, Number(fee.amount) || 0), 0);

  const feeHeads = [];
  if (tuitionAmount > 0) feeHeads.push('tuition');
  if (transportAmount > 0) feeHeads.push('transport');
  if (customAmount > 0) feeHeads.push('customFees');

  const originalFeeAmount = roundMoney(tuitionAmount + transportAmount + customAmount);
  return {
    feeHeads,
    originalFeeAmount,
    waivedAmount: originalFeeAmount,
    payableAmount: 0,
    className: classDoc?.name || student.className || 'N/A',
    section: student.section || 'N/A',
    ledger,
  };
};

const getActiveFullWaivers = async ({ academicYear, page, limit, search } = {}) => {
  const now = new Date();
  const query = {
    amountUnit: { $ne: 'PAISE' },
    academicYear,
    status: 'Active',
    percentage: 100,
    effectiveFrom: { $lte: now },
    $and: [
      { $or: [{ waiverType: 'FULL' }, { waiverType: { $exists: false } }] },
      { $or: [{ effectiveUntil: null }, { effectiveUntil: { $gte: now } }] },
    ],
  };

  const waivers = await FeeWaiver.find(query)
    .populate({ path: 'studentId', select: 'fullName admissionNumber className section fatherName emergencyContact phone session status transportMode transportFee discountPercentage class', populate: { path: 'class', select: 'name tuitionFee' } })
    .sort({ createdAt: -1 })
    .lean();

  const studentIds = [...new Set(waivers.map((waiver) => waiver.studentId?._id?.toString()).filter(Boolean))];
  const ledgers = await FeeLedger.find({ studentId: { $in: studentIds }, academicYear, financialSchemaVersion: { $ne: 2 }, amountUnit: { $ne: 'PAISE' } }).lean();
  const ledgerMap = new Map(ledgers.map((ledger) => [ledger.studentId.toString(), ledger]));

  const rows = [];
  for (const waiver of waivers) {
    const student = waiver.studentId;
    if (!student || student.status !== 'Active' || student.session !== academicYear) continue;
    if (search) {
      const haystack = [student.fullName, student.admissionNumber, student.className, student.fatherName, student.emergencyContact, student.phone].join(' ').toLowerCase();
      if (!haystack.includes(search.toLowerCase())) continue;
    }

    const snapshot = await getApplicableFeeSnapshot(student, academicYear, {
      classDoc: student.class || undefined,
      ledger: ledgerMap.get(student._id.toString()) || null,
    });
    const paidFeeAmount = getPaidFeeAmount(snapshot.ledger);
    if (snapshot.originalFeeAmount > 0 && paidFeeAmount >= snapshot.originalFeeAmount) continue;
    const allApplicableHeadsCovered = snapshot.feeHeads.length > 0 &&
      snapshot.feeHeads.every((head) => waiver.feeHeads.includes(head));
    if (!allApplicableHeadsCovered) continue;

    rows.push({
      waiverId: waiver._id,
      studentId: student._id,
      studentName: student.fullName,
      admissionNumber: student.admissionNumber,
      className: snapshot.className,
      section: snapshot.section,
      fatherName: student.fatherName || 'N/A',
      contactNumber: student.phone || student.emergencyContact || 'N/A',
      academicYear,
      percentage: 100,
      originalFeeAmount: snapshot.originalFeeAmount,
      waivedAmount: Math.max(0, roundMoney(snapshot.originalFeeAmount - paidFeeAmount)),
      payableAmount: 0,
      feeHeads: snapshot.feeHeads,
      effectiveFrom: waiver.effectiveFrom,
      effectiveUntil: waiver.effectiveUntil,
      status: 'Active',
    });
  }

  const total = rows.length;
  const summary = rows.reduce((acc, row) => ({
    originalFeeAmount: acc.originalFeeAmount + row.originalFeeAmount,
    waivedAmount: acc.waivedAmount + row.waivedAmount,
    payableAmount: acc.payableAmount + row.payableAmount,
  }), { originalFeeAmount: 0, waivedAmount: 0, payableAmount: 0 });

  const start = page && limit ? (Number(page) - 1) * Number(limit) : 0;
  const resultRows = page && limit ? rows.slice(start, start + Number(limit)) : rows;
  return { students: resultRows, total, summary, page: Number(page) || 1, limit: Number(limit) || total || 0, totalPages: limit ? Math.ceil(total / Number(limit)) : 1 };
};

const createFullWaiver = async ({ studentId, academicYear, effectiveFrom, effectiveUntil, remarks, userId }) => {
  const student = await Student.findById(studentId).populate('class', 'name tuitionFee').lean();
  if (!student) throw new Error('Student not found');
  if (student.status !== 'Active') throw new Error('Only active students can receive a new fee waiver');
  if (student.session !== academicYear) throw new Error('Selected academic session does not match the student session');

  const from = new Date(effectiveFrom);
  const until = effectiveUntil ? (String(effectiveUntil).length === 10 ? new Date(`${effectiveUntil}T23:59:59.999Z`) : new Date(effectiveUntil)) : null;
  const sessionStartYear = Number(String(academicYear).split('-')[0]);
  const sessionStart = new Date(Date.UTC(sessionStartYear, 3, 1));
  const sessionEnd = new Date(Date.UTC(sessionStartYear + 1, 2, 31, 23, 59, 59, 999));
  if (Number.isNaN(from.getTime()) || !Number.isFinite(sessionStartYear) || from < sessionStart || from > sessionEnd || (until && (Number.isNaN(until.getTime()) || until < from || until > sessionEnd))) {
    throw new Error('Waiver dates must be valid and fall within the selected academic session');
  }

  const snapshot = await getApplicableFeeSnapshot(student, academicYear);
  if (!snapshot.feeHeads.length || snapshot.originalFeeAmount <= 0) {
    throw new Error('No applicable fee structure was found for this student and academic session');
  }
  if (getPaidFeeAmount(snapshot.ledger) >= snapshot.originalFeeAmount) {
    throw new Error('Student has already paid all applicable fees; a full fee waiver cannot be applied');
  }

  const overlapping = await FeeWaiver.findOne({
    amountUnit: { $ne: 'PAISE' },
    studentId,
    academicYear,
    status: 'Active',
    effectiveFrom: { $lte: until || new Date('9999-12-31') },
    $or: [{ effectiveUntil: null }, { effectiveUntil: { $gte: from } }],
  }).lean();
  if (overlapping) throw new Error('An active fee waiver already exists for this student during the selected period');

  return FeeWaiver.create({
    studentId,
    academicYear,
    waiverType: 'FULL',
    percentage: 100,
    feeHeads: snapshot.feeHeads,
    originalFeeAmount: snapshot.originalFeeAmount,
    waivedAmount: Math.max(0, roundMoney(snapshot.originalFeeAmount - getPaidFeeAmount(snapshot.ledger))),
    payableAmount: 0,
    effectiveFrom: from,
    effectiveUntil: until,
    remarks: remarks || '',
    createdBy: userId,
  });
};

module.exports = { getApplicableFeeSnapshot, getActiveFullWaivers, createFullWaiver, getPaidFeeAmount };
