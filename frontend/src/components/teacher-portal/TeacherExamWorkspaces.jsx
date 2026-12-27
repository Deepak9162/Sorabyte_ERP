import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Calendar,
  FileDown,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Search,
  X,
} from "lucide-react";
import api from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import TeacherShell from "./TeacherShell";
import { SCHOOL_TIMEZONE } from "./teacherPortalConfig";

const readExamCache = (key) => {
  if (!key) return null;
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const writeExamCache = (key, value) => {
  if (!key) return;
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
};

const ExamCardsSkeleton = () => (
  <div className="tp-ex-card-list animate-pulse" aria-busy="true" aria-label="Loading examinations">
    {[0, 1, 2].map((i) => (
      <div key={i} className="tp-ex-card" style={{ display: "grid", gap: 10 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div style={{ height: 16, width: "42%", borderRadius: 8, background: "#e2e8f0" }} />
          <div style={{ height: 24, width: 92, borderRadius: 999, background: "#e2e8f0" }} />
        </div>
        <div style={{ height: 13, width: "68%", borderRadius: 6, background: "#eef2f7" }} />
        <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
          <div style={{ height: 34, width: 104, borderRadius: 10, background: "#eef2f7" }} />
          <div style={{ height: 34, width: 112, borderRadius: 10, background: "#e2e8f0" }} />
        </div>
      </div>
    ))}
  </div>
);

const ResultTableSkeleton = () => (
  <div className="space-y-2.5 animate-pulse" aria-busy="true" aria-label="Loading result sheet">
    <div style={{ height: 36, borderRadius: 10, background: "#e2e8f0" }} />
    {[0, 1, 2, 3, 4].map((i) => (
      <div key={i} style={{ display: "grid", gridTemplateColumns: "48px 1.6fr 1fr 1fr 1fr", gap: 10, padding: "8px 4px" }}>
        <div style={{ height: 16, borderRadius: 6, background: "#eef2f7" }} />
        <div style={{ height: 16, borderRadius: 6, background: "#e2e8f0" }} />
        <div style={{ height: 16, borderRadius: 6, background: "#eef2f7" }} />
        <div style={{ height: 16, borderRadius: 6, background: "#eef2f7" }} />
        <div style={{ height: 16, borderRadius: 6, background: "#e2e8f0" }} />
      </div>
    ))}
  </div>
);

const StudentListSkeleton = () => (
  <div className="tp-dir-list animate-pulse" aria-busy="true" aria-label="Loading students">
    {[0, 1, 2, 3, 4].map((i) => (
      <div key={i} className="tp-dir-row" style={{ cursor: "default" }}>
        <div style={{ width: 42, height: 42, borderRadius: "50%", background: "#e2e8f0", flexShrink: 0 }} />
        <div style={{ flex: 1, display: "grid", gap: 6 }}>
          <div style={{ height: 14, width: "45%", borderRadius: 6, background: "#e2e8f0" }} />
          <div style={{ height: 12, width: "62%", borderRadius: 6, background: "#eef2f7" }} />
        </div>
        <div style={{ width: 68, height: 32, borderRadius: 11, background: "#eef2f7" }} />
      </div>
    ))}
  </div>
);

const ScheduleSkeleton = () => (
  <div className="tp-sched-list animate-pulse" aria-busy="true" aria-label="Loading examination schedule">
    {[0, 1, 2, 3].map((i) => (
      <div key={i} className="tp-sched-row">
        <div style={{ flex: 1, display: "grid", gap: 6 }}>
          <div style={{ height: 15, width: "40%", borderRadius: 6, background: "#e2e8f0" }} />
          <div style={{ height: 12, width: "28%", borderRadius: 6, background: "#eef2f7" }} />
        </div>
        <div style={{ width: 108, height: 28, borderRadius: 999, background: "#e2e8f0" }} />
      </div>
    ))}
  </div>
);

const MarksRosterSkeleton = () => (
  <div className="tp-marks-list animate-pulse" aria-busy="true" aria-label="Loading student roster">
    {[0, 1, 2, 3, 4, 5].map((i) => (
      <div key={i} className="tp-marks-row">
        <div style={{ width: 28, height: 24, borderRadius: 8, background: "#eef2f7" }} />
        <div style={{ height: 14, width: "60%", borderRadius: 6, background: "#e2e8f0" }} />
        <div style={{ width: 64, height: 34, borderRadius: 8, background: "#eef2f7" }} />
        <div style={{ width: 42, height: 34, borderRadius: 8, background: "#eef2f7" }} />
      </div>
    ))}
  </div>
);

const pad2 = (n) => String(n).padStart(2, "0");

const getInitials = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("") || "S";

const formatDateShort = (val) => {
  if (!val) return "—";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: SCHOOL_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
};

const formatClassLabel = (cls) => {
  if (!cls) return "Class";
  const name = typeof cls === "string" ? cls : cls.name || "Class";
  return /^class\b/i.test(String(name).trim()) ? String(name).trim() : `Class ${name}`;
};

const getStatusBadge = (status = "") => {
  const s = String(status).toLowerCase();
  if (s === "published" || s === "completed") {
    return { label: "Published", cls: "is-present", locked: true };
  }
  if (s === "ongoing") {
    return { label: "Ongoing", cls: "is-leave", locked: false };
  }
  return { label: "Draft · Unpublished", cls: "is-leave", locked: false };
};

export const TeacherExamWorkspace = ({
  mode, // "monthly" | "half-yearly" | "annual" | "results" | "admit-schedule"
  onBack,
  sessionLabel,
}) => {
  const { user } = useAuth();
  const { addToast } = useToast();
  const userId = user?.id || user?._id || "";
  const bootstrapCacheKey = userId ? `tp_exam_ws:${userId}` : "";
  const cachedBootstrap = readExamCache(bootstrapCacheKey);
  const cachedClasses = Array.isArray(cachedBootstrap?.classes) ? cachedBootstrap.classes : [];

  const [exams, setExams] = useState(() =>
    Array.isArray(cachedBootstrap?.exams) ? cachedBootstrap.exams : []
  );
  const [classes, setClasses] = useState(() => cachedClasses);
  const [teacherSubjects, setTeacherSubjects] = useState(() =>
    Array.isArray(cachedBootstrap?.teacherSubjects) ? cachedBootstrap.teacherSubjects : []
  );
  const [sessions, setSessions] = useState(() =>
    Array.isArray(cachedBootstrap?.sessions) ? cachedBootstrap.sessions : []
  );
  const [loading, setLoading] = useState(() => !cachedBootstrap);

  // Common Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [filterClassId, setFilterClassId] = useState("");
  const [filterSubjectId, setFilterSubjectId] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [filterMonth, setFilterMonth] = useState("");

  // Create Monthly Test Modal (ID 49)
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newTest, setNewTest] = useState({
    name: "",
    classId: "",
    subjectId: "",
    maxMarks: "20",
    passMarks: "7",
    examDate: new Date().toISOString().slice(0, 10),
  });

  // Marks Entry Modal (IDs 52, 56, 60)
  const [entryCtx, setEntryCtx] = useState(null); // { exam, classId, subjectId, subjectName, maxMarks, locked }
  const [roster, setRoster] = useState([]);
  const [marksMap, setMarksMap] = useState({});
  const [rosterLoading, setRosterLoading] = useState(false);
  const [savingMarks, setSavingMarks] = useState(false);

  // Result Sheet state (IDs 62-64)
  const [resultTerm, setResultTerm] = useState("HALF_YEARLY");
  const [resultClassId, setResultClassId] = useState(() => cachedClasses[0]?._id || "");
  const [resultExamId, setResultExamId] = useState("");
  const [resultRows, setResultRows] = useState([]);
  const [resultSubjects, setResultSubjects] = useState([]);
  const [resultLoading, setResultLoading] = useState(false);

  // Admit Cards & Schedule state (IDs 65-67)
  const [docTab, setDocTab] = useState("cards"); // cards | schedule
  const [docTerm, setDocTerm] = useState("HALF_YEARLY");
  const [docClassId, setDocClassId] = useState(() => cachedClasses[0]?._id || "");
  const [docStudents, setDocStudents] = useState([]);
  const [scheduleSlots, setScheduleSlots] = useState([]);
  const [docLoading, setDocLoading] = useState(false);

  const loadBootstrap = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    const [exRes, optRes] = await Promise.allSettled([
      api.get("/exams"),
      api.get("/exams/options"),
    ]);

    let nextExams = null;
    if (exRes.status === "fulfilled" && Array.isArray(exRes.value?.data?.data)) {
      nextExams = exRes.value.data.data;
      setExams(nextExams);
    }
    if (optRes.status === "fulfilled" && optRes.value?.data?.success) {
      const payload = optRes.value.data.data || {};
      const clsList = Array.isArray(payload.classes) ? payload.classes : [];
      const mappedList = Array.isArray(payload.teacherSubjects)
        ? payload.teacherSubjects
        : Array.isArray(payload.subjects)
          ? payload.subjects.map((s) => ({
              classId: s.classId || "",
              subjectId: s.subjectId || s._id,
              subjectName: s.subjectName || s.name,
            }))
          : [];
      const sessList = Array.isArray(payload.sessions) ? payload.sessions : [];
      setClasses(clsList);
      setTeacherSubjects(mappedList);
      setSessions(sessList);
      if (Array.isArray(payload.exams) && exRes.status !== "fulfilled") {
        nextExams = payload.exams;
        setExams(payload.exams);
      }
      if (clsList.length > 0) {
        setFilterClassId((p) => p || "");
        setResultClassId((p) => p || clsList[0]._id);
        setDocClassId((p) => p || clsList[0]._id);
      }
      writeExamCache(bootstrapCacheKey, {
        exams: nextExams ?? (readExamCache(bootstrapCacheKey)?.exams || []),
        classes: clsList,
        teacherSubjects: mappedList,
        sessions: sessList,
      });
    } else if (nextExams !== null) {
      const prev = readExamCache(bootstrapCacheKey) || {};
      writeExamCache(bootstrapCacheKey, { ...prev, exams: nextExams });
    }
    setLoading(false);
  }, [bootstrapCacheKey]);

  useEffect(() => {
    loadBootstrap({ silent: Boolean(readExamCache(bootstrapCacheKey)) });
  }, [loadBootstrap, bootstrapCacheKey]);

  // Open marks entry sheet
  const openMarksEntry = async ({ exam, classId, subjectId, subjectName, maxMarks, locked }) => {
    setEntryCtx({ exam, classId, subjectId, subjectName, maxMarks: Number(maxMarks || 100), locked });
    setRoster([]);
    setMarksMap({});
    setRosterLoading(true);
    try {
      const res = await api.get("/exams/roster", {
        params: { examId: exam._id, classId, subjectId },
      });
      // The marksheet roster API returns { students: [...], subjectConfig, ... }.
      // Older endpoints may return { roster: [...] } or a raw array; normalize
      // all supported response shapes before binding marks to student IDs.
      const payload = res.data?.data;
      const list = Array.isArray(payload)
        ? payload
        : Array.isArray(payload?.students)
          ? payload.students
          : Array.isArray(payload?.roster)
            ? payload.roster
            : [];
      setRoster(list);
      const next = {};
      list.forEach((row) => {
        const sid = String(row.studentId || row.student?._id || row._id);
        const existing = row.existingMark || row;
        next[sid] = {
          marks:
            existing.marksObtained !== undefined && existing.marksObtained !== null
              ? String(existing.marksObtained)
              : "",
          isAbsent: Boolean(existing.isAbsent),
        };
      });
      setMarksMap(next);
    } catch (err) {
      addToast(err.response?.data?.message || "Unable to load marks roster.", "error");
    } finally {
      setRosterLoading(false);
    }
  };

  const handleSaveMarks = async () => {
    if (!entryCtx || entryCtx.locked || savingMarks) return;
    setSavingMarks(true);
    try {
      const records = roster.map((row) => {
        const sid = String(row.studentId || row.student?._id || row._id);
        const entry = marksMap[sid] || { marks: "", isAbsent: false };
        return {
          studentId: sid,
          marksObtained: entry.isAbsent ? 0 : entry.marks === "" ? null : Number(entry.marks),
          isAbsent: Boolean(entry.isAbsent),
        };
      }).filter((r) => r.isAbsent || r.marksObtained !== null);

      if (!records.length) {
        addToast("Enter marks for at least one student.", "warning");
        setSavingMarks(false);
        return;
      }

      const invalid = records.find(
        (r) => !r.isAbsent && (Number.isNaN(r.marksObtained) || r.marksObtained < 0 || r.marksObtained > entryCtx.maxMarks)
      );
      if (invalid) {
        addToast(`Marks must be between 0 and ${entryCtx.maxMarks}.`, "error");
        setSavingMarks(false);
        return;
      }

      await api.post("/exams/marks/bulk", {
        examId: entryCtx.exam._id,
        classId: entryCtx.classId,
        subjectId: entryCtx.subjectId,
        marks: records,
      });
      addToast("Marks saved successfully.", "success");
      setEntryCtx(null);
      await loadBootstrap();
    } catch (err) {
      addToast(err.response?.data?.message || "Failed to save marks.", "error");
    } finally {
      setSavingMarks(false);
    }
  };

  // Unique subjects mapped to this teacher for the filter dropdown
  const filterSubjects = useMemo(() => {
    const relevant = filterClassId
      ? teacherSubjects.filter((m) => !m.classId || String(m.classId) === String(filterClassId))
      : teacherSubjects;
    const seen = new Set();
    return relevant.filter((m) => {
      const id = String(m.subjectId || "");
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }, [teacherSubjects, filterClassId]);

  // Subjects mapped to this teacher for the selected class in Create Monthly Test modal
  const createModalSubjects = useMemo(() => {
    if (!newTest.classId) return [];
    const seen = new Set();
    return teacherSubjects.filter((m) => {
      if (String(m.classId || "") !== String(newTest.classId)) return false;
      const id = String(m.subjectId || "");
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }, [teacherSubjects, newTest.classId]);

  // Resolved active session for creating monthly tests (from backend options or header sessionLabel)
  const activeSession = useMemo(() => {
    if (sessions.length > 0) return sessions[0];
    const match = String(sessionLabel || "").match(/\d{4}\s*[-–]\s*\d{2,4}/);
    return match ? match[0].replace(/\s*–\s*/, "-") : "2026-2027";
  }, [sessions, sessionLabel]);

  const handleCreateMonthly = async (e) => {
    e.preventDefault();
    if (!newTest.name.trim() || !newTest.classId || !newTest.subjectId) {
      addToast("Please enter test title, class, and subject.", "error");
      return;
    }
    setCreating(true);
    try {
      await api.post("/exams/monthly", {
        name: newTest.name.trim(),
        session: activeSession,
        classId: newTest.classId,
        subjectId: newTest.subjectId,
        maxMarks: Number(newTest.maxMarks || 20),
        passMarks: Number(newTest.passMarks || 7),
        examDate: newTest.examDate,
      });
      addToast("Monthly test created.", "success");
      setCreateOpen(false);
      setNewTest({
        name: "",
        classId: "",
        subjectId: "",
        maxMarks: "20",
        passMarks: "7",
        examDate: new Date().toISOString().slice(0, 10),
      });
      await loadBootstrap();
    } catch (err) {
      addToast(err.response?.data?.message || "Failed to create monthly test.", "error");
    } finally {
      setCreating(false);
    }
  };

  // Result Sheet loader (62-64)
  const matchingResultExam = useMemo(() => {
    return exams.find(
      (e) =>
        String(e.examType).toUpperCase() === resultTerm &&
        (!resultClassId || String(e.class?._id || e.class) === String(resultClassId))
    );
  }, [exams, resultTerm, resultClassId]);

  const loadResults = useCallback(async ({ force = false } = {}) => {
    const examId = resultExamId || matchingResultExam?._id;
    if (!examId || !resultClassId) {
      setResultRows([]);
      setResultSubjects([]);
      return;
    }
    const resKey = userId ? `tp_exam_res:${userId}:${resultClassId}:${examId}` : "";
    const cachedRes = readExamCache(resKey);
    if (cachedRes && !force) {
      setResultRows(Array.isArray(cachedRes.rows) ? cachedRes.rows : []);
      setResultSubjects(Array.isArray(cachedRes.subjects) ? cachedRes.subjects : []);
      setResultLoading(false);
    } else {
      setResultLoading(true);
    }
    try {
      const res = await api.get(`/exams/marks/class/${resultClassId}/exam/${examId}`);
      const payload = res.data?.data;
      const rows = Array.isArray(payload?.students)
        ? payload.students
        : Array.isArray(payload?.results)
          ? payload.results
          : Array.isArray(payload)
            ? payload
            : [];
      const subList = Array.isArray(payload?.subjects) ? payload.subjects : [];
      setResultRows(rows);
      setResultSubjects(subList);
      writeExamCache(resKey, { rows, subjects: subList });
    } catch {
      if (!cachedRes || force) {
        setResultRows([]);
        setResultSubjects([]);
      }
    } finally {
      setResultLoading(false);
    }
  }, [resultExamId, matchingResultExam?._id, resultClassId, userId]);

  useEffect(() => {
    if (mode === "results") loadResults();
  }, [mode, loadResults]);

  // Admit Cards & Schedule loader (65-67)
  const matchingDocExam = useMemo(() => {
    return exams.find(
      (e) =>
        String(e.examType).toUpperCase() === docTerm &&
        (!docClassId || String(e.class?._id || e.class) === String(docClassId))
    );
  }, [exams, docTerm, docClassId]);

  const loadDocsAndSchedule = useCallback(async ({ force = false } = {}) => {
    if (!docClassId) return;
    const docsKey = userId
      ? `tp_exam_docs:${userId}:${docClassId}:${matchingDocExam?._id || "none"}`
      : "";
    const cachedDocs = readExamCache(docsKey);
    if (cachedDocs && !force) {
      setDocStudents(Array.isArray(cachedDocs.students) ? cachedDocs.students : []);
      setScheduleSlots(Array.isArray(cachedDocs.slots) ? cachedDocs.slots : []);
      setDocLoading(false);
    } else {
      setDocLoading(true);
    }
    const tasks = [api.get(`/admin/classes/${docClassId}/students`)];
    if (matchingDocExam?._id) {
      tasks.push(api.get(`/exams/${matchingDocExam._id}/schedule`));
    }
    const results = await Promise.allSettled(tasks);
    let nextStudents = cachedDocs?.students || [];
    let nextSlots = cachedDocs?.slots || [];
    if (results[0]?.status === "fulfilled" && results[0].value?.data?.success) {
      nextStudents = Array.isArray(results[0].value.data.data) ? results[0].value.data.data : [];
      setDocStudents(nextStudents);
    } else if (!cachedDocs || force) {
      nextStudents = [];
      setDocStudents([]);
    }
    if (results[1]?.status === "fulfilled" && results[1].value?.data?.success) {
      const sched = results[1].value.data.data;
      nextSlots = Array.isArray(sched?.slots)
        ? sched.slots
        : Array.isArray(sched?.papers)
          ? sched.papers
          : Array.isArray(sched)
            ? sched
            : [];
      setScheduleSlots(nextSlots);
    } else if (!cachedDocs || force) {
      nextSlots = [];
      setScheduleSlots([]);
    }
    writeExamCache(docsKey, { students: nextStudents, slots: nextSlots });
    setDocLoading(false);
  }, [docClassId, matchingDocExam?._id, userId]);

  useEffect(() => {
    if (mode === "admit-schedule") loadDocsAndSchedule();
  }, [mode, loadDocsAndSchedule]);

  // Filtered exams for Monthly / Half-Yearly / Annual
  const monthOptions = useMemo(() => {
    const typeTarget =
      mode === "monthly" ? "MONTHLY" : mode === "half-yearly" ? "HALF_YEARLY" : "ANNUAL";
    const keys = new Set();
    exams.forEach((ex) => {
      if (String(ex.examType).toUpperCase() !== typeTarget) return;
      if (!ex.examDate) return;
      const d = new Date(ex.examDate);
      if (Number.isNaN(d.getTime())) return;
      const key = d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
      if (key) keys.add(key);
    });
    const currentKey = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
    keys.add(currentKey);
    return Array.from(keys)
      .sort((a, b) => b.localeCompare(a))
      .map((value) => {
        const [yr, mo] = value.split("-");
        const label = new Date(Number(yr), Number(mo) - 1, 1).toLocaleDateString("en-IN", {
          month: "long",
          year: "numeric",
        });
        return { value, label };
      });
  }, [exams, mode]);

  const filteredExams = useMemo(() => {
    const typeTarget =
      mode === "monthly" ? "MONTHLY" : mode === "half-yearly" ? "HALF_YEARLY" : "ANNUAL";
    const q = searchQuery.trim().toLowerCase();
    return exams.filter((ex) => {
      if (String(ex.examType).toUpperCase() !== typeTarget) return false;
      if (filterClassId && String(ex.class?._id || ex.class) !== String(filterClassId)) return false;
      if (filterSubjectId) {
        const list = Array.isArray(ex.subjectsConfig)
          ? ex.subjectsConfig
          : Array.isArray(ex.subjects)
            ? ex.subjects
            : [];
        const hasSub = list.some(
          (item) => String(item.subject?._id || item.subject || "") === String(filterSubjectId)
        );
        if (!hasSub) return false;
      }
      if (filterStatus && getStatusBadge(ex.status).label.toLowerCase().includes(filterStatus) === false) return false;
      if (filterMonth) {
        if (!ex.examDate) return false;
        const d = new Date(ex.examDate);
        if (Number.isNaN(d.getTime())) return false;
        const key = d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
        if (key !== filterMonth) return false;
      }
      if (q) {
        const hay = `${ex.name || ""} ${formatClassLabel(ex.class)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [exams, mode, searchQuery, filterClassId, filterSubjectId, filterStatus, filterMonth]);

  const titles = {
    monthly: { title: "Monthly Test", sub: "Create tests and manage marks" },
    "half-yearly": { title: "Half-Yearly Examination", sub: "Assigned subject marks" },
    annual: { title: "Annual Examination", sub: "Assigned subject marks" },
    results: { title: "Result Sheet", sub: "Published academic results" },
    "admit-schedule": { title: "Admit Cards & Schedule", sub: "Individual documents and exam times" },
  };
  const headerMeta = titles[mode] || titles.monthly;

  const heroContent = (
    <>
      <div className="tp-profile-top">
        <button type="button" className="tp-frost" onClick={onBack}>
          <ArrowLeft size={17} aria-hidden="true" />
          <span>Examination</span>
        </button>
      </div>
      <div className="tp-ex-hero" style={{ paddingBottom: 76 }}>
        <div>
          <h1>{headerMeta.title}</h1>
          <p>{headerMeta.sub}</p>
          <div className="tp-ex-meta">
            <span className="tp-ex-session">
              <Calendar size={15} aria-hidden="true" />
              <span>{sessionLabel}</span>
            </span>
          </div>
        </div>
      </div>
    </>
  );

  const filteredDocStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return docStudents;
    return docStudents.filter(
      (s) =>
        String(s.fullName || "").toLowerCase().includes(q) ||
        String(s.rollNumber || "").toLowerCase().includes(q) ||
        String(s.admissionNumber || s.studentId || "").toLowerCase().includes(q)
    );
  }, [docStudents, searchQuery]);

  const filteredResultRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return resultRows;
    return resultRows.filter((r) => {
      const name = String(r.studentName || r.fullName || r.student?.fullName || "").toLowerCase();
      const roll = String(r.rollNumber || r.student?.rollNumber || "").toLowerCase();
      return name.includes(q) || roll.includes(q);
    });
  }, [resultRows, searchQuery]);

  return (
    <TeacherShell heroContent={heroContent}>
      {/* MONTHLY / HALF-YEARLY / ANNUAL WORKSPACES (48-61) */}
      {(mode === "monthly" || mode === "half-yearly" || mode === "annual") && (
        <>
          <div className="tp-ex-filter-card">
            <div className="tp-ex-filter-head">
              <h2>{mode === "monthly" ? "My Tests" : "My Subjects"}</h2>
              {mode === "monthly" && (
                <button
                  type="button"
                  className="tp-btn-primary"
                  style={{ height: 38, padding: "0 14px", fontSize: 13 }}
                  onClick={() => setCreateOpen(true)}
                >
                  <Plus size={15} />
                  <span>Create Test</span>
                </button>
              )}
            </div>

            {mode === "monthly" && (
              <input
                type="search"
                className="tp-ex-input"
                placeholder="Search tests..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            )}

            <div className="tp-ex-filter-row">
              <select
                className="tp-ex-select"
                value={filterClassId}
                onChange={(e) => {
                  setFilterClassId(e.target.value);
                  setFilterSubjectId("");
                }}
              >
                <option value="">All classes</option>
                {classes.map((c) => (
                  <option key={c._id} value={c._id}>
                    {formatClassLabel(c)}
                  </option>
                ))}
              </select>
              {mode === "monthly" ? (
                <select
                  className="tp-ex-select"
                  value={filterSubjectId}
                  onChange={(e) => setFilterSubjectId(e.target.value)}
                >
                  <option value="">All subjects</option>
                  {filterSubjects.map((s) => (
                    <option key={s.subjectId} value={s.subjectId}>
                      {s.subjectName}
                    </option>
                  ))}
                </select>
              ) : (
                <button
                  type="button"
                  className="tp-btn-soft"
                  style={{
                    height: 42,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                  }}
                  onClick={loadBootstrap}
                >
                  <RefreshCw size={16} aria-hidden="true" />
                  Refresh
                </button>
              )}
            </div>

            {mode === "monthly" && (
              <div className="tp-ex-filter-row">
                <select
                  className="tp-ex-select"
                  value={filterMonth}
                  onChange={(e) => setFilterMonth(e.target.value)}
                  aria-label="Filter by month"
                >
                  <option value="">All months</option>
                  {monthOptions.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
                <select
                  className="tp-ex-select"
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  aria-label="Filter by result status"
                >
                  <option value="">All results</option>
                  <option value="draft">Draft</option>
                  <option value="published">Published</option>
                </select>
              </div>
            )}
          </div>

          {loading ? (
            <ExamCardsSkeleton />
          ) : filteredExams.length === 0 ? (
            <div className="tp-panel">
              <p className="tp-notif-copy" style={{ margin: 0 }}>
                No {headerMeta.title.toLowerCase()} records found for your current filter.
              </p>
            </div>
          ) : (
            <div className="tp-ex-card-list">
              {filteredExams.map((exam) => {
                const st = getStatusBadge(exam.status);
                const examSubjects = Array.isArray(exam.subjectsConfig)
                  ? exam.subjectsConfig
                  : Array.isArray(exam.subjects)
                    ? exam.subjects
                    : [];
                const classId = exam.class?._id || exam.class;

                // For term exams (Half-Yearly / Annual), render one card per configured subject
                if (mode !== "monthly" && examSubjects.length > 0) {
                  return examSubjects.map((subItem, idx) => {
                    const subjId = subItem.subject?._id || subItem.subject;
                    const subjName = subItem.subject?.name || subItem.name || "Subject";
                    const maxM = Number(subItem.maxMarks || exam.maxMarks || 100);
                    return (
                      <article key={`${exam._id}-${subjId || idx}`} className="tp-ex-card">
                        <div className="tp-ex-card-top">
                          <strong>{subjName}</strong>
                          <span className={`tp-sa-pill ${st.cls}`}>{st.label}</span>
                        </div>
                        <p className="tp-ex-card-meta">
                          {formatClassLabel(exam.class)} · {exam.name} · Max {maxM}
                        </p>
                        <div className="tp-ex-card-actions">
                          <button
                            type="button"
                            className="tp-btn-soft"
                            onClick={() =>
                              openMarksEntry({
                                exam,
                                classId,
                                subjectId: subjId,
                                subjectName: subjName,
                                maxMarks: maxM,
                                locked: true,
                              })
                            }
                          >
                            View Marks
                          </button>
                          <button
                            type="button"
                            className="tp-btn-primary"
                            disabled={st.locked}
                            onClick={() =>
                              openMarksEntry({
                                exam,
                                classId,
                                subjectId: subjId,
                                subjectName: subjName,
                                maxMarks: maxM,
                                locked: st.locked,
                              })
                            }
                          >
                            {st.locked && <Lock size={13} />}
                            <span>{st.locked ? "Locked" : "Enter Marks"}</span>
                          </button>
                        </div>
                      </article>
                    );
                  });
                }

                const primarySub = examSubjects[0];
                const primarySubId = primarySub?.subject?._id || primarySub?.subject || "";
                const primarySubName = primarySub?.subject?.name || "All Subjects";
                const maxMarks = Number(primarySub?.maxMarks || exam.maxMarks || 20);

                return (
                  <article key={exam._id} className="tp-ex-card">
                    <div className="tp-ex-card-top">
                      <strong>{exam.name}</strong>
                      <span className={`tp-sa-pill ${st.cls}`}>{st.label}</span>
                    </div>
                    <p className="tp-ex-card-meta">
                      {formatClassLabel(exam.class)} · {primarySubName} ·{" "}
                      {formatDateShort(exam.examDate || exam.startDate)} · Max {maxMarks}
                    </p>
                    <div className="tp-ex-card-actions">
                      <button
                        type="button"
                        className="tp-btn-soft"
                        onClick={() =>
                          openMarksEntry({
                            exam,
                            classId,
                            subjectId: primarySubId,
                            subjectName: primarySubName,
                            maxMarks,
                            locked: true,
                          })
                        }
                      >
                        View Result
                      </button>
                      <button
                        type="button"
                        className="tp-btn-primary"
                        onClick={() =>
                          openMarksEntry({
                            exam,
                            classId,
                            subjectId: primarySubId,
                            subjectName: primarySubName,
                            maxMarks,
                            locked: false,
                          })
                        }
                      >
                        {st.locked ? "Modify Marks" : "Enter Marks"}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* RESULT SHEET (62-64) */}
      {mode === "results" && (
        <>
          <div className="tp-ex-filter-card">
            <div className="tp-ex-filter-row">
              <select
                className="tp-ex-select"
                value={resultTerm}
                onChange={(e) => {
                  setResultTerm(e.target.value);
                  setResultExamId("");
                }}
              >
                <option value="HALF_YEARLY">Half-Yearly</option>
                <option value="ANNUAL">Annual</option>
                <option value="MONTHLY">Monthly</option>
              </select>
              <select
                className="tp-ex-select"
                value={resultClassId}
                onChange={(e) => {
                  setResultClassId(e.target.value);
                  setResultExamId("");
                }}
              >
                {classes.map((c) => (
                  <option key={c._id} value={c._id}>
                    {formatClassLabel(c)}
                  </option>
                ))}
              </select>
            </div>
            <div className="tp-ex-filter-row">
              <input
                type="search"
                className="tp-ex-input"
                placeholder="Name, roll..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <button
                type="button"
                className="tp-btn-soft"
                style={{ height: 42 }}
                onClick={loadResults}
              >
                Refresh
              </button>
            </div>
          </div>

          <section className="tp-panel">
            <div className="tp-ex-card-top" style={{ marginBottom: 10 }}>
              <div>
                <h2 style={{ fontSize: 18, fontWeight: 800, margin: 0 }}>
                  {formatClassLabel(classes.find((c) => c._id === resultClassId))} ·{" "}
                  {resultTerm.replace("_", " ")}
                </h2>
                <small style={{ color: "#606a88", fontWeight: 600 }}>
                  Read only · {filteredResultRows.length} students
                </small>
              </div>
              {matchingResultExam && (
                <span className={`tp-sa-pill ${getStatusBadge(matchingResultExam.status).cls}`}>
                  {getStatusBadge(matchingResultExam.status).label}
                </span>
              )}
            </div>

            {resultLoading ? (
              <ResultTableSkeleton />
            ) : filteredResultRows.length === 0 ? (
              <p className="tp-notif-copy" style={{ margin: 0 }}>
                No published result sheet found for this class and term yet.
              </p>
            ) : (
              <div className="tp-res-table-wrap">
                <table className="tp-res-table">
                  <thead>
                    <tr>
                      <th style={{ width: 52 }}>Roll</th>
                      <th className="is-sticky">Student Name</th>
                      {resultSubjects.map((s) => (
                        <th key={s._id || s.name}>
                          {s.name}
                          <small>/ {s.maxMarks || 100}</small>
                        </th>
                      ))}
                      <th>Total</th>
                      <th>%</th>
                      <th>Rank</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredResultRows.map((row, idx) => (
                      <tr key={row.studentId || row._id || idx}>
                        <td>{pad2(row.rollNumber || row.student?.rollNumber || idx + 1)}</td>
                        <td className="is-sticky">
                          <strong>{row.studentName || row.fullName || row.student?.fullName}</strong>
                        </td>
                        {resultSubjects.map((s) => {
                          const markObj = (row.marks || []).find(
                            (m) => String(m.subjectId || m.subject?._id || m.subject) === String(s._id)
                          );
                          return (
                            <td key={s._id || s.name}>
                              {markObj?.isAbsent
                                ? "AB"
                                : markObj?.marksObtained ?? "—"}
                            </td>
                          );
                        })}
                        <td><strong>{row.totalObtained ?? row.totalMarks ?? "—"}</strong></td>
                        <td>{row.percentage !== undefined ? `${row.percentage}%` : "—"}</td>
                        <td>{row.rank ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* ADMIT CARDS & SCHEDULE (65-67) */}
      {mode === "admit-schedule" && (
        <>
          <div className="tp-hw-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={docTab === "cards"}
              className={`tp-hw-tab ${docTab === "cards" ? "is-active" : ""}`}
              onClick={() => setDocTab("cards")}
            >
              Student Admit Cards
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={docTab === "schedule"}
              className={`tp-hw-tab ${docTab === "schedule" ? "is-active" : ""}`}
              onClick={() => setDocTab("schedule")}
            >
              Examination Schedule
            </button>
          </div>

          <div className="tp-ex-filter-card">
            <div className="tp-ex-filter-row">
              <select
                className="tp-ex-select"
                value={docTerm}
                onChange={(e) => setDocTerm(e.target.value)}
              >
                <option value="HALF_YEARLY">Half-Yearly</option>
                <option value="ANNUAL">Annual</option>
                <option value="MONTHLY">Monthly</option>
              </select>
              <select
                className="tp-ex-select"
                value={docClassId}
                onChange={(e) => setDocClassId(e.target.value)}
              >
                {classes.map((c) => (
                  <option key={c._id} value={c._id}>
                    {formatClassLabel(c)}
                  </option>
                ))}
              </select>
            </div>
            <div className="tp-ex-filter-row">
              {docTab === "cards" && (
                <input
                  type="search"
                  className="tp-ex-input"
                  placeholder="Name, roll or ID..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              )}
              <button
                type="button"
                className="tp-btn-soft"
                style={{ height: 42 }}
                onClick={loadDocsAndSchedule}
              >
                Refresh
              </button>
            </div>
          </div>

          {docTab === "cards" ? (
            docLoading ? (
              <StudentListSkeleton />
            ) : filteredDocStudents.length === 0 ? (
              <div className="tp-panel">
                <p className="tp-notif-copy" style={{ margin: 0 }}>
                  No students found in this class.
                </p>
              </div>
            ) : (
              <div className="tp-dir-list">
                {filteredDocStudents.map((s) => (
                  <div key={s._id} className="tp-dir-row" style={{ cursor: "default" }}>
                    <span className="tp-sa-initials" style={{ width: 42, height: 42 }}>
                      {getInitials(s.fullName)}
                    </span>
                    <span className="tp-dir-row-info">
                      <strong>{s.fullName}</strong>
                      <small>
                        Roll {pad2(s.rollNumber || 0)} · {formatClassLabel(s.className)} ·{" "}
                        {s.admissionNumber || s.studentId || "—"}
                      </small>
                    </span>
                    <span
                      style={{
                        padding: "6px 10px",
                        borderRadius: 11,
                        background: "#eef2ff",
                        color: "#4e5b82",
                        fontSize: 11,
                        fontWeight: 700,
                        textAlign: "center",
                        lineHeight: 1.2,
                      }}
                    >
                      Not issued
                      <br />
                      Ask office
                    </span>
                  </div>
                ))}
              </div>
            )
          ) : (
            <section className="tp-panel">
              <div className="tp-ex-card-top" style={{ marginBottom: 10 }}>
                <div>
                  <h2 style={{ fontSize: 18, fontWeight: 800, margin: 0 }}>
                    {matchingDocExam?.name || `${docTerm.replace("_", " ")} Examination`}
                  </h2>
                  <small style={{ color: "#606a88", fontWeight: 600 }}>
                    {formatClassLabel(classes.find((c) => c._id === docClassId))} ·{" "}
                    {sessionLabel} · Read only
                  </small>
                </div>
                {matchingDocExam?._id && scheduleSlots.length > 0 && (
                  <a
                    href={`/api/exams/${matchingDocExam._id}/date-sheet/pdf`}
                    target="_blank"
                    rel="noreferrer"
                    className="tp-export-btn tp-export-btn--pdf"
                    style={{ textDecoration: "none" }}
                  >
                    <FileDown size={15} />
                    <span>PDF</span>
                  </a>
                )}
              </div>

              {docLoading ? (
                <ScheduleSkeleton />
              ) : scheduleSlots.length === 0 ? (
                <p className="tp-notif-copy" style={{ margin: 0 }}>
                  No official examination schedule has been published for this class and term yet.
                </p>
              ) : (
                <div className="tp-sched-list">
                  {scheduleSlots.map((slot, idx) => (
                    <div key={slot._id || idx} className="tp-sched-row">
                      <div>
                        <strong>{slot.subject?.name || slot.subjectName || "Subject"}</strong>
                        <small>{formatDateShort(slot.date || slot.examDate)}</small>
                        {slot.instructions && <small>{slot.instructions}</small>}
                      </div>
                      <span className="tp-sched-time">
                        {slot.startTime || "—"} – {slot.endTime || "—"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* Create Monthly Test Modal (49) */}
      {createOpen && (
        <div
          className="tp-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCreateOpen(false);
          }}
        >
          <section className="tp-dialog tp-dialog--narrow" role="dialog" aria-modal="true">
            <div className="tp-dialog-head">
              <h2 className="tp-dialog-title">Create Monthly Test</h2>
              <button
                type="button"
                className="tp-dialog-close"
                aria-label="Close create test"
                onClick={() => setCreateOpen(false)}
              >
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleCreateMonthly}>
              <div className="tp-field">
                <label>Test Title</label>
                <input
                  placeholder="e.g. Unit Test 1 — Reading"
                  value={newTest.name}
                  onChange={(e) => setNewTest((p) => ({ ...p, name: e.target.value }))}
                  required
                />
              </div>
              <div className="tp-field-row">
                <div className="tp-field">
                  <label>Class</label>
                  <select
                    value={newTest.classId}
                    onChange={(e) => {
                      const nextClassId = e.target.value;
                      setNewTest((p) => ({ ...p, classId: nextClassId, subjectId: "" }));
                    }}
                    required
                  >
                    <option value="">Select class</option>
                    {classes.map((c) => (
                      <option key={c._id} value={c._id}>
                        {formatClassLabel(c)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="tp-field">
                  <label>Subject</label>
                  <select
                    value={newTest.subjectId}
                    onChange={(e) => setNewTest((p) => ({ ...p, subjectId: e.target.value }))}
                    disabled={!newTest.classId || createModalSubjects.length === 0}
                    required
                  >
                    <option value="">
                      {!newTest.classId
                        ? "Select class first"
                        : createModalSubjects.length === 0
                          ? "No subject assigned"
                          : "Select subject"}
                    </option>
                    {createModalSubjects.map((s) => (
                      <option key={s.subjectId} value={s.subjectId}>
                        {s.subjectName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {newTest.classId && createModalSubjects.length === 0 && (
                <p style={{ margin: "-6px 0 12px", fontSize: 12, color: "#b45309", fontWeight: 600 }}>
                  Is class mein aapko koi subject assigned nahi hai. Subject assignment ke liye Admin se contact karein.
                </p>
              )}
              <div className="tp-field-row">
                <div className="tp-field">
                  <label>Max Marks</label>
                  <input
                    type="number"
                    min="1"
                    value={newTest.maxMarks}
                    onChange={(e) => setNewTest((p) => ({ ...p, maxMarks: e.target.value }))}
                    required
                  />
                </div>
                <div className="tp-field">
                  <label>Test Date</label>
                  <input
                    type="date"
                    value={newTest.examDate}
                    onChange={(e) => setNewTest((p) => ({ ...p, examDate: e.target.value }))}
                    required
                  />
                </div>
              </div>
              <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
                <button type="button" className="tp-btn-soft" onClick={() => setCreateOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="tp-btn-primary" disabled={creating}>
                  <span>{creating ? "Creating..." : "Create Test"}</span>
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Marks Entry Modal (52, 56, 60) */}
      {entryCtx && (
        <div
          className="tp-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEntryCtx(null);
          }}
        >
          <section
            className="tp-dialog"
            style={{ width: "min(100%, 560px)" }}
            role="dialog"
            aria-modal="true"
          >
            <div className="tp-dialog-head">
              <div>
                <h2 className="tp-dialog-title">
                  {entryCtx.subjectName} Marks
                </h2>
                <p className="tp-dialog-sub">
                  {entryCtx.exam.name} · Max {entryCtx.maxMarks}
                  {entryCtx.locked ? " · Read only" : ""}
                </p>
              </div>
              <button
                type="button"
                className="tp-dialog-close"
                aria-label="Close marks entry"
                onClick={() => setEntryCtx(null)}
              >
                <X size={20} />
              </button>
            </div>

            {rosterLoading ? (
              <MarksRosterSkeleton />
            ) : roster.length === 0 ? (
              <p className="tp-notif-copy">No students available for this subject.</p>
            ) : (
              <div className="tp-marks-list">
                {roster.map((row, idx) => {
                  const sid = String(row.studentId || row.student?._id || row._id);
                  const name = row.studentName || row.fullName || row.student?.fullName || "Student";
                  const roll = row.rollNumber || row.student?.rollNumber || idx + 1;
                  const val = marksMap[sid] || { marks: "", isAbsent: false };
                  return (
                    <div key={sid} className="tp-marks-row">
                      <span className="tp-sa-roll">{roll}</span>
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ display: "block", fontSize: 13.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {name}
                        </strong>
                      </div>
                      <input
                        type="number"
                        min="0"
                        max={entryCtx.maxMarks}
                        step="0.5"
                        className="tp-marks-input"
                        placeholder="—"
                        disabled={entryCtx.locked || val.isAbsent}
                        value={val.isAbsent ? "" : val.marks}
                        onChange={(e) =>
                          setMarksMap((prev) => ({
                            ...prev,
                            [sid]: { ...val, marks: e.target.value },
                          }))
                        }
                      />
                      <button
                        type="button"
                        disabled={entryCtx.locked}
                        className={`tp-ab-btn ${val.isAbsent ? "is-absent" : ""}`}
                        onClick={() =>
                          setMarksMap((prev) => ({
                            ...prev,
                            [sid]: { ...val, isAbsent: !val.isAbsent },
                          }))
                        }
                      >
                        AB
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 16 }}>
              <button type="button" className="tp-btn-soft" onClick={() => setEntryCtx(null)}>
                {entryCtx.locked ? "Close" : "Cancel"}
              </button>
              {!entryCtx.locked && (
                <button
                  type="button"
                  className="tp-btn-primary"
                  disabled={savingMarks || roster.length === 0}
                  onClick={handleSaveMarks}
                >
                  <Save size={15} />
                  <span>{savingMarks ? "Saving..." : "Save Marks"}</span>
                </button>
              )}
            </div>
          </section>
        </div>
      )}
    </TeacherShell>
  );
};

export default TeacherExamWorkspace;
