import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useUrlTab } from "../../hooks/useUrlState";
import {
  ArrowRight,
  BookMarked,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileClock,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
import api from "../../services/api";
import { useToast } from "../../context/ToastContext";
import NotePreviewModal from "../../components/notes/NotePreviewModal";
import NotePdfExportModal from "../../components/notes/NotePdfExportModal";
import NoteConfirmModal from "../../components/notes/NoteConfirmModal";
import DeepPillSelect from "../../components/ui/DeepPillSelect";
import {
  BLOCK_TYPE_MAP,
  formatNoteDate,
  getChapterStatusMeta,
} from "../../components/notes/noteConstants";
import "../../components/notes/notes.css";
import "../../components/ui/deepPillControls.css";

const resolveAvatar = (photo) => {
  if (!photo) return "";
  if (photo.startsWith("http://") || photo.startsWith("https://") || photo.startsWith("data:")) {
    return photo;
  }
  const apiBase = String(import.meta.env.VITE_API_URL || "/api").replace(/\/api\/?$/, "");
  return `${apiBase}${photo.startsWith("/") ? "" : "/"}${photo}`;
};

const initialsOf = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("") || "T";

export default function AdminNotes() {
  const { addToast } = useToast();
  const notify = useCallback(
    (msg, type = "info") => addToast?.(msg, type),
    [addToast]
  );

  // View tab: "notes" (kiska kaisa notes) | "teachers" (kisne kitne notes banaya)
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useUrlTab("tab", "teachers", ["teachers", "notes"]);
  const teacherFilter = searchParams.get("teacher") || "all";
  const setTeacherFilter = useCallback(
    (nextTeacher) => {
      const next = new URLSearchParams(searchParams);
      if (!nextTeacher || nextTeacher === "all") next.delete("teacher");
      else next.set("teacher", nextTeacher);
      setSearchParams(next, { replace: false });
    },
    [searchParams, setSearchParams]
  );
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState({
    session: "all",
    currentSession: "",
    sessions: [],
    school: null,
    kpis: {
      totalChapters: 0,
      totalBlocks: 0,
      publishedCount: 0,
      draftCount: 0,
      updatedCount: 0,
      activeTeachersCount: 0,
      totalTeachersCount: 0,
    },
    teacherStats: [],
    filters: { teachers: [], classes: [], subjects: [] },
    chapters: [],
  });

  // Filters (All Notes)
  const [sessionFilter, setSessionFilter] = useState("all");
  const [classFilter, setClassFilter] = useState("all");
  const [subjectFilter, setSubjectFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Filters (Teacher Summary)
  const [teacherSearch, setTeacherSearch] = useState("");
  const [teacherSort, setTeacherSort] = useState("most_notes");

  // Modals
  const [previewChapter, setPreviewChapter] = useState(null);
  const [pdfChapter, setPdfChapter] = useState(null);
  const [confirmDialog, setConfirmDialog] = useState({ open: false });

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (sessionFilter !== "all") params.session = sessionFilter;
      if (teacherFilter !== "all") params.teacherId = teacherFilter;
      if (classFilter !== "all") params.classId = classFilter;
      if (subjectFilter !== "all") params.subjectId = subjectFilter;
      if (statusFilter !== "all") params.status = statusFilter;
      if (searchQuery.trim()) params.search = searchQuery.trim();

      const res = await api.get("/notes/admin/overview", { params });
      if (res.data?.success) {
        setData(res.data.data);
      }
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to load notes overview.", "error");
    } finally {
      setLoading(false);
    }
  }, [sessionFilter, teacherFilter, classFilter, subjectFilter, statusFilter, searchQuery, notify]);

  useEffect(() => {
    const t = window.setTimeout(fetchOverview, 150);
    return () => window.clearTimeout(t);
  }, [fetchOverview]);

  const filteredTeachers = useMemo(() => {
    let list = [...(data.teacherStats || [])];
    if (teacherSearch.trim()) {
      const q = teacherSearch.trim().toLowerCase();
      list = list.filter(
        (t) =>
          String(t.name || "").toLowerCase().includes(q) ||
          String(t.subject || "").toLowerCase().includes(q) ||
          String(t.employeeId || "").toLowerCase().includes(q)
      );
    }
    if (teacherSort === "most_published") {
      list.sort((a, b) => b.publishedCount - a.publishedCount || b.totalChapters - a.totalChapters);
    } else if (teacherSort === "recent") {
      list.sort((a, b) => new Date(b.lastUpdated || 0) - new Date(a.lastUpdated || 0));
    } else if (teacherSort === "name") {
      list.sort((a, b) => a.name.localeCompare(b.name));
    } else {
      list.sort((a, b) => b.totalChapters - a.totalChapters || a.name.localeCompare(b.name));
    }
    return list;
  }, [data.teacherStats, teacherSearch, teacherSort]);

  const handleViewTeacherNotes = (teacherId) => {
    setClassFilter("all");
    setSubjectFilter("all");
    setStatusFilter("all");
    setSearchQuery("");
    const next = new URLSearchParams(searchParams);
    next.set("tab", "notes");
    if (teacherId && teacherId !== "all") next.set("teacher", teacherId);
    else next.delete("teacher");
    setSearchParams(next, { replace: false });
  };

  const resetAllFilters = () => {
    setTeacherFilter("all");
    setClassFilter("all");
    setSubjectFilter("all");
    setStatusFilter("all");
    setSearchQuery("");
  };

  const handleUnpublish = (ch) => {
    setConfirmDialog({
      open: true,
      title: "Unpublish Notes?",
      message: `Move "${ch.chapterNumber ? `Ch. ${ch.chapterNumber} — ` : ""}${ch.title}" by ${ch.teacherName} back to Draft? Students will no longer see it until republished.`,
      confirmLabel: "Unpublish",
      danger: false,
      onConfirm: async () => {
        setConfirmDialog((p) => ({ ...p, loading: true }));
        try {
          await api.post(`/notes/chapters/${ch._id}/unpublish`);
          notify("Chapter moved back to drafts.", "warning");
          setConfirmDialog({ open: false });
          fetchOverview();
        } catch (err) {
          notify(err?.response?.data?.message || "Failed to unpublish chapter.", "error");
          setConfirmDialog((p) => ({ ...p, loading: false }));
        }
      },
    });
  };

  const handleDelete = (ch) => {
    setConfirmDialog({
      open: true,
      title: "Delete Chapter?",
      message: `Permanently delete "${ch.chapterNumber ? `Ch. ${ch.chapterNumber} — ` : ""}${ch.title}" created by ${ch.teacherName}? This cannot be undone.`,
      confirmLabel: "Delete",
      danger: true,
      onConfirm: async () => {
        setConfirmDialog((p) => ({ ...p, loading: true }));
        try {
          await api.delete(`/notes/chapters/${ch._id}`);
          notify("Chapter deleted successfully.", "success");
          setConfirmDialog({ open: false });
          fetchOverview();
        } catch (err) {
          notify(err?.response?.data?.message || "Failed to delete chapter.", "error");
          setConfirmDialog((p) => ({ ...p, loading: false }));
        }
      },
    });
  };

  const kpis = data.kpis || {};
  const draftTotal = (kpis.draftCount || 0) + (kpis.updatedCount || 0);

  return (
    <div className="lfes-nt-page lfes-nt-page--admin">
      {/* Header */}
      <div className="lfes-nt-header">
        <div>
          <h1 className="lfes-nt-title">Notes Management Center</h1>
          <p className="lfes-nt-subtitle">
            Monitor teacher-wise note counts and inspect chapter study materials across all classes.
          </p>
        </div>
        <div className="lfes-nt-header-actions lfes-nt-admin-header-actions">
          <DeepPillSelect
            ariaLabel="Academic Session"
            value={sessionFilter}
            onChange={(val) => setSessionFilter(val)}
            isFiltered={sessionFilter !== "all"}
            align="right"
            className="lfes-nt-admin-session-dd"
            options={[
              { value: "all", label: "All Sessions" },
              ...(data.sessions || []).map((s) => ({
                value: s,
                label: `Session ${s}`,
              })),
            ]}
          />
          <button
            type="button"
            className="lfes-nt-btn lfes-nt-btn--sm"
            disabled={loading}
            onClick={fetchOverview}
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      {/* 4 Summary KPI Cards */}
      <div className="lfes-nt-kpi-grid">
        <div className="lfes-nt-card lfes-nt-kpi-card">
          <div className="lfes-nt-kpi-icon">
            <BookMarked size={20} />
          </div>
          <div className="lfes-nt-kpi-meta">
            <div className="lfes-nt-kpi-label">Total Chapters</div>
            <div className="lfes-nt-kpi-value">{kpis.totalChapters || 0}</div>
          </div>
        </div>
        <div className="lfes-nt-card lfes-nt-kpi-card">
          <div className="lfes-nt-kpi-icon lfes-nt-kpi-icon--blue">
            <Users size={20} />
          </div>
          <div className="lfes-nt-kpi-meta">
            <div className="lfes-nt-kpi-label">Teachers Active</div>
            <div className="lfes-nt-kpi-value">
              {kpis.activeTeachersCount || 0}
              <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text-muted)", marginLeft: 4 }}>
                / {kpis.totalTeachersCount || 0}
              </span>
            </div>
          </div>
        </div>
        <div className="lfes-nt-card lfes-nt-kpi-card">
          <div className="lfes-nt-kpi-icon lfes-nt-kpi-icon--green">
            <CheckCircle2 size={20} />
          </div>
          <div className="lfes-nt-kpi-meta">
            <div className="lfes-nt-kpi-label">Published Notes</div>
            <div className="lfes-nt-kpi-value">{kpis.publishedCount || 0}</div>
          </div>
        </div>
        <div className="lfes-nt-card lfes-nt-kpi-card">
          <div className="lfes-nt-kpi-icon lfes-nt-kpi-icon--amber">
            <FileClock size={20} />
          </div>
          <div className="lfes-nt-kpi-meta">
            <div className="lfes-nt-kpi-label">Draft / Pending</div>
            <div className="lfes-nt-kpi-value">{draftTotal}</div>
          </div>
        </div>
      </div>

      {/* View Switcher Tabs */}
      <div className="lfes-nt-tabs-row">
        <div className="lfes-nt-seg-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "teachers"}
            className={`lfes-nt-seg-tab ${activeTab === "teachers" ? "is-active" : ""}`}
            onClick={() => setActiveTab("teachers")}
          >
            <span>Teacher Summary</span>
            <span className="lfes-nt-seg-count">{(data.teacherStats || []).length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "notes"}
            className={`lfes-nt-seg-tab ${activeTab === "notes" ? "is-active" : ""}`}
            onClick={() => setActiveTab("notes")}
          >
            <span>All Notes</span>
            <span className="lfes-nt-seg-count">{(data.chapters || []).length}</span>
          </button>
        </div>
      </div>

      {activeTab === "teachers" ? (
        /* ════════════════════════════════════════════
           TAB 1: TEACHER-WISE SUMMARY (kisne kitne notes banaya)
        ════════════════════════════════════════════ */
        <div className="lfes-nt-card lfes-nt-filter-panel">
          <div className="lfes-nt-teacher-toolbar">
            <div className="lfes-dp-search lfes-nt-teacher-search">
              <Search size={15} className="lfes-dp-search-ico" />
              <input
                type="text"
                className="lfes-dp-search-input"
                placeholder="Search teacher name, subject or ID..."
                value={teacherSearch}
                onChange={(e) => setTeacherSearch(e.target.value)}
              />
              {teacherSearch && (
                <button
                  type="button"
                  className="lfes-dp-search-clear"
                  aria-label="Clear search"
                  onClick={() => setTeacherSearch("")}
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <DeepPillSelect
              prefix="Sort"
              ariaLabel="Sort teachers"
              value={teacherSort}
              onChange={(val) => setTeacherSort(val)}
              align="right"
              className="lfes-nt-teacher-sort"
              options={[
                { value: "most_notes", label: "Most Chapters" },
                { value: "most_published", label: "Most Published" },
                { value: "recent", label: "Recently Updated" },
                { value: "name", label: "Name (A–Z)" },
              ]}
            />
          </div>

          {/* Desktop Table */}
          <div className="lfes-nt-table-wrap lfes-nt-table-desktop">
            <table className="lfes-nt-table">
              <thead>
                <tr>
                  <th>Teacher</th>
                  <th>Subject</th>
                  <th>Total Chapters</th>
                  <th>Published</th>
                  <th>Drafts</th>
                  <th>Blocks</th>
                  <th>Last Updated</th>
                  <th style={{ textAlign: "right" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: "center", padding: 28, color: "var(--text-muted)" }}>
                      Loading teacher statistics...
                    </td>
                  </tr>
                ) : filteredTeachers.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: "center", padding: 28, color: "var(--text-muted)" }}>
                      No teachers match your search.
                    </td>
                  </tr>
                ) : (
                  filteredTeachers.map((t) => (
                    <tr key={t.teacherId}>
                      <td>
                        <div className="lfes-nt-teacher-cell">
                          <span className="lfes-nt-avatar">
                            {t.photo ? (
                              <img src={resolveAvatar(t.photo)} alt={t.name} />
                            ) : (
                              initialsOf(t.name)
                            )}
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 700 }}>{t.name}</div>
                            <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                              {t.employeeId || t.email || "—"}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="lfes-nt-chip">
                          {t.subjectsUsed?.length > 0 ? t.subjectsUsed.join(", ") : t.subject || "—"}
                        </span>
                      </td>
                      <td style={{ fontWeight: 800, fontSize: 14 }}>{t.totalChapters}</td>
                      <td>
                        <span className="lfes-nt-status-badge is-published">
                          {t.publishedCount}
                        </span>
                      </td>
                      <td>
                        <span className="lfes-nt-status-badge is-draft">
                          {t.draftCount}
                          {t.updatedCount > 0 ? ` (+${t.updatedCount})` : ""}
                        </span>
                      </td>
                      <td>{t.totalBlocks}</td>
                      <td style={{ fontSize: 12, color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                        {t.lastUpdated ? formatNoteDate(t.lastUpdated) : "No notes yet"}
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <button
                          type="button"
                          className="lfes-nt-btn lfes-nt-btn--sm lfes-nt-btn--primary"
                          onClick={() => handleViewTeacherNotes(t.teacherId)}
                        >
                          View Notes <ArrowRight size={13} />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Compact Cards */}
          <div className="lfes-nt-teacher-cards-mobile">
            {filteredTeachers.map((t) => (
              <div
                key={t.teacherId}
                className="lfes-nt-item-box"
                style={{ gap: 10 }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                  <div className="lfes-nt-teacher-cell" style={{ minWidth: 0 }}>
                    <span className="lfes-nt-avatar">
                      {t.photo ? (
                        <img src={resolveAvatar(t.photo)} alt={t.name} />
                      ) : (
                        initialsOf(t.name)
                      )}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 13.5 }}>{t.name}</div>
                      <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                        {t.subject || "—"} {t.employeeId ? `• ${t.employeeId}` : ""}
                      </div>
                    </div>
                  </div>
                  <span style={{ fontSize: 16, fontWeight: 800, color: "var(--accent-indigo)" }}>
                    {t.totalChapters}
                  </span>
                </div>

                <div className="lfes-nt-chip-list">
                  <span className="lfes-nt-status-badge is-published">Published: {t.publishedCount}</span>
                  <span className="lfes-nt-status-badge is-draft">Draft: {t.draftCount}</span>
                  <span className="lfes-nt-chip">{t.totalBlocks} blocks</span>
                </div>

                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                    {t.lastUpdated ? `Updated ${formatNoteDate(t.lastUpdated)}` : "No notes yet"}
                  </span>
                  <button
                    type="button"
                    className="lfes-nt-btn lfes-nt-btn--sm lfes-nt-btn--primary"
                    onClick={() => handleViewTeacherNotes(t.teacherId)}
                  >
                    View Notes <ArrowRight size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* ════════════════════════════════════════════
           TAB 2: ALL NOTES REGISTRY (kiska kaisa notes)
        ════════════════════════════════════════════ */
        <>
          <div className="lfes-nt-card lfes-nt-filter-panel">
            <div className="lfes-nt-filter-top">
              <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-secondary)" }}>
                Showing {(data.chapters || []).length} chapter{(data.chapters || []).length === 1 ? "" : "s"}
              </span>
              <button
                type="button"
                className="lfes-nt-btn lfes-nt-btn--sm"
                onClick={resetAllFilters}
              >
                <RotateCcw size={13} /> Reset Filters
              </button>
            </div>

            <div className="lfes-nt-filter-grid lfes-nt-filter-grid--admin">
              <div className="lfes-nt-field">
                <label className="lfes-nt-label">Search</label>
                <div className="lfes-dp-search">
                  <Search size={15} className="lfes-dp-search-ico" />
                  <input
                    type="text"
                    className="lfes-dp-search-input"
                    placeholder="Chapter, teacher or subject..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      className="lfes-dp-search-clear"
                      aria-label="Clear search"
                      onClick={() => setSearchQuery("")}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              </div>

              <div className="lfes-nt-field">
                <label className="lfes-nt-label">Teacher</label>
                <DeepPillSelect
                  ariaLabel="Filter by teacher"
                  value={teacherFilter}
                  onChange={(val) => setTeacherFilter(val)}
                  isFiltered={teacherFilter !== "all"}
                  searchable
                  searchPlaceholder="Search teacher..."
                  className="w-full"
                  options={[
                    { value: "all", label: "All Teachers" },
                    ...(data.filters?.teachers || []).map((t) => ({
                      value: t._id,
                      label: t.name,
                      badge: String(t.count),
                    })),
                  ]}
                />
              </div>

              <div className="lfes-nt-field">
                <label className="lfes-nt-label">Class</label>
                <DeepPillSelect
                  ariaLabel="Filter by class"
                  value={classFilter}
                  onChange={(val) => setClassFilter(val)}
                  isFiltered={classFilter !== "all"}
                  className="w-full"
                  options={[
                    { value: "all", label: "All Classes" },
                    ...(data.filters?.classes || []).map((c) => ({
                      value: c._id,
                      label: c.label,
                    })),
                  ]}
                />
              </div>

              <div className="lfes-nt-field">
                <label className="lfes-nt-label">Subject</label>
                <DeepPillSelect
                  ariaLabel="Filter by subject"
                  value={subjectFilter}
                  onChange={(val) => setSubjectFilter(val)}
                  isFiltered={subjectFilter !== "all"}
                  className="w-full"
                  options={[
                    { value: "all", label: "All Subjects" },
                    ...(data.filters?.subjects || []).map((s) => ({
                      value: s._id,
                      label: s.name,
                    })),
                  ]}
                />
              </div>

              <div className="lfes-nt-field">
                <label className="lfes-nt-label">Status</label>
                <DeepPillSelect
                  ariaLabel="Filter by status"
                  value={statusFilter}
                  onChange={(val) => setStatusFilter(val)}
                  isFiltered={statusFilter !== "all"}
                  align="right"
                  className="w-full"
                  options={[
                    { value: "all", label: "All Status" },
                    { value: "published", label: "Published" },
                    { value: "draft", label: "Draft" },
                    { value: "updated", label: "Unpublished Changes" },
                  ]}
                />
              </div>
            </div>
          </div>

          <div className="lfes-nt-chapters-grid">
            {loading ? (
              <div className="lfes-nt-card lfes-nt-empty">
                <p>Loading notes...</p>
              </div>
            ) : (data.chapters || []).length === 0 ? (
              <div className="lfes-nt-card lfes-nt-empty">
                <div className="lfes-nt-empty-ico">
                  <BookMarked size={26} />
                </div>
                <h3>No Notes Found</h3>
                <p>No teacher chapters match your current filters.</p>
              </div>
            ) : (
              data.chapters.map((ch) => {
                const st = getChapterStatusMeta(ch);
                const blockCounts = {};
                (ch.blocks || []).forEach((b) => {
                  blockCounts[b.type] = (blockCounts[b.type] || 0) + 1;
                });
                return (
                  <article key={ch._id} className="lfes-nt-card lfes-nt-chapter-card">
                    <div className="lfes-nt-chapter-top">
                      <div className="lfes-nt-chapter-head-left">
                        <span className="lfes-nt-num-badge">
                          {ch.chapterNumber || "CH"}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <h3 className="lfes-nt-chapter-title">{ch.title}</h3>
                          <div className="lfes-nt-chapter-meta">
                            <span>{ch.classLabel || ch.className}</span>
                            <span>•</span>
                            <span>{ch.subjectName}</span>
                            <span>•</span>
                            <span>{ch.session}</span>
                          </div>
                        </div>
                      </div>
                      <span className={`lfes-nt-status-badge ${st.badgeClass}`}>
                        {st.label}
                      </span>
                    </div>

                    <div className="lfes-nt-chip-list">
                      <span className="lfes-nt-chip lfes-nt-chip--teacher">
                        By: {ch.teacherName}
                      </span>
                      {Object.entries(blockCounts).map(([type, count]) => (
                        <span key={type} className="lfes-nt-chip">
                          {BLOCK_TYPE_MAP[type]?.shortLabel || type} × {count}
                        </span>
                      ))}
                    </div>

                    {ch.description && (
                      <p className="lfes-nt-chapter-desc">{ch.description}</p>
                    )}

                    <div className="lfes-nt-card-footer">
                      <div className="lfes-nt-footer-meta">
                        <span>
                          Updated {formatNoteDate(ch.updatedAt)} • {(ch.blocks || []).length} blocks
                        </span>
                        <div className="lfes-nt-footer-icons">
                          {ch.status === "published" && (
                            <button
                              type="button"
                              className="lfes-nt-btn-icon"
                              title="Unpublish"
                              onClick={() => handleUnpublish(ch)}
                            >
                              <EyeOff size={14} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="lfes-nt-btn-icon lfes-nt-btn-icon--danger"
                            title="Delete Chapter"
                            onClick={() => handleDelete(ch)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>

                      <div className="lfes-nt-card-actions">
                        <button
                          type="button"
                          className="lfes-nt-btn lfes-nt-btn--sm"
                          onClick={() => setPdfChapter(ch)}
                        >
                          <Download size={13} /> PDF
                        </button>
                        <button
                          type="button"
                          className="lfes-nt-btn lfes-nt-btn--sm lfes-nt-btn--primary"
                          onClick={() => setPreviewChapter(ch)}
                        >
                          <Eye size={13} /> Preview Notes
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </>
      )}

      {previewChapter && (
        <NotePreviewModal
          chapter={previewChapter}
          readOnly
          onClose={() => setPreviewChapter(null)}
          onOpenPdf={() => {
            const target = previewChapter;
            setPreviewChapter(null);
            setPdfChapter(target);
          }}
        />
      )}

      {pdfChapter && (
        <NotePdfExportModal
          chapter={pdfChapter}
          school={data.school}
          onClose={() => setPdfChapter(null)}
        />
      )}

      <NoteConfirmModal
        open={confirmDialog.open}
        title={confirmDialog.title}
        message={confirmDialog.message}
        confirmLabel={confirmDialog.confirmLabel}
        danger={confirmDialog.danger}
        loading={confirmDialog.loading}
        onConfirm={confirmDialog.onConfirm}
        onCancel={() => setConfirmDialog({ open: false })}
      />
    </div>
  );
}
