import React, { useState, useEffect, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Landmark,
  X,
  GraduationCap,
  ChevronDown,
  Search,
  Users,
  IndianRupee,
  Phone,
  MessageCircle,
  Check,
  Send,
  Info,
} from "lucide-react";
import api from "../../services/api";
import { formatToINR } from "../../utils/format";
import { STALE_TIMES, queryKeys } from "../../lib/queryKeys";
import "./dueLedger.css";

const getCurrentAcademicSession = () => {
  const now = new Date();
  const startYear =
    now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return {
    full: `${startYear}-${startYear + 1}`,
    label: `${startYear}–${startYear + 1}`,
    short: `${startYear}–${String(startYear + 1).slice(-2)}`,
  };
};

const extractPhoneDigits = (raw) => {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
};

const padRoll = (roll) => {
  const str = String(roll ?? "").trim();
  if (!str || str === "-") return "—";
  return /^\d+$/.test(str) ? str.padStart(2, "0") : str;
};

const getSchoolShortCode = (name) => {
  const words = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return "SCHOOL";
  return words.map((w) => w[0]).join("").toUpperCase();
};

const buildHindiReminder = (
  studentName,
  selectedMonths,
  schoolName,
  includeTransport = false,
) => {
  const headerName = String(schoolName || "SCHOOL OFFICE").toUpperCase();
  const shortCode = getSchoolShortCode(schoolName);
  const divider = "━━━━━━━━━━━━━━━━━━━━";

  if (!selectedMonths.length) {
    return [
      `*${headerName}*`,
      divider,
      "*विद्यालय शुल्क बकाया सूचना*",
      "",
      "कृपया संदेश में शामिल करने के लिए कम से कम एक बकाया महीना चुनें।",
      "",
      "*FINANCE DEPARTMENT*",
      `*${shortCode}*`,
    ].join("\n");
  }

  const lines = selectedMonths.map((m) => {
    const trDue = Number(m.transportDue) || 0;
    const tuDue = Number(m.tuitionDue ?? m.due) || 0;
    if (includeTransport && trDue > 0) {
      return `• *${m.month}:* *${formatToINR(m.due)}* (Tuition ${formatToINR(tuDue)} + Transport ${formatToINR(trDue)})`;
    }
    return `• *${m.month}:* *${formatToINR(m.due)}*`;
  });
  const total = selectedMonths.reduce((sum, m) => sum + m.due, 0);

  return [
    `*${headerName}*`,
    divider,
    "*विद्यालय शुल्क बकाया सूचना*",
    "",
    "आदरणीय अभिभावक,",
    "",
    `आपको सूचित किया जाता है कि आपके बच्चे *${studentName}* की विद्यालय फीस निम्नलिखित महीनों के लिए बकाया है:`,
    "",
    "*बकाया फीस का विवरण:*",
    ...lines,
    "",
    divider,
    `*कुल बकाया राशि: ${formatToINR(total)}*`,
    divider,
    "",
    "अतः आपसे अनुरोध है कि कृपया विद्यालय की बकाया फीस यथाशीघ्र जमा करने की कृपा करें।",
    "",
    "फीस से संबंधित किसी भी जानकारी या स्पष्टीकरण के लिए विद्यालय कार्यालय से संपर्क करें।",
    "",
    "आपके सहयोग के लिए धन्यवाद।",
    "",
    "*FINANCE DEPARTMENT*",
    `*${shortCode}*`,
  ].join("\n");
};

