import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { getTodayDateString } from "../../utils/dateUtils";
import { normalizeImageUrl } from "../../utils/imageUtils";
import {
  ArrowLeft,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Save,
  User,
  GraduationCap,
  Users2,
  MapPin,
  UploadCloud,
  X,
  Sparkles,
  Plus,
  Trash2,
  Check,
  CheckCircle2,
  FileCheck2,
  Search,
  Loader2,
  RefreshCw,
} from "lucide-react";
import api from "../../services/api";
import { useToast } from "../../context/ToastContext";
import "./enrollStudent.css";

const DRAFT_STORAGE_KEY = "lfes_enroll_student_draft_v1";

const STEPS = [
  { id: "personal", title: "Personal Details", shortTitle: "Personal", icon: User },
  { id: "academic", title: "Academic Details", shortTitle: "Academic", icon: GraduationCap },
  { id: "parent", title: "Parent Details", shortTitle: "Parents", icon: Users2 },
  { id: "address", title: "Address & Photo", shortTitle: "Address & Photo", icon: MapPin },
];

const REQUIRED_SUMMARY_FIELDS = [
  { key: "fullName", label: "Full Name" },
  { key: "gender", label: "Gender" },
  { key: "dob", label: "Date of Birth" },
  { key: "admissionNumber", label: "Admission No" },
  { key: "className", label: "Class" },
  { key: "rollNumber", label: "Roll Number" },
  { key: "session", label: "Session" },
  { key: "admissionDate", label: "Admission Date" },
  { key: "fatherName", label: "Father's Name" },
  { key: "motherName", label: "Mother's Name" },
  { key: "emergencyContact", label: "Emergency Contact" },
  { key: "address", label: "Address" },
];

const getInitials = (name) =>
  String(name || "?")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase() || "S";

/**
 * Custom theme-synced portal dropdown replacing native OS <select>.
 */
