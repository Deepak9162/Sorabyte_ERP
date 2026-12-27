import React, { useCallback, useEffect, useState } from "react";
import {
  Ban,
  History,
  IdCard,
  Loader2,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import api from "../../services/api";
import { useToast } from "../../context/ToastContext";

const STATUS_BADGE = {
  active: { label: "Active", bg: "#ECFDF5", color: "#065F46", border: "#A7F3D0" },
  revoked: { label: "Revoked", bg: "#FEF2F2", color: "#991B1B", border: "#FECACA" },
  replaced: { label: "Replaced", bg: "#FFFBEB", color: "#92400E", border: "#FDE68A" },
  expired: { label: "Expired", bg: "#FFF7ED", color: "#9A3412", border: "#FED7AA" },
};

function fmtDate(val) {
  if (!val) return "No expiry";
  try {
    return new Date(val).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return "—";
  }
}

export default function IdentityCardManagement() {
  const { addToast } = useToast();
  const [tab, setTab] = useState("student");
  const [classFilter, setClassFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [cards, setCards] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);

  // One-time issued QR modal
  const [issuedResult, setIssuedResult] = useState(null);
  // Audit drawer/modal
  const [auditModal, setAuditModal] = useState({ open: false, card: null, logs: [], loading: false });
  // Confirm revoke / reissue modal
  const [confirmModal, setConfirmModal] = useState({ open: false, type: "", card: null, reason: "" });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [firstCardsRes, subjectsRes] = await Promise.all([
        api.get("/identity/cards", {
          params: { subjectType: tab, status: statusFilter || undefined, page: 1, limit: 100 },
        }),
        tab === "student"
          ? api.get("/students", { params: { limit: 1000 } })
          : api.get("/teachers", { params: { limit: 500 } }),
      ]);

      let allCards = firstCardsRes?.data?.data?.items || [];
      const totalPages = firstCardsRes?.data?.data?.pagination?.pages || 1;
      if (totalPages > 1) {
        const rest = await Promise.all(
          Array.from({ length: Math.min(totalPages - 1, 10) }, (_, idx) =>
            api.get("/identity/cards", {
              params: {
                subjectType: tab,
                status: statusFilter || undefined,
                page: idx + 2,
                limit: 100,
              },
            }),
          ),
        );
        rest.forEach((r) => {
          const items = r?.data?.data?.items || [];
          allCards = allCards.concat(items);
        });
      }

      setCards(allCards);
      const rawList =
        subjectsRes?.data?.data?.students ||
        subjectsRes?.data?.data?.teachers ||
        subjectsRes?.data?.data ||
        subjectsRes?.data?.students ||
        subjectsRes?.data?.teachers ||
        [];
      setSubjects(Array.isArray(rawList) ? rawList : []);
    } catch {
      addToast("Failed to load identity card records", "error");
    } finally {
      setLoading(false);
    }
  }, [tab, statusFilter, addToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const cardBySubjectId = new Map();
  cards.forEach((c) => {
    const key = String(c.subjectId);
    const existing = cardBySubjectId.get(key);
    if (!existing || c.status === "active" || (existing.status !== "active" && new Date(c.createdAt) > new Date(existing.createdAt))) {
      cardBySubjectId.set(key, c);
    }
  });

  const getStudentClassKey = (s) =>
    [s?.className, s?.section].filter(Boolean).join(" - ").trim();

  const classOptions =
    tab === "student"
      ? Array.from(new Set(subjects.map(getStudentClassKey).filter(Boolean))).sort((a, b) =>
          a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }),
        )
      : [];

  const filteredSubjects = subjects.filter((s) => {
    if (tab === "student" && classFilter && getStudentClassKey(s) !== classFilter) {
      return false;
    }
    const card = cardBySubjectId.get(String(s._id));
    if (statusFilter && (!card || card.status !== statusFilter)) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    const name = (s.fullName || `${s.firstName || ""} ${s.lastName || ""}`).toLowerCase();
    const adm = String(s.admissionNumber || s.studentId || s.subject || "").toLowerCase();
    const serial = String(card?.cardNumber || "").toLowerCase();
    return name.includes(q) || adm.includes(q) || serial.includes(q);
  });

  const missingInScopeIds = subjects
    .filter((s) => {
      if (tab === "student" && classFilter && getStudentClassKey(s) !== classFilter) {
        return false;
      }
      const card = cardBySubjectId.get(String(s._id));
      return !card || card.status !== "active";
    })
    .map((s) => s._id);

  const handleIssue = async (subject) => {
    setActionBusy(true);
    try {
      const res = await api.post("/identity/cards", {
        subjectType: tab,
        subjectId: subject._id,
      });
      const payload = res?.data?.data;
      setIssuedResult({
        title: "ID Card Issued — Save QR Now",
        subjectName: subject.fullName || `${subject.firstName || ""} ${subject.lastName || ""}`.trim(),
        card: payload?.card,
        qrDataUrl: payload?.qrDataUrl,
      });
      addToast("Identity card issued securely", "success");
      loadData();
    } catch (err) {
      addToast(err?.response?.data?.message || "Could not issue ID card", "error");
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmAction = async () => {
    const { type, card, reason } = confirmModal;
    if (!card || !reason.trim()) {
      addToast("Please enter a reason before proceeding", "error");
      return;
    }

    setActionBusy(true);
    try {
      if (type === "revoke") {
        await api.post(`/identity/cards/${card._id}/revoke`, { reason: reason.trim() });
        addToast("ID card revoked", "success");
      } else if (type === "reissue") {
        const res = await api.post(`/identity/cards/${card._id}/reissue`, { reason: reason.trim() });
        const payload = res?.data?.data;
        setIssuedResult({
          title: "ID Card Reissued — Old QR Invalidated",
          subjectName: card.cardNumber,
          card: payload?.card,
          qrDataUrl: payload?.qrDataUrl,
        });
        addToast("ID card reissued. Previous QR is now REPLACED.", "success");
      }
      setConfirmModal({ open: false, type: "", card: null, reason: "" });
      loadData();
    } catch (err) {
      addToast(err?.response?.data?.message || "Action failed", "error");
    } finally {
      setActionBusy(false);
    }
  };

  const openAudit = async (card) => {
    setAuditModal({ open: true, card, logs: [], loading: true });
    try {
      const res = await api.get(`/identity/cards/${card._id}/audit`);
      setAuditModal({ open: true, card, logs: res?.data?.data || [], loading: false });
    } catch {
      addToast("Failed to load audit logs", "error");
      setAuditModal((prev) => ({ ...prev, loading: false }));
    }
  };

  const handleBulkIssueMissing = async () => {
    setActionBusy(true);
    try {
      const payload =
        tab === "student" && classFilter
          ? { subjectType: "student", subjectIds: missingInScopeIds }
          : { subjectType: tab };

      if (tab === "student" && classFilter && missingInScopeIds.length === 0) {
        addToast(`All students in ${classFilter} already have active QR cards`, "info");
        setActionBusy(false);
        return;
      }

      const res = await api.post("/identity/cards/bulk-issue", payload);
      const data = res?.data?.data || {};
      addToast(
        `${classFilter ? `${classFilter}: ` : ""}${data.issuedCount || 0} issued, ${data.skippedAlreadyActive || 0} already active`,
        "success",
      );
      loadData();
    } catch (err) {
      addToast(err?.response?.data?.message || "Bulk issue failed", "error");
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="text-rose-900" size={26} />
            Identity Card Management
          </h1>
          <p className="text-sm text-slate-500">
            Issue, reissue, revoke, and audit cryptographically signed Student &amp; Teacher QR ID cards.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={actionBusy}
            onClick={handleBulkIssueMissing}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-rose-900 text-white text-sm font-semibold hover:bg-rose-800 disabled:opacity-50"
          >
            <Plus size={15} />
            {tab === "student" && classFilter
              ? `Issue Class ${classFilter} (${missingInScopeIds.length})`
              : `Issue All Missing (${tab === "student" ? "Students" : "Teachers"})`}
          </button>

          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
        </div>
      </div>

      {/* Tabs + Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center gap-3 justify-between">
        <div className="inline-flex rounded-lg bg-slate-100 p-1">
          {["student", "teacher"].map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setTab(key);
                setClassFilter("");
              }}
              className={`px-4 py-1.5 rounded-md text-sm font-semibold transition ${
                tab === key ? "bg-rose-900 text-white shadow-sm" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {key === "student" ? "Student ID Cards" : "Teacher ID Cards"}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              id="idcard-search"
              name="search"
              aria-label="Search identity cards"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, ID, serial..."
              className="pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-200 w-full sm:w-64"
            />
          </div>

          {tab === "student" && (
            <select
              id="idcard-class-filter"
              name="classFilter"
              aria-label="Filter by class"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-rose-200"
            >
              <option value="">All Classes</option>
              {classOptions.map((cls) => (
                <option key={cls} value={cls}>
                  {cls}
                </option>
              ))}
            </select>
          )}

          <select
            id="idcard-status-filter"
            name="statusFilter"
            aria-label="Filter by card status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-rose-200"
          >
            <option value="">All Statuses</option>
            <option value="active">Active</option>
            <option value="revoked">Revoked</option>
            <option value="replaced">Replaced</option>
            <option value="expired">Expired</option>
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-12 flex items-center justify-center gap-2 text-slate-500 text-sm">
            <Loader2 size={18} className="animate-spin" /> Loading records...
          </div>
        ) : filteredSubjects.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-sm">No matching records found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs uppercase">
                <tr>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">{tab === "student" ? "Class / Adm." : "Subject"}</th>
                  <th className="px-4 py-3">Card Serial</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Valid Until</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSubjects.map((s) => {
                  const card = cardBySubjectId.get(String(s._id));
                  const badge = card ? STATUS_BADGE[card.status] || STATUS_BADGE.active : null;
                  const displayName = s.fullName || `${s.firstName || ""} ${s.lastName || ""}`.trim() || "—";
                  const meta =
                    tab === "student"
                      ? `${s.className || ""} ${s.section ? `- ${s.section}` : ""} · ${s.admissionNumber || s.studentId || "—"}`
                      : s.subject || "—";

                  return (
                    <tr key={s._id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3 font-semibold text-slate-900">{displayName}</td>
                      <td className="px-4 py-3 text-slate-600">{meta}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">{card?.cardNumber || "Not issued"}</td>
                      <td className="px-4 py-3">
                        {badge ? (
                          <span
                            className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold border"
                            style={{ background: badge.bg, color: badge.color, borderColor: badge.border }}
                          >
                            {badge.label} (v{card.tokenVersion})
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">Unissued</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{card ? fmtDate(card.expiresAt) : "—"}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          {!card || card.status !== "active" ? (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => handleIssue(s)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-rose-900 text-white text-xs font-semibold hover:bg-rose-800 disabled:opacity-50"
                            >
                              <Plus size={13} /> Issue
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => setConfirmModal({ open: true, type: "reissue", card, reason: "" })}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-amber-300 bg-amber-50 text-amber-800 text-xs font-semibold hover:bg-amber-100"
                              >
                                <RefreshCw size={12} /> Reissue
                              </button>
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => setConfirmModal({ open: true, type: "revoke", card, reason: "" })}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100"
                              >
                                <Ban size={12} /> Revoke
                              </button>
                            </>
                          )}
                          {card && (
                            <button
                              type="button"
                              onClick={() => openAudit(card)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
                            >
                              <History size={12} /> Audit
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
        )}
      </div>

      {/* One-time QR Modal */}
      {issuedResult && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
                  <QrCode size={18} className="text-rose-900" />
                  {issuedResult.title}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">{issuedResult.subjectName}</p>
              </div>
              <button type="button" onClick={() => setIssuedResult(null)} className="text-slate-400 hover:text-slate-700">
                <X size={18} />
              </button>
            </div>

            {issuedResult.qrDataUrl && (
              <div className="flex justify-center bg-amber-50/40 p-4 rounded-xl border border-amber-200">
                <img src={issuedResult.qrDataUrl} alt="Server-issued QR code" className="w-48 h-48 object-contain" />
              </div>
            )}

            <div className="text-xs text-slate-600 bg-slate-50 rounded-lg p-3 space-y-1">
              <div><strong>Card Serial:</strong> {issuedResult.card?.cardNumber}</div>
              <div><strong>Version:</strong> v{issuedResult.card?.tokenVersion}</div>
              <div className="text-amber-800 font-semibold pt-1">
                Security notice: For security, the raw token is shown once and never stored. Print or save this QR now.
              </div>
            </div>

            <div className="flex gap-2">
              {issuedResult.qrDataUrl && (
                <a
                  href={issuedResult.qrDataUrl}
                  download={`Sorabyte_QR_${issuedResult.card?.cardNumber || "card"}.png`}
                  className="flex-1 text-center px-3 py-2 rounded-lg bg-rose-900 text-white text-xs font-semibold hover:bg-rose-800"
                >
                  Download QR PNG
                </a>
              )}
              <button
                type="button"
                onClick={() => setIssuedResult(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Reissue / Revoke Modal */}
      {confirmModal.open && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <IdCard size={18} className="text-rose-900" />
              {confirmModal.type === "revoke" ? "Revoke ID Card" : "Reissue ID Card"}
            </h2>
            <p className="text-xs text-slate-600">
              {confirmModal.type === "revoke"
                ? `Card ${confirmModal.card?.cardNumber} will be permanently invalidated immediately.`
                : `Card ${confirmModal.card?.cardNumber} will be marked REPLACED and a brand-new QR token will be issued.`}
            </p>
            <textarea
              rows={3}
              value={confirmModal.reason}
              onChange={(e) => setConfirmModal((prev) => ({ ...prev, reason: e.target.value }))}
              placeholder="Enter reason (required for security audit log)..."
              className="w-full border border-slate-200 rounded-lg p-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-rose-200"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmModal({ open: false, type: "", card: null, reason: "" })}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={handleConfirmAction}
                className="px-4 py-2 rounded-lg bg-rose-900 text-white text-xs font-semibold hover:bg-rose-800 disabled:opacity-50"
              >
                Confirm {confirmModal.type === "revoke" ? "Revocation" : "Reissue"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Audit Log Modal */}
      {auditModal.open && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 shadow-2xl space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                Audit Log · {auditModal.card?.cardNumber}
              </h2>
              <button
                type="button"
                onClick={() => setAuditModal({ open: false, card: null, logs: [], loading: false })}
                className="text-slate-400 hover:text-slate-700"
              >
                <X size={18} />
              </button>
            </div>
            <div className="overflow-y-auto space-y-2 pr-1">
              {auditModal.loading ? (
                <div className="py-8 text-center text-sm text-slate-500">Loading audit events...</div>
              ) : auditModal.logs.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-500">No audit events recorded yet.</div>
              ) : (
                auditModal.logs.map((log) => (
                  <div key={log._id} className="border border-slate-200 rounded-lg p-3 text-xs space-y-1">
                    <div className="flex justify-between font-bold text-slate-800">
                      <span>{log.eventType}</span>
                      <span className="text-slate-500 font-normal">
                        {new Date(log.createdAt).toLocaleString("en-IN")}
                      </span>
                    </div>
                    {log.reason && <div className="text-slate-600">{log.reason}</div>}
                    {log.tokenHashPrefix && (
                      <div className="font-mono text-[11px] text-slate-400">hash:{log.tokenHashPrefix}…</div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
