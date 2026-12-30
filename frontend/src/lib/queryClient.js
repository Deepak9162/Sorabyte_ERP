import { QueryClient } from "@tanstack/react-query";
import axios from "axios";
import { STALE_TIMES, queryKeys } from "./queryKeys";

/**
 * Shared production QueryClient instance.
 * - Avoids retrying canceled/aborted requests or 4xx client errors.
 * - Keeps cached data warm in memory for instant 0ms route switches.
 * - Only refetches on window focus when data is actually stale.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: STALE_TIMES.LIST,
      gcTime: 20 * 60 * 1000, // Keep unused cache entries for 20 minutes
      refetchOnWindowFocus: true, // Refetches ONLY if staleTime has elapsed
      refetchOnReconnect: true,
      refetchOnMount: true, // Never refetches if data is still fresh (within staleTime)
      retry: (failureCount, error) => {
        if (
          axios.isCancel(error) ||
          error?.name === "CanceledError" ||
          error?.name === "AbortError"
        ) {
          return false;
        }
        const status = error?.response?.status;
        if (status && status >= 400 && status < 500) {
          return false;
        }
        return failureCount < 1;
      },
    },
    mutations: {
      retry: 0,
    },
  },
});

/**
 * Invalidation helpers — call these after mutations anywhere in the ERP
 * so related dashboards and lists refresh automatically with zero stale data.
 */
export const invalidateFeeQueries = () =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.stats() }),
    queryClient.invalidateQueries({
      queryKey: queryKeys.dashboard.todayCollection(),
    }),
    queryClient.invalidateQueries({
      queryKey: queryKeys.dashboard.pendingStudents(),
    }),
    queryClient.invalidateQueries({
      queryKey: queryKeys.dashboard.financialSummary(),
    }),
    queryClient.invalidateQueries({ queryKey: queryKeys.fees.all }),
  ]);

export const invalidateStudentQueries = () =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.students.all }),
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.stats() }),
    queryClient.invalidateQueries({
      queryKey: queryKeys.dashboard.attendanceAnalytics(),
    }),
    queryClient.invalidateQueries({
      queryKey: queryKeys.dashboard.pendingStudents(),
    }),
  ]);

export const invalidateTeacherQueries = () =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.teachers.all }),
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.stats() }),
    queryClient.invalidateQueries({
      queryKey: queryKeys.dashboard.attendanceAnalytics(),
    }),
  ]);

export const invalidateClassQueries = () =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.classes.all }),
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.stats() }),
    queryClient.invalidateQueries({
      queryKey: queryKeys.dashboard.attendanceAnalytics(),
    }),
  ]);

export const invalidateAttendanceQueries = () =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.attendance.all }),
    queryClient.invalidateQueries({
      queryKey: queryKeys.dashboard.attendanceAnalytics(),
    }),
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.stats() }),
  ]);

export const invalidateHolidayQueries = () =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.holidays.all }),
    queryClient.invalidateQueries({
      queryKey: queryKeys.dashboard.announcement(),
    }),
  ]);

export const invalidateSubjectQueries = (classId = null) => {
  const tasks = [
    queryClient.invalidateQueries({ queryKey: queryKeys.subjects.all }),
  ];
  if (classId) {
    tasks.push(
      queryClient.invalidateQueries({
        queryKey: queryKeys.subjects.mappings(classId),
      }),
    );
  }
  return Promise.all(tasks);
};

export const invalidateHomeworkQueries = () =>
  queryClient.invalidateQueries({ queryKey: queryKeys.homework.all });

export const invalidateTimetableQueries = (classId = null) => {
  if (classId) {
    return queryClient.invalidateQueries({
      queryKey: ["timetable", "class", classId],
    });
  }
  return queryClient.invalidateQueries({ queryKey: queryKeys.timetable.all });
};

export const invalidateAdmissionQueries = () =>
  queryClient.invalidateQueries({ queryKey: queryKeys.admissions.all });

export const invalidateExamQueries = () =>
  queryClient.invalidateQueries({ queryKey: queryKeys.exams.all });

export const clearAllQueryCache = () => {
  queryClient.cancelQueries();
  queryClient.clear();
};

/**
 * Global cross-page & cross-tab invalidation bridge.
 * Ensures fee payments performed on /fees or in another browser tab
 * automatically invalidate dashboard & fee caches even while Dashboard is unmounted.
 */
if (typeof window !== "undefined" && !window.__lfesQueryEventsAttached) {
  window.__lfesQueryEventsAttached = true;

  window.addEventListener("fee-payment-completed", () => {
    invalidateFeeQueries();
  });

  window.addEventListener("storage", (event) => {
    if (event.key === "last_fee_payment_timestamp") {
      invalidateFeeQueries();
    }
  });
}
