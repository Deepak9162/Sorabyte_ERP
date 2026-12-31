import React, { useState, useMemo, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Plus,
  Search,
  Edit2,
  Trash2,
  BookOpen,
  Layers,
  Users,
  UserCheck,
  X,
  Check,
  ChevronDown,
  ChevronRight,
  LayoutGrid,
  List,
  MoreVertical,
  Eye,
  DoorOpen,
  IndianRupee,
  AlertTriangle,
  Loader2,
} from "lucide-react";
import { TableSkeleton } from "../components/ui/Skeleton";
import { useToast } from "../context/ToastContext";
import { formatToINR } from "../utils/format";
import api from "../services/api";
import { STALE_TIMES, queryKeys } from "../lib/queryKeys";
import { invalidateClassQueries } from "../lib/queryClient";
import "./classManagement.css";

const getTeacherName = (teacher) => {
  if (!teacher || typeof teacher !== "object") return "";
  return (
    [teacher.firstName, teacher.lastName].filter(Boolean).join(" ").trim() ||
    teacher.fullName ||
    teacher.name ||
    ""
  );
};

const getInitials = (name) =>
  String(name || "?")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase() || "?";

/**
 * Custom theme-synced portal dropdown (replaces native OS <select>).
 */
function ClassSelect({
  value,
  options = [],
  placeholder = "Select...",
  onChange,
  fullWidth = false,
  searchable = false,
  error = false,
  ariaLabel,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [pos, setPos] = useState({ top: 0, left: 0, width: 170 });
  const triggerRef = useRef(null);
  const portalRef = useRef(null);
  const searchRef = useRef(null);

  const selected = useMemo(
    () => options.find((o) => String(o.value) === String(value)) || null,
    [options, value],
  );

  const filtered = useMemo(() => {
    if (!query.trim()) return options;
    const q = query.trim().toLowerCase();
    return options.filter((o) => String(o.label).toLowerCase().includes(q));
  }, [options, query]);

  const updatePos = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const estH = Math.min(265, (searchable ? 46 : 0) + filtered.length * 36 + 14);
    const width = Math.max(rect.width, fullWidth ? rect.width : 175);
    const spaceBelow = window.innerHeight - rect.bottom;
    let top = rect.bottom + 6;
    if (spaceBelow < estH && rect.top > estH) top = rect.top - estH - 6;
    const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8));
    setPos({ top, left, width });
  }, [filtered.length, searchable, fullWidth]);

  useEffect(() => {
    if (!open) return undefined;
    updatePos();
    const onOutside = (e) => {
      if (
        triggerRef.current &&
        !triggerRef.current.contains(e.target) &&
        portalRef.current &&
        !portalRef.current.contains(e.target)
      ) {
        setOpen(false);
        setQuery("");
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        setOpen(false);
        setQuery("");
      }
    };
    window.addEventListener("resize", updatePos);
    window.addEventListener("scroll", updatePos, true);
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKey);
    if (searchable) setTimeout(() => searchRef.current?.focus(), 40);
    return () => {
      window.removeEventListener("resize", updatePos);
      window.removeEventListener("scroll", updatePos, true);
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, updatePos, searchable]);

  const isSet = !fullWidth && value !== "" && value !== "all";

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel || placeholder}
        onClick={() => {
          if (!open) updatePos();
          setOpen((v) => !v);
        }}
        className={`cm-dd-trigger ${fullWidth ? "cm-dd-trigger--full" : ""} ${isSet ? "is-set" : ""} ${open ? "is-open" : ""} ${error ? "is-error" : ""}`}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown size={13} style={{ flexShrink: 0, opacity: 0.7 }} />
      </button>

      {open &&
        createPortal(
          <div
            ref={portalRef}
            className="cm-dd-portal"
            role="listbox"
            style={{ top: `${pos.top}px`, left: `${pos.left}px`, width: `${pos.width}px` }}
          >
            {searchable && (
              <div className="cm-dd-search-wrap">
                <Search size={12} style={{ position: "absolute", left: 16, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search..."
                  className="cm-dd-search-input"
                />
              </div>
            )}
            <div className="cm-dd-list">
              {filtered.length === 0 ? (
                <div style={{ padding: 12, textAlign: "center", fontSize: 12, color: "var(--text-muted)" }}>
                  No options found
                </div>
              ) : (
                filtered.map((opt) => {
                  const active = String(opt.value) === String(value);
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={`cm-dd-option ${active ? "is-selected" : ""}`}
                      onClick={() => {
                        onChange?.(opt.value);
                        setOpen(false);
                        setQuery("");
                      }}
                    >
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {opt.label}
                      </span>
                      {active && <Check size={14} style={{ flexShrink: 0 }} />}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

const ClassManagement = () => {
  const navigate = useNavigate();
  const { addToast } = useToast();

  // Filters & view state
  const [searchQuery, setSearchQuery] = useState("");
  const [filterClass, setFilterClass] = useState("all");
  const [filterSection, setFilterSection] = useState("all");
  const [filterTeacher, setFilterTeacher] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [viewMode, setViewMode] = useState("list");
  const [expandedIds, setExpandedIds] = useState({});
  const [openMenuId, setOpenMenuId] = useState(null);
  const [menuPos, setMenuPos] = useState({ top: 0, right: 0 });
  const menuPortalRef = useRef(null);

  // Modals / Drawer state
  const [drawerClass, setDrawerClass] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [selectedClass, setSelectedClass] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    section: "",
    tuitionFee: "",
    teacher: "",
    isActive: true,
  });
  const [errors, setErrors] = useState({});

  const menuContainerRef = useRef(null);

  useEffect(() => {
    if (!openMenuId) return undefined;
    const onOutside = (e) => {
      const inTrigger =
        menuContainerRef.current && menuContainerRef.current.contains(e.target);
      const inPortal =
        menuPortalRef.current && menuPortalRef.current.contains(e.target);
      if (!inTrigger && !inPortal) {
        setOpenMenuId(null);
      }
    };
    const onScrollOrResize = () => setOpenMenuId(null);
    const onKey = (e) => {
      if (e.key === "Escape") setOpenMenuId(null);
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [openMenuId]);

  const handleToggleRowMenu = (e, clsId) => {
    if (openMenuId === clsId) {
      setOpenMenuId(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const estHeight = 132;
    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow < estHeight && rect.top > estHeight
        ? rect.top - estHeight - 6
        : rect.bottom + 6;
    const right = Math.max(8, window.innerWidth - rect.right);
    setMenuPos({ top, right });
    setOpenMenuId(clsId);
  };

  const classesQuery = useQuery({
    queryKey: queryKeys.classes.list(),
    staleTime: STALE_TIMES.MASTER,
    queryFn: async ({ signal }) => {
      const res = await api.get("/admin/classes", { signal });
      if (!res.data.success) {
        throw new Error(res.data?.message || "Failed to fetch classes");
      }
      return res.data.data || [];
    },
  });

  const teachersQuery = useQuery({
    queryKey: queryKeys.teachers.list(),
    staleTime: STALE_TIMES.LIST,
    queryFn: async ({ signal }) => {
      const res = await api.get("/teachers", { signal });
      if (!res.data.success) return [];
      const arr = res.data.data?.teachers || res.data.data || [];
      return Array.isArray(arr) ? arr : [];
    },
  });

  const studentsQuery = useQuery({
    queryKey: ["students", "class-counts"],
    staleTime: STALE_TIMES.LIST,
    queryFn: async ({ signal }) => {
      const res = await api.get("/students", {
        params: { page: 1, limit: 1000 },
        signal,
      });
      return res.data?.success ? res.data.data?.students || [] : [];
    },
  });

  const classes = useMemo(() => classesQuery.data || [], [classesQuery.data]);
  const teachers = useMemo(() => teachersQuery.data || [], [teachersQuery.data]);
  const students = useMemo(() => studentsQuery.data || [], [studentsQuery.data]);
  const loading = classesQuery.isPending;

  // Map live student counts accurately by class _id or name/section fallback
  const studentCountByClassId = useMemo(() => {
    const map = new Map();
    classes.forEach((cls) => {
      const cid = String(cls._id);
      const clsUpper = String(cls.name || "").trim().toUpperCase();
      const count = students.filter((st) => {
        if (st.class && String(st.class._id || st.class) === cid) return true;
        const stCls = String(st.className || "").trim().toUpperCase();
        const stFull = st.section ? `${stCls}-${String(st.section).trim().toUpperCase()}` : stCls;
        return stFull === clsUpper || stCls === clsUpper;
      }).length;
      map.set(cid, count > 0 ? count : Array.isArray(cls.students) ? cls.students.length : 0);
    });
    return map;
  }, [classes, students]);

  // Dynamic KPI Stats
  const kpis = useMemo(() => {
    const totalClasses = classes.length;
    const sectionSet = new Set(
      classes.map((c) => String(c.section || "").trim().toUpperCase()).filter(Boolean),
    );
    const totalStudents = students.length > 0
      ? students.length
      : Array.from(studentCountByClassId.values()).reduce((a, b) => a + b, 0);
    const teacherSet = new Set(
      classes
        .map((c) => (c.teacher ? String(c.teacher._id || c.teacher) : ""))
        .filter(Boolean),
    );
    return {
      totalClasses,
      totalSections: sectionSet.size,
      totalStudents,
      assignedTeachers: teacherSet.size,
      activeClasses: classes.filter((c) => c.isActive !== false).length,
    };
  }, [classes, students, studentCountByClassId]);

  // Unique dropdown option lists
  const sectionOptions = useMemo(() => {
    const secs = Array.from(
      new Set(classes.map((c) => String(c.section || "").trim()).filter(Boolean)),
    ).sort();
    return [{ value: "all", label: "All Sections" }, ...secs.map((s) => ({ value: s, label: s }))];
  }, [classes]);

  const classOptions = useMemo(
    () => [
      { value: "all", label: "All Classes" },
      ...classes.map((c) => ({ value: c._id, label: c.name })),
    ],
    [classes],
  );

  const teacherFilterOptions = useMemo(
    () => [
      { value: "all", label: "All Teachers" },
      { value: "unassigned", label: "Unassigned" },
      ...teachers.map((t) => ({
        value: t._id,
        label: getTeacherName(t) || "Teacher",
      })),
    ],
    [teachers],
  );

  // Filtered list
  const filteredClasses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return classes.filter((cls) => {
      if (filterClass !== "all" && cls._id !== filterClass) return false;
      if (
        filterSection !== "all" &&
        String(cls.section || "").trim().toLowerCase() !== filterSection.toLowerCase()
      ) {
        return false;
      }
      const tId = cls.teacher ? String(cls.teacher._id || cls.teacher) : "";
      if (filterTeacher === "unassigned" && tId) return false;
      if (filterTeacher !== "all" && filterTeacher !== "unassigned" && tId !== filterTeacher) {
        return false;
      }
      const active = cls.isActive !== false;
      if (filterStatus === "active" && !active) return false;
      if (filterStatus === "inactive" && active) return false;

      if (q) {
        const tName = getTeacherName(cls.teacher).toLowerCase();
        const cName = String(cls.name || "").toLowerCase();
        const sec = String(cls.section || "").toLowerCase();
        if (!cName.includes(q) && !sec.includes(q) && !tName.includes(q)) return false;
      }
      return true;
    });
  }, [classes, searchQuery, filterClass, filterSection, filterTeacher, filterStatus]);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    filterClass !== "all" ||
    filterSection !== "all" ||
    filterTeacher !== "all" ||
    filterStatus !== "all";

  const clearFilters = () => {
    setSearchQuery("");
    setFilterClass("all");
    setFilterSection("all");
    setFilterTeacher("all");
    setFilterStatus("all");
  };

  const toggleExpand = (id) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleOpenModal = (cls = null) => {
    setOpenMenuId(null);
    if (cls) {
      setSelectedClass(cls);
      setFormData({
        name: cls.name || "",
        section: cls.section || "",
        tuitionFee: cls.tuitionFee ?? "",
        teacher: cls.teacher?._id || cls.teacher || "",
        isActive: cls.isActive !== false,
      });
    } else {
      setSelectedClass(null);
      setFormData({
        name: "",
        section: "",
        tuitionFee: "",
        teacher: "",
        isActive: true,
      });
    }
    setErrors({});
    setIsModalOpen(true);
  };

  const validate = () => {
    const newErrors = {};
    const trimmedName = formData.name.trim().toUpperCase();
    if (!trimmedName) newErrors.name = "Class name is required";
    else if (
      classes.some(
        (c) =>
          String(c.name || "").trim().toUpperCase() === trimmedName &&
          (!selectedClass || c._id !== selectedClass._id),
      )
    ) {
      newErrors.name = "A class with this name already exists";
    }
    if (!formData.section.trim()) newErrors.section = "Section / Room is required";
    if (formData.tuitionFee === "" || Number(formData.tuitionFee) <= 0) {
      newErrors.tuitionFee = "Enter a valid monthly tuition fee";
    }
    if (!formData.teacher) newErrors.teacher = "Primary teacher is required";
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validate()) return;
    setIsProcessing(true);
    try {
      const payload = {
        name: formData.name.trim(),
        section: formData.section.trim(),
        tuitionFee: Number(formData.tuitionFee),
        teacher: formData.teacher,
        isActive: formData.isActive,
      };
      if (selectedClass) {
        const res = await api.put(`/admin/classes/${selectedClass._id}`, payload);
        if (res.data.success) {
          addToast("Class updated successfully!", "success");
          void invalidateClassQueries();
          if (drawerClass?._id === selectedClass._id) setDrawerClass(res.data.data);
        }
      } else {
        const res = await api.post("/admin/classes", payload);
        if (res.data.success) {
          addToast("Class created successfully!", "success");
          void invalidateClassQueries();
        }
      }
      setIsModalOpen(false);
    } catch (error) {
      addToast(error.response?.data?.message || "Failed to save class", "error");
    } finally {
      setIsProcessing(false);
    }
  };

  const openDeleteDialog = (cls) => {
    setOpenMenuId(null);
    setSelectedClass(cls);
    setIsDeleteOpen(true);
  };

  const handleDelete = async () => {
    if (!selectedClass) return;
    setIsProcessing(true);
    try {
      await api.delete(`/admin/classes/${selectedClass._id}`);
      addToast("Class deleted successfully", "success");
      void invalidateClassQueries();
      if (drawerClass?._id === selectedClass._id) setDrawerClass(null);
      setIsDeleteOpen(false);
      setSelectedClass(null);
    } catch (error) {
      addToast(error.response?.data?.message || "Failed to delete class", "error");
    } finally {
      setIsProcessing(false);
    }
  };

  const selectedDeleteCount = selectedClass
    ? studentCountByClassId.get(String(selectedClass._id)) || 0
    : 0;

  return (
    <div className="cm-page">
      {/* 1. Four Dynamic KPI Summary Cards */}
      <section className="cm-kpi-grid">
        <div className="cm-kpi-card">
          <span className="cm-kpi-icon cm-kpi-icon--indigo">
            <BookOpen size={20} />
          </span>
          <div className="cm-kpi-body">
            <div className="cm-kpi-label">Total Classes</div>
            <div className="cm-kpi-val">{kpis.totalClasses}</div>
            <span className="cm-kpi-sub">{kpis.activeClasses} active</span>
          </div>
        </div>

        <div className="cm-kpi-card">
          <span className="cm-kpi-icon cm-kpi-icon--blue">
            <Layers size={20} />
          </span>
          <div className="cm-kpi-body">
            <div className="cm-kpi-label">Total Sections</div>
            <div className="cm-kpi-val">{kpis.totalSections}</div>
            <span className="cm-kpi-sub">Rooms / groups</span>
          </div>
        </div>

        <div className="cm-kpi-card">
          <span className="cm-kpi-icon cm-kpi-icon--green">
            <Users size={20} />
          </span>
          <div className="cm-kpi-body">
            <div className="cm-kpi-label">Total Students</div>
            <div className="cm-kpi-val">{kpis.totalStudents.toLocaleString("en-IN")}</div>
            <span className="cm-kpi-sub">Enrolled across classes</span>
          </div>
        </div>

        <div className="cm-kpi-card">
          <span className="cm-kpi-icon cm-kpi-icon--amber">
            <UserCheck size={20} />
          </span>
          <div className="cm-kpi-body">
            <div className="cm-kpi-label">Assigned Teachers</div>
            <div className="cm-kpi-val">{kpis.assignedTeachers}</div>
            <span className="cm-kpi-sub">of {teachers.length} faculty</span>
          </div>
        </div>
      </section>

      {/* 3. Main Class Directory Card */}
      <section className="cm-main-card">
        {/* Search & Filter Toolbar */}
        <div className="cm-toolbar">
          <div className="cm-search-wrap">
            <Search size={15} className="cm-search-icon" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search classes, sections or teachers..."
              className="cm-search-input"
            />
            {searchQuery && (
              <button
                type="button"
                className="cm-search-clear"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="cm-filters-scroll">
            <ClassSelect
              value={filterClass}
              options={classOptions}
              searchable={classes.length > 6}
              onChange={setFilterClass}
              ariaLabel="Filter by class"
            />
            <ClassSelect
              value={filterSection}
              options={sectionOptions}
              onChange={setFilterSection}
              ariaLabel="Filter by section"
            />
            <ClassSelect
              value={filterTeacher}
              options={teacherFilterOptions}
              searchable={teachers.length > 6}
              onChange={setFilterTeacher}
              ariaLabel="Filter by teacher"
            />
            <ClassSelect
              value={filterStatus}
              options={[
                { value: "all", label: "All Statuses" },
                { value: "active", label: "Active" },
                { value: "inactive", label: "Inactive" },
              ]}
              onChange={setFilterStatus}
              ariaLabel="Filter by status"
            />
          </div>

          <div className="cm-toolbar-end">
            {hasActiveFilters && (
              <button type="button" className="cm-clear-btn" onClick={clearFilters}>
                <X size={13} /> Clear
              </button>
            )}
            <div className="cm-view-toggle" role="group" aria-label="View mode">
              <button
                type="button"
                className={`cm-view-btn ${viewMode === "list" ? "is-active" : ""}`}
                onClick={() => setViewMode("list")}
                title="List View"
              >
                <List size={15} />
              </button>
              <button
                type="button"
                className={`cm-view-btn ${viewMode === "grid" ? "is-active" : ""}`}
                onClick={() => setViewMode("grid")}
                title="Grid View"
              >
                <LayoutGrid size={15} />
              </button>
            </div>
            <button
              type="button"
              className="cm-btn cm-btn--navy"
              onClick={() => handleOpenModal()}
            >
              <Plus size={15} />
              <span>Add New Class</span>
            </button>
          </div>
        </div>

        {/* Directory Body */}
        {loading ? (
          <div style={{ padding: 20 }}>
            <TableSkeleton rows={5} columns={7} />
          </div>
        ) : filteredClasses.length === 0 ? (
          <div className="cm-empty">
            <BookOpen size={34} />
            <h4>
              {hasActiveFilters
                ? "No matching classes found."
                : "No classes have been created yet."}
            </h4>
            <p>
              {hasActiveFilters
                ? "Try clearing your search query or adjusting the active filters."
                : "Establish your school's class groups, sections, and tuition fees to get started."}
            </p>
            <button
              type="button"
              className="cm-btn cm-btn--primary cm-btn--sm"
              onClick={hasActiveFilters ? clearFilters : () => handleOpenModal()}
            >
              {hasActiveFilters ? "Clear Filters" : "Create First Class"}
            </button>
          </div>
        ) : viewMode === "list" ? (
          <>
            {/* Desktop Table */}
            <div className="cm-table-wrap" ref={menuContainerRef}>
              <table className="cm-table">
                <thead>
                  <tr>
                    <th />
                    <th>Class</th>
                    <th>Sections</th>
                    <th>Total Students</th>
                    <th>Monthly Tuition</th>
                    <th>Class Teacher</th>
                    <th>Room</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredClasses.map((cls) => {
                    const isExpanded = Boolean(expandedIds[cls._id]);
                    const count = studentCountByClassId.get(String(cls._id)) || 0;
                    const teacherName = getTeacherName(cls.teacher);
                    const isActive = cls.isActive !== false;
                    const isMenuOpen = openMenuId === cls._id;

                    return (
                      <React.Fragment key={cls._id}>
                        <tr className="cm-row">
                          <td>
                            <button
                              type="button"
                              className="cm-expand-btn"
                              onClick={() => toggleExpand(cls._id)}
                              aria-label={`Toggle details for ${cls.name}`}
                            >
                              {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            </button>
                          </td>
                          <td>
                            <div
                              className="cm-class-cell"
                              onClick={() => setDrawerClass(cls)}
                            >
                              <span className="cm-class-icon">
                                <BookOpen size={17} />
                              </span>
                              <div>
                                <div className="cm-class-name">{cls.name}</div>
                                <div className="cm-class-sub">
                                  Academic group
                                </div>
                              </div>
                            </div>
                          </td>
                          <td>
                            <span className="cm-pill cm-pill--indigo">
                              {cls.section ? `Sec ${cls.section}` : "1 Section"}
                            </span>
                          </td>
                          <td>
                            <strong style={{ fontSize: 13 }}>{count}</strong>{" "}
                            <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                              students
                            </span>
                          </td>
                          <td>
                            <strong>{formatToINR(cls.tuitionFee || 0)}</strong>
                            <span style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                              {" "}/mo
                            </span>
                          </td>
                          <td>
                            {teacherName ? (
                              <span className="cm-teacher-cell">
                                <span className="cm-teacher-avatar">
                                  {getInitials(teacherName)}
                                </span>
                                <span style={{ fontWeight: 600 }}>{teacherName}</span>
                              </span>
                            ) : (
                              <span style={{ color: "var(--text-muted)", fontStyle: "italic", fontSize: 12 }}>
                                Unassigned
                              </span>
                            )}
                          </td>
                          <td>
                            <span style={{ fontWeight: 600, color: cls.section ? "var(--text-primary)" : "var(--text-muted)" }}>
                              {cls.section || "Not Assigned"}
                            </span>
                          </td>
                          <td>
                            <span className={`cm-pill ${isActive ? "cm-pill--green" : "cm-pill--red"}`}>
                              <span className="cm-pill-dot" />
                              {isActive ? "Active" : "Inactive"}
                            </span>
                          </td>
                          <td>
                            <div className="cm-actions">
                              <button
                                type="button"
                                className="cm-action-btn"
                                title="View Details"
                                onClick={() => setDrawerClass(cls)}
                              >
                                <Eye size={15} />
                              </button>
                              <button
                                type="button"
                                className="cm-action-btn"
                                title="Edit Class"
                                onClick={() => handleOpenModal(cls)}
                              >
                                <Edit2 size={15} />
                              </button>
                              <button
                                type="button"
                                className="cm-action-btn"
                                title="More Actions"
                                onClick={(e) => handleToggleRowMenu(e, cls._id)}
                              >
                                <MoreVertical size={15} />
                              </button>

                              {isMenuOpen &&
                                createPortal(
                                  <div
                                    ref={menuPortalRef}
                                    className="cm-menu cm-menu--portal"
                                    style={{
                                      top: `${menuPos.top}px`,
                                      right: `${menuPos.right}px`,
                                    }}
                                  >
                                    <button
                                      type="button"
                                      className="cm-menu-item"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        navigate("/students");
                                      }}
                                    >
                                      <Users size={14} /> View Students
                                    </button>
                                    <button
                                      type="button"
                                      className="cm-menu-item"
                                      onClick={() => handleOpenModal(cls)}
                                    >
                                      <UserCheck size={14} /> Assign Teacher
                                    </button>
                                    <button
                                      type="button"
                                      className="cm-menu-item cm-menu-item--red"
                                      onClick={() => openDeleteDialog(cls)}
                                    >
                                      <Trash2 size={14} /> Delete Class
                                    </button>
                                  </div>,
                                  document.body,
                                )}
                            </div>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="cm-expand-row">
                            <td colSpan={9}>
                              <div className="cm-expand-panel">
                                <div className="cm-expand-meta">
                                  <div>
                                    <span className="cm-expand-item-lbl">Section / Room</span>
                                    <span className="cm-expand-item-val">{cls.section || "Not Assigned"}</span>
                                  </div>
                                  <div>
                                    <span className="cm-expand-item-lbl">Assigned Teacher</span>
                                    <span className="cm-expand-item-val">
                                      {teacherName || "No class teacher assigned"}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="cm-expand-item-lbl">Enrolled Students</span>
                                    <span className="cm-expand-item-val">{count}</span>
                                  </div>
                                  <div>
                                    <span className="cm-expand-item-lbl">Monthly Tuition</span>
                                    <span className="cm-expand-item-val">
                                      {formatToINR(cls.tuitionFee || 0)}
                                    </span>
                                  </div>
                                </div>
                                <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
                                  <button
                                    type="button"
                                    className="cm-btn cm-btn--soft cm-btn--sm"
                                    onClick={() => navigate("/students")}
                                  >
                                    <Users size={13} /> View Students
                                  </button>
                                  <button
                                    type="button"
                                    className="cm-btn cm-btn--primary cm-btn--sm"
                                    onClick={() => handleOpenModal(cls)}
                                  >
                                    <Edit2 size={13} /> Edit / Assign Teacher
                                  </button>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards (< 768px) */}
            <div className="cm-mobile-list">
              {filteredClasses.map((cls) => {
                const isExpanded = Boolean(expandedIds[cls._id]);
                const count = studentCountByClassId.get(String(cls._id)) || 0;
                const teacherName = getTeacherName(cls.teacher);
                const isActive = cls.isActive !== false;

                return (
                  <div key={cls._id} className="cm-mobile-card">
                    <div className="cm-grid-head">
                      <div className="cm-class-cell" onClick={() => setDrawerClass(cls)}>
                        <span className="cm-class-icon">
                          <BookOpen size={17} />
                        </span>
                        <div>
                          <div className="cm-class-name">{cls.name}</div>
                          <div className="cm-class-sub">
                            Room / Sec: {cls.section || "Not Assigned"}
                          </div>
                        </div>
                      </div>
                      <span className={`cm-pill ${isActive ? "cm-pill--green" : "cm-pill--red"}`}>
                        <span className="cm-pill-dot" />
                        {isActive ? "Active" : "Inactive"}
                      </span>
                    </div>

                    <div className="cm-grid-meta">
                      <div className="cm-meta-box">
                        <span className="cm-expand-item-lbl">Students</span>
                        <span className="cm-expand-item-val">{count} enrolled</span>
                      </div>
                      <div className="cm-meta-box">
                        <span className="cm-expand-item-lbl">Class Teacher</span>
                        <span className="cm-expand-item-val" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {teacherName || "Unassigned"}
                        </span>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="cm-meta-box" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        <span className="cm-expand-item-lbl">Section Details</span>
                        <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}>
                          Room {cls.section || "Not Assigned"} · {teacherName || "No class teacher assigned"} · {count} students
                        </span>
                        <div style={{ display: "flex", gap: 7, marginTop: 4 }}>
                          <button
                            type="button"
                            className="cm-btn cm-btn--soft cm-btn--sm"
                            style={{ flex: 1 }}
                            onClick={() => handleOpenModal(cls)}
                          >
                            <Edit2 size={12} /> Edit
                          </button>
                          <button
                            type="button"
                            className="cm-btn cm-btn--danger cm-btn--sm"
                            onClick={() => openDeleteDialog(cls)}
                          >
                            <Trash2 size={12} /> Delete
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="cm-grid-foot">
                      <div>
                        <span className="cm-expand-item-lbl">Monthly Tuition</span>
                        <strong style={{ fontSize: 14 }}>
                          {formatToINR(cls.tuitionFee || 0)}
                        </strong>
                      </div>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          className="cm-btn cm-btn--soft cm-btn--sm"
                          onClick={() => toggleExpand(cls._id)}
                        >
                          {isExpanded ? "Hide" : "Sections"}
                        </button>
                        <button
                          type="button"
                          className="cm-btn cm-btn--primary cm-btn--sm"
                          onClick={() => setDrawerClass(cls)}
                        >
                          Details
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          /* Grid View */
          <div className="cm-grid-view">
            {filteredClasses.map((cls) => {
              const count = studentCountByClassId.get(String(cls._id)) || 0;
              const teacherName = getTeacherName(cls.teacher);
              const isActive = cls.isActive !== false;

              return (
                <div key={cls._id} className="cm-grid-card">
                  <div className="cm-grid-head">
                    <div className="cm-class-cell" onClick={() => setDrawerClass(cls)}>
                      <span className="cm-class-icon">
                        <BookOpen size={18} />
                      </span>
                      <div>
                        <div className="cm-class-name">{cls.name}</div>
                        <div className="cm-class-sub">
                          <DoorOpen size={11} style={{ display: "inline", marginRight: 3 }} />
                          {cls.section || "Not Assigned"}
                        </div>
                      </div>
                    </div>
                    <span className={`cm-pill ${isActive ? "cm-pill--green" : "cm-pill--red"}`}>
                      <span className="cm-pill-dot" />
                      {isActive ? "Active" : "Inactive"}
                    </span>
                  </div>

                  <div className="cm-grid-meta">
                    <div className="cm-meta-box">
                      <span className="cm-expand-item-lbl">Students</span>
                      <span className="cm-expand-item-val">{count}</span>
                    </div>
                    <div className="cm-meta-box">
                      <span className="cm-expand-item-lbl">Tuition / Mo</span>
                      <span className="cm-expand-item-val">
                        {formatToINR(cls.tuitionFee || 0)}
                      </span>
                    </div>
                  </div>

                  <div className="cm-meta-box">
                    <span className="cm-expand-item-lbl">Class Teacher</span>
                    <span className="cm-expand-item-val">
                      {teacherName || "No class teacher assigned"}
                    </span>
                  </div>

                  <div className="cm-grid-foot">
                    <button
                      type="button"
                      className="cm-btn cm-btn--soft cm-btn--sm"
                      onClick={() => handleOpenModal(cls)}
                    >
                      <Edit2 size={13} /> Edit
                    </button>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        type="button"
                        className="cm-btn cm-btn--primary cm-btn--sm"
                        onClick={() => setDrawerClass(cls)}
                      >
                        <Eye size={13} /> View
                      </button>
                      <button
                        type="button"
                        className="cm-btn cm-btn--danger cm-btn--sm"
                        onClick={() => openDeleteDialog(cls)}
                        aria-label="Delete class"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. Right Details Drawer (Bottom Sheet on Mobile) */}
      {drawerClass && (
        <div className="cm-drawer-backdrop" onClick={() => setDrawerClass(null)}>
          <div className="cm-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="cm-drawer-hero">
              <div>
                <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", opacity: 0.78 }}>
                  CLASS DETAILS
                </span>
                <h2 style={{ margin: "3px 0 0", fontSize: 22, fontWeight: 800 }}>
                  {drawerClass.name}
                </h2>
                <p style={{ margin: "2px 0 0", fontSize: 12, opacity: 0.85 }}>
                  Room / Section: {drawerClass.section || "Not Assigned"}
                </p>
              </div>
              <button
                type="button"
                className="cm-btn cm-btn--soft cm-btn--sm"
                style={{ width: 32, padding: 0, background: "rgba(255,255,255,0.12)", color: "#fff", border: "1px solid rgba(255,255,255,0.2)" }}
                onClick={() => setDrawerClass(null)}
                aria-label="Close details"
              >
                <X size={15} />
              </button>
            </div>

            <div className="cm-drawer-section">
              <h4>Class Information</h4>
              <div className="cm-drawer-row">
                <span style={{ color: "var(--text-muted)" }}>Status</span>
                <span className={`cm-pill ${drawerClass.isActive !== false ? "cm-pill--green" : "cm-pill--red"}`}>
                  {drawerClass.isActive !== false ? "Active" : "Inactive"}
                </span>
              </div>
              <div className="cm-drawer-row">
                <span style={{ color: "var(--text-muted)" }}>Enrolled Students</span>
                <strong>{studentCountByClassId.get(String(drawerClass._id)) || 0}</strong>
              </div>
              <div className="cm-drawer-row">
                <span style={{ color: "var(--text-muted)" }}>Room / Section</span>
                <strong>{drawerClass.section || "Not Assigned"}</strong>
              </div>
            </div>

            <div className="cm-drawer-section">
              <h4>Teacher Assignment</h4>
              <div className="cm-drawer-row">
                <span style={{ color: "var(--text-muted)" }}>Class Teacher</span>
                <strong>{getTeacherName(drawerClass.teacher) || "Unassigned"}</strong>
              </div>
              {drawerClass.teacher?.phone && (
                <div className="cm-drawer-row">
                  <span style={{ color: "var(--text-muted)" }}>Contact</span>
                  <strong>{drawerClass.teacher.phone}</strong>
                </div>
              )}
            </div>

            <div className="cm-drawer-section">
              <h4>Fee Information</h4>
              <div className="cm-drawer-row">
                <span style={{ color: "var(--text-muted)" }}>Monthly Tuition</span>
                <strong style={{ color: "var(--accent-indigo)", display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <IndianRupee size={13} />
                  {formatToINR(drawerClass.tuitionFee || 0)}
                </strong>
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: "auto" }}>
              <button
                type="button"
                className="cm-btn cm-btn--primary"
                onClick={() => handleOpenModal(drawerClass)}
              >
                <Edit2 size={14} /> Edit Class
              </button>
              <button
                type="button"
                className="cm-btn cm-btn--soft"
                onClick={() => {
                  setDrawerClass(null);
                  navigate("/students");
                }}
              >
                <Users size={14} /> Students
              </button>
              <button
                type="button"
                className="cm-btn cm-btn--danger"
                style={{ gridColumn: "span 2" }}
                onClick={() => openDeleteDialog(drawerClass)}
              >
                <Trash2 size={14} /> Delete Class
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5. Add / Edit Class Modal */}
      {isModalOpen && (
        <div className="cm-modal-backdrop" onClick={() => setIsModalOpen(false)}>
          <div className="cm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="cm-modal-head">
              <h3>{selectedClass ? "Edit Class" : "Add New Class"}</h3>
              <button
                type="button"
                className="cm-btn cm-btn--soft cm-btn--sm"
                style={{ width: 32, padding: 0 }}
                onClick={() => setIsModalOpen(false)}
                aria-label="Close modal"
              >
                <X size={15} />
              </button>
            </div>

            <form
              onSubmit={handleSubmit}
              style={{ display: "flex", flexDirection: "column", gap: 14 }}
            >
              <div className="cm-field">
                <label className="cm-label">Class Name *</label>
                <input
                  type="text"
                  placeholder="e.g. CLASS 1-A"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className={`cm-input ${errors.name ? "is-error" : ""}`}
                />
                {errors.name && <p className="cm-error">{errors.name}</p>}
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div className="cm-field">
                  <label className="cm-label">Section / Room *</label>
                  <input
                    type="text"
                    placeholder="e.g. A or Room 101"
                    value={formData.section}
                    onChange={(e) => setFormData({ ...formData, section: e.target.value })}
                    className={`cm-input ${errors.section ? "is-error" : ""}`}
                  />
                  {errors.section && <p className="cm-error">{errors.section}</p>}
                </div>

                <div className="cm-field">
                  <label className="cm-label">Monthly Tuition (₹) *</label>
                  <input
                    type="number"
                    min="0"
                    placeholder="e.g. 1500"
                    value={formData.tuitionFee}
                    onChange={(e) => setFormData({ ...formData, tuitionFee: e.target.value })}
                    className={`cm-input ${errors.tuitionFee ? "is-error" : ""}`}
                  />
                  {errors.tuitionFee && <p className="cm-error">{errors.tuitionFee}</p>}
                </div>
              </div>

              <div className="cm-field">
                <label className="cm-label">Primary Class Teacher *</label>
                <ClassSelect
                  fullWidth
                  searchable={teachers.length > 6}
                  value={formData.teacher}
                  placeholder="Choose a Teacher..."
                  error={Boolean(errors.teacher)}
                  ariaLabel="Select Primary Teacher"
                  options={teachers.map((t) => ({
                    value: t._id,
                    label: getTeacherName(t) || "Teacher",
                  }))}
                  onChange={(val) => setFormData({ ...formData, teacher: val })}
                />
                {errors.teacher && <p className="cm-error">{errors.teacher}</p>}
              </div>

              <div className="cm-field">
                <label className="cm-label">Status</label>
                <ClassSelect
                  fullWidth
                  value={formData.isActive ? "active" : "inactive"}
                  ariaLabel="Class Status"
                  options={[
                    { value: "active", label: "Active" },
                    { value: "inactive", label: "Inactive" },
                  ]}
                  onChange={(val) =>
                    setFormData({ ...formData, isActive: val === "active" })
                  }
                />
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 6 }}>
                <button
                  type="button"
                  className="cm-btn cm-btn--soft"
                  onClick={() => setIsModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isProcessing}
                  className="cm-btn cm-btn--primary"
                >
                  {isProcessing && <Loader2 size={14} className="animate-spin" />}
                  <span>{selectedClass ? "Save Changes" : "Create Class"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 6. Safe Dependency-Aware Delete Confirmation */}
      {isDeleteOpen && selectedClass && (
        <div className="cm-modal-backdrop" onClick={() => setIsDeleteOpen(false)}>
          <div className="cm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 430 }}>
            <div className="cm-modal-head">
              <h3 style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--red-solid)" }}>
                <AlertTriangle size={18} /> Delete Class
              </h3>
              <button
                type="button"
                className="cm-btn cm-btn--soft cm-btn--sm"
                style={{ width: 32, padding: 0 }}
                onClick={() => setIsDeleteOpen(false)}
              >
                <X size={15} />
              </button>
            </div>

            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5, color: "var(--text-secondary)" }}>
              You are about to remove <strong>{selectedClass.name}</strong>.
            </p>

            {selectedDeleteCount > 0 && (
              <div
                style={{
                  background: "var(--amber-soft)",
                  border: "1px solid var(--amber-border)",
                  color: "var(--amber-solid)",
                  borderRadius: 12,
                  padding: "10px 12px",
                  fontSize: 12.5,
                  fontWeight: 700,
                }}
              >
                ⚠️ {selectedDeleteCount} student{selectedDeleteCount === 1 ? "" : "s"} are currently enrolled in this class. Deleting it may affect their records. Transfer students first or proceed with caution.
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
              <button
                type="button"
                className="cm-btn cm-btn--soft"
                onClick={() => setIsDeleteOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isProcessing}
                className="cm-btn cm-btn--danger"
                onClick={handleDelete}
              >
                {isProcessing ? "Deleting…" : "Confirm Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ClassManagement;
