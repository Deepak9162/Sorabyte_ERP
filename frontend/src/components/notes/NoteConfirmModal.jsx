import React from "react";
import { AlertTriangle, X } from "lucide-react";

/**
 * Custom confirmation dialog for destructive notes actions (never window.confirm()).
 */
export default function NoteConfirmModal({
  open,
  title = "Confirm Action",
  message = "Are you sure you want to continue?",
  confirmLabel = "Delete",
  cancelLabel = "Cancel",
  danger = true,
  loading = false,
  onConfirm,
  onCancel,
}) {
  if (!open) return null;

  return (
    <div
      className="lfes-nt-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="nt-confirm-title"
      onClick={onCancel}
    >
      <div
        className="lfes-nt-modal lfes-nt-modal--sm"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="lfes-nt-modal-head">
          <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
            <AlertTriangle size={18} color={danger ? "#c0394b" : "#b4690e"} />
            <h2 id="nt-confirm-title">{title}</h2>
          </div>
          <button
            type="button"
            className="lfes-nt-btn-icon"
            aria-label="Close"
            onClick={onCancel}
          >
            <X size={16} />
          </button>
        </div>

        <div className="lfes-nt-modal-body">
          <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: "var(--text-secondary)" }}>
            {message}
          </p>
        </div>

        <div className="lfes-nt-modal-foot">
          <button
            type="button"
            className="lfes-nt-btn lfes-nt-btn--sm"
            disabled={loading}
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`lfes-nt-btn lfes-nt-btn--sm ${danger ? "lfes-nt-btn--danger" : "lfes-nt-btn--primary"}`}
            disabled={loading}
            onClick={onConfirm}
          >
            {loading ? "Processing..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
