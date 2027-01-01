import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  BookMarked,
  BookOpen,
  CheckCircle2,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileClock,
  Info,
  Layers,
  Link2,
  Lock,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import api from "../../services/api";
import { useToast } from "../../context/ToastContext";
import TeacherShell from "../../components/teacher-portal/TeacherShell";
import NoteBlockEditor from "../../components/notes/NoteBlockEditor";
import NotePreviewModal from "../../components/notes/NotePreviewModal";
import NotePdfExportModal from "../../components/notes/NotePdfExportModal";
import NoteConfirmModal from "../../components/notes/NoteConfirmModal";
import {
  BLOCK_TYPES,
  BLOCK_TYPE_MAP,
  createBlock,
  formatNoteDate,
  getChapterStatusMeta,
} from "../../components/notes/noteConstants";
import "../../components/notes/notes.css";

export default function TeacherNotes() {
  const { addToast } = useToast();
  const notify = useCallback(
    (msg, type = "info") => addToast?.(msg, type),
    [addToast]
  );

  // Views: "dashboard" | "wizard" | "editor"
  const [view, setView] = useState("dashboard");

  // Context (strictly derived from backend DB)
  const [loadingContext, setLoadingContext] = useState(true);
  const [context, setContext] = useState(null);
  const [contextError, setContextError] = useState("");

  // Dashboard filters & data
  const [selectedClassId, setSelectedClassId] = useState("");
  const [selectedSubjectId, setSelectedSubjectId] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterChapterId, setFilterChapterId] = useState("all");
  const [statusTab, setStatusTab] = useState("all"); // all | published | draft
  const [chaptersData, setChaptersData] = useState({
    kpis: { totalChapters: 0, totalBlocks: 0, publishedCount: 0, draftCount: 0, updatedCount: 0 },
    chapterOptions: [],
    chapters: [],
  });
  const [loadingChapters, setLoadingChapters] = useState(false);

  // Wizard state
  const [wizClassId, setWizClassId] = useState("");
  const [wizSubjectId, setWizSubjectId] = useState("");
  const [wizNumber, setWizNumber] = useState("");
  const [wizTitle, setWizTitle] = useState("");
  const [wizDesc, setWizDesc] = useState("");
  const [wizError, setWizError] = useState("");
  const [wizSaving, setWizSaving] = useState(false);
  const [wizExisting, setWizExisting] = useState([]);

  // Editor state
  const [activeChapter, setActiveChapter] = useState(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const [saveState, setSaveState] = useState("All changes saved");
  const [savingDraft, setSavingDraft] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [noteLinkLabel, setNoteLinkLabel] = useState("");
  const [noteLinkUrl, setNoteLinkUrl] = useState("");
  const [uploadingImageBlockId, setUploadingImageBlockId] = useState("");

  // Modals
  const [showAddBlockModal, setShowAddBlockModal] = useState(false);
  const [showChapterInfoModal, setShowChapterInfoModal] = useState(false);
  const [infoForm, setInfoForm] = useState({ chapterNumber: "", title: "", description: "" });
  const [infoSaving, setInfoSaving] = useState(false);
  const [previewChapter, setPreviewChapter] = useState(null);
  const [pdfChapter, setPdfChapter] = useState(null);
  const [confirmDialog, setConfirmDialog] = useState({ open: false });

  // Load Teacher Notes context on mount
  useEffect(() => {
    let active = true;
    setLoadingContext(true);
    setContextError("");
    api
      .get("/notes/context")
      .then((res) => {
        if (!active) return;
        const data = res.data?.data;
        setContext(data);
        const firstClass = data?.assignments?.[0];
        if (firstClass) {
          setSelectedClassId(firstClass._id);
          setWizClassId(firstClass._id);
          if (firstClass.subjects?.length === 1) {
            setSelectedSubjectId(firstClass.subjects[0]._id);
            setWizSubjectId(firstClass.subjects[0]._id);
          }
        }
      })
      .catch((err) => {
        if (!active) return;
        setContextError(
          err?.response?.data?.message || "Unable to load your assigned classes & subject."
        );
      })
      .finally(() => {
        if (active) setLoadingContext(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const assignments = useMemo(() => context?.assignments || [], [context]);
  const selectedClassObj = useMemo(
    () => assignments.find((c) => c._id === selectedClassId) || null,
    [assignments, selectedClassId]
  );
  const wizClassObj = useMemo(
    () => assignments.find((c) => c._id === wizClassId) || null,
    [assignments, wizClassId]
  );

  // Determine effective status filter combining dropdown & segmented tab
  const effectiveStatus = useMemo(() => {
    if (filterStatus !== "all") return filterStatus;
    if (statusTab === "draft") return "draft_or_updated";
    if (statusTab === "published") return "published";
    return "all";
  }, [filterStatus, statusTab]);

  // Fetch class-scoped chapters
  const fetchChapters = useCallback(async () => {
    if (!selectedClassId || !context?.session) return;
    setLoadingChapters(true);
    try {
      const params = {
        session: context.session,
        classId: selectedClassId,
      };
      if (selectedSubjectId && selectedSubjectId !== "all") {
        params.subjectId = selectedSubjectId;
      }
      if (effectiveStatus !== "all") params.status = effectiveStatus;
      if (filterChapterId !== "all") params.chapterId = filterChapterId;

      const res = await api.get("/notes/teacher/chapters", { params });
      if (res.data?.success) {
        setChaptersData(res.data.data);
      }
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to load chapters.", "error");
    } finally {
      setLoadingChapters(false);
    }
  }, [selectedClassId, selectedSubjectId, effectiveStatus, filterChapterId, context?.session, notify]);

  useEffect(() => {
    if (view === "dashboard" && selectedClassId) {
      fetchChapters();
    }
  }, [view, selectedClassId, fetchChapters]);

  // Load existing chapters for wizard's selected class
  useEffect(() => {
    if (view !== "wizard" || !wizClassId || !context?.session) return;
    let active = true;
    api
      .get("/notes/teacher/chapters", {
        params: { session: context.session, classId: wizClassId },
      })
      .then((res) => {
        if (active && res.data?.success) {
          setWizExisting(res.data.data.chapters || []);
        }
      })
      .catch(() => {
        if (active) setWizExisting([]);
      });
    return () => {
      active = false;
    };
  }, [view, wizClassId, context?.session]);

  const handleOpenCreate = () => {
    const clsId = selectedClassId || assignments[0]?._id || "";
    const clsObj = assignments.find((c) => c._id === clsId);
    setWizClassId(clsId);
    setWizSubjectId(
      clsObj?.subjects?.length === 1
        ? clsObj.subjects[0]._id
        : context?.autoAssignedSubject?._id || ""
    );
    setWizNumber("");
    setWizTitle("");
    setWizDesc("");
    setWizError("");
    setView("wizard");
  };

  const handleCreateChapter = async (e) => {
    e.preventDefault();
    setWizError("");
    if (!wizClassId) {
      setWizError("Please select an assigned class.");
      return;
    }
    if (!wizTitle.trim()) {
      setWizError("Chapter name is required.");
      return;
    }

    setWizSaving(true);
    try {
      const res = await api.post("/notes/chapters", {
        session: context?.session,
        classId: wizClassId,
        subjectId: wizSubjectId || undefined,
        chapterNumber: wizNumber.trim(),
        title: wizTitle.trim(),
        description: wizDesc.trim(),
      });
      if (res.data?.success) {
        const ch = res.data.data;
        setActiveChapter(ch);
        setSelectedClassId(ch.classId);
        setEditorDirty(false);
        setSaveState("New draft created");
        setView("editor");
        notify("Chapter created! Add content blocks below.", "success");
      }
    } catch (err) {
      setWizError(err?.response?.data?.message || "Failed to create chapter.");
    } finally {
      setWizSaving(false);
    }
  };

  const openChapterEditor = async (chapterId) => {
    try {
      const res = await api.get(`/notes/chapters/${chapterId}`);
      if (res.data?.success) {
        setActiveChapter(res.data.data);
        setEditorDirty(false);
        setSaveState("All changes saved");
        setView("editor");
      }
    } catch (err) {
      notify(err?.response?.data?.message || "Unable to open chapter.", "error");
    }
  };

  const updateActiveBlocks = (nextBlocks) => {
    setActiveChapter((prev) =>
      prev
        ? {
            ...prev,
            blocks: nextBlocks,
            hasUnpublishedChanges: prev.status === "published" ? true : prev.hasUnpublishedChanges,
          }
        : prev
    );
    setEditorDirty(true);
    setSaveState("Unsaved changes");
  };

  const handleSaveDraft = async ({ silent = false } = {}) => {
    if (!activeChapter) return null;
    setSavingDraft(true);
    try {
      const res = await api.put(`/notes/chapters/${activeChapter._id}`, {
        blocks: activeChapter.blocks,
        referenceLinks: Array.isArray(activeChapter.referenceLinks) ? activeChapter.referenceLinks : [],
      });
      if (res.data?.success) {
        setActiveChapter(res.data.data);
        setEditorDirty(false);
        setSaveState(`Saved ${new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`);
        if (!silent) notify("Draft saved successfully.", "success");
        return res.data.data;
      }
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to save draft.", "error");
    } finally {
      setSavingDraft(false);
    }
    return null;
  };

  const handlePublishChapter = async (targetChapter = activeChapter, fromPreview = false) => {
    if (!targetChapter) return;
    setPublishing(true);
    try {
      // Save unsaved edits first when publishing from editor
      if (activeChapter && targetChapter._id === activeChapter._id && editorDirty) {
        const saved = await handleSaveDraft({ silent: true });
        if (!saved) {
          setPublishing(false);
          return;
        }
      }
      const res = await api.post(`/notes/chapters/${targetChapter._id}/publish`);
      if (res.data?.success) {
        const updated = res.data.data;
        if (activeChapter?._id === updated._id) {
          setActiveChapter(updated);
          setEditorDirty(false);
          setSaveState("Published live to students");
        }
        if (fromPreview) setPreviewChapter(null);
        notify("Notes published successfully!", "success");
        if (view === "dashboard") fetchChapters();
      }
    } catch (err) {
      notify(err?.response?.data?.message || "Unable to publish notes.", "error");
    } finally {
      setPublishing(false);
    }
  };

  const handleUnpublishChapter = async (ch) => {
    try {
      const res = await api.post(`/notes/chapters/${ch._id}/unpublish`);
      if (res.data?.success) {
        notify("Chapter moved back to drafts.", "warning");
        fetchChapters();
      }
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to unpublish chapter.", "error");
    }
  };

  const requestDeleteChapter = (ch) => {
    setConfirmDialog({
      open: true,
      title: "Delete Chapter?",
      message: `Are you sure you want to permanently delete "${ch.chapterNumber ? `Ch. ${ch.chapterNumber} — ` : ""}${ch.title}" and all its content blocks and attachments?`,
      confirmLabel: "Delete Chapter",
      danger: true,
      onConfirm: async () => {
        setConfirmDialog((prev) => ({ ...prev, loading: true }));
        try {
          await api.delete(`/notes/chapters/${ch._id}`);
          notify("Chapter deleted successfully.", "success");
          setConfirmDialog({ open: false });
          if (activeChapter?._id === ch._id) {
            setActiveChapter(null);
            setView("dashboard");
          } else {
            fetchChapters();
          }
        } catch (err) {
          notify(err?.response?.data?.message || "Failed to delete chapter.", "error");
          setConfirmDialog((prev) => ({ ...prev, loading: false }));
        }
      },
    });
  };

  const handleAddBlock = (type) => {
    const newBlock = createBlock(type);
    const nextBlocks = [...(activeChapter?.blocks || []), newBlock];
    updateActiveBlocks(nextBlocks);
    setShowAddBlockModal(false);
    notify(`${BLOCK_TYPE_MAP[type]?.label || "Block"} added.`, "success");
  };

  const handleMoveBlock = (index, delta) => {
    const blocks = [...(activeChapter?.blocks || [])];
    const target = index + delta;
    if (target < 0 || target >= blocks.length) return;
    [blocks[index], blocks[target]] = [blocks[target], blocks[index]];
    updateActiveBlocks(blocks);
  };

  const requestDeleteBlock = (block) => {
    setConfirmDialog({
      open: true,
      title: "Delete Content Block?",
      message: `Remove this ${BLOCK_TYPE_MAP[block.type]?.label || "content"} block from the chapter?`,
      confirmLabel: "Delete Block",
      danger: true,
      onConfirm: () => {
        const nextBlocks = (activeChapter?.blocks || []).filter((b) => b.id !== block.id);
        updateActiveBlocks(nextBlocks);
        setConfirmDialog({ open: false });
        notify("Content block removed.", "info");
      },
    });
  };

  const handleUploadBlockImage = async (blockId, file) => {
    if (!activeChapter) return;
    setUploadingImageBlockId(blockId);
    try {
      const formData = new FormData();
      formData.append("image", file);
      const res = await api.post(`/notes/chapters/${activeChapter._id}/upload-image`, formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      if (res.data?.success) {
        const uploaded = res.data.data;
        const nextBlocks = (activeChapter.blocks || []).map((b) =>
          b.id === blockId ? { ...b, images: [...(b.images || []), uploaded] } : b
        );
        updateActiveBlocks(nextBlocks);
        // Persist immediately so image link is recorded safely on the chapter
        const saveRes = await api.put(`/notes/chapters/${activeChapter._id}`, { blocks: nextBlocks });
        if (saveRes.data?.success) {
          setActiveChapter(saveRes.data.data);
          setEditorDirty(false);
          setSaveState("Image uploaded & saved");
        }
        notify("Image attached successfully.", "success");
      }
    } catch (err) {
      notify(err?.response?.data?.message || "Image upload failed.", "error");
    } finally {
      setUploadingImageBlockId("");
    }
  };

  const handleSaveChapterInfo = async (e) => {
    e.preventDefault();
    if (!activeChapter) return;
    if (!infoForm.title.trim()) {
      notify("Chapter name is required.", "error");
      return;
    }
    setInfoSaving(true);
    try {
      const res = await api.put(`/notes/chapters/${activeChapter._id}`, {
        chapterNumber: infoForm.chapterNumber.trim(),
        title: infoForm.title.trim(),
        description: infoForm.description.trim(),
      });
      if (res.data?.success) {
        setActiveChapter(res.data.data);
        setShowChapterInfoModal(false);
        notify("Chapter info updated.", "success");
      }
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to update chapter info.", "error");
    } finally {
      setInfoSaving(false);
    }
  };

  const resetFilters = () => {
    setFilterStatus("all");
    setFilterChapterId("all");
    setStatusTab("all");
  };

  const kpis = chaptersData.kpis || {};
  const draftAndUpdatedCount = (kpis.draftCount || 0) + (kpis.updatedCount || 0);

  return (
    <TeacherShell
      headerCategory="Academic Workspace"
      headerTitle={
        view === "wizard"
          ? "Create Notes"
          : view === "editor" && activeChapter
            ? `${activeChapter.chapterNumber ? `Ch. ${activeChapter.chapterNumber} — ` : ""}${activeChapter.title}`
            : "Notes"
      }
      headerSubtitle={
        view === "wizard"
          ? "Select your assigned class and enter chapter details."
          : view === "editor" && activeChapter
            ? `${activeChapter.classLabel || activeChapter.className} • ${activeChapter.subjectName} • Session ${activeChapter.session}`
            : "Create and manage chapter-wise study materials."
      }
    >
      <div className="lfes-nt-page">
        {loadingContext ? (
          <div className="lfes-nt-card" style={{ padding: 36, textAlign: "center", color: "var(--text-muted)" }}>
            Loading your assigned classes and subject...
          </div>
        ) : contextError ? (
          <div className="lfes-nt-alert lfes-nt-alert--danger">
            <AlertTriangle size={18} />
            <span>{contextError}</span>
          </div>
        ) : assignments.length === 0 ? (
          <div className="lfes-nt-card lfes-nt-empty">
            <div className="lfes-nt-empty-ico">
              <BookOpen size={26} />
            </div>
            <h3>No Assigned Classes Found</h3>
            <p>
              Please ask the administrator to assign your class and subject mapping before creating chapter notes.
            </p>
          </div>
        ) : view === "dashboard" ? (
          /* ════════════════════════════════════════════
             VIEW 1: NOTES DASHBOARD
          ════════════════════════════════════════════ */
          <>
            <div className="lfes-nt-action-bar">
              <span className="lfes-nt-session-pill">
                <BookMarked size={14} /> Session {context?.session}
              </span>
              <button
                type="button"
                className="lfes-nt-btn lfes-nt-btn--primary"
                onClick={handleOpenCreate}
              >
                <Plus size={16} /> Create Notes
              </button>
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
                  <Layers size={20} />
                </div>
                <div className="lfes-nt-kpi-meta">
                  <div className="lfes-nt-kpi-label">Total Notes</div>
                  <div className="lfes-nt-kpi-value">{kpis.totalBlocks || 0}</div>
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
                  <div className="lfes-nt-kpi-label">Draft Notes</div>
                  <div className="lfes-nt-kpi-value">{draftAndUpdatedCount}</div>
                </div>
              </div>
            </div>

            {/* Compact Filter Panel */}
            <div className="lfes-nt-card lfes-nt-filter-panel">
              <div className="lfes-nt-filter-top">
                {selectedClassObj?.subjects?.length === 1 ? (
                  <div className="lfes-nt-auto-pill">
                    <Lock size={13} />
                    <strong>{selectedClassObj.subjects[0].name}</strong>
                    <span>| Auto-assigned</span>
                  </div>
                ) : context?.autoAssignedSubject ? (
                  <div className="lfes-nt-auto-pill">
                    <Lock size={13} />
                    <strong>{context.autoAssignedSubject.name}</strong>
                    <span>| Auto-assigned</span>
                  </div>
                ) : (
                  <div className="lfes-nt-auto-pill">
                    <BookOpen size={13} />
                    <span>Assigned Subjects Only</span>
                  </div>
                )}

                <button
                  type="button"
                  className="lfes-nt-btn lfes-nt-btn--sm"
                  onClick={resetFilters}
                >
                  <RotateCcw size={13} /> Reset
                </button>
              </div>

              <div className="lfes-nt-filter-grid">
                <div className="lfes-nt-field">
                  <label className="lfes-nt-label" htmlFor="nt-filter-class">Class</label>
                  <select
                    id="nt-filter-class"
                    className="lfes-nt-select"
                    value={selectedClassId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedClassId(nextId);
                      setFilterChapterId("all");
                      const cls = assignments.find((c) => c._id === nextId);
                      setSelectedSubjectId(
                        cls?.subjects?.length === 1 ? cls.subjects[0]._id : "all"
                      );
                    }}
                  >
                    {assignments.map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="lfes-nt-field">
                  <label className="lfes-nt-label" htmlFor="nt-filter-status">Status</label>
                  <select
                    id="nt-filter-status"
                    className="lfes-nt-select"
                    value={filterStatus}
                    onChange={(e) => setFilterStatus(e.target.value)}
                  >
                    <option value="all">All Status</option>
                    <option value="published">Published</option>
                    <option value="draft">Draft</option>
                    <option value="updated">Updated (Pending)</option>
                  </select>
                </div>

                <div className="lfes-nt-field lfes-nt-filter-chapter">
                  <label className="lfes-nt-label" htmlFor="nt-filter-chapter">Chapter</label>
                  <select
                    id="nt-filter-chapter"
                    className="lfes-nt-select"
                    value={filterChapterId}
                    onChange={(e) => setFilterChapterId(e.target.value)}
                  >
                    <option value="all">All Chapters</option>
                    {(chaptersData.chapterOptions || []).map((opt) => (
                      <option key={opt._id} value={opt._id}>
                        {opt.chapterNumber ? `Ch. ${opt.chapterNumber} — ` : ""}
                        {opt.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {selectedClassObj?.subjects?.length > 1 && (
                <div className="lfes-nt-field" style={{ maxWidth: 260 }}>
                  <label className="lfes-nt-label" htmlFor="nt-filter-subject">Subject</label>
                  <select
                    id="nt-filter-subject"
                    className="lfes-nt-select"
                    value={selectedSubjectId}
                    onChange={(e) => {
                      setSelectedSubjectId(e.target.value);
                      setFilterChapterId("all");
                    }}
                  >
                    <option value="all">All My Subjects</option>
                    {selectedClassObj.subjects.map((s) => (
                      <option key={s._id} value={s._id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Single-Line Status Tabs */}
            <div className="lfes-nt-tabs-row">
              <div className="lfes-nt-seg-tabs" role="tablist">
                {[
                  { key: "all", label: "All", count: kpis.totalChapters || 0 },
                  { key: "published", label: "Published", count: kpis.publishedCount || 0 },
                  { key: "draft", label: "Drafts", count: draftAndUpdatedCount },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={statusTab === tab.key}
                    className={`lfes-nt-seg-tab ${statusTab === tab.key ? "is-active" : ""}`}
                    onClick={() => {
                      setStatusTab(tab.key);
                      setFilterStatus("all");
                    }}
                  >
                    <span>{tab.label}</span>
                    <span className="lfes-nt-seg-count">{tab.count}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Chapter Cards Grid */}
            <div className="lfes-nt-chapters-grid">
              {loadingChapters ? (
                <div className="lfes-nt-card lfes-nt-empty">
                  <p>Loading chapters...</p>
                </div>
              ) : (chaptersData.chapters || []).length === 0 ? (
                <div className="lfes-nt-card lfes-nt-empty">
                  <div className="lfes-nt-empty-ico">
                    <BookOpen size={26} />
                  </div>
                  <h3>No chapters match your filters</h3>
                  <p>
                    Start creating chapter-wise notes, Q&amp;A, MCQs, and PDFs for {selectedClassObj?.label || "your class"}.
                  </p>
                  <button
                    type="button"
                    className="lfes-nt-btn lfes-nt-btn--primary lfes-nt-btn--sm"
                    onClick={handleOpenCreate}
                  >
                    <Plus size={14} /> Create Notes
                  </button>
                </div>
              ) : (
                chaptersData.chapters.map((ch) => {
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
                            </div>
                          </div>
                        </div>
                        <span className={`lfes-nt-status-badge ${st.badgeClass}`}>
                          {st.label}
                        </span>
                      </div>

                      {ch.description && (
                        <p className="lfes-nt-chapter-desc">{ch.description}</p>
                      )}

                      <div className="lfes-nt-chip-list">
                        {Object.entries(blockCounts).map(([type, count]) => (
                          <span key={type} className="lfes-nt-chip">
                            {BLOCK_TYPE_MAP[type]?.shortLabel || type} × {count}
                          </span>
                        ))}
                        {(ch.blocks || []).length === 0 && (
                          <span className="lfes-nt-chip">No content added yet</span>
                        )}
                      </div>

                      <div className="lfes-nt-card-footer">
                        <div className="lfes-nt-footer-meta">
                          <span>
                            Updated {formatNoteDate(ch.updatedAt)} • {(ch.blocks || []).length} blocks
                          </span>
                          <div className="lfes-nt-footer-icons">
                            {ch.status === "published" && !ch.hasUnpublishedChanges && (
                              <button
                                type="button"
                                className="lfes-nt-btn-icon"
                                title="Unpublish (move back to Draft)"
                                onClick={() => handleUnpublishChapter(ch)}
                              >
                                <EyeOff size={14} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="lfes-nt-btn-icon lfes-nt-btn-icon--danger"
                              title="Delete Chapter"
                              onClick={() => requestDeleteChapter(ch)}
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
                            className="lfes-nt-btn lfes-nt-btn--sm"
                            onClick={() => setPreviewChapter(ch)}
                          >
                            <Eye size={13} /> Preview
                          </button>
                          <button
                            type="button"
                            className="lfes-nt-btn lfes-nt-btn--sm lfes-nt-btn--primary"
                            onClick={() => openChapterEditor(ch._id)}
                          >
                            <Edit3 size={13} /> Edit
                          </button>
                          {(ch.status === "draft" || ch.hasUnpublishedChanges) && (
                            <button
                              type="button"
                              className="lfes-nt-btn lfes-nt-btn--sm lfes-nt-btn--success"
                              disabled={publishing}
                              onClick={() => handlePublishChapter(ch)}
                            >
                              <Upload size={13} />
                              {ch.hasUnpublishedChanges ? "Update" : "Publish"}
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </>
        ) : view === "wizard" ? (
          /* ════════════════════════════════════════════
             VIEW 2: CREATE CHAPTER WIZARD
          ════════════════════════════════════════════ */
          <>
            <div className="lfes-nt-action-bar">
              <button
                type="button"
                className="lfes-nt-btn lfes-nt-btn--sm"
                onClick={() => setView("dashboard")}
              >
                <ArrowLeft size={14} /> Back to Notes
              </button>
              <span className="lfes-nt-session-pill">
                Session {context?.session}
              </span>
            </div>

            <form className="lfes-nt-card lfes-nt-wizard" onSubmit={handleCreateChapter}>
              <div className="lfes-nt-stepper">
                <span className="lfes-nt-step is-active">1. Select Class</span>
                <span className="lfes-nt-step is-active">2. Chapter Details</span>
                <span className="lfes-nt-step">3. Study Material</span>
                <span className="lfes-nt-step">4. Save / Publish</span>
              </div>

              <div className="lfes-nt-alert lfes-nt-alert--info">
                <Info size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>
                  Logged in as <strong>{context?.teacher?.name}</strong> • Active Session{" "}
                  <strong>{context?.session}</strong>. Only your assigned classes and subjects are permitted.
                </span>
              </div>

              <div className="lfes-nt-grid-2">
                <div className="lfes-nt-field">
                  <label className="lfes-nt-label" htmlFor="wiz-class">
                    Step 1: Select Class *
                  </label>
                  <select
                    id="wiz-class"
                    className="lfes-nt-select"
                    value={wizClassId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setWizClassId(nextId);
                      const cls = assignments.find((c) => c._id === nextId);
                      setWizSubjectId(
                        cls?.subjects?.length === 1
                          ? cls.subjects[0]._id
                          : context?.autoAssignedSubject?._id || ""
                      );
                    }}
                  >
                    {assignments.map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="lfes-nt-field">
                  <label className="lfes-nt-label">Assigned Subject</label>
                  {wizClassObj?.subjects?.length > 1 ? (
                    <select
                      className="lfes-nt-select"
                      value={wizSubjectId}
                      onChange={(e) => setWizSubjectId(e.target.value)}
                      required
                    >
                      <option value="">Select Subject</option>
                      {wizClassObj.subjects.map((s) => (
                        <option key={s._id} value={s._id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="lfes-nt-readonly-box">
                      <span>
                        {wizClassObj?.subjects?.[0]?.name ||
                          context?.autoAssignedSubject?.name ||
                          context?.teacher?.subject ||
                          "Not Assigned"}
                      </span>
                      <span className="lfes-nt-readonly-tag">
                        <Lock size={10} />
                        <span>Auto-assigned</span>
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {wizExisting.length > 0 && (
                <div className="lfes-nt-existing-box">
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--text-secondary)", textTransform: "uppercase" }}>
                    Existing Chapters in {wizClassObj?.label} ({wizExisting.length})
                  </div>
                  {wizExisting.slice(0, 6).map((ex) => {
                    const st = getChapterStatusMeta(ex);
                    return (
                      <div key={ex._id} className="lfes-nt-existing-row">
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text-primary)" }}>
                            {ex.chapterNumber ? `Ch. ${ex.chapterNumber} — ` : ""}
                            {ex.title}
                          </div>
                          <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                            {(ex.blocks || []).length} blocks • {st.label}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="lfes-nt-btn lfes-nt-btn--sm"
                          onClick={() => openChapterEditor(ex._id)}
                        >
                          Open &amp; Edit
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="lfes-nt-grid-2">
                <div className="lfes-nt-field">
                  <label className="lfes-nt-label" htmlFor="wiz-num">
                    Chapter Number (Optional)
                  </label>
                  <input
                    id="wiz-num"
                    type="text"
                    maxLength={10}
                    className="lfes-nt-input"
                    placeholder="e.g., 01"
                    value={wizNumber}
                    onChange={(e) => setWizNumber(e.target.value)}
                  />
                </div>
                <div className="lfes-nt-field">
                  <label className="lfes-nt-label" htmlFor="wiz-title">
                    Chapter Name *
                  </label>
                  <input
                    id="wiz-title"
                    type="text"
                    className="lfes-nt-input"
                    placeholder="e.g., भाषा और व्याकरण"
                    value={wizTitle}
                    onChange={(e) => setWizTitle(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="lfes-nt-field">
                <label className="lfes-nt-label" htmlFor="wiz-desc">
                  Short Description (Optional)
                </label>
                <textarea
                  id="wiz-desc"
                  className="lfes-nt-textarea"
                  placeholder="Brief overview of what students will learn in this chapter..."
                  value={wizDesc}
                  onChange={(e) => setWizDesc(e.target.value)}
                />
              </div>

              {wizError && (
                <div className="lfes-nt-alert lfes-nt-alert--danger">
                  <AlertTriangle size={16} />
                  <span>{wizError}</span>
                </div>
              )}

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="lfes-nt-btn lfes-nt-btn--sm"
                  onClick={() => setView("dashboard")}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="lfes-nt-btn lfes-nt-btn--primary"
                  disabled={wizSaving}
                >
                  {wizSaving ? "Creating..." : "Save Chapter & Continue"}
                </button>
              </div>
            </form>
          </>
        ) : (
          /* ════════════════════════════════════════════
             VIEW 3: STUDY MATERIAL EDITOR
          ════════════════════════════════════════════ */
          activeChapter && (
            <>
              <div className="lfes-nt-action-bar">
                <button
                  type="button"
                  className="lfes-nt-btn lfes-nt-btn--sm"
                  onClick={() => setView("dashboard")}
                >
                  <ArrowLeft size={14} /> Back to Notes
                </button>
                <div className="lfes-nt-header-actions">
                  <button
                    type="button"
                    className="lfes-nt-btn lfes-nt-btn--sm"
                    onClick={() => setPdfChapter(activeChapter)}
                  >
                    <Download size={14} /> PDF
                  </button>
                  <button
                    type="button"
                    className="lfes-nt-btn lfes-nt-btn--sm"
                    onClick={() => {
                      setInfoForm({
                        chapterNumber: activeChapter.chapterNumber || "",
                        title: activeChapter.title || "",
                        description: activeChapter.description || "",
                      });
                      setShowChapterInfoModal(true);
                    }}
                  >
                    <Edit3 size={14} /> Edit Info
                  </button>
                </div>
              </div>

              <div className="lfes-nt-chip-list">
                <span className={`lfes-nt-status-badge ${getChapterStatusMeta(activeChapter).badgeClass}`}>
                  {getChapterStatusMeta(activeChapter).label}
                </span>
                <span className="lfes-nt-chip">{activeChapter.classLabel || activeChapter.className}</span>
                <span className="lfes-nt-chip">{activeChapter.subjectName}</span>
              </div>

              {activeChapter.status === "published" && (
                <div className="lfes-nt-alert lfes-nt-alert--warn">
                  <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>
                    <strong>Safe Update Mode:</strong> This chapter is already published. Any edits stay private in draft until you click{" "}
                    <strong>Publish Updates</strong> — students keep seeing the previous published version.
                  </span>
                </div>
              )}

              <div className="lfes-nt-blocks-stack">
                {(activeChapter.blocks || []).map((block, index) => (
                  <NoteBlockEditor
                    key={block.id}
                    block={block}
                    index={index}
                    total={(activeChapter.blocks || []).length}
                    uploadingImage={uploadingImageBlockId === block.id}
                    onNotify={notify}
                    onUploadImage={handleUploadBlockImage}
                    onMoveUp={() => handleMoveBlock(index, -1)}
                    onMoveDown={() => handleMoveBlock(index, 1)}
                    onRequestDelete={() => requestDeleteBlock(block)}
                    onChange={(nextBlock) => {
                      const next = (activeChapter.blocks || []).map((b) =>
                        b.id === block.id ? nextBlock : b
                      );
                      updateActiveBlocks(next);
                    }}
                  />
                ))}
              </div>

              {/* Study Links Section (Google Drive, YouTube, Websites) */}
              <div className="lfes-nt-links-card">
                <div className="lfes-nt-links-head">
                  <div className="lfes-nt-links-title">
                    <Link2 size={16} />
                    <span>Study Links</span>
                  </div>
                  <span className="lfes-nt-links-badge">Optional</span>
                </div>
                <p className="lfes-nt-links-hint">
                  Attach Google Drive, YouTube, or any helpful study website.
                </p>
                <div className="lfes-nt-links-grid">
                  <div className="lfes-nt-field">
                    <label>Label</label>
                    <input
                      type="text"
                      placeholder="e.g. Lecture Video"
                      value={noteLinkLabel}
                      onChange={(e) => setNoteLinkLabel(e.target.value)}
                    />
                  </div>
                  <div className="lfes-nt-field">
                    <label>URL</label>
                    <input
                      type="url"
                      inputMode="url"
                      placeholder="https://drive.google.com/..."
                      value={noteLinkUrl}
                      onChange={(e) => setNoteLinkUrl(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          const raw = noteLinkUrl.trim();
                          if (!raw) return;
                          const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
                          try {
                            const parsed = new URL(normalized);
                            if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("bad");
                            const clean = parsed.toString();
                            const cur = Array.isArray(activeChapter.referenceLinks) ? activeChapter.referenceLinks : [];
                            if (cur.length >= 10) {
                              notify("Maximum 10 study links allowed.", "error");
                              return;
                            }
                            const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
                            const autoLabel = host.includes("youtube.com") || host === "youtu.be"
                              ? "YouTube Video"
                              : host.includes("drive.google.com")
                                ? "Google Drive"
                                : host.includes("docs.google.com")
                                  ? "Google Docs"
                                  : host || "Study Link";
                            setActiveChapter((p) => ({
                              ...p,
                              referenceLinks: [...cur, { label: noteLinkLabel.trim() || autoLabel, url: clean }],
                            }));
                            setNoteLinkLabel("");
                            setNoteLinkUrl("");
                            setEditorDirty(true);
                            setSaveState("Unsaved changes");
                          } catch {
                            notify("Please enter a valid http/https URL.", "error");
                          }
                        }
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    className="lfes-nt-btn"
                    style={{ height: 40, whiteSpace: "nowrap" }}
                    onClick={() => {
                      const raw = noteLinkUrl.trim();
                      if (!raw) return;
                      const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
                      try {
                        const parsed = new URL(normalized);
                        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("bad");
                        const clean = parsed.toString();
                        const cur = Array.isArray(activeChapter.referenceLinks) ? activeChapter.referenceLinks : [];
                        if (cur.length >= 10) {
                          notify("Maximum 10 study links allowed.", "error");
                          return;
                        }
                        const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
                        const autoLabel = host.includes("youtube.com") || host === "youtu.be"
                          ? "YouTube Video"
                          : host.includes("drive.google.com")
                            ? "Google Drive"
                            : host.includes("docs.google.com")
                              ? "Google Docs"
                              : host || "Study Link";
                        setActiveChapter((p) => ({
                          ...p,
                          referenceLinks: [...cur, { label: noteLinkLabel.trim() || autoLabel, url: clean }],
                        }));
                        setNoteLinkLabel("");
                        setNoteLinkUrl("");
                        setEditorDirty(true);
                        setSaveState("Unsaved changes");
                      } catch {
                        notify("Please enter a valid http/https URL.", "error");
                      }
                    }}
                  >
                    <Plus size={14} /> Add Link
                  </button>
                </div>

                {Array.isArray(activeChapter.referenceLinks) && activeChapter.referenceLinks.length > 0 && (
                  <div className="lfes-nt-links-list">
                    {activeChapter.referenceLinks.map((lnk, idx) => (
                      <span key={`${lnk.url}-${idx}`} className="lfes-nt-link-chip">
                        <ExternalLink size={12} />
                        <a href={lnk.url} target="_blank" rel="noopener noreferrer">
                          {lnk.label || lnk.url}
                        </a>
                        <button
                          type="button"
                          className="lfes-nt-link-chip-rm"
                          aria-label={`Remove ${lnk.label || "link"}`}
                          onClick={() => {
                            setActiveChapter((p) => ({
                              ...p,
                              referenceLinks: (p.referenceLinks || []).filter((_, i) => i !== idx),
                            }));
                            setEditorDirty(true);
                            setSaveState("Unsaved changes");
                          }}
                        >
                          <X size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Add Content Block CTA */}
              <div className="lfes-nt-add-bar">
                <button
                  type="button"
                  className="lfes-nt-btn lfes-nt-btn--primary"
                  onClick={() => setShowAddBlockModal(true)}
                >
                  <Plus size={16} /> Add Content Block
                </button>
                <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                  Add Notes, Q&amp;A, MCQs, True/False, Fill in the Blanks, Short/Long Answers, or Match the Following
                </span>
              </div>

              {/* Sticky Action Bar */}
              <div className="lfes-nt-sticky-bar">
                <div className="lfes-nt-sticky-inner">
                  <span className="lfes-nt-save-state">{saveState}</span>
                  <div className="lfes-nt-sticky-actions">
                    <button
                      type="button"
                      className="lfes-nt-btn lfes-nt-btn--sm"
                      disabled={savingDraft}
                      onClick={() => handleSaveDraft()}
                    >
                      <Save size={14} /> {savingDraft ? "Saving..." : "Save Draft"}
                    </button>
                    <button
                      type="button"
                      className="lfes-nt-btn lfes-nt-btn--sm"
                      onClick={() => setPreviewChapter(activeChapter)}
                    >
                      <Eye size={14} /> Preview
                    </button>
                    <button
                      type="button"
                      className="lfes-nt-btn lfes-nt-btn--sm lfes-nt-btn--success"
                      disabled={publishing}
                      onClick={() => handlePublishChapter(activeChapter)}
                    >
                      <Upload size={14} />
                      {publishing
                        ? "Publishing..."
                        : activeChapter.status === "published" && activeChapter.hasUnpublishedChanges
                          ? "Publish Updates"
                          : "Publish Notes"}
                    </button>
                  </div>
                </div>
              </div>
            </>
          )
        )}
      </div>

      {/* Add Content Block Picker Modal */}
      {showAddBlockModal && (
        <div
          className="lfes-nt-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowAddBlockModal(false)}
        >
          <div className="lfes-nt-modal" onClick={(e) => e.stopPropagation()}>
            <div className="lfes-nt-modal-head">
              <h2>Add Content Block</h2>
              <button type="button" className="lfes-nt-btn-icon" onClick={() => setShowAddBlockModal(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="lfes-nt-modal-body">
              <div className="lfes-nt-type-grid">
                {BLOCK_TYPES.map((bt) => (
                  <button
                    key={bt.type}
                    type="button"
                    className="lfes-nt-type-card"
                    onClick={() => handleAddBlock(bt.type)}
                  >
                    <span className="lfes-nt-kpi-icon" style={{ width: 38, height: 38, borderRadius: 10 }}>
                      <Plus size={18} />
                    </span>
                    <div>
                      <h4>{bt.label}</h4>
                      <p>{bt.desc}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Chapter Info Modal */}
      {showChapterInfoModal && (
        <div
          className="lfes-nt-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowChapterInfoModal(false)}
        >
          <form
            className="lfes-nt-modal lfes-nt-modal--sm"
            onSubmit={handleSaveChapterInfo}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="lfes-nt-modal-head">
              <h2>Edit Chapter Info</h2>
              <button type="button" className="lfes-nt-btn-icon" onClick={() => setShowChapterInfoModal(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="lfes-nt-modal-body" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="lfes-nt-field">
                <label className="lfes-nt-label">Chapter Number</label>
                <input
                  type="text"
                  maxLength={10}
                  className="lfes-nt-input"
                  value={infoForm.chapterNumber}
                  onChange={(e) => setInfoForm((p) => ({ ...p, chapterNumber: e.target.value }))}
                />
              </div>
              <div className="lfes-nt-field">
                <label className="lfes-nt-label">Chapter Name *</label>
                <input
                  type="text"
                  required
                  className="lfes-nt-input"
                  value={infoForm.title}
                  onChange={(e) => setInfoForm((p) => ({ ...p, title: e.target.value }))}
                />
              </div>
              <div className="lfes-nt-field">
                <label className="lfes-nt-label">Short Description</label>
                <textarea
                  className="lfes-nt-textarea"
                  value={infoForm.description}
                  onChange={(e) => setInfoForm((p) => ({ ...p, description: e.target.value }))}
                />
              </div>
            </div>
            <div className="lfes-nt-modal-foot">
              <button type="button" className="lfes-nt-btn lfes-nt-btn--sm" onClick={() => setShowChapterInfoModal(false)}>
                Cancel
              </button>
              <button type="submit" className="lfes-nt-btn lfes-nt-btn--sm lfes-nt-btn--primary" disabled={infoSaving}>
                {infoSaving ? "Saving..." : "Save Info"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Student Portal Preview Modal */}
      {previewChapter && (
        <NotePreviewModal
          chapter={previewChapter}
          publishing={publishing}
          onClose={() => setPreviewChapter(null)}
          onOpenPdf={() => {
            const target = previewChapter;
            setPreviewChapter(null);
            setPdfChapter(target);
          }}
          onPublish={() => handlePublishChapter(previewChapter, true)}
        />
      )}

      {/* Complete Chapter PDF Export Modal */}
      {pdfChapter && (
        <NotePdfExportModal
          chapter={pdfChapter}
          school={context?.school}
          onClose={() => setPdfChapter(null)}
        />
      )}

      {/* Custom Confirmation Modal */}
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
    </TeacherShell>
  );
}
