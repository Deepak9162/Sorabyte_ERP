import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  KeyRound,
  Search,
  RefreshCw,
  Copy,
  Check,
  Users,
  ShieldCheck,
  ShieldOff,
  Clock,
  Printer,
  Power,
  Sparkles,
  AlertTriangle,
  X,
} from "lucide-react";
import api from "../../services/api";
import { useToast } from "../../context/ToastContext";
import DeepPillSelect from "../../components/ui/DeepPillSelect";
import "../../components/ui/deepPillControls.css";

const formatLastSeen = (val) => {
  if (!val) return "Never";
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return "Never";
  const diffSec = Math.floor((Date.now() - dt.getTime()) / 1000);
  if (diffSec < 60 && diffSec >= 0) return "Just now";
  if (diffSec < 3600 && diffSec >= 0) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400 && diffSec >= 0) return `${Math.floor(diffSec / 3600)}h ago`;
  return dt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

const getStatusBadge = (status) => {
  if (status === "active") {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-500 border border-emerald-500/25">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
        Active
      </span>
    );
  }
  if (status === "locked") {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-500 border border-amber-500/25">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
        Locked
      </span>
    );
  }
  if (status === "disabled") {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-500/15 text-rose-500 border border-rose-500/25">
        <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
        Disabled
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-500/15 text-slate-400 border border-slate-500/25">
      <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
      Not Created
    </span>
  );
};

