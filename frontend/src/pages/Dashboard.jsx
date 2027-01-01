import React, { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Users,
  Briefcase,
  UserPlus,
  BookOpen,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  GraduationCap,
  Calendar,
  CalendarCheck,
  BarChart3,
  IndianRupee,
  ArrowUpRight,
  ArrowRight,
  Wallet,
  X,
} from "lucide-react";
import {
  AppButton,
  AppBadge,
  AppStatusPill,
  AppTable,
  AppModal,
  AppLoading,
} from "../components/ui";
import { cn } from "../utils/cn";
import { formatToINR } from "../utils/format";
import api from "../services/api";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import TeacherDashboard from "../components/teacher-portal/TeacherDashboard";
import CollectionPanel from "../components/collection/CollectionPanel";
import DueLedgerModal from "../components/dashboard/DueLedgerModal";
import ExtendedAbsenceModal from "../components/dashboard/ExtendedAbsenceModal";
import {
  formatPaiseINR,
  formatPaymentCountToday,
  getSchoolDateKey,
  resolveTotalPaise,
} from "../components/collection/collectionUtils";
import { STALE_TIMES, queryKeys } from "../lib/queryKeys";
import {
  buildHolidayAnnouncementState,
  formatHolidayDate,
  getTodayISTKey,
  resolveSchoolDayStatus,
  toISTDateKey,
} from "../utils/holidayUtils";
import "../components/dashboard/adminDashboardTheme.css";

const EMPTY_ANNOUNCEMENT = {
  title: "No Upcoming Holidays",
  content: "There are currently no upcoming holidays scheduled.",
  createdBy: { name: "System" },
};

const EMPTY_COLLECTION = {
  totalPaise: 0,
  todayCollection: 0,
  transactionCount: 0,
  payments: [],
  selectedDate: getSchoolDateKey(),
  todayDate: getSchoolDateKey(),
  timezone: "Asia/Kolkata",
};

const buildAdminStatsArray = (data = {}) => {
  const totalStudents = data.totalStudents ?? 0;
  const totalTeachers = data.totalTeachers ?? 0;
  const totalClasses = data.totalClasses ?? 0;
  const todayColl = data.todayCollection ?? 0;
  const txCount = data.todayTransactionCount ?? 0;

  return [
    {
      label: "Total Students",
      value: totalStudents.toString(),
      icon: Users,
      color: "indigo",
      change: "Live",
      route: "/students",
      hint: "View Student Directory",
    },
    {
      label: "Total Teachers",
      value: totalTeachers.toString(),
      icon: Briefcase,
      color: "emerald",
      change: "Live",
      route: "/teachers",
      hint: "View Staff List",
    },
    {
      label: "Total Classes",
      value: totalClasses.toString(),
      icon: GraduationCap,
      color: "amber",
      change: "Live",
      route: "/classes",
      hint: "View Class Groups",
    },
    {
      label: "Today's Collection",
      value: formatToINR(todayColl),
      icon: IndianRupee,
      color: "rose",
      change: "Live",
      subtitle: `${txCount} ${txCount === 1 ? "Payment Today" : "Payments Today"}`,
      route: "/fees",
      hint: "View Fee Console",
    },
  ];
};

