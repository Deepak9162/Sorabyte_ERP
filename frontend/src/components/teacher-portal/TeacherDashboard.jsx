import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  CalendarOff,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Loader2,
  User,
  XCircle,
} from "lucide-react";
import api from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import TeacherShell from "./TeacherShell";
import TeacherNotificationModal from "./TeacherNotificationModal";
import ExtendedAbsenceModal from "./ExtendedAbsenceModal";
import LocationPermissionModal from "./LocationPermissionModal";
import { requestAttendanceLocation } from "../../utils/geolocationHelper";
import {
  SCHOOL_TIMEZONE,
  formatSchoolDate,
  getSchoolDayNumber,
  getSchoolGreeting,
} from "./teacherPortalConfig";
import attendanceIcon from "../../assets/teacher-portal/Attendance.webp";
import homeworkIcon from "../../assets/teacher-portal/Homework.webp";
import classesIcon from "../../assets/teacher-portal/Classes.webp";
import noticesIcon from "../../assets/teacher-portal/Notices.webp";

const getIndiaDateKey = (date = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: SCHOOL_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);

const isSchoolSunday = (dateKey) => {
  if (!dateKey) return false;
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: SCHOOL_TIMEZONE,
    weekday: "short",
  }).format(new Date(`${dateKey}T12:00:00+05:30`));
  return weekday === "Sun";
};

const formatPunchTime = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: SCHOOL_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
};

const resolvePhotoUrl = (raw, size = 200) => {
  if (!raw) return "";
  if (/^https?:\/\/res\.cloudinary\.com\//i.test(raw) && raw.includes("/upload/")) {
    return raw.replace(
      "/upload/",
      `/upload/w_${size},h_${size},c_fill,g_face,f_auto,q_auto/`
    );
  }
  if (/^(https?:|data:|blob:)/i.test(raw)) return raw;
  const apiBase = String(api.defaults.baseURL || "").replace(/\/api\/?$/i, "");
  return `${apiBase}${raw.startsWith("/") ? "" : "/"}${raw}`;
};

const readCachedTodayRecord = (userId, dateKey) => {
  if (!userId || !dateKey) return undefined;
  try {
    const raw = sessionStorage.getItem(`tp_today_att:${userId}:${dateKey}`);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return undefined;
  }
};

