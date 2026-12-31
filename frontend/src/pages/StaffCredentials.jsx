import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  KeyRound,
  Search,
  RefreshCw,
  Copy,
  Check,
  Eye,
  EyeOff,
  Users,
  ShieldCheck,
  WifiOff,
  Shield,
  Clock,
  Plus,
} from "lucide-react";
import Button from "../components/ui/Button";
import Modal from "../components/ui/Modal";
import AcademicSelect from "../components/ui/AcademicSelect";
import { useToast } from "../context/ToastContext";
import api from "../services/api";
import "./academicManagement.css";
import "./staffManagement.css";
import "./staffCredentials.css";

const getFullName = (s) =>
  [s?.firstName, s?.lastName].filter(Boolean).join(" ").trim() || "Staff Member";

const getInitials = (s) => {
  const a = s?.firstName?.charAt(0) || "";
  const b = s?.lastName?.charAt(0) || "";
  return (a + b).toUpperCase() || "S";
};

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
  if (!userObj) return { online: false, label: "No Account", lastSeenText: null };
  if (!userObj.isOnline) {
    return {
      online: false,
      label: "Offline",
      lastSeenText: userObj.lastSeen ? getLastSeenText(userObj.lastSeen) : null,
    };
  }
  const threshold = 5 * 60 * 1000;
  const diff = userObj.lastSeen
    ? Date.now() - new Date(userObj.lastSeen).getTime()
    : Infinity;
  if (diff > threshold) {
    return {
      online: false,
      label: "Offline",
      lastSeenText: userObj.lastSeen ? getLastSeenText(userObj.lastSeen) : null,
    };
  }
  return { online: true, label: "Online", lastSeenText: "Active now" };
};

