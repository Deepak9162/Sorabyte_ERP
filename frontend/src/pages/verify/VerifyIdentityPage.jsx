import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Ban,
  Clock,
  Loader2,
  ShieldAlert,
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
    badge: "AUTHENTIC & ACTIVE",
    title: "VERIFIED – AUTHENTIC ID CARD",
  },
  REVOKED: {
    icon: Ban,
    bg: "#FEF2F2",
    border: "#FECACA",
    color: "#991B1B",
    badge: "REVOKED",
    title: "REVOKED – THIS ID CARD IS NO LONGER VALID.",
  },
  REPLACED: {
    icon: ShieldAlert,
    bg: "#FFFBEB",
    border: "#FDE68A",
    color: "#92400E",
    badge: "REPLACED",
    title: "REVOKED – A NEWER ID CARD HAS BEEN ISSUED.",
  },
  EXPIRED: {
    icon: Clock,
    bg: "#FFF7ED",
    border: "#FED7AA",
    color: "#9A3412",
    badge: "EXPIRED",
    title: "EXPIRED – PLEASE CONTACT THE SCHOOL.",
  },
  INACTIVE: {
    icon: AlertTriangle,
    bg: "#F8FAFC",
    border: "#CBD5E1",
    color: "#334155",
    badge: "INACTIVE",
    title: "INACTIVE – PLEASE CONTACT THE SCHOOL OFFICE.",
  },
  INVALID: {
    icon: ShieldX,
    bg: "#FEF2F2",
    border: "#FECACA",
    color: "#991B1B",
    badge: "UNVERIFIED",
    title: "UNABLE TO VERIFY – THIS ID CARD COULD NOT BE AUTHENTICATED.",
  },
  NOT_FOUND: {
    icon: ShieldX,
    bg: "#FEF2F2",
    border: "#FECACA",
    color: "#991B1B",
    badge: "UNVERIFIED",
    title: "UNABLE TO VERIFY – THIS ID CARD COULD NOT BE AUTHENTICATED.",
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
  if (!iso) return "No Expiry Set";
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

function resolvePhotoUrl(rawUrl) {
  const val = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!val) return "";
  if (/^https?:\/\//i.test(val) || val.startsWith("data:image/")) return val;
  const apiBase = String(api.defaults.baseURL || "").replace(/\/api\/?$/i, "");
  return val.startsWith("/") ? `${apiBase}${val}` : `${apiBase}/${val}`;
}

function getInitials(name = "") {
  return (
    String(name)
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || "")
      .join("") || "ID"
  );
}

