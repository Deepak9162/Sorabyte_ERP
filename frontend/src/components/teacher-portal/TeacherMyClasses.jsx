import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, BookOpen, Clock, Coffee, Users } from "lucide-react";
import api from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import TeacherShell from "./TeacherShell";
import { SCHOOL_TIMEZONE } from "./teacherPortalConfig";

const WEEKDAYS = [
  { key: "Monday", short: "Mon" },
  { key: "Tuesday", short: "Tue" },
  { key: "Wednesday", short: "Wed" },
  { key: "Thursday", short: "Thu" },
  { key: "Friday", short: "Fri" },
  { key: "Saturday", short: "Sat" },
];

const getTodayWeekday = () => {
  const name = new Intl.DateTimeFormat("en-US", {
    timeZone: SCHOOL_TIMEZONE,
    weekday: "long",
  }).format(new Date());
  return WEEKDAYS.some((d) => d.key === name) ? name : "Monday";
};

const pad2 = (n) => String(n).padStart(2, "0");
const BOARD_TONES = ["", "is-green", "is-amber", "is-purple"];

const shortClassCode = (name = "") => {
  const cleaned = String(name)
    .replace(/^class\s*/i, "")
    .trim();
  return cleaned.slice(0, 4) || "C";
};

const parseMinutes = (timeStr = "") => {
  const raw = String(timeStr).trim();
  if (!raw) return 0;
  const ampmMatch = raw.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (ampmMatch) {
    let h = Number(ampmMatch[1]);
    const m = Number(ampmMatch[2]);
    const p = ampmMatch[3].toUpperCase();
    if (p === "PM" && h < 12) h += 12;
    if (p === "AM" && h === 12) h = 0;
    return h * 60 + m;
  }
  const h24Match = raw.match(/^(\d{1,2}):(\d{2})/);
  if (h24Match) {
    return Number(h24Match[1]) * 60 + Number(h24Match[2]);
  }
  return 0;
};

const formatDisplayTime = (timeStr = "") => {
  const raw = String(timeStr).trim();
  if (!raw) return "";
  if (/am|pm/i.test(raw)) return raw.toUpperCase();
  const match = raw.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return raw;
  const h24 = Number(match[1]);
  const m = match[2];
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 || 12;
  return `${pad2(h12)}:${m} ${period}`;
};

const getDurationLabel = (start, end) => {
  const diff = parseMinutes(end) - parseMinutes(start);
  if (diff <= 0) return "";
  return `${diff} minutes`;
};

