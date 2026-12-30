import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  CalendarOff,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileDown,
  FileSpreadsheet,
  Search,
  Users,
  X,
} from "lucide-react";
import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import api from "../../services/api";
import { getHolidays } from "../../services/holidayApi";
import { isDayHoliday as checkIsDayHoliday, isSunday as checkIsSunday } from "../../utils/holidayUtils";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import TeacherShell from "./TeacherShell";
import { SCHOOL_TIMEZONE, formatSchoolDate } from "./teacherPortalConfig";

const getIndiaDateKey = (date = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: SCHOOL_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);

const getInitials = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("") || "S";

const STATUS_OPTIONS = [
  { key: "present", short: "P", label: "Present" },
  { key: "absent", short: "A", label: "Absent" },
  { key: "leave", short: "L", label: "Leave" },
  { key: "late", short: "T", label: "Late" },
];

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const WEEKDAY_SHORT = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

const toDayCode = (rawStatus) => {
  const s = String(rawStatus || "").toLowerCase();
  if (s === "present") return "P";
  if (s === "absent") return "A";
  if (s === "leave") return "L";
  if (s === "late") return "T";
  if (s === "holiday") return "H";
  return "-";
};

const readAttCache = (key) => {
  if (!key) return null;
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const writeAttCache = (key, value) => {
  if (!key) return;
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
};

const removeAttCache = (key) => {
  if (!key) return;
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
};

const RosterSkeleton = () => (
  <div className="space-y-3 p-2 animate-pulse" aria-busy="true" aria-label="Loading class roster">
    {Array.from({ length: 6 }).map((_, idx) => (
      <div
        key={`sk-row-${idx}`}
        className="flex items-center justify-between gap-4 rounded-xl border border-slate-100 bg-slate-50/70 px-4 py-3"
      >
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className="h-7 w-7 rounded-lg bg-slate-200 shrink-0" />
          <div className="h-10 w-10 rounded-full bg-slate-200 shrink-0" />
          <div className="space-y-1.5 flex-1 max-w-[200px]">
            <div className="h-3.5 w-3/4 rounded bg-slate-200" />
            <div className="h-2.5 w-1/2 rounded bg-slate-200/80" />
          </div>
        </div>
        <div className="hidden sm:block h-6 w-20 rounded-full bg-slate-200" />
        <div className="flex gap-1.5 shrink-0">
          <div className="h-9 w-9 rounded-xl bg-slate-200" />
          <div className="h-9 w-9 rounded-xl bg-slate-200" />
          <div className="h-9 w-9 rounded-xl bg-slate-200" />
          <div className="h-9 w-9 rounded-xl bg-slate-200" />
        </div>
      </div>
    ))}
  </div>
);

const HistorySkeleton = () => (
  <div className="space-y-2.5 p-2 animate-pulse" aria-busy="true" aria-label="Loading monthly history">
    <div className="h-9 w-full rounded-lg bg-slate-200/80" />
    {Array.from({ length: 6 }).map((_, idx) => (
      <div key={`sk-hist-${idx}`} className="flex items-center gap-2">
        <div className="h-10 w-40 rounded-lg bg-slate-200 shrink-0" />
        <div className="h-10 flex-1 rounded-lg bg-slate-100" />
        <div className="h-10 w-24 rounded-lg bg-slate-200 shrink-0" />
      </div>
    ))}
  </div>
);

const TeacherClassAttendance = () => {
  const { user } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [now] = useState(() => new Date());
  const todayKey = useMemo(() => getIndiaDateKey(now), [now]);
  const userId = user?.id || user?._id || "";
  const classesCacheKey = userId ? `tp_att_classes:${userId}` : "";
  const initialClasses = readAttCache(classesCacheKey);
  const initialClassId = (() => {
    const list = Array.isArray(initialClasses) ? initialClasses : [];
    const requested = location.state?.classId;
    const found = list.find((c) => String(c._id) === String(requested));
    return found?._id || list[0]?._id || "";
  })();
  const initialRoster = initialClassId
    ? readAttCache(`tp_att_roster:${userId}:${initialClassId}:${todayKey}`)
    : null;

  const [activeTab, setActiveTab] = useState("daily"); // daily | history
  const [classes, setClasses] = useState(() =>
    Array.isArray(initialClasses) ? initialClasses : []
  );
  const [selectedClass, setSelectedClass] = useState(initialClassId);
  const [selectedDate, setSelectedDate] = useState(todayKey);

  const [students, setStudents] = useState(() =>
    Array.isArray(initialRoster?.students) ? initialRoster.students : []
  );
  const [attendanceMap, setAttendanceMap] = useState(() =>
    initialRoster?.attendanceMap && typeof initialRoster.attendanceMap === "object"
      ? initialRoster.attendanceMap
      : {}
  );
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    initialRoster?.savedSnapshot && typeof initialRoster.savedSnapshot === "object"
      ? initialRoster.savedSnapshot
      : {}
  );
  const [isMarked, setIsMarked] = useState(() => Boolean(initialRoster?.isMarked));
  const [isEditing, setIsEditing] = useState(() =>
    initialRoster ? !initialRoster.isMarked : false
  );
  const [loading, setLoading] = useState(() => !initialRoster);
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [selectedDateHoliday, setSelectedDateHoliday] = useState(() => {
    const [y, m, d] = todayKey.split("-").map(Number);
    const isSun = checkIsSunday(d, m, y);
    return { isHoliday: isSun, name: isSun ? "Sunday" : "" };
  });

  // History tab state
  const [historyMonth, setHistoryMonth] = useState(() => now.getMonth() + 1);
  const [historyYear, setHistoryYear] = useState(() => now.getFullYear());
  const [historySearch, setHistorySearch] = useState("");
  const [historyData, setHistoryData] = useState([]);
  const [historyHolidays, setHistoryHolidays] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Load authorized class(es) where this teacher is Class Teacher
  useEffect(() => {
    let active = true;
    const loadClasses = async () => {
      try {
        const res = await api.get("/teachers/my-class");
        if (!active) return;
        const list = Array.isArray(res.data?.data) ? res.data.data : [];
        setClasses(list);
        writeAttCache(classesCacheKey, list);
        const requested = location.state?.classId;
        const found = list.find((c) => String(c._id) === String(requested));
        const nextId = found?._id || list[0]?._id || "";
        setSelectedClass((prev) => (prev === nextId ? prev : nextId));
      } catch {
        if (active && !readAttCache(classesCacheKey)) setClasses([]);
      }
    };
    loadClasses();
    return () => {
      active = false;
    };
  }, [location.state?.classId, classesCacheKey]);

  const loadRoster = useCallback(async (classId, dateKey) => {
    if (!classId) {
      setStudents([]);
      setLoading(false);
      return;
    }
    const cacheKey = userId ? `tp_att_roster:${userId}:${classId}:${dateKey}` : "";
    const draftKey = userId ? `tp_att_draft:${userId}:${classId}:${dateKey}` : "";
    const cached = readAttCache(cacheKey);
    const savedDraft = readAttCache(draftKey);
    if (cached && Array.isArray(cached.students)) {
      setStudents(cached.students);
      setAttendanceMap(
        savedDraft && typeof savedDraft === "object"
          ? { ...(cached.attendanceMap || {}), ...savedDraft }
          : cached.attendanceMap || {}
      );
      setSavedSnapshot(cached.savedSnapshot || {});
      setIsMarked(Boolean(cached.isMarked));
      setIsEditing(savedDraft ? true : !cached.isMarked);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const [studRes, attRes] = await Promise.all([
        api.get(`/admin/classes/${classId}/students?date=${encodeURIComponent(dateKey)}`),
        api.get("/attendance", { params: { classId, date: dateKey } }),
      ]);

      const fetched = Array.isArray(studRes.data?.data) ? studRes.data.data : [];
      setStudents(fetched);

      const raw = attRes.data?.data;
      const records = Array.isArray(raw) ? raw : raw?.records || [];
      const activeDraft = readAttCache(draftKey);
      const hasDraft = Boolean(
        activeDraft && typeof activeDraft === "object" && Object.keys(activeDraft).length > 0
      );

      if (records.length > 0) {
        const nextMap = {};
        records.forEach((entry) => {
          const sid = entry?.student?._id || entry?.student;
          if (sid) nextMap[String(sid)] = String(entry.status || "present").toLowerCase();
        });
        const mergedMap = hasDraft ? { ...nextMap, ...activeDraft } : nextMap;
        setAttendanceMap(mergedMap);
        setSavedSnapshot(nextMap);
        setIsMarked(true);
        setIsEditing(hasDraft);
        writeAttCache(cacheKey, {
          students: fetched,
          attendanceMap: nextMap,
          savedSnapshot: nextMap,
          isMarked: true,
        });
      } else {
        const initial = {};
        fetched.forEach((s) => {
          if (s.status && s.status !== "Active") return;
          initial[String(s._id)] = "present";
        });
        const mergedMap = hasDraft ? { ...initial, ...activeDraft } : initial;
        setAttendanceMap(mergedMap);
        setSavedSnapshot({});
        setIsMarked(false);
        setIsEditing(true);
        writeAttCache(cacheKey, {
          students: fetched,
          attendanceMap: initial,
          savedSnapshot: {},
          isMarked: false,
        });
      }
    } catch (err) {
      if (!cached) {
        addToast(err.response?.data?.message || "Failed to load class roster.", "error");
      }
    } finally {
      setLoading(false);
    }
  }, [addToast, userId]);

  // Check if the selected date is a Sunday or active holiday for Students
  useEffect(() => {
    let active = true;
    const checkHoliday = async () => {
      const parts = String(selectedDate || "").split("-").map(Number);
      const isSun = parts.length === 3 && checkIsSunday(parts[2], parts[1], parts[0]);
      try {
        const res = await api.get("/holidays/status", {
          params: { date: selectedDate, applicableTo: "Students" },
        });
        if (!active) return;
        const h = res.data?.data || {};
        const isHol = Boolean(h.isHoliday || h.isWorkingDay === false || isSun);
        const name = h.name || h.reason || (isSun ? "Sunday" : "Holiday");
        setSelectedDateHoliday({ isHoliday: isHol, name: isHol ? name : "" });
        if (isHol) {
          setIsEditing(false);
          setConfirmOpen(false);
        }
      } catch {
        if (!active) return;
        setSelectedDateHoliday({ isHoliday: isSun, name: isSun ? "Sunday" : "" });
        if (isSun) {
          setIsEditing(false);
          setConfirmOpen(false);
        }
      }
    };
    if (selectedDate) {
      checkHoliday();
    }
    return () => {
      active = false;
    };
  }, [selectedDate]);

  useEffect(() => {
    if (selectedClass && activeTab === "daily") {
      loadRoster(selectedClass, selectedDate);
    }
  }, [selectedClass, selectedDate, activeTab, loadRoster]);

  useEffect(() => {
    if (!selectedClass || activeTab !== "history") return undefined;
    let active = true;
    const loadHistory = async () => {
      const histCacheKey = userId
        ? `tp_att_hist:${userId}:${selectedClass}:${historyYear}-${historyMonth}`
        : "";
      const cachedHist = readAttCache(histCacheKey);
      if (cachedHist && Array.isArray(cachedHist.historyData)) {
        setHistoryData(cachedHist.historyData);
        setHistoryHolidays(Array.isArray(cachedHist.historyHolidays) ? cachedHist.historyHolidays : []);
        setHistoryLoading(false);
      } else {
        setHistoryLoading(true);
      }
      try {
        const [attRes, holData] = await Promise.allSettled([
          api.get("/attendance/student/monthly", {
            params: {
              classId: selectedClass,
              month: historyMonth,
              year: historyYear,
            },
          }),
          getHolidays({ year: historyYear, applicableTo: "Students" }),
        ]);
        if (!active) return;
        const nextRows =
          attRes.status === "fulfilled" && attRes.value?.data?.success && Array.isArray(attRes.value.data.data)
            ? attRes.value.data.data
            : [];
        const nextHolidays =
          holData.status === "fulfilled" && Array.isArray(holData.value)
            ? holData.value
            : [];
        setHistoryData(nextRows);
        setHistoryHolidays(nextHolidays);
        writeAttCache(histCacheKey, {
          historyData: nextRows,
          historyHolidays: nextHolidays,
        });
      } catch {
        if (active && !cachedHist) {
          setHistoryData([]);
          setHistoryHolidays([]);
        }
      } finally {
        if (active) setHistoryLoading(false);
      }
    };
    loadHistory();
    return () => {
      active = false;
    };
  }, [selectedClass, historyMonth, historyYear, activeTab, userId]);

  const activeStudents = useMemo(
    () => students.filter((s) => !s.status || s.status === "Active"),
    [students]
  );
  const inactiveCount = students.length - activeStudents.length;

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        String(s.fullName || "").toLowerCase().includes(q) ||
        String(s.rollNumber || "").toLowerCase().includes(q) ||
        String(s.admissionNumber || s.studentId || "").toLowerCase().includes(q)
    );
  }, [students, searchQuery]);

  const counts = useMemo(() => {
    const tally = { present: 0, absent: 0, leave: 0, late: 0 };
    activeStudents.forEach((s) => {
      const val = attendanceMap[String(s._id)] || "";
      if (tally[val] !== undefined) tally[val] += 1;
    });
    return tally;
  }, [activeStudents, attendanceMap]);

  const markedCount = counts.present + counts.absent + counts.leave + counts.late;
  const progressPct = activeStudents.length
    ? Math.round((markedCount / activeStudents.length) * 100)
    : 0;

  const isDirty = useMemo(() => {
    if (!isMarked) return true;
    return activeStudents.some(
      (s) => attendanceMap[String(s._id)] !== savedSnapshot[String(s._id)]
    );
  }, [isMarked, activeStudents, attendanceMap, savedSnapshot]);

  const isHolidayLocked = Boolean(selectedDateHoliday?.isHoliday);
  const holidayReasonLabel = selectedDateHoliday?.name || "Holiday";

  const setStudentStatus = (studentId, statusKey) => {
    if (isHolidayLocked) {
      addToast(`Attendance marking is disabled (${holidayReasonLabel}).`, "info");
      return;
    }
    if (isMarked && !isEditing) return;
    setAttendanceMap((prev) => {
      const next = { ...prev, [String(studentId)]: statusKey };
      if (userId && selectedClass && selectedDate) {
        writeAttCache(`tp_att_draft:${userId}:${selectedClass}:${selectedDate}`, next);
      }
      return next;
    });
  };

  const handleMarkAllPresent = () => {
    if (isHolidayLocked) {
      addToast(`Attendance marking is disabled (${holidayReasonLabel}).`, "info");
      return;
    }
    if (isMarked && !isEditing) return;
    const next = { ...attendanceMap };
    activeStudents.forEach((s) => {
      next[String(s._id)] = "present";
    });
    setAttendanceMap(next);
    if (userId && selectedClass && selectedDate) {
      writeAttCache(`tp_att_draft:${userId}:${selectedClass}:${selectedDate}`, next);
    }
  };

  const handleSave = async () => {
    if (isHolidayLocked) {
      setConfirmOpen(false);
      addToast(`Cannot mark attendance on ${holidayReasonLabel}. School is closed.`, "error");
      return;
    }
    if (!selectedClass || saving) return;
    setSaving(true);
    try {
      const payload = activeStudents.map((s) => {
        const raw = attendanceMap[String(s._id)] || "present";
        return {
          studentId: s._id,
          status: raw.charAt(0).toUpperCase() + raw.slice(1),
        };
      });
      const res = await api.post("/attendance", {
        classId: selectedClass,
        date: selectedDate,
        attendanceData: payload,
      });
      if (res.data?.success) {
        const draftKey = userId ? `tp_att_draft:${userId}:${selectedClass}:${selectedDate}` : "";
        const cacheKey = userId ? `tp_att_roster:${userId}:${selectedClass}:${selectedDate}` : "";
        removeAttCache(draftKey);
        writeAttCache(cacheKey, {
          students,
          attendanceMap: { ...attendanceMap },
          savedSnapshot: { ...attendanceMap },
          isMarked: true,
        });
        setIsMarked(true);
        setIsEditing(false);
        setSavedSnapshot({ ...attendanceMap });
        setConfirmOpen(false);
        addToast(
          isMarked ? "Attendance updated successfully." : "Attendance saved successfully.",
          "success"
        );
      }
    } catch (err) {
      addToast(err.response?.data?.message || "Failed to save attendance.", "error");
    } finally {
      setSaving(false);
    }
  };

  const currentClassObj = classes.find((c) => String(c._id) === String(selectedClass));

  const historyDays = useMemo(() => {
    const daysInMonth = new Date(historyYear, historyMonth, 0).getDate();
    const list = [];
    for (let day = 1; day <= daysInMonth; day += 1) {
      const dateObj = new Date(historyYear, historyMonth - 1, day);
      const dateKey = `${historyYear}-${String(historyMonth).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const isHoliday = checkIsDayHoliday(day, historyMonth, historyYear, "Students", historyHolidays);
      list.push({
        day,
        weekday: WEEKDAY_SHORT[dateObj.getDay()],
        dateKey,
        isToday: dateKey === todayKey,
        isHoliday,
      });
    }
    return list;
  }, [historyMonth, historyYear, historyHolidays, todayKey]);

  const normalizedHistoryRows = useMemo(() => {
    return historyData.map((row) => {
      const s = row.student || row;
      const daily = row.attendance || {};
      let p = 0;
      let a = 0;
      let l = 0;
      let t = 0;
      const dayCodes = historyDays.map((d) => {
        const raw = daily[d.day] ?? daily[String(d.day)] ?? "";
        const code = raw ? toDayCode(raw) : d.isHoliday ? "H" : "-";
        if (code === "P") p += 1;
        else if (code === "A") a += 1;
        else if (code === "L") l += 1;
        else if (code === "T") t += 1;
        return { day: d.day, code, isToday: d.isToday };
      });
      return {
        id: s._id || s.studentId,
        fullName: s.fullName || s.studentName || s.name || "—",
        rollNumber: s.rollNumber || s.rollNo || "—",
        admissionNumber: s.admissionNumber || s.studentId || "",
        dayCodes,
        totals: { p, a, l, t },
      };
    });
  }, [historyData, historyDays]);

  const filteredHistoryRows = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return normalizedHistoryRows;
    return normalizedHistoryRows.filter(
      (r) =>
        String(r.fullName).toLowerCase().includes(q) ||
        String(r.rollNumber).toLowerCase().includes(q) ||
        String(r.admissionNumber).toLowerCase().includes(q)
    );
  }, [normalizedHistoryRows, historySearch]);

  const exportHistoryExcel = () => {
    if (!normalizedHistoryRows.length) return;
    const className = currentClassObj?.name || "Class";
    const monthLabel = MONTH_NAMES[historyMonth - 1];
    // Always export the entire permitted class (not filtered subset)
    const rows = normalizedHistoryRows.map((row) => {
      const out = {
        Roll: row.rollNumber,
        "Student Name": row.fullName,
        "Admission No": row.admissionNumber,
      };
      row.dayCodes.forEach((d) => {
        out[String(d.day)] = d.code;
      });
      out.Present = row.totals.p;
      out.Absent = row.totals.a;
      out.Leave = row.totals.l;
      out.Late = row.totals.t;
      return out;
    });
    const sheet = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, `${monthLabel} ${historyYear}`.slice(0, 31));
    XLSX.writeFile(wb, `Attendance_${className.replace(/\s+/g, "_")}_${monthLabel}_${historyYear}.xlsx`);
    addToast(`Exported full ${className} register to Excel.`, "success");
  };

  const exportHistoryPdf = () => {
    if (!normalizedHistoryRows.length) return;
    const className = currentClassObj?.name || "Class";
    const monthLabel = MONTH_NAMES[historyMonth - 1];
    const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
    doc.setFontSize(14);
    doc.text(`Sorabyte Public School — Monthly Attendance (${className})`, 28, 32);
    doc.setFontSize(10);
    doc.text(`${monthLabel} ${historyYear} · Full class register (${normalizedHistoryRows.length} students)`, 28, 48);

    const startX = 28;
    let y = 70;
    const nameW = 128;
    const ratioW = 72;
    const availW = doc.internal.pageSize.getWidth() - 56 - nameW - ratioW;
    const colW = availW / historyDays.length;

    doc.setFontSize(7);
    doc.setFont("helvetica", "bold");
    doc.text("Student (Roll)", startX, y);
    historyDays.forEach((d, idx) => {
      doc.text(String(d.day), startX + nameW + idx * colW + colW / 2, y, { align: "center" });
    });
    doc.text("P/A/L/T", startX + nameW + availW + ratioW / 2, y, { align: "center" });

    y += 12;
    doc.setFont("helvetica", "normal");
    normalizedHistoryRows.forEach((row) => {
      if (y > doc.internal.pageSize.getHeight() - 32) {
        doc.addPage();
        y = 40;
      }
      doc.text(`${row.rollNumber}. ${row.fullName}`.slice(0, 26), startX, y);
      row.dayCodes.forEach((d, idx) => {
        doc.text(d.code, startX + nameW + idx * colW + colW / 2, y, { align: "center" });
      });
      doc.text(
        `${row.totals.p}/${row.totals.a}/${row.totals.l}/${row.totals.t}`,
        startX + nameW + availW + ratioW / 2,
        y,
        { align: "center" }
      );
      y += 13;
    });

    doc.save(`Attendance_${className.replace(/\s+/g, "_")}_${monthLabel}_${historyYear}.pdf`);
    addToast(`Exported full ${className} register to PDF.`, "success");
  };

  const yearOptions = [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1];

  const heroContent = (
    <>
      <div className="tp-profile-top">
        <button
          type="button"
          className="tp-frost"
          onClick={() => navigate("/dashboard")}
        >
          <ArrowLeft size={17} aria-hidden="true" />
          <span>Student Attendance</span>
        </button>
      </div>
      <div className="tp-sa-hero">
        <div className="tp-sa-hero-icon" aria-hidden="true">
          <ClipboardCheck size={32} />
        </div>
        <div className="tp-greet-text">
          <p className="tp-att-hero-date">{formatSchoolDate(new Date(selectedDate))}</p>
          <h1 className="tp-hero-name" style={{ fontSize: 30, margin: "2px 0 4px" }}>
            {currentClassObj ? `My Class — ${currentClassObj.name}` : "Student Attendance"}
          </h1>
          <p className="tp-hero-role">
            <span>{user?.name || "Teacher"}</span>
            <i aria-hidden="true" />
            <span>Class Teacher</span>
          </p>
        </div>
        <span className={`tp-sa-status-badge ${isHolidayLocked ? "is-saved" : isMarked && !isEditing ? "is-saved" : ""}`}>
          {isHolidayLocked
            ? `Holiday · ${holidayReasonLabel}`
            : isMarked && !isEditing
              ? "Submitted"
              : isEditing
                ? "Editing"
                : "Not submitted"}
        </span>
      </div>
    </>
  );

  return (
    <TeacherShell heroContent={heroContent}>
      {classes.length === 0 ? (
        <div className="tp-panel">
          <h2 className="tp-panel-title">No Class Teacher Assignment</h2>
          <p className="tp-notif-copy" style={{ marginTop: 8, marginBottom: 0 }}>
            Only the assigned Class Teacher can mark or edit daily student attendance for a class.
          </p>
        </div>
      ) : (
        <>
          {/* Two Tabs */}
          <div className="tp-sa-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "daily"}
              className={`tp-sa-tab ${activeTab === "daily" ? "is-active" : ""}`}
              onClick={() => setActiveTab("daily")}
            >
              <Users size={17} aria-hidden="true" />
              <span>Mark Students</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "history"}
              className={`tp-sa-tab ${activeTab === "history" ? "is-active" : ""}`}
              onClick={() => setActiveTab("history")}
            >
              <Clock size={17} aria-hidden="true" />
              <span>Student History</span>
            </button>
          </div>

          {activeTab === "daily" ? (
            <>
              {/* 5 Summary Counters */}
              <div className="tp-sa-counters">
                <div className="tp-sa-counter is-cap">
                  <strong>{students.length}</strong>
                  <span>Capacity</span>
                </div>
                <div className="tp-sa-counter is-present">
                  <strong>{counts.present}</strong>
                  <span>Present</span>
                </div>
                <div className="tp-sa-counter is-absent">
                  <strong>{counts.absent}</strong>
                  <span>Absent</span>
                </div>
                <div className="tp-sa-counter is-leave">
                  <strong>{counts.leave}</strong>
                  <span>Leave</span>
                </div>
                <div className="tp-sa-counter is-late">
                  <strong>{counts.late}</strong>
                  <span>Late</span>
                </div>
              </div>

              <div className="tp-sa-meta-bar">
                <span>
                  {activeStudents.length} active · {inactiveCount} inactive
                </span>
                <span className="tp-sa-progress">
                  <span>
                    {markedCount} of {activeStudents.length} eligible students marked
                  </span>
                  <span className="tp-sa-progress-track">
                    <span
                      className="tp-sa-progress-fill"
                      style={{ width: `${progressPct}%` }}
                    />
                  </span>
                </span>
              </div>

              {isHolidayLocked && (
                <div
                  role="status"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    padding: "13px 16px",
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
                      width: 36,
                      height: 36,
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
                    <strong style={{ display: "block", fontSize: 14, fontWeight: 800 }}>
                      Holiday Mode Active · {holidayReasonLabel}
                    </strong>
                    <span style={{ fontSize: 12.5, color: "#1f2937" }}>
                      Student attendance marking is disabled on holidays and Sundays. You can still view Student History.
                    </span>
                  </div>
                </div>
              )}

              <section className="tp-sa-roster-card">
                <div className="tp-sa-roster-head">
                  <h2>Class Roster</h2>
                  {!isHolidayLocked && (!isMarked || isEditing) && (
                    <button
                      type="button"
                      className="tp-btn-soft tp-sa-mark-all"
                      onClick={handleMarkAllPresent}
                    >
                      Mark All Present
                    </button>
                  )}
                  <div className="tp-sa-controls">
                    <div className="tp-sa-filter-row">
                      {classes.length > 1 && (
                        <select
                          aria-label="Select class"
                          value={selectedClass}
                          onChange={(e) => setSelectedClass(e.target.value)}
                          className="tp-sa-select"
                        >
                          {classes.map((c) => {
                            const label = /^class\b/i.test(String(c.name || "").trim())
                              ? c.name
                              : `Class ${c.name}`;
                            return (
                              <option key={c._id} value={c._id}>
                                {label}
                              </option>
                            );
                          })}
                        </select>
                      )}
                      <input
                        type="date"
                        aria-label="Attendance date"
                        value={selectedDate}
                        max={todayKey}
                        onChange={(e) => setSelectedDate(e.target.value)}
                        className="tp-sa-date"
                      />
                    </div>
                    <div className="tp-sa-search">
                      <Search size={15} aria-hidden="true" />
                      <input
                        type="search"
                        placeholder="Name, roll or student ID"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                {loading ? (
                  <RosterSkeleton />
                ) : filteredStudents.length === 0 ? (
                  <p className="tp-notif-copy">No students found.</p>
                ) : (
                  <div className="tp-sa-table-wrap">
                    <table className="tp-sa-table">
                      <thead>
                        <tr>
                          <th style={{ width: 56 }}>Roll</th>
                          <th>Student</th>
                          <th style={{ width: 120 }}>Status</th>
                          <th style={{ width: 185 }}>Present · Absent · Leave · Late</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredStudents.map((student) => {
                          const isInactive = student.status && student.status !== "Active";
                          const currentStatus = isInactive
                            ? "inactive"
                            : attendanceMap[String(student._id)] || "present";
                          return (
                            <tr
                              key={student._id}
                              className={isInactive ? "is-inactive" : ""}
                            >
                              <td>
                                <span className="tp-sa-roll">
                                  {student.rollNumber || "—"}
                                </span>
                              </td>
                              <td>
                                <div className="tp-sa-student">
                                  <span className="tp-sa-initials">
                                    {getInitials(student.fullName)}
                                  </span>
                                  <span>
                                    <strong>{student.fullName}</strong>
                                    <small>
                                      {student.admissionNumber || student.studentId || "—"}
                                    </small>
                                  </span>
                                </div>
                              </td>
                              <td>
                                <span className={`tp-sa-pill is-${currentStatus}`}>
                                  {isInactive
                                    ? student.status
                                    : currentStatus.charAt(0).toUpperCase() +
                                      currentStatus.slice(1)}
                                </span>
                              </td>
                              <td>
                                <div className="tp-sa-btns">
                                  {STATUS_OPTIONS.map((opt) => (
                                    <button
                                      key={opt.key}
                                      type="button"
                                      aria-label={`${student.fullName} ${opt.label}`}
                                      disabled={isHolidayLocked || isInactive || (isMarked && !isEditing)}
                                      className={`tp-sa-btn ${
                                        currentStatus === opt.key
                                          ? `is-active is-${opt.key}`
                                          : ""
                                      }`}
                                      onClick={() =>
                                        setStudentStatus(student._id, opt.key)
                                      }
                                    >
                                      {opt.short}
                                    </button>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Floating Bottom Action Dock */}
              <div className={`tp-sa-dock ${!isHolidayLocked && (isEditing || !isMarked) ? "is-dirty" : ""}`}>
                <div className="tp-sa-dock-info">
                  <strong>
                    {isHolidayLocked ? (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "#15803d" }}>
                        <CalendarOff size={17} color="#15803d" />
                        Holiday Mode ({holidayReasonLabel})
                      </span>
                    ) : isMarked && !isEditing ? (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <CheckCircle2 size={17} color="#0c6c4d" />
                        Submitted
                      </span>
                    ) : isDirty ? (
                      "Ready to save"
                    ) : (
                      "No changes yet"
                    )}
                  </strong>
                  <span>
                    {currentClassObj ? `Class ${currentClassObj.name}` : ""} ·{" "}
                    {selectedDate}
                  </span>
                </div>
                {isHolidayLocked ? (
                  <button
                    type="button"
                    className="tp-btn-soft"
                    disabled
                    style={{ opacity: 0.72, cursor: "not-allowed" }}
                  >
                    Attendance Locked
                  </button>
                ) : isMarked && !isEditing ? (
                  <button
                    type="button"
                    className="tp-btn-primary"
                    onClick={() => setIsEditing(true)}
                  >
                    Modify Attendance
                  </button>
                ) : (
                  <div style={{ display: "flex", gap: 10 }}>
                    {isMarked && (
                      <button
                        type="button"
                        className="tp-btn-soft"
                        onClick={() => {
                          if (userId && selectedClass && selectedDate) {
                            removeAttCache(`tp_att_draft:${userId}:${selectedClass}:${selectedDate}`);
                          }
                          setAttendanceMap({ ...savedSnapshot });
                          setIsEditing(false);
                        }}
                      >
                        Cancel
                      </button>
                    )}
                    <button
                      type="button"
                      className="tp-btn-primary"
                      disabled={loading || activeStudents.length === 0}
                      onClick={() => setConfirmOpen(true)}
                    >
                      {isMarked ? "Save Changes" : "Submit Attendance"}
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              {/* Monthly History Toolbar with Excel & PDF export (ID 23) */}
              <div className="tp-hist-toolbar">
                <div className="tp-hist-selectors">
                  <span className="tp-hist-class-label">
                    {currentClassObj ? `My Class — ${currentClassObj.name}` : "Class"}
                  </span>
                  <select
                    aria-label="History month"
                    className="tp-sa-select"
                    value={historyMonth}
                    onChange={(e) => setHistoryMonth(Number(e.target.value))}
                  >
                    {MONTH_NAMES.map((name, idx) => (
                      <option key={name} value={idx + 1}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="History year"
                    className="tp-sa-select"
                    value={historyYear}
                    onChange={(e) => setHistoryYear(Number(e.target.value))}
                  >
                    {yearOptions.map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="tp-hist-exports">
                  <button
                    type="button"
                    className="tp-export-btn tp-export-btn--excel"
                    disabled={!normalizedHistoryRows.length || historyLoading}
                    onClick={exportHistoryExcel}
                  >
                    <FileSpreadsheet size={16} aria-hidden="true" />
                    <span>Excel</span>
                  </button>
                  <button
                    type="button"
                    className="tp-export-btn tp-export-btn--pdf"
                    disabled={!normalizedHistoryRows.length || historyLoading}
                    onClick={exportHistoryPdf}
                  >
                    <FileDown size={16} aria-hidden="true" />
                    <span>PDF</span>
                  </button>
                </div>
              </div>

              <section className="tp-sa-roster-card" style={{ marginBottom: 40 }}>
                <div className="tp-sa-roster-head">
                  <h2>Student History</h2>
                  <div className="tp-sa-search" style={{ flex: "0 1 250px" }}>
                    <Search size={15} aria-hidden="true" />
                    <input
                      type="search"
                      placeholder="Name, roll or student ID"
                      value={historySearch}
                      onChange={(e) => setHistorySearch(e.target.value)}
                    />
                  </div>
                </div>

                <div className="tp-hist-legend" aria-hidden="true">
                  <span><b className="tp-day-badge is-p">P</b> Present</span>
                  <span><b className="tp-day-badge is-a">A</b> Absent</span>
                  <span><b className="tp-day-badge is-l">L</b> Leave</span>
                  <span><b className="tp-day-badge is-t">T</b> Late</span>
                  <span><b className="tp-day-badge is-h">H</b> Holiday</span>
                  <span><b className="tp-day-badge is-none">-</b> No record</span>
                </div>

                {historyLoading ? (
                  <HistorySkeleton />
                ) : filteredHistoryRows.length === 0 ? (
                  <p className="tp-notif-copy">
                    No monthly attendance records found for this class and month.
                  </p>
                ) : (
                  <div className="tp-hist-scroll">
                    <table className="tp-hist-table">
                      <thead>
                        <tr>
                          <th className="is-sticky-col">Student name</th>
                          {historyDays.map((d) => (
                            <th
                              key={d.dateKey}
                              className={d.isToday ? "is-today-col" : ""}
                            >
                              <strong>{d.day}</strong>
                              <span>{d.weekday}</span>
                            </th>
                          ))}
                          <th className="is-ratio-col">
                            <strong>Monthly Ratio</strong>
                            <span>P / A / L / T</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredHistoryRows.map((row, idx) => (
                          <tr key={row.id || idx}>
                            <td className="is-sticky-col">
                              <strong>{row.fullName}</strong>
                              <small>
                                Roll {row.rollNumber}
                                {row.admissionNumber ? ` · ${row.admissionNumber}` : ""}
                              </small>
                            </td>
                            {row.dayCodes.map((d) => {
                              const cls =
                                d.code === "-" ? "is-none" : `is-${d.code.toLowerCase()}`;
                              return (
                                <td
                                  key={d.day}
                                  className={d.isToday ? "is-today-col" : ""}
                                >
                                  <span className={`tp-day-badge ${cls}`}>
                                    {d.code}
                                  </span>
                                </td>
                              );
                            })}
                            <td className="is-ratio-col">
                              <div className="tp-ratio-pills">
                                <span className="tp-ratio-pill is-p">{row.totals.p}</span>
                                <span className="tp-ratio-pill is-a">{row.totals.a}</span>
                                <span className="tp-ratio-pill is-l">{row.totals.l}</span>
                                <span className="tp-ratio-pill is-t">{row.totals.t}</span>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
        </>
      )}

      {/* Save Changes Review Dialog (ID 20) */}
      {confirmOpen && (
        <div
          className="tp-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmOpen(false);
          }}
        >
          <section
            className="tp-dialog tp-dialog--narrow"
            role="dialog"
            aria-modal="true"
            aria-labelledby="tp-sa-confirm-title"
          >
            <div className="tp-dialog-head">
              <div>
                <h2 id="tp-sa-confirm-title" className="tp-dialog-title">
                  Save Changes
                </h2>
                <p className="tp-dialog-sub">
                  Class {currentClassObj?.name || ""} · {selectedDate}
                </p>
              </div>
              <button
                type="button"
                className="tp-dialog-close"
                aria-label="Close save confirmation"
                onClick={() => setConfirmOpen(false)}
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <div className="tp-sa-summary-grid">
              <div className="tp-sa-summary-cell is-present">
                Present · {counts.present}
              </div>
              <div className="tp-sa-summary-cell is-absent">
                Absent · {counts.absent}
              </div>
              <div className="tp-sa-summary-cell is-leave">
                Leave · {counts.leave}
              </div>
              <div className="tp-sa-summary-cell is-late">
                Late · {counts.late}
              </div>
            </div>

            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button
                type="button"
                className="tp-btn-soft"
                onClick={() => setConfirmOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="tp-btn-primary"
                disabled={saving}
                onClick={handleSave}
              >
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </section>
        </div>
      )}
    </TeacherShell>
  );
};

export default TeacherClassAttendance;