const AdminDashboard = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { addToast } = useToast();

  const [isAnnouncementModalOpen, setIsAnnouncementModalOpen] = useState(false);
  const [announcementForm, setAnnouncementForm] = useState({
    title: "",
    content: "",
  });
  const [announcementError, setAnnouncementError] = useState("");

  const [isPendingModalOpen, setIsPendingModalOpen] = useState(false);
  const [isAbsentStudentsModalOpen, setIsAbsentStudentsModalOpen] =
    useState(false);
  const [isAbsentTeachersModalOpen, setIsAbsentTeachersModalOpen] =
    useState(false);
  const [isTeacherAttendanceModalOpen, setIsTeacherAttendanceModalOpen] =
    useState(false);
  const [isPendingStudentsModalOpen, setIsPendingStudentsModalOpen] =
    useState(false);
  const [isExtendedAbsenceModalOpen, setIsExtendedAbsenceModalOpen] =
    useState(false);
  const [isTodayCollectionModalOpen, setIsTodayCollectionModalOpen] =
    useState(false);

  const [isManualSyncing, setIsManualSyncing] = useState(false);
  const [todayISTKey, setTodayISTKey] = useState(() => getTodayISTKey());
  const [dismissedBannerKey, setDismissedBannerKey] = useState(() => {
    try {
      return window.sessionStorage.getItem("lfes_dismissed_holiday_banner") || "";
    } catch {
      return "";
    }
  });

  // Automatically flip holiday ongoing banner at IST midnight without page refresh
  useEffect(() => {
    const timer = window.setInterval(() => {
      const nextKey = getTodayISTKey();
      setTodayISTKey((prev) => (prev === nextKey ? prev : nextKey));
    }, 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);
  const [isManualAttendanceSyncing, setIsManualAttendanceSyncing] =
    useState(false);
  const [hoveredMonthIdx, setHoveredMonthIdx] = useState(null);
  const openPaymentsBtnRef = useRef(null);

  // Time & Greeting
  const currentHour = new Date().getHours();
  const greeting =
    currentHour < 12
      ? "Good Morning"
      : currentHour < 17
        ? "Good Afternoon"
        : "Good Evening";

  const formattedDate = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  // ── TanStack Query: Production server-state cache ──
  // Switching routes back to /dashboard within staleTime renders instantly (0ms)
  // with zero API calls, zero spinners, and automatic cross-page invalidation.
  const statsQuery = useQuery({
    queryKey: queryKeys.dashboard.stats(),
    staleTime: STALE_TIMES.DASHBOARD,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    queryFn: async ({ signal }) => {
      const res = await api.get(`/admin/stats?t=${Date.now()}`, { signal });
      return res?.data?.data || {};
    },
  });

  const todayCollectionQuery = useQuery({
    queryKey: queryKeys.dashboard.todayCollection(),
    staleTime: STALE_TIMES.DASHBOARD,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    queryFn: async ({ signal }) => {
      const res = await api.get(`/dashboard/today-collection?t=${Date.now()}`, {
        signal,
      });
      if (!res?.data?.success || !res?.data?.data) {
        throw new Error(res?.data?.message || "Invalid response");
      }
      const d = res.data.data;
      const totalPaise = resolveTotalPaise(d);
      return {
        totalPaise,
        todayCollection: totalPaise / 100,
        transactionCount: Number(d.transactionCount || 0),
        payments: Array.isArray(d.payments) ? d.payments : [],
        selectedDate: d.selectedDate || getSchoolDateKey(),
        todayDate: d.todayDate || getSchoolDateKey(),
        timezone: d.timezone || "Asia/Kolkata",
      };
    },
  });

  const attendanceQuery = useQuery({
    queryKey: queryKeys.dashboard.attendanceAnalytics(),
    staleTime: STALE_TIMES.DASHBOARD,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    queryFn: async ({ signal }) => {
      const res = await api.get("/admin/attendance-analytics", { signal });
      if (!res?.data?.success || !res?.data?.data) {
        throw new Error(
          res?.data?.message || "Failed to load real-time analytics",
        );
      }
      return res.data.data;
    },
  });

  const announcementQuery = useQuery({
    queryKey: queryKeys.dashboard.announcement(),
    staleTime: STALE_TIMES.DASHBOARD,
    queryFn: async ({ signal }) => {
      const res = await api.get("/holidays/upcoming", { signal });
      if (res?.data?.success && res?.data?.data) {
        return res.data.data;
      }
      return EMPTY_ANNOUNCEMENT;
    },
  });

  const pendingStudentsQuery = useQuery({
    queryKey: queryKeys.dashboard.pendingStudents(),
    staleTime: STALE_TIMES.DASHBOARD,
    queryFn: async ({ signal }) => {
      const res = await api.get("/fees/pending-students", { signal });
      return res?.data?.success && Array.isArray(res?.data?.data)
        ? res.data.data
        : [];
    },
  });

  const financialSummaryQuery = useQuery({
    queryKey: queryKeys.dashboard.financialSummary(),
    staleTime: STALE_TIMES.DASHBOARD,
    queryFn: async ({ signal }) => {
      const res = await api.get("/fees/monthly-summary", { signal });
      return res?.data?.success && Array.isArray(res?.data?.data?.monthlyData)
        ? res.data.data.monthlyData
        : [];
    },
  });

  // Automatically invalidate dashboard at school-local (Asia/Kolkata) midnight rollover
  useEffect(() => {
    let lastDateKey = getSchoolDateKey();
    const midnightTimer = setInterval(() => {
      const nextKey = getSchoolDateKey();
      if (nextKey !== lastDateKey) {
        lastDateKey = nextKey;
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all });
      }
    }, 30_000);

    return () => clearInterval(midnightTimer);
  }, [queryClient]);

  const announcementMutation = useMutation({
    mutationFn: async (payload) => {
      const res = await api.post("/announcements", payload);
      if (!res?.data?.success || !res?.data?.data) {
        throw new Error(res?.data?.message || "Failed to post announcement");
      }
      return res.data.data;
    },
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.dashboard.announcement(), data);
      setIsAnnouncementModalOpen(false);
      if (addToast) addToast("Announcement posted successfully!", "success");
    },
    onError: (error) => {
      console.error("Error posting announcement:", error);
      const msg =
        error?.response?.data?.message ||
        error?.message ||
        "Failed to post announcement";
      if (addToast) addToast(msg, "error");
    },
  });

  const handleAnnouncementSubmit = (e) => {
    e.preventDefault();
    if (!announcementForm.content.trim()) {
      setAnnouncementError("Announcement content is required");
      return;
    }
    setAnnouncementError("");
    announcementMutation.mutate({
      title: announcementForm.title.trim() || "School Announcement",
      content: announcementForm.content.trim(),
    });
  };

  const handleFullSync = async () => {
    setIsManualSyncing(true);
    try {
      await queryClient.refetchQueries({
        queryKey: queryKeys.dashboard.all,
        type: "active",
      });
    } finally {
      setIsManualSyncing(false);
    }
  };

  const handleAttendanceSync = async () => {
    setIsManualAttendanceSyncing(true);
    try {
      await Promise.all([
        attendanceQuery.refetch(),
        announcementQuery.refetch(),
      ]);
    } finally {
      setIsManualAttendanceSyncing(false);
    }
  };

  const stats = useMemo(
    () => buildAdminStatsArray(statsQuery.data),
    [statsQuery.data],
  );
  const loading = statsQuery.isPending;
  const extendedAbsenceData = statsQuery.data?.extendedAbsenceAlerts || null;

  const todayCollectionData = todayCollectionQuery.data || EMPTY_COLLECTION;
  const todayCollectionHasLoaded = Boolean(todayCollectionQuery.data);
  const todayCollectionLoading = todayCollectionQuery.isPending;
  const todayCollectionError =
    todayCollectionQuery.isError && !todayCollectionQuery.data
      ? todayCollectionQuery.error?.response?.data?.message ||
        todayCollectionQuery.error?.message ||
        "Failed to load today's collection."
      : "";
  const todayCollectionIsLive =
    todayCollectionHasLoaded && !todayCollectionQuery.isError;

  const attendanceAnalytics = attendanceQuery.data || null;
  const attendanceLoading = attendanceQuery.isPending;
  const attendanceErrorState =
    attendanceQuery.isError && !attendanceQuery.data
      ? attendanceQuery.error?.response?.data?.message ||
        attendanceQuery.error?.message ||
        "Failed to load real-time analytics"
      : null;

  const announcement = announcementQuery.data || EMPTY_ANNOUNCEMENT;
  const holidayBannerState = useMemo(
    () => buildHolidayAnnouncementState(announcement, todayISTKey),
    [announcement, todayISTKey],
  );
  const ongoingBannerKey = useMemo(() => {
    if (!holidayBannerState.isOngoing) return "";
    const startKey = toISTDateKey(announcement.startDate);
    const endKey = toISTDateKey(announcement.endDate || announcement.startDate);
    return `${holidayBannerState.title}|${startKey}|${endKey}`;
  }, [holidayBannerState.isOngoing, holidayBannerState.title, announcement.startDate, announcement.endDate]);

  const ongoingBannerShortText = useMemo(() => {
    if (!holidayBannerState.isOngoing) return "";
    const startKey = toISTDateKey(announcement.startDate);
    const endKey = toISTDateKey(announcement.endDate || announcement.startDate);
    const startLabel = formatHolidayDate(startKey);
    const endLabel = formatHolidayDate(endKey);
    if (!startLabel) return holidayBannerState.content;
    if (!endLabel || startKey === endKey) {
      return `School is closed on ${startLabel}.`;
    }
    return `School is closed from ${startLabel} to ${endLabel}.`;
  }, [holidayBannerState.isOngoing, holidayBannerState.content, announcement.startDate, announcement.endDate]);

  const showOngoingHolidayStrip =
    holidayBannerState.isOngoing &&
    Boolean(ongoingBannerKey) &&
    dismissedBannerKey !== ongoingBannerKey;

  const handleDismissHolidayStrip = () => {
    setDismissedBannerKey(ongoingBannerKey);
    try {
      window.sessionStorage.setItem("lfes_dismissed_holiday_banner", ongoingBannerKey);
    } catch {
      // ignore storage errors
    }
  };
  const announcementLoading = announcementQuery.isPending;
  const isSubmittingAnnouncement = announcementMutation.isPending;

  const pendingStudents = useMemo(
    () => pendingStudentsQuery.data || [],
    [pendingStudentsQuery.data],
  );
  const pendingDuesBreakdown = useMemo(() => {
    const total = pendingStudents.length;
    let unpaidCount = 0;
    let partialCount = 0;
    for (const s of pendingStudents) {
      if (Number(s.totalPaid || 0) > 0) {
        partialCount += 1;
      } else {
        unpaidCount += 1;
      }
    }
    const radius = 36;
    const circumference = 2 * Math.PI * radius;
    const unpaidLen = total > 0 ? (unpaidCount / total) * circumference : 0;
    const partialLen = total > 0 ? (partialCount / total) * circumference : 0;
    return {
      total,
      unpaidCount,
      partialCount,
      radius,
      circumference,
      unpaidLen,
      partialLen,
    };
  }, [pendingStudents]);
  const financialData = financialSummaryQuery.data || [];
  const financialLoading = financialSummaryQuery.isPending;

  const quickActionTiles = [
    { label: "Collect Fee", icon: IndianRupee, route: "/fees", desc: "Record payment" },
    { label: "Add Student", icon: UserPlus, route: "/students/new", desc: "New admission" },
    { label: "Attendance", icon: CalendarCheck, route: "/attendance", desc: "Daily tracker" },
    { label: "Homework", icon: BookOpen, route: "/admin/homework", desc: "Review tasks" },
    { label: "Reports", icon: BarChart3, route: "/reports/fees-register", desc: "Fee statements" },
    { label: "Staff Management", icon: Briefcase, route: "/teachers", desc: "Teacher registry" },
  ];

  const todayCollectionPaise = resolveTotalPaise(todayCollectionData);
  const showCollectionError = Boolean(todayCollectionError) && !todayCollectionLoading;
  const showCollectionAmount = todayCollectionHasLoaded && !showCollectionError;
  const hasExtendedAbsenceAlert = (extendedAbsenceData?.totalAlertCount || 0) > 0;
  const schoolDayState = useMemo(
    () =>
      resolveSchoolDayStatus({
        analytics: attendanceAnalytics,
        upcomingAnnouncement: announcement,
        referenceDateKey: todayISTKey,
      }),
    [attendanceAnalytics, announcement, todayISTKey],
  );
  const studentPct =
    typeof attendanceAnalytics?.studentAttendancePercentage === "number"
      ? Math.round(attendanceAnalytics.studentAttendancePercentage)
      : 0;
  const teacherPct =
    typeof attendanceAnalytics?.teacherAttendancePercentage === "number"
      ? Math.round(attendanceAnalytics.teacherAttendancePercentage)
      : 0;
  const completionPct =
    typeof attendanceAnalytics?.completionPercentage === "number"
      ? Math.round(attendanceAnalytics.completionPercentage)
      : 0;

  return (
    <div className="lfes-content">
      {/* ─────────────────────────────────────────────────────────────────
          ONGOING HOLIDAY STRIP (Shown automatically only while ongoing in IST)
      ───────────────────────────────────────────────────────────────── */}
      {showOngoingHolidayStrip && (
        <div
          className="lfes-holiday-top-banner"
          role="status"
          aria-live="polite"
        >
          <div className="lfes-holiday-top-left">
            <span className="lfes-holiday-top-icon" aria-hidden="true">
              <CalendarCheck size={17} strokeWidth={2.2} />
            </span>
            <span className="lfes-holiday-top-title">
              {holidayBannerState.title}
            </span>
            <span className="lfes-holiday-top-sep" aria-hidden="true" />
            <span className="lfes-holiday-top-msg">
              {ongoingBannerShortText}
            </span>
          </div>

          <div className="lfes-holiday-top-actions">
            <button
              type="button"
              className="lfes-holiday-top-cta"
              onClick={() => navigate("/admin/holidays")}
            >
              View Details →
            </button>
            <button
              type="button"
              className="lfes-holiday-top-close"
              aria-label="Dismiss holiday notice"
              onClick={handleDismissHolidayStrip}
            >
              <X size={16} strokeWidth={2.2} />
            </button>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────────
          SECTION 1 — HERO GREETING CARD
      ───────────────────────────────────────────────────────────────── */}
      <section className="lfes-hero-card">
        <div className="lfes-hero-copy">
          <div className="lfes-hero-meta-row">
            <span className="lfes-hero-pill">{new Date().getFullYear()} ERP Command Center</span>
            <span className="lfes-hero-date">{formattedDate}</span>
          </div>
          <h2 className="lfes-hero-title">
            {greeting}, <span>{user?.name || "Administrator"}</span>
          </h2>
          <p className="lfes-hero-sub">
            Real-time overview of students, teachers, classes, attendance and fee collections.
          </p>
        </div>

        <div className="lfes-hero-actions">
          <button
            type="button"
            className="lfes-btn-glass"
            disabled={isManualSyncing}
            onClick={handleFullSync}
          >
            <RefreshCw
              size={14}
              strokeWidth={2}
              className={cn(isManualSyncing && "animate-spin")}
            />
            <span>Sync</span>
          </button>
          <button
            type="button"
            className="lfes-btn-primary"
            onClick={() => navigate("/fees")}
          >
            <IndianRupee size={14} strokeWidth={2} />
            <span>Collect Fee</span>
          </button>
        </div>
      </section>

      {/* ─────────────────────────────────────────────────────────────────
          SECTION 2 — 4-COLUMN KPI STAT GRID
      ───────────────────────────────────────────────────────────────── */}
      <section className="lfes-kpi-grid" aria-label="Key Metrics">
        {stats.map((stat, idx) =>
          stat.label === "Today's Collection" ? (
            <div key="todays-collection-widget" className="lfes-kpi-card">
              <div className="lfes-kpi-top">
                <div className="lfes-kpi-icon-tile lfes-kpi-icon-tile--green">
                  <IndianRupee size={19} strokeWidth={1.9} />
                </div>
                <span
                  className={cn(
                    "lfes-badge-live",
                    showCollectionError && "lfes-badge-live--error",
                  )}
                >
                  {!showCollectionError && (
                    <span className="lfes-dot-green lfes-dot-green--xs" />
                  )}
                  {showCollectionError
                    ? "Offline"
                    : todayCollectionIsLive
                      ? "Live"
                      : "Synced"}
                </span>
              </div>

              <div>
                <div className="lfes-kpi-label">Today's Collection</div>
                {showCollectionAmount ? (
                  <div className="lfes-kpi-value">
                    {formatPaiseINR(todayCollectionPaise)}
                  </div>
                ) : showCollectionError ? (
                  <div className="lfes-kpi-value">—</div>
                ) : (
                  <span
                    className="lfes-kpi-skeleton"
                    aria-label="Loading today's collection"
                  />
                )}
              </div>

              <div className="lfes-kpi-footer">
                {showCollectionError ? (
                  <>
                    <span className="lfes-inline-link--danger">Unable to load</span>
                    <button
                      type="button"
                      className="lfes-inline-link"
                      onClick={() => todayCollectionQuery.refetch()}
                    >
                      Retry
                    </button>
                  </>
                ) : (
                  <>
                    <span>
                      {showCollectionAmount
                        ? formatPaymentCountToday(todayCollectionData.transactionCount)
                        : "Loading payments…"}
                    </span>
                    <button
                      ref={openPaymentsBtnRef}
                      type="button"
                      className="lfes-inline-link"
                      onClick={() => setIsTodayCollectionModalOpen(true)}
                    >
                      View Payments{" "}
                      <ArrowUpRight size={12} style={{ display: "inline", verticalAlign: "-2px" }} />
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div
              key={idx}
              role="button"
              tabIndex={0}
              onClick={() => navigate(stat.route)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  navigate(stat.route);
                }
              }}
              className="lfes-kpi-card lfes-kpi-card--clickable"
            >
              <div className="lfes-kpi-top">
                <div className="lfes-kpi-icon-tile">
                  <stat.icon size={19} strokeWidth={1.9} />
                </div>
                <span className="lfes-badge-live">
                  <span className="lfes-dot-green lfes-dot-green--xs" />
                  {stat.change}
                </span>
              </div>

              <div>
                <div className="lfes-kpi-label">{stat.label}</div>
                {loading ? (
                  <span
                    className="lfes-kpi-skeleton"
                    aria-label={`Loading ${stat.label}`}
                  />
                ) : (
                  <div className="lfes-kpi-value">{stat.value}</div>
                )}
              </div>

              <div className="lfes-kpi-footer">
                <button
                  type="button"
                  className="lfes-inline-link"
                  onClick={(e) => {
                    e.stopPropagation();
                    navigate(stat.route);
                  }}
                >
                  {stat.hint}
                </button>
              </div>
            </div>
          ),
        )}
      </section>

      {/* ─────────────────────────────────────────────────────────────────
          SECTION 3 — EXTENDED ABSENCE WARNING BANNER
      ───────────────────────────────────────────────────────────────── */}
      <section
        aria-label="Extended Absence Warning"
        onClick={() => setIsExtendedAbsenceModalOpen(true)}
        className={cn(
          "lfes-absence-banner",
          hasExtendedAbsenceAlert && "lfes-absence-banner--alert",
        )}
      >
        <div className="lfes-absence-left">
          <div
            className={cn(
              "lfes-absence-icon",
              hasExtendedAbsenceAlert && "lfes-absence-icon--alert",
            )}
            aria-hidden="true"
          >
            {hasExtendedAbsenceAlert ? (
              <AlertTriangle size={19} strokeWidth={2.1} />
            ) : (
              <CheckCircle2 size={19} strokeWidth={2.1} />
            )}
          </div>
          <div className="min-w-0">
            <div className="lfes-absence-title-row">
              <span className="lfes-absence-title">Extended Absence Warning</span>
              <span className="lfes-pill-tag">&gt;7 WORKING DAYS</span>
              <span
                className={
                  hasExtendedAbsenceAlert ? "lfes-pill-alert" : "lfes-pill-clear"
                }
              >
                {hasExtendedAbsenceAlert
                  ? `${extendedAbsenceData.totalAlertCount} STUDENT ALERT`
                  : "ALL CLEAR"}
              </span>
            </div>
            <p className="lfes-absence-sub">
              {hasExtendedAbsenceAlert
                ? `${extendedAbsenceData.totalAlertCount} student(s) absent for 8+ working days. (Critical: ${extendedAbsenceData.criticalCount}, Warning: ${extendedAbsenceData.warningCount})`
                : "No students currently exceed 7 consecutive working days of absence."}
            </p>
          </div>
        </div>

        <div className="lfes-absence-divider">
          <button
            type="button"
            className={cn(
              "lfes-btn-green",
              hasExtendedAbsenceAlert && "lfes-btn-green--alert",
            )}
            onClick={(e) => {
              e.stopPropagation();
              setIsExtendedAbsenceModalOpen(true);
            }}
          >
            View Absence Report →
          </button>
        </div>
      </section>

      {/* ─────────────────────────────────────────────────────────────────
          SECTION 4 — TODAY'S LIVE ATTENDANCE ANALYTICS
      ───────────────────────────────────────────────────────────────── */}
      <section aria-label="Today's Live Attendance Analytics">
        <div className="lfes-section-head">
          <h2>Today's Live Attendance Analytics</h2>
          <button
            type="button"
            className="lfes-btn-soft"
            disabled={isManualAttendanceSyncing}
            onClick={handleAttendanceSync}
          >
            <RefreshCw
              size={13}
              strokeWidth={2}
              className={cn(isManualAttendanceSyncing && "animate-spin")}
            />
            <span>Sync Live Data</span>
          </button>
        </div>

        {attendanceLoading && !attendanceAnalytics ? (
          <div className="lfes-att-grid">
            <div className="lfes-att-skeleton" />
            <div className="lfes-att-skeleton" />
            <div className="lfes-att-skeleton" />
          </div>
        ) : attendanceErrorState ? (
          <div className="lfes-error-card">
            <div>
              <h3>Attendance Analytics Unavailable</h3>
              <p>{attendanceErrorState}</p>
            </div>
            <button
              type="button"
              className="lfes-btn-soft"
              onClick={handleAttendanceSync}
            >
              Retry
            </button>
          </div>
        ) : (
          <>
            {!schoolDayState.activeHoliday && schoolDayState.upcomingHoliday && (
              <div className="lfes-att-upcoming-note" role="status">
                <Calendar size={14} strokeWidth={2} />
                <span>
                  Upcoming Holiday: <strong>{schoolDayState.upcomingHoliday.name}</strong>{" "}
                  ({schoolDayState.upcomingHoliday.dateRange} ·{" "}
                  {schoolDayState.upcomingHoliday.shortNote}) — Normal attendance applies today.
                </span>
              </div>
            )}

            <div className="lfes-att-grid">
              {/* Student Attendance Card */}
              {!schoolDayState.studentAttendanceRequired ? (
                <div
                  onClick={() => navigate("/reports/attendance")}
                  className={cn(
                    "lfes-att-card lfes-att-card--paused",
                    schoolDayState.studentHoliday?.isEmergency && "is-emergency",
                    schoolDayState.studentHoliday?.isSunday && "is-sunday",
                  )}
                >
                  <div className="lfes-att-header">
                    <span className="lfes-att-label">Student Attendance</span>
                    <span
                      className={cn(
                        "lfes-status-pill",
                        schoolDayState.studentHoliday?.isEmergency
                          ? "lfes-status-pill--danger"
                          : schoolDayState.studentHoliday?.isSunday
                            ? "lfes-status-pill--neutral"
                            : "lfes-status-pill--green",
                      )}
                    >
                      {schoolDayState.studentHoliday?.badgeLabel || "HOLIDAY"}
                    </span>
                  </div>
                  <div className="lfes-att-main lfes-att-main--paused">
                    <h3>No Attendance Required</h3>
                    <span className="lfes-att-na">N/A</span>
                  </div>
                  <div className="lfes-att-meta">
                    <span>Total Students: {attendanceAnalytics?.totalStudents || 0}</span>
                    <span>•</span>
                    <span>{schoolDayState.studentHoliday?.dateRange}</span>
                  </div>
                  <p className="lfes-att-paused-note">
                    {schoolDayState.studentHoliday?.isSunday
                      ? "Attendance marking is not required today due to the weekly off (Sunday)."
                      : schoolDayState.studentHoliday?.isEmergency
                        ? `Attendance marking is paused today due to ${schoolDayState.studentHoliday?.name || "special closure"}.`
                        : "Attendance marking is not required today because of the official school holiday."}
                  </p>
                  <div className="lfes-att-footer">
                    <span className="lfes-att-paused-tag">
                      {schoolDayState.studentHoliday?.name || "Holiday"}
                    </span>
                    <button
                      type="button"
                      className="lfes-inline-link"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate("/reports/attendance");
                      }}
                    >
                      <span className="lfes-att-link-full">View Attendance History →</span>
                      <span className="lfes-att-link-short">View History →</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  onClick={() => navigate("/reports/attendance")}
                  className="lfes-att-card"
                >
                  <div className="lfes-att-header">
                    <span className="lfes-att-label">Student Attendance</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsAbsentStudentsModalOpen(true);
                      }}
                      className={cn(
                        "lfes-status-pill",
                        (attendanceAnalytics?.studentAbsent || 0) === 0
                          ? "lfes-status-pill--green"
                          : "lfes-status-pill--danger",
                      )}
                    >
                      Absent: {attendanceAnalytics?.studentAbsent || 0}
                    </button>
                  </div>
                  <div className="lfes-att-main">
                    <h3>{attendanceAnalytics?.studentPresent || 0} Present</h3>
                    <span className="lfes-att-pct">{studentPct}%</span>
                  </div>
                  <div className="lfes-progress-track">
                    <div
                      className="lfes-progress-fill"
                      style={{ width: `${Math.min(100, Math.max(0, studentPct))}%` }}
                    />
                  </div>
                  <div className="lfes-att-meta">
                    <span>Total: {attendanceAnalytics?.totalStudents || 0}</span>
                  </div>
                  <div className="lfes-att-footer">
                    <span
                      className={cn(
                        "lfes-status-pill",
                        (attendanceAnalytics?.studentPresent || 0) === 0 &&
                          (attendanceAnalytics?.studentAbsent || 0) === 0
                          ? "lfes-status-pill--neutral"
                          : studentPct >= 95
                            ? "lfes-status-pill--green"
                            : "lfes-status-pill--amber",
                      )}
                    >
                      {(attendanceAnalytics?.studentPresent || 0) === 0 &&
                      (attendanceAnalytics?.studentAbsent || 0) === 0
                        ? "Not Marked"
                        : studentPct >= 95
                          ? "Excellent"
                          : "Needs Follow-up"}
                    </span>
                    <button
                      type="button"
                      className="lfes-inline-link"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsAbsentStudentsModalOpen(true);
                      }}
                    >
                      View Report →
                    </button>
                  </div>
                </div>
              )}

              {/* Teacher Attendance Card */}
              {!schoolDayState.teacherAttendanceRequired ? (
                <div
                  onClick={() => navigate("/admin/staff/attendance-history")}
                  className={cn(
                    "lfes-att-card lfes-att-card--paused",
                    schoolDayState.teacherHoliday?.isEmergency && "is-emergency",
                    schoolDayState.teacherHoliday?.isSunday && "is-sunday",
                  )}
                >
                  <div className="lfes-att-header">
                    <span className="lfes-att-label">Teacher Attendance</span>
                    <span
                      className={cn(
                        "lfes-status-pill",
                        schoolDayState.teacherHoliday?.isEmergency
                          ? "lfes-status-pill--danger"
                          : schoolDayState.teacherHoliday?.isSunday
                            ? "lfes-status-pill--neutral"
                            : "lfes-status-pill--green",
                      )}
                    >
                      {schoolDayState.teacherHoliday?.badgeLabel || "HOLIDAY"}
                    </span>
                  </div>
                  <div className="lfes-att-main lfes-att-main--paused">
                    <h3>No Attendance Required</h3>
                    <span className="lfes-att-na">N/A</span>
                  </div>
                  <div className="lfes-att-meta">
                    <span>Total Teachers: {attendanceAnalytics?.totalTeachers || 0}</span>
                    <span>•</span>
                    <span>{schoolDayState.teacherHoliday?.dateRange}</span>
                  </div>
                  <p className="lfes-att-paused-note">
                    {schoolDayState.teacherHoliday?.isSunday
                      ? "Teacher attendance marking is not required today due to the weekly off (Sunday)."
                      : schoolDayState.teacherHoliday?.isEmergency
                        ? `Teacher attendance marking is paused today due to ${schoolDayState.teacherHoliday?.name || "special closure"}.`
                        : "Teacher attendance marking is not required during the official school holiday."}
                  </p>
                  <div className="lfes-att-footer">
                    <span className="lfes-att-paused-tag">
                      {schoolDayState.teacherHoliday?.name || "Holiday"}
                    </span>
                    <button
                      type="button"
                      className="lfes-inline-link"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate("/admin/staff/attendance-history");
                      }}
                    >
                      <span className="lfes-att-link-full">View Teacher Attendance History →</span>
                      <span className="lfes-att-link-short">View History →</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  onClick={() => navigate("/admin/staff/attendance-history")}
                  className="lfes-att-card"
                >
                  <div className="lfes-att-header">
                    <span className="lfes-att-label">Teacher Attendance</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsAbsentTeachersModalOpen(true);
                      }}
                      className={cn(
                        "lfes-status-pill",
                        (attendanceAnalytics?.teacherAbsent || 0) === 0
                          ? "lfes-status-pill--green"
                          : "lfes-status-pill--danger",
                      )}
                    >
                      Absent: {attendanceAnalytics?.teacherAbsent || 0}
                    </button>
                  </div>
                  <div className="lfes-att-main">
                    <h3>{attendanceAnalytics?.teacherPresent || 0} Present</h3>
                    <span className="lfes-att-pct">{teacherPct}%</span>
                  </div>
                  <div className="lfes-progress-track">
                    <div
                      className="lfes-progress-fill lfes-progress-fill--green"
                      style={{ width: `${Math.min(100, Math.max(0, teacherPct))}%` }}
                    />
                  </div>
                  <div className="lfes-att-meta">
                    <span>
                      Marked:{" "}
                      {attendanceAnalytics?.teacherMarkedCount ??
                        attendanceAnalytics?.teacherPresent ??
                        0}
                    </span>
                    <span>•</span>
                    <span>
                      Not Marked: {attendanceAnalytics?.teacherNotMarkedCount ?? 0}
                    </span>
                    <span>•</span>
                    <span>Total: {attendanceAnalytics?.totalTeachers || 0}</span>
                  </div>
                  <div className="lfes-att-footer">
                    <span
                      className={cn(
                        "lfes-status-pill",
                        (attendanceAnalytics?.teacherMarkedCount ??
                          attendanceAnalytics?.teacherPresent ??
                          0) === 0 &&
                          (attendanceAnalytics?.teacherAbsent || 0) === 0
                          ? "lfes-status-pill--neutral"
                          : "lfes-status-pill--green",
                      )}
                    >
                      {(attendanceAnalytics?.teacherMarkedCount ??
                        attendanceAnalytics?.teacherPresent ??
                        0) === 0 &&
                      (attendanceAnalytics?.teacherAbsent || 0) === 0
                        ? "Not Marked"
                        : "Staff On Duty"}
                    </span>
                    <button
                      type="button"
                      className="lfes-inline-link"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsTeacherAttendanceModalOpen(true);
                      }}
                    >
                      <span className="lfes-att-link-full">View Teacher Status →</span>
                      <span className="lfes-att-link-short">View Status →</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Class Submissions Card */}
              {!schoolDayState.classSubmissionsRequired ? (
                <div
                  onClick={() => navigate("/admin/holidays")}
                  className={cn(
                    "lfes-att-card lfes-att-card--paused",
                    schoolDayState.studentHoliday?.isEmergency && "is-emergency",
                    schoolDayState.studentHoliday?.isSunday && "is-sunday",
                  )}
                >
                  <div className="lfes-att-header">
                    <span className="lfes-att-label">Class Submissions</span>
                    <span
                      className={cn(
                        "lfes-status-pill",
                        schoolDayState.studentHoliday?.isEmergency
                          ? "lfes-status-pill--danger"
                          : schoolDayState.studentHoliday?.isSunday
                            ? "lfes-status-pill--neutral"
                            : "lfes-status-pill--green",
                      )}
                    >
                      {schoolDayState.studentHoliday?.badgeLabel || "HOLIDAY"}
                    </span>
                  </div>
                  <div className="lfes-att-main lfes-att-main--paused">
                    <h3>No Submission Required</h3>
                    <span className="lfes-att-na">N/A</span>
                  </div>
                  <div className="lfes-att-meta">
                    <span>Class submissions are not required today.</span>
                  </div>
                  <p className="lfes-att-paused-note">
                    {schoolDayState.studentHoliday?.isSunday
                      ? "No daily class submission is expected on the weekly off (Sunday)."
                      : schoolDayState.studentHoliday?.isEmergency
                        ? `No daily class submission is expected during ${schoolDayState.studentHoliday?.name || "special closure"}.`
                        : "No daily class submission is expected during the official school holiday."}
                  </p>
                  <div className="lfes-att-footer">
                    <span className="lfes-att-paused-tag">
                      Not Required
                    </span>
                    <button
                      type="button"
                      className="lfes-inline-link"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate("/admin/holidays");
                      }}
                    >
                      Holiday Calendar →
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  onClick={() => setIsPendingModalOpen(true)}
                  className="lfes-att-card"
                >
                  <div className="lfes-att-header">
                    <span className="lfes-att-label">Class Submissions</span>
                    <span
                      className={cn(
                        "lfes-status-pill",
                        (attendanceAnalytics?.attendancePending || 0) === 0
                          ? "lfes-status-pill--green"
                          : "lfes-status-pill--amber",
                      )}
                    >
                      Pending: {attendanceAnalytics?.attendancePending || 0} classes
                    </span>
                  </div>
                  <div className="lfes-att-main">
                    <h3>
                      {attendanceAnalytics?.attendanceCompleted || 0} /{" "}
                      {attendanceAnalytics?.totalClasses || 0}
                    </h3>
                    <span className="lfes-att-pct">{completionPct}%</span>
                  </div>
                  <div className="lfes-progress-track">
                    <div
                      className="lfes-progress-fill"
                      style={{
                        width: `${Math.min(100, Math.max(0, completionPct))}%`,
                      }}
                    />
                  </div>
                  <div className="lfes-att-meta">
                    <span>Daily class submissions</span>
                  </div>
                  <div className="lfes-att-footer">
                    <span
                      className={cn(
                        "lfes-status-pill",
                        (attendanceAnalytics?.attendancePending || 0) === 0
                          ? "lfes-status-pill--green"
                          : "lfes-status-pill--amber",
                      )}
                    >
                      {(attendanceAnalytics?.attendancePending || 0) === 0
                        ? "100% Submitted"
                        : "Pending Actions"}
                    </span>
                    <button
                      type="button"
                      className="lfes-inline-link"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsPendingModalOpen(true);
                      }}
                    >
                      View Pending →
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </section>

      {/* ─────────────────────────────────────────────────────────────────
          SECTION 5 — LOWER 2-COLUMN SPLIT GRID
      ───────────────────────────────────────────────────────────────── */}
      <section className="lfes-lower-grid">
        {/* Left Column: Quick Action Matrix & Monthly Fee Collection Chart */}
        <div className="lfes-lower-col">
          <div className="lfes-panel-card">
            <h2 className="lfes-panel-title">Quick Action Matrix</h2>
            <div className="lfes-quick-grid">
              {quickActionTiles.map((tile, i) => {
                const Icon = tile.icon;
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => navigate(tile.route)}
                    className="lfes-quick-tile"
                  >
                    <div className="lfes-quick-icon">
                      <Icon size={17} strokeWidth={1.9} />
                    </div>
                    <h4>{tile.label}</h4>
                    <span>{tile.desc || "Open console →"}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lfes-panel-card">
            <div className="lfes-analytics-head">
              <h3>Monthly Fee Collection Analytics</h3>
              <button
                type="button"
                className="lfes-btn-soft"
                onClick={() => navigate("/reports/fees")}
              >
                Full Report
              </button>
            </div>

            <div className="lfes-chart-wrap">
              {financialLoading && financialData.length === 0 ? (
                <div className="lfes-chart-empty">Loading monthly revenue…</div>
              ) : financialData.length === 0 ? (
                <div className="lfes-chart-empty">
                  No fee collection records available yet.
                </div>
              ) : (
                <div
                  className="lfes-bar-chart"
                  style={{
                    gridTemplateColumns: `repeat(${financialData.length}, 1fr)`,
                  }}
                >
                  {financialData.map((item, idx) => {
                    // API responses historically used `collected`; support both
                    // names so the chart never calculates a NaN bar height.
                    const collectedAmount = Math.max(
                      0,
                      Number(item?.totalCollected ?? item?.collected ?? 0) || 0,
                    );
                    const maxAmt = Math.max(
                      1,
                      ...financialData.map((entry) =>
                        Math.max(
                          0,
                          Number(entry?.totalCollected ?? entry?.collected ?? 0) || 0,
                        ),
                      ),
                    );
                    const heightPct =
                      collectedAmount > 0
                        ? Math.max(4, Math.min(100, (collectedAmount / maxAmt) * 100))
                        : 0;
                    const monthShort = item.month
                      ? item.month.substring(0, 3)
                      : `M${idx + 1}`;
                    const isHovered = hoveredMonthIdx === idx;

                    return (
                      <div
                        key={idx}
                        onMouseEnter={() => setHoveredMonthIdx(idx)}
                        onMouseLeave={() => setHoveredMonthIdx(null)}
                        onClick={() => setHoveredMonthIdx(isHovered ? null : idx)}
                        className={cn("lfes-bar-col", isHovered && "is-hovered")}
                      >
                        <span className="lfes-bar-tooltip">
                          {monthShort}: {formatToINR(collectedAmount)}
                        </span>
                        <div className="lfes-bar-track">
                          <div
                            className="lfes-bar-fill"
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                        <span className="lfes-bar-month">{monthShort}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="lfes-analytics-footer">
              <span>
                <strong>Monthly Overview</strong>
              </span>
              <span>
                Total Months Tracked: <strong>{financialData.length}</strong>
              </span>
            </div>
          </div>
        </div>

        {/* Right Column: School Announcement & Pending Dues */}
        <div className="lfes-lower-col">
          <div className="lfes-announce-card">
            <div className="lfes-announce-top">
              <span
                className={cn(
                  "lfes-announce-pill",
                  holidayBannerState.isOngoing && "lfes-announce-pill--ongoing",
                )}
              >
                {holidayBannerState.isOngoing && (
                  <Calendar size={12} strokeWidth={2.2} aria-hidden="true" />
                )}
                {holidayBannerState.pillLabel}
              </span>
              <span className="lfes-announce-active">
                <span className="lfes-dot-green lfes-dot-green--bright" />
                {holidayBannerState.dateLabel}
              </span>
            </div>

            {announcementLoading ? (
              <div className="space-y-2.5">
                <div className="lfes-announce-skeleton" style={{ width: "65%" }} />
                <div className="lfes-announce-skeleton" style={{ width: "92%" }} />
                <div className="lfes-announce-skeleton" style={{ width: "78%" }} />
              </div>
            ) : (
              <div>
                <h3>{holidayBannerState.title}</h3>
                {holidayBannerState.content && (
                  <p className="lfes-announce-content">
                    {holidayBannerState.content}
                  </p>
                )}
              </div>
            )}

            <div className="lfes-announce-footer">
              <span className="lfes-announce-by">
                By: {announcement.createdBy?.name || "System"}
              </span>
              <button
                type="button"
                className="lfes-btn-white"
                onClick={() => {
                  setAnnouncementForm({
                    title:
                      announcement.title === "School Announcement"
                        ? ""
                        : announcement.title,
                    content:
                      (announcement.content || "").startsWith("Welcome") ||
                      (announcement.content || "").startsWith("Loading")
                        ? ""
                        : announcement.content || "",
                  });
                  setAnnouncementError("");
                  setIsAnnouncementModalOpen(true);
                }}
              >
                Post Update
              </button>
            </div>
          </div>

          <div className="lfes-panel-card lfes-dues-card">
            <div className="lfes-dues-head lfes-dues-head--v2">
              <div className="lfes-dues-title-group">
                <span className="lfes-dues-icon-tile" aria-hidden="true">
                  <Wallet size={21} strokeWidth={2} />
                </span>
                <div>
                  <h4>Pending Dues</h4>
                  <p>{pendingStudents.length} students with balance</p>
                </div>
              </div>
              <button
                type="button"
                className="lfes-btn-soft"
                onClick={() => setIsPendingStudentsModalOpen(true)}
              >
                View All
              </button>
            </div>

            <div className="lfes-dues-showcase">
              <div className="lfes-dues-visual-row">
                {/* Dynamic Unpaid / Partial Donut Chart */}
                <div
                  className="lfes-dues-donut"
                  role="img"
                  aria-label={
                    pendingDuesBreakdown.total === 0
                      ? "All student fees are cleared"
                      : `${pendingDuesBreakdown.unpaidCount} unpaid and ${pendingDuesBreakdown.partialCount} partial out of ${pendingDuesBreakdown.total} accounts`
                  }
                >
                  <svg viewBox="0 0 100 100" className="lfes-dues-donut-svg">
                    <circle
                      cx="50"
                      cy="50"
                      r={pendingDuesBreakdown.radius}
                      className="lfes-dues-donut-rim"
                    />
                    <circle
                      cx="50"
                      cy="50"
                      r={pendingDuesBreakdown.radius}
                      className="lfes-dues-donut-track"
                    />
                    {pendingDuesBreakdown.total === 0 ? (
                      <circle
                        cx="50"
                        cy="50"
                        r={pendingDuesBreakdown.radius}
                        className="lfes-dues-donut-cleared"
                      />
                    ) : (
                      <>
                        {pendingDuesBreakdown.unpaidLen > 0 && (
                          <circle
                            cx="50"
                            cy="50"
                            r={pendingDuesBreakdown.radius}
                            className="lfes-dues-donut-unpaid"
                            strokeDasharray={`${pendingDuesBreakdown.unpaidLen} ${pendingDuesBreakdown.circumference}`}
                            strokeDashoffset="0"
                            transform="rotate(-90 50 50)"
                          />
                        )}
                        {pendingDuesBreakdown.partialLen > 0 && (
                          <circle
                            cx="50"
                            cy="50"
                            r={pendingDuesBreakdown.radius}
                            className="lfes-dues-donut-partial"
                            strokeDasharray={`${pendingDuesBreakdown.partialLen} ${pendingDuesBreakdown.circumference}`}
                            strokeDashoffset={-pendingDuesBreakdown.unpaidLen}
                            transform="rotate(-90 50 50)"
                          />
                        )}
                      </>
                    )}
                  </svg>
                </div>

                {/* Soft 3D-inspired Wallet & Rupee Coin Illustration */}
                <div className="lfes-dues-wallet-art" aria-hidden="true">
                  <svg viewBox="0 0 120 88" fill="none">
                    {/* Back cards peeking out */}
                    <path
                      d="M36 27L83 14L89 35L42 48L36 27Z"
                      className="lfes-wallet-card-back"
                    />
                    <rect
                      x="38"
                      y="19"
                      width="50"
                      height="24"
                      rx="5"
                      className="lfes-wallet-card-front"
                    />
                    {/* Wallet body */}
                    <rect
                      x="28"
                      y="27"
                      width="76"
                      height="49"
                      rx="11"
                      className="lfes-wallet-body"
                    />
                    {/* Top lip highlight */}
                    <path
                      d="M39 27H93C99.075 27 104 31.925 104 38V41H28V38C28 31.925 32.925 27 39 27Z"
                      className="lfes-wallet-flap"
                    />
                    {/* Clasp strap */}
                    <rect
                      x="80"
                      y="45"
                      width="28"
                      height="15"
                      rx="7.5"
                      className="lfes-wallet-clasp"
                    />
                    <circle cx="88" cy="52.5" r="3.2" className="lfes-wallet-snap" />
                    {/* Floating Rupee Coin */}
                    <circle cx="28" cy="63" r="18" className="lfes-wallet-coin-outer" />
                    <circle cx="28" cy="63" r="14.2" className="lfes-wallet-coin-inner" />
                    <text
                      x="28"
                      y="69"
                      textAnchor="middle"
                      className="lfes-wallet-rupee"
                    >
                      ₹
                    </text>
                  </svg>
                </div>
              </div>

              <div className="lfes-dues-pills">
                <span
                  className="lfes-dues-pill lfes-dues-pill--unpaid"
                  title={`Unpaid accounts: ${pendingDuesBreakdown.unpaidCount}`}
                >
                  Unpaid
                </span>
                <span
                  className="lfes-dues-pill lfes-dues-pill--partial"
                  title={`Partially paid accounts: ${pendingDuesBreakdown.partialCount}`}
                >
                  Partial
                </span>
                <span className="lfes-dues-pill lfes-dues-pill--accounts">
                  {pendingDuesBreakdown.total} Accounts
                </span>
              </div>
            </div>

            <div className="lfes-dues-footer">
              <button
                type="button"
                className="lfes-dues-open-link"
                onClick={() => setIsPendingStudentsModalOpen(true)}
              >
                <span>Open Due Ledger</span>
                <ArrowRight size={15} strokeWidth={2.2} />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ─────────────────────────────────────────────────────────────────
          MODALS SECTION (Intact logic, design system styling)
      ───────────────────────────────────────────────────────────────── */}

      {/* Today's Fee Collection Details Panel (Phase 02) */}
      <CollectionPanel
        isOpen={isTodayCollectionModalOpen}
        onClose={() => setIsTodayCollectionModalOpen(false)}
        returnFocusRef={openPaymentsBtnRef}
      />

      {/* Post Announcement Modal */}
      <AppModal
        isOpen={isAnnouncementModalOpen}
        onClose={() => setIsAnnouncementModalOpen(false)}
        title="Post School Announcement"
        subtitle="Broadcast an official notification to all campus dashboards."
        footer={
          <>
            <AppButton
              variant="secondary"
              onClick={() => setIsAnnouncementModalOpen(false)}
            >
              Cancel
            </AppButton>
            <AppButton
              onClick={handleAnnouncementSubmit}
              loading={isSubmittingAnnouncement}
            >
              Publish Announcement
            </AppButton>
          </>
        }
      >
        <form onSubmit={handleAnnouncementSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider ml-0.5">
              Announcement Title
            </label>
            <input
              type="text"
              placeholder="e.g. Mid-term Exam Schedule Released"
              value={announcementForm.title}
              onChange={(e) =>
                setAnnouncementForm({
                  ...announcementForm,
                  title: e.target.value,
                })
              }
              className="w-full bg-white border border-gray-200/90 rounded-xl px-4 py-2.5 text-sm font-medium outline-none focus:border-indigo-600"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider ml-0.5">
              Content *
            </label>
            <textarea
              rows={4}
              placeholder="Type announcement details..."
              value={announcementForm.content}
              onChange={(e) =>
                setAnnouncementForm({
                  ...announcementForm,
                  content: e.target.value,
                })
              }
              className="w-full bg-white border border-gray-200/90 rounded-xl p-3 text-sm font-medium outline-none focus:border-indigo-600"
            />
            {announcementError && (
              <p className="text-xs text-rose-500 font-semibold">
                {announcementError}
              </p>
            )}
          </div>
        </form>
      </AppModal>

      {/* Pending Dues — Approved Due Ledger Overlay */}
      <DueLedgerModal
        isOpen={isPendingStudentsModalOpen}
        onClose={() => setIsPendingStudentsModalOpen(false)}
      />

      {/* Pending Attendance Modal */}
      <AppModal
        isOpen={isPendingModalOpen}
        onClose={() => setIsPendingModalOpen(false)}
        title="Pending Class Attendance Submissions"
        subtitle="Classes that have not marked daily attendance yet."
        size="lg"
      >
        <AppTable
          columns={[
            { key: "className", header: "Class Name", sortable: true },
            { key: "teacherName", header: "Class Teacher", sortable: true },
            {
              key: "status",
              header: "Status",
              render: (val) => (
                <AppStatusPill status="pending" label={val} size="sm" />
              ),
            },
          ]}
          data={attendanceAnalytics?.pendingClassesList || []}
          rowKey="classId"
          emptyTitle="All Classes Submitted"
          emptyDescription="100% of classes have marked attendance today!"
          renderMobileCard={(row) => (
            <div className="flex items-center justify-between gap-2.5">
              <div className="min-w-0">
                <div
                  className="text-[13.5px] font-bold truncate"
                  style={{ color: "var(--lfes-text-primary)" }}
                >
                  {row.className}
                </div>
                <div
                  className="text-[11.5px] mt-0.5 truncate"
                  style={{ color: "var(--lfes-text-secondary)" }}
                >
                  Teacher: {row.teacherName || "Unassigned"}
                </div>
              </div>
              <div className="shrink-0">
                <AppStatusPill status="pending" label={row.status} size="sm" />
              </div>
            </div>
          )}
        />
      </AppModal>

      {/* Absent Students Modal */}
      <AppModal
        isOpen={isAbsentStudentsModalOpen}
        onClose={() => setIsAbsentStudentsModalOpen(false)}
        title="Students Marked Absent Today"
        subtitle="Contact guardians or review attendance remarks."
        size="lg"
      >
        <AppTable
          columns={[
            { key: "fullName", header: "Student Name", sortable: true },
            {
              key: "className",
              header: "Class & Sec",
              render: (_, row) => `${row.className} - ${row.section}`,
            },
            { key: "phone", header: "Contact Number" },
            {
              key: "remarks",
              header: "Remarks",
              render: (val) => (
                <AppBadge
                  variant={val !== "No remarks" ? "warning" : "neutral"}
                >
                  {val}
                </AppBadge>
              ),
            },
          ]}
          data={attendanceAnalytics?.absentStudentsList || []}
          rowKey="studentId"
          emptyTitle="No Absent Students"
          emptyDescription="100% Student Attendance recorded today!"
          renderMobileCard={(row) => (
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div
                    className="text-[13.5px] font-bold truncate"
                    style={{ color: "var(--lfes-text-primary)" }}
                  >
                    {row.fullName}
                  </div>
                  <div
                    className="text-[11.5px] mt-0.5"
                    style={{ color: "var(--lfes-text-secondary)" }}
                  >
                    Class {row.className} - {row.section}
                  </div>
                </div>
                <AppBadge
                  variant={row.remarks !== "No remarks" ? "warning" : "neutral"}
                >
                  {row.remarks}
                </AppBadge>
              </div>
              <div
                className="text-[11.5px] pt-1.5 border-t"
                style={{
                  color: "var(--lfes-text-muted)",
                  borderColor: "var(--lfes-border-hairline)",
                }}
              >
                Contact:{" "}
                <span style={{ color: "var(--lfes-text-primary)", fontWeight: 600 }}>
                  {row.phone || "—"}
                </span>
              </div>
            </div>
          )}
        />
      </AppModal>

      {/* Complete Teacher Attendance Status Modal */}
      <AppModal
        isOpen={isTeacherAttendanceModalOpen}
        onClose={() => setIsTeacherAttendanceModalOpen(false)}
        title="Today's Teacher Attendance Status"
        subtitle="Live status of every active teacher. Not Marked Yet is not treated as Absent before 12:00 PM."
        size="lg"
      >
        <AppTable
          columns={[
            { key: "fullName", header: "Teacher Name", sortable: true },
            { key: "subject", header: "Subject / Dept" },
            {
              key: "status",
              header: "Attendance Status",
              render: (value) => (
                <span className={cn(
                  "inline-flex px-2.5 py-1 rounded-full text-[11px] font-extrabold",
                  value === "Present" ? "bg-emerald-50 text-emerald-700" :
                  value === "Late" ? "bg-amber-50 text-amber-700" :
                  value === "Absent" ? "bg-rose-50 text-rose-700" :
                  value === "Leave" ? "bg-sky-50 text-sky-700" :
                  "bg-gray-100 text-gray-600"
                )}>
                  {value === "Not Marked" ? "Not Marked Yet" : value}
                </span>
              ),
            },
            {
              key: "markedAt",
              header: "Marked At",
              render: (value) => value
                ? new Date(value).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
                : "—",
            },
          ]}
          data={attendanceAnalytics?.teacherAttendanceList || []}
          rowKey="teacherId"
          emptyTitle="No Active Teachers"
          emptyDescription="There are no active teachers to display."
          renderMobileCard={(row) => (
            <div className="space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div
                    className="text-[13.5px] font-bold truncate"
                    style={{ color: "var(--lfes-text-primary)" }}
                  >
                    {row.fullName}
                  </div>
                  <div
                    className="text-[11.5px] mt-0.5 truncate"
                    style={{ color: "var(--lfes-text-secondary)" }}
                  >
                    {row.subject || "—"}
                  </div>
                </div>
                <span
                  className={cn(
                    "inline-flex shrink-0 px-2.5 py-0.5 rounded-full text-[10.5px] font-extrabold whitespace-nowrap",
                    row.status === "Present" ? "bg-emerald-50 text-emerald-700" :
                    row.status === "Late" ? "bg-amber-50 text-amber-700" :
                    row.status === "Absent" ? "bg-rose-50 text-rose-700" :
                    row.status === "Leave" ? "bg-sky-50 text-sky-700" :
                    "bg-gray-100 text-gray-600"
                  )}
                >
                  {row.status === "Not Marked" ? "Not Marked Yet" : row.status}
                </span>
              </div>
              <div
                className="text-[11px] pt-1.5 border-t flex items-center justify-between gap-2"
                style={{
                  color: "var(--lfes-text-muted)",
                  borderColor: "var(--lfes-border-hairline)",
                }}
              >
                <span>Marked At</span>
                <span style={{ color: "var(--lfes-text-secondary)", fontWeight: 600 }}>
                  {row.markedAt
                    ? new Date(row.markedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
                    : "—"}
                </span>
              </div>
            </div>
          )}
        />
      </AppModal>

      {/* Absent Teachers Modal */}
      <AppModal
        isOpen={isAbsentTeachersModalOpen}
        onClose={() => setIsAbsentTeachersModalOpen(false)}
        title="Staff/Teachers Marked Absent Today"
        size="lg"
      >
        <AppTable
          columns={[
            { key: "fullName", header: "Teacher Name", sortable: true },
            { key: "subject", header: "Subject/Dept" },
            { key: "phone", header: "Contact Number" },
            { key: "remarks", header: "Remarks" },
          ]}
          data={attendanceAnalytics?.absentTeachersList || []}
          rowKey="teacherId"
          emptyTitle="No Absent Staff"
          emptyDescription="100% Teacher Attendance recorded today!"
          renderMobileCard={(row) => (
            <div className="space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div
                    className="text-[13.5px] font-bold truncate"
                    style={{ color: "var(--lfes-text-primary)" }}
                  >
                    {row.fullName}
                  </div>
                  <div
                    className="text-[11.5px] mt-0.5 truncate"
                    style={{ color: "var(--lfes-text-secondary)" }}
                  >
                    {row.subject || "—"}
                  </div>
                </div>
                <span
                  className="text-[11px] shrink-0"
                  style={{ color: "var(--lfes-text-muted)" }}
                >
                  {row.phone || "—"}
                </span>
              </div>
              {row.remarks && (
                <div
                  className="text-[11px] pt-1.5 border-t"
                  style={{
                    color: "var(--lfes-text-secondary)",
                    borderColor: "var(--lfes-border-hairline)",
                  }}
                >
                  {row.remarks}
                </div>
              )}
            </div>
          )}
        />
      </AppModal>

      {/* Extended Absence Detailed Modal */}
      <ExtendedAbsenceModal
        isOpen={isExtendedAbsenceModalOpen}
        onClose={() => setIsExtendedAbsenceModalOpen(false)}
        extendedAbsenceData={extendedAbsenceData}
      />
    </div>
  );
};

const Dashboard = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return <AppLoading fullScreen text="Loading Dashboard..." />;
  }

  if (!user) {
    return <AppLoading fullScreen text="Authenticating..." />;
  }

  const role = String(user?.role || user?.user?.role || "admin").toLowerCase();

  return role === "admin" ? <AdminDashboard /> : <TeacherDashboard />;
};

export default Dashboard;