const readClassesCache = (key) => {
  if (!key) return null;
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const writeClassesCache = (key, value) => {
  if (!key) return;
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
};

const ClassesSkeleton = () => (
  <div className="space-y-3 animate-pulse" aria-busy="true" aria-label="Loading timetable">
    {Array.from({ length: 4 }).map((_, idx) => (
      <div key={`cls-sk-${idx}`} className="flex items-start gap-3">
        <div className="h-10 w-10 rounded-full bg-slate-200 shrink-0 mt-1" />
        <div className="flex-1 rounded-2xl border border-slate-100 bg-white p-4 space-y-2.5">
          <div className="flex justify-between gap-3">
            <div className="h-4 w-1/3 rounded bg-slate-200" />
            <div className="h-5 w-24 rounded-full bg-slate-100" />
          </div>
          <div className="h-3.5 w-1/2 rounded bg-slate-100" />
          <div className="h-3 w-1/4 rounded bg-slate-100" />
        </div>
      </div>
    ))}
  </div>
);

const TeacherMyClasses = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const userId = user?.id || user?._id || "";
  const cacheKey = userId ? `tp_my_classes:${userId}` : "";
  const cached = readClassesCache(cacheKey);

  const todayKey = useMemo(() => getTodayWeekday(), []);
  const [selectedDay, setSelectedDay] = useState(todayKey);
  const [assignedClasses, setAssignedClasses] = useState(() =>
    Array.isArray(cached?.assignedClasses) ? cached.assignedClasses : []
  );
  const [classTeacherIds, setClassTeacherIds] = useState(() =>
    new Set(Array.isArray(cached?.classTeacherIds) ? cached.classTeacherIds : [])
  );
  const [totalStudents, setTotalStudents] = useState(() =>
    Number(cached?.totalStudents || 0)
  );
  const [entries, setEntries] = useState(() =>
    Array.isArray(cached?.entries) ? cached.entries : []
  );
  const [loading, setLoading] = useState(() => !cached);

  useEffect(() => {
    let active = true;
    const loadData = async () => {
      const existing = readClassesCache(cacheKey);
      if (existing) {
        setLoading(false);
      } else {
        setLoading(true);
      }
      const [statsRes, assignedRes] = await Promise.allSettled([
        api.get("/teachers/dashboard/stats"),
        api.get("/timetable/teacher/assigned-classes"),
      ]);

      if (!active) return;

      let ctSet = new Set();
      let classList = [];
      let nextTotalStudents = 0;
      if (statsRes.status === "fulfilled" && statsRes.value?.data?.success) {
        const payload = statsRes.value.data.data || {};
        ctSet = new Set(
          (payload.classTeacherOf || []).map((c) => String(c.id || c._id)),
        );
        setClassTeacherIds(ctSet);
        nextTotalStudents = Number(payload.totalStudents || 0);
        setTotalStudents(nextTotalStudents);
        if (Array.isArray(payload.assignedClasses))
          classList = payload.assignedClasses;
      }

      if (
        assignedRes.status === "fulfilled" &&
        assignedRes.value?.data?.success
      ) {
        const raw = Array.isArray(assignedRes.value.data.data)
          ? assignedRes.value.data.data
          : [];
        if (raw.length > 0) {
          const countMap = new Map(
            classList.map((c) => [String(c.id || c._id), c.studentCount]),
          );
          classList = raw.map((c) => ({
            id: c._id || c.id,
            name: c.name,
            section: c.section || "",
            studentCount:
              countMap.get(String(c._id || c.id)) ?? c.students?.length ?? 0,
          }));
        }
      }

      setAssignedClasses(classList);

      // Load published timetables; backend already filters to this teacher's slots + Breaks
      const ttResults = await Promise.allSettled(
        classList.map((c) => api.get(`/timetable/class/${c.id}`)),
      );
      if (!active) return;

      const collected = [];
      const seenBreaks = new Set();

      ttResults.forEach((result, idx) => {
        if (result.status !== "fulfilled" || !result.value?.data?.success)
          return;
        const cls = classList[idx];
        const tt = result.value.data.data;

        // Actual backend schema: { weeklySchedule: [{ day, slots: [...] }] }
        if (Array.isArray(tt?.weeklySchedule)) {
          tt.weeklySchedule.forEach((dayBlock) => {
            const dayName = dayBlock?.day || "";
            const slots = Array.isArray(dayBlock?.slots) ? dayBlock.slots : [];
            slots.forEach((slot) => {
              const slotType = String(slot.type || "Lecture");
              const startTime = slot.startTime || "";
              const endTime = slot.endTime || "";

              if (slotType.toLowerCase() === "break") {
                const breakKey = `${dayName.toLowerCase()}-${startTime}-${endTime}`;
                if (seenBreaks.has(breakKey)) return;
                seenBreaks.add(breakKey);
                collected.push({
                  id: `break-${breakKey}`,
                  type: "Break",
                  day: dayName,
                  label: slot.label || slot.title || "Lunch Break",
                  startTime,
                  endTime,
                });
                return;
              }

              if (slotType.toLowerCase() === "free") {
                collected.push({
                  id: slot._id || `free-${cls.id}-${dayName}-${startTime}`,
                  type: "Free",
                  day: dayName,
                  label: "Free Period",
                  startTime,
                  endTime,
                });
                return;
              }

              collected.push({
                id: slot._id || `${cls.id}-${dayName}-${startTime}`,
                type: "Lecture",
                classId: cls.id,
                className: tt?.class?.name || cls.name,
                studentCount: cls.studentCount || 0,
                isClassTeacher: ctSet.has(String(cls.id)),
                day: dayName,
                subject: slot.subject?.name || slot.subjectName || slot.subject || "Subject",
                startTime,
                endTime,
              });
            });
          });
        }
      });

      setEntries(collected);
      writeClassesCache(cacheKey, {
        assignedClasses: classList,
        classTeacherIds: Array.from(ctSet),
        totalStudents: nextTotalStudents,
        entries: collected,
      });
      setLoading(false);
    };
    loadData();
    return () => {
      active = false;
    };
  }, [cacheKey]);

  const dayTimeline = useMemo(() => {
    const matched = entries.filter(
      (item) => String(item.day).toLowerCase() === selectedDay.toLowerCase(),
    );
    matched.sort((a, b) => parseMinutes(a.startTime) - parseMinutes(b.startTime));

    const result = [];
    let periodNum = 0;
    for (const item of matched) {
      if (item.type === "Break") {
        result.push({ ...item, periodNumber: null });
      } else {
        periodNum += 1;
        result.push({ ...item, periodNumber: periodNum });
      }
    }
    return result;
  }, [entries, selectedDay]);

  const teachingCount = useMemo(
    () => dayTimeline.filter((i) => i.type === "Lecture").length,
    [dayTimeline]
  );

  const heroContent = (
    <>
      <div className="tp-profile-top">
        <button
          type="button"
          className="tp-frost"
          onClick={() => navigate("/dashboard")}
        >
          <ArrowLeft size={17} aria-hidden="true" />
          <span>My Classes</span>
        </button>
      </div>
      <div className="tp-hero-stats">
        <div className="tp-hero-stat">
          <strong>{pad2(assignedClasses.length)}</strong>
          <span>Assigned Classes</span>
        </div>
        <div className="tp-hero-stat">
          <strong>{totalStudents}</strong>
          <span>Total Students</span>
        </div>
      </div>
    </>
  );

  return (
    <TeacherShell heroContent={heroContent}>
      <div className="tp-week-bar" role="tablist" aria-label="Select weekday">
        {WEEKDAYS.map((day) => (
          <button
            key={day.key}
            type="button"
            role="tab"
            aria-selected={selectedDay === day.key}
            className={`tp-week-btn ${selectedDay === day.key ? "is-active" : ""} ${
              todayKey === day.key ? "is-today" : ""
            }`}
            onClick={() => setSelectedDay(day.key)}
          >
            {day.short}
          </button>
        ))}
      </div>

      <div className="tp-mc-head">
        <h2>{selectedDay}&apos;s Classes</h2>
        <span>
          {teachingCount} {teachingCount === 1 ? "Teaching Period" : "Teaching Periods"}
        </span>
      </div>

      {loading ? (
        <ClassesSkeleton />
      ) : dayTimeline.length > 0 ? (
        <div className="tp-timeline">
          {dayTimeline.map((item, idx) => {
            const startLabel = formatDisplayTime(item.startTime);
            const endLabel = formatDisplayTime(item.endTime);
            const timeRange =
              startLabel && endLabel ? `${startLabel} – ${endLabel}` : startLabel || endLabel;
            const duration = getDurationLabel(item.startTime, item.endTime);

            if (item.type === "Break") {
              return (
                <div key={item.id || idx} className="tp-period-row">
                  <div className="tp-period-rail">
                    <span className="tp-period-num is-break" aria-hidden="true">
                      <Coffee size={17} />
                    </span>
                  </div>
                  <article className="tp-pause-card is-break">
                    <div className="tp-pause-left">
                      <span className="tp-pause-icon" aria-hidden="true">
                        <Coffee size={24} />
                      </span>
                      <div className="tp-pause-info">
                        <strong>{item.label}</strong>
                        <p>
                          {duration ? `${duration} · ` : ""}Relax &amp; recharge
                        </p>
                      </div>
                    </div>
                    {timeRange && (
                      <span className="tp-pause-time">
                        <Clock size={14} aria-hidden="true" />
                        {timeRange}
                      </span>
                    )}
                  </article>
                </div>
              );
            }

            if (item.type === "Free") {
              return (
                <div key={item.id || idx} className="tp-period-row">
                  <div className="tp-period-rail">
                    <small>Period</small>
                    <span className="tp-period-num">{pad2(item.periodNumber)}</span>
                  </div>
                  <article className="tp-pause-card is-free">
                    <div className="tp-pause-left">
                      <span className="tp-pause-icon" aria-hidden="true">
                        <BookOpen size={22} />
                      </span>
                      <div className="tp-pause-info">
                        <strong>Free Period</strong>
                        <p>
                          {duration ? `${duration} · ` : ""}No class assigned
                        </p>
                      </div>
                    </div>
                    {timeRange && (
                      <span className="tp-pause-time">
                        <Clock size={14} aria-hidden="true" />
                        {timeRange}
                      </span>
                    )}
                  </article>
                </div>
              );
            }

            return (
              <div key={item.id || idx} className="tp-period-row">
                <div className="tp-period-rail">
                  <small>Period</small>
                  <span className="tp-period-num">{pad2(item.periodNumber)}</span>
                </div>
                <article className="tp-period-card">
                  <div className={`tp-board-icon ${BOARD_TONES[idx % BOARD_TONES.length]}`}>
                    {shortClassCode(item.className)}
                  </div>
                  <div className="tp-period-main">
                    <strong>
                      {/^class\b/i.test(String(item.className))
                        ? item.className
                        : `Class ${item.className}`}
                    </strong>
                    <p>{item.subject}</p>
                    <span
                      className={`tp-role-chip ${item.isClassTeacher ? "is-ct" : "is-st"}`}
                    >
                      {item.isClassTeacher ? "Class Teacher" : "Subject Teacher"}
                    </span>
                  </div>
                  <div className="tp-period-meta">
                    {timeRange && (
                      <span>
                        <Clock size={14} aria-hidden="true" />
                        {timeRange}
                      </span>
                    )}
                    <span>
                      <Users size={14} aria-hidden="true" />
                      {item.studentCount} Students
                    </span>
                  </div>
                </article>
              </div>
            );
          })}
        </div>
      ) : assignedClasses.length > 0 ? (
        <div className="tp-panel">
          <h3 style={{ fontSize: 16, fontWeight: 800, margin: "0 0 6px" }}>
            No scheduled periods for {selectedDay}
          </h3>
          <p className="tp-notif-copy" style={{ marginBottom: 14 }}>
            Your assigned classes are listed below. Contact Admin if the timetable has not been published yet for {selectedDay}.
          </p>
          <div className="tp-classes-row">
            {assignedClasses.map((cls) => {
              const isCt = classTeacherIds.has(String(cls.id));
              return (
                <button
                  key={cls.id}
                  type="button"
                  className={`tp-class-tile ${isCt ? "is-ct" : ""}`}
                  style={{ cursor: "pointer" }}
                  onClick={() =>
                    navigate("/teacher/students", {
                      state: { classId: cls.id },
                    })
                  }
                >
                  <strong>
                    {/^class\b/i.test(String(cls.name))
                      ? cls.name
                      : `Class ${cls.name}`}
                  </strong>
                  <span>{isCt ? "Class Teacher" : "Subject Teacher"}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="tp-panel">
          <p className="tp-notif-copy" style={{ margin: 0 }}>
            No classes are currently assigned to your account.
          </p>
        </div>
      )}
    </TeacherShell>
  );
};

export default TeacherMyClasses;
