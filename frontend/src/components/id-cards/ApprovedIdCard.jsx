import React, { useLayoutEffect, useRef, useState } from "react";
import idCardBg from "../../assets/Id_card.png";
import teachersIdCardBg from "../../assets/teachers_idacrd.png";
import schoolLogoImg from "../../assets/schoollogo.png";
import "./idCardApproved.css";

const DEFAULT_SCHOOL_NAME = "SORABYTE PUBLIC SCHOOL";
const DEFAULT_CITY = "CITY, STATE";
const DEFAULT_PRINCIPAL_SIGN = "/assets/official/principal-signature.png";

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

/**
 * Dynamically fits school name edge-to-edge across the card footer bar regardless of active font.
 */
function useFitSchoolName(ref, schoolName, effectiveWidth, baseFactor = 0.055) {
  useLayoutEffect(() => {
    const el = ref.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    const baseSize = Math.round(effectiveWidth * baseFactor * 10) / 10;
    el.style.fontSize = `${baseSize}px`;
    const available = parent.clientWidth;
    const rendered = el.scrollWidth;
    if (available > 0 && rendered > 0) {
      const fitted = Math.min(
        effectiveWidth * (baseFactor + 0.007),
        Math.max(effectiveWidth * 0.028, baseSize * ((available * 0.985) / rendered)),
      );
      el.style.fontSize = `${Math.floor(fitted * 10) / 10}px`;
    }
  }, [ref, schoolName, effectiveWidth, baseFactor]);
}

/**
 * Image-Based Student ID Card using the exact original artwork (`src/assets/Id_card.png`).
 * Preserves exact 1664×2496 (2:3) aspect ratio with zero CSS/SVG background recreation.
 * All dynamic student fields are percentage-positioned relative to the card container
 * and strictly theme-isolated for identical output in Light & Dark Mode.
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
  bloodGroup,
  blood,
  phone = "",
  address = "",
  schoolName = DEFAULT_SCHOOL_NAME,
  city = DEFAULT_CITY,
  pincode = "",
  photo,
  photoUrl,
  logo = schoolLogoImg,
  signature = DEFAULT_PRINCIPAL_SIGN,
  qr,
  qrDataUrl,
  showSlotGuide = false,
  width = 320,
  scale = 1,
}) {
  const [failedPhotoSrc, setFailedPhotoSrc] = useState("");
  const schoolNameRef = useRef(null);

  const resolvedName = safeText(name, "STUDENT").toUpperCase();
  const resolvedRoll = safeText(rollNo ?? rollNumber, "");
  const resolvedStudentId = safeText(studentId ?? admNo ?? admissionNumber).toUpperCase();
  const resolvedFather = safeText(father ?? fatherName).toUpperCase();
  const resolvedDob = formatLongDate(dob);
  const resolvedBlood = safeText(bloodGroup ?? blood).toUpperCase();
  const resolvedPhone = formatIndianPhone(phone);
  const resolvedAddress = safeText(address).toUpperCase();
  const resolvedSchool = safeText(schoolName, DEFAULT_SCHOOL_NAME).toUpperCase();
  const rawCity = safeText(city, DEFAULT_CITY).toUpperCase();
  const rawPin = safeText(pincode, "").replace(/\D/g, "");
  const resolvedCity =
    rawPin && !rawCity.includes(rawPin) ? `${rawCity} - ${rawPin}` : rawCity;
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
      classPart.toUpperCase().startsWith("CLASS")
        ? classPart.toUpperCase()
        : `CLASS ${classPart.toUpperCase()}`,
    );
  }
  if (resolvedRoll) {
    subtitleParts.push(`ROLL NO: ${String(resolvedRoll).padStart(2, "0")}`);
  }
  const subtitleText = subtitleParts.join(" • ");

  const rows = [
    { label: "STUDENT ID", value: resolvedStudentId },
    { label: "FATHER'S NAME", value: resolvedFather },
    { label: "D.O.B.", value: resolvedDob },
    { label: "BLOOD GROUP", value: resolvedBlood },
    { label: "PHONE", value: resolvedPhone },
    { label: "ADDRESS", value: resolvedAddress, wrap: true },
  ];

  const effectiveWidth = Math.round(Number(width || 320) * (Number(scale) > 0 ? Number(scale) : 1));
  const nameFontRatio = fitFontSize(resolvedName, 0.062, 16, 0.04);
  const subtitleFontRatio = fitFontSize(subtitleText, 0.032, 27, 0.024);
  const schoolBaseSize = Math.round(effectiveWidth * 0.055 * 10) / 10;
  useFitSchoolName(schoolNameRef, resolvedSchool, effectiveWidth, 0.055);

  return (
    <div
      id={id}
      className="lfes-id-card lfes-imgcard"
      style={{
        "--icw": `${effectiveWidth}px`,
        width: `${effectiveWidth}px`,
        height: `${Math.round(effectiveWidth * 1.5)}px`,
      }}
      role="img"
      aria-label={`Student ID Card for ${resolvedName}`}
    >
      {/* Original untouched background artwork */}
      <img
        src={idCardBg}
        alt=""
        className="lfes-imgcard-bg"
        draggable={false}
      />

      {/* Optional preview-only trim boundary guide (hidden on export) */}
      {showSlotGuide && <div className="lfes-imgcard-guide" aria-hidden="true" />}

      {/* "STUDENT ID" text inside artwork's dark green pill */}
      <span className="lfes-imgcard-pill-text">STUDENT ID</span>

      {/* Circular student photograph cutout */}
      <div className="lfes-imgcard-photo">
        {resolvedPhoto && failedPhotoSrc !== resolvedPhoto ? (
          <img
            src={resolvedPhoto}
            alt={resolvedName}
            crossOrigin="anonymous"
            referrerPolicy="no-referrer"
            onError={() => setFailedPhotoSrc(resolvedPhoto)}
          />
        ) : (
          <span className="lfes-imgcard-initials">{getInitials(resolvedName)}</span>
        )}
      </div>

      {/* Name & Class/Roll Subtitle */}
      <div className="lfes-imgcard-identity">
        <h3
          className="lfes-imgcard-name"
          style={{ fontSize: `${Math.round(effectiveWidth * nameFontRatio * 10) / 10}px` }}
          title={resolvedName}
        >
          {resolvedName}
        </h3>
        {subtitleText && (
          <p
            className="lfes-imgcard-subtitle"
            style={{ fontSize: `${Math.round(effectiveWidth * subtitleFontRatio * 10) / 10}px` }}
          >
            {subtitleText}
          </p>
        )}
      </div>

      {/* Aligned 6-row student details */}
      <div className="lfes-imgcard-rows">
        {rows.map((row) => (
          <div className={`lfes-imgcard-row ${row.wrap ? "is-wrap" : ""}`} key={row.label}>
            <span className="lfes-imgcard-row-label">{row.label}</span>
            <span className="lfes-imgcard-row-colon">:</span>
            <span className="lfes-imgcard-row-value" title={row.value}>
              {row.value}
            </span>
          </div>
        ))}
      </div>

      {/* Principal signature directly below details */}
      <div className="lfes-imgcard-sign">
        {signature && (
          <img
            src={signature}
            alt="Principal Signature"
            crossOrigin="anonymous"
          />
        )}
        <span>Principal</span>
      </div>

      {/* Actual scannable QR code */}
      <div className="lfes-imgcard-qr">
        {validQr ? (
          <img src={validQr} alt="Verification QR" />
        ) : (
          <div className="lfes-imgcard-qr-pending">QR Pending</div>
        )}
      </div>

      {/* Lower circular school logo cutout */}
      <div className="lfes-imgcard-logo">
        <img src={logo} alt={`${resolvedSchool} Logo`} crossOrigin="anonymous" />
      </div>

      {/* School name & location inside bottom dark green wave */}
      <div className="lfes-imgcard-footer">
        <p
          ref={schoolNameRef}
          className="lfes-imgcard-school"
          style={{ fontSize: `${schoolBaseSize}px` }}
        >
          {resolvedSchool}
        </p>
        <p className="lfes-imgcard-city">{resolvedCity}</p>
      </div>
    </div>
  );
}

