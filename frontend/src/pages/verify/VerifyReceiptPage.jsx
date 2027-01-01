import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Ban,
  Clock,
  Loader2,
  ShieldCheck,
  ShieldX,
} from "lucide-react";
import api from "../../services/api";
import schoolLogoImg from "../../assets/schoollogo.png";

const STATUS_META = {
  VERIFIED: {
    icon: ShieldCheck,
    bg: "#ECFDF5",
    border: "#A7F3D0",
    color: "#065F46",
    badge: "AUTHENTIC & PAID",
    title: "VERIFIED – OFFICIAL FEE RECEIPT",
  },
  REVERSED: {
    icon: Ban,
    bg: "#FEF2F2",
    border: "#FECACA",
    color: "#991B1B",
    badge: "REVERSED",
    title: "REVERSED – THIS RECEIPT HAS BEEN CANCELLED.",
  },
  FAILED: {
    icon: ShieldX,
    bg: "#FEF2F2",
    border: "#FECACA",
    color: "#991B1B",
    badge: "FAILED",
    title: "FAILED – THIS PAYMENT DID NOT SUCCEED.",
  },
  PENDING: {
    icon: Clock,
    bg: "#FFFBEB",
    border: "#FDE68A",
    color: "#92400E",
    badge: "PENDING",
    title: "PENDING – PAYMENT IS NOT YET CONFIRMED.",
  },
  INVALID: {
    icon: ShieldX,
    bg: "#FEF2F2",
    border: "#FECACA",
    color: "#991B1B",
    badge: "UNVERIFIED",
    title: "UNABLE TO VERIFY – THIS RECEIPT COULD NOT BE AUTHENTICATED.",
  },
  NOT_FOUND: {
    icon: ShieldX,
    bg: "#FEF2F2",
    border: "#FECACA",
    color: "#991B1B",
    badge: "NOT FOUND",
    title: "RECEIPT NOT FOUND – NO MATCHING RECORD EXISTS.",
  },
  SYSTEM_ERROR: {
    icon: AlertTriangle,
    bg: "#FFFBEB",
    border: "#FDE68A",
    color: "#92400E",
    badge: "UNAVAILABLE",
    title: "Verification service is temporarily unavailable. Please try again.",
  },
};

function formatDateTime(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return "—";
  }
}

function formatDateOnly(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return "—";
  }
}

function formatINR(amount) {
  const num = Number(amount || 0);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number.isFinite(num) ? num : 0);
}

function readInitialToken() {
  if (typeof window === "undefined") return "";
  const rawHash = window.location.hash;
  if (!rawHash) return "";
  try {
    return decodeURIComponent(rawHash.slice(1)).trim();
  } catch {
    return "";
  }
}