const writeCachedTodayRecord = (userId, dateKey, record) => {
  if (!userId || !dateKey) return;
  try {
    const key = `tp_today_att:${userId}:${dateKey}`;
    if (record) {
      sessionStorage.setItem(key, JSON.stringify(record));
    } else {
      sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore storage quota errors
  }
};

const readCachedDashboardMeta = (userId, dateKey) => {
  if (!userId || !dateKey) return null;
  try {
    const raw = sessionStorage.getItem(`tp_dash_meta:${userId}:${dateKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
};

const writeCachedDashboardMeta = (userId, dateKey, patch) => {
  if (!userId || !dateKey) return;
  try {
    const key = `tp_dash_meta:${userId}:${dateKey}`;
    const prev = readCachedDashboardMeta(userId, dateKey) || {};
    sessionStorage.setItem(key, JSON.stringify({ ...prev, ...patch }));
  } catch {
    // Ignore storage quota errors
  }
};

const getAttendanceStatusMeta = (status = "") => {
  const s = String(status).trim().toLowerCase();
  if (s === "absent") return { cls: "is-absent", Icon: XCircle };
  if (s === "late") return { cls: "is-late", Icon: Clock };
  if (s.includes("leave") || s.includes("half")) return { cls: "is-leave", Icon: Clock };
  return { cls: "is-present", Icon: CheckCircle2 };
};

const TeacherDashboard = () => {
  const { user, updateUser } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const [now, setNow] = useState(() => new Date());
  const [schoolDateKey, setSchoolDateKey] = useState(() => getIndiaDateKey());
  const userId = user?.id || user?._id || "";
  const initialDateKey = getIndiaDateKey();
  const initialMeta = readCachedDashboardMeta(userId, initialDateKey);
  const [classTeacherOf, setClassTeacherOf] = useState(() =>
    Array.isArray(initialMeta?.classTeacherOf) ? initialMeta.classTeacherOf : []
  );
  const [teacherPhoto, setTeacherPhoto] = useState(() => initialMeta?.photo || "");
  const [absenceData, setAbsenceData] = useState(() => initialMeta?.absenceData ?? null);
  const [absenceLoading, setAbsenceLoading] = useState(() => initialMeta?.absenceData === undefined);

  const [todayRecord, setTodayRecord] = useState(() => {
    const cached = readCachedTodayRecord(userId, initialDateKey);
    return cached === undefined ? null : cached;
  });
  const [attendanceLoading, setAttendanceLoading] = useState(() => {
    return readCachedTodayRecord(userId, initialDateKey) === undefined;
  });
  const [holidayInfo, setHolidayInfo] = useState(() => {
    if (initialMeta?.holidayInfo && typeof initialMeta.holidayInfo === "object") {
      return initialMeta.holidayInfo;
    }
    return isSchoolSunday(initialDateKey)
      ? { isHoliday: true, name: "Sunday", type: "Sunday" }
      : { isHoliday: false, name: null, type: null };
  });
  const [markingState, setMarkingState] = useState("idle"); // idle | locating | marking

  const [unreadCount, setUnreadCount] = useState(() =>
    Number.isFinite(Number(initialMeta?.unreadCount)) ? Number(initialMeta.unreadCount) : 0
  );
  const [notifications, setNotifications] = useState([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [latestAnnouncement, setLatestAnnouncement] = useState(null);

  const [notifModalOpen, setNotifModalOpen] = useState(false);
  const [absenceModalOpen, setAbsenceModalOpen] = useState(false);
  const [locationIssue, setLocationIssue] = useState(null);

  // Midnight rollover watcher (Asia/Kolkata)
  useEffect(() => {
    const timer = setInterval(() => {
      const nextNow = new Date();
      setNow(nextNow);
      const nextKey = getIndiaDateKey(nextNow);
      setSchoolDateKey((prev) => (prev === nextKey ? prev : nextKey));
    }, 30_000);
    return () => clearInterval(timer);
  }, []);

  const loadDashboard = useCallback(async (targetDateKey) => {
    const cached = readCachedTodayRecord(userId, targetDateKey);
    const cachedMeta = readCachedDashboardMeta(userId, targetDateKey);
    if (cachedMeta?.absenceData !== undefined) {
      setAbsenceData(cachedMeta.absenceData);
      setAbsenceLoading(false);
    } else {
      setAbsenceLoading(true);
    }
    if (Array.isArray(cachedMeta?.classTeacherOf)) {
      setClassTeacherOf(cachedMeta.classTeacherOf);
    }
    if (cachedMeta?.unreadCount !== undefined && Number.isFinite(Number(cachedMeta.unreadCount))) {
      setUnreadCount(Number(cachedMeta.unreadCount));
    }
    if (cached === undefined) {
      setAttendanceLoading(true);
    } else {
      setTodayRecord(cached);
      setAttendanceLoading(false);
    }

    const [statsRes, myAttRes, countRes, noticeCountRes, holidayRes] = await Promise.allSettled([
      api.get("/teachers/dashboard/stats"),
      api.get("/attendance/staff/my-analysis"),
      api.get("/notifications/unread-count"),
      api.get("/announcements/unread-count"),
      api.get("/holidays/status", {
        params: { date: targetDateKey, applicableTo: "Teachers" },
      }),
    ]);

    if (holidayRes.status === "fulfilled" && holidayRes.value?.data?.success) {
      const h = holidayRes.value.data.data || {};
      const nextHoliday = {
        isHoliday: Boolean(h.isHoliday || h.isWorkingDay === false || isSchoolSunday(targetDateKey)),
        name: h.name || h.reason || (isSchoolSunday(targetDateKey) ? "Sunday" : null),
        type: h.type || (isSchoolSunday(targetDateKey) ? "Sunday" : null),
      };
      setHolidayInfo(nextHoliday);
      writeCachedDashboardMeta(userId, targetDateKey, { holidayInfo: nextHoliday });
    } else if (isSchoolSunday(targetDateKey)) {
      const sunHoliday = { isHoliday: true, name: "Sunday", type: "Sunday" };
      setHolidayInfo(sunHoliday);
      writeCachedDashboardMeta(userId, targetDateKey, { holidayInfo: sunHoliday });
    }

    if (statsRes.status === "fulfilled" && statsRes.value?.data?.success) {
      const payload = statsRes.value.data.data || {};
      const nextClassTeacherOf = Array.isArray(payload.classTeacherOf) ? payload.classTeacherOf : [];
      const nextAbsenceData = payload.extendedAbsenceAlerts || null;
      setClassTeacherOf(nextClassTeacherOf);
      setAbsenceData(nextAbsenceData);
      writeCachedDashboardMeta(userId, targetDateKey, {
        classTeacherOf: nextClassTeacherOf,
        absenceData: nextAbsenceData,
        photo: payload.photo || "",
      });
      if (payload.photo) {
        setTeacherPhoto(payload.photo);
        if (payload.photo !== user?.photo && typeof updateUser === "function") {
          updateUser({ photo: payload.photo });
        }
      }
    } else if (cachedMeta?.absenceData === undefined) {
      setAbsenceData(null);
    }
    setAbsenceLoading(false);

    if (myAttRes.status === "fulfilled" && myAttRes.value?.data?.success) {
      const records =
        myAttRes.value.data.data?.records ||
        myAttRes.value.data.data?.history ||
        [];
      const match = Array.isArray(records)
        ? records.find((rec) => {
            if (!rec?.date) return false;
            const parsed = new Date(rec.date);
            if (Number.isNaN(parsed.getTime())) return false;
            return getIndiaDateKey(parsed) === targetDateKey;
          })
        : null;
      const resolvedMatch = match || null;
      setTodayRecord(resolvedMatch);
      writeCachedTodayRecord(userId, targetDateKey, resolvedMatch);
    } else if (cached === undefined) {
      setTodayRecord(null);
    }
    setAttendanceLoading(false);

    const notificationOk = countRes.status === "fulfilled" && countRes.value?.data?.success;
    const noticeOk = noticeCountRes.status === "fulfilled" && noticeCountRes.value?.data?.success;
    if (notificationOk || noticeOk) {
      const notificationCount = notificationOk ? Number(countRes.value.data.data?.unreadCount || 0) : 0;
      const noticeCount = noticeOk ? Number(noticeCountRes.value.data.data?.unreadCount || 0) : 0;
      const totalUnread = notificationCount + noticeCount;
      setUnreadCount(totalUnread);
      writeCachedDashboardMeta(userId, targetDateKey, { unreadCount: totalUnread });
    }
  }, []);

  useEffect(() => {
    loadDashboard(schoolDateKey);
  }, [schoolDateKey, loadDashboard]);

  const openNotifications = async () => {
    setNotifModalOpen(true);
    setNotificationsLoading(true);
    // Load independently; opening the bell never consumes read receipts.
    const [notifRes, announceRes] = await Promise.allSettled([
      api.get("/notifications?limit=10"),
      api.get("/announcements/latest"),
    ]);
    if (notifRes.status === "fulfilled" && notifRes.value?.data?.success) {
      setNotifications(notifRes.value.data.data?.notifications || []);
    }
    if (announceRes.status === "fulfilled" && announceRes.value?.data?.success) {
      setLatestAnnouncement(announceRes.value.data.data || null);
    }
    setNotificationsLoading(false);
  };

  const handleSelectNotification = async (item) => {
    setNotifModalOpen(false);
    if (item.kind === "announcement") {
      navigate("/teacher/notices");
      return;
    }
    if (item.kind === "notification" && item.raw?._id) {
      try {
        await api.put(`/notifications/${item.raw._id}/read`);
        setNotifications((prev) => prev.filter((n) => n._id !== item.raw._id));
        setUnreadCount((prev) => Math.max(0, prev - 1));
        window.dispatchEvent(new Event("notification-updated"));
      } catch {
        // Non-blocking
      }
      if (item.raw.link) navigate(item.raw.link);
    }
  };

  const handleMarkPresent = async () => {
    if (isHoliday || todayRecord || markingState !== "idle") return;
    setLocationIssue(null);
    setMarkingState("locating");

    const geo = await requestAttendanceLocation();
    if (!geo.ok) {
      setMarkingState("idle");
      setLocationIssue(geo);
      addToast(geo.title || "Location access denied or unavailable.", "error");
      return;
    }

    try {
      setMarkingState("marking");
      const res = await api.post("/attendance/staff/self-mark", {
        latitude: geo.latitude,
        longitude: geo.longitude,
      });
      if (res.data?.success) {
        addToast(res.data.message || "Attendance marked successfully.", "success");
        await loadDashboard(schoolDateKey);
      }
    } catch (error) {
      addToast(
        error.response?.data?.message || "Failed to mark attendance.",
        "error"
      );
    } finally {
      setMarkingState("idle");
    }
  };

  const isMarked = Boolean(todayRecord);
  const isHoliday = Boolean(holidayInfo?.isHoliday || isSchoolSunday(schoolDateKey));
  const holidayReason = holidayInfo?.name || (isSchoolSunday(schoolDateKey) ? "Sunday" : "Holiday");
  const statusMeta = getAttendanceStatusMeta(todayRecord?.status);
  const StatusIcon = statusMeta.Icon;
  const statusText = attendanceLoading && !isMarked && !isHoliday
    ? "Checking today's record..."
    : isMarked
      ? `${todayRecord.status || "Present"}${
          todayRecord.markedAt || todayRecord.checkInTime || todayRecord.createdAt
            ? ` · ${formatPunchTime(todayRecord.markedAt || todayRecord.checkInTime || todayRecord.createdAt)}`
            : ""
        }`
      : isHoliday
        ? `Holiday · ${holidayReason}`
        : "Not marked yet";

  const alertCount = Number(absenceData?.totalAlertCount || 0);
  const hasAbsenceAlert = alertCount > 0;
  const primaryClass = classTeacherOf[0]?.name;
  const roleLabel = primaryClass ? "Class Teacher" : "Subject Teacher";
  const showNoticesDot = unreadCount > 0;

  const resolvedAvatar = resolvePhotoUrl(
    teacherPhoto || user?.photo || user?.profilePicture || ""
  );

  const heroContent = (
    <div className="tp-greeting">
      <div className="tp-avatar" aria-hidden="true">
        {resolvedAvatar ? (
          <img
            src={resolvedAvatar}
            alt=""
            decoding="async"
            fetchPriority="high"
          />
        ) : (
          <User size={44} strokeWidth={1.7} />
        )}
      </div>
      <div className="tp-greet-text">
        <p className="tp-greet-label">{getSchoolGreeting(now)}</p>
        <h1 className="tp-hero-name">{user?.name || "Teacher"}</h1>
        <p className="tp-hero-role">
          <span>{roleLabel}</span>
          {primaryClass && (
            <>
              <i aria-hidden="true" />
              <span>Class {primaryClass}</span>
            </>
          )}
        </p>
      </div>
    </div>
  );

  return (
    <TeacherShell
      heroContent={heroContent}
      externalAbsenceData={absenceData}
      externalUnreadCount={unreadCount}
      onBellClick={openNotifications}
    >
      {/* Holiday Mode Active Notice Banner */}
      {isHoliday && (
        <div
          role="status"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "12px 15px",
            marginBottom: 14,
            borderRadius: 14,
            background: "linear-gradient(90deg, #e7f8ed 0%, #f2fbf5 100%)",
            border: "1px solid rgba(22, 163, 74, 0.34)",
            color: "#14532d",
          }}
        >
          <span
            aria-hidden="true"
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              background: "rgba(22, 163, 74, 0.14)",
              color: "#15803d",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <CalendarOff size={18} />
          </span>
          <div style={{ minWidth: 0 }}>
            <strong style={{ display: "block", fontSize: 13.5, fontWeight: 800 }}>
              Holiday Ongoing: {holidayReason}
            </strong>
            <span style={{ fontSize: 12, color: "#1f2937" }}>
              School is closed today. Self and student attendance marking are disabled.
            </span>
          </div>
        </div>
      )}

      {/* Today's Attendance Card */}
      <section
        className={`tp-checkin ${isMarked ? `is-done ${statusMeta.cls}` : isHoliday ? "is-holiday" : ""}`}
        aria-label="Today's personal attendance"
      >
        <div className="tp-calendar" aria-hidden="true">
          {getSchoolDayNumber(now)}
          <span className="tp-calendar-check">
            {isHoliday && !isMarked ? (
              <CalendarOff size={15} strokeWidth={2.5} />
            ) : (
              <Check size={16} strokeWidth={3} />
            )}
          </span>
        </div>

        <div className="tp-checkin-info">
          <h2>Today&apos;s Attendance</h2>
          <span className="tp-mobile-date">{formatSchoolDate(now)}</span>
          <p className="tp-status">{statusText}</p>
        </div>

        <div className="tp-checkin-action">
          <button
            type="button"
            className="tp-mark-btn"
            onClick={handleMarkPresent}
            disabled={isHoliday || isMarked || attendanceLoading || markingState !== "idle"}
          >
            {markingState !== "idle" ? (
              <>
                <Loader2 size={19} className="animate-spin" aria-hidden="true" />
                <span>{markingState === "locating" ? "Locating..." : "Marking..."}</span>
              </>
            ) : isMarked ? (
              <>
                <StatusIcon size={20} aria-hidden="true" />
                <span>{todayRecord.status || "Present"}</span>
              </>
            ) : isHoliday ? (
              <>
                <CalendarOff size={19} aria-hidden="true" />
                <span>Holiday</span>
              </>
            ) : (
              <>
                <CheckCircle2 size={20} aria-hidden="true" />
                <span>Mark Present</span>
              </>
            )}
          </button>
          <span className="tp-checkin-note">
            {isMarked
              ? "Verified on school server"
              : isHoliday
                ? "Attendance marking is disabled"
                : "GPS-verified personal punch"}
          </span>
        </div>
      </section>

      {/* Quick Access — exact 4 illustrated tiles in order */}
      <section className="tp-quick" aria-labelledby="tp-quick-title">
        <h2 id="tp-quick-title" className="tp-section-title">
          Quick Access
        </h2>
        <div className="tp-grid">
          <button
            type="button"
            className="tp-module"
            onClick={() => navigate("/attendance")}
          >
            <span className="tp-tile">
              <img src={attendanceIcon} alt="" />
            </span>
            <span>Student Attendance</span>
          </button>

          <button
            type="button"
            className="tp-module"
            onClick={() => navigate("/teacher/homework")}
          >
            <span className="tp-tile">
              <img src={homeworkIcon} alt="" />
            </span>
            <span>Homework</span>
          </button>

          <button
            type="button"
            className="tp-module"
            onClick={() => navigate("/teacher/timetable")}
          >
            <span className="tp-tile">
              <img src={classesIcon} alt="" />
            </span>
            <span>My Classes</span>
          </button>

          <button
            type="button"
            className="tp-module"
            onClick={() => navigate("/teacher/notices")}
          >
            <span className="tp-tile">
              <img src={noticesIcon} alt="" />
              {showNoticesDot && <span className="tp-tile-dot" aria-hidden="true" />}
            </span>
            <span>Notices</span>
          </button>
        </div>
      </section>

      {/* Extended Absence Alert Banner */}
      <button
        type="button"
        className={`tp-alert ${!hasAbsenceAlert && absenceData ? "is-clear" : ""}`}
        onClick={() => setAbsenceModalOpen(true)}
      >
        <span className="tp-warning" aria-hidden="true">
          {hasAbsenceAlert || !absenceData ? (
            <AlertTriangle size={22} />
          ) : (
            <CheckCircle2 size={22} />
          )}
        </span>
        <span className="tp-alert-text">
          <h2>Extended Absence</h2>
          <p>
            {absenceLoading
              ? "Checking consecutive absence records..."
              : !absenceData
                ? "Extended absence summary is currently unavailable."
                : hasAbsenceAlert
                  ? `${alertCount} ${alertCount === 1 ? "student" : "students"} absent for more than 7 working days.`
                  : "No students absent for more than 7 working days."}
          </p>
        </span>
        <span className="tp-report-link">
          <span>View Absence Report</span>
          <ChevronRight size={17} aria-hidden="true" />
        </span>
      </button>

      <TeacherNotificationModal
        isOpen={notifModalOpen}
        onClose={() => setNotifModalOpen(false)}
        absenceData={absenceData}
        absenceLoading={absenceLoading}
        notifications={notifications}
        notificationsLoading={notificationsLoading}
        latestAnnouncement={latestAnnouncement}
        onOpenAbsenceReport={() => {
          setNotifModalOpen(false);
          setAbsenceModalOpen(true);
        }}
        onSelectNotification={handleSelectNotification}
        onViewAllNotices={() => { setNotifModalOpen(false); navigate("/teacher/notices"); }}
      />

      <ExtendedAbsenceModal
        isOpen={absenceModalOpen}
        onClose={() => setAbsenceModalOpen(false)}
        absenceData={absenceData}
        loading={absenceLoading}
      />

      <LocationPermissionModal
        issue={locationIssue}
        retrying={markingState !== "idle"}
        onClose={() => setLocationIssue(null)}
        onRetry={() => {
          setLocationIssue(null);
          handleMarkPresent();
        }}
      />
    </TeacherShell>
  );
};

export default TeacherDashboard;