export default function VerifyIdentityPage() {
  const [photoFailed, setPhotoFailed] = useState(false);
  // Preserve the initial fragment in component memory so React StrictMode's
  // effect replay can retry verification after the URL fragment is stripped.
  const [initialToken] = useState(() => readInitialToken());
  const [state, setState] = useState(() => {
    const hasToken = Boolean(initialToken);
    if (!hasToken) {
      return {
        loading: false,
        status: "INVALID",
        verifiedAt: new Date().toISOString(),
        school: { name: "Sorabyte Public School", location: "City, State" },
        identity: null,
      };
    }
    return {
      loading: true,
      status: "",
      verifiedAt: "",
      school: { name: "Sorabyte Public School", location: "City, State" },
      identity: null,
    };
  });

  useEffect(() => {
    const token = initialToken;

    // Immediately remove the opaque token from the visible browser URL bar
    if (typeof window !== "undefined" && window.location.hash) {
      window.history.replaceState(null, "", window.location.pathname);
    }

    if (!token) return;

    let cancelled = false;
    api
      .post("/identity/verify", { token })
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
          identity: payload.status === "VERIFIED" ? payload.identity || null : null,
        });
        setPhotoFailed(false);
      })
      .catch(() => {
        if (cancelled) return;
        setState((prev) => ({
          ...prev,
          loading: false,
          status: "SYSTEM_ERROR",
          verifiedAt: new Date().toISOString(),
          identity: null,
        }));
      });

    return () => {
      cancelled = true;
    };
  }, [initialToken]);

  const meta = STATUS_META[state.status] || STATUS_META.INVALID;
  const StatusIcon = meta.icon;
  const identity = state.status === "VERIFIED" ? state.identity : null;
  const photoUrl = identity ? resolvePhotoUrl(identity.photo) : "";

  return (
    <div
      style={{
        minHeight: "100dvh",
        background: "linear-gradient(160deg, #FBF6EC 0%, #F4E9D8 100%)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: "20px 16px",
        fontFamily: "'Inter', 'Poppins', system-ui, sans-serif",
        color: "#32121B",
      }}
    >
      <main
        style={{
          width: "100%",
          maxWidth: "420px",
          background: "#FFFFFF",
          borderRadius: "20px",
          border: "1px solid #E5D4B3",
          boxShadow: "0 18px 42px rgba(57, 8, 23, 0.14)",
          overflow: "hidden",
        }}
      >
        {/* Header */}
        <header
          style={{
            background: "linear-gradient(145deg, #390817 0%, #570D21 55%, #741B32 100%)",
            color: "#FFF9EC",
            padding: "20px 20px 18px",
            textAlign: "center",
            borderBottom: "3px solid #D6AD58",
          }}
        >
          <div
            style={{
              width: "56px",
              height: "56px",
              margin: "0 auto 10px",
              borderRadius: "50%",
              background: "#FFF9EF",
              border: "2px solid #D6AD58",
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
          <h1
            style={{
              margin: 0,
              fontSize: "19px",
              fontWeight: 700,
              fontFamily: "'Cormorant Garamond', 'Playfair Display', Georgia, serif",
              letterSpacing: "0.2px",
            }}
          >
            {state.school?.name || "Sorabyte Public School"}
          </h1>
          <p
            style={{
              margin: "6px 0 0",
              fontSize: "11px",
              fontWeight: 800,
              letterSpacing: "1.6px",
              color: "#F5E2A5",
              textTransform: "uppercase",
            }}
          >
            Identity Verification
          </p>
          <p style={{ margin: "2px 0 0", fontSize: "11px", opacity: 0.85 }}>
            Official School Verification Portal
          </p>
        </header>

        {/* Body */}
        <section style={{ padding: "22px 20px 18px" }} aria-live="polite">
          {state.loading ? (
            <div style={{ textAlign: "center", padding: "28px 12px" }}>
              <Loader2
                size={36}
                color="#570D21"
                style={{ margin: "0 auto 12px", animation: "spin 1s linear infinite" }}
              />
              <p style={{ margin: 0, fontWeight: 700, fontSize: "15px", color: "#390817" }}>
                Verifying ID Card...
              </p>
              <p style={{ margin: "6px 0 0", fontSize: "12.5px", color: "#765D5D" }}>
                Checking live records with the official school server.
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
                    background: "rgba(255,255,255,0.8)",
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
                    fontSize: "15px",
                    fontWeight: 800,
                    color: meta.color,
                    lineHeight: 1.35,
                  }}
                >
                  {meta.title}
                </h2>
              </div>

              {identity && (
                <div
                  style={{
                    marginTop: "16px",
                    background: "#FFFBF3",
                    border: "1px solid #EBDAB8",
                    borderRadius: "14px",
                    padding: "14px",
                  }}
                >
                  {identity && (
                    <div style={{ display: "flex", justifyContent: "center", marginBottom: "14px" }}>
                      {photoUrl && !photoFailed ? (
                        <img
                          src={photoUrl}
                          alt={identity.displayName}
                          onError={() => setPhotoFailed(true)}
                          style={{
                            width: "96px",
                            height: "100px",
                            borderRadius: "16px",
                            objectFit: "cover",
                            objectPosition: "center top",
                            border: "2.5px solid #D6AD58",
                            boxShadow: "0 8px 20px rgba(57, 8, 23, 0.14)",
                            background: "#FFF9EF",
                          }}
                        />
                      ) : (
                        <div
                          aria-label={identity.displayName}
                          style={{
                            width: "96px",
                            height: "100px",
                            borderRadius: "16px",
                            border: "2.5px solid #D6AD58",
                            background: "linear-gradient(145deg, #570D21 0%, #741B32 100%)",
                            color: "#FFF9EC",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: "28px",
                            fontWeight: 800,
                            letterSpacing: "1px",
                            boxShadow: "0 8px 20px rgba(57, 8, 23, 0.14)",
                          }}
                        >
                          {getInitials(identity.displayName)}
                        </div>
                      )}
                    </div>
                  )}

                  <dl style={{ margin: 0, display: "grid", gap: "8px", fontSize: "13px" }}>
                    <Row label="Name" value={identity.displayName} />
                    <Row
                      label="Card Type"
                      value={identity.type === "teacher" ? "Teaching Staff" : "Student"}
                    />
                    {identity.type === "teacher" ? (
                      <>
                        <Row label="Designation" value={identity.designation || "Teaching Staff"} />
                        {identity.subject && <Row label="Subject" value={identity.subject} />}
                        <Row label="Employee ID" value={identity.employeeIdMasked} />
                      </>
                    ) : (
                      <>
                        {identity.fatherName && <Row label="Father's Name" value={identity.fatherName} />}
                        <Row label="Admission No." value={identity.admissionNumberMasked} />
                        {identity.classLabel && <Row label="Class & Section" value={identity.classLabel} />}
                        {identity.session && <Row label="Academic Session" value={identity.session} />}
                        {identity.emergencyContact && (
                          <div style={{ display: "flex", justifyContent: "space-between", gap: "12px" }}>
                            <dt style={{ margin: 0, color: "#765D5D", fontWeight: 600, flexShrink: 0 }}>
                              Emergency Contact
                            </dt>
                            <dd style={{ margin: 0, color: "#32121B", fontWeight: 700, textAlign: "right" }}>
                              <a
                                href={`tel:${identity.emergencyContact}`}
                                style={{ color: "#570D21", textDecoration: "underline" }}
                              >
                                {identity.emergencyContact}
                              </a>
                            </dd>
                          </div>
                        )}
                        {identity.address && <Row label="Address" value={identity.address} />}
                      </>
                    )}
                    <Row label="Card Serial" value={identity.cardNumber} />
                    <Row label="Valid Until" value={formatDateOnly(identity.validUntil)} />
                  </dl>

                  <p
                    style={{
                      margin: "12px 0 0",
                      paddingTop: "10px",
                      borderTop: "1px dashed #DFC9A1",
                      fontSize: "12px",
                      fontWeight: 600,
                      color: "#065F46",
                      textAlign: "center",
                    }}
                  >
                    Verification confirmed by the official school server.
                  </p>
                </div>
              )}

              <p
                style={{
                  margin: "14px 0 0",
                  fontSize: "11.5px",
                  color: "#765D5D",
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
            background: "#FAF5EB",
            borderTop: "1px solid #EDE0C8",
            textAlign: "center",
            fontSize: "11px",
            color: "#765D5D",
            lineHeight: 1.45,
          }}
        >
          <div style={{ fontWeight: 700, color: "#4A0B1C" }}>
            {state.school?.name || "Sorabyte Public School"}
          </div>
          {state.school?.location && <div>{state.school.location}</div>}
          <div style={{ marginTop: "4px", fontSize: "10.5px" }}>
            Privacy notice: Only minimal non-sensitive details are shown to confirm card authenticity.
          </div>
        </footer>
      </main>
    </div>
  );
}

function Row({ label, value }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: "12px" }}>
      <dt style={{ margin: 0, color: "#765D5D", fontWeight: 600, flexShrink: 0 }}>{label}</dt>
      <dd style={{ margin: 0, color: "#32121B", fontWeight: 700, textAlign: "right", wordBreak: "break-word" }}>
        {value || "—"}
      </dd>
    </div>
  );
}
