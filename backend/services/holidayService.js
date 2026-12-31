const Holiday = require('../models/Holiday');
const User = require('../models/User');
const { getStartOfDay, getEndOfDay, getDayOfWeek } = require('../utils/dateUtils');

class HolidayService {
  /**
   * Determine if a given date is a working day for the given group.
   * A working day is ANY day that is NOT a Sunday and NOT an official holiday.
   * @param {Date|string} date - The date to check.
   * @param {string} applicableTo - 'Teachers', 'Students', or 'Both'.
   * @returns {Promise<boolean>} True if it's a working day, false if it's a holiday or Sunday.
   */
  async isWorkingDay(date, applicableTo = 'Both') {
    if (!date) return true;

    // Step 1: Check Sunday in Asia/Kolkata timezone
    const dayOfWeek = getDayOfWeek(date);
    if (dayOfWeek === 0) {
      return false; // Sunday is a non-working day
    }

    // Step 2: Check Holiday Calendar using precise timezone boundaries
    const dayStart = getStartOfDay(date);
    const dayEnd = getEndOfDay(date);
    if (!dayStart || !dayEnd) return true;

    const queryApplicable = ['Both'];
    if (applicableTo !== 'Both') {
      queryApplicable.push(applicableTo);
    }

    const holiday = await Holiday.findOne({
      status: 'Active',
      applicableTo: { $in: queryApplicable },
      startDate: { $lte: dayEnd },
      endDate: { $gte: dayStart }
    });

    if (holiday) {
      return false; // It's an official holiday
    }

    return true; // It's a working day
  }

  /**
   * Bulk fetch active holidays for a date range in one query
   */
  async getActiveHolidays(startDate, endDate, applicableTo = 'Both') {
    const queryApplicable = ['Both'];
    if (applicableTo !== 'Both') {
      queryApplicable.push(applicableTo);
    }

    const filter = {
      status: 'Active',
      applicableTo: { $in: queryApplicable },
    };

    if (startDate && endDate) {
      const dayStart = getStartOfDay(startDate);
      const dayEnd = getEndOfDay(endDate);
      if (dayStart && dayEnd) {
        filter.startDate = { $lte: dayEnd };
        filter.endDate = { $gte: dayStart };
      }
    }

    return await Holiday.find(filter).lean();
  }

  /**
   * Synchronously evaluate if a date is a working day using pre-fetched holidays array
   */
  isWorkingDaySync(date, holidays = []) {
    if (!date) return true;
    const dayOfWeek = getDayOfWeek(date);
    if (dayOfWeek === 0) {
      return false; // Sunday
    }

    const dayStart = getStartOfDay(date);
    const dayEnd = getEndOfDay(date);
    if (!dayStart || !dayEnd) return true;

    const tStart = dayStart.getTime();
    const tEnd = dayEnd.getTime();

    for (const h of holidays) {
      const hStart = new Date(h.startDate).getTime();
      const hEnd = new Date(h.endDate).getTime();
      if (hStart <= tEnd && hEnd >= tStart) {
        return false; // Overlaps with an official holiday
      }
    }

    return true;
  }

  /**
   * Check if a given date is a Sunday or official Holiday and return structured status details.
   * Checks official holiday records BEFORE generic Sunday fallback so special closures
   * or official holidays falling on a Sunday are classified accurately.
   * @param {Date|string} date
   * @param {string} applicableTo
   * @returns {Promise<object>}
   */
  async getHolidayDetails(date, applicableTo = 'Both') {
    if (!date) {
      return {
        isWorkingDay: true,
        isHoliday: false,
        isSunday: false,
        isEmergency: false,
        statusCode: 'WORKING_DAY',
        name: null,
        reason: null,
        type: null,
        description: null,
        startDate: null,
        endDate: null,
        applicableTo: null,
        holidayId: null,
      };
    }

    const dayStart = getStartOfDay(date);
    const dayEnd = getEndOfDay(date);
    if (!dayStart || !dayEnd) {
      return {
        isWorkingDay: true,
        isHoliday: false,
        isSunday: false,
        isEmergency: false,
        statusCode: 'WORKING_DAY',
        name: null,
        reason: null,
        type: null,
        description: null,
        startDate: null,
        endDate: null,
        applicableTo: null,
        holidayId: null,
      };
    }

    const queryApplicable = ['Both'];
    if (applicableTo !== 'Both') {
      queryApplicable.push(applicableTo);
    }

    const holiday = await Holiday.findOne({
      status: 'Active',
      applicableTo: { $in: queryApplicable },
      startDate: { $lte: dayEnd },
      endDate: { $gte: dayStart }
    }).sort({ startDate: 1 }).lean();

    if (holiday) {
      const isEmergency =
        holiday.type === 'Emergency Closure' || holiday.type === 'Government Order';
      const isExplicitSunday = holiday.type === 'Sunday';
      return {
        isWorkingDay: false,
        isHoliday: true,
        isSunday: isExplicitSunday,
        isEmergency,
        statusCode: isEmergency
          ? 'SPECIAL_CLOSURE'
          : isExplicitSunday
            ? 'SUNDAY'
            : 'ONGOING_HOLIDAY',
        name: holiday.name,
        reason: holiday.reason || holiday.description || holiday.name,
        type: holiday.type,
        description: holiday.description || '',
        startDate: holiday.startDate,
        endDate: holiday.endDate,
        applicableTo: holiday.applicableTo,
        holidayId: holiday._id,
      };
    }

    const dayOfWeek = getDayOfWeek(date);
    if (dayOfWeek === 0) {
      return {
        isWorkingDay: false,
        isHoliday: true, // Preserved for legacy callers (Teacher attendance lock)
        isSunday: true,
        isEmergency: false,
        statusCode: 'SUNDAY',
        name: 'Sunday',
        reason: 'Weekly Off (Sunday)',
        type: 'Sunday',
        description: 'Weekly Off — school remains closed on Sundays.',
        startDate: dayStart,
        endDate: dayEnd,
        applicableTo: 'Both',
        holidayId: null,
      };
    }

    return {
      isWorkingDay: true,
      isHoliday: false,
      isSunday: false,
      isEmergency: false,
      statusCode: 'WORKING_DAY',
      name: null,
      reason: null,
      type: null,
      description: null,
      startDate: null,
      endDate: null,
      applicableTo: null,
      holidayId: null,
    };
  }

