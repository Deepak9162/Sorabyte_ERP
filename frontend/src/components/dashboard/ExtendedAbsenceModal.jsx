import React, { useEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, X, Phone, MessageCircle, Send } from "lucide-react";
import api from "../../services/api";
import { STALE_TIMES } from "../../lib/queryKeys";
import "./extendedAbsence.css";

const normalizeTelHref = (rawPhone) => {
  const cleaned = String(rawPhone ?? "").replace(/[^\d+]/g, "");
  return cleaned ? `tel:${cleaned}` : "";
};

const normalizeWhatsAppDigits = (rawPhone) => {
  const digits = String(rawPhone ?? "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10) return `91${digits}`;
  return digits;
};

const buildAbsenceHindiMessage = (student, schoolName) => {
  const name = student.studentName || student.name || "Student";
  const className = student.className || "N/A";
  const lastPresent = student.lastPresentDate || "No recent record";
  const daysAbsent = student.absenceStreak ?? student.daysAbsent ?? 0;

  return [
    "नमस्कार अभिभावक जी,",
    `आपको सूचित किया जाता है कि आपका बच्चा ${name}, कक्षा ${className}, पिछले कुछ दिनों से विद्यालय में अनुपस्थित है।`,
    `- विद्यार्थी का नाम: ${name}`,
    `- कक्षा: ${className}`,
    `- विद्यालय में अंतिम उपस्थिति: ${lastPresent}`,
    `- लगातार अनुपस्थित: ${daysAbsent} दिन`,
    "कृपया अपने बच्चे की नियमित उपस्थिति सुनिश्चित करें और उसकी अनुपस्थिति पर विशेष ध्यान दें।",
    "यदि अनुपस्थिति का कोई विशेष कारण है, तो कृपया विद्यालय से संपर्क करें।",
    "धन्यवाद,",
    schoolName,
  ].join("\n");
};

const buildWhatsAppUrl = (rawPhone, messageText) => {
  const digits = normalizeWhatsAppDigits(rawPhone);
  if (!digits) return "";
  return `https://wa.me/${digits}?text=${encodeURIComponent(String(messageText ?? ""))}`;
};

const ExtendedAbsenceModal = ({
  isOpen = false,
  onClose,
  extendedAbsenceData = null,
}) => {
  const [openKey, setOpenKey] = useState(null);
  const [draftText, setDraftText] = useState("");
  const panelRefs = useRef({});

  // Reuses the same cached institute-profile query key as DueLedgerModal (zero extra API call if warm)
  const profileQuery = useQuery({
    queryKey: ["settings", "institute-profile"],
    enabled: isOpen,
    staleTime: STALE_TIMES.MASTER,
    queryFn: async ({ signal }) => {
      const res = await api.get("/settings/institute-profile", { signal });
      return res?.data?.success && res.data.data ? res.data.data : null;
    },
  });

  const schoolName =
    profileQuery.data?.schoolName ||
    document.title.replace(/\s*ERP.*$/i, "").trim() ||
    "School Office";

  useEffect(() => {
    if (!isOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        if (openKey !== null) {
          setOpenKey(null);
        } else {
          onClose?.();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, openKey, onClose]);

  if (!isOpen) return null;

  const students = Array.isArray(extendedAbsenceData?.students)
    ? extendedAbsenceData.students
    : [];
  const totalCount =
    typeof extendedAbsenceData?.totalAlertCount === "number"
      ? extendedAbsenceData.totalAlertCount
      : students.length;

  const handleCloseModal = () => {
    setOpenKey(null);
    setDraftText("");
    onClose?.();
  };

  const handleToggleWa = (key, student) => {
    if (openKey === key) {
      setOpenKey(null);
      return;
    }
    setOpenKey(key);
    setDraftText(buildAbsenceHindiMessage(student, schoolName));
    window.requestAnimationFrame(() => {
      panelRefs.current[key]?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    });
  };

  const handleOpenWhatsApp = (rawPhone) => {
    const waUrl = buildWhatsAppUrl(rawPhone, draftText);
    if (waUrl) {
      window.open(waUrl, "_blank", "noopener,noreferrer");
    }
  };

  return createPortal(
    <div
      className="lfes-ea-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleCloseModal();
      }}
    >
      <div
        className="lfes-ea-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lfesEaModalTitle"
      >
        {/* Header */}
        <header className="lfes-ea-header">
          <div className="lfes-ea-header-left">
            <div className="lfes-ea-header-icon" aria-hidden="true">
              <AlertTriangle size={18} strokeWidth={2} />
            </div>
            <h3 className="lfes-ea-title" id="lfesEaModalTitle">
              Extended Student Absence Warning (&gt;7 Consecutive Working Days)
            </h3>
          </div>

          <button
            type="button"
            className="lfes-ea-close-btn"
            onClick={handleCloseModal}
            aria-label="Close Extended Student Absence Warning"
          >
            <X size={16} strokeWidth={2} />
          </button>
        </header>

        {/* Body */}
        <div className="lfes-ea-body">
          <div className="lfes-ea-summary" role="status">
            <span className="lfes-ea-summary-text">
              Students marked absent for 8+ consecutive working days (excluding Sundays and holidays).
            </span>
            <span className="lfes-ea-summary-count">
              {totalCount} Affected Student{totalCount === 1 ? "" : "s"}
            </span>
          </div>

          <div className="lfes-ea-list">
            {students.length === 0 ? (
              <div className="lfes-ea-empty">
                No students currently have extended consecutive absences.
              </div>
            ) : (
              students.map((st, idx) => {
                const key = st.studentId || `${st.studentName || "st"}-${idx}`;
                const name = st.studentName || st.name || "Unknown Student";
                const daysAbsent = st.absenceStreak ?? st.daysAbsent ?? 0;
                const isCritical =
                  st.severity === "critical" || Number(daysAbsent) >= 10;
                const rawPhone =
                  st.parentPhone || st.phone || st.emergencyContact || "";
                const telHref = normalizeTelHref(rawPhone);
                const waDigits = normalizeWhatsAppDigits(rawPhone);
                const hasPhone = Boolean(telHref && waDigits);
                const isWaOpen = openKey === key;

                return (
                  <article className="lfes-ea-student" key={key}>
                    <div className="lfes-ea-student-main">
                      <div className="lfes-ea-info">
                        <div className="lfes-ea-name">{name}</div>
                        <div className="lfes-ea-meta">
                          Class: <strong>{st.className || "N/A"}</strong> • Roll No:{" "}
                          <strong>{st.rollNo || "N/A"}</strong>
                        </div>
                        <div className="lfes-ea-last-present">
                          Last Present Date:{" "}
                          <strong>{st.lastPresentDate || "No recent record"}</strong>
                        </div>
                      </div>

                      <div className="lfes-ea-status">
                        <span
                          className={`lfes-ea-days-pill ${
                            isCritical
                              ? "lfes-ea-days-pill--critical"
                              : "lfes-ea-days-pill--warning"
                          }`}
                        >
                          {daysAbsent} DAYS ABSENT
                        </span>
                        <span className="lfes-ea-severity">
                          {isCritical ? "CRITICAL SEVERITY" : "WARNING SEVERITY"}
                        </span>
                      </div>
                    </div>

                    <div className="lfes-ea-actions">
                      {hasPhone ? (
                        <a
                          href={telHref}
                          className="lfes-ea-btn lfes-ea-btn--call"
                          aria-label={`Call parent of ${name}`}
                        >
                          <Phone size={14} strokeWidth={2} aria-hidden="true" />
                          <span>Call Parent</span>
                        </a>
                      ) : (
                        <button
                          type="button"
                          className="lfes-ea-btn lfes-ea-btn--call lfes-ea-btn--disabled"
                          disabled
                          title="No registered parent mobile number"
                        >
                          <Phone size={14} strokeWidth={2} aria-hidden="true" />
                          <span>Call Parent</span>
                        </button>
                      )}

                      <button
                        type="button"
                        className={`lfes-ea-btn lfes-ea-btn--wa${
                          hasPhone ? "" : " lfes-ea-btn--disabled"
                        }`}
                        onClick={() => handleToggleWa(key, st)}
                        aria-expanded={isWaOpen}
                        aria-controls={`lfes-ea-wa-${key}`}
                        disabled={!hasPhone}
                        title={
                          hasPhone
                            ? "Review and send WhatsApp notice"
                            : "No registered parent mobile number"
                        }
                      >
                        <MessageCircle size={14} strokeWidth={2} aria-hidden="true" />
                        <span>WhatsApp</span>
                      </button>
                    </div>

                    {isWaOpen && hasPhone && (
                      <div
                        className="lfes-ea-wa-panel"
                        id={`lfes-ea-wa-${key}`}
                        ref={(el) => {
                          panelRefs.current[key] = el;
                        }}
                        role="region"
                        aria-label={`WhatsApp message editor for ${name}`}
                      >
                        <div className="lfes-ea-wa-head">
                          <span className="lfes-ea-wa-label">
                            Review &amp; Edit WhatsApp Message
                          </span>
                          <span className="lfes-ea-wa-phone">{rawPhone}</span>
                        </div>
                        <textarea
                          className="lfes-ea-wa-textarea"
                          value={draftText}
                          onChange={(e) => setDraftText(e.target.value)}
                          aria-label={`WhatsApp message text for parent of ${name}`}
                        />
                        <div className="lfes-ea-wa-actions">
                          <button
                            type="button"
                            className="lfes-ea-wa-cancel"
                            onClick={() => setOpenKey(null)}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="lfes-ea-wa-open"
                            onClick={() => handleOpenWhatsApp(rawPhone)}
                          >
                            <Send size={13} strokeWidth={2} aria-hidden="true" />
                            <span>Open WhatsApp</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default ExtendedAbsenceModal;
