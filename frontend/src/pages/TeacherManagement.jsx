import React, { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Plus,
  Search,
  Pencil,
  MoreVertical,
  Trash2,
  Copy,
  Check,
  X,
  Eye,
  KeyRound,
  UserCheck,
  UserMinus,
  AlertTriangle,
  Users,
  CheckCircle,
  AlertCircle,
  Mail,
  Phone,
} from "lucide-react";
import Button from "../components/ui/Button";
import Modal from "../components/ui/Modal";
import AcademicSelect from "../components/ui/AcademicSelect";
import api from "../services/api";
import { STALE_TIMES, queryKeys } from "../lib/queryKeys";
import { invalidateTeacherQueries } from "../lib/queryClient";
import "./academicManagement.css";
import "./staffManagement.css";

const BLOOD_GROUP_OPTIONS = [
  { value: "", label: "Not specified" },
  { value: "A+", label: "A+" },
  { value: "A-", label: "A-" },
  { value: "B+", label: "B+" },
  { value: "B-", label: "B-" },
  { value: "AB+", label: "AB+" },
  { value: "AB-", label: "AB-" },
  { value: "O+", label: "O+" },
  { value: "O-", label: "O-" },
];

const getTeacherFullName = (t) =>
  [t?.firstName, t?.lastName].filter(Boolean).join(" ").trim() || "Unnamed Teacher";

const getTeacherInitials = (t) => {
  const a = t?.firstName?.charAt(0) || "";
  const b = t?.lastName?.charAt(0) || "";
  return (a + b).toUpperCase() || "?";
};

const getTeacherPhoto = (t) =>
  t?.photo || t?.profileImage || t?.avatar || t?.user?.avatar || t?.user?.photo || "";

const getLastSeenText = (lastSeen) => {
  if (!lastSeen) return null;
  const diff = Math.floor((Date.now() - new Date(lastSeen).getTime()) / 1000);
  if (diff < 0 || diff < 60) return "Just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return new Date(lastSeen).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
  });
};

const getOnlineStatus = (userObj) => {
  if (!userObj) return { online: false, lastSeenText: null };
  if (!userObj.isOnline) {
    return {
      online: false,
      lastSeenText: userObj.lastSeen ? getLastSeenText(userObj.lastSeen) : null,
    };
  }
  const diff = userObj.lastSeen
    ? Date.now() - new Date(userObj.lastSeen).getTime()
    : Infinity;
  if (diff > 5 * 60 * 1000) {
    return {
      online: false,
      lastSeenText: userObj.lastSeen ? getLastSeenText(userObj.lastSeen) : null,
    };
  }
  return { online: true, lastSeenText: "Active now" };
};

const TeacherAvatar = ({ teacher, online }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const src = getTeacherPhoto(teacher);

  return (
    <div className="sm-avatar-wrap">
      {src && !imgFailed ? (
        <img
          src={src}
          alt={getTeacherFullName(teacher)}
          className={`sm-avatar ${teacher?.isActive ? "" : "inactive"}`}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <div className={`sm-avatar ${teacher?.isActive ? "" : "inactive"}`}>
          {getTeacherInitials(teacher)}
        </div>
      )}
      <span className={`sm-presence-dot ${online ? "online" : ""}`} />
    </div>
  );
};

