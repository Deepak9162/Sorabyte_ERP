import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Ban,
  Check,
  ChevronDown,
  Download,
  History,
  IdCard,
  Loader2,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Scissors,
  Search,
  ShieldCheck,
  X,
  ZoomIn,
} from "lucide-react";
import api from "../../services/api";
import { useToast } from "../../context/ToastContext";
import { normalizeImageUrl, resolveStudentPhotoUrl } from "../../utils/imageUtils";
import {
  StaffIdCardCR80,
  StudentIdCardCR80,
} from "../../components/id-cards/ApprovedIdCard";
import {
  exportBulkCardsPdf,
  exportSingleCardPdf,
  exportSingleCardPng,
  formatSchoolLocation,
  printCardElements,
} from "../../utils/idCardExport";
import "../../components/id-cards/idCardApproved.css";

const STATUS_BADGE = {
  active: { label: "Active", cls: "lfes-idm-pill--active" },
  revoked: { label: "Revoked", cls: "lfes-idm-pill--revoked" },
  replaced: { label: "Replaced", cls: "lfes-idm-pill--replaced" },
  expired: { label: "Expired", cls: "lfes-idm-pill--expired" },
};

function fmtDate(val) {
  if (!val) return "March 2027";
  try {
    return new Date(val).toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return "—";
  }
}

function getDisplayName(subject) {
  if (!subject) return "—";
  return (
    subject.fullName ||
    `${subject.firstName || ""} ${subject.lastName || ""}`.trim() ||
    "—"
  );
}

function getInitials(name) {
  return (
    String(name || "?")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0])
      .join("")
      .toUpperCase() || "?"
  );
}