export default function VerifyReceiptPage() {
  const [initialToken] = useState(() => readInitialToken());
  const [state, setState] = useState(() => ({
    loading: Boolean(initialToken),
    status: initialToken ? "" : "INVALID",
    verifiedAt: initialToken ? "" : new Date().toISOString(),
    school: { name: "Sorabyte Public School", location: "City, State" },
    receipt: null,
  }));

  useEffect(() => {
    const token = initialToken;
    if (typeof window !== "undefined" && window.location.hash) {
      window.history.replaceState(null, "", window.location.pathname);
    }
    if (!token) return;

    let cancelled = false;
    api
      .post("/fees/verify-receipt", { token })
      .then((res) => {
        if (cancelled) return;
        const payload = res?.data?.data || {};
        setState({
          loading: false,
          status: payload.status || "INVALID",
          verifiedAt: payload.verifiedAt || new Date().toISOString(),
          school: payload.school || {
            name: "Sorabyte Public School",
            location: "City, State",
          },
          receipt: payload.receipt || null,
        });
      })
      .catch(() => {
        if (cancelled) return;
        setState((prev) => ({
          ...prev,
          loading: false,
          status: "SYSTEM_ERROR",
          verifiedAt: new Date().toISOString(),
          receipt: null,
        }));
      });

    return () => {
      cancelled = true;
    };
  }, [initialToken]);

  const meta = STATUS_META[state.status] || STATUS_META.INVALID;
  const StatusIcon = meta.icon;
  const receipt = state.receipt;

  return (
    <div
      style={{
        minHeight: "100dvh",
        background: "linear-gradient(160deg, #E9ECF5 0%, #F5F7FC 100%)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: "20px 16px",
        fontFamily: "'Inter', system-ui, sans-serif",
        color: "#1F2440",
      }}
    >
      <main
        style={{
          width: "100%",
          maxWidth: "430px",
          background: "#FFFFFF",
          borderRadius: "22px",
          border: "1px solid rgba(163, 173, 198, 0.35)",
          boxShadow: "0 20px 48px rgba(27, 31, 64, 0.14)",
          overflow: "hidden",
        }}
      >
        {/* Header */}
        <header
          style={{
            background: "linear-gradient(145deg, #22264D 0%, #1B1F40 100%)",
            color: "#FFFFFF",
            padding: "20px 20px 18px",
            textAlign: "center",
            borderBottom: "3px solid #4E5BC9",
          }}
        >
          <div
            style={{
              width: "54px",
              height: "54px",
              margin: "0 auto 10px",
              borderRadius: "50%",
              background: "#FFFFFF",
              border: "2px solid rgba(255,255,255,0.65)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              overflow: "hidden",
            }}
          >
            <img
              src={schoolLogoImg}
              alt="Sorabyte Public School"
              style={{ width: "90%", height: "90%", objectFit: "contain" }}
            />
          </div>
          <h1 style={{ margin: 0, fontSize: "17px", fontWeight: 800, letterSpacing: "-0.01em" }}>
            {state.school?.name || "Sorabyte Public School"}
          </h1>
          <p
            style={{
              margin: "6px 0 0",
              fontSize: "10.5px",
              fontWeight: 800,
              letterSpacing: "1.6px",
              color: "#C7CEFF",
              textTransform: "uppercase",
            }}
          >
            Fee Receipt Verification
          </p>
        </header>

        {/* Body */}
        <section style={{ padding: "22px 20px 18px" }} aria-live="polite">
          {state.loading ? (
            <div style={{ textAlign: "center", padding: "30px 12px" }}>
              <Loader2
                size={36}
                color="#4E5BC9"
                style={{ margin: "0 auto 12px", animation: "spin 1s linear infinite" }}
              />
              <p style={{ margin: 0, fontWeight: 700, fontSize: "15px", color: "#22264D" }}>
                Verifying Receipt...
              </p>
              <p style={{ margin: "6px 0 0", fontSize: "12.5px", color: "#565F7D" }}>
                Checking live payment record with the school server.
              </p>
              <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
            </div>
          ) : (
            <>
              <div
                style={{
                  background: meta.bg,
                  border: `1.5px solid ${meta.border}`,
                  borderRadius: "14px",
                  padding: "16px 14px",
                  textAlign: "center",
                }}
              >
                <StatusIcon size={36} color={meta.color} style={{ margin: "0 auto 8px" }} />
                <span
                  style={{
                    display: "inline-block",
                    fontSize: "10.5px",
                    fontWeight: 800,
                    letterSpacing: "1px",
                    color: meta.color,
                    background: "rgba(255,255,255,0.85)",
                    padding: "3px 10px",
                    borderRadius: "999px",
                    marginBottom: "6px",
                  }}
                >
                  {meta.badge}
                </span>
                <h2
                  style={{
                    margin: 0,
                    fontSize: "14.5px",
                    fontWeight: 800,
                    color: meta.color,
                    lineHeight: 1.35,
                  }}
                >
                  {meta.title}
                </h2>
              </div>

              {receipt && (
                <div
                  style={{
                    marginTop: "16px",
                    background: "#F5F7FC",
                    border: "1px solid rgba(163, 173, 198, 0.3)",
                    borderRadius: "14px",
                    padding: "14px",
                  }}
                >
                  <div
                    style={{
                      textAlign: "center",
                      paddingBottom: "12px",
                      marginBottom: "12px",
                      borderBottom: "1px dashed rgba(163, 173, 198, 0.5)",
                    }}
                  >
                    <div
                      style={{
                        fontSize: "10px",
                        fontWeight: 800,
                        letterSpacing: "0.08em",
                        color: "#7C85A3",
                        textTransform: "uppercase",
                      }}
                    >
                      Amount Received
                    </div>
                    <div
                      style={{
                        fontSize: "26px",
                        fontWeight: 900,
                        color: state.status === "VERIFIED" ? "#065F46" : "#991B1B",
                        marginTop: "2px",
                      }}
                    >
                      {formatINR(receipt.amount)}
                    </div>
                  </div>

                  <dl style={{ margin: 0, display: "grid", gap: "8px", fontSize: "13px" }}>
                    <Row label="Receipt No." value={receipt.receiptNumber} />
                    <Row label="Student Name" value={receipt.studentName} />
                    <Row label="Class & Section" value={receipt.classLabel} />
                    <Row label="Admission No." value={receipt.admissionNumberMasked} />
                    <Row label="Payment Type" value={receipt.type} />
                    <Row label="Fee Month(s)" value={receipt.month} />
                    <Row label="Payment Mode" value={receipt.paymentMode} />
                    <Row label="Payment Date" value={formatDateOnly(receipt.paymentDate)} />
                    {receipt.academicYear && (
                      <Row label="Session" value={receipt.academicYear} />
                    )}
                    <Row label="Record Status" value={receipt.dbStatus} />
                  </dl>

                  {state.status === "VERIFIED" && (
                    <p
                      style={{
                        margin: "12px 0 0",
                        paddingTop: "10px",
                        borderTop: "1px dashed rgba(163, 173, 198, 0.45)",
                        fontSize: "12px",
                        fontWeight: 700,
                        color: "#065F46",
                        textAlign: "center",
                      }}
                    >
                      Signature & live ledger confirmed by the school server.
                    </p>
                  )}
                </div>
              )}

              <p
                style={{
                  margin: "14px 0 0",
                  fontSize: "11.5px",
                  color: "#7C85A3",
                  textAlign: "center",
                }}
              >
                Checked at: <strong>{formatDateTime(state.verifiedAt)}</strong>
              </p>
            </>
          )}
        </section>

        {/* Footer */}
        <footer
          style={{
            padding: "12px 20px 16px",
            background: "#F5F7FC",
            borderTop: "1px solid rgba(163, 173, 198, 0.25)",
            textAlign: "center",
            fontSize: "11px",
            color: "#565F7D",
            lineHeight: 1.45,
          }}
        >
          <div style={{ fontWeight: 700, color: "#22264D" }}>
            {state.school?.name || "Sorabyte Public School"}
          </div>
          {state.school?.location && <div>{state.school.location}</div>}
          <div style={{ marginTop: "4px", fontSize: "10.5px", color: "#7C85A3" }}>
            Privacy notice: Phone, address, and Aadhaar details are never shown on public receipt verification.
          </div>
        </footer>
      </main>
    </div>
  );
}

function Row({ label, value }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: "12px" }}>
      <dt style={{ margin: 0, color: "#565F7D", fontWeight: 600, flexShrink: 0 }}>{label}</dt>
      <dd style={{ margin: 0, color: "#1F2440", fontWeight: 700, textAlign: "right", wordBreak: "break-word" }}>
        {value || "—"}
      </dd>
    </div>
  );
}
