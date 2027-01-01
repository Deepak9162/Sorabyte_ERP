const holidayService = require('../services/holidayService');
const adminService = require('../services/adminService');
const Announcement = require('../models/Announcement');
const { successResponse, errorResponse } = require('../utils/apiResponse');
const { getStartOfDay, getEndOfDay } = require('../utils/dateUtils');

const createHoliday = async (req, res, next) => {
  try {
    const data = req.body;
    if (!data.name || !data.type || !data.startDate || !data.endDate) {
      return errorResponse(res, 'Missing required fields: name, type, startDate, endDate', 400);
    }
    const startCheck = getStartOfDay(data.startDate);
    const endCheck = getEndOfDay(data.endDate);
    if (!startCheck || !endCheck) {
      return errorResponse(res, 'Invalid start or end date', 400);
    }
    if (endCheck < startCheck) {
      return errorResponse(res, 'End date cannot be before start date', 400);
    }
    const holiday = await holidayService.createHoliday(data, req.user._id);
    adminService.clearAnalyticsCache();

    // Auto-create announcement for the holiday
    try {
      const formatDate = (d) => {
        const date = new Date(d);
        return date.toLocaleDateString('en-US', {
          timeZone: 'Asia/Kolkata',
          month: 'short',
          day: 'numeric',
          year: 'numeric'
        });
      };
      const dateStr = data.startDate === data.endDate 
        ? formatDate(data.startDate)
        : `${formatDate(data.startDate)} to ${formatDate(data.endDate)}`;
      
      const targetStr = data.applicableTo === 'Both' ? 'Students and Staff' : data.applicableTo;
      const audience =
        data.applicableTo === 'Students'
          ? 'students'
          : data.applicableTo === 'Teachers'
            ? 'teachers'
            : 'all';

      await Announcement.create({
        title: `Upcoming Holiday: ${data.name}`,
        content: `School will remain closed for ${targetStr} on ${dateStr} due to ${data.name}.`,
        audience,
        createdBy: req.user._id
      });
    } catch (err) {
      console.error('Failed to create holiday announcement:', err);
    }

    return successResponse(res, holiday, 'Holiday created successfully', 201);
  } catch (error) {
    if (error.message.includes('overlaps')) {
      return errorResponse(res, error.message, 409); // Conflict
    }
    next(error);
  }
};

const updateHoliday = async (req, res, next) => {
  try {
    const { id } = req.params;
    const data = req.body;
    if (data.startDate && data.endDate) {
      const startCheck = getStartOfDay(data.startDate);
      const endCheck = getEndOfDay(data.endDate);
      if (startCheck && endCheck && endCheck < startCheck) {
        return errorResponse(res, 'End date cannot be before start date', 400);
      }
    }
    const holiday = await holidayService.updateHoliday(id, data, req.user._id);
    adminService.clearAnalyticsCache();
    return successResponse(res, holiday, 'Holiday updated successfully');
  } catch (error) {
    if (error.message.includes('overlaps')) {
      return errorResponse(res, error.message, 409); // Conflict
    }
    if (error.message === 'Holiday not found') {
        return errorResponse(res, error.message, 404);
    }
    next(error);
  }
};

const getHolidays = async (req, res, next) => {
  try {
    // Basic filters can be passed via query
    const filters = {};
    if (req.query.year) {
      const year = parseInt(req.query.year, 10);
      if (!Number.isNaN(year)) {
        // Overlap query so cross-year holidays (e.g. Dec 28, 2026 - Jan 1, 2027)
        // appear in BOTH years instead of disappearing from both.
        const yearStart = getStartOfDay(`${year}-01-01`) || new Date(year, 0, 1);
        const yearEnd = getEndOfDay(`${year}-12-31`) || new Date(year, 11, 31, 23, 59, 59, 999);
        filters.startDate = { $lte: yearEnd };
        filters.endDate = { $gte: yearStart };
      }
    }
    if (req.query.type) filters.type = req.query.type;
    if (req.query.applicableTo) {
      if (req.query.applicableTo === 'Both') {
        filters.applicableTo = 'Both';
      } else {
        filters.applicableTo = { $in: ['Both', req.query.applicableTo] };
      }
    }

    const holidays = await holidayService.getHolidays(filters);
    return successResponse(res, holidays, 'Holidays fetched successfully');
  } catch (error) {
    next(error);
  }
};