function FormSelect({
  value,
  options = [],
  placeholder = "Select...",
  onChange,
  searchable = false,
  searchPlaceholder = "Search...",
  error = false,
  ariaLabel,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [pos, setPos] = useState({ top: 0, left: 0, width: 220 });
  const triggerRef = useRef(null);
  const portalRef = useRef(null);
  const searchRef = useRef(null);

  const selected = useMemo(
    () => options.find((opt) => String(opt.value) === String(value)) || null,
    [options, value],
  );

  const filtered = useMemo(() => {
    if (!query.trim()) return options;
    const q = query.trim().toLowerCase();
    return options.filter((opt) => String(opt.label).toLowerCase().includes(q));
  }, [options, query]);

  const updatePos = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const estHeight = Math.min(272, (searchable ? 48 : 0) + filtered.length * 38 + 14);
    const width = Math.max(rect.width, 180);
    const spaceBelow = window.innerHeight - rect.bottom;
    let top = rect.bottom + 6;
    if (spaceBelow < estHeight && rect.top > estHeight) {
      top = rect.top - estHeight - 6;
    }
    const left = Math.min(
      Math.max(8, rect.left),
      Math.max(8, window.innerWidth - width - 8),
    );
    setPos({ top, left, width });
  }, [filtered.length, searchable]);

  useEffect(() => {
    if (!open) return undefined;
    updatePos();
    const onResize = () => updatePos();
    const onScroll = () => updatePos();
    const onOutside = (e) => {
      if (
        triggerRef.current &&
        !triggerRef.current.contains(e.target) &&
        portalRef.current &&
        !portalRef.current.contains(e.target)
      ) {
        setOpen(false);
        setQuery("");
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        setOpen(false);
        setQuery("");
      }
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, true);
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKey);
    if (searchable) setTimeout(() => searchRef.current?.focus(), 40);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, updatePos, searchable]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel || placeholder}
        onClick={() => {
          if (!open) updatePos();
          setOpen((v) => !v);
        }}
        className={`es-dd-trigger ${!selected || selected.value === "" ? "is-placeholder" : ""} ${open ? "is-open" : ""} ${error ? "is-error" : ""}`}
      >
        <span className="es-dd-value">{selected ? selected.label : placeholder}</span>
        <ChevronDown size={15} className="es-dd-chevron" />
      </button>

      {open &&
        createPortal(
          <div
            ref={portalRef}
            className="es-dd-portal"
            role="listbox"
            style={{ top: `${pos.top}px`, left: `${pos.left}px`, width: `${pos.width}px` }}
          >
            {searchable && (
              <div className="es-dd-search-wrap">
                <Search size={13} className="es-dd-search-icon" />
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="es-dd-search-input"
                />
              </div>
            )}
            <div className="es-dd-list">
              {filtered.length === 0 ? (
                <div style={{ padding: 14, textAlign: "center", fontSize: 12, color: "var(--text-muted)" }}>
                  No options found
                </div>
              ) : (
                filtered.map((opt) => {
                  const active = String(opt.value) === String(value);
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={`es-dd-option ${active ? "is-selected" : ""}`}
                      onClick={() => {
                        onChange?.(opt.value);
                        setOpen(false);
                        setQuery("");
                      }}
                    >
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {opt.label}
                      </span>
                      {active && <Check size={14} style={{ flexShrink: 0 }} />}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

const AddStudent = () => {
  const navigate = useNavigate();
  const { id } = useParams();
  const isEditMode = Boolean(id);
  const { addToast } = useToast();

  const [currentStep, setCurrentStep] = useState(0);
  const stepChangedAtRef = useRef(0);
  const [loading, setLoading] = useState(false);
  const [photoPreview, setPhotoPreview] = useState(null);
  const [failedPhotoSrc, setFailedPhotoSrc] = useState("");
  const [photoError, setPhotoError] = useState("");
  const [photoUrlInput, setPhotoUrlInput] = useState("");
  const [photoUrlError, setPhotoUrlError] = useState("");
  const [isDragActive, setIsDragActive] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(true);
  const [draftAvailable, setDraftAvailable] = useState(false);

  const [classes, setClasses] = useState([]);
  const [totalStudents, setTotalStudents] = useState(0);
  const [lastAdmissionNumber, setLastAdmissionNumber] = useState(null);
  const [rollNumberMode, setRollNumberMode] = useState("auto");
  const [rollPreviewLoading, setRollPreviewLoading] = useState(false);
  const [rollPreviewError, setRollPreviewError] = useState("");
  const rollNumberManuallyEditedRef = useRef(false);

  // Custom dynamic fields state
  const [customFields, setCustomFields] = useState([]);
  const [newFieldKey, setNewFieldKey] = useState("");
  const [isAddingField, setIsAddingField] = useState(false);

  const {
    register,
    handleSubmit,
    trigger,
    reset,
    setValue,
    watch,
    getValues,
    formState: { errors },
  } = useForm({
    defaultValues: {
      fullName: "",
      gender: "",
      dob: "",
      bloodGroup: "Unknown",
      email: "",
      phone: "",
      cast: "",
      aadhar: "",
      admissionNumber: "",
      rollNumber: "",
      className: "",
      section: "",
      session: "2026-2027",
      status: "Active",
      transportMode: "Private",
      hostelRequired: false,
      fatherName: "",
      motherName: "",
      emergencyContact: "",
      address: "",
      admissionDate: getTodayDateString(),
      discountPercentage: 0,
      previousSchool: "",
    },
    mode: "onTouched",
  });

  const watchedAll = watch();
  const watchClassName = watchedAll.className;
  const watchSection = watchedAll.section;
  const watchSession = watchedAll.session;

  const apiHost = api.defaults.baseURL
    ? api.defaults.baseURL.replace("/api", "")
    : "";

  // Check for saved draft on new admission mount
  useEffect(() => {
    if (isEditMode) return;
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.values) setDraftAvailable(true);
      }
    } catch {
      // ignore corrupted draft
    }
  }, [isEditMode]);

  // Collapse summary on narrow screens by default so form gets top priority
  useEffect(() => {
    if (window.innerWidth <= 1080) {
      setSummaryOpen(false);
    }
  }, []);

  const handleSaveDraft = () => {
    if (isEditMode) return;
    try {
      localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({
          values: getValues(),
          customFields,
          photoUrlInput,
          savedAt: new Date().toISOString(),
        }),
      );
      setDraftAvailable(false);
      addToast("Admission draft saved locally!", "success");
    } catch {
      addToast("Unable to save draft", "error");
    }
  };

  const handleRestoreDraft = () => {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed?.values) {
        reset({ ...getValues(), ...parsed.values });
      }
      if (Array.isArray(parsed?.customFields)) {
        setCustomFields(parsed.customFields);
      }
      if (parsed?.photoUrlInput) {
        setPhotoUrlInput(parsed.photoUrlInput);
        setPhotoPreview(normalizeImageUrl(parsed.photoUrlInput));
      }
      setDraftAvailable(false);
      addToast("Draft restored successfully!", "success");
    } catch {
      addToast("Failed to restore draft", "error");
    }
  };

  const handleDiscardDraft = () => {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
    setDraftAvailable(false);
    addToast("Saved draft discarded", "success");
  };

  const handlePhotoUrlChange = (val) => {
    setPhotoUrlError("");
    setPhotoUrlInput(val);

    if (!val.trim()) {
      setPhotoPreview(null);
      return;
    }
    if (val.length > 500) {
      setPhotoUrlError("URL length cannot exceed 500 characters");
      return;
    }
    const normalized = normalizeImageUrl(val);
    if (normalized) {
      setPhotoPreview(normalized);
    } else {
      setPhotoUrlError("Invalid URL protocol. Please enter a valid HTTPS URL.");
    }
  };

  // Fetch classes on mount
  useEffect(() => {
    const fetchClasses = async () => {
      try {
        const res = await api.get("/admin/classes");
        if (res.data.success) setClasses(res.data.data || []);
      } catch (error) {
        console.error("Error fetching classes:", error);
      }
    };
    fetchClasses();
  }, []);

  // Fetch next available roll number when class/section/session changes
  useEffect(() => {
    if (isEditMode || !watchClassName || !watchSession) {
      setRollPreviewError("");
      return undefined;
    }
    let cancelled = false;
    rollNumberManuallyEditedRef.current = false;
    setRollNumberMode("auto");
    setRollPreviewLoading(true);
    setRollPreviewError("");

    api
      .get("/students/roll-number/next", {
        params: {
          className: watchClassName,
          section: watchSection || "",
          session: watchSession,
        },
      })
      .then((res) => {
        if (cancelled) return;
        const nextRollNumber = res.data?.data?.nextRollNumber;
        if (!nextRollNumber) throw new Error("Next roll number not returned");
        if (rollNumberManuallyEditedRef.current) return;
        setValue("rollNumber", String(nextRollNumber), {
          shouldValidate: true,
          shouldDirty: false,
        });
        setRollNumberMode("auto");
      })
      .catch((error) => {
        if (cancelled) return;
        setRollPreviewError(
          error.response?.data?.message ||
            "Could not calculate next roll number. You can enter it manually.",
        );
      })
      .finally(() => {
        if (!cancelled) setRollPreviewLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isEditMode, watchClassName, watchSection, watchSession, setValue]);

  // Fetch latest admission stats for new student
  useEffect(() => {
    if (isEditMode) return;
    const fetchLatestAdmission = async () => {
      try {
        const res = await api.get("/students/stats/latest-admission");
        if (res.data.success) {
          const {
            totalStudents: totalCount,
            lastAdmissionNumber: lastAdm,
            nextAdmissionNumber,
          } = res.data.data;
          setTotalStudents(totalCount);
          setLastAdmissionNumber(lastAdm);
          if (nextAdmissionNumber && !getValues("admissionNumber")) {
            setValue("admissionNumber", nextAdmissionNumber, {
              shouldValidate: true,
              shouldDirty: false,
            });
          }
        }
      } catch (error) {
        console.error("Error fetching latest admission stats:", error);
      }
    };
    fetchLatestAdmission();
  }, [isEditMode, setValue, getValues]);

  // Fetch student details for edit mode
  useEffect(() => {
    if (!isEditMode) return;
    const fetchStudent = async () => {
      setLoading(true);
      try {
        const res = await api.get(`/students/${id}`);
        if (res.data.success) {
          const student = res.data.data;
          if (student.customFields) {
            setCustomFields(
              Object.entries(student.customFields).map(([key, value]) => ({
                key,
                value: String(value),
              })),
            );
          } else {
            setCustomFields([]);
          }

          reset({
            fullName: student.fullName || "",
            gender: student.gender || "",
            dob: student.dob ? student.dob.split("T")[0] : "",
            bloodGroup: student.bloodGroup || "Unknown",
            email: student.email || "",
            phone: student.phone || "",
            cast: student.cast || "",
            aadhar: student.aadhar || "",
            admissionNumber: student.admissionNumber || "",
            rollNumber: student.rollNumber || "",
            className: student.className || "",
            section: student.section || "",
            session: student.session || "2026-2027",
            status: student.status || "Active",
            transportMode: student.transportMode || "Private",
            hostelRequired: student.hostelRequired || false,
            fatherName: student.fatherName || "",
            motherName: student.motherName || "",
            emergencyContact: student.emergencyContact || "",
            address: student.address || "",
            admissionDate: student.admissionDate
              ? student.admissionDate.split("T")[0]
              : getTodayDateString(),
            discountPercentage: student.discountPercentage || 0,
            previousSchool: student.previousSchool || "",
          });

          if (student.photoSource === "link" && student.photoUrl) {
            setPhotoUrlInput(student.photoUrl);
            setPhotoPreview(normalizeImageUrl(student.photoUrl));
          } else if (student.studentPhoto) {
            const url =
              student.studentPhoto.startsWith("http") ||
              student.studentPhoto.startsWith("data:")
                ? student.studentPhoto
                : `${apiHost}${student.studentPhoto}`;
            setPhotoPreview(url);
          }
        }
      } catch (error) {
        console.error("Error fetching student details:", error);
        addToast("Failed to load student details for editing", "error");
      } finally {
        setLoading(false);
      }
    };
    fetchStudent();
  }, [id, isEditMode, reset, apiHost, addToast]);

  const validateStep = async (stepIdx) => {
    if (stepIdx === 0) {
      return trigger(["fullName", "gender", "dob", "email"]);
    }
    if (stepIdx === 1) {
      return trigger([
        "admissionNumber",
        "admissionDate",
        "rollNumber",
        "className",
        "section",
        "session",
      ]);
    }
    if (stepIdx === 2) {
      return trigger(["fatherName", "motherName", "emergencyContact"]);
    }
    return true;
  };

  const handleNext = async () => {
    const ok = await validateStep(currentStep);
    if (ok) {
      stepChangedAtRef.current = Date.now();
      setCurrentStep((prev) => Math.min(prev + 1, STEPS.length - 1));
    } else {
      addToast("Please fix the highlighted fields before continuing", "error");
    }
  };

  const handleStepClick = async (targetIdx) => {
    if (targetIdx <= currentStep) {
      stepChangedAtRef.current = Date.now();
      setCurrentStep(targetIdx);
      return;
    }
    const ok = await validateStep(currentStep);
    if (ok) {
      stepChangedAtRef.current = Date.now();
      setCurrentStep(targetIdx);
    } else addToast("Complete current required fields first", "error");
  };

  const handleBack = () => {
    if (currentStep > 0) setCurrentStep((prev) => prev - 1);
  };

  // Image validation rules
  const validateAndSetImage = (file) => {
    setPhotoError("");
    if (!file) return;
    const validTypes = ["image/jpeg", "image/png", "image/webp"];
    if (!validTypes.includes(file.type)) {
      setPhotoError("Unsupported file type. Use JPEG, PNG, or WEBP.");
      addToast("Invalid photo type", "error");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setPhotoError("File size exceeds 2MB limit.");
      addToast("Photo exceeds 2MB limit", "error");
      return;
    }
    setPhotoUrlInput("");
    setPhotoUrlError("");
    setFailedPhotoSrc("");
    const reader = new FileReader();
    reader.onloadend = () => {
      setPhotoPreview(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") setIsDragActive(true);
    else if (e.type === "dragleave") setIsDragActive(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);
    if (e.dataTransfer.files?.[0]) validateAndSetImage(e.dataTransfer.files[0]);
  };

  const handleFileChange = (e) => {
    if (e.target.files?.[0]) validateAndSetImage(e.target.files[0]);
  };

  const removePhoto = () => {
    setPhotoPreview(null);
    setPhotoUrlInput("");
    setPhotoError("");
    setPhotoUrlError("");
  };

  const onSubmit = async (data) => {
    // Prevent accidental form auto-submit when switching into Step 4
    if (
      currentStep !== STEPS.length - 1 ||
      Date.now() - stepChangedAtRef.current < 350
    ) {
      return;
    }
    if (photoError || photoUrlError) {
      addToast("Please resolve student photo errors first", "error");
      return;
    }
    setLoading(true);
    try {
      const customFieldsObj = {};
      customFields.forEach((f) => {
        if (f.key.trim()) customFieldsObj[f.key.trim()] = f.value;
      });

      const isUploadedDataUrl =
        typeof photoPreview === "string" && photoPreview.startsWith("data:image/");
      const hasUrlLink = Boolean(photoUrlInput.trim()) && !isUploadedDataUrl;

      const payload = {
        ...data,
        rollNumberMode: isEditMode ? "manual" : rollNumberMode,
        photoSource: hasUrlLink ? "link" : "upload",
        photoUrl: hasUrlLink ? photoUrlInput.trim() : "",
        studentPhoto: hasUrlLink ? photoUrlInput.trim() : photoPreview || "",
        customFields: customFieldsObj,
      };

      const res = isEditMode
        ? await api.put(`/students/${id}`, payload)
        : await api.post("/students/create", payload);

      if (res.data.success) {
        if (!isEditMode) localStorage.removeItem(DRAFT_STORAGE_KEY);
        addToast(
          isEditMode
            ? "Student profile updated successfully!"
            : "Student enrolled successfully! Credentials created.",
          "success",
        );
        navigate("/students");
      }
    } catch (error) {
      console.error("Save student error:", error);
      const msg =
        error.response?.data?.message ||
        "Failed to save student. Please verify input fields.";
      addToast(msg, "error");
    } finally {
      setLoading(false);
    }
  };

  // Live Completion Summary
  const missingFields = useMemo(
    () =>
      REQUIRED_SUMMARY_FIELDS.filter(
        (f) => !String(watchedAll[f.key] ?? "").trim(),
      ),
    [watchedAll],
  );
  const completedCount = REQUIRED_SUMMARY_FIELDS.length - missingFields.length;
  const completionPct = Math.round(
    (completedCount / REQUIRED_SUMMARY_FIELDS.length) * 100,
  );

  const selectedClassGroupValue = useMemo(() => {
    const match = classes.find(
      (c) =>
        c.name === `${watchClassName}-${watchSection}` ||
        c.name === watchClassName,
    );
    return match ? match.name : "";
  }, [classes, watchClassName, watchSection]);

  const classLabelDisplay = watchClassName
    ? `${watchClassName}${watchSection ? ` – ${watchSection}` : ""}`
    : "Not selected";

  return (
    <div className="es-page">
      {/* 1. Deep Navy Hero Box (matches Admin Dashboard Welcome Banner) */}
      <header className="es-hero">
        <div className="es-hero-left">
          <button
            type="button"
            onClick={() => navigate("/students")}
            className="es-hero-back"
            aria-label="Back to Student Registry"
          >
            <ArrowLeft size={18} />
          </button>
          <div style={{ minWidth: 0 }}>
            <span className="es-eyebrow">
              {isEditMode ? "STUDENT EDITOR" : "STUDENT ADMISSION"}
            </span>
            <h1 className="es-hero-title">
              {isEditMode ? "Edit Student Profile" : "New Student Admission"}
            </h1>
            <p className="es-hero-subtitle">
              {isEditMode
                ? "Update student records, academic placement, guardian contacts, and portrait photo."
                : "Register a new student and complete the admission process in four simple steps."}
            </p>
          </div>
        </div>

        <div className="es-hero-actions">
          <div className="es-hero-progress">
            <span>{completionPct}% Complete</span>
            <span className="es-hero-progress-bar">
              <span
                className="es-hero-progress-fill"
                style={{ width: `${completionPct}%` }}
              />
            </span>
          </div>

          {!isEditMode && (
            <button
              type="button"
              onClick={handleSaveDraft}
              className="es-hero-btn es-hero-btn--draft"
            >
              <Save size={14} />
              <span>Save as Draft</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => navigate("/students")}
            className="es-hero-btn es-hero-btn--ghost"
          >
            Cancel
          </button>
        </div>
      </header>

      {/* Draft Restore Banner */}
      {!isEditMode && draftAvailable && (
        <div className="es-draft-banner">
          <span>A saved admission draft was found on this device.</span>
          <div className="es-draft-banner-actions">
            <button
              type="button"
              className="es-draft-link es-draft-link--primary"
              onClick={handleRestoreDraft}
            >
              Restore Draft
            </button>
            <button
              type="button"
              className="es-draft-link"
              onClick={handleDiscardDraft}
            >
              Discard
            </button>
          </div>
        </div>
      )}

      {/* 2. Four-Step Admission Wizard Card */}
      <nav className="es-stepper-card" aria-label="Admission Steps">
        <div className="es-stepper-top">
          <span>
            Step {currentStep + 1} of {STEPS.length} — {STEPS[currentStep].title}
          </span>
          <span className="es-stepper-pct">{completionPct}% Form Progress</span>
        </div>

        <div className="es-stepper-row">
          {STEPS.map((step, idx) => {
            const isActive = idx === currentStep;
            const isDone = idx < currentStep;
            const Icon = step.icon;
            return (
              <React.Fragment key={step.id}>
                <button
                  type="button"
                  onClick={() => handleStepClick(idx)}
                  className={`es-step-item ${isActive ? "is-active" : isDone ? "is-done" : "is-upcoming"}`}
                >
                  <span className="es-step-icon">
                    {isDone ? <Check size={17} strokeWidth={2.6} /> : <Icon size={17} />}
                  </span>
                  <span>
                    <span className="es-step-kicker">Step {idx + 1}</span>
                    <span className="es-step-label">{step.title}</span>
                  </span>
                </button>
                {idx < STEPS.length - 1 && (
                  <div className="es-step-connector" aria-hidden="true">
                    <div
                      className="es-step-connector-fill"
                      style={{ width: idx < currentStep ? "100%" : "0%" }}
                    />
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </nav>

      {/* 3. Main 2-Column Layout (Form 70% + Sticky Summary 30%) */}
      <form
        onSubmit={handleSubmit(onSubmit)}
        onKeyDown={(e) => {
          // Prevent Enter key in inputs from prematurely submitting before final step
          if (e.key === "Enter" && e.target.tagName === "INPUT") {
            e.preventDefault();
          }
        }}
        className="es-workspace"
      >
        {/* LEFT: Main Admission Form Card */}
        <section className="es-form-card">
          {/* STEP 1: PERSONAL DETAILS */}
          {currentStep === 0 && (
            <>
              <div className="es-step-header">
                <h3>Personal Details</h3>
                <p>Enter legal name, demographic info, contact details, and identification.</p>
              </div>

              <div className="es-section-box">
                <div className="es-section-title">
                  <h4>
                    <User size={14} /> Basic Student Information
                  </h4>
                  <span>* Required fields</span>
                </div>

                <div className="es-grid-2">
                  {/* Full Name */}
                  <div className="es-field">
                    <label className="es-label">
                      Full Name <span className="es-label-req">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Aarav Kumar"
                      className={`es-input ${errors.fullName ? "is-error" : ""}`}
                      {...register("fullName", { required: "Full name is required" })}
                    />
                    {errors.fullName && <p className="es-error">{errors.fullName.message}</p>}
                  </div>

                  {/* Gender */}
                  <div className="es-field">
                    <label className="es-label">
                      Gender <span className="es-label-req">*</span>
                    </label>
                    <input type="hidden" {...register("gender", { required: "Gender is required" })} />
                    <FormSelect
                      value={watchedAll.gender}
                      placeholder="Select Gender"
                      error={Boolean(errors.gender)}
                      ariaLabel="Select Gender"
                      options={[
                        { value: "Male", label: "Male" },
                        { value: "Female", label: "Female" },
                        { value: "Other", label: "Other" },
                      ]}
                      onChange={(val) => setValue("gender", val, { shouldValidate: true, shouldDirty: true })}
                    />
                    {errors.gender && <p className="es-error">{errors.gender.message}</p>}
                  </div>

                  {/* Date of Birth */}
                  <div className="es-field">
                    <label className="es-label">
                      Date of Birth <span className="es-label-req">*</span>
                    </label>
                    <input
                      type="date"
                      className={`es-input ${errors.dob ? "is-error" : ""}`}
                      {...register("dob", { required: "Date of birth is required" })}
                    />
                    {errors.dob && <p className="es-error">{errors.dob.message}</p>}
                  </div>

                  {/* Blood Group */}
                  <div className="es-field">
                    <label className="es-label">Blood Group</label>
                    <input type="hidden" {...register("bloodGroup")} />
                    <FormSelect
                      value={watchedAll.bloodGroup}
                      placeholder="Select Blood Group"
                      ariaLabel="Select Blood Group"
                      options={["Unknown", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map(
                        (bg) => ({ value: bg, label: bg }),
                      )}
                      onChange={(val) => setValue("bloodGroup", val, { shouldDirty: true })}
                    />
                  </div>

                  {/* Email */}
                  <div className="es-field">
                    <label className="es-label">Personal Email</label>
                    <input
                      type="text"
                      placeholder="student@example.com"
                      className={`es-input ${errors.email ? "is-error" : ""}`}
                      {...register("email", {
                        pattern: {
                          value: /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i,
                          message: "Please enter a valid email address",
                        },
                      })}
                    />
                    {errors.email && <p className="es-error">{errors.email.message}</p>}
                  </div>

                  {/* Phone */}
                  <div className="es-field">
                    <label className="es-label">Personal Phone</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="10-digit mobile number"
                      className="es-input"
                      onInput={(e) => {
                        e.target.value = e.target.value.replace(/\D/g, "").slice(0, 10);
                      }}
                      {...register("phone")}
                    />
                  </div>

                  {/* Cast / Category */}
                  <div className="es-field">
                    <label className="es-label">Cast / Category</label>
                    <input type="hidden" {...register("cast")} />
                    <FormSelect
                      value={watchedAll.cast}
                      placeholder="Select Category"
                      ariaLabel="Select Category"
                      options={[
                        { value: "", label: "Select Category" },
                        { value: "General", label: "General" },
                        { value: "OBC", label: "OBC" },
                        { value: "SC", label: "SC" },
                        { value: "ST", label: "ST" },
                      ]}
                      onChange={(val) => setValue("cast", val, { shouldDirty: true })}
                    />
                  </div>

                  {/* Aadhaar */}
                  <div className="es-field">
                    <label className="es-label">Aadhaar Number</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="12-digit Aadhaar number"
                      className="es-input"
                      onInput={(e) => {
                        e.target.value = e.target.value.replace(/\D/g, "").slice(0, 12);
                      }}
                      {...register("aadhar")}
                    />
                  </div>
                </div>
              </div>

              {/* Additional Custom Fields */}
              <div className="es-section-box">
                <div className="es-section-title">
                  <h4>
                    <Sparkles size={14} /> Additional Custom Fields
                  </h4>
                  {!isAddingField && (
                    <button
                      type="button"
                      className="es-custom-add-btn"
                      onClick={() => setIsAddingField(true)}
                    >
                      <Plus size={13} /> Add Field
                    </button>
                  )}
                </div>

                {isAddingField && (
                  <div className="es-custom-inline">
                    <div className="es-field" style={{ flex: "1 1 200px" }}>
                      <label className="es-label">New Field Name</label>
                      <input
                        type="text"
                        placeholder="e.g. Passport Number"
                        value={newFieldKey}
                        onChange={(e) => setNewFieldKey(e.target.value)}
                        className="es-input"
                      />
                    </div>
                    <button
                      type="button"
                      className="es-btn es-btn--primary"
                      onClick={() => {
                        if (!newFieldKey.trim()) {
                          addToast("Field name cannot be empty", "error");
                          return;
                        }
                        if (
                          customFields.some(
                            (f) => f.key.toLowerCase() === newFieldKey.trim().toLowerCase(),
                          )
                        ) {
                          addToast("Field name already exists", "error");
                          return;
                        }
                        setCustomFields((prev) => [
                          ...prev,
                          { key: newFieldKey.trim(), value: "" },
                        ]);
                        setNewFieldKey("");
                        setIsAddingField(false);
                      }}
                    >
                      Add
                    </button>
                    <button
                      type="button"
                      className="es-btn es-btn--soft"
                      onClick={() => {
                        setIsAddingField(false);
                        setNewFieldKey("");
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                )}

                {customFields.length > 0 ? (
                  <div className="es-grid-2">
                    {customFields.map((field) => (
                      <div key={field.key} className="es-field">
                        <label className="es-label">{field.key}</label>
                        <div style={{ display: "flex", gap: 8 }}>
                          <input
                            type="text"
                            placeholder={`Enter ${field.key}...`}
                            value={field.value}
                            onChange={(e) => {
                              const val = e.target.value;
                              setCustomFields((prev) =>
                                prev.map((f) =>
                                  f.key === field.key ? { ...f, value: val } : f,
                                ),
                              );
                            }}
                            className="es-input"
                          />
                          <button
                            type="button"
                            className="es-icon-del"
                            title="Delete field"
                            onClick={() =>
                              setCustomFields((prev) =>
                                prev.filter((f) => f.key !== field.key),
                              )
                            }
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="es-empty-hint">
                    No custom fields added yet. Use &ldquo;Add Field&rdquo; if extra student info is needed.
                  </div>
                )}
              </div>
            </>
          )}

          {/* STEP 2: ACADEMIC DETAILS */}
          {currentStep === 1 && (
            <>
              <div className="es-step-header">
                <h3>Academic Details</h3>
                <p>Configure admission info, class placement, roll number, and additional logistics.</p>
              </div>

              {/* Section A: Admission Information */}
              <div className="es-section-box">
                <div className="es-section-title">
                  <h4>
                    <FileCheck2 size={14} /> Section A · Admission Information
                  </h4>
                  {!isEditMode && (
                    <span>
                      {lastAdmissionNumber
                        ? `Last: ${lastAdmissionNumber} · Total: ${totalStudents}`
                        : `Total: ${totalStudents}`}
                    </span>
                  )}
                </div>

                <div className="es-grid-3">
                  <div className="es-field">
                    <label className="es-label">
                      Admission Number <span className="es-label-req">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. ADM-2026-0044"
                      className={`es-input ${errors.admissionNumber ? "is-error" : ""}`}
                      {...register("admissionNumber", {
                        required: "Admission number is required",
                      })}
                    />
                    {errors.admissionNumber && (
                      <p className="es-error">{errors.admissionNumber.message}</p>
                    )}
                  </div>

                  <div className="es-field">
                    <label className="es-label">
                      Admission Date <span className="es-label-req">*</span>
                    </label>
                    <input
                      type="date"
                      className={`es-input ${errors.admissionDate ? "is-error" : ""}`}
                      {...register("admissionDate", {
                        required: "Admission date is required",
                      })}
                    />
                    {errors.admissionDate && (
                      <p className="es-error">{errors.admissionDate.message}</p>
                    )}
                  </div>

                  <div className="es-field">
                    <label className="es-label">
                      Academic Session <span className="es-label-req">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. 2026-2027"
                      className={`es-input ${errors.session ? "is-error" : ""}`}
                      {...register("session", {
                        required: "Academic session is required",
                      })}
                    />
                    {errors.session && (
                      <p className="es-error">{errors.session.message}</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Section B: Academic Placement */}
              <div className="es-section-box">
                <div className="es-section-title">
                  <h4>
                    <GraduationCap size={14} /> Section B · Academic Placement
                  </h4>
                </div>

                <input
                  type="hidden"
                  {...register("className", { required: "Class is required" })}
                />
                <input
                  type="hidden"
                  {...register("section", { required: "Section is required" })}
                />

                <div className="es-grid-3">
                  <div className="es-field">
                    <label className="es-label">
                      Class <span className="es-label-req">*</span>
                    </label>
                    <FormSelect
                      value={selectedClassGroupValue}
                      placeholder="Select Class Group"
                      searchable={classes.length > 6}
                      searchPlaceholder="Search class..."
                      error={Boolean(errors.className)}
                      ariaLabel="Select Class Group"
                      options={classes.map((cls) => ({
                        value: cls.name,
                        label: cls.name,
                      }))}
                      onChange={(val) => {
                        if (!val) {
                          setValue("className", "", { shouldValidate: true });
                          setValue("section", "", { shouldValidate: true });
                        } else if (val.includes("-")) {
                          const [cls, sec] = val.split("-");
                          setValue("className", cls, { shouldValidate: true });
                          setValue("section", sec, { shouldValidate: true });
                        } else {
                          setValue("className", val, { shouldValidate: true });
                          setValue("section", "A", { shouldValidate: true });
                        }
                      }}
                    />
                    {errors.className && (
                      <p className="es-error">{errors.className.message}</p>
                    )}
                  </div>

                  <div className="es-field">
                    <label className="es-label">
                      Section <span className="es-label-req">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. A"
                      className={`es-input ${errors.section ? "is-error" : ""}`}
                      value={watchSection}
                      onChange={(e) =>
                        setValue("section", e.target.value.toUpperCase(), {
                          shouldValidate: true,
                          shouldDirty: true,
                        })
                      }
                    />
                    {errors.section && (
                      <p className="es-error">{errors.section.message}</p>
                    )}
                  </div>

                  <div className="es-field">
                    <div className="es-label-row">
                      <label className="es-label">
                        Roll Number <span className="es-label-req">*</span>
                      </label>
                      {!isEditMode && (
                        <span className="es-label-hint es-label-hint--green">
                          {rollPreviewLoading
                            ? "Calculating..."
                            : rollNumberMode === "auto"
                              ? "Auto"
                              : "Manual"}
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder={
                        !isEditMode && !watchClassName
                          ? "Select class first"
                          : "Enter roll number"
                      }
                      className={`es-input ${errors.rollNumber ? "is-error" : ""}`}
                      {...register("rollNumber", {
                        required: "Roll number is required",
                        onChange: () => {
                          rollNumberManuallyEditedRef.current = true;
                          setRollNumberMode("manual");
                        },
                      })}
                    />
                    {rollPreviewError ? (
                      <p className="es-warn">{rollPreviewError}</p>
                    ) : (
                      !isEditMode && (
                        <p className="es-helper">
                          {rollNumberMode === "auto"
                            ? "Auto-suggested; editable if needed."
                            : "Manual roll number enabled."}
                        </p>
                      )
                    )}
                    {errors.rollNumber && (
                      <p className="es-error">{errors.rollNumber.message}</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Section C: Additional Information */}
              <div className="es-section-box">
                <div className="es-section-title">
                  <h4>
                    <Sparkles size={14} /> Section C · Additional Information
                  </h4>
                </div>

                <div className="es-grid-3">
                  <div className="es-field">
                    <label className="es-label">Enrollment Status</label>
                    <input type="hidden" {...register("status")} />
                    <FormSelect
                      value={watchedAll.status}
                      ariaLabel="Enrollment Status"
                      options={[
                        { value: "Active", label: "Active" },
                        { value: "Inactive", label: "Inactive" },
                        { value: "Suspended", label: "Suspended" },
                        { value: "Alumni", label: "Alumni" },
                      ]}
                      onChange={(val) => setValue("status", val, { shouldDirty: true })}
                    />
                  </div>

                  <div className="es-field">
                    <label className="es-label">Transport Mode</label>
                    <input type="hidden" {...register("transportMode")} />
                    <FormSelect
                      value={watchedAll.transportMode}
                      ariaLabel="Transport Mode"
                      options={[
                        { value: "Private", label: "Private" },
                        { value: "School Bus", label: "School Bus" },
                        { value: "Self", label: "Self" },
                        { value: "Walking", label: "Walking" },
                      ]}
                      onChange={(val) =>
                        setValue("transportMode", val, { shouldDirty: true })
                      }
                    />
                  </div>

                  <div className="es-field">
                    <label className="es-label">Fee Discount (%)</label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      placeholder="0"
                      className={`es-input ${errors.discountPercentage ? "is-error" : ""}`}
                      {...register("discountPercentage", {
                        min: { value: 0, message: "Cannot be negative" },
                        max: { value: 100, message: "Cannot exceed 100" },
                      })}
                    />
                    {errors.discountPercentage && (
                      <p className="es-error">{errors.discountPercentage.message}</p>
                    )}
                  </div>

                  <div className="es-field es-col-span-2">
                    <label className="es-label">Previous School</label>
                    <input
                      type="text"
                      placeholder="e.g. Saint Mary Convent School"
                      className="es-input"
                      {...register("previousSchool")}
                    />
                  </div>

                  <div className="es-field" style={{ justifyContent: "flex-end" }}>
                    <label htmlFor="hostelRequired" className="es-checkbox-card">
                      <input
                        id="hostelRequired"
                        type="checkbox"
                        className="es-checkbox"
                        {...register("hostelRequired")}
                      />
                      <span className="es-checkbox-text">Hostel Required</span>
                    </label>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* STEP 3: PARENT DETAILS */}
          {currentStep === 2 && (
            <>
              <div className="es-step-header">
                <h3>Parent Details</h3>
                <p>Enter father, mother, and primary emergency contact information.</p>
              </div>

              <div className="es-section-box">
                <div className="es-section-title">
                  <h4>
                    <User size={14} /> Father&apos;s Information
                  </h4>
                </div>
                <div className="es-field">
                  <label className="es-label">
                    Father&apos;s Name <span className="es-label-req">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Enter father's full name"
                    className={`es-input ${errors.fatherName ? "is-error" : ""}`}
                    {...register("fatherName", {
                      required: "Father's name is required",
                    })}
                  />
                  {errors.fatherName && (
                    <p className="es-error">{errors.fatherName.message}</p>
                  )}
                </div>
              </div>

              <div className="es-section-box">
                <div className="es-section-title">
                  <h4>
                    <User size={14} /> Mother&apos;s Information
                  </h4>
                </div>
                <div className="es-field">
                  <label className="es-label">
                    Mother&apos;s Name <span className="es-label-req">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Enter mother's full name"
                    className={`es-input ${errors.motherName ? "is-error" : ""}`}
                    {...register("motherName", {
                      required: "Mother's name is required",
                    })}
                  />
                  {errors.motherName && (
                    <p className="es-error">{errors.motherName.message}</p>
                  )}
                </div>
              </div>

              <div className="es-section-box">
                <div className="es-section-title">
                  <h4>
                    <Users2 size={14} /> Guardian / Emergency Contact
                  </h4>
                </div>
                <div className="es-field">
                  <label className="es-label">
                    Primary Contact Number <span className="es-label-req">*</span>
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="10-digit mobile number"
                    className={`es-input ${errors.emergencyContact ? "is-error" : ""}`}
                    onInput={(e) => {
                      e.target.value = e.target.value.replace(/\D/g, "").slice(0, 10);
                    }}
                    {...register("emergencyContact", {
                      required: "Emergency contact is required",
                      pattern: {
                        value: /^\d{10}$/,
                        message: "Please enter a valid 10-digit contact number",
                      },
                    })}
                  />
                  {errors.emergencyContact && (
                    <p className="es-error">{errors.emergencyContact.message}</p>
                  )}
                </div>
              </div>
            </>
          )}

          {/* STEP 4: ADDRESS & PHOTO */}
          {currentStep === 3 && (
            <>
              <div className="es-step-header">
                <h3>Address &amp; Photo</h3>
                <p>Provide complete residential address and upload or link the student&apos;s portrait photo.</p>
              </div>

              <div className="es-section-box">
                <div className="es-section-title">
                  <h4>
                    <MapPin size={14} /> Residential / Permanent Address
                  </h4>
                </div>

                <div className="es-field">
                  <label className="es-label">
                    Full Address <span className="es-label-req">*</span>
                  </label>
                  <textarea
                    rows={5}
                    placeholder="House/Plot no., Village/Street, Post Office, City, District, State, PIN Code..."
                    className={`es-textarea ${errors.address ? "is-error" : ""}`}
                    {...register("address", {
                      required: "Residential address is required",
                    })}
                  />
                  {errors.address && (
                    <p className="es-error">{errors.address.message}</p>
                  )}
                </div>
              </div>

              <div className="es-section-box">
                <div className="es-section-title">
                  <h4>
                    <UploadCloud size={14} /> Student Photograph
                  </h4>
                  <span>JPEG, PNG, WEBP · Max 2MB</span>
                </div>

                <div className="es-grid-2">
                  {/* Left: Drag & Drop or Live Preview */}
                  <div className="es-field">
                    <label className="es-label">Photo Upload / Preview</label>
                    {photoPreview ? (
                      <div className="es-preview-box">
                        <div className="es-preview-img-wrap">
                          <img
                            src={photoPreview}
                            alt="Student preview"
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              e.target.onerror = null;
                              setPhotoUrlError(
                                "Unable to load image. Verify the URL or upload a file.",
                              );
                            }}
                            onLoad={() => setPhotoUrlError("")}
                          />
                        </div>
                        <div className="es-preview-actions">
                          <button
                            type="button"
                            className="es-btn es-btn--soft es-btn--sm"
                            style={{ flex: 1 }}
                            onClick={() => document.getElementById("es-file-upload")?.click()}
                          >
                            <RefreshCw size={12} /> Replace
                          </button>
                          <button
                            type="button"
                            className="es-btn es-btn--soft es-btn--sm"
                            style={{ flex: 1, color: "var(--red-solid)" }}
                            onClick={removePhoto}
                          >
                            <X size={12} /> Remove
                          </button>
                        </div>
                        <input
                          id="es-file-upload"
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          style={{ display: "none" }}
                          onChange={handleFileChange}
                        />
                      </div>
                    ) : (
                      <div
                        role="button"
                        tabIndex={0}
                        onDragEnter={handleDrag}
                        onDragOver={handleDrag}
                        onDragLeave={handleDrag}
                        onDrop={handleDrop}
                        onClick={() => document.getElementById("es-file-upload")?.click()}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            document.getElementById("es-file-upload")?.click();
                          }
                        }}
                        className={`es-upload-zone ${isDragActive ? "is-drag" : ""}`}
                      >
                        <input
                          id="es-file-upload"
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          style={{ display: "none" }}
                          onChange={handleFileChange}
                        />
                        <span className="es-upload-icon-wrap">
                          <UploadCloud size={22} />
                        </span>
                        <span className="es-upload-title">
                          Drag &amp; drop photo, or <span>browse</span>
                        </span>
                        <span className="es-upload-sub">
                          Supports JPEG, PNG, WEBP up to 2MB
                        </span>
                      </div>
                    )}
                    {photoError && <p className="es-error">{photoError}</p>}
                  </div>

                  {/* Right: Google Drive / Public URL input */}
                  <div className="es-field" style={{ justifyContent: "center" }}>
                    <label className="es-label">Or Paste Photo URL (Recommended)</label>
                    <input
                      type="url"
                      placeholder="https://drive.google.com/file/d/.../view"
                      value={photoUrlInput}
                      onChange={(e) => handlePhotoUrlChange(e.target.value)}
                      maxLength={500}
                      className={`es-input ${photoUrlError ? "is-error" : ""}`}
                    />
                    {photoUrlError ? (
                      <p className="es-error">{photoUrlError}</p>
                    ) : (
                      <p className="es-helper">
                        Supports public Google Drive links &amp; direct HTTPS image URLs.
                        Preview loads immediately on the left and in the summary card.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Footer Navigation */}
          <div className="es-footer-nav">
            <div>
              {currentStep > 0 && (
                <button
                  type="button"
                  onClick={handleBack}
                  className="es-btn es-btn--secondary"
                >
                  <ChevronLeft size={16} />
                  <span>Previous Step</span>
                </button>
              )}
            </div>

            <div className="es-footer-right">
              {!isEditMode && (
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  className="es-btn es-btn--soft"
                >
                  <Save size={15} />
                  <span>Save Draft</span>
                </button>
              )}

              {currentStep < STEPS.length - 1 ? (
                <button
                  key="es-btn-next"
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    handleNext();
                  }}
                  className="es-btn es-btn--primary"
                >
                  <span>Next Step</span>
                  <ChevronRight size={16} />
                </button>
              ) : (
                <button
                  key="es-btn-submit"
                  type="submit"
                  disabled={loading}
                  className="es-btn es-btn--primary"
                >
                  {loading ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Save size={16} />
                  )}
                  <span>
                    {loading
                      ? "Saving..."
                      : isEditMode
                        ? "Save Changes"
                        : "Submit Admission"}
                  </span>
                </button>
              )}
            </div>
          </div>
        </section>

        {/* RIGHT: Sticky Student Admission Summary Panel */}
        <aside className="es-summary-card" aria-label="Student Admission Summary">
          <button
            type="button"
            className="es-summary-toggle"
            onClick={() => setSummaryOpen((v) => !v)}
          >
            <h3>Admission Summary</h3>
            <span className="es-summary-chevron">
              <ChevronDown
                size={16}
                style={{
                  transform: summaryOpen ? "rotate(180deg)" : "rotate(0deg)",
                  transition: "transform 0.15s ease",
                }}
              />
            </span>
          </button>

          {summaryOpen && (
            <>
              <div className="es-summary-profile">
                <div className="es-summary-avatar">
                  {photoPreview && failedPhotoSrc !== photoPreview ? (
                    <img
                      src={photoPreview}
                      alt={watchedAll.fullName || "Student"}
                      referrerPolicy="no-referrer"
                      onError={() => setFailedPhotoSrc(photoPreview)}
                    />
                  ) : (
                    <span>{getInitials(watchedAll.fullName)}</span>
                  )}
                </div>
                <p className="es-summary-name">
                  {watchedAll.fullName?.trim() || "New Student"}
                </p>
                <p className="es-summary-sub">
                  Step {currentStep + 1} · {STEPS[currentStep].title}
                </p>
              </div>

              <div className="es-progress-wrap">
                <div className="es-progress-head">
                  <span>Form Completion</span>
                  <span style={{ color: "var(--accent-indigo)" }}>{completionPct}%</span>
                </div>
                <div className="es-progress-track">
                  <div
                    className="es-progress-fill"
                    style={{ width: `${completionPct}%` }}
                  />
                </div>
              </div>

              <div className="es-summary-rows">
                <div className="es-summary-row">
                  <span className="es-summary-row-label">Admission No</span>
                  <span className="es-summary-row-val">
                    {watchedAll.admissionNumber || "Auto / Pending"}
                  </span>
                </div>
                <div className="es-summary-row">
                  <span className="es-summary-row-label">Class</span>
                  <span className="es-summary-row-val">{classLabelDisplay}</span>
                </div>
                <div className="es-summary-row">
                  <span className="es-summary-row-label">Roll No</span>
                  <span className="es-summary-row-val">
                    {watchedAll.rollNumber || "—"}
                  </span>
                </div>
                <div className="es-summary-row">
                  <span className="es-summary-row-label">Session</span>
                  <span className="es-summary-row-val">
                    {watchedAll.session || "—"}
                  </span>
                </div>
                <div className="es-summary-row">
                  <span className="es-summary-row-label">Transport</span>
                  <span className="es-summary-row-val">
                    {watchedAll.transportMode || "Private"}
                  </span>
                </div>
              </div>

              {missingFields.length > 0 ? (
                <div className="es-missing-box">
                  <span className="es-missing-title">
                    Missing Required ({missingFields.length})
                  </span>
                  <div className="es-missing-chips">
                    {missingFields.map((f) => (
                      <span key={f.key} className="es-missing-chip">
                        {f.label}
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="es-ready-chip">
                  <CheckCircle2 size={15} />
                  <span>Ready to submit admission</span>
                </div>
              )}
            </>
          )}
        </aside>
      </form>
    </div>
  );
};

export default AddStudent;
