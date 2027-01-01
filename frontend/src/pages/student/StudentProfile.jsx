import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useUrlTab } from "../../hooks/useUrlState";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Contact2,
  Edit2,
  MoreVertical,
  Printer,
  Wallet,
  Award,
  CalendarCheck2,
  Trophy,
  IndianRupee,
  Eye,
  EyeOff,
  FileText,
  Download,
  CheckCircle2,
  Flame,
  LayoutDashboard,
  GraduationCap,
  CalendarDays,
  FolderOpen,
  CreditCard,
  ShieldCheck,
  Bus,
  X,
  FileSpreadsheet,
  TrendingUp,
} from "lucide-react";
import { AppLoading, AppEmptyState, AppButton } from "../../components/ui";
import api from "../../services/api";
import { resolveStudentPhotoUrl } from "../../utils/imageUtils";
import { formatToINR } from "../../utils/format";
import { useToast } from "../../context/ToastContext";
import "./studentProfile.css";

const TABS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "academic", label: "Academic Record", icon: GraduationCap },
  { id: "attendance", label: "Attendance", icon: CalendarDays },
  { id: "documents", label: "Documents", icon: FolderOpen },
  { id: "fees", label: "Fees", icon: CreditCard },
];

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const maskAadhaar = (val) => {
  if (!val || val === "Unknown" || val === "N/A") return "N/A";
  const cleaned = String(val).replace(/\D/g, "");
  if (cleaned.length < 4) return String(val);
  return `XXXX-XXXX-${cleaned.slice(-4)}`;
};

const formatAadhaarFull = (val) => {
  if (!val || val === "Unknown" || val === "N/A") return "N/A";
  const cleaned = String(val).replace(/\D/g, "");
  if (cleaned.length === 12) {
    return `${cleaned.slice(0, 4)} ${cleaned.slice(4, 8)} ${cleaned.slice(8, 12)}`;
  }
  return String(val);
};

const formatDateShort = (val) => {
  if (!val) return "Not provided";
  try {
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return "Not provided";
    return d.toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return "Not provided";
  }
};

const cleanDisplayValue = (val, fallback = "Not provided") => {
  if (val === null || val === undefined) return fallback;
  const s = String(val).trim();
  const lower = s.toLowerCase();
  if (!s || lower === "n/a" || lower === "na" || lower === "null" || lower === "undefined" || lower === "unknown") {
    return fallback;
  }
  return s;
};

const calculateAge = (dobString) => {
  if (!dobString) return "";
  const birthDate = new Date(dobString);
  if (Number.isNaN(birthDate.getTime())) return "";
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const m = today.getMonth() - birthDate.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) age -= 1;
  return age >= 0 ? `${age} yrs` : "";
};

const toDateKey = (val) => {
  if (!val) return "";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
};

const getFeeStatusPill = (status) => {
  const s = String(status || "").toUpperCase();
  if (s === "PAID") return { label: "Paid", cls: "sp-pill--green" };
  if (s === "EXEMPTED") return { label: "Exempted", cls: "sp-pill--indigo" };
  if (s === "PARTIAL") return { label: "Partial", cls: "sp-pill--amber" };
  return { label: "Pending", cls: "sp-pill--red" };
};

const formatExamTypeLabel = (type) => {
  const t = String(type || "").toUpperCase();
  if (t === "MONTHLY") return "Monthly";
  if (t === "HALF_YEARLY") return "Half-Yearly";
  if (t === "ANNUAL") return "Annual";
  return type || "Exam";
};

const getExamTypePillCls = (type) => {
  const t = String(type || "").toUpperCase();
  if (t === "ANNUAL") return "sp-pill--indigo";
  if (t === "HALF_YEARLY") return "sp-pill--amber";
  return "sp-pill--green";
};