const StudentAccounts = () => {
  const { addToast } = useToast();

  const [classes, setClasses] = useState([]);
  const [selectedClassId, setSelectedClassId] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const [accounts, setAccounts] = useState([]);
  const [summary, setSummary] = useState({
    total: 0,
    provisioned: 0,
    active: 0,
    disabled: 0,
    notProvisioned: 0,
  });
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);

  // One-time credential modal (supports single OR bulk list!)
  const [credModal, setCredModal] = useState(null);
  const [copiedKey, setCopiedKey] = useState("");

  // Confirm modal for bulk reset
  const [confirmBulkReset, setConfirmBulkReset] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search.trim()), 280);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    api
      .get("/admin/classes")
      .then((res) => {
        const list = Array.isArray(res.data?.data) ? res.data.data : [];
        setClasses(list);
      })
      .catch(() => {
        addToast("Failed to load classes", "error");
      });
  }, [addToast]);

  const fetchAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const params = { limit: 200 };
      if (selectedClassId) params.classId = selectedClassId;
      if (statusFilter) params.accountStatus = statusFilter;
      if (debouncedSearch) params.search = debouncedSearch;

      const res = await api.get("/admin/student-accounts", { params });
      const data = res.data?.data || {};
      setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
      if (data.summary) setSummary(data.summary);
    } catch (err) {
      addToast(err?.response?.data?.message || "Failed to load student accounts", "error");
    } finally {
      setLoading(false);
    }
  }, [selectedClassId, statusFilter, debouncedSearch, addToast]);

  useEffect(() => {
    fetchAccounts();
  }, [fetchAccounts]);

  const classOptions = useMemo(
    () => [
      { value: "", label: "All Classes" },
      ...classes.map((c) => ({
        value: c._id,
        label:
          c.section && !new RegExp(`[-\\s]${c.section}$`, "i").test(c.name || "")
            ? `${c.name} (${c.section})`
            : c.name,
      })),
    ],
    [classes]
  );

  const selectedClassLabel = useMemo(() => {
    const hit = classOptions.find((o) => o.value === selectedClassId);
    return hit ? hit.label : "All Classes";
  }, [classOptions, selectedClassId]);

  const copyText = async (text, key) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(""), 1600);
      addToast("Copied to clipboard", "success");
    } catch {
      addToast("Could not copy automatically", "error");
    }
  };

  const handleProvision = async (row) => {
    setBusyId(row._id);
    try {
      const res = await api.post(`/admin/student-accounts/${row._id}/provision`);
      const payload = res.data?.data;
      setCredModal({
        title: "Student Password Generated",
        subtitle: "Save or share this password now. For security, it will not be shown again.",
        rows: [
          {
            fullName: payload?.student?.fullName || row.fullName,
            className: `${row.className || ""}${row.section ? `-${row.section}` : ""}`,
            rollNumber: row.rollNumber,
            loginId: payload?.credentials?.loginId,
            password: payload?.credentials?.initialPassword,
          },
        ],
      });
      addToast(`Login created for ${row.fullName}`, "success");
      fetchAccounts();
    } catch (err) {
      addToast(err?.response?.data?.message || "Failed to generate password", "error");
    } finally {
      setBusyId("");
    }
  };

  const handleReset = async (row) => {
    setBusyId(row._id);
    try {
      const res = await api.post(`/admin/student-accounts/${row._id}/reset-password`);
      const payload = res.data?.data;
      setCredModal({
        title: "Student Password Reset",
        subtitle: "Previous sessions were immediately revoked. Share the new password securely.",
        rows: [
          {
            fullName: row.fullName,
            className: `${row.className || ""}${row.section ? `-${row.section}` : ""}`,
            rollNumber: row.rollNumber,
            loginId: payload?.credentials?.loginId,
            password: payload?.credentials?.newPassword,
          },
        ],
      });
      addToast(`Password reset for ${row.fullName}`, "success");
      fetchAccounts();
    } catch (err) {
      addToast(err?.response?.data?.message || "Failed to reset password", "error");
    } finally {
      setBusyId("");
    }
  };

  const handleToggleStatus = async (row) => {
    const nextActive = row.accountStatus === "disabled";
    setBusyId(row._id);
    try {
      await api.patch(`/admin/student-accounts/${row._id}/status`, { isActive: nextActive });
      addToast(
        nextActive
          ? `${row.fullName}'s login enabled`
          : `${row.fullName}'s login disabled & logged out`,
        "success"
      );
      fetchAccounts();
    } catch (err) {
      addToast(err?.response?.data?.message || "Failed to update account status", "error");
    } finally {
      setBusyId("");
    }
  };

  const handleBulkProvision = async () => {
    if (!selectedClassId) {
      addToast("Please select a class first", "error");
      return;
    }
    setBulkBusy(true);
    try {
      const res = await api.post("/admin/student-accounts/bulk-provision", {
        classId: selectedClassId,
      });
      const list = res.data?.data?.provisioned || [];
      if (list.length === 0) {
        addToast("All active students in this class already have login accounts", "info");
      } else {
        setCredModal({
          title: `${selectedClassLabel} — Generated Student Passwords`,
          subtitle: `${list.length} new student account(s) created. Print or copy these passwords now — they will not be shown again.`,
          rows: list.map((s) => ({
            fullName: s.fullName,
            className: `${s.className || ""}${s.section ? `-${s.section}` : ""}`,
            rollNumber: s.rollNumber,
            loginId: s.loginId,
            password: s.password,
          })),
        });
        addToast(`Generated ${list.length} student password(s)`, "success");
      }
      fetchAccounts();
    } catch (err) {
      addToast(err?.response?.data?.message || "Bulk generation failed", "error");
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkReset = async () => {
    if (!selectedClassId) return;
    setConfirmBulkReset(false);
    setBulkBusy(true);
    try {
      const res = await api.post("/admin/student-accounts/bulk-reset", {
        classId: selectedClassId,
      });
      const list = res.data?.data?.reset || [];
      if (list.length === 0) {
        addToast("No provisioned active students found in this class", "info");
      } else {
        setCredModal({
          title: `${selectedClassLabel} — Reset Student Passwords`,
          subtitle: `${list.length} student password(s) reset. All previous sessions were revoked. Print or copy now.`,
          rows: list.map((s) => ({
            fullName: s.fullName,
            className: `${s.className || ""}${s.section ? `-${s.section}` : ""}`,
            rollNumber: s.rollNumber,
            loginId: s.loginId,
            password: s.password,
          })),
        });
        addToast(`Reset ${list.length} student password(s)`, "success");
      }
      fetchAccounts();
    } catch (err) {
      addToast(err?.response?.data?.message || "Bulk reset failed", "error");
    } finally {
      setBulkBusy(false);
    }
  };

  const printCredentialsSheet = () => {
    if (!credModal?.rows?.length) return;
    const htmlRows = credModal.rows
      .map(
        (r) => `
        <tr>
          <td>${r.rollNumber || "-"}</td>
          <td><strong>${r.fullName}</strong></td>
          <td>${r.className || "-"}</td>
          <td style="font-family:monospace;font-weight:700">${r.loginId}</td>
          <td style="font-family:monospace;font-weight:700;font-size:14px">${r.password}</td>
        </tr>`
      )
      .join("");
    const w = window.open("", "_blank", "width=800,height=650");
    if (!w) return;
    w.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>${credModal.title}</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 24px; color: #1b1f45; }
            h2 { margin: 0 0 6px; }
            p { margin: 0 0 16px; color: #555; font-size: 12px; }
            table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
            th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
            th { background: #eef1fa; }
          </style>
        </head>
        <body>
          <h2>${credModal.title}</h2>
          <p>${credModal.subtitle}</p>
          <table>
            <thead>
              <tr><th>Roll</th><th>Student Name</th><th>Class</th><th>Login ID (Student ID)</th><th>Password</th></tr>
            </thead>
            <tbody>${htmlRows}</tbody>
          </table>
        </body>
      </html>
    `);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 250);
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white dark:bg-[#1e233a] p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/60 shadow-xs">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight">
              Student Login Accounts
            </h1>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-1">
            Generate or reset short random passwords (5 alphanumeric + 1 special char) class-wise. Students log in using their existing Admission Number.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!selectedClassId || bulkBusy}
            onClick={handleBulkProvision}
            className="px-3.5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
            title={!selectedClassId ? "Select a class first" : "Generate passwords for all unprovisioned students in this class"}
          >
            <Sparkles size={14} />
            Generate Class Passwords
          </button>
          <button
            type="button"
            disabled={!selectedClassId || bulkBusy}
            onClick={() => setConfirmBulkReset(true)}
            className="px-3.5 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 disabled:opacity-45 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
            title={!selectedClassId ? "Select a class first" : "Reset passwords for all provisioned students in this class"}
          >
            <RefreshCw size={14} className={bulkBusy ? "animate-spin" : ""} />
            Reset Class Passwords
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: "Total Students", value: summary.total, icon: Users, color: "text-indigo-500 bg-indigo-500/10" },
          { label: "Active Logins", value: summary.active, icon: ShieldCheck, color: "text-emerald-500 bg-emerald-500/10" },
          { label: "Disabled", value: summary.disabled, icon: ShieldOff, color: "text-rose-500 bg-rose-500/10" },
          { label: "Not Created", value: summary.notProvisioned, icon: Clock, color: "text-amber-500 bg-amber-500/10" },
        ].map((card) => (
          <div
            key={card.label}
            className="bg-white dark:bg-[#1e233a] border border-slate-200/80 dark:border-slate-700/60 rounded-2xl p-3.5 sm:p-4 flex items-center gap-3"
          >
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${card.color}`}>
              <card.icon size={18} />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
                {card.label}
              </div>
              <div className="text-xl font-black text-slate-900 dark:text-white leading-tight">
                {card.value}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-[#1e233a] border border-slate-200/80 dark:border-slate-700/60 rounded-2xl p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <div className="md:col-span-4 min-w-0">
          <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
            Select Class
          </label>
          <DeepPillSelect
            value={selectedClassId}
            onChange={setSelectedClassId}
            placeholder="All Classes"
            ariaLabel="Filter by class"
            className="w-full"
            options={classOptions}
          />
        </div>

        <div className="md:col-span-3 min-w-0">
          <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
            Account Status
          </label>
          <DeepPillSelect
            value={statusFilter}
            onChange={setStatusFilter}
            placeholder="All Statuses"
            ariaLabel="Filter by status"
            className="w-full"
            options={[
              { value: "", label: "All Statuses" },
              { value: "active", label: "Active" },
              { value: "not_provisioned", label: "Not Created" },
              { value: "disabled", label: "Disabled" },
              { value: "locked", label: "Locked" },
            ]}
          />
        </div>

        <div className="md:col-span-5 min-w-0">
          <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
            Search Student
          </label>
          <div className="lfes-dp-search w-full">
            <Search size={15} className="lfes-dp-search-ico" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, Student ID, or Admission No..."
              className="lfes-dp-search-input w-full"
            />
          </div>
        </div>
      </div>

      {/* Registry Table */}
      <div className="bg-white dark:bg-[#1e233a] border border-slate-200/80 dark:border-slate-700/60 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50 dark:bg-[#161a2e] border-b border-slate-200 dark:border-slate-700/60 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-bold">
                <th className="py-3 px-4">Roll</th>
                <th className="py-3 px-4">Student</th>
                <th className="py-3 px-4">Login ID (Admission No)</th>
                <th className="py-3 px-4">Class</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Last Seen</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400 font-semibold">
                    Loading student accounts…
                  </td>
                </tr>
              ) : accounts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400 font-semibold">
                    No students matched the current filter.
                  </td>
                </tr>
              ) : (
                accounts.map((row) => {
                  const isBusy = busyId === row._id;
                  return (
                    <tr key={row._id} className="hover:bg-slate-50/70 dark:hover:bg-white/5 transition-colors">
                      <td className="py-3 px-4 font-bold text-slate-700 dark:text-slate-300">
                        {row.rollNumber || "—"}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 dark:text-white">{row.fullName}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Adm: {row.admissionNumber || "—"}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                        {row.loginId || row.admissionNumber || "—"}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-slate-700 dark:text-slate-300 font-semibold">
                        {row.className}
                        {row.section ? `-${row.section}` : ""}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">{getStatusBadge(row.accountStatus)}</td>
                      <td className="py-3 px-4 whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">
                        {row.hasAccount ? formatLastSeen(row.lastSeen) : "—"}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {!row.hasAccount ? (
                            <button
                              type="button"
                              disabled={isBusy || row.studentStatus !== "Active"}
                              onClick={() => handleProvision(row)}
                              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <KeyRound size={12} />
                              {isBusy ? "..." : "Generate"}
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleReset(row)}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <RefreshCw size={12} className={isBusy ? "animate-spin" : ""} />
                                Reset
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleToggleStatus(row)}
                                title={row.accountStatus === "disabled" ? "Enable Login" : "Disable Login"}
                                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer border ${
                                  row.accountStatus === "disabled"
                                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-500 hover:bg-emerald-500/20"
                                    : "bg-rose-500/10 border-rose-500/30 text-rose-500 hover:bg-rose-500/20"
                                }`}
                              >
                                <Power size={12} />
                                {row.accountStatus === "disabled" ? "Enable" : "Disable"}
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Confirm Bulk Reset Modal */}
      {confirmBulkReset && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#1e233a] border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  Reset All Passwords in {selectedClassLabel}?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  Every provisioned active student in this class will get a brand-new random password and all currently logged-in student sessions will be logged out immediately.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmBulkReset(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-600 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleBulkReset}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Yes, Reset Class
              </button>
            </div>
          </div>
        </div>
      )}

      {/* One-Time Generated Credentials Modal */}
      {credModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-2xl max-h-[88vh] flex flex-col bg-white dark:bg-[#1e233a] border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-700 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                  {credModal.title}
                </h3>
                <p className="text-xs text-amber-600 dark:text-amber-400 font-semibold mt-0.5">
                  {credModal.subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCredModal(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-500 cursor-pointer"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto flex-1">
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-xl">
                <table className="w-full text-xs sm:text-sm border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-[#161a2e] text-[11px] uppercase text-slate-500 dark:text-slate-400 font-bold">
                      <th className="py-2.5 px-3 text-left">Student</th>
                      <th className="py-2.5 px-3 text-left">Login ID</th>
                      <th className="py-2.5 px-3 text-left">Password</th>
                      <th className="py-2.5 px-3 text-right">Copy</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
                    {credModal.rows.map((r) => (
                      <tr key={r.loginId}>
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-900 dark:text-white">{r.fullName}</div>
                          <div className="text-[11px] text-slate-500">{r.className} · Roll {r.rollNumber || "—"}</div>
                        </td>
                        <td className="py-2.5 px-3 font-mono font-bold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                          {r.loginId}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-black text-emerald-600 dark:text-emerald-400 text-sm whitespace-nowrap">
                          {r.password}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              copyText(`Login ID: ${r.loginId}\nPassword: ${r.password}`, r.loginId)
                            }
                            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-white/10 text-xs font-bold inline-flex items-center gap-1 cursor-pointer text-slate-700 dark:text-slate-200"
                          >
                            {copiedKey === r.loginId ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                            {copiedKey === r.loginId ? "Copied" : "Copy"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={printCredentialsSheet}
                className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer size={14} /> Print List
              </button>
              <button
                type="button"
                onClick={() => setCredModal(null)}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default StudentAccounts;