const TeacherManagement = () => {
  const navigate = useNavigate();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedTeacher, setSelectedTeacher] = useState(null);
  const [profileTeacher, setProfileTeacher] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [openMenu, setOpenMenu] = useState(null); // { teacher, top, left, flipUp }

  const [searchQuery, setSearchQuery] = useState(() => {
    try {
      return localStorage.getItem("teacher_list_search_query") || "";
    } catch {
      return "";
    }
  });
  const [statusFilter, setStatusFilter] = useState("all"); // all | enabled | disabled
  const [subjectFilter, setSubjectFilter] = useState("all");

  useEffect(() => {
    try {
      localStorage.setItem("teacher_list_search_query", searchQuery);
    } catch {
      // ignore storage errors
    }
  }, [searchQuery]);

  const [formData, setFormData] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    subject: "",
    qualification: "",
    bloodGroup: "",
    assignedClasses: [],
  });
  const [errors, setErrors] = useState({});
  const [toast, setToast] = useState(null);
  const [createdCredentials, setCreatedCredentials] = useState(null);
  const [credentialsCopied, setCredentialsCopied] = useState(false);

  // ── Cached TanStack Queries (30s live presence sync) ──
  const teachersQuery = useQuery({
    queryKey: queryKeys.teachers.list(),
    staleTime: STALE_TIMES.LIST,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    queryFn: async ({ signal }) => {
      const res = await api.get("/teachers", { signal });
      if (!res.data.success) {
        throw new Error(res.data?.message || "Could not load staff members");
      }
      return res.data.data?.teachers || res.data.data || [];
    },
  });

  const classesQuery = useQuery({
    queryKey: queryKeys.classes.list(),
    staleTime: STALE_TIMES.MASTER,
    queryFn: async ({ signal }) => {
      const res = await api.get("/admin/classes", { signal });
      return res.data.success ? res.data.data || [] : [];
    },
  });

  const teachers = useMemo(() => teachersQuery.data || [], [teachersQuery.data]);
  const classesList = useMemo(() => classesQuery.data || [], [classesQuery.data]);
  const loading = teachersQuery.isPending;

  const showToast = (message, type = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3200);
  };

  useEffect(() => {
    if (teachersQuery.isError && !teachersQuery.data) {
      showToast("Could not load staff members", "error");
    }
  }, [teachersQuery.isError, teachersQuery.data]);

  // Close row action menu on outside click / scroll / Escape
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

  // Dynamic subject filter options from actual teachers
  const subjectOptions = useMemo(() => {
    const set = new Set();
    teachers.forEach((t) => {
      if (t?.subject?.trim()) set.add(t.subject.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [teachers]);

  const filteredTeachers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return teachers.filter((t) => {
      if (statusFilter === "enabled" && !t.isActive) return false;
      if (statusFilter === "disabled" && t.isActive) return false;
      if (
        subjectFilter !== "all" &&
        String(t.subject || "").trim().toLowerCase() !== subjectFilter.toLowerCase()
      ) {
        return false;
      }
      if (!q) return true;
      const fullName = getTeacherFullName(t).toLowerCase();
      const empId = String(t.employeeId || "").toLowerCase();
      const email = String(t.email || "").toLowerCase();
      const phone = String(t.phone || "").toLowerCase();
      const subject = String(t.subject || "").toLowerCase();
      return (
        fullName.includes(q) ||
        empId.includes(q) ||
        email.includes(q) ||
        phone.includes(q) ||
        subject.includes(q)
      );
    });
  }, [teachers, statusFilter, subjectFilter, searchQuery]);

  const handleOpenDrawer = (teacher = null) => {
    setOpenMenu(null);
    setProfileTeacher(null);
    if (teacher) {
      setSelectedTeacher(teacher);
      setFormData({
        firstName: teacher.firstName || "",
        lastName: teacher.lastName || "",
        email: teacher.email || "",
        phone: teacher.phone || "",
        subject: teacher.subject || "",
        qualification: teacher.qualification || "",
        bloodGroup: teacher.bloodGroup || "",
        assignedClasses: Array.isArray(teacher.assignedClasses)
          ? [...teacher.assignedClasses]
          : [],
      });
    } else {
      setSelectedTeacher(null);
      setFormData({
        firstName: "",
        lastName: "",
        email: "",
        phone: "",
        subject: "",
        qualification: "",
        bloodGroup: "",
        assignedClasses: [],
      });
    }
    setErrors({});
    setDrawerOpen(true);
  };

  const validate = () => {
    const next = {};
    if (!formData.firstName.trim()) next.firstName = "First name is required";
    if (!formData.lastName.trim()) next.lastName = "Last name is required";
    if (!formData.email.trim()) next.email = "Email is required";
    else if (!/^\S+@\S+\.\S+$/.test(formData.email.trim()))
      next.email = "Enter a valid email address";
    if (!formData.subject.trim()) next.subject = "Subject is required";
    if (!formData.phone.trim()) next.phone = "Phone number is required";
    else if (!/^\d{10}$/.test(formData.phone.trim()))
      next.phone = "Enter a valid 10-digit phone number";
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e) => {
    e?.preventDefault();
    if (isSubmitting) return;
    if (!validate()) return;

    setIsSubmitting(true);
    try {
      const cleaned = {
        ...formData,
        firstName: formData.firstName.trim(),
        lastName: formData.lastName.trim(),
        email: formData.email.trim(),
        phone: formData.phone.trim(),
        subject: formData.subject.trim(),
        qualification: formData.qualification.trim(),
        bloodGroup: (formData.bloodGroup || "").trim(),
      };
      if (selectedTeacher) {
        const res = await api.put(`/teachers/${selectedTeacher._id}`, cleaned);
        if (res.data.success) {
          showToast("Teacher profile updated");
        }
      } else {
        const payload = {
          user: {
            name: `${cleaned.firstName} ${cleaned.lastName}`,
            email: cleaned.email,
          },
          teacher: cleaned,
        };
        const res = await api.post("/admin/teachers", payload);
        if (!res.data?.success || !res.data?.data?.credentials?.temporaryPassword) {
          throw new Error(
            res.data?.message || "Teacher account was not created. Please try again."
          );
        }
        setCreatedCredentials({
          name: `${cleaned.firstName} ${cleaned.lastName}`,
          email: res.data.data.credentials.email,
          password: res.data.data.credentials.temporaryPassword,
        });
        setCredentialsCopied(false);
      }
      setDrawerOpen(false);
      setErrors({});
      void invalidateTeacherQueries();
    } catch (error) {
      showToast(
        error.response?.data?.message || error.message || "Failed to save teacher",
        "error"
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const toggleStatus = async (teacher) => {
    setOpenMenu(null);
    try {
      const newStatus = !teacher.isActive;
      const res = await api.put(`/teachers/${teacher._id}`, { isActive: newStatus });
      if (res.data.success) {
        showToast(
          `${getTeacherFullName(teacher)} ${newStatus ? "enabled" : "disabled"}`,
          newStatus ? "success" : "error"
        );
        void invalidateTeacherQueries();
      }
    } catch {
      showToast("Failed to update account status", "error");
    }
  };

  const confirmDeleteTeacher = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await api.delete(`/teachers/${deleteTarget._id}`);
      if (res.data.success) {
        showToast("Staff member deleted successfully", "success");
        setDeleteTarget(null);
        void invalidateTeacherQueries();
      }
    } catch (error) {
      showToast(
        error.response?.data?.message || "Failed to delete staff member",
        "error"
      );
    } finally {
      setDeleting(false);
    }
  };

  const handleClassToggle = (clsName) => {
    setFormData((prev) => ({
      ...prev,
      assignedClasses: prev.assignedClasses.includes(clsName)
        ? prev.assignedClasses.filter((c) => c !== clsName)
        : [...prev.assignedClasses, clsName],
    }));
  };

  const handleOpenRowMenu = (e, teacher) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const menuW = 200;
    const estH = 190;
    const flipUp = window.innerHeight - rect.bottom < estH && rect.top > estH;
    const left = Math.max(8, Math.min(rect.right - menuW, window.innerWidth - menuW - 8));
    const top = flipUp ? Math.max(8, rect.top - 6) : rect.bottom + 6;
    setOpenMenu({ teacher, top, left, flipUp });
  };

  const renderAssignedClasses = (teacher) => {
    const list = Array.isArray(teacher?.assignedClasses)
      ? teacher.assignedClasses.filter(Boolean)
      : [];
    if (list.length === 0) {
      return <span style={{ fontSize: "0.73rem", color: "var(--text-muted)" }}>None</span>;
    }
    const visible = list.slice(0, 2);
    const remaining = list.slice(2);
    return (
      <div className="sm-class-list">
        {visible.map((c) => (
          <span key={c} className="sm-class-badge">
            {c}
          </span>
        ))}
        {remaining.length > 0 && (
          <button
            type="button"
            className="sm-class-more"
            title={remaining.join(", ")}
            onClick={() => setProfileTeacher(teacher)}
          >
            +{remaining.length}
          </button>
        )}
      </div>
    );
  };

  const hasActiveFilters =
    Boolean(searchQuery.trim()) || statusFilter !== "all" || subjectFilter !== "all";

  return (
    <div className="sm-page">
      {/* Toast */}
      {toast &&
        createPortal(
          <div
            style={{
              position: "fixed",
              top: 20,
              right: 20,
              zIndex: 10000,
              padding: "0.75rem 1rem",
              borderRadius: 12,
              display: "flex",
              alignItems: "center",
              gap: "0.55rem",
              fontSize: "0.82rem",
              fontWeight: 700,
              boxShadow: "0 12px 30px rgba(10, 14, 30, 0.2)",
              background: toast.type === "success" ? "var(--green-soft)" : "var(--red-soft)",
              color: toast.type === "success" ? "var(--green-solid)" : "var(--red-solid)",
              border: `1px solid ${
                toast.type === "success" ? "var(--green-border)" : "var(--red-border)"
              }`,
            }}
          >
            {toast.type === "success" ? <CheckCircle size={16} /> : <AlertCircle size={16} />}
            <span>{toast.message}</span>
          </div>,
          document.body
        )}

      {/* ── Single Clean Surface: Toolbar + Directory (zero duplicate heading) ── */}
      <div className="sm-surface">
        <div className="sm-toolbar">
          <div className="sm-toolbar-left">
            <div className="sm-search-wrap">
              <Search size={15} className="sm-search-icon" />
              <input
                type="text"
                className="sm-search-input"
                placeholder="Search by name, email, phone or subject..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="sm-filter-box">
              <AcademicSelect
                value={statusFilter}
                onChange={setStatusFilter}
                searchable={false}
                highlightActive
                options={[
                  { value: "all", label: "All Statuses" },
                  { value: "enabled", label: "Enabled" },
                  { value: "disabled", label: "Disabled" },
                ]}
              />
            </div>

            {subjectOptions.length > 0 && (
              <div className="sm-filter-box">
                <AcademicSelect
                  value={subjectFilter}
                  onChange={setSubjectFilter}
                  searchable={subjectOptions.length > 6}
                  highlightActive
                  placeholder="All Subjects"
                  searchPlaceholder="Filter subject..."
                  options={[
                    { value: "all", label: "All Subjects" },
                    ...subjectOptions.map((s) => ({ value: s, label: s })),
                  ]}
                />
              </div>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
            <span className="sm-count-pill">
              <Users size={13} />
              {teachers.length} {teachers.length === 1 ? "Teacher" : "Teachers"}
            </span>
            <button
              type="button"
              className="am-btn am-btn-hero"
              onClick={() => handleOpenDrawer()}
            >
              <Plus size={15} />
              Add New Teacher
            </button>
          </div>
        </div>

        {loading ? (
          <div style={{ padding: "1.1rem", display: "flex", flexDirection: "column", gap: "0.65rem" }}>
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                style={{
                  height: 56,
                  borderRadius: 12,
                  background: "var(--bg-inset)",
                  opacity: 0.65,
                }}
              />
            ))}
          </div>
        ) : filteredTeachers.length === 0 ? (
          <div className="am-empty">
            <div className="am-empty-icon">
              <Users size={26} />
            </div>
            <h3 className="am-empty-title">No staff members found</h3>
            <p className="am-empty-desc">
              {hasActiveFilters
                ? "Try clearing your search or changing the status / subject filters."
                : "Add your first teacher to build the school faculty registry."}
            </p>
            {hasActiveFilters ? (
              <button
                type="button"
                className="am-btn am-btn-soft"
                onClick={() => {
                  setSearchQuery("");
                  setStatusFilter("all");
                  setSubjectFilter("all");
                }}
              >
                Clear Filters
              </button>
            ) : (
              <button
                type="button"
                className="am-btn am-btn-primary"
                onClick={() => handleOpenDrawer()}
              >
                <Plus size={15} />
                Add New Teacher
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="sm-table-wrap">
              <table className="sm-table">
                <thead>
                  <tr>
                    <th>Teacher</th>
                    <th>Subject / Expertise</th>
                    <th>Assigned Classes</th>
                    <th>Account Status</th>
                    <th>Last Active</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTeachers.map((t) => {
                    const presence = getOnlineStatus(t.user);
                    return (
                      <tr key={t._id}>
                        <td>
                          <div className="sm-teacher-cell">
                            <TeacherAvatar teacher={t} online={presence.online} />
                            <div className="sm-teacher-meta">
                              <span
                                className="sm-teacher-name"
                                title={getTeacherFullName(t)}
                              >
                                {getTeacherFullName(t)}
                              </span>
                              <span className="sm-teacher-contact">
                                {t.employeeId ? `${t.employeeId} · ` : ""}
                                {t.email || "No email"}
                                {t.phone ? ` · ${t.phone}` : ""}
                              </span>
                            </div>
                          </div>
                        </td>

                        <td>
                          <div style={{ display: "flex", flexDirection: "column", gap: "0.2rem" }}>
                            <span className="sm-subject-badge">{t.subject || "General"}</span>
                            {t.qualification && (
                              <span className="sm-qual-text">{t.qualification}</span>
                            )}
                          </div>
                        </td>

                        <td>{renderAssignedClasses(t)}</td>

                        <td>
                          <button
                            type="button"
                            className={`sm-status-btn ${t.isActive ? "enabled" : "disabled"}`}
                            title="Click to toggle account access"
                            onClick={() => toggleStatus(t)}
                          >
                            {t.isActive ? <UserCheck size={12} /> : <UserMinus size={12} />}
                            {t.isActive ? "Enabled" : "Disabled"}
                          </button>
                        </td>

                        <td>
                          <div className="sm-activity">
                            <span
                              className={`sm-activity-status ${presence.online ? "online" : ""}`}
                            >
                              <span className={`sm-dot ${presence.online ? "online" : ""}`} />
                              {presence.online ? "Online" : "Offline"}
                            </span>
                            {presence.lastSeenText && (
                              <span className="sm-activity-time">{presence.lastSeenText}</span>
                            )}
                          </div>
                        </td>

                        <td style={{ textAlign: "right", verticalAlign: "middle" }}>
                          <div className="am-actions-row">
                            <button
                              type="button"
                              className="am-btn-icon"
                              title="Edit Teacher"
                              onClick={() => handleOpenDrawer(t)}
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              type="button"
                              className="am-btn-icon"
                              title="More actions"
                              onClick={(e) => handleOpenRowMenu(e, t)}
                            >
                              <MoreVertical size={15} />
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
            <div className="sm-mobile-list">
              {filteredTeachers.map((t) => {
                const presence = getOnlineStatus(t.user);
                return (
                  <div key={t._id} className="sm-mobile-card">
                    <div className="sm-mobile-top">
                      <div className="sm-teacher-cell" style={{ minWidth: 0, flex: 1 }}>
                        <TeacherAvatar teacher={t} online={presence.online} />
                        <div className="sm-teacher-meta">
                          <span className="sm-teacher-name">{getTeacherFullName(t)}</span>
                          <span className="sm-teacher-contact">
                            {t.employeeId ? `${t.employeeId} · ` : ""}
                            {t.email || t.phone || "No contact info"}
                          </span>
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
                        <button
                          type="button"
                          className={`sm-status-btn ${t.isActive ? "enabled" : "disabled"}`}
                          onClick={() => toggleStatus(t)}
                        >
                          {t.isActive ? "Enabled" : "Disabled"}
                        </button>
                        <button
                          type="button"
                          className="am-btn-icon"
                          title="More actions"
                          onClick={(e) => handleOpenRowMenu(e, t)}
                        >
                          <MoreVertical size={15} />
                        </button>
                      </div>
                    </div>

                    <div className="sm-mobile-row">
                      <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                        <span className="sm-subject-badge">{t.subject || "General"}</span>
                        {t.qualification && (
                          <span className="sm-qual-text">{t.qualification}</span>
                        )}
                      </div>
                      <span className={`sm-activity-status ${presence.online ? "online" : ""}`}>
                        <span className={`sm-dot ${presence.online ? "online" : ""}`} />
                        {presence.online
                          ? "Online"
                          : presence.lastSeenText || "Offline"}
                      </span>
                    </div>

                    {renderAssignedClasses(t)}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* ── Portal More Actions Menu ── */}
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
              onClick={() => {
                const target = openMenu.teacher;
                setOpenMenu(null);
                setProfileTeacher(target);
              }}
            >
              <Eye size={14} />
              View Profile
            </button>
            <button
              type="button"
              className="am-action-item"
              onClick={() => handleOpenDrawer(openMenu.teacher)}
            >
              <Pencil size={14} />
              Edit Details
            </button>
            <button
              type="button"
              className="am-action-item"
              onClick={() => {
                setOpenMenu(null);
                navigate("/admin/credentials");
              }}
            >
              <KeyRound size={14} />
              Manage Access
            </button>
            <button
              type="button"
              className="am-action-item"
              onClick={() => toggleStatus(openMenu.teacher)}
            >
              {openMenu.teacher.isActive ? <UserMinus size={14} /> : <UserCheck size={14} />}
              {openMenu.teacher.isActive ? "Disable Account" : "Enable Account"}
            </button>
            <button
              type="button"
              className="am-action-item danger"
              onClick={() => {
                const target = openMenu.teacher;
                setOpenMenu(null);
                setDeleteTarget(target);
              }}
            >
              <Trash2 size={14} />
              Delete Teacher
            </button>
          </div>,
          document.body
        )}

      {/* ── View Profile Drawer (Read-Only Detail View) ── */}
      {profileTeacher && (
        <div className="am-drawer-backdrop" onClick={() => setProfileTeacher(null)}>
          <div className="am-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="am-drawer-head">
              <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                <TeacherAvatar
                  teacher={profileTeacher}
                  online={getOnlineStatus(profileTeacher.user).online}
                />
                <div>
                  <h2 className="am-drawer-title">{getTeacherFullName(profileTeacher)}</h2>
                  <p className="am-drawer-sub">
                    {profileTeacher.subject || "Faculty Member"}
                    {profileTeacher.qualification ? ` · ${profileTeacher.qualification}` : ""}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="am-btn-icon"
                aria-label="Close drawer"
                onClick={() => setProfileTeacher(null)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="am-drawer-body">
              <div className="sm-detail-grid">
                <div className="sm-detail-box">
                  <div className="sm-detail-label">Employee ID</div>
                  <div className="sm-detail-val" style={{ fontFamily: "monospace", fontWeight: 700 }}>
                    {profileTeacher.employeeId || "Not assigned"}
                  </div>
                </div>
                <div className="sm-detail-box">
                  <div className="sm-detail-label">Account Status</div>
                  <div className="sm-detail-val">
                    {profileTeacher.isActive ? "Enabled" : "Disabled"}
                  </div>
                </div>
                <div className="sm-detail-box">
                  <div className="sm-detail-label">Last Active</div>
                  <div className="sm-detail-val">
                    {getOnlineStatus(profileTeacher.user).online
                      ? "Online now"
                      : getOnlineStatus(profileTeacher.user).lastSeenText || "Offline"}
                  </div>
                </div>
                <div className="sm-detail-box">
                  <div className="sm-detail-label">Blood Group</div>
                  <div className="sm-detail-val">
                    {profileTeacher.bloodGroup || "Not provided"}
                  </div>
                </div>
                <div className="sm-detail-box" style={{ gridColumn: "1 / -1" }}>
                  <div className="sm-detail-label">Email</div>
                  <div className="sm-detail-val" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <Mail size={13} /> {profileTeacher.email || "Not provided"}
                  </div>
                </div>
                <div className="sm-detail-box" style={{ gridColumn: "1 / -1" }}>
                  <div className="sm-detail-label">Phone</div>
                  <div className="sm-detail-val" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <Phone size={13} /> {profileTeacher.phone || "Not provided"}
                  </div>
                </div>
              </div>

              <div className="am-field-group">
                <span className="am-field-label">
                  Assigned Classes ({profileTeacher.assignedClasses?.length || 0})
                </span>
                {profileTeacher.assignedClasses?.length > 0 ? (
                  <div className="sm-class-list">
                    {profileTeacher.assignedClasses.map((cls) => (
                      <span key={cls} className="sm-class-badge">
                        {cls}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                    No classes assigned yet.
                  </span>
                )}
              </div>
            </div>

            <div className="am-drawer-foot" style={{ justifyContent: "space-between" }}>
              <button
                type="button"
                className="am-btn am-btn-soft"
                onClick={() => {
                  setProfileTeacher(null);
                  navigate("/admin/credentials");
                }}
              >
                <KeyRound size={14} />
                Manage Access
              </button>
              <button
                type="button"
                className="am-btn am-btn-primary"
                onClick={() => handleOpenDrawer(profileTeacher)}
              >
                <Pencil size={14} />
                Edit Profile
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Add / Edit Teacher Drawer ── */}
      {drawerOpen && (
        <div
          className="am-drawer-backdrop"
          onClick={() => !isSubmitting && setDrawerOpen(false)}
        >
          <div className="am-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="am-drawer-head">
              <div>
                <h2 className="am-drawer-title">
                  {selectedTeacher ? "Edit Staff Profile" : "Add New Teacher"}
                </h2>
                <p className="am-drawer-sub">
                  {selectedTeacher
                    ? `Update profile for ${getTeacherFullName(selectedTeacher)}`
                    : "Create teacher profile and login credentials"}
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

            <form id="sm-teacher-form" onSubmit={handleSubmit} className="am-drawer-body">
              <div className="sm-form-grid">
                <div className="am-field-group">
                  <span className="am-field-label">First Name</span>
                  <input
                    type="text"
                    className="am-input"
                    placeholder="First name"
                    value={formData.firstName}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, firstName: e.target.value }))
                    }
                  />
                  {errors.firstName && <span className="sm-error-text">{errors.firstName}</span>}
                </div>
                <div className="am-field-group">
                  <span className="am-field-label">Last Name</span>
                  <input
                    type="text"
                    className="am-input"
                    placeholder="Last name"
                    value={formData.lastName}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, lastName: e.target.value }))
                    }
                  />
                  {errors.lastName && <span className="sm-error-text">{errors.lastName}</span>}
                </div>
              </div>

              <div className="sm-form-grid">
                <div className="am-field-group">
                  <span className="am-field-label">Work Email</span>
                  <input
                    type="email"
                    className="am-input"
                    placeholder="teacher@school.com"
                    value={formData.email}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, email: e.target.value }))
                    }
                  />
                  {errors.email && <span className="sm-error-text">{errors.email}</span>}
                </div>
                <div className="am-field-group">
                  <span className="am-field-label">Phone Number</span>
                  <input
                    type="tel"
                    className="am-input"
                    placeholder="10-digit number"
                    value={formData.phone}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, phone: e.target.value }))
                    }
                  />
                  {errors.phone && <span className="sm-error-text">{errors.phone}</span>}
                </div>
              </div>

              <div className="sm-form-grid">
                <div className="am-field-group">
                  <span className="am-field-label">Primary Subject</span>
                  <input
                    type="text"
                    className="am-input"
                    placeholder="e.g. Mathematics"
                    value={formData.subject}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, subject: e.target.value }))
                    }
                  />
                  {errors.subject && <span className="sm-error-text">{errors.subject}</span>}
                </div>
                <div className="am-field-group">
                  <span className="am-field-label">Qualification</span>
                  <input
                    type="text"
                    className="am-input"
                    placeholder="e.g. M.Sc, B.Ed"
                    value={formData.qualification}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, qualification: e.target.value }))
                    }
                  />
                </div>
              </div>

              <div className="am-field-group">
                <span className="am-field-label">Blood Group</span>
                <AcademicSelect
                  value={formData.bloodGroup}
                  onChange={(val) =>
                    setFormData((p) => ({ ...p, bloodGroup: val || "" }))
                  }
                  options={BLOOD_GROUP_OPTIONS}
                  placeholder="Select blood group"
                  searchable={false}
                  ariaLabel="Blood group"
                />
              </div>

              <div className="am-field-group">
                <span className="am-field-label">
                  Assign Classes ({formData.assignedClasses.length} selected)
                </span>
                {classesList.length > 0 ? (
                  <div className="sm-class-grid">
                    {classesList.map((cls) => {
                      const active = formData.assignedClasses.includes(cls.name);
                      return (
                        <button
                          key={cls._id}
                          type="button"
                          className={`sm-class-chip ${active ? "selected" : ""}`}
                          title={`${cls.name}${cls.section ? ` (${cls.section})` : ""}`}
                          onClick={() => handleClassToggle(cls.name)}
                        >
                          {cls.name}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                    No classes found. Create classes first.
                  </span>
                )}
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
                form="sm-teacher-form"
                className="am-btn am-btn-primary"
                disabled={isSubmitting}
              >
                {isSubmitting
                  ? "Saving..."
                  : selectedTeacher
                  ? "Save Changes"
                  : "Register Teacher"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Delete Confirmation Modal ── */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title="Delete Staff Member"
      >
        <div className="space-y-5">
          <div className="am-banner red">
            <AlertTriangle size={18} style={{ flexShrink: 0 }} />
            <div>
              Permanently delete <strong>{getTeacherFullName(deleteTarget)}</strong>? Their login
              credentials will also be removed.
            </div>
          </div>
          <div className="flex justify-end gap-3">
            <Button
              variant="outline"
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={deleting}
              onClick={confirmDeleteTeacher}
            >
              Delete Teacher
            </Button>
          </div>
        </div>
      </Modal>

      {/* ── One-time Credentials Modal ── */}
      <Modal
        isOpen={Boolean(createdCredentials)}
        onClose={() => setCreatedCredentials(null)}
        title="Teacher Account Created"
        maxWidth="md"
        footer={
          <Button onClick={() => setCreatedCredentials(null)}>Done</Button>
        }
      >
        {createdCredentials && (
          <div className="space-y-4">
            <div className="am-banner green">
              <CheckCircle size={17} style={{ flexShrink: 0 }} />
              <span>
                Copy these credentials now and share securely. The temporary password will not be
                shown again.
              </span>
            </div>
            <div className="sm-detail-box">
              <div className="sm-detail-label">Teacher</div>
              <div className="sm-detail-val">{createdCredentials.name}</div>
            </div>
            <div className="sm-detail-box">
              <div className="sm-detail-label">Login Email</div>
              <div className="sm-detail-val" style={{ fontFamily: "monospace" }}>
                {createdCredentials.email}
              </div>
            </div>
            <div className="sm-detail-box">
              <div className="sm-detail-label">Temporary Password</div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.55rem",
                  marginTop: "0.25rem",
                }}
              >
                <span
                  style={{
                    flex: 1,
                    fontFamily: "monospace",
                    fontSize: "0.86rem",
                    fontWeight: 700,
                    wordBreak: "break-all",
                    color: "var(--text-primary)",
                  }}
                >
                  {createdCredentials.password}
                </span>
                <button
                  type="button"
                  className="am-btn am-btn-soft am-btn-sm"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(
                        `Email: ${createdCredentials.email}\nTemporary password: ${createdCredentials.password}`
                      );
                      setCredentialsCopied(true);
                    } catch {
                      showToast("Clipboard failed. Please copy manually.", "error");
                    }
                  }}
                >
                  {credentialsCopied ? <Check size={14} /> : <Copy size={14} />}
                  {credentialsCopied ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
            <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", margin: 0 }}>
              Ask the teacher to change this password after the first login.
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default TeacherManagement;
