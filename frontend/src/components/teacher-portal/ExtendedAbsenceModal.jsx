import React, { useEffect, useRef } from "react";
import { X } from "lucide-react";

const ExtendedAbsenceModal = ({ isOpen, onClose, absenceData, loading = false }) => {
  const closeRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    closeRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const students = Array.isArray(absenceData?.students) ? absenceData.students : [];
  const totalCount = Number(absenceData?.totalAlertCount || 0);

  return (
    <div
      className="tp-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="tp-dialog tp-dialog--narrow"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tp-absence-title"
      >
        <div className="tp-dialog-head">
          <h2 id="tp-absence-title" className="tp-dialog-title">
            Absence Report
          </h2>
          <button
            ref={closeRef}
            type="button"
            className="tp-dialog-close"
            aria-label="Close absence report"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <span className="tp-absence-badge">
          {absenceData ? "Live school attendance" : "Unavailable"}
        </span>

        {loading ? (
          <p className="tp-notif-copy">Loading extended absence report...</p>
        ) : !absenceData ? (
          <p className="tp-notif-copy">
            Unable to load extended absence data from the school attendance service right now. Please try again later.
          </p>
        ) : totalCount === 0 || students.length === 0 ? (
          <p className="tp-notif-copy">
            No students in your assigned classes have been absent for more than 7 consecutive working days.
          </p>
        ) : (
          <>
            <p className="tp-notif-copy">
              <strong>{totalCount}</strong>{" "}
              {totalCount === 1 ? "student has" : "students have"} been absent for more than 7 consecutive working days in your assigned classes.
            </p>
            <div className="tp-absence-list">
              {students.map((st, idx) => (
                <div key={st.studentId || `${st.className}-${st.rollNo}-${idx}`} className="tp-absence-row">
                  <div style={{ minWidth: 0 }}>
                    <strong>{st.studentName}</strong>
                    <span>
                      Class {st.className} · Roll {st.rollNo || "—"}
                    </span>
                    {st.lastPresentDate && (
                      <span>Last present: {st.lastPresentDate}</span>
                    )}
                  </div>
                  <span
                    className={`tp-severity-pill ${
                      st.severity === "critical" ? "is-critical" : "is-warning"
                    }`}
                  >
                    {st.absenceStreak} days
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
};

export default ExtendedAbsenceModal;
