/**
 * Centralized Holiday Status & Calendar Utility Engine
 * Single source of truth for Asia/Kolkata (IST) holiday status calculations,
 * category color mapping, summary analytics, announcements, and CSV export.
 *
 * Pure ES module (no React imports) so it can be reused across pages and tested directly in Node.
 */

export const IST_TIMEZONE = 'Asia/Kolkata';

export const HOLIDAY_TYPES = [
  'School Holiday',
  'Winter Vacation',
  'Summer Vacation',
  'National Holiday',
  'Festival Holiday',
  'Exam Break',
  'Government Order',
  'Emergency Closure',
];

export const APPLICABLE_OPTIONS = [
  { value: 'Both', label: 'Both (Students & Staff)' },
  { value: 'Students', label: 'Students Only' },
  { value: 'Teachers', label: 'Staff / Teachers Only' },
];

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export const SHORT_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WEEKDAY_INITIAL = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/**
 * Exact 6 holiday category metadata aligned to LFES Holiday Calendar Handoff.
 */
export const HOLIDAY_CATEGORIES = {
  casual: {
    key: 'casual',
    label: 'Casual / General Holiday',
    colorClass: 'casual',
    dotColor: '#4b84d4',
  },
  national: {
    key: 'national',
    label: 'National Holiday',
    colorClass: 'national',
    dotColor: '#d64f67',
  },
  emergency: {
    key: 'emergency',
    label: 'Emergency / Special Holiday',
    colorClass: 'emergency',
    dotColor: '#e0822d',
  },
  festival: {
    key: 'festival',
    label: 'Festival / Religious Holiday',
    colorClass: 'festival',
    dotColor: '#865cd6',
  },
  vacation: {
    key: 'vacation',
    label: 'School Vacation / Summer or Winter Break',
    colorClass: 'vacation',
    dotColor: '#2ea072',
  },
  sunday: {
    key: 'sunday',
    label: 'Sunday / Weekly Off',
    colorClass: 'sunday',
    dotColor: '#94a0b8',
  },
};

export const CATEGORY_PRIORITY = ['national', 'emergency', 'festival', 'vacation', 'casual'];

export const LEGEND_ITEMS = [
  HOLIDAY_CATEGORIES.casual,
  HOLIDAY_CATEGORIES.national,
  HOLIDAY_CATEGORIES.emergency,
  HOLIDAY_CATEGORIES.festival,
  HOLIDAY_CATEGORIES.vacation,
  HOLIDAY_CATEGORIES.sunday,
];

const DATE_KEY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Converts a Date, ISO timestamp, or YYYY-MM-DD string into an IST YYYY-MM-DD key.
 * Pure YYYY-MM-DD strings are validated and preserved directly to avoid UTC offset drift.
 */
export const toISTDateKey = (value) => {
  if (!value) return '';

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (DATE_KEY_REGEX.test(trimmed)) {
      return trimmed;
    }
  }

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: IST_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
};

/**
 * Returns today's calendar key (YYYY-MM-DD) in Asia/Kolkata timezone.
 */
export const getTodayISTKey = () => toISTDateKey(new Date());

/**
 * Returns today's { year, month (0-indexed), day } in Asia/Kolkata timezone.
 */
export const getTodayISTParts = () => {
  const key = getTodayISTKey();
  const [y, m, d] = key.split('-').map(Number);
  return { year: y, month: m - 1, day: d, key };
};

/**
 * Parses a YYYY-MM-DD key into a UTC noon Date to guarantee DST-free arithmetic.
 */
export const parseDateKeyToUTCNoon = (dateKey) => {
  const key = toISTDateKey(dateKey);
  const match = DATE_KEY_REGEX.exec(key);
  if (!match) return null;
  const [, y, m, d] = match;
  return new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), 12, 0, 0));
};

/**
 * Exact integer calendar-day difference: toKey - fromKey.
 */
export const diffDateKeys = (fromKey, toKey) => {
  const fromDate = parseDateKeyToUTCNoon(fromKey);
  const toDate = parseDateKeyToUTCNoon(toKey);
  if (!fromDate || !toDate) return 0;
  return Math.round((toDate.getTime() - fromDate.getTime()) / 86400000);
};