// Cryptographically secure temporary password generator (no Math.random)
const generateSecurePassword = (length = 12) => {
  const lower = "abcdefghjkmnpqrstuvwxyz";
  const upper = "ABCDEFGHJKMNPQRSTUVWXYZ";
  const digits = "23456789";
  const symbols = "!@#$%&*-_";
  const all = lower + upper + digits + symbols;

  const pick = (charset) => {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return charset[arr[0] % charset.length];
  };

  const chars = [pick(lower), pick(upper), pick(digits), pick(symbols)];
  while (chars.length < length) chars.push(pick(all));

  // Fisher-Yates shuffle with CSPRNG
  for (let i = chars.length - 1; i > 0; i--) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    const j = arr[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
};

const formatRole = (role) => {
  if (!role) return "Unlinked";
  return String(role).charAt(0).toUpperCase() + String(role).slice(1).toLowerCase();
};

const StaffCredentials = () => {
  const navigate = useNavigate();
  const { addToast } = useToast();

  const [staff, setStaff] = useState([]);
  const [loading, setLoading] = useState(false);
  const [lastRefreshed, setLastRefreshed] = useState(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all"); // all | active | disabled | unlinked

  // Reset Password Modal
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [selectedTeacher, setSelectedTeacher] = useState(null);
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const fetchStaffCredentials = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await api.get("/admin/staff-credentials");
        if (res.data.success) {
          setStaff(res.data.data || []);
          setLastRefreshed(new Date());
        }
      } catch {
        if (!silent) addToast("Failed to load staff credentials data", "error");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [addToast]
  );

  useEffect(() => {
    fetchStaffCredentials();
    const interval = setInterval(() => fetchStaffCredentials(true), 30_000);
    return () => clearInterval(interval);
  }, [fetchStaffCredentials]);

  // Real-data Summary KPIs
  const summary = useMemo(() => {
    const rolesSet = new Set();
    let activeAccounts = 0;
    let offlineNow = 0;

    staff.forEach((s) => {
      if (s.user) {
        if (s.user.role) rolesSet.add(String(s.user.role).toLowerCase());
        if (s.user.isActive) activeAccounts += 1;
        if (!getOnlineStatus(s.user).online) offlineNow += 1;
      }
    });

    return {
      totalAccounts: staff.length,
      activeAccounts,
      offlineNow,
      accessRoles: rolesSet.size,
      roleList: Array.from(rolesSet).sort(),
    };
  }, [staff]);

  const filteredStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return staff.filter((s) => {
      const isLinked = Boolean(s.user);
      const isActive = isLinked ? Boolean(s.user.isActive) : false;
      const role = isLinked ? String(s.user.role || "").toLowerCase() : "";

      if (roleFilter !== "all" && role !== roleFilter.toLowerCase()) return false;
      if (statusFilter === "active" && !(isLinked && isActive)) return false;
      if (statusFilter === "disabled" && !(isLinked && !isActive)) return false;
      if (statusFilter === "unlinked" && isLinked) return false;

      if (!q) return true;
      const fullName = getFullName(s).toLowerCase();
      const email = String(s.email || s.user?.email || "").toLowerCase();
      const userId = String(s.user?._id || "").toLowerCase();
      const subject = String(s.subject || "").toLowerCase();
      return (
        fullName.includes(q) ||
        email.includes(q) ||
        userId.includes(q) ||
        subject.includes(q)
      );
    });
  }, [staff, searchQuery, roleFilter, statusFilter]);

  const openResetModal = (teacher) => {
    setSelectedTeacher(teacher);
    setNewPassword("");
    setShowPassword(false);
    setIsCopied(false);
    setIsResetModalOpen(true);
  };

  const closeResetModal = () => {
    if (isSaving) return;
    setIsResetModalOpen(false);
    setSelectedTeacher(null);
    setNewPassword("");
    setShowPassword(false);
    setIsCopied(false);
  };

  const handleGeneratePassword = () => {
    setNewPassword(generateSecurePassword(12));
    setIsCopied(false);
  };

  const handleCopyPassword = async () => {
    if (!newPassword) return;
    try {
      await navigator.clipboard.writeText(newPassword);
      setIsCopied(true);
      addToast("Password copied to clipboard", "success");
      setTimeout(() => setIsCopied(false), 2000);
    } catch {
      addToast("Clipboard access denied. Please copy manually.", "error");
    }
  };

  const handleResetPasswordSubmit = async () => {
    if (!selectedTeacher || !newPassword) return;
    if (newPassword.length < 6) {
      addToast("Password must be at least 6 characters", "error");
      return;
    }

    setIsSaving(true);
    try {
      const res = await api.post("/admin/staff-credentials/reset-password", {
        teacherId: selectedTeacher._id,
        newPassword,
      });

      if (res.data.success) {
        addToast(`Credentials updated for ${getFullName(selectedTeacher)}`, "success");
        setNewPassword("");
        setShowPassword(false);
        setIsCopied(false);
        setIsResetModalOpen(false);
        setSelectedTeacher(null);
        fetchStaffCredentials();
      }
    } catch (error) {
      addToast(
        error.response?.data?.message || "Failed to update password",
        "error"
      );
    } finally {
      setIsSaving(false);
    }
  };

  const hasFilters =
    Boolean(searchQuery.trim()) || roleFilter !== "all" || statusFilter !== "all";

  return (
    <div className="cm-page">
      {/* ── 4 Small Summary Cards (100% Real Data, zero duplicate heading) ── */}
      <div className="cm-kpi-grid">
        <div className="cm-kpi-card">
          <div className="cm-kpi-icon indigo">
            <Users size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="cm-kpi-label">Total Accounts</div>
            <div className="cm-kpi-val">{loading ? "—" : summary.totalAccounts}</div>
          </div>
        </div>

        <div className="cm-kpi-card">
          <div className="cm-kpi-icon green">
            <ShieldCheck size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="cm-kpi-label">Active Accounts</div>
            <div className="cm-kpi-val">{loading ? "—" : summary.activeAccounts}</div>
          </div>
        </div>

        <div className="cm-kpi-card">
          <div className="cm-kpi-icon slate">
            <WifiOff size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="cm-kpi-label">Offline Now</div>
            <div className="cm-kpi-val">{loading ? "—" : summary.offlineNow}</div>
          </div>
        </div>

        <div className="cm-kpi-card">
          <div className="cm-kpi-icon blue">
            <Shield size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="cm-kpi-label">Access Roles</div>
            <div className="cm-kpi-val">{loading ? "—" : summary.accessRoles}</div>
          </div>
        </div>
      </div>

      {/* ── Single Clean Surface: Toolbar + Table ── */}
      <div className="cm-surface">
        <div className="cm-toolbar">
          <div className="cm-toolbar-left">
            <div className="cm-search-wrap">
              <Search size={15} className="cm-search-icon" />
              <input
                type="text"
                className="cm-search-input"
                placeholder="Search by name, email or user ID..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="cm-filter-box">
              <AcademicSelect
                value={roleFilter}
                onChange={setRoleFilter}
                searchable={false}
                highlightActive
                options={[
                  { value: "all", label: "All Roles" },
                  ...summary.roleList.map((r) => ({
                    value: r,
                    label: formatRole(r),
                  })),
                ]}
              />
            </div>

            <div className="cm-filter-box">
              <AcademicSelect
                value={statusFilter}
                onChange={setStatusFilter}
                searchable={false}
                highlightActive
                options={[
                  { value: "all", label: "All Statuses" },
                  { value: "active", label: "Active" },
                  { value: "disabled", label: "Disabled" },
                  { value: "unlinked", label: "No Login" },
                ]}
              />
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
            {lastRefreshed && (
              <span className="cm-refresh-time">
                <Clock size={12} />
                {getLastSeenText(lastRefreshed)}
              </span>
            )}
            <button
              type="button"
              className="am-btn-icon"
              title="Refresh live status"
              onClick={() => fetchStaffCredentials()}
            >
              <RefreshCw size={15} />
            </button>
            <button
              type="button"
              className="am-btn am-btn-hero"
              onClick={() => navigate("/teachers")}
            >
              <Plus size={15} />
              Add Staff Account
            </button>
          </div>
        </div>

        {loading ? (
          <div style={{ padding: "1.1rem", display: "flex", flexDirection: "column", gap: "0.65rem" }}>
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
        ) : filteredStaff.length === 0 ? (
          <div className="am-empty">
            <div className="am-empty-icon">
              <KeyRound size={25} />
            </div>
            <h3 className="am-empty-title">No staff accounts found</h3>
            <p className="am-empty-desc">
              {hasFilters
                ? "Try clearing your search or adjusting the role/status filters."
                : "Add staff profiles in Staff Management to manage login credentials here."}
            </p>
            {hasFilters ? (
              <button
                type="button"
                className="am-btn am-btn-soft"
                onClick={() => {
                  setSearchQuery("");
                  setRoleFilter("all");
                  setStatusFilter("all");
                }}
              >
                Clear Filters
              </button>
            ) : (
              <button
                type="button"
                className="am-btn am-btn-primary"
                onClick={() => navigate("/teachers")}
              >
                Go to Staff Management
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="cm-table-wrap">
              <table className="cm-table">
                <thead>
                  <tr>
                    <th>Staff Member</th>
                    <th>User ID / Email</th>
                    <th>Access Role</th>
                    <th>Account Status</th>
                    <th>Last Active</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStaff.map((teacher) => {
                    const isLinked = Boolean(teacher.user);
                    const isActive = isLinked ? Boolean(teacher.user.isActive) : false;
                    const presence = getOnlineStatus(teacher.user);
                    const loginEmail = teacher.email || teacher.user?.email || "";

                    return (
                      <tr key={teacher._id}>
                        <td>
                          <div className="sm-teacher-cell">
                            <div className="sm-avatar-wrap">
                              <div className={`sm-avatar ${isActive ? "" : "inactive"}`}>
                                {getInitials(teacher)}
                              </div>
                              <span
                                className={`sm-presence-dot ${presence.online ? "online" : ""}`}
                              />
                            </div>
                            <div className="sm-teacher-meta">
                              <span
                                className="sm-teacher-name"
                                title={getFullName(teacher)}
                              >
                                {getFullName(teacher)}
                              </span>
                              <span className="sm-teacher-contact">
                                {teacher.subject || "Faculty"}
                              </span>
                            </div>
                          </div>
                        </td>

                        <td>
                          <span className="cm-email-pill" title={loginEmail || "No email"}>
                            {loginEmail || "No email"}
                          </span>
                        </td>

                        <td>
                          <span className={`cm-role-pill ${!isLinked ? "unlinked" : ""}`}>
                            {isLinked ? formatRole(teacher.user.role) : "Unlinked"}
                          </span>
                        </td>

                        <td>
                          {isLinked ? (
                            <span className={`am-pill ${isActive ? "green" : "red"}`}>
                              {isActive ? "Active" : "Disabled"}
                            </span>
                          ) : (
                            <span className="am-pill amber">No Login</span>
                          )}
                        </td>

                        <td>
                          <div className="sm-activity">
                            <span
                              className={`sm-activity-status ${presence.online ? "online" : ""}`}
                            >
                              <span className={`sm-dot ${presence.online ? "online" : ""}`} />
                              {isLinked ? (presence.online ? "Online" : "Offline") : "—"}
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
                              className="am-btn am-btn-accent-soft am-btn-sm"
                              title={isLinked ? "Reset Password" : "Generate Access"}
                              onClick={() => openResetModal(teacher)}
                            >
                              <KeyRound size={13} />
                              {isLinked ? "Reset Password" : "Generate Access"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="cm-mobile-list">
              {filteredStaff.map((teacher) => {
                const isLinked = Boolean(teacher.user);
                const isActive = isLinked ? Boolean(teacher.user.isActive) : false;
                const presence = getOnlineStatus(teacher.user);
                const loginEmail = teacher.email || teacher.user?.email || "";

                return (
                  <div key={teacher._id} className="cm-mobile-card">
                    <div className="sm-mobile-top">
                      <div className="sm-teacher-cell" style={{ minWidth: 0, flex: 1 }}>
                        <div className="sm-avatar-wrap">
                          <div className={`sm-avatar ${isActive ? "" : "inactive"}`}>
                            {getInitials(teacher)}
                          </div>
                          <span
                            className={`sm-presence-dot ${presence.online ? "online" : ""}`}
                          />
                        </div>
                        <div className="sm-teacher-meta">
                          <span className="sm-teacher-name">{getFullName(teacher)}</span>
                          <span className="sm-teacher-contact">
                            {teacher.subject || "Faculty"}
                          </span>
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
                        {isLinked ? (
                          <span className={`am-pill ${isActive ? "green" : "red"}`}>
                            {isActive ? "Active" : "Disabled"}
                          </span>
                        ) : (
                          <span className="am-pill amber">No Login</span>
                        )}
                      </div>
                    </div>

                    <div className="sm-mobile-row">
                      <span className="cm-email-pill" style={{ maxWidth: "100%" }}>
                        {loginEmail || "No email"}
                      </span>
                      <span className={`cm-role-pill ${!isLinked ? "unlinked" : ""}`}>
                        {isLinked ? formatRole(teacher.user.role) : "Unlinked"}
                      </span>
                    </div>

                    <div className="sm-mobile-row">
                      <span className={`sm-activity-status ${presence.online ? "online" : ""}`}>
                        <span className={`sm-dot ${presence.online ? "online" : ""}`} />
                        {isLinked
                          ? presence.online
                            ? "Online"
                            : presence.lastSeenText || "Offline"
                          : "No login account"}
                      </span>
                      <button
                        type="button"
                        className="am-btn am-btn-accent-soft am-btn-sm"
                        onClick={() => openResetModal(teacher)}
                      >
                        <KeyRound size={13} />
                        {isLinked ? "Reset Password" : "Generate Access"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* ── Secure Reset / Generate Password Modal ── */}
      <Modal
        isOpen={isResetModalOpen}
        onClose={closeResetModal}
        title={
          selectedTeacher && !selectedTeacher.user
            ? "Generate Login Access"
            : "Reset Password"
        }
        footer={
          <>
            <Button variant="outline" disabled={isSaving} onClick={closeResetModal}>
              Cancel
            </Button>
            <Button
              onClick={handleResetPasswordSubmit}
              loading={isSaving}
              disabled={!newPassword || isSaving}
            >
              {selectedTeacher && !selectedTeacher.user ? "Create Access" : "Reset Password"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {selectedTeacher && (
            <div className="sm-detail-grid">
              <div className="sm-detail-box">
                <div className="sm-detail-label">Staff Member</div>
                <div className="sm-detail-val">{getFullName(selectedTeacher)}</div>
              </div>
              <div className="sm-detail-box">
                <div className="sm-detail-label">Account Email</div>
                <div className="sm-detail-val" style={{ fontFamily: "monospace", fontSize: "0.78rem" }}>
                  {selectedTeacher.email || selectedTeacher.user?.email || "No email"}
                </div>
              </div>
            </div>
          )}

          <div className="am-field-group">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
              <span className="am-field-label">New Password</span>
              <button
                type="button"
                className="am-btn am-btn-accent-soft am-btn-sm"
                style={{ minHeight: 28, padding: "0.25rem 0.6rem", fontSize: "0.71rem" }}
                onClick={handleGeneratePassword}
              >
                <RefreshCw size={11} />
                Generate Secure Password
              </button>
            </div>
            <div className="cm-pw-wrap">
              <input
                type={showPassword ? "text" : "password"}
                className="cm-pw-input"
                autoComplete="new-password"
                placeholder="Enter or generate password..."
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  setIsCopied(false);
                }}
              />
              <div className="cm-pw-actions">
                <button
                  type="button"
                  className="cm-pw-icon-btn"
                  title={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
                {newPassword && (
                  <button
                    type="button"
                    className="cm-pw-icon-btn"
                    title="Copy password"
                    onClick={handleCopyPassword}
                  >
                    {isCopied ? <Check size={15} /> : <Copy size={15} />}
                  </button>
                )}
              </div>
            </div>
            <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
              Passwords are never stored in browser storage or shown in the table. Share securely and
              ask staff to update it after login.
            </span>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default StaffCredentials;
