import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  CalendarOff,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Loader2,
  X,
} from "lucide-react";
import api from "../../services/api";
import { getHolidays } from "../../services/holidayApi";
import { holidayOverlapsDateKey, toISTDateKey } from "../../utils/holidayUtils";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import TeacherShell from "../../components/teacher-portal/TeacherShell";
import LocationPermissionModal from "../../components/teacher-portal/LocationPermissionModal";
import { requestAttendanceLocation } from "../../utils/geolocationHelper";
import {
  SCHOOL_TIMEZONE,
  formatSchoolDate,
  getSchoolDayNumber,
} from "../../components/teacher-portal/teacherPortalConfig";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const isSchoolSunday = (dateKey) => {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey))) return false;
  const [y, m, d] = String(dateKey).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0;
};
const LEAVE_TYPES = ["Casual Leave", "Sick Leave", "Emergency Leave", "Other"];

const getIndiaDateKey = (date = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: SCHOOL_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);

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

const formatDisplayDate = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: SCHOOL_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
};

const readMyAttCache = (key) => {
  if (!key) return null;
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const writeMyAttCache = (key, value) => {
  if (!key) return;
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
};

const CalendarSkeleton = () => (
  <div className="grid grid-cols-7 gap-2 p-2 animate-pulse" aria-busy="true" aria-label="Loading attendance calendar">
    {Array.from({ length: 35 }).map((_, idx) => (
      <div key={`cal-sk-${idx}`} className="h-16 sm:h-20 rounded-xl bg-slate-100 border border-slate-200/60" />
    ))}
  </div>
);

const MyAttendance = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { addToast } = useToast();

  const [now] = useState(() => new Date());
  const todayKey = useMemo(() => getIndiaDateKey(now), [now]);
  const userId = user?.id || user?._id || "";

  const [viewMonth, setViewMonth] = useState(() => ({
    year: now.getFullYear(),
    month: now.getMonth(),
  }));

  const cacheKey = userId ? `tp_my_att_v2:${userId}:${now.getFullYear()}` : "";
  const initialCached = readMyAttCache(cacheKey);

  const [data, setData] = useState(() => initialCached?.data ?? null);
  const [holidays, setHolidays] = useState(() =>
    Array.isArray(initialCached?.holidays) ? initialCached.holidays : []
  );
  const [todayStatusHoliday, setTodayStatusHoliday] = useState(() =>
    initialCached?.todayStatusHoliday || null
  );
  const [myLeaves, setMyLeaves] = useState(() =>
    Array.isArray(initialCached?.myLeaves) ? initialCached.myLeaves : []
  );
  const [loading, setLoading] = useState(() => !initialCached);
  const [markingState, setMarkingState] = useState("idle");
  const [locationIssue, setLocationIssue] = useState(null);

  // Modals
  const [requestsOpen, setRequestsOpen] = useState(false);
  const [applyOpen, setApplyOpen] = useState(false);
  const [selectedDay, setSelectedDay] = useState(null);

  // Leave form
  const [leaveForm, setLeaveForm] = useState({
    leaveType: "Casual Leave",
    startDate: todayKey,
    endDate: todayKey,
    reason: "",
  });
  const [formError, setFormError] = useState("");
  const [submittingLeave, setSubmittingLeave] = useState(false);

  const fetchAll = useCallback(async (targetYear) => {
    const key = userId ? `tp_my_att_v2:${userId}:${targetYear}` : "";
    const cached = readMyAttCache(key);
    if (cached) {
      setData(cached.data ?? null);
      setHolidays(Array.isArray(cached.holidays) ? cached.holidays : []);
      setTodayStatusHoliday(cached.todayStatusHoliday || null);
      setMyLeaves(Array.isArray(cached.myLeaves) ? cached.myLeaves : []);
      setLoading(false);
    } else {
      setLoading(true);
    }

    const [attRes, holRes, leaveRes, statusRes] = await Promise.allSettled([
      api.get("/attendance/staff/my-analysis"),
      getHolidays({ year: targetYear, applicableTo: "Teachers" }),
      api.get("/leaves/my"),
      api.get("/holidays/status", {
        params: { date: todayKey, applicableTo: "Teachers" },
      }),
    ]);

    const nextData =
      attRes.status === "fulfilled" && attRes.value?.data?.success
        ? attRes.value.data.data
        : cached?.data ?? null;
    const nextHolidays =
      holRes.status === "fulfilled" && Array.isArray(holRes.value)
        ? holRes.value
        : Array.isArray(cached?.holidays)
          ? cached.holidays
          : [];
    const nextLeaves =
      leaveRes.status === "fulfilled" && leaveRes.value?.data?.success && Array.isArray(leaveRes.value.data.data)
        ? leaveRes.value.data.data
        : Array.isArray(cached?.myLeaves)
          ? cached.myLeaves
          : [];
    const nextTodayStatus =
      statusRes.status === "fulfilled" && statusRes.value?.data?.success
        ? statusRes.value.data.data || null
        : cached?.todayStatusHoliday || null;

    setData(nextData);
    setHolidays(nextHolidays);
    setMyLeaves(nextLeaves);
    setTodayStatusHoliday(nextTodayStatus);
    writeMyAttCache(key, {
      data: nextData,
      holidays: nextHolidays,
      myLeaves: nextLeaves,
      todayStatusHoliday: nextTodayStatus,
    });
    setLoading(false);
  }, [userId, todayKey]);

  useEffect(() => {
    fetchAll(viewMonth.year);
  }, [viewMonth.year, fetchAll]);

  const records = useMemo(
    () => (Array.isArray(data?.records) ? data.records : []),
    [data]
  );

  const todayRecord = useMemo(
    () => records.find((r) => r?.date && getIndiaDateKey(new Date(r.date)) === todayKey) || null,
    [records, todayKey]
  );

  const todayHoliday = useMemo(() => {
    // Primary authoritative check from /holidays/status (Asia/Kolkata, cross-year safe)
    if (
      todayStatusHoliday &&
      (todayStatusHoliday.isHoliday || todayStatusHoliday.isWorkingDay === false)
    ) {
      return {
        isHoliday: true,
        reason:
          todayStatusHoliday.name ||
          todayStatusHoliday.reason ||
          (isSchoolSunday(todayKey) ? "Sunday" : "Holiday"),
      };
    }

    const match = holidays.find((h) => holidayOverlapsDateKey(h, todayKey));
    if (match) {
      return {
        isHoliday: true,
        reason: match.title || match.name || "Holiday",
      };
    }
    if (isSchoolSunday(todayKey)) {
      return { isHoliday: true, reason: "Sunday" };
    }
    return { isHoliday: false, reason: "" };
  }, [holidays, todayKey, todayStatusHoliday]);

  const isTodayHoliday = todayHoliday.isHoliday;
  const todayHolidayReason = todayHoliday.reason;

  const overallRate = useMemo(() => {
    const raw =
      data?.overallAttendance?.percentage ??
      data?.summary?.percentage ??
      data?.summary?.attendancePercentage ??
      data?.attendancePercentage ??
      null;
    if (raw === null || raw === undefined || raw === "") return null;
    const num = Number(raw);
    return Number.isFinite(num) ? Math.max(0, Math.min(100, num)) : null;
  }, [data]);

  const calendarCells = useMemo(() => {
    const { year, month } = viewMonth;
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const approvedLeaves = myLeaves.filter(
      (l) => String(l.status || "").toLowerCase() === "approved"
    );

    const recordMap = new Map();
    records.forEach((rec) => {
      if (!rec?.date) return;
      const d = new Date(rec.date);
      if (Number.isNaN(d.getTime())) return;
      recordMap.set(getIndiaDateKey(d), rec);
    });

    const cells = [];
    for (let i = 0; i < firstDay; i += 1) {
      cells.push({ empty: true, key: `empty-${i}` });
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
      const dateObj = new Date(year, month, day);
      const dateKey = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const isSunday = dateObj.getDay() === 0;
      const rec = recordMap.get(dateKey) || null;
      const holiday = holidays.find((h) => holidayOverlapsDateKey(h, dateKey)) ||
        (dateKey === todayKey &&
        todayStatusHoliday &&
        (todayStatusHoliday.isHoliday || todayStatusHoliday.isWorkingDay === false) &&
        todayStatusHoliday.type !== "Sunday"
          ? { name: todayStatusHoliday.name || todayStatusHoliday.reason || "Holiday" }
          : null);
      const leave = approvedLeaves.find((l) => {
        const startKey = toISTDateKey(l.startDate);
        const endKey = toISTDateKey(l.endDate || l.startDate);
        return Boolean(startKey && endKey && dateKey >= startKey && dateKey <= endKey);
      });

      let status = rec?.status || "";
      let detail = "";
      if (status) {
        const ts = rec?.markedAt || rec?.checkInTime || rec?.createdAt;
        detail = ts ? formatPunchTime(ts) : "";
      } else if (leave) {
        status = "Leave";
        detail = leave.leaveType || "Approved Leave";
      } else if (holiday || isSunday) {
        status = "Holiday";
        detail = holiday?.title || holiday?.name || "Sunday";
      }

      cells.push({
        empty: false,
        key: dateKey,
        day,
        dateObj,
        status,
        detail,
        rec,
        leave,
        holiday,
        isToday: dateKey === todayKey,
        isFuture: dateKey > todayKey,
      });
    }
    return cells;
  }, [viewMonth, records, holidays, myLeaves, todayKey, todayStatusHoliday]);

  const monthCounts = useMemo(() => {
    const counts = { Present: 0, Absent: 0, Leave: 0, Late: 0, Holiday: 0 };
    calendarCells.forEach((cell) => {
      if (cell.empty) return;
      if (cell.status === "Present") counts.Present += 1;
      else if (cell.status === "Absent") counts.Absent += 1;
      else if (cell.status === "Leave") counts.Leave += 1;
      else if (cell.status === "Late") counts.Late += 1;
      else if (cell.status === "Holiday") counts.Holiday += 1;
    });
    return counts;
  }, [calendarCells]);

  const changeMonth = (delta) => {
    setViewMonth((prev) => {
      const next = new Date(prev.year, prev.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  };

  const monthTitle = new Intl.DateTimeFormat("en-GB", {
    month: "long",
    year: "numeric",
  }).format(new Date(viewMonth.year, viewMonth.month, 1));

  const handleMarkPresent = async () => {
    if (isTodayHoliday || todayRecord || markingState !== "idle") return;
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
        await fetchAll(viewMonth.year);
      }
    } catch (err) {
      addToast(err.response?.data?.message || "Failed to mark attendance.", "error");
    } finally {
      setMarkingState("idle");
    }
  };

  const handleSubmitLeave = async (e) => {
    e.preventDefault();
    setFormError("");
    if (!leaveForm.startDate || !leaveForm.endDate) {
      setFormError("Please select both start and end dates.");
      return;
    }
    if (leaveForm.startDate > leaveForm.endDate) {
      setFormError("Start date cannot be after end date.");
      return;
    }
    if (!leaveForm.reason.trim()) {
      setFormError("Please enter a reason for your leave request.");
      return;
    }

    setSubmittingLeave(true);
    try {
      const res = await api.post("/leaves", {
        leaveType: leaveForm.leaveType,
        startDate: leaveForm.startDate,
        endDate: leaveForm.endDate,
        reason: leaveForm.reason.trim(),
      });
      if (res.data?.success) {
        addToast("Leave request submitted successfully!", "success");
        window.dispatchEvent(new Event("notification-updated"));
        setApplyOpen(false);
        setLeaveForm({
          leaveType: "Casual Leave",
          startDate: todayKey,
          endDate: todayKey,
          reason: "",
        });
        await fetchAll(viewMonth.year);
      }
    } catch (err) {
      setFormError(err.response?.data?.message || "Failed to submit leave request.");
    } finally {
      setSubmittingLeave(false);
    }
  };

  const handleCancelLeave = async (leaveId) => {
    if (!window.confirm("Cancel this pending leave request?")) return;
    try {
      const res = await api.put(`/leaves/${leaveId}/cancel`, {
        reason: "Cancelled by teacher",
      });
      if (res.data?.success) {
        addToast("Leave request cancelled.", "info");
        await fetchAll(viewMonth.year);
      }
    } catch (err) {
      addToast(err.response?.data?.message || "Failed to cancel leave.", "error");
    }
  };

  const heroContent = (
    <>
      <div className="tp-profile-top">
        <button
          type="button"
          className="tp-frost"
          onClick={() => navigate("/dashboard")}
        >
          <ArrowLeft size={17} aria-hidden="true" />
          <span>My Attendance &amp; Leaves</span>
        </button>
      </div>

      <div className="tp-att-hero">
        <div className="tp-calendar" aria-hidden="true">
          {getSchoolDayNumber(now)}
          <span className="tp-calendar-check">
            {isTodayHoliday && !todayRecord ? (
              <CalendarOff size={15} strokeWidth={2.5} />
            ) : (
              <Check size={16} strokeWidth={3} />
            )}
          </span>
        </div>

        <div className="tp-att-hero-info">
          <p className="tp-att-hero-date">{formatSchoolDate(now)}</p>
          <h1 className="tp-att-hero-status">
            {loading && !todayRecord && !isTodayHoliday
              ? "Checking attendance..."
              : todayRecord
                ? `You're ${todayRecord.status || "Present"}`
                : isTodayHoliday
                  ? `Holiday · ${todayHolidayReason}`
                  : "Attendance not marked"}
          </h1>
        </div>

        <button
          type="button"
          className="tp-mark-btn"
          style={{
            background: todayRecord
              ? "linear-gradient(#189d80, #08775d)"
              : isTodayHoliday
                ? "linear-gradient(#94a3b8, #64748b)"
                : undefined,
            boxShadow: todayRecord
              ? "0 4px #07634e, 0 7px 14px #13856e33"
              : isTodayHoliday
                ? "0 4px #475569, 0 6px 12px #33415526"
                : undefined,
            cursor: isTodayHoliday || todayRecord ? "not-allowed" : undefined,
            opacity: isTodayHoliday && !todayRecord ? 0.92 : undefined,
          }}
          disabled={isTodayHoliday || Boolean(todayRecord) || loading || markingState !== "idle"}
          onClick={handleMarkPresent}
          title={
            isTodayHoliday && !todayRecord
              ? `Attendance marking is disabled (${todayHolidayReason})`
              : undefined
          }
        >
          {markingState !== "idle" ? (
            <>
              <Loader2 size={18} className="animate-spin" aria-hidden="true" />
              <span>{markingState === "locating" ? "Locating..." : "Marking..."}</span>
            </>
          ) : todayRecord ? (
            <>
              <CheckCircle2 size={19} aria-hidden="true" />
              <span>{todayRecord.status || "Present"}</span>
            </>
          ) : isTodayHoliday ? (
            <>
              <CalendarOff size={18} aria-hidden="true" />
              <span>Holiday</span>
            </>
          ) : (
            <>
              <CheckCircle2 size={19} aria-hidden="true" />
              <span>Mark Present</span>
            </>
          )}
        </button>

        <div className="tp-att-ring-wrap">
          <div
            className="tp-att-ring"
            style={{ "--pct": overallRate !== null ? overallRate : 0 }}
          >
            <div className="tp-att-ring-inner">
              {overallRate !== null ? `${overallRate.toFixed(1)}%` : "—"}
            </div>
          </div>
          <span className="tp-att-ring-label">Overall Rate</span>
        </div>
      </div>

      <div className="tp-att-hero-actions">
        <button
          type="button"
          className="tp-att-pill-btn tp-att-pill-btn--dark"
          onClick={() => setRequestsOpen(true)}
        >
          <FolderOpen size={18} aria-hidden="true" />
          <span>My Leave Requests ({myLeaves.length})</span>
        </button>
        <button
          type="button"
          className="tp-att-pill-btn tp-att-pill-btn--light"
          onClick={() => {
            setFormError("");
            setApplyOpen(true);
          }}
        >
          <CalendarPlus size={18} aria-hidden="true" />
          <span>Apply For Leave</span>
        </button>
      </div>
    </>
  );

  return (
    <TeacherShell heroContent={heroContent}>
      {isTodayHoliday && !todayRecord && (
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
              Holiday Mode Active · {todayHolidayReason}
            </strong>
            <span style={{ fontSize: 12, color: "#1f2937" }}>
              School is closed today. Personal attendance marking is disabled.
            </span>
          </div>
        </div>
      )}

      {/* Month Navigator & 5 Status Counters */}
      <section className="tp-att-month-bar" aria-label="Monthly attendance summary">
        <div className="tp-att-month-nav">
          <button
            type="button"
            className="tp-att-arrow"
            aria-label="Previous month"
            onClick={() => changeMonth(-1)}
          >
            <ChevronLeft size={19} aria-hidden="true" />
          </button>
          <h2>{monthTitle}</h2>
          <button
            type="button"
            className="tp-att-arrow"
            aria-label="Next month"
            onClick={() => changeMonth(1)}
          >
            <ChevronRight size={19} aria-hidden="true" />
          </button>
        </div>

        <div className="tp-att-counters">
          <div className="tp-att-counter is-present">
            <strong>{monthCounts.Present}</strong>
            <span>Present</span>
          </div>
          <div className="tp-att-counter is-absent">
            <strong>{monthCounts.Absent}</strong>
            <span>Absent</span>
          </div>
          <div className="tp-att-counter is-leave">
            <strong>{monthCounts.Leave}</strong>
            <span>Leave</span>
          </div>
          <div className="tp-att-counter is-late">
            <strong>{monthCounts.Late}</strong>
            <span>Late</span>
          </div>
          <div className="tp-att-counter is-holiday">
            <strong>{monthCounts.Holiday}</strong>
            <span>Holiday</span>
          </div>
        </div>
      </section>

      {/* Sunday-first Calendar Grid */}
      <section className="tp-cal-panel" aria-label={`${monthTitle} attendance calendar`}>
        <div className="tp-cal-weekdays">
          {WEEKDAYS.map((day) => (
            <div key={day}>{day}</div>
          ))}
        </div>

        {loading ? (
          <CalendarSkeleton />
        ) : (
        <div className="tp-cal-grid">
          {calendarCells.map((cell) => {
            if (cell.empty) {
              return <div key={cell.key} className="tp-cal-cell is-empty" />;
            }
            const statusClass = cell.status
              ? `is-${String(cell.status).toLowerCase()}`
              : "";
            return (
              <button
                key={cell.key}
                type="button"
                className={`tp-cal-cell ${statusClass} ${cell.isToday ? "is-today" : ""}`}
                onClick={() => setSelectedDay(cell)}
              >
                <strong>{cell.day}</strong>
                {cell.status && <span>{cell.status}</span>}
                {cell.detail && cell.status !== "Holiday" && (
                  <small>{cell.detail}</small>
                )}
              </button>
            );
          })}
        </div>
        )}

        <div className="tp-cal-legend" aria-hidden="true">
          <span><i style={{ background: "#10ac84" }} /> Present</span>
          <span><i style={{ background: "#e5484d" }} /> Absent</span>
          <span><i style={{ background: "#eab308" }} /> Leave</span>
          <span><i style={{ background: "#f97316" }} /> Late</span>
          <span><i style={{ background: "#395ed8" }} /> Holiday</span>
        </div>
      </section>

      {/* Day Details Modal (ID 12) */}
      {selectedDay && (
        <div
          className="tp-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedDay(null);
          }}
        >
          <section
            className="tp-dialog tp-dialog--narrow"
            role="dialog"
            aria-modal="true"
            aria-labelledby="tp-day-title"
          >
            <div className="tp-dialog-head">
              <h2 id="tp-day-title" className="tp-dialog-title">
                Attendance Details
              </h2>
              <button
                type="button"
                className="tp-dialog-close"
                aria-label="Close day details"
                onClick={() => setSelectedDay(null)}
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            <span
              className={`tp-leave-pill ${
                selectedDay.status === "Present"
                  ? "is-approved"
                  : selectedDay.status === "Absent"
                    ? "is-rejected"
                    : selectedDay.status === "Leave"
                      ? "is-pending"
                      : "is-cancelled"
              }`}
            >
              {selectedDay.status || (selectedDay.isFuture ? "Upcoming" : "No record")}
            </span>
            <p className="tp-notif-copy" style={{ marginTop: 10 }}>
              <strong>{formatSchoolDate(selectedDay.dateObj)}</strong>
            </p>
            <p className="tp-notif-copy" style={{ marginBottom: 0 }}>
              {selectedDay.leave
                ? `Approved · ${selectedDay.leave.leaveType} · ${selectedDay.leave.reason || "No remarks"}`
                : selectedDay.holiday
                  ? selectedDay.holiday.title || selectedDay.holiday.name || "School holiday"
                  : selectedDay.detail
                    ? `Recorded at ${selectedDay.detail}`
                    : selectedDay.isFuture
                      ? "Future date — no attendance recorded yet."
                      : "No attendance record found for this day."}
            </p>
          </section>
        </div>
      )}

      {/* My Leave Requests Modal (ID 13) */}
      {requestsOpen && (
        <div
          className="tp-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setRequestsOpen(false);
          }}
        >
          <section
            className="tp-dialog tp-dialog--narrow"
            role="dialog"
            aria-modal="true"
            aria-labelledby="tp-leaves-title"
          >
            <div className="tp-dialog-head">
              <h2 id="tp-leaves-title" className="tp-dialog-title">
                My Leave Requests
              </h2>
              <button
                type="button"
                className="tp-dialog-close"
                aria-label="Close leave requests"
                onClick={() => setRequestsOpen(false)}
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            {myLeaves.length === 0 ? (
              <p className="tp-notif-copy">No leave requests submitted yet.</p>
            ) : (
              <div className="tp-leave-list">
                {myLeaves.map((lv) => {
                  const statusLower = String(lv.status || "Pending").toLowerCase();
                  return (
                    <article key={lv._id} className="tp-leave-card">
                      <div className="tp-leave-card-head">
                        <strong>{lv.leaveType || "Leave"}</strong>
                        <span className={`tp-leave-pill is-${statusLower}`}>
                          {lv.status || "Pending"}
                        </span>
                      </div>
                      <p>
                        {formatDisplayDate(lv.startDate)}
                        {lv.endDate && lv.endDate !== lv.startDate
                          ? ` – ${formatDisplayDate(lv.endDate)}`
                          : ""}
                      </p>
                      <p>{lv.reason}</p>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          marginTop: 6,
                        }}
                      >
                        <small style={{ color: "#76809f" }}>
                          Submitted {formatDisplayDate(lv.createdAt)}
                        </small>
                        {statusLower === "pending" && (
                          <button
                            type="button"
                            onClick={() => handleCancelLeave(lv._id)}
                            style={{
                              fontSize: 12,
                              fontWeight: 800,
                              color: "#c43642",
                              background: "none",
                              border: 0,
                              cursor: "pointer",
                            }}
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Apply For Leave Modal (ID 14) */}
      {applyOpen && (
        <div
          className="tp-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setApplyOpen(false);
          }}
        >
          <section
            className="tp-dialog tp-dialog--narrow"
            role="dialog"
            aria-modal="true"
            aria-labelledby="tp-apply-title"
          >
            <div className="tp-dialog-head">
              <h2 id="tp-apply-title" className="tp-dialog-title">
                Apply For Leave
              </h2>
              <button
                type="button"
                className="tp-dialog-close"
                aria-label="Close apply for leave"
                onClick={() => setApplyOpen(false)}
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSubmitLeave}>
              <div className="tp-field">
                <label htmlFor="tp-leave-type">Leave Type</label>
                <select
                  id="tp-leave-type"
                  value={leaveForm.leaveType}
                  onChange={(e) =>
                    setLeaveForm((prev) => ({ ...prev, leaveType: e.target.value }))
                  }
                >
                  {LEAVE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>

              <div className="tp-field-row">
                <div className="tp-field">
                  <label htmlFor="tp-leave-start">From Date</label>
                  <input
                    id="tp-leave-start"
                    type="date"
                    value={leaveForm.startDate}
                    onChange={(e) =>
                      setLeaveForm((prev) => ({ ...prev, startDate: e.target.value }))
                    }
                    required
                  />
                </div>
                <div className="tp-field">
                  <label htmlFor="tp-leave-end">To Date</label>
                  <input
                    id="tp-leave-end"
                    type="date"
                    value={leaveForm.endDate}
                    min={leaveForm.startDate}
                    onChange={(e) =>
                      setLeaveForm((prev) => ({ ...prev, endDate: e.target.value }))
                    }
                    required
                  />
                </div>
              </div>

              <div className="tp-field">
                <label htmlFor="tp-leave-reason">Reason for Leave</label>
                <textarea
                  id="tp-leave-reason"
                  rows={3}
                  placeholder="Enter your reason"
                  value={leaveForm.reason}
                  onChange={(e) =>
                    setLeaveForm((prev) => ({ ...prev, reason: e.target.value }))
                  }
                  required
                />
              </div>

              {formError && (
                <p role="alert" style={{ color: "#b4232c", fontSize: 13, fontWeight: 700, margin: "0 0 10px" }}>
                  {formError}
                </p>
              )}

              <p style={{ fontSize: 12, color: "#616985", margin: "0 0 14px" }}>
                Submitted requests require Administrator approval.
              </p>

              <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
                <button
                  type="button"
                  className="tp-btn-soft"
                  onClick={() => setApplyOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="tp-btn-primary"
                  disabled={submittingLeave}
                >
                  {submittingLeave ? "Submitting..." : "Submit Leave Request"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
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

export default MyAttendance;
