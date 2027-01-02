import React, { useState, useEffect, useMemo, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Calendar,
  Plus,
  Trash2,
  Save,
  Clock,
  Download,
  X,
  AlertCircle,
  AlertTriangle,
  Copy,
  Undo2,
  LayoutGrid,
  List,
  Rows3,
  Settings2,
  Sparkles,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  Coffee,
  Repeat,
  Pencil,
} from "lucide-react";
import Modal from "../components/ui/Modal";
import Button from "../components/ui/Button";
import CopyModal from "../components/ui/CopyModal";
import AcademicSelect from "../components/ui/AcademicSelect";
import { TableSkeleton } from "../components/ui/Skeleton";
import { useToast } from "../context/ToastContext";
import api from "../services/api";
import { STALE_TIMES, queryKeys } from "../lib/queryKeys";
import { invalidateTimetableQueries } from "../lib/queryClient";
import "./academicManagement.css";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const SLOT_TYPES = ["Theory", "Lab", "Project", "Break"];
const TEMPLATE_STORAGE_KEY = "lfes_timetable_period_template_v1";

const DEFAULT_TEMPLATE = [
  { id: "p1", name: "Period 1", type: "Theory", startTime: "08:00 AM", endTime: "08:45 AM" },
  { id: "p2", name: "Period 2", type: "Theory", startTime: "08:45 AM", endTime: "09:30 AM" },
  { id: "p3", name: "Period 3", type: "Theory", startTime: "09:30 AM", endTime: "10:15 AM" },
  { id: "p4", name: "Short Break", type: "Break", startTime: "10:15 AM", endTime: "10:35 AM" },
  { id: "p5", name: "Period 4", type: "Theory", startTime: "10:35 AM", endTime: "11:20 AM" },
  { id: "p6", name: "Period 5", type: "Lab", startTime: "11:20 AM", endTime: "12:05 PM" },
  { id: "p7", name: "Period 6", type: "Theory", startTime: "12:05 PM", endTime: "12:50 PM" },
];

const parseTimeToMinutes = (str) => {
  if (!str || typeof str !== "string") return null;
  const cleaned = str.trim().toUpperCase();
  const match12 = cleaned.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/);
  if (match12) {
    let h = parseInt(match12[1], 10);
    const m = parseInt(match12[2], 10);
    const ap = match12[3];
    if (h < 1 || h > 12 || m < 0 || m > 59) return null;
    if (ap === "PM" && h !== 12) h += 12;
    if (ap === "AM" && h === 12) h = 0;
    return h * 60 + m;
  }
  const match24 = cleaned.match(/^(\d{1,2}):(\d{2})$/);
  if (match24) {
    const h = parseInt(match24[1], 10);
    const m = parseInt(match24[2], 10);
    if (h < 0 || h > 23 || m < 0 || m > 59) return null;
    return h * 60 + m;
  }
  return null;
};

const formatMinutesDuration = (startStr, endStr) => {
  const s = parseTimeToMinutes(startStr);
  const e = parseTimeToMinutes(endStr);
  if (s === null || e === null || e <= s) return "Invalid";
  return `${e - s} min`;
};

const incrementTime = (timeStr, minutesToAdd = 45) => {
  const mins = parseTimeToMinutes(timeStr);
  if (mins === null) return "09:00 AM";
  const next = (mins + minutesToAdd) % (24 * 60);
  const h24 = Math.floor(next / 60);
  const m = next % 60;
  const ap = h24 >= 12 ? "PM" : "AM";
  let h12 = h24 % 12;
  if (h12 === 0) h12 = 12;
  return `${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${ap}`;
};

const getEntityId = (val) => (val && typeof val === "object" ? val._id : val) || "";

const getTypeClass = (type) => {
  const t = String(type || "Theory").toLowerCase();
  if (t.includes("lab") || t.includes("practical")) return "lab";
  if (t.includes("project")) return "project";
  if (t.includes("break")) return "break";
  return "theory";
};

