import React, { useId, useState } from "react";
import schoolLogoImg from "../../assets/schoollogo.png";
import "./idCardApproved.css";

const DEFAULT_SCHOOL_NAME = "SORABYTE PUBLIC SCHOOL";
const DEFAULT_CITY = "CITY, STATE";
const DEFAULT_PRINCIPAL_SIGN = "/assets/official/principal-signature.png";
const FONT_CONDENSED = "'Roboto Condensed', 'Inter', Arial, sans-serif";

const formatLongDate = (value) => {
  if (!value) return "—";
  try {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "—";
    return d
      .toLocaleDateString("en-GB", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "long",
        year: "numeric",
      })
      .toUpperCase();
  } catch {
    return "—";
  }
};

const formatValidUntil = (value) => {
  if (!value) return "MARCH 2027";
  try {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "MARCH 2027";
    return d
      .toLocaleDateString("en-GB", {
        timeZone: "Asia/Kolkata",
        month: "long",
        year: "numeric",
      })
      .toUpperCase();
  } catch {
    return "MARCH 2027";
  }
};

const formatIndianPhone = (value) => {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length === 10) {
    return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  if (digits.length === 12 && digits.startsWith("91")) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return value ? String(value).trim() : "—";
};

const getInitials = (name) =>
  String(name || "?")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase() || "?";

const safeText = (value, fallback = "—") => {
  if (value === null || value === undefined) return fallback;
  const s = String(value).trim();
  if (!s || s.toLowerCase() === "unknown" || s.toLowerCase() === "n/a") return fallback;
  return s;
};

/**
 * Computes auto-shrunk font size so long strings always fit cleanly inside maxChars.
 */
const fitFontSize = (text, baseSize, maxChars, minSize = 12) => {
  const len = String(text || "").length;
  if (len <= maxChars) return baseSize;
  const scaled = (baseSize * maxChars) / len;
  return Math.max(minSize, Math.round(scaled * 10) / 10);
};

