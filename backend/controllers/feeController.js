/**
 * Fee Controller
 * 
 * Handles fee inquiries and payment recordings.
 */

const Student = require('../models/Student');
const FeeLedger = require('../models/FeeLedger');
const FeeTransaction = require('../models/FeeTransaction');
const QRCode = require('qrcode');
const feeService = require('../services/feeService');
const logger = require('../utils/logger');
const { generateFeeReceipt } = require('../utils/pdfGenerator');
const { successResponse, errorResponse } = require('../utils/apiResponse');
const feeWaiverService = require('../services/feeWaiverService');
const FeeWaiver = require('../models/FeeWaiver');

/**
 * @desc    Get WhatsApp delivery status for a fee payment
 * @route   GET /api/fees/whatsapp-status/:transactionId
 */
const getWhatsAppNotificationStatus = async (req, res, next) => {
  try {
    if (!require('mongoose').isValidObjectId(req.params.transactionId)) {
      return errorResponse(res, 'Invalid transaction ID', 400);
    }
    const status = await require('../services/whatsappQueueService')
      .getNotificationStatus(req.params.transactionId);
    return successResponse(res, status || { status: 'not_queued' }, 'WhatsApp notification status fetched');
  } catch (error) {
    next(error);
  }
};

const getFeeWaiverStudents = async (req, res, next) => {
  try {
    const now = new Date();
    const startYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    const academicYear = String(req.query.academicYear || `${startYear}-${startYear + 1}`);
    const result = await feeWaiverService.getActiveFullWaivers({
      academicYear,
      page: req.query.page,
      limit: req.query.limit,
      search: req.query.search,
    });
    return successResponse(res, result, 'Active 100% fee-waiver students fetched successfully');
  } catch (error) {
    next(error);
  }
};

const createFeeWaiver = async (req, res, next) => {
  try {
    const { studentId, academicYear, effectiveFrom, effectiveUntil, remarks } = req.body;
    if (!studentId || !academicYear || !effectiveFrom) {
      return errorResponse(res, 'Student, academic session and effective-from date are required', 400);
    }
    const waiver = await feeWaiverService.createFullWaiver({
      studentId, academicYear, effectiveFrom, effectiveUntil, remarks, userId: req.user?._id,
    });
    return successResponse(res, waiver, '100% full fee waiver recorded successfully', 201);
  } catch (error) {
    return errorResponse(res, error.message || 'Unable to create fee waiver', 400);
  }
};

const deactivateFeeWaiver = async (req, res, next) => {
  try {
    const waiver = await FeeWaiver.findByIdAndUpdate(
      req.params.waiverId,
      { $set: { status: 'Inactive', updatedBy: req.user?._id } },
      { new: true, runValidators: true }
    );
    if (!waiver) return errorResponse(res, 'Fee waiver record not found', 404);
    return successResponse(res, waiver, 'Fee waiver marked inactive successfully');
  } catch (error) {
    next(error);
  }
};

const getFeeDetails = async (req, res, next) => {
  try {
    const { classId, rollNumber } = req.params;
    const { academicYear } = req.query;
    const details = await feeService.getStudentFeeDetails(classId, rollNumber, academicYear || '2026-2027');
    return successResponse(res, details, 'Fee details fetched successfully');
  } catch (error) {
    if (error.message.includes('not found')) {
      return errorResponse(res, error.message, 404);
    }
    if (error.message.includes('Multiple students match')) {
      return errorResponse(res, error.message, 409);
    }
    if (error.message.startsWith('Please enter')) {
      return errorResponse(res, error.message, 400);
    }
    next(error);
  }
};

/**
 * @desc    Record a new fee payment
 * @route   POST /api/fees/pay
 */
