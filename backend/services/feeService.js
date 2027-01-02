/**
 * Fee Service
 * 
 * Business logic for student fee management and transactions.
 */

const Student = require('../models/Student');
const FeeTransaction = require('../models/FeeTransaction');
const Class = require('../models/Class');
const { generateReceiptNumber } = require('../utils/receiptGenerator');

class FeeService {

  async getMonthlyFeeDueDate() {
    const InstituteSettings = require('../models/InstituteSettings');
    let settings = await InstituteSettings.findOne();
    if (!settings) {
      settings = await InstituteSettings.create({});
    }
    return settings.monthlyFeeDueDate || 10;
  }

  async getStatusForMonth(monthName, academicYear, dbStatus, monthlyFeeDueDate = 10, currentDate = new Date(), paidAmount = 0) {
    // PAID is evaluated after checking whether this is a future month.
    // EXEMPTED is resolved after checking whether the month is in the future.

    const startYear = parseInt(academicYear.split('-')[0]); // e.g. 2026
    const monthMapping = {
      'April': { idx: 3, offset: 0 },
      'May': { idx: 4, offset: 0 },
      'June': { idx: 5, offset: 0 },
      'July': { idx: 6, offset: 0 },
      'August': { idx: 7, offset: 0 },
      'September': { idx: 8, offset: 0 },
      'October': { idx: 9, offset: 0 },
      'November': { idx: 10, offset: 0 },
      'December': { idx: 11, offset: 0 },
      'January': { idx: 0, offset: 1 },
      'February': { idx: 1, offset: 1 },
      'March': { idx: 2, offset: 1 }
    };

    const mapping = monthMapping[monthName];
    if (!mapping) return dbStatus;

    const monthYear = startYear + mapping.offset;
    const monthIdx = mapping.idx;

    const monthStart = new Date(monthYear, monthIdx, 1);
    const currentMonthStart = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1);
    // A zero-value month may be auto-marked PAID by the ledger hook. Do not
    // show future months as PAID unless an actual advance payment exists.
    if (dbStatus === 'EXEMPTED') return 'EXEMPTED';
    if (dbStatus === 'PAID' && Number(paidAmount || 0) > 0) return 'PAID';
    if (monthStart > currentMonthStart) return 'UPCOMING';

    const dueDate = new Date(monthYear, monthIdx, monthlyFeeDueDate, 23, 59, 59, 999);

