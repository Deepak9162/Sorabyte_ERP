/**
 * Centralized TanStack Query stale-time tiers & normalized query keys
 * for Sorabyte Public School ERP.
 *
 * Guidelines:
 * - MASTER (10-30 min): Rarely changing setup data (classes, subjects, holidays).
 * - LIST (5 min): Admin directories & dashboard summaries.
 * - ANALYTICS (2 min): Attendance snapshots & reporting summaries.
 * - LIVE (0-30 sec): Financial ledgers, active fee collection, marks entry.
 */

export const STALE_TIMES = {
  MASTER: 15 * 60 * 1000, // 15 minutes
  LIST: 5 * 60 * 1000, // 5 minutes
  DASHBOARD: 5 * 60 * 1000, // 5 minutes (invalidated on mutations/events)
  ANALYTICS: 2 * 60 * 1000, // 2 minutes
  LIVE: 30 * 1000, // 30 seconds
};

export const queryKeys = {
  dashboard: {
    all: ["dashboard"],
    stats: () => ["dashboard", "stats"],
    todayCollection: () => ["dashboard", "today-collection"],
    attendanceAnalytics: () => ["dashboard", "attendance-analytics"],
    announcement: () => ["dashboard", "announcement"],
    pendingStudents: () => ["dashboard", "pending-students"],
    financialSummary: () => ["dashboard", "financial-summary"],
  },
  students: {
    all: ["students"],
    list: (filters = {}) => ["students", "list", filters],
    detail: (studentId) => ["students", "detail", studentId],
  },
  teachers: {
    all: ["teachers"],
    list: (filters = {}) => ["teachers", "list", filters],
    detail: (teacherId) => ["teachers", "detail", teacherId],
  },
  classes: {
    all: ["classes"],
    list: () => ["classes", "list"],
    assigned: () => ["classes", "assigned"],
  },
  subjects: {
    all: ["subjects"],
    list: () => ["subjects", "list"],
    mappings: (classId) => ["subjects", "mappings", classId],
  },
  holidays: {
    all: ["holidays"],
    list: () => ["holidays", "list"],
    byYear: (year) => ["holidays", "list", year],
    upcoming: () => ["dashboard", "announcement"],
  },
  fees: {
    all: ["fees"],
    summary: (filters = {}) => ["fees", "summary", filters],
    reports: (filters = {}) => ["fees", "reports", filters],
    dueLedger: (academicYear) => ["fees", "due-ledger", academicYear],
  },
  attendance: {
    all: ["attendance"],
    daily: (filters = {}) => ["attendance", "daily", filters],
    reports: (filters = {}) => ["attendance", "reports", filters],
    classReport: (classId) => ["attendance", "reports", "class", classId],
    staffSummary: () => ["attendance", "reports", "staff-summary"],
  },
  admissions: {
    all: ["admissions"],
    list: (filters = {}) => ["admissions", "list", filters],
    stats: () => ["admissions", "stats"],
  },
  homework: {
    all: ["homework"],
    summary: () => ["homework", "summary"],
    list: (filters = {}) => ["homework", "list", filters],
    consolidated: (filters = {}) => ["homework", "consolidated", filters],
  },
  timetable: {
    all: ["timetable"],
    workingDays: () => ["timetable", "working-days"],
    byClass: (classId, semester = "Annual Term") => [
      "timetable",
      "class",
      classId,
      semester,
    ],
  },
  exams: {
    all: ["exams"],
    list: (filters = {}) => ["exams", "list", filters],
  },
  settings: {
    all: ["settings"],
    feeDueDate: () => ["settings", "fee-due-date"],
    instituteProfile: () => ["settings", "institute-profile"],
  },
};