  // --- CRUD Operations ---

  async createHoliday(data, userId) {
    const startDate = getStartOfDay(data.startDate);
    const endDate = getEndOfDay(data.endDate);

    if (!startDate || !endDate) {
      throw new Error('Invalid start or end date');
    }

    // Validate overlap
    const overlap = await Holiday.findOne({
      status: 'Active',
      applicableTo: data.applicableTo,
      $or: [
        { startDate: { $lte: endDate }, endDate: { $gte: startDate } }
      ]
    });

    if (overlap) {
      throw new Error(`Holiday overlaps with existing holiday: ${overlap.name} (${overlap.startDate.toDateString()} - ${overlap.endDate.toDateString()})`);
    }

    return await Holiday.create({
      ...data,
      startDate,
      endDate,
      createdBy: userId,
    });
  }

  async updateHoliday(id, data, userId) {
    const updateData = { ...data };

    if (data.startDate) {
      updateData.startDate = getStartOfDay(data.startDate);
    }
    if (data.endDate) {
      updateData.endDate = getEndOfDay(data.endDate);
    }

    const startDate = updateData.startDate || (await Holiday.findById(id))?.startDate;
    const endDate = updateData.endDate || (await Holiday.findById(id))?.endDate;
    const applicableTo = updateData.applicableTo || (await Holiday.findById(id))?.applicableTo;

    if (startDate && endDate && applicableTo) {
      const overlap = await Holiday.findOne({
        _id: { $ne: id },
        status: 'Active',
        applicableTo: applicableTo,
        $or: [
          { startDate: { $lte: endDate }, endDate: { $gte: startDate } }
        ]
      });

      if (overlap) {
        throw new Error(`Holiday overlaps with existing holiday: ${overlap.name} (${overlap.startDate.toDateString()} - ${overlap.endDate.toDateString()})`);
      }
    }

    const holiday = await Holiday.findByIdAndUpdate(
      id,
      { ...updateData, updatedBy: userId },
      { new: true }
    );
    if (!holiday) throw new Error('Holiday not found');
    return holiday;
  }

  async getHolidays(filters = {}) {
    return await Holiday.find(filters)
      .sort({ startDate: 1 })
      .populate('createdBy', 'name')
      .lean();
  }

  async deleteHoliday(id) {
    const holiday = await Holiday.findByIdAndDelete(id);
    if (!holiday) throw new Error('Holiday not found');
    return holiday;
  }

  async getUpcomingHoliday(tenantFilter = {}) {
    const todayStart = getStartOfDay(new Date());
    const query = {
      status: 'Active',
      type: { $ne: 'Sunday' },
      endDate: { $gte: todayStart }
    };

    if (tenantFilter.schoolId && Holiday.schema.path('schoolId')) {
      query.schoolId = tenantFilter.schoolId;
    }
    if (tenantFilter.tenantId && Holiday.schema.path('tenantId')) {
      query.tenantId = tenantFilter.tenantId;
    }
    if (tenantFilter.instituteId && Holiday.schema.path('instituteId')) {
      query.instituteId = tenantFilter.instituteId;
    }

    return await Holiday.findOne(query)
      .select('name type description startDate endDate applicableTo createdBy createdAt')
      .sort({ startDate: 1 })
      .populate('createdBy', 'name')
      .lean();
  }
}

module.exports = new HolidayService();
