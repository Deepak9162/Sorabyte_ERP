import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import {
  Users,
  CheckCircle2,
  Hourglass,
  GraduationCap,
  Search,
  X,
  Check,
  ChevronDown,
  LayoutGrid,
  List,
  SlidersHorizontal,
  Bus,
  Car,
  Footprints,
  Eye,
  Edit2,
  Contact2,
  MoreVertical,
  UserMinus,
  Trash2,
  Layers,
  ShieldCheck,
  PlusCircle,
  Upload,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  ChevronsLeft,
  ChevronLeft,
  ChevronRight,
  DownloadCloud,
} from "lucide-react";
import { jsPDF } from "jspdf";
import { TableSkeleton } from "../../components/ui/Skeleton";
import EmptyState from "../../components/ui/EmptyState";
import { resolveStudentPhotoUrl } from "../../utils/imageUtils";
import ConfirmModal from "../../components/ui/ConfirmModal";
import BulkMigrationModal from "../../components/BulkMigrationModal";
import { useToast } from "../../context/ToastContext";
import { useAuth } from "../../context/AuthContext";
import api from "../../services/api";
import { STALE_TIMES, queryKeys } from "../../lib/queryKeys";
import { invalidateStudentQueries } from "../../lib/queryClient";
import "./studentRegistry.css";

const getTransportIcon = (mode) => {
  const m = String(mode || "").toLowerCase();
  if (m.includes("bus")) return Bus;
  if (m.includes("walk")) return Footprints;
  return Car;
};

const getTransportLabel = (mode) => {
  const s = String(mode || "").trim();
  if (!s) return "None";
  if (s.toLowerCase() === "school bus") return "Bus";
  return s;
};

const buildPageNumbers = (current, total) => {
  if (total <= 5) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push("ellipsis-start");
  for (let p = start; p <= end; p += 1) pages.push(p);
  if (end < total - 1) pages.push("ellipsis-end");
  pages.push(total);
  return pages;
};

/**
 * Custom theme-synced portal dropdown replacing native OS <select>.
 */
