import React, { useState, useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BookOpen,
  Search,
  Plus,
  Pencil,
  Trash2,
  X,
  AlertTriangle,
} from "lucide-react";
import Modal from "../components/ui/Modal";
import Button from "../components/ui/Button";
import AcademicSelect from "../components/ui/AcademicSelect";
import { useToast } from "../context/ToastContext";
import api from "../services/api";
import { STALE_TIMES, queryKeys } from "../lib/queryKeys";
import { invalidateSubjectQueries } from "../lib/queryClient";
import "./academicManagement.css";

const SUBJECT_TYPES = ["Theoretical", "Practical", "Both"];

const getTypeBadgeClass = (type) => {
  if (type === "Practical") return "green";
  if (type === "Both") return "indigo";
  return "blue";
};

const SubjectMaster = () => {
  const { addToast } = useToast();

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all"); // all | Theoretical | Practical | Both

  // Drawer State
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editingSubject, setEditingSubject] = useState(null);
  const [formData, setFormData] = useState({
    name: "",
    type: "Theoretical",
    description: "",
  });

  // Delete Confirm Modal
  const [subjectToDelete, setSubjectToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const subjectsQuery = useQuery({
    queryKey: queryKeys.subjects.list(),
    staleTime: STALE_TIMES.MASTER,
    queryFn: async ({ signal }) => {
      const res = await api.get("/admin/academic/subjects", { signal });
      if (!res.data.success) {
        throw new Error(res.data?.message || "Failed to fetch subjects");
      }
      return res.data.data || [];
    },
  });

  const subjects = useMemo(() => subjectsQuery.data || [], [subjectsQuery.data]);
  const loading = subjectsQuery.isPending;

  useEffect(() => {
    if (subjectsQuery.isError && !subjectsQuery.data) {
      addToast(
        subjectsQuery.error?.response?.data?.message || "Failed to fetch subjects",
        "error"
      );
    }
  }, [subjectsQuery.isError, subjectsQuery.data, subjectsQuery.error, addToast]);

  const counts = useMemo(() => {
    let Theoretical = 0;
    let Practical = 0;
    let Both = 0;
    subjects.forEach((s) => {
      if (s.type === "Practical") Practical += 1;
      else if (s.type === "Both") Both += 1;
      else Theoretical += 1;
    });
    return { all: subjects.length, Theoretical, Practical, Both };
  }, [subjects]);

  const filteredSubjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return subjects.filter((s) => {
      if (typeFilter !== "all" && s.type !== typeFilter) return false;
      if (!q) return true;
      return (
        String(s.name || "").toLowerCase().includes(q) ||
        String(s.description || "").toLowerCase().includes(q)
      );
    });
  }, [subjects, typeFilter, search]);

  const openDrawer = (subject = null) => {
    if (subject) {
      setEditingSubject(subject);
      setFormData({
        name: subject.name || "",
        type: subject.type || "Theoretical",
        description: subject.description || "",
      });
    } else {
      setEditingSubject(null);
      setFormData({
        name: "",
        type: "Theoretical",
        description: "",
      });
    }
    setDrawerOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmedName = formData.name.trim();
    if (!trimmedName) {
      addToast("Subject name is required.", "error");
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = {
        name: trimmedName,
        type: formData.type,
        description: formData.description.trim(),
      };
      if (editingSubject) {
        await api.put(`/admin/academic/subjects/${editingSubject._id}`, payload);
        addToast("Subject updated successfully!", "success");
      } else {
        await api.post("/admin/academic/subjects", payload);
        addToast("Subject created successfully!", "success");
      }
      setDrawerOpen(false);
      setEditingSubject(null);
      void invalidateSubjectQueries();
    } catch (error) {
      addToast(error.response?.data?.message || "Operation failed", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const confirmDelete = async () => {
    if (!subjectToDelete) return;
    setDeleting(true);
    try {
      await api.delete(`/admin/academic/subjects/${subjectToDelete._id}`);
      addToast("Subject deleted successfully.", "success");
      setSubjectToDelete(null);
      void invalidateSubjectQueries();
    } catch (error) {
      addToast(
        error.response?.data?.message ||
          "Failed to delete subject. It may be assigned to a class.",
        "error"
      );
    } finally {
      setDeleting(false);
    }
  };

  const hasFilters = Boolean(search.trim()) || typeFilter !== "all";

  return (
    <div className="am-page">
      {/* ── Single Clean Toolbar (Zero duplicate heading, zero bulky KPIs) ── */}
      <div className="am-toolbar">
        <div className="am-csm-bar">
          <div className="am-csm-left">
            <div className="am-search-wrap">
              <Search size={15} className="am-search-icon" />
              <input
                type="text"
                className="am-search-input"
                placeholder="Search subjects..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="am-segmented" role="tablist" aria-label="Filter subjects by type">
              {[
                { key: "all", label: `All (${counts.all})`, short: `All (${counts.all})` },
                { key: "Theoretical", label: `Theory (${counts.Theoretical})`, short: "Theory" },
                { key: "Practical", label: `Practical (${counts.Practical})`, short: "Lab" },
                { key: "Both", label: `Both (${counts.Both})`, short: "Both" },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={typeFilter === tab.key}
                  className={`am-seg-btn ${typeFilter === tab.key ? "active" : ""}`}
                  onClick={() => setTypeFilter(tab.key)}
                >
                  <span className="am-label-desktop">{tab.label}</span>
                  <span className="am-label-mobile">{tab.short}</span>
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            className="am-btn am-btn-hero"
            onClick={() => openDrawer()}
          >
            <Plus size={15} />
            Add Subject
          </button>
        </div>
      </div>

      {/* ── Subject Directory ── */}
      <div className="am-card">
        {loading ? (
          <div style={{ padding: "1.25rem", display: "flex", flexDirection: "column", gap: "0.65rem" }}>
            {[1, 2, 3, 4].map((n) => (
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
        ) : filteredSubjects.length === 0 ? (
          <div className="am-empty">
            <div className="am-empty-icon">
              <BookOpen size={28} />
            </div>
            <h3 className="am-empty-title">
              {hasFilters ? "No matching subjects found" : "No subjects added yet"}
            </h3>
            <p className="am-empty-desc">
              {hasFilters
                ? "Try clearing your search or switching the type filter."
                : "Create your first academic subject to start mapping classes and timetables."}
            </p>
            {hasFilters ? (
              <button
                type="button"
                className="am-btn am-btn-soft"
                onClick={() => {
                  setSearch("");
                  setTypeFilter("all");
                }}
              >
                Clear Filters
              </button>
            ) : (
              <button
                type="button"
                className="am-btn am-btn-primary"
                onClick={() => openDrawer()}
              >
                <Plus size={15} />
                Add First Subject
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="am-table-wrap desktop-only">
              <table className="am-table">
                <thead>
                  <tr>
                    <th>Subject</th>
                    <th>Type</th>
                    <th>Status</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSubjects.map((subject) => {
                    const isActive = subject.isActive !== false;
                    return (
                      <tr key={subject._id}>
                        <td>
                          <div className="am-entity">
                            <div className="am-entity-icon">
                              <BookOpen size={17} />
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <div className="am-entity-title">{subject.name}</div>
                              {subject.description && (
                                <div
                                  className="am-entity-sub"
                                  style={{
                                    maxWidth: 420,
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {subject.description}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className={`am-pill ${getTypeBadgeClass(subject.type)}`}>
                            {subject.type || "Theoretical"}
                          </span>
                        </td>
                        <td>
                          <span className={`am-pill ${isActive ? "green" : "neutral"}`}>
                            {isActive ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td style={{ textAlign: "right", verticalAlign: "middle" }}>
                          <div className="am-actions-row">
                            <button
                              type="button"
                              className="am-btn-icon"
                              title="Edit Subject"
                              onClick={() => openDrawer(subject)}
                            >
                              <Pencil size={15} />
                            </button>
                            <button
                              type="button"
                              className="am-btn-icon danger"
                              title="Delete Subject"
                              onClick={() => setSubjectToDelete(subject)}
                            >
                              <Trash2 size={15} />
                            </button>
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
              {filteredSubjects.map((subject) => {
                const isActive = subject.isActive !== false;
                return (
                  <div key={subject._id} className="am-mobile-card">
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
                          <div className="am-entity-title">{subject.name}</div>
                          {subject.description && (
                            <div className="am-entity-sub">{subject.description}</div>
                          )}
                        </div>
                      </div>
                      <span className={`am-pill ${getTypeBadgeClass(subject.type)}`}>
                        {subject.type || "Theoretical"}
                      </span>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "0.5rem",
                      }}
                    >
                      <span className={`am-pill ${isActive ? "green" : "neutral"}`}>
                        {isActive ? "Active" : "Inactive"}
                      </span>
                      <div style={{ display: "flex", gap: "0.45rem" }}>
                        <button
                          type="button"
                          className="am-btn am-btn-soft am-btn-sm"
                          onClick={() => openDrawer(subject)}
                        >
                          <Pencil size={13} /> Edit
                        </button>
                        <button
                          type="button"
                          className="am-btn am-btn-danger-soft am-btn-sm"
                          onClick={() => setSubjectToDelete(subject)}
                        >
                          <Trash2 size={13} /> Delete
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* ── Add / Edit Subject Right Drawer ── */}
      {drawerOpen && (
        <div
          className="am-drawer-backdrop"
          onClick={() => !isSubmitting && setDrawerOpen(false)}
        >
          <div className="am-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="am-drawer-head">
              <div>
                <h2 className="am-drawer-title">
                  {editingSubject ? "Edit Subject" : "Add Subject"}
                </h2>
                <p className="am-drawer-sub">
                  {editingSubject
                    ? `Update details for ${editingSubject.name}`
                    : "Create a new academic subject in the master list"}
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

            <form id="am-subject-form" onSubmit={handleSubmit} className="am-drawer-body">
              <div className="am-field-group">
                <span className="am-field-label">Subject Name</span>
                <input
                  type="text"
                  required
                  className="am-input"
                  placeholder="e.g. Mathematics"
                  value={formData.name}
                  onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
                />
              </div>

              <div className="am-field-group">
                <span className="am-field-label">Subject Type</span>
                <AcademicSelect
                  value={formData.type}
                  onChange={(val) => setFormData((prev) => ({ ...prev, type: val }))}
                  searchable={false}
                  options={SUBJECT_TYPES.map((t) => ({ value: t, label: t }))}
                />
              </div>

              <div className="am-field-group">
                <span className="am-field-label">Description (Optional)</span>
                <textarea
                  className="am-textarea"
                  placeholder="Brief note about the subject..."
                  value={formData.description}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, description: e.target.value }))
                  }
                />
              </div>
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
                form="am-subject-form"
                className="am-btn am-btn-primary"
                disabled={isSubmitting || !formData.name.trim()}
              >
                {isSubmitting
                  ? "Saving..."
                  : editingSubject
                  ? "Save Changes"
                  : "Create Subject"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Safe Delete Confirmation Modal ── */}
      <Modal
        isOpen={Boolean(subjectToDelete)}
        onClose={() => !deleting && setSubjectToDelete(null)}
        title="Delete Subject"
      >
        <div className="space-y-5">
          <div className="am-banner red">
            <AlertTriangle size={18} style={{ flexShrink: 0 }} />
            <div>
              Delete <strong>{subjectToDelete?.name}</strong>? Subjects currently mapped to a
              class cannot be deleted.
            </div>
          </div>
          <div className="flex justify-end gap-3">
            <Button
              variant="outline"
              disabled={deleting}
              onClick={() => setSubjectToDelete(null)}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={deleting}
              onClick={confirmDelete}
            >
              Delete Subject
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default SubjectMaster;
