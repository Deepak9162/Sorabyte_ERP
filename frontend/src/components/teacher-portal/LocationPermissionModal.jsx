import React from "react";
import { MapPinOff, RefreshCw, X } from "lucide-react";

const LocationPermissionModal = ({ issue, onClose, onRetry, retrying = false }) => {
  if (!issue) return null;

  const isDenied = issue.code === "DENIED";

  return (
    <div
      className="tp-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <section
        className="tp-dialog tp-dialog--narrow"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tp-loc-modal-title"
      >
        <div className="tp-dialog-head">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span
              style={{
                width: 38,
                height: 38,
                borderRadius: 12,
                background: "rgba(220, 38, 38, 0.1)",
                color: "#b91c1c",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
              aria-hidden="true"
            >
              <MapPinOff size={19} />
            </span>
            <h2 id="tp-loc-modal-title" className="tp-dialog-title" style={{ margin: 0 }}>
              {issue.title || "Enable Location / GPS"}
            </h2>
          </div>
          <button
            type="button"
            className="tp-dialog-close"
            aria-label="Close location help"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <p style={{ fontSize: 13.5, lineHeight: 1.5, color: "#3f4b73", margin: "4px 0 14px" }}>
          {issue.message}
        </p>

        <div
          style={{
            background: "#f4f7ff",
            border: "1px solid #d9e1f2",
            borderRadius: 14,
            padding: "12px 14px",
            fontSize: 12.5,
            lineHeight: 1.55,
            color: "#1b254b",
            marginBottom: 16,
          }}
        >
          <strong style={{ display: "block", marginBottom: 6 }}>How to fix:</strong>
          <ol style={{ margin: 0, paddingLeft: 18 }}>
            <li>Turn <strong>ON</strong> your phone&apos;s <strong>Location / GPS</strong> toggle.</li>
            {isDenied ? (
              <li>
                Tap the lock/settings icon in the address bar (<strong>⋮ → Settings → Site settings → Location</strong>) and choose <strong>Allow</strong>.
              </li>
            ) : (
              <li>
                When the browser asks for location permission, tap <strong>Allow</strong>.
              </li>
            )}
            <li>
              If opened inside WhatsApp/another app, tap <strong>⋮ → Open in Chrome</strong> and retry.
            </li>
          </ol>
        </div>

        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }}>
          <button type="button" className="tp-btn-soft" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="tp-btn-primary"
            disabled={retrying}
            onClick={onRetry}
          >
            <RefreshCw size={15} className={retrying ? "animate-spin" : ""} aria-hidden="true" />
            <span>{retrying ? "Checking..." : "Try Again"}</span>
          </button>
        </div>
      </section>
    </div>
  );
};

export default LocationPermissionModal;
