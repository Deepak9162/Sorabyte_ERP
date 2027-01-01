import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  Eye,
  FileDown,
  MessageCircle,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import jsPDF from "jspdf";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import homeworkApi from "../../services/homeworkApi";
import api from "../../services/api";
import TeacherShell from "./TeacherShell";
import { SCHOOL_TIMEZONE } from "./teacherPortalConfig";
import homeworkIcon from "../../assets/teacher-portal/Homework.webp";
import DeepPillSelect from "../ui/DeepPillSelect";
import noticesIcon from "../../assets/teacher-portal/Notices.webp";

const HW_TYPES = ["Home Assignment", "Classwork Revision", "Project", "Reading", "Worksheet"];
const HW_PRIORITIES = ["Normal", "High", "Low"];
const QUICK_TEMPLATES = [
  "Read & Learn",
  "Solve Exercises",
  "Write in Notebook",
  "Practice Questions",
  "Revision",
];

const getIndiaDateKey = (date = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: SCHOOL_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);

const shiftDateKey = (dateKey, deltaDays) => {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
};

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

const formatDateLong = (val) => {
  if (!val) return "—";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: SCHOOL_TIMEZONE,
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(d);
};

const countUnicodeChars = (str = "") => Array.from(String(str)).length;

const formatClassLabel = (name = "", section = "") => {
  const base = /^class\b/i.test(String(name).trim()) ? String(name).trim() : `Class ${name}`;
  return section ? `${base} (${section})` : base;
};

const normalizeStatus = (status = "") => {
  const s = String(status).toLowerCase();
  if (s === "approved") return { key: "approved", label: "Approved", cls: "is-present" };
  if (s === "rejected") return { key: "rejected", label: "Rejected", cls: "is-absent" };
  return { key: "pending", label: "Pending", cls: "is-leave" };
};