/**
 * Image-Based Staff/Teacher ID Card using the exact original artwork (`src/assets/teachers_idacrd.png`).
 * Preserves exact 1664×2496 (2:3) aspect ratio with zero CSS/SVG background recreation.
 * All dynamic fields are percentage-positioned relative to the card container and theme-isolated.
 */
export function StaffIdCardCR80({
  id,
  name = "Staff Member",
  designation = "",
  employeeId = "",
  bloodGroup = "",
  joiningDate = null,
  contact = "",
  schoolName = DEFAULT_SCHOOL_NAME,
  city = DEFAULT_CITY,
  pincode = "",
  photo,
  photoUrl = "",
  logo = schoolLogoImg,
  signature = DEFAULT_PRINCIPAL_SIGN,
  qr,
  qrDataUrl = "",
  showSlotGuide = false,
  width = 320,
  scale = 1,
}) {
  const [failedPhotoSrc, setFailedPhotoSrc] = useState("");
  const schoolNameRef = useRef(null);

  const resolvedName = safeText(name, "STAFF MEMBER").toUpperCase();
  const resolvedDesignation = safeText(designation, "").toUpperCase();
  const resolvedSchool = safeText(schoolName, DEFAULT_SCHOOL_NAME).toUpperCase();
  const rawCity = safeText(city, DEFAULT_CITY).toUpperCase();
  const rawPin = safeText(pincode, "").replace(/\D/g, "");
  const resolvedCity =
    rawPin && !rawCity.includes(rawPin) ? `${rawCity} - ${rawPin}` : rawCity;
  const resolvedPhoto = photo ?? photoUrl ?? "";
  const resolvedQrRaw = qr ?? qrDataUrl ?? "";
  const validQr =
    resolvedQrRaw && /^(data:image\/(png|jpeg|webp);base64,|https?:\/\/|\/)/i.test(resolvedQrRaw)
      ? resolvedQrRaw
      : "";

  const rows = [
    { label: "EMP ID", value: safeText(employeeId).toUpperCase() },
    { label: "BLOOD GROUP", value: safeText(bloodGroup).toUpperCase() },
    { label: "D.O.J.", value: formatLongDate(joiningDate) },
    { label: "CONTACT", value: formatIndianPhone(contact) },
  ];

  const effectiveWidth = Math.round(Number(width || 320) * (Number(scale) > 0 ? Number(scale) : 1));
  const nameFontRatio = fitFontSize(resolvedName, 0.056, 16, 0.036);
  const subtitleFontRatio = fitFontSize(resolvedDesignation, 0.03, 24, 0.022);
  const schoolBaseSize = Math.round(effectiveWidth * 0.05 * 10) / 10;

  useFitSchoolName(schoolNameRef, resolvedSchool, effectiveWidth, 0.05);

  return (
    <div
      id={id}
      className="lfes-id-card lfes-imgcard lfes-imgcard--staff"
      style={{
        "--icw": `${effectiveWidth}px`,
        width: `${effectiveWidth}px`,
        height: `${Math.round(effectiveWidth * 1.5)}px`,
      }}
      role="img"
      aria-label={`Staff ID Card for ${resolvedName}`}
    >
      {/* Original untouched crimson teacher background artwork */}
      <img
        src={teachersIdCardBg}
        alt=""
        className="lfes-imgcard-bg"
        draggable={false}
      />

      {/* Optional preview-only trim boundary guide (hidden on export) */}
      {showSlotGuide && <div className="lfes-imgcard-guide" aria-hidden="true" />}

      {/* "STAFF ID" text inside artwork's crimson pill */}
      <span className="lfes-imgcard-pill-text">STAFF ID</span>

      {/* Circular staff photograph cutout */}
      <div className="lfes-imgcard-photo">
        {resolvedPhoto && failedPhotoSrc !== resolvedPhoto ? (
          <img
            src={resolvedPhoto}
            alt={resolvedName}
            crossOrigin="anonymous"
            referrerPolicy="no-referrer"
            onError={() => setFailedPhotoSrc(resolvedPhoto)}
          />
        ) : (
          <span className="lfes-imgcard-initials">{getInitials(resolvedName)}</span>
        )}
      </div>

      {/* Name & Designation Subtitle */}
      <div className="lfes-imgcard-identity">
        <h3
          className="lfes-imgcard-name"
          style={{ fontSize: `${Math.round(effectiveWidth * nameFontRatio * 10) / 10}px` }}
          title={resolvedName}
        >
          {resolvedName}
        </h3>
        {resolvedDesignation && (
          <p
            className="lfes-imgcard-subtitle"
            style={{ fontSize: `${Math.round(effectiveWidth * subtitleFontRatio * 10) / 10}px` }}
          >
            {resolvedDesignation}
          </p>
        )}
      </div>

      {/* Aligned 5-row staff details */}
      <div className="lfes-imgcard-rows">
        {rows.map((row) => (
          <div className="lfes-imgcard-row" key={row.label}>
            <span className="lfes-imgcard-row-label">{row.label}</span>
            <span className="lfes-imgcard-row-colon">:</span>
            <span className="lfes-imgcard-row-value" title={row.value}>
              {row.value}
            </span>
          </div>
        ))}
      </div>

      {/* Principal signature tightly paired with "Principal" label */}
      <div className="lfes-imgcard-sign">
        {signature && (
          <img
            src={signature}
            alt="Principal Signature"
            crossOrigin="anonymous"
          />
        )}
        <span>Principal</span>
      </div>

      {/* Actual scannable QR code */}
      <div className="lfes-imgcard-qr">
        {validQr ? (
          <img src={validQr} alt="Verification QR" />
        ) : (
          <div className="lfes-imgcard-qr-pending">QR Pending</div>
        )}
      </div>

      {/* Lower circular school logo cutout */}
      <div className="lfes-imgcard-logo">
        <img src={logo} alt={`${resolvedSchool} Logo`} crossOrigin="anonymous" />
      </div>

      {/* School name & location inside bottom dark crimson wave */}
      <div className="lfes-imgcard-footer">
        <p
          ref={schoolNameRef}
          className="lfes-imgcard-school"
          style={{ fontSize: `${schoolBaseSize}px` }}
        >
          {resolvedSchool}
        </p>
        <p className="lfes-imgcard-city">{resolvedCity}</p>
      </div>
    </div>
  );
}