function RegistryDropdown({
  prefix,
  value,
  options = [],
  onChange,
  clearable = false,
  clearValue = "all",
  searchable = false,
  searchPlaceholder = "Search...",
  compact = false,
  ariaLabel,
  className = "",
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [pos, setPos] = useState({ top: 0, left: 0, width: 170 });
  const triggerRef = useRef(null);
  const portalRef = useRef(null);
  const searchInputRef = useRef(null);

  const selected = useMemo(
    () => options.find((opt) => String(opt.value) === String(value)) || options[0],
    [options, value],
  );

  const filtered = useMemo(() => {
    if (!query.trim()) return options;
    const q = query.trim().toLowerCase();
    return options.filter((opt) => String(opt.label).toLowerCase().includes(q));
  }, [options, query]);

  const isSet = clearable && String(value) !== String(clearValue);

  const updatePos = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const estHeight = Math.min(280, (searchable ? 48 : 0) + filtered.length * 36 + 14);
    const width = Math.max(rect.width, compact ? 92 : 168);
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
  }, [filtered.length, searchable, compact]);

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
    if (searchable) {
      setTimeout(() => searchInputRef.current?.focus(), 40);
    }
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
        aria-label={ariaLabel || prefix || "Select option"}
        onClick={() => {
          if (!open) updatePos();
          setOpen((v) => !v);
        }}
        className={`sr-dd-trigger ${compact ? "sr-dd-trigger--compact" : "sr-dd-trigger--filter"} ${open ? "is-open" : ""} ${isSet ? "is-set" : ""} ${className}`}
      >
        {prefix && <span className="sr-dd-prefix">{prefix}:</span>}
        <span className="sr-dd-value">{selected?.label ?? value}</span>
        {clearable && isSet ? (
          <span
            role="button"
            tabIndex={-1}
            className="sr-dd-clear"
            aria-label={`Clear ${prefix || "filter"}`}
            onClick={(e) => {
              e.stopPropagation();
              onChange?.(clearValue);
              setOpen(false);
              setQuery("");
            }}
          >
            <X size={12} />
          </span>
        ) : (
          <ChevronDown size={13} className="sr-dd-chevron" />
        )}
      </button>

      {open &&
        createPortal(
          <div
            ref={portalRef}
            className="sr-dd-portal"
            role="listbox"
            style={{
              top: `${pos.top}px`,
              left: `${pos.left}px`,
              width: `${pos.width}px`,
            }}
          >
            {searchable && (
              <div className="sr-dd-search-wrap">
                <Search size={13} className="sr-dd-search-icon" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="sr-dd-search-input"
                />
              </div>
            )}
            <div className="sr-dd-list">
              {filtered.length === 0 ? (
                <div className="sr-dd-empty">No options found</div>
              ) : (
                filtered.map((opt) => {
                  const active = String(opt.value) === String(value);
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={`sr-dd-option ${active ? "is-selected" : ""}`}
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

const StudentList = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { addToast } = useToast();
  const isAdmin = String(user?.role || "").toLowerCase() === "admin";

  const [showFeeWaiverOnly, setShowFeeWaiverOnly] = useState(false);
  const currentYearStart =
    new Date().getMonth() >= 3
      ? new Date().getFullYear()
      : new Date().getFullYear() - 1;
  const [feeWaiverAcademicYear, setFeeWaiverAcademicYear] = useState(
    `${currentYearStart}-${currentYearStart + 1}`,
  );
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [isPermanentDeleteConfirmOpen, setIsPermanentDeleteConfirmOpen] =
    useState(false);
  const [isBulkMigrateOpen, setIsBulkMigrateOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [isMoreFiltersOpen, setIsMoreFiltersOpen] = useState(false);
  const [openActionMenuId, setOpenActionMenuId] = useState(null);
  const [selectedStudent, setSelectedStudent] = useState(null);

  const actionMenuContainerRef = useRef(null);

  // Search & Filter State (persisted)
  const [searchQuery, setSearchQuery] = useState(
    () => localStorage.getItem("student_list_search_query") || "",
  );
  const [filterClass, setFilterClass] = useState(
    () => localStorage.getItem("student_list_filter_class") || "all",
  );
  const [filterSection, setFilterSection] = useState(
    () => localStorage.getItem("student_list_filter_section") || "all",
  );
  const [filterStatus, setFilterStatus] = useState(
    () => localStorage.getItem("student_list_filter_status") || "all",
  );
  const [filterTransport, setFilterTransport] = useState(
    () => localStorage.getItem("student_list_filter_transport") || "all",
  );
  const [filterFee, setFilterFee] = useState("all"); // 'all' | 'paid' | 'pending'
  const [viewMode, setViewMode] = useState(
    () => localStorage.getItem("student_list_view_mode") || "list",
  );

  useEffect(() => {
    localStorage.setItem("student_list_search_query", searchQuery);
  }, [searchQuery]);
  useEffect(() => {
    localStorage.setItem("student_list_filter_class", filterClass);
  }, [filterClass]);
  useEffect(() => {
    localStorage.setItem("student_list_filter_section", filterSection);
  }, [filterSection]);
  useEffect(() => {
    localStorage.setItem("student_list_filter_status", filterStatus);
  }, [filterStatus]);
  useEffect(() => {
    localStorage.setItem("student_list_filter_transport", filterTransport);
  }, [filterTransport]);
  useEffect(() => {
    localStorage.setItem("student_list_view_mode", viewMode);
  }, [viewMode]);

  // Close row action dropdown when clicking outside
  useEffect(() => {
    if (!openActionMenuId) return undefined;
    const handleOutside = (e) => {
      if (
        actionMenuContainerRef.current &&
        !actionMenuContainerRef.current.contains(e.target)
      ) {
        setOpenActionMenuId(null);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [openActionMenuId]);

  // Selection State for Bulk Actions
  const [selectedIds, setSelectedIds] = useState([]);

  // Pagination State
  const [currentPage, setCurrentPage] = useState(
    () => parseInt(localStorage.getItem("student_list_current_page"), 10) || 1,
  );
  const [pageSize, setPageSize] = useState(
    () => parseInt(localStorage.getItem("student_list_page_size"), 10) || 10,
  );

  useEffect(() => {
    localStorage.setItem("student_list_current_page", currentPage.toString());
  }, [currentPage]);
  useEffect(() => {
    localStorage.setItem("student_list_page_size", pageSize.toString());
  }, [pageSize]);

  const [isProcessing, setIsProcessing] = useState(false);

  const apiHost = api.defaults.baseURL
    ? api.defaults.baseURL.replace("/api", "")
    : "";

  const isClientFiltering =
    filterFee !== "all" || Boolean(searchQuery.trim());

  // Helper to build query params matching active filters
  const buildFilterParams = (pageVal, limitVal) => {
    const params = { page: pageVal, limit: limitVal };
    if (filterClass !== "all") {
      if (filterClass.includes("-")) {
        const [clsName, secName] = filterClass.split("-");
        params.className = clsName;
        params.section = secName;
      } else {
        params.className = filterClass;
      }
    }
    if (filterSection !== "all") params.section = filterSection;
    if (filterStatus !== "all") {
      params.isActive = filterStatus === "active" ? "true" : "false";
    }
    if (filterTransport !== "all") params.transportMode = filterTransport;
    if (showFeeWaiverOnly) {
      params.feeWaiverOnly = "true";
      params.academicYear = feeWaiverAcademicYear;
    }
    return params;
  };

  // 1. Live KPI Counts Query (real MongoDB totals)
  const statsQuery = useQuery({
    queryKey: ["students", "registry-stats", isAdmin],
    staleTime: STALE_TIMES.LIST,
    queryFn: async ({ signal }) => {
      const requests = [
        api.get("/students", { params: { page: 1, limit: 1 }, signal }),
        api.get("/students", {
          params: { isActive: "true", page: 1, limit: 1 },
          signal,
        }),
        api.get("/students", {
          params: { isActive: "false", page: 1, limit: 1 },
          signal,
        }),
      ];
      if (isAdmin) {
        requests.push(
          api.get("/admission-requests", {
            params: { status: "Submitted", limit: 1 },
            signal,
          }),
          api.get("/admission-requests", {
            params: { status: "Under Review", limit: 1 },
            signal,
          }),
        );
      }
      const results = await Promise.all(requests);
      const total = results[0]?.data?.data?.pagination?.total || 0;
      const active = results[1]?.data?.data?.pagination?.total || 0;
      const inactive = results[2]?.data?.data?.pagination?.total || 0;
      const pendingAdmissions = isAdmin
        ? (results[3]?.data?.data?.pagination?.total || 0) +
          (results[4]?.data?.data?.pagination?.total || 0)
        : 0;
      return { total, active, inactive, pendingAdmissions };
    },
  });

  // 2. Fee Pending Map (real /fees/pending-students endpoint)
  const pendingFeesQuery = useQuery({
    queryKey: ["fees", "pending-students-map"],
    staleTime: STALE_TIMES.LIST,
    enabled: Boolean(user),
    retry: 1,
    queryFn: async ({ signal }) => {
      const res = await api.get("/fees/pending-students", { signal });
      const list = Array.isArray(res?.data?.data) ? res.data.data : [];
      const map = new Map();
      list.forEach((item) => {
        if (item?.id) map.set(String(item.id), Number(item.pendingAmount) || 0);
      });
      return map;
    },
  });

  const pendingFeeMap = pendingFeesQuery.data || null;

  // 3. Students List Query
  const studentFilterKey = useMemo(
    () => ({
      page: isClientFiltering ? 1 : currentPage,
      limit: isClientFiltering ? 1000 : pageSize,
      filterClass,
      filterSection,
      filterStatus,
      filterTransport,
      showFeeWaiverOnly,
      feeWaiverAcademicYear,
    }),
    [
      isClientFiltering,
      currentPage,
      pageSize,
      filterClass,
      filterSection,
      filterStatus,
      filterTransport,
      showFeeWaiverOnly,
      feeWaiverAcademicYear,
    ],
  );

  const studentsQuery = useQuery({
    queryKey: queryKeys.students.list(studentFilterKey),
    staleTime: STALE_TIMES.LIST,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const params = buildFilterParams(
        isClientFiltering ? 1 : currentPage,
        isClientFiltering ? 1000 : pageSize,
      );
      const res = await api.get("/students", { params, signal });
      if (!res.data.success) {
        throw new Error(res.data?.message || "Failed to fetch students");
      }
      return {
        students: res.data.data.students || [],
        totalPages: res.data.data.pagination?.totalPages || 1,
        totalStudents: res.data.data.pagination?.total || 0,
      };
    },
  });

  // 4. Classes Query
  const classesQuery = useQuery({
    queryKey:
      user?.role === "teacher"
        ? queryKeys.classes.assigned()
        : queryKeys.classes.list(),
    staleTime: STALE_TIMES.MASTER,
    enabled: Boolean(user),
    queryFn: async ({ signal }) => {
      const endpoint =
        user?.role === "teacher"
          ? "/timetable/teacher/assigned-classes"
          : "/admin/classes";
      const res = await api.get(endpoint, { signal });
      return res.data.success ? res.data.data || [] : [];
    },
  });

  const rawStudents = useMemo(
    () => studentsQuery.data?.students || [],
    [studentsQuery.data],
  );
  const serverTotalStudents = studentsQuery.data?.totalStudents || 0;
  const serverTotalPages = studentsQuery.data?.totalPages || 1;
  const classes = classesQuery.data || [];
  const loading = studentsQuery.isPending;

  const getStudentFeeState = (student) => {
    if (student.discountPercentage === 100) {
      return { key: "paid", label: "Waived", cls: "sr-pill--green", amount: 0 };
    }
    if (!pendingFeeMap) {
      return { key: "unknown", label: "—", cls: "sr-pill--neutral", amount: 0 };
    }
    const due = pendingFeeMap.get(String(student._id)) || 0;
    if (due > 0) {
      return {
        key: "pending",
        label: "Pending",
        cls: "sr-pill--amber",
        amount: due,
      };
    }
    return { key: "paid", label: "Paid", cls: "sr-pill--green", amount: 0 };
  };

  // Apply search & fee status filter cleanly
  const filteredStudents = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return rawStudents.filter((s) => {
      const fullName = String(s.fullName || "").toLowerCase();
      const matchesSearch =
        !query ||
        fullName.includes(query) ||
        (s.rollNumber && String(s.rollNumber).toLowerCase().includes(query)) ||
        (s.studentId && String(s.studentId).toLowerCase().includes(query)) ||
        (s.admissionNumber &&
          String(s.admissionNumber).toLowerCase().includes(query));
      if (!matchesSearch) return false;

      if (filterTransport !== "all" && s.transportMode !== filterTransport) {
        return false;
      }

      if (filterFee !== "all") {
        const feeKey =
          s.discountPercentage === 100
            ? "paid"
            : pendingFeeMap
              ? (pendingFeeMap.get(String(s._id)) || 0) > 0
                ? "pending"
                : "paid"
              : "unknown";
        if (feeKey !== filterFee) return false;
      }
      return true;
    });
  }, [rawStudents, searchQuery, filterTransport, filterFee, pendingFeeMap]);

  const totalRecords = isClientFiltering
    ? filteredStudents.length
    : serverTotalStudents;
  const totalPages = Math.max(
    1,
    isClientFiltering
      ? Math.ceil(filteredStudents.length / pageSize)
      : serverTotalPages,
  );
  const safeCurrentPage = Math.min(currentPage, totalPages);

  const visibleStudents = useMemo(() => {
    if (!isClientFiltering) return filteredStudents;
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredStudents.slice(start, start + pageSize);
  }, [isClientFiltering, filteredStudents, safeCurrentPage, pageSize]);

  const rangeStart =
    totalRecords === 0 ? 0 : (safeCurrentPage - 1) * pageSize + 1;
  const rangeEnd =
    totalRecords === 0
      ? 0
      : Math.min(rangeStart + visibleStudents.length - 1, totalRecords);

  const stats = statsQuery.data || {
    total: serverTotalStudents,
    active: 0,
    inactive: 0,
    pendingAdmissions: 0,
  };
  const activePct =
    stats.total > 0 ? ((stats.active / stats.total) * 100).toFixed(1) : "0.0";

  const fetchStudents = () => {
    invalidateStudentQueries();
    statsQuery.refetch();
    pendingFeesQuery.refetch();
  };

  useEffect(() => {
    if (studentsQuery.isError && !studentsQuery.data) {
      const error = studentsQuery.error;
      const serverMessage = error?.response?.data?.message || error?.message;
      addToast(
        serverMessage
          ? `Unable to fetch students: ${serverMessage}`
          : "Unable to fetch students. Please check the server connection.",
        "error",
      );
    }
  }, [studentsQuery.isError, studentsQuery.data, studentsQuery.error, addToast]);

  useEffect(() => {
    setSelectedIds([]);
  }, [
    currentPage,
    pageSize,
    filterClass,
    filterSection,
    filterStatus,
    filterTransport,
    filterFee,
    showFeeWaiverOnly,
    feeWaiverAcademicYear,
  ]);

  // Export handlers (preserved existing logic)
  const exportToExcel = async () => {
    try {
      setIsProcessing(true);
      const res = await api.get("/students", {
        params: buildFilterParams(1, 1000),
      });
      if (!res.data.success || !res.data.data.students?.length) {
        addToast("No student records found to export", "warning");
        return;
      }

      const allStudents = res.data.data.students;
      const csvEscape = (val) => {
        if (val === null || val === undefined) return '""';
        return `"${String(val).replace(/"/g, '""')}"`;
      };

      let displayClass = filterClass === "all" ? "All Classes" : filterClass;
      let displaySection = "";
      if (filterClass.includes("-")) {
        const parts = filterClass.split("-");
        displayClass = parts[0];
        displaySection = `Section ${parts[1]}`;
      }

      const csvRows = [
        [csvEscape("SORABYTE PUBLIC SCHOOL")],
        [
          csvEscape(
            `CLASS ROSTER: ${displayClass} ${displaySection ? `(${displaySection})` : ""}`.trim(),
          ),
        ],
        [
          csvEscape(`Academic Session: ${allStudents[0]?.session || "2026-2027"}`),
          csvEscape(`Total Students: ${allStudents.length}`),
          csvEscape(`Generated: ${new Date().toLocaleDateString("en-IN")}`),
        ],
        [],
        [
          "Roll No",
          "Student ID",
          "Admission No",
          "Full Name",
          "Father's Name",
          "Mother's Name",
          "Mobile Number",
          "Address",
          "Admission Date",
          "Discount (%)",
          "Aadhaar Number",
        ].map(csvEscape),
      ];

      allStudents.forEach((student) => {
        const admDate = student.admissionDate
          ? new Date(student.admissionDate).toLocaleDateString("en-IN")
          : "N/A";
        csvRows.push(
          [
            student.rollNumber || "N/A",
            student.studentId || "PENDING",
            student.admissionNumber || "N/A",
            student.fullName || "N/A",
            student.fatherName || "N/A",
            student.motherName || "N/A",
            student.emergencyContact || student.phone || "N/A",
            student.address || "N/A",
            admDate,
            student.discountPercentage !== undefined
              ? `${student.discountPercentage}%`
              : "0%",
            student.aadhar || "N/A",
          ].map(csvEscape),
        );
      });

      const blob = new Blob([csvRows.map((r) => r.join(",")).join("\n")], {
        type: "text/csv;charset=utf-8;",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `LFES_${filterClass.replace(/\s+/g, "_")}_Roster_${Date.now()}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      addToast("Excel/CSV export completed successfully!", "success");
    } catch (err) {
      console.error("CSV Export failed:", err);
      addToast("Failed to export class roster to CSV", "error");
    } finally {
      setIsProcessing(false);
    }
  };

  const exportToPDF = async () => {
    try {
      setIsProcessing(true);
      const res = await api.get("/students", {
        params: buildFilterParams(1, 1000),
      });
      if (!res.data.success || !res.data.data.students?.length) {
        addToast("No student records found to export", "warning");
        return;
      }

      const allStudents = res.data.data.students;
      const doc = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
      });
      const totalPagesExp = "{total_pages_count}";

      const truncateText = (text, maxWidth, fontStyle = "normal", fontSize = 8) => {
        if (!text) return "";
        doc.setFont("helvetica", fontStyle);
        doc.setFontSize(fontSize);
        if (doc.getTextWidth(text) <= maxWidth) return text;
        let t = text;
        while (t.length > 0 && doc.getTextWidth(`${t}...`) > maxWidth) {
          t = t.slice(0, -1);
        }
        return `${t}...`;
      };

      const drawPageDecorations = () => {
        doc.setFillColor(232, 93, 42);
        doc.rect(0, 0, 210, 6, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(16);
        doc.setTextColor(43, 27, 23);
        doc.text("SORABYTE PUBLIC SCHOOL", 105, 18, { align: "center" });
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9);
        doc.setTextColor(136, 124, 103);
        doc.text(
          "Educating for Excellence  |  Official Student Directory",
          105,
          23,
          { align: "center" },
        );
        doc.setDrawColor(233, 226, 211);
        doc.setLineWidth(0.3);
        doc.line(12, 26, 198, 26);
      };

      const drawTableHeader = (startY) => {
        doc.setFillColor(238, 222, 191);
        doc.rect(12, startY, 186, 8, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.setTextColor(43, 27, 23);
        doc.text("Roll", 14, startY + 5.5);
        doc.text("Student ID / Adm", 23, startY + 5.5);
        doc.text("Full Name / Disc.", 59, startY + 5.5);
        doc.text("Parents (F/M)", 90, startY + 5.5);
        doc.text("Mobile No", 122, startY + 5.5);
        doc.text("Address", 143, startY + 5.5);
        doc.text("Aadhaar No", 175, startY + 5.5);
      };

      const drawFooter = (pageNum) => {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.setTextColor(168, 157, 135);
        doc.text(`Page ${pageNum} of ${totalPagesExp}`, 105, 287, {
          align: "center",
        });
        doc.text("Your School Campus, City, State", 12, 287);
        doc.text("Confidential School Record", 198, 287, { align: "right" });
      };

      let pageNum = 1;
      drawPageDecorations();
      const displayClass = filterClass === "all" ? "All Classes" : filterClass;
      let displaySection = "All Sections";
      let displayClassOnly = displayClass;
      if (filterClass.includes("-")) {
        const parts = filterClass.split("-");
        displayClassOnly = parts[0];
        displaySection = `Section ${parts[1]}`;
      }

      doc.setFillColor(253, 253, 251);
      doc.setDrawColor(233, 226, 211);
      doc.rect(12, 30, 186, 15, "FD");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(43, 27, 23);
      doc.text(`Class: ${displayClassOnly}`, 16, 35.5);
      doc.text(`Section: ${displaySection}`, 16, 40.5);
      doc.text(`Session: ${allStudents[0]?.session || "2026-2027"}`, 85, 35.5);
      doc.text(`Total Students: ${allStudents.length}`, 85, 40.5);
      doc.text(
        `Generated: ${new Date().toLocaleDateString("en-IN")}`,
        145,
        35.5,
      );
      doc.text(
        `Status Filter: ${filterStatus === "all" ? "All Records" : filterStatus === "active" ? "Active Only" : "Inactive Only"}`,
        145,
        40.5,
      );

      let y = 51;
      drawTableHeader(y);
      y += 8;
      const rowHeight = 11;

      allStudents.forEach((student, index) => {
        if (y + rowHeight > 272) {
          drawFooter(pageNum);
          doc.addPage();
          pageNum += 1;
          drawPageDecorations();
          y = 32;
          drawTableHeader(y);
          y += 8;
        }
        if (index % 2 === 1) {
          doc.setFillColor(253, 253, 251);
          doc.rect(12, y, 186, rowHeight, "F");
        }
        doc.setDrawColor(245, 242, 233);
        doc.setLineWidth(0.2);
        doc.line(12, y + rowHeight, 198, y + rowHeight);

        const admDate = student.admissionDate
          ? new Date(student.admissionDate).toLocaleDateString("en-IN")
          : "N/A";
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.setTextColor(43, 27, 23);
        doc.text(truncateText(student.rollNumber || "N/A", 7, "bold", 8.5), 14, y + 4.5);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.text(truncateText(student.studentId || "PENDING", 32, "normal", 8), 23, y + 4.5);
        doc.setFont("helvetica", "bold");
        doc.text(truncateText(student.fullName || "N/A", 28, "bold", 8), 59, y + 4.5);
        doc.setFont("helvetica", "normal");
        doc.text(truncateText(`F: ${student.fatherName || "N/A"}`, 29, "normal", 8), 90, y + 4.5);
        doc.text(truncateText(student.emergencyContact || "N/A", 19, "normal", 8), 122, y + 4.5);

        const addrLines = doc.splitTextToSize(student.address || "N/A", 35);
        doc.text(addrLines[0] || "N/A", 143, y + 4.5);
        doc.setTextColor(63, 63, 70);
        doc.text(truncateText(student.aadhar || "N/A", 22, "normal", 8), 175, y + 4.5);

        doc.setFontSize(7.5);
        doc.setTextColor(136, 124, 103);
        doc.text(`Adm: ${admDate}`, 23, y + 9);
        doc.text(`Disc: ${student.discountPercentage || 0}%`, 59, y + 9);
        doc.text(truncateText(`M: ${student.motherName || "N/A"}`, 29, "normal", 7.5), 90, y + 9);
        if (student.phone && student.phone !== student.emergencyContact) {
          doc.text(truncateText(`Alt: ${student.phone}`, 19, "normal", 7.5), 122, y + 9);
        }
        if (addrLines[1]) {
          doc.text(truncateText(addrLines.slice(1).join(" "), 35, "normal", 7.5), 143, y + 9);
        }
        y += rowHeight;
      });

      drawFooter(pageNum);
      if (typeof doc.putTotalPages === "function") {
        doc.putTotalPages(totalPagesExp);
      }
      doc.save(`LFES_${filterClass.replace(/\s+/g, "_")}_Roster_${Date.now()}.pdf`);
      addToast("PDF export completed successfully!", "success");
    } catch (err) {
      console.error("PDF Export failed:", err);
      addToast("Failed to export class roster to PDF", "error");
    } finally {
      setIsProcessing(false);
    }
  };

  const downloadImportTemplate = () => {
    const headers = [
      "fullName",
      "className",
      "section",
      "rollNumber",
      "fatherName",
      "motherName",
      "dob",
      "gender",
      "phone",
      "emergencyContact",
      "address",
      "transportMode",
    ];
    const sample = [
      "Aarav Kumar",
      "Class 2",
      "A",
      "1",
      "Rajesh Kumar",
      "Sunita Devi",
      "2018-05-14",
      "Male",
      "9876543210",
      "9876543210",
      "City, State",
      "School Bus",
    ];
    const csv = `${headers.join(",")}\n${sample.map((v) => `"${v}"`).join(",")}\n`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "student_import_template.csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    addToast("Import CSV template downloaded", "success");
  };

  const handleDelete = async () => {
    if (!selectedStudent) return;
    setIsProcessing(true);
    try {
      const res = await api.delete(`/students/${selectedStudent._id}`);
      if (res.data.success) {
        addToast("Student record deactivated successfully");
        fetchStudents();
      }
    } catch (error) {
      console.error("Delete student error:", error);
      addToast("Failed to deactivate student record", "error");
    } finally {
      setIsDeleteConfirmOpen(false);
      setIsProcessing(false);
      setSelectedStudent(null);
    }
  };

  const handlePermanentDelete = async () => {
    if (!selectedStudent?._id) return;
    setIsProcessing(true);
    try {
      const res = await api.delete(`/students/${selectedStudent._id}/permanent`);
      if (res.data.success) {
        addToast("Student profile permanently deleted; history preserved");
        setSelectedIds((ids) => ids.filter((id) => id !== selectedStudent._id));
        fetchStudents();
      }
    } catch (error) {
      console.error("Permanent student deletion error:", error);
      addToast(
        error.response?.data?.message || "Failed to permanently delete student",
        "error",
      );
    } finally {
      setIsPermanentDeleteConfirmOpen(false);
      setIsProcessing(false);
      setSelectedStudent(null);
    }
  };

  const handleSelectAll = (e) => {
    if (e.target.checked) {
      setSelectedIds(visibleStudents.map((s) => s._id));
    } else {
      setSelectedIds([]);
    }
  };

  const handleSelectOne = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const resetAllFilters = () => {
    setSearchQuery("");
    setFilterClass("all");
    setFilterSection("all");
    setFilterStatus("all");
    setFilterTransport("all");
    setFilterFee("all");
    setShowFeeWaiverOnly(false);
    setCurrentPage(1);
  };

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    filterClass !== "all" ||
    filterSection !== "all" ||
    filterStatus !== "all" ||
    filterTransport !== "all" ||
    filterFee !== "all" ||
    showFeeWaiverOnly;

  const pageNumbers = buildPageNumbers(safeCurrentPage, totalPages);

  return (
    <div
      className={`sr-page ${selectedIds.length > 0 ? "sr-page--has-bulk" : ""}`}
    >
      {/* 1. Top Row: 4 KPI Stats Cards + Student Registry Hero Banner */}
      <div className="sr-top-grid">
        <div className="sr-stats-grid">
          <button
            type="button"
            className={`sr-stat-card ${filterStatus === "all" && !showFeeWaiverOnly ? "is-active" : ""}`}
            onClick={() => {
              setFilterStatus("all");
              setShowFeeWaiverOnly(false);
              setCurrentPage(1);
            }}
          >
            <span className="sr-stat-icon sr-stat-icon--indigo">
              <Users size={20} strokeWidth={2} />
            </span>
            <div className="sr-stat-body">
              <div className="sr-stat-label">Total Students</div>
              <div className="sr-stat-value-row">
                <span className="sr-stat-value">
                  {stats.total.toLocaleString("en-IN")}
                </span>
              </div>
            </div>
          </button>

          <button
            type="button"
            className={`sr-stat-card ${filterStatus === "active" ? "is-active" : ""}`}
            onClick={() => {
              setFilterStatus((prev) => (prev === "active" ? "all" : "active"));
              setCurrentPage(1);
            }}
          >
            <span className="sr-stat-icon sr-stat-icon--green">
              <CheckCircle2 size={20} strokeWidth={2} />
            </span>
            <div className="sr-stat-body">
              <div className="sr-stat-label">Active Students</div>
              <div className="sr-stat-value-row">
                <span className="sr-stat-value">
                  {stats.active.toLocaleString("en-IN")}
                </span>
                <span className="sr-stat-pill">{activePct}%</span>
              </div>
            </div>
          </button>

          <button
            type="button"
            className="sr-stat-card"
            onClick={() => navigate("/admissions/requests")}
          >
            <span className="sr-stat-icon sr-stat-icon--amber">
              <Hourglass size={20} strokeWidth={2} />
            </span>
            <div className="sr-stat-body">
              <div className="sr-stat-label">Pending Admissions</div>
              <div className="sr-stat-value-row">
                <span className="sr-stat-value">
                  {stats.pendingAdmissions.toLocaleString("en-IN")}
                </span>
              </div>
            </div>
          </button>

          <button
            type="button"
            className={`sr-stat-card ${filterStatus === "inactive" ? "is-active" : ""}`}
            onClick={() => {
              setFilterStatus((prev) =>
                prev === "inactive" ? "all" : "inactive",
              );
              setCurrentPage(1);
            }}
          >
            <span className="sr-stat-icon sr-stat-icon--blue">
              <GraduationCap size={20} strokeWidth={2} />
            </span>
            <div className="sr-stat-body">
              <div className="sr-stat-label">Alumni / Inactive</div>
              <div className="sr-stat-value-row">
                <span className="sr-stat-value">
                  {stats.inactive.toLocaleString("en-IN")}
                </span>
              </div>
            </div>
          </button>
        </div>

        <div className="sr-hero-card">
          <h2>Student Registry</h2>
          <p>{stats.total.toLocaleString("en-IN")} Students</p>
          <GraduationCap size={66} strokeWidth={1.3} className="sr-hero-art" />
        </div>
      </div>

      {/* 2. Main 2-Column Workspace: Directory Card + Quick Actions Sidebar */}
      <div className="sr-workspace">
        {/* LEFT: Compact Filter Toolbar + Table/Grid + Pagination */}
        <section className="sr-main-card">
          {/* Compact Filter & Search Row */}
          <div className="sr-toolbar">
            <div className="sr-search-box">
              <Search size={15} className="sr-search-icon" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Search students (name, roll, admission no, ID...)"
                className="sr-search-input"
              />
              {searchQuery && (
                <button
                  type="button"
                  className="sr-search-clear"
                  onClick={() => {
                    setSearchQuery("");
                    setCurrentPage(1);
                  }}
                  aria-label="Clear search"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {/* Class Filter */}
            <RegistryDropdown
              prefix="Class"
              value={filterClass}
              clearable
              clearValue="all"
              searchable={classes.length > 6}
              searchPlaceholder="Search class..."
              ariaLabel="Filter by class"
              options={[
                { value: "all", label: "All Classes" },
                ...classes.map((c) => ({
                  value: c.name,
                  label: c.name,
                })),
              ]}
              onChange={(val) => {
                setFilterClass(val);
                setCurrentPage(1);
              }}
            />

            {/* Status Filter */}
            <RegistryDropdown
              prefix="Status"
              value={filterStatus}
              clearable
              clearValue="all"
              ariaLabel="Filter by status"
              options={[
                { value: "all", label: "All Statuses" },
                { value: "active", label: "Active" },
                { value: "inactive", label: "Inactive" },
              ]}
              onChange={(val) => {
                setFilterStatus(val);
                setCurrentPage(1);
              }}
            />

            {/* Transport Filter */}
            <RegistryDropdown
              prefix="Transport"
              value={filterTransport}
              clearable
              clearValue="all"
              ariaLabel="Filter by transport"
              options={[
                { value: "all", label: "All" },
                { value: "School Bus", label: "Bus" },
                { value: "Private", label: "Private" },
                { value: "Self", label: "Self" },
                { value: "Walking", label: "Walking" },
              ]}
              onChange={(val) => {
                setFilterTransport(val);
                setCurrentPage(1);
              }}
            />

            {/* Fee Status Filter */}
            <RegistryDropdown
              prefix="Fee"
              value={filterFee}
              clearable
              clearValue="all"
              ariaLabel="Filter by fee status"
              options={[
                { value: "all", label: "All" },
                { value: "paid", label: "Paid" },
                { value: "pending", label: "Pending" },
              ]}
              onChange={(val) => {
                setFilterFee(val);
                setCurrentPage(1);
              }}
            />

            <div className="sr-toolbar-end">
              <div className="sr-view-toggle" role="group" aria-label="View mode">
                <button
                  type="button"
                  className={`sr-view-btn ${viewMode === "list" ? "is-active" : ""}`}
                  onClick={() => setViewMode("list")}
                  title="List View"
                  aria-label="List View"
                >
                  <List size={15} />
                </button>
                <button
                  type="button"
                  className={`sr-view-btn ${viewMode === "grid" ? "is-active" : ""}`}
                  onClick={() => setViewMode("grid")}
                  title="Grid View"
                  aria-label="Grid View"
                >
                  <LayoutGrid size={15} />
                </button>
              </div>

              <button
                type="button"
                className={`sr-more-btn ${isMoreFiltersOpen || showFeeWaiverOnly ? "is-open" : ""}`}
                onClick={() => setIsMoreFiltersOpen((v) => !v)}
              >
                <SlidersHorizontal size={14} />
                <span>More Filters</span>
              </button>
            </div>
          </div>

          {/* Collapsible More Filters Drawer */}
          {(isMoreFiltersOpen || showFeeWaiverOnly) && (
            <div className="sr-more-drawer">
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setShowFeeWaiverOnly((v) => !v);
                    setCurrentPage(1);
                  }}
                  className={`sr-waiver-btn ${showFeeWaiverOnly ? "is-active" : ""}`}
                >
                  <ShieldCheck size={14} />
                  <span>100% Fee Waiver Students</span>
                  {showFeeWaiverOnly && <span>({totalRecords})</span>}
                </button>
              )}

              {isAdmin && showFeeWaiverOnly && (
                <RegistryDropdown
                  compact
                  value={feeWaiverAcademicYear}
                  ariaLabel="Fee waiver academic year"
                  options={[
                    {
                      value: `${currentYearStart - 1}-${currentYearStart}`,
                      label: `${currentYearStart - 1}-${currentYearStart}`,
                    },
                    {
                      value: `${currentYearStart}-${currentYearStart + 1}`,
                      label: `${currentYearStart}-${currentYearStart + 1}`,
                    },
                    {
                      value: `${currentYearStart + 1}-${currentYearStart + 2}`,
                      label: `${currentYearStart + 1}-${currentYearStart + 2}`,
                    },
                  ]}
                  onChange={(val) => {
                    setFeeWaiverAcademicYear(val);
                    setCurrentPage(1);
                  }}
                />
              )}

              {hasActiveFilters && (
                <button
                  type="button"
                  className="sr-reset-link"
                  onClick={resetAllFilters}
                >
                  Reset All Filters
                </button>
              )}
            </div>
          )}

          {/* Directory Body */}
          {loading ? (
            <div style={{ padding: 20 }}>
              <TableSkeleton rows={6} columns={8} />
            </div>
          ) : visibleStudents.length === 0 ? (
            <div style={{ padding: "28px 16px" }}>
              <EmptyState
                title="No students found"
                description={
                  showFeeWaiverOnly
                    ? "No students found with an active 100% fee waiver."
                    : hasActiveFilters
                      ? "No records matched your current search or filter criteria."
                      : "Start enrolling your students to see them in the directory."
                }
                actionLabel={
                  hasActiveFilters ? "Reset Filters" : "Enroll New Student"
                }
                onAction={() =>
                  hasActiveFilters
                    ? resetAllFilters()
                    : navigate("/students/new")
                }
              />
            </div>
          ) : viewMode === "list" ? (
            <>
              {/* Desktop Table */}
              <div className="sr-table-wrap" ref={actionMenuContainerRef}>
                <table className="sr-table">
                  <thead>
                    <tr>
                      <th>
                        <input
                          type="checkbox"
                          className="sr-checkbox"
                          aria-label="Select all students on page"
                          checked={
                            visibleStudents.length > 0 &&
                            visibleStudents.every((s) =>
                              selectedIds.includes(s._id),
                            )
                          }
                          onChange={handleSelectAll}
                        />
                      </th>
                      <th>Student Details</th>
                      <th>Admission No</th>
                      <th>Student ID</th>
                      <th>Class &amp; Section</th>
                      <th>Status</th>
                      <th>Transport</th>
                      <th>Fee Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleStudents.map((student) => {
                      const photoUrl = resolveStudentPhotoUrl(student, apiHost);
                      const isSelected = selectedIds.includes(student._id);
                      const isActive = (student.status || "Active") === "Active";
                      const TransportIcon = getTransportIcon(
                        student.transportMode,
                      );
                      const feeState = getStudentFeeState(student);
                      const isMenuOpen = openActionMenuId === student._id;

                      return (
                        <tr
                          key={student._id}
                          className={isSelected ? "is-selected" : ""}
                        >
                          <td>
                            <input
                              type="checkbox"
                              className="sr-checkbox"
                              aria-label={`Select ${student.fullName}`}
                              checked={isSelected}
                              onChange={() => handleSelectOne(student._id)}
                            />
                          </td>
                          <td>
                            <div className="sr-student-cell">
                              <div className="sr-avatar">
                                {photoUrl ? (
                                  <img
                                    src={photoUrl}
                                    alt={student.fullName || "Student"}
                                  />
                                ) : (
                                  <span>
                                    {student.fullName
                                      ? student.fullName.charAt(0)
                                      : "S"}
                                  </span>
                                )}
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <p
                                  className="sr-student-name"
                                  onClick={() =>
                                    navigate(
                                      `/students/${student.studentId || student._id}`,
                                    )
                                  }
                                >
                                  {student.fullName}
                                </p>
                                <p className="sr-student-sub">
                                  Roll No: {student.rollNumber || "N/A"}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="sr-mono">
                            {student.admissionNumber || "N/A"}
                          </td>
                          <td>
                            <span className="sr-id-pill">
                              {student.studentId || "PENDING"}
                            </span>
                          </td>
                          <td>
                            <span className="sr-class-tag">
                              {student.className} - {student.section}
                            </span>
                          </td>
                          <td>
                            <span
                              className={`sr-pill ${isActive ? "sr-pill--green" : "sr-pill--red"}`}
                            >
                              <span className="sr-pill-dot" />
                              {student.status || "Active"}
                            </span>
                          </td>
                          <td>
                            <span className="sr-transport-cell">
                              <TransportIcon size={14} />
                              <span>
                                {getTransportLabel(student.transportMode)}
                              </span>
                            </span>
                          </td>
                          <td>
                            <span
                              className={`sr-pill ${feeState.cls}`}
                              title={
                                feeState.amount > 0
                                  ? `Pending due: ₹${feeState.amount.toLocaleString("en-IN")}`
                                  : feeState.label
                              }
                            >
                              <span className="sr-pill-dot" />
                              {feeState.label}
                            </span>
                          </td>
                          <td>
                            <div className="sr-actions">
                              <button
                                type="button"
                                className="sr-action-btn"
                                title="View Profile"
                                aria-label="View Profile"
                                onClick={() =>
                                  navigate(
                                    `/students/${student.studentId || student._id}`,
                                  )
                                }
                              >
                                <Eye size={15} />
                              </button>
                              <button
                                type="button"
                                className="sr-action-btn"
                                title="Print ID Card"
                                aria-label="Print ID Card"
                                onClick={() =>
                                  navigate(
                                    `/students/${student.studentId || student._id}/idcard`,
                                  )
                                }
                              >
                                <Contact2 size={15} />
                              </button>
                              <button
                                type="button"
                                className="sr-action-btn"
                                title="Edit Student"
                                aria-label="Edit Student"
                                onClick={() =>
                                  navigate(`/students/edit/${student._id}`)
                                }
                              >
                                <Edit2 size={15} />
                              </button>
                              <button
                                type="button"
                                className="sr-action-btn"
                                title="More Actions"
                                aria-label="More Actions"
                                onClick={() =>
                                  setOpenActionMenuId((prev) =>
                                    prev === student._id ? null : student._id,
                                  )
                                }
                              >
                                <MoreVertical size={15} />
                              </button>

                              {isMenuOpen && (
                                <div className="sr-row-menu">
                                  <button
                                    type="button"
                                    className="sr-row-menu-item"
                                    onClick={() => {
                                      setOpenActionMenuId(null);
                                      setSelectedIds([student._id]);
                                      setIsBulkMigrateOpen(true);
                                    }}
                                  >
                                    <Layers size={14} /> Transfer / Shift Class
                                  </button>
                                  {isAdmin && (
                                    <button
                                      type="button"
                                      className="sr-row-menu-item sr-row-menu-item--amber"
                                      onClick={() => {
                                        setOpenActionMenuId(null);
                                        setSelectedStudent(student);
                                        setIsDeleteConfirmOpen(true);
                                      }}
                                    >
                                      <UserMinus size={14} /> Deactivate Student
                                    </button>
                                  )}
                                  {isAdmin && (
                                    <button
                                      type="button"
                                      className="sr-row-menu-item sr-row-menu-item--red"
                                      onClick={() => {
                                        setOpenActionMenuId(null);
                                        setSelectedStudent(student);
                                        setIsPermanentDeleteConfirmOpen(true);
                                      }}
                                    >
                                      <Trash2 size={14} /> Delete Permanently
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card List (< 768px) */}
              <div className="sr-mobile-list">
                {visibleStudents.map((student) => {
                  const photoUrl = resolveStudentPhotoUrl(student, apiHost);
                  const isSelected = selectedIds.includes(student._id);
                  const isActive = (student.status || "Active") === "Active";
                  const TransportIcon = getTransportIcon(student.transportMode);
                  const feeState = getStudentFeeState(student);

                  return (
                    <div
                      key={student._id}
                      className={`sr-mobile-card ${isSelected ? "is-selected" : ""}`}
                    >
                      <div className="sr-mobile-top">
                        <div className="sr-student-cell" style={{ minWidth: 0 }}>
                          <input
                            type="checkbox"
                            className="sr-checkbox"
                            checked={isSelected}
                            onChange={() => handleSelectOne(student._id)}
                          />
                          <div className="sr-avatar">
                            {photoUrl ? (
                              <img
                                src={photoUrl}
                                alt={student.fullName || "Student"}
                              />
                            ) : (
                              <span>
                                {student.fullName
                                  ? student.fullName.charAt(0)
                                  : "S"}
                              </span>
                            )}
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <p
                              className="sr-student-name"
                              onClick={() =>
                                navigate(
                                  `/students/${student.studentId || student._id}`,
                                )
                              }
                            >
                              {student.fullName}
                            </p>
                            <p className="sr-student-sub">
                              Roll: {student.rollNumber || "N/A"} •{" "}
                              {student.studentId || "PENDING"}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`sr-pill ${isActive ? "sr-pill--green" : "sr-pill--red"}`}
                        >
                          <span className="sr-pill-dot" />
                          {student.status || "Active"}
                        </span>
                      </div>

                      <div className="sr-grid-meta">
                        <div className="sr-meta-box">
                          <span className="sr-meta-label">Class &amp; Sec</span>
                          <span className="sr-meta-val">
                            {student.className} - {student.section}
                          </span>
                        </div>
                        <div className="sr-meta-box">
                          <span className="sr-meta-label">Admission No</span>
                          <span className="sr-meta-val sr-mono">
                            {student.admissionNumber || "N/A"}
                          </span>
                        </div>
                      </div>

                      <div className="sr-mobile-actions">
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 8,
                          }}
                        >
                          <span className="sr-transport-cell">
                            <TransportIcon size={13} />
                            <span>
                              {getTransportLabel(student.transportMode)}
                            </span>
                          </span>
                          <span className={`sr-pill ${feeState.cls}`}>
                            <span className="sr-pill-dot" />
                            {feeState.label}
                          </span>
                        </div>

                        <div className="sr-actions">
                          <button
                            type="button"
                            className="sr-action-btn"
                            title="View Profile"
                            onClick={() =>
                              navigate(
                                `/students/${student.studentId || student._id}`,
                              )
                            }
                          >
                            <Eye size={15} />
                          </button>
                          <button
                            type="button"
                            className="sr-action-btn"
                            title="Print ID Card"
                            onClick={() =>
                              navigate(
                                `/students/${student.studentId || student._id}/idcard`,
                              )
                            }
                          >
                            <Contact2 size={15} />
                          </button>
                          <button
                            type="button"
                            className="sr-action-btn"
                            title="Edit Student"
                            onClick={() =>
                              navigate(`/students/edit/${student._id}`)
                            }
                          >
                            <Edit2 size={15} />
                          </button>
                          <button
                            type="button"
                            className="sr-action-btn"
                            title="Transfer Class"
                            onClick={() => {
                              setSelectedIds([student._id]);
                              setIsBulkMigrateOpen(true);
                            }}
                          >
                            <Layers size={15} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            /* Grid View */
            <div className="sr-grid-view">
              {visibleStudents.map((student) => {
                const photoUrl = resolveStudentPhotoUrl(student, apiHost);
                const isSelected = selectedIds.includes(student._id);
                const isActive = (student.status || "Active") === "Active";
                const TransportIcon = getTransportIcon(student.transportMode);
                const feeState = getStudentFeeState(student);

                return (
                  <div
                    key={student._id}
                    className={`sr-grid-card ${isSelected ? "is-selected" : ""}`}
                  >
                    <input
                      type="checkbox"
                      className="sr-checkbox sr-grid-check"
                      checked={isSelected}
                      onChange={() => handleSelectOne(student._id)}
                    />
                    <div className="sr-student-cell">
                      <div className="sr-avatar">
                        {photoUrl ? (
                          <img
                            src={photoUrl}
                            alt={student.fullName || "Student"}
                          />
                        ) : (
                          <span>
                            {student.fullName
                              ? student.fullName.charAt(0)
                              : "S"}
                          </span>
                        )}
                      </div>
                      <div style={{ minWidth: 0, paddingRight: 18 }}>
                        <p
                          className="sr-student-name"
                          onClick={() =>
                            navigate(
                              `/students/${student.studentId || student._id}`,
                            )
                          }
                        >
                          {student.fullName}
                        </p>
                        <p className="sr-student-sub">
                          Roll No: {student.rollNumber || "N/A"}
                        </p>
                      </div>
                    </div>

                    <div className="sr-grid-meta">
                      <div className="sr-meta-box">
                        <span className="sr-meta-label">Class &amp; Sec</span>
                        <span className="sr-meta-val">
                          {student.className} - {student.section}
                        </span>
                      </div>
                      <div className="sr-meta-box">
                        <span className="sr-meta-label">Student ID</span>
                        <span className="sr-meta-val sr-mono">
                          {student.studentId || "PENDING"}
                        </span>
                      </div>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <span className="sr-transport-cell">
                        <TransportIcon size={13} />
                        <span>{getTransportLabel(student.transportMode)}</span>
                      </span>
                      <span className={`sr-pill ${feeState.cls}`}>
                        <span className="sr-pill-dot" />
                        {feeState.label}
                      </span>
                    </div>

                    <div className="sr-grid-foot">
                      <span
                        className={`sr-pill ${isActive ? "sr-pill--green" : "sr-pill--red"}`}
                      >
                        <span className="sr-pill-dot" />
                        {student.status || "Active"}
                      </span>
                      <div className="sr-actions">
                        <button
                          type="button"
                          className="sr-action-btn"
                          title="View Profile"
                          onClick={() =>
                            navigate(
                              `/students/${student.studentId || student._id}`,
                            )
                          }
                        >
                          <Eye size={15} />
                        </button>
                        <button
                          type="button"
                          className="sr-action-btn"
                          title="Print ID Card"
                          onClick={() =>
                            navigate(
                              `/students/${student.studentId || student._id}/idcard`,
                            )
                          }
                        >
                          <Contact2 size={15} />
                        </button>
                        <button
                          type="button"
                          className="sr-action-btn"
                          title="Edit Student"
                          onClick={() =>
                            navigate(`/students/edit/${student._id}`)
                          }
                        >
                          <Edit2 size={15} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Bottom Pagination Bar */}
          {totalRecords > 0 && (
            <div className="sr-pagination">
              <span>
                Showing <strong>{rangeStart}</strong> –{" "}
                <strong>{rangeEnd}</strong> of{" "}
                <strong>{totalRecords.toLocaleString("en-IN")}</strong> students
              </span>

              <div className="sr-pagination-right">
                <div className="sr-page-size-wrap">
                  <span>Rows per page:</span>
                  <RegistryDropdown
                    compact
                    value={pageSize}
                    ariaLabel="Rows per page"
                    options={[
                      { value: 10, label: "10" },
                      { value: 25, label: "25" },
                      { value: 50, label: "50" },
                      { value: 100, label: "100" },
                    ]}
                    onChange={(val) => {
                      setPageSize(Number(val));
                      setCurrentPage(1);
                    }}
                  />
                </div>

                <div className="sr-page-btns">
                  <button
                    type="button"
                    className="sr-page-btn"
                    disabled={safeCurrentPage <= 1}
                    onClick={() => setCurrentPage(1)}
                    aria-label="First page"
                  >
                    <ChevronsLeft size={14} />
                  </button>
                  <button
                    type="button"
                    className="sr-page-btn"
                    disabled={safeCurrentPage <= 1}
                    onClick={() =>
                      setCurrentPage((p) => Math.max(1, p - 1))
                    }
                    aria-label="Previous page"
                  >
                    <ChevronLeft size={14} />
                  </button>

                  {pageNumbers.map((item) =>
                    typeof item === "string" ? (
                      <span key={item} className="sr-page-ellipsis">
                        …
                      </span>
                    ) : (
                      <button
                        type="button"
                        key={item}
                        className={`sr-page-btn ${item === safeCurrentPage ? "is-active" : ""}`}
                        onClick={() => setCurrentPage(item)}
                      >
                        {item}
                      </button>
                    ),
                  )}

                  <button
                    type="button"
                    className="sr-page-btn"
                    disabled={safeCurrentPage >= totalPages}
                    onClick={() =>
                      setCurrentPage((p) => Math.min(totalPages, p + 1))
                    }
                    aria-label="Next page"
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* RIGHT: Quick Actions Sidebar */}
        <aside className="sr-quick-card" aria-label="Quick Actions">
          <h3 className="sr-quick-title">Quick Actions</h3>

          <button
            type="button"
            className="sr-quick-btn sr-quick-btn--primary"
            onClick={() => navigate("/students/new")}
          >
            <PlusCircle size={17} />
            <span>Enroll New Student</span>
          </button>

          <button
            type="button"
            className="sr-quick-btn"
            onClick={() => setIsImportModalOpen(true)}
          >
            <Upload size={17} />
            <span>Bulk Import (Excel)</span>
          </button>

          <button
            type="button"
            className="sr-quick-btn"
            onClick={() => setIsExportMenuOpen((v) => !v)}
          >
            <Download size={17} />
            <span>Export List (Excel/PDF)</span>
          </button>

          {isExportMenuOpen && (
            <div className="sr-quick-sub-actions">
              <button
                type="button"
                disabled={isProcessing}
                onClick={exportToExcel}
                className="sr-quick-mini-btn sr-quick-mini-btn--green"
              >
                <FileSpreadsheet size={13} />
                <span>Excel</span>
              </button>
              <button
                type="button"
                disabled={isProcessing}
                onClick={exportToPDF}
                className="sr-quick-mini-btn"
              >
                <FileText size={13} />
                <span>PDF</span>
              </button>
            </div>
          )}

          <button
            type="button"
            className="sr-quick-btn"
            onClick={() => navigate("/classes")}
          >
            <Layers size={17} />
            <span>Manage Classes &amp; Sections</span>
          </button>

          <button
            type="button"
            className="sr-quick-btn"
            onClick={() => {
              if (selectedIds.length > 0) {
                navigate(`/students/bulk-idcards?ids=${selectedIds.join(",")}`);
              } else {
                navigate("/id-cards");
              }
            }}
          >
            <Printer size={17} />
            <span>
              {selectedIds.length > 0
                ? `Print ID Cards (${selectedIds.length})`
                : "Print ID Cards"}
            </span>
          </button>
        </aside>
      </div>

      {/* Floating Bulk Selection Bar */}
      {selectedIds.length > 0 && (
        <div className="fixed bottom-3 sm:bottom-6 left-1/2 -translate-x-1/2 w-[calc(100vw-1.5rem)] sm:w-auto max-w-2xl bg-slate-900/95 backdrop-blur-md border border-slate-700 text-white p-3 sm:px-6 sm:py-3.5 rounded-2xl shadow-2xl z-[99] flex flex-col sm:flex-row items-center justify-between gap-3 sm:gap-6">
          <div className="flex items-center justify-between w-full sm:w-auto gap-3">
            <span className="text-xs sm:text-sm font-bold whitespace-nowrap">
              {selectedIds.length}{" "}
              {selectedIds.length === 1 ? "student" : "students"} selected
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="sm:hidden px-2.5 py-1 bg-slate-800 text-[11px] font-bold text-slate-200 rounded-lg"
            >
              Clear
            </button>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setIsBulkMigrateOpen(true)}
              className="flex-1 sm:flex-initial px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-xs font-bold text-white rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Layers size={14} /> Migrate ({selectedIds.length})
            </button>
            <button
              type="button"
              onClick={() =>
                navigate(`/students/bulk-idcards?ids=${selectedIds.join(",")}`)
              }
              className="flex-1 sm:flex-initial px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Contact2 size={14} /> ID Cards ({selectedIds.length})
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="hidden sm:inline-flex px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 rounded-xl cursor-pointer"
            >
              Deselect
            </button>
          </div>
        </div>
      )}

      {/* Bulk Import Info Modal */}
      {isImportModalOpen && (
        <div
          className="sr-modal-backdrop"
          onClick={() => setIsImportModalOpen(false)}
        >
          <div
            className="sr-modal-card"
            onClick={(e) => e.stopPropagation()}
          >
            <h3>Bulk Import (Excel / CSV)</h3>
            <p>
              Excel/CSV file upload parser is not connected yet. You can download
              the formatted sample CSV template now or enroll students through
              the Direct Admission form.
            </p>
            <div className="sr-modal-actions">
              <button
                type="button"
                className="sr-btn-ghost"
                onClick={downloadImportTemplate}
              >
                <DownloadCloud size={15} /> Download CSV Template
              </button>
              <button
                type="button"
                className="sr-btn-solid"
                onClick={() => {
                  setIsImportModalOpen(false);
                  navigate("/students/new");
                }}
              >
                Open Enroll Form
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Migration Modal */}
      <BulkMigrationModal
        isOpen={isBulkMigrateOpen}
        onClose={() => setIsBulkMigrateOpen(false)}
        selectedStudents={rawStudents.filter((s) =>
          selectedIds.includes(s._id),
        )}
        classes={classes}
        onSuccess={() => {
          setSelectedIds([]);
          fetchStudents();
        }}
      />

      {/* Deactivate & Delete Confirm Modals */}
      <ConfirmModal
        isOpen={isDeleteConfirmOpen}
        onClose={() => setIsDeleteConfirmOpen(false)}
        onConfirm={handleDelete}
        loading={isProcessing}
        title="Deactivate Student"
        message={`Are you sure you want to deactivate ${selectedStudent?.fullName}? The student profile and all history will remain saved. You can activate the student again later.`}
      />
      <ConfirmModal
        isOpen={isPermanentDeleteConfirmOpen}
        onClose={() => setIsPermanentDeleteConfirmOpen(false)}
        onConfirm={handlePermanentDelete}
        loading={isProcessing}
        title="Permanently Delete Student Profile"
        message={`This will permanently delete ${selectedStudent?.fullName}'s student profile. Attendance, exam marks, fee ledgers, payment transactions and migration history will be preserved. This action cannot be undone. Continue?`}
      />
    </div>
  );
};

export default StudentList;
