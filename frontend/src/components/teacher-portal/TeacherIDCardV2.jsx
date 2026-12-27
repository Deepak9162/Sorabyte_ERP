import React, { useEffect, useRef, useState } from "react";
import { BookOpen, Calendar, GraduationCap, IdCard, Mail, ScanLine, Users } from "lucide-react";
import schoolLogoImg from "../../assets/schoollogo.png";

const CARD_BASE_WIDTH = 340;
const CARD_BASE_HEIGHT = 539; // Exact 54 : 85.6 CR80 aspect ratio

/**
 * TeacherIDCardV2 — Premium Burgundy, Champagne Gold & Warm Ivory
 * CR80 vertical (54mm × 85.6mm) Teacher Identity Card for Sorabyte Public School.
 * Uses a single unified SVG coordinate system (viewBox="0 0 540 856" — 10 units = 1mm)
 * for all flowing asymmetric header & footer waves and multi-layer metallic gold ribbons.
 * Zero blue anywhere.
 */
export default function TeacherIDCardV2({
  id = "lfes-teacher-id-card",
  fullName = "Teacher",
  roleLabel = "Teacher",
  photo = "",
  staffId = "",
  subject = "",
  joiningDate = "",
  email = "",
  qrUrl = "",
}) {
  const wrapperRef = useRef(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return undefined;

    const updateScale = () => {
      const available = el.clientWidth || CARD_BASE_WIDTH;
      const next = Math.min(1, available / CARD_BASE_WIDTH);
      setScale(next > 0 ? next : 1);
    };

    updateScale();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(updateScale);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", updateScale);
    return () => window.removeEventListener("resize", updateScale);
  }, []);

  const initials = String(fullName || "T")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

  const resolvedEmployeeId =
    staffId && String(staffId).trim() && String(staffId).trim() !== "—"
      ? String(staffId).trim()
      : "Not Assigned";

  // Accept ONLY server-issued QR image (data URL). Never send staff info to third-party QR services.
  const finalQrUrl = qrUrl && /^data:image\/png;base64,/i.test(qrUrl) ? qrUrl : "";

  const formattedName = String(fullName || "Teacher").trim();
  const nameFontSize =
    formattedName.length > 22 ? "15.5px" : formattedName.length > 17 ? "18px" : "21px";

  const infoRows = [
    { key: "subject", icon: BookOpen, label: "Subject", value: subject && subject !== "—" ? subject : "Not Assigned" },
    { key: "empid", icon: IdCard, label: "Employee ID", value: resolvedEmployeeId },
    { key: "doj", icon: Calendar, label: "Date of Joining", value: joiningDate && joiningDate !== "—" ? joiningDate : "Not Assigned" },
    { key: "email", icon: Mail, label: "Email", value: email && email !== "—" ? email : "Not Assigned" },
  ];

  // Symmetric curved double-leaf laurel wreath paths (left side; right side mirrored)
  const laurelPairs = [
    { outer: "M27,79 C18,78 11,72 10,66 C16,67 23,72 27,79 Z", inner: "M28,77 C30,70 31,63 27,58 C23,63 23,70 28,77 Z" },
    { outer: "M21,67 C12,65 6,58 6,52 C12,53 18,59 21,67 Z", inner: "M22,65 C25,58 26,51 22,46 C18,51 18,58 22,65 Z" },
    { outer: "M17,54 C8,51 3,43 4,37 C10,39 15,45 17,54 Z", inner: "M19,52 C22,45 24,38 20,33 C16,38 15,45 19,52 Z" },
    { outer: "M16,40 C7,36 4,28 5,22 C11,25 15,31 16,40 Z", inner: "M18,38 C22,31 24,25 22,19 C17,24 15,31 18,38 Z" },
    { outer: "M18,26 C11,21 9,13 11,8 C16,12 19,18 18,26 Z", inner: "M20,25 C25,19 28,13 27,8 C22,12 19,18 20,25 Z" },
  ];

  // Shared laurel SVG renderer so left & right branches are an exact mirrored pair
  // (SVG-level transform avoids html2canvas CSS scaleX(-1) drift during PDF export)
  const renderLaurel = (mirrored = false) => (
    <svg
      width="48"
      height="88"
      viewBox="0 0 42 88"
      fill="none"
      aria-hidden="true"
      style={{
        opacity: 0.24,
        flexShrink: 0,
        marginRight: mirrored ? 0 : "8px",
        marginLeft: mirrored ? "8px" : 0,
      }}
    >
      <g transform={mirrored ? "translate(42 0) scale(-1 1)" : undefined}>
        <path
          d="M32 82 C16 66, 12 38, 22 8"
          stroke="#C99E4E"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
        {laurelPairs.map((pair, idx) => (
          <React.Fragment key={`${mirrored ? "r" : "l"}-${idx}`}>
            <path d={pair.outer} fill="#D6AD58" />
            <path d={pair.inner} fill="#DFBE7B" />
          </React.Fragment>
        ))}
      </g>
    </svg>
  );

  return (
    <div
      ref={wrapperRef}
      style={{
        width: "100%",
        maxWidth: `${CARD_BASE_WIDTH}px`,
        height: `${Math.round(CARD_BASE_HEIGHT * scale)}px`,
        margin: "0 auto",
        position: "relative",
        overflow: "visible",
      }}
    >
      <div
        id={id}
        className="relative overflow-hidden select-none"
        style={{
          width: `${CARD_BASE_WIDTH}px`,
          height: `${CARD_BASE_HEIGHT}px`,
          transform: scale < 1 ? `scale(${scale})` : "none",
          transformOrigin: "top left",
          borderRadius: "25px",
          boxSizing: "border-box",
          fontFamily: "'Poppins', 'Montserrat', system-ui, sans-serif",
          background: "linear-gradient(180deg, #FFFBF3 0%, #FFF9EF 56%, #F7EBDB 100%)",
          border: "1.5px solid #D6AD58",
          boxShadow: "0 18px 44px rgba(57, 8, 23, 0.24), 0 4px 12px rgba(57, 8, 23, 0.12)",
          color: "#32121B",
        }}
      >
      {/* ── UNIFIED COORDINATE DECORATIVE SVG (viewBox 540 × 856 = 54mm × 85.6mm) ── */}
      <svg
        viewBox="0 0 540 856"
        preserveAspectRatio="none"
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          zIndex: 1,
          pointerEvents: "none",
        }}
      >
        <defs>
          {/* Deep Burgundy Header Gradient */}
          <linearGradient id="lfesHeadBg" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#320613" />
            <stop offset="46%" stopColor="#570D21" />
            <stop offset="100%" stopColor="#7A1D35" />
          </linearGradient>

          {/* Deep Burgundy Footer Gradient */}
          <linearGradient id="lfesFootBg" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#390817" />
            <stop offset="52%" stopColor="#570D21" />
            <stop offset="100%" stopColor="#741B32" />
          </linearGradient>

          {/* Multi-layer Champagne Gold Ribbon */}
          <linearGradient id="lfesGoldMain" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#A7792E" />
            <stop offset="22%" stopColor="#E6C16C" />
            <stop offset="48%" stopColor="#F8E4A8" />
            <stop offset="76%" stopColor="#D1A148" />
            <stop offset="100%" stopColor="#F3D88B" />
          </linearGradient>

          {/* Top-Left Diagonal Gold Ribbon */}
          <linearGradient id="lfesGoldDiag" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#A7792E" />
            <stop offset="35%" stopColor="#F5D98E" />
            <stop offset="68%" stopColor="#D6AD58" />
            <stop offset="100%" stopColor="#FFF0C4" />
          </linearGradient>

          {/* Lower Gold Shadow Layer */}
          <linearGradient id="lfesGoldShadow" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#8E6320" />
            <stop offset="50%" stopColor="#B88636" />
            <stop offset="100%" stopColor="#9A6D25" />
          </linearGradient>

          {/* Ivory Body Background */}
          <linearGradient id="lfesIvory" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FFFBF3" />
            <stop offset="60%" stopColor="#FFF8EC" />
            <stop offset="100%" stopColor="#F6E9D7" />
          </linearGradient>

          {/* Soft right-side header glow */}
          <radialGradient id="lfesHeadGlow" cx="84%" cy="34%" r="48%">
            <stop offset="0%" stopColor="#9B3851" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#570D21" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Full Ivory Canvas */}
        <rect x="0" y="0" width="540" height="856" fill="url(#lfesIvory)" />

        {/* ── PHASE 2: PROMINENT ASYMMETRIC TOP HEADER WAVE ── */}
        {/* Layer 1: Dark muted gold lower drop-ribbon behind header wave */}
        <path
          d="
            M 0 0 L 540 0 L 540 164
            C 492 212, 434 226, 356 220
            C 264 214, 152 216, 76 232
            C 42 239, 16 248, 0 258 Z
          "
          fill="url(#lfesGoldShadow)"
          opacity="0.72"
        />

        {/* Layer 2: Main champagne-gold lower ribbon */}
        <path
          d="
            M 0 0 L 540 0 L 540 156
            C 492 204, 432 220, 356 214
            C 264 207, 152 209, 76 224
            C 42 231, 16 240, 0 250 Z
          "
          fill="url(#lfesGoldMain)"
        />

        {/* Layer 3: Main deep burgundy header shape (reveals ~12–16 unit layered gold ribbon) */}
        <path
          d="
            M 0 0 L 540 0 L 540 138
            C 490 190, 428 206, 352 202
            C 260 197, 148 198, 72 210
            C 38 216, 15 224, 0 234 Z
          "
          fill="url(#lfesHeadBg)"
        />

        {/* Soft decorative wine sheen on right side of header */}
        <path
          d="
            M 0 0 L 540 0 L 540 138
            C 490 190, 428 206, 352 202
            C 260 197, 148 198, 72 210
            C 38 216, 15 224, 0 234 Z
          "
          fill="url(#lfesHeadGlow)"
        />

        {/* Top-left flowing wine arc */}
        <path
          d="M 0 0 L 194 0 C 128 66, 62 122, 0 162 Z"
          fill="#7A1D35"
          opacity="0.48"
        />

        {/* Top-left 3-layer sweeping metallic gold ribbon */}
        {/* Shadow */}
        <path
          d="M 118 0 L 146 0 C 98 58, 48 106, 0 144 L 0 116 C 42 82, 82 44, 118 0 Z"
          fill="url(#lfesGoldShadow)"
          opacity="0.6"
        />
        {/* Main diagonal ribbon */}
        <path
          d="M 112 0 L 138 0 C 92 54, 44 100, 0 136 L 0 108 C 40 76, 78 40, 112 0 Z"
          fill="url(#lfesGoldDiag)"
        />
        {/* Light gold inner highlight line */}
        <path
          d="M 119 0 C 80 44, 42 80, 0 113"
          fill="none"
          stroke="#FFF3CE"
          strokeWidth="2.5"
          opacity="0.88"
        />

        {/* Crisp light-gold highlight along the header wave crest */}
        <path
          d="
            M 0 234
            C 15 224, 38 216, 72 210
            C 148 198, 260 197, 352 202
            C 428 206, 490 190, 540 138
          "
          fill="none"
          stroke="#FFF1C6"
          strokeWidth="2.4"
          opacity="0.9"
        />

        {/* ── PHASE 3: FLOWING ASYMMETRIC BOTTOM FOOTER WAVE ── */}
        {/* Footer Layer 1: Soft dark gold upper edge shadow */}
        <path
          d="
            M 0 714
            C 66 748, 152 764, 250 764
            C 360 764, 456 748, 540 708
            L 540 856 L 0 856 Z
          "
          fill="url(#lfesGoldShadow)"
          opacity="0.62"
        />

        {/* Footer Layer 2: Main champagne-gold flowing wave ribbon */}
        <path
          d="
            M 0 718
            C 66 752, 152 768, 250 768
            C 360 768, 456 752, 540 712
            L 540 856 L 0 856 Z
          "
          fill="url(#lfesGoldMain)"
        />

        {/* Footer Layer 3: Light gold crest highlight */}
        <path
          d="
            M 0 720
            C 66 754, 152 770, 250 770
            C 360 770, 456 754, 540 714
          "
          fill="none"
          stroke="#FFF2CB"
          strokeWidth="2.4"
          opacity="0.92"
        />

        {/* Footer Layer 4: Main deep burgundy footer band (leaves ~80 units / ~50px pure burgundy for TEACHING STAFF) */}
        <path
          d="
            M 0 736
            C 70 766, 156 776, 254 776
            C 364 776, 458 764, 540 730
            L 540 856 L 0 856 Z
          "
          fill="url(#lfesFootBg)"
        />

        {/* Subtle right-side wine depth wave inside footer */}
        <path
          d="
            M 275 856
            C 356 814, 448 784, 540 744
            L 540 856 Z
          "
          fill="#8E2A45"
          opacity="0.34"
        />
      </svg>

      {/* ── FOREGROUND CONTENT STACK ── */}
      <div
        style={{
          position: "relative",
          zIndex: 2,
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
        }}
      >
        {/* 1. HEADER BRANDING (inside burgundy wave) */}
        <div
          style={{
            height: "126px",
            flexShrink: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            padding: "8px 14px 0",
          }}
        >
          {/* Lanyard Slot Cutout */}
          <div
            style={{
              width: "52px",
              height: "8.5px",
              borderRadius: "999px",
              background: "#F5ECE0",
              border: "1px solid #C9B29A",
              boxShadow: "inset 0 1px 3px rgba(57, 8, 23, 0.3)",
              marginBottom: "6px",
            }}
          />

          {/* Official School Logo */}
          <div
            style={{
              width: "46px",
              height: "46px",
              borderRadius: "50%",
              background: "#FFF9EF",
              border: "2px solid #D6AD58",
              boxShadow: "0 4px 12px rgba(24, 3, 9, 0.35)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              overflow: "hidden",
              flexShrink: 0,
            }}
          >
            <img
              src={schoolLogoImg}
              alt="Sorabyte Public School"
              crossOrigin="anonymous"
              style={{ width: "92%", height: "92%", objectFit: "contain" }}
            />
          </div>

          <h3
            style={{
              margin: "4px 0 0",
              fontSize: "17px",
              fontWeight: 700,
              color: "#FFF9EC",
              textAlign: "center",
              lineHeight: 1.08,
              fontFamily: "'Cormorant Garamond', 'Playfair Display', Georgia, serif",
              letterSpacing: "0.25px",
              whiteSpace: "nowrap",
              textShadow: "0 1px 3px rgba(24, 3, 9, 0.45)",
            }}
          >
            Sorabyte Public School
          </h3>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
              marginTop: "3px",
            }}
          >
            <span style={{ width: "26px", height: "1px", background: "linear-gradient(90deg, transparent, #D6AD58)" }} />
            <span
              style={{
                fontSize: "8.2px",
                fontWeight: 700,
                color: "#F5E2A5",
                letterSpacing: "1.3px",
                whiteSpace: "nowrap",
              }}
            >
              CITY, STATE
            </span>
            <span style={{ width: "26px", height: "1px", background: "linear-gradient(90deg, #D6AD58, transparent)" }} />
          </div>
        </div>

        {/* 2. MIDDLE IVORY CONTENT AREA (clear of top & bottom waves) */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            padding: "18px 0 34px",
          }}
        >
          {/* Gold TEACHER ID CARD Pill */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
              padding: "0 20px",
              flexShrink: 0,
            }}
          >
            <span style={{ flex: 1, maxWidth: "34px", height: "1px", background: "linear-gradient(90deg, transparent, #C89B43)" }} />
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                background: "linear-gradient(90deg, #C89B43, #F5E2A5 50%, #D6AD58)",
                color: "#390817",
                fontSize: "9.5px",
                fontWeight: 800,
                letterSpacing: "1px",
                padding: "3.5px 14px",
                borderRadius: "999px",
                boxShadow: "0 2px 6px rgba(57, 8, 23, 0.14)",
                border: "1px solid #F7E8B5",
                whiteSpace: "nowrap",
              }}
            >
              {React.createElement(IdCard, { size: 12, strokeWidth: 2.3 })}
              <span>TEACHER ID CARD</span>
            </span>
            <span style={{ flex: 1, maxWidth: "34px", height: "1px", background: "linear-gradient(90deg, #C89B43, transparent)" }} />
          </div>

          {/* Teacher Photograph + Symmetric Laurel Wreaths */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
              marginTop: "2px",
            }}
          >
            {renderLaurel(false)}

            <div
              style={{
                width: "94px",
                height: "96px",
                borderRadius: "15px",
                padding: "2.5px",
                background: "linear-gradient(135deg, #B88636, #F5E2A5, #D6AD58)",
                boxShadow: "0 5px 14px rgba(57, 8, 23, 0.18)",
              }}
            >
              <div
                style={{
                  width: "100%",
                  height: "100%",
                  borderRadius: "12.5px",
                  overflow: "hidden",
                  background: "#570D21",
                  color: "#FFF9EC",
                  border: "2px solid #FFF9EF",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "26px",
                  fontWeight: 800,
                }}
              >
                {photo ? (
                  <img
                    src={photo}
                    alt={formattedName}
                    crossOrigin="anonymous"
                    style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "center top" }}
                  />
                ) : (
                  initials
                )}
              </div>
            </div>

            {renderLaurel(true)}
          </div>

          {/* Name & Designation Pill */}
          <div style={{ textAlign: "center", padding: "0 16px", flexShrink: 0 }}>
            <h4
              style={{
                margin: "0 0 3px",
                fontSize: nameFontSize,
                fontWeight: 800,
                fontFamily: "'Cormorant Garamond', 'Playfair Display', Georgia, serif",
                color: "#390817",
                lineHeight: 1.06,
                letterSpacing: "0.1px",
                wordBreak: "break-word",
              }}
            >
              {formattedName}
            </h4>

            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                background: "linear-gradient(135deg, #390817, #570D21 55%, #741B32)",
                color: "#FFF9EC",
                fontSize: "9.5px",
                fontWeight: 700,
                padding: "2.5px 15px",
                borderRadius: "999px",
                border: "1px solid #D6AD58",
                boxShadow: "0 2px 6px rgba(57, 8, 23, 0.16)",
              }}
            >
              {React.createElement(GraduationCap, { size: 11.5, strokeWidth: 2.3, style: { color: "#F5E2A5" } })}
              <span>{roleLabel || "Teacher"}</span>
            </span>
          </div>

          {/* Employee Information Panel (NO assigned classes) */}
          <div style={{ padding: "0 18px", flexShrink: 0 }}>
            <div
              style={{
                background: "linear-gradient(180deg, #FBF2E4, #F5E9D6)",
                borderRadius: "10px",
                padding: "2px 12px",
              }}
            >
              {infoRows.map((row, idx) => (
                <div
                  key={row.key}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "18px 84px 9px 1fr",
                    alignItems: "center",
                    padding: "3.5px 0",
                    borderBottom: idx < infoRows.length - 1 ? "0.8px solid #E2CBA0" : "none",
                    fontSize: "9.8px",
                    lineHeight: 1.2,
                  }}
                >
                  {React.createElement(row.icon, {
                    size: 11.5,
                    strokeWidth: 2.1,
                    style: { color: "#570D21" },
                  })}
                  <span style={{ fontWeight: 700, color: "#6E5252" }}>{row.label}</span>
                  <span style={{ fontWeight: 700, color: "#570D21" }}>:</span>
                  <span
                    style={{
                      fontWeight: 600,
                      color: row.value === "Not Assigned" ? "#8E6F6F" : "#32121B",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                    title={String(row.value)}
                  >
                    {row.value}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* QR Code Verification & Principal Signature */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "66px 1px auto 1fr",
              alignItems: "center",
              gap: "8px",
              padding: "0 20px 2px 34px",
              flexShrink: 0,
            }}
          >
            <div
              style={{
                width: "64px",
                height: "64px",
                padding: "3.5px",
                background: "#FFFFFF",
                borderRadius: "9px",
                border: "1.4px solid #570D21",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                boxShadow: "0 2px 6px rgba(57, 8, 23, 0.1)",
              }}
            >
              {finalQrUrl ? (
                <img
                  src={finalQrUrl}
                  alt="Scan to verify staff ID"
                  style={{ width: "100%", height: "100%", objectFit: "contain" }}
                />
              ) : (
                <div
                  style={{
                    fontSize: "7px",
                    fontWeight: 800,
                    color: "#765D5D",
                    textAlign: "center",
                    lineHeight: 1.25,
                    letterSpacing: "0.3px",
                  }}
                >
                  QR
                  <br />
                  PENDING
                  <br />
                  ISSUE
                </div>
              )}
            </div>

            <div style={{ width: "1px", height: "48px", background: "#D6AD58" }} />

            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "2px" }}>
              {React.createElement(ScanLine, { size: 16, strokeWidth: 2.2, style: { color: "#570D21" } })}
              <span
                style={{
                  fontSize: "8px",
                  fontWeight: 800,
                  color: "#570D21",
                  textAlign: "center",
                  lineHeight: 1.12,
                }}
              >
                Scan to
                <br />
                Verify
              </span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end" }}>
              <img
                src="/assets/official/principal-signature.png"
                alt="Principal Signature"
                crossOrigin="anonymous"
                style={{
                  height: "25px",
                  width: "auto",
                  objectFit: "contain",
                  filter: "contrast(1.9) brightness(0.45)",
                  marginBottom: "1px",
                }}
              />
              <div
                style={{
                  width: "100%",
                  maxWidth: "96px",
                  borderTop: "1.1px solid #D6AD58",
                  paddingTop: "2px",
                  textAlign: "center",
                  fontSize: "9px",
                  fontWeight: 700,
                  color: "#32121B",
                }}
              >
                Principal
              </div>
            </div>
          </div>
        </div>

        {/* 3. FOOTER LABEL (safely centered INSIDE pure burgundy wave, well below gold ribbon) */}
        <div
          style={{
            height: "44px",
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "8px",
            color: "#FFF9EC",
            paddingBottom: "3px",
          }}
        >
          {React.createElement(Users, { size: 14.5, strokeWidth: 2.2, style: { color: "#F5E2A5" } })}
          <span style={{ width: "1px", height: "12px", background: "#D6AD58" }} />
          <span style={{ fontSize: "10px", fontWeight: 800, letterSpacing: "1.8px" }}>
            TEACHING STAFF
          </span>
        </div>
      </div>
      </div>
    </div>
  );
}
