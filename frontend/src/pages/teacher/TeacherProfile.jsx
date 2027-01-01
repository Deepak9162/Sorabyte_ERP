import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  BadgeCheck,
  BookOpen,
  Camera,
  ChevronRight,
  Download,
  GraduationCap,
  IdCard,
  Mail,
  Monitor,
  Phone,
  User,
  X,
} from "lucide-react";
import api from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import TeacherShell from "../../components/teacher-portal/TeacherShell";
import { StaffIdCardCR80 } from "../../components/id-cards/ApprovedIdCard";
import {
  exportSingleCardPdf,
  exportSingleCardPng,
  formatSchoolLocation,
} from "../../utils/idCardExport";

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB

const readProfileCache = (key) => {
  if (!key) return null;
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const writeProfileCache = (key, value) => {
  if (!key) return;
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
};

const ProfileSkeleton = () => (
  <div className="tp-profile-grid animate-pulse" aria-busy="true" aria-label="Loading your profile">
    {[0, 1].map((panel) => (
      <section key={panel} className="tp-panel" style={{ display: "grid", gap: 14 }}>
        <div style={{ height: 20, width: "52%", borderRadius: 8, background: "#e2e8f0" }} />
        {[0, 1, 2].slice(0, panel === 0 ? 3 : 2).map((row) => (
          <div key={row} style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 38, height: 38, borderRadius: 12, background: "#eef2f7", flexShrink: 0 }} />
            <div style={{ flex: 1, display: "grid", gap: 6 }}>
              <div style={{ height: 11, width: "34%", borderRadius: 6, background: "#eef2f7" }} />
              <div style={{ height: 15, width: "68%", borderRadius: 6, background: "#e2e8f0" }} />
            </div>
          </div>
        ))}
      </section>
    ))}
    <section className="tp-panel tp-panel--wide" style={{ display: "grid", gap: 14 }}>
      <div style={{ height: 20, width: "34%", borderRadius: 8, background: "#e2e8f0" }} />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
        {[0, 1, 2].map((i) => (
          <div key={i} style={{ height: 64, borderRadius: 14, background: "#eef2f7" }} />
        ))}
      </div>
    </section>
    <section className="tp-panel tp-panel--wide" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <div style={{ display: "grid", gap: 6, width: "45%" }}>
        <div style={{ height: 18, width: "60%", borderRadius: 8, background: "#e2e8f0" }} />
        <div style={{ height: 12, width: "90%", borderRadius: 6, background: "#eef2f7" }} />
      </div>
      <div style={{ display: "flex", gap: 10 }}>
        <div style={{ height: 40, width: 118, borderRadius: 12, background: "#eef2f7" }} />
        <div style={{ height: 40, width: 142, borderRadius: 12, background: "#e2e8f0" }} />
      </div>
    </section>
  </div>
);

const resolvePhotoUrl = (raw, size = 240) => {
  if (!raw) return "";
  if (
    /^https?:\/\/res\.cloudinary\.com\//i.test(raw) &&
    raw.includes("/upload/")
  ) {
    return raw.replace(
      "/upload/",
      `/upload/w_${size},h_${size},c_fill,g_face,f_auto,q_auto/`,
    );
  }
  if (/^(https?:|data:|blob:)/i.test(raw)) return raw;
  const apiBase = String(api.defaults.baseURL || "").replace(/\/api\/?$/i, "");
  return `${apiBase}${raw.startsWith("/") ? "" : "/"}${raw}`;
};