/* ── Legacy HTML photo helper (kept for StaffIdCardCR80) ── */
function CardPhoto({ photoUrl, name }) {
  const [failed, setFailed] = useState(false);

  if (!photoUrl || failed) {
    return <span className="lfes-id-photo-initials">{getInitials(name)}</span>;
  }

  return (
    <img
      src={photoUrl}
      alt={name}
      crossOrigin="anonymous"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

/**
 * Wraps long single-line text into at most two lines at a word boundary.
 */
const wrapTwoLines = (text, maxChars = 26) => {
  const clean = String(text || "").trim();
  if (clean.length <= maxChars) return [clean];
  const breakIdx = clean.lastIndexOf(" ", maxChars);
  if (breakIdx > 0) {
    return [clean.slice(0, breakIdx).trim(), clean.slice(breakIdx + 1).trim()];
  }
  return [clean.slice(0, maxChars), clean.slice(maxChars)];
};

/**
 * Single responsive pure-SVG Student ID Card (`viewBox="0 0 575 935"`, `rx="28"`).
 * Zero image-based backgrounds, unique `useId()` defs for safe multi-card rendering,
 * crisp 1:1 preview/print/PDF fidelity across every browser & `html2canvas-pro`.
 *
 * Displays: STUDENT ID, FATHER'S NAME, D.O.B, PHONE, ADDRESS.
 */
export function StudentIdCardCR80({
  id,
  name = "Student",
  className = "",
  section = "",
  studentId,
  rollNo,
  rollNumber,
  admNo,
  admissionNumber,
  father,
  fatherName,
  dob = null,
  phone = "",
  address = "",
  schoolName = DEFAULT_SCHOOL_NAME,
  city = DEFAULT_CITY,
  photo,
  photoUrl,
  logo = schoolLogoImg,
  signature = DEFAULT_PRINCIPAL_SIGN,
  qr,
  qrDataUrl,
  showSlotGuide = true,
  width = 320,
  scale = 1,
}) {
  const reactUid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const uid = `st-${reactUid}`;
  const [failedPhotoSrc, setFailedPhotoSrc] = useState("");

  const resolvedName = safeText(name, "STUDENT").toUpperCase();
  const resolvedRoll = safeText(rollNo ?? rollNumber, "");
  const resolvedStudentId = safeText(studentId ?? admNo ?? admissionNumber).toUpperCase();
  const resolvedFather = safeText(father ?? fatherName).toUpperCase();
  const resolvedDob = formatLongDate(dob);
  const resolvedPhone = formatIndianPhone(phone);
  const resolvedAddress = safeText(address).toUpperCase();
  const resolvedSchool = safeText(schoolName, DEFAULT_SCHOOL_NAME).toUpperCase();
  const resolvedCity = safeText(city, DEFAULT_CITY).toUpperCase();
  const resolvedPhoto = photo ?? photoUrl ?? "";
  const resolvedQrRaw = qr ?? qrDataUrl ?? "";
  const validQr =
    resolvedQrRaw && /^(data:image\/(png|jpeg|webp);base64,|https?:\/\/|\/)/i.test(resolvedQrRaw)
      ? resolvedQrRaw
      : "";

  const classPart = [safeText(className, ""), safeText(section, "")].filter(Boolean).join(" – ");
  const subtitleParts = [];
  if (classPart) {
    subtitleParts.push(
      classPart.toUpperCase().startsWith("CLASS") ? classPart.toUpperCase() : `CLASS ${classPart.toUpperCase()}`,
    );
  }
  if (resolvedRoll) {
    subtitleParts.push(`ROLL NO: ${String(resolvedRoll).padStart(2, "0")}`);
  }
  const subtitleText = subtitleParts.join(" • ");

  const addressLines = wrapTwoLines(resolvedAddress, 25);
  const rows = [
    { label: "STUDENT ID", value: resolvedStudentId },
    { label: "FATHER'S NAME", value: resolvedFather },
    { label: "D.O.B", value: resolvedDob },
    { label: "PHONE", value: resolvedPhone },
    { label: "ADDRESS", value: resolvedAddress, lines: addressLines },
  ];

  const effectiveWidth = Math.round(Number(width || 320) * (Number(scale) > 0 ? Number(scale) : 1));
  const effectiveHeight = Math.round((effectiveWidth * 935) / 575);

  const nameFontSize = fitFontSize(resolvedName, 37, 17, 23);
  const subtitleFontSize = fitFontSize(subtitleText, 19.5, 29, 13.5);
  const schoolFontSize = fitFontSize(resolvedSchool, 31, 28, 20);

  const rowStartY = 576;
  const rowGap = 24;

  return (
    <div
      id={id}
      className="lfes-id-card lfes-id-card--svg"
      style={{
        width: `${effectiveWidth}px`,
        height: `${effectiveHeight}px`,
        borderRadius: `${Math.round((28 * effectiveWidth) / 575)}px`,
        background: "transparent",
        boxShadow: "none",
      }}
    >
      <svg
        viewBox="0 0 575 935"
        width="100%"
        height="100%"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label={`Student ID Card for ${resolvedName}`}
        style={{
          display: "block",
          width: "100%",
          height: "100%",
          fontFamily: FONT_CONDENSED,
        }}
      >
        <defs>
          {/* Card Outer Clip (rx=28) */}
          <clipPath id={`${uid}-card-clip`}>
            <rect x="0" y="0" width="575" height="935" rx="28" ry="28" />
          </clipPath>

          {/* Photo Circle Clip */}
          <clipPath id={`${uid}-photo-clip`}>
            <circle cx="287.5" cy="322" r="131" />
          </clipPath>

          {/* Logo Circle Clip */}
          <clipPath id={`${uid}-logo-clip`}>
            <circle cx="287.5" cy="754" r="52" />
          </clipPath>

          {/* 1. Pale green-white ambient card background */}
          <linearGradient id={`${uid}-bg`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f2f9eb" />
            <stop offset="36%" stopColor="#fbfff8" />
            <stop offset="72%" stopColor="#f1f8ea" />
            <stop offset="100%" stopColor="#e5f1d9" />
          </linearGradient>

          <radialGradient id={`${uid}-bg-glow`} cx="50%" cy="32%" r="58%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#e7f3dc" stopOpacity="0" />
          </radialGradient>

          {/* 2. Top-left 3 overlapping glossy 3D translucent green circles */}
          {/* Circle 3 (bottom deep forest, balanced) */}
          <radialGradient id={`${uid}-c3`} cx="44%" cy="38%" r="72%" fx="58%" fy="24%">
            <stop offset="0%" stopColor="#3c733d" stopOpacity="0.92" />
            <stop offset="52%" stopColor="#2a582e" stopOpacity="0.96" />
            <stop offset="100%" stopColor="#1e4422" stopOpacity="0.97" />
          </radialGradient>
          {/* Circle 2 (middle medium translucent green) */}
          <radialGradient id={`${uid}-c2`} cx="48%" cy="46%" r="72%" fx="64%" fy="30%">
            <stop offset="0%" stopColor="#609b52" stopOpacity="0.80" />
            <stop offset="48%" stopColor="#437a40" stopOpacity="0.88" />
            <stop offset="100%" stopColor="#26502a" stopOpacity="0.84" />
          </radialGradient>
          <radialGradient id={`${uid}-c2-fade`} cx="56%" cy="32%" r="68%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
            <stop offset="68%" stopColor="#ffffff" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0.16" />
          </radialGradient>
          <mask id={`${uid}-c2-mask`}>
            <circle cx="14" cy="36" r="122" fill={`url(#${uid}-c2-fade)`} />
          </mask>
          {/* Circle 1 (topmost light glossy emerald) */}
          <radialGradient id={`${uid}-c1`} cx="56%" cy="52%" r="74%" fx="74%" fy="68%">
            <stop offset="0%" stopColor="#a0d57d" stopOpacity="0.86" />
            <stop offset="42%" stopColor="#67a154" stopOpacity="0.85" />
            <stop offset="82%" stopColor="#3c733c" stopOpacity="0.88" />
            <stop offset="100%" stopColor="#2c592f" stopOpacity="0.82" />
          </radialGradient>
          <radialGradient id={`${uid}-c1-sheen`} cx="74%" cy="76%" r="54%">
            <stop offset="0%" stopColor="#e2f8cf" stopOpacity="0.52" />
            <stop offset="50%" stopColor="#93cb72" stopOpacity="0.15" />
            <stop offset="100%" stopColor="#3c733d" stopOpacity="0" />
          </radialGradient>

          {/* 3. Large circular header ring */}
          <linearGradient id={`${uid}-ring-body`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#619955" />
            <stop offset="28%" stopColor="#244a27" />
            <stop offset="55%" stopColor="#4c8546" />
            <stop offset="80%" stopColor="#1f4422" />
            <stop offset="100%" stopColor="#659e56" />
          </linearGradient>
          <linearGradient id={`${uid}-ring-hi`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#ebfce0" stopOpacity="0.9" />
            <stop offset="50%" stopColor="#b5e099" stopOpacity="0.52" />
            <stop offset="100%" stopColor="#f5ffef" stopOpacity="0.86" />
          </linearGradient>

          {/* 4. Lanyard slot shadow */}
          <linearGradient id={`${uid}-slot`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#cfd6d9" />
            <stop offset="55%" stopColor="#e7ebed" />
            <stop offset="100%" stopColor="#f8fafb" />
          </linearGradient>

          {/* 5. STUDENT ID Pill */}
          <linearGradient id={`${uid}-pill-bg`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#4e8e4b" />
            <stop offset="46%" stopColor="#28562a" />
            <stop offset="100%" stopColor="#16321a" />
          </linearGradient>
          <linearGradient id={`${uid}-pill-gloss`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ecffe0" stopOpacity="0.56" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0.03" />
          </linearGradient>
          <linearGradient id={`${uid}-pill-rim`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#d9f7c8" stopOpacity="0.88" />
            <stop offset="55%" stopColor="#4a8048" stopOpacity="0.38" />
            <stop offset="100%" stopColor="#102512" stopOpacity="0.65" />
          </linearGradient>

          {/* 6. Photo Ring */}
          <linearGradient id={`${uid}-photo-ring`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#8cc173" />
            <stop offset="28%" stopColor="#42783f" />
            <stop offset="62%" stopColor="#1e4021" />
            <stop offset="86%" stopColor="#18331a" />
            <stop offset="100%" stopColor="#6da45a" />
          </linearGradient>

          {/* 11. Bottom 3D Waves (light, medium, dark green) */}
          <linearGradient id={`${uid}-wave-light`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#b9dba0" stopOpacity="0.90" />
            <stop offset="48%" stopColor="#88bc6e" stopOpacity="0.86" />
            <stop offset="100%" stopColor="#4d8346" stopOpacity="0.84" />
          </linearGradient>
          <linearGradient id={`${uid}-wave-mid`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#265229" />
            <stop offset="50%" stopColor="#376d37" />
            <stop offset="100%" stopColor="#1f4522" />
          </linearGradient>
          <linearGradient id={`${uid}-wave-dark`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#112714" />
            <stop offset="48%" stopColor="#1c3f20" />
            <stop offset="100%" stopColor="#102513" />
          </linearGradient>
          <linearGradient id={`${uid}-wave-sweep`} x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" stopColor="#16341a" stopOpacity="0.88" />
            <stop offset="55%" stopColor="#346734" stopOpacity="0.62" />
            <stop offset="100%" stopColor="#649c54" stopOpacity="0.68" />
          </linearGradient>

          {/* Soft Filters */}
          <filter id={`${uid}-soft-shadow`} x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="8" stdDeviation="10" floodColor="#143218" floodOpacity="0.22" />
          </filter>
          <filter id={`${uid}-pill-glow`} x="-20%" y="-40%" width="140%" height="200%">
            <feDropShadow dx="0" dy="5" stdDeviation="6" floodColor="#1b4d22" floodOpacity="0.34" />
          </filter>
          <filter id={`${uid}-logo-glow`} x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="0" dy="6" stdDeviation="9" floodColor="#0d2611" floodOpacity="0.36" />
          </filter>
          <filter id={`${uid}-qr-shadow`} x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="0" dy="7" stdDeviation="9" floodColor="#132e16" floodOpacity="0.18" />
          </filter>
          <filter id={`${uid}-merge-blur`} x="-15%" y="-15%" width="130%" height="130%">
            <feGaussianBlur stdDeviation="3.5" />
          </filter>
          <radialGradient id={`${uid}-sparkle`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#dcf6c8" stopOpacity="0.5" />
            <stop offset="100%" stopColor="#dcf6c8" stopOpacity="0" />
          </radialGradient>
        </defs>

        <g clipPath={`url(#${uid}-card-clip)`}>
          {/* 1. Background */}
          <rect x="0" y="0" width="575" height="935" fill={`url(#${uid}-bg)`} />
          <rect x="0" y="0" width="575" height="935" fill={`url(#${uid}-bg-glow)`} />

          {/* 3. Large thick dark-green circular ring running behind header & photo */}
          <circle
            cx="287.5"
            cy="76"
            r="198"
            fill="none"
            stroke="rgba(22, 48, 24, 0.12)"
            strokeWidth="33"
          />
          <circle
            cx="287.5"
            cy="76"
            r="198"
            fill="none"
            stroke="#18361b"
            strokeWidth="25"
          />
          <circle
            cx="287.5"
            cy="76"
            r="198"
            fill="none"
            stroke={`url(#${uid}-ring-body)`}
            strokeWidth="21"
          />
          <circle
            cx="287.5"
            cy="76"
            r="193"
            fill="none"
            stroke={`url(#${uid}-ring-hi)`}
            strokeWidth="4.2"
            opacity="0.82"
          />
          <circle
            cx="287.5"
            cy="76"
            r="188.5"
            fill="none"
            stroke="#f4ffec"
            strokeWidth="1.4"
            opacity="0.62"
          />

          {/* 2. Top-left 3 overlapping glossy 3D translucent green circles */}
          <g>
            {/* Circle 3 — lower deep forest glass */}
            <circle cx="-4" cy="96" r="118" fill={`url(#${uid}-c3)`} />
            {/* Circle 2 — middle medium translucent glass, masked to blend into Circle 3 */}
            <circle cx="14" cy="36" r="122" fill={`url(#${uid}-c2)`} mask={`url(#${uid}-c2-mask)`} />
            {/* Soft transition bridge merging Circle 2 & 3 */}
            <path
              d="M -12 132 C 30 124, 74 102, 108 62"
              fill="none"
              stroke="#76b262"
              strokeWidth="10"
              opacity="0.22"
              filter={`url(#${uid}-merge-blur)`}
            />
            {/* Circle 1 — topmost light glossy emerald glass */}
            <circle cx="76" cy="-22" r="118" fill={`url(#${uid}-c1)`} />
            <circle cx="76" cy="-22" r="118" fill={`url(#${uid}-c1-sheen)`} />
          </g>

          {/* 4. White rounded lanyard slot at top centre */}
          {showSlotGuide && (
            <g className="lfes-id-slot-svg">
              <rect
                x="220"
                y="40"
                width="135"
                height="29"
                rx="14.5"
                fill={`url(#${uid}-slot)`}
                stroke="#ffffff"
                strokeWidth="1.5"
              />
              <rect
                x="221.5"
                y="41.5"
                width="132"
                height="26"
                rx="13"
                fill="none"
                stroke="rgba(15, 23, 42, 0.14)"
                strokeWidth="1.2"
              />
            </g>
          )}

          {/* 5. "STUDENT ID" glossy pill */}
          <g filter={`url(#${uid}-pill-glow)`}>
            <rect
              x="189.5"
              y="112"
              width="196"
              height="44"
              rx="22"
              fill={`url(#${uid}-pill-bg)`}
              stroke={`url(#${uid}-pill-rim)`}
              strokeWidth="2.2"
            />
            <rect
              x="204"
              y="115"
              width="167"
              height="16.5"
              rx="8.25"
              fill={`url(#${uid}-pill-gloss)`}
            />
            <text
              x="287.5"
              y="142"
              textAnchor="middle"
              fill="#ffffff"
              fontSize="24"
              fontWeight="700"
              letterSpacing="1.2"
            >
              STUDENT ID
            </text>
          </g>

          {/* 6. Large circular photo (~50% card width = 288px) with 3D green ring & white border */}
          <g filter={`url(#${uid}-soft-shadow)`}>
            <circle cx="287.5" cy="322" r="144" fill={`url(#${uid}-photo-ring)`} />
          </g>
          <circle cx="287.5" cy="322" r="135" fill="#ffffff" />
          <circle cx="287.5" cy="322" r="131" fill="#eef3ee" />
          {resolvedPhoto && failedPhotoSrc !== resolvedPhoto ? (
            <image
              href={resolvedPhoto}
              x="156.5"
              y="191"
              width="262"
              height="262"
              preserveAspectRatio="xMidYMin slice"
              clipPath={`url(#${uid}-photo-clip)`}
              crossOrigin="anonymous"
              onError={() => setFailedPhotoSrc(resolvedPhoto)}
            />
          ) : (
            <text
              x="287.5"
              y="346"
              textAnchor="middle"
              fill="#224a26"
              fontSize="76"
              fontWeight="700"
              letterSpacing="2"
            >
              {getInitials(resolvedName)}
            </text>
          )}
          <circle
            cx="287.5"
            cy="322"
            r="131"
            fill="none"
            stroke="rgba(22, 52, 24, 0.14)"
            strokeWidth="1.5"
          />

          {/* 7. Student Name & Class/Roll Subtitle */}
          <text
            x="287.5"
            y="508"
            textAnchor="middle"
            fill="#1f3d24"
            fontSize={nameFontSize}
            fontWeight="700"
            letterSpacing="0.8"
          >
            {resolvedName}
          </text>
          {subtitleText && (
            <text
              x="287.5"
              y="540"
              textAnchor="middle"
              fill="#2f5634"
              fontSize={subtitleFontSize}
              fontWeight="600"
              letterSpacing="0.7"
            >
              {subtitleText}
            </text>
          )}

          {/* 8. Aligned 5-row details block with colon column */}
          <g fill="#182419" fontSize="16">
            {rows.map((row, idx) => {
              const y = rowStartY + idx * rowGap;
              if (row.lines && row.lines.length > 1) {
                const line1Size = fitFontSize(row.lines[0], 15.5, 26, 11.5);
                const line2Size = fitFontSize(row.lines[1], 15.5, 26, 11.5);
                return (
                  <g key={row.label}>
                    <text x="68" y={y} textAnchor="start" fontWeight="700" letterSpacing="0.2">
                      {row.label}
                    </text>
                    <text x="192" y={y} textAnchor="middle" fontWeight="700">
                      :
                    </text>
                    <text x="206" y={y} textAnchor="start" fontSize={line1Size} fontWeight="600">
                      {row.lines[0]}
                    </text>
                    <text x="206" y={y + 18} textAnchor="start" fontSize={line2Size} fontWeight="600">
                      {row.lines[1]}
                    </text>
                  </g>
                );
              }
              const valSize = fitFontSize(row.value, 16, 26, 11.5);
              return (
                <g key={row.label}>
                  <text x="68" y={y} textAnchor="start" fontWeight="700" letterSpacing="0.2">
                    {row.label}
                  </text>
                  <text x="192" y={y} textAnchor="middle" fontWeight="700">
                    :
                  </text>
                  <text x="206" y={y} textAnchor="start" fontSize={valSize} fontWeight="600">
                    {row.value}
                  </text>
                </g>
              );
            })}
          </g>

          {/* 11. Bottom: Three layered 3D waves rising left to right + sparkle */}
          {/* Light green wave (thin glossy edge ribbon) */}
          <path
            d="M 0 694 C 140 784, 386 788, 575 544 L 575 586 C 390 806, 146 802, 0 718 Z"
            fill={`url(#${uid}-wave-light)`}
          />
          <path
            d="M 0 697 C 142 787, 388 790, 575 548"
            fill="none"
            stroke="#f5ffed"
            strokeWidth="3.5"
            opacity="0.72"
          />

          {/* Medium emerald wave */}
          <path
            d="M 0 716 C 146 798, 390 802, 575 574 L 575 812 L 0 812 Z"
            fill={`url(#${uid}-wave-mid)`}
          />

          {/* Dominant deep forest-green wave base */}
          <path
            d="M 0 746 C 154 816, 400 810, 575 628 L 575 935 L 0 935 Z"
            fill={`url(#${uid}-wave-dark)`}
          />

          {/* Translucent bottom-right 3D glass sweep & glossy edge */}
          <path
            d="M 332 935 C 430 868, 502 798, 575 686 L 575 935 Z"
            fill={`url(#${uid}-wave-sweep)`}
            opacity="0.54"
          />
          <path
            d="M 338 935 C 434 870, 504 800, 575 692"
            fill="none"
            stroke="#d4f2c2"
            strokeWidth="2"
            opacity="0.32"
          />

          {/* Faint sparkle at bottom-right */}
          <g transform="translate(534, 876)" opacity="0.26">
            <path d="M0 -15 L3.2 -3.2 L15 0 L3.2 3.2 L0 15 L-3.2 3.2 L-15 0 L-3.2 -3.2 Z" fill={`url(#${uid}-sparkle)`} />
            <path d="M0 -9 L1.8 -1.8 L9 0 L1.8 1.8 L0 9 L-1.8 1.8 L-9 0 L-1.8 -1.8 Z" fill="#ecffe0" opacity="0.65" />
          </g>

          {/* 9. Principal Signature with line at bottom-left (strictly below rows) */}
          <g>
            {signature && (
              <image
                href={signature}
                x="68"
                y="704"
                width="118"
                height="36"
                preserveAspectRatio="xMidYMid meet"
                crossOrigin="anonymous"
              />
            )}
            <line
              x1="68"
              y1="744"
              x2="186"
              y2="744"
              stroke="#2d4730"
              strokeWidth="1.2"
              opacity="0.65"
            />
            <text
              x="127"
              y="763"
              textAnchor="middle"
              fill="#1b2b1c"
              fontSize="14.5"
              fontWeight="600"
            >
              Principal
            </text>
          </g>

          {/* 10. QR Code in white rounded box on the right */}
          <g filter={`url(#${uid}-qr-shadow)`}>
            <rect
              x="434"
              y="608"
              width="112"
              height="112"
              rx="14"
              fill="#ffffff"
              stroke="#e5ece2"
              strokeWidth="1.5"
            />
          </g>
          {validQr ? (
            <image
              href={validQr}
              x="442"
              y="616"
              width="96"
              height="96"
              preserveAspectRatio="xMidYMid meet"
              style={{ imageRendering: "pixelated" }}
            />
          ) : (
            <g>
              <rect
                x="444"
                y="618"
                width="92"
                height="92"
                rx="8"
                fill="#f8faf8"
                stroke="#94a3b8"
                strokeWidth="1.5"
                strokeDasharray="5 4"
              />
              <text
                x="490"
                y="660"
                textAnchor="middle"
                fill="#64748b"
                fontSize="13"
                fontWeight="700"
              >
                QR
              </text>
              <text
                x="490"
                y="677"
                textAnchor="middle"
                fill="#64748b"
                fontSize="12"
                fontWeight="600"
              >
                PENDING
              </text>
            </g>
          )}

          {/* 12. Circular school logo centred over the waves with white rim & soft glow */}
          <g filter={`url(#${uid}-logo-glow)`}>
            <circle cx="287.5" cy="754" r="61" fill="#ffffff" />
          </g>
          <circle cx="287.5" cy="754" r="56.5" fill="#29542b" />
          <circle cx="287.5" cy="754" r="52.5" fill="#ffffff" />
          <image
            href={logo}
            x="235.5"
            y="702"
            width="104"
            height="104"
            preserveAspectRatio="xMidYMid meet"
            clipPath={`url(#${uid}-logo-clip)`}
            crossOrigin="anonymous"
          />

          {/* 13. School name in bold white uppercase + city below */}
          <text
            x="287.5"
            y="868"
            textAnchor="middle"
            fill="#ffffff"
            fontSize={schoolFontSize}
            fontWeight="700"
            letterSpacing="0.9"
          >
            {resolvedSchool}
          </text>
          <text
            x="287.5"
            y="901"
            textAnchor="middle"
            fill="rgba(255, 255, 255, 0.94)"
            fontSize="18.5"
            fontWeight="500"
            letterSpacing="1.8"
          >
            {resolvedCity}
          </text>

          {/* Subtle glossy PVC inner rim highlight */}
          <rect
            x="1.5"
            y="1.5"
            width="572"
            height="932"
            rx="27"
            ry="27"
            fill="none"
            stroke="rgba(255, 255, 255, 0.65)"
            strokeWidth="2.5"
          />
        </g>
      </svg>
    </div>
  );
}

/**
 * Approved Royal Purple & Silver-Gray Staff CR80 ID Card.
 * Renders exact server-issued QR PNG data URL (never sends PII to external services).
 */
export function StaffIdCardCR80({
  id,
  name = "Staff Member",
  designation = "",
  employeeId = "",
  bloodGroup = "",
  joiningDate = null,
  contact = "",
  validUntil = null,
  photoUrl = "",
  qrDataUrl = "",
  showSlotGuide = true,
  scale = 1,
}) {
  const reactUid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const gradPrefix = `sf-${reactUid}`;
  const validQr = qrDataUrl && /^data:image\/png;base64,/i.test(qrDataUrl) ? qrDataUrl : "";

  const rows = [
    { label: "EMP ID", value: safeText(employeeId) },
    { label: "BLOOD GROUP", value: safeText(bloodGroup) },
    { label: "D.O.J", value: formatLongDate(joiningDate) },
    { label: "CONTACT", value: formatIndianPhone(contact) },
    { label: "VALID UNTIL", value: formatValidUntil(validUntil) },
  ];

  return (
    <div
      id={id}
      className="lfes-id-card lfes-id-card--staff"
      style={scale !== 1 ? { transform: `scale(${scale})`, transformOrigin: "top center" } : undefined}
    >
      <svg viewBox="0 0 320 507" className="lfes-id-bg-svg" aria-hidden="true">
        <defs>
          <linearGradient id={`${gradPrefix}-foot`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#2d1352" />
            <stop offset="60%" stopColor="#3a235b" />
            <stop offset="100%" stopColor="#281147" />
          </linearGradient>
        </defs>

        <circle
          cx="160"
          cy="42"
          r="112"
          fill="none"
          stroke="#472e67"
          strokeWidth="12"
          opacity="0.92"
        />
        <circle cx="14" cy="24" r="68" fill="#472e67" opacity="0.92" />
        <circle cx="62" cy="14" r="46" fill="#6b4e88" opacity="0.62" />
        <circle cx="2" cy="68" r="42" fill="#3a235b" opacity="0.95" />
        <path
          d="M 0 364 C 76 414, 218 408, 320 278 L 320 420 L 0 420 Z"
          fill="#bcbdbf"
        />
        <path
          d="M 0 396 C 86 438, 226 432, 320 330 L 320 507 L 0 507 Z"
          fill={`url(#${gradPrefix}-foot)`}
        />
        <path
          d="M 192 507 C 248 456, 286 414, 320 356 L 320 507 Z"
          fill="#2c1b47"
          opacity="0.92"
        />
        <path
          d="M 226 507 C 272 470, 298 442, 320 396 L 320 507 Z"
          fill="#472e67"
          opacity="0.45"
        />
      </svg>

      {showSlotGuide && <div className="lfes-id-slot-guide" aria-hidden="true" />}
      <div className="lfes-id-pill">STAFF ID</div>
      <div className="lfes-id-photo-ring">
        <div className="lfes-id-photo-inner">
          <CardPhoto key={photoUrl || "none"} photoUrl={photoUrl} name={name} />
        </div>
      </div>
      <div className="lfes-id-identity">
        <h3 className="lfes-id-name" style={{ fontSize: `${fitFontSize(name, 17.5, 17, 12.5)}px` }}>
          {safeText(name, "Staff Member")}
        </h3>
        {safeText(designation, "") && (
          <p className="lfes-id-subtitle">{designation}</p>
        )}
      </div>
      <div className="lfes-id-details">
        {rows.map((r) => (
          <div className="lfes-id-row" key={r.label}>
            <span className="lfes-id-row-label">{r.label}</span>
            <span className="lfes-id-row-colon">:</span>
            <span className="lfes-id-row-value">{r.value}</span>
          </div>
        ))}
      </div>
      <div className="lfes-id-qr-box">
        {validQr ? (
          <img src={validQr} alt="Verification QR" />
        ) : (
          <div className="lfes-id-qr-pending">QR Pending</div>
        )}
      </div>
      <div className="lfes-id-sign-block">
        <img src={DEFAULT_PRINCIPAL_SIGN} alt="Principal Signature" crossOrigin="anonymous" />
        <span>Principal</span>
      </div>
      <div className="lfes-id-seal">
        <img src={schoolLogoImg} alt="School Seal" crossOrigin="anonymous" />
      </div>
      <div className="lfes-id-footer">
        <p className="lfes-id-footer-name">{DEFAULT_SCHOOL_NAME}</p>
        <p className="lfes-id-footer-city">{DEFAULT_CITY}</p>
      </div>
    </div>
  );
}