const readHwCache = (key) => {
  if (!key) return null;
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const writeHwCache = (key, value) => {
  if (!key) return;
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
};

const HomeworkSkeleton = ({ rows = 4 }) => (
  <div className="space-y-3 animate-pulse" aria-busy="true" aria-label="Loading homework">
    {Array.from({ length: rows }).map((_, idx) => (
      <div
        key={`hw-sk-${idx}`}
        className="rounded-2xl border border-slate-100 bg-white p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="h-4 w-1/3 rounded bg-slate-200" />
          <div className="h-6 w-20 rounded-full bg-slate-200" />
        </div>
        <div className="h-3.5 w-3/4 rounded bg-slate-100" />
        <div className="h-3 w-1/2 rounded bg-slate-100" />
      </div>
    ))}
  </div>
);

const buildHomeworkMessage = (classLabel, dateVal, approvedList) => {
  const header = [
    "*SORABYTE PUBLIC SCHOOL*",
    "",
    `*Class:* ${classLabel}`,
    `*Date:* ${formatDateLong(dateVal)}`,
    "-----------------------------------",
    "",
  ];
  const bySubject = new Map();
  approvedList.forEach((hw) => {
    const subj = hw.subjectName || hw.subject?.name || "Subject";
    if (!bySubject.has(subj)) bySubject.set(subj, []);
    bySubject.get(subj).push(hw);
  });

  const blocks = [];
  bySubject.forEach((items, subj) => {
    blocks.push(`*${subj}*`);
    items.forEach((hw) => {
      blocks.push(`• *${hw.title || "Homework"}*`);
      if (hw.description) blocks.push(hw.description.trim());
      const due = hw.submissionDate ? formatDateShort(hw.submissionDate) : "";
      if (due) blocks.push(`  _(Due: ${due})_`);
    });
    blocks.push("");
  });

  return [...header, ...blocks, "_Please ensure completion on time._"].join("\n");
};

const TeacherHomeworkView = () => {
  const { user } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const todayKey = useMemo(() => getIndiaDateKey(new Date()), []);
  const yesterdayKey = useMemo(() => shiftDateKey(todayKey, -1), [todayKey]);
  const earliestAllowedKey = useMemo(() => shiftDateKey(todayKey, -6), [todayKey]);

  const retainedSevenDays = useMemo(() => {
    const list = [];
    for (let i = 0; i <= 6; i += 1) {
      const key = shiftDateKey(todayKey, -i);
      const dt = new Date(`${key}T12:00:00+05:30`);
      list.push({
        key,
        day: dt.getDate(),
        weekday: new Intl.DateTimeFormat("en-GB", {
          timeZone: SCHOOL_TIMEZONE,
          weekday: "short",
        }).format(dt),
        monthShort: new Intl.DateTimeFormat("en-GB", {
          timeZone: SCHOOL_TIMEZONE,
          month: "short",
        }).format(dt),
        isToday: i === 0,
      });
    }
    return list;
  }, [todayKey]);

  const userId = user?._id || user?.id || "";
  const draftStorageKey = `lbs_hw_draft_${userId || "teacher"}`;
  const optsCacheKey = userId ? `tp_hw_opts:${userId}` : "";
  const mineCacheKey = userId ? `tp_hw_mine:${userId}` : "";
  const inchargeCacheKey = userId ? `tp_hw_incharge:${userId}` : "";
  const cachedOpts = readHwCache(optsCacheKey);
  const cachedMine = readHwCache(mineCacheKey);
  const cachedIncharge = readHwCache(inchargeCacheKey);

  // Core tabs & filters
  const [activeTab, setActiveTab] = useState("mine"); // mine | cast
  const [dateChip, setDateChip] = useState("today"); // today | yesterday | last7 | all | custom
  const [customDate, setCustomDate] = useState(todayKey);
  const [searchQuery, setSearchQuery] = useState("");
  const [filters, setFilters] = useState({
    classId: "",
    subject: "",
    type: "",
    status: "",
    priority: "",
  });

  // Catalogues & data
  const [allClasses, setAllClasses] = useState(() =>
    Array.isArray(cachedOpts?.allClasses) ? cachedOpts.allClasses : []
  );
  const [allSubjects, setAllSubjects] = useState(() =>
    Array.isArray(cachedOpts?.allSubjects) ? cachedOpts.allSubjects : []
  );
  const [classSubjectMap, setClassSubjectMap] = useState(() =>
    cachedOpts?.classSubjectMap && typeof cachedOpts.classSubjectMap === "object"
      ? cachedOpts.classSubjectMap
      : {}
  );
  const [assignedClassTeacher, setAssignedClassTeacher] = useState(() =>
    Array.isArray(cachedIncharge) ? cachedIncharge : []
  );
  const [myHomeworks, setMyHomeworks] = useState(() =>
    Array.isArray(cachedMine) ? cachedMine : []
  );
  const [loadingMine, setLoadingMine] = useState(() => !Array.isArray(cachedMine));
  const [collapsedGroups, setCollapsedGroups] = useState({});

  // Class Broadcaster state
  const [castClassId, setCastClassId] = useState(() => {
    const first = Array.isArray(cachedIncharge) ? cachedIncharge[0] : null;
    return first?._id || first?.id || "";
  });
  const [castDate, setCastDate] = useState(todayKey);
  const [castData, setCastData] = useState(null);
  const [loadingCast, setLoadingCast] = useState(false);

  // Modals
  const [weekPickerTarget, setWeekPickerTarget] = useState(null); // null | "mine" | "cast"
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [detailHw, setDetailHw] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [manualCopyText, setManualCopyText] = useState("");

  // Form Modal (Create / Edit / Reuse)
  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState("create"); // create | edit | reuse
  const [editingId, setEditingId] = useState(null);
  const [formDirty, setFormDirty] = useState(false);
  const [pendingDraft, setPendingDraft] = useState(null);
  const [duplicateWarning, setDuplicateWarning] = useState(null);
  const [savingForm, setSavingForm] = useState(false);
  const [formError, setFormError] = useState("");
  const [form, setForm] = useState({
    classId: "",
    section: "",
    subjectId: "",
    homeworkDate: todayKey,
    submissionDate: shiftDateKey(todayKey, 1),
    homeworkType: "Home Assignment",
    priority: "Normal",
    title: "",
    description: "",
  });
  const submitLockRef = useRef(false);

  // Load catalogues & teacher's homework
  const loadOptions = useCallback(async () => {
    try {
      const res = await homeworkApi.getTeacherAssignedOptions();
      if (res?.success) {
        const nextOpts = {
          allClasses: res.data?.allClasses || res.data?.assignedClasses || [],
          allSubjects: res.data?.allSubjects || [],
          classSubjectMap: res.data?.classSubjectMap || {},
        };
        setAllClasses(nextOpts.allClasses);
        setAllSubjects(nextOpts.allSubjects);
        setClassSubjectMap(nextOpts.classSubjectMap);
        writeHwCache(optsCacheKey, nextOpts);
        return;
      }
    } catch {
      // Fallback to read-only admin catalogues
    }
    const [clsRes, subRes] = await Promise.allSettled([
      api.get("/admin/classes"),
      api.get("/admin/academic/subjects"),
    ]);
    const nextClasses =
      clsRes.status === "fulfilled" && clsRes.value?.data?.success
        ? clsRes.value.data.data || []
        : [];
    const nextSubjects =
      subRes.status === "fulfilled" && subRes.value?.data?.success
        ? subRes.value.data.data || []
        : [];
    if (nextClasses.length > 0) setAllClasses(nextClasses);
    if (nextSubjects.length > 0) setAllSubjects(nextSubjects);
    if (nextClasses.length > 0 || nextSubjects.length > 0) {
      writeHwCache(optsCacheKey, {
        allClasses: nextClasses,
        allSubjects: nextSubjects,
        classSubjectMap: {},
      });
    }
  }, [optsCacheKey]);

  const loadMyHomeworks = useCallback(async () => {
    const existing = readHwCache(mineCacheKey);
    if (Array.isArray(existing)) {
      setMyHomeworks(existing);
      setLoadingMine(false);
    } else {
      setLoadingMine(true);
    }
    try {
      const res = await homeworkApi.getTeacherMyHomework({ limit: 100 });
      if (res?.success) {
        const list = Array.isArray(res.data?.homeworks) ? res.data.homeworks : [];
        setMyHomeworks(list);
        writeHwCache(mineCacheKey, list);
      }
    } catch {
      if (!Array.isArray(existing)) setMyHomeworks([]);
    } finally {
      setLoadingMine(false);
    }
  }, [mineCacheKey]);

  const loadInchargeClasses = useCallback(async () => {
    try {
      const res = await homeworkApi.getInchargeClassHomework({});
      if (res?.success) {
        const list = Array.isArray(res.data?.assignedClasses) ? res.data.assignedClasses : [];
        setAssignedClassTeacher(list);
        writeHwCache(inchargeCacheKey, list);
        if (list.length > 0) {
          setCastClassId((prev) => prev || list[0]._id || list[0].id);
        }
      }
    } catch {
      if (!readHwCache(inchargeCacheKey)) setAssignedClassTeacher([]);
    }
  }, [inchargeCacheKey]);

  useEffect(() => {
    loadOptions();
    loadMyHomeworks();
    loadInchargeClasses();
  }, [loadOptions, loadMyHomeworks, loadInchargeClasses]);

  const loadBroadcaster = useCallback(async (classId, dateKey) => {
    if (!classId) return;
    const castKey = userId ? `tp_hw_cast:${userId}:${classId}:${dateKey}` : "";
    const cachedCast = readHwCache(castKey);
    if (cachedCast) {
      setCastData(cachedCast);
      setLoadingCast(false);
    } else {
      setLoadingCast(true);
    }
    try {
      const res = await homeworkApi.getClassTeacherConsolidatedHomework({
        classId,
        date: dateKey,
      });
      if (res?.success) {
        setCastData(res.data);
        writeHwCache(castKey, res.data);
      } else if (!cachedCast) {
        setCastData(null);
      }
    } catch (err) {
      if (!cachedCast) {
        setCastData(null);
        addToast(err.response?.data?.message || "Unable to load class homework.", "error");
      }
    } finally {
      setLoadingCast(false);
    }
  }, [addToast, userId]);

  useEffect(() => {
    if (activeTab === "cast" && castClassId) {
      loadBroadcaster(castClassId, castDate);
    }
  }, [activeTab, castClassId, castDate, loadBroadcaster]);

  // Autosave draft for new/reused homework (prompt 42)
  useEffect(() => {
    if (!formOpen || formMode === "edit" || !formDirty) return;
    const payload = { ...form, savedAt: Date.now() };
    try {
      localStorage.setItem(draftStorageKey, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [formOpen, formMode, formDirty, form, draftStorageKey]);

  const copyTextSafely = async (text, successMsg = "Copied to clipboard.") => {
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        addToast(successMsg, "success");
        return;
      }
      throw new Error("Clipboard API unavailable");
    } catch {
      // Manual copy fallback (prompt 46)
      setManualCopyText(text);
    }
  };

  // Retained 7-day filter window enforcement (prompt 33 & 35)
  const retainedHomeworks = useMemo(() => {
    return myHomeworks.filter((hw) => {
      if (!hw?.homeworkDate) return false;
      const dKey = getIndiaDateKey(new Date(hw.homeworkDate));
      return dKey >= earliestAllowedKey && dKey <= todayKey;
    });
  }, [myHomeworks, earliestAllowedKey, todayKey]);

  const filteredHomeworks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return retainedHomeworks.filter((hw) => {
      const dKey = getIndiaDateKey(new Date(hw.homeworkDate));
      if (dateChip === "today" && dKey !== todayKey) return false;
      if (dateChip === "yesterday" && dKey !== yesterdayKey) return false;
      if (dateChip === "custom" && dKey !== customDate) return false;
      // last7 & all both stay inside retained 7-day window

      if (filters.classId && String(hw.class || hw.classId) !== String(filters.classId)) return false;
      if (filters.subject && String(hw.subjectName || "").toLowerCase() !== filters.subject.toLowerCase()) return false;
      if (filters.type && String(hw.homeworkType || "") !== filters.type) return false;
      if (filters.priority && String(hw.priority || "") !== filters.priority) return false;
      if (filters.status && normalizeStatus(hw.status).key !== filters.status) return false;

      if (q) {
        const hay = [
          hw.title,
          hw.description,
          hw.subjectName,
          hw.className,
          hw.teacherName,
          dKey,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [retainedHomeworks, dateChip, todayKey, yesterdayKey, customDate, filters, searchQuery]);

  // Group by Class + Section + School Date (prompt 33)
  const groupedCards = useMemo(() => {
    const map = new Map();
    filteredHomeworks.forEach((hw) => {
      const dKey = getIndiaDateKey(new Date(hw.homeworkDate));
      const key = `${hw.className || "Class"}_${hw.section || ""}_${dKey}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          className: hw.className || "Class",
          section: hw.section || "",
          dateKey: dKey,
          homeworkDate: hw.homeworkDate,
          items: [],
        });
      }
      map.get(key).items.push(hw);
    });
    return Array.from(map.values()).sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  }, [filteredHomeworks]);

  const activeFilterCount = Object.values(filters).filter(Boolean).length;

  // Form helpers
  const formSubjects = useMemo(() => {
    if (form.classId && Array.isArray(classSubjectMap[form.classId]) && classSubjectMap[form.classId].length) {
      return classSubjectMap[form.classId];
    }
    return allSubjects;
  }, [form.classId, classSubjectMap, allSubjects]);

  const openCreateModal = () => {
    setFormMode("create");
    setEditingId(null);
    setFormError("");
    setDuplicateWarning(null);
    setFormDirty(false);
    let saved = null;
    try {
      const raw = localStorage.getItem(draftStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.homeworkDate >= earliestAllowedKey) saved = parsed;
      }
    } catch {
      saved = null;
    }
    setPendingDraft(saved);
    setForm({
      classId: "",
      section: "",
      subjectId: "",
      homeworkDate: todayKey,
      submissionDate: shiftDateKey(todayKey, 1),
      homeworkType: "Home Assignment",
      priority: "Normal",
      title: "",
      description: "",
    });
    setFormOpen(true);
  };

  const openEditModal = (hw) => {
    setFormMode("edit");
    setEditingId(hw._id);
    setFormError("");
    setDuplicateWarning(null);
    setPendingDraft(null);
    setFormDirty(false);
    setForm({
      classId: String(hw.class?._id || hw.class || hw.classId || ""),
      section: hw.section || "",
      subjectId: String(hw.subject?._id || hw.subject || hw.subjectId || ""),
      homeworkDate: hw.homeworkDate ? getIndiaDateKey(new Date(hw.homeworkDate)) : todayKey,
      submissionDate: hw.submissionDate ? getIndiaDateKey(new Date(hw.submissionDate)) : shiftDateKey(todayKey, 1),
      homeworkType: hw.homeworkType || "Home Assignment",
      priority: hw.priority || "Normal",
      title: hw.title || "",
      description: hw.description || "",
    });
    setFormOpen(true);
  };

  const openReuseModal = (hw) => {
    setFormMode("reuse");
    setEditingId(null);
    setFormError("");
    setDuplicateWarning(null);
    setPendingDraft(null);
    setFormDirty(true);
    setForm({
      classId: String(hw.class?._id || hw.class || hw.classId || ""),
      section: hw.section || "",
      subjectId: String(hw.subject?._id || hw.subject || hw.subjectId || ""),
      homeworkDate: todayKey,
      submissionDate: shiftDateKey(todayKey, 1),
      homeworkType: hw.homeworkType || "Home Assignment",
      priority: hw.priority || "Normal",
      title: hw.title || "",
      description: hw.description || "",
    });
    setFormOpen(true);
  };

  const requestCloseForm = () => {
    if (formDirty && !window.confirm("Discard unsaved homework changes?")) return;
    setFormOpen(false);
    setDuplicateWarning(null);
  };

  const appendTemplate = (tpl) => {
    setFormDirty(true);
    setForm((prev) => {
      const existing = prev.description.trim();
      const line = `• ${tpl}: `;
      return {
        ...prev,
        description: existing ? `${existing}\n${line}` : line,
      };
    });
  };

  const submitHomeworkForm = async (e, forceAdditional = false) => {
    if (e) e.preventDefault();
    if (submitLockRef.current) return;
    setFormError("");

    if (!form.classId || !form.subjectId || !form.title.trim() || !form.description.trim()) {
      setFormError("Please fill in Class, Subject, Title, and Detailed Instructions.");
      return;
    }
    if (form.submissionDate < form.homeworkDate) {
      setFormError("Submission due date cannot be earlier than the homework date.");
      return;
    }

    // Duplicate warning check for new/reused submissions (prompt 40)
    if (formMode !== "edit" && !forceAdditional) {
      const matches = retainedHomeworks.filter((hw) => {
        const sameClass = String(hw.class?._id || hw.class || hw.classId) === String(form.classId);
        const sameSubj = String(hw.subject?._id || hw.subject || hw.subjectId) === String(form.subjectId);
        const sameDate = hw.homeworkDate && getIndiaDateKey(new Date(hw.homeworkDate)) === form.homeworkDate;
        return sameClass && sameSubj && sameDate;
      });
      if (matches.length > 0) {
        setDuplicateWarning({ count: matches.length, existing: matches[0] });
        return;
      }
    }

    submitLockRef.current = true;
    setSavingForm(true);
    try {
      const fd = new FormData();
      fd.append("classId", form.classId);
      if (form.section) fd.append("section", form.section);
      fd.append("subjectId", form.subjectId);
      fd.append("homeworkDate", form.homeworkDate);
      fd.append("submissionDate", form.submissionDate);
      fd.append("homeworkType", form.homeworkType);
      fd.append("priority", form.priority);
      fd.append("title", form.title.trim());
      fd.append("description", form.description.trim());
      if (forceAdditional) fd.append("allowDuplicate", "true");

      if (formMode === "edit" && editingId) {
        await homeworkApi.updateHomework(editingId, fd);
        addToast("Homework updated successfully.", "success");
      } else {
        await homeworkApi.createHomework(fd);
        addToast("Homework submitted for approval.", "success");
        try {
          localStorage.removeItem(draftStorageKey);
        } catch {
          // ignore
        }
      }

      setFormOpen(false);
      setFormDirty(false);
      setDuplicateWarning(null);
      await loadMyHomeworks();
      if (activeTab === "cast" && castClassId) {
        await loadBroadcaster(castClassId, castDate);
      }
    } catch (err) {
      setFormError(err.response?.data?.message || "Failed to save homework.");
    } finally {
      submitLockRef.current = false;
      setSavingForm(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await homeworkApi.deleteHomework(deleteTarget._id);
      addToast("Homework deleted successfully.", "success");
      setDeleteTarget(null);
      await loadMyHomeworks();
      if (activeTab === "cast" && castClassId) {
        await loadBroadcaster(castClassId, castDate);
      }
    } catch (err) {
      addToast(err.response?.data?.message || "Failed to delete homework.", "error");
    } finally {
      setDeleting(false);
    }
  };

  // Broadcaster derived approved snapshot (prompts 43-45)
  const castApprovedList = useMemo(() => {
    if (!castData) return [];
    const list = castData.approvedHomeworks || castData.homeworks || [];
    return Array.isArray(list)
      ? list.filter((hw) => String(hw.status || "approved").toLowerCase() === "approved")
      : [];
  }, [castData]);

  const castPendingSubjects = useMemo(() => {
    if (!castData) return new Set();
    const pending = castData.pendingHomeworks || [];
    return new Set(pending.map((h) => String(h.subjectName || "").toLowerCase()).filter(Boolean));
  }, [castData]);

  const castApprovedSubjects = useMemo(
    () => new Set(castApprovedList.map((h) => String(h.subjectName || "").toLowerCase()).filter(Boolean)),
    [castApprovedList]
  );

  const castMappedSubjects = useMemo(() => {
    const mapped = castClassId && classSubjectMap[castClassId];
    if (Array.isArray(mapped) && mapped.length) return mapped.map((s) => s.name);
    return allSubjects.map((s) => s.name);
  }, [castClassId, classSubjectMap, allSubjects]);

  const currentCastClassObj = assignedClassTeacher.find(
    (c) => String(c._id || c.id) === String(castClassId)
  );
  const currentCastClassLabel = currentCastClassObj
    ? formatClassLabel(currentCastClassObj.name, currentCastClassObj.section)
    : "Class";

  const whatsappMessage = useMemo(
    () => (castApprovedList.length ? buildHomeworkMessage(currentCastClassLabel, castDate, castApprovedList) : ""),
    [castApprovedList, currentCastClassLabel, castDate]
  );

  const handleDownloadCastPdf = () => {
    if (!castApprovedList.length) return;
    const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
    const pageW = doc.internal.pageSize.getWidth();
    doc.setFillColor(37, 41, 73);
    doc.rect(0, 0, pageW, 66, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(16);
    doc.setFont("helvetica", "bold");
    doc.text("Sorabyte Public School", 32, 30);
    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.text(`Approved Homework · ${currentCastClassLabel} · ${formatDateLong(castDate)}`, 32, 49);

    let y = 92;
    doc.setTextColor(32, 36, 64);
    castApprovedList.forEach((hw) => {
      if (y > doc.internal.pageSize.getHeight() - 70) {
        doc.addPage();
        y = 44;
      }
      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.text(`${hw.subjectName || "Subject"} — ${hw.title || "Homework"}`, 32, y);
      y += 15;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      doc.text(
        `Teacher: ${hw.teacherName || "—"}  |  Due: ${formatDateShort(hw.submissionDate)}  |  ${hw.homeworkType || ""}`,
        32,
        y
      );
      y += 14;
      const lines = doc.splitTextToSize(String(hw.description || ""), pageW - 64);
      doc.setFontSize(10.5);
      doc.text(lines, 32, y);
      y += lines.length * 13 + 16;
    });

    doc.save(`Homework_${currentCastClassLabel.replace(/\s+/g, "_")}_${castDate}.pdf`);
    addToast("Homework PDF downloaded.", "success");
  };

  const heroContent = (
    <>
      <div className="tp-profile-top">
        <button type="button" className="tp-frost" onClick={() => navigate("/dashboard")}>
          <ArrowLeft size={17} aria-hidden="true" />
          <span>Homework Management</span>
        </button>
      </div>
      <div className="tp-hw-hero">
        <div className="tp-hw-hero-text">
          <h1>Homework Management</h1>
          <p>Create, manage and share classroom assignments.</p>
          <button type="button" className="tp-hw-create-btn" onClick={openCreateModal}>
            <Plus size={18} strokeWidth={2.8} aria-hidden="true" />
            <span>Create Homework</span>
          </button>
        </div>
        <div className="tp-hw-notebook" aria-hidden="true">
          <img src={homeworkIcon} alt="" />
        </div>
      </div>
    </>
  );

  return (
    <TeacherShell heroContent={heroContent}>
      {/* Two Segmented Tabs */}
      <div className="tp-hw-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "mine"}
          className={`tp-hw-tab ${activeTab === "mine" ? "is-active" : ""}`}
          onClick={() => setActiveTab("mine")}
        >
          <BookOpen size={17} aria-hidden="true" />
          <span>My Submissions</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "cast"}
          className={`tp-hw-tab ${activeTab === "cast" ? "is-active" : ""}`}
          onClick={() => setActiveTab("cast")}
        >
          <MessageCircle size={17} aria-hidden="true" />
          <span>Class Broadcaster</span>
        </button>
      </div>

      {/* TAB 1: MY SUBMISSIONS (33-42) */}
      {activeTab === "mine" && (
        <>
          <div className="tp-hw-tools">
            <div className="tp-hw-search-row">
              <div className="tp-hw-search">
                <Search size={16} aria-hidden="true" />
                <input
                  type="search"
                  placeholder="Search homework..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
              <button
                type="button"
                className={`tp-hw-filter-btn ${activeFilterCount ? "has-filters" : ""}`}
                onClick={() => setFilterSheetOpen(true)}
              >
                <SlidersHorizontal size={15} aria-hidden="true" />
                <span>Filters{activeFilterCount ? ` (${activeFilterCount})` : ""}</span>
              </button>
            </div>

            <div className="tp-hw-chips">
              {[
                ["today", "Today"],
                ["yesterday", "Yesterday"],
                ["last7", "Last 7 Days"],
                ["all", "All"],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`tp-hw-chip ${dateChip === key ? "is-active" : ""}`}
                  onClick={() => setDateChip(key)}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                className={`tp-hw-chip ${dateChip === "custom" ? "is-active" : ""}`}
                onClick={() => setWeekPickerTarget("mine")}
              >
                {dateChip === "custom" ? formatDateShort(customDate) : "Custom Date"}
              </button>
            </div>
          </div>

          {loadingMine ? (
            <HomeworkSkeleton rows={4} />
          ) : groupedCards.length === 0 ? (
            <div className="tp-panel">
              <h3 style={{ fontSize: 16, fontWeight: 800, margin: "0 0 6px" }}>
                No homework found
              </h3>
              <p className="tp-notif-copy" style={{ margin: 0 }}>
                Try another date chip, clear filters, or tap &quot;Create Homework&quot; to post a new assignment.
              </p>
            </div>
          ) : (
            <div className="tp-hw-groups">
              {groupedCards.map((group) => {
                const isCollapsed = Boolean(collapsedGroups[group.key]);
                const distinctSubjects = [
                  ...new Set(group.items.map((i) => i.subjectName || "Subject")),
                ];
                const classLabel = formatClassLabel(group.className, group.section);
                const groupCopyText = buildHomeworkMessage(classLabel, group.homeworkDate, group.items);
                const dueLabels = [
                  ...new Set(group.items.map((i) => formatDateShort(i.submissionDate))),
                ];

                return (
                  <section key={group.key} className="tp-hw-group">
                    <div className="tp-hw-group-head">
                      <div className="tp-hw-group-left">
                        <span className="tp-mini-icon" aria-hidden="true">
                          <BookOpen size={19} />
                        </span>
                        <div className="tp-hw-group-meta">
                          <strong>{classLabel}</strong>
                          <span>{formatDateShort(group.homeworkDate)}</span>
                        </div>
                      </div>
                      <div className="tp-hw-group-actions">
                        <button
                          type="button"
                          className="tp-hw-copy-all"
                          onClick={() => copyTextSafely(groupCopyText, `Copied all ${classLabel} homework.`)}
                        >
                          <Copy size={13} aria-hidden="true" />
                          <span>Copy All</span>
                        </button>
                        <button
                          type="button"
                          className="tp-hw-collapse-btn"
                          aria-label={isCollapsed ? "Expand group" : "Collapse group"}
                          onClick={() =>
                            setCollapsedGroups((prev) => ({
                              ...prev,
                              [group.key]: !prev[group.key],
                            }))
                          }
                        >
                          {isCollapsed ? <ChevronDown size={17} /> : <ChevronUp size={17} />}
                        </button>
                      </div>
                    </div>

                    <div className="tp-hw-group-sub">
                      {distinctSubjects.length} {distinctSubjects.length === 1 ? "subject" : "subjects"} ·{" "}
                      {distinctSubjects.join(", ")} · Due {dueLabels.join(" / ")}
                    </div>

                    {!isCollapsed &&
                      group.items.map((hw) => {
                        const st = normalizeStatus(hw.status);
                        const singleCopy = buildHomeworkMessage(classLabel, hw.homeworkDate, [hw]);
                        return (
                          <article key={hw._id} className="tp-hw-item">
                            <div className="tp-hw-item-top">
                              <div className="tp-hw-subject-row">
                                <span className="tp-hw-subject">{hw.subjectName || "Subject"}</span>
                                <span className={`tp-sa-pill ${st.cls}`}>{st.label}</span>
                              </div>
                              <div className="tp-hw-dates">
                                <strong>{formatDateShort(hw.homeworkDate)}</strong>
                                <span>Due {formatDateShort(hw.submissionDate)}</span>
                              </div>
                            </div>
                            <div className="tp-hw-author">{hw.teacherName || user?.name || "Teacher"}</div>
                            <h3 className="tp-hw-title">{hw.title}</h3>
                            <p className="tp-hw-desc">{hw.description}</p>
                            <div className="tp-hw-tags">
                              {hw.homeworkType || "Home Assignment"} · {hw.priority || "Normal"} priority
                            </div>
                            <div className="tp-hw-row-actions">
                              <button
                                type="button"
                                className="tp-hw-action-btn is-copy"
                                onClick={() => copyTextSafely(singleCopy, "Homework copied.")}
                              >
                                <Copy size={14} aria-hidden="true" />
                                <span>Copy</span>
                              </button>
                              <button
                                type="button"
                                className="tp-hw-action-btn"
                                aria-label="View homework details"
                                onClick={() => setDetailHw(hw)}
                              >
                                <Eye size={15} />
                              </button>
                              <button
                                type="button"
                                className="tp-hw-action-btn"
                                aria-label="Edit homework"
                                onClick={() => openEditModal(hw)}
                              >
                                <Pencil size={14} />
                              </button>
                              <button
                                type="button"
                                className="tp-hw-action-btn is-reuse"
                                aria-label="Reuse homework"
                                onClick={() => openReuseModal(hw)}
                              >
                                <RotateCcw size={14} />
                              </button>
                              <button
                                type="button"
                                className="tp-hw-action-btn is-del"
                                aria-label="Delete homework"
                                onClick={() => setDeleteTarget(hw)}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </article>
                        );
                      })}
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* TAB 2: CLASS BROADCASTER (43-46) */}
      {activeTab === "cast" && (
        <>
          {assignedClassTeacher.length === 0 ? (
            <div className="tp-panel">
              <h2 className="tp-panel-title">Class Teacher Access Required</h2>
              <p className="tp-notif-copy" style={{ marginTop: 8, marginBottom: 0 }}>
                Only assigned Class Teachers can open the Class Broadcaster. You can still submit homework for any class in the &quot;My Submissions&quot; tab.
              </p>
            </div>
          ) : (
            <>
              <div className="tp-cast-banner">
                <div className="tp-cast-top">
                  <div>
                    <h2>Class Broadcaster</h2>
                    <p>Share approved homework with families.</p>
                  </div>
                  <img
                    src={noticesIcon}
                    alt=""
                    style={{ width: 52, height: 52, objectFit: "contain" }}
                  />
                </div>
                <div className="tp-cast-controls">
                  <DeepPillSelect
                    ariaLabel="Broadcast class"
                    className="w-full"
                    value={castClassId}
                    onChange={(val) => setCastClassId(val)}
                    placeholder="Select class"
                    options={assignedClassTeacher.map((c) => ({
                      value: c._id || c.id,
                      label: formatClassLabel(c.name, c.section),
                    }))}
                  />
                  <button
                    type="button"
                    className="tp-cast-date-btn"
                    onClick={() => setWeekPickerTarget("cast")}
                  >
                    <Calendar size={16} aria-hidden="true" />
                    <span>{formatDateShort(castDate)}</span>
                  </button>
                </div>
              </div>

              {/* Subject Submission Tracker */}
              <section className="tp-panel">
                <h2 style={{ fontSize: 18, fontWeight: 800, margin: 0 }}>
                  Subject Submission Tracker
                </h2>
                <p className="tp-notif-copy" style={{ margin: "4px 0 0" }}>
                  <strong>{castApprovedSubjects.size}</strong> approved{" "}
                  {castApprovedSubjects.size === 1 ? "subject" : "subjects"} ·{" "}
                  {currentCastClassLabel} · {formatDateLong(castDate)}
                </p>

                <div className="tp-track-grid">
                  {castMappedSubjects.map((subj) => {
                    const key = subj.toLowerCase();
                    const isApp = castApprovedSubjects.has(key);
                    const isPend = !isApp && castPendingSubjects.has(key);
                    return (
                      <div
                        key={subj}
                        className={`tp-track-tile ${
                          isApp ? "is-approved" : isPend ? "is-pending" : "is-missing"
                        }`}
                      >
                        <strong>
                          {isApp && <Check size={14} aria-hidden="true" />}
                          {subj}
                        </strong>
                        <span>
                          {isApp
                            ? "Approved"
                            : isPend
                              ? "Pending approval"
                              : "Not submitted"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Consolidated Homework + WhatsApp Preview */}
              <div className="tp-cast-split">
                <section className="tp-panel">
                  <h2 style={{ fontSize: 18, fontWeight: 800, margin: "0 0 12px" }}>
                    Consolidated Homework
                  </h2>
                  {loadingCast ? (
                    <HomeworkSkeleton rows={3} />
                  ) : castApprovedList.length === 0 ? (
                    <p className="tp-notif-copy" style={{ margin: 0 }}>
                      No approved homework available for {currentCastClassLabel} on{" "}
                      {formatDateShort(castDate)}.
                    </p>
                  ) : (
                    <div style={{ display: "grid", gap: 12 }}>
                      {castApprovedList.map((hw) => (
                        <article
                          key={hw._id}
                          style={{
                            borderRadius: 16,
                            padding: 14,
                            background: "#f6f8ff",
                            border: "1px solid #e3e8f6",
                          }}
                        >
                          <div className="tp-hw-item-top">
                            <div className="tp-hw-subject-row">
                              <span className="tp-hw-subject">{hw.subjectName}</span>
                              <span className="tp-sa-pill is-present">Approved</span>
                            </div>
                            <div className="tp-hw-dates">
                              <strong>{formatDateShort(hw.homeworkDate)}</strong>
                              <span>Due {formatDateShort(hw.submissionDate)}</span>
                            </div>
                          </div>
                          <div className="tp-hw-author">{hw.teacherName || "Teacher"}</div>
                          <h3 className="tp-hw-title">{hw.title}</h3>
                          <p className="tp-hw-desc">{hw.description}</p>
                          <div className="tp-hw-tags" style={{ marginBottom: 0 }}>
                            {hw.homeworkType || "Home Assignment"} · {hw.priority || "Normal"} priority
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </section>

                <section className="tp-panel">
                  <h2
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      fontSize: 18,
                      fontWeight: 800,
                      margin: "0 0 12px",
                    }}
                  >
                    <MessageCircle size={19} color="#0b6b45" aria-hidden="true" />
                    <span>WhatsApp Preview</span>
                  </h2>
                  <div className="tp-wa-preview">
                    {whatsappMessage || "Approved homework message will appear here."}
                  </div>
                  <div className="tp-share-row">
                    <button
                      type="button"
                      className="tp-btn-soft"
                      disabled={!whatsappMessage}
                      onClick={() => copyTextSafely(whatsappMessage, "Broadcast message copied.")}
                    >
                      Copy
                    </button>
                    <a
                      href={
                        whatsappMessage
                          ? `https://wa.me/?text=${encodeURIComponent(whatsappMessage)}`
                          : undefined
                      }
                      target="_blank"
                      rel="noreferrer"
                      className="tp-comm-btn is-wa"
                      style={{
                        pointerEvents: whatsappMessage ? "auto" : "none",
                        opacity: whatsappMessage ? 1 : 0.5,
                      }}
                    >
                      WhatsApp
                    </a>
                    <button
                      type="button"
                      className="tp-export-btn tp-export-btn--pdf"
                      style={{ height: 44, justifyContent: "center" }}
                      disabled={!castApprovedList.length}
                      onClick={handleDownloadCastPdf}
                    >
                      <FileDown size={15} aria-hidden="true" />
                      <span>PDF</span>
                    </button>
                  </div>
                </section>
              </div>
            </>
          )}
        </>
      )}

      {/* Seven-Day Picker Modal (35) */}
      {weekPickerTarget && (
        <div
          className="tp-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setWeekPickerTarget(null);
          }}
        >
          <section className="tp-dialog tp-dialog--narrow" role="dialog" aria-modal="true">
            <div className="tp-dialog-head">
              <div>
                <h2 className="tp-dialog-title">Select School Date</h2>
                <p className="tp-dialog-sub">Last 7 retained school days (IST)</p>
              </div>
              <button
                type="button"
                className="tp-dialog-close"
                aria-label="Close date picker"
                onClick={() => setWeekPickerTarget(null)}
              >
                <X size={20} />
              </button>
            </div>
            <div className="tp-week-picker-grid">
              {retainedSevenDays.map((day) => {
                const selected =
                  weekPickerTarget === "mine"
                    ? dateChip === "custom" && customDate === day.key
                    : castDate === day.key;
                return (
                  <button
                    key={day.key}
                    type="button"
                    className={`tp-day-pick ${selected ? "is-selected" : ""}`}
                    onClick={() => {
                      if (weekPickerTarget === "mine") {
                        setCustomDate(day.key);
                        setDateChip("custom");
                      } else {
                        setCastDate(day.key);
                      }
                      setWeekPickerTarget(null);
                    }}
                  >
                    <span>{day.weekday}</span>
                    <strong>{day.day}</strong>
                    <span>{day.isToday ? "Today" : day.monthShort}</span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* Filters Sheet Modal (34) */}
      {filterSheetOpen && (
        <div
          className="tp-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setFilterSheetOpen(false);
          }}
        >
          <section className="tp-dialog tp-dialog--narrow" role="dialog" aria-modal="true">
            <div className="tp-dialog-head">
              <h2 className="tp-dialog-title">Filter Homework</h2>
              <button
                type="button"
                className="tp-dialog-close"
                aria-label="Close filters"
                onClick={() => setFilterSheetOpen(false)}
              >
                <X size={20} />
              </button>
            </div>
            <div className="tp-field">
              <label>Class</label>
              <DeepPillSelect
                ariaLabel="Filter by class"
                className="w-full"
                value={filters.classId}
                onChange={(val) => setFilters((p) => ({ ...p, classId: val }))}
                placeholder="All classes"
                options={[
                  { value: "", label: "All classes" },
                  ...allClasses.map((c) => ({
                    value: c._id,
                    label: formatClassLabel(c.name, c.section),
                  })),
                ]}
              />
            </div>
            <div className="tp-field-row">
              <div className="tp-field">
                <label>Subject</label>
                <DeepPillSelect
                  ariaLabel="Filter by subject"
                  className="w-full"
                  value={filters.subject}
                  onChange={(val) => setFilters((p) => ({ ...p, subject: val }))}
                  placeholder="All subjects"
                  options={[
                    { value: "", label: "All subjects" },
                    ...allSubjects.map((s) => ({ value: s.name, label: s.name })),
                  ]}
                />
              </div>
              <div className="tp-field">
                <label>Status</label>
                <DeepPillSelect
                  ariaLabel="Filter by status"
                  className="w-full"
                  value={filters.status}
                  onChange={(val) => setFilters((p) => ({ ...p, status: val }))}
                  placeholder="All statuses"
                  options={[
                    { value: "", label: "All statuses" },
                    { value: "approved", label: "Approved" },
                    { value: "pending", label: "Pending" },
                    { value: "rejected", label: "Rejected" },
                  ]}
                />
              </div>
            </div>
            <div className="tp-field-row">
              <div className="tp-field">
                <label>Type</label>
                <DeepPillSelect
                  ariaLabel="Filter by type"
                  className="w-full"
                  value={filters.type}
                  onChange={(val) => setFilters((p) => ({ ...p, type: val }))}
                  placeholder="All types"
                  options={[
                    { value: "", label: "All types" },
                    ...HW_TYPES.map((t) => ({ value: t, label: t })),
                  ]}
                />
              </div>
              <div className="tp-field">
                <label>Priority</label>
                <DeepPillSelect
                  ariaLabel="Filter by priority"
                  className="w-full"
                  value={filters.priority}
                  onChange={(val) => setFilters((p) => ({ ...p, priority: val }))}
                  placeholder="All priorities"
                  options={[
                    { value: "", label: "All priorities" },
                    ...HW_PRIORITIES.map((p) => ({ value: p, label: p })),
                  ]}
                />
              </div>
            </div>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button
                type="button"
                className="tp-btn-soft"
                onClick={() =>
                  setFilters({ classId: "", subject: "", type: "", status: "", priority: "" })
                }
              >
                Clear All
              </button>
              <button
                type="button"
                className="tp-btn-primary"
                onClick={() => setFilterSheetOpen(false)}
              >
                Apply Filters
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Create / Edit / Reuse Modal (36, 38, 39, 40, 42) */}
      {formOpen && (
        <div
          className="tp-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) requestCloseForm();
          }}
        >
          <section
            className="tp-dialog"
            style={{ width: "min(100%, 560px)" }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="tp-hw-form-title"
          >
            <div className="tp-dialog-head">
              <div>
                <h2 id="tp-hw-form-title" className="tp-dialog-title">
                  {formMode === "edit"
                    ? "Edit Homework"
                    : formMode === "reuse"
                      ? "Reuse Homework"
                      : "Create Homework"}
                </h2>
                <p className="tp-dialog-sub">Submit an assignment for approval</p>
              </div>
              <button
                type="button"
                className="tp-dialog-close"
                aria-label="Close homework form"
                onClick={requestCloseForm}
              >
                <X size={20} />
              </button>
            </div>

            {pendingDraft && (
              <div className="tp-draft-banner">
                <span>Unsaved homework draft found.</span>
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    type="button"
                    className="tp-btn-soft"
                    style={{ height: 32, padding: "0 10px", fontSize: 12 }}
                    onClick={() => {
                      localStorage.removeItem(draftStorageKey);
                      setPendingDraft(null);
                    }}
                  >
                    Discard
                  </button>
                  <button
                    type="button"
                    className="tp-btn-primary"
                    style={{ height: 32, padding: "0 10px", fontSize: 12 }}
                    onClick={() => {
                      setForm({
                        classId: pendingDraft.classId || "",
                        section: pendingDraft.section || "",
                        subjectId: pendingDraft.subjectId || "",
                        homeworkDate: pendingDraft.homeworkDate || todayKey,
                        submissionDate: pendingDraft.submissionDate || shiftDateKey(todayKey, 1),
                        homeworkType: pendingDraft.homeworkType || "Home Assignment",
                        priority: pendingDraft.priority || "Normal",
                        title: pendingDraft.title || "",
                        description: pendingDraft.description || "",
                      });
                      setFormDirty(true);
                      setPendingDraft(null);
                    }}
                  >
                    Restore Draft
                  </button>
                </div>
              </div>
            )}

            <form onSubmit={(e) => submitHomeworkForm(e, false)}>
              {/* Section 1: Class & Subject */}
              <div className="tp-hw-form-card">
                <h3>
                  <BookOpen size={16} aria-hidden="true" />
                  <span>Class &amp; Subject</span>
                </h3>
                <div className="tp-field-row">
                  <div className="tp-field" style={{ marginBottom: 0 }}>
                    <label>Class</label>
                    <DeepPillSelect
                      ariaLabel="Class"
                      className="w-full"
                      value={form.classId}
                      onChange={(val) => {
                        const cls = allClasses.find((c) => c._id === val);
                        setFormDirty(true);
                        setForm((p) => ({
                          ...p,
                          classId: val,
                          section: cls?.section || "",
                          subjectId: "",
                        }));
                      }}
                      placeholder="Select class"
                      options={[
                        { value: "", label: "Select class" },
                        ...allClasses.map((c) => ({
                          value: c._id,
                          label: formatClassLabel(c.name, c.section),
                        })),
                      ]}
                    />
                  </div>
                  <div className="tp-field" style={{ marginBottom: 0 }}>
                    <label>Subject</label>
                    <DeepPillSelect
                      ariaLabel="Subject"
                      className="w-full"
                      value={form.subjectId}
                      onChange={(val) => {
                        setFormDirty(true);
                        setForm((p) => ({ ...p, subjectId: val }));
                      }}
                      placeholder="Select subject"
                      options={[
                        { value: "", label: "Select subject" },
                        ...formSubjects.map((s) => ({
                          value: s._id,
                          label: s.name,
                        })),
                      ]}
                    />
                  </div>
                </div>
              </div>

              {/* Section 2: Schedule & Type */}
              <div className="tp-hw-form-card">
                <h3>
                  <Calendar size={16} aria-hidden="true" />
                  <span>Schedule &amp; Type</span>
                </h3>
                <div className="tp-field-row">
                  <div className="tp-field">
                    <label htmlFor="tp-hw-date">Homework Date</label>
                    <input
                      id="tp-hw-date"
                      type="date"
                      value={form.homeworkDate}
                      min={earliestAllowedKey}
                      max={todayKey}
                      onChange={(e) => {
                        setFormDirty(true);
                        setForm((p) => ({ ...p, homeworkDate: e.target.value }));
                      }}
                      required
                    />
                  </div>
                  <div className="tp-field">
                    <label htmlFor="tp-hw-due">Submission Due</label>
                    <input
                      id="tp-hw-due"
                      type="date"
                      value={form.submissionDate}
                      min={form.homeworkDate}
                      onChange={(e) => {
                        setFormDirty(true);
                        setForm((p) => ({ ...p, submissionDate: e.target.value }));
                      }}
                      required
                    />
                  </div>
                </div>
                <div className="tp-field-row">
                  <div className="tp-field" style={{ marginBottom: 0 }}>
                    <label>Homework Type</label>
                    <DeepPillSelect
                      ariaLabel="Homework Type"
                      className="w-full"
                      value={form.homeworkType}
                      onChange={(val) => {
                        setFormDirty(true);
                        setForm((p) => ({ ...p, homeworkType: val }));
                      }}
                      options={HW_TYPES.map((t) => ({ value: t, label: t }))}
                    />
                  </div>
                  <div className="tp-field" style={{ marginBottom: 0 }}>
                    <label>Priority</label>
                    <DeepPillSelect
                      ariaLabel="Priority"
                      className="w-full"
                      value={form.priority}
                      onChange={(val) => {
                        setFormDirty(true);
                        setForm((p) => ({ ...p, priority: val }));
                      }}
                      options={HW_PRIORITIES.map((p) => ({ value: p, label: p }))}
                    />
                  </div>
                </div>
              </div>

              {/* Section 3: Homework Content */}
              <div className="tp-hw-form-card">
                <h3>
                  <Edit3 size={16} aria-hidden="true" />
                  <span>Homework Content</span>
                </h3>
                <div className="tp-field">
                  <label htmlFor="tp-hw-title">Homework Title</label>
                  <input
                    id="tp-hw-title"
                    placeholder="Lesson or topic"
                    value={form.title}
                    onChange={(e) => {
                      setFormDirty(true);
                      setForm((p) => ({ ...p, title: e.target.value }));
                    }}
                    required
                  />
                </div>
                <div className="tp-field" style={{ marginBottom: 0 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <label htmlFor="tp-hw-desc">Detailed Instructions</label>
                    <small style={{ color: "#6b7594", fontWeight: 700 }}>
                      {countUnicodeChars(form.description)} characters
                    </small>
                  </div>
                  <textarea
                    id="tp-hw-desc"
                    rows={4}
                    placeholder="Enter tasks in English or Hindi"
                    value={form.description}
                    onChange={(e) => {
                      setFormDirty(true);
                      setForm((p) => ({ ...p, description: e.target.value }));
                    }}
                    required
                  />
                </div>
                <div className="tp-quick-tpls">
                  {QUICK_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl}
                      type="button"
                      className="tp-quick-tpl"
                      onClick={() => appendTemplate(tpl)}
                    >
                      {tpl}
                    </button>
                  ))}
                </div>
              </div>

              {/* Duplicate Warning (40) */}
              {duplicateWarning && (
                <div className="tp-draft-banner" role="alert">
                  <span>
                    Homework already exists for this class, subject &amp; date ({duplicateWarning.existing?.title}).
                  </span>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      type="button"
                      className="tp-btn-soft"
                      style={{ height: 34, fontSize: 12 }}
                      onClick={() => setDuplicateWarning(null)}
                    >
                      Review
                    </button>
                    <button
                      type="button"
                      className="tp-btn-primary"
                      style={{ height: 34, fontSize: 12 }}
                      onClick={() => submitHomeworkForm(null, true)}
                    >
                      Submit Additional
                    </button>
                  </div>
                </div>
              )}

              {formError && (
                <p role="alert" style={{ color: "#b4232c", fontSize: 13, fontWeight: 700, margin: "0 0 10px" }}>
                  {formError}
                </p>
              )}

              <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
                <button type="button" className="tp-btn-soft" onClick={requestCloseForm}>
                  Cancel
                </button>
                <button type="submit" className="tp-btn-primary" disabled={savingForm}>
                  <Check size={16} aria-hidden="true" />
                  <span>
                    {savingForm
                      ? "Saving..."
                      : formMode === "edit"
                        ? "Save Changes"
                        : "Submit Homework"}
                  </span>
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Details Modal (37) */}
      {detailHw && (
        <div
          className="tp-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDetailHw(null);
          }}
        >
          <section className="tp-dialog tp-dialog--narrow" role="dialog" aria-modal="true">
            <div className="tp-dialog-head">
              <div>
                <h2 className="tp-dialog-title">{detailHw.subjectName || "Homework"}</h2>
                <p className="tp-dialog-sub">
                  {formatClassLabel(detailHw.className, detailHw.section)} ·{" "}
                  {formatDateShort(detailHw.homeworkDate)}
                </p>
              </div>
              <button
                type="button"
                className="tp-dialog-close"
                aria-label="Close homework details"
                onClick={() => setDetailHw(null)}
              >
                <X size={20} />
              </button>
            </div>
            <span className={`tp-sa-pill ${normalizeStatus(detailHw.status).cls}`}>
              {normalizeStatus(detailHw.status).label}
            </span>
            <h3 className="tp-hw-title" style={{ marginTop: 12 }}>
              {detailHw.title}
            </h3>
            <p className="tp-hw-desc" style={{ marginTop: 6 }}>
              {detailHw.description}
            </p>
            <div className="tp-hw-tags" style={{ marginBottom: 0 }}>
              Due: {formatDateShort(detailHw.submissionDate)} ·{" "}
              {detailHw.homeworkType || "Home Assignment"} ·{" "}
              {detailHw.priority || "Normal"} priority
            </div>
          </section>
        </div>
      )}

      {/* Delete Confirmation Modal (41) */}
      {deleteTarget && (
        <div
          className="tp-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDeleteTarget(null);
          }}
        >
          <section className="tp-dialog tp-dialog--narrow" role="dialog" aria-modal="true">
            <div className="tp-dialog-head">
              <h2 className="tp-dialog-title">Delete Homework</h2>
              <button
                type="button"
                className="tp-dialog-close"
                aria-label="Close delete confirmation"
                onClick={() => setDeleteTarget(null)}
              >
                <X size={20} />
              </button>
            </div>
            <p className="tp-notif-copy">
              Delete <strong>{deleteTarget.title}</strong> ({deleteTarget.subjectName} ·{" "}
              {formatClassLabel(deleteTarget.className, deleteTarget.section)})? This cannot be undone.
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button
                type="button"
                className="tp-btn-soft"
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="tp-logout-btn"
                disabled={deleting}
                onClick={handleConfirmDelete}
              >
                {deleting ? "Deleting..." : "Delete"}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Manual Copy Fallback Modal (46) */}
      {manualCopyText && (
        <div
          className="tp-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setManualCopyText("");
          }}
        >
          <section className="tp-dialog tp-dialog--narrow" role="dialog" aria-modal="true">
            <div className="tp-dialog-head">
              <h2 className="tp-dialog-title">Copy Homework Text</h2>
              <button
                type="button"
                className="tp-dialog-close"
                aria-label="Close manual copy"
                onClick={() => setManualCopyText("")}
              >
                <X size={20} />
              </button>
            </div>
            <p className="tp-notif-copy">
              Automatic clipboard access was blocked. Select and copy the text below:
            </p>
            <textarea
              readOnly
              rows={9}
              value={manualCopyText}
              onFocus={(e) => e.target.select()}
              style={{
                width: "100%",
                borderRadius: 14,
                border: "1px solid #d5ddf3",
                padding: 12,
                fontSize: 13,
                fontFamily: "ui-monospace, monospace",
              }}
            />
          </section>
        </div>
      )}
    </TeacherShell>
  );
};

export default TeacherHomeworkView;
