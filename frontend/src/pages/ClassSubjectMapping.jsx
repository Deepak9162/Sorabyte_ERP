import React, { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Plus,
  Trash2,
  GraduationCap,
  Users,
  BookOpen,
  Search,
  MoreVertical,
  Pencil,
  UserCheck,
  AlertTriangle,
  X,
  Clock,
  Network,
} from "lucide-react";
import Modal from "../components/ui/Modal";
import Button from "../components/ui/Button";
import AcademicSelect from "../components/ui/AcademicSelect";
import { useToast } from "../context/ToastContext";
import api from "../services/api";
import { STALE_TIMES, queryKeys } from "../lib/queryKeys";
import { invalidateSubjectQueries } from "../lib/queryClient";
import "./academicManagement.css";

const getTeacherName = (teacher) => {
  if (!teacher) return "Unassigned";
  return [teacher.firstName, teacher.lastName].filter(Boolean).join(" ").trim() || "Unassigned";
};

const getTeacherInitials = (teacher) => {
  if (!teacher) return "?";
  const a = teacher.firstName?.charAt(0) || "";
  const b = teacher.lastName?.charAt(0) || "";
  return (a + b).toUpperCase() || "?";
};

const getTypeBadgeClass = (type) => {
  const norm = String(type || "Theory").toLowerCase();
  if (norm.includes("practical") || norm.includes("lab")) return "green";
  if (norm.includes("optional")) return "amber";
  if (norm.includes("activity") || norm.includes("project")) return "blue";
  return "indigo";
};