const StudentProfile = () => {
  const { studentId } = useParams();
  const navigate = useNavigate();
  const { addToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [student, setStudent] = useState(null);
  const [rawStudent, setRawStudent] = useState(null);
  const [attendance, setAttendance] = useState(null);
  const [attLoading, setAttLoading] = useState(true);
  const [academicHistory, setAcademicHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [selectedSession, setSelectedSession] = useState("ALL");
  const [selectedExamType, setSelectedExamType] = useState("ALL");
  const [marksheetModalExam, setMarksheetModalExam] = useState(null);
  const [downloadingExamId, setDownloadingExamId] = useState(null);
  const [activeQrUrl, setActiveQrUrl] = useState("");
  const [activeTab, setActiveTab] = useUrlTab("tab", "overview", ["overview", "academic", "attendance", "documents", "fees"]);
  const [showAadhaar, setShowAadhaar] = useState(false);
  const [failedPhotoUrls, setFailedPhotoUrls] = useState([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [calMonth, setCalMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const menuRef = useRef(null);

  const apiHost = api.defaults.baseURL
    ? api.defaults.baseURL.replace(/\/api\/?$/, "").replace(/\/+$/, "")
    : "";

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [menuOpen]);

  const fetchProfile = useCallback(async () => {
    try {
      setLoading(true);
      setFailedPhotoUrls([]);
      const res = await api.get(`/students/${studentId}/profile`);
      if (res?.data?.success && res?.data?.data) {
        setStudent(res.data.data);
      } else {
        const fallbackRes = await api.get(`/students/${studentId}`);
        if (fallbackRes?.data?.success && fallbackRes?.data?.data) {
          const raw = fallbackRes.data.data;
          setStudent({
            _id: raw._id,
            personalDetails: {
              _id: raw._id,
              name: raw.fullName,
              fullName: raw.fullName,
              studentId: raw.studentId,
              rollNumber: raw.rollNumber,
              admissionNumber: raw.admissionNumber,
              admissionDate: raw.admissionDate || raw.createdAt,
              discountPercentage: raw.discountPercentage || 0,
              previousSchool: raw.previousSchool || "",
              status: raw.status || "Active",
              gender: raw.gender,
              dob: raw.dob,
              studentPhoto: raw.studentPhoto,
              photoSource: raw.photoSource || "upload",
              photoUrl: raw.photoUrl || "",
              bloodGroup: raw.bloodGroup,
              transportMode: raw.transportMode,
              cast: raw.cast,
              aadhar: raw.aadhar,
            },
            academicDetails: {
              className: raw.className || raw.grade,
              section: raw.section,
              session: raw.session,
            },
            contactDetails: {
              address: raw.address,
              phone: raw.phone,
              email: raw.email,
              fatherName: raw.fatherName,
              motherName: raw.motherName,
              emergencyContact: raw.emergencyContact || raw.phone,
            },
            feeSummary: {
              academicYear: raw.session || "2026-2027",
              totalFee: 0,
              totalPaid: 0,
              pendingAmount: 0,
              monthlyFees: [],
            },
          });
        }
      }
    } catch (error) {
      console.error("Error fetching student profile:", error);
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    fetchProfile();
  }, [fetchProfile]);

  useEffect(() => {
    if (!student) return;
    const dbId = student.personalDetails?._id || student._id;
    if (!dbId) return;

    // 1. Raw student doc (for customFields/documents/email)
    api
      .get(`/students/${dbId}`)
      .then((res) => {
        if (res?.data?.success && res?.data?.data) setRawStudent(res.data.data);
      })
      .catch(() => {});

    // 2. Real attendance records
    setAttLoading(true);
    api
      .get(`/admin/attendance/student/${dbId}`)
      .then((res) => {
        if (res?.data?.success && res?.data?.data) setAttendance(res.data.data);
      })
      .catch(() => {})
      .finally(() => setAttLoading(false));

    // 3. Real published academic history
    setHistoryLoading(true);
    api
      .get(`/exams/students/${dbId}/academic-history`)
      .then((res) => {
        if (res?.data?.success && Array.isArray(res.data.data)) {
          setAcademicHistory(res.data.data);
        }
      })
      .catch(() => {})
      .finally(() => setHistoryLoading(false));

    // 4. Real server-issued active QR code (if issued)
    api
      .get("/identity/cards/active-qr", {
        params: { subjectType: "student", subjectId: dbId },
      })
      .then((res) => {
        const qr = res?.data?.data?.qrDataUrl || "";
        if (qr) setActiveQrUrl(qr);
      })
      .catch(() => {});
  }, [student]);

  const personalDetails = useMemo(
    () => student?.personalDetails || student || {},
    [student],
  );
  const photoCandidates = useMemo(() => {
    const rawList = [
      resolveStudentPhotoUrl(personalDetails, apiHost),
      resolveStudentPhotoUrl(rawStudent, apiHost),
      resolveStudentPhotoUrl(personalDetails?.studentPhoto, apiHost),
      resolveStudentPhotoUrl(personalDetails?.photoUrl, apiHost),
      resolveStudentPhotoUrl(rawStudent?.studentPhoto, apiHost),
      resolveStudentPhotoUrl(rawStudent?.photoUrl, apiHost),
    ].filter(Boolean);
    return Array.from(new Set(rawList));
  }, [personalDetails, rawStudent, apiHost]);
  const academicDetails = useMemo(
    () => student?.academicDetails || student || {},
    [student],
  );
  const contactDetails = useMemo(
    () => student?.contactDetails || student || {},
    [student],
  );
  const feeSummary = useMemo(() => student?.feeSummary || {}, [student]);

  const attendanceRecords = useMemo(
    () => (Array.isArray(attendance?.records) ? attendance.records : []),
    [attendance],
  );

  // Exclude non-working holidays when summarizing attendance
  const attendanceStats = useMemo(() => {
    let present = 0;
    let absent = 0;
    let late = 0;
    let leave = 0;
    attendanceRecords.forEach((r) => {
      const s = String(r?.status || "");
      if (s === "Holiday" || s === "Weekly Off") return;
      if (s === "Present") present += 1;
      else if (s === "Absent") absent += 1;
      else if (s === "Late" || s === "Half Day") late += 1;
      else if (s === "Leave" || s === "Excused") leave += 1;
    });
    const evaluatedDays = present + absent + late;
    const hasData = attendanceRecords.length > 0 && evaluatedDays > 0;
    const percentage =
      typeof attendance?.summary?.percentage === "number" && evaluatedDays > 0
        ? attendance.summary.percentage
        : hasData
          ? Math.round(((present + late * 0.5) / evaluatedDays) * 1000) / 10
          : null;
    return { present, absent, late, leave, evaluatedDays, hasData, percentage };
  }, [attendanceRecords, attendance]);

  const recent14Records = useMemo(
    () =>
      attendanceRecords
        .filter((r) => r?.status !== "Holiday" && r?.status !== "Weekly Off")
        .slice(-14),
    [attendanceRecords],
  );

  const attendanceByDate = useMemo(() => {
    const map = new Map();
    attendanceRecords.forEach((r) => {
      const key = toDateKey(r?.date);
      if (key) map.set(key, r);
    });
    return map;
  }, [attendanceRecords]);

  // Document map extraction (preserved existing alias matching)
  const documentMap = useMemo(() => {
    const map = new Map();
    const aliases = {
      AADHAAR: [
        "aadharCard",
        "aadhar",
        "aadhar_card",
        "aadhaar",
        "aadhaarCard",
        "AADHAAR",
        "AADHAAR CARD",
        "AADHAR CARD",
        "AADHAR NUMBER",
        "AADHAAR NUMBER",
      ],
      BIRTH_CERTIFICATE: [
        "birthCertificate",
        "birth_certificate",
        "dobCertificate",
        "BIRTH CERTIFICATE",
        "BIRTH CERTIFICATE NO",
        "DOB CERTIFICATE",
      ],
      TRANSFER_CERTIFICATE: [
        "transferCertificate",
        "transfer_certificate",
        "tc",
        "TRANSFER CERTIFICATE",
        "TRANSFER CERTIFICATE NO",
        "TC NO",
      ],
    };

    const isInvalid = (val) => {
      if (val === undefined || val === null) return true;
      const str = String(val).trim().toLowerCase();
      return (
        !str ||
        str === "unknown" ||
        str === "n/a" ||
        str === "null" ||
        str === "undefined" ||
        str === "not provided"
      );
    };

    const registerDoc = (typeKey, fileOrVal) => {
      if (isInvalid(fileOrVal)) return;
      const isObj = typeof fileOrVal === "object" && fileOrVal !== null;
      const url = isObj
        ? fileOrVal.url || fileOrVal.filePath || fileOrVal.path || fileOrVal.fileUrl || ""
        : typeof fileOrVal === "string" &&
            (fileOrVal.startsWith("/uploads/") ||
              fileOrVal.startsWith("http") ||
              /\.(pdf|jpg|jpeg|png|webp)$/i.test(fileOrVal))
          ? fileOrVal
          : "";
      const docNo =
        typeof fileOrVal === "string" && !url
          ? fileOrVal
          : isObj
            ? fileOrVal.number || fileOrVal.docNumber || fileOrVal.docNo || fileOrVal.value || ""
            : "";
      const existing = map.get(typeKey);
      map.set(typeKey, {
        type: typeKey,
        url: url || existing?.url || "",
        docNo: docNo || existing?.docNo || "",
      });
    };

    const checkEntries = (source) => {
      if (!source) return;
      const entries = Array.isArray(source)
        ? source.filter((i) => i?.type).map((i) => [i.type, i])
        : typeof source === "object"
          ? Object.entries(source)
          : [];
      entries.forEach(([key, val]) => {
        if (isInvalid(val)) return;
        const norm = String(key).trim().toUpperCase();
        for (const [typeKey, aliasList] of Object.entries(aliases)) {
          if (aliasList.some((a) => a.toUpperCase() === norm || norm.includes(a.toUpperCase()))) {
            registerDoc(typeKey, val);
            break;
          }
        }
      });
    };

    checkEntries(rawStudent?.documents || personalDetails?.documents || student?.documents);
    checkEntries(rawStudent?.customFields || personalDetails?.customFields || student?.customFields);

    const aadharVal = rawStudent?.aadhar || personalDetails?.aadhar;
    if (!isInvalid(aadharVal)) registerDoc("AADHAAR", aadharVal);
    const birthVal = rawStudent?.birthCertificate || rawStudent?.customFields?.birthCertificateNumber;
    if (!isInvalid(birthVal)) registerDoc("BIRTH_CERTIFICATE", birthVal);
    const tcVal = rawStudent?.transferCertificate || rawStudent?.tc || rawStudent?.customFields?.transferCertificateNumber;
    if (!isInvalid(tcVal)) registerDoc("TRANSFER_CERTIFICATE", tcVal);

    return map;
  }, [rawStudent, personalDetails, student]);

  // Sessions from real published exams
  const examSessions = useMemo(
    () =>
      Array.from(
        new Set(academicHistory.map((item) => item.academicSession).filter(Boolean)),
      ),
    [academicHistory],
  );

  const filteredHistory = useMemo(
    () =>
      academicHistory.filter((item) => {
        if (selectedSession !== "ALL" && item.academicSession !== selectedSession) {
          return false;
        }
        if (
          selectedExamType !== "ALL" &&
          String(item.examType || "").toUpperCase() !== selectedExamType
        ) {
          return false;
        }
        return true;
      }),
    [academicHistory, selectedSession, selectedExamType],
  );

  const examTypeCounts = useMemo(() => {
    const counts = { ALL: academicHistory.length, MONTHLY: 0, HALF_YEARLY: 0, ANNUAL: 0 };
    academicHistory.forEach((item) => {
      const t = String(item.examType || "").toUpperCase();
      if (counts[t] !== undefined) counts[t] += 1;
    });
    return counts;
  }, [academicHistory]);

  // Real dynamic summary stats across filtered exams
  const academicStats = useMemo(() => {
    const list = filteredHistory;
    if (list.length === 0) {
      return { count: 0, avgPct: null, bestPct: null, bestExamName: "" };
    }
    const totalPct = list.reduce((sum, i) => sum + (Number(i.percentage) || 0), 0);
    const best = list.reduce(
      (prev, cur) => (Number(cur.percentage) > Number(prev.percentage) ? cur : prev),
      list[0],
    );
    return {
      count: list.length,
      avgPct: Math.round((totalPct / list.length) * 10) / 10,
      bestPct: Number(best.percentage) || 0,
      bestExamName: best.examName || "",
    };
  }, [filteredHistory]);

  // Prioritize Annual -> Half-Yearly -> Monthly when choosing official class rank KPI
  const primaryRankedExam = useMemo(() => {
    const ranked = academicHistory.filter((e) => typeof e.rank === "number" && e.rank > 0);
    if (ranked.length === 0) return null;
    return (
      ranked.find((e) => String(e.examType).toUpperCase() === "ANNUAL") ||
      ranked.find((e) => String(e.examType).toUpperCase() === "HALF_YEARLY") ||
      ranked[0]
    );
  }, [academicHistory]);

  const handleExportAcademicCsv = () => {
    if (filteredHistory.length === 0) {
      addToast("No exam records to export", "warning");
      return;
    }
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [
      ["Exam Name", "Type", "Session", "Marks Obtained", "Max Marks", "Percentage", "Grade", "Class Rank", "Total Students", "Result Status", "Exam Status"].map(esc),
      ...filteredHistory.map((item) =>
        [
          item.examName,
          formatExamTypeLabel(item.examType),
          item.academicSession,
          item.totalObtained ?? "",
          item.totalMaxMarks ?? "",
          `${item.percentage}%`,
          item.grade,
          item.rank ? `#${item.rank}` : "N/A",
          item.totalStudentsInExam || "",
          item.resultStatus,
          item.examStatus || (item.isPublished ? "Published" : "Draft"),
        ].map(esc),
      ),
    ];
    const blob = new Blob([rows.map((r) => r.join(",")).join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${personalDetails.studentId || "Student"}_Academic_Record.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    addToast("Academic record CSV downloaded!", "success");
  };

  // Calendar builder for Attendance tab
  const calendarData = useMemo(() => {
    const year = calMonth.getFullYear();
    const month = calMonth.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells = [];
    for (let i = 0; i < firstDay; i += 1) cells.push(null);

    let mPresent = 0;
    let mAbsent = 0;
    let mLate = 0;
    let mLeave = 0;

    for (let day = 1; day <= daysInMonth; day += 1) {
      const dateObj = new Date(year, month, day);
      const key = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const rec = attendanceByDate.get(key) || null;
      const status = rec?.status || "";
      if (status === "Present") mPresent += 1;
      else if (status === "Absent") mAbsent += 1;
      else if (status === "Late" || status === "Half Day") mLate += 1;
      else if (status === "Leave" || status === "Excused") mLeave += 1;

      cells.push({
        day,
        key,
        isSunday: dateObj.getDay() === 0,
        status,
        remarks: rec?.remarks || "",
      });
    }
    const mEval = mPresent + mAbsent + mLate;
    const mPct = mEval > 0 ? Math.round(((mPresent + mLate * 0.5) / mEval) * 1000) / 10 : null;
    return { cells, mPresent, mAbsent, mLate, mLeave, mPct };
  }, [calMonth, attendanceByDate]);

  const handleDownloadMarksheet = async (examId, examName) => {
    const dbId = personalDetails?._id || student?._id;
    if (!dbId || !examId) return;
    setDownloadingExamId(examId);
    try {
      const res = await api.get(`/exams/marksheets/student/${dbId}/${examId}/pdf`, {
        responseType: "blob",
      });
      const blob = new Blob([res.data], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${personalDetails.studentId || "Student"}_${String(examName || "ReportCard").replace(/\s+/g, "_")}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      addToast("Report card downloaded!", "success");
    } catch (err) {
      addToast(
        err?.response?.data?.message || "Unable to download report card PDF",
        "error",
      );
    } finally {
      setDownloadingExamId(null);
    }
  };

  if (loading) {
    return <AppLoading fullScreen text="Loading Student 360° Profile..." />;
  }

  if (!student) {
    return (
      <div className="sp-page" style={{ alignItems: "center", paddingTop: 64 }}>
        <AppEmptyState
          title="Student Record Not Found"
          description="We couldn't locate active profile records for this student ID."
          action={
            <AppButton onClick={() => navigate("/students")} icon={ArrowLeft}>
              Back to Directory
            </AppButton>
          }
        />
      </div>
    );
  }

  const dbId = personalDetails?._id || student?._id;
  const studentDisplayName = personalDetails?.name || personalDetails?.fullName || "Student";
  const initials = studentDisplayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

  const photoUrl =
    photoCandidates.find((u) => !failedPhotoUrls.includes(u)) || "";
  const aadhaarRaw = personalDetails?.aadhar || rawStudent?.aadhar || documentMap.get("AADHAAR")?.docNo || "";
  const latestExam = academicHistory[0] || null;
  const activities = student?.activities || rawStudent?.activities || [];
  const houseName = rawStudent?.house || personalDetails?.house || "";
  const isActive = (personalDetails?.status || "Active") === "Active";
  const ageText = calculateAge(personalDetails?.dob);

  const hasFeeLedger =
    typeof feeSummary?.totalFee === "number" &&
    (feeSummary.totalFee > 0 || (feeSummary.monthlyFees || []).length > 0);
  const pendingFeeAmount = hasFeeLedger ? Number(feeSummary.pendingAmount || 0) : null;

  const standardDocs = [
    { key: "AADHAAR", title: "Aadhaar Card", subtitle: "Identity Verification" },
    { key: "BIRTH_CERTIFICATE", title: "Birth Certificate", subtitle: "DOB Proof" },
    { key: "TRANSFER_CERTIFICATE", title: "Transfer Certificate", subtitle: "Previous School" },
  ];

  const emailDisplay = cleanDisplayValue(contactDetails?.email || rawStudent?.email);
  const monthlyFees = Array.isArray(feeSummary?.monthlyFees) ? feeSummary.monthlyFees : [];

  return (
    <div className="sp-page">
      {/* 1. Compact Header Action Bar (Navbar already displays title) */}
      <header className="sp-header">
        <button
          type="button"
          className="sp-back-btn"
          onClick={() => navigate("/students")}
          aria-label="Back to Student Registry"
        >
          <ArrowLeft size={17} />
        </button>

        <div className="sp-header-actions" ref={menuRef}>
          <button
            type="button"
            className="sp-btn sp-btn--soft sp-action-grow"
            onClick={() =>
              navigate(`/students/${personalDetails.studentId || studentId}/idcard`)
            }
          >
            <Contact2 size={15} />
            <span className="sp-label-desktop">Download ID Card</span>
            <span className="sp-label-mobile">ID Card</span>
          </button>
          <button
            type="button"
            className="sp-btn sp-btn--primary sp-action-grow"
            onClick={() => navigate(`/students/edit/${dbId}`)}
          >
            <Edit2 size={15} />
            <span>Edit Profile</span>
          </button>
          <button
            type="button"
            className="sp-btn sp-btn--soft sp-btn--icon"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="More actions"
          >
            <MoreVertical size={16} />
          </button>

          {menuOpen && (
            <div className="sp-menu">
              <button
                type="button"
                className="sp-menu-item"
                onClick={() => {
                  setMenuOpen(false);
                  navigate(`/students/${personalDetails.studentId || studentId}/idcard`);
                }}
              >
                <Printer size={14} /> Print ID Card
              </button>
              <button
                type="button"
                className="sp-menu-item"
                onClick={() => {
                  setMenuOpen(false);
                  navigate("/fees");
                }}
              >
                <Wallet size={14} /> Go to Fee Collection
              </button>
              <button
                type="button"
                className="sp-menu-item"
                onClick={() => {
                  setMenuOpen(false);
                  navigate("/students");
                }}
              >
                <ArrowLeft size={14} /> Back to Directory
              </button>
            </div>
          )}
        </div>
      </header>

      {/* 2. Deep Navy Student Hero Card */}
      <section className="sp-hero">
        <div className="sp-hero-pattern" aria-hidden="true" />
        <div className="sp-hero-glow" aria-hidden="true" />

        {/* Mobile Top Row: School name + Status badge */}
        <div className="sp-hero-top-mobile">
          <span className="sp-hero-school">Sorabyte Public School</span>
          <span className={`sp-hero-status ${isActive ? "sp-hero-status--active" : "sp-hero-status--inactive"}`}>
            {personalDetails?.status || "Active"}
          </span>
        </div>

        <div className="sp-hero-main">
          <div className="sp-hero-identity">
            <div className="sp-hero-avatar">
              {photoUrl ? (
                <img
                  src={photoUrl}
                  alt={studentDisplayName}
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setFailedPhotoUrls((prev) =>
                      prev.includes(photoUrl) ? prev : [...prev, photoUrl],
                    )
                  }
                />
              ) : (
                <span>{initials}</span>
              )}
            </div>

            <div className="sp-hero-info">
              <span className="sp-hero-school sp-hero-school--desktop">
                Sorabyte Public School · Session {academicDetails?.session || "2026–2027"}
              </span>
              <h2 className="sp-hero-name">{studentDisplayName}</h2>
              <p className="sp-hero-class">
                Class {academicDetails?.className || "N/A"} • Section {academicDetails?.section || "A"}
              </p>
              <span className="sp-hero-session-mobile">
                Session {academicDetails?.session || "2026–2027"}
              </span>

              <div className="sp-hero-meta-grid sp-hero-meta-grid--desktop">
                <div>
                  <span className="sp-hero-meta-label">Roll No</span>
                  <span className="sp-hero-meta-val sp-mono">
                    {personalDetails?.rollNumber || "N/A"}
                  </span>
                </div>
                <div>
                  <span className="sp-hero-meta-label">Admission No</span>
                  <span className="sp-hero-meta-val sp-mono">
                    {personalDetails?.admissionNumber || "N/A"}
                  </span>
                </div>
                <div>
                  <span className="sp-hero-meta-label">Class Teacher</span>
                  <span className="sp-hero-meta-val">
                    {academicDetails?.classTeacherName || latestExam?.classTeacherName || "N/A"}
                  </span>
                </div>
                <div>
                  <span className="sp-hero-meta-label">Aadhaar</span>
                  <span className="sp-hero-meta-val sp-mono">
                    {aadhaarRaw ? (showAadhaar ? formatAadhaarFull(aadhaarRaw) : maskAadhaar(aadhaarRaw)) : "N/A"}
                    {aadhaarRaw && (
                      <button
                        type="button"
                        onClick={() => setShowAadhaar((v) => !v)}
                        title={showAadhaar ? "Hide Aadhaar" : "Reveal Aadhaar"}
                        style={{ border: "none", background: "transparent", color: "#a5b4fc", cursor: "pointer", padding: 0, display: "inline-flex" }}
                      >
                        {showAadhaar ? <EyeOff size={13} /> : <Eye size={13} />}
                      </button>
                    )}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="sp-hero-badges sp-hero-badges--desktop">
            {houseName && (
              <span className="sp-hero-status" style={{ background: "rgba(251,113,133,0.18)", color: "#fda4af" }}>
                <Flame size={12} /> {houseName}
              </span>
            )}
            <span className={`sp-hero-status ${isActive ? "sp-hero-status--active" : "sp-hero-status--inactive"}`}>
              {personalDetails?.status || "Active"}
            </span>
          </div>
        </div>

        {/* Mobile Compact 2-Column Detail Grid */}
        <div className="sp-hero-meta-mobile">
          <div className="sp-hero-meta-cell">
            <span className="sp-hero-meta-label">Roll No</span>
            <span className="sp-hero-meta-val sp-mono">
              {personalDetails?.rollNumber || "N/A"}
            </span>
          </div>
          <div className="sp-hero-meta-cell">
            <span className="sp-hero-meta-label">Admission No</span>
            <span className="sp-hero-meta-val sp-mono">
              {personalDetails?.admissionNumber || "N/A"}
            </span>
          </div>
          <div className="sp-hero-meta-cell">
            <span className="sp-hero-meta-label">Class Teacher</span>
            <span className="sp-hero-meta-val">
              {cleanDisplayValue(academicDetails?.classTeacherName || latestExam?.classTeacherName)}
            </span>
          </div>
          <div className="sp-hero-meta-cell">
            <span className="sp-hero-meta-label">Aadhaar</span>
            <span className="sp-hero-meta-val sp-mono">
              {aadhaarRaw ? (showAadhaar ? formatAadhaarFull(aadhaarRaw) : maskAadhaar(aadhaarRaw)) : "Not provided"}
              {aadhaarRaw && (
                <button
                  type="button"
                  onClick={() => setShowAadhaar((v) => !v)}
                  title={showAadhaar ? "Hide Aadhaar" : "Reveal Aadhaar"}
                  style={{ border: "none", background: "transparent", color: "#a5b4fc", cursor: "pointer", padding: 0, display: "inline-flex" }}
                >
                  {showAadhaar ? <EyeOff size={13} /> : <Eye size={13} />}
                </button>
              )}
            </span>
          </div>
        </div>

        <div className="sp-hero-bottom">
          <div className="sp-hero-id-chip">
            <ShieldCheck size={14} style={{ color: "#6ee7b7" }} />
            <span>ID · {personalDetails?.studentId || "PENDING"}</span>
          </div>

          {activeQrUrl ? (
            <div className="sp-hero-qr-mini">
              <span>Verified ID QR</span>
              <img src={activeQrUrl} alt="Student Verification QR" />
            </div>
          ) : (
            <span style={{ fontSize: 11, color: "rgba(224,231,255,0.68)", fontWeight: 600 }}>
              ID QR not issued yet
            </span>
          )}
        </div>
      </section>

      {/* 3. Four Summary KPI Cards */}
      <section className="sp-kpi-grid">
        {/* Overall Grade */}
        <div className="sp-kpi-card">
          <div className="sp-kpi-top">
            <span className="sp-kpi-label">Overall Grade</span>
            <span className="sp-kpi-icon sp-kpi-icon--indigo">
              <Award size={17} />
            </span>
          </div>
          <h3 className="sp-kpi-val">
            {historyLoading ? "…" : latestExam?.grade || "N/A"}
          </h3>
          <div className="sp-kpi-foot">
            <span className="sp-kpi-sub">
              {latestExam?.percentage !== undefined
                ? `${latestExam.percentage}% aggregate`
                : "Not evaluated yet"}
            </span>
            <span className={`sp-pill ${latestExam?.grade ? "sp-pill--green" : "sp-pill--neutral"}`}>
              {latestExam?.examName || "No exam"}
            </span>
          </div>
        </div>

        {/* Attendance */}
        <div className="sp-kpi-card">
          <div className="sp-kpi-top">
            <span className="sp-kpi-label">Attendance</span>
            <span className="sp-kpi-icon sp-kpi-icon--green">
              <CalendarCheck2 size={17} />
            </span>
          </div>
          <h3 className="sp-kpi-val">
            {attLoading
              ? "…"
              : attendanceStats.percentage !== null
                ? `${attendanceStats.percentage}%`
                : "N/A"}
          </h3>
          <div className="sp-kpi-foot">
            <span className="sp-kpi-sub">
              {attendanceStats.hasData
                ? `${attendanceStats.present} present / ${attendanceStats.evaluatedDays} days`
                : "No records marked"}
            </span>
            {attendanceStats.percentage !== null && (
              <span
                className={`sp-pill ${
                  attendanceStats.percentage >= 75 ? "sp-pill--green" : "sp-pill--amber"
                }`}
              >
                {attendanceStats.percentage >= 75 ? "On Track" : "Low"}
              </span>
            )}
          </div>
        </div>

        {/* Class Rank */}
        <div className="sp-kpi-card">
          <div className="sp-kpi-top">
            <span className="sp-kpi-label">Class Rank</span>
            <span className="sp-kpi-icon sp-kpi-icon--amber">
              <Trophy size={17} />
            </span>
          </div>
          <h3 className="sp-kpi-val">
            {historyLoading
              ? "…"
              : primaryRankedExam?.rank
                ? `#${primaryRankedExam.rank}`
                : student?.classRank || "N/A"}
          </h3>
          <div className="sp-kpi-foot">
            <span className="sp-kpi-sub">
              {primaryRankedExam?.rank
                ? `of ${primaryRankedExam.totalStudentsInExam} students · ${formatExamTypeLabel(primaryRankedExam.examType)}`
                : "No ranked exam yet"}
            </span>
            <span
              className={`sp-pill ${
                primaryRankedExam?.rank && primaryRankedExam.rank <= 3
                  ? "sp-pill--amber"
                  : primaryRankedExam?.rank
                    ? "sp-pill--indigo"
                    : "sp-pill--neutral"
              }`}
            >
              {primaryRankedExam?.rank && primaryRankedExam.rank <= 3
                ? "Top 3"
                : primaryRankedExam?.rank
                  ? "Ranked"
                  : "Pending"}
            </span>
          </div>
        </div>

        {/* Fee Status */}
        <div className="sp-kpi-card">
          <div className="sp-kpi-top">
            <span className="sp-kpi-label">Fee Status</span>
            <span
              className={`sp-kpi-icon ${
                !hasFeeLedger
                  ? "sp-kpi-icon--indigo"
                  : pendingFeeAmount === 0
                    ? "sp-kpi-icon--green"
                    : "sp-kpi-icon--red"
              }`}
            >
              <IndianRupee size={17} />
            </span>
          </div>
          <h3
            className="sp-kpi-val"
            style={{
              color: !hasFeeLedger
                ? "var(--text-primary)"
                : pendingFeeAmount === 0
                  ? "var(--green-solid)"
                  : "var(--red-solid)",
            }}
          >
            {!hasFeeLedger
              ? "N/A"
              : pendingFeeAmount === 0
                ? "Paid"
                : formatToINR(pendingFeeAmount)}
          </h3>
          <div className="sp-kpi-foot">
            <span className="sp-kpi-sub">
              {hasFeeLedger
                ? `Paid ${formatToINR(feeSummary.totalPaid || 0)}`
                : "No ledger yet"}
            </span>
            <span
              className={`sp-pill ${
                !hasFeeLedger
                  ? "sp-pill--neutral"
                  : pendingFeeAmount === 0
                    ? "sp-pill--green"
                    : "sp-pill--red"
              }`}
            >
              {!hasFeeLedger ? "No Ledger" : pendingFeeAmount === 0 ? "Cleared" : "Dues Pending"}
            </span>
          </div>
        </div>
      </section>

      {/* 4. Horizontal Tab Navigation */}
      <nav className="sp-tabs-bar" aria-label="Student profile sections">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`sp-tab-btn ${activeTab === t.id ? "is-active" : ""}`}
            >
              <Icon size={15} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </nav>

      {/* 5. TAB: OVERVIEW (8 / 4 12-Col Grid) */}
      {activeTab === "overview" && (
        <div className="sp-overview-grid">
          {/* LEFT — 8 Cols */}
          <div className="sp-col-8">
            {/* Performance Trend */}
            <section className="sp-card sp-order-1">
              <div className="sp-card-head">
                <div>
                  <h3>Performance Trend</h3>
                  <p>Published examination percentages across academic sessions</p>
                </div>
                <span className="sp-pill sp-pill--indigo">
                  {academicDetails?.session || "2026–2027"}
                </span>
              </div>

              {academicHistory.length > 0 ? (
                <div className="sp-chart-area">
                  {academicHistory
                    .slice(0, 6)
                    .reverse()
                    .map((item) => (
                      <div key={item.examId} className="sp-bar-col">
                        <span className="sp-bar-val">{item.percentage}%</span>
                        <div
                          className="sp-bar-fill"
                          style={{ height: `${Math.max(8, Math.min(100, Number(item.percentage) || 0))}%` }}
                          title={`${item.examName}: ${item.percentage}% (${item.grade})`}
                        />
                        <span className="sp-bar-label">{item.examName}</span>
                      </div>
                    ))}
                </div>
              ) : (
                <div className="sp-empty sp-empty--compact">
                  <Award size={22} />
                  <h4>No Published Exam Results Yet</h4>
                  <p>Trends appear automatically once term marks are recorded.</p>
                </div>
              )}
            </section>

            {/* Parent & Guardian Details */}
            <section className="sp-card sp-order-3">
              <div className="sp-card-head">
                <div>
                  <h3>Parent &amp; Guardian Details</h3>
                  <p>Primary contacts and residential details on record</p>
                </div>
              </div>

              <div className="sp-info-grid">
                <div className="sp-info-box">
                  <span className="sp-info-label">Father&apos;s Name</span>
                  <span className="sp-info-val">{cleanDisplayValue(contactDetails?.fatherName)}</span>
                </div>
                <div className="sp-info-box">
                  <span className="sp-info-label">Mother&apos;s Name</span>
                  <span className="sp-info-val">{cleanDisplayValue(contactDetails?.motherName)}</span>
                </div>
                <div className="sp-info-box">
                  <span className="sp-info-label">Primary Contact</span>
                  <span className="sp-info-val sp-mono">
                    {cleanDisplayValue(contactDetails?.emergencyContact || contactDetails?.phone)}
                  </span>
                </div>
                <div className="sp-info-box">
                  <span className="sp-info-label">Parent Email</span>
                  <span className="sp-info-val" style={{ color: emailDisplay === "Not provided" ? "var(--text-muted)" : "var(--accent-indigo)" }}>
                    {emailDisplay}
                  </span>
                </div>
                <div className="sp-info-box sp-info-box--full">
                  <span className="sp-info-label">Residential Address</span>
                  <span className="sp-info-val">{cleanDisplayValue(contactDetails?.address)}</span>
                </div>
              </div>
            </section>

            {/* Co-curricular Activities */}
            <section className="sp-card sp-order-5">
              <div className="sp-card-head">
                <div>
                  <h3>Co-curricular Activities</h3>
                  <p>Sports, clubs, achievements, and awards</p>
                </div>
              </div>

              {activities.length > 0 ? (
                <div className="sp-info-grid">
                  {activities.map((act, idx) => (
                    <div key={idx} className="sp-info-box">
                      <span className="sp-info-label">{act.category || "Activity"}</span>
                      <span className="sp-info-val">{act.title || act.name}</span>
                      {act.description && (
                        <p style={{ margin: "4px 0 0", fontSize: 11.5, color: "var(--text-muted)" }}>
                          {act.description}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="sp-empty">
                  <Trophy size={26} />
                  <h4>No Activities Recorded</h4>
                  <p>Sports, clubs, and achievement records will display here when added.</p>
                </div>
              )}
            </section>
          </div>

          {/* RIGHT — 4 Cols */}
          <div className="sp-col-4">
            {/* Attendance Snapshot */}
            <section className="sp-card sp-order-2">
              <div className="sp-card-head">
                <div>
                  <h3>Attendance Snapshot</h3>
                  <p>Holidays excluded from calculation</p>
                </div>
                <div
                  className={`sp-att-ring ${
                    attendanceStats.percentage === null
                      ? "sp-att-ring--na"
                      : attendanceStats.percentage < 75
                        ? "sp-att-ring--warn"
                        : ""
                  }`}
                >
                  {attendanceStats.percentage !== null ? `${attendanceStats.percentage}%` : "N/A"}
                </div>
              </div>

              <div className="sp-att-mini-grid">
                <div className="sp-att-mini-box">
                  <span className="sp-att-mini-num" style={{ color: "var(--green-solid)" }}>
                    {attendanceStats.hasData ? attendanceStats.present : "—"}
                  </span>
                  <span className="sp-att-mini-lbl">Present</span>
                </div>
                <div className="sp-att-mini-box">
                  <span className="sp-att-mini-num" style={{ color: "var(--red-solid)" }}>
                    {attendanceStats.hasData ? attendanceStats.absent : "—"}
                  </span>
                  <span className="sp-att-mini-lbl">Absent</span>
                </div>
                <div className="sp-att-mini-box">
                  <span className="sp-att-mini-num" style={{ color: "var(--accent-indigo)" }}>
                    {attendanceStats.hasData ? attendanceStats.leave : "—"}
                  </span>
                  <span className="sp-att-mini-lbl">Leave</span>
                </div>
                <div className="sp-att-mini-box">
                  <span className="sp-att-mini-num" style={{ color: "var(--amber-solid)" }}>
                    {attendanceStats.hasData ? attendanceStats.late : "—"}
                  </span>
                  <span className="sp-att-mini-lbl">Late</span>
                </div>
              </div>

              {recent14Records.length >= 2 ? (
                <div className="sp-heatmap">
                  {recent14Records.map((rec, idx) => {
                    const st = rec?.status || "";
                    const cls =
                      st === "Absent"
                        ? "sp-heat--absent"
                        : st === "Late" || st === "Half Day"
                          ? "sp-heat--late"
                          : st === "Leave" || st === "Excused"
                            ? "sp-heat--leave"
                            : "sp-heat--present";
                    const letter = st ? st[0].toUpperCase() : "—";
                    return (
                      <div
                        key={rec?._id || idx}
                        className={`sp-heat-cell ${cls}`}
                        title={`${formatDateShort(rec?.date)} — ${st}`}
                      >
                        {letter}
                      </div>
                    );
                  })}
                </div>
              ) : !attendanceStats.hasData ? (
                <div className="sp-empty sp-empty--compact">
                  <p>No attendance records marked for this session yet.</p>
                </div>
              ) : null}
            </section>

            {/* Personal Details */}
            <section className="sp-card sp-order-4">
              <div className="sp-card-head">
                <div>
                  <h3>Personal Details</h3>
                  <p>As per official admission records</p>
                </div>
              </div>

              <div className="sp-info-grid">
                <div className="sp-info-box">
                  <span className="sp-info-label">Date of Birth</span>
                  <span className="sp-info-val">
                    {formatDateShort(personalDetails?.dob)}
                    {ageText ? ` (${ageText})` : ""}
                  </span>
                </div>
                <div className="sp-info-box">
                  <span className="sp-info-label">Gender</span>
                  <span className="sp-info-val">{cleanDisplayValue(personalDetails?.gender)}</span>
                </div>
                <div className="sp-info-box">
                  <span className="sp-info-label">Blood Group</span>
                  <span className="sp-info-val">{cleanDisplayValue(personalDetails?.bloodGroup)}</span>
                </div>
                <div className="sp-info-box">
                  <span className="sp-info-label">Category</span>
                  <span className="sp-info-val">{cleanDisplayValue(personalDetails?.cast || rawStudent?.cast)}</span>
                </div>
                <div className="sp-info-box sp-info-box--full">
                  <span className="sp-info-label">Aadhaar (Masked)</span>
                  <span className="sp-info-val sp-mono">
                    {aadhaarRaw ? (showAadhaar ? formatAadhaarFull(aadhaarRaw) : maskAadhaar(aadhaarRaw)) : "Not provided"}
                    {aadhaarRaw && (
                      <button
                        type="button"
                        className="sp-reveal-btn"
                        onClick={() => setShowAadhaar((v) => !v)}
                        title={showAadhaar ? "Hide Aadhaar" : "Show full Aadhaar"}
                      >
                        {showAadhaar ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    )}
                  </span>
                </div>
              </div>
            </section>

            {/* Quick Information */}
            <section className="sp-card sp-order-6">
              <div className="sp-card-head">
                <div>
                  <h3>Quick Information</h3>
                  <p>Admission &amp; transport snapshot</p>
                </div>
              </div>

              <div className="sp-info-grid">
                <div className="sp-info-box">
                  <span className="sp-info-label">Admission Date</span>
                  <span className="sp-info-val">{formatDateShort(personalDetails?.admissionDate)}</span>
                </div>
                <div className="sp-info-box">
                  <span className="sp-info-label">Transport</span>
                  <span className="sp-info-val">
                    <Bus size={13} /> {personalDetails?.transportMode || "Private"}
                  </span>
                </div>
                <div className="sp-info-box">
                  <span className="sp-info-label">Fee Discount</span>
                  <span className="sp-info-val">
                    {Number(personalDetails?.discountPercentage || 0)}%
                  </span>
                </div>
                <div className="sp-info-box">
                  <span className="sp-info-label">Previous School</span>
                  <span className="sp-info-val">
                    {cleanDisplayValue(personalDetails?.previousSchool)}
                  </span>
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* 6. TAB: ACADEMIC RECORD (100% Dynamic: Monthly, Half-Yearly, Annual + Class Rank) */}
      {activeTab === "academic" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Dynamic Summary KPIs */}
          <div className="sp-fee-kpis">
            <div className="sp-kpi-card">
              <div className="sp-kpi-top">
                <span className="sp-kpi-label">Exams Appeared</span>
                <span className="sp-kpi-icon sp-kpi-icon--indigo">
                  <GraduationCap size={16} />
                </span>
              </div>
              <h3 className="sp-kpi-val">{academicStats.count}</h3>
              <span className="sp-kpi-sub">
                Monthly: {examTypeCounts.MONTHLY} · Half-Yearly: {examTypeCounts.HALF_YEARLY} · Annual: {examTypeCounts.ANNUAL}
              </span>
            </div>

            <div className="sp-kpi-card">
              <div className="sp-kpi-top">
                <span className="sp-kpi-label">Average Score</span>
                <span className="sp-kpi-icon sp-kpi-icon--green">
                  <TrendingUp size={16} />
                </span>
              </div>
              <h3 className="sp-kpi-val">
                {academicStats.avgPct !== null ? `${academicStats.avgPct}%` : "N/A"}
              </h3>
              <span className="sp-kpi-sub">Across filtered exams</span>
            </div>

            <div className="sp-kpi-card">
              <div className="sp-kpi-top">
                <span className="sp-kpi-label">Best Score</span>
                <span className="sp-kpi-icon sp-kpi-icon--indigo">
                  <Award size={16} />
                </span>
              </div>
              <h3 className="sp-kpi-val">
                {academicStats.bestPct !== null ? `${academicStats.bestPct}%` : "N/A"}
              </h3>
              <span className="sp-kpi-sub">
                {academicStats.bestExamName || "No exams yet"}
              </span>
            </div>

            <div className="sp-kpi-card">
              <div className="sp-kpi-top">
                <span className="sp-kpi-label">Latest Class Rank</span>
                <span className="sp-kpi-icon sp-kpi-icon--amber">
                  <Trophy size={16} />
                </span>
              </div>
              <h3 className="sp-kpi-val">
                {primaryRankedExam?.rank ? `#${primaryRankedExam.rank}` : "N/A"}
              </h3>
              <span className="sp-kpi-sub">
                {primaryRankedExam?.rank
                  ? `Out of ${primaryRankedExam.totalStudentsInExam} students`
                  : "Not ranked yet"}
              </span>
            </div>
          </div>

          <section className="sp-card">
            <div className="sp-card-head">
              <div>
                <h3>Examination History &amp; Marksheets</h3>
                <p>View subject-wise marks, real class rank, and download PDF report cards for all exams</p>
              </div>
              {filteredHistory.length > 0 && (
                <button
                  type="button"
                  className="sp-btn sp-btn--soft sp-btn--sm"
                  onClick={handleExportAcademicCsv}
                >
                  <FileSpreadsheet size={13} /> Export CSV
                </button>
              )}
            </div>

            {/* Dynamic Exam Type + Session Filter Row */}
            <div className="sp-filter-row">
              <div className="sp-filter-group">
                {[
                  { key: "ALL", label: `All (${examTypeCounts.ALL})` },
                  { key: "MONTHLY", label: `Monthly (${examTypeCounts.MONTHLY})` },
                  { key: "HALF_YEARLY", label: `Half-Yearly (${examTypeCounts.HALF_YEARLY})` },
                  { key: "ANNUAL", label: `Annual (${examTypeCounts.ANNUAL})` },
                ].map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    className={`sp-btn sp-btn--sm ${selectedExamType === opt.key ? "sp-btn--primary" : "sp-btn--soft"}`}
                    onClick={() => setSelectedExamType(opt.key)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {examSessions.length > 0 && (
                <div className="sp-filter-group">
                  <button
                    type="button"
                    className={`sp-btn sp-btn--sm ${selectedSession === "ALL" ? "sp-btn--primary" : "sp-btn--soft"}`}
                    onClick={() => setSelectedSession("ALL")}
                  >
                    All Sessions
                  </button>
                  {examSessions.map((sess) => (
                    <button
                      key={sess}
                      type="button"
                      className={`sp-btn sp-btn--sm ${selectedSession === sess ? "sp-btn--primary" : "sp-btn--soft"}`}
                      onClick={() => setSelectedSession(sess)}
                    >
                      {sess}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {historyLoading ? (
              <div className="sp-empty"><p>Loading exam records &amp; class ranks…</p></div>
            ) : filteredHistory.length > 0 ? (
              <div className="sp-table-wrap">
                <table className="sp-table">
                  <thead>
                    <tr>
                      <th>Exam Name</th>
                      <th>Type</th>
                      <th>Session</th>
                      <th>Marks</th>
                      <th>%</th>
                      <th>Grade</th>
                      <th>Class Rank</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredHistory.map((item) => (
                      <tr key={item.examId}>
                        <td style={{ fontWeight: 700 }}>{item.examName}</td>
                        <td>
                          <span className={`sp-pill ${getExamTypePillCls(item.examType)}`}>
                            {formatExamTypeLabel(item.examType)}
                          </span>
                        </td>
                        <td className="sp-mono">{item.academicSession || "—"}</td>
                        <td className="sp-mono" style={{ fontWeight: 700 }}>
                          {item.totalMaxMarks > 0
                            ? `${item.totalObtained} / ${item.totalMaxMarks}`
                            : "—"}
                        </td>
                        <td style={{ fontWeight: 800, color: "var(--accent-indigo)" }}>
                          {item.percentage}%
                        </td>
                        <td>
                          <span className="sp-pill sp-pill--indigo">{item.grade || "—"}</span>
                        </td>
                        <td>
                          {item.rank ? (
                            <span className="sp-rank-chip">
                              <Trophy size={11} /> #{item.rank} of {item.totalStudentsInExam}
                            </span>
                          ) : (
                            <span style={{ color: "var(--text-muted)", fontSize: 12 }}>N/A</span>
                          )}
                        </td>
                        <td>
                          <div style={{ display: "flex", flexDirection: "column", gap: 3, alignItems: "flex-start" }}>
                            <span
                              className={`sp-pill ${
                                String(item.resultStatus || "").toLowerCase().includes("pass")
                                  ? "sp-pill--green"
                                  : String(item.resultStatus || "").toLowerCase().includes("fail")
                                    ? "sp-pill--red"
                                    : "sp-pill--amber"
                              }`}
                            >
                              {item.resultStatus || "Evaluated"}
                            </span>
                            {!item.isPublished && (
                              <span style={{ fontSize: 9.5, color: "var(--text-muted)", fontWeight: 700 }}>
                                {item.examStatus}
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          <div style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                            <button
                              type="button"
                              className="sp-btn sp-btn--soft sp-btn--sm"
                              onClick={() => setMarksheetModalExam(item)}
                            >
                              <Eye size={13} /> Marks
                            </button>
                            <button
                              type="button"
                              disabled={downloadingExamId === item.examId}
                              className="sp-btn sp-btn--primary sp-btn--sm"
                              onClick={() => handleDownloadMarksheet(item.examId, item.examName)}
                            >
                              <Download size={13} />
                              {downloadingExamId === item.examId ? "…" : "PDF"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="sp-empty">
                <GraduationCap size={32} />
                <h4>No Matching Exam Records Found</h4>
                <p>
                  {academicHistory.length > 0
                    ? "Try switching exam type or session filter to see all exams."
                    : "Once Monthly, Half-Yearly, or Annual exam marks are entered for this student, they will appear automatically here."}
                </p>
              </div>
            )}
          </section>
        </div>
      )}

      {/* 7. TAB: ATTENDANCE (Calendar + Summary + History) */}
      {activeTab === "attendance" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <section className="sp-card">
            <div className="sp-card-head">
              <div>
                <h3>Monthly Attendance Calendar</h3>
                <p>
                  {calendarData.mPct !== null
                    ? `${calendarData.mPct}% this month · P: ${calendarData.mPresent} · A: ${calendarData.mAbsent} · L: ${calendarData.mLate} · Leave: ${calendarData.mLeave}`
                    : "No attendance recorded for this month"}
                </p>
              </div>
              <div className="sp-cal-controls">
                <button
                  type="button"
                  className="sp-cal-nav-btn"
                  aria-label="Previous month"
                  onClick={() =>
                    setCalMonth((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1))
                  }
                >
                  <ChevronLeft size={15} />
                </button>
                <span style={{ fontSize: 12.5, fontWeight: 800, minWidth: 118, textAlign: "center" }}>
                  {calMonth.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}
                </span>
                <button
                  type="button"
                  className="sp-cal-nav-btn"
                  aria-label="Next month"
                  onClick={() =>
                    setCalMonth((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1))
                  }
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            </div>

            <div className="sp-cal-grid">
              {WEEKDAYS.map((wd) => (
                <div key={wd} className="sp-cal-weekday">{wd}</div>
              ))}
              {calendarData.cells.map((cell, idx) => {
                if (!cell) return <div key={`b-${idx}`} className="sp-cal-day sp-cal-day--blank" />;
                const dotColor =
                  cell.status === "Present"
                    ? "var(--green-solid)"
                    : cell.status === "Absent"
                      ? "var(--red-solid)"
                      : cell.status === "Late" || cell.status === "Half Day"
                        ? "var(--amber-solid)"
                        : cell.status === "Leave" || cell.status === "Excused"
                          ? "var(--accent-indigo)"
                          : "";
                return (
                  <div
                    key={cell.key}
                    className={`sp-cal-day ${cell.isSunday ? "sp-cal-day--sunday" : ""}`}
                    title={cell.status ? `${cell.key}: ${cell.status}${cell.remarks ? ` (${cell.remarks})` : ""}` : cell.key}
                  >
                    <span>{cell.day}</span>
                    {dotColor && (
                      <span className="sp-cal-dot" style={{ background: dotColor }} />
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="sp-card">
            <div className="sp-card-head">
              <div>
                <h3>Attendance History Log</h3>
                <p>Daily attendance records on file</p>
              </div>
            </div>

            {attendanceRecords.length > 0 ? (
              <div className="sp-table-wrap">
                <table className="sp-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Status</th>
                      <th>Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {attendanceRecords.slice().reverse().map((rec, idx) => {
                      const st = rec?.status || "N/A";
                      const pillCls =
                        st === "Present"
                          ? "sp-pill--green"
                          : st === "Absent"
                            ? "sp-pill--red"
                            : st === "Late" || st === "Half Day"
                              ? "sp-pill--amber"
                              : "sp-pill--indigo";
                      return (
                        <tr key={rec?._id || idx}>
                          <td className="sp-mono">{formatDateShort(rec?.date)}</td>
                          <td><span className={`sp-pill ${pillCls}`}>{st}</span></td>
                          <td>{rec?.remarks || "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="sp-empty">
                <CalendarDays size={28} />
                <h4>No Attendance History Found</h4>
                <p>Marked attendance entries will appear here once recorded.</p>
              </div>
            )}
          </section>
        </div>
      )}

      {/* 8. TAB: DOCUMENTS */}
      {activeTab === "documents" && (
        <div className="sp-docs-grid">
          {/* Student ID Card quick access */}
          <div className="sp-doc-card">
            <div className="sp-doc-head">
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span className="sp-doc-icon sp-doc-icon--ok">
                  <Contact2 size={18} />
                </span>
                <div>
                  <h4 style={{ margin: 0, fontSize: 13.5, fontWeight: 800 }}>Student ID Card</h4>
                  <p style={{ margin: "2px 0 0", fontSize: 11, color: "var(--text-muted)" }}>
                    Printable CR80 Card
                  </p>
                </div>
              </div>
              <span className="sp-pill sp-pill--indigo">Ready</span>
            </div>
            <div className="sp-info-box">
              <span className="sp-info-label">Card Identifier</span>
              <span className="sp-info-val sp-mono">
                {personalDetails?.studentId || "PENDING"}
              </span>
            </div>
            <button
              type="button"
              className="sp-btn sp-btn--primary sp-btn--sm"
              onClick={() => navigate(`/students/${personalDetails.studentId || studentId}/idcard`)}
            >
              <Eye size={13} /> Preview / Download ID Card
            </button>
          </div>

          {standardDocs.map((docDef) => {
            const docData = documentMap.get(docDef.key);
            const rawNum =
              docData?.docNo ||
              (docDef.key === "AADHAAR" ? aadhaarRaw : "");
            const hasNum = Boolean(rawNum && rawNum !== "N/A" && rawNum !== "Unknown");
            const hasFile = Boolean(docData?.url);
            const isSubmitted = hasNum || hasFile;
            const fileUrl = hasFile
              ? docData.url.startsWith("http")
                ? docData.url
                : `${apiHost}${docData.url}`
              : "";

            return (
              <div key={docDef.key} className="sp-doc-card">
                <div className="sp-doc-head">
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span className={`sp-doc-icon ${isSubmitted ? "sp-doc-icon--ok" : "sp-doc-icon--muted"}`}>
                      <FileText size={18} />
                    </span>
                    <div>
                      <h4 style={{ margin: 0, fontSize: 13.5, fontWeight: 800 }}>{docDef.title}</h4>
                      <p style={{ margin: "2px 0 0", fontSize: 11, color: "var(--text-muted)" }}>
                        {docDef.subtitle}
                      </p>
                    </div>
                  </div>
                  <span className={`sp-pill ${isSubmitted ? "sp-pill--green" : "sp-pill--neutral"}`}>
                    {isSubmitted ? "Submitted" : "Pending"}
                  </span>
                </div>

                <div className="sp-info-box">
                  <span className="sp-info-label">Document Number</span>
                  <span className="sp-info-val sp-mono">
                    {hasNum
                      ? docDef.key === "AADHAAR"
                        ? showAadhaar
                          ? formatAadhaarFull(rawNum)
                          : maskAadhaar(rawNum)
                        : rawNum
                      : "Not recorded"}
                    {docDef.key === "AADHAAR" && hasNum && (
                      <button
                        type="button"
                        className="sp-reveal-btn"
                        onClick={() => setShowAadhaar((v) => !v)}
                        title={showAadhaar ? "Hide Aadhaar" : "Reveal Aadhaar"}
                      >
                        {showAadhaar ? <EyeOff size={13} /> : <Eye size={13} />}
                      </button>
                    )}
                  </span>
                </div>

                {fileUrl ? (
                  <a
                    href={fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="sp-btn sp-btn--soft sp-btn--sm"
                    style={{ textDecoration: "none" }}
                  >
                    <Eye size={13} /> View Uploaded File
                  </a>
                ) : (
                  <span style={{ fontSize: 11.5, color: "var(--text-muted)", fontStyle: "italic" }}>
                    No file attachment uploaded yet.
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 9. TAB: FEES */}
      {activeTab === "fees" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="sp-fee-kpis">
            <div className="sp-kpi-card">
              <span className="sp-kpi-label">Total Applicable Fees</span>
              <h3 className="sp-kpi-val">
                {hasFeeLedger ? formatToINR(feeSummary.totalFee || 0) : "N/A"}
              </h3>
              <span className="sp-kpi-sub">Session {feeSummary.academicYear || academicDetails?.session || "2026–2027"}</span>
            </div>
            <div className="sp-kpi-card">
              <span className="sp-kpi-label">Paid Amount</span>
              <h3 className="sp-kpi-val" style={{ color: "var(--green-solid)" }}>
                {hasFeeLedger ? formatToINR(feeSummary.totalPaid || 0) : "N/A"}
              </h3>
              <span className="sp-kpi-sub">Cleared to date</span>
            </div>
            <div className="sp-kpi-card">
              <span className="sp-kpi-label">Pending Amount</span>
              <h3
                className="sp-kpi-val"
                style={{
                  color: !hasFeeLedger
                    ? "var(--text-primary)"
                    : pendingFeeAmount > 0
                      ? "var(--red-solid)"
                      : "var(--green-solid)",
                }}
              >
                {hasFeeLedger ? formatToINR(pendingFeeAmount) : "N/A"}
              </h3>
              <span className="sp-kpi-sub">
                {hasFeeLedger ? (pendingFeeAmount > 0 ? "Action required" : "No dues") : "No ledger"}
              </span>
            </div>
            <div className="sp-kpi-card">
              <span className="sp-kpi-label">Admission Discount</span>
              <h3 className="sp-kpi-val">
                {Number(personalDetails?.discountPercentage || 0)}%
              </h3>
              <span className="sp-kpi-sub">
                {Number(personalDetails?.discountPercentage || 0) === 100
                  ? "100% Fee Waiver"
                  : "Applied on tuition"}
              </span>
            </div>
          </div>

          <section className="sp-card">
            <div className="sp-card-head">
              <div>
                <h3>Monthly Fee Ledger</h3>
                <p>Live fee schedule &amp; payment status from the finance ledger</p>
              </div>
              <button
                type="button"
                className="sp-btn sp-btn--primary sp-btn--sm"
                onClick={() => navigate("/fees")}
              >
                <Wallet size={13} /> Open Fee Collection
              </button>
            </div>

            {monthlyFees.length > 0 ? (
              <div className="sp-table-wrap">
                <table className="sp-table">
                  <thead>
                    <tr>
                      <th>Month</th>
                      <th>Tuition</th>
                      <th>Transport</th>
                      <th>Paid</th>
                      <th>Pending</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monthlyFees.map((m, idx) => {
                      const tuition = Number(m.amount || 0);
                      const transport = Number(m.transportFee || 0);
                      const paid = Number(m.paidAmount || 0) + Number(m.transportPaidAmount || 0);
                      const pending = Math.max(0, tuition + transport - paid);
                      const pill = getFeeStatusPill(m.status);
                      return (
                        <tr key={m.month || idx}>
                          <td style={{ fontWeight: 700 }}>{m.month}</td>
                          <td>{formatToINR(tuition)}</td>
                          <td>{formatToINR(transport)}</td>
                          <td style={{ color: "var(--green-solid)", fontWeight: 700 }}>
                            {formatToINR(paid)}
                          </td>
                          <td style={{ color: pending > 0 ? "var(--red-solid)" : "var(--text-muted)", fontWeight: 700 }}>
                            {m.status === "EXEMPTED" ? "₹0" : formatToINR(pending)}
                          </td>
                          <td>
                            <span className={`sp-pill ${pill.cls}`}>
                              {pill.label === "Paid" && <CheckCircle2 size={11} />}
                              {pill.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="sp-empty">
                <CreditCard size={28} />
                <h4>No Fee Ledger Generated Yet</h4>
                <p>Fee ledger entries will appear once the student&apos;s session fee schedule is initialized.</p>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Subject-Wise Marksheet Preview Modal */}
      {marksheetModalExam && (
        <div
          className="sp-modal-backdrop"
          onClick={() => setMarksheetModalExam(null)}
        >
          <div className="sp-modal" onClick={(e) => e.stopPropagation()}>
            <div className="sp-modal-head">
              <div>
                <h3>{marksheetModalExam.examName}</h3>
                <p>
                  {formatExamTypeLabel(marksheetModalExam.examType)} · Session {marksheetModalExam.academicSession} · Class {marksheetModalExam.className} {marksheetModalExam.section ? `(${marksheetModalExam.section})` : ""}
                </p>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  disabled={downloadingExamId === marksheetModalExam.examId}
                  className="sp-btn sp-btn--primary sp-btn--sm"
                  onClick={() =>
                    handleDownloadMarksheet(
                      marksheetModalExam.examId,
                      marksheetModalExam.examName,
                    )
                  }
                >
                  <Download size={13} />
                  {downloadingExamId === marksheetModalExam.examId ? "Downloading…" : "Download PDF"}
                </button>
                <button
                  type="button"
                  className="sp-btn sp-btn--soft sp-btn--sm sp-btn--icon"
                  style={{ width: 32, height: 32 }}
                  onClick={() => setMarksheetModalExam(null)}
                  aria-label="Close marksheet preview"
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            <div className="sp-modal-summary">
              <div className="sp-info-box">
                <span className="sp-info-label">Total Marks</span>
                <span className="sp-info-val sp-mono">
                  {marksheetModalExam.totalObtained} / {marksheetModalExam.totalMaxMarks}
                </span>
              </div>
              <div className="sp-info-box">
                <span className="sp-info-label">Percentage</span>
                <span className="sp-info-val" style={{ color: "var(--accent-indigo)" }}>
                  {marksheetModalExam.percentage}%
                </span>
              </div>
              <div className="sp-info-box">
                <span className="sp-info-label">Grade</span>
                <span className="sp-info-val">{marksheetModalExam.grade || "N/A"}</span>
              </div>
              <div className="sp-info-box">
                <span className="sp-info-label">Class Rank</span>
                <span className="sp-info-val">
                  {marksheetModalExam.rank
                    ? `#${marksheetModalExam.rank} of ${marksheetModalExam.totalStudentsInExam}`
                    : "N/A"}
                </span>
              </div>
            </div>

            {Array.isArray(marksheetModalExam.subjects) &&
            marksheetModalExam.subjects.length > 0 ? (
              <div className="sp-table-wrap">
                <table className="sp-table" style={{ minWidth: 480 }}>
                  <thead>
                    <tr>
                      <th>Subject</th>
                      <th>Max</th>
                      <th>Pass</th>
                      <th>Obtained</th>
                      <th>Grade</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {marksheetModalExam.subjects.map((subj, idx) => (
                      <tr key={subj.subjectId || idx}>
                        <td style={{ fontWeight: 700 }}>{subj.subjectName}</td>
                        <td className="sp-mono">{subj.maxMarks}</td>
                        <td className="sp-mono">{subj.passMarks}</td>
                        <td className="sp-mono" style={{ fontWeight: 700 }}>
                          {subj.isAbsent
                            ? "ABSENT"
                            : subj.marksObtained === null || subj.marksObtained === undefined
                              ? "—"
                              : subj.marksObtained}
                        </td>
                        <td>
                          {subj.grade ? (
                            <span className="sp-pill sp-pill--indigo">{subj.grade}</span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td>
                          <span
                            className={`sp-pill ${
                              String(subj.status || "").toLowerCase().includes("pass")
                                ? "sp-pill--green"
                                : String(subj.status || "").toLowerCase().includes("fail") || subj.isAbsent
                                  ? "sp-pill--red"
                                  : "sp-pill--neutral"
                            }`}
                          >
                            {subj.status || "—"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="sp-empty">
                <p>No subject breakdown available for this exam yet.</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default StudentProfile;
