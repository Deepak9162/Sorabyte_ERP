/**
 * Admin Service
 * 
 * Contains business logic for admin-level operations.
 * Separation of business logic from HTTP handling (Controller).
 */

const Class = require('../models/Class');
const Teacher = require('../models/Teacher');
const Student = require('../models/Student');
const User = require('../models/User');
const Attendance = require('../models/Attendance');

const AcademicSubject = require('../models/Subject'); // Assuming name based on usage
const FeeTransaction = require('../models/FeeTransaction');
const AttendanceSession = require('../models/AttendanceSession');
const StaffAttendance = require('../models/StaffAttendance');
const { getStudentEnrollmentPeriods, getEnrollmentAtDate } = require('../utils/studentEnrollmentHistory');
const mongoose = require('mongoose');
const crypto = require('crypto');

class AdminService {
  dashboardStatsCache = {
    data: null,
    timestamp: 0
  };

  invalidateDashboardStatsCache() {
    this.dashboardStatsCache.data = null;
    this.dashboardStatsCache.timestamp = 0;
  }

  /**
   * Get overall dashboard statistics
   */
  async getDashboardStats() {
    const nowTime = Date.now();
    // Cache for 10 seconds to optimize frequent dashboard loads
    if (this.dashboardStatsCache.data && (nowTime - this.dashboardStatsCache.timestamp < 10000)) {
      return {
        ...this.dashboardStatsCache.data,
        isCached: true
      };
    }

    const [students, teacherCount, classCount, feeStats] = await Promise.all([
      Student.find({ status: 'Active' })
        .select('status discountPercentage transportMode transportFee admissionDate createdAt class')
        .populate('class', 'tuitionFee'),
      Teacher.countDocuments(),
      Class.countDocuments(),
      FeeTransaction.aggregate([
        { $match: { status: 'Paid' } },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ])
    ]);

    const FeeLedger = require('../models/FeeLedger');
    const ledgers = await FeeLedger.find({ academicYear: '2026-2027' })
      .select('studentId totalPaid monthlyFees');
    const ledgerMap = new Map();
    ledgers.forEach(l => {
      ledgerMap.set(l.studentId.toString(), l);
    });

    const currentDate = new Date();
    const calendarMonth = currentDate.getMonth();
    const currentAcademicMonthIdx = (calendarMonth >= 3) ? (calendarMonth - 3) : (calendarMonth + 9);

    const monthOrder = [
      'April', 'May', 'June', 'July', 'August', 'September',
      'October', 'November', 'December', 'January', 'February', 'March'
    ];

    let totalFeesCollected = feeStats.length > 0 ? feeStats[0].total : 0;
    let currentDueAmount = 0;
    let upcomingFeeAmount = 0;

    students.forEach(student => {
      const ledger = ledgerMap.get(student._id.toString());
      if (ledger) {
        ledger.monthlyFees.forEach(m => {
          const monthIdx = monthOrder.indexOf(m.month);
          const tuitionPending = m.status === 'EXEMPTED' ? 0 : Math.max(0, m.amount - m.paidAmount);
          const transportPending = m.transportStatus === 'EXEMPTED' ? 0 : Math.max(0, m.transportAmount - m.transportPaidAmount);
          const monthPending = tuitionPending + transportPending;

          if (monthIdx <= currentAcademicMonthIdx) {
            currentDueAmount += monthPending;
          } else {
            upcomingFeeAmount += monthPending;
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
            if (mIdx <= currentAcademicMonthIdx) {
              currentDueAmount += tuitionBase + transportBase;
            } else {
              upcomingFeeAmount += tuitionBase + transportBase;
            }
          }
        });
      }
    });

    const { getStartOfMonth, getEndOfMonth } = require('../utils/dateUtils');
    const startOfMonth = getStartOfMonth(currentDate);
    const endOfMonth = getEndOfMonth(currentDate);

    // Use India school-local day boundaries even when the production server runs in UTC.
    const indiaToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const startOfToday = new Date(`${indiaToday}T00:00:00.000+05:30`);
    const endOfToday = new Date(`${indiaToday}T23:59:59.999+05:30`);

    const [collectedThisMonthStats, todayStats] = await Promise.all([
      FeeTransaction.aggregate([
        { 
          $match: { 
            status: 'Paid',
            paymentDate: { $gte: startOfMonth, $lte: endOfMonth }
          } 
        },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]),
      FeeTransaction.aggregate([
        {
          $match: {
            status: 'Paid',
            $or: [
              { paymentDate: { $gte: startOfToday, $lte: endOfToday } },
              { paymentDate: null, createdAt: { $gte: startOfToday, $lte: endOfToday } }
            ]
          }
        },
        {
          $group: {
            _id: null,
            todayCollection: { $sum: '$amount' },
            transactionCount: { $sum: 1 }
          }
        }
      ])
    ]);

    const collectedThisMonth = collectedThisMonthStats.length > 0 ? collectedThisMonthStats[0].total : 0;
    const todayCollData = todayStats.length > 0 ? todayStats[0] : { todayCollection: 0, transactionCount: 0 };

    const extendedAbsenceService = require('./extendedAbsenceService');
    let extendedAbsenceAlerts = { available: true, totalAlertCount: 0, criticalCount: 0, warningCount: 0, students: [] };
    try {
      extendedAbsenceAlerts = await extendedAbsenceService.getExtendedAbsenceAlerts({ threshold: 8 });
    } catch (e) {
      console.error('Failed to attach extendedAbsenceAlerts to admin dashboard stats:', e);
    }

    const statsData = {
      totalStudents: students.length,
      totalTeachers: teacherCount,
      totalClasses: classCount,
      totalFeesCollected,
      todayCollection: todayCollData.todayCollection || 0,
      todayTransactionCount: todayCollData.transactionCount || 0,
      currentDueAmount,
      upcomingFeeAmount,
      collectedThisMonth,
      extendedAbsenceAlerts
    };

    this.dashboardStatsCache.data = statsData;
    this.dashboardStatsCache.timestamp = nowTime;

    return statsData;
  }

  /**
   * Get today's fee collection statistics using optimized MongoDB aggregation
   */
  async getTodayCollection(requestedDate) {
    const timezone = 'Asia/Kolkata';
    const todayDate = new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date());
    let selectedDate = todayDate;