const IdmFilterPill = ({
  prefix,
  value,
  options,
  onChange,
  isFiltered = false,
  ariaLabel,
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDocDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const activeOpt = options.find((opt) => opt.value === value) || options[0];

  return (
    <div className="lfes-idm-dd" ref={wrapRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={`lfes-idm-dd-trigger ${open ? "is-open" : ""} ${isFiltered ? "is-filtered" : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel || prefix}
      >
        <span className="lfes-idm-dd-prefix">{prefix}:</span>
        <span className="lfes-idm-dd-val">{activeOpt?.label}</span>
        <ChevronDown size={14} className="lfes-idm-dd-caret" />
      </button>

      {open && (
        <div className="lfes-idm-dd-menu" role="listbox">
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`lfes-idm-dd-opt ${selected ? "is-selected" : ""}`}
              >
                <span>{opt.label}</span>
                {selected && <Check size={14} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

import { useUrlTab } from "../../hooks/useUrlState";

export default function IdentityCardManagement() {
  const { addToast } = useToast();
  const [tab, setTab] = useUrlTab("tab", "student", ["student", "teacher"]);
  const [classFilter, setClassFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [cards, setCards] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);

  // Preview + CR80 Controls
  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [qrCache, setQrCache] = useState({});
  const [showSlotGuide, setShowSlotGuide] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState("");
  const [schoolInfo, setSchoolInfo] = useState({});

  useEffect(() => {
    let active = true;
    api
      .get("/settings/institute-profile")
      .then((res) => {
        if (!active || !res?.data?.data) return;
        const data = res.data.data;
        setSchoolInfo({
          schoolName: data.schoolName || undefined,
          city: data.address ? formatSchoolLocation(data.address) : undefined,
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Multi-select checkboxes for A4 9-Up bulk export / print
  const [checkedIds, setCheckedIds] = useState([]);
  const [bulkRenderItems, setBulkRenderItems] = useState([]);
  const bulkStageRef = useRef(null);

  // Modals (preserved existing QR verification workflows)
  const [issuedResult, setIssuedResult] = useState(null);
  const [auditModal, setAuditModal] = useState({
    open: false,
    card: null,
    logs: [],
    loading: false,
  });
  const [confirmModal, setConfirmModal] = useState({
    open: false,
    type: "",
    card: null,
    reason: "",
  });

  const apiHost = api.defaults.baseURL
    ? api.defaults.baseURL.replace(/\/api\/?$/, "")
    : "";

  const getPhotoUrl = useCallback(
    (subject) => {
      if (!subject) return "";
      if (tab === "student") {
        return resolveStudentPhotoUrl(subject, apiHost) || "";
      }
      const raw = subject.photo || "";
      if (!raw) return "";
      const norm = normalizeImageUrl(raw);
      if (!norm) return "";
      if (/^(https?:|data:|blob:)/i.test(norm)) return norm;
      return apiHost ? `${apiHost}${norm}` : norm;
    },
    [tab, apiHost],
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [firstCardsRes, subjectsRes] = await Promise.all([
        api.get("/identity/cards", {
          params: {
            subjectType: tab,
            status: statusFilter || undefined,
            page: 1,
            limit: 100,
          },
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
      const normalized = Array.isArray(rawList) ? rawList : [];
      setSubjects(normalized);
      setSelectedSubjectId((prev) => {
        if (prev && normalized.some((s) => String(s._id) === prev)) return prev;
        return normalized[0]?._id ? String(normalized[0]._id) : "";
      });
    } catch {
      addToast("Failed to load identity card records", "error");
    } finally {
      setLoading(false);
    }
  }, [tab, statusFilter, addToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Build map of latest/active card per subjectId
  const cardBySubjectId = useMemo(() => {
    const map = new Map();
    cards.forEach((c) => {
      const key = String(c.subjectId);
      const existing = map.get(key);
      if (
        !existing ||
        c.status === "active" ||
        (existing.status !== "active" &&
          new Date(c.createdAt) > new Date(existing.createdAt))
      ) {
        map.set(key, c);
      }
    });
    return map;
  }, [cards]);

  const getStudentClassKey = (s) =>
    [s?.className, s?.section].filter(Boolean).join(" - ").trim();

  const classOptions = useMemo(
    () =>
      tab === "student"
        ? Array.from(
            new Set(subjects.map(getStudentClassKey).filter(Boolean)),
          ).sort((a, b) =>
            a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }),
          )
        : [],
    [tab, subjects],
  );

  const filteredSubjects = useMemo(
    () =>
      subjects.filter((s) => {
        if (
          tab === "student" &&
          classFilter &&
          getStudentClassKey(s) !== classFilter
        ) {
          return false;
        }
        const card = cardBySubjectId.get(String(s._id));
        if (statusFilter && (!card || card.status !== statusFilter)) return false;
        if (!search.trim()) return true;
        const q = search.trim().toLowerCase();
        const name = getDisplayName(s).toLowerCase();
        const adm = String(
          s.admissionNumber || s.studentId || s.employeeId || s.subject || "",
        ).toLowerCase();
        const serial = String(card?.cardNumber || "").toLowerCase();
        return name.includes(q) || adm.includes(q) || serial.includes(q);
      }),
    [subjects, tab, classFilter, cardBySubjectId, statusFilter, search],
  );

  const missingInScopeIds = useMemo(
    () =>
      subjects
        .filter((s) => {
          if (
            tab === "student" &&
            classFilter &&
            getStudentClassKey(s) !== classFilter
          ) {
            return false;
          }
          const card = cardBySubjectId.get(String(s._id));
          return !card || card.status !== "active";
        })
        .map((s) => s._id),
    [subjects, tab, classFilter, cardBySubjectId],
  );

  const previewSubject = useMemo(
    () =>
      filteredSubjects.find((s) => String(s._id) === selectedSubjectId) ||
      subjects.find((s) => String(s._id) === selectedSubjectId) ||
      filteredSubjects[0] ||
      null,
    [filteredSubjects, subjects, selectedSubjectId],
  );

  const previewCard = previewSubject
    ? cardBySubjectId.get(String(previewSubject._id)) || null
    : null;

  const previewQrKey = previewSubject ? `${tab}:${previewSubject._id}` : "";
  const previewQrUrl = previewQrKey ? qrCache[previewQrKey] || "" : "";

  // Automatically fetch existing server-issued active QR PNG for the previewed card
  useEffect(() => {
    if (
      !previewSubject ||
      !previewCard ||
      previewCard.status !== "active" ||
      qrCache[previewQrKey]
    ) {
      return undefined;
    }

    let cancelled = false;
    const fetchActiveQr = async () => {
      try {
        const res = await api.get("/identity/cards/active-qr", {
          params: { subjectType: tab, subjectId: previewSubject._id },
        });
        const qrDataUrl = res?.data?.data?.qrDataUrl || "";
        if (!cancelled && qrDataUrl) {
          setQrCache((prev) => ({ ...prev, [previewQrKey]: qrDataUrl }));
        }
      } catch {
        // Leave pending indicator cleanly when QR is unavailable
      }
    };
    fetchActiveQr();
    return () => {
      cancelled = true;
    };
  }, [previewSubject, previewCard, previewQrKey, qrCache, tab]);

  const handleIssue = async (subject) => {
    setActionBusy(true);
    try {
      const res = await api.post("/identity/cards", {
        subjectType: tab,
        subjectId: subject._id,
      });
      const payload = res?.data?.data;
      const cacheKey = `${tab}:${subject._id}`;
      if (payload?.qrDataUrl) {
        setQrCache((prev) => ({ ...prev, [cacheKey]: payload.qrDataUrl }));
      }
      setSelectedSubjectId(String(subject._id));
      setIssuedResult({
        title: "ID Card Issued — Save QR Now",
        subjectName: getDisplayName(subject),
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
      const cacheKey = `${tab}:${card.subjectId}`;
      if (type === "revoke") {
        await api.post(`/identity/cards/${card._id}/revoke`, {
          reason: reason.trim(),
        });
        setQrCache((prev) => {
          const next = { ...prev };
          delete next[cacheKey];
          return next;
        });
        addToast("ID card revoked", "success");
      } else if (type === "reissue") {
        const res = await api.post(`/identity/cards/${card._id}/reissue`, {
          reason: reason.trim(),
        });
        const payload = res?.data?.data;
        if (payload?.qrDataUrl) {
          setQrCache((prev) => ({ ...prev, [cacheKey]: payload.qrDataUrl }));
        }
        setSelectedSubjectId(String(card.subjectId));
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
      setAuditModal({
        open: true,
        card,
        logs: res?.data?.data || [],
        loading: false,
      });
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
        addToast(
          `All students in ${classFilter} already have active QR cards`,
          "info",
        );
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

  const handleSinglePngDownload = async () => {
    if (!previewSubject) return;
    const node = document.getElementById("lfes-active-id-card-preview");
    if (!node) return;
    setExporting(true);
    try {
      const safeName = getDisplayName(previewSubject).replace(/[^a-z0-9]+/gi, "_");
      const prefix = tab === "student" ? "LFES_Student_ID" : "LFES_Staff_ID";
      await exportSingleCardPng(node, `${prefix}_${safeName}.png`);
      addToast("ID Card PNG downloaded!", "success");
    } catch (err) {
      console.error(err);
      addToast("Unable to export ID Card PNG. Please try again.", "error");
    } finally {
      setExporting(false);
    }
  };

  const handleSinglePdfDownload = async () => {
    if (!previewSubject) return;
    const node = document.getElementById("lfes-active-id-card-preview");
    if (!node) return;
    setExporting(true);
    try {
      const safeName = getDisplayName(previewSubject).replace(/[^a-z0-9]+/gi, "_");
      const prefix = tab === "student" ? "LFES_Student_ID" : "LFES_Staff_ID";
      await exportSingleCardPdf(node, `${prefix}_${safeName}.pdf`);
      addToast("CR80 ID Card PDF downloaded!", "success");
    } catch (err) {
      console.error(err);
      addToast("Unable to export ID Card PDF. Please try again.", "error");
    } finally {
      setExporting(false);
    }
  };

  const handleSinglePrint = async () => {
    const node = document.getElementById("lfes-active-id-card-preview");
    if (!node) return;
    setExporting(true);
    try {
      await printCardElements([node], "single");
    } catch (err) {
      console.error(err);
      addToast("Unable to prepare card for printing.", "error");
    } finally {
      setExporting(false);
    }
  };

  const toggleAllFiltered = () => {
    const filteredIds = filteredSubjects.map((s) => String(s._id));
    const allSelected =
      filteredIds.length > 0 && filteredIds.every((id) => checkedIds.includes(id));
    if (allSelected) {
      setCheckedIds((prev) => prev.filter((id) => !filteredIds.includes(id)));
    } else {
      setCheckedIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
    }
  };

  const toggleRowCheck = (id) => {
    const str = String(id);
    setCheckedIds((prev) =>
      prev.includes(str) ? prev.filter((x) => x !== str) : [...prev, str],
    );
  };

  const prepareAndRunBulk = async (actionType) => {
    const selectedList = subjects.filter((s) =>
      checkedIds.includes(String(s._id)),
    );
    if (selectedList.length === 0) {
      addToast("Select at least one record first.", "warning");
      return;
    }

    setExporting(true);
    setExportProgress(`Preparing ${selectedList.length} card(s)...`);
    try {
      let qrMap = {};
      try {
        const res = await api.post("/identity/cards/batch-qr", {
          subjectType: tab,
          subjectIds: selectedList.map((s) => s._id),
        });
        qrMap = res?.data?.data?.qrMap || {};
      } catch {
        // Proceed with cached QRs or QR Pending state
      }

      const items = selectedList.map((subject) => {
        const sid = String(subject._id);
        return {
          subject,
          card: cardBySubjectId.get(sid) || null,
          qrDataUrl: qrMap[sid] || qrCache[`${tab}:${sid}`] || "",
        };
      });

      setBulkRenderItems(items);
      // Wait for React paint + images inside offscreen export stage
      await new Promise((r) => setTimeout(r, 350));

      const stage = bulkStageRef.current;
      const nodes = stage
        ? Array.from(stage.querySelectorAll(".lfes-id-card"))
        : [];

      if (actionType === "pdf") {
        await exportBulkCardsPdf(
          nodes,
          `LFES_${tab === "student" ? "Student" : "Staff"}_IDs_A4_${Date.now()}.pdf`,
          (done, total) => setExportProgress(`Rendering ${done} / ${total}...`),
        );
        addToast(`${items.length} ID cards exported to A4 9-Up PDF!`, "success");
      } else {
        await printCardElements(nodes, "bulk");
      }
    } catch (err) {
      console.error(err);
      addToast("Bulk ID card export failed.", "error");
    } finally {
      setBulkRenderItems([]);
      setExportProgress("");
      setExporting(false);
    }
  };

  const renderCardNode = (subject, card, qrUrl, nodeId, allowGuide, cardScale = 1) => {
    const photoUrl = getPhotoUrl(subject);
    if (tab === "student") {
      return (
        <StudentIdCardCR80
          id={nodeId}
          name={getDisplayName(subject)}
          className={subject.className || ""}
          section={subject.section || ""}
          rollNumber={subject.rollNumber || ""}
          studentId={subject.studentId || subject.admissionNumber || ""}
          admissionNumber={subject.admissionNumber || subject.studentId || ""}
          fatherName={subject.fatherName || ""}
          motherName={subject.motherName || ""}
          dob={subject.dob}
          bloodGroup={subject.bloodGroup || ""}
          phone={subject.phone || subject.emergencyContact || ""}
          address={subject.address || ""}
          photoUrl={photoUrl}
          qrDataUrl={qrUrl}
          {...schoolInfo}
          showSlotGuide={allowGuide}
          width={256}
          scale={cardScale}
        />
      );
    }
    return (
      <StaffIdCardCR80
        id={nodeId}
        name={getDisplayName(subject)}
        designation={subject.subject || "FACULTY"}
        employeeId={subject.employeeId || card?.cardNumber || subject.staffId || ""}
        bloodGroup={subject.bloodGroup || ""}
        joiningDate={subject.joiningDate || subject.createdAt}
        contact={subject.phone || ""}
        validUntil={card?.expiresAt || null}
        photoUrl={photoUrl}
        qrDataUrl={qrUrl}
        {...schoolInfo}
        showSlotGuide={allowGuide}
        width={256}
        scale={cardScale}
      />
    );
  };

  const allFilteredChecked =
    filteredSubjects.length > 0 &&
    filteredSubjects.every((s) => checkedIds.includes(String(s._id)));

  return (
    <div className="lfes-idm-page">
      {/* Top Actions with subtle summary */}
      <div className="lfes-idm-header">
        <div className="lfes-idm-head-summary">
          <p className="lfes-idm-head-sub">
            Issue, preview, print and verify student &amp; staff identity cards
          </p>
          <span className="lfes-idm-count-chip">
            {filteredSubjects.length} {tab === "student" ? "Students" : "Staff"}
          </span>
        </div>

        <div className="lfes-idm-head-actions">
          <button
            type="button"
            disabled={actionBusy || exporting}
            onClick={handleBulkIssueMissing}
            className="lfes-idm-btn lfes-idm-btn--primary"
          >
            <Plus size={15} />
            <span>
              {tab === "student" && classFilter
                ? `Issue ${classFilter} (${missingInScopeIds.length})`
                : `Issue All Missing (${tab === "student" ? "Students" : "Staff"})`}
            </span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={loadData}
            className="lfes-idm-btn lfes-idm-btn--soft"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Toolbar */}
      <div className="lfes-idm-toolbar">
        <div className="lfes-idm-tabs" role="tablist" aria-label="ID card type">
          {[
            { key: "student", label: "Student ID Cards" },
            { key: "teacher", label: "Staff ID Cards" },
          ].map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={tab === item.key}
              onClick={() => {
                setTab(item.key);
                setClassFilter("");
                setCheckedIds([]);
                setSelectedSubjectId("");
              }}
              className={`lfes-idm-tab ${tab === item.key ? "is-active" : ""}`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="lfes-idm-filters">
          <div className="lfes-idm-search-wrap">
            <Search size={15} className="lfes-idm-search-ico" />
            <input
              id="idcard-search"
              name="search"
              aria-label="Search identity cards"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, ID, serial..."
              className="lfes-idm-input"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="lfes-idm-search-clear"
                aria-label="Clear search"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {tab === "student" && (
            <IdmFilterPill
              prefix="Class"
              value={classFilter}
              isFiltered={Boolean(classFilter)}
              ariaLabel="Filter by class"
              onChange={setClassFilter}
              options={[
                { value: "", label: "All Classes" },
                ...classOptions.map((cls) => ({ value: cls, label: cls })),
              ]}
            />
          )}

          <IdmFilterPill
            prefix="Status"
            value={statusFilter}
            isFiltered={Boolean(statusFilter)}
            ariaLabel="Filter by card status"
            onChange={setStatusFilter}
            options={[
              { value: "", label: "All Statuses" },
              { value: "active", label: "Active" },
              { value: "revoked", label: "Revoked" },
              { value: "replaced", label: "Replaced" },
              { value: "expired", label: "Expired" },
            ]}
          />
        </div>
      </div>

      {/* Bulk Selection Bar */}
      {checkedIds.length > 0 && (
        <div className="lfes-idm-bulk-bar">
          <span>
            {checkedIds.length} {tab === "student" ? "student" : "staff"} card(s) selected
            {exportProgress ? ` · ${exportProgress}` : ""}
          </span>
          <div className="lfes-idm-head-actions">
            <button
              type="button"
              disabled={exporting}
              onClick={() => prepareAndRunBulk("pdf")}
              className="lfes-idm-btn lfes-idm-btn--primary lfes-idm-btn--sm"
            >
              {exporting ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
              <span>Download A4 9-Up PDF</span>
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => prepareAndRunBulk("print")}
              className="lfes-idm-btn lfes-idm-btn--soft lfes-idm-btn--sm"
            >
              <Printer size={13} />
              <span>Print Selected</span>
            </button>
            <button
              type="button"
              onClick={() => setCheckedIds([])}
              className="lfes-idm-btn lfes-idm-btn--soft lfes-idm-btn--sm"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* 2-Column Workspace */}
      <div className="lfes-idm-workspace">
        {/* Left Directory Table */}
        <div className="lfes-idm-card-panel">
          {loading ? (
            <div style={{ padding: 48, display: "flex", justifyContent: "center", alignItems: "center", gap: 8, color: "var(--text-secondary)", fontSize: 13 }}>
              <Loader2 size={18} className="animate-spin" /> Loading records...
            </div>
          ) : filteredSubjects.length === 0 ? (
            <div style={{ padding: 48, textAlign: "center", color: "var(--text-secondary)", fontSize: 13 }}>
              No matching records found.
            </div>
          ) : (
            <div className="lfes-idm-table-wrap">
              <table className="lfes-idm-table">
                <thead>
                  <tr>
                    <th style={{ width: 34 }}>
                      <input
                        type="checkbox"
                        aria-label="Select all filtered records"
                        checked={allFilteredChecked}
                        onChange={toggleAllFiltered}
                      />
                    </th>
                    <th>Person</th>
                    <th>{tab === "student" ? "Class / Adm." : "Subject"}</th>
                    <th>QR Status</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSubjects.map((s) => {
                    const sid = String(s._id);
                    const card = cardBySubjectId.get(sid);
                    const badge = card ? STATUS_BADGE[card.status] || STATUS_BADGE.active : null;
                    const displayName = getDisplayName(s);
                    const photoUrl = getPhotoUrl(s);
                    const meta =
                      tab === "student"
                        ? `${s.className || ""}${s.section ? ` - ${s.section}` : ""} · ${s.admissionNumber || s.studentId || "—"}`
                        : `${s.employeeId ? `${s.employeeId} · ` : ""}${s.subject || "—"}`;

                    return (
                      <tr
                        key={sid}
                        className={previewSubject && String(previewSubject._id) === sid ? "is-selected" : ""}
                        onClick={() => setSelectedSubjectId(sid)}
                      >
                        <td onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={`Select ${displayName}`}
                            checked={checkedIds.includes(sid)}
                            onChange={() => toggleRowCheck(sid)}
                          />
                        </td>
                        <td>
                          <div className="lfes-idm-person-cell">
                            {photoUrl ? (
                              <img
                                src={photoUrl}
                                alt={displayName}
                                className="lfes-idm-thumb"
                                referrerPolicy="no-referrer"
                                crossOrigin="anonymous"
                              />
                            ) : (
                              <span className="lfes-idm-thumb-fallback">
                                {getInitials(displayName)}
                              </span>
                            )}
                            <div>
                              <div className="lfes-idm-person-name">{displayName}</div>
                              <div className="lfes-idm-person-meta">
                                {card?.cardNumber || "Unissued"}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="lfes-idm-person-meta">{meta}</td>
                        <td>
                          {badge ? (
                            <span className={`lfes-idm-pill ${badge.cls}`}>
                              {badge.label} v{card.tokenVersion}
                            </span>
                          ) : (
                            <span className="lfes-idm-pill lfes-idm-pill--unissued">
                              Not Issued
                            </span>
                          )}
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          <div style={{ display: "flex", justifyContent: "flex-end", gap: 6, flexWrap: "nowrap" }}>
                            {!card || card.status !== "active" ? (
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => handleIssue(s)}
                                className="lfes-idm-btn lfes-idm-btn--primary lfes-idm-btn--sm"
                              >
                                <Plus size={12} /> Issue
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={actionBusy}
                                  onClick={() =>
                                    setConfirmModal({
                                      open: true,
                                      type: "reissue",
                                      card,
                                      reason: "",
                                    })
                                  }
                                  className="lfes-idm-btn lfes-idm-btn--amber lfes-idm-btn--sm"
                                >
                                  <RefreshCw size={11} /> Reissue
                                </button>
                                <button
                                  type="button"
                                  disabled={actionBusy}
                                  onClick={() =>
                                    setConfirmModal({
                                      open: true,
                                      type: "revoke",
                                      card,
                                      reason: "",
                                    })
                                  }
                                  className="lfes-idm-btn lfes-idm-btn--danger lfes-idm-btn--sm"
                                >
                                  <Ban size={11} /> Revoke
                                </button>
                              </>
                            )}
                            {card && (
                              <button
                                type="button"
                                onClick={() => openAudit(card)}
                                className="lfes-idm-btn lfes-idm-btn--soft lfes-idm-btn--sm"
                                title="View audit log"
                              >
                                <History size={11} />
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

        {/* Right Live CR80 Preview Panel */}
        <div className="lfes-idm-card-panel lfes-idm-preview-panel">
          <div className="lfes-idm-preview-head">
            <h2>{tab === "student" ? "Live Student ID Preview" : "Live Staff ID Preview"}</h2>
            <div className="lfes-idm-toggle-row">
              <button
                type="button"
                className={`lfes-idm-toggle-chip ${showSlotGuide ? "is-on" : ""}`}
                onClick={() => setShowSlotGuide((v) => !v)}
              >
                <Scissors size={11} /> Trim Guide
              </button>
              <button
                type="button"
                className={`lfes-idm-toggle-chip ${zoomed ? "is-on" : ""}`}
                onClick={() => setZoomed((v) => !v)}
              >
                <ZoomIn size={11} /> {zoomed ? "115%" : "100%"}
              </button>
            </div>
          </div>

          <div className="lfes-idm-studio-mat">
            {previewSubject ? (
              renderCardNode(
                previewSubject,
                previewCard,
                previewQrUrl,
                "lfes-active-id-card-preview",
                showSlotGuide,
                zoomed ? 1.15 : 1,
              )
            ) : (
              <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                Select a {tab === "student" ? "student" : "staff member"} to preview their ID card.
              </div>
            )}
          </div>

          {previewSubject && (
            <>
              <div className="lfes-idm-qr-note">
                <span>
                  <QrCode size={13} style={{ display: "inline", verticalAlign: "-2px", marginRight: 5 }} />
                  {previewCard?.status === "active"
                    ? `Active QR · ${previewCard.cardNumber} (v${previewCard.tokenVersion}) · Valid till ${fmtDate(previewCard.expiresAt)}`
                    : "No active QR issued yet — click Issue QR to embed a signed code."}
                </span>
              </div>

              <div className="lfes-idm-preview-actions">
                <button
                  type="button"
                  disabled={exporting}
                  onClick={handleSinglePngDownload}
                  className="lfes-idm-btn lfes-idm-btn--primary"
                >
                  {exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                  <span>Download PNG</span>
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={handleSinglePdfDownload}
                  className="lfes-idm-btn lfes-idm-btn--soft"
                >
                  <Download size={14} />
                  <span>Print PDF</span>
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={handleSinglePrint}
                  className="lfes-idm-btn lfes-idm-btn--soft is-span-2"
                >
                  <Printer size={14} />
                  <span>Print Card</span>
                </button>
                {(!previewCard || previewCard.status !== "active") && (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleIssue(previewSubject)}
                    className="lfes-idm-btn lfes-idm-btn--soft is-span-2"
                  >
                    <ShieldCheck size={14} />
                    <span>Issue Verified QR for {getDisplayName(previewSubject)}</span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Offscreen Bulk Render Stage for A4 9-Up PDF / Print */}
      {bulkRenderItems.length > 0 && (
        <div className="lfes-idm-export-stage" ref={bulkStageRef} aria-hidden="true">
          {bulkRenderItems.map((item) => (
            <div key={String(item.subject._id)}>
              {renderCardNode(
                item.subject,
                item.card,
                item.qrDataUrl,
                `bulk-id-${item.subject._id}`,
                false,
                1,
              )}
            </div>
          ))}
        </div>
      )}

      {/* One-time Issued QR Modal (preserved existing verification UX) */}
      {issuedResult && (
        <div className="lfes-idm-modal-backdrop">
          <div className="lfes-idm-modal" style={{ maxWidth: 380 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
              <div>
                <h3 style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <QrCode size={18} style={{ color: "var(--accent-indigo)" }} />
                  {issuedResult.title}
                </h3>
                <p style={{ fontSize: 12, color: "var(--text-secondary)", margin: "2px 0 0" }}>
                  {issuedResult.subjectName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIssuedResult(null)}
                className="lfes-idm-btn lfes-idm-btn--soft lfes-idm-btn--sm"
              >
                <X size={14} />
              </button>
            </div>

            {issuedResult.qrDataUrl && (
              <div style={{ display: "flex", justifyContent: "center", background: "#fff", padding: 14, borderRadius: 14, marginTop: 14 }}>
                <img
                  src={issuedResult.qrDataUrl}
                  alt="Server-issued QR code"
                  style={{ width: 176, height: 176, objectFit: "contain" }}
                />
              </div>
            )}

            <div style={{ fontSize: 12, color: "var(--text-secondary)", background: "var(--bg-inset)", borderRadius: 12, padding: 12, marginTop: 12, lineHeight: 1.5 }}>
              <div><strong>Card Serial:</strong> {issuedResult.card?.cardNumber}</div>
              <div><strong>Version:</strong> v{issuedResult.card?.tokenVersion}</div>
              <div style={{ color: "var(--amber-solid)", fontWeight: 600, marginTop: 4 }}>
                This QR is now also embedded live inside the CR80 ID card preview.
              </div>
            </div>

            <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
              {issuedResult.qrDataUrl && (
                <a
                  href={issuedResult.qrDataUrl}
                  download={`LFES_QR_${issuedResult.card?.cardNumber || "card"}.png`}
                  className="lfes-idm-btn lfes-idm-btn--primary"
                  style={{ flex: 1, textDecoration: "none" }}
                >
                  Download QR PNG
                </a>
              )}
              <button
                type="button"
                onClick={() => setIssuedResult(null)}
                className="lfes-idm-btn lfes-idm-btn--soft"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Reissue / Revoke Modal */}
      {confirmModal.open && (
        <div className="lfes-idm-modal-backdrop">
          <div className="lfes-idm-modal">
            <h3 style={{ display: "flex", alignItems: "center", gap: 7 }}>
              <IdCard size={18} style={{ color: "var(--accent-indigo)" }} />
              {confirmModal.type === "revoke" ? "Revoke ID Card" : "Reissue ID Card"}
            </h3>
            <p style={{ fontSize: 12.5, color: "var(--text-secondary)", margin: "6px 0 0" }}>
              {confirmModal.type === "revoke"
                ? `Card ${confirmModal.card?.cardNumber} will be permanently invalidated immediately.`
                : `Card ${confirmModal.card?.cardNumber} will be marked REPLACED and a brand-new QR token will be issued.`}
            </p>
            <textarea
              rows={3}
              value={confirmModal.reason}
              onChange={(e) =>
                setConfirmModal((prev) => ({ ...prev, reason: e.target.value }))
              }
              placeholder="Enter reason (required for security audit log)..."
              className="lfes-idm-modal-textarea"
            />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
              <button
                type="button"
                onClick={() =>
                  setConfirmModal({ open: false, type: "", card: null, reason: "" })
                }
                className="lfes-idm-btn lfes-idm-btn--soft"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={handleConfirmAction}
                className={`lfes-idm-btn ${
                  confirmModal.type === "revoke"
                    ? "lfes-idm-btn--danger"
                    : "lfes-idm-btn--primary"
                }`}
              >
                Confirm {confirmModal.type === "revoke" ? "Revocation" : "Reissue"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Audit Log Modal */}
      {auditModal.open && (
        <div className="lfes-idm-modal-backdrop">
          <div className="lfes-idm-modal" style={{ maxWidth: 520, maxHeight: "82vh", display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <h3>Audit Log · {auditModal.card?.cardNumber}</h3>
              <button
                type="button"
                onClick={() =>
                  setAuditModal({ open: false, card: null, logs: [], loading: false })
                }
                className="lfes-idm-btn lfes-idm-btn--soft lfes-idm-btn--sm"
              >
                <X size={14} />
              </button>
            </div>
            <div style={{ overflowY: "auto", marginTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
              {auditModal.loading ? (
                <div style={{ padding: 28, textAlign: "center", fontSize: 13, color: "var(--text-secondary)" }}>
                  Loading audit events...
                </div>
              ) : auditModal.logs.length === 0 ? (
                <div style={{ padding: 28, textAlign: "center", fontSize: 13, color: "var(--text-secondary)" }}>
                  No audit events recorded yet.
                </div>
              ) : (
                auditModal.logs.map((log) => (
                  <div
                    key={log._id}
                    style={{
                      border: "1px solid var(--border-hairline)",
                      background: "var(--bg-inset)",
                      borderRadius: 12,
                      padding: 10,
                      fontSize: 12,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, color: "var(--text-primary)" }}>
                      <span>{log.eventType}</span>
                      <span style={{ fontWeight: 400, color: "var(--text-muted)" }}>
                        {new Date(log.createdAt).toLocaleString("en-IN")}
                      </span>
                    </div>
                    {log.reason && (
                      <div style={{ color: "var(--text-secondary)", marginTop: 3 }}>
                        {log.reason}
                      </div>
                    )}
                    {log.tokenHashPrefix && (
                      <div style={{ fontFamily: "monospace", fontSize: 11, color: "var(--text-muted)", marginTop: 3 }}>
                        hash:{log.tokenHashPrefix}…
                      </div>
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