    if (currentDate >= dueDate) {
      return dbStatus === 'PARTIAL' ? 'PARTIAL' : 'DUE';
    } else {
      return dbStatus === 'PARTIAL' ? 'PARTIAL' : 'UPCOMING';
    }
  }

  /**
   * Helper: Ensure a student has a fee ledger for the given academic year.
   * Creates one if it doesn't exist.
   */
  async ensureFeeLedger(studentId, academicYear, tuitionFee = 0) {
    const FeeLedger = require('../models/FeeLedger');
    let ledger = await FeeLedger.findOne({ studentId, academicYear });

    if (ledger) {
      // Synchronize ledger with student's current profile settings (admission date, discount, transport)
      const student = await Student.findById(studentId);
      if (student) {
        const discount = student.discountPercentage || 0;
        const finalTuitionFee = Math.round(tuitionFee * (1 - (discount / 100)));
        const studentAdmissionDate = student.admissionDate || student.createdAt || null;
        const hasSchoolBus = student.transportMode === 'School Bus';
        const startYear = parseInt(academicYear.split('-')[0]);

        const monthMapping = {
          'April': { idx: 3, offset: 0 },
          'May': { idx: 4, offset: 0 },
          'June': { idx: 5, offset: 0 },
          'July': { idx: 6, offset: 0 },
          'August': { idx: 7, offset: 0 },
          'September': { idx: 8, offset: 0 },
          'October': { idx: 9, offset: 0 },
          'November': { idx: 10, offset: 0 },
          'December': { idx: 11, offset: 0 },
          'January': { idx: 0, offset: 1 },
          'February': { idx: 1, offset: 1 },
          'March': { idx: 2, offset: 1 }
        };

        let modified = false;

        ledger.monthlyFees.forEach(m => {
          let shouldBeExempted = false;

          if (studentAdmissionDate && !isNaN(startYear)) {
            const mapping = monthMapping[m.month];
            const monthYear = startYear + mapping.offset;
            const monthIdx = mapping.idx;

            const { extractYearMonth } = require('../utils/dateUtils');
            const admYm = extractYearMonth(studentAdmissionDate);
            const admYear = admYm ? admYm.year : new Date(studentAdmissionDate).getFullYear();
            const admMonth = admYm ? admYm.month - 1 : new Date(studentAdmissionDate).getMonth(); // 0-indexed

            if (monthYear < admYear || (monthYear === admYear && monthIdx < admMonth)) {
              shouldBeExempted = true;
            }
          }

          if (shouldBeExempted) {
            // Recalculate to EXEMPTED if not already
            if (m.status !== 'EXEMPTED' || m.transportStatus !== 'EXEMPTED') {
              m.status = 'EXEMPTED';
              m.amount = 0;
              m.paidAmount = 0;
              m.transportStatus = 'EXEMPTED';
              m.transportAmount = 0;
              m.transportPaidAmount = 0;
              modified = true;
            }
          } else {
            // It should NOT be exempted.
            // If it is currently EXEMPTED, restore it to UNPAID and set standard fees
            if (m.manualWaived === true) {
              // Preserve admin-authorized per-month waivers across ledger recalculations.
              if (m.status !== 'EXEMPTED') { m.status = 'EXEMPTED'; modified = true; }
              if (m.amount !== 0) { m.amount = 0; modified = true; }
            } else if (discount >= 100) {
              // Full tuition discount is a waiver, not a zero-value payment.
              // Keep real historical payments intact.
              m.amount = 0;
              m.status = Number(m.paidAmount || 0) > 0 ? 'PAID' : 'EXEMPTED';
              modified = true;
            } else if (m.status === 'EXEMPTED' || (m.status === 'PAID' && Number(m.paidAmount || 0) <= 0)) {
              // Restore waived or legacy false-PAID months when the discount is removed.
              m.status = 'UNPAID';
              m.amount = finalTuitionFee;
              m.paidAmount = 0;
              m.paidOn = undefined;
              modified = true;
            } else {
              // Keep genuine collected amounts; update only the outstanding fee base.
              if (m.status === 'PAID' && Number(m.paidAmount || 0) > 0) {
                if (m.amount !== m.paidAmount) { m.amount = m.paidAmount; modified = true; }
              } else if (m.status === 'PARTIAL') {
                const correctedAmount = Math.max(finalTuitionFee, Number(m.paidAmount || 0));
                if (m.amount !== correctedAmount) { m.amount = correctedAmount; modified = true; }
              } else if (m.amount !== finalTuitionFee) {
                m.amount = finalTuitionFee;
                modified = true;
              }
            }

            // Sync Transport
            if (hasSchoolBus) {
              const expectedTransportFee = student.transportFee !== undefined && student.transportFee !== null ? student.transportFee : 500;
              if (m.transportStatus === 'EXEMPTED' && !m.manualWaived) {
                m.transportStatus = 'UNPAID';
                m.transportAmount = expectedTransportFee;
                m.transportPaidAmount = 0;
                modified = true;
              } else if (m.transportStatus === 'UNPAID' && m.transportAmount !== expectedTransportFee) {
                m.transportAmount = expectedTransportFee;
                modified = true;
              } else if (m.transportStatus === 'PAID' && m.transportPaidAmount === 0 && expectedTransportFee > 0) {
                // If it was marked PAID simply because transportAmount was 0, but now there is an expected fee:
                m.transportStatus = 'UNPAID';
                m.transportAmount = expectedTransportFee;
                m.transportPaidAmount = 0;
                modified = true;
              } else if (m.transportStatus === 'PARTIAL' && m.transportAmount !== expectedTransportFee) {
                m.transportAmount = expectedTransportFee;
                modified = true;
              }
            } else {
              // No school bus, so transport should be exempted
              if (m.transportStatus !== 'EXEMPTED') {
                m.transportStatus = 'EXEMPTED';
                m.transportAmount = 0;
                m.transportPaidAmount = 0;
                modified = true;
              }
            }
          }
        });

        if (modified) {
          ledger.markModified('monthlyFees');
          await ledger.save();
        }
      }
    }

    if (!ledger) {
      let finalTuitionFee = tuitionFee;
      let studentAdmissionDate = null;
      let hasSchoolBus = false;
      let discount = 0;

      const student = await Student.findById(studentId);
      if (student) {
        discount = Number(student.discountPercentage) || 0;
        finalTuitionFee = Math.round(tuitionFee * (1 - (discount / 100)));
        studentAdmissionDate = student.admissionDate || student.createdAt || null;
        hasSchoolBus = student.transportMode === 'School Bus';
      }

      const months = [
        'April', 'May', 'June', 'July', 'August', 'September',
        'October', 'November', 'December', 'January', 'February', 'March'
      ];

      const startYear = parseInt(academicYear.split('-')[0]);

      const monthMapping = {
        'April': { idx: 3, offset: 0 },
        'May': { idx: 4, offset: 0 },
        'June': { idx: 5, offset: 0 },
        'July': { idx: 6, offset: 0 },
        'August': { idx: 7, offset: 0 },
        'September': { idx: 8, offset: 0 },
        'October': { idx: 9, offset: 0 },
        'November': { idx: 10, offset: 0 },
        'December': { idx: 11, offset: 0 },
        'January': { idx: 0, offset: 1 },
        'February': { idx: 1, offset: 1 },
        'March': { idx: 2, offset: 1 }
      };

      const monthlyFees = months.map(m => {
        let status = discount >= 100 ? 'EXEMPTED' : 'UNPAID';
        let amount = finalTuitionFee;

        if (studentAdmissionDate && !isNaN(startYear)) {
          const mapping = monthMapping[m];
          const monthYear = startYear + mapping.offset;
          const monthIdx = mapping.idx;

          const { extractYearMonth } = require('../utils/dateUtils');
          const admYm = extractYearMonth(studentAdmissionDate);
          const admYear = admYm ? admYm.year : new Date(studentAdmissionDate).getFullYear();
          const admMonth = admYm ? admYm.month - 1 : new Date(studentAdmissionDate).getMonth(); // 0-indexed

          // If the month-year is BEFORE the student's admission month-year
          if (monthYear < admYear || (monthYear === admYear && monthIdx < admMonth)) {
            status = 'EXEMPTED';
            amount = 0;
          }
        }

        let transportAmountVal = hasSchoolBus ? (student.transportFee !== undefined && student.transportFee !== null ? student.transportFee : 500) : 0;
        let transportStatusVal = hasSchoolBus ? 'UNPAID' : 'EXEMPTED';
        if (status === 'EXEMPTED') {
          transportAmountVal = 0;
          transportStatusVal = 'EXEMPTED';
        }

        return {
          month: m,
          amount,
          paidAmount: 0,
          status,
          transportAmount: transportAmountVal,
          transportPaidAmount: 0,
          transportStatus: transportStatusVal
        };
      });

      const totalFee = monthlyFees.reduce((acc, curr) => acc + curr.amount, 0);

      ledger = await FeeLedger.create({
        studentId,
        academicYear,
        monthlyFees,
        totalFee,
        totalPaid: 0,
        pendingAmount: totalFee
      });
    }
    return ledger;
  }

  /**
   * Fetch student fee summary using a class and any supported student identifier.
   */
  async getStudentFeeDetails(classId, searchTerm, academicYear = '2026-2027') {
    const FeeLedger = require('../models/FeeLedger');
    const mongoose = require('mongoose');
    const normalizedSearch = String(searchTerm ?? '').trim();
    if (!normalizedSearch) throw new Error('Please enter a student name, roll number, admission number, or student ID');

    const escapeRegex = (value) => { const slash = String.fromCharCode(92); const specials = '.^$*+?()[]{}|' + slash; return [...value].map((character) => specials.includes(character) ? slash + character : character).join(''); };
    const selectedClass = mongoose.isValidObjectId(classId)
      ? await Class.findById(classId).select('_id name tuitionFee').lean()
      : await Class.findOne({ name: new RegExp('^' + escapeRegex(String(classId).trim()) + '$', 'i') }).select('_id name tuitionFee').lean();
    if (!selectedClass) throw new Error('Selected academic class was not found');

    const selectedName = String(selectedClass.name || '').trim();
    const sectionMatch = selectedName.match(/^(.+?)[ -]+([A-Z])$/i);
    const classScope = [{ class: selectedClass._id }];
    if (sectionMatch) {
      const baseClassName = sectionMatch[1].trim();
      const selectedSection = sectionMatch[2].trim();
      classScope.push(
        { className: new RegExp('^' + escapeRegex(selectedName) + '$', 'i') },
        { className: new RegExp('^' + escapeRegex(baseClassName) + '$', 'i'), section: new RegExp('^' + escapeRegex(selectedSection) + '$', 'i') }
      );
    } else {
      classScope.push({ className: new RegExp('^' + escapeRegex(selectedName) + '(?: *[- ] *[A-Z])?$', 'i') });
    }

    const scopeFilter = { $or: classScope };
    const exactIdentityFilter = {
      $or: [
        { rollNumber: new RegExp('^' + escapeRegex(normalizedSearch) + '$', 'i') },
        { admissionNumber: new RegExp('^' + escapeRegex(normalizedSearch) + '$', 'i') },
        { studentId: new RegExp('^' + escapeRegex(normalizedSearch) + '$', 'i') },
        ...(mongoose.isValidObjectId(normalizedSearch) ? [{ _id: normalizedSearch }] : [])
      ]
    };

    let matches = await Student.find({ $and: [scopeFilter, exactIdentityFilter] })
      .populate('class', 'name tuitionFee section')
      .limit(2);
    if (matches.length === 0) {
      matches = await Student.find({
        $and: [scopeFilter, { fullName: new RegExp(escapeRegex(normalizedSearch), 'i') }]
      }).populate('class', 'name tuitionFee section').limit(2);
    }
    if (matches.length > 1) {
      throw new Error('Multiple students match this search in the selected class. Please search by admission number or student ID.');
    }

    const student = matches[0];
    if (!student) throw new Error('Student not found in the selected class');
    const effectiveClass = student.class || selectedClass;
    const tuitionFee = Number(effectiveClass.tuitionFee) || 0;

    // Fetch or initialize the ledger using the original student ID.
    const ledger = await this.ensureFeeLedger(student._id, academicYear, tuitionFee);
    // 3. Aggregate all active 'Paid' transactions strictly scoped to the selected academicYear
    const transactions = await FeeTransaction.find({ 
      student: student._id,
      academicYear,
      status: 'Paid' 
    }).populate({
      path: 'student',
      populate: { path: 'class', select: 'name' }
    }).sort({ createdAt: -1 });

    const monthlyFeeDueDate = await this.getMonthlyFeeDueDate();
    const currentDate = new Date();

    let dueFeeTotal = 0;
    let upcomingFeeTotal = 0;

    const monthlyBreakdown = [];

    if (ledger) {
      for (const m of ledger.monthlyFees) {
        const dynamicStatus = await this.getStatusForMonth(m.month, ledger.academicYear, m.status, monthlyFeeDueDate, currentDate, m.paidAmount);

        let dynamicTransportStatus = m.transportStatus;
        if (m.transportStatus !== 'EXEMPTED') {
          dynamicTransportStatus = await this.getStatusForMonth(m.month, ledger.academicYear, m.transportStatus, monthlyFeeDueDate, currentDate, m.transportPaidAmount);
        }

        const tuitionPending = m.status === 'EXEMPTED' ? 0 : Math.max(0, m.amount - m.paidAmount);
        const transportPending = m.transportStatus === 'EXEMPTED' ? 0 : Math.max(0, m.transportAmount - m.transportPaidAmount);
        const monthPending = tuitionPending + transportPending;

        const startYear = parseInt(ledger.academicYear.split('-')[0]);
        const monthMapping = {
          'April': { idx: 3, offset: 0 },
          'May': { idx: 4, offset: 0 },
          'June': { idx: 5, offset: 0 },
          'July': { idx: 6, offset: 0 },
          'August': { idx: 7, offset: 0 },
          'September': { idx: 8, offset: 0 },
          'October': { idx: 9, offset: 0 },
          'November': { idx: 10, offset: 0 },
          'December': { idx: 11, offset: 0 },
          'January': { idx: 0, offset: 1 },
          'February': { idx: 1, offset: 1 },
          'March': { idx: 2, offset: 1 }
        };
        const mapping = monthMapping[m.month];
        const monthYear = startYear + mapping.offset;
        const monthIdx = mapping.idx;
        const dueDate = new Date(monthYear, monthIdx, monthlyFeeDueDate, 23, 59, 59, 999);

        if (currentDate >= dueDate) {
          dueFeeTotal += monthPending;
        } else {
          upcomingFeeTotal += monthPending;
        }

        monthlyBreakdown.push({
          month: m.month,
          amount: m.amount,
          paidAmount: m.paidAmount,
          pending: tuitionPending,
          status: dynamicStatus,
          transportAmount: m.transportAmount || 0,
          transportPaidAmount: m.transportPaidAmount || 0,
          transportPending: transportPending,
          transportStatus: dynamicTransportStatus,
          manualWaived: Boolean(m.manualWaived),
          waivedAmount: Number(m.waivedAmount || 0),
          waiverReason: m.waiverReason || '',
          waivedAt: m.waivedAt || null,
        });
      }
    }

    let customDueTotal = 0;
    const customFeesList = [];
    if (ledger && ledger.customFees) {
      ledger.customFees.forEach(cf => {
        const pending = Math.max(0, (cf.amount || 0) - (cf.paidAmount || 0));
        if (cf.status !== 'PAID') {
          customDueTotal += pending;
        }
        customFeesList.push({
          _id: cf._id,
          name: cf.name,
          amount: cf.amount,
          paidAmount: cf.paidAmount || 0,
          pending: pending,
          status: cf.status,
          remarks: cf.remarks || '',
          createdAt: cf.createdAt
        });
      });
    }

    return {
      student: {
        id: student._id,
        fullName: student.fullName,
        class: effectiveClass.name || selectedClass.name,
        rollNumber: student.rollNumber,
        transportMode: student.transportMode || 'Private',
        transportFee: student.transportFee !== undefined ? student.transportFee : 0,
        admissionNumber: student.admissionNumber,
        studentId: student.studentId,
        fatherName: student.fatherName,
        phone: student.phone,
        section: student.section || 'A',
        aadhar: student.aadhar || '',
        address: student.address || ''
      },
      feeSummary: ledger ? {
        totalFee: ledger.totalFee,
        paidFee: ledger.totalPaid,
        dueFee: dueFeeTotal + customDueTotal,
        upcomingFee: upcomingFeeTotal
      } : {
        totalFee: tuitionFee * 12,
        paidFee: 0,
        dueFee: 0,
        upcomingFee: tuitionFee * 12
      },
      ledger: ledger ? {
        academicYear: ledger.academicYear,
        monthlyBreakdown: monthlyBreakdown,
        customFees: customFeesList
      } : null,
      transactions: transactions
    };
  }

  /**
   * Record a new fee payment (Transaction-Safe)
   */
  async processPayment(studentId, paymentData) {
    const mongoose = require('mongoose');
    const FeeLedger = require('../models/FeeLedger');
    const { amount, type, transactionId, remarks, dueDate, month, academicYear, paymentMode, includeTransport, selectedCustomFeeIds } = paymentData;

    try {
      // Reuse an existing transaction when a client retries the same payment attempt
      // after a timeout or a lost HTTP response. This prevents duplicate collection.
      const normalizedTransactionId = String(transactionId || '').trim();
      if (normalizedTransactionId) {
        const existingTransaction = await FeeTransaction.findOne({ transactionId: normalizedTransactionId });
        if (existingTransaction) return existingTransaction;
      }

      // Normalize month to a string for FeeTransaction database record and target months array
      let monthDbValue = '';
      let targetMonths = [];
      if (Array.isArray(month)) {
        targetMonths = month;
        monthDbValue = month.join(', ');
      } else if (typeof month === 'string') {
        if (month.includes(',')) {
          targetMonths = month.split(',').map(m => m.trim());
          monthDbValue = month;
        } else {
          targetMonths = [month];
          monthDbValue = month;
        }
      }

      // Sort selected months chronologically based on academic year
      const academicMonthOrder = [
        'April', 'May', 'June', 'July', 'August', 'September',
        'October', 'November', 'December', 'January', 'February', 'March'
      ];
      targetMonths.sort((a, b) => {
        return academicMonthOrder.indexOf(a) - academicMonthOrder.indexOf(b);
      });

      // 1. Generate unique receipt number
      // Validate selected months against the current synchronized ledger before creating a receipt.
      const studentForValidation = await Student.findById(studentId).populate('class');
      if (!studentForValidation) throw new Error('Student not found');
      const tuitionFeeForValidation = studentForValidation?.class?.tuitionFee || 0;
      const ledgerForValidation = await this.ensureFeeLedger(studentId, academicYear, tuitionFeeForValidation);
      const monthlyFeeDueDate = await this.getMonthlyFeeDueDate();
      const currentDate = new Date();

      for (const monthName of targetMonths) {
        const monthEntry = ledgerForValidation.monthlyFees.find((entry) => entry.month === monthName);
        if (!monthEntry) throw new Error(`Month ${monthName} not found in the fee ledger`);
        const effectiveStatus = await this.getStatusForMonth(
          monthName,
          ledgerForValidation.academicYear,
          monthEntry.status,
          monthlyFeeDueDate,
          currentDate,
          monthEntry.paidAmount
        );
        if (!['DUE', 'PARTIAL', 'UPCOMING'].includes(effectiveStatus)) {
          throw new Error(`${monthName} cannot be selected for payment because its status is ${effectiveStatus}`);
        }
      }

      const receiptNumber = await generateReceiptNumber();

      // 2. Create a new transaction record
      const transaction = await FeeTransaction.create({
        student: studentId,
        amount,
        type,
        status: 'Paid',
        paymentDate: new Date(),
        dueDate: dueDate || new Date(),
        transactionId,
        receiptNumber,
        month: monthDbValue,
        academicYear,
        remarks,
        paymentMode
      });

      // 3. Update the FeeLedger (ensure it exists with student's class tuition fee)
      const student = await Student.findById(studentId).populate('class');
      const tuitionFee = student?.class?.tuitionFee || 0;
      const ledger = await this.ensureFeeLedger(studentId, academicYear, tuitionFee);

      let remainingAmount = amount;
      let totalTransportPaid = 0;
      const paidCustomFeesList = [];
      const allocationEntries = [];

      // A. Pay selected custom fees first if provided
      if (Array.isArray(selectedCustomFeeIds) && selectedCustomFeeIds.length > 0 && ledger.customFees && ledger.customFees.length > 0) {
        for (const cfId of selectedCustomFeeIds) {
          const cfEntry = ledger.customFees.find(c => c._id.toString() === cfId.toString());
          if (cfEntry && cfEntry.status !== 'PAID') {
            const cfPending = Math.max(0, (cfEntry.amount || 0) - (cfEntry.paidAmount || 0));
            if (cfPending > 0 && remainingAmount > 0) {
              if (remainingAmount >= cfPending) {
                cfEntry.paidAmount = (cfEntry.paidAmount || 0) + cfPending;
                cfEntry.status = 'PAID';
                paidCustomFeesList.push({
                  customFeeId: cfEntry._id,
                  name: cfEntry.name,
                  amount: cfPending,
                  remarks: cfEntry.remarks || ''
                });
                remainingAmount -= cfPending;
              } else {
                cfEntry.paidAmount = (cfEntry.paidAmount || 0) + remainingAmount;
                cfEntry.status = 'PARTIAL';
                paidCustomFeesList.push({
                  customFeeId: cfEntry._id,
                  name: cfEntry.name,
                  amount: remainingAmount,
                  remarks: cfEntry.remarks || ''
                });
                remainingAmount = 0;
              }
            }
          }
        }
      }

      for (const mName of targetMonths) {
        const monthEntry = ledger.monthlyFees.find(m => m.month === mName);
        if (!monthEntry) {
          throw new Error(`Month ${mName} not found in the fee ledger`);
        }

        // Skip processing if the month status is EXEMPTED
        if (monthEntry.status === 'EXEMPTED') {
          continue;
        }

        let monthTransportApplied = 0;
        let monthTuitionApplied = 0;
        const tuitionPendingBefore = monthEntry.status === 'EXEMPTED'
          ? 0
          : Math.max(0, (monthEntry.amount || 0) - (monthEntry.paidAmount || 0));
        const transportPendingBefore =
          includeTransport && student.transportMode === 'School Bus' && monthEntry.transportStatus !== 'EXEMPTED'
            ? Math.max(0, (monthEntry.transportAmount || 500) - (monthEntry.transportPaidAmount || 0))
            : 0;
        const prevPaidBefore = Math.max(0, Number(monthEntry.paidAmount || 0) + Number(monthEntry.transportPaidAmount || 0));

        // A. Pay Transport first for this month if included and student uses School Bus
        if (transportPendingBefore > 0 && remainingAmount > 0) {
          if (remainingAmount >= transportPendingBefore) {
            monthEntry.transportPaidAmount = (monthEntry.transportPaidAmount || 0) + transportPendingBefore;
            monthEntry.transportStatus = 'PAID';
            monthTransportApplied += transportPendingBefore;
            totalTransportPaid += transportPendingBefore;
            remainingAmount -= transportPendingBefore;
          } else {
            monthEntry.transportPaidAmount = (monthEntry.transportPaidAmount || 0) + remainingAmount;
            monthEntry.transportStatus = 'PARTIAL';
            monthTransportApplied += remainingAmount;
            totalTransportPaid += remainingAmount;
            remainingAmount = 0;
          }
        }

        // B. Pay Tuition for this month
        if (tuitionPendingBefore > 0 && remainingAmount > 0) {
          if (remainingAmount >= tuitionPendingBefore) {
            monthEntry.paidAmount += tuitionPendingBefore;
            monthEntry.status = 'PAID';
            monthEntry.paidOn = new Date();
            monthTuitionApplied += tuitionPendingBefore;
            remainingAmount -= tuitionPendingBefore;
          } else {
            monthEntry.paidAmount += remainingAmount;
            monthEntry.status = 'PARTIAL';
            monthEntry.paidOn = new Date();
            monthTuitionApplied += remainingAmount;
            remainingAmount = 0;
          }
        }

        if (monthTuitionApplied > 0 || monthTransportApplied > 0) {
          const tuitionAfter = monthEntry.status === 'EXEMPTED' ? 0 : Math.max(0, (monthEntry.amount || 0) - (monthEntry.paidAmount || 0));
          const transportAfter =
            includeTransport && student.transportMode === 'School Bus' && monthEntry.transportStatus !== 'EXEMPTED'
              ? Math.max(0, (monthEntry.transportAmount || 500) - (monthEntry.transportPaidAmount || 0))
              : 0;
          allocationEntries.push({
            month: mName,
            tuitionBilled: tuitionPendingBefore,
            transportBilled: transportPendingBefore,
            tuitionAmount: monthTuitionApplied,
            transportAmount: monthTransportApplied,
            previouslyPaid: prevPaidBefore,
            remainingDue: tuitionAfter + transportAfter,
          });
        }
      }

      // If there's still remaining amount (overpayment), apply it to the last selected non-exempted month
      if (remainingAmount > 0 && targetMonths.length > 0) {
        let lastNonExemptedEntry = null;
        for (let i = targetMonths.length - 1; i >= 0; i--) {
          const mEntry = ledger.monthlyFees.find(m => m.month === targetMonths[i]);
          if (mEntry && mEntry.status !== 'EXEMPTED') {
            lastNonExemptedEntry = mEntry;
            break;
          }
        }
        if (lastNonExemptedEntry) {
          lastNonExemptedEntry.paidAmount += remainingAmount;
          lastNonExemptedEntry.status = 'PAID';
          lastNonExemptedEntry.paidOn = new Date();
          const existingAlloc = allocationEntries.find(a => a.month === lastNonExemptedEntry.month);
          if (existingAlloc) {
            existingAlloc.tuitionAmount += remainingAmount;
          } else {
            allocationEntries.push({
              month: lastNonExemptedEntry.month,
              tuitionAmount: remainingAmount,
              transportAmount: 0,
            });
          }
        }
      }

      // Save transportAmount on the transaction record if any transport fee was settled
      let needTxSave = false;
      if (totalTransportPaid > 0) {
        transaction.transportAmount = totalTransportPaid;
        needTxSave = true;
      }

      if (paidCustomFeesList.length > 0) {
        transaction.customFees = paidCustomFeesList;
        ledger.markModified('customFees');
        needTxSave = true;
      }

      if (allocationEntries.length > 0) {
        transaction.allocations = allocationEntries;
        needTxSave = true;
      }

      // Compute exact immutable balance due remaining for the included items right after this payment
      const monthlyDueAfter = allocationEntries.reduce((sum, a) => sum + Math.max(0, Number(a.remainingDue || 0)), 0);
      const customDueAfter = paidCustomFeesList.reduce((sum, pcf) => {
        const entry = (ledger.customFees || []).find(c => String(c._id) === String(pcf.customFeeId));
        if (!entry) return sum;
        return sum + Math.max(0, Number(entry.amount || 0) - Number(entry.paidAmount || 0));
      }, 0);
      transaction.balanceDueAfterPayment = monthlyDueAfter + customDueAfter;
      needTxSave = true;

      if (needTxSave) {
        await transaction.save();
      }

      // Mark the array modified so Mongoose saves changes
      ledger.markModified('monthlyFees');

      // 4. Save the ledger (this triggers the pre-save hook to recalculate totals)
      await ledger.save();

      // Invalidate dashboard stats cache to force live updates on next reload
      const adminService = require('./adminService');
      adminService.invalidateDashboardStatsCache();

      await transaction.populate({
        path: 'student',
        populate: { path: 'class', select: 'name' }
      });
      return transaction; // Return the created transaction object

    } catch (error) {
      console.error('Payment processing failed:', error);
      throw error;
    }
  }
  /**
   * Generates a professional PDF for a fee receipt
   */
  async generateFeeReceiptPDF(transactionId, outStream) {
    const transaction = await FeeTransaction.findById(transactionId)
      .populate({
        path: 'student',
        populate: { path: 'class', select: 'name' }
      });

    if (!transaction) throw new Error('Transaction not found');

    const PDFDocument = require('pdfkit');
    const doc = new PDFDocument({ margin: 40, size: 'A4' });
    doc.pipe(outStream);

    // 1. Official Header
    const fs = require('fs');
    const path = require('path');
    const logoPath = path.join(__dirname, '../assets/schoollogo.png');

    if (fs.existsSync(logoPath)) {
      doc.save();
      doc.circle(62.5, 57.5, 22.5).clip();
      doc.image(logoPath, 40, 35, { width: 45, height: 45 });
      doc.restore();

      doc.fillColor('#1e3a8a').fontSize(18).text('SORABYTE PUBLIC SCHOOL', 100, 40, { weight: 'bold' });
      doc.fontSize(9).fillColor('#4b5563').text('School Campus, City, State', 100, 58);
      doc.fontSize(8).text('Website: www.sorabyte.in | Phone: +91 00000 00000', 100, 70);
      doc.y = 85;
    } else {
      doc.fillColor('#1e3a8a').fontSize(24).text('SORABYTE PUBLIC SCHOOL', { align: 'center', weight: 'bold' });
      doc.fontSize(10).fillColor('#4b5563').text('School Campus, City, State', { align: 'center' });
      doc.text('Website: www.sorabyte.in | Phone: +91 00000 00000', { align: 'center' });
    }

    // Draw horizontal line
    doc.moveTo(40, 95).lineTo(555, 95).stroke('#e5e7eb');

    // 2. Receipt Identification
    doc.y = 105;
    doc.fillColor('#111827').fontSize(14).text('FEE COLLECTION RECEIPT', { align: 'center', weight: 'bold' });
    doc.moveDown(0.5);

    // Metadata Grid
    doc.fontSize(9);
    const metaY = doc.y;
    doc.fillColor('#4b5563').text('Receipt Number:', 40, metaY);
    doc.fillColor('#111827').text(transaction.receiptNumber || transaction._id.toString().toUpperCase(), 120, metaY, { weight: 'bold' });

    doc.fillColor('#4b5563').text('Payment Date:', 320, metaY);
    doc.fillColor('#111827').text(transaction.paymentDate ? transaction.paymentDate.toLocaleDateString('en-IN') : 'N/A', 400, metaY);

    doc.fillColor('#4b5563').text('Academic Session:', 40, metaY + 15);
    doc.fillColor('#111827').text(transaction.academicYear || '2026 - 2027', 120, metaY + 15);

    doc.fillColor('#4b5563').text('Payment Status:', 320, metaY + 15);
    doc.fillColor('#059669').text('SUCCESSFUL / PAID', 400, metaY + 15, { weight: 'bold' });

    doc.fillColor('#4b5563').text('Payment Mode:', 320, metaY + 30);
    doc.fillColor('#1e40af').text((transaction.paymentMode || 'CASH').toUpperCase(), 400, metaY + 30, { weight: 'bold' });

    doc.moveDown(2.5);

    // 3. Student Details Card
    doc.rect(40, doc.y, 515, 20).fill('#f3f4f6');
    doc.fillColor('#1f2937').fontSize(9).text('STUDENT INFORMATION', 50, doc.y + 6, { weight: 'bold' });
    doc.moveDown(1);

    const studentY = doc.y;
    doc.fillColor('#6b7280').text('Student Name:', 50, studentY);
    doc.fillColor('#111827').text((transaction.student.fullName || transaction.student.name || "").toUpperCase(), 130, studentY, { weight: 'bold' });
    doc.fillColor('#6b7280').text('Aadhaar Number:', 320, studentY);
    doc.fillColor('#111827').text(transaction.student.aadhar || 'N/A', 400, studentY);
    doc.fillColor('#6b7280').text('Class / Section:', 50, studentY + 18);
    doc.fillColor('#111827').text(`${transaction.student.class?.name || 'N/A'} - ${transaction.student.section || 'A'}`, 130, studentY + 18);

    doc.fillColor('#6b7280').text('Roll Number:', 320, studentY + 18);
    doc.fillColor('#111827').text(transaction.student.rollNumber || 'N/A', 400, studentY + 18);

    doc.fillColor('#6b7280').text('Father Name:', 50, studentY + 36);
    doc.fillColor('#111827').text((transaction.student.fatherName || 'N/A').toUpperCase(), 130, studentY + 36);

    doc.fillColor('#6b7280').text('Contact Phone:', 320, studentY + 36);
    doc.fillColor('#111827').text(transaction.student.phone || 'N/A', 400, studentY + 36);

    doc.moveDown(3);

    // 4. Financial breakdown
    doc.rect(40, doc.y, 515, 20).fill('#f3f4f6');
    doc.fillColor('#1f2937').text('PAYMENT PARTICULARS', 50, doc.y + 6, { weight: 'bold' });
    doc.moveDown(1);

    const tableY = doc.y;
    doc.fillColor('#111827').text('FEE COMPONENT PARTICULARS', 50, tableY, { weight: 'bold' });
    doc.text('BILL PERIOD', 250, tableY, { weight: 'bold' });
    doc.text('AMOUNT PAID', 450, tableY, { weight: 'bold' });

    doc.moveTo(40, tableY + 12).lineTo(555, tableY + 12).stroke('#e5e7eb');

    const transportPaid = transaction.transportAmount || 0;
    const customFeesPaid = transaction.customFees || [];
    const customFeesTotalPaid = customFeesPaid.reduce((acc, cf) => acc + (cf.amount || 0), 0);
    const tuitionPaid = Math.max(0, transaction.amount - transportPaid - customFeesTotalPaid);
    const billMonth = transaction.month || 'Current Installment';

    let currentY = tableY + 20;

    if (tuitionPaid > 0 || (transportPaid === 0 && customFeesPaid.length === 0)) {
      doc.rect(40, currentY - 4, 515, 18).fill('#ffffff');
      doc.fillColor('#374151').fontSize(8.5).text(`${transaction.type || 'Tuition'} Fee`, 50, currentY);
      doc.text(billMonth, 250, currentY);
      doc.fillColor('#111827').text(`INR ${(tuitionPaid > 0 ? tuitionPaid : transaction.amount).toLocaleString('en-IN')}.00`, 420, currentY, { align: 'right', width: 100 });
      doc.moveTo(40, currentY + 12).lineTo(555, currentY + 12).stroke('#f3f4f6');

      currentY += 18;
    }

    if (transportPaid > 0) {
      doc.rect(40, currentY - 4, 515, 18).fill('#f9fafb');
      doc.fillColor('#374151').fontSize(8.5).text('Transport Fee', 50, currentY);
      doc.text(billMonth, 250, currentY);
      doc.fillColor('#111827').text(`INR ${transportPaid.toLocaleString('en-IN')}.00`, 420, currentY, { align: 'right', width: 100 });
      doc.moveTo(40, currentY + 12).lineTo(555, currentY + 12).stroke('#f3f4f6');

      currentY += 18;
    }

    if (customFeesPaid.length > 0) {
      customFeesPaid.forEach((cf, idx) => {
        const rowBg = idx % 2 === 0 ? '#ffffff' : '#f9fafb';
        doc.rect(40, currentY - 4, 515, 18).fill(rowBg);
        const displayName = cf.remarks ? `${cf.name} (${cf.remarks})` : cf.name;
        doc.fillColor('#374151').fontSize(8.5).text(displayName, 50, currentY);
        doc.text(billMonth, 250, currentY);
        doc.fillColor('#111827').text(`INR ${(cf.amount || 0).toLocaleString('en-IN')}.00`, 420, currentY, { align: 'right', width: 100 });
        doc.moveTo(40, currentY + 12).lineTo(555, currentY + 12).stroke('#f3f4f6');

        currentY += 18;
      });
    }

    doc.y = currentY + 10;

    // Total section
    doc.rect(40, doc.y, 515, 30).fill('#eff6ff');
    doc.fillColor('#1e40af').fontSize(11).text('GRAND TOTAL PAID:', 60, doc.y + 10, { weight: 'bold' });
    doc.text(`INR ${transaction.amount.toLocaleString('en-IN')}.00`, 380, doc.y - 11, { weight: 'bold', align: 'right', width: 150 });

    doc.moveDown(2);
    doc.fillColor('#4b5563').fontSize(8).text(`Amount in words: ${this.numberToWords(transaction.amount)}`, { italic: true });

    // 5. Digital Verification & Signature/Stamp Grid
    doc.moveDown(2.5);
    const verifyY = doc.y;

    // QR Code async buffer resolution
    let qrBuffer = null;
    try {
      const qrPayload = JSON.stringify({
        receiptNo: transaction.receiptNumber || transaction._id.toString().toUpperCase(),
        studentName: transaction.student.fullName || transaction.student.name || "N/A",
        amount: transaction.amount,
        date: transaction.paymentDate ? transaction.paymentDate.toLocaleDateString('en-IN') : 'N/A',
        session: transaction.academicYear || "2026 - 2027"
      });
      const axios = require('axios');
      const qrRes = await axios.get(`https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(qrPayload)}`, {
        responseType: 'arraybuffer',
        timeout: 2000
      });
      qrBuffer = Buffer.from(qrRes.data);
    } catch (e) {
      console.log("Failed to fetch QR Code image, drawing fallback box:", e.message);
    }

    if (qrBuffer) {
      doc.image(qrBuffer, 40, verifyY, { width: 75, height: 75 });
    } else {
      doc.rect(40, verifyY, 75, 75).stroke('#d1d5db');
      doc.fontSize(6).fillColor('#9ca3af').text('DIGITAL\nVERIFICATION\nQR CODE', 42, verifyY + 25, { width: 70, align: 'center' });
    }

    doc.fillColor('#059669').fontSize(9).text('VERIFIED DIGITALLY', 130, verifyY + 10, { weight: 'bold' });
    doc.fillColor('#6b7280').fontSize(7.5).text('Digital Ledger Hash: ' + (transaction.receiptNumber || transaction._id.toString().toUpperCase()), 130, verifyY + 22);
    doc.text('Verification available via QR Code scanner.', 130, verifyY + 32);

    // Registrar / Principal Signature with overlapping stamp
    const signaturePath = path.join(__dirname, '../assets/official/principal-signature.png');
    const stampPath = path.join(__dirname, '../assets/official/school-stamp.png');

    // Draw signature
    if (fs.existsSync(signaturePath)) {
      doc.image(signaturePath, 410, verifyY + 2, { width: 95, height: 35 });
    }

    // Draw stamp overlapping signature (20-30% overlap, 75% opacity)
    if (fs.existsSync(stampPath)) {
      doc.save();
      doc.opacity(0.75);
      doc.image(stampPath, 375, verifyY - 15, { width: 75, height: 75 });
      doc.restore();
    }

    doc.fillColor('#111827').fontSize(9).text('Principal', 400, verifyY + 50, { align: 'center', width: 120 });
    doc.fontSize(7.5).fillColor('#6b7280').text('Sorabyte Public School', 400, verifyY + 60, { align: 'center', width: 120 });

    // 6. Footer
    doc.fontSize(7.5).fillColor('#9ca3af').text(
      'This is a system-generated receipt for Sorabyte Public School and does not require a physical signature.',
      40, 780, { align: 'center' }
    );

    doc.end();
  }

  /**
   * Simple number to words converter for INR
   */
  numberToWords(num) {
    const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

    if (num === 0) return 'Zero';

    function convert(n) {
      if (n < 20) return ones[n];
      if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 !== 0 ? ' ' + ones[n % 10] : '');
      if (n < 1000) return ones[Math.floor(n / 100)] + ' Hundred' + (n % 100 !== 0 ? ' ' + convert(n % 100) : '');
      if (n < 100000) return convert(Math.floor(n / 1000)) + ' Thousand' + (n % 1000 !== 0 ? ' ' + convert(n % 1000) : '');
      if (n < 10000000) return convert(Math.floor(n / 100000)) + ' Lakh' + (n % 100000 !== 0 ? ' ' + convert(n % 100000) : '');
      return convert(Math.floor(n / 10000000)) + ' Crore' + (n % 10000000 !== 0 ? ' ' + convert(n % 10000000) : '');
    }

    return convert(num);
  }

  async updateStudentTransportFee(studentId, newFee, academicYear = '2026-2027') {
    const Student = require('../models/Student');
    const FeeLedger = require('../models/FeeLedger');

    // 1. Update Student profile
    const student = await Student.findByIdAndUpdate(studentId, { transportFee: newFee }, { new: true });
    if (!student) throw new Error('Student not found');

    // 2. Update all active months in their current ledger to use this new fee
    const ledger = await FeeLedger.findOne({ studentId, academicYear });
    if (ledger) {
      ledger.monthlyFees.forEach(m => {
        if (m.transportStatus !== 'EXEMPTED') {
          // Update if UNPAID, PARTIAL, or if it's PAID but they paid 0 (meaning it was a 0-fee month)
          if (m.transportStatus === 'UNPAID' || m.transportStatus === 'PARTIAL' || (m.transportStatus === 'PAID' && m.transportPaidAmount === 0)) {
            m.transportAmount = newFee;
          }
        }
      });
      ledger.markModified('monthlyFees');
      await ledger.save();
    }

    return student;
  }

  /**
   * Dedicated Read-Only Fee Report Data Generator
   * Uses optimized batch queries with .lean() to prevent N+1 queries.
   */
  async getFeeReportData(options = {}) {
    const {
      academicYear = '2026-2027',
      classId = 'ALL',
      month = 'ALL',
      reportType = 'class-summary',
      paymentStatus = 'ALL',
      studentId = null,
    } = options;

    const FeeLedger = require('../models/FeeLedger');
    const FeeTransaction = require('../models/FeeTransaction');
    const FeeWaiver = require('../models/FeeWaiver');

    // 1. Build Student Query
    const studentQuery = { status: 'Active' };
    if (classId && classId !== 'ALL') {
      studentQuery.class = classId;
    }
    if (studentId) {
      studentQuery._id = studentId;
    }

    const students = await Student.find(studentQuery)
      .populate('class', 'name section tuitionFee')
      .select('fullName rollNumber studentId fatherName emergencyContact parentPhone transportMode transportFee discountPercentage admissionDate createdAt class status')
      .sort({ rollNumber: 1 })
      .lean();

    if (!students || students.length === 0) {
      return {
        metadata: { academicYear, classId, month, reportType, paymentStatus, generatedAt: new Date() },
        summary: { totalStudents: 0, paidStudents: 0, partiallyPaidStudents: 0, dueStudents: 0, totalExpectedFee: 0, totalCollected: 0, totalDue: 0 },
        details: [],
        classSummary: [],
        monthSummary: [],
        feeWaivers: []
      };
    }

    const studentIds = students.map(s => s._id);
    const sessionStart = new Date(`${academicYear.split('-')[0]}-04-01T00:00:00.000Z`);
    const sessionEnd = new Date(`${Number(academicYear.split('-')[0]) + 1}-03-31T23:59:59.999Z`);
    const officialWaiverRecords = await FeeWaiver.find({ academicYear, studentId: { $in: studentIds }, status: 'Active', effectiveFrom: { $lte: sessionEnd }, $or: [{ effectiveUntil: null }, { effectiveUntil: { $gte: sessionStart } }] }).lean();
    const waiverMap = new Map();
    officialWaiverRecords.forEach((waiver) => {
      const key = waiver.studentId.toString();
      if (!waiverMap.has(key)) waiverMap.set(key, []);
      waiverMap.get(key).push(waiver);
    });

    // 2. Fetch Fee Ledgers and Transactions in parallel (Single batch query)
    const [ledgers, transactions] = await Promise.all([
      FeeLedger.find({ academicYear, studentId: { $in: studentIds } }).lean(),
      FeeTransaction.find({ academicYear, student: { $in: studentIds }, status: 'Paid' })
        .sort({ paymentDate: -1 })
        .select('student amount month paymentDate paymentMode receiptNumber transactionId type remarks status transportAmount customFees allocations')
        .lean()
    ]);

    const calendarMonthNames = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];
    const getKolkataMonthName = (dateValue) => {
      if (!dateValue) return null;
      const d = new Date(dateValue);
      if (Number.isNaN(d.getTime())) return null;
      const monthNum = Number(new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Kolkata',
        month: 'numeric',
      }).format(d));
      return calendarMonthNames[monthNum - 1] || null;
    };

    // Create lookup maps
    const ledgerMap = new Map();
    ledgers.forEach(l => ledgerMap.set(l.studentId.toString(), l));

    const lastPaymentMap = new Map();
    const studentTransactionsMap = new Map();
    transactions.forEach(t => {
      const sKey = t.student.toString();
      if (!lastPaymentMap.has(sKey)) {
        lastPaymentMap.set(sKey, t.paymentDate);
      }
      if (!studentTransactionsMap.has(sKey)) {
        studentTransactionsMap.set(sKey, []);
      }
      studentTransactionsMap.get(sKey).push(t);
    });

    const allMonths = [
      'April', 'May', 'June', 'July', 'August', 'September',
      'October', 'November', 'December', 'January', 'February', 'March'
    ];

    const monthMapping = {
      'April': { idx: 3, offset: 0 },
      'May': { idx: 4, offset: 0 },
      'June': { idx: 5, offset: 0 },
      'July': { idx: 6, offset: 0 },
      'August': { idx: 7, offset: 0 },
      'September': { idx: 8, offset: 0 },
      'October': { idx: 9, offset: 0 },
      'November': { idx: 10, offset: 0 },
      'December': { idx: 11, offset: 0 },
      'January': { idx: 0, offset: 1 },
      'February': { idx: 1, offset: 1 },
      'March': { idx: 2, offset: 1 }
    };

    const startYear = parseInt(academicYear.split('-')[0]) || 2026;
    const requestedMonths = Array.isArray(month) ? month : String(month || 'ALL').split(',').map((item) => item.trim()).filter(Boolean);
    const isAllMonths = requestedMonths.length === 0 || requestedMonths.includes('ALL');
    const targetMonths = isAllMonths
      ? allMonths
      : allMonths.filter((monthName) => requestedMonths.includes(monthName));

    // Process per-student fee details
    const studentReportList = [];

    students.forEach(student => {
      const sIdStr = student._id.toString();
      const ledger = ledgerMap.get(sIdStr);
      const studentTxs = studentTransactionsMap.get(sIdStr) || [];
      const admissionDate = student.admissionDate || student.createdAt || new Date();
      const studentWaivers = waiverMap.get(sIdStr) || [];
      const officialWaivedAmount = studentWaivers.reduce((sum, waiver) => sum + Math.max(0, Number(waiver.waivedAmount) || 0), 0);

      // Build exact per-custom-fee payment slices from valid (status='Paid') receipts only.
      const customPaymentsById = new Map();
      const customPaymentsByName = new Map();
      studentTxs.forEach((tx) => {
        if (!Array.isArray(tx.customFees) || tx.customFees.length === 0) return;
        const collectionMonth = getKolkataMonthName(tx.paymentDate);
        tx.customFees.forEach((cfTx) => {
          const cfAmt = Math.max(0, Number(cfTx.amount) || 0);
          if (cfAmt <= 0) return;
          const slice = {
            txId: tx._id,
            receiptNumber: tx.receiptNumber || tx.transactionId || '-',
            paymentDate: tx.paymentDate || null,
            collectionMonth,
            amount: cfAmt,
            paymentMode: tx.paymentMode || 'CASH',
          };
          if (cfTx.customFeeId) {
            const key = String(cfTx.customFeeId);
            if (!customPaymentsById.has(key)) customPaymentsById.set(key, []);
            customPaymentsById.get(key).push(slice);
          } else if (cfTx.name) {
            const nameKey = String(cfTx.name).trim().toLowerCase();
            if (!customPaymentsByName.has(nameKey)) customPaymentsByName.set(nameKey, []);
            customPaymentsByName.get(nameKey).push(slice);
          }
        });
      });

      let studentTotalExpected = 0;
      let studentTotalPaid = 0;
      const monthBreakdown = [];
      let admissionDiscountWaived = 0;
      const customFees = Array.isArray(ledger?.customFees) ? ledger.customFees : [];
      const enrichedCustomFees = customFees.map((fee) => {
        const feeIdStr = fee._id ? String(fee._id) : '';
        const nameKey = String(fee.name || '').trim().toLowerCase();
        const sameNameCount = customFees.filter((item) => String(item.name || '').trim().toLowerCase() === nameKey).length;
        const matchedById = feeIdStr ? (customPaymentsById.get(feeIdStr) || []) : [];
        const matchedByName = (matchedById.length === 0 && sameNameCount === 1 && nameKey)
          ? (customPaymentsByName.get(nameKey) || [])
          : [];
        const payments = [...matchedById, ...matchedByName].sort(
          (a, b) => new Date(b.paymentDate || 0).getTime() - new Date(a.paymentDate || 0).getTime()
        );
        const amount = Math.max(0, Number(fee.amount) || 0);
        const paidAmount = Math.max(0, Number(fee.paidAmount) || 0);
        const dueAmount = Math.max(0, amount - paidAmount);
        const latestPayment = payments.find((p) => p.paymentDate) || null;
        const createdMonth = getKolkataMonthName(fee.createdAt);
        const latestCollectionMonth = latestPayment ? latestPayment.collectionMonth : null;
        const unmappedCollection = paidAmount > 0 && payments.length === 0;
        const txMatchedPaid = payments.reduce((sum, p) => sum + p.amount, 0);
        const unmappedPaidRemainder = Math.max(0, paidAmount - txMatchedPaid);

        return {
          id: fee._id,
          name: fee.name,
          amount,
          paidAmount,
          dueAmount,
          status: fee.status,
          remarks: fee.remarks || '',
          createdAt: fee.createdAt || null,
          createdMonth,
          payments,
          lastPaymentDate: latestPayment?.paymentDate || null,
          collectionMonth: latestCollectionMonth,
          month: latestCollectionMonth || createdMonth || null,
          unmappedCollection,
          unmappedPaidRemainder,
        };
      });

      // Compute custom-fee contribution strictly scoped to targetMonths (never leaking into unrelated months).
      const customByMonth = new Map();
      const addToCustomMonth = (mName, expAmt, paidAmt, dueAmt) => {
        if (!mName) return;
        const curr = customByMonth.get(mName) || { expected: 0, paid: 0, due: 0 };
        curr.expected += expAmt;
        curr.paid += paidAmt;
        curr.due += dueAmt;
        customByMonth.set(mName, curr);
      };

      let customFeeExpectedForFilter = 0;
      let customFeePaidForFilter = 0;
      enrichedCustomFees.forEach((fee) => {
        // Attribute every paid slice to its actual collection month.
        const paidByMonth = new Map();
        fee.payments.forEach((p) => {
          if (!p.collectionMonth) return;
          paidByMonth.set(p.collectionMonth, (paidByMonth.get(p.collectionMonth) || 0) + p.amount);
        });
        paidByMonth.forEach((amt, mName) => {
          addToCustomMonth(mName, amt, amt, 0);
        });
        // Attribute any remaining unpaid balance to the custom fee's creation month (never broadcast to all months).
        if (fee.dueAmount > 0 && fee.createdMonth) {
          addToCustomMonth(fee.createdMonth, fee.dueAmount, 0, fee.dueAmount);
        }

        if (isAllMonths) {
          customFeeExpectedForFilter += fee.amount;
          customFeePaidForFilter += fee.paidAmount;
        } else {
          let filteredPaid = 0;
          let filteredDue = 0;
          targetMonths.forEach((mName) => {
            filteredPaid += paidByMonth.get(mName) || 0;
          });
          if (fee.dueAmount > 0 && fee.createdMonth && targetMonths.includes(fee.createdMonth)) {
            filteredDue = fee.dueAmount;
          }
          customFeeExpectedForFilter += filteredPaid + filteredDue;
          customFeePaidForFilter += filteredPaid;
        }
      });

      const monthlyFeeMap = new Map((ledger?.monthlyFees || []).map((item) => [item.month, item]));

      targetMonths.forEach(mName => {
        let mAmount = 0;
        let mPaid = 0;
        let mStatus = 'UNPAID';
        let tuitionExpected = 0;
        let transportExpected = 0;
        let discountAmount = 0;
        let monthPaidOn = null;
        let manualWaived = false;
        let waiverReason = '';
        let waivedAt = null;

        if (ledger && ledger.monthlyFees) {
          const mItem = monthlyFeeMap.get(mName);
          if (mItem) {
            const tuitionExp = mItem.status === 'EXEMPTED' ? 0 : (mItem.amount || 0);
            const transportExp = mItem.transportStatus === 'EXEMPTED' ? 0 : (mItem.transportAmount || 0);
            tuitionExpected = tuitionExp;
            transportExpected = transportExp;
            manualWaived = Boolean(mItem.manualWaived);
            waiverReason = mItem.waiverReason || '';
            waivedAt = mItem.waivedAt || null;

            const mapping = monthMapping[mName];
            if (manualWaived) {
              // Use the exact waived amount saved when the admin waived this month.
              discountAmount = Math.max(0, Number(mItem.waivedAmount) || 0);
            } else {
              if (mapping && Number(student.discountPercentage) > 0) {
                const monthEndDate = new Date(startYear + mapping.offset, mapping.idx + 1, 0, 23, 59, 59, 999);
                if (new Date(admissionDate) <= monthEndDate) {
                  discountAmount = Math.round((Number(student.class?.tuitionFee) || 0) * Math.min(100, Number(student.discountPercentage)) / 100);
                }
              }
              if (mapping && (mItem.status === 'EXEMPTED' || mItem.transportStatus === 'EXEMPTED')) {
                const monthEndDate = new Date(startYear + mapping.offset, mapping.idx + 1, 0, 23, 59, 59, 999);
                if (new Date(admissionDate) <= monthEndDate) {
                  if (mItem.status === 'EXEMPTED') discountAmount = Math.max(discountAmount, Number(student.class?.tuitionFee) || 0);
                  if (mItem.transportStatus === 'EXEMPTED' && student.transportMode === 'School Bus') {
                    discountAmount += Number(student.transportFee) || 0;
                  }
                }
              }
            }
            mAmount = tuitionExp + transportExp;

            monthPaidOn = mItem.paidOn || null;
            const tuitionPaid = mItem.paidAmount || 0;
            const transportPaid = mItem.transportPaidAmount || 0;
            mPaid = tuitionPaid + transportPaid;

            if (mItem.status === 'EXEMPTED' && (mItem.transportStatus === 'EXEMPTED' || transportExp === 0)) {
              mStatus = 'EXEMPTED';
            } else if (mPaid >= mAmount && mAmount > 0) {
              mStatus = 'PAID';
            } else if (mPaid > 0) {
              mStatus = 'PARTIAL';
            } else {
              mStatus = 'UNPAID';
            }
          }
        } else {
          // If ledger not present, calculate baseline expected
          const mapping = monthMapping[mName];
          if (mapping) {
            const monthYear = startYear + mapping.offset;
            const monthIdxVal = mapping.idx;
            const monthEndDate = new Date(monthYear, monthIdxVal + 1, 0, 23, 59, 59, 999);
            const isExempted = admissionDate > monthEndDate;

            if (!isExempted && student.class && student.class.tuitionFee) {
              const discount = student.discountPercentage || 0;
              const tuitionBase = Math.round(student.class.tuitionFee * (1 - (discount / 100)));
              const transportBase = student.transportMode === 'School Bus' ? (student.transportFee || 0) : 0;
              tuitionExpected = tuitionBase;
              transportExpected = transportBase;
              discountAmount = Math.round((Number(student.class.tuitionFee) || 0) * Math.min(100, Number(discount) || 0) / 100);
              mAmount = tuitionBase + transportBase;
              if (discount >= 100 && tuitionBase === 0 && transportBase === 0) mStatus = 'EXEMPTED';
            } else {
              mStatus = 'EXEMPTED';
            }
          }
        }

        studentTotalExpected += mAmount;
        studentTotalPaid += mPaid;
        admissionDiscountWaived += Math.max(0, discountAmount);

        monthBreakdown.push({
          month: mName,
          expected: mAmount,
          tuitionExpected,
          transportExpected,
          discountAmount,
          manualWaived,
          waiverReason,
          waivedAt,
          paidOn: monthPaidOn,
          paid: mPaid,
          due: Math.max(0, mAmount - mPaid),
          status: mStatus
        });
      });

      studentTotalExpected += customFeeExpectedForFilter;
      studentTotalPaid += customFeePaidForFilter;
      const applicableOfficialWaiver = targetMonths.length === allMonths.length ? officialWaivedAmount : 0;
      const totalWaivedAmount = admissionDiscountWaived + applicableOfficialWaiver;
      const studentTotalDue = Math.max(0, studentTotalExpected - studentTotalPaid - applicableOfficialWaiver);
      let overallStatus = 'UNPAID';
      if (studentTotalDue <= 0 && totalWaivedAmount > 0) {
        overallStatus = studentTotalPaid > 0 ? 'SETTLED_MAAFI' : 'EXEMPTED';
      } else if (studentTotalExpected > 0 && studentTotalPaid >= studentTotalExpected) {
        overallStatus = 'PAID';
      } else if (studentTotalPaid > 0) {
        overallStatus = 'PARTIAL';
      } else if (studentTotalExpected === 0) {
        overallStatus = 'EXEMPTED';
      } else {
        overallStatus = 'DUE';
      }

      // Filter by payment status if specified
      let matchesFilter = true;
      if (paymentStatus === 'PAID' && overallStatus !== 'PAID') matchesFilter = false;
      if (paymentStatus === 'PARTIAL' && overallStatus !== 'PARTIAL') matchesFilter = false;
      if (paymentStatus === 'DUE' && overallStatus !== 'DUE' && overallStatus !== 'UNPAID') matchesFilter = false;
      if (paymentStatus === 'SETTLED_MAAFI' && (!(totalWaivedAmount > 0) || (overallStatus !== 'SETTLED_MAAFI' && overallStatus !== 'EXEMPTED'))) matchesFilter = false;

      if (matchesFilter) {
        studentReportList.push({
          id: student._id,
          studentId: student.studentId || 'N/A',
          rollNumber: student.rollNumber || '-',
          fullName: student.fullName || 'N/A',
          className: student.class ? student.class.name : 'N/A',
          section: student.class ? (student.class.section || '-') : '-',
          fatherName: student.fatherName || '-',
          parentPhone: student.parentPhone || student.emergencyContact || '-',
          discountPercentage: Number(student.discountPercentage) || 0,
          admissionDate: student.admissionDate || student.createdAt || null,
          classTuitionFee: Number(student.class?.tuitionFee) || 0,
          customFees: enrichedCustomFees,
          customByMonth: Array.from(customByMonth.entries()).map(([mName, vals]) => ({
            month: mName,
            expected: vals.expected,
            paid: vals.paid,
            due: vals.due,
          })),
          totalFee: studentTotalExpected,
          paidAmount: studentTotalPaid,
          dueAmount: studentTotalDue,
          waivedAmount: totalWaivedAmount,
          paymentStatus: overallStatus,
          lastPaymentDate: lastPaymentMap.get(sIdStr) || null,
          monthBreakdown,

        });
      }
    });

    // Sort studentReportList primarily by Class Name (natural/numeric) and secondarily by Roll Number (numeric)
    studentReportList.sort((a, b) => {
      const classCompare = (a.className || '').localeCompare((b.className || ''), undefined, { numeric: true, sensitivity: 'base' });
      if (classCompare !== 0) return classCompare;

      const rollA = parseInt(a.rollNumber, 10);
      const rollB = parseInt(b.rollNumber, 10);
      if (!isNaN(rollA) && !isNaN(rollB)) {
        return rollA - rollB;
      }
      return String(a.rollNumber || '').localeCompare(String(b.rollNumber || ''), undefined, { numeric: true, sensitivity: 'base' });
    });

    // Build Flat Transactions List for transaction-level table views & Excel/PDF exports
    const flatTransactions = [];
    studentReportList.forEach(s => {
      const sTxs = studentTransactionsMap.get(String(s.id)) || [];
      if (sTxs.length > 0) {
        sTxs.forEach(t => {
          const txCustomFees = Array.isArray(t.customFees)
            ? t.customFees.map((cf) => ({
                customFeeId: cf.customFeeId || null,
                name: cf.name || 'Custom Fee',
                amount: Math.max(0, Number(cf.amount) || 0),
                remarks: cf.remarks || '',
              }))
            : [];
          const txAllocations = Array.isArray(t.allocations)
            ? t.allocations.map((a) => ({
                month: a.month || '',
                tuitionAmount: Math.max(0, Number(a.tuitionAmount) || 0),
                transportAmount: Math.max(0, Number(a.transportAmount) || 0),
                remainingDue: Math.max(0, Number(a.remainingDue) || 0),
              }))
            : [];
          const customFeeTotal = txCustomFees.reduce((sum, cf) => sum + cf.amount, 0);
          const regularFeeTotal = Math.max(0, (Number(t.amount) || 0) - customFeeTotal);
          const feeMonths = txAllocations.length > 0
            ? txAllocations.map((a) => a.month).filter(Boolean)
            : (Array.isArray(t.month) ? t.month : String(t.month || '').split(','))
                .map((m) => String(m).trim())
                .filter((m) => m && m.toLowerCase() !== 'custom fee');
          flatTransactions.push({
            id: t._id || (s.id + '-' + (t.receiptNumber || t.month)),
            studentObjId: s.id,
            studentId: s.studentId,
            rollNumber: s.rollNumber,
            fullName: s.fullName,
            className: s.className,
            section: s.section,
            fatherName: s.fatherName,
            parentPhone: s.parentPhone,
            month: Array.isArray(t.month) ? t.month.join(', ') : (t.month || 'N/A'),
            feeMonths,
            collectionMonth: getKolkataMonthName(t.paymentDate),
            transportAmount: Math.max(0, Number(t.transportAmount) || 0),
            customFees: txCustomFees,
            allocations: txAllocations,
            customFeeTotal,
            regularFeeTotal,
            expectedFee: s.totalFee,
            paidAmount: s.paidAmount,
            dueAmount: s.dueAmount,
            paymentStatus: s.paymentStatus,
            paymentDate: t.paymentDate || null,
            transactionAmount: t.amount || 0,
            paymentMode: t.paymentMode || 'CASH',
            receiptNumber: t.receiptNumber || t.transactionId || '-'
          });
        });
      } else {
        flatTransactions.push({
          id: s.id + '-no-tx',
          studentObjId: s.id,
          studentId: s.studentId,
          rollNumber: s.rollNumber,
          fullName: s.fullName,
          className: s.className,
          section: s.section,
          fatherName: s.fatherName,
          parentPhone: s.parentPhone,
          month: month !== 'ALL' ? month : 'Full Session',
          feeMonths: [],
          collectionMonth: null,
          transportAmount: 0,
          customFees: [],
          allocations: [],
          customFeeTotal: 0,
          regularFeeTotal: 0,
          expectedFee: s.totalFee,
          paidAmount: s.paidAmount,
          dueAmount: s.dueAmount,
          paymentStatus: s.paymentStatus,
          paymentDate: s.lastPaymentDate || null,
          transactionAmount: 0,
          paymentMode: '-',
          receiptNumber: '-'
        });
      }
    });

    // 3. Compute Aggregated Summary Metrics
    let totalExpectedFee = 0;
    let totalCollected = 0;
    let totalDue = 0;
    let paidStudents = 0;
    let partiallyPaidStudents = 0;
    let dueStudents = 0;

    studentReportList.forEach(s => {
      totalExpectedFee += s.totalFee;
      totalCollected += s.paidAmount;
      totalDue += s.dueAmount;

      if (s.paymentStatus === 'PAID') paidStudents++;
      else if (s.paymentStatus === 'PARTIAL') partiallyPaidStudents++;
      else dueStudents++;
    });

    const summary = {
      totalStudents: studentReportList.length,
      paidStudents,
      partiallyPaidStudents,
      dueStudents,
      totalExpectedFee,
      totalCollected,
      totalDue
    };

    // 4. Compute Class-wise Summary Breakdown
    const classMap = new Map();
    studentReportList.forEach(s => {
      const cName = s.className;
      if (!classMap.has(cName)) {
        classMap.set(cName, {
          className: cName,
          section: s.section,
          totalStudents: 0,
          paidStudents: 0,
          partiallyPaidStudents: 0,
          dueStudents: 0,
          totalExpectedFee: 0,
          totalCollected: 0,
          totalDue: 0,
          students: []
        });
      }
      const cObj = classMap.get(cName);
      cObj.totalStudents++;
      cObj.totalExpectedFee += s.totalFee;
      cObj.totalCollected += s.paidAmount;
      cObj.totalDue += s.dueAmount;
      if (s.paymentStatus === 'PAID') cObj.paidStudents++;
      else if (s.paymentStatus === 'PARTIAL') cObj.partiallyPaidStudents++;
      else cObj.dueStudents++;

      cObj.students.push(s);
    });

    const classSummary = Array.from(classMap.values());
    classSummary.sort((a, b) => a.className.localeCompare(b.className, undefined, { numeric: true, sensitivity: 'base' }));

    // 5. Compute Month-wise Summary Breakdown (Regular fee months + Custom fees mapped strictly to their month)
    const monthSummaryMap = new Map();
    targetMonths.forEach(mName => {
      monthSummaryMap.set(mName, {
        month: mName,
        totalStudents: 0,
        paidStudents: 0,
        dueStudents: 0,
        regularExpected: 0,
        regularCollected: 0,
        regularDue: 0,
        customExpected: 0,
        customCollected: 0,
        customDue: 0,
        totalExpectedFee: 0,
        totalCollected: 0,
        totalDue: 0
      });
    });

    studentReportList.forEach(s => {
      s.monthBreakdown.forEach(mb => {
        if (monthSummaryMap.has(mb.month)) {
          const mObj = monthSummaryMap.get(mb.month);
          mObj.totalStudents++;
          mObj.regularExpected += mb.expected;
          mObj.regularCollected += mb.paid;
          mObj.regularDue += mb.due;
          mObj.totalExpectedFee += mb.expected;
          mObj.totalCollected += mb.paid;
          mObj.totalDue += mb.due;
          if (mb.status === 'PAID') mObj.paidStudents++;
          else mObj.dueStudents++;
        }
      });
      (s.customByMonth || []).forEach(cm => {
        if (monthSummaryMap.has(cm.month)) {
          const mObj = monthSummaryMap.get(cm.month);
          mObj.customExpected += cm.expected;
          mObj.customCollected += cm.paid;
          mObj.customDue += cm.due;
          mObj.totalExpectedFee += cm.expected;
          mObj.totalCollected += cm.paid;
          mObj.totalDue += cm.due;
        }
      });
    });

    // 6. Compute Collection-month Summary (actual cash/online money collected in each calendar month)
    const collectionSummaryMap = new Map();
    allMonths.forEach((mName) => {
      collectionSummaryMap.set(mName, {
        month: mName,
        regularCollected: 0,
        customCollected: 0,
        totalCollected: 0,
        receiptCount: 0,
      });
    });
    flatTransactions.forEach((tx) => {
      if (!(Number(tx.transactionAmount) > 0) || !tx.collectionMonth) return;
      if (!collectionSummaryMap.has(tx.collectionMonth)) return;
      const bucket = collectionSummaryMap.get(tx.collectionMonth);
      bucket.regularCollected += Number(tx.regularFeeTotal || 0);
      bucket.customCollected += Number(tx.customFeeTotal || 0);
      bucket.totalCollected += Number(tx.transactionAmount || 0);
      bucket.receiptCount += 1;
    });

    const monthSummary = Array.from(monthSummaryMap.values());
    const collectionSummary = Array.from(collectionSummaryMap.values());
    const includedStudentIds = studentReportList.map((student) => student.id);
    const feeWaivers = await FeeWaiver.find({
      academicYear,
      studentId: { $in: includedStudentIds },
    })
      .populate({ path: 'studentId', select: 'fullName studentId', populate: { path: 'class', select: 'name' } })
      .sort({ effectiveFrom: -1 })
      .lean();

    return {
      metadata: {
        academicYear,
        classId,
        month,
        reportType,
        paymentStatus,
        generatedAt: new Date()
      },
      summary,
      details: studentReportList,
      classSummary,
      monthSummary,
      collectionSummary,
      feeWaivers: feeWaivers.map((waiver) => ({
        id: waiver._id,
        studentId: waiver.studentId?._id || null,
        studentName: waiver.studentId?.fullName || 'N/A',
        studentCode: waiver.studentId?.studentId || 'N/A',
        className: waiver.studentId?.class?.name || 'N/A',
        percentage: waiver.percentage,
        waivedAmount: Number(waiver.waivedAmount) || 0,
        effectiveFrom: waiver.effectiveFrom,
        effectiveUntil: waiver.effectiveUntil,
        status: waiver.status,
        reason: waiver.remarks || '',
      })),
      transactionsList: flatTransactions
    };
  }

  /**
   * Add a custom fee for a student
   */
  async addCustomFee(studentId, { name, amount, remarks, academicYear = '2026-2027', createdBy }) {
    const Student = require('../models/Student');
    const FeeLedger = require('../models/FeeLedger');

    if (!studentId) throw new Error('Student ID is required');
    if (!name || typeof name !== 'string' || !name.trim()) throw new Error('Fee name is required');

    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || !isFinite(parsedAmount) || parsedAmount <= 0) {
      throw new Error('Fee amount must be a valid number greater than 0');
    }

    const student = await Student.findById(studentId).populate('class');
    if (!student) throw new Error('Student not found');

    const tuitionFee = student.class?.tuitionFee || 0;
    const ledger = await this.ensureFeeLedger(student._id, academicYear, tuitionFee);

    if (!ledger.customFees) ledger.customFees = [];

    ledger.customFees.push({
      name: name.trim(),
      amount: parsedAmount,
      paidAmount: 0,
      status: 'UNPAID',
      remarks: remarks ? remarks.trim() : '',
      createdAt: new Date(),
      createdBy: createdBy || null
    });

    ledger.markModified('customFees');
    await ledger.save();

    // Invalidate dashboard stats cache
    const adminService = require('./adminService');
    adminService.invalidateDashboardStatsCache();

    return await this.getStudentFeeDetails(student.class._id, student.rollNumber, academicYear);
  }

  /**
   * Delete an unpaid custom fee
   */
  async deleteCustomFee(studentId, customFeeId, academicYear = '2026-2027') {
    const Student = require('../models/Student');
    const FeeLedger = require('../models/FeeLedger');

    const student = await Student.findById(studentId).populate('class');
    if (!student) throw new Error('Student not found');

    const ledger = await FeeLedger.findOne({ studentId: student._id, academicYear });
    if (!ledger) throw new Error('Fee ledger not found for this student');

    if (!ledger.customFees) ledger.customFees = [];

    const cfIndex = ledger.customFees.findIndex(cf => cf._id.toString() === customFeeId.toString());
    if (cfIndex === -1) throw new Error('Custom fee not found');

    const cfItem = ledger.customFees[cfIndex];
    if (cfItem.paidAmount > 0 || cfItem.status === 'PAID' || cfItem.status === 'PARTIAL') {
      throw new Error('This custom fee cannot be deleted because payment has already been recorded.');
    }

    ledger.customFees.splice(cfIndex, 1);
    ledger.markModified('customFees');
    await ledger.save();

    // Invalidate dashboard stats cache
    const adminService = require('./adminService');
    adminService.invalidateDashboardStatsCache();

    return await this.getStudentFeeDetails(student.class._id, student.rollNumber, academicYear);
  }

  /**
   * Atomically reverse a posted fee receipt without deleting the audit record.
   * Restores exact tuition, transport, and custom fee balances on FeeLedger.
   */
  async reversePayment(transactionId, { userId = null, reason = '' } = {}) {
    const mongoose = require('mongoose');
    const FeeLedger = require('../models/FeeLedger');
    if (!mongoose.isValidObjectId(transactionId)) {
      const err = new Error('Invalid transaction ID');
      err.statusCode = 400;
      throw err;
    }

    const tx = await FeeTransaction.findById(transactionId);
    if (!tx) {
      const err = new Error('Receipt transaction not found');
      err.statusCode = 404;
      throw err;
    }

    if (tx.status !== 'Paid') {
      const err = new Error(
        tx.status === 'Reversed'
          ? 'This receipt has already been reversed.'
          : `Only Paid receipts can be reversed (current status: ${tx.status}).`
      );
      err.statusCode = 409;
      throw err;
    }

    const student = await Student.findById(tx.student).populate('class');
    if (!student) {
      const err = new Error('Student record for this receipt was not found');
      err.statusCode = 404;
      throw err;
    }

    const ledger = await FeeLedger.findOne({
      studentId: student._id,
      academicYear: tx.academicYear,
    });
    if (!ledger) {
      const err = new Error('Fee ledger not found for this student and session');
      err.statusCode = 404;
      throw err;
    }

    const academicMonthsOrder = [
      'April', 'May', 'June', 'July', 'August', 'September',
      'October', 'November', 'December', 'January', 'February', 'March',
    ];
    const nowIst = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    const currentAcademicMonthIdx = nowIst.getMonth() >= 3
      ? nowIst.getMonth() - 3
      : nowIst.getMonth() + 9;

    const recomputeMonthStatus = (entry) => {
      if (entry.status === 'EXEMPTED') return 'EXEMPTED';
      const totalAmt = Math.max(0, Number(entry.amount || 0));
      const paidAmt = Math.max(0, Number(entry.paidAmount || 0));
      if (paidAmt >= totalAmt && totalAmt > 0) return 'PAID';
      if (paidAmt > 0) return 'PARTIAL';
      return 'UNPAID';
    };

    const recomputeTransportStatus = (entry) => {
      if (entry.transportStatus === 'EXEMPTED') return 'EXEMPTED';
      const tTotal = Math.max(0, Number(entry.transportAmount || 0));
      const tPaid = Math.max(0, Number(entry.transportPaidAmount || 0));
      if (tTotal > 0 && tPaid >= tTotal) return 'PAID';
      return 'UNPAID';
    };

    // Build plan on a safe clone first — fail closed if ledger cannot reconcile
    const plannedMonthly = ledger.monthlyFees.map((m) => ({
      month: m.month,
      amount: Number(m.amount || 0),
      paidAmount: Number(m.paidAmount || 0),
      transportAmount: Number(m.transportAmount || 0),
      transportPaidAmount: Number(m.transportPaidAmount || 0),
      status: m.status,
      transportStatus: m.transportStatus,
    }));
    const plannedCustom = (ledger.customFees || []).map((c) => ({
      _id: c._id,
      amount: Number(c.amount || 0),
      paidAmount: Number(c.paidAmount || 0),
      status: c.status,
    }));

    // 1. Reverse custom fees first
    let customReversed = 0;
    if (Array.isArray(tx.customFees) && tx.customFees.length > 0) {
      for (const txCf of tx.customFees) {
        const cfAmt = Math.max(0, Number(txCf.amount || 0));
        if (cfAmt <= 0) continue;
        const target = plannedCustom.find(
          (c) => txCf.customFeeId && String(c._id) === String(txCf.customFeeId)
        );
        if (!target || target.paidAmount < cfAmt) {
          const err = new Error(
            `Cannot safely reverse custom fee "${txCf.name || 'item'}": paid balance does not match receipt.`
          );
          err.statusCode = 409;
          throw err;
        }
        target.paidAmount = Math.max(0, target.paidAmount - cfAmt);
        target.status = target.paidAmount >= target.amount ? 'PAID' : target.paidAmount > 0 ? 'PARTIAL' : 'UNPAID';
        customReversed += cfAmt;
      }
    }

    // 2. Reverse monthly tuition + transport allocations
    if (Array.isArray(tx.allocations) && tx.allocations.length > 0) {
      for (const alloc of tx.allocations) {
        const entry = plannedMonthly.find((m) => m.month === alloc.month);
        if (!entry) {
          const err = new Error(`Month "${alloc.month}" not found in fee ledger for reversal.`);
          err.statusCode = 409;
          throw err;
        }
        const tRev = Math.max(0, Number(alloc.transportAmount || 0));
        const tuRev = Math.max(0, Number(alloc.tuitionAmount || 0));
        if (entry.transportPaidAmount < tRev || entry.paidAmount < tuRev) {
          const err = new Error(
            `Cannot safely reverse ${alloc.month}: ledger paid amount is lower than receipt allocation.`
          );
          err.statusCode = 409;
          throw err;
        }
        entry.transportPaidAmount -= tRev;
        entry.paidAmount -= tuRev;
      }
    } else {
      // Legacy receipt fallback (strictly verified, reverse month order)
      const listedMonths = String(tx.month || '')
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean);
      const sortedUniqueMonths = [...new Set(listedMonths)].sort(
        (a, b) => academicMonthsOrder.indexOf(b) - academicMonthsOrder.indexOf(a)
      );

      let remTransport = Math.max(0, Number(tx.transportAmount || 0));
      let remTuition = Math.max(0, Number(tx.amount || 0) - customReversed - remTransport);

      for (const mName of sortedUniqueMonths) {
        const entry = plannedMonthly.find((m) => m.month === mName);
        if (!entry || entry.status === 'EXEMPTED') continue;

        if (remTransport > 0 && entry.transportPaidAmount > 0) {
          const takeT = Math.min(remTransport, entry.transportPaidAmount);
          entry.transportPaidAmount -= takeT;
          remTransport -= takeT;
        }
        if (remTuition > 0 && entry.paidAmount > 0) {
          const takeTu = Math.min(remTuition, entry.paidAmount);
          entry.paidAmount -= takeTu;
          remTuition -= takeTu;
        }
      }

      if (remTransport > 0.01 || remTuition > 0.01) {
        const err = new Error(
          'Cannot safely reverse this legacy receipt automatically: paid ledger balances do not match the full receipt amount.'
        );
        err.statusCode = 409;
        throw err;
      }
    }

    // 3. Apply verified reversal to real Mongoose documents
    for (const p of plannedMonthly) {
      const realEntry = ledger.monthlyFees.find((m) => m.month === p.month);
      if (realEntry) {
        realEntry.paidAmount = p.paidAmount;
        realEntry.transportPaidAmount = p.transportPaidAmount;
        realEntry.status = recomputeMonthStatus(p);
        realEntry.transportStatus = recomputeTransportStatus(p);
        if (realEntry.paidAmount === 0) realEntry.paidOn = null;
      }
    }

    for (const pc of plannedCustom) {
      const realCf = ledger.customFees.find((c) => String(c._id) === String(pc._id));
      if (realCf) {
        realCf.paidAmount = pc.paidAmount;
        realCf.status = pc.status;
      }
    }

    ledger.markModified('monthlyFees');
    if (plannedCustom.length > 0) ledger.markModified('customFees');
    await ledger.save();

    // Mark receipt Reversed atomically — keep immutable audit record & receipt number
    tx.status = 'Reversed';
    tx.reversedAt = new Date();
    tx.reversedBy = userId || null;
    tx.reversalReason = String(reason || 'Reversed by administrator').trim().slice(0, 200);
    await tx.save();

    // Invalidate cached dashboard KPIs so everything reconciles immediately
    const adminService = require('./adminService');
    adminService.invalidateDashboardStatsCache();

    const updatedDetails = await this.getStudentFeeDetails(
      student.class._id,
      student.rollNumber,
      tx.academicYear
    );

    return {
      reversedReceipt: {
        _id: tx._id,
        receiptNumber: tx.receiptNumber,
        amount: tx.amount,
        status: tx.status,
        reversedAt: tx.reversedAt,
        reversalReason: tx.reversalReason,
      },
      studentDetails: updatedDetails,
    };
  }

  /**
   * Independently waives 1 or more selected unpaid fee months for a student
   * directly from the Record Fee Settlement workspace. Never overwrites PAID/PARTIAL receipts.
   */
  async waiveSelectedMonths({ studentId, academicYear, months, includeTransport = true, reason = '', userId = null }) {
    const validMonths = [
      'April', 'May', 'June', 'July', 'August', 'September',
      'October', 'November', 'December', 'January', 'February', 'March',
    ];
    const requested = Array.isArray(months)
      ? [...new Set(months.map((m) => String(m || '').trim()).filter((m) => validMonths.includes(m)))]
      : [];

    if (!studentId || requested.length === 0) {
      const err = new Error('Please select at least one valid fee month to waive.');
      err.statusCode = 400;
      throw err;
    }

    const Student = require('../models/Student');
    const student = await Student.findById(studentId).populate('class');
    if (!student) {
      const err = new Error('Student not found.');
      err.statusCode = 404;
      throw err;
    }

    const targetYear = String(academicYear || student.session || '').trim();
    const tuitionFee = student.class?.tuitionFee || 0;
    const ledger = await this.ensureFeeLedger(student._id, targetYear, tuitionFee);
    if (!ledger) {
      const err = new Error('Fee ledger could not be initialized for this student.');
      err.statusCode = 404;
      throw err;
    }

    const cleanReason = String(reason || '').trim().slice(0, 200);
    const waivedMonths = [];
    const skippedMonths = [];
    let totalWaivedAmount = 0;

    for (const monthName of requested) {
      const entry = ledger.monthlyFees.find((m) => m.month === monthName);
      if (!entry) {
        skippedMonths.push({ month: monthName, reason: 'Month not found' });
        continue;
      }
      if (entry.status === 'EXEMPTED') {
        skippedMonths.push({ month: monthName, reason: 'Already waived' });
        continue;
      }
      if (Number(entry.paidAmount || 0) > 0 || (includeTransport && Number(entry.transportPaidAmount || 0) > 0)) {
        skippedMonths.push({ month: monthName, reason: 'Already has collected payment' });
        continue;
      }

      const tuitionWaived = Math.max(0, Number(entry.amount || 0));
      const transportWaived =
        includeTransport && entry.transportStatus !== 'EXEMPTED'
          ? Math.max(0, Number(entry.transportAmount || 0))
          : 0;
      const monthWaivedTotal = Math.round((tuitionWaived + transportWaived) * 100) / 100;

      entry.manualWaived = true;
      entry.status = 'EXEMPTED';
      entry.amount = 0;
      entry.paidAmount = 0;
      if (includeTransport) {
        entry.transportStatus = 'EXEMPTED';
        entry.transportAmount = 0;
        entry.transportPaidAmount = 0;
      }
      entry.waivedAmount = monthWaivedTotal;
      entry.waiverReason = cleanReason || 'Admin fee waiver';
      entry.waivedAt = new Date();
      entry.waivedBy = userId || null;

      waivedMonths.push(monthName);
      totalWaivedAmount += monthWaivedTotal;
    }

    if (waivedMonths.length === 0) {
      const err = new Error(
        skippedMonths.length > 0
          ? `Selected month(s) could not be waived: ${skippedMonths.map((s) => `${s.month} (${s.reason})`).join(', ')}`
          : 'No eligible unpaid months selected for waiver.'
      );
      err.statusCode = 409;
      throw err;
    }

    ledger.markModified('monthlyFees');
    await ledger.save();

    const adminService = require('./adminService');
    adminService.invalidateDashboardStatsCache();

    const studentDetails = await this.getStudentFeeDetails(
      student.class._id,
      student.rollNumber,
      targetYear
    );

    return {
      waivedMonths,
      skippedMonths,
      totalWaivedAmount: Math.round(totalWaivedAmount * 100) / 100,
      studentDetails,
    };
  }

  /**
   * Reconcile per-month paid amounts strictly from active 'Paid' FeeTransaction records
   * (same payment history source displayed in the Finance page's "Fee activity & adjustments").
   * Never fabricates uncollected money; custom fees and reversed receipts are excluded.
   */
  reconcileMonthlyPaidFromTransactions(monthsMeta, paidTransactions = []) {
    const ACADEMIC_MONTHS = [
      'April', 'May', 'June', 'July', 'August', 'September',
      'October', 'November', 'December', 'January', 'February', 'March',
    ];
    const monthSet = new Set(ACADEMIC_MONTHS);
    const metaByMonth = new Map((monthsMeta || []).map((m) => [m.month, m]));
    const tuPaid = new Map();
    const trPaid = new Map();
    ACADEMIC_MONTHS.forEach((m) => {
      tuPaid.set(m, 0);
      trPaid.set(m, 0);
    });

    const allocatedTxs = [];
    const legacyTxs = [];
    for (const tx of paidTransactions) {
      if (!tx || tx.status !== 'Paid') continue;
      if (Array.isArray(tx.allocations) && tx.allocations.length > 0) {
        allocatedTxs.push(tx);
      } else {
        legacyTxs.push(tx);
      }
    }

    // 1. Exact per-month allocations recorded by modern receipts
    for (const tx of allocatedTxs) {
      const customFeeSum = Array.isArray(tx.customFees)
        ? tx.customFees.reduce((sum, cf) => sum + Math.max(0, Number(cf.amount) || 0), 0)
        : 0;
      const regularAmount = Math.max(0, (Number(tx.amount) || 0) - customFeeSum);
      let allocatedTotal = 0;
      const allocMonths = [];
      for (const alloc of tx.allocations) {
        if (!alloc || !monthSet.has(alloc.month)) continue;
        const tuAmt = Math.max(0, Number(alloc.tuitionAmount) || 0);
        const trAmt = Math.max(0, Number(alloc.transportAmount) || 0);
        tuPaid.set(alloc.month, tuPaid.get(alloc.month) + tuAmt);
        trPaid.set(alloc.month, trPaid.get(alloc.month) + trAmt);
        allocatedTotal += tuAmt + trAmt;
        if (!allocMonths.includes(alloc.month)) allocMonths.push(alloc.month);
      }

      // Guard: if a receipt's collected regular amount exceeds its allocations
      // (e.g. a transport portion was omitted from allocations), credit the remainder
      // to the receipt's own months instead of discarding collected money.
      let unallocated = Math.max(0, regularAmount - allocatedTotal);
      if (unallocated > 0) {
        const rawMonths = Array.isArray(tx.month)
          ? tx.month
          : String(tx.month || '').split(',');
        const fallbackMonths = Array.from(
          new Set([
            ...allocMonths,
            ...rawMonths.map((m) => String(m || '').trim()).filter((m) => monthSet.has(m)),
          ])
        ).sort((a, b) => ACADEMIC_MONTHS.indexOf(a) - ACADEMIC_MONTHS.indexOf(b));

        for (const mName of fallbackMonths) {
          if (unallocated <= 0) break;
          const meta = metaByMonth.get(mName);
          const trExp = meta ? Math.max(0, Number(meta.transportExpected) || 0) : 0;
          const trRoom = Math.max(0, trExp - trPaid.get(mName));
          if (trRoom > 0) {
            const take = Math.min(trRoom, unallocated);
            trPaid.set(mName, trPaid.get(mName) + take);
            unallocated -= take;
          }
        }
        for (const mName of fallbackMonths) {
          if (unallocated <= 0) break;
          const meta = metaByMonth.get(mName);
          const tuExp = meta ? Math.max(0, Number(meta.tuitionExpected) || 0) : 0;
          const tuRoom = Math.max(0, tuExp - tuPaid.get(mName));
          if (tuRoom > 0) {
            const take = Math.min(tuRoom, unallocated);
            tuPaid.set(mName, tuPaid.get(mName) + take);
            unallocated -= take;
          }
        }
        if (unallocated > 0 && fallbackMonths.length > 0) {
          const lastM = fallbackMonths[fallbackMonths.length - 1];
          tuPaid.set(lastM, tuPaid.get(lastM) + unallocated);
        }
      }
    }

    // 2. Legacy receipts without allocations — process chronologically matching recordPayment order
    legacyTxs.sort((a, b) => {
      const da = new Date(a.paymentDate || a.createdAt || 0).getTime();
      const db = new Date(b.paymentDate || b.createdAt || 0).getTime();
      if (da !== db) return da - db;
      return String(a.receiptNumber || '').localeCompare(String(b.receiptNumber || ''));
    });

    for (const tx of legacyTxs) {
      const customFeeSum = Array.isArray(tx.customFees)
        ? tx.customFees.reduce((sum, cf) => sum + Math.max(0, Number(cf.amount) || 0), 0)
        : 0;
      const regularAmount = Math.max(0, (Number(tx.amount) || 0) - customFeeSum);
      if (regularAmount <= 0) continue;

      const rawMonths = Array.isArray(tx.month)
        ? tx.month
        : String(tx.month || '').split(',');
      const validMonths = Array.from(
        new Set(
          rawMonths
            .map((m) => String(m || '').trim())
            .filter((m) => monthSet.has(m))
        )
      ).sort((a, b) => ACADEMIC_MONTHS.indexOf(a) - ACADEMIC_MONTHS.indexOf(b));

      if (validMonths.length === 0) continue;

      if (validMonths.length === 1) {
        const mName = validMonths[0];
        const meta = metaByMonth.get(mName);
        const trExp = meta ? Math.max(0, Number(meta.transportExpected) || 0) : 0;
        const trRoom = Math.max(0, trExp - trPaid.get(mName));
        const hintTr = Math.max(0, Number(tx.transportAmount) || 0);
        const trApply = hintTr > 0
          ? Math.min(regularAmount, hintTr, trRoom)
          : 0;
        const remAfterTr = regularAmount - trApply;
        trPaid.set(mName, trPaid.get(mName) + trApply);

        const tuExp = meta ? Math.max(0, Number(meta.tuitionExpected) || 0) : 0;
        const tuRoom = Math.max(0, tuExp - tuPaid.get(mName));
        const tuApply = Math.min(remAfterTr, tuRoom);
        tuPaid.set(mName, tuPaid.get(mName) + tuApply);

        let leftover = remAfterTr - tuApply;
        if (leftover > 0) {
          const extraTrRoom = Math.max(0, trExp - trPaid.get(mName));
          const extraTr = Math.min(leftover, extraTrRoom);
          trPaid.set(mName, trPaid.get(mName) + extraTr);
          leftover -= extraTr;
        }
        if (leftover > 0) {
          // Preserve genuine overpayment on this single month (due clamps to 0)
          tuPaid.set(mName, tuPaid.get(mName) + leftover);
        }
        continue;
      }

      // Multi-month legacy receipt:
      // (a) Apply declared transportAmount pool to transport room first
      let trPool = Math.min(regularAmount, Math.max(0, Number(tx.transportAmount) || 0));
      let trAppliedTotal = 0;
      if (trPool > 0) {
        for (const mName of validMonths) {
          if (trPool <= 0) break;
          const meta = metaByMonth.get(mName);
          const trExp = meta ? Math.max(0, Number(meta.transportExpected) || 0) : 0;
          const room = Math.max(0, trExp - trPaid.get(mName));
          if (room <= 0) continue;
          const take = Math.min(room, trPool);
          trPaid.set(mName, trPaid.get(mName) + take);
          trPool -= take;
          trAppliedTotal += take;
        }
      }

      // (b) Apply remaining amount to tuition room in chronological month order
      let rem = Math.max(0, regularAmount - trAppliedTotal);
      for (const mName of validMonths) {
        if (rem <= 0) break;
        const meta = metaByMonth.get(mName);
        const tuExp = meta ? Math.max(0, Number(meta.tuitionExpected) || 0) : 0;
        const room = Math.max(0, tuExp - tuPaid.get(mName));
        if (room <= 0) continue;
        const take = Math.min(room, rem);
        tuPaid.set(mName, tuPaid.get(mName) + take);
        rem -= take;
      }

      // (c) If receipt still has unallocated balance (e.g. legacy transportAmount was 0),
      //     fill remaining combined room across the receipt's own months
      if (rem > 0) {
        for (const mName of validMonths) {
          if (rem <= 0) break;
          const meta = metaByMonth.get(mName);
          const trExp = meta ? Math.max(0, Number(meta.transportExpected) || 0) : 0;
          const room = Math.max(0, trExp - trPaid.get(mName));
          if (room <= 0) continue;
          const take = Math.min(room, rem);
          trPaid.set(mName, trPaid.get(mName) + take);
          rem -= take;
        }
      }

      if (rem > 0) {
        const lastMonth = validMonths[validMonths.length - 1];
        tuPaid.set(lastMonth, tuPaid.get(lastMonth) + rem);
      }
    }

    const result = new Map();
    for (const mName of ACADEMIC_MONTHS) {
      result.set(mName, tuPaid.get(mName) + trPaid.get(mName));
    }
    return result;
  }

  /**
   * Read-only Due Ledger generator strictly scoped to the Admin Dashboard "Due Ledger" modal.
   * Reconciles FeeLedger balances dynamically against active 'Paid' FeeTransaction receipts
   * so the Due Ledger never shows a paid tuition+transport month as transport-due.
   */
  async getDueLedgerData(options = {}) {
    const nowParts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: 'numeric',
    }).formatToParts(new Date());
    const istYear = Number(nowParts.find((p) => p.type === 'year')?.value);
    const istMonth = Number(nowParts.find((p) => p.type === 'month')?.value) - 1;
    const currentStartYear = istMonth >= 3 ? istYear : istYear - 1;
    const academicYear = String(options.academicYear || `${currentStartYear}-${currentStartYear + 1}`);
    const classId = options.classId || 'ALL';

    const FeeLedger = require('../models/FeeLedger');
    const FeeTransaction = require('../models/FeeTransaction');
    const FeeWaiver = require('../models/FeeWaiver');

    const studentQuery = { status: 'Active' };
    if (classId && classId !== 'ALL') {
      studentQuery.class = classId;
    }

    const students = await Student.find(studentQuery)
      .populate('class', 'name section tuitionFee')
      .select('fullName rollNumber studentId fatherName emergencyContact parentPhone transportMode transportFee discountPercentage admissionDate createdAt class status')
      .sort({ rollNumber: 1 })
      .lean();

    if (!students.length) {
      return {
        academicYear,
        generatedAt: new Date(),
        students: [],
      };
    }

    const startYear = parseInt(academicYear.split('-')[0], 10) || currentStartYear;
    const currentAcademicMonthIdx =
      startYear < currentStartYear
        ? 11
        : startYear > currentStartYear
          ? -1
          : istMonth >= 3
            ? istMonth - 3
            : istMonth + 9;

    if (currentAcademicMonthIdx < 0) {
      return {
        academicYear,
        generatedAt: new Date(),
        students: [],
      };
    }

    const studentIds = students.map((s) => s._id);
    const sessionStart = new Date(`${startYear}-04-01T00:00:00.000Z`);
    const sessionEnd = new Date(`${startYear + 1}-03-31T23:59:59.999Z`);

    const [ledgers, transactions, officialWaivers] = await Promise.all([
      FeeLedger.find({ academicYear, studentId: { $in: studentIds } }).lean(),
      FeeTransaction.find({ academicYear, student: { $in: studentIds }, status: 'Paid' })
        .sort({ paymentDate: 1, createdAt: 1 })
        .select('student amount month paymentDate createdAt receiptNumber status transportAmount customFees allocations')
        .lean(),
      FeeWaiver.find({
        academicYear,
        studentId: { $in: studentIds },
        status: 'Active',
        effectiveFrom: { $lte: sessionEnd },
        $or: [{ effectiveUntil: null }, { effectiveUntil: { $gte: sessionStart } }],
      }).lean(),
    ]);

    const ledgerMap = new Map(ledgers.map((l) => [String(l.studentId), l]));
    const txMap = new Map();
    transactions.forEach((t) => {
      const key = String(t.student);
      if (!txMap.has(key)) txMap.set(key, []);
      txMap.get(key).push(t);
    });
    const waiverMap = new Map();
    officialWaivers.forEach((w) => {
      const key = String(w.studentId);
      if (!waiverMap.has(key)) waiverMap.set(key, []);
      waiverMap.get(key).push(w);
    });

    const allMonths = [
      'April', 'May', 'June', 'July', 'August', 'September',
      'October', 'November', 'December', 'January', 'February', 'March',
    ];
    const monthMapping = {
      April: { idx: 3, offset: 0 },
      May: { idx: 4, offset: 0 },
      June: { idx: 5, offset: 0 },
      July: { idx: 6, offset: 0 },
      August: { idx: 7, offset: 0 },
      September: { idx: 8, offset: 0 },
      October: { idx: 9, offset: 0 },
      November: { idx: 10, offset: 0 },
      December: { idx: 11, offset: 0 },
      January: { idx: 0, offset: 1 },
      February: { idx: 1, offset: 1 },
      March: { idx: 2, offset: 1 },
    };

    const dueStudents = [];

    for (const student of students) {
      const sKey = String(student._id);
      const ledger = ledgerMap.get(sKey);
      const studentTxs = txMap.get(sKey) || [];
      const studentWaivers = waiverMap.get(sKey) || [];
      const admissionDate = student.admissionDate || student.createdAt || new Date();
      const monthlyFeeMap = new Map((ledger?.monthlyFees || []).map((item) => [item.month, item]));

      const monthsMeta = allMonths.map((mName) => {
        const mapping = monthMapping[mName];
        const monthStartDate = new Date(startYear + mapping.offset, mapping.idx, 1, 0, 0, 0, 0);
        const monthEndDate = new Date(startYear + mapping.offset, mapping.idx + 1, 0, 23, 59, 59, 999);

        const coveredByWaiver = studentWaivers.some((w) => {
          const from = new Date(w.effectiveFrom);
          const until = w.effectiveUntil ? new Date(w.effectiveUntil) : null;
          return from <= monthEndDate && (!until || until >= monthStartDate);
        });

        let tuitionExpected = 0;
        let transportExpected = 0;
        let ledgerPaid = 0;
        let exempted = false;

        if (coveredByWaiver) {
          exempted = true;
        } else if (ledger && Array.isArray(ledger.monthlyFees)) {
          const mItem = monthlyFeeMap.get(mName);
          if (mItem) {
            tuitionExpected = mItem.status === 'EXEMPTED' ? 0 : Math.max(0, Number(mItem.amount) || 0);
            transportExpected = mItem.transportStatus === 'EXEMPTED' ? 0 : Math.max(0, Number(mItem.transportAmount) || 0);
            ledgerPaid =
              (mItem.status === 'EXEMPTED' ? 0 : Math.max(0, Number(mItem.paidAmount) || 0)) +
              (mItem.transportStatus === 'EXEMPTED' ? 0 : Math.max(0, Number(mItem.transportPaidAmount) || 0));
            if (mItem.status === 'EXEMPTED' && (mItem.transportStatus === 'EXEMPTED' || transportExpected === 0)) {
              exempted = true;
            }
          }
        } else {
          const isBeforeAdmission = new Date(admissionDate) > monthEndDate;
          if (isBeforeAdmission) {
            exempted = true;
          } else if (student.class && student.class.tuitionFee) {
            const discount = Math.min(100, Math.max(0, Number(student.discountPercentage) || 0));
            tuitionExpected = Math.round(Number(student.class.tuitionFee) * (1 - discount / 100));
            transportExpected = student.transportMode === 'School Bus'
              ? Math.max(0, Number(student.transportFee) || 0)
              : 0;
            if (discount >= 100 && tuitionExpected === 0 && transportExpected === 0) {
              exempted = true;
            }
          }
        }

        return {
          month: mName,
          tuitionExpected,
          transportExpected,
          expected: tuitionExpected + transportExpected,
          ledgerPaid,
          exempted,
        };
      });

      const txPaidByMonth = this.reconcileMonthlyPaidFromTransactions(monthsMeta, studentTxs);

      const dueMonths = [];
      for (let idx = 0; idx <= currentAcademicMonthIdx; idx += 1) {
        const meta = monthsMeta[idx];
        if (!meta || meta.exempted) continue;
        const txPaid = Math.max(0, Number(txPaidByMonth.get(meta.month)) || 0);
        const paid = Math.max(meta.ledgerPaid, txPaid);
        const due = Math.max(0, meta.expected - paid);
        if (due > 0) {
          dueMonths.push({
            month: meta.month,
            short: meta.month.slice(0, 3),
            fee: meta.expected,
            paid,
            due,
          });
        }
      }

      const totalDue = dueMonths.reduce((sum, m) => sum + m.due, 0);
      if (totalDue <= 0) continue;

      const className = student.class?.name || 'N/A';
      const section = student.class?.section || '-';
      const classLabel =
        section && section !== '-' && !String(className).includes(section)
          ? `${className}-${section}`
          : className;

      dueStudents.push({
        id: student._id,
        studentId: student.studentId || '—',
        rollNumber: student.rollNumber || '-',
        fullName: student.fullName || 'Unnamed Student',
        fatherName: student.fatherName || '—',
        className,
        section,
        classLabel,
        parentPhone: student.parentPhone || student.emergencyContact || '-',
        dueMonths,
        totalDue,
      });
    }

    dueStudents.sort((a, b) => {
      const clsCmp = a.classLabel.localeCompare(b.classLabel, undefined, { numeric: true, sensitivity: 'base' });
      if (clsCmp !== 0) return clsCmp;
      const rollA = parseInt(a.rollNumber, 10);
      const rollB = parseInt(b.rollNumber, 10);
      if (!Number.isNaN(rollA) && !Number.isNaN(rollB)) return rollA - rollB;
      return String(a.rollNumber).localeCompare(String(b.rollNumber), undefined, { numeric: true });
    });

    return {
      academicYear,
      generatedAt: new Date(),
      students: dueStudents,
    };
  }
}

module.exports = new FeeService();