const recordPayment = async (req, res, next) => {
  try {
    const { 
      studentId, 
      amount, 
      type, 
      transactionId, 
      remarks, 
      dueDate,
      month,
      academicYear,
      paymentMode,
      includeTransport,
      selectedCustomFeeIds
    } = req.body;

    // Safe structured log (avoid dumping raw request body)
    logger.info(`Payment Request: studentId=${studentId} amount=${amount} type=${type} month=${month} year=${academicYear} mode=${paymentMode || 'default'}`);

    const missingFields = [];
    if (!studentId) missingFields.push('studentId');
    if (!amount) missingFields.push('amount');
    if (!type) missingFields.push('type');
    if (!month) missingFields.push('month');
    if (!academicYear) missingFields.push('academicYear');

    if (missingFields.length > 0) {
      return errorResponse(res, `Missing required fields: ${missingFields.join(', ')}`, 400);
    }

    const transaction = await feeService.processPayment(studentId, {
      amount,
      type,
      transactionId,
      remarks,
      dueDate,
      month,
      academicYear,
      paymentMode,
      includeTransport,
      selectedCustomFeeIds
    });

    // processPayment resolves only after the payment transaction and fee ledger are saved.
    // Keep supplementary work isolated so it cannot turn a committed payment into a failure.
    const postPaymentWarnings = [];
    let student = transaction.student || null;
    try {
      student = await Student.findById(studentId).populate('class');
    } catch (studentLookupError) {
      logger.error('Payment saved, but student details could not be refreshed:', studentLookupError);
      postPaymentWarnings.push('student_refresh_failed');
    }

    let whatsappNotification = { queued: false, reason: 'parent_consent_not_recorded' };
    try {
      if (student) {
        whatsappNotification = await require('../services/whatsappQueueService')
          .enqueueFeeReceipt(transaction, student);
      } else {
        whatsappNotification = { queued: false, reason: 'student_details_unavailable' };
      }
    } catch (whatsappError) {
      logger.error('Payment saved, but WhatsApp notification could not be queued:', whatsappError);
      whatsappNotification = { queued: false, reason: 'queue_error' };
      postPaymentWarnings.push('whatsapp_queue_failed');
    }

    let receiptUrl = null;
    try {
      const pdfResult = await generateFeeReceipt({ receiptNumber: transaction.receiptNumber });
      receiptUrl = pdfResult?.downloadUrl || null;
    } catch (receiptError) {
      logger.error('Payment saved, but receipt PDF generation failed:', receiptError);
      postPaymentWarnings.push('receipt_generation_failed');
    }

    return successResponse(res, {
      transaction,
      receiptUrl,
      whatsappNotification,
      postPaymentWarnings
    }, postPaymentWarnings.length
      ? 'Payment recorded successfully; one or more supplementary tasks need attention'
      : 'Payment recorded successfully', 201);

  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get month-wise fee status for a student
 * @route   GET /api/fees/student/:studentId
 * @access  Public (Protected by middleware)
 */
/**
 * Sign and verify time-limited public receipt share links using HMAC-SHA256.
 * Fails closed if JWT_SECRET is not configured.
 */
const crypto = require('crypto');

const buildReceiptSignature = (transactionId, exp) => {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is not configured');
  return crypto
    .createHmac('sha256', secret)
    .update(`receipt:${transactionId}:${exp}`)
    .digest('hex');
};

const verifyReceiptSignature = (transactionId, exp, sig) => {
  const secret = process.env.JWT_SECRET;
  if (!secret || !exp || !sig) return false;
  const expNum = Number(exp);
  if (!Number.isFinite(expNum) || Date.now() > expNum) return false;
  const expected = buildReceiptSignature(String(transactionId), String(exp));
  const sigStr = String(sig);
  if (expected.length !== sigStr.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(sigStr, 'utf8'));
};

/**
 * @desc    Generate signed shareable PDF download URL for a fee receipt
 * @route   GET /api/fees/receipt/:transactionId/share-link
 */
const getReceiptShareLink = async (req, res, next) => {
  try {
    const { transactionId } = req.params;
    if (!/^[0-9a-fA-F]{24}$/.test(String(transactionId || ''))) {
      return errorResponse(res, 'Invalid receipt transaction ID', 400);
    }

    const exists = await FeeTransaction.findById(transactionId).select('_id receiptNumber').lean();
    if (!exists) {
      return errorResponse(res, 'Receipt not found', 404);
    }

    const expiresInDays = 30;
    const exp = Date.now() + expiresInDays * 24 * 60 * 60 * 1000;
    const sig = buildReceiptSignature(String(transactionId), String(exp));

    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const proto = forwardedProto || req.protocol || 'https';
    const host = req.headers['x-forwarded-host'] || req.get('host');
    const url = `${proto}://${host}/api/fees/receipt/${transactionId}/share?exp=${exp}&sig=${sig}`;

    return successResponse(res, {
      url,
      receiptNumber: exists.receiptNumber || String(transactionId),
      expiresAt: new Date(exp).toISOString(),
      expiresInDays,
    }, 'Receipt share link generated successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Stream official fee receipt PDF via signed expiring public link (for WhatsApp sharing)
 * @route   GET /api/fees/receipt/:transactionId/share
 * @access  Public (HMAC-SHA256 signed & expiring)
 */
const downloadSharedReceipt = async (req, res, next) => {
  try {
    const { transactionId } = req.params;
    const { exp, sig } = req.query;

    if (!/^[0-9a-fA-F]{24}$/.test(String(transactionId || ''))) {
      return errorResponse(res, 'Invalid receipt link', 400);
    }
    if (!verifyReceiptSignature(transactionId, exp, sig)) {
      return errorResponse(res, 'This receipt link is invalid or has expired.', 403);
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename=receipt_${transactionId}.pdf`);
    await feeService.generateFeeReceiptPDF(transactionId, res);
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Download fee receipt PDF
 * @route   GET /api/fees/receipt/:transactionId
 */
const downloadReceipt = async (req, res, next) => {
  try {
    const { transactionId } = req.params;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename=receipt_' + transactionId + '.pdf');
    await feeService.generateFeeReceiptPDF(transactionId, res);
  } catch (error) {
    next(error);
  }
};
const getStudentFeesByMonth = async (req, res, next) => {
  try {
    const { studentId } = req.params;

    const student = await Student.findOne({ studentId });

    if (!student) {
      return errorResponse(res, 'Student not found', 404);
    }

    const feeLedger = await FeeLedger.findOne({ studentId: student._id })
      .sort({ createdAt: -1 });

    if (!feeLedger) {
      return errorResponse(res, 'No fee ledger found for this student', 404);
    }

    const feeService = require('../services/feeService');
    // Synchronize legacy zero-value PAID months after a student's discount changes.
    if (student.class) {
      const Class = require('../models/Class');
      const studentClass = await Class.findById(student.class).select('tuitionFee');
      if (studentClass) {
        await feeService.ensureFeeLedger(student._id, feeLedger.academicYear, studentClass.tuitionFee || 0);
        const refreshedLedger = await FeeLedger.findById(feeLedger._id);
        if (refreshedLedger) {
          feeLedger.monthlyFees = refreshedLedger.monthlyFees;
          feeLedger.totalFee = refreshedLedger.totalFee;
          feeLedger.totalPaid = refreshedLedger.totalPaid;
          feeLedger.pendingAmount = refreshedLedger.pendingAmount;
        }
      }
    }
    const monthlyFeeDueDate = await feeService.getMonthlyFeeDueDate();
    const currentDate = new Date();

    let duePending = 0;
    let upcomingPending = 0;

    const monthlyBreakdown = [];
    for (const item of feeLedger.monthlyFees) {
      const dynamicStatus = await feeService.getStatusForMonth(
        item.month,
        feeLedger.academicYear,
        item.status,
        monthlyFeeDueDate,
        currentDate,
        item.paidAmount
      );

      const tuitionPending = item.status === 'EXEMPTED' ? 0 : Math.max(0, item.amount - item.paidAmount);
      const transportPending = item.transportStatus === 'EXEMPTED' ? 0 : Math.max(0, item.transportAmount - item.transportPaidAmount);
      const pending = tuitionPending + transportPending;

      const startYear = parseInt(feeLedger.academicYear.split('-')[0]);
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
      const mapping = monthMapping[item.month];
      const monthYear = startYear + mapping.offset;
      const monthIdx = mapping.idx;
      const dueDate = new Date(monthYear, monthIdx, monthlyFeeDueDate, 23, 59, 59, 999);

      if (currentDate >= dueDate) {
        duePending += pending;
      } else {
        upcomingPending += pending;
      }

      monthlyBreakdown.push({
        month: item.month,
        amount: item.amount,
        paidAmount: item.paidAmount,
        pending: tuitionPending,
        status: dynamicStatus,
        paidOn: item.paidOn || null
      });
    }

    const response = {
      academicYear: feeLedger.academicYear,
      studentName: student.fullName || student.name,
      studentId: student.studentId,
      summary: {
        totalFee: feeLedger.totalFee,
        totalPaid: feeLedger.totalPaid,
        pendingAmount: duePending,
        upcomingAmount: upcomingPending
      },
      monthlyBreakdown
    };

    return successResponse(res, response, 'Student fees fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get all students with pending fees
 * @route   GET /api/fees/pending-students
 * @access  Protected
 */
const getPendingFeesStudents = async (req, res, next) => {
  try {
    const students = await Student.find({ status: 'Active' }).populate('class');
    const FeeLedger = require('../models/FeeLedger');
    const ledgers = await FeeLedger.find({ academicYear: '2026-2027' });
    const ledgerMap = new Map();
    ledgers.forEach(l => {
      ledgerMap.set(l.studentId.toString(), l);
    });

    const feeService = require('../services/feeService');
    const currentDate = new Date();
    const calendarMonth = currentDate.getMonth();
    const currentAcademicMonthIdx = (calendarMonth >= 3) ? (calendarMonth - 3) : (calendarMonth + 9);

    const monthOrder = [
      'April', 'May', 'June', 'July', 'August', 'September',
      'October', 'November', 'December', 'January', 'February', 'March'
    ];

    const pendingStudentsList = [];

    for (const student of students) {
      const ledger = ledgerMap.get(student._id.toString());
      let duePendingAmount = 0;

      if (ledger) {
        ledger.monthlyFees.forEach(m => {
          const monthIdx = monthOrder.indexOf(m.month);
          if (monthIdx <= currentAcademicMonthIdx) {
            const tuitionPending = m.status === 'EXEMPTED' ? 0 : Math.max(0, m.amount - m.paidAmount);
            const transportPending = m.transportStatus === 'EXEMPTED' ? 0 : Math.max(0, m.transportAmount - m.transportPaidAmount);
            duePendingAmount += tuitionPending + transportPending;
          }
        });
      } else {
        const tuitionFee = student.class?.tuitionFee || 0;
        const discount = student.discountPercentage || 0;
        const tuitionBase = Math.round(tuitionFee * (1 - (discount / 100)));
        const transportBase = (student.transportMode === 'School Bus' ? (student.transportFee || 0) : 0);
        const admissionDate = student.admissionDate || student.createdAt || new Date();
        const startYear = 2026;

        monthOrder.forEach((mName, mIdx) => {
          if (mIdx <= currentAcademicMonthIdx) {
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
            const mapping = monthMapping[mName];
            const monthYear = startYear + mapping.offset;
            const monthIdxVal = mapping.idx;
            const monthEndDate = new Date(monthYear, monthIdxVal + 1, 0, 23, 59, 59, 999);

            const isExempted = admissionDate > monthEndDate;
            if (!isExempted) {
              duePendingAmount += tuitionBase + transportBase;
            }
          }
        });
      }

      if (duePendingAmount > 0) {
        pendingStudentsList.push({
          id: student._id,
          studentId: student.studentId,
          fullName: student.fullName,
          rollNumber: student.rollNumber,
          className: student.class ? student.class.name : student.className || 'N/A',
          parentName: student.fatherName,
          parentPhone: student.emergencyContact,
          pendingAmount: duePendingAmount,
          totalFee: ledger ? ledger.totalFee : (student.class?.tuitionFee || 0) * 12,
          totalPaid: ledger ? ledger.totalPaid : 0
        });
      }
    }

    return successResponse(res, pendingStudentsList, 'Pending fee students fetched successfully');
  } catch (error) {
    next(error);
  }
};

const getMonthlyFinancialSummary = async (req, res, next) => {
  try {
    const FeeTransaction = require('../models/FeeTransaction');
    const Student = require('../models/Student');
    
    const students = await Student.find({ status: 'Active' }).populate('class');

    const months = [
      'April', 'May', 'June', 'July', 'August', 'September',
      'October', 'November', 'December', 'January', 'February', 'March'
    ];

    // Academic session runs April through March.
    const now = new Date();
    const sessionStartYear =
      now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    const academicYear = `${sessionStartYear}-${sessionStartYear + 1}`;

    const payments = await FeeTransaction.aggregate([
      { 
        $match: { 
          status: 'Paid',
          academicYear: academicYear
        } 
      },
      {
        $group: {
          _id: '$month',
          collected: { $sum: '$amount' }
        }
      }
    ]);

    const paymentMap = new Map();
    payments.forEach((payment) => {
      const monthKey = String(payment._id || '').trim().toLowerCase();
      paymentMap.set(monthKey, (paymentMap.get(monthKey) || 0) + Number(payment.collected || 0));
    });

    const monthlyData = months.map(mName => {
      const collected = paymentMap.get(mName.toLowerCase()) || 0;
      
      let expected = 0;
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
      const mapping = monthMapping[mName];
      const monthYear = sessionStartYear + mapping.offset;
      const monthIdxVal = mapping.idx;
      const monthEndDate = new Date(monthYear, monthIdxVal + 1, 0, 23, 59, 59, 999);

      students.forEach(s => {
        const admissionDate = s.admissionDate || s.createdAt || new Date();
        const isExempted = admissionDate > monthEndDate;
        if (!isExempted && s.class && s.class.tuitionFee) {
          const discount = s.discountPercentage || 0;
          const tuition = Math.round(s.class.tuitionFee * (1 - (discount / 100)));
          const transport = s.transportMode === 'School Bus' ? (s.transportFee || 0) : 0;
          expected += tuition + transport;
        }
      });

      return {
        month: mName,
        expected: expected || 120000,
        collected,
        totalCollected: collected
      };
    });

    return successResponse(res, {
      academicYear,
      monthlyData
    }, 'Monthly financial summary fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Update student transport fee
 * @route   PUT /api/fees/student/:studentId/transport-fee
 */
const updateTransportFee = async (req, res, next) => {
  try {
    const { studentId } = req.params;
    const { transportFee, academicYear } = req.body;

    if (transportFee === undefined || transportFee < 0) {
      return errorResponse(res, 'Please provide a valid non-negative transport fee amount', 400);
    }

    const student = await feeService.updateStudentTransportFee(
      studentId, 
      parseFloat(transportFee), 
      academicYear || '2026-2027'
    );

    return successResponse(res, student, 'Transport fee updated successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Generate fee report data (isolated read-only)
 * @route   GET /api/fees/reports
 * @access  Protected
 */
const getFeeReport = async (req, res, next) => {
  try {
    const { academicYear, classId, month, reportType, paymentStatus, studentId } = req.query;

    const reportData = await feeService.getFeeReportData({
      academicYear: academicYear || '2026-2027',
      classId: classId || 'ALL',
      month: month || 'ALL',
      reportType: reportType || 'class-summary',
      paymentStatus: paymentStatus || 'ALL',
      studentId: studentId || null,
    });

    return successResponse(res, reportData, 'Fee report generated successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Add a custom fee against a student
 * @route   POST /api/fees/custom
 * @access  Private (Admin)
 */
const addCustomFee = async (req, res, next) => {
  try {
    const { studentId, name, amount, remarks, academicYear } = req.body;

    if (!studentId || !name || amount === undefined || amount === null) {
      return errorResponse(res, 'Student ID, fee name, and amount are required', 400);
    }

    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || !isFinite(parsedAmount) || parsedAmount <= 0) {
      return errorResponse(res, 'Amount must be a valid positive number', 400);
    }

    const details = await feeService.addCustomFee(studentId, {
      name,
      amount: parsedAmount,
      remarks,
      academicYear: academicYear || '2026-2027',
      createdBy: req.user ? req.user._id : null
    });

    return successResponse(res, details, 'Custom fee added successfully', 201);
  } catch (error) {
    if (error.message.includes('not found')) {
      return errorResponse(res, error.message, 404);
    }
    next(error);
  }
};

/**
 * @desc    Delete an unpaid custom fee
 * @route   DELETE /api/fees/custom/:studentId/:customFeeId
 * @access  Private (Admin)
 */
const deleteCustomFee = async (req, res, next) => {
  try {
    const { studentId, customFeeId } = req.params;
    const { academicYear } = req.query;

    const details = await feeService.deleteCustomFee(
      studentId, 
      customFeeId, 
      academicYear || '2026-2027'
    );

    return successResponse(res, details, 'Custom fee deleted successfully');
  } catch (error) {
    if (error.message.includes('cannot be deleted')) {
      return errorResponse(res, error.message, 400);
    }
    if (error.message.includes('not found')) {
      return errorResponse(res, error.message, 404);
    }
    next(error);
  }
};

const reverseReceipt = async (req, res, next) => {
  try {
    const { transactionId } = req.params;
    const { reason } = req.body || {};

    const result = await feeService.reversePayment(transactionId, {
      userId: req.user?._id,
      reason,
    });

    return successResponse(res, result, `Receipt ${result.reversedReceipt.receiptNumber} reversed and balances restored`);
  } catch (error) {
    if (error.statusCode) {
      return errorResponse(res, error.message, error.statusCode);
    }
    next(error);
  }
};

const waiveMonths = async (req, res, next) => {
  try {
    const { studentId, academicYear, months, includeTransport, reason } = req.body || {};
    const result = await feeService.waiveSelectedMonths({
      studentId,
      academicYear,
      months,
      includeTransport: includeTransport !== false,
      reason,
      userId: req.user?._id,
    });
    return successResponse(
      res,
      result,
      `${result.waivedMonths.join(', ')} waived successfully`
    );
  } catch (error) {
    if (error.statusCode) {
      return errorResponse(res, error.message, error.statusCode);
    }
    next(error);
  }
};

const buildReceiptVerifySignature = (txId) => {
  const secret = process.env.ID_VERIFY_HMAC_SECRET || process.env.JWT_SECRET;
  if (!secret) throw new Error('Verification signing secret is not configured');
  return crypto
    .createHmac('sha256', secret)
    .update(`receipt-verify:${txId}`, 'utf8')
    .digest('hex');
};

const verifyReceiptVerifySignature = (txId, suppliedSig) => {
  if (!/^[0-9a-fA-F]{24}$/.test(String(txId || ''))) return false;
  if (!/^[0-9a-f]{64}$/i.test(String(suppliedSig || ''))) return false;
  try {
    const expected = buildReceiptVerifySignature(String(txId));
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(String(suppliedSig).toLowerCase(), 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
};

const maskAdmNumber = (val = '') => {
  const str = String(val || '').trim();
  if (!str) return '—';
  if (str.length <= 4) return `***${str.slice(-2)}`;
  return `${str.slice(0, 2)}${'*'.repeat(Math.min(Math.max(str.length - 5, 2), 6))}${str.slice(-3)}`;
};

const resolveVerifyFrontendOrigin = (req) => {
  const configured =
    process.env.IDENTITY_VERIFY_BASE_URL ||
    process.env.FRONTEND_URL ||
    (process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',')[0].trim() : '');
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // fall through
    }
  }
  const originHeader = req.get('origin');
  if (originHeader) {
    try {
      return new URL(originHeader).origin;
    } catch {
      // fall through
    }
  }
  return 'http://localhost:5173';
};

/**
 * @desc    Generate signed permanent verification QR code (PNG data URL) for a fee receipt
 * @route   GET /api/fees/receipt/:transactionId/verify-qr
 * @access  Private (Admin only)
 */
const getReceiptVerifyQr = async (req, res, next) => {
  try {
    const rawId = String(req.params.transactionId || '').trim();
    let tx = null;
    if (/^[0-9a-fA-F]{24}$/.test(rawId)) {
      tx = await FeeTransaction.findById(rawId).select('_id receiptNumber status').lean();
    } else if (rawId) {
      tx = await FeeTransaction.findOne({
        $or: [{ receiptNumber: rawId }, { transactionId: rawId }],
      }).select('_id receiptNumber status').lean();
    }

    if (!tx) {
      return errorResponse(res, 'Receipt not found', 404);
    }

    const txId = String(tx._id);
    const sig = buildReceiptVerifySignature(txId);
    const token = `${txId}.${sig}`;
    const frontendOrigin = resolveVerifyFrontendOrigin(req);
    const verifyUrl = `${frontendOrigin}/verify/receipt#${encodeURIComponent(token)}`;

    const qrDataUrl = await QRCode.toDataURL(verifyUrl, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 240,
      color: { dark: '#111827', light: '#FFFFFF' },
    });

    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    return successResponse(res, {
      transactionId: txId,
      receiptNumber: tx.receiptNumber || txId,
      verifyUrl,
      qrDataUrl,
    }, 'Receipt verification QR generated successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Public live verification of a scanned fee receipt QR token
 * @route   POST /api/fees/verify-receipt
 * @access  Public (strictly rate-limited, HMAC-SHA256 verified)
 */
const verifyReceiptToken = async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    const verifiedAt = new Date().toISOString();
    const InstituteSettings = require('../models/InstituteSettings');
    const settings = await InstituteSettings.findOne({})
      .select('schoolName address')
      .lean()
      .catch(() => null);
    const school = {
      name: settings?.schoolName || 'Sorabyte Public School',
      location: settings?.address || 'City, State',
    };

    const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const dotIdx = rawToken.indexOf('.');
    if (dotIdx === -1) {
      return successResponse(res, { status: 'INVALID', verifiedAt, school, receipt: null }, 'Verification checked');
    }

    const txId = rawToken.slice(0, dotIdx);
    const sig = rawToken.slice(dotIdx + 1);
    if (!verifyReceiptVerifySignature(txId, sig)) {
      return successResponse(res, { status: 'INVALID', verifiedAt, school, receipt: null }, 'Verification checked');
    }

    const tx = await FeeTransaction.findById(txId)
      .select('receiptNumber amount type status paymentDate paymentMode month academicYear transportAmount customFees student')
      .lean();
    if (!tx) {
      return successResponse(res, { status: 'NOT_FOUND', verifiedAt, school, receipt: null }, 'Verification checked');
    }

    const student = tx.student
      ? await Student.findById(tx.student)
          .select('fullName className section admissionNumber')
          .lean()
      : null;

    const statusUpper = String(tx.status || '').toUpperCase();
    let verifyStatus = 'INVALID';
    if (statusUpper === 'PAID') verifyStatus = 'VERIFIED';
    else if (statusUpper === 'REVERSED') verifyStatus = 'REVERSED';
    else if (statusUpper === 'FAILED') verifyStatus = 'FAILED';
    else if (statusUpper === 'PENDING') verifyStatus = 'PENDING';

    const receiptPayload = {
      receiptNumber: tx.receiptNumber || String(tx._id),
      amount: Number(tx.amount || 0),
      type: tx.type || 'Fee',
      month: tx.month || '—',
      paymentMode: String(tx.paymentMode || 'CASH').toUpperCase(),
      paymentDate: tx.paymentDate || null,
      academicYear: tx.academicYear || '',
      studentName: student?.fullName || 'Student',
      classLabel: [student?.className, student?.section].filter(Boolean).join(' - ') || '—',
      admissionNumberMasked: maskAdmNumber(student?.admissionNumber),
      transportAmount: Number(tx.transportAmount || 0),
      customFeeCount: Array.isArray(tx.customFees) ? tx.customFees.length : 0,
      dbStatus: tx.status || 'Unknown',
    };

    return successResponse(res, {
      status: verifyStatus,
      verifiedAt,
      school,
      receipt: receiptPayload,
    }, 'Verification checked');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get live Due Ledger reconciled dynamically with active paid FeeTransactions
 * @route   GET /api/fees/due-ledger
 * @access  Protected (Admin only)
 */
const getDueLedger = async (req, res, next) => {
  try {
    const { academicYear, classId } = req.query;
    const data = await feeService.getDueLedgerData({
      academicYear,
      classId: classId || 'ALL',
    });
    return successResponse(res, data, 'Due ledger fetched successfully');
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getWhatsAppNotificationStatus,
  getFeeWaiverStudents,
  createFeeWaiver,
  deactivateFeeWaiver,
  waiveMonths,
  getFeeDetails,
  recordPayment,
  downloadReceipt,
  getReceiptShareLink,
  downloadSharedReceipt,
  getReceiptVerifyQr,
  verifyReceiptToken,
  getStudentFeesByMonth,
  getPendingFeesStudents,
  getDueLedger,
  getMonthlyFinancialSummary,
  updateTransportFee,
  getFeeReport,
  addCustomFee,
  deleteCustomFee,
  reverseReceipt,
};