const TeacherProfile = () => {
  const { user, updateUser } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const userId = user?.id || user?._id || "";
  const profileCacheKey = userId ? `tp_profile:${userId}` : "";
  const cachedProfile = readProfileCache(profileCacheKey);

  const [profile, setProfile] = useState(() => cachedProfile || null);
  const [loading, setLoading] = useState(() => !cachedProfile);
  const [error, setError] = useState("");

  // Photo editor modal (IDs 06 & 07)
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [idCardMeta, setIdCardMeta] = useState(null);
  const [idCardQrUrl, setIdCardQrUrl] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [photoError, setPhotoError] = useState("");
  const [savingPhoto, setSavingPhoto] = useState(false);
  const fileInputRef = useRef(null);

  // Teacher ID Card modal (ID 08)
  const [idModalOpen, setIdModalOpen] = useState(false);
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

  useEffect(() => {
    let active = true;
    const loadProfile = async () => {
      const hasCache = Boolean(readProfileCache(profileCacheKey));
      if (!hasCache) setLoading(true);
      setError("");
      try {
        const res = await api.get("/teachers/me");
        if (active && res.data?.success) {
          const data = res.data.data || {};
          const { idCard: embeddedCard, ...cacheSafeProfile } = data;
          setProfile(data);
          writeProfileCache(profileCacheKey, cacheSafeProfile);

          if (embeddedCard) {
            setIdCardMeta(embeddedCard);
            if (embeddedCard.qrDataUrl) setIdCardQrUrl(embeddedCard.qrDataUrl);
          }

          if (
            data.photo &&
            data.photo !== user?.photo &&
            typeof updateUser === "function"
          ) {
            updateUser({ photo: data.photo });
          }
          try {
            const cardRes = await api.get("/identity/my-card");
            const cardPayload = cardRes?.data?.data || null;
            if (active && cardPayload) {
              setIdCardMeta(cardPayload);
              if (cardPayload.qrDataUrl) setIdCardQrUrl(cardPayload.qrDataUrl);
            }
          } catch {
            // Keep embedded card or neutral pending state if not yet issued
          }
        }
      } catch (err) {
        if (active && !hasCache) {
          setError(
            err.response?.data?.message ||
              "Unable to load your profile right now.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    loadProfile();
    return () => {
      active = false;
    };
  }, []);

  // Revoke temporary preview URL on change or unmount
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const closePhotoModal = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl("");
    setSelectedFile(null);
    setPhotoError("");
    setPhotoModalOpen(false);
  };

  const handleFileChange = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (!ALLOWED_TYPES.includes(file.type)) {
      setPhotoError("Please select a valid JPEG, PNG, or WebP image.");
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setPhotoError("Image must be 5 MB or smaller.");
      return;
    }

    const nextUrl = URL.createObjectURL(file);
    const probe = new Image();
    probe.onload = () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(nextUrl);
      setSelectedFile(file);
      setPhotoError("");
    };
    probe.onerror = () => {
      URL.revokeObjectURL(nextUrl);
      setPhotoError("The selected file could not be decoded as an image.");
    };
    probe.src = nextUrl;
  };

  const handleSavePhoto = async () => {
    if (!selectedFile || savingPhoto) return;
    setSavingPhoto(true);
    setPhotoError("");
    try {
      const formData = new FormData();
      formData.append("photo", selectedFile);
      const res = await api.post("/teachers/me/photo", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      if (!res.data?.success || !res.data?.data?.photo) {
        throw new Error(res.data?.message || "Failed to save profile photo.");
      }
      const nextPhoto = res.data.data.photo;
      setProfile((prev) => {
        const updated = prev ? { ...prev, photo: nextPhoto } : prev;
        if (updated) writeProfileCache(profileCacheKey, updated);
        return updated;
      });
      if (typeof updateUser === "function") {
        updateUser({ photo: nextPhoto });
      }
      addToast("Profile photo updated successfully.", "success");
      closePhotoModal();
    } catch (err) {
      setPhotoError(
        err.response?.data?.message ||
          err.message ||
          "Could not upload your photo. Your original portrait was kept unchanged.",
      );
    } finally {
      setSavingPhoto(false);
    }
  };

  const fullName = profile?.fullName || user?.name || "Teacher";
  const savedPhoto = resolvePhotoUrl(
    profile?.photo || user?.photo || user?.profilePicture || "",
  );
  const assignedClasses = Array.isArray(profile?.assignedClasses)
    ? profile.assignedClasses
    : [];
  const primaryClass = profile?.classTeacherOf?.[0]?.name;
  const roleLabel = primaryClass ? "Class Teacher" : "Subject Teacher";

  const heroContent = (
    <>
      <div className="tp-profile-top">
        <button
          type="button"
          className="tp-frost"
          onClick={() => navigate("/dashboard")}
        >
          <ArrowLeft size={17} aria-hidden="true" />
          <span>Dashboard</span>
        </button>
      </div>
      <div className="tp-profile-identity">
        <div className="tp-profile-avatar">
          {savedPhoto ? (
            <img src={savedPhoto} alt={fullName} />
          ) : (
            <User size={56} strokeWidth={1.6} aria-hidden="true" />
          )}
        </div>
        <div className="tp-greet-text">
          <h1 className="tp-hero-name">{fullName}</h1>
          <p className="tp-hero-role">
            <span>{roleLabel}</span>
            {primaryClass && (
              <>
                <i aria-hidden="true" />
                <span>Class {primaryClass}</span>
              </>
            )}
          </p>
        </div>
        <button
          type="button"
          className="tp-profile-edit-btn"
          onClick={() => setPhotoModalOpen(true)}
        >
          <Camera size={17} aria-hidden="true" />
          <span>Edit Photo</span>
        </button>
      </div>
    </>
  );

  return (
    <TeacherShell heroContent={heroContent}>
      {loading ? (
        <ProfileSkeleton />
      ) : error ? (
        <div className="tp-panel" role="alert">
          <p className="tp-notif-copy" style={{ color: "#b4232c", margin: 0 }}>
            {error}
          </p>
        </div>
      ) : (
        <div className="tp-profile-grid">
          {/* Personal Information */}
          <section className="tp-panel">
            <h2 className="tp-panel-title">Personal Information</h2>
            <dl className="tp-dl">
              <div>
                <span className="tp-mini-icon" aria-hidden="true">
                  <User size={19} />
                </span>
                <div>
                  <dt>Full Name</dt>
                  <dd>{fullName}</dd>
                </div>
              </div>
              <div>
                <span className="tp-mini-icon" aria-hidden="true">
                  <Mail size={19} />
                </span>
                <div>
                  <dt>Work Email</dt>
                  <dd className={profile?.email ? "" : "is-empty"}>
                    {profile?.email || "Not provided"}
                  </dd>
                </div>
              </div>
              <div>
                <span className="tp-mini-icon" aria-hidden="true">
                  <Phone size={19} />
                </span>
                <div>
                  <dt>Contact Number</dt>
                  <dd className={profile?.phone ? "" : "is-empty"}>
                    {profile?.phone || "Not provided"}
                  </dd>
                </div>
              </div>
            </dl>
          </section>

          {/* Professional Information */}
          <section className="tp-panel">
            <h2 className="tp-panel-title">Professional Information</h2>
            <dl className="tp-dl">
              <div>
                <span className="tp-mini-icon" aria-hidden="true">
                  <BadgeCheck size={19} />
                </span>
                <div>
                  <dt>Employee ID</dt>
                  <dd
                    className={
                      profile?.employeeId || idCardMeta?.cardNumber || profile?.cardNumber
                        ? ""
                        : "is-empty"
                    }
                    style={{ fontFamily: "monospace", letterSpacing: "0.02em" }}
                  >
                    {profile?.employeeId ||
                      idCardMeta?.cardNumber ||
                      profile?.cardNumber ||
                      "Not assigned"}
                  </dd>
                </div>
              </div>
              <div>
                <span className="tp-mini-icon" aria-hidden="true">
                  <BookOpen size={19} />
                </span>
                <div>
                  <dt>Primary Subject</dt>
                  <dd className={profile?.subject ? "" : "is-empty"}>
                    {profile?.subject || "Not provided"}
                  </dd>
                </div>
              </div>
              <div>
                <span className="tp-mini-icon" aria-hidden="true">
                  <GraduationCap size={19} />
                </span>
                <div>
                  <dt>Highest Qualification</dt>
                  <dd className={profile?.qualification ? "" : "is-empty"}>
                    {profile?.qualification || "Not provided"}
                  </dd>
                </div>
              </div>
            </dl>
          </section>

          {/* Assigned Classes */}
          <section className="tp-panel tp-panel--wide">
            <div className="tp-panel-head">
              <h2 className="tp-panel-title">
                <span className="tp-mini-icon" aria-hidden="true">
                  <Monitor size={19} />
                </span>
                <span>Assigned Classes</span>
              </h2>
              <button
                type="button"
                className="tp-notif-action-link"
                onClick={() => navigate("/teacher/timetable")}
              >
                <span>My Classes</span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>

            {assignedClasses.length === 0 ? (
              <p
                className="tp-notif-copy"
                style={{ marginTop: 12, marginBottom: 0 }}
              >
                No classes are currently assigned to your account.
              </p>
            ) : (
              <div className="tp-classes-row">
                {assignedClasses.map((cls) => (
                  <div
                    key={cls.id}
                    className={`tp-class-tile ${cls.isClassTeacher ? "is-ct" : ""}`}
                  >
                    <strong>Class {cls.name}</strong>
                    <span>
                      {cls.isClassTeacher ? "Class Teacher" : "Subject Teacher"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Teacher ID Card */}
          <section className="tp-panel tp-panel--wide">
            <div className="tp-id-bar">
              <div className="tp-panel-title">
                <span className="tp-mini-icon" aria-hidden="true">
                  <IdCard size={20} />
                </span>
                <div>
                  <div style={{ fontSize: 18, fontWeight: 800 }}>
                    Teacher ID Card
                  </div>
                  <div
                    style={{
                      fontSize: 12.5,
                      color: "#616985",
                      fontWeight: 600,
                    }}
                  >
                    Preview · Official card issuance managed by Admin
                  </div>
                </div>
              </div>
              <div className="tp-id-actions">
                <button
                  type="button"
                  className="tp-btn-soft"
                  onClick={() => setIdModalOpen(true)}
                >
                  View ID Card
                </button>
                <button
                  type="button"
                  className="tp-btn-primary"
                  onClick={() => setIdModalOpen(true)}
                >
                  Download ID Card
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Edit / Preview Photo Modal (IDs 06 & 07) */}
      {photoModalOpen && (
        <div
          className="tp-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) closePhotoModal();
          }}
        >
          <section
            className="tp-dialog tp-dialog--narrow"
            role="dialog"
            aria-modal="true"
            aria-labelledby="tp-photo-title"
          >
            <div className="tp-dialog-head">
              <h2 id="tp-photo-title" className="tp-dialog-title">
                Edit Photo
              </h2>
              <button
                type="button"
                className="tp-dialog-close"
                aria-label="Close edit photo"
                onClick={closePhotoModal}
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <div className="tp-photo-compare">
              <div className="tp-photo-slot">
                <div className="tp-photo-circle">
                  {savedPhoto ? (
                    <img src={savedPhoto} alt="Current portrait" />
                  ) : (
                    <User size={44} strokeWidth={1.6} aria-hidden="true" />
                  )}
                </div>
                <small>Current photo</small>
              </div>

              <div className="tp-photo-slot">
                <div className="tp-photo-circle">
                  {previewUrl ? (
                    <img src={previewUrl} alt="New portrait preview" />
                  ) : (
                    <Camera size={32} strokeWidth={1.6} aria-hidden="true" />
                  )}
                </div>
                <small>
                  {selectedFile ? selectedFile.name : "New photo preview"}
                </small>
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={handleFileChange}
            />

            {photoError && (
              <p
                role="alert"
                style={{
                  color: "#b4232c",
                  fontSize: 13,
                  fontWeight: 700,
                  margin: "0 0 12px",
                }}
              >
                {photoError}
              </p>
            )}

            <p style={{ fontSize: 12.5, color: "#616985", margin: "0 0 14px" }}>
              JPEG, PNG, or WebP up to 5 MB. Saving replaces your current
              profile photo on the server.
            </p>

            <div
              style={{
                display: "flex",
                gap: 10,
                justifyContent: "flex-end",
                flexWrap: "wrap",
              }}
            >
              <button
                type="button"
                className="tp-btn-soft"
                onClick={() => fileInputRef.current?.click()}
                disabled={savingPhoto}
              >
                Choose Photo
              </button>
              <button
                type="button"
                className="tp-btn-soft"
                onClick={closePhotoModal}
                disabled={savingPhoto}
              >
                Cancel
              </button>
              <button
                type="button"
                className="tp-btn-primary"
                disabled={!selectedFile || savingPhoto}
                onClick={handleSavePhoto}
              >
                {savingPhoto ? "Saving..." : "Save Photo"}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Teacher ID Card Dialog (ID 08) */}
      {idModalOpen && (
        <div
          className="tp-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIdModalOpen(false);
          }}
        >
          <section
            className="tp-dialog no-scrollbar"
            style={{ width: "min(100%, 480px)", padding: "16px 20px 20px", maxHeight: "94vh", overflowY: "auto" }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="tp-idcard-title"
          >
            <div className="tp-dialog-head" style={{ marginBottom: 12, gap: 10 }}>
              <h2 id="tp-idcard-title" className="tp-dialog-title">
                Teacher ID Card
              </h2>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="tp-btn-secondary"
                  style={{ height: 36, padding: "0 12px", fontSize: 12.5, display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}
                  onClick={async () => {
                    const el = document.getElementById("lfes-teacher-id-card-preview");
                    if (!el) return;
                    try {
                      addToast("Generating Teacher ID Card PNG...", "info");
                      const safeName = String(fullName || "Teacher").replace(/[^a-z0-9]+/gi, "_");
                      await exportSingleCardPng(el, `LFES_Staff_ID_${safeName}.png`);
                      addToast("Staff ID Card PNG downloaded!", "success");
                    } catch (err) {
                      console.error("Teacher ID PNG export failed:", err);
                      addToast("Unable to export PNG. Please try again.", "error");
                    }
                  }}
                >
                  <Download size={14} aria-hidden="true" />
                  <span>PNG</span>
                </button>
                <button
                  type="button"
                  className="tp-btn-primary"
                  style={{ height: 36, padding: "0 12px", fontSize: 12.5, display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}
                  onClick={async () => {
                    const el = document.getElementById("lfes-teacher-id-card-preview");
                    if (!el) return;
                    try {
                      addToast("Generating print-ready PDF...", "info");
                      const safeName = String(fullName || "Teacher").replace(/[^a-z0-9]+/gi, "_");
                      await exportSingleCardPdf(el, `LFES_Staff_ID_${safeName}.pdf`);
                      addToast("Staff ID Card PDF downloaded!", "success");
                    } catch (err) {
                      console.error("Teacher ID PDF export failed:", err);
                      addToast("Unable to export PDF. Please try again.", "error");
                    }
                  }}
                >
                  <Download size={14} aria-hidden="true" />
                  <span>Download PDF</span>
                </button>
                <button
                  type="button"
                  className="tp-dialog-close"
                  aria-label="Close ID card preview"
                  onClick={() => setIdModalOpen(false)}
                >
                  <X size={20} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", paddingTop: 2 }}>
              <StaffIdCardCR80
                id="lfes-teacher-id-card-preview"
                name={fullName}
                designation={profile?.subject || roleLabel || "FACULTY"}
                employeeId={
                  profile?.employeeId ||
                  idCardMeta?.cardNumber ||
                  profile?.cardNumber ||
                  profile?.staffId ||
                  ""
                }
                bloodGroup={profile?.bloodGroup || ""}
                joiningDate={profile?.joiningDate || profile?.dateOfJoining || profile?.createdAt || null}
                contact={profile?.phone || ""}
                validUntil={idCardMeta?.expiresAt || null}
                photoUrl={savedPhoto || ""}
                qrDataUrl={idCardQrUrl || ""}
                {...schoolInfo}
                showSlotGuide={false}
              />
            </div>

            {/* <p style={{ fontSize: 12.5, color: "#616985", margin: "14px 0 0" }}>
              Official downloadable staff ID card PDF is not issued yet by the server. Contact Admin for an official issued copy.
            </p> */}
          </section>
        </div>
      )}
    </TeacherShell>
  );
};

export default TeacherProfile;
