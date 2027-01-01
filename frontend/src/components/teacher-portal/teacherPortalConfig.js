export const SCHOOL_TIMEZONE = "Asia/Kolkata";

export const TEACHER_MENU_MODULES = [
  {
    id: "dashboard",
    label: "Teacher Dashboard",
    description: "Attendance punch & quick access",
    path: "/dashboard",
    matchPrefixes: ["/dashboard"],
    exact: true,
  },
  {
    id: "student-attendance",
    label: "Student Attendance",
    description: "Mark & review class register",
    path: "/attendance",
    matchPrefixes: ["/attendance", "/reports/attendance"],
  },
  {
    id: "my-attendance",
    label: "My Attendance",
    description: "Personal punch & leave requests",
    path: "/teacher/my-attendance",
    matchPrefixes: ["/teacher/my-attendance"],
  },
  {
    id: "homework",
    label: "Homework",
    description: "Create, share & track homework",
    path: "/teacher/homework",
    matchPrefixes: ["/teacher/homework"],
  },
  {
    id: "notes",
    label: "Notes",
    description: "Chapter-wise notes, Q&A & PDFs",
    path: "/teacher/notes",
    matchPrefixes: ["/teacher/notes"],
  },
  {
    id: "my-classes",
    label: "My Classes",
    description: "Assigned classes & timetable",
    path: "/teacher/timetable",
    matchPrefixes: ["/teacher/timetable", "/classes"],
  },
  {
    id: "students",
    label: "Student Information",
    description: "Search class roster & profiles",
    path: "/teacher/students",
    matchPrefixes: ["/teacher/students", "/students"],
  },
  {
    id: "examination",
    label: "Examination",
    description: "Tests, marks entry & results",
    path: "/academic/exams/dashboard",
    matchPrefixes: ["/academic/exams", "/academic/marks-entry"],
  },
  {
    id: "admissions",
    label: "Admission Requests",
    description: "Submit & track inquiries",
    path: "/admissions/requests",
    matchPrefixes: ["/admissions"],
  },
  {
    id: "notices",
    label: "Notices",
    description: "School announcements & circulars",
    path: "/teacher/notices",
    matchPrefixes: ["/teacher/notices", "/announcements", "/notices"],
  },
  {
    id: "profile",
    label: "My Profile",
    description: "Details, photo & ID card",
    path: "/teacher/profile",
    matchPrefixes: ["/teacher/profile"],
  },
];

export const formatSchoolDate = (date = new Date()) => {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: SCHOOL_TIMEZONE,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  return formatter.format(date);
};

export const getSchoolDayNumber = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: SCHOOL_TIMEZONE,
    day: "numeric",
  }).formatToParts(date);
  return parts.find((part) => part.type === "day")?.value || "";
};

export const getSchoolGreeting = (date = new Date()) => {
  const hourStr = new Intl.DateTimeFormat("en-GB", {
    timeZone: SCHOOL_TIMEZONE,
    hour: "2-digit",
    hour12: false,
  }).format(date);
  const hour = Number(hourStr);
  if (hour < 12) return "Good morning,";
  if (hour < 17) return "Good afternoon,";
  return "Good evening,";
};

export const isModuleActive = (moduleItem, pathname) => {
  if (moduleItem.exact) return pathname === moduleItem.path || pathname === "/";
  return (moduleItem.matchPrefixes || []).some((prefix) => pathname.startsWith(prefix));
};
