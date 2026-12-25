import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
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

const TeacherClassAttendance = () => {
  const { user } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [now] = useState(() => new Date());
  const todayKey = useMemo(() => getIndiaDateKey(now), [now]);

  const [activeTab, setActiveTab] = useState("daily"); // daily | history
  const [classes, setClasses] = useState([]);
  const [selectedClass, setSelectedClass] = useState("");
  const [selectedDate, setSelectedDate] = useState(todayKey);

  const [students, setStudents] = useState([]);
  const [attendanceMap, setAttendanceMap] = useState({});
  const [savedSnapshot, setSavedSnapshot] = useState({});
  const [isMarked, setIsMarked] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);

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
        const requested = location.state?.classId;
        const found = list.find((c) => String(c._id) === String(requested));
        setSelectedClass(found?._id || list[0]?._id || "");
      } catch {
        if (active) setClasses([]);
      }
    };
    loadClasses();
    return () => {
      active = false;
    };
  }, [location.state?.classId]);

  const loadRoster = useCallback(async (classId, dateKey) => {
    if (!classId) {
      setStudents([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [studRes, attRes] = await Promise.all([
        api.get(`/admin/classes/${classId}/students?date=${encodeURIComponent(dateKey)}`),
        api.get("/attendance", { params: { classId, date: dateKey } }),
      ]);

      const fetched = Array.isArray(studRes.data?.data) ? studRes.data.data : [];
      setStudents(fetched);

      const raw = attRes.data?.data;
      const records = Array.isArray(raw) ? raw : raw?.records || [];

      if (records.length > 0) {
        const nextMap = {};
        records.forEach((entry) => {
          const sid = entry?.student?._id || entry?.student;
          if (sid) nextMap[String(sid)] = String(entry.status || "present").toLowerCase();
        });
        setAttendanceMap(nextMap);
        setSavedSnapshot(nextMap);
        setIsMarked(true);
        setIsEditing(false);
      } else {
        const initial = {};
        fetched.forEach((s) => {
          if (s.status && s.status !== "Active") return;
          initial[String(s._id)] = "present";
        });
        setAttendanceMap(initial);
        setSavedSnapshot({});
        setIsMarked(false);
        setIsEditing(true);
      }
    } catch (err) {
      addToast(err.response?.data?.message || "Failed to load class roster.", "error");
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    if (selectedClass && activeTab === "daily") {
      loadRoster(selectedClass, selectedDate);
    }
  }, [selectedClass, selectedDate, activeTab, loadRoster]);

  useEffect(() => {
    if (!selectedClass || activeTab !== "history") return undefined;
    let active = true;
    const loadHistory = async () => {
      setHistoryLoading(true);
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
        if (attRes.status === "fulfilled" && attRes.value?.data?.success) {
          const rows = attRes.value.data.data;
          setHistoryData(Array.isArray(rows) ? rows : []);
        } else {
          setHistoryData([]);
        }
        if (holData.status === "fulfilled" && Array.isArray(holData.value)) {
          setHistoryHolidays(holData.value);
        } else {
          setHistoryHolidays([]);
        }
      } catch {
        if (active) {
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
  }, [selectedClass, historyMonth, historyYear, activeTab]);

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

  const setStudentStatus = (studentId, statusKey) => {
    if (isMarked && !isEditing) return;
    setAttendanceMap((prev) => ({ ...prev, [String(studentId)]: statusKey }));
  };

  const handleMarkAllPresent = () => {
    if (isMarked && !isEditing) return;
    const next = { ...attendanceMap };
    activeStudents.forEach((s) => {
      next[String(s._id)] = "present";
    });
    setAttendanceMap(next);
  };

  const handleSave = async () => {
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
      const isSunday = dateObj.getDay() === 0;
      const isHoliday = historyHolidays.some((h) => {
        const start = new Date(h.startDate);
        const end = new Date(h.endDate);
        start.setHours(0, 0, 0, 0);
        end.setHours(23, 59, 59, 999);
        return dateObj >= start && dateObj <= end;
      });
      list.push({
        day,
        weekday: WEEKDAY_SHORT[dateObj.getDay()],
        dateKey,
        isToday: dateKey === todayKey,
        isHoliday: isSunday || isHoliday,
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
        fullName: s.fullName || s.studentName || s.name || "â€”",
        rollNumber: s.rollNumber || s.rollNo || "â€”",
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
    doc.text(`Sorabyte English School â€” Monthly Attendance (${className})`, 28, 32);
    doc.setFontSize(10);
    doc.text(`${monthLabel} ${historyYear} Â· Full class register (${normalizedHistoryRows.length} students)`, 28, 48);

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
            {currentClassObj ? `My Class â€” ${currentClassObj.name}` : "Student Attendance"}
          </h1>
          <p className="tp-hero-role">
            <span>{user?.name || "Teacher"}</span>
            <i aria-hidden="true" />
            <span>Class Teacher</span>
          </p>
        </div>
        <span className={`tp-sa-status-badge ${isMarked && !isEditing ? "is-saved" : ""}`}>
          {isMarked && !isEditing ? "Submitted" : isEditing ? "Editing" : "Not submitted"}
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
                  {activeStudents.length} active Â· {inactiveCount} inactive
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

              <section className="tp-sa-roster-card">
                <div className="tp-sa-roster-head">
                  <h2>Class Roster</h2>
                  {(!isMarked || isEditing) && (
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
                  <p className="tp-notif-copy">Loading class roster...</p>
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
                          <th style={{ width: 185 }}>Present Â· Absent Â· Leave Â· Late</th>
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
                                  {student.rollNumber || "â€”"}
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
                                      {student.admissionNumber || student.studentId || "â€”"}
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
                                      disabled={isInactive || (isMarked && !isEditing)}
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
              <div className={`tp-sa-dock ${isEditing || !isMarked ? "is-dirty" : ""}`}>
                <div className="tp-sa-dock-info">
                  <strong>
                    {isMarked && !isEditing ? (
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
                    {currentClassObj ? `Class ${currentClassObj.name}` : ""} Â·{" "}
                    {selectedDate}
                  </span>
                </div>
                {isMarked && !isEditing ? (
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
                    {currentClassObj ? `My Class â€” ${currentClassObj.name}` : "Class"}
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
                  <p className="tp-notif-copy">Loading monthly student history...</p>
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
                                {row.admissionNumber ? ` Â· ${row.admissionNumber}` : ""}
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
                  Class {currentClassObj?.name || ""} Â· {selectedDate}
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
                Present Â· {counts.present}
              </div>
              <div className="tp-sa-summary-cell is-absent">
                Absent Â· {counts.absent}
              </div>
              <div className="tp-sa-summary-cell is-leave">
                Leave Â· {counts.leave}
              </div>
              <div className="tp-sa-summary-cell is-late">
                Late Â· {counts.late}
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