const ClassSubjectMapping = () => {
  const { addToast } = useToast();

  const [selectedClass, setSelectedClass] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [activeTab, setActiveTab] = useState("mapped"); // mapped | pending

  // Drawer State (Add or Edit Mapping)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingMapping, setEditingMapping] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    subjectId: "",
    teacherId: "",
    sessionsPerWeek: 5,
  });

  // Delete Confirm Modal
  const [mappingToDelete, setMappingToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Portal Row Action Menu
  const [openMenu, setOpenMenu] = useState(null);

  // ── Queries ──
  const classesQuery = useQuery({
    queryKey: queryKeys.classes.list(),
    staleTime: STALE_TIMES.MASTER,
    queryFn: async ({ signal }) => {
      const res = await api.get("/admin/classes", { signal });
      return res.data.success ? res.data.data || [] : [];
    },
  });

  const subjectsQuery = useQuery({
    queryKey: queryKeys.subjects.list(),
    staleTime: STALE_TIMES.MASTER,
    queryFn: async ({ signal }) => {
      const res = await api.get("/admin/academic/subjects", { signal });
      return res.data.success ? res.data.data || [] : [];
    },
  });

  const teachersQuery = useQuery({
    queryKey: queryKeys.teachers.list(),
    staleTime: STALE_TIMES.LIST,
    queryFn: async ({ signal }) => {
      const res = await api.get("/teachers", { signal });
      if (!res.data.success) return [];
      return res.data.data?.teachers || res.data.data || [];
    },
  });

  const studentsQuery = useQuery({
    queryKey: ["students-count-for-mappings"],
    staleTime: STALE_TIMES.LIST,
    queryFn: async ({ signal }) => {
      const res = await api.get("/students", { signal, params: { limit: 1000 } });
      if (!res.data?.success) return [];
      const d = res.data.data;
      return Array.isArray(d) ? d : d?.students || [];
    },
  });

  const mappingsQuery = useQuery({
    queryKey: queryKeys.subjects.mappings(selectedClass),
    staleTime: STALE_TIMES.MASTER,
    enabled: Boolean(selectedClass),
    queryFn: async ({ signal }) => {
      const res = await api.get(`/admin/academic/classes/${selectedClass}/subjects`, { signal });
      if (!res.data.success) {
        throw new Error(res.data?.message || "Failed to fetch class mappings.");
      }
      return res.data.data || [];
    },
  });

  const classes = useMemo(() => classesQuery.data || [], [classesQuery.data]);
  const subjects = useMemo(() => subjectsQuery.data || [], [subjectsQuery.data]);
  const teachers = useMemo(() => teachersQuery.data || [], [teachersQuery.data]);
  const students = useMemo(() => studentsQuery.data || [], [studentsQuery.data]);
  const rawMappings = useMemo(
    () => (selectedClass ? mappingsQuery.data || [] : []),
    [selectedClass, mappingsQuery.data]
  );
  const loadingMappings = Boolean(selectedClass) && mappingsQuery.isPending;

  useEffect(() => {
    if (!selectedClass && classes.length > 0) {
      setSelectedClass(classes[0]._id);
    }
  }, [classes, selectedClass]);

  useEffect(() => {
    if (mappingsQuery.isError && !mappingsQuery.data) {
      addToast(
        mappingsQuery.error?.response?.data?.message || "Failed to fetch class mappings.",
        "error"
      );
    }
  }, [mappingsQuery.isError, mappingsQuery.data, mappingsQuery.error, addToast]);

  useEffect(() => {
    if (!openMenu) return;
    const close = () => setOpenMenu(null);
    const onKey = (e) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", close);
    };
  }, [openMenu]);

  const subjectsById = useMemo(() => {
    const map = new Map();
    subjects.forEach((s) => map.set(String(s._id), s));
    return map;
  }, [subjects]);

  const selectedClassObj = useMemo(
    () => classes.find((c) => String(c._id) === String(selectedClass)) || null,
    [classes, selectedClass]
  );

  const selectedClassStudentCount = useMemo(() => {
    if (!selectedClassObj) return 0;
    const cid = String(selectedClassObj._id);
    const cname = String(selectedClassObj.name || "").trim().toLowerCase();
    return students.filter((st) => {
      const sClass = st.class || st.classId;
      if (!sClass) return false;
      if (typeof sClass === "object") {
        return (
          String(sClass._id || "") === cid ||
          String(sClass.name || "").trim().toLowerCase() === cname
        );
      }
      return String(sClass) === cid || String(sClass).trim().toLowerCase() === cname;
    }).length;
  }, [students, selectedClassObj]);

  const enrichedMappings = useMemo(
    () =>
      rawMappings.map((m) => {
        const fullSubject = subjectsById.get(String(m?.subject?._id)) || m?.subject || {};
        return {
          rowType: "mapped",
          _id: m._id,
          subject: fullSubject,
          teacher: m?.teacher || null,
          sessionsPerWeek: Number(m?.sessionsPerWeek || 0),
        };
      }),
    [rawMappings, subjectsById]
  );

  const unmappedSubjects = useMemo(() => {
    const mappedIds = new Set(rawMappings.map((m) => String(m?.subject?._id)));
    return subjects.filter((s) => !mappedIds.has(String(s._id)));
  }, [subjects, rawMappings]);

  const totalWeeklySessions = useMemo(
    () => enrichedMappings.reduce((acc, m) => acc + (m.sessionsPerWeek || 0), 0),
    [enrichedMappings]
  );

  const filteredRows = useMemo(() => {
    const pool =
      activeTab === "pending"
        ? unmappedSubjects.map((s) => ({
            rowType: "pending",
            _id: `pending-${s._id}`,
            subject: s,
            teacher: null,
            sessionsPerWeek: 0,
          }))
        : enrichedMappings;

    const q = searchTerm.trim().toLowerCase();
    if (!q) return pool;
    return pool.filter((row) => {
      const sName = String(row.subject?.name || "").toLowerCase();
      const sCode = String(row.subject?.code || "").toLowerCase();
      const tName = getTeacherName(row.teacher).toLowerCase();
      return sName.includes(q) || sCode.includes(q) || tName.includes(q);
    });
  }, [activeTab, enrichedMappings, unmappedSubjects, searchTerm]);

  const selectedTeacherExistingCount = useMemo(() => {
    if (!formData.teacherId) return 0;
    return enrichedMappings.filter(
      (m) =>
        String(m.teacher?._id || "") === String(formData.teacherId) &&
        (!editingMapping || String(m._id) !== String(editingMapping._id))
    ).length;
  }, [formData.teacherId, enrichedMappings, editingMapping]);

  const selectedSubjectAlreadyMapped = useMemo(() => {
    if (editingMapping || !formData.subjectId) return false;
    return rawMappings.some((m) => String(m?.subject?._id || "") === String(formData.subjectId));
  }, [editingMapping, formData.subjectId, rawMappings]);

  const openAssignDrawer = (presetSubjectId = "") => {
    if (!selectedClass) {
      addToast("Please select a class first.", "error");
      return;
    }
    setEditingMapping(null);
    setFormData({
      subjectId: presetSubjectId || "",
      teacherId: "",
      sessionsPerWeek: 5,
    });
    setDrawerOpen(true);
  };

  const openEditDrawer = (mappingRow) => {
    setOpenMenu(null);
    setEditingMapping(mappingRow);
    setFormData({
      subjectId: mappingRow.subject?._id || "",
      teacherId: mappingRow.teacher?._id || "",
      sessionsPerWeek: mappingRow.sessionsPerWeek || 5,
    });
    setDrawerOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedClass) return;
    if (!formData.subjectId || !formData.teacherId) {
      addToast("Please select both a subject and a teacher.", "error");
      return;
    }
    const sessions = Number(formData.sessionsPerWeek);
    if (!Number.isFinite(sessions) || sessions < 1 || sessions > 20) {
      addToast("Sessions per week must be between 1 and 20.", "error");
      return;
    }
    if (!editingMapping && selectedSubjectAlreadyMapped) {
      addToast("This subject is already mapped to the selected class.", "error");
      return;
    }

    setIsSubmitting(true);
    try {
      if (editingMapping) {
        await api.delete(`/admin/academic/mappings/${editingMapping._id}`);
        try {
          await api.post(`/admin/academic/classes/${selectedClass}/subjects`, {
            subjectId: editingMapping.subject._id,
            teacherId: formData.teacherId,
            sessionsPerWeek: sessions,
          });
          addToast("Subject mapping updated successfully!", "success");
        } catch (recreateErr) {
          addToast(
            recreateErr.response?.data?.message ||
              "Previous mapping removed, please re-assign the subject.",
            "error"
          );
        }
      } else {
        await api.post(`/admin/academic/classes/${selectedClass}/subjects`, {
          subjectId: formData.subjectId,
          teacherId: formData.teacherId,
          sessionsPerWeek: sessions,
        });
        addToast("Subject assigned to class successfully!", "success");
      }
      setDrawerOpen(false);
      setEditingMapping(null);
      void invalidateSubjectQueries(selectedClass);
    } catch (error) {
      addToast(error.response?.data?.message || "Failed to save mapping.", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const confirmRemoveMapping = async () => {
    if (!mappingToDelete) return;
    setDeleting(true);
    try {
      await api.delete(`/admin/academic/mappings/${mappingToDelete._id}`);
      addToast("Mapping removed successfully.", "success");
      setMappingToDelete(null);
      void invalidateSubjectQueries(selectedClass);
    } catch (error) {
      addToast(error.response?.data?.message || "Failed to remove mapping.", "error");
    } finally {
      setDeleting(false);
    }
  };

  const handleOpenRowMenu = (e, row) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 196;
    const estHeight = 140;
    const flipUp = window.innerHeight - rect.bottom < estHeight && rect.top > estHeight;
    const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
    const top = flipUp ? Math.max(8, rect.top - 6) : rect.bottom + 6;
    setOpenMenu({ row, top, left, flipUp });
  };

  const selectedSubjectInDrawer = subjectsById.get(String(formData.subjectId));

  return (
    <div className="am-page">
      {/* ── Single Clean Toolbar (Zero duplicate heading, zero bulky KPIs) ── */}
      <div className="am-toolbar">
        <div className="am-csm-bar">
          <div className="am-csm-left">
            <div className="am-csm-class">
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

            <div className="am-search-wrap">
              <Search size={15} className="am-search-icon" />
              <input
                type="text"
                className="am-search-input"
                placeholder="Search subject or teacher..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </div>

          <div className="am-csm-right">
            <div className="am-csm-tabs" role="tablist" aria-label="Subject assignment view">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "mapped"}
                className={`am-csm-tab ${activeTab === "mapped" ? "active" : ""}`}
                onClick={() => setActiveTab("mapped")}
              >
                Assigned ({enrichedMappings.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "pending"}
                className={`am-csm-tab ${activeTab === "pending" ? "active" : ""}`}
                onClick={() => setActiveTab("pending")}
              >
                Pending ({unmappedSubjects.length})
              </button>
            </div>

            <button
              type="button"
              className="am-btn am-btn-hero"
              disabled={!selectedClass}
              onClick={() => openAssignDrawer()}
            >
              <Plus size={15} />
              Assign Subject
            </button>
          </div>
        </div>

        {selectedClassObj && (
          <div className="am-context-pills">
            <span className="am-pill indigo">
              <GraduationCap size={12} />
              {selectedClassObj.name}
            </span>
            <span className="am-pill blue">
              <Users size={12} />
              {selectedClassStudentCount} Students
            </span>
            <span className="am-pill neutral">
              <Clock size={12} />
              {totalWeeklySessions} Sessions / Wk
            </span>
          </div>
        )}
      </div>

      {/* ── Subject Directory ── */}
      <div className="am-card">
        {!selectedClass ? (
          <div className="am-empty">
            <div className="am-empty-icon">
              <GraduationCap size={28} />
            </div>
            <h3 className="am-empty-title">No Class Selected</h3>
            <p className="am-empty-desc">
              Pick a class above to manage its subjects and teachers.
            </p>
          </div>
        ) : loadingMappings ? (
          <div style={{ padding: "1.25rem", display: "flex", flexDirection: "column", gap: "0.65rem" }}>
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                style={{
                  height: 54,
                  borderRadius: 12,
                  background: "var(--bg-inset)",
                  opacity: 0.65,
                }}
              />
            ))}
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="am-empty">
            <div className="am-empty-icon">
              <Network size={28} />
            </div>
            <h3 className="am-empty-title">
              {searchTerm.trim()
                ? "No matching subjects found"
                : activeTab === "pending"
                ? "All subjects assigned!"
                : "No subjects assigned yet"}
            </h3>
            <p className="am-empty-desc">
              {searchTerm.trim()
                ? "Try clearing your search text."
                : activeTab === "pending"
                ? "Every master subject is already mapped to this class."
                : "Click Assign Subject to add subjects and teachers to this class."}
            </p>
            {searchTerm.trim() ? (
              <button
                type="button"
                className="am-btn am-btn-soft"
                onClick={() => setSearchTerm("")}
              >
                Clear Search
              </button>
            ) : activeTab === "mapped" ? (
              <button
                type="button"
                className="am-btn am-btn-primary"
                onClick={() => openAssignDrawer()}
              >
                <Plus size={15} />
                Assign First Subject
              </button>
            ) : null}
          </div>
        ) : (
          <>
            {/* Desktop Table (Clean 5 columns) */}
            <div className="am-table-wrap desktop-only">
              <table className="am-table">
                <thead>
                  <tr>
                    <th>Subject</th>
                    <th>Teacher</th>
                    <th style={{ textAlign: "center" }}>Sessions / Wk</th>
                    <th>Type</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row) => {
                    const sName = row.subject?.name || "Deleted Subject";
                    const sCode = row.subject?.code;
                    const sType = row.subject?.type || "Theory";
                    const isMapped = row.rowType === "mapped";
                    return (
                      <tr key={row._id}>
                        <td>
                          <div className="am-entity">
                            <div className="am-entity-icon">
                              <BookOpen size={17} />
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <div className="am-entity-title">{sName}</div>
                              {sCode && <div className="am-entity-sub">{sCode}</div>}
                            </div>
                          </div>
                        </td>
                        <td>
                          {isMapped ? (
                            <div className="am-entity">
                              <span className={`am-avatar ${!row.teacher ? "unassigned" : ""}`}>
                                {getTeacherInitials(row.teacher)}
                              </span>
                              <span
                                className="am-entity-title"
                                style={{
                                  fontSize: "0.84rem",
                                  color: row.teacher ? "var(--text-primary)" : "var(--amber-solid)",
                                }}
                              >
                                {getTeacherName(row.teacher)}
                              </span>
                            </div>
                          ) : (
                            <span className="am-pill amber">Unassigned</span>
                          )}
                        </td>
                        <td style={{ textAlign: "center" }}>
                          <span className="am-session-badge">
                            {isMapped ? row.sessionsPerWeek : "—"}
                          </span>
                        </td>
                        <td>
                          <span className={`am-pill ${getTypeBadgeClass(sType)}`}>{sType}</span>
                        </td>
                        <td style={{ textAlign: "right", verticalAlign: "middle" }}>
                          <div className="am-actions-row">
                            {isMapped ? (
                              <>
                                <button
                                  type="button"
                                  className="am-btn-icon"
                                  title="Edit Mapping / Change Teacher"
                                  onClick={() => openEditDrawer(row)}
                                >
                                  <Pencil size={15} />
                                </button>
                                <button
                                  type="button"
                                  className="am-btn-icon"
                                  title="More actions"
                                  onClick={(e) => handleOpenRowMenu(e, row)}
                                >
                                  <MoreVertical size={15} />
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="am-btn am-btn-primary am-btn-sm"
                                onClick={() => openAssignDrawer(row.subject?._id)}
                              >
                                <Plus size={13} />
                                Assign
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="am-mobile-cards">
              {filteredRows.map((row) => {
                const sName = row.subject?.name || "Deleted Subject";
                const sCode = row.subject?.code;
                const sType = row.subject?.type || "Theory";
                const isMapped = row.rowType === "mapped";
                return (
                  <div key={row._id} className="am-mobile-card">
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "0.6rem",
                      }}
                    >
                      <div className="am-entity">
                        <div className="am-entity-icon">
                          <BookOpen size={16} />
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div className="am-entity-title">{sName}</div>
                          <div className="am-entity-sub">
                            {sCode ? `${sCode} · ` : ""}
                            {isMapped ? getTeacherName(row.teacher) : "Unassigned"}
                          </div>
                        </div>
                      </div>
                      <span className={`am-pill ${getTypeBadgeClass(sType)}`}>{sType}</span>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "0.5rem",
                      }}
                    >
                      {isMapped ? (
                        <>
                          <span className="am-pill neutral">
                            <Clock size={12} /> {row.sessionsPerWeek} / wk
                          </span>
                          <div style={{ display: "flex", gap: "0.45rem" }}>
                            <button
                              type="button"
                              className="am-btn am-btn-soft am-btn-sm"
                              onClick={() => openEditDrawer(row)}
                            >
                              <Pencil size={13} /> Edit
                            </button>
                            <button
                              type="button"
                              className="am-btn am-btn-danger-soft am-btn-sm"
                              onClick={() => setMappingToDelete(row)}
                            >
                              <Trash2 size={13} /> Remove
                            </button>
                          </div>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="am-btn am-btn-primary am-btn-sm"
                          style={{ width: "100%" }}
                          onClick={() => openAssignDrawer(row.subject?._id)}
                        >
                          <Plus size={14} /> Assign Teacher
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* ── Portal Row Action Menu ── */}
      {openMenu &&
        createPortal(
          <div
            className="am-action-menu"
            style={{
              top: openMenu.flipUp ? undefined : `${openMenu.top}px`,
              bottom: openMenu.flipUp ? `${window.innerHeight - openMenu.top}px` : undefined,
              left: `${openMenu.left}px`,
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="am-action-item"
              onClick={() => openEditDrawer(openMenu.row)}
            >
              <Pencil size={14} />
              Edit Mapping
            </button>
            <button
              type="button"
              className="am-action-item"
              onClick={() => openEditDrawer(openMenu.row)}
            >
              <UserCheck size={14} />
              Change Teacher
            </button>
            <button
              type="button"
              className="am-action-item danger"
              onClick={() => {
                const target = openMenu.row;
                setOpenMenu(null);
                setMappingToDelete(target);
              }}
            >
              <Trash2 size={14} />
              Remove Mapping
            </button>
          </div>,
          document.body
        )}

      {/* ── Assign / Edit Subject Right Drawer ── */}
      {drawerOpen && (
        <div
          className="am-drawer-backdrop"
          onClick={() => !isSubmitting && setDrawerOpen(false)}
        >
          <div className="am-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="am-drawer-head">
              <div>
                <h2 className="am-drawer-title">
                  {editingMapping ? "Edit Subject Mapping" : "Assign Subject"}
                </h2>
                <p className="am-drawer-sub">
                  {selectedClassObj
                    ? `Class: ${selectedClassObj.name}`
                    : "Allocate subject & teacher"}
                </p>
              </div>
              <button
                type="button"
                className="am-btn-icon"
                aria-label="Close drawer"
                onClick={() => !isSubmitting && setDrawerOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <form
              id="am-mapping-form"
              onSubmit={handleSubmit}
              className="am-drawer-body"
            >
              <div className="am-field-group">
                <span className="am-field-label">
                  Subject {!editingMapping ? `(${unmappedSubjects.length} available)` : ""}
                </span>
                <AcademicSelect
                  value={formData.subjectId}
                  onChange={(val) => setFormData((prev) => ({ ...prev, subjectId: val }))}
                  disabled={Boolean(editingMapping)}
                  placeholder="Choose a subject..."
                  searchPlaceholder="Search subject..."
                  options={(editingMapping ? subjects : unmappedSubjects).map((s) => ({
                    value: s._id,
                    label: s.name,
                    meta: s.code || s.type || undefined,
                  }))}
                />
              </div>

              {selectedSubjectInDrawer && (
                <div className="am-context-pills">
                  <span className={`am-pill ${getTypeBadgeClass(selectedSubjectInDrawer.type)}`}>
                    Type: {selectedSubjectInDrawer.type || "Theory"}
                  </span>
                  {selectedSubjectInDrawer.code && (
                    <span className="am-pill neutral">Code: {selectedSubjectInDrawer.code}</span>
                  )}
                </div>
              )}

              <div className="am-field-group">
                <span className="am-field-label">Assigned Teacher</span>
                <AcademicSelect
                  value={formData.teacherId}
                  onChange={(val) => setFormData((prev) => ({ ...prev, teacherId: val }))}
                  placeholder="Choose a faculty member..."
                  searchPlaceholder="Search teacher..."
                  options={teachers.map((t) => {
                    const load = enrichedMappings.filter(
                      (m) => String(m.teacher?._id || "") === String(t._id)
                    ).length;
                    return {
                      value: t._id,
                      label: getTeacherName(t),
                      meta: load > 0 ? `${load} in class` : undefined,
                    };
                  })}
                />
              </div>

              <div className="am-field-group">
                <span className="am-field-label">Sessions Per Week</span>
                <input
                  type="number"
                  min="1"
                  max="20"
                  required
                  className="am-input"
                  value={formData.sessionsPerWeek}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, sessionsPerWeek: e.target.value }))
                  }
                />
              </div>

              {selectedSubjectAlreadyMapped && (
                <div className="am-banner red">
                  <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                  <span>This subject is already mapped to {selectedClassObj?.name}.</span>
                </div>
              )}

              {selectedTeacherExistingCount > 0 && (
                <div className="am-banner amber">
                  <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                  <span>
                    This teacher already teaches {selectedTeacherExistingCount} other{" "}
                    {selectedTeacherExistingCount === 1 ? "subject" : "subjects"} in this class.
                  </span>
                </div>
              )}
            </form>

            <div className="am-drawer-foot">
              <button
                type="button"
                className="am-btn am-btn-soft"
                disabled={isSubmitting}
                onClick={() => setDrawerOpen(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="am-mapping-form"
                className="am-btn am-btn-primary"
                disabled={isSubmitting || !formData.subjectId || !formData.teacherId}
              >
                {isSubmitting ? "Saving..." : editingMapping ? "Update Mapping" : "Save Mapping"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Safe Delete Confirmation Modal ── */}
      <Modal
        isOpen={Boolean(mappingToDelete)}
        onClose={() => !deleting && setMappingToDelete(null)}
        title="Remove Subject Mapping"
      >
        <div className="space-y-5">
          <div className="am-banner red">
            <AlertTriangle size={18} style={{ flexShrink: 0 }} />
            <div>
              Remove <strong>{mappingToDelete?.subject?.name}</strong> from{" "}
              <strong>{selectedClassObj?.name}</strong>?
            </div>
          </div>
          <div className="flex justify-end gap-3">
            <Button
              variant="outline"
              disabled={deleting}
              onClick={() => setMappingToDelete(null)}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={deleting}
              onClick={confirmRemoveMapping}
            >
              Remove Mapping
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default ClassSubjectMapping;