    if (requestedDate !== undefined && requestedDate !== null && String(requestedDate).trim() !== '') {
      const candidate = String(requestedDate).trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(candidate)) {
        const err = new Error('Invalid date format. Use YYYY-MM-DD.');
        err.statusCode = 400;
        throw err;
      }
      const parsed = new Date(`${candidate}T00:00:00.000Z`);
      if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== candidate) {
        const err = new Error('Invalid calendar date.');
        err.statusCode = 400;
        throw err;
      }
      if (candidate > todayDate) {
        const err = new Error('Future dates are not allowed for fee collection.');
        err.statusCode = 400;
        throw err;
      }
      selectedDate = candidate;
    }

    const startOfDay = new Date(`${selectedDate}T00:00:00.000+05:30`);
    const nextMidnight = new Date(startOfDay.getTime() + 24 * 60 * 60 * 1000);

    // Legacy FeeTransaction.status enum supports: Paid | Pending | Failed.
    // Only successful Paid receipts are included; Pending/Failed/unpaid/waivers are excluded.
    const transactions = await FeeTransaction.find({
      status: 'Paid',
      $or: [
        { paymentDate: { $gte: startOfDay, $lt: nextMidnight } },
        { paymentDate: null, createdAt: { $gte: startOfDay, $lt: nextMidnight } }
      ]
    }).sort({ paymentDate: -1, createdAt: -1, transactionId: -1, _id: -1 }).lean();

    // Fetch student documents directly by the transaction's student reference.
    const studentIds = [...new Set(transactions.map((tx) => {
      const ref = tx.student;
      return ref && typeof ref === 'object' ? String(ref._id || '') : String(ref || '');
    }).filter(Boolean))];

    const students = studentIds.length
      ? await Student.find({ _id: { $in: studentIds } })
          .select('fullName fatherName address className section admissionNumber studentId rollNumber whatsappNumber emergencyContact phone')
          .lean()
      : [];
    const studentById = new Map(students.map((student) => [String(student._id), student]));

    const seenTxKeys = new Set();
    const distinctTransactions = transactions.filter((tx) => {
      const key = String(tx.transactionId || tx.receiptNumber || tx._id || '');
      if (!key || seenTxKeys.has(key)) return false;
      seenTxKeys.add(key);
      return true;
    });

    let totalPaise = 0;
    const payments = distinctTransactions.map((tx) => {
      const ref = tx.student;
      const studentId = ref && typeof ref === 'object' ? String(ref._id || '') : String(ref || '');
      const student = studentById.get(studentId) || {};
      const amountPaise = Math.round(Number(tx.amount || 0) * 100);
      totalPaise += amountPaise;
      const parentPhone =
        student.whatsappNumber || student.emergencyContact || student.phone || '';
      return {
        _id: tx._id ? String(tx._id) : '',
        transactionId: tx.transactionId || '',
        receiptNumber: tx.receiptNumber || '',
        academicYear: tx.academicYear || '',
        status: tx.status || 'Paid',
        studentId: student._id || studentId || null,
        studentCode: student.studentId || '',
        rollNumber: student.rollNumber || '',
        studentName: student.fullName || 'Student details unavailable',
        fatherName: student.fatherName || '—',
        className: student.className || '—',
        section: student.section || '',
        admissionNumber: student.admissionNumber || '—',
        address: student.address || '—',
        whatsappNumber: student.whatsappNumber || '',
        emergencyContact: student.emergencyContact || '',
        phone: student.phone || '',
        parentPhone,
        amountPaise,
        amount: amountPaise / 100,
        type: tx.type || 'Fee',
        month: tx.month || '—',
        transportAmount: Number(tx.transportAmount || 0),
        customFees: Array.isArray(tx.customFees) ? tx.customFees : [],
        allocations: Array.isArray(tx.allocations) ? tx.allocations : [],
        remarks: tx.remarks || '',
        paymentMode: tx.paymentMode || '—',
        paymentDate: tx.paymentDate || tx.createdAt || null
      };
    });

    return {
      selectedDate,
      todayDate,
      timezone,
      totalPaise,
      todayCollection: totalPaise / 100,
      transactionCount: payments.length,
      payments,
      currency: 'INR'
    };
  }

  /**
   * Create a new class
   */
  async createClass(data) {
    const newClass = await Class.create(data);
    return newClass;
  }

  /**
   * Update an existing class
   */
  async updateClass(id, data) {
    const updatedClass = await Class.findByIdAndUpdate(id, data, {
      new: true,
      runValidators: true,
    });
    if (!updatedClass) throw new Error('Class not found');
    return updatedClass;
  }

  /**
   * Delete a class
   */
  async deleteClass(id) {
    // Clean up associated mappings
    const ClassSubject = require('../models/ClassSubject');
    await ClassSubject.deleteMany({ class: id });

    const deletedClass = await Class.findByIdAndDelete(id);
    if (!deletedClass) throw new Error('Class not found');
    return deletedClass;
  }

  /**
   * Create a new teacher and link to User
   * Expects data to contain both User details and Teacher profile info
   */
  async createTeacher(userData, teacherData) {
    // Generate a one-time temporary password with a cryptographically secure RNG.
    const temporaryPassword = crypto.randomBytes(18).toString('base64url');

    // Accept only intended account fields; role is always fixed to teacher.
    const user = await User.create({
      name: userData.name,
      email: userData.email,
      password: temporaryPassword,
      role: 'teacher'
    });

    // 2. Create Teacher profile linked to User
    const teacher = await Teacher.create({
      ...teacherData,
      user: user._id
    });

    // Plaintext password is returned only once in the create response.
    return { user, teacher, temporaryPassword };
  }

  /**
   * Create a new student and assign to class
   */
  async createStudent(studentData) {
    const student = await Student.create(studentData);

    // Update the class to include this student
    await Class.findByIdAndUpdate(studentData.class, {
      $push: { students: student._id }
    });

    return student;
  }

  async getStudentsByClass(classId, date) {
    let filter = { class: classId };

    if (date) {
      const { getStartOfDay, getEndOfDay } = require('../utils/dateUtils');
      const start = getStartOfDay(date);
      const end = getEndOfDay(date);
      if (start && end) {
        const historicalAttendanceIds = await Attendance.distinct('student', {
          class: classId,
          date: { $gte: start, $lte: end }
        });
        filter = {
          $or: [
            {
              class: classId,
              $or: [
                { enrollmentHistory: { $exists: false } },
                { enrollmentHistory: { $size: 0 } },
                { enrollmentHistory: { $elemMatch: {
                  class: classId,
                  fromDate: { $lte: end },
                  $or: [{ toDate: null }, { toDate: { $gte: start } }]
                } } }
              ]
            },
            {
              enrollmentHistory: {
                $elemMatch: {
                  class: classId,
                  fromDate: { $lte: end },
                  $or: [{ toDate: null }, { toDate: { $gte: start } }]
                }
              }
            },
            { _id: { $in: historicalAttendanceIds } }
          ]
        };
      }
    }

    const students = await Student.find(filter);
    const result = students.map(student => {
      const data = student.toObject();
      if (date) {
        const period = getEnrollmentAtDate(data.enrollmentHistory || [], classId, date);
        if (period) {
          data.rollNumber = period.rollNumber || data.rollNumber;
          data.className = period.className || data.className;
          data.section = period.section || data.section;
        }
      }
      return data;
    });
    result.sort((a, b) => (parseInt(a.rollNumber, 10) || 0) - (parseInt(b.rollNumber, 10) || 0));
    return result;
  }
  /**
   * Fetch all classes with teacher details and dynamic student list
   */
  async getAllClasses() {
    const classes = await Class.find().populate('teacher', 'firstName lastName email');
    
    // Dynamically retrieve active student ObjectIds for each class to keep counts 100% accurate
    const studentGroups = await Student.aggregate([
      { $match: { status: 'Active' } },
      { $group: { _id: '$class', studentIds: { $push: '$_id' } } }
    ]);
    
    const studentMap = new Map();
    studentGroups.forEach(g => {
      if (g._id) {
        studentMap.set(g._id.toString(), g.studentIds);
      }
    });
    
    const updatedClasses = classes.map(cls => {
      const clsObj = cls.toObject();
      clsObj.students = studentMap.get(cls._id.toString()) || [];
      return clsObj;
    });

    updatedClasses.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    return updatedClasses;
  }

  async getClassAttendanceReport(classId) {
    const holidayService = require('./holidayService');
    const { formatDateString } = require('../utils/dateUtils');

    const [currentStudents, allAttendanceRecords, activeHolidays] = await Promise.all([
      Student.find({ class: classId }).select('fullName rollNumber class enrollmentHistory').lean(),
      Attendance.find({ class: classId }).select('student date status').lean(),
      holidayService.getActiveHolidays(null, null, 'Students')
    ]);

    // Keep students visible in the class where their historical attendance was recorded.
    const historicalIds = [...new Set(allAttendanceRecords.map(r => r.student?.toString()).filter(Boolean))];
    const historicalEnrollmentStudents = await Student.find({ 'enrollmentHistory.class': classId })
      .select('_id').lean();
    const allIds = [...new Set([
      ...currentStudents.map(s => s._id.toString()),
      ...historicalIds,
      ...historicalEnrollmentStudents.map(s => s._id.toString())
    ])];
    const students = await Student.find({ _id: { $in: allIds } })
      .select('fullName rollNumber class className section enrollmentHistory admissionDate createdAt')
      .lean();

    const attendanceByStudent = new Map();
    const workingDatesByKey = new Map();
    for (const record of allAttendanceRecords) {
      if (!record.student || !record.date) continue;
      const dateKey = formatDateString(record.date);
      if (!dateKey || !holidayService.isWorkingDaySync(record.date, activeHolidays)) continue;
      const studentKey = record.student.toString();
      if (!attendanceByStudent.has(studentKey)) attendanceByStudent.set(studentKey, new Map());
      attendanceByStudent.get(studentKey).set(dateKey, record);
      workingDatesByKey.set(dateKey, record.date);
    }

    const workingDates = [...workingDatesByKey.values()];
    const report = students.map(student => {
      const studentRecords = Array.from(attendanceByStudent.get(student._id.toString())?.values() || []);
      const presentCount = studentRecords.filter(r => r.status === 'Present' || r.status === 'Late').length;
      const absentCount = studentRecords.filter(r => r.status === 'Absent').length;

      let enrollmentPeriods = (student.enrollmentHistory || [])
        .filter(entry => String(entry.class) === String(classId));

      if (!enrollmentPeriods.length) {
        const ownDates = studentRecords.map(record => new Date(record.date)).sort((a, b) => a - b);
        const isCurrentlyInClass = String(student.class) === String(classId);
        enrollmentPeriods = [{
          fromDate: ownDates[0] || student.admissionDate || student.createdAt || new Date(),
          toDate: isCurrentlyInClass ? null : (ownDates[ownDates.length - 1] || null)
        }];
      }

      const studentTotalClasses = workingDates.filter(date => enrollmentPeriods.some(period => {
        const from = new Date(period.fromDate).getTime();
        const to = period.toDate ? new Date(period.toDate).getTime() : Infinity;
        const timestamp = new Date(date).getTime();
        return timestamp >= from && timestamp <= to;
      })).length;

      const totalEvaluated = Math.max(studentTotalClasses, presentCount + absentCount);
      const attendancePercentage = (totalEvaluated > 0
        ? (presentCount / totalEvaluated) * 100
        : 0).toFixed(2);
      const historyEntry = enrollmentPeriods
        .sort((a, b) => new Date(b.fromDate) - new Date(a.fromDate))[0];

      return {
        studentId: student._id,
        name: student.fullName,
        rollNo: historyEntry?.rollNumber || student.rollNumber,
        presentCount,
        absentCount,
        attendancePercentage
      };
    });

    report.sort((a, b) => (parseInt(a.rollNo, 10) || 0) - (parseInt(b.rollNo, 10) || 0));
    return { totalClasses: workingDates.length, students: report };
  }

  /**
   * Get detailed attendance for a single student
   */
  async getStudentAttendanceReport(studentId) {
    const student = await Student.findById(studentId).populate('class', 'name').lean();
    if (!student) throw new Error('Student not found');

    const holidayService = require('./holidayService');
    const { formatDateString, getStartOfDay, getEndOfDay } = require('../utils/dateUtils');
    const [records, activeHolidays] = await Promise.all([
      Attendance.find({ student: studentId }).populate('class', 'name').sort({ date: -1 }).lean(),
      holidayService.getActiveHolidays(null, null, 'Students')
    ]);

    const periods = getStudentEnrollmentPeriods(student, records);
    const periodDates = await Promise.all(periods.filter(p => p.class).map(async period => {
      const from = getStartOfDay(period.fromDate || student.admissionDate || new Date(0));
      const to = getEndOfDay(period.toDate || new Date());
      if (!from || !to || from > to) return { period, dates: [] };
      const dates = await Attendance.distinct('date', {
        class: period.class?._id || period.class,
        date: { $gte: from, $lte: to }
      });
      return { period, dates };
    }));

    const workingDatesSet = new Set();
    periodDates.forEach(({ period, dates }) => {
      const classId = String(period.class?._id || period.class);
      dates.forEach(date => {
        const dateKey = formatDateString(date);
        if (dateKey && holidayService.isWorkingDaySync(date, activeHolidays)) {
          workingDatesSet.add(classId + '_' + dateKey);
        }
      });
    });

    const validRecordsMap = new Map();
    records.forEach(record => {
      if (!record.date || !holidayService.isWorkingDaySync(record.date, activeHolidays)) return;
      const classId = String(record.class?._id || record.class || '');
      const dateKey = formatDateString(record.date);
      if (dateKey) validRecordsMap.set(classId + '_' + dateKey, record);
    });

    const validRecords = Array.from(validRecordsMap.values());
    const present = validRecords.filter(record => record.status === 'Present' || record.status === 'Late').length;
    const absent = validRecords.filter(record => record.status === 'Absent').length;
    const totalClasses = Math.max(workingDatesSet.size, present + absent);
    const percentage = (totalClasses > 0 ? (present / totalClasses) * 100 : 0).toFixed(2);

    return {
      studentDetails: {
        name: student.fullName,
        rollNo: student.rollNumber,
        className: student.class ? student.class.name : 'N/A'
      },
      summary: { totalClasses, present, absent, percentage },
      records: records.map(record => {
        const classId = record.class?._id || record.class;
        const period = getEnrollmentAtDate(periods, classId, record.date);
        return {
          date: record.date,
          status: record.status,
          remarks: record.remarks,
          className: period?.className || record.class?.name || 'N/A',
          rollNumber: period?.rollNumber || (String(classId) === String(student.class?._id) ? student.rollNumber : '')
        };
      })
    };
  }

  /**
   * Get student attendance analysis with subject-wise simulation
   */
  async getStudentAttendanceAnalysis(studentId) {
    const student = await Student.findById(studentId).populate('class', 'name').lean();
    if (!student) throw new Error('Student not found');

    const holidayService = require('./holidayService');
    const { formatDateString, getStartOfDay, getEndOfDay } = require('../utils/dateUtils');
    const [allRecords, activeHolidays] = await Promise.all([
      Attendance.find({ student: studentId }).populate('class', 'name').sort({ date: 1, updatedAt: 1 }).lean(),
      holidayService.getActiveHolidays(null, null, 'Students')
    ]);

    const periods = getStudentEnrollmentPeriods(student, allRecords);
    const periodDates = await Promise.all(periods.filter(p => p.class).map(async period => {
      const from = getStartOfDay(period.fromDate || student.admissionDate || new Date(0));
      const to = getEndOfDay(period.toDate || new Date());
      if (!from || !to || from > to) return [];
      return Attendance.distinct('date', {
        class: period.class?._id || period.class,
        date: { $gte: from, $lte: to }
      });
    }));

    const workingDatesSet = new Set();
    periodDates.forEach((dates, index) => {
      const period = periods.filter(p => p.class)[index];
      const classId = String(period.class?._id || period.class);
      dates.forEach(date => {
        const dateKey = formatDateString(date);
        if (dateKey && holidayService.isWorkingDaySync(date, activeHolidays)) {
          workingDatesSet.add(classId + '_' + dateKey);
        }
      });
    });

    const uniqueRecordsMap = new Map();
    allRecords.forEach(record => {
      const dateKey = formatDateString(record.date);
      const classId = String(record.class?._id || record.class || '');
      if (dateKey) uniqueRecordsMap.set(classId + '_' + dateKey, record);
    });
    const records = Array.from(uniqueRecordsMap.values())
      .sort((a, b) => new Date(b.date) - new Date(a.date));

    const overallTotalHeld = workingDatesSet.size;
    const overallPresent = records.filter(record =>
      (record.status === 'Present' || record.status === 'Late') &&
      holidayService.isWorkingDaySync(record.date, activeHolidays)
    ).length;
    const overallPercentage = overallTotalHeld > 0
      ? ((overallPresent / overallTotalHeld) * 100).toFixed(2)
      : '0.00';

    // Simulated subject distribution remains unchanged; the overall totals now
    // use the student's complete class enrollment timeline.
    const mockSubjects = [
      { name: 'Mathematics', code: 'MAT101' },
      { name: 'Science', code: 'SCI101' },
      { name: 'English', code: 'ENG101' },
      { name: 'History', code: 'HIS101' },
      { name: 'Computer Science', code: 'CS101' }
    ];

    const subjects = mockSubjects.map((sub, index) => {
      const subHeld = overallTotalHeld;
      let subAttended = overallPresent;
      if (overallTotalHeld > 0) {
        if (index === 0 && subAttended < subHeld) subAttended++;
        if (index === 2 && subAttended > 0) subAttended--;
        if (index === 4 && subAttended > 0) subAttended--;
      }
      subAttended = Math.max(0, Math.min(subHeld, subAttended));
      return {
        subjectName: sub.name,
        subjectCode: sub.code,
        totalHeld: subHeld,
        totalAttended: subAttended,
        percentage: subHeld > 0 ? ((subAttended / subHeld) * 100).toFixed(2) : '0.00'
      };
    });

    return {
      studentInfo: {
        _id: student._id,
        name: student.fullName,
        fullName: student.fullName,
        rollNo: student.rollNumber,
        rollNumber: student.rollNumber,
        admissionNumber: student.admissionNumber || 'N/A',
        parentPhone: student.parentPhone || student.guardianPhone || 'N/A',
        class: { name: student.class ? student.class.name : 'N/A' },
        className: student.class ? student.class.name : 'N/A',
        program: 'Regular'
      },
      subjects,
      overallAttendance: {
        totalHeld: overallTotalHeld,
        totalAttended: overallPresent,
        percentage: overallPercentage
      },
      records: records.map(record => {
        const classId = record.class?._id || record.class;
        const period = getEnrollmentAtDate(periods, classId, record.date);
        return {
          date: record.date,
          status: record.status,
          remarks: record.remarks,
          className: period?.className || record.class?.name || 'N/A',
          rollNumber: period?.rollNumber || (String(classId) === String(student.class?._id) ? student.rollNumber : '')
        };
      })
    };
  }

  async getClassSummary(classId) {
    const targetClass = await Class.findById(classId);
    if (!targetClass) throw new Error('Class not found');

    const students = await Student.find({ class: classId, status: 'Active' });
    const studentIds = students.map(s => s._id);
    const studentCount = students.length;

    const FeeLedger = require('../models/FeeLedger');
    const ledgers = await FeeLedger.find({ studentId: { $in: studentIds }, academicYear: '2026-2027' });
    const ledgerMap = new Map();
    ledgers.forEach(l => {
      ledgerMap.set(l.studentId.toString(), l);
    });

    const currentDate = new Date();
    const calendarMonth = currentDate.getMonth();
    const currentAcademicMonthIdx = (calendarMonth >= 3) ? (calendarMonth - 3) : (calendarMonth + 9);

    const monthOrder = [
      'April', 'May', 'June', 'July', 'August', 'September',
      'October', 'November', 'December', 'January', 'February', 'March'
    ];

    let totalExpectedDue = 0;
    let totalCollectedDue = 0;
    let totalCollectedAllTime = 0;
    let advanceCollections = 0;

    // Get payments for these class students recorded in the current calendar month
    const { getStartOfMonth, getEndOfMonth } = require('../utils/dateUtils');
    const startOfMonth = getStartOfMonth(currentDate);
    const endOfMonth = getEndOfMonth(currentDate);

    const FeeTransaction = require('../models/FeeTransaction');
    const classPaymentsThisMonth = await FeeTransaction.aggregate([
      {
        $match: {
          student: { $in: studentIds },
          status: 'Paid',
          paymentDate: { $gte: startOfMonth, $lte: endOfMonth }
        }
      },
      {
        $group: {
          _id: null,
          total: { $sum: '$amount' }
        }
      }
    ]);
    const collectionThisMonth = classPaymentsThisMonth.length > 0 ? classPaymentsThisMonth[0].total : 0;

    for (const student of students) {
      const ledger = ledgerMap.get(student._id.toString());
      if (ledger) {
        totalCollectedAllTime += (ledger.totalPaid || 0);
        ledger.monthlyFees.forEach(m => {
          const monthIdx = monthOrder.indexOf(m.month);
          const tuitionPending = m.status === 'EXEMPTED' ? 0 : Math.max(0, m.amount - m.paidAmount);
          const transportPending = m.transportStatus === 'EXEMPTED' ? 0 : Math.max(0, m.transportAmount - m.transportPaidAmount);
          const monthPending = tuitionPending + transportPending;

          const tuitionExpected = m.status === 'EXEMPTED' ? 0 : m.amount;
          const transportExpected = m.transportStatus === 'EXEMPTED' ? 0 : (m.transportAmount || 0);

          if (monthIdx <= currentAcademicMonthIdx) {
            totalExpectedDue += tuitionExpected + transportExpected;
            totalCollectedDue += m.paidAmount + (m.transportStatus !== 'EXEMPTED' ? (m.transportPaidAmount || 0) : 0);
          } else {
            advanceCollections += m.paidAmount + (m.transportStatus !== 'EXEMPTED' ? (m.transportPaidAmount || 0) : 0);
          }
        });
      } else {
        const tuitionFee = student.class?.tuitionFee || targetClass.tuitionFee || 0;
        const discount = student.discountPercentage || 0;
        const tuitionBase = Math.round(tuitionFee * (1 - (discount / 100)));
        const transportBase = (student.transportMode === 'School Bus' ? (student.transportFee || 0) : 0);
        const admissionDate = student.admissionDate || student.createdAt || new Date();
        const startYear = 2026;

        monthOrder.forEach((mName, mIdx) => {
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
            if (mIdx <= currentAcademicMonthIdx) {
              totalExpectedDue += tuitionBase + transportBase;
            }
          }
        });
      }
    }

    return {
      className: targetClass.name,
      studentCount,
      totalExpected: totalExpectedDue,
      totalCollected: totalCollectedAllTime,
      totalCollectedThisMonth: collectionThisMonth,
      totalPending: Math.max(0, totalExpectedDue - totalCollectedDue),
      advanceCollections,
      averageCollectionPerStudent: studentCount > 0 ? Math.round(totalCollectedAllTime / studentCount) : 0,
      collectionPercentage: totalExpectedDue > 0 ? Math.round((totalCollectedDue / totalExpectedDue) * 100) : 0
    };
  }

  // Cache object for attendance analytics
  analyticsCache = {
    data: null,
    timestamp: 0,
    dateString: null,
    instituteId: null
  };

  /**
   * Invalidate the in-memory attendance analytics cache
   */
  invalidateAnalyticsCache() {
    this.analyticsCache.data = null;
    this.analyticsCache.timestamp = 0;
    this.analyticsCache.dateString = null;
    this.analyticsCache.instituteId = null;
  }

  /**
   * Sync and automatically mark active teachers as absent if it is past 12:00 PM (IST)
   * @param {Date} targetDate - Normalized date to check
   */
  async syncAutoAbsentTeachers(targetDate) {
    const attendanceService = require('./attendanceService');
    return await attendanceService.syncAutoAbsentTeachers(targetDate);
  }

  /**
   * Get optimized live attendance analytics for today
   * @param {string} dateStr - Date string (YYYY-MM-DD)
   * @param {string} instituteId - Optional institute ID for multi-tenant isolation
   */
  clearAnalyticsCache() {
    this.analyticsCache = {
      dateString: null,
      instituteId: null,
      data: null,
      timestamp: 0,
    };
  }

  async getAttendanceAnalytics(dateStr, instituteId = null) {
    const holidayService = require('./holidayService');
    const { getStartOfDay, getEndOfDay, getDayOfWeek } = require('../utils/dateUtils');
    const LeaveRequest = require('../models/LeaveRequest');

    const dayStart = getStartOfDay(dateStr);
    const dayEnd = getEndOfDay(dateStr);

    const [studentHolidayDetails, teacherHolidayDetails] = await Promise.all([
      holidayService.getHolidayDetails(dayStart, 'Students'),
      holidayService.getHolidayDetails(dayStart, 'Teachers'),
    ]);

    const isWorkingDayForStudents = Boolean(studentHolidayDetails.isWorkingDay);
    const isWorkingDayForTeachers = Boolean(teacherHolidayDetails.isWorkingDay);

    if (isWorkingDayForTeachers) {
      await this.syncAutoAbsentTeachers(dayStart);
    }

    const now = Date.now();
    // Cache for 15 seconds (also cleared immediately on any holiday mutation)
    if (
      this.analyticsCache.dateString === dateStr &&
      this.analyticsCache.instituteId === (instituteId ? instituteId.toString() : null) &&
      this.analyticsCache.data &&
      (now - this.analyticsCache.timestamp < 15000)
    ) {
      return {
        ...this.analyticsCache.data,
        isCached: true
      };
    }

    const filterInstitute = instituteId ? { institute: new mongoose.Types.ObjectId(instituteId) } : {};

    // 1. Fetch total counts
    const studentQuery = { status: 'Active', ...filterInstitute };
    const teacherQuery = { isActive: true, ...filterInstitute };
    const classQuery = { isActive: true, ...filterInstitute };

    const [totalStudents, totalTeachers, totalClasses] = await Promise.all([
      Student.countDocuments(studentQuery),
      Teacher.countDocuments(teacherQuery),
      Class.countDocuments(classQuery)
    ]);

    // 2. Fetch student attendance counts using MongoDB aggregation with date range
    const studentMatch = { date: { $gte: dayStart, $lte: dayEnd } };
    const studentDocMatch = { 'studentDoc.status': 'Active' };
    if (instituteId) {
      studentDocMatch['studentDoc.institute'] = new mongoose.Types.ObjectId(instituteId);
    }

    const studentStatsArray = await Attendance.aggregate([
      { $match: studentMatch },
      { $sort: { updatedAt: -1 } },
      {
        $group: {
          _id: '$student',
          status: { $first: '$status' },
          student: { $first: '$student' }
        }
      },
      {
        $lookup: {
          from: 'students',
          localField: 'student',
          foreignField: '_id',
          as: 'studentDoc'
        }
      },
      { $unwind: '$studentDoc' },
      { $match: studentDocMatch },
      {
        $group: {
          _id: null,
          present: {
            $sum: { $cond: [{ $in: ['$status', ['Present', 'Late']] }, 1, 0] }
          },
          absent: {
            $sum: { $cond: [{ $eq: ['$status', 'Absent'] }, 1, 0] }
          },
          leave: {
            $sum: { $cond: [{ $eq: ['$status', 'Leave'] }, 1, 0] }
          }
        }
      }
    ]);

    const studentStats = studentStatsArray[0] || { present: 0, absent: 0, leave: 0 };

    // 3. Fetch teacher attendance counts using MongoDB aggregation with date range & Approved Leave integration
    const teacherMatch = { date: { $gte: dayStart, $lte: dayEnd } };
    const teacherDocMatch = { 'teacherDoc.isActive': true };
    if (instituteId) {
      teacherDocMatch['teacherDoc.institute'] = new mongoose.Types.ObjectId(instituteId);
    }

    const teacherStatsArray = await StaffAttendance.aggregate([
      { $match: teacherMatch },
      { $sort: { updatedAt: -1 } },
      {
        $group: {
          _id: '$teacher',
          status: { $first: '$status' },
          teacher: { $first: '$teacher' }
        }
      },
      {
        $lookup: {
          from: 'teachers',
          localField: 'teacher',
          foreignField: '_id',
          as: 'teacherDoc'
        }
      },
      { $unwind: '$teacherDoc' },
      { $match: teacherDocMatch },
      {
        $group: {
          _id: null,
          present: {
            $sum: { $cond: [{ $in: ['$status', ['Present', 'Late']] }, 1, 0] }
          },
          absent: {
            $sum: { $cond: [{ $eq: ['$status', 'Absent'] }, 1, 0] }
          },
          leave: {
            $sum: { $cond: [{ $eq: ['$status', 'Leave'] }, 1, 0] }
          }
        }
      }
    ]);

    let teacherStats = teacherStatsArray[0] || { present: 0, absent: 0, leave: 0 };

    // Check for approved leaves for teachers today that might not be in StaffAttendance
    const approvedLeavesToday = await LeaveRequest.find({
      status: 'Approved',
      startDate: { $lte: dayEnd },
      endDate: { $gte: dayStart }
    });

    if (approvedLeavesToday.length > 0) {
      const activeTeachers = await Teacher.find(teacherQuery).select('_id');
      const activeTeacherIds = new Set(activeTeachers.map(t => t._id.toString()));
      
      const teacherAttRecords = await StaffAttendance.find({
        date: { $gte: dayStart, $lte: dayEnd },
        teacher: { $in: Array.from(activeTeacherIds) }
      });

      const teachersWithAtt = new Set(teacherAttRecords.map(r => r.teacher.toString()));

      let unrecordedLeaves = 0;
      for (const l of approvedLeavesToday) {
        const teacherIdStr = l.teacher.toString();
        if (activeTeacherIds.has(teacherIdStr) && !teachersWithAtt.has(teacherIdStr)) {
          unrecordedLeaves++;
        }
      }

      if (unrecordedLeaves > 0) {
        teacherStats = {
          ...teacherStats,
          leave: teacherStats.leave + unrecordedLeaves
        };
      }
    }

    // 4. Fetch class completion status
    const classes = await Class.find(classQuery).populate('teacher', 'firstName lastName');
    const sessionMatch = { date: { $gte: dayStart, $lte: dayEnd } };
    const sessions = await AttendanceSession.find(sessionMatch);
    const sessionMap = new Map(sessions.map(s => [s.class.toString(), s.attendanceStatus]));

    const completedClasses = [];
    const pendingClassesList = [];

    for (const cls of classes) {
      const status = sessionMap.get(cls._id.toString());
      if (status === 'submitted' || status === 'locked') {
        completedClasses.push(cls);
      } else {
        pendingClassesList.push({
          classId: cls._id,
          className: cls.name,
          teacherName: cls.teacher ? `${cls.teacher.firstName} ${cls.teacher.lastName}` : 'Unassigned',
          status: status ? 'Draft (Not Submitted)' : 'Not Marked'
        });
      }
    }

    const attendanceCompleted = completedClasses.length;
    const effectivePendingClassesList = isWorkingDayForStudents ? pendingClassesList : [];
    const attendancePending = effectivePendingClassesList.length;

    // 5. Aggregate today's student attendance by class to calculate highest/lowest attendance
    const classAttendanceArray = await Attendance.aggregate([
      { $match: studentMatch },
      { $sort: { updatedAt: -1 } },
      {
        $group: {
          _id: '$student',
          status: { $first: '$status' },
          class: { $first: '$class' },
          student: { $first: '$student' }
        }
      },
      {
        $lookup: {
          from: 'students',
          localField: 'student',
          foreignField: '_id',
          as: 'studentDoc'
        }
      },
      { $unwind: '$studentDoc' },
      { $match: studentDocMatch },
      {
        $group: {
          _id: '$class',
          total: { $sum: 1 },
          present: {
            $sum: { $cond: [{ $in: ['$status', ['Present', 'Late']] }, 1, 0] }
          }
        }
      },
      {
        $lookup: {
          from: 'classes',
          localField: '_id',
          foreignField: '_id',
          as: 'classDoc'
        }
      },
      { $unwind: '$classDoc' },
      {
        $project: {
          className: '$classDoc.name',
          total: 1,
          present: 1,
          percentage: {
            $cond: [
              { $gt: ['$total', 0] },
              { $multiply: [{ $divide: ['$present', '$total'] }, 100] },
              0
            ]
          }
        }
      }
    ]);

    // Sort by percentage descending
    classAttendanceArray.sort((a, b) => b.percentage - a.percentage);

    const highestAttendanceClass = classAttendanceArray.length > 0
      ? { className: classAttendanceArray[0].className, percentage: parseFloat(classAttendanceArray[0].percentage.toFixed(1)) }
      : null;

    const lowestAttendanceClass = classAttendanceArray.length > 1 || (classAttendanceArray.length === 1 && classAttendanceArray[0].percentage < 100)
      ? { className: classAttendanceArray[classAttendanceArray.length - 1].className, percentage: parseFloat(classAttendanceArray[classAttendanceArray.length - 1].percentage.toFixed(1)) }
      : null;

    // 5.1. Fetch Absent Students for Today
    const allStudentTodayRecords = await Attendance.find({ date: { $gte: dayStart, $lte: dayEnd } })
      .populate({
        path: 'student',
        match: { status: 'Active' },
        select: 'fullName rollNumber phone emergencyContact section'
      })
      .populate('class', 'name')
      .sort({ updatedAt: 1 });

    const latestStudentRecordsMap = new Map();
    allStudentTodayRecords.forEach(record => {
      if (record.student) {
        latestStudentRecordsMap.set(record.student._id.toString(), record);
      }
    });

    const absentStudentsList = Array.from(latestStudentRecordsMap.values())
      .filter(record => record.status === 'Absent')
      .map(record => ({
        studentId: record.student._id,
        fullName: record.student.fullName,
        rollNumber: record.student.rollNumber || 'N/A',
        className: record.class ? record.class.name : 'Unknown',
        section: record.student.section || 'A',
        phone: record.student.emergencyContact || record.student.phone || 'N/A',
        remarks: record.remarks || 'No remarks'
      }));

    // 5.2. Fetch Absent Teachers for Today
    const allTeacherTodayRecords = await StaffAttendance.find({ date: { $gte: dayStart, $lte: dayEnd } })
      .populate({
        path: 'teacher',
        match: { isActive: true },
        select: 'firstName lastName subject phone'
      })
      .sort({ updatedAt: 1 });

    const latestTeacherRecordsMap = new Map();
    allTeacherTodayRecords.forEach(record => {
      if (record.teacher) {
        latestTeacherRecordsMap.set(record.teacher._id.toString(), record);
      }
    });

    const absentTeachersList = Array.from(latestTeacherRecordsMap.values())
      .filter(record => record.status === 'Absent')
      .map(record => ({
        teacherId: record.teacher._id,
        fullName: `${record.teacher.firstName} ${record.teacher.lastName}`,
        subject: record.teacher.subject || 'N/A',
        phone: record.teacher.phone || 'N/A',
        remarks: record.remarks || 'No remarks'
      }));

    // Live roster: teachers without a record stay "Not Marked" until the
    // existing 12:00 PM IST auto-absent process runs.
    const activeTeacherRoster = await Teacher.find(teacherQuery)
      .select('_id firstName lastName subject phone')
      .lean();
    const approvedLeaveTeacherIdsForToday = new Set(
      approvedLeavesToday.map(leave => leave.teacher?.toString()).filter(Boolean)
    );

    const teacherAttendanceList = activeTeacherRoster.map(teacher => {
      const record = latestTeacherRecordsMap.get(teacher._id.toString());
      const isApprovedLeave = approvedLeaveTeacherIdsForToday.has(teacher._id.toString());
      const status = record?.status || (isApprovedLeave ? 'Leave' : 'Not Marked');

      return {
        teacherId: teacher._id,
        fullName: `${teacher.firstName || ''} ${teacher.lastName || ''}`.trim() || 'Teacher',
        subject: teacher.subject || 'N/A',
        phone: teacher.phone || 'N/A',
        status,
        markedAt: record?.createdAt || null,
        remarks: record?.remarks || (isApprovedLeave ? 'Approved leave' : ''),
        isMarked: Boolean(record && !/Auto-marked absent/i.test(record.remarks || ''))
      };
    });

    const teacherMarkedCount = teacherAttendanceList.filter(item => item.isMarked).length;
    const teacherNotMarkedCount = teacherAttendanceList.filter(item => item.status === 'Not Marked').length;

    // 6. Calculate percentages (null when attendance is not required on holiday / Sunday / closure)
    const studentAttendancePercentage = !isWorkingDayForStudents
      ? null
      : (totalStudents > 0 ? Math.round((studentStats.present / totalStudents) * 100) : 0);

    const teacherAttendancePercentage = !isWorkingDayForTeachers
      ? null
      : (totalTeachers > 0 ? Math.round((teacherStats.present / totalTeachers) * 100) : 0);

    const completionPercentage = !isWorkingDayForStudents
      ? null
      : (totalClasses > 0
          ? parseFloat(((attendanceCompleted / totalClasses) * 100).toFixed(1))
          : 0);

    // Determine centralized school-day status
    const primaryHoliday = !isWorkingDayForStudents && !isWorkingDayForTeachers
      ? (studentHolidayDetails.isEmergency
          ? studentHolidayDetails
          : teacherHolidayDetails.isEmergency
            ? teacherHolidayDetails
            : studentHolidayDetails)
      : !isWorkingDayForStudents
        ? studentHolidayDetails
        : !isWorkingDayForTeachers
          ? teacherHolidayDetails
          : null;

    const schoolDayStatus = primaryHoliday
      ? primaryHoliday.statusCode
      : 'WORKING_DAY';

    // 7. Compile Quick Insights (holiday-aware & IST timezone safe)
    const insights = [];
    const noStudentAttendanceMarked = studentStats.present === 0 && studentStats.absent === 0;
    const dayOfWeekIST = getDayOfWeek(dayStart);

    if (totalStudents === 0) {
      insights.push('No active students registered in the system.');
    }
    if (totalTeachers === 0) {
      insights.push('No active teachers registered in the system.');
    }

    if (!isWorkingDayForStudents && !isWorkingDayForTeachers) {
      const label = primaryHoliday?.isSunday
        ? 'Sunday (Weekly Off)'
        : primaryHoliday?.isEmergency
          ? `Special Closure (${primaryHoliday.name})`
          : `Official Holiday (${primaryHoliday?.name || 'Holiday'})`;
      insights.push(`Today is ${label}. Attendance marking and class submissions are not required.`);
    } else {
      if (!isWorkingDayForStudents) {
        insights.push(`Students holiday today: ${studentHolidayDetails.name}. Attendance tracking paused for students.`);
      } else if (noStudentAttendanceMarked && dayOfWeekIST === 0) {
        insights.push('Today is Sunday (Weekly Off). No attendance has been marked.');
      } else if (noStudentAttendanceMarked && studentStats.leave > 0) {
        insights.push('Only leave requests processed today.');
      } else if (noStudentAttendanceMarked) {
        insights.push('No student attendance has been marked today yet.');
      }

      if (isWorkingDayForStudents) {
        if (attendancePending === 0 && totalClasses > 0) {
          insights.push('All attendance completed for all classes.');
        } else if (attendancePending > 0) {
          insights.push(`${attendancePending} class${attendancePending > 1 ? 'es' : ''} still pending attendance.`);
        }
      }

      if (!isWorkingDayForTeachers) {
        insights.push(`Teachers holiday today: ${teacherHolidayDetails.name}. Teacher attendance tracking paused.`);
      } else if (teacherAttendancePercentage !== null && totalTeachers > 0) {
        if (teacherAttendancePercentage >= 95) {
          insights.push(`Teacher attendance is excellent today at ${teacherAttendancePercentage}%`);
        } else {
          insights.push(`Teacher attendance is below expected threshold at ${teacherAttendancePercentage}%`);
        }
      }

      if (
        isWorkingDayForStudents &&
        studentAttendancePercentage !== null &&
        studentAttendancePercentage < 90 &&
        totalStudents > 0 &&
        !noStudentAttendanceMarked
      ) {
        insights.push(`Overall student attendance is below expected threshold at ${studentAttendancePercentage}%`);
      }
    }

    if (isWorkingDayForStudents && highestAttendanceClass && highestAttendanceClass.percentage > 0) {
      insights.push(`Highest attendance today: Class ${highestAttendanceClass.className} (${highestAttendanceClass.percentage}%)`);
    }

    if (
      isWorkingDayForStudents &&
      lowestAttendanceClass &&
      lowestAttendanceClass.percentage < 100 &&
      (!highestAttendanceClass || lowestAttendanceClass.className !== highestAttendanceClass.className)
    ) {
      insights.push(`Lowest attendance today: Class ${lowestAttendanceClass.className} (${lowestAttendanceClass.percentage}%)`);
    }

    const responseData = {
      totalStudents,
      studentPresent: studentStats.present,
      studentAbsent: studentStats.absent,
      studentAttendancePercentage,
      totalTeachers,
      teacherPresent: teacherStats.present,
      teacherAbsent: teacherStats.absent,
      teacherAttendancePercentage,
      totalClasses,
      attendanceCompleted,
      attendancePending,
      completionPercentage,
      pendingClassesList: effectivePendingClassesList,
      absentStudentsList: isWorkingDayForStudents ? absentStudentsList : [],
      absentTeachersList: isWorkingDayForTeachers ? absentTeachersList : [],
      teacherAttendanceList,
      teacherMarkedCount,
      teacherNotMarkedCount: isWorkingDayForTeachers ? teacherNotMarkedCount : 0,
      schoolDay: {
        date: dateStr,
        status: schoolDayStatus,
        isWorkingDay: isWorkingDayForStudents && isWorkingDayForTeachers,
        studentAttendanceRequired: isWorkingDayForStudents,
        teacherAttendanceRequired: isWorkingDayForTeachers,
        classSubmissionsRequired: isWorkingDayForStudents,
        studentHoliday: studentHolidayDetails,
        teacherHoliday: teacherHolidayDetails,
        activeHoliday: primaryHoliday,
      },
      insights,
      highestAttendanceClass: isWorkingDayForStudents ? highestAttendanceClass : null,
      lowestAttendanceClass: isWorkingDayForStudents ? lowestAttendanceClass : null,
      lastUpdated: new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    };

    this.setCachedAnalytics(dateStr, instituteId, responseData);

    return responseData;
  }

  setCachedAnalytics(dateStr, instituteId, data) {
    this.analyticsCache.dateString = dateStr;
    this.analyticsCache.instituteId = instituteId ? instituteId.toString() : null;
    this.analyticsCache.data = data;
    this.analyticsCache.timestamp = Date.now();
  }
}

module.exports = new AdminService();