const DueLedgerModal = ({ isOpen, onClose }) => {
  const session = useMemo(() => getCurrentAcademicSession(), []);

  const [selectedClass, setSelectedClass] = useState("ALL");
  const [isClassMenuOpen, setIsClassMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [openStudentKey, setOpenStudentKey] = useState(null);
  const [checkedMonths, setCheckedMonths] = useState({});
  const [includeTransportMap, setIncludeTransportMap] = useState({});
  const [messageText, setMessageText] = useState("");
  const [notice, setNotice] = useState("");
  const noticeTimerRef = useRef(null);
  const classDropdownRef = useRef(null);

  const showNotice = (msg) => {
    setNotice(msg);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setNotice(""), 3200);
  };

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  // Close class dropdown when clicking outside
  useEffect(() => {
    if (!isClassMenuOpen) return;
    const onPointerDown = (e) => {
      if (
        classDropdownRef.current &&
        !classDropdownRef.current.contains(e.target)
      ) {
        setIsClassMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [isClassMenuOpen]);

  // ESC key close (dropdown first, then modal) & body scroll lock
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        if (isClassMenuOpen) {
          setIsClassMenuOpen(false);
        } else {
          onClose?.();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, isClassMenuOpen, onClose]);

  // Dynamic Due Ledger endpoint reconciled directly with active paid FeeTransactions
  const reportQuery = useQuery({
    queryKey: queryKeys.fees.dueLedger(session.full),
    staleTime: STALE_TIMES.LIVE,
    refetchOnMount: "always",
    enabled: isOpen,
    queryFn: async ({ signal }) => {
      const res = await api.get("/fees/due-ledger", {
        params: { academicYear: session.full },
        signal,
      });
      if (!res?.data?.success) {
        throw new Error(res?.data?.message || "Failed to load due ledger.");
      }
      return res.data.data || {};
    },
  });

  // Reuse cached institute profile so school sign-off stays dynamic across deployments
  const profileQuery = useQuery({
    queryKey: queryKeys.settings.instituteProfile(),
    staleTime: STALE_TIMES.MASTER,
    enabled: isOpen,
    queryFn: async ({ signal }) => {
      const res = await api.get("/settings/institute-profile", { signal });
      return res?.data?.success && res.data.data ? res.data.data : null;
    },
  });

  const schoolName =
    profileQuery.data?.schoolName || document.title.replace(/\s*ERP.*$/i, "").trim() || "School Office";

  // Build normalized due ledger records directly from reconciled Finance data
  const allDueStudents = useMemo(() => {
    const students = reportQuery.data?.students;
    if (!Array.isArray(students)) return [];

    return students
      .filter((s) => Array.isArray(s.dueMonths) && s.dueMonths.length > 0 && Number(s.totalDue) > 0)
      .map((s) => {
        const phoneDigits = extractPhoneDigits(s.parentPhone);
        const classLabel =
          s.classLabel ||
          (s.section && s.section !== "-" && !String(s.className || "").includes(s.section)
            ? `${s.className}-${s.section}`
            : s.className || "N/A");

        return {
          key: String(s.id || s.studentId),
          id: s.id,
          studentId: s.studentId || "—",
          roll: s.rollNumber || "-",
          name: s.fullName || "Unnamed Student",
          fatherName: s.fatherName || "—",
          className: s.className || "N/A",
          classLabel,
          phoneDisplay: phoneDigits || "—",
          phoneDigits,
          transportMode: s.transportMode || "Private",
          transportFee: Number(s.transportFee) || 0,
          hasTransport:
            s.transportMode === "School Bus" ||
            s.dueMonths.some((m) => (Number(m.transportFee) || 0) > 0),
          dueMonths: s.dueMonths.map((m) => {
            const tuitionFee = Number(m.tuitionFee ?? m.fee) || 0;
            const tuitionPaid = Number(m.tuitionPaid ?? m.paid) || 0;
            const tuitionDue = Math.max(0, Number(m.tuitionDue ?? m.due) || 0);
            const transportFee = Number(m.transportFee) || 0;
            const transportPaid = Number(m.transportPaid) || 0;
            const transportDue = Math.max(0, Number(m.transportDue ?? (transportFee - transportPaid)) || 0);
            return {
              month: m.month,
              short: m.short || String(m.month || "").slice(0, 3),
              fee: tuitionFee,
              paid: tuitionPaid,
              due: tuitionDue,
              tuitionFee,
              tuitionPaid,
              tuitionDue,
              transportFee,
              transportPaid,
              transportDue,
            };
          }),
          totalDue: Number(s.totalDue) || 0,
        };
      });
  }, [reportQuery.data]);

  const isTransportIncluded = (student) => {
    if (!student?.hasTransport) return false;
    return includeTransportMap[student.key] !== undefined
      ? Boolean(includeTransportMap[student.key])
      : true;
  };

  const getDisplayMonths = (student, includeTransport) =>
    student.dueMonths.map((m) => {
      if (!includeTransport) {
        return {
          ...m,
          displayFee: m.tuitionFee,
          displayPaid: m.tuitionPaid,
          displayDue: m.tuitionDue,
          fee: m.tuitionFee,
          paid: m.tuitionPaid,
          due: m.tuitionDue,
        };
      }
      const totalFee = m.tuitionFee + m.transportFee;
      const totalPaid = m.tuitionPaid + m.transportPaid;
      const totalDue = m.tuitionDue + m.transportDue;
      return {
        ...m,
        displayFee: totalFee,
        displayPaid: totalPaid,
        displayDue: totalDue,
        fee: totalFee,
        paid: totalPaid,
        due: totalDue,
      };
    });

  const getStudentTotalDue = (student, includeTransport) =>
    getDisplayMonths(student, includeTransport).reduce(
      (sum, m) => sum + m.displayDue,
      0,
    );

  // Dynamic class list with student counts sorted naturally
  const classOptions = useMemo(() => {
    const counts = new Map();
    for (const s of allDueStudents) {
      counts.set(s.classLabel, (counts.get(s.classLabel) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort(([a], [b]) =>
        a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }),
      )
      .map(([label, count]) => ({ label, count }));
  }, [allDueStudents]);

  // Filtered & sorted student due list
  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = allDueStudents.filter((s) => {
      const classMatch =
        selectedClass === "ALL" || s.classLabel === selectedClass;
      if (!classMatch) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        String(s.roll).toLowerCase().includes(q) ||
        String(s.studentId).toLowerCase().includes(q)
      );
    });

    return list.sort((a, b) => {
      if (selectedClass === "ALL") {
        const clsCmp = a.classLabel.localeCompare(b.classLabel, undefined, {
          numeric: true,
          sensitivity: "base",
        });
        if (clsCmp !== 0) return clsCmp;
      }
      const numA = parseInt(a.roll, 10);
      const numB = parseInt(b.roll, 10);
      if (!Number.isNaN(numA) && !Number.isNaN(numB)) return numA - numB;
      return String(a.roll).localeCompare(String(b.roll), undefined, {
        numeric: true,
      });
    });
  }, [allDueStudents, selectedClass, searchQuery]);

  const totalOutstanding = useMemo(
    () =>
      filteredStudents.reduce((sum, s) => {
        const inc = s.hasTransport
          ? includeTransportMap[s.key] !== undefined
            ? Boolean(includeTransportMap[s.key])
            : true
          : false;
        const studentSum = s.dueMonths.reduce(
          (acc, m) => acc + (inc ? m.tuitionDue + m.transportDue : m.tuitionDue),
          0,
        );
        return sum + studentSum;
      }, 0),
    [filteredStudents, includeTransportMap],
  );

  const handleToggleTransport = (student, checked) => {
    setIncludeTransportMap((prev) => ({
      ...prev,
      [student.key]: checked,
    }));
    if (openStudentKey === student.key) {
      const displayMonths = getDisplayMonths(student, checked);
      const chosen = displayMonths.filter((m) => checkedMonths[m.month]);
      setMessageText(
        buildHindiReminder(student.name, chosen, schoolName, checked),
      );
    }
  };

  const handleToggleWhatsApp = (student) => {
    if (openStudentKey === student.key) {
      setOpenStudentKey(null);
      return;
    }
    const includeTr = isTransportIncluded(student);
    const displayMonths = getDisplayMonths(student, includeTr);
    const allChecked = {};
    displayMonths.forEach((m) => {
      allChecked[m.month] = true;
    });
    setOpenStudentKey(student.key);
    setCheckedMonths(allChecked);
    setMessageText(
      buildHindiReminder(student.name, displayMonths, schoolName, includeTr),
    );
  };

  const updateSelection = (student, nextCheckedMap) => {
    setCheckedMonths(nextCheckedMap);
    const includeTr = isTransportIncluded(student);
    const displayMonths = getDisplayMonths(student, includeTr);
    const chosen = displayMonths.filter((m) => nextCheckedMap[m.month]);
    setMessageText(
      buildHindiReminder(student.name, chosen, schoolName, includeTr),
    );
  };

  const handleSendWhatsApp = (student) => {
    const chosen = student.dueMonths.filter((m) => checkedMonths[m.month]);
    if (chosen.length === 0) {
      showNotice("Please select at least one due month.");
      return;
    }
    if (!messageText.trim()) {
      showNotice("Message text cannot be empty.");
      return;
    }
    if (student.phoneDigits.length !== 10) {
      showNotice("Valid 10-digit parent mobile number not available.");
      return;
    }
    const url = `https://wa.me/91${student.phoneDigits}?text=${encodeURIComponent(
      messageText.trim(),
    )}`;
    window.open(url, "_blank", "noopener,noreferrer");
    setOpenStudentKey(null);
    showNotice("WhatsApp opened — tap Send in WhatsApp to deliver.");
  };

  if (!isOpen) return null;

  return (
    <div
      className="lfes-dl-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Due Ledger"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="lfes-dl-dialog">
        <div className="lfes-dl-scroll">
          {/* Header */}
          <header className="lfes-dl-header">
            <div className="lfes-dl-header-left">
              <div className="lfes-dl-icon-tile" aria-hidden="true">
                <Landmark size={22} strokeWidth={1.9} />
              </div>
              <div className="lfes-dl-titles">
                <h1>Due Ledger</h1>
                <p>Student-wise fee records</p>
              </div>
            </div>

            <div className="lfes-dl-header-right">
              <div className="lfes-dl-session-pill">
                <span className="lfes-dl-session-dot" />
                <span className="lfes-dl-session-full">
                  Session {session.label}
                </span>
                <span className="lfes-dl-session-mobile">{session.short}</span>
              </div>
              <button
                type="button"
                className="lfes-dl-close-btn"
                aria-label="Close Due Ledger"
                onClick={onClose}
              >
                <X size={18} strokeWidth={2} />
              </button>
            </div>
          </header>

          {/* Controls Row */}
          <section className="lfes-dl-controls" aria-label="Filter Due Ledger">
            <div className="lfes-dl-control-wrap" ref={classDropdownRef}>
              <span className="lfes-dl-control-icon" aria-hidden="true">
                <GraduationCap size={18} strokeWidth={1.9} />
              </span>
              <button
                type="button"
                aria-label="Select Class"
                aria-haspopup="listbox"
                aria-expanded={isClassMenuOpen}
                className={`lfes-dl-select-btn ${
                  isClassMenuOpen ? "is-open" : ""
                }`}
                onClick={() => setIsClassMenuOpen((prev) => !prev)}
              >
                <span className="lfes-dl-select-text">
                  {selectedClass === "ALL" ? "All Classes" : selectedClass}
                </span>
              </button>
              <span
                className={`lfes-dl-chevron ${
                  isClassMenuOpen ? "is-open" : ""
                }`}
                aria-hidden="true"
              >
                <ChevronDown size={16} strokeWidth={2} />
              </span>

              {isClassMenuOpen && (
                <div
                  className="lfes-dl-dropdown-menu"
                  role="listbox"
                  aria-label="Classes"
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected={selectedClass === "ALL"}
                    className={`lfes-dl-dropdown-option ${
                      selectedClass === "ALL" ? "is-selected" : ""
                    }`}
                    onClick={() => {
                      setSelectedClass("ALL");
                      setIsClassMenuOpen(false);
                    }}
                  >
                    <span className="lfes-dl-option-left">
                      <span>All Classes</span>
                      {selectedClass === "ALL" && (
                        <Check size={14} strokeWidth={2.5} />
                      )}
                    </span>
                    <span className="lfes-dl-option-count">
                      {allDueStudents.length}
                    </span>
                  </button>

                  {classOptions.map((opt) => {
                    const isSelected = selectedClass === opt.label;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        className={`lfes-dl-dropdown-option ${
                          isSelected ? "is-selected" : ""
                        }`}
                        onClick={() => {
                          setSelectedClass(opt.label);
                          setIsClassMenuOpen(false);
                        }}
                      >
                        <span className="lfes-dl-option-left">
                          <span>{opt.label}</span>
                          {isSelected && <Check size={14} strokeWidth={2.5} />}
                        </span>
                        <span className="lfes-dl-option-count">
                          {opt.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="lfes-dl-control-wrap">
              <span className="lfes-dl-control-icon" aria-hidden="true">
                <Search size={17} strokeWidth={1.9} />
              </span>
              <input
                type="text"
                className="lfes-dl-search"
                placeholder="Search by student name, roll number or student ID"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="lfes-dl-clear-btn"
                  aria-label="Clear search"
                  onClick={() => setSearchQuery("")}
                >
                  <X size={13} strokeWidth={2.2} />
                </button>
              )}
            </div>
          </section>

          {/* Summary Cards */}
          <section className="lfes-dl-summary-grid" aria-label="Due Summary">
            <div className="lfes-dl-summary-card lfes-dl-summary-card--light">
              <div className="lfes-dl-summary-meta">
                <span className="lfes-dl-summary-label">Students with Due</span>
                <span className="lfes-dl-summary-value">
                  {reportQuery.isPending ? "—" : filteredStudents.length}
                </span>
                <span className="lfes-dl-summary-caption">
                  Across active classes
                </span>
              </div>
              <div className="lfes-dl-summary-icon" aria-hidden="true">
                <Users size={23} strokeWidth={1.9} />
              </div>
            </div>

            <div className="lfes-dl-summary-card lfes-dl-summary-card--indigo">
              <div className="lfes-dl-summary-meta">
                <span className="lfes-dl-summary-label">Total Outstanding</span>
                <span className="lfes-dl-summary-value">
                  {reportQuery.isPending ? "—" : formatToINR(totalOutstanding)}
                </span>
                <span className="lfes-dl-summary-caption">
                  Current academic session
                </span>
              </div>
              <div className="lfes-dl-summary-icon" aria-hidden="true">
                <IndianRupee size={23} strokeWidth={1.9} />
              </div>
            </div>
          </section>

          {/* Student List Header */}
          <div className="lfes-dl-list-header">
            <h2>Student Due List</h2>
            <span className="lfes-dl-records-pill">
              {filteredStudents.length}{" "}
              {filteredStudents.length === 1 ? "Record" : "Records"}
            </span>
          </div>

          {/* List Body */}
          {reportQuery.isPending ? (
            <div className="lfes-dl-list">
              <div className="lfes-dl-skeleton" />
              <div className="lfes-dl-skeleton" />
              <div className="lfes-dl-skeleton" />
            </div>
          ) : reportQuery.isError && !reportQuery.data ? (
            <div className="lfes-dl-empty">
              <h3>Unable to load Due Ledger</h3>
              <p>
                {reportQuery.error?.response?.data?.message ||
                  reportQuery.error?.message ||
                  "Please check your connection and try again."}
              </p>
              <button
                type="button"
                className="lfes-dl-btn-action"
                onClick={() => reportQuery.refetch()}
              >
                Retry
              </button>
            </div>
          ) : filteredStudents.length === 0 ? (
            <div className="lfes-dl-empty">
              <h3>
                {allDueStudents.length === 0
                  ? "No Pending Dues"
                  : "No matching students found"}
              </h3>
              <p>
                {allDueStudents.length === 0
                  ? "All active students have cleared their fees up to the current month."
                  : "Try adjusting your class filter or search query."}
              </p>
              {(selectedClass !== "ALL" || searchQuery) && (
                <button
                  type="button"
                  className="lfes-dl-btn-action"
                  onClick={() => {
                    setSelectedClass("ALL");
                    setSearchQuery("");
                  }}
                >
                  Clear Filters
                </button>
              )}
            </div>
          ) : (
            <div className="lfes-dl-list">
              {filteredStudents.map((student) => {
                const includeTransport = isTransportIncluded(student);
                const displayMonths = getDisplayMonths(student, includeTransport);
                const studentTotalDue = getStudentTotalDue(student, includeTransport);
                const transportMonthlyRate =
                  student.transportFee ||
                  displayMonths.find((m) => m.transportFee > 0)?.transportFee ||
                  0;
                const isWaOpen = openStudentKey === student.key;
                const selectedMonthsList = isWaOpen
                  ? displayMonths.filter((m) => checkedMonths[m.month])
                  : [];
                const selectedDueTotal = selectedMonthsList.reduce(
                  (sum, m) => sum + m.displayDue,
                  0,
                );
                const hasValidPhone = student.phoneDigits.length === 10;

                return (
                  <article
                    key={student.key}
                    className={`lfes-dl-card ${isWaOpen ? "wa-open" : ""}`}
                  >
                    <div className="lfes-dl-card-header">
                      <div className="lfes-dl-identity">
                        <div className="lfes-dl-roll">
                          {padRoll(student.roll)}
                        </div>
                        <div className="lfes-dl-identity-text">
                          <div className="lfes-dl-name-row">
                            <span className="lfes-dl-student-name">
                              {student.name}
                            </span>
                            <span className="lfes-dl-id-pill">
                              ID: {student.studentId}
                            </span>
                          </div>
                          <div className="lfes-dl-meta-line">
                            <span>Father: {student.fatherName}</span>
                            <span className="lfes-dl-meta-sep">|</span>
                            <span>{student.classLabel}</span>
                            <span className="lfes-dl-meta-sep">|</span>
                            <span>Mobile: {student.phoneDisplay}</span>
                          </div>
                        </div>
                      </div>

                      <span className="lfes-dl-due-badge">
                        <span className="lfes-dl-due-dot" />
                        {student.dueMonths.length}{" "}
                        {student.dueMonths.length === 1
                          ? "Month Due"
                          : "Months Due"}
                      </span>
                    </div>

                    {/* Transport Fee Toggle (shown only for students with transport) */}
                    {student.hasTransport && (
                      <label className="lfes-dl-transport-bar">
                        <input
                          type="checkbox"
                          checked={includeTransport}
                          onChange={(e) =>
                            handleToggleTransport(student, e.target.checked)
                          }
                        />
                        <span
                          className={`lfes-dl-transport-box ${
                            includeTransport ? "is-checked" : ""
                          }`}
                          aria-hidden="true"
                        >
                          {includeTransport && <Check size={11} strokeWidth={3} />}
                        </span>
                        <span className="lfes-dl-transport-label">
                          Include Transport Fee{" "}
                          <strong className="lfes-dl-transport-rate">
                            ({formatToINR(transportMonthlyRate)} / Month)
                          </strong>
                        </span>
                      </label>
                    )}

                    {/* Always-visible Fee Table */}
                    <div className="lfes-dl-table-wrap">
                      <table
                        className={`lfes-dl-table ${
                          includeTransport ? "has-transport" : ""
                        }`}
                      >
                        <thead>
                          <tr>
                            <th>Month</th>
                            {includeTransport ? (
                              <>
                                <th>Tuition</th>
                                <th>Transport</th>
                                <th>Total</th>
                              </>
                            ) : (
                              <th>Fee</th>
                            )}
                            <th>Paid</th>
                            <th>Due</th>
                          </tr>
                        </thead>
                        <tbody>
                          {displayMonths.map((m) => (
                            <tr key={m.month}>
                              <td>
                                <span className="lfes-dl-month-full">
                                  {m.month}
                                </span>
                                <span className="lfes-dl-month-short">
                                  {m.short}
                                </span>
                              </td>
                              {includeTransport ? (
                                <>
                                  <td>{formatToINR(m.tuitionFee)}</td>
                                  <td className="lfes-dl-col-transport">
                                    {formatToINR(m.transportFee)}
                                  </td>
                                  <td className="lfes-dl-col-total">
                                    {formatToINR(m.displayFee)}
                                  </td>
                                </>
                              ) : (
                                <td>{formatToINR(m.displayFee)}</td>
                              )}
                              <td className="lfes-dl-col-paid">
                                {formatToINR(m.displayPaid)}
                              </td>
                              <td className="lfes-dl-col-due">
                                {formatToINR(m.displayDue)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Footer */}
                    <div className="lfes-dl-card-footer">
                      <div className="lfes-dl-actions">
                        <a
                          href={
                            hasValidPhone
                              ? `tel:${student.phoneDigits}`
                              : undefined
                          }
                          aria-disabled={!hasValidPhone}
                          className={`lfes-dl-btn-action ${
                            !hasValidPhone ? "is-disabled" : ""
                          }`}
                          onClick={(e) => {
                            if (!hasValidPhone) {
                              e.preventDefault();
                              showNotice("Parent mobile number not available.");
                            }
                          }}
                        >
                          <Phone size={15} strokeWidth={1.9} />
                          <span>Call Parent</span>
                        </a>

                        <button
                          type="button"
                          className={`lfes-dl-btn-action lfes-dl-btn-wa ${
                            isWaOpen ? "active" : ""
                          }`}
                          aria-expanded={isWaOpen}
                          onClick={() => handleToggleWhatsApp(student)}
                        >
                          <MessageCircle size={15} strokeWidth={1.9} />
                          <span>WhatsApp</span>
                        </button>
                      </div>

                      <div className="lfes-dl-total-block">
                        <span className="lfes-dl-total-label">
                          Total Outstanding
                        </span>
                        <span className="lfes-dl-total-amount">
                          {formatToINR(studentTotalDue)}
                        </span>
                      </div>
                    </div>

                    {/* Inline WhatsApp Message Panel */}
                    {isWaOpen && (
                      <div className="lfes-dl-wa-panel">
                        <div className="lfes-dl-wa-header">
                          <div className="lfes-dl-wa-title-group">
                            <div className="lfes-dl-wa-icon-badge">
                              <MessageCircle size={18} strokeWidth={1.95} />
                            </div>
                            <div>
                              <h3>WhatsApp Message</h3>
                              <p>Select months to include in the message.</p>
                            </div>
                          </div>

                          <div className="lfes-dl-wa-controls">
                            <button
                              type="button"
                              className="lfes-dl-text-link"
                              onClick={() => {
                                const all = {};
                                student.dueMonths.forEach((m) => {
                                  all[m.month] = true;
                                });
                                updateSelection(student, all);
                              }}
                            >
                              Select All
                            </button>
                            <span style={{ color: "rgba(124,133,163,0.6)" }}>
                              •
                            </span>
                            <button
                              type="button"
                              className="lfes-dl-text-link"
                              onClick={() => updateSelection(student, {})}
                            >
                              Clear All
                            </button>
                            <span className="lfes-dl-selected-pill">
                              Selected Due:{" "}
                              <strong>{formatToINR(selectedDueTotal)}</strong>
                            </span>
                          </div>
                        </div>

                        {student.hasTransport && (
                          <label className="lfes-dl-transport-bar lfes-dl-transport-bar--wa">
                            <input
                              type="checkbox"
                              checked={includeTransport}
                              onChange={(e) =>
                                handleToggleTransport(student, e.target.checked)
                              }
                            />
                            <span
                              className={`lfes-dl-transport-box ${
                                includeTransport ? "is-checked" : ""
                              }`}
                              aria-hidden="true"
                            >
                              {includeTransport && (
                                <Check size={11} strokeWidth={3} />
                              )}
                            </span>
                            <span className="lfes-dl-transport-label">
                              Include Transport Fee in Message{" "}
                              <strong className="lfes-dl-transport-rate">
                                ({formatToINR(transportMonthlyRate)} / Month)
                              </strong>
                            </span>
                          </label>
                        )}

                        <div className="lfes-dl-month-chips">
                          {displayMonths.map((m) => {
                            const isChecked = Boolean(checkedMonths[m.month]);
                            return (
                              <label
                                key={m.month}
                                className={`lfes-dl-chip ${
                                  isChecked ? "checked" : ""
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={(e) => {
                                    updateSelection(student, {
                                      ...checkedMonths,
                                      [m.month]: e.target.checked,
                                    });
                                  }}
                                />
                                <span
                                  className="lfes-dl-chip-box"
                                  aria-hidden="true"
                                >
                                  {isChecked && (
                                    <Check size={11} strokeWidth={3} />
                                  )}
                                </span>
                                <span className="lfes-dl-chip-full">
                                  {m.month} – {formatToINR(m.displayDue)}
                                </span>
                                <span className="lfes-dl-chip-short">
                                  {m.short} – {formatToINR(m.displayDue)}
                                </span>
                              </label>
                            );
                          })}
                        </div>

                        <textarea
                          className="lfes-dl-textarea"
                          value={messageText}
                          onChange={(e) => setMessageText(e.target.value)}
                          aria-label="WhatsApp reminder message"
                        />

                        <div className="lfes-dl-wa-footer">
                          <span className="lfes-dl-wa-helper">
                            <Info size={14} strokeWidth={1.9} />
                            {hasValidPhone
                              ? `Opens WhatsApp with parent number ${student.phoneDigits}`
                              : "Parent mobile number missing — update student profile first"}
                          </span>

                          <button
                            type="button"
                            className="lfes-dl-btn-send"
                            onClick={() => handleSendWhatsApp(student)}
                          >
                            <Send size={15} strokeWidth={2} />
                            <span>Send Message</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {notice && (
        <div className="lfes-dl-toast" role="status" aria-live="polite">
          {notice}
        </div>
      )}
    </div>
  );
};

export default DueLedgerModal;
