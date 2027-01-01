// Preloads lazy-loaded Teacher Portal route chunks in the background so
// navigation feels instantaneous even on slower mobile connections.

const ROUTE_PREFETCHERS = {
  "/dashboard": () => import("../pages/Dashboard"),
  "/attendance": () => import("../pages/Attendance"),
  "/teacher/my-attendance": () => import("../pages/teacher/MyAttendance"),
  "/teacher/homework": () => import("../pages/teacher/TeacherHomework"),
  "/teacher/notes": () => import("../pages/teacher/TeacherNotes"),
  "/teacher/timetable": () => import("../pages/TeacherTimetableView"),
  "/teacher/students": () => import("../pages/teacher/TeacherStudentDirectory"),
  "/academic/exams/dashboard": () => import("../pages/exams/ExamDashboard"),
  "/admissions/requests": () => import("../pages/admission/AdmissionRequestList"),
  "/admissions/requests/new": () => import("../pages/admission/AdmissionRequestForm"),
  "/teacher/notices": () => import("../pages/teacher/TeacherNotices"),
  "/teacher/profile": () => import("../pages/teacher/TeacherProfile"),
};

const prefetchedPaths = new Set();
let idleBatchStarted = false;

export const prefetchTeacherRoute = (path) => {
  if (!path || prefetchedPaths.has(path)) return;
  const loader = ROUTE_PREFETCHERS[path];
  if (!loader) return;
  prefetchedPaths.add(path);
  loader().catch(() => {
    // Allow retry later if a transient network glitch happened
    prefetchedPaths.delete(path);
  });
};

export const prefetchAllTeacherRoutes = () => {
  if (idleBatchStarted || typeof window === "undefined") return;
  idleBatchStarted = true;

  const paths = Object.keys(ROUTE_PREFETCHERS);
  const runBatch = () => {
    paths.forEach((p, idx) => {
      window.setTimeout(() => prefetchTeacherRoute(p), idx * 120);
    });
  };

  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(runBatch, { timeout: 1500 });
  } else {
    window.setTimeout(runBatch, 800);
  }
};