const deleteHoliday = async (req, res, next) => {
  try {
    const { id } = req.params;
    await holidayService.deleteHoliday(id);
    adminService.clearAnalyticsCache();
    return successResponse(res, null, 'Holiday deleted successfully');
  } catch (error) {
    if (error.message === 'Holiday not found') {
        return errorResponse(res, error.message, 404);
    }
    next(error);
  }
};

const checkHolidayStatus = async (req, res, next) => {
    try {
        const { date, applicableTo } = req.query;
        if (!date) {
            return errorResponse(res, 'Missing date parameter', 400);
        }
        const targetDate = new Date(date);
        if (isNaN(targetDate)) {
            return errorResponse(res, 'Invalid date format', 400);
        }
        
        const details = await holidayService.getHolidayDetails(targetDate, applicableTo || 'Both');
        return successResponse(res, details, 'Holiday status fetched successfully');
    } catch (error) {
        next(error);
    }
};

const getUpcomingHoliday = async (req, res, next) => {
  try {
    // Tenant / Institute isolation scoping
    const tenantFilter = {};
    if (req.user?.schoolId) tenantFilter.schoolId = req.user.schoolId;
    else if (req.user?.tenantId) tenantFilter.tenantId = req.user.tenantId;
    else if (req.user?.instituteId) tenantFilter.instituteId = req.user.instituteId;

    const holiday = await holidayService.getUpcomingHoliday(tenantFilter);
    if (!holiday) {
      return successResponse(res, null, 'No upcoming holiday found');
    }

    const formatDate = (d) => {
      const date = new Date(d);
      return date.toLocaleDateString('en-US', {
        timeZone: 'Asia/Kolkata',
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      });
    };

    const toISTDateKey = (d) =>
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(new Date(d));

    const todayKey = toISTDateKey(new Date());
    const startKey = toISTDateKey(holiday.startDate);
    const endKey = toISTDateKey(holiday.endDate);
    const isOngoing = todayKey >= startKey && todayKey <= endKey;

    const startDateStr = formatDate(holiday.startDate);
    const endDateStr = formatDate(holiday.endDate);
    const isSingleDay = startDateStr === endDateStr;
    const targetStr = holiday.applicableTo === 'Both' ? 'Students and Staff' : holiday.applicableTo;

    const defaultMessage = isOngoing
      ? (isSingleDay
          ? `School is currently closed for ${targetStr} on ${startDateStr} due to ${holiday.name}.`
          : `School is currently closed for ${targetStr} from ${startDateStr} to ${endDateStr} due to ${holiday.name}.`)
      : (isSingleDay
          ? `School will remain closed for ${targetStr} on ${startDateStr} due to ${holiday.name}.`
          : `School will remain closed for ${targetStr} from ${startDateStr} to ${endDateStr} due to ${holiday.name}.`);

    // Always use dynamic status message for ongoing holidays; keep custom description when upcoming
    const contentMessage = isOngoing
      ? defaultMessage
      : (holiday.description || defaultMessage);

    // Optimized minimal payload response
    const data = {
      title: isOngoing ? `Holiday Ongoing: ${holiday.name}` : `Upcoming Holiday: ${holiday.name}`,
      content: contentMessage,
      description: holiday.description || defaultMessage,
      holidayName: holiday.name,
      holidayType: holiday.type,
      status: isOngoing ? 'ongoing' : 'upcoming',
      isOngoing,
      startDate: holiday.startDate,
      endDate: holiday.endDate,
      applicableTo: holiday.applicableTo,
      createdBy: holiday.createdBy ? { name: holiday.createdBy.name } : { name: 'Admin' },
      createdAt: holiday.createdAt
    };

    return successResponse(res, data, 'Upcoming holiday fetched successfully');
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createHoliday,
  updateHoliday,
  getHolidays,
  deleteHoliday,
  checkHolidayStatus,
  getUpcomingHoliday
};