const loadTemplate = () => {
  try {
    const raw = window.localStorage.getItem(TEMPLATE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_TEMPLATE;
};

const TimetableManagement = () => {
  const { addToast } = useToast();

  const [selectedClass, setSelectedClass] = useState("");
  const [selectedSemester, setSelectedSemester] = useState("Annual Term");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [timetable, setTimetable] = useState(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  // View mode: Daily View on mobile, Weekly Grid on desktop
  const [viewMode, setViewMode] = useState(() =>
    typeof window !== "undefined" && window.innerWidth < 768 ? "daily" : "grid"
  );
  const [activeDay, setActiveDay] = useState("Monday");
  const [showConflictPanel, setShowConflictPanel] = useState(true);

  // Quick Assign / Edit Drawer State
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMeta, setDrawerMeta] = useState({ dayIndex: 0, slotIndex: null, rowHint: 0 });
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [slotDraft, setSlotDraft] = useState({
    startTime: "08:00 AM",
    endTime: "08:45 AM",
    type: "Theory",
    subject: "",
    teacher: "",
    label: "",
  });

  // Quick Row Timing Editor Modal
  const [rowTimeModal, setRowTimeModal] = useState(null); // { rowIdx, startTime, endTime }

  // Period Template State (local persistence)
  const [periodTemplate, setPeriodTemplate] = useState(loadTemplate);

  // Modals
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isCopyModalOpen, setIsCopyModalOpen] = useState(false);
  const [sourceDayForCopy, setSourceDayForCopy] = useState(null);

  // Undo State
  const [lastAuditLogId, setLastAuditLogId] = useState(null);
  const [undoTimeLeft, setUndoTimeLeft] = useState(0);

  // ── TanStack Queries (reuse shared caches) ──
  const classesQuery = useQuery({
    queryKey: queryKeys.classes.list(),
    staleTime: STALE_TIMES.MASTER,
    queryFn: async ({ signal }) => {
      const res = await api.get("/admin/classes", { signal });
      return res.data.data || [];
    },
  });

  const subjectsQuery = useQuery({
    queryKey: queryKeys.subjects.list(),
    staleTime: STALE_TIMES.MASTER,
    queryFn: async ({ signal }) => {
      const res = await api.get("/admin/academic/subjects", { signal });
      return res.data.data || [];
    },
  });

  const teachersQuery = useQuery({
    queryKey: queryKeys.teachers.list(),
    staleTime: STALE_TIMES.LIST,
    queryFn: async ({ signal }) => {
      const res = await api.get("/teachers", { signal });
      const teacherData = res.data.data;
      return Array.isArray(teacherData) ? teacherData : teacherData?.teachers || [];
    },
  });

  // Fetch Class Subject Mappings so selecting a Subject auto-fills its mapped Teacher!
  const mappingsQuery = useQuery({
    queryKey: queryKeys.subjects.mappings(selectedClass),
    staleTime: STALE_TIMES.MASTER,
    enabled: Boolean(selectedClass),
    queryFn: async ({ signal }) => {
      const res = await api.get(`/admin/academic/classes/${selectedClass}/subjects`, { signal });
      return res.data?.success ? res.data.data || [] : [];
    },
  });

  const workingDaysQuery = useQuery({
    queryKey: queryKeys.timetable.workingDays(),
    staleTime: STALE_TIMES.MASTER,
    queryFn: async ({ signal }) => {
      const res = await api.get("/settings/working-days", { signal });
      return Array.isArray(res.data.data) && res.data.data.length > 0 ? res.data.data : DAYS;
    },
  });

  const classes = useMemo(() => classesQuery.data || [], [classesQuery.data]);
  const subjects = useMemo(() => subjectsQuery.data || [], [subjectsQuery.data]);
  const teachers = useMemo(() => teachersQuery.data || [], [teachersQuery.data]);
  const classMappings = useMemo(() => mappingsQuery.data || [], [mappingsQuery.data]);
  const workingDays = useMemo(() => workingDaysQuery.data || DAYS, [workingDaysQuery.data]);

  // Fast lookup maps
  const subjectMap = useMemo(() => {
    const m = new Map();
    subjects.forEach((s) => m.set(String(s._id), s));
    return m;
  }, [subjects]);

  const teacherMap = useMemo(() => {
    const m = new Map();
    teachers.forEach((t) => m.set(String(t._id), t));
    return m;
  }, [teachers]);

  // subjectId -> mapped teacherId for the selected class
  const mappedTeacherBySubject = useMemo(() => {
    const m = new Map();
    classMappings.forEach((item) => {
      const sid = getEntityId(item?.subject);
      const tid = getEntityId(item?.teacher);
      if (sid && tid) m.set(String(sid), String(tid));
    });
    return m;
  }, [classMappings]);

  const resolveSubjectName = useCallback((subjectVal) => {
    if (!subjectVal) return "Unassigned Subject";
    if (typeof subjectVal === "object" && subjectVal.name) return subjectVal.name;
    return subjectMap.get(String(subjectVal))?.name || "Unknown Subject";
  }, [subjectMap]);

  const resolveTeacherName = useCallback((teacherVal) => {
    if (!teacherVal) return "Unassigned Teacher";
    if (typeof teacherVal === "object" && (teacherVal.firstName || teacherVal.lastName)) {
      return [teacherVal.firstName, teacherVal.lastName].filter(Boolean).join(" ").trim();
    }
    const found = teacherMap.get(String(teacherVal));
    return found ? [found.firstName, found.lastName].filter(Boolean).join(" ").trim() : "Unknown Teacher";
  }, [teacherMap]);

  // Persist period template
  useEffect(() => {
    try {
      window.localStorage.setItem(TEMPLATE_STORAGE_KEY, JSON.stringify(periodTemplate));
    } catch {
      // ignore
    }
  }, [periodTemplate]);

  // Auto-select first class once loaded
  useEffect(() => {
    if (!selectedClass && classes.length > 0) {
      setSelectedClass(classes[0]._id);
    }
  }, [classes, selectedClass]);

  useEffect(() => {
    if (workingDays.length > 0 && !workingDays.includes(activeDay)) {
      setActiveDay(workingDays[0]);
    }
  }, [workingDays, activeDay]);

  const initEmptyTimetable = useCallback(() => ({
    class: selectedClass,
    semester: selectedSemester,
    academicYear: new Date().getFullYear().toString(),
    weeklySchedule: workingDays.map((day) => ({ day, slots: [] })),
  }), [selectedClass, selectedSemester, workingDays]);

  const fetchTimetable = useCallback(async () => {
    if (!selectedClass) return;
    try {
      setLoading(true);
      const res = await api.get(`/timetable/class/${selectedClass}`);
      if (res.data.success && res.data.data) {
        const fetched = {
          ...res.data.data,
          weeklySchedule: Array.isArray(res.data.data.weeklySchedule)
            ? [...res.data.data.weeklySchedule]
            : [],
        };
        const existingDays = fetched.weeklySchedule.map((d) => d.day);
        workingDays.forEach((day) => {
          if (!existingDays.includes(day)) {
            fetched.weeklySchedule.push({ day, slots: [] });
          }
        });
        fetched.weeklySchedule.sort(
          (a, b) => workingDays.indexOf(a.day) - workingDays.indexOf(b.day)
        );
        setTimetable(fetched);
      } else {
        setTimetable(initEmptyTimetable());
      }
      setHasUnsavedChanges(false);
    } catch (error) {
      if (error.response?.status === 404) {
        setTimetable(initEmptyTimetable());
        setHasUnsavedChanges(false);
      } else {
        addToast("Error fetching timetable", "error");
      }
    } finally {
      setLoading(false);
    }
  }, [selectedClass, workingDays, initEmptyTimetable, addToast]);

  useEffect(() => {
    if (selectedClass) {
      fetchTimetable();
      setLastAuditLogId(null);
      setUndoTimeLeft(0);
    }
  }, [selectedClass, selectedSemester, fetchTimetable]);

  useEffect(() => {
    let timer;
    if (undoTimeLeft > 0) {
      timer = setTimeout(() => setUndoTimeLeft((t) => t - 1), 1000);
    } else if (undoTimeLeft === 0 && lastAuditLogId) {
      setLastAuditLogId(null);
    }
    return () => clearTimeout(timer);
  }, [undoTimeLeft, lastAuditLogId]);

  // ── Real-time Conflict Detection ──
  const { conflicts, conflictKeySet } = useMemo(() => {
    const list = [];
    const keys = new Set();
    if (!timetable?.weeklySchedule) return { conflicts: list, conflictKeySet: keys };

    timetable.weeklySchedule.forEach((dayData, dayIndex) => {
      const slots = dayData.slots || [];
      slots.forEach((slot, slotIndex) => {
        const key = `${dayIndex}-${slotIndex}`;
        const startM = parseTimeToMinutes(slot.startTime);
        const endM = parseTimeToMinutes(slot.endTime);

        if (startM === null || endM === null) {
          keys.add(key);
          list.push({
            id: `${key}-timefmt`,
            dayIndex,
            slotIndex,
            day: dayData.day,
            message: `Invalid time (${slot.startTime || "?"} – ${slot.endTime || "?"})`,
          });
        } else if (endM <= startM) {
          keys.add(key);
          list.push({
            id: `${key}-duration`,
            dayIndex,
            slotIndex,
            day: dayData.day,
            message: `End time must be after start time`,
          });
        }

        if (slot.type === "Break") {
          if (!String(slot.label || "").trim()) {
            keys.add(key);
            list.push({
              id: `${key}-label`,
              dayIndex,
              slotIndex,
              day: dayData.day,
              message: `Break label missing at ${slot.startTime}`,
            });
          }
        } else {
          if (!getEntityId(slot.subject)) {
            keys.add(key);
            list.push({
              id: `${key}-subject`,
              dayIndex,
              slotIndex,
              day: dayData.day,
              message: `Subject missing on Period ${slotIndex + 1}`,
            });
          }
          if (!getEntityId(slot.teacher)) {
            keys.add(key);
            list.push({
              id: `${key}-teacher`,
              dayIndex,
              slotIndex,
              day: dayData.day,
              message: `Teacher missing on Period ${slotIndex + 1}`,
            });
          }
        }
      });

      for (let i = 0; i < slots.length; i++) {
        const aS = parseTimeToMinutes(slots[i].startTime);
        const aE = parseTimeToMinutes(slots[i].endTime);
        if (aS === null || aE === null || aE <= aS) continue;
        for (let j = i + 1; j < slots.length; j++) {
          const bS = parseTimeToMinutes(slots[j].startTime);
          const bE = parseTimeToMinutes(slots[j].endTime);
          if (bS === null || bE === null || bE <= bS) continue;
          if (aS < bE && bS < aE) {
            keys.add(`${dayIndex}-${i}`);
            keys.add(`${dayIndex}-${j}`);
            list.push({
              id: `${dayIndex}-${i}-${j}-overlap`,
              dayIndex,
              slotIndex: j,
              day: dayData.day,
              message: `Period ${i + 1} overlaps Period ${j + 1}`,
            });
          }
        }
      }
    });

    return { conflicts: list, conflictKeySet: keys };
  }, [timetable]);

  // ── Live KPIs ──
  const stats = useMemo(() => {
    let totalPeriods = 0;
    const subjectSet = new Set();
    const teacherSet = new Set();
    (timetable?.weeklySchedule || []).forEach((d) => {
      (d.slots || []).forEach((slot) => {
        totalPeriods += 1;
        if (slot.type !== "Break") {
          const sid = getEntityId(slot.subject);
          const tid = getEntityId(slot.teacher);
          if (sid) subjectSet.add(String(sid));
          if (tid) teacherSet.add(String(tid));
        }
      });
    });
    return {
      totalPeriods,
      subjectsScheduled: subjectSet.size,
      facultyAssigned: teacherSet.size,
      conflictCount: conflicts.length,
    };
  }, [timetable, conflicts.length]);

  // Clean row count: only show existing periods (minimum 1 if empty so user can start easily)
  const visibleRowCount = useMemo(() => {
    const counts = (timetable?.weeklySchedule || []).map((d) => (d.slots || []).length);
    return Math.max(1, ...counts);
  }, [timetable]);

  // Reference time for each row
  const getRowTimeObj = useCallback((rowIdx) => {
    for (const d of timetable?.weeklySchedule || []) {
      const s = d.slots?.[rowIdx];
      if (s?.startTime && s?.endTime) {
        return { startTime: s.startTime, endTime: s.endTime };
      }
    }
    const tpl = periodTemplate[rowIdx];
    if (tpl) return { startTime: tpl.startTime, endTime: tpl.endTime };
    // Auto-increment from previous row
    if (rowIdx > 0) {
      const prev = getRowTimeObj(rowIdx - 1);
      return { startTime: prev.endTime, endTime: incrementTime(prev.endTime, 45) };
    }
    return { startTime: "08:00 AM", endTime: "08:45 AM" };
  }, [timetable, periodTemplate]);

  // ── Helper: Auto-fill teacher when subject changes ──
  const handlePickSubject = (subjectId) => {
    const mappedTid = mappedTeacherBySubject.get(String(subjectId)) || "";
    setSlotDraft((prev) => ({
      ...prev,
      type: prev.type === "Break" ? "Theory" : prev.type,
      subject: subjectId,
      teacher: mappedTid || prev.teacher,
    }));
  };

  // ── Quick 1-click Assign (mapped subject chip) ──
  const applyQuickMappedSlot = (subjectId, teacherId, type = "Theory", label = "") => {
    const slotObj = {
      startTime: slotDraft.startTime.trim(),
      endTime: slotDraft.endTime.trim(),
      type,
      subject: type === "Break" ? null : subjectId,
      teacher: type === "Break" ? null : teacherId,
      label,
    };

    setTimetable((prev) => {
      const updatedSchedule = [...prev.weeklySchedule];
      const daySlots = [...(updatedSchedule[drawerMeta.dayIndex].slots || [])];
      if (drawerMeta.slotIndex === null) {
        daySlots.push(slotObj);
      } else {
        daySlots[drawerMeta.slotIndex] = slotObj;
      }
      updatedSchedule[drawerMeta.dayIndex] = {
        ...updatedSchedule[drawerMeta.dayIndex],
        slots: daySlots,
      };
      return { ...prev, weeklySchedule: updatedSchedule };
    });

    setHasUnsavedChanges(true);
    setDrawerOpen(false);
    addToast(
      type === "Break"
        ? `${label} set! Click Save Changes when done.`
        : `${resolveSubjectName(subjectId)} assigned!`,
      "success"
    );
  };

  // ── Apply same period across ALL working days (Mon–Sat) in 1 click! ──
  const applyDraftToWholeRow = () => {
    if (slotDraft.type !== "Break" && (!slotDraft.subject || !slotDraft.teacher)) {
      addToast("Pick a subject & teacher first.", "error");
      return;
    }
    const rowIdx = drawerMeta.slotIndex !== null ? drawerMeta.slotIndex : drawerMeta.rowHint;
    const slotObj = {
      startTime: slotDraft.startTime.trim(),
      endTime: slotDraft.endTime.trim(),
      type: slotDraft.type,
      subject: slotDraft.type === "Break" ? null : slotDraft.subject,
      teacher: slotDraft.type === "Break" ? null : slotDraft.teacher,
      label: slotDraft.label.trim() || (slotDraft.type === "Break" ? "Break" : ""),
    };

    setTimetable((prev) => ({
      ...prev,
      weeklySchedule: prev.weeklySchedule.map((dayData) => {
        const nextSlots = [...(dayData.slots || [])];
        if (rowIdx < nextSlots.length) {
          nextSlots[rowIdx] = { ...slotObj };
        } else {
          nextSlots.push({ ...slotObj });
        }
        return { ...dayData, slots: nextSlots };
      }),
    }));
    setHasUnsavedChanges(true);
    setDrawerOpen(false);
    addToast(`Applied to all ${workingDays.length} days! Remember to Save Changes.`, "success");
  };

  // ── One-click Copy Monday → Tue–Sat ──
  const copyMondayToAllDays = () => {
    if (!timetable?.weeklySchedule?.length) return;
    const monday = timetable.weeklySchedule[0];
    if (!monday?.slots?.length) {
      addToast(`Add periods to ${monday?.day || "Monday"} first, then copy!`, "error");
      return;
    }
    setTimetable((prev) => ({
      ...prev,
      weeklySchedule: prev.weeklySchedule.map((dayData, idx) =>
        idx === 0
          ? dayData
          : {
              ...dayData,
              slots: monday.slots.map((s) => ({
                startTime: s.startTime,
                endTime: s.endTime,
                type: s.type,
                subject: getEntityId(s.subject) || null,
                teacher: getEntityId(s.teacher) || null,
                label: s.label || "",
              })),
            }
      ),
    }));
    setHasUnsavedChanges(true);
    addToast(`Copied ${monday.day}'s ${monday.slots.length} periods to all days! Click Save Changes.`, "success");
  };

  // ── Add a brand new period row across ALL days at bottom ──
  const addPeriodRowAcrossWeek = () => {
    const t = getRowTimeObj(visibleRowCount);
    setDrawerMeta({ dayIndex: 0, slotIndex: null, rowHint: visibleRowCount });
    setSlotDraft({
      startTime: t.startTime,
      endTime: t.endTime,
      type: "Theory",
      subject: "",
      teacher: "",
      label: "",
    });
    setShowAdvanced(false);
    setDrawerOpen(true);
  };

  // ── Update row time across ALL days ──
  const saveRowTimeAcrossAllDays = (e) => {
    e.preventDefault();
    if (!rowTimeModal) return;
    if (parseTimeToMinutes(rowTimeModal.startTime) === null || parseTimeToMinutes(rowTimeModal.endTime) === null) {
      addToast("Use valid time format, e.g. 08:00 AM.", "error");
      return;
    }
    setTimetable((prev) => ({
      ...prev,
      weeklySchedule: prev.weeklySchedule.map((d) => {
        const nextSlots = [...(d.slots || [])];
        if (nextSlots[rowTimeModal.rowIdx]) {
          nextSlots[rowTimeModal.rowIdx] = {
            ...nextSlots[rowTimeModal.rowIdx],
            startTime: rowTimeModal.startTime.trim(),
            endTime: rowTimeModal.endTime.trim(),
          };
        }
        return { ...d, slots: nextSlots };
      }),
    }));
    setHasUnsavedChanges(true);
    setRowTimeModal(null);
    addToast("Period timing updated across all days.", "success");
  };

  // ── Drawer Handlers ──
  const openAddDrawer = (dayIndex, suggestedRowIdx = null) => {
    const daySlots = timetable?.weeklySchedule?.[dayIndex]?.slots || [];
    const targetRow = suggestedRowIdx !== null ? suggestedRowIdx : daySlots.length;
    const t = getRowTimeObj(targetRow);
    const tplType = periodTemplate[targetRow]?.type || "Theory";

    setDrawerMeta({ dayIndex, slotIndex: null, rowHint: targetRow });
    setSlotDraft({
      startTime: t.startTime,
      endTime: t.endTime,
      type: tplType,
      subject: "",
      teacher: "",
      label: tplType === "Break" ? periodTemplate[targetRow]?.name || "Break" : "",
    });
    setShowAdvanced(false);
    setDrawerOpen(true);
  };

  const openEditDrawer = (dayIndex, slotIndex) => {
    const slot = timetable?.weeklySchedule?.[dayIndex]?.slots?.[slotIndex];
    if (!slot) return;
    setDrawerMeta({ dayIndex, slotIndex, rowHint: slotIndex });
    setSlotDraft({
      startTime: slot.startTime || "08:00 AM",
      endTime: slot.endTime || "08:45 AM",
      type: slot.type || "Theory",
      subject: getEntityId(slot.subject),
      teacher: getEntityId(slot.teacher),
      label: slot.label || "",
    });
    setShowAdvanced(false);
    setDrawerOpen(true);
  };

  // Live overlap check inside drawer
  const drawerOverlapWarning = useMemo(() => {
    if (!drawerOpen || !timetable?.weeklySchedule) return "";
    const s = parseTimeToMinutes(slotDraft.startTime);
    const e = parseTimeToMinutes(slotDraft.endTime);
    if (s === null || e === null) return "Use valid time format, e.g. 08:00 AM.";
    if (e <= s) return "End time must be later than start time.";
    const daySlots = timetable.weeklySchedule[drawerMeta.dayIndex]?.slots || [];
    const hit = daySlots.find((other, idx) => {
      if (idx === drawerMeta.slotIndex) return false;
      const os = parseTimeToMinutes(other.startTime);
      const oe = parseTimeToMinutes(other.endTime);
      if (os === null || oe === null || oe <= os) return false;
      return s < oe && os < e;
    });
    if (hit) {
      return `Overlaps with existing ${hit.type} (${hit.startTime} – ${hit.endTime}).`;
    }
    return "";
  }, [drawerOpen, timetable, drawerMeta, slotDraft.startTime, slotDraft.endTime]);

  const handleSaveSlot = (e) => {
    e.preventDefault();
    if (slotDraft.type === "Break" && !slotDraft.label.trim()) {
      addToast("Please enter a label for the Break period.", "error");
      return;
    }
    if (slotDraft.type !== "Break") {
      if (!slotDraft.subject) {
        addToast("Please select a subject for this period.", "error");
        return;
      }
      if (!slotDraft.teacher) {
        addToast("Please select a faculty member for this period.", "error");
        return;
      }
    }

    const nextSlot = {
      startTime: slotDraft.startTime.trim(),
      endTime: slotDraft.endTime.trim(),
      type: slotDraft.type,
      subject: slotDraft.type === "Break" ? null : slotDraft.subject,
      teacher: slotDraft.type === "Break" ? null : slotDraft.teacher,
      label: slotDraft.label.trim(),
    };

    setTimetable((prev) => {
      const updatedSchedule = [...prev.weeklySchedule];
      const daySlots = [...(updatedSchedule[drawerMeta.dayIndex].slots || [])];
      if (drawerMeta.slotIndex === null) {
        daySlots.push(nextSlot);
      } else {
        daySlots[drawerMeta.slotIndex] = nextSlot;
      }
      updatedSchedule[drawerMeta.dayIndex] = {
        ...updatedSchedule[drawerMeta.dayIndex],
        slots: daySlots,
      };
      return { ...prev, weeklySchedule: updatedSchedule };
    });

    setHasUnsavedChanges(true);
    setDrawerOpen(false);
    addToast(
      drawerMeta.slotIndex === null ? "Period added. Click Save Changes when done." : "Period updated.",
      "info"
    );
  };

  const confirmDeleteSlot = () => {
    if (!deleteTarget) return;
    setTimetable((prev) => {
      const updatedSchedule = [...prev.weeklySchedule];
      updatedSchedule[deleteTarget.dayIndex] = {
        ...updatedSchedule[deleteTarget.dayIndex],
        slots: updatedSchedule[deleteTarget.dayIndex].slots.filter(
          (_, i) => i !== deleteTarget.slotIndex
        ),
      };
      return { ...prev, weeklySchedule: updatedSchedule };
    });
    setHasUnsavedChanges(true);
    setDeleteTarget(null);
    setDrawerOpen(false);
    addToast("Period removed from draft.", "info");
  };

  // ── Period Template Handlers ──
  const updateTemplateRow = (idx, field, value) => {
    setPeriodTemplate((prev) => prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row)));
  };

  const addTemplateRow = () => {
    setPeriodTemplate((prev) => {
      const last = prev[prev.length - 1];
      const startTime = last?.endTime || "08:00 AM";
      return [
        ...prev,
        {
          id: `p-${Date.now()}`,
          name: `Period ${prev.filter((r) => r.type !== "Break").length + 1}`,
          type: "Theory",
          startTime,
          endTime: incrementTime(startTime, 45),
        },
      ];
    });
  };

  const removeTemplateRow = (idx) => {
    setPeriodTemplate((prev) => prev.filter((_, i) => i !== idx));
  };

  const applyTemplateToDay = (targetDayName) => {
    if (!timetable) return;
    setTimetable((prev) => ({
      ...prev,
      weeklySchedule: prev.weeklySchedule.map((d) => {
        if (targetDayName !== "ALL" && d.day !== targetDayName) return d;
        return {
          ...d,
          slots: periodTemplate.map((tpl, idx) => {
            const existing = d.slots?.[idx];
            return {
              startTime: tpl.startTime,
              endTime: tpl.endTime,
              type: tpl.type,
              subject: tpl.type === "Break" ? null : getEntityId(existing?.subject) || "",
              teacher: tpl.type === "Break" ? null : getEntityId(existing?.teacher) || "",
              label: tpl.type === "Break" ? tpl.name || "Break" : existing?.label || "",
            };
          }),
        };
      }),
    }));
    setHasUnsavedChanges(true);
    setViewMode(window.innerWidth < 768 ? "daily" : "grid");
    addToast(
      targetDayName === "ALL"
        ? "Timing rows created! Now click any cell to pick subject (teacher auto-fills)."
        : `Timings applied to ${targetDayName}.`,
      "success"
    );
  };

  // ── Save / Undo / Copy / PDF ──
  const validateBeforeSave = () => {
    if (!timetable?.weeklySchedule) return false;
    for (const daySchedule of timetable.weeklySchedule) {
      for (const slot of daySchedule.slots) {
        if (slot.type === "Break" && !String(slot.label || "").trim()) {
          addToast(`Label is required for Break on ${daySchedule.day} at ${slot.startTime}`, "error");
          return false;
        }
        if (slot.type !== "Break") {
          if (!getEntityId(slot.subject)) {
            addToast(`Subject missing on ${daySchedule.day} at ${slot.startTime}`, "error");
            return false;
          }
          if (!getEntityId(slot.teacher)) {
            addToast(`Teacher missing on ${daySchedule.day} at ${slot.startTime}`, "error");
            return false;
          }
        }
      }
    }
    return true;
  };

  const handleSaveClick = () => {
    if (!validateBeforeSave()) return;
    setIsConfirmModalOpen(true);
  };

  const executeSave = async () => {
    try {
      setSaving(true);
      setIsConfirmModalOpen(false);
      const isObjectId = (v) => typeof v === "string" && /^[0-9a-fA-F]{24}$/.test(v);
      const sanitizedWeeklySchedule = timetable.weeklySchedule.map((day) => {
        const cleanDay = {
          day: day.day,
          slots: (day.slots || []).map((slot) => {
            const cleanSlot = {
              startTime: slot.startTime,
              endTime: slot.endTime,
              type: slot.type || "Theory",
              label: slot.label || "",
              room: slot.room || "",
              subjectCode: slot.subjectCode || "",
            };
            if (slot.type !== "Break") {
              const sid = getEntityId(slot.subject);
              const tid = getEntityId(slot.teacher);
              if (sid) cleanSlot.subject = sid;
              if (tid) cleanSlot.teacher = tid;
            }
            if (isObjectId(slot._id)) cleanSlot._id = slot._id;
            return cleanSlot;
          }),
        };
        if (isObjectId(day._id)) cleanDay._id = day._id;
        return cleanDay;
      });

      const payload = {
        class: getEntityId(timetable.class),
        academicYear: timetable.academicYear,
        semester: timetable.semester,
        isActive: timetable.isActive !== false,
        weeklySchedule: sanitizedWeeklySchedule,
      };

      if (timetable._id && isObjectId(String(timetable._id))) {
        await api.put(`/admin/timetable/${timetable._id}`, payload);
        addToast("Timetable updated successfully!", "success");
      } else {
        await api.post("/admin/timetable", payload);
        addToast("Timetable created successfully!", "success");
        await fetchTimetable();
      }
      setHasUnsavedChanges(false);
      void invalidateTimetableQueries(selectedClass);
    } catch (error) {
      const apiData = error.response?.data;
      const detail = Array.isArray(apiData?.errors) && apiData.errors.length > 0
        ? apiData.errors[0].message
        : "";
      addToast(detail || apiData?.message || "Failed to save timetable", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleCopySuccess = (auditLogId) => {
    setIsCopyModalOpen(false);
    setLastAuditLogId(auditLogId);
    setUndoTimeLeft(30);
    void invalidateTimetableQueries(selectedClass);
    fetchTimetable();
    addToast("Timetable copied successfully!", "success");
  };

  const handleUndo = async () => {
    try {
      setLoading(true);
      const res = await api.post(`/admin/timetable/undo/${lastAuditLogId}`);
      if (res.data.success) {
        addToast("Undo successful! Timetable reverted.", "success");
        setLastAuditLogId(null);
        setUndoTimeLeft(0);
        fetchTimetable();
      }
    } catch (error) {
      addToast(error.response?.data?.message || "Undo failed", "error");
    } finally {
      setLoading(false);
    }
  };

  const handleDownload = async () => {
    try {
      addToast("Preparing your PDF...", "info");
      const res = await api.get(`/timetable/download/${selectedClass}`, { responseType: "blob" });
      const blob = new Blob([res.data], { type: "application/pdf" });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `timetable_${selectedClass}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      addToast("PDF downloaded successfully", "success");
    } catch {
      addToast("Failed to download PDF. Please try again.", "error");
    }
  };

  const selectedClassObj = classes.find((c) => String(c._id) === String(selectedClass));
  const activeDayIndex = Math.max(
    0,
    (timetable?.weeklySchedule || []).findIndex((d) => d.day === activeDay)
  );
  const activeDayData = timetable?.weeklySchedule?.[activeDayIndex] || null;
  const firstDayCount = timetable?.weeklySchedule?.[0]?.slots?.length || 0;

  return (
    <div className="am-page">
      {/* ── Filter, View Switcher & Save Toolbar ── */}
      <div className="am-toolbar">
        <div className="am-toolbar-row" style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
          <div className="am-tt-filters">
            <div className="am-field-group">
              <span className="am-field-label">Select Class</span>
              <AcademicSelect
                value={selectedClass}
                onChange={(val) => setSelectedClass(val)}
                placeholder="Choose a class..."
                searchPlaceholder="Search class..."
                options={classes.map((c) => ({
                  value: c._id,
                  label: c.name,
                  meta: c.section ? `Sec ${c.section}` : undefined,
                }))}
              />
            </div>

            <div className="am-field-group">
              <span className="am-field-label">Academic Term</span>
              <AcademicSelect
                value={selectedSemester}
                onChange={(val) => setSelectedSemester(val)}
                searchable={false}
                options={[
                  { value: "Annual Term", label: "Annual Term" },
                  { value: "Term 1 (Half Yearly)", label: "Term 1 (Half Yearly)" },
                  { value: "Term 2 (Annual Exam)", label: "Term 2 (Annual Exam)" },
                ]}
              />
            </div>
          </div>

          <div className="am-tt-actions">
            {lastAuditLogId && undoTimeLeft > 0 && (
              <button type="button" className="am-btn am-btn-accent-soft am-btn-sm am-btn-undo" style={{ height: 40 }} onClick={handleUndo}>
                <Undo2 size={14} />
                Undo ({undoTimeLeft}s)
              </button>
            )}
            {timetable?._id && (
              <button type="button" className="am-btn am-btn-soft" onClick={handleDownload}>
                <Download size={15} />
                Download PDF
              </button>
            )}
            <button
              type="button"
              className="am-btn am-btn-hero"
              disabled={!selectedClass || saving}
              onClick={handleSaveClick}
            >
              <Save size={15} />
              {saving ? "Saving..." : timetable?._id ? "Save Changes" : "Save Timetable"}
            </button>
          </div>
        </div>

        <div className="am-toolbar-row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <div className="am-segmented" role="tablist" aria-label="Timetable view mode">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "grid"}
              className={`am-seg-btn ${viewMode === "grid" ? "active" : ""}`}
              onClick={() => setViewMode("grid")}
            >
              <LayoutGrid size={14} />
              <span className="am-label-desktop">Weekly Grid</span>
              <span className="am-label-mobile">Grid</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "daily"}
              className={`am-seg-btn ${viewMode === "daily" ? "active" : ""}`}
              onClick={() => setViewMode("daily")}
            >
              <Rows3 size={14} />
              Daily
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "compact"}
              className={`am-seg-btn ${viewMode === "compact" ? "active" : ""}`}
              onClick={() => setViewMode("compact")}
            >
              <List size={14} />
              <span className="am-label-desktop">Compact</span>
              <span className="am-label-mobile">List</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "config"}
              className={`am-seg-btn ${viewMode === "config" ? "active" : ""}`}
              onClick={() => setViewMode("config")}
            >
              <Settings2 size={14} />
              <span className="am-label-desktop">Period Config</span>
              <span className="am-label-mobile">Config</span>
            </button>
          </div>

          {(hasUnsavedChanges || conflicts.length > 0) && (
            <div className="am-context-pills">
              {stats.conflictCount > 0 && (
                <button
                  type="button"
                  className="am-btn am-btn-danger-soft am-btn-sm"
                  onClick={() => setShowConflictPanel((v) => !v)}
                >
                  <AlertTriangle size={13} />
                  {stats.conflictCount} Issue{stats.conflictCount > 1 ? "s" : ""}
                </button>
              )}
              {hasUnsavedChanges && (
                <span className="am-pill amber">Unsaved draft — click Save Changes</span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Live Conflict Resolution Panel ── */}
      {conflicts.length > 0 && showConflictPanel && viewMode !== "config" && (
        <div className="am-banner red" style={{ flexDirection: "column", gap: "0.55rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontWeight: 800 }}>
            <AlertTriangle size={16} />
            {conflicts.length} issue{conflicts.length > 1 ? "s" : ""} found — click to fix:
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
            {conflicts.slice(0, 6).map((c) => (
              <button
                key={c.id}
                type="button"
                className="am-btn am-btn-soft am-btn-sm"
                style={{ color: "var(--red-solid)", borderColor: "var(--red-border)" }}
                onClick={() => openEditDrawer(c.dayIndex, c.slotIndex)}
              >
                {c.day}: {c.message}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ── Main Content ── */}
      {!selectedClass ? (
        <div className="am-card">
          <div className="am-empty">
            <div className="am-empty-icon">
              <Calendar size={28} />
            </div>
            <h3 className="am-empty-title">No Class Selected</h3>
            <p className="am-empty-desc">
              Choose a class above to build or update its weekly timetable.
            </p>
          </div>
        </div>
      ) : loading ? (
        <div className="am-card am-card-padded">
          <TableSkeleton rows={6} columns={6} />
        </div>
      ) : viewMode === "config" ? (
        /* ── Period Configuration Panel ── */
        <div className="am-card am-card-padded" style={{ display: "flex", flexDirection: "column", gap: "1.1rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.75rem", flexWrap: "wrap" }}>
            <div>
              <h2 className="am-drawer-title">Daily Timing Template</h2>
              <p className="am-drawer-sub">
                Set your school&apos;s period timings once, then click &ldquo;Apply to All Days&rdquo; to fill the week instantly.
              </p>
            </div>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <button
                type="button"
                className="am-btn am-btn-soft am-btn-sm"
                onClick={() => setPeriodTemplate(DEFAULT_TEMPLATE)}
              >
                <RotateCcw size={13} />
                Reset Defaults
              </button>
              <button type="button" className="am-btn am-btn-accent-soft am-btn-sm" onClick={addTemplateRow}>
                <Plus size={14} />
                Add Period Row
              </button>
            </div>
          </div>

          <div className="am-banner indigo">
            <Calendar size={16} style={{ flexShrink: 0, color: "var(--accent-indigo)" }} />
            <div>
              <strong>Working Days:</strong> {workingDays.join(", ")} (from school settings).
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
            <div className="am-config-row am-config-head">
              <div>#</div>
              <div>Label / Name</div>
              <div>Type</div>
              <div>Start Time</div>
              <div>End Time</div>
              <div className="am-config-dur">Duration</div>
              <div />
            </div>
            {periodTemplate.map((row, idx) => (
              <div key={row.id} className="am-config-row">
                <div style={{ fontWeight: 800, fontSize: "0.8rem", color: "var(--text-muted)" }}>
                  #{idx + 1}
                </div>
                <input
                  type="text"
                  className="am-input am-span-2"
                  value={row.name}
                  placeholder="Period 1"
                  onChange={(e) => updateTemplateRow(idx, "name", e.target.value)}
                />
                <AcademicSelect
                  value={row.type}
                  onChange={(val) => updateTemplateRow(idx, "type", val)}
                  searchable={false}
                  options={SLOT_TYPES.map((t) => ({ value: t, label: t }))}
                />
                <input
                  type="text"
                  className="am-input"
                  value={row.startTime}
                  placeholder="08:00 AM"
                  onChange={(e) => updateTemplateRow(idx, "startTime", e.target.value)}
                />
                <input
                  type="text"
                  className="am-input"
                  value={row.endTime}
                  placeholder="08:45 AM"
                  onChange={(e) => updateTemplateRow(idx, "endTime", e.target.value)}
                />
                <div className="am-config-dur">
                  <span className={`am-pill ${formatMinutesDuration(row.startTime, row.endTime) === "Invalid" ? "red" : "neutral"}`}>
                    {formatMinutesDuration(row.startTime, row.endTime)}
                  </span>
                </div>
                <button
                  type="button"
                  className="am-btn-icon danger"
                  title="Remove row"
                  onClick={() => removeTemplateRow(idx)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.65rem", flexWrap: "wrap", paddingTop: "0.5rem", borderTop: "1px solid var(--border-hairline)" }}>
            <button
              type="button"
              className="am-btn am-btn-soft"
              onClick={() => applyTemplateToDay(activeDay)}
            >
              <Sparkles size={15} />
              Apply to {activeDay}
            </button>
            <button
              type="button"
              className="am-btn am-btn-primary"
              onClick={() => applyTemplateToDay("ALL")}
            >
              <Sparkles size={15} />
              Apply to All Days
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* ── Weekly Day Strip ONLY shown in Daily View (no duplicate confusion!) ── */}
          {viewMode === "daily" && (
            <div className="am-day-strip">
              {(timetable?.weeklySchedule || []).map((dayData, dIdx) => {
                const count = dayData.slots?.length || 0;
                const dayConflicts = conflicts.filter((c) => c.dayIndex === dIdx).length;
                const isActive = dayData.day === activeDay;
                return (
                  <button
                    key={dayData.day}
                    type="button"
                    className={`am-day-chip ${isActive ? "active" : ""}`}
                    onClick={() => setActiveDay(dayData.day)}
                  >
                    <span className="am-day-chip-name">
                      <span className="am-label-desktop">{dayData.day}</span>
                      <span className="am-label-mobile">{dayData.day.slice(0, 3)}</span>
                    </span>
                    <span className="am-day-chip-meta">
                      <span className="am-label-desktop">
                        {count} {count === 1 ? "period" : "periods"}
                        {dayConflicts > 0 ? ` · ${dayConflicts}!` : ""}
                      </span>
                      <span className="am-label-mobile">
                        {count}P{dayConflicts > 0 ? "!" : ""}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* ── Weekly Grid View (Simplified, Fast, Calm) ── */}
          {viewMode === "grid" && (
            <div className="am-card am-card-padded" style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
              {/* Simple Quick Actions Bar */}
              <div className="am-tt-quickbar">
                <span className="am-tt-quickbar-hint">
                  Tip: Click any box to pick a subject (teacher auto-fills). Click a period time to edit that whole row.
                </span>
                <div className="am-tt-quickbar-actions">
                  {firstDayCount > 0 && (
                    <button
                      type="button"
                      className="am-btn am-btn-accent-soft am-btn-sm"
                      onClick={copyMondayToAllDays}
                    >
                      <Repeat size={13} />
                      Copy {workingDays[0]?.slice(0, 3)} → All Days
                    </button>
                  )}
                  <button
                    type="button"
                    className="am-btn am-btn-soft am-btn-sm"
                    onClick={() => applyTemplateToDay("ALL")}
                  >
                    <Sparkles size={13} />
                    Fill Timing Rows
                  </button>
                  <button
                    type="button"
                    className="am-btn am-btn-primary am-btn-sm"
                    onClick={addPeriodRowAcrossWeek}
                  >
                    <Plus size={14} />
                    Add Period
                  </button>
                </div>
              </div>

              <div className="am-tt-grid-wrap">
                <table className="am-tt-grid">
                  <thead>
                    <tr>
                      <th className="time-col">Period / Time</th>
                      {(timetable?.weeklySchedule || []).map((dayData, dayIndex) => (
                        <th key={dayData.day}>
                          <div className="am-tt-th-inner">
                            <span>{dayData.day}</span>
                            <div className="am-tt-th-actions">
                              {timetable?._id && (
                                <button
                                  type="button"
                                  className="am-btn-icon"
                                  style={{ width: 24, height: 24, minHeight: 24, borderRadius: 7 }}
                                  title={`Copy ${dayData.day} to other days`}
                                  onClick={() => {
                                    setSourceDayForCopy(dayData.day);
                                    setIsCopyModalOpen(true);
                                  }}
                                >
                                  <Copy size={11} />
                                </button>
                              )}
                              <button
                                type="button"
                                className="am-btn-icon"
                                style={{ width: 24, height: 24, minHeight: 24, borderRadius: 7 }}
                                title={`Add period to ${dayData.day}`}
                                onClick={() => openAddDrawer(dayIndex)}
                              >
                                <Plus size={12} />
                              </button>
                            </div>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {Array.from({ length: visibleRowCount }).map((_, rowIdx) => {
                      const rowTime = getRowTimeObj(rowIdx);
                      return (
                        <tr key={rowIdx}>
                          <td className="am-tt-period-label">
                            <button
                              type="button"
                              className="am-tt-period-btn"
                              title="Click to edit time for all days in this row"
                              onClick={() =>
                                setRowTimeModal({
                                  rowIdx,
                                  startTime: rowTime.startTime,
                                  endTime: rowTime.endTime,
                                })
                              }
                            >
                              <div className="am-tt-period-num" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                                <span>Period {rowIdx + 1}</span>
                                <Pencil size={10} style={{ opacity: 0.5 }} />
                              </div>
                              <div className="am-tt-period-time">
                                {rowTime.startTime} – {rowTime.endTime}
                              </div>
                            </button>
                          </td>
                          {(timetable?.weeklySchedule || []).map((dayData, dayIndex) => {
                            const slot = dayData.slots?.[rowIdx];
                            const hasConflict = conflictKeySet.has(`${dayIndex}-${rowIdx}`);
                            if (!slot) {
                              return (
                                <td key={dayData.day} className="am-tt-cell">
                                  <button
                                    type="button"
                                    className="am-slot-empty"
                                    onClick={() => openAddDrawer(dayIndex, rowIdx)}
                                  >
                                    <Plus size={13} />
                                    Add
                                  </button>
                                </td>
                              );
                            }
                            const isBreak = slot.type === "Break";
                            const typeCls = getTypeClass(slot.type);
                            const differsFromRowTime =
                              slot.startTime !== rowTime.startTime ||
                              slot.endTime !== rowTime.endTime;

                            return (
                              <td key={dayData.day} className="am-tt-cell">
                                <button
                                  type="button"
                                  className={`am-slot-card ${typeCls} ${hasConflict ? "conflict" : ""}`}
                                  onClick={() => openEditDrawer(dayIndex, rowIdx)}
                                >
                                  {(typeCls !== "theory" || hasConflict) && (
                                    <div className="am-slot-top">
                                      <span className="am-slot-type">{slot.type}</span>
                                      {hasConflict && (
                                        <AlertTriangle size={12} color="var(--red-solid)" />
                                      )}
                                    </div>
                                  )}
                                  <div className="am-slot-subject">
                                    {isBreak ? slot.label || "Break" : resolveSubjectName(slot.subject)}
                                  </div>
                                  <div className="am-slot-teacher">
                                    {isBreak ? "Break time" : resolveTeacherName(slot.teacher)}
                                  </div>
                                  {differsFromRowTime && (
                                    <div className="am-slot-time">
                                      {slot.startTime} – {slot.endTime}
                                    </div>
                                  )}
                                </button>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="am-legend" style={{ paddingTop: "0.4rem", borderTop: "1px solid var(--border-hairline)" }}>
                <span className="am-legend-item">
                  <span className="am-legend-dot" style={{ background: "var(--accent-indigo)" }} /> Theory
                </span>
                <span className="am-legend-item">
                  <span className="am-legend-dot" style={{ background: "var(--green-solid)" }} /> Lab / Practical
                </span>
                <span className="am-legend-item">
                  <span className="am-legend-dot" style={{ background: "var(--cat-casual-dot)" }} /> Project
                </span>
                <span className="am-legend-item">
                  <span className="am-legend-dot" style={{ background: "var(--amber-solid)" }} /> Break
                </span>
                <span className="am-legend-item">
                  <span className="am-legend-dot" style={{ background: "var(--red-solid)" }} /> Needs Fix
                </span>
              </div>
            </div>
          )}

          {/* ── Daily View (Mobile Default) ── */}
          {viewMode === "daily" && activeDayData && (
            <div className="am-card am-card-padded" style={{ display: "flex", flexDirection: "column", gap: "0.95rem" }}>
              <div className="am-daily-head">
                <div>
                  <h2 className="am-drawer-title">{activeDayData.day}</h2>
                  <p className="am-drawer-sub">
                    {activeDayData.slots.length} scheduled{" "}
                    {activeDayData.slots.length === 1 ? "period" : "periods"}
                  </p>
                </div>
                <div className="am-daily-actions">
                  {timetable?._id && (
                    <button
                      type="button"
                      className="am-btn am-btn-soft am-btn-sm"
                      onClick={() => {
                        setSourceDayForCopy(activeDayData.day);
                        setIsCopyModalOpen(true);
                      }}
                    >
                      <Copy size={13} />
                      Copy Day
                    </button>
                  )}
                  <button
                    type="button"
                    className="am-btn am-btn-primary am-btn-sm"
                    onClick={() => openAddDrawer(activeDayIndex)}
                  >
                    <Plus size={14} />
                    Add Period
                  </button>
                </div>
              </div>

              {activeDayData.slots.length === 0 ? (
                <div className="am-empty" style={{ padding: "2.2rem 1rem" }}>
                  <div className="am-empty-icon">
                    <Clock size={24} />
                  </div>
                  <h3 className="am-empty-title">No periods for {activeDayData.day}</h3>
                  <p className="am-empty-desc">
                    Add periods one by one, or tap &ldquo;Fill Timing Rows&rdquo; to set up your full day instantly.
                  </p>
                  <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", justifyContent: "center" }}>
                    <button
                      type="button"
                      className="am-btn am-btn-soft am-btn-sm"
                      onClick={() => applyTemplateToDay(activeDayData.day)}
                    >
                      <Sparkles size={13} />
                      Fill Timing Rows
                    </button>
                    <button
                      type="button"
                      className="am-btn am-btn-primary am-btn-sm"
                      onClick={() => openAddDrawer(activeDayIndex)}
                    >
                      <Plus size={13} />
                      Add First Period
                    </button>
                  </div>
                </div>
              ) : (
                <div className="am-daily-list">
                  {activeDayData.slots.map((slot, slotIndex) => {
                    const isBreak = slot.type === "Break";
                    const hasConflict = conflictKeySet.has(`${activeDayIndex}-${slotIndex}`);
                    return (
                      <div
                        key={slotIndex}
                        className={`am-daily-item ${hasConflict ? "conflict" : ""}`}
                        onClick={() => openEditDrawer(activeDayIndex, slotIndex)}
                      >
                        <div className="am-daily-time-bar">
                          <strong>{slot.startTime}</strong>
                          <span>to {slot.endTime}</span>
                        </div>
                        <div className="am-daily-body">
                          <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                            <span
                              className={`am-pill ${
                                getTypeClass(slot.type) === "lab"
                                  ? "green"
                                  : getTypeClass(slot.type) === "project"
                                  ? "blue"
                                  : getTypeClass(slot.type) === "break"
                                  ? "amber"
                                  : "indigo"
                              }`}
                            >
                              {slot.type}
                            </span>
                            <span style={{ fontSize: "0.68rem", fontWeight: 700, color: "var(--text-muted)" }}>
                              Period {slotIndex + 1} · {formatMinutesDuration(slot.startTime, slot.endTime)}
                            </span>
                            {hasConflict && (
                              <span className="am-pill red">
                                <AlertTriangle size={11} /> Needs Fix
                              </span>
                            )}
                          </div>
                          <div style={{ fontWeight: 800, fontSize: "0.94rem", color: "var(--text-primary)" }}>
                            {isBreak ? slot.label || "Break" : resolveSubjectName(slot.subject)}
                          </div>
                          <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", fontWeight: 600 }}>
                            {isBreak ? "No faculty required" : resolveTeacherName(slot.teacher)}
                            {!isBreak && slot.label ? ` · ${slot.label}` : ""}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ── Compact View ── */}
          {viewMode === "compact" && (
            <div className="am-card">
              <div className="am-table-wrap">
                <table className="am-table">
                  <thead>
                    <tr>
                      <th>Day</th>
                      <th>Period</th>
                      <th>Time</th>
                      <th>Type</th>
                      <th>Subject / Break</th>
                      <th>Teacher</th>
                      <th>Status</th>
                      <th style={{ textAlign: "right" }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(timetable?.weeklySchedule || []).flatMap((dayData, dayIndex) =>
                      (dayData.slots || []).map((slot, slotIndex) => {
                        const isBreak = slot.type === "Break";
                        const hasConflict = conflictKeySet.has(`${dayIndex}-${slotIndex}`);
                        const badgeClass =
                          getTypeClass(slot.type) === "lab"
                            ? "green"
                            : getTypeClass(slot.type) === "project"
                            ? "blue"
                            : getTypeClass(slot.type) === "break"
                            ? "amber"
                            : "indigo";
                        return (
                          <tr key={`${dayData.day}-${slotIndex}`}>
                            <td style={{ fontWeight: 800 }}>{dayData.day}</td>
                            <td>
                              <span className="am-session-badge">P{slotIndex + 1}</span>
                            </td>
                            <td style={{ whiteSpace: "nowrap", fontSize: "0.78rem", fontWeight: 600 }}>
                              {slot.startTime} – {slot.endTime}
                            </td>
                            <td>
                              <span className={`am-pill ${badgeClass}`}>{slot.type}</span>
                            </td>
                            <td style={{ fontWeight: 700 }}>
                              {isBreak ? slot.label || "Break" : resolveSubjectName(slot.subject)}
                            </td>
                            <td style={{ color: "var(--text-secondary)", fontWeight: 600 }}>
                              {isBreak ? "—" : resolveTeacherName(slot.teacher)}
                            </td>
                            <td>
                              <span className={`am-pill ${hasConflict ? "red" : "green"}`}>
                                {hasConflict ? "Needs Fix" : "Valid"}
                              </span>
                            </td>
                            <td style={{ textAlign: "right" }}>
                              <button
                                type="button"
                                className="am-btn am-btn-soft am-btn-sm"
                                onClick={() => openEditDrawer(dayIndex, slotIndex)}
                              >
                                Edit
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                    {stats.totalPeriods === 0 && (
                      <tr>
                        <td colSpan={8} style={{ textAlign: "center", padding: "2.4rem", color: "var(--text-muted)" }}>
                          No periods scheduled yet. Click &ldquo;Fill Timing Rows&rdquo; or &ldquo;Add Period&rdquo; to start.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* ── Super-Fast Quick Assign / Edit Drawer ── */}
      {drawerOpen && timetable?.weeklySchedule?.[drawerMeta.dayIndex] && (
        <div className="am-drawer-backdrop" onClick={() => setDrawerOpen(false)}>
          <div className="am-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="am-drawer-head">
              <div>
                <h2 className="am-drawer-title">
                  {drawerMeta.slotIndex === null ? "Quick Assign Period" : "Edit Period"}
                </h2>
                <p className="am-drawer-sub">
                  {timetable.weeklySchedule[drawerMeta.dayIndex].day} · Period{" "}
                  {(drawerMeta.slotIndex !== null ? drawerMeta.slotIndex : drawerMeta.rowHint) + 1} ·{" "}
                  {slotDraft.startTime} – {slotDraft.endTime}
                </p>
              </div>
              <button
                type="button"
                className="am-btn-icon"
                aria-label="Close drawer"
                onClick={() => setDrawerOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <form id="am-slot-form" onSubmit={handleSaveSlot} className="am-drawer-body">
              {/* ── 1-Click Subject Chips (Auto-fills Teacher from Class Subject Mapping!) ── */}
              {classMappings.length > 0 && (
                <div className="am-field-group">
                  <span className="am-field-label">1-Click Class Subjects (Teacher Auto-Fills)</span>
                  <div className="am-quick-chips">
                    {classMappings.map((m) => {
                      const sid = getEntityId(m.subject);
                      const tid = getEntityId(m.teacher);
                      const sName = resolveSubjectName(m.subject);
                      const tName = resolveTeacherName(m.teacher);
                      const isSelected = slotDraft.type !== "Break" && String(slotDraft.subject) === String(sid);
                      return (
                        <button
                          key={m._id}
                          type="button"
                          className={`am-quick-chip ${isSelected ? "selected" : ""}`}
                          onClick={() => applyQuickMappedSlot(sid, tid, "Theory", "")}
                        >
                          <span className="am-quick-chip-title">{sName}</span>
                          <span className="am-quick-chip-sub">{tName}</span>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      className="am-quick-chip break-chip"
                      onClick={() => applyQuickMappedSlot(null, null, "Break", "Lunch Break")}
                    >
                      <span className="am-quick-chip-title" style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        <Coffee size={13} /> Lunch Break
                      </span>
                      <span className="am-quick-chip-sub">No teacher needed</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Manual Pick / Override */}
              <div className="am-field-group">
                <span className="am-field-label">Subject</span>
                <AcademicSelect
                  value={slotDraft.subject}
                  onChange={handlePickSubject}
                  disabled={slotDraft.type === "Break"}
                  placeholder="Select any subject..."
                  searchPlaceholder="Search subject..."
                  options={subjects.map((s) => {
                    const mappedTid = mappedTeacherBySubject.get(String(s._id));
                    return {
                      value: s._id,
                      label: s.name,
                      meta: mappedTid ? "Mapped" : s.code || undefined,
                    };
                  })}
                />
              </div>

              {slotDraft.type !== "Break" && (
                <div className="am-field-group">
                  <span className="am-field-label">
                    Teacher{" "}
                    {slotDraft.subject && mappedTeacherBySubject.has(String(slotDraft.subject))
                      ? "(Auto-filled)"
                      : ""}
                  </span>
                  <AcademicSelect
                    value={slotDraft.teacher}
                    onChange={(val) => setSlotDraft((p) => ({ ...p, teacher: val }))}
                    placeholder="Select faculty..."
                    searchPlaceholder="Search teacher..."
                    options={teachers.map((t) => ({
                      value: t._id,
                      label: `${t.firstName} ${t.lastName}`.trim(),
                    }))}
                  />
                </div>
              )}

              {/* Collapsible Time / Type / Room (Keeps UI Super Clean!) */}
              <button
                type="button"
                className="am-disclosure-btn"
                onClick={() => setShowAdvanced((v) => !v)}
              >
                <span>
                  Change time, type ({slotDraft.type}) or room
                </span>
                {showAdvanced ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>

              {showAdvanced && (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.8rem" }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.7rem" }}>
                    <div className="am-field-group">
                      <span className="am-field-label">Start Time</span>
                      <input
                        type="text"
                        required
                        className="am-input"
                        placeholder="08:00 AM"
                        value={slotDraft.startTime}
                        onChange={(e) => setSlotDraft((p) => ({ ...p, startTime: e.target.value }))}
                      />
                    </div>
                    <div className="am-field-group">
                      <span className="am-field-label">End Time</span>
                      <input
                        type="text"
                        required
                        className="am-input"
                        placeholder="08:45 AM"
                        value={slotDraft.endTime}
                        onChange={(e) => setSlotDraft((p) => ({ ...p, endTime: e.target.value }))}
                      />
                    </div>
                  </div>

                  <div className="am-field-group">
                    <span className="am-field-label">Period Type</span>
                    <AcademicSelect
                      value={slotDraft.type}
                      onChange={(val) => setSlotDraft((p) => ({ ...p, type: val }))}
                      searchable={false}
                      options={SLOT_TYPES.map((t) => ({ value: t, label: t }))}
                    />
                  </div>

                  <div className="am-field-group">
                    <span className="am-field-label">
                      {slotDraft.type === "Break" ? "Break Label" : "Room / Note (Optional)"}
                    </span>
                    <input
                      type="text"
                      className="am-input"
                      placeholder={slotDraft.type === "Break" ? "e.g. Lunch Break" : "e.g. Room 102"}
                      value={slotDraft.label}
                      onChange={(e) => setSlotDraft((p) => ({ ...p, label: e.target.value }))}
                    />
                  </div>
                </div>
              )}

              {drawerOverlapWarning && (
                <div className="am-banner red">
                  <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                  <span>{drawerOverlapWarning}</span>
                </div>
              )}

              <button
                type="button"
                className="am-btn am-btn-accent-soft"
                style={{ width: "100%" }}
                onClick={applyDraftToWholeRow}
              >
                <Repeat size={14} />
                Apply same to all days ({workingDays[0]?.slice(0, 3)}–{workingDays[workingDays.length - 1]?.slice(0, 3)})
              </button>
            </form>

            <div className="am-drawer-foot" style={{ justifyContent: "space-between" }}>
              <div>
                {drawerMeta.slotIndex !== null && (
                  <button
                    type="button"
                    className="am-btn am-btn-danger-soft am-btn-sm"
                    onClick={() =>
                      setDeleteTarget({
                        dayIndex: drawerMeta.dayIndex,
                        slotIndex: drawerMeta.slotIndex,
                        label:
                          slotDraft.type === "Break"
                            ? slotDraft.label || "Break"
                            : resolveSubjectName(slotDraft.subject),
                      })
                    }
                  >
                    <Trash2 size={14} />
                    Delete
                  </button>
                )}
              </div>
              <div style={{ display: "flex", gap: "0.55rem" }}>
                <button type="button" className="am-btn am-btn-soft" onClick={() => setDrawerOpen(false)}>
                  Cancel
                </button>
                <button type="submit" form="am-slot-form" className="am-btn am-btn-primary">
                  Save Period
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Edit Row Time Modal (All Days at Once!) ── */}
      <Modal
        isOpen={Boolean(rowTimeModal)}
        onClose={() => setRowTimeModal(null)}
        title={`Edit Period ${(rowTimeModal?.rowIdx ?? 0) + 1} Time (All Days)`}
      >
        <form onSubmit={saveRowTimeAcrossAllDays} className="space-y-4">
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
            <div className="am-field-group">
              <span className="am-field-label">Start Time</span>
              <input
                type="text"
                required
                className="am-input"
                value={rowTimeModal?.startTime || ""}
                onChange={(e) => setRowTimeModal((p) => ({ ...p, startTime: e.target.value }))}
              />
            </div>
            <div className="am-field-group">
              <span className="am-field-label">End Time</span>
              <input
                type="text"
                required
                className="am-input"
                value={rowTimeModal?.endTime || ""}
                onChange={(e) => setRowTimeModal((p) => ({ ...p, endTime: e.target.value }))}
              />
            </div>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setRowTimeModal(null)}>
              Cancel
            </Button>
            <Button type="submit">Update Row Time</Button>
          </div>
        </form>
      </Modal>

      {/* ── Save Timetable Confirmation Modal ── */}
      <Modal
        isOpen={isConfirmModalOpen}
        onClose={() => setIsConfirmModalOpen(false)}
        title="Confirm Timetable Save"
      >
        <div className="space-y-5">
          <div className={`am-banner ${conflicts.length > 0 ? "amber" : "indigo"}`}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <div>
              <strong>Save schedule for {selectedClassObj?.name}?</strong>
              <div style={{ marginTop: 3, fontSize: "0.78rem", opacity: 0.9 }}>
                {conflicts.length > 0
                  ? `${conflicts.length} potential timing issue(s) exist in the draft. You may still proceed or cancel to review.`
                  : "This will update the active timetable for this class immediately."}
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={() => setIsConfirmModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={executeSave} loading={saving}>
              Confirm Save
            </Button>
          </div>
        </div>
      </Modal>

      {/* ── Delete Period Confirmation Modal ── */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Period"
      >
        <div className="space-y-5">
          <div className="am-banner red">
            <AlertTriangle size={18} style={{ flexShrink: 0 }} />
            <div>
              Remove <strong>{deleteTarget?.label}</strong> from{" "}
              <strong>{timetable?.weeklySchedule?.[deleteTarget?.dayIndex]?.day}</strong>? Remember
              to click <strong>Save Changes</strong> to persist.
            </div>
          </div>
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={confirmDeleteSlot}>
              Remove Period
            </Button>
          </div>
        </div>
      </Modal>

      {/* ── Existing Copy Modal ── */}
      {isCopyModalOpen && (
        <CopyModal
          isOpen={isCopyModalOpen}
          onClose={() => setIsCopyModalOpen(false)}
          sourceDay={sourceDayForCopy}
          workingDays={workingDays}
          timetableId={timetable?._id}
          onSuccess={handleCopySuccess}
        />
      )}
    </div>
  );
};

export default TimetableManagement;