/**
 * Adds a signed integer number of calendar days to a YYYY-MM-DD key.
 */
export const addDaysToDateKey = (dateKey, days) => {
  const base = parseDateKeyToUTCNoon(dateKey);
  if (!base) return '';
  base.setUTCDate(base.getUTCDate() + days);
  const y = base.getUTCFullYear();
  const m = String(base.getUTCMonth() + 1).padStart(2, '0');
  const d = String(base.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

/**
 * Builds a YYYY-MM-DD key from calendar year, 0-indexed month, and 1-indexed day.
 */
export const buildDateKey = (year, monthZeroIndexed, day) =>
  `${year}-${String(monthZeroIndexed + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

/**
 * Leap-year aware days count in a month (0-indexed month).
 */
export const getDaysInMonth = (year, monthZeroIndexed) =>
  new Date(year, monthZeroIndexed + 1, 0).getDate();

/**
 * Weekday index (0 = Sun ... 6 = Sat) of the first day of a month.
 */
export const getFirstDayOfMonth = (year, monthZeroIndexed) =>
  new Date(year, monthZeroIndexed, 1).getDay();

/**
 * Formats a date or YYYY-MM-DD key in Asia/Kolkata timezone (e.g. "Dec 28, 2026").
 */
export const formatHolidayDate = (value, options = {}) => {
  const key = toISTDateKey(value);
  const utcNoon = parseDateKeyToUTCNoon(key);
  if (!utcNoon) return '';

  return utcNoon.toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    ...options,
  });
};

/**
 * Formats a holiday range cleanly (single day vs multi-day).
 */
export const formatHolidayRange = (startDate, endDate) => {
  const startKey = toISTDateKey(startDate);
  const endKey = toISTDateKey(endDate || startDate);
  if (!startKey) return '';
  if (!endKey || startKey === endKey) {
    return formatHolidayDate(startKey);
  }
  return `${formatHolidayDate(startKey)} – ${formatHolidayDate(endKey)}`;
};

/**
 * Inclusive calendar-day duration between start and end dates.
 */
export const getHolidayDurationDays = (startDate, endDate) => {
  const startKey = toISTDateKey(startDate);
  const endKey = toISTDateKey(endDate || startDate);
  if (!startKey || !endKey) return 0;
  const diff = diffDateKeys(startKey, endKey);
  return diff >= 0 ? diff + 1 : 0;
};

/**
 * Returns formatted duration label: "1 Day" or "5 Days".
 */
export const formatDurationLabel = (days) =>
  days === 1 ? '1 Day' : `${days} Days`;

/**
 * Returns human-readable audience label for a holiday's applicableTo field.
 */
export const getApplicableLabel = (applicableTo) => {
  if (applicableTo === 'Both') return 'Students and Staff';
  if (applicableTo === 'Teachers') return 'Staff / Teachers';
  if (applicableTo === 'Students') return 'Students';
  return applicableTo || 'Students and Staff';
};

/**
 * Maps a DB holiday type string to one of the 6 exact handoff visual categories.
 */
export const getHolidayCategory = (type) => {
  switch (type) {
    case 'National Holiday':
      return HOLIDAY_CATEGORIES.national;
    case 'Festival Holiday':
      return HOLIDAY_CATEGORIES.festival;
    case 'Emergency Closure':
    case 'Government Order':
      return HOLIDAY_CATEGORIES.emergency;
    case 'Summer Vacation':
    case 'Winter Vacation':
      return HOLIDAY_CATEGORIES.vacation;
    case 'Sunday':
      return HOLIDAY_CATEGORIES.sunday;
    case 'School Holiday':
    case 'Exam Break':
    default:
      return HOLIDAY_CATEGORIES.casual;
  }
};

/**
 * Dynamically calculates holiday status in Asia/Kolkata timezone.
 * End date is INCLUSIVE.
 *
 * Example: start = 2026-12-28, end = 2027-01-01
 * - 2026-12-27 -> UPCOMING
 * - 2026-12-28 -> ONGOING
 * - 2026-12-30 -> ONGOING
 * - 2027-01-01 -> ONGOING
 * - 2027-01-02 -> ENDED
 */
export const getHolidayStatus = (holiday, referenceDateKey = getTodayISTKey()) => {
  const startKey = toISTDateKey(holiday?.startDate);
  const endKey = toISTDateKey(holiday?.endDate || holiday?.startDate);
  const refKey = toISTDateKey(referenceDateKey) || getTodayISTKey();
  const daysDuration = getHolidayDurationDays(startKey, endKey);
  const name = holiday?.name || holiday?.holidayName || 'Holiday';
  const targetStr = getApplicableLabel(holiday?.applicableTo);
  const startStr = formatHolidayDate(startKey);
  const endStr = formatHolidayDate(endKey);
  const isSingleDay = startKey === endKey;

  if (!startKey || !endKey) {
    return {
      code: 'ENDED',
      label: 'Scheduled',
      badgeTone: 'neutral',
      message: `${name}`,
      shortNote: '',
      daysDuration: 0,
      remainingDays: 0,
      startsInDays: 0,
      endedDaysAgo: 0,
      startKey: '',
      endKey: '',
    };
  }

  if (holiday?.status === 'Inactive') {
    return {
      code: 'INACTIVE',
      label: 'Inactive',
      badgeTone: 'neutral',
      message: `${name} is currently marked inactive.`,
      shortNote: 'Inactive',
      daysDuration,
      remainingDays: 0,
      startsInDays: 0,
      endedDaysAgo: 0,
      startKey,
      endKey,
    };
  }

  if (refKey < startKey) {
    const startsInDays = diffDateKeys(refKey, startKey);
    const shortNote =
      startsInDays === 1 ? 'Starts tomorrow' : `Starts in ${startsInDays} days`;
    const message = isSingleDay
      ? `${name} will begin on ${startStr}. School will remain closed for ${targetStr}.`
      : `${name} will begin on ${startStr} (${startStr} – ${endStr}) for ${targetStr}.`;

    return {
      code: 'UPCOMING',
      label: 'Upcoming',
      badgeTone: 'upcoming',
      message,
      shortNote,
      daysDuration,
      remainingDays: daysDuration,
      startsInDays,
      endedDaysAgo: 0,
      startKey,
      endKey,
    };
  }

  if (refKey >= startKey && refKey <= endKey) {
    const remainingDays = diffDateKeys(refKey, endKey) + 1;
    const shortNote =
      remainingDays === 1 ? 'Last day today' : `${remainingDays} days remaining`;
    const message = isSingleDay
      ? `School is currently closed for ${targetStr} on ${startStr} due to ${name}.`
      : `School is currently closed for ${targetStr} from ${startStr} to ${endStr} due to ${name}.`;

    return {
      code: 'ONGOING',
      label: 'Ongoing',
      badgeTone: 'ongoing',
      message,
      shortNote,
      daysDuration,
      remainingDays,
      startsInDays: 0,
      endedDaysAgo: 0,
      startKey,
      endKey,
    };
  }

  const endedDaysAgo = diffDateKeys(endKey, refKey);
  const shortNote = endedDaysAgo === 1 ? 'Ended yesterday' : `Ended ${endedDaysAgo} days ago`;
  const message = isSingleDay
    ? `${name} on ${startStr} has ended.`
    : `${name} (${startStr} – ${endStr}) has ended.`;

  return {
    code: 'ENDED',
    label: 'Ended',
    badgeTone: 'ended',
    message,
    shortNote,
    daysDuration,
    remainingDays: 0,
    startsInDays: 0,
    endedDaysAgo,
    startKey,
    endKey,
  };
};

/**
 * Checks whether a holiday covers the specified YYYY-MM-DD key (inclusive).
 */
export const holidayOverlapsDateKey = (holiday, dayKey, includeInactive = false) => {
  if (!holiday || !dayKey) return false;
  if (!includeInactive && holiday.status === 'Inactive') return false;
  const startKey = toISTDateKey(holiday.startDate);
  const endKey = toISTDateKey(holiday.endDate || holiday.startDate);
  if (!startKey || !endKey) return false;
  return dayKey >= startKey && dayKey <= endKey;
};

/**
 * Checks whether a holiday overlaps a given calendar year.
 */
export const holidayOverlapsYear = (holiday, year) => {
  if (!holiday) return false;
  const startKey = toISTDateKey(holiday.startDate);
  const endKey = toISTDateKey(holiday.endDate || holiday.startDate);
  if (!startKey || !endKey) return false;
  return startKey <= `${year}-12-31` && endKey >= `${year}-01-01`;
};

/**
 * Computes real dynamic summary KPIs and categorized lists for the Holiday Calendar.
 * `totalDistinctDays` counts UNIQUE calendar days inside `year` covered by active holidays
 * (handles multi-day, overlapping, and cross-year holidays without double counting).
 */
export const computeHolidaySummary = (
  holidays = [],
  year,
  referenceDateKey = getTodayISTKey()
) => {
  const safeList = Array.isArray(holidays) ? holidays : [];
  const activeInYear = safeList.filter(
    (h) => h && h.status !== 'Inactive' && (year ? holidayOverlapsYear(h, year) : true)
  );

  const distinctDays = new Set();
  const yearStart = year ? `${year}-01-01` : null;
  const yearEnd = year ? `${year}-12-31` : null;

  const ongoingList = [];
  const upcomingList = [];
  const recentEndedList = [];

  for (const holiday of activeInYear) {
    const statusInfo = getHolidayStatus(holiday, referenceDateKey);
    const enriched = { ...holiday, _status: statusInfo };

    if (statusInfo.code === 'ONGOING') {
      ongoingList.push(enriched);
    } else if (statusInfo.code === 'UPCOMING') {
      upcomingList.push(enriched);
    } else if (statusInfo.code === 'ENDED') {
      recentEndedList.push(enriched);
    }

    if (statusInfo.startKey && statusInfo.endKey) {
      const clampedStart =
        yearStart && statusInfo.startKey < yearStart ? yearStart : statusInfo.startKey;
      const clampedEnd =
        yearEnd && statusInfo.endKey > yearEnd ? yearEnd : statusInfo.endKey;

      if (clampedStart <= clampedEnd) {
        let cursor = clampedStart;
        let guard = 0;
        while (cursor <= clampedEnd && guard < 370) {
          distinctDays.add(cursor);
          cursor = addDaysToDateKey(cursor, 1);
          guard += 1;
        }
      }
    }
  }

  // Ongoing: soonest ending first
  ongoingList.sort((a, b) => a._status.endKey.localeCompare(b._status.endKey));
  // Upcoming: nearest starting first
  upcomingList.sort((a, b) => a._status.startKey.localeCompare(b._status.startKey));
  // Recent ended: most recently ended first
  recentEndedList.sort((a, b) => b._status.endKey.localeCompare(a._status.endKey));

  return {
    ongoing: ongoingList.length,
    upcoming: upcomingList.length,
    total: activeInYear.length,
    totalDistinctDays: distinctDays.size,
    ongoingList,
    upcomingList,
    recentEndedList,
  };
};

/**
 * Builds consistent announcement banner state for the Admin Dashboard.
 */
export const buildHolidayAnnouncementState = (
  announcement = {},
  referenceDateKey = getTodayISTKey()
) => {
  const startKey = toISTDateKey(announcement?.startDate);
  const endKey = toISTDateKey(announcement?.endDate || announcement?.startDate);
  const isHolidayPayload = Boolean(startKey && endKey);

  if (!isHolidayPayload) {
    return {
      isHoliday: false,
      isOngoing: false,
      statusCode: 'GENERAL',
      pillLabel: 'School Announcement',
      title: announcement?.title || 'No Upcoming Holidays',
      content:
        announcement?.content || 'There are currently no upcoming holidays scheduled.',
      dateLabel: announcement?.createdAt
        ? formatHolidayDate(announcement.createdAt)
        : 'Active',
    };
  }

  const holidayName =
    announcement.holidayName ||
    String(announcement.title || '')
      .replace(/^(Upcoming Holiday|Holiday Ongoing)\s*:\s*/i, '')
      .replace(/\s*\(Ended\)$/i, '')
      .trim() ||
    'Holiday';

  const statusInfo = getHolidayStatus(
    {
      name: holidayName,
      startDate: announcement.startDate,
      endDate: announcement.endDate || announcement.startDate,
      applicableTo: announcement.applicableTo || 'Both',
      status: 'Active',
    },
    referenceDateKey
  );

  if (statusInfo.code === 'ONGOING') {
    return {
      isHoliday: true,
      isOngoing: true,
      statusCode: 'ONGOING',
      pillLabel: 'Holiday (Ongoing)',
      title: `Holiday Ongoing: ${holidayName}`,
      content: statusInfo.message,
      dateLabel: formatHolidayDate(referenceDateKey),
    };
  }

  if (statusInfo.code === 'UPCOMING') {
    return {
      isHoliday: true,
      isOngoing: false,
      statusCode: 'UPCOMING',
      pillLabel: 'Upcoming Holiday',
      title: `Upcoming Holiday: ${holidayName}`,
      content: announcement.description || announcement.content || statusInfo.message,
      dateLabel: statusInfo.shortNote || formatHolidayDate(startKey),
    };
  }

  return {
    isHoliday: true,
    isOngoing: false,
    statusCode: 'ENDED',
    pillLabel: 'Holiday Ended',
    title: `${holidayName} (Ended)`,
    content: statusInfo.message,
    dateLabel: formatHolidayRange(startKey, endKey),
  };
};

/**
 * Generates dynamic list of selectable years around current year + any years in data.
 */
export const getSelectableYears = (holidays = [], baseYear = getTodayISTParts().year) => {
  const years = new Set([baseYear - 1, baseYear, baseYear + 1, baseYear + 2]);
  if (Array.isArray(holidays)) {
    for (const h of holidays) {
      const sk = toISTDateKey(h?.startDate);
      const ek = toISTDateKey(h?.endDate);
      if (sk) years.add(Number(sk.slice(0, 4)));
      if (ek) years.add(Number(ek.slice(0, 4)));
    }
  }
  return Array.from(years)
    .filter((y) => Number.isFinite(y) && y >= 2000 && y <= 2100)
    .sort((a, b) => a - b);
};

const escapeCsvField = (value) => {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

/**
 * Serializes holiday records to an Excel-friendly CSV string.
 */
export const exportHolidaysToCsv = (holidays = [], referenceDateKey = getTodayISTKey()) => {
  const headers = [
    'Holiday Name',
    'Type',
    'Start Date',
    'End Date',
    'Duration (Days)',
    'Applicable To',
    'Status',
    'Record State',
    'Description',
  ];

  const rows = (Array.isArray(holidays) ? holidays : []).map((h) => {
    const status = getHolidayStatus(h, referenceDateKey);
    return [
      h.name || '',
      h.type || '',
      status.startKey,
      status.endKey,
      status.daysDuration,
      h.applicableTo || 'Both',
      status.label,
      h.status || 'Active',
      h.description || '',
    ]
      .map(escapeCsvField)
      .join(',');
  });

  return [headers.join(','), ...rows].join('\r\n');
};

/**
 * Triggers a browser CSV download of the provided holiday records.
 */
export const downloadHolidaysCsv = (holidays = [], year = getTodayISTParts().year) => {
  const csv = exportHolidaysToCsv(holidays);
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `holiday-calendar-${year}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

// ==========================================================================
// Legacy Attendance Holiday Helpers (preserved for Attendance.jsx,
// AttendanceCalendar.jsx, and StudentAttendanceAnalysis.jsx)
// Now backed by the same Asia/Kolkata YYYY-MM-DD key comparison engine.
// ==========================================================================

/**
 * Checks if a given day/month/year represents a Sunday.
 * @param {number} day - Day of month (1-31)
 * @param {number} month - Month (1-12)
 * @param {number} year - Full Year (e.g. 2026)
 * @returns {boolean}
 */
export const isSunday = (day, month, year) => {
  const date = new Date(year, month - 1, day);
  return date.getDay() === 0;
};

/**
 * Checks if a specific calendar day is a Sunday or official school holiday.
 * @param {number} day - Day of month (1-31)
 * @param {number} month - Month (1-12)
 * @param {number} year - Year (e.g. 2026)
 * @param {string} type - Applicable group: "Students", "Teachers", or "Both"
 * @param {Array} holidays - Array of holiday objects from API
 * @returns {boolean}
 */
export const isDayHoliday = (day, month, year, type = 'Students', holidays = []) => {
  if (isSunday(day, month, year)) return true;
  if (!Array.isArray(holidays) || holidays.length === 0) return false;

  const dayKey = buildDateKey(year, month - 1, day);

  return holidays.some((h) => {
    if (!h || h.status === 'Inactive') return false;
    if (h.applicableTo !== 'Both' && h.applicableTo !== type && type !== 'Both') return false;
    return holidayOverlapsDateKey(h, dayKey);
  });
};

/**
 * Determines the effective display status for an attendance record.
 * On any Sunday or official school holiday, status is ALWAYS 'holiday'.
 */
export const getEffectiveAttendanceStatus = (status, isHoliday) => {
  if (isHoliday) {
    return 'holiday';
  }
  return status ? String(status).toLowerCase() : null;
};

/**
 * Centralized School-Day Status Resolver for Dashboard Live Attendance Analytics.
 * Combines live backend `analytics.schoolDay` with optional `upcomingAnnouncement`
 * using strict Asia/Kolkata (IST) inclusive date semantics.
 *
 * Returns a single source of truth for the banner and all 3 cards:
 * - Student Attendance
 * - Teacher Attendance
 * - Class Submissions
 */
export const resolveSchoolDayStatus = ({
  analytics = null,
  upcomingAnnouncement = null,
  referenceDateKey = getTodayISTKey(),
} = {}) => {
  const refKey = toISTDateKey(referenceDateKey) || getTodayISTKey();
  const schoolDay = analytics?.schoolDay || null;

  const normalizeHolidayObj = (info) => {
    if (!info || info.isWorkingDay !== false) return null;
    const isSunday = Boolean(info.isSunday || info.type === 'Sunday' || info.statusCode === 'SUNDAY');
    const isEmergency = Boolean(
      info.isEmergency ||
      info.type === 'Emergency Closure' ||
      info.type === 'Government Order' ||
      info.statusCode === 'SPECIAL_CLOSURE'
    );
    const startKey = toISTDateKey(info.startDate || refKey);
    const endKey = toISTDateKey(info.endDate || info.startDate || refKey);
    const dateRange = isSunday && startKey === endKey
      ? formatHolidayDate(refKey)
      : formatHolidayRange(startKey, endKey);

    return {
      isWorkingDay: false,
      isSunday,
      isEmergency,
      statusCode: isEmergency ? 'SPECIAL_CLOSURE' : isSunday ? 'SUNDAY' : 'ONGOING_HOLIDAY',
      badgeLabel: isEmergency ? 'SPECIAL CLOSURE' : isSunday ? 'WEEKLY OFF' : 'HOLIDAY',
      name: info.name || (isSunday ? 'Sunday' : 'School Holiday'),
      type: info.type || (isSunday ? 'Sunday' : 'School Holiday'),
      reason: info.reason || info.description || info.name || '',
      startKey,
      endKey,
      dateRange,
      applicableTo: info.applicableTo || 'Both',
    };
  };

  let studentHoliday = schoolDay ? normalizeHolidayObj(schoolDay.studentHoliday) : null;
  let teacherHoliday = schoolDay ? normalizeHolidayObj(schoolDay.teacherHoliday) : null;

  // Fallback check against upcomingAnnouncement if backend analytics response is from an older server
  // (ensures zero false 100% / pending cards even before backend restart).
  if (!schoolDay && upcomingAnnouncement?.startDate) {
    const annStart = toISTDateKey(upcomingAnnouncement.startDate);
    const annEnd = toISTDateKey(upcomingAnnouncement.endDate || upcomingAnnouncement.startDate);
    if (annStart && annEnd && refKey >= annStart && refKey <= annEnd) {
      const applicable = upcomingAnnouncement.applicableTo || 'Both';
      const fallbackHoliday = normalizeHolidayObj({
        isWorkingDay: false,
        name: upcomingAnnouncement.holidayName || upcomingAnnouncement.title || 'School Holiday',
        type: upcomingAnnouncement.holidayType || 'School Holiday',
        reason: upcomingAnnouncement.description || upcomingAnnouncement.content || '',
        startDate: upcomingAnnouncement.startDate,
        endDate: upcomingAnnouncement.endDate || upcomingAnnouncement.startDate,
        applicableTo: applicable,
      });
      if (applicable === 'Both' || applicable === 'Students') {
        studentHoliday = fallbackHoliday;
      }
      if (applicable === 'Both' || applicable === 'Teachers') {
        teacherHoliday = fallbackHoliday;
      }
    }
  }

  // Detect Sunday via IST key ONLY when backend didn't provide an explicit working-day override
  if (!schoolDay && !studentHoliday && !teacherHoliday) {
    const utcNoon = parseDateKeyToUTCNoon(refKey);
    if (utcNoon && utcNoon.getUTCDay() === 0) {
      const sundayObj = normalizeHolidayObj({
        isWorkingDay: false,
        isSunday: true,
        type: 'Sunday',
        name: 'Sunday',
        reason: 'Weekly Off — school remains closed on Sundays.',
        startDate: refKey,
        endDate: refKey,
        applicableTo: 'Both',
      });
      studentHoliday = sundayObj;
      teacherHoliday = sundayObj;
    }
  }

  const studentAttendanceRequired = !studentHoliday;
  const teacherAttendanceRequired = !teacherHoliday;
  const classSubmissionsRequired = !studentHoliday;

  const activeHoliday =
    studentHoliday && teacherHoliday
      ? (studentHoliday.isEmergency ? studentHoliday : teacherHoliday.isEmergency ? teacherHoliday : studentHoliday)
      : (studentHoliday || teacherHoliday || null);

  // Check if there is an upcoming holiday (while today is still a working day)
  let upcomingHoliday = null;
  if (!activeHoliday && upcomingAnnouncement?.startDate) {
    const uStart = toISTDateKey(upcomingAnnouncement.startDate);
    const uEnd = toISTDateKey(upcomingAnnouncement.endDate || upcomingAnnouncement.startDate);
    if (uStart && refKey < uStart) {
      const startsInDays = diffDateKeys(refKey, uStart);
      upcomingHoliday = {
        name:
          upcomingAnnouncement.holidayName ||
          String(upcomingAnnouncement.title || '').replace(/^Upcoming Holiday:\s*/i, '').trim() ||
          'Holiday',
        startKey: uStart,
        endKey: uEnd || uStart,
        dateRange: formatHolidayRange(uStart, uEnd || uStart),
        startsInDays,
        shortNote: startsInDays === 1 ? 'Starts tomorrow' : `Starts in ${startsInDays} days`,
        applicableTo: upcomingAnnouncement.applicableTo || 'Both',
      };
    }
  }

  const status = activeHoliday
    ? activeHoliday.statusCode
    : upcomingHoliday
      ? 'UPCOMING_HOLIDAY'
      : 'WORKING_DAY';

  const bannerTone = activeHoliday
    ? (activeHoliday.isEmergency ? 'emergency' : activeHoliday.isSunday ? 'sunday' : 'holiday')
    : upcomingHoliday
      ? 'upcoming'
      : 'none';

  return {
    dateKey: refKey,
    status,
    bannerTone,
    isWorkingDay: studentAttendanceRequired && teacherAttendanceRequired,
    studentAttendanceRequired,
    teacherAttendanceRequired,
    classSubmissionsRequired,
    studentHoliday,
    teacherHoliday,
    activeHoliday,
    upcomingHoliday,
  };
};
