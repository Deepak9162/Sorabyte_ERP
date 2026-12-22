import React, { useState, useEffect, useMemo, useRef } from "react";
import { useLocation } from "react-router-dom";
import api from "../services/api";
import {
  Search,
  User,
  CheckCircle,
  ChevronRight,
  ChevronDown,
  AlertCircle,
  BookOpen,
  CreditCard,
  Wallet,
  TrendingUp,
  Download,
  ArrowUpRight,
  History,
  Printer,
  ShieldCheck,
  HelpCircle,
  Layers,
  Coins,
  FileSpreadsheet,
  Clock,
  Sparkles,
  Users,
  Filter,
  Check,
  Plus,
  Trash2,
  Tag,
  MessageCircle
} from "lucide-react";
import Button from "../components/ui/Button";
import Input from "../components/ui/Input";
import Modal from "../components/ui/Modal";
import AppCombobox from "../components/ui/AppCombobox";
import { useToast } from "../context/ToastContext";
import { cn } from "../utils/cn";
import { formatToINR } from "../utils/format";
import { getLegacyBackDueRows } from "../utils/legacyBackDue";
import ReceiptPreview from "../components/ui/ReceiptPreview";
import { useAuth } from "../context/AuthContext";
import V2FeePaymentWorkspace from "../components/V2FeePaymentWorkspace";
import V2FeeReliefWorkspace from "../components/V2FeeReliefWorkspace";
import "../styles/FeeCollectionDashboard.css";

const academicMonthOrder = [
  'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December', 'January', 'February', 'March'
];

const pickDefaultSession = (rows) => {
  if (!Array.isArray(rows) || !rows.length) return null;
  const active = rows.find((item) => item.isActive === true && item.status === "ACTIVE");
  if (active) return active;
  const nowMs = Date.now();
  const current = rows.find((item) => {
    if (item.status === "ARCHIVED") return false;
    const start = item.startDate ? new Date(item.startDate).getTime() : NaN;
    const end = item.endDate ? new Date(item.endDate).getTime() : NaN;
    return Number.isFinite(start) && Number.isFinite(end) && start <= nowMs && nowMs <= end;
  });
  if (current) return current;
  const nonFuture = rows
    .filter((item) => item.status !== "ARCHIVED" && item.startDate && new Date(item.startDate).getTime() <= nowMs)
    .sort((a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime());
  if (nonFuture.length) return nonFuture[0];
  return rows.find((item) => item.status !== "ARCHIVED") || rows[0];
};

const REPORTING_STATUS_META = {
  NO_EXPECTED: { label: "No expected", className: "bg-zinc-100 text-zinc-500" },
  NO_EXPECTED_WITH_COLLECTION: { label: "Unscheduled", className: "bg-indigo-50 text-indigo-600" },
  NO_COLLECTION: { label: "No collection", className: "bg-rose-50 text-rose-600" },
  PARTIAL: { label: "Partial", className: "bg-amber-50 text-amber-700" },
  FULLY_COLLECTED: { label: "Fully collected", className: "bg-emerald-50 text-emerald-700" },
  FUTURE: { label: "Future", className: "bg-sky-50 text-sky-600" },
};

const getFirstUnpaidMonth = (monthlyBreakdown) => {
  if (!monthlyBreakdown || !Array.isArray(monthlyBreakdown)) return null;
  const sorted = [...monthlyBreakdown].sort((a, b) => {
    return academicMonthOrder.indexOf(a.month) - academicMonthOrder.indexOf(b.month);
  });
  return sorted.find((m) => m.status === "DUE" || m.status === "PARTIAL");
};

const FeeCollection = () => {
  const { addToast } = useToast();
  const location = useLocation();
  const { user } = useAuth();

  // Core State variables
  const [classes, setClasses] = useState([]);
  const [selectedClass, setSelectedClass] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [student, setStudent] = useState(null);
  // Preserve the last fully loaded student across receipt-modal state transitions.
  const activeStudentRef = useRef(null);
  const [loading, setLoading] = useState(false);



  const [amount, setAmount] = useState("");
  const [paymentMode, setPaymentMode] = useState("CASH");
  const [isSuccessModalOpen, setIsSuccessModalOpen] = useState(false);
  const receiptRef = useRef(null);
  const paymentSubmissionRef = useRef(false);
  const [transaction, setTransaction] = useState(null);
  const [whatsappStatus, setWhatsappStatus] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [currentStep, setCurrentStep] = useState("selector"); // selector, active
  const [selectedMonths, setSelectedMonths] = useState([]);
  const [includeTransport, setIncludeTransport] = useState(false);
  const [includeBackDue, setIncludeBackDue] = useState(false);
  const [isEditingTransportFee, setIsEditingTransportFee] = useState(false);
  const [tempTransportFee, setTempTransportFee] = useState("");
  const [isUpdatingFee, setIsUpdatingFee] = useState(false);

  const [classSummary, setClassSummary] = useState(null);
  const [isSummaryLoading, setIsSummaryLoading] = useState(false);
  const [dashboardSessions, setDashboardSessions] = useState([]);
  const [dashboardSessionsError, setDashboardSessionsError] = useState("");
  const [dashboardSessionsLoading, setDashboardSessionsLoading] = useState(true);
  const [dashboardSessionId, setDashboardSessionId] = useState("");
  const [dashboardScope, setDashboardScope] = useState("V2_PAISE"); // "V2_PAISE" | "LEGACY_RUPEES"
  const [dashboardMetrics, setDashboardMetrics] = useState(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState("");
  const [dashboardErrorStatus, setDashboardErrorStatus] = useState(null);
  const [legacyDashboard, setLegacyDashboard] = useState(null);
  const [legacyDashboardLoading, setLegacyDashboardLoading] = useState(false);
  const [legacyDashboardError, setLegacyDashboardError] = useState("");
  const [legacyDashboardErrorStatus, setLegacyDashboardErrorStatus] = useState(null);
  const v2DashboardSeqRef = useRef(0);
  const legacyDashboardSeqRef = useRef(0);
  const [studentLedgerSessionId, setStudentLedgerSessionId] = useState("");
  const legacySessionLoadRef = useRef(0);
  const academicYear = dashboardSessions.find((session) => String(session._id) === String(dashboardSessionId))?.sessionName || "";
  const [studentLedgerClassification, setStudentLedgerClassification] = useState(null);
  const [v2StudentLedgerData, setV2StudentLedgerData] = useState(null);
  const handleLedgerClassificationChange = React.useCallback((value) => {
    setStudentLedgerClassification(value);
    if (value?.ledgerVersion !== 'V2_PAISE') setShowV2FeeReliefPanel(false);
  }, []);
  const handleV2LedgerDataChange = React.useCallback((value) => setV2StudentLedgerData(value), []);


  // Redesign UX State variables


  const [recentStudents, setRecentStudents] = useState([]);


  // Due Date & Timeline Filter State variables
  const [monthlyFeeDueDate, setMonthlyFeeDueDate] = useState(10);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [selectedDueDate, setSelectedDueDate] = useState(10);
  const [timelineFilter, setTimelineFilter] = useState("ALL");
  const [legacyActivityTab, setLegacyActivityTab] = useState("ALL");

  // Roster, stats & mobile filter states
  const [pendingStudents, setPendingStudents] = useState([]);
  const [classStudents, setClassStudents] = useState([]);
  const [studentMatches, setStudentMatches] = useState([]);
  const [isClassStudentsLoading, setIsClassStudentsLoading] = useState(false);
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);

  // Custom Fee State variables
  const [isAddCustomFeeModalOpen, setIsAddCustomFeeModalOpen] = useState(false);
  const [customFeeName, setCustomFeeName] = useState("");
  const [customFeeAmount, setCustomFeeAmount] = useState("");
  const [customFeeRemarks, setCustomFeeRemarks] = useState("");
  const [isSavingCustomFee, setIsSavingCustomFee] = useState(false);
  const [selectedCustomFees, setSelectedCustomFees] = useState([]);
  const [deletingCustomFeeId, setDeletingCustomFeeId] = useState(null);
  const [showFeeWaiverPanel, setShowFeeWaiverPanel] = useState(false);
  const [showV2FeeReliefPanel, setShowV2FeeReliefPanel] = useState(false);
  const [waiverAcademicYear, setWaiverAcademicYear] = useState(academicYear);
  const [waiverSearch, setWaiverSearch] = useState("");
  const [feeWaiverRows, setFeeWaiverRows] = useState([]);
  const [feeWaiverSummary, setFeeWaiverSummary] = useState({ originalFeeAmount: 0, waivedAmount: 0, payableAmount: 0 });
  const [feeWaiverLoading, setFeeWaiverLoading] = useState(false);
  const [feeWaiverError, setFeeWaiverError] = useState("");
  const [waiverCandidates, setWaiverCandidates] = useState([]);
  const [waiverStudentId, setWaiverStudentId] = useState("");
  const [waiverEffectiveFrom, setWaiverEffectiveFrom] = useState(new Date().toISOString().slice(0, 10));
  const [waiverEffectiveUntil, setWaiverEffectiveUntil] = useState("");
  const [waiverRemarks, setWaiverRemarks] = useState("");
  const [savingFeeWaiver, setSavingFeeWaiver] = useState(false);

  useEffect(() => {
    if (!isSuccessModalOpen || !transaction?._id) return undefined;
    let cancelled = false;
    const refreshWhatsAppStatus = async () => {
      try {
        const response = await api.get(`/fees/whatsapp-status/${transaction._id}`);
        if (!cancelled && response.data?.success) setWhatsappStatus(response.data.data);
      } catch (error) {
        // Notification status is supplementary and must not interrupt receipt/payment UX.
        console.warn("Unable to refresh WhatsApp notification status:", error.message);
      }
    };
    refreshWhatsAppStatus();
    const timer = setInterval(refreshWhatsAppStatus, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isSuccessModalOpen, transaction?._id]);
  // Load recent students from LocalStorage on mount
  useEffect(() => {
    const saved = localStorage.getItem("recent_students");
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setRecentStudents(parsed);
        } else {
          setRecentStudents([]);
        }
      } catch (e) {
        console.error("Error loading recent students", e);
        setRecentStudents([]);
      }
    }
  }, []);

  // Save student to recent list helper
  const saveRecentStudent = (stud, classId, className) => {
    const studentData = {
      id: stud.id,
      name: stud.name,
      roll: stud.roll,
      classId: classId,
      className: className || stud.class
    };
    
    setRecentStudents(prev => {
      const currentList = Array.isArray(prev) ? prev : [];
      const filtered = currentList.filter(s => s.id !== studentData.id);
      const updated = [studentData, ...filtered].slice(0, 4);
      localStorage.setItem("recent_students", JSON.stringify(updated));
      return updated;
    });
  };

  // Pre-filled student flow (from URL state redirection)
  useEffect(() => {
    if (location.state && location.state.searchStudentId) {
      const studentIdToSearch = location.state.searchStudentId;
      const loadPreFilledStudent = async () => {
        setLoading(true);
        try {
          const studentRes = await api.get(`/students/${studentIdToSearch}`);
          if (studentRes.data.success) {
            const s = studentRes.data.data;
            const classId = s.class?._id || s.class;
            
            setSelectedClass(classId);
            setSearchQuery(s.rollNumber);

            const sessionResponse = await api.get('/finance-setup/sessions');
            const sessionRows = Array.isArray(sessionResponse.data?.data) ? sessionResponse.data.data : [];
            const chosenSession = sessionRows.find((row) => String(row._id) === String(dashboardSessionId)) || pickDefaultSession(sessionRows);
            if (!chosenSession?._id || !chosenSession.sessionName) throw new Error('No academic session is configured for fee collection.');
            setDashboardSessions(sessionRows);
            setDashboardSessionId(String(chosenSession._id));
            const feeRes = await api.get(`/fees/${classId}/${s.rollNumber}?academicYear=${encodeURIComponent(chosenSession.sessionName)}`);
            if (feeRes.data.success) {
              const {
                student: sData,
                feeSummary,
                ledger,
                transactions: txs,
              } = feeRes.data.data;
              
              const activeStudent = {
                id: sData.id,
                name: sData.fullName,
                roll: sData.rollNumber,
                rollNumber: sData.rollNumber,
                admissionNumber: sData.admissionNumber,
                studentId: sData.studentId,
                fatherName: sData.fatherName,
                phone: sData.phone,
                section: sData.section,
                aadhar: sData.aadhar || '',
                address: sData.address || '',
                totalFee: feeSummary.totalFee,
                paidFee: feeSummary.paidFee,
                dueFee: feeSummary.dueFee,
                upcomingFee: feeSummary.upcomingFee || 0,
                class: sData.class?.name || sData.class,
                ledger: ledger,
                transportMode: sData.transportMode || 'Private',
                transportFee: sData.transportFee || 0
              };

              setStudentLedgerClassification(null);
              setStudentLedgerSessionId("");
              setV2StudentLedgerData(null);
              activeStudentRef.current = activeStudent;
        setStudent(activeStudent);
              setTransactions(txs || []);
              setIncludeTransport(false);
              
              const firstUnpaid = getFirstUnpaidMonth(ledger?.monthlyBreakdown);
              if (firstUnpaid) {
                setSelectedMonths([firstUnpaid.month]);
              } else {
                setSelectedMonths([]);
              }
              
              // Save to recent
              saveRecentStudent(activeStudent, classId, sData.class?.name || sData.class);
              setCurrentStep("active");
            }
          }
        } catch (error) {
          console.error("Error loading pre-filled student:", error);
          addToast("Failed to load student details", "error");
        } finally {
          setLoading(false);
        }
      };
      
      loadPreFilledStudent();
    }
  }, [location.state, addToast, dashboardSessionId]);

  // Fetch classes on mount
  useEffect(() => {
    const fetchClasses = async () => {
      try {
        const res = await api.get("/admin/classes");
        if (res.data.success) {
          setClasses(res.data.data);
        }
      } catch (error) {
        console.error("Error fetching classes:", error);
      }
    };
    fetchClasses();
  }, []);

  // Fetch school stats, configured due date day, pending students and monthly collection summary
  useEffect(() => {
    const fetchInitialData = async () => {
      try {
        const [dueDateRes, pendingRes] = await Promise.all([
          api.get("/settings/fee-due-date"),
          api.get("/fees/pending-students"),
        ]);
        if (dueDateRes.data.success) {
          setMonthlyFeeDueDate(dueDateRes.data.data);
          setSelectedDueDate(dueDateRes.data.data);
        }
        if (pendingRes.data.success) {
          setPendingStudents(pendingRes.data.data || []);
        }
      } catch (error) {
        console.error("Error fetching initial dashboard statistics or settings:", error);
      }
    };
    fetchInitialData();
  }, []);

  const handleSaveDueDate = async () => {
    try {
      const res = await api.put("/settings/fee-due-date", { dueDate: selectedDueDate });
      if (res.data.success) {
        setMonthlyFeeDueDate(res.data.data);
        addToast("Monthly due date day updated successfully", "success");
        setIsSettingsModalOpen(false);
        // Refresh school stats, pending list, monthly summary and active student ledger (if loaded)
        const pendingRes = await api.get("/fees/pending-students");
        if (pendingRes.data.success) {
          setPendingStudents(pendingRes.data.data || []);
        }
        if (selectedClass) {
          const summaryClassRes = await api.get(`/admin/classes/${selectedClass}/summary`, { params: academicYear ? { academicYear } : {} });
          if (summaryClassRes.data.success) {
            setClassSummary(summaryClassRes.data.data);
          }
        }
        if (student) {
          handleSearch();
        }
      }
    } catch (error) {
      console.error("Error updating due date:", error);
      addToast(error.response?.data?.message || "Failed to update due date", "error");
    }
  };

  // Fetch class summary and class students list when selectedClass changes
  useEffect(() => {
    const fetchClassData = async () => {
      if (!selectedClass) {
        setClassSummary(null);
        setClassStudents([]);
        return;
      }
      setIsSummaryLoading(true);
      setIsClassStudentsLoading(true);
      try {
        const selectedClassName = classes.find(c => c._id === selectedClass)?.name || "";
        const [summaryRes, studentsRes] = await Promise.all([
          api.get(`/admin/classes/${selectedClass}/summary`, { params: academicYear ? { academicYear } : {} }),
          api.get(`/students?class=${encodeURIComponent(selectedClassName)}&limit=1000`)
        ]);
        if (summaryRes.data.success) {
          setClassSummary(summaryRes.data.data);
        }
        if (studentsRes.data.success) {
          setClassStudents(studentsRes.data.data.students || []);
        }
      } catch (error) {
        console.error("Error fetching class data:", error);
      } finally {
        setIsSummaryLoading(false);
        setIsClassStudentsLoading(false);
      }
    };
    fetchClassData();
    setStudentLedgerClassification(null);
              setStudentLedgerSessionId("");
      setV2StudentLedgerData(null);
      activeStudentRef.current = null;
      setStudent(null);
    setStudentMatches([]);
    setCurrentStep("selector");
  }, [selectedClass, classes]);

  // Reactively calculate total payment amount based on selected months, transport toggle, and custom fees
  useEffect(() => { setIncludeBackDue(false); }, [student?.id]);

  const availableLegacyBackDueRows = useMemo(
    () => getLegacyBackDueRows(student?.ledger?.monthlyBreakdown || [], selectedMonths, student?.transportMode === 'School Bus'),
    [student, selectedMonths]
  );
  const availableLegacyBackDueTotal = useMemo(() => availableLegacyBackDueRows.reduce((sum, row) => sum + row.amount, 0), [availableLegacyBackDueRows]);
  const legacyBackDueRows = useMemo(() => includeBackDue ? availableLegacyBackDueRows : [], [includeBackDue, availableLegacyBackDueRows]);

  useEffect(() => {
    if (!student) return;
    const breakdown = student.ledger?.monthlyBreakdown || [];
    const customFees = student.ledger?.customFees || [];
    
    // Sum outstanding tuition fees for selected months
    const tuitionPending = selectedMonths.reduce((sum, mName) => {
      const mInfo = breakdown.find(mb => mb.month === mName);
      return sum + (mInfo ? mInfo.pending : 0);
    }, 0);
    
    // Sum outstanding transport fees for selected months (if checked and student uses school bus)
    const transportPending = includeTransport && student.transportMode === 'School Bus'
      ? selectedMonths.reduce((sum, mName) => {
          const mInfo = breakdown.find(mb => mb.month === mName);
          const baseFee = Number.isFinite(Number(student.transportFee)) ? Number(student.transportFee) : 0;
          return sum + (mInfo ? (mInfo.transportPending !== undefined ? mInfo.transportPending : baseFee) : baseFee);
        }, 0)
      : 0;

    // Sum selected custom fees pending amounts
    const backDuePending = includeBackDue ? availableLegacyBackDueTotal : 0;

    const customFeesPending = selectedCustomFees.reduce((sum, cfId) => {
      const cfInfo = customFees.find(cf => cf._id === cfId);
      return sum + (cfInfo ? (cfInfo.pending !== undefined ? cfInfo.pending : Math.max(0, cfInfo.amount - (cfInfo.paidAmount || 0))) : 0);
    }, 0);

    setAmount((tuitionPending + transportPending + backDuePending + customFeesPending).toString());
  }, [selectedMonths, includeTransport, includeBackDue, availableLegacyBackDueTotal, selectedCustomFees, student]);

  // Custom Fee Handlers
  const handleAddCustomFee = async (e) => {
    if (e) e.preventDefault();
    const trimmedName = customFeeName.trim();
    if (!trimmedName) {
      addToast("Fee name is required", "error");
      return;
    }

    const parsedAmt = parseFloat(customFeeAmount);
    if (isNaN(parsedAmt) || !isFinite(parsedAmt) || parsedAmt <= 0) {
      addToast("Amount must be a valid positive number", "error");
      return;
    }

    setIsSavingCustomFee(true);
    try {
      const res = await api.post("/fees/custom", {
        studentId: student.id,
        name: trimmedName,
        amount: parsedAmt,
        remarks: customFeeRemarks.trim(),
        academicYear: academicYear
      });

      if (res.data.success) {
        addToast("Custom fee added successfully", "success");
        setIsAddCustomFeeModalOpen(false);
        setCustomFeeName("");
        setCustomFeeAmount("");
        setCustomFeeRemarks("");
        // Refresh student record
        handleSearch();
      }
    } catch (err) {
      console.error("Error adding custom fee:", err);
      addToast(err.response?.data?.message || "Failed to add custom fee", "error");
    } finally {
      setIsSavingCustomFee(false);
    }
  };

  const handleDeleteCustomFee = async (customFeeId) => {
    if (!student || !customFeeId) return;
    setDeletingCustomFeeId(customFeeId);
    try {
      const res = await api.delete(`/fees/custom/${student.id}/${customFeeId}?academicYear=${academicYear}`);
      if (res.data.success) {
        addToast("Custom fee deleted successfully", "success");
        setSelectedCustomFees(prev => prev.filter(id => id !== customFeeId));
        handleSearch();
      }
    } catch (err) {
      console.error("Error deleting custom fee:", err);
      addToast(err.response?.data?.message || "Failed to delete custom fee", "error");
    } finally {
      setDeletingCustomFeeId(null);
    }
  };

  const handleCustomFeeToggle = (cfId) => {
    if (selectedCustomFees.includes(cfId)) {
      setSelectedCustomFees(selectedCustomFees.filter(id => id !== cfId));
    } else {
      setSelectedCustomFees([...selectedCustomFees, cfId]);
    }
  };

  // Legacy dashboard totals are fetched exclusively from /api/fees/legacy-dashboard
  // (never estimated client-side from fixed monthly amounts).

  // Actions
  const handleSearch = async ({ suppressErrorToast = false, suppressSuccessToast = false, searchTermOverride } = {}) => {
    if (!dashboardSessionId || !academicYear) {
      addToast("Please select an academic session first", "error");
      return;
    }
    if (!selectedClass) {
      addToast("Please select a class first", "error");
      return;
    }
    const requestedSearch = String(searchTermOverride ?? searchQuery).trim();
    if (!requestedSearch) return;
    setStudentMatches([]);
    setLoading(true);
    try {
      // Always refresh the complete fee record. Roster-only data has no ledger or
      // transaction history and must never replace the active student after payment.
      const res = await api.get(
        `/fees/${encodeURIComponent(selectedClass)}/${encodeURIComponent(requestedSearch)}`,
        { params: { academicYear } }
      );
      if (!res.data?.success || !res.data?.data?.student) {
        throw new Error(res.data?.message || `Unable to load fee details for "${requestedSearch}"`);
      }
      if (res.data.success) {
        const {
          student: sData,
          feeSummary,
          ledger,
          transactions: txs,
        } = res.data.data;
        
        const activeStudent = {
          id: sData.id,
          name: sData.fullName,
          roll: sData.rollNumber,
          rollNumber: sData.rollNumber,
          admissionNumber: sData.admissionNumber,
          studentId: sData.studentId,
          fatherName: sData.fatherName,
          phone: sData.phone,
          section: sData.section,
          aadhar: sData.aadhar || '',
          address: sData.address || '',
          totalFee: feeSummary.totalFee,
          paidFee: feeSummary.paidFee,
          dueFee: feeSummary.dueFee,
          upcomingFee: feeSummary.upcomingFee || 0,
          class: sData.class?.name || sData.class,
          ledger: ledger,
          transportMode: sData.transportMode || 'Private',
          transportFee: sData.transportFee || 0
        };

        setStudentLedgerClassification(null);
              setStudentLedgerSessionId("");
              setV2StudentLedgerData(null);
              activeStudentRef.current = activeStudent;
        setStudent(activeStudent);
        setTransactions(txs || []);
        setIncludeTransport(false);
        
        const firstUnpaid = getFirstUnpaidMonth(ledger?.monthlyBreakdown);
        if (firstUnpaid) {
          setSelectedMonths([firstUnpaid.month]);
        } else {
          setSelectedMonths([]);
        }
        
        // Save to recent
        const classObj = classes.find(c => c._id === selectedClass);
        saveRecentStudent(activeStudent, selectedClass, classObj?.name);
        
        if (!suppressSuccessToast) addToast("Student record loaded successfully", "success");
        setCurrentStep("active");
      }
    } catch (error) {
      console.error("Fetch Student Error:", error);
      if (suppressErrorToast) throw error;
      const candidates = error.response?.data?.errors?.candidates;
      if (error.response?.status === 409 && Array.isArray(candidates) && candidates.length > 1) {
        setStudentMatches(candidates);
      } else {
        addToast(error.response?.data?.message || `Unable to find student "${requestedSearch}" in the selected class`, "error");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRecentStudentClick = async (recentStud) => {
    setLoading(true);
    try {
      setSelectedClass(recentStud.classId);
      setSearchQuery(recentStud.roll);
      
      const rosterResponse = await api.get(`/admin/classes/${encodeURIComponent(recentStud.classId)}/students`);
      const roster = Array.isArray(rosterResponse.data?.data) ? rosterResponse.data.data : [];
      const record = roster.find((item) => String(item._id) === String(recentStud.studentId) || String(item.rollNumber) === String(recentStud.roll));
      if (!record) throw new Error('Student is no longer present in the selected class roster');
      const res = { data: { success: true, data: { student: { ...record, id: record._id, class: record.className || record.grade || recentStud.className }, feeSummary: { totalFee: null, paidFee: null, dueFee: null, upcomingFee: null }, ledger: null, transactions: [] } } };
      if (res.data.success) {
        const {
          student: sData,
          feeSummary,
          ledger,
          transactions: txs,
        } = res.data.data;
        
        const activeStudent = {
          id: sData.id,
          name: sData.fullName,
          roll: sData.rollNumber,
          rollNumber: sData.rollNumber,
          admissionNumber: sData.admissionNumber,
          studentId: sData.studentId,
          fatherName: sData.fatherName,
          phone: sData.phone,
          section: sData.section,
          aadhar: sData.aadhar || '',
          address: sData.address || '',
          totalFee: feeSummary.totalFee,
          paidFee: feeSummary.paidFee,
          dueFee: feeSummary.dueFee,
          upcomingFee: feeSummary.upcomingFee || 0,
          class: sData.class?.name || sData.class,
          ledger: ledger,
          transportMode: sData.transportMode || 'Private',
          transportFee: sData.transportFee || 0
        };

        setStudentLedgerClassification(null);
              setStudentLedgerSessionId("");
              setV2StudentLedgerData(null);
              activeStudentRef.current = activeStudent;
        setStudent(activeStudent);
        setTransactions(txs || []);
        setIncludeTransport(false);
        
        const firstUnpaid = getFirstUnpaidMonth(ledger?.monthlyBreakdown);
        if (firstUnpaid) {
          setSelectedMonths([firstUnpaid.month]);
        } else {
          setSelectedMonths([]);
        }
        
        addToast("Loaded student details", "success");
        setCurrentStep("active");
      }
    } catch (err) {
      console.error(err);
      addToast("Failed to load student", "error");
    } finally {
      setLoading(false);
    }
  };

  const handleMonthClick = (clickedMonth) => {
    const monthData = (student?.ledger?.monthlyBreakdown || []).find(m => m.month === clickedMonth);
    if (!monthData || !["DUE", "PARTIAL", "UPCOMING"].includes(monthData.status)) {
      return;
    }
    if (selectedMonths.includes(clickedMonth)) {
      setSelectedMonths(selectedMonths.filter(m => m !== clickedMonth));
    } else {
      setSelectedMonths([...selectedMonths, clickedMonth]);
    }
  };

  const handleUpdateTransportFee = async () => {
    const feeVal = parseFloat(tempTransportFee);
    if (isNaN(feeVal) || feeVal < 0) {
      addToast("Please enter a valid transport fee", "error");
      return;
    }

    setIsUpdatingFee(true);
    try {
      const res = await api.put(`/fees/student/${student.id}/transport-fee`, {
        transportFee: feeVal,
        academicYear: academicYear
      });

      if (res.data.success) {
        addToast("Transport fee updated successfully", "success");
        setIsEditingTransportFee(false);
        handleSearch();
      }
    } catch (error) {
      console.error("Error updating transport fee:", error);
      addToast("Failed to update transport fee", "error");
    } finally {
      setIsUpdatingFee(false);
    }
  };

  const handlePayment = async (e) => {
    if (e) e.preventDefault();
    if (paymentSubmissionRef.current || loading) return;
    if (!amount || amount <= 0) return;

    if (selectedMonths.length === 0 && selectedCustomFees.length === 0) {
      addToast("Please select at least one month or custom fee to pay", "error");
      return;
    }

    paymentSubmissionRef.current = true;
    setLoading(true);
    const paymentAttemptId = "TXN-" + (typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 20).toUpperCase()
      : Math.random().toString(36).substring(2, 12).toUpperCase() + Date.now().toString(36).toUpperCase());

    try {
      const remarksText = [
        selectedMonths.length > 0 ? "Months: " + selectedMonths.join(", ") : null,
        includeTransport ? "Transport" : null,
        includeBackDue ? "Prior month back dues included" : null,
        selectedCustomFees.length > 0 ? selectedCustomFees.length + " Custom Fee(s)" : null
      ].filter(Boolean).join(" | ");

      let res;
      try {
        res = await api.post("/fees/pay", {
          studentId: student.id,
          amount: parseFloat(amount),
          type: "Tuition",
          paymentMode,
          month: selectedMonths.length > 0 ? selectedMonths : ["Custom Fee"],
          includeTransport,
          includeBackDue,
          selectedCustomFeeIds: selectedCustomFees,
          academicYear,
          transactionId: paymentAttemptId,
          remarks: "Fee settlement (" + remarksText + ") via Finance Portal",
        });
      } catch (requestError) {
        // A lost response may follow a successful commit. Verify this attempt; never resubmit.
        const status = requestError.response && requestError.response.status;
        const ambiguousNetworkFailure = !requestError.response || status >= 500 || requestError.code === "ECONNABORTED";
        if (ambiguousNetworkFailure) {
          try {
            const verification = await api.get("/fees/" + encodeURIComponent(selectedClass) + "/" + encodeURIComponent(student.rollNumber) + "?academicYear=" + encodeURIComponent(academicYear));
            const recorded = verification.data && verification.data.data && verification.data.data.transactions && verification.data.data.transactions.find((item) => item.transactionId === paymentAttemptId);
            if (recorded) res = { data: { success: true, data: { transaction: recorded, whatsappNotification: null, postPaymentWarnings: ["response_recovered_after_network_error"] } } };
          } catch (verificationError) {
            console.error("Unable to verify payment after an ambiguous network error:", verificationError);
          }
        }
        if (!res) throw requestError;
      }

      if (!res.data || !res.data.success || !res.data.data || !res.data.data.transaction) {
        throw new Error((res.data && res.data.message) || "Payment could not be confirmed by the server");
      }

      const tx = res.data.data.transaction;
      const postPaymentWarnings = res.data.data.postPaymentWarnings || [];
      // Preserve the active student workspace throughout receipt display and refresh.
      if (student) activeStudentRef.current = student;
      setCurrentStep("active");
      setTransaction(tx);
      setWhatsappStatus(res.data.data.whatsappNotification || null);
      setIsSuccessModalOpen(true);
      setSelectedCustomFees([]);
      addToast("Payment recorded successfully", "success");

      window.dispatchEvent(new CustomEvent("fee-payment-completed", { detail: tx }));
      try {
        localStorage.setItem("last_fee_payment_timestamp", Date.now().toString());
      } catch (storageError) {
        console.warn("Payment saved; dashboard refresh timestamp could not be stored:", storageError);
      }
      if (postPaymentWarnings.length > 0) {
        addToast("Payment saved. Receipt or notification needs separate attention.", "warning");
      }

      try {
        // Refresh by the active student's stable roll number, never by the editable
        // search box (which may contain a partial query or another student's text).
        await handleSearch({
          suppressErrorToast: true,
          suppressSuccessToast: true,
          searchTermOverride: student.rollNumber || student.roll,
        });
      } catch (refreshError) {
        console.error("Payment saved, but student fee summary refresh failed:", refreshError);
        addToast("Payment successful, but the fee summary could not be refreshed. Please refresh the student details.", "warning");
      }
    } catch (error) {
      console.error("Payment Error:", error);
      addToast((error.response && error.response.data && error.response.data.message) || error.message || "Failed to process payment", "error");
    } finally {
      paymentSubmissionRef.current = false;
      setLoading(false);
    }
  };
  const handleDownloadReceipt = (tx) => {
    if (!tx) return;
    setWhatsappStatus(null);
    setTransaction(tx);
    setIsSuccessModalOpen(true);
  };

  const handleReverseLegacyReceipt = async (tx) => {
    if (!tx?._id || tx.financialSchemaVersion === 2 || tx.status !== 'Paid') return;
    if (!Array.isArray(tx.legacyAllocationSnapshot) || tx.legacyAllocationSnapshot.length === 0) {
      addToast('This older receipt has no verified item-level allocation. Automatic correction is blocked.', 'warning');
      return;
    }
    if (!window.confirm(`Reverse receipt ${tx.receiptNumber || tx._id}? The exact fee balances will be restored and the receipt will remain in history as Reversed.`)) return;
    const reason = window.prompt('Enter the correction reason (minimum 8 characters):');
    if (reason == null) return;
    if (reason.trim().length < 8) { addToast('Please enter a reason of at least 8 characters.', 'error'); return; }
    try {
      await api.post(`/fees/legacy-transactions/${tx._id}/reverse`, { reason: reason.trim() });
      addToast('Receipt reversed and fee balances restored.', 'success');
      await handleSearch({ suppressErrorToast: true });
    } catch (error) {
      addToast(error.response?.data?.message || 'Receipt reversal failed. No changes were made.', 'error');
    }
  };

  const handleExportCSV = () => {
    if (!transactions || transactions.length === 0) {
      addToast("No transactions found to export", "error");
      return;
    }
    let csv = "Receipt,Months,Amount Paid,Date,Method,Status\n";
    transactions.forEach(t => {
      const receiptNo = t.receiptNumber || t._id;
      const monthsStr = Array.isArray(t.month) ? t.month.join(";") : t.month;
      const amountStr = t.amount;
      const dateStr = new Date(t.createdAt).toLocaleDateString();
      const methodStr = t.paymentMode || "CASH";
      const statusStr = t.status || "Paid";
      csv += `"${receiptNo}","${monthsStr}",${amountStr},"${dateStr}","${methodStr}","${statusStr}"\n`;
    });
    
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `receipts_${student?.name?.replace(/\s+/g, "_") || "student"}.csv`);
    document.body.appendChild(link);
    link.click();
    link.remove();
    addToast("Exported transaction list to CSV", "success");
  };

  const getStudentInitials = (name) => {
    if (!name) return "ST";
    return name
      .split(" ")
      .map((n) => n[0])
      .slice(0, 2)
      .join("")
      .toUpperCase();
  };

  // Payment progress bar ratio calculation
  const paymentProgressRatio = useMemo(() => {
    const totalFee = Number(student?.totalFee);
    const paidFee = Number(student?.paidFee);
    if (!Number.isFinite(totalFee) || totalFee <= 0 || !Number.isFinite(paidFee)) return 0;
    return Math.max(0, Math.min(100, Math.round((paidFee / totalFee) * 100)));
  }, [student]);

  const filteredTimelineMonths = useMemo(() => {
    const breakdown = [...(student?.ledger?.monthlyBreakdown || [])].sort((a, b) => {
      return academicMonthOrder.indexOf(a.month) - academicMonthOrder.indexOf(b.month);
    });
    if (timelineFilter === "ALL") return breakdown;
    if (timelineFilter === "DUE") return breakdown.filter(m => m.status === "DUE" || m.status === "PARTIAL");
    if (timelineFilter === "UPCOMING") return breakdown.filter(m => m.status === "UPCOMING");
    if (timelineFilter === "PAID") return breakdown.filter(m => m.status === "PAID");
    if (timelineFilter === "WAIVED") return breakdown.filter(m => m.status === "EXEMPTED");
    if (timelineFilter === "PARTIAL") return breakdown.filter(m => m.status === "PARTIAL");
    return breakdown;
  }, [student, timelineFilter]);

  const legacyAllocationPreview = useMemo(() => {
    if (!student?.ledger) return { rows: [], expectedTotal: 0, receivedTotal: 0, remainingTotal: 0 };
    const breakdown = student.ledger.monthlyBreakdown || [];
    const customFees = student.ledger.customFees || [];
    const rows = [];
    const budget = Math.max(0, Number(amount) || 0);
    let remainingBudget = budget;

    // Keep preview allocation order identical to the server: selected custom fees first,
    // then chronological monthly arrears/current month, transport before tuition per month.
    selectedCustomFees.forEach((cfId) => {
      const cf = customFees.find((item) => item._id === cfId);
      if (!cf) return;
      const cfOrig = Math.max(0, Number(cf.amount || 0));
      const cfPaid = Math.max(0, Number(cf.paidAmount || 0));
      const cfDue = cf.pending !== undefined ? Math.max(0, Number(cf.pending)) : Math.max(0, cfOrig - cfPaid);
      const alloc = Math.min(cfDue, remainingBudget);
      remainingBudget = Math.max(0, remainingBudget - alloc);
      rows.push({ key: 'custom-' + cf._id, period: 'Custom', head: cf.name || 'Custom Fee', original: cfOrig, previouslyPaid: cfPaid, allocation: alloc, remaining: Math.max(0, cfDue - alloc), finalStatus: cfDue - alloc <= 0 ? 'PAID' : alloc > 0 ? 'PARTIAL' : 'DUE' });
    });

    const backDueMonthSet = new Set(includeBackDue ? legacyBackDueRows.map((row) => row.month) : []);
    const backDueTuitionSet = new Set(legacyBackDueRows.filter((row) => row.kind === 'TUITION').map((row) => row.month));
    const backDueTransportSet = new Set(legacyBackDueRows.filter((row) => row.kind === 'TRANSPORT').map((row) => row.month));
    const effectiveMonths = [...new Set([...selectedMonths, ...backDueMonthSet])].sort(
      (a, b) => academicMonthOrder.indexOf(a) - academicMonthOrder.indexOf(b)
    );
    effectiveMonths.forEach((monthName) => {
      const mInfo = breakdown.find((mb) => mb.month === monthName);
      if (!mInfo) return;
      const isBackDue = backDueMonthSet.has(monthName);
      if (((includeTransport && selectedMonths.includes(monthName)) || backDueTransportSet.has(monthName)) && student.transportMode === 'School Bus' && mInfo.transportStatus !== 'EXEMPTED') {
        const tOrig = Math.max(0, Number(mInfo.transportAmount || 0));
        const tPaid = Math.max(0, Number(mInfo.transportPaidAmount || 0));
        const tDue = Math.max(0, Number(mInfo.transportPending ?? (tOrig - tPaid)));
        if (tDue > 0) {
          const alloc = Math.min(tDue, remainingBudget);
          remainingBudget = Math.max(0, remainingBudget - alloc);
          rows.push({ key: 'transport-' + monthName, period: monthName, head: 'Transport', original: tOrig, previouslyPaid: tPaid, allocation: alloc, remaining: Math.max(0, tDue - alloc), finalStatus: tDue - alloc <= 0 ? 'PAID' : alloc > 0 ? 'PARTIAL' : 'DUE', isBackDue });
        }
      }
      const collectTuitionForMonth = selectedMonths.includes(monthName) || backDueTuitionSet.has(monthName);
      const tuitionDue = mInfo.status === 'EXEMPTED' || !collectTuitionForMonth ? 0 : Math.max(0, Number(mInfo.pending ?? (Number(mInfo.amount || 0) - Number(mInfo.paidAmount || 0))));
      const tuitionPaid = Math.max(0, Number(mInfo.paidAmount || 0));
      const tuitionOrig = mInfo.status === 'EXEMPTED' ? 0 : Math.max(0, Number(mInfo.amount || 0));
      if (tuitionDue > 0 || (selectedMonths.includes(monthName) && tuitionOrig > 0)) {
        const alloc = Math.min(tuitionDue, remainingBudget);
        remainingBudget = Math.max(0, remainingBudget - alloc);
        const rem = Math.max(0, tuitionDue - alloc);
        rows.push({ key: 'tuition-' + monthName, period: monthName, head: 'Tuition', original: tuitionOrig, previouslyPaid: tuitionPaid, allocation: alloc, remaining: rem, finalStatus: rem === 0 ? (mInfo.status === 'EXEMPTED' ? 'WAIVED' : 'PAID') : alloc > 0 ? 'PARTIAL' : 'DUE', isBackDue });
      }
    });
    const expectedTotal = rows.reduce((sum, r) => sum + Math.max(0, r.original - r.previouslyPaid), 0);
    const allocatedTotal = rows.reduce((sum, r) => sum + r.allocation, 0);
    const remainingTotal = Math.max(0, expectedTotal - allocatedTotal);
    return { rows, expectedTotal, receivedTotal: budget, allocatedTotal, remainingTotal };
  }, [student, selectedMonths, includeTransport, includeBackDue, legacyBackDueRows, selectedCustomFees, amount]);

  const legacyActivityRows = useMemo(() => {
    const paymentEvents = (transactions || []).map((tx) => ({
      id: 'tx-' + (tx._id || tx.receiptNumber || Math.random()),
      date: tx.paymentDate || tx.createdAt || null,
      period: Array.isArray(tx.month) ? tx.month.join(', ') : (tx.month || 'â€”'),
      type: 'PAYMENT',
      reference: tx.receiptNumber || tx.transactionId || 'â€”',
      status: tx.status || 'Paid',
      actor: tx.paymentMode || 'CASH',
      reason: tx.remarks || 'Fee settlement',
      amount: Number(tx.amount || 0),
    }));
    const waivedMonths = (student?.ledger?.monthlyBreakdown || [])
      .filter((m) => m.status === 'EXEMPTED')
      .map((m) => ({
        id: 'waived-' + m.month,
        date: null,
        period: m.month,
        type: 'WAIVED',
        reference: 'Exempted month',
        status: 'WAIVED',
        actor: 'Ledger',
        reason: 'Monthly fee exempted / waived',
        amount: Number(m.amount || 0),
      }));
    const all = [...paymentEvents, ...waivedMonths].sort((a, b) => {
      const ta = a.date ? new Date(a.date).getTime() : 0;
      const tb = b.date ? new Date(b.date).getTime() : 0;
      return tb - ta;
    });
    if (legacyActivityTab === 'PAYMENTS') return all.filter((r) => r.type === 'PAYMENT');
    if (legacyActivityTab === 'WAIVED') return all.filter((r) => r.type === 'WAIVED');
    return all;
  }, [transactions, student, legacyActivityTab]);

  const selectedClassName = useMemo(() => {
    return classes.find(c => c._id === selectedClass)?.name || "";
  }, [selectedClass, classes]);

  useEffect(() => {
    let cancelled = false;
    const loadDashboardSessions = async () => {
      setDashboardSessionsLoading(true);
      setDashboardSessionsError("");
      try {
        const response = await api.get("/finance-setup/sessions");
        if (cancelled) return;
        const rows = Array.isArray(response.data?.data) ? response.data.data : [];
        setDashboardSessions(rows);
        if (!rows.length) setDashboardSessionsError("No academic sessions are configured for this institute.");
        const active = pickDefaultSession(rows);
        if (active?._id) setDashboardSessionId((current) => current || String(active._id));
      } catch (error) {
        if (!cancelled) setDashboardSessionsError(error.response?.data?.message || "Unable to load academic sessions");
      } finally {
        if (!cancelled) setDashboardSessionsLoading(false);
      }
    };
    loadDashboardSessions();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (academicYear && waiverAcademicYear !== academicYear) setWaiverAcademicYear(academicYear);
  }, [academicYear, waiverAcademicYear]);

  useEffect(() => {
    if (!dashboardSessionId) {
      setDashboardMetrics(null);
      setDashboardError('');
      setDashboardErrorStatus(null);
      return undefined;
    }
    const requestId = ++v2DashboardSeqRef.current;
    let cancelled = false;
    const loadDashboardMetrics = async () => {
      setDashboardLoading(true);
      setDashboardMetrics(null);
      setDashboardError('');
      setDashboardErrorStatus(null);
      try {
        const response = await api.get('/fees/v2/reports/dashboard', {
          params: { academicSessionId: dashboardSessionId, ...(selectedClassName ? { className: selectedClassName } : {}) },
        });
        const payload = response.data?.data;
        if (!payload || payload.ledgerScope !== 'V2_PAISE' || String(payload.academicSessionId) !== String(dashboardSessionId)) {
          throw new Error('Dashboard response did not match the selected V2 session scope');
        }
        if (!cancelled && requestId === v2DashboardSeqRef.current) setDashboardMetrics(payload);
      } catch (error) {
        if (!cancelled && requestId === v2DashboardSeqRef.current) {
          setDashboardMetrics(null);
          setDashboardErrorStatus(error.response?.status || null);
          setDashboardError(error.response?.data?.message || error.message || 'V2 dashboard metrics could not be loaded');
        }
      } finally {
        if (!cancelled && requestId === v2DashboardSeqRef.current) setDashboardLoading(false);
      }
    };
    loadDashboardMetrics();
    return () => { cancelled = true; };
  }, [dashboardSessionId, selectedClassName, dashboardScope]);

  // Fetch database-driven Legacy Rupee analytics whenever session, class, or scope changes.
  useEffect(() => {
    if (!academicYear) {
      setLegacyDashboard(null);
      setLegacyDashboardError('');
      setLegacyDashboardErrorStatus(null);
      return undefined;
    }
    const requestId = ++legacyDashboardSeqRef.current;
    let cancelled = false;
    const loadLegacyDashboard = async () => {
      setLegacyDashboardLoading(true);
      setLegacyDashboard(null);
      setLegacyDashboardError('');
      setLegacyDashboardErrorStatus(null);
      try {
        const response = await api.get('/fees/legacy-dashboard', {
          params: {
            academicYear,
            ...(selectedClass ? { classId: selectedClass } : {}),
          },
        });
        const payload = response.data?.data;
        if (!payload || payload.ledgerScope !== 'LEGACY_RUPEES' || String(payload.academicYear) !== String(academicYear)) {
          throw new Error('Legacy dashboard response did not match the selected academic session');
        }
        if (!cancelled && requestId === legacyDashboardSeqRef.current) setLegacyDashboard(payload);
      } catch (error) {
        if (!cancelled && requestId === legacyDashboardSeqRef.current) {
          setLegacyDashboard(null);
          setLegacyDashboardErrorStatus(error.response?.status || null);
          setLegacyDashboardError(error.response?.data?.message || error.message || 'Legacy analytics could not be loaded');
        }
      } finally {
        if (!cancelled && requestId === legacyDashboardSeqRef.current) setLegacyDashboardLoading(false);
      }
    };
    loadLegacyDashboard();
    return () => { cancelled = true; };
  }, [academicYear, selectedClass, dashboardScope]);

  // Prefer the finance scope that actually contains records for the selected
  // session/class. Keep V2 and legacy figures strictly separate: never merge them.
  useEffect(() => {
    if (dashboardScope !== 'V2_PAISE' || dashboardLoading || legacyDashboardLoading) return;
    if (dashboardMetrics?.studentCount === 0 && Number(legacyDashboard?.studentCount) > 0) {
      setDashboardScope('LEGACY_RUPEES');
    }
  }, [dashboardScope, dashboardLoading, legacyDashboardLoading, dashboardMetrics?.studentCount, legacyDashboard?.studentCount]);
  // A legacy ledger is re-fetched for every selected session. The previous
  // session's rupee summary is hidden until this request confirms the new scope.
  const legacyStudentId = student?.id;
  const legacyStudentRollNumber = student?.rollNumber || student?.roll;
  const legacyStudentClassName = student?.class;
  useEffect(() => {
    if (currentStep !== "active" || !legacyStudentId || studentLedgerClassification?.ledgerVersion !== "LEGACY_RUPEES" || !dashboardSessionId || !academicYear) {
      if (!legacyStudentId || currentStep !== "active") setStudentLedgerSessionId("");
      return undefined;
    }
    const requestId = ++legacySessionLoadRef.current;
    let cancelled = false;
    setStudentLedgerSessionId("");
    const classId = selectedClass || classes.find((item) => String(item.name) === String(legacyStudentClassName))?._id;
    if (!classId || !legacyStudentRollNumber) return undefined;
    const refreshLegacySession = async () => {
      try {
        const response = await api.get(`/fees/${encodeURIComponent(classId)}/${encodeURIComponent(legacyStudentRollNumber)}`, {
          params: { academicYear },
        });
        if (cancelled || requestId !== legacySessionLoadRef.current) return;
        const payload = response.data?.data;
        if (!payload?.student || !payload?.ledger) throw new Error("Legacy ledger response is incomplete for the selected session");
        const summary = payload.feeSummary || {};
        setStudent((current) => current && String(current.id) === String(legacyStudentId) ? {
          ...current,
          totalFee: summary.totalFee,
          paidFee: summary.paidFee,
          dueFee: summary.dueFee,
          upcomingFee: summary.upcomingFee || 0,
          ledger: payload.ledger,
          transportMode: payload.student.transportMode || "Private",
          transportFee: payload.student.transportFee ?? 0,
        } : current);
        setTransactions(payload.transactions || []);
        setStudentLedgerSessionId(dashboardSessionId);
      } catch (error) {
        if (!cancelled && requestId === legacySessionLoadRef.current) {
          setStudentLedgerSessionId("");
          addToast(error.response?.data?.message || error.message || "Unable to load this student's legacy ledger for the selected session", "error");
        }
      }
    };
    refreshLegacySession();
    return () => { cancelled = true; };
  }, [currentStep, legacyStudentId, legacyStudentRollNumber, legacyStudentClassName, studentLedgerClassification?.ledgerVersion, dashboardSessionId, academicYear, selectedClass, classes, addToast]);

  const classPendingStudents = useMemo(() => {
    if (!selectedClass || !selectedClassName) return [];
    return pendingStudents.filter(s => s.className === selectedClassName);
  }, [pendingStudents, selectedClass, selectedClassName]);
  const v2RosterByStudentId = useMemo(() => new Map((dashboardMetrics?.students || []).map((row) => [String(row.studentId), row])), [dashboardMetrics]);

  const isLegacyScope = dashboardScope === 'LEGACY_RUPEES';
  const kpiStats = isLegacyScope
    ? (legacyDashboard ? {
        totalStudents: legacyDashboard.studentCount,
        dueStudents: legacyDashboard.withDueCount,
        paidStudents: legacyDashboard.withoutDueCount,
        collection: Number(legacyDashboard.totalCollected),
        missingLedgers: legacyDashboard.missingLedgerCount || 0,
      } : null)
    : (dashboardMetrics ? {
        totalStudents: dashboardMetrics.studentCount,
        dueStudents: dashboardMetrics.withBackDueCount,
        paidStudents: dashboardMetrics.noBackDueCount,
        collection: Number(dashboardMetrics.netCollection),
        missingLedgers: 0,
      } : null);

  const loadFeeWaivers = async () => {
    setFeeWaiverLoading(true);
    setFeeWaiverError("");
    try {
      const res = await api.get("/fees/waivers", { params: { academicYear: waiverAcademicYear, search: waiverSearch } });
      if (res.data.success) {
        setFeeWaiverRows(res.data.data.students || []);
        setFeeWaiverSummary(res.data.data.summary || { originalFeeAmount: 0, waivedAmount: 0, payableAmount: 0 });
      }
    } catch (error) {
      const message = error.response?.data?.message || "Unable to load fee-waiver students";
      setFeeWaiverError(message);
      addToast(message, "error");
    } finally { setFeeWaiverLoading(false); }
  };

  const openFeeWaiverPanel = async () => {
    const nextOpen = !showFeeWaiverPanel;
    setShowFeeWaiverPanel(nextOpen);
    if (!nextOpen) return;
    loadFeeWaivers();
    if (String(user?.role || "").toLowerCase() === "admin" && waiverCandidates.length === 0) {
      try {
        const res = await api.get("/students", { params: { limit: 1000, isActive: "true" } });
        if (res.data.success) setWaiverCandidates(res.data.data.students || []);
      } catch { addToast("Unable to load students for fee-waiver entry", "error"); }
    }
  };

  const deactivateFullFeeWaiver = async (waiverId) => {
    try {
      await api.patch(`/fees/waivers/${waiverId}/deactivate`);
      addToast("Fee waiver marked inactive", "success");
      await loadFeeWaivers();
    } catch (error) { addToast(error.response?.data?.message || "Unable to deactivate waiver", "error"); }
  };

  const saveFullFeeWaiver = async (event) => {
    event.preventDefault();
    if (!waiverStudentId || !waiverEffectiveFrom) { addToast("Select a student and effective-from date", "warning"); return; }
    setSavingFeeWaiver(true);
    try {
      await api.post("/fees/waivers", {
        studentId: waiverStudentId,
        academicYear: waiverAcademicYear,
        effectiveFrom: waiverEffectiveFrom,
        effectiveUntil: waiverEffectiveUntil || null,
        remarks: waiverRemarks,
      });
      addToast("100% full fee waiver recorded successfully", "success");
      setWaiverStudentId(""); setWaiverEffectiveUntil(""); setWaiverRemarks("");
      await loadFeeWaivers();
    } catch (error) {
      addToast(error.response?.data?.message || "Unable to save fee waiver", "error");
    } finally { setSavingFeeWaiver(false); }
  };
  return (
    <div className="fee-collection-dashboard min-h-screen bg-[#FAFAFA] font-sans antialiased text-zinc-900 pb-16 pt-0 scroll-smooth" style={{ scrollBehavior: "smooth" }}>
      
      <div className="fee-dashboard-content max-w-[1600px] mx-auto px-6 py-0 space-y-5">
        
        <section className="fee-dashboard-heading flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="text-[10px] font-black uppercase tracking-[0.18em] text-blue-200">Finance & Fees / Fee Collection</div>
            <h1 className="mt-1 text-2xl font-black tracking-tight text-white">Fee Collection</h1>
            <p className="mt-1 text-xs text-blue-100/80">Review the student's monthly balance and record the amount actually received.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-[10px] font-bold text-blue-100">Academic session
              <select aria-label="Dashboard academic session" value={dashboardSessionId} onChange={(event) => setDashboardSessionId(event.target.value)} className="ml-2 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-xs font-bold text-white outline-none focus-visible:ring-2 focus-visible:ring-white">
                <option value="" className="text-slate-900">Select session</option>
                {dashboardSessions.map((session) => <option key={session._id} value={session._id} className="text-slate-900">{session.sessionName}</option>)}
              </select>
            </label>
            <div role="tablist" aria-label="Finance dashboard scope" className="inline-flex rounded-full border border-white/20 bg-white/10 p-0.5">
              <button
                type="button"
                role="tab"
                aria-selected={dashboardScope === 'V2_PAISE'}
                onClick={() => setDashboardScope('V2_PAISE')}
                className={cn('rounded-full px-3 py-1.5 text-[10px] font-bold transition-colors cursor-pointer', dashboardScope === 'V2_PAISE' ? 'bg-white text-[#17213e] shadow-sm' : 'text-blue-100 hover:text-white')}
              >
                V2 Finance
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={dashboardScope === 'LEGACY_RUPEES'}
                onClick={() => setDashboardScope('LEGACY_RUPEES')}
                className={cn('rounded-full px-3 py-1.5 text-[10px] font-bold transition-colors cursor-pointer', dashboardScope === 'LEGACY_RUPEES' ? 'bg-white text-[#17213e] shadow-sm' : 'text-blue-100 hover:text-white')}
              >
                Legacy Finance
              </button>
            </div>
          </div>
        </section>

        {/* Compact Settings & Status row */}
        <div className="flex flex-wrap justify-between items-center gap-2 border-b border-zinc-200/60 pb-3">
          <span className="text-[10px] font-black text-zinc-450 uppercase tracking-wider">Analytics Overview</span>
          <div className="flex items-center gap-2">
            {String(user?.role || "").toLowerCase() === "admin" && (
              <button
              onClick={openFeeWaiverPanel}
              className={cn("flex items-center gap-1.5 px-3 py-1 rounded-xl text-[11px] font-black border transition-colors", showFeeWaiverPanel ? "border-orange-300 bg-orange-50 text-orange-700" : "border-orange-200 bg-white text-orange-700 hover:bg-orange-50")}
            >
              <ShieldCheck size={13} />
              100% Fee Waiver Students
            </button>)}
            <button
              onClick={() => setIsSettingsModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1 border border-zinc-250 bg-white hover:bg-zinc-50 hover:border-zinc-300 rounded-xl text-[11px] font-bold text-zinc-600 transition-all shadow-sm cursor-pointer"
            >
              <Clock size={12} className="text-orange-500 animate-pulse" />
              <span>Due Date: {monthlyFeeDueDate || 10}th of Month</span>
            </button>
          </div>
        </div>

                {showFeeWaiverPanel && (
          <section className="rounded-2xl border border-orange-200 bg-white p-4 sm:p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div><h3 className="text-sm font-black text-slate-900 flex items-center gap-2"><ShieldCheck size={17} className="text-orange-600" /> 100% Fee Waiver Students</h3><p className="text-xs text-slate-500 mt-1">Active full waivers only - Academic session {waiverAcademicYear}</p></div>
              <div className="flex flex-wrap items-center gap-2"><select value={waiverAcademicYear} onChange={(e) => { setWaiverAcademicYear(e.target.value); setWaiverEffectiveFrom(`${e.target.value.split("-")[0]}-04-01`); setWaiverEffectiveUntil(""); }} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs">{[...new Set([...dashboardSessions.map((s) => s.sessionName), waiverAcademicYear].filter(Boolean))].map((year) => <option key={year} value={year}>{year}</option>)}</select><input value={waiverSearch} onChange={(e) => setWaiverSearch(e.target.value)} placeholder="Search students..." className="w-36 sm:w-48 rounded-lg border border-slate-200 px-2 py-1.5 text-xs" /><button onClick={loadFeeWaivers} className="text-xs font-bold text-orange-700 hover:underline">Search / Refresh</button></div>
            </div>
            {String(user?.role || "").toLowerCase() === "admin" && (
              <form onSubmit={saveFullFeeWaiver} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 rounded-xl bg-orange-50/60 border border-orange-100 p-3">
                <select value={waiverStudentId} onChange={(e) => setWaiverStudentId(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs min-w-0" required>
                  <option value="">Select student to grant waiver</option>
                  {waiverCandidates.filter((item) => item.session === waiverAcademicYear).map((item) => <option key={item._id} value={item._id}>{item.fullName} - {item.admissionNumber} - {item.className}-{item.section}</option>)}
                </select>
                <input type="date" value={waiverEffectiveFrom} onChange={(e) => setWaiverEffectiveFrom(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs" required />
                <input type="date" value={waiverEffectiveUntil} min={waiverEffectiveFrom} onChange={(e) => setWaiverEffectiveUntil(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs" aria-label="Effective until (optional)" />
                <input value={waiverRemarks} onChange={(e) => setWaiverRemarks(e.target.value)} placeholder="Remarks (optional)" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs" />
                <button disabled={savingFeeWaiver} className="rounded-lg bg-[#062E54] px-3 py-2 text-xs font-bold text-white disabled:opacity-60">{savingFeeWaiver ? "SavingÃ¯Â¿Â½" : "Grant 100% Waiver"}</button>
              </form>
            )}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              <div className="rounded-lg bg-slate-50 p-3"><span className="text-[10px] text-slate-500">Total students</span><p className="text-lg font-black">{feeWaiverRows.length}</p></div>
              <div className="rounded-lg bg-slate-50 p-3"><span className="text-[10px] text-slate-500">Original fee</span><p className="text-sm font-black">{formatToINR(feeWaiverSummary.originalFeeAmount || 0)}</p></div>
              <div className="rounded-lg bg-orange-50 p-3"><span className="text-[10px] text-orange-700">Fee concession</span><p className="text-sm font-black text-orange-700">{formatToINR(feeWaiverSummary.waivedAmount || 0)}</p></div>
              <div className="rounded-lg bg-emerald-50 p-3"><span className="text-[10px] text-emerald-700">Total payable</span><p className="text-sm font-black text-emerald-700">{formatToINR(feeWaiverSummary.payableAmount || 0)}</p></div>
            </div>
            {feeWaiverLoading ? <p className="py-5 text-center text-xs text-slate-500">Loading fee-waiver records...</p> : feeWaiverError ? <p role="alert" className="py-5 text-center text-xs text-rose-600">{feeWaiverError}</p> : feeWaiverRows.length === 0 ? <p className="py-5 text-center text-xs text-slate-500">No students found with an active 100% fee waiver.</p> : (
              <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-xs"><thead className="bg-slate-50 text-[10px] uppercase text-slate-500"><tr><th className="p-3">Student</th><th className="p-3">Admission No.</th><th className="p-3">Class</th><th className="p-3">Father</th><th className="p-3">Contact</th><th className="p-3 text-right">Original fee</th><th className="p-3 text-right">Concession</th><th className="p-3 text-right">Waived</th><th className="p-3 text-right">Payable</th><th className="p-3">Status</th><th className="p-3">Action</th></tr></thead><tbody className="divide-y divide-slate-100">{feeWaiverRows.map((row) => <tr key={row.waiverId}><td className="p-3 font-bold text-slate-800">{row.studentName}</td><td className="p-3">{row.admissionNumber}</td><td className="p-3">{row.className}-{row.section}</td><td className="p-3">{row.fatherName}</td><td className="p-3">{row.contactNumber}</td><td className="p-3 text-right">{formatToINR(row.originalFeeAmount)}</td><td className="p-3 text-right">100%</td><td className="p-3 text-right text-orange-700">{formatToINR(row.waivedAmount)}</td><td className="p-3 text-right text-emerald-700">{formatToINR(row.payableAmount)}</td><td className="p-3"><span className="rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700">{row.status}</span></td><td className="p-3"><button onClick={() => deactivateFullFeeWaiver(row.waiverId)} className="font-bold text-rose-600 hover:underline">Deactivate</button></td></tr>)}</tbody></table></div>
            )}
          </section>
        )}
{/* 2. TOP SUMMARY SECTION: 4 ANALYTICS CARDS */}
        <section className="fee-dashboard-kpis grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
          {/* Card 1: Total Students */}
          <div className="bg-white rounded-2xl border border-zinc-200/80 p-5 sm:p-6 flex items-center justify-between shadow-sm hover:shadow-md hover:translate-y-[-2px] transition-all duration-300 group">
            <div className="space-y-1 sm:space-y-2">
              <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest">Students</span>
              <h3 className="text-xl sm:text-2xl font-black text-orange-500">
                {kpiStats ? kpiStats.totalStudents : "â€”"} <span className="text-xs text-zinc-450 font-bold">Students</span>
              </h3>
              <p className="text-[9px] text-zinc-400 font-semibold uppercase">
                {isLegacyScope ? (kpiStats?.missingLedgers ? `Active students (${kpiStats.missingLedgers} missing ledger)` : 'Legacy rupee scope') : 'Registered V2 ledgers'}
              </p>
            </div>
            <div className="hidden sm:flex w-12 h-12 bg-orange-50 border border-orange-100 rounded-xl items-center justify-center text-orange-500 group-hover:scale-110 transition-transform">
              <BookOpen size={20} />
            </div>
          </div>

          {/* Card 2: Current Month Due */}
          <div className="bg-white rounded-2xl border border-zinc-200/80 p-5 sm:p-6 flex items-center justify-between shadow-sm hover:shadow-md hover:translate-y-[-2px] transition-all duration-300 group">
            <div className="space-y-1 sm:space-y-2">
              <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest">With Back Due</span>
              <h3 className="text-xl sm:text-2xl font-black text-red-505">
                {kpiStats ? kpiStats.dueStudents : "â€”"} <span className="text-xs text-zinc-450 font-bold">Students</span>
              </h3>
              <p className="text-[9px] text-zinc-400 font-semibold uppercase">Students with outstanding balance</p>
            </div>
            <div className="hidden sm:flex w-12 h-12 bg-red-50 border border-red-100 rounded-xl items-center justify-center text-red-550 group-hover:scale-110 transition-transform">
              <AlertCircle size={20} />
            </div>
          </div>

          {/* Card 3: Current Month Paid */}
          <div className="bg-white rounded-2xl border border-zinc-200/80 p-5 sm:p-6 flex items-center justify-between shadow-sm hover:shadow-md hover:translate-y-[-2px] transition-all duration-300 group">
            <div className="space-y-1 sm:space-y-2">
              <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest">No Back Due</span>
              <h3 className="text-xl sm:text-2xl font-black text-emerald-650">
                {kpiStats ? kpiStats.paidStudents : "â€”"} <span className="text-xs text-zinc-450 font-bold">Students</span>
              </h3>
              <p className="text-[9px] text-zinc-400 font-semibold uppercase">No current outstanding balance</p>
            </div>
            <div className="hidden sm:flex w-12 h-12 bg-emerald-50 border border-emerald-100 rounded-xl items-center justify-center text-emerald-650 group-hover:scale-110 transition-transform">
              <CheckCircle size={20} />
            </div>
          </div>

          {/* Card 4: Current Month Collection */}
          <div className="bg-white rounded-2xl border border-zinc-200/80 p-5 sm:p-6 flex items-center justify-between shadow-sm hover:shadow-md hover:translate-y-[-2px] transition-all duration-300 group">
            <div className="space-y-1 sm:space-y-2">
              <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest">Fees Collected</span>
              <h3 className="text-xl sm:text-2xl font-black text-blue-600">
                {kpiStats ? formatToINR(kpiStats.collection) : "â€”"}
              </h3>
              <p className="text-[9px] text-zinc-400 font-semibold uppercase">{isLegacyScope ? 'Successful legacy Paid transactions (INR)' : 'Net V2 collection after processed reversals'}</p>
            </div>
            <div className="hidden sm:flex w-12 h-12 bg-blue-50 border border-blue-100 rounded-xl items-center justify-center text-blue-600 group-hover:scale-110 transition-transform">
              <Coins size={20} />
            </div>
          </div>
        </section>
        {(() => {
          const activeLoading = isLegacyScope ? legacyDashboardLoading : dashboardLoading;
          const activeError = isLegacyScope ? legacyDashboardError : dashboardError;
          const activeErrorStatus = isLegacyScope ? legacyDashboardErrorStatus : dashboardErrorStatus;
          const isEmptyV2 = !isLegacyScope && dashboardMetrics && dashboardMetrics.studentCount === 0;
          const isEmptyLegacy = isLegacyScope && legacyDashboard && legacyDashboard.studentCount === 0;
          if (!dashboardSessionsLoading && !dashboardSessionsError && !activeLoading && !activeError && !isEmptyV2 && !isEmptyLegacy) return null;
          return (
            <div className={cn('rounded-xl border px-4 py-2.5 text-[11px] font-medium flex flex-wrap items-center justify-between gap-2', (dashboardSessionsError || activeError) ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-blue-100 bg-blue-50 text-blue-800')} role={(dashboardSessionsError || activeError) ? 'alert' : 'status'}>
              <span>
                {dashboardSessionsLoading
                  ? 'Loading academic sessions...'
                  : dashboardSessionsError
                    ? dashboardSessionsError
                    : activeLoading
                      ? (isLegacyScope ? 'Loading Legacy rupee dashboard...' : 'Loading V2 session dashboard...')
                      : activeErrorStatus === 401
                        ? 'Authentication required: ' + activeError
                        : activeErrorStatus === 403
                          ? 'Access denied: ' + activeError
                          : activeError
                            ? activeError
                            : isEmptyV2
                              ? 'No registered V2 student ledgers exist for this session/class. Existing legacy rupee records are shown separately.'
                              : 'No active legacy student records exist for this session/class scope.'}
              </span>
              {isEmptyV2 && (
                <button
                  type="button"
                  onClick={() => setDashboardScope('LEGACY_RUPEES')}
                  className="rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-[10px] font-bold text-blue-700 hover:bg-blue-100 transition-colors cursor-pointer"
                >
                  View Legacy Finance
                </button>
              )}
            </div>
          );
        })()}

        {/* 3. MAIN WORKSPACE CONTAINER */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          
          {/* Mobile Filter Toggle button */}
          <div className="lg:hidden w-full">
            <button
              onClick={() => setIsMobileFilterOpen(!isMobileFilterOpen)}
              className="w-full flex items-center justify-between p-4 bg-white border border-zinc-200 rounded-2xl shadow-sm text-xs font-bold text-zinc-705 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Filter size={16} className="text-orange-505" />
                <span>Roster Lookup & Filters</span>
              </span>
              <span className="px-2.5 py-1 bg-orange-50 text-orange-600 rounded-xl text-[10px] font-black uppercase tracking-wider">
                {isMobileFilterOpen ? "Close Filters" : "Open Filters"}
              </span>
            </button>
          </div>

          {/* LEFT PANEL: Class & Student Selection (3 cols) */}
          <div className={cn(
            "lg:col-span-3 space-y-6 transition-all duration-300",
            isMobileFilterOpen ? "block" : "hidden lg:block"
          )}>
            {/* Ã¢â€â‚¬Ã¢â€â‚¬ LOOKUP CONTROLLER CARD Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ */}
            <div className="bg-white rounded-[20px] border border-zinc-200/70 shadow-sm p-5 space-y-5">

              {/* Ã¢â€â‚¬Ã¢â€â‚¬ Header Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ */}
              <div className="flex items-center gap-3 pb-4 border-b border-zinc-100/80">
                <div className="w-9 h-9 bg-orange-50 rounded-[10px] flex items-center justify-center text-orange-500 shadow-inner shrink-0">
                  <Filter size={16} />
                </div>
                <div className="min-w-0 flex-1">
                  <h4 className="text-[15px] font-semibold text-zinc-800 leading-tight tracking-tight">
                    Lookup Controller
                  </h4>
                  <p className="text-[11px] text-zinc-400 font-medium mt-0.5 tracking-tight">
                    Select Academic Segment
                  </p>
                </div>
                {selectedClass && (
                  <button
                    type="button"
                    onClick={() => setCurrentStep("selector")}
                    className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[10px] font-bold text-zinc-700 hover:bg-orange-50 hover:border-orange-200 hover:text-orange-600 transition-colors cursor-pointer shrink-0"
                  >
                    <Users size={11} />
                    <span>Class Roster</span>
                  </button>
                )}
              </div>

              {/* Ã¢â€â‚¬Ã¢â€â‚¬ Academic Class Dropdown â€” AppCombobox Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ */}
              <AppCombobox
                label="Academic Class"
                placeholder="Select Class Group"
                searchPlaceholder="Search class..."
                emptyText="No classes found"
                value={selectedClass}
                onChange={(val) => setSelectedClass(val)}
                options={classes.map((cls) => ({
                  value: cls._id,
                  label: cls.name,
                  badge: `${cls.students?.length || 0} Stu`,
                }))}
              />

              {/* Ã¢â€â‚¬Ã¢â€â‚¬ Search Student Input Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-semibold text-zinc-400 uppercase tracking-widest ml-0.5">
                  Search Student
                </label>
                <div className="space-y-3">
                  {studentMatches.length > 1 && (
                    <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-2" role="group" aria-label="Matching students">
                      <div className="flex items-center gap-2 text-[11px] font-bold text-amber-800">
                        <AlertCircle size={14} /> Multiple students found. Select the correct student:
                      </div>
                      {studentMatches.map((candidate) => (
                        <button
                          key={candidate._id}
                          type="button"
                          onClick={() => {
                            setSearchQuery(candidate.admissionNumber || candidate.studentId || candidate._id);
                            setStudentMatches([]);
                            handleSearch({ searchTermOverride: candidate._id });
                          }}
                          disabled={loading}
                          className="w-full rounded-lg border border-amber-100 bg-white px-3 py-2 text-left hover:border-orange-300 hover:bg-orange-50 disabled:opacity-60 transition-colors"
                        >
                          <span className="block text-xs font-bold text-zinc-800">{candidate.fullName}</span>
                          <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-zinc-500">
                            <span>Roll: {candidate.rollNumber || "â€”"}</span>
                            <span>Admission: {candidate.admissionNumber || "â€”"}</span>
                            <span>Student ID: {candidate.studentId || "â€”"}</span>
                            <span>Father: {candidate.fatherName || "â€”"}</span>
                            <span>Class: {candidate.className || "â€”"}</span>
                            <span>Section: {candidate.section || "â€”"}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="relative group">
                    <Search
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400 group-focus-within:text-orange-500 transition-colors duration-200"
                    size={15}
                  />
                  <input
                    type="text"
                    placeholder="Name / Roll / Admission No / Student ID"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setStudentMatches([]);
                    }}
                    onKeyPress={(e) => e.key === "Enter" && handleSearch()}
                    className="w-full pl-10 pr-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-[12px] text-[13px] font-medium text-zinc-700 placeholder:text-zinc-400 focus:outline-none focus:bg-white focus:border-orange-400 focus:ring-3 focus:ring-orange-50 hover:border-zinc-300 hover:bg-white transition-all duration-200"
                  />
                </div>
                  </div>
                <p className="text-[10px] text-zinc-400 font-medium ml-0.5 tracking-tight">
                  Press Enter to search instantly
                </p>
              </div>

              {/* Ã¢â€â‚¬Ã¢â€â‚¬ Process Billing Button Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ */}
              <div className="pt-1">
                <Button
                  onClick={handleSearch}
                  loading={loading}
                  disabled={!selectedClass || !searchQuery}
                  className="w-full h-[48px] bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700 disabled:from-zinc-200 disabled:to-zinc-200 disabled:text-zinc-400 disabled:shadow-none text-white rounded-[14px] text-[13px] font-semibold flex items-center justify-center gap-2 shadow-md shadow-orange-100 hover:shadow-lg hover:shadow-orange-100 hover:-translate-y-0.5 active:translate-y-0 active:shadow-sm transition-all duration-200"
                >
                  <span>Process Billing</span>
                  <ChevronRight size={15} />
                </Button>
              </div>
            </div>



            {/* RECENT STUDENTS LIST CARD */}
            {recentStudents.length > 0 && (
              <div className="bg-white rounded-2xl border border-zinc-200 p-6 space-y-4 shadow-sm animate-in fade-in duration-300">
                <div className="flex items-center gap-2 text-zinc-400">
                  <History size={14} />
                  <h5 className="text-[10px] font-bold uppercase tracking-wider">Recent Lookups</h5>
                </div>
                <div className="space-y-2">
                  {recentStudents.map((rs) => (
                    <div
                      key={rs.id || rs.studentId || rs._id}
                      onClick={() => handleRecentStudentClick(rs)}
                      className="flex items-center justify-between p-2.5 bg-zinc-50 border border-zinc-100 hover:border-orange-200 hover:bg-orange-50/20 rounded-xl cursor-pointer transition-all duration-200 group overflow-hidden w-full gap-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="w-7 h-7 bg-orange-100 text-orange-600 rounded-lg flex items-center justify-center text-[10px] font-bold shrink-0">
                          {getStudentInitials(rs.name)}
                        </div>
                        <div className="space-y-0.5 min-w-0 flex-1">
                          <p className="text-xs font-bold text-zinc-700 truncate group-hover:text-orange-600 transition-colors">
                            {rs.name}
                          </p>
                          <p className="text-[9px] text-zinc-400 font-semibold uppercase truncate">
                            Class {rs.className}
                          </p>
                        </div>
                      </div>
                      <span className="text-[9px] font-bold text-zinc-400 group-hover:text-orange-500 transition-colors bg-white px-2 py-0.5 border border-zinc-150 rounded-md shrink-0 whitespace-nowrap">
                        R.{rs.roll}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* DYNAMIC REGION: CENTER & RIGHT PANELS */}
          <div className="lg:col-span-9">
            
            <div className="mb-4 flex justify-end">
              <button type="button" disabled={currentStep !== 'active' || studentLedgerClassification?.ledgerVersion !== 'V2_PAISE'} onClick={() => setShowV2FeeReliefPanel((value) => !value)} title={studentLedgerClassification?.ledgerVersion !== 'V2_PAISE' ? 'V2 relief requires a verified V2 paise ledger' : ''} className={cn("inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition-colors disabled:opacity-40", showV2FeeReliefPanel ? "border-emerald-300 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50")}>
                <ShieldCheck size={14} /> {showV2FeeReliefPanel ? "Hide Waiver & Settlement" : "Waiver & Settlement Management"}
              </button>
            </div>
            {showV2FeeReliefPanel && studentLedgerClassification?.ledgerVersion === 'V2_PAISE' && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/55 p-3 sm:p-6" role="presentation"><section role="dialog" aria-modal="true" aria-label="Waiver and settlement management" className="max-h-[94vh] w-full max-w-6xl overflow-y-auto rounded-2xl bg-slate-50 p-3 shadow-2xl sm:p-5"><div className="mb-3 flex justify-end"><button type="button" onClick={() => setShowV2FeeReliefPanel(false)} className="rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700">Close</button></div><V2FeeReliefWorkspace student={student} selectedSessionId={dashboardSessionId} /></section></div>}
            {currentStep === "selector" ? (
              <div className="space-y-8">
                
                {/* No Class Selected State */}
                {!selectedClass ? (
                  <div className="bg-white rounded-[2rem] border border-zinc-200/80 shadow-sm p-8 sm:p-12 relative overflow-hidden flex flex-col items-center justify-center text-center space-y-6">
                    <div className="absolute right-0 top-0 w-64 h-64 bg-orange-50/40 rounded-full blur-3xl"></div>
                    
                    <div className="w-16 h-16 bg-orange-50 border border-orange-100 rounded-2xl flex items-center justify-center text-orange-500 shadow-sm">
                      <Sparkles size={28} className="animate-pulse" />
                    </div>
                    
                    <div className="max-w-md space-y-2">
                      <h3 className="text-xl sm:text-2xl font-bold text-zinc-900 tracking-tight leading-tight">
                        School financial status at a glance
                      </h3>
                      <p className="text-xs text-zinc-400 font-semibold leading-relaxed">
                        Select a class group from the controller on the left to review expectancies, collection ratios, and manage student fee schedules.
                      </p>
                    </div>

                    <div className="w-full max-w-xl h-px bg-zinc-100"></div>

                    <div className="flex flex-wrap justify-center gap-6 text-xs text-zinc-500 font-bold">
                      <span className="flex items-center gap-1.5"><ShieldCheck size={14} className="text-emerald-500" /> SECURE AUDITS</span>
                      <span className="flex items-center gap-1.5"><Clock size={14} className="text-orange-500" /> REAL-TIME DYNAMICS</span>
                      <span className="flex items-center gap-1.5"><Check size={14} className="text-zinc-500" /> COMPLIANCE APPROVED</span>
                    </div>
                  </div>
                ) : isSummaryLoading ? (
                  <div className="bg-white rounded-[2rem] border border-zinc-200 shadow-sm p-16 flex flex-col items-center justify-center text-center h-[400px]">
                    <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-orange-500 mb-4"></div>
                    <p className="text-xs text-zinc-400 font-bold uppercase tracking-wider">Compiling Class Ledgers...</p>
                  </div>
                ) : classSummary ? (
                  <div className="space-y-8 animate-in fade-in duration-300">
                    
                    {/* Redesigned Class Overview Card */}
                    <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-6 sm:p-8 space-y-6">
                      <div className="flex justify-between items-center border-b border-zinc-100 pb-4">
                        <div>
                          <span className="text-[10px] font-black text-orange-500 uppercase tracking-widest">Legacy Rupee Class Summary</span>
                          <h3 className="text-lg font-extrabold text-zinc-900 tracking-tight mt-0.5">
                            Class {classSummary.className} Overview
                          </h3>
                        </div>
                        <span className="px-3 py-1 bg-emerald-50 border border-emerald-100 rounded-full text-[9px] font-bold text-emerald-600 uppercase tracking-wider">
                          Active Session
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-6">
                        <div className="p-4 bg-zinc-50 border border-zinc-150 rounded-xl space-y-1">
                          <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider">Students</p>
                          <p className="text-xl font-extrabold text-zinc-800">{classSummary.studentCount}</p>
                        </div>
                        <div className="p-4 bg-emerald-50/20 border border-emerald-100 rounded-xl space-y-1">
                          <p className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider">Paid</p>
                          <p className="text-xl font-extrabold text-emerald-600">
                            {Math.max(0, classSummary.studentCount - classPendingStudents.length)}
                          </p>
                        </div>
                        <div className="p-4 bg-red-50/20 border border-red-100 rounded-xl space-y-1">
                          <p className="text-[10px] font-bold text-red-500 uppercase tracking-wider">Due</p>
                          <p className="text-xl font-extrabold text-red-500">{classPendingStudents.length}</p>
                        </div>
                        <div className="p-4 bg-blue-50/20 border border-blue-100 rounded-xl space-y-1">
                          <p className="text-[10px] font-bold text-blue-600 uppercase tracking-wider">Collection</p>
                          <p className="text-xl font-extrabold text-blue-600">{formatToINR(classSummary.totalCollected)}</p>
                        </div>
                      </div>

                      <div className="pt-4 border-t border-zinc-100 space-y-2">
                        <div className="flex justify-between items-center text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                          <span>Collection Progress</span>
                          <span className="text-orange-500 font-extrabold">
                            {((classSummary.totalCollected / classSummary.totalExpected) * 100 || 0).toFixed(0)}%
                          </span>
                        </div>
                        <div className="h-3 w-full bg-zinc-100 rounded-full overflow-hidden p-0.5 border border-zinc-100">
                          <div
                            className="h-full bg-gradient-to-r from-orange-400 to-orange-600 rounded-full transition-all duration-1000"
                            style={{
                              width: `${(classSummary.totalCollected / classSummary.totalExpected) * 100 || 0}%`,
                            }}
                          ></div>
                        </div>
                      </div>
                    </div>

                    {/* Student List Table */}
                    <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-6 space-y-4">
                      <div className="flex justify-between items-center border-b border-zinc-100 pb-3">
                        <div>
                          <h4 className="text-xs font-bold text-zinc-800 uppercase tracking-wider">Student Roster</h4>
                          <p className="text-[9px] text-zinc-400 font-bold uppercase tracking-wider mt-0.5">Select a student to manage billing</p>
                        </div>
                        <span className="text-[9px] font-black text-zinc-450 uppercase tracking-wider bg-zinc-50 border border-zinc-200 px-2 py-0.5 rounded-lg">
                          {classStudents.length} Enrolled
                        </span>
                      </div>

                      {isClassStudentsLoading ? (
                        <div className="py-12 flex flex-col items-center justify-center text-zinc-400">
                          <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-orange-500 mb-3"></div>
                          <span className="text-[10px] font-bold uppercase tracking-widest">Loading Class Roster...</span>
                        </div>
                      ) : classStudents.length === 0 ? (
                        <div className="py-12 text-center text-zinc-400 font-bold uppercase text-[10px]">
                          No enrolled students found.
                        </div>
                      ) : (
                        <div className="overflow-x-auto custom-scrollbar">
                          {/* Desktop Table View */}
                          <table className="w-full text-left border-collapse hidden sm:table">
                            <thead>
                              <tr className="text-[10px] font-bold text-zinc-400 border-b border-zinc-100 uppercase tracking-wider">
                                <th className="py-3 px-3">Roll</th>
                                <th className="py-3 px-3">Student Name</th>
                                <th className="py-3 px-3">Status</th>
                                <th className="py-3 px-3">Amount Pending</th>
                                <th className="py-3 px-3 text-right">Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-zinc-50 text-xs text-zinc-700">
                              {classStudents.map((stud) => {
                                const v2RosterStudent = v2RosterByStudentId.get(String(stud._id));
                                const legacyPendingStudent = classPendingStudents.find(p => p.rollNumber === stud.rollNumber);
                                const isPending = v2RosterStudent ? v2RosterStudent.status === 'DUE' : Boolean(legacyPendingStudent);
                                return (
                                  <tr key={stud._id} className="hover:bg-zinc-50/50 transition-all font-semibold">
                                    <td className="py-3.5 px-3 text-zinc-400">{stud.rollNumber}</td>
                                    <td className="py-3.5 px-3 font-bold text-zinc-800">{stud.fullName}</td>
                                    <td className="py-3.5 px-3">
                                      {isPending ? (
                                        <span className="px-2 py-0.5 bg-red-50 text-red-500 rounded text-[9px] font-bold uppercase border border-red-100">
                                          Due
                                        </span>
                                      ) : (
                                        <span className="px-2 py-0.5 bg-emerald-50 text-emerald-600 rounded text-[9px] font-bold uppercase border border-emerald-100">
                                          Paid
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-3.5 px-3 text-zinc-900 font-bold">
                                      {v2RosterStudent ? '₹' + v2RosterStudent.outstandingAmount : legacyPendingStudent ? formatToINR(legacyPendingStudent.pendingAmount) : 'â€”'}<small className="block text-[8px] font-semibold text-zinc-400">{v2RosterStudent ? 'V2 paise ledger' : legacyPendingStudent ? 'Legacy rupee ledger' : 'No legacy due record'}</small>
                                    </td>
                                    <td className="py-3.5 px-3 text-right">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSearchQuery(stud.rollNumber);
                                          handleSearch({ searchTermOverride: stud.rollNumber });
                                        }}
                                        className="px-3 py-1 bg-orange-50 hover:bg-orange-100 border border-orange-100 hover:border-orange-200 text-orange-600 rounded-lg transition-colors font-bold uppercase text-[9px] cursor-pointer"
                                      >
                                        Select & Pay
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>

                          {/* Mobile Cards View */}
                          <div className="block sm:hidden space-y-3">
                            {classStudents.map((stud) => {
                              const v2RosterStudent = v2RosterByStudentId.get(String(stud._id));
                                const legacyPendingStudent = classPendingStudents.find(p => p.rollNumber === stud.rollNumber);
                                const isPending = v2RosterStudent ? v2RosterStudent.status === 'DUE' : Boolean(legacyPendingStudent);
                              return (
                                <div key={stud._id} className="p-4 bg-zinc-50 border border-zinc-150 rounded-xl space-y-3">
                                  <div className="flex justify-between items-center">
                                    <div className="flex items-center gap-2">
                                      <span className="text-[10px] font-black text-zinc-400">R.{stud.rollNumber}</span>
                                      <span className="font-extrabold text-zinc-800 text-xs">{stud.fullName}</span>
                                    </div>
                                    {isPending ? (
                                      <span className="px-2 py-0.5 bg-red-50 text-red-500 rounded text-[8px] font-bold uppercase border border-red-100">
                                        Due
                                      </span>
                                    ) : (
                                      <span className="px-2 py-0.5 bg-emerald-50 text-emerald-600 rounded text-[8px] font-bold uppercase border border-emerald-100">
                                        Paid
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex justify-between items-center pt-2 border-t border-zinc-100 text-[10px] font-bold">
                                    <span className="text-zinc-400 uppercase tracking-wider">Pending Amount:</span>
                                    <span className="text-zinc-900 font-extrabold">{v2RosterStudent ? '₹' + v2RosterStudent.outstandingAmount : legacyPendingStudent ? formatToINR(legacyPendingStudent.pendingAmount) : 'â€”'}<small className="block text-[8px] font-semibold text-zinc-400">{v2RosterStudent ? 'V2 paise ledger' : legacyPendingStudent ? 'Legacy rupee ledger' : 'No legacy due record'}</small></span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                          setSearchQuery(stud.rollNumber);
                                          handleSearch({ searchTermOverride: stud.rollNumber });
                                        }}
                                    className="w-full py-2.5 bg-orange-500 hover:bg-orange-600 text-white rounded-xl text-center text-xs font-bold uppercase transition-colors cursor-pointer"
                                  >
                                    Select & Pay
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                  </div>
                ) : null}

                {/* Secondary Analytics & Trend Charts (Below the fold) */}
                <div className="border-t border-zinc-200/60 pt-8 space-y-6">
                  <div className="flex flex-wrap items-end justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold text-zinc-500 uppercase tracking-widest">Legacy Rupee Analytics & Trend Charts</h4>
                      <p className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider mt-0.5">
                        Database-backed legacy rupee scope only ({academicYear || 'No session'}{selectedClassName ? ' Â· Class ' + selectedClassName : ' Â· All classes'}); kept separate from V2 paise totals.
                      </p>
                    </div>
                    {legacyDashboard && (
                      <span className="rounded-full border border-zinc-200 bg-white px-2.5 py-1 text-[9px] font-bold text-zinc-500 uppercase tracking-wider">
                        {legacyDashboard.paidTransactionCount} Paid Â· {legacyDashboard.pendingTransactionCount} Pending excluded Â· {legacyDashboard.failedTransactionCount} Failed excluded
                      </span>
                    )}
                  </div>

                  {legacyDashboardLoading ? (
                    <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center text-xs font-bold text-zinc-400 uppercase tracking-wider">
                      Loading legacy database analytics...
                    </div>
                  ) : legacyDashboardError ? (
                    <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-xs font-semibold text-rose-700">
                      Unable to load legacy rupee analytics: {legacyDashboardError}
                    </div>
                  ) : !legacyDashboard ? (
                    <div className="rounded-2xl border border-zinc-200 bg-white p-6 text-center text-xs text-zinc-400 font-semibold">
                      Select an academic session to load legacy rupee analytics.
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div className="p-5 bg-white border border-zinc-200 rounded-2xl shadow-sm space-y-2">
                          <span className="text-[9px] font-bold text-zinc-400 uppercase tracking-widest">Expected Yearly Revenue</span>
                          <h4 className="text-xl font-extrabold text-zinc-800">
                            {legacyDashboard.expectedRevenueSupported && legacyDashboard.expectedYearlyRevenue !== null
                              ? formatToINR(legacyDashboard.expectedYearlyRevenue)
                              : 'Not available'}
                          </h4>
                          <p className="text-[9px] text-zinc-400 font-medium">
                            {legacyDashboard.expectedRevenueSupported
                              ? `From ${legacyDashboard.ledgersFoundCount} legacy ledger(s)`
                              : 'No legacy FeeLedger records for this session'}
                          </p>
                        </div>

                        <div className="p-5 bg-white border border-zinc-200 rounded-2xl shadow-sm space-y-2">
                          <span className="text-[9px] font-bold text-blue-600 uppercase tracking-widest">Total Billed</span>
                          <h4 className="text-xl font-extrabold text-blue-700">{formatToINR(legacyDashboard.totalBilled)}</h4>
                          <p className="text-[9px] text-zinc-400 font-medium">Tuition + transport + custom fees</p>
                        </div>

                        <div className="p-5 bg-white border border-zinc-200 rounded-2xl shadow-sm space-y-2">
                          <span className="text-[9px] font-bold text-amber-600 uppercase tracking-widest">Outstanding Balance</span>
                          <h4 className="text-xl font-extrabold text-amber-600">{formatToINR(legacyDashboard.outstandingAmount)}</h4>
                          <p className="text-[9px] text-zinc-400 font-medium">Due till today (IST due day {legacyDashboard.dueDateDay})</p>
                        </div>

                        <div className="p-5 bg-white border border-zinc-200 rounded-2xl shadow-sm space-y-2">
                          <span className="text-[9px] font-bold text-indigo-600 uppercase tracking-widest">Upcoming Collection</span>
                          <h4 className="text-xl font-extrabold text-indigo-600">{formatToINR(legacyDashboard.upcomingCollection)}</h4>
                          <p className="text-[9px] text-zinc-400 font-medium">Future scheduled legacy installments</p>
                        </div>
                      </div>

                      {Array.isArray(legacyDashboard.anomalies) && legacyDashboard.anomalies.length > 0 && (
                        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 space-y-1.5" role="status">
                          <p className="text-[10px] font-black uppercase tracking-wider text-amber-800">Data Integrity Notes</p>
                          <ul className="list-disc pl-4 space-y-1 text-[11px] text-amber-900">
                            {legacyDashboard.anomalies.map((item) => (
                              <li key={item.code}>{item.message}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {/* Monthly Collection Trend representation */}
                      {Array.isArray(legacyDashboard.monthlyData) && legacyDashboard.monthlyData.length > 0 && (
                        <div className="bg-white border border-zinc-200 rounded-2xl shadow-sm p-6 space-y-6">
                          <div className="flex flex-wrap justify-between items-center gap-2 border-b border-zinc-100 pb-3">
                            <span className="text-xs font-bold text-zinc-700 uppercase tracking-wider">Historical Monthly Collection Trends (Asia/Kolkata)</span>
                            <span className="text-[9px] font-black text-zinc-400 uppercase tracking-wider">Academic Year {legacyDashboard.academicYear}</span>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4">
                            {legacyDashboard.monthlyData.map((m) => {
                              const statusMeta = REPORTING_STATUS_META[m.reportingStatus] || REPORTING_STATUS_META.NO_EXPECTED;
                              const barWidth = m.collectionRatio === null ? 0 : Math.min(100, Math.max(0, m.collectionRatio));
                              return (
                                <div key={m.month} className="p-3 bg-zinc-50 border border-zinc-150 rounded-xl space-y-2.5 hover:border-orange-200 transition-colors">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="text-[10px] font-black text-zinc-700 uppercase tracking-wider">{m.month}</span>
                                    <span className={cn('rounded-full px-1.5 py-0.5 text-[8px] font-bold uppercase whitespace-nowrap', statusMeta.className)}>
                                      {statusMeta.label}
                                    </span>
                                  </div>
                                  <div className="space-y-1">
                                    <div className="flex justify-between text-[9px] font-semibold text-zinc-400">
                                      <span>Collected:</span>
                                      <span className="text-zinc-800 font-bold">{formatToINR(m.collected)}</span>
                                    </div>
                                    <div className="flex justify-between text-[9px] font-semibold text-zinc-400">
                                      <span>Expected:</span>
                                      <span className="text-zinc-800 font-bold">{m.expected > 0 ? formatToINR(m.expected) : 'â€”'}</span>
                                    </div>
                                  </div>
                                  <div className="space-y-1">
                                    <div className="flex justify-between items-center text-[8px] font-bold text-zinc-400">
                                      <span>Ratio:</span>
                                      <span className="text-orange-500 font-extrabold">{m.collectionRatio === null ? 'N/A' : m.collectionRatio + '%'}</span>
                                    </div>
                                    <div className="h-1.5 w-full bg-zinc-200 rounded-full overflow-hidden p-0">
                                      <div
                                        className="h-full bg-orange-500 rounded-full transition-all"
                                        style={{ width: `${barWidth}%` }}
                                      ></div>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>

              </div>
            ) : (
              
              /* STEP 2: ACTIVE STUDENT BILLING DETAILS PORTAL */
              student && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start animate-in fade-in duration-300">
                  {studentLedgerClassification?.ledgerVersion === 'V2_PAISE' && (
                    <section data-testid="fee-collection-student-profile-column" className="lg:col-span-5 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm space-y-4">
                      <div className="flex items-center gap-3"><div className="h-12 w-12 rounded-xl bg-blue-600 text-white flex items-center justify-center font-black">{getStudentInitials(student.name)}</div><div className="min-w-0"><h3 className="text-sm font-black">{student.name}</h3><p className="text-[11px] text-slate-500">{student.class} Â· Roll {student.roll || 'â€”'} Â· {student.admissionNumber || 'â€”'}</p></div><span className="ml-auto rounded-full bg-indigo-50 px-2 py-1 text-[9px] font-black text-indigo-700">V2 PAISE</span></div>
                      <div className="grid grid-cols-2 gap-2 text-xs"><div className="rounded-xl bg-slate-50 p-3"><span className="text-[10px] text-slate-500">Father / Guardian</span><b className="mt-1 block">{student.fatherName || 'â€”'}</b></div><div className="rounded-xl bg-slate-50 p-3"><span className="text-[10px] text-slate-500">Mobile</span><b className="mt-1 block">{student.phone || 'â€”'}</b></div><div className="col-span-2 rounded-xl bg-slate-50 p-3"><span className="text-[10px] text-slate-500">Address</span><b className="mt-1 block">{student.address || 'â€”'}</b></div></div>
                      <div className="grid grid-cols-2 gap-2">{[['Billed', v2StudentLedgerData?.ledger?.totalFeePaise], ['Paid', v2StudentLedgerData?.ledger?.totalPaidPaise], ['Waived', v2StudentLedgerData?.ledger?.totalWaivedPaise], ['Outstanding', v2StudentLedgerData?.ledger?.outstandingPaise]].map(([label, value]) => <div key={label} className="rounded-xl border border-slate-100 p-3"><span className="text-[10px] text-slate-500">{label}</span><b className="mt-1 block text-sm">{Number.isSafeInteger(value) ? '₹' + new Intl.NumberFormat('en-IN').format(Math.floor(value / 100)) + '.' + String(value % 100).padStart(2, '0') : 'â€”'}</b></div>)}</div>
                      <p className="text-[10px] text-slate-500">Academic session: {academicYear || 'â€”'} Â· Ledger identity verified by backend.</p>
                    </section>
                  )}
                  {studentLedgerClassification?.ledgerVersion === 'UNREGISTERED' && (
                    <section data-testid="fee-collection-unregistered-state" className="lg:col-span-12 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="h-12 w-12 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center font-black">{getStudentInitials(student.name)}</div>
                          <div>
                            <h3 className="text-sm font-black text-slate-900">{student.name}</h3>
                            <p className="text-[11px] text-slate-500">Class {student.class} Â· Roll {student.roll || 'â€”'} Â· {student.admissionNumber || 'â€”'}</p>
                          </div>
                        </div>
                        <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[10px] font-black uppercase tracking-wider text-slate-600">No Ledger Registered</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs border-t border-slate-100 pt-4">
                        <div className="rounded-xl bg-slate-50 p-3"><span className="text-[10px] text-slate-500 block">Father's Name</span><b className="text-slate-800">{student.fatherName || 'â€”'}</b></div>
                        <div className="rounded-xl bg-slate-50 p-3"><span className="text-[10px] text-slate-500 block">Mobile Number</span><b className="text-slate-800">{student.phone || 'â€”'}</b></div>
                        <div className="rounded-xl bg-slate-50 p-3"><span className="text-[10px] text-slate-500 block">Academic Session</span><b className="text-slate-800">{academicYear || 'â€”'}</b></div>
                        <div className="rounded-xl bg-slate-50 p-3"><span className="text-[10px] text-slate-500 block">Address</span><b className="text-slate-800 truncate block">{student.address || 'â€”'}</b></div>
                      </div>
                      <div role="status" className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-900">
                        <b>No financial ledger has been registered for this student in session {academicYear || 'selected'}.</b> Neither a legacy rupee FeeLedger nor a V2 paise identity exists yet. No payment actions are shown, and no ledger is created automatically.
                      </div>
                    </section>
                  )}
                  {studentLedgerClassification?.ledgerVersion === 'MIXED_OR_INVALID' && (
                    <section role="alert" className="lg:col-span-12 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm font-semibold text-rose-800">
                      <b>Administrative Data Integrity Warning:</b> Financial ledger classification is mixed or invalid ({studentLedgerClassification.reason || 'CONFLICTING_IDENTITY'}). Legacy and V2 payment controls are both blocked for this student/session until an authorized reconciliation is completed.
                    </section>
                  )}
                  {studentLedgerClassification?.ledgerVersion === 'CLASSIFICATION_UNAVAILABLE' && (
                    <section role="alert" data-testid="fee-ledger-classification-unavailable" className="lg:col-span-12 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm font-semibold text-amber-900">
                      <b>Ledger status could not be verified.</b> The classification API request failed{studentLedgerClassification.httpStatus ? ` (HTTP ${studentLedgerClassification.httpStatus})` : ''}. This is not proof of mixed or corrupt financial data. Payment actions remain safely unavailable until the API connection is restored. Diagnostic: {studentLedgerClassification.reason || 'CLASSIFICATION_REQUEST_FAILED'}.
                    </section>
                  )}
                  <V2FeePaymentWorkspace student={student} selectedClassId={selectedClass} selectedSessionId={dashboardSessionId} selectedSessionName={academicYear} onClassificationChange={handleLedgerClassificationChange} onLedgerDataChange={handleV2LedgerDataChange} onOpenRelief={() => setShowV2FeeReliefPanel(true)} />
                  
                  {/* CENTER PANEL (Student Profile & Billing Summary - 5 cols) */}
                  <div className={studentLedgerClassification?.ledgerVersion === 'LEGACY_RUPEES' && studentLedgerSessionId === dashboardSessionId ? 'lg:col-span-5 space-y-6' : 'hidden'}>
                    
                    {/* Student Profile Info Card */}
                    <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-6 relative overflow-hidden">
                      <div className="absolute right-0 top-0 w-24 h-24 bg-zinc-50 rounded-bl-[2rem] flex items-center justify-center font-bold text-xs text-zinc-400">
                        Roll: {student.roll}
                      </div>
                      <div className="flex items-center gap-4">
                        <div className="w-14 h-14 bg-orange-500 text-white rounded-xl flex items-center justify-center text-lg font-black tracking-tight shrink-0 shadow-md shadow-orange-100">
                          {getStudentInitials(student.name)}
                        </div>
                        <div className="space-y-1">
                          <h4 className="text-md font-bold text-zinc-900 tracking-tight leading-tight">{student.name}</h4>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[9px] font-bold uppercase text-zinc-500 bg-zinc-100 px-2 py-0.5 rounded border border-zinc-200">
                              Class {student.class}
                            </span>
                            {student.dueFee <= 0 ? (
                              <span className="px-2 py-0.5 bg-emerald-50 text-emerald-600 rounded text-[9px] font-bold uppercase tracking-wider">
                                Paid Off
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 bg-orange-50 text-orange-600 rounded text-[9px] font-bold uppercase tracking-wider">
                                Due
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Expanded Student Profile Details */}
                      <div className="mt-5 pt-5 border-t border-zinc-100 grid grid-cols-2 gap-x-4 gap-y-3 text-[10px] text-zinc-600">
                        <div>
                          <span className="text-[8px] font-bold text-zinc-400 uppercase tracking-wider block mb-0.5">Father's Name</span>
                          <span className="font-extrabold text-zinc-800 uppercase block truncate">{student.fatherName || 'N/A'}</span>
                        </div>
                        <div>
                          <span className="text-[8px] font-bold text-zinc-400 uppercase tracking-wider block mb-0.5">Mobile Number</span>
                          <span className="font-extrabold text-zinc-800 block truncate">{student.phone || 'N/A'}</span>
                        </div>
                        <div>
                          <span className="text-[8px] font-bold text-zinc-400 uppercase tracking-wider block mb-0.5">Aadhaar Number</span>
                          <span className="font-extrabold text-zinc-800 uppercase block truncate">{student.aadhar || 'N/A'}</span>
                        </div>
                        <div>
                          <span className="text-[8px] font-bold text-zinc-400 uppercase tracking-wider block mb-0.5">Address</span>
                          <span className="font-extrabold text-zinc-800 uppercase block truncate" title={student.address}>{student.address || 'N/A'}</span>
                        </div>
                      </div>
                    </div>

                    {/* Student Ledger Financials Summary */}
                    <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-6 space-y-6">
                      <h5 className="text-xs font-bold text-zinc-800 uppercase tracking-wider border-b border-zinc-100 pb-3">Student Billing Summary</h5>
                      
                      <div className="space-y-3.5">
                        <div className="flex justify-between items-center text-xs">
                          <span className="text-zinc-400 font-bold uppercase tracking-tight">Academic Tuition Base</span>
                          <span className="text-zinc-900 font-bold">
                            {formatToINR(student.ledger?.monthlyBreakdown?.[0]?.amount || 0)} <span className="text-[10px] text-zinc-400 font-medium">/ Mo</span>
                          </span>
                        </div>

                        <div className="flex justify-between items-center text-xs">
                          <span className="text-zinc-400 font-bold uppercase tracking-tight">Settled Months</span>
                          <span className="text-emerald-600 font-bold">
                            {(student.ledger?.monthlyBreakdown || []).filter((m) => m.status === "PAID").length} Months
                          </span>
                        </div>

                        <div className="flex justify-between items-center text-xs">
                          <span className="text-zinc-400 font-bold uppercase tracking-tight">Outstanding Months</span>
                          <span className="text-orange-500 font-bold">
                            {(student.ledger?.monthlyBreakdown || []).filter((m) => m.status !== "PAID" && m.status !== "EXEMPTED").length} Months
                          </span>
                        </div>

                        <div className="flex justify-between items-center text-xs border-t border-zinc-100 pt-3">
                          <span className="text-zinc-400 font-bold uppercase tracking-tight">Transport Mode</span>
                          <span className={cn(
                            "px-2 py-0.5 rounded text-[10px] font-bold uppercase",
                            student.transportMode === 'School Bus'
                              ? "bg-orange-50 text-orange-600 border border-orange-100"
                              : "bg-zinc-100 text-zinc-500 border border-zinc-200"
                          )}>
                            {student.transportMode || 'Private'}
                          </span>
                        </div>

                        {student.transportMode === 'School Bus' && (
                          <div className="flex justify-between items-center text-xs">
                            <span className="text-zinc-400 font-bold uppercase tracking-tight">Transport Fee Base</span>
                            {isEditingTransportFee ? (
                              <div className="flex items-center gap-1.5">
                                <span className="text-zinc-400 font-black">₹</span>
                                <input
                                  type="number"
                                  value={tempTransportFee}
                                  onChange={(e) => setTempTransportFee(e.target.value)}
                                  className="w-16 px-1.5 py-0.5 border border-zinc-200 rounded text-center text-xs font-bold text-zinc-900 outline-none focus:ring-2 focus:ring-orange-100"
                                  placeholder="500"
                                  disabled={isUpdatingFee}
                                />
                                <button
                                  type="button"
                                  onClick={handleUpdateTransportFee}
                                  disabled={isUpdatingFee}
                                  className="px-2 py-0.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-600 rounded text-[9px] font-bold uppercase transition-colors"
                                >
                                  {isUpdatingFee ? "..." : "Save"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setIsEditingTransportFee(false)}
                                  disabled={isUpdatingFee}
                                  className="px-2 py-0.5 bg-zinc-50 hover:bg-zinc-100 text-zinc-400 rounded text-[9px] font-bold uppercase transition-colors"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2">
                                <span className="text-zinc-900 font-bold">
                                  {formatToINR(Number.isFinite(Number(student.transportFee)) ? Number(student.transportFee) : 0)} <span className="text-[10px] text-zinc-400 font-medium">/ Mo</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTempTransportFee((Number.isFinite(Number(student.transportFee)) ? Number(student.transportFee) : 0).toString());
                                    setIsEditingTransportFee(true);
                                  }}
                                  className="text-[10px] text-orange-600 hover:text-orange-700 font-bold uppercase underline transition-colors"
                                >
                                  Edit
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Payment Completion progress */}
                      <div className="space-y-2 border-t border-zinc-100 pt-4">
                        <div className="flex justify-between items-center text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                          <span>Payment Progress</span>
                          <span className="text-orange-500 font-black">{paymentProgressRatio}%</span>
                        </div>
                        <div className="h-2 w-full bg-zinc-100 rounded-full overflow-hidden p-0.5 border border-zinc-100">
                          <div
                            className="h-full bg-orange-500 rounded-full transition-all duration-1000"
                            style={{ width: `${paymentProgressRatio}%` }}
                          ></div>
                        </div>
                      </div>

                      <div className="border-t border-zinc-100 pt-4 space-y-2">
                        <div className="flex justify-between items-center text-xs">
                          <span className="text-zinc-400 font-bold uppercase tracking-wider">Outstanding Till Today</span>
                          <span className="font-bold text-red-500">
                            {formatToINR(Math.max(0, student.dueFee))}
                          </span>
                        </div>
                        <div className="flex justify-between items-center text-xs">
                          <span className="text-zinc-400 font-bold uppercase tracking-wider">Upcoming Fees</span>
                          <span className="font-bold text-blue-500">
                            {formatToINR(Math.max(0, student.upcomingFee))}
                          </span>
                        </div>
                        <div className="flex justify-between items-center border-t border-zinc-50 pt-2 font-black text-xs">
                          <span className="text-zinc-650 uppercase tracking-wider">Total Outstanding</span>
                          <span className="text-base text-zinc-900">
                            {formatToINR(Math.max(0, student.dueFee + student.upcomingFee))}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Custom Fees Breakdown Card */}
                    <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-6 space-y-4">
                      <div className="flex justify-between items-center border-b border-zinc-100 pb-3">
                        <div className="flex items-center gap-2">
                          <Tag size={15} className="text-orange-500" />
                          <h5 className="text-xs font-bold text-zinc-800 uppercase tracking-wider">Custom / Other Fees</h5>
                        </div>
                        <button
                          type="button"
                          onClick={() => setIsAddCustomFeeModalOpen(true)}
                          className="flex items-center gap-1 px-3 py-1 bg-orange-50 hover:bg-orange-100 text-orange-600 border border-orange-100 hover:border-orange-200 rounded-xl text-[10px] font-bold uppercase transition-all shadow-sm cursor-pointer"
                        >
                          <Plus size={13} />
                          <span>Add Custom Fee</span>
                        </button>
                      </div>

                      {(!student.ledger?.customFees || student.ledger.customFees.length === 0) ? (
                        <div className="text-center py-4 text-zinc-400 text-xs font-medium">
                          No custom fees added for this student.
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {student.ledger.customFees.map((cf) => (
                            <div key={cf._id} className="p-3 bg-zinc-50/50 border border-zinc-200/70 rounded-xl flex items-center justify-between gap-3 hover:border-orange-200 transition-colors">
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-xs text-zinc-800 truncate">{cf.name}</span>
                                  <span className={cn(
                                    "px-2 py-0.5 rounded text-[8px] font-bold uppercase border",
                                    cf.status === 'PAID'
                                      ? "bg-emerald-50 text-emerald-600 border-emerald-100"
                                      : cf.status === 'PARTIAL'
                                        ? "bg-orange-50 text-orange-600 border-orange-100"
                                        : "bg-red-50 text-red-500 border-red-100"
                                  )}>
                                    {cf.status}
                                  </span>
                                </div>
                                {cf.remarks && (
                                  <p className="text-[10px] text-zinc-400 italic truncate">{cf.remarks}</p>
                                )}
                                <div className="text-[10px] font-bold text-zinc-500">
                                  Total: {formatToINR(cf.amount)} | Paid: {formatToINR(cf.paidAmount)} | Pending: <span className="text-zinc-900 font-extrabold">{formatToINR(cf.pending)}</span>
                                </div>
                              </div>

                              {(cf.paidAmount === 0 && cf.status === 'UNPAID') && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteCustomFee(cf._id)}
                                  disabled={deletingCustomFeeId === cf._id}
                                  className="p-2 text-zinc-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer shrink-0"
                                  title="Delete unpaid custom fee"
                                >
                                  {deletingCustomFeeId === cf._id ? (
                                    <span className="text-[9px] font-bold">...</span>
                                  ) : (
                                    <Trash2 size={14} />
                                  )}
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Timeline Statement Breakdown */}
                    <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-6 space-y-4">
                      <div className="flex flex-col gap-2 border-b border-zinc-100 pb-3">
                        <h5 className="text-xs font-bold text-zinc-800 uppercase tracking-wider">Statement Breakdown</h5>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {["ALL", "DUE", "UPCOMING", "PAID", "WAIVED", "PARTIAL"].map((filter) => (
                            <button
                              key={filter}
                              type="button"
                              onClick={() => setTimelineFilter(filter)}
                              className={cn(
                                "px-2.5 py-1 rounded-lg text-[9px] font-extrabold uppercase tracking-wider transition-all border cursor-pointer",
                                timelineFilter === filter
                                  ? "bg-orange-500 border-orange-500 text-white"
                                  : "bg-zinc-50 border-zinc-200 text-zinc-500 hover:bg-zinc-100 hover:border-zinc-300"
                              )}
                            >
                              {filter}
                            </button>
                          ))}
                        </div>
                      </div>
                      
                      <div className="space-y-4 max-h-60 overflow-y-auto custom-scrollbar pr-1 relative pl-4 border-l border-zinc-100">
                        {filteredTimelineMonths.length === 0 ? (
                          <div className="text-center py-6 text-zinc-400 text-xs font-medium">
                            No months match the selected filter.
                          </div>
                        ) : (
                          filteredTimelineMonths.map((monthInfo) => (
                            <div key={monthInfo.month} className="relative space-y-1">
                              {/* Dot indicator */}
                              <div className={cn(
                                "absolute -left-[21px] top-1.5 w-2.5 h-2.5 rounded-full border border-white",
                                monthInfo.status === "PAID"
                                  ? "bg-emerald-500"
                                  : monthInfo.status === "EXEMPTED"
                                    ? "bg-purple-500"
                                    : monthInfo.status === "DUE"
                                      ? "bg-red-500"
                                      : "bg-blue-400"
                              )}></div>

                              <div className={cn(
                                "flex items-center justify-between text-xs p-3 rounded-xl border transition-all",
                                monthInfo.status === "PAID"
                                  ? "bg-emerald-50/25 border-emerald-100"
                                  : monthInfo.status === "EXEMPTED"
                                    ? "bg-purple-50/25 border-purple-100"
                                    : monthInfo.status === "DUE"
                                      ? "bg-red-50/25 border-red-100"
                                      : "bg-blue-50/25 border-blue-100"
                              )}>
                                <span className="font-bold text-zinc-700 uppercase tracking-wider">{monthInfo.month}</span>
                                <div className="flex items-center gap-2.5">
                                  <span className="text-[10px] font-bold text-zinc-400">{formatToINR(monthInfo.amount)}</span>
                                  {monthInfo.status === "PAID" ? (
                                    <span className="px-2 py-0.5 bg-emerald-50 text-emerald-600 rounded text-[9px] font-bold uppercase">Paid</span>
                                  ) : monthInfo.status === "PARTIAL" ? (
                                    <span className="px-2 py-0.5 bg-orange-50 text-orange-605 rounded text-[9px] font-bold uppercase">Partial</span>
                                  ) : monthInfo.status === "EXEMPTED" ? (
                                    <span className="px-2 py-0.5 bg-purple-50 text-purple-650 rounded text-[9px] font-bold uppercase">Waived</span>
                                  ) : monthInfo.status === "DUE" ? (
                                    <span className="px-2 py-0.5 bg-red-50 text-red-500 rounded text-[9px] font-bold uppercase">Due</span>
                                  ) : (
                                    <span className="px-2 py-0.5 bg-blue-50 text-blue-600 rounded text-[9px] font-bold uppercase">Upcoming</span>
                                  )}
                                </div>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                  </div>

                  {/* RIGHT PANEL (Payment Form & History Table - 7 cols) */}
                  <div className={studentLedgerClassification?.ledgerVersion === 'LEGACY_RUPEES' && studentLedgerSessionId === dashboardSessionId ? 'lg:col-span-7 space-y-6' : 'hidden'}>
                    
                    {studentLedgerClassification?.ledgerVersion === 'LEGACY_RUPEES' && (
                      <div role="status" className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-[11px] text-sky-900">
                        <b>Legacy rupee ledger.</b> This student's current record is handled only by the existing legacy fee workflow. V2 paise payment APIs are not used as a fallback.
                      </div>
                    )}
                    {/* Record Fee Payment Form */}
                    <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-8 space-y-6">
                      <div className="border-b border-zinc-100 pb-4">
                        <h4 className="text-md font-bold text-zinc-800 uppercase tracking-tight">Record Fee Settlement</h4>
                        <p className="text-xs text-zinc-400 font-medium">Submit incoming payments and generate vouchers</p>
                      </div>

                      {/* Month Picker Selection Grid */}
                      <div className="space-y-3">
                        <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest ml-1">Payment Target Month *</label>
                        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                          {[...(student.ledger?.monthlyBreakdown || [])].sort((a, b) => {
                            return academicMonthOrder.indexOf(a.month) - academicMonthOrder.indexOf(b.month);
                          }).map((m) => (
                            <button
                              key={m.month}
                              type="button"
                              onClick={() => handleMonthClick(m.month)}
                              disabled={!["DUE", "PARTIAL", "UPCOMING"].includes(m.status)}
                              className={cn(
                                "relative py-3 px-2 rounded-xl text-[10px] font-bold uppercase tracking-wider transition-all border text-center flex items-center justify-center min-h-[44px]",
                                selectedMonths.includes(m.month)
                                  ? "bg-orange-500 border-orange-500 text-white shadow-md shadow-orange-100 scale-95"
                                  : m.status === "PAID"
                                    ? "bg-emerald-50/50 border-emerald-100/50 text-emerald-600/70 cursor-not-allowed opacity-60"
                                    : m.status === "EXEMPTED"
                                      ? "bg-zinc-100 border-zinc-200 text-zinc-400 cursor-not-allowed opacity-50"
                                      : m.status === "UPCOMING"
                                        ? "bg-blue-50 border-blue-100 text-blue-600 hover:border-blue-300 hover:bg-blue-100/60 cursor-pointer"
                                        : m.status === "PARTIAL"
                                          ? "bg-amber-100 border-amber-300 text-amber-800 hover:border-amber-400 hover:bg-amber-200/70 cursor-pointer"
                                          : m.status === "DUE"
                                            ? "bg-amber-50 border-amber-300 text-amber-800 hover:border-amber-400 hover:bg-amber-100 cursor-pointer"
                                            : "bg-zinc-50/50 border-zinc-200 text-zinc-600 hover:border-amber-300 hover:bg-amber-50/50",
                              )}
                            >
                              <span>{m.month.substring(0, 3)}</span>
                              {m.status === "PAID" && (
                                <span className="absolute -top-1 -right-1 bg-emerald-600 text-white w-4 h-4 rounded-full flex items-center justify-center border border-white text-[8px]">
                                  <Check aria-hidden="true" size={11} strokeWidth={3.5} />
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      </div>

                      {student.transportMode === 'School Bus' && (
                        <div className="flex items-center gap-3 bg-orange-50/20 border border-orange-100 rounded-xl p-4 transition-all">
                          <input
                            type="checkbox"
                            id="include-transport-checkbox"
                            checked={includeTransport}
                            onChange={(e) => setIncludeTransport(e.target.checked)}
                            className="w-4 h-4 text-orange-500 border-zinc-300 rounded focus:ring-orange-500 cursor-pointer accent-orange-500"
                          />
                          <label htmlFor="include-transport-checkbox" className="text-xs font-bold text-zinc-700 cursor-pointer select-none">
                            Include Transport Fee <span className="text-orange-600 font-black">(₹{Number.isFinite(Number(student.transportFee)) ? Number(student.transportFee) : 0} / Month)</span>
                          </label>
                        </div>
                      )}

                      {selectedMonths.length > 0 && availableLegacyBackDueRows.length > 0 && (
                        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
                          <input
                            type="checkbox"
                            id="include-back-due-checkbox"
                            checked={includeBackDue}
                            onChange={(event) => setIncludeBackDue(event.target.checked)}
                            className="mt-0.5 h-4 w-4 accent-orange-500 cursor-pointer"
                          />
                          <label htmlFor="include-back-due-checkbox" className="flex-1 cursor-pointer select-none text-xs font-bold text-zinc-700">
                            Include back due <span className="font-black text-orange-600">{formatToINR(availableLegacyBackDueTotal)}</span>
                            <span className="mt-1 block text-[10px] font-medium text-zinc-500">Outstanding tuition and transport from earlier months will be collected first.</span>
                          </label>
                        </div>
                      )}

                      {String(user?.role || '').toLowerCase() === 'admin' && (
                        <button
                          type="button"
                          data-testid="legacy-waive-fee-btn"
                          onClick={openFeeWaiverPanel}
                          className="w-full flex items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-xs font-bold text-zinc-700 hover:bg-orange-50 hover:border-orange-200 hover:text-orange-700 transition-colors cursor-pointer"
                        >
                          <Tag size={13} />
                          <span>Waive Fee / Concession</span>
                        </button>
                      )}

                      {student.ledger?.customFees && student.ledger.customFees.filter(cf => cf.status !== 'PAID').length > 0 && (
                        <div className="space-y-3 pt-1">
                          <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest ml-1">Include Custom / Other Fees</label>
                          <div className="space-y-2">
                            {student.ledger.customFees.filter(cf => cf.status !== 'PAID').map((cf) => (
                              <div
                                key={cf._id}
                                onClick={() => handleCustomFeeToggle(cf._id)}
                                className={cn(
                                  "flex items-center justify-between p-3 border rounded-xl cursor-pointer transition-all select-none",
                                  selectedCustomFees.includes(cf._id)
                                    ? "bg-orange-50/40 border-orange-400 shadow-sm"
                                    : "bg-zinc-50/50 border-zinc-200 hover:border-orange-200"
                                )}
                              >
                                <div className="flex items-center gap-3">
                                  <input
                                    type="checkbox"
                                    checked={selectedCustomFees.includes(cf._id)}
                                    onChange={() => {}}
                                    className="w-4 h-4 text-orange-500 border-zinc-300 rounded focus:ring-orange-500 cursor-pointer accent-orange-500"
                                  />
                                  <div>
                                    <p className="text-xs font-bold text-zinc-800">{cf.name}</p>
                                    {cf.remarks && <p className="text-[9px] text-zinc-400 italic">{cf.remarks}</p>}
                                  </div>
                                </div>
                                <span className="text-xs font-black text-orange-600">₹{cf.pending}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Amount & Mode Selector Row */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                        
                        {/* Amount Entry Input */}
                        <div className="space-y-1.5">
                          <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest ml-1">Collection Value *</label>
                          <div className="relative">
                            <span className="absolute left-4 top-1/2 -translate-y-1/2 font-bold text-zinc-400 text-xs">₹</span>
                            <input
                              type="number"
                              value={amount}
                              onChange={(e) => setAmount(e.target.value)}
                              className="w-full pl-8 pr-4 py-3.5 bg-zinc-50/50 border border-zinc-200 rounded-2xl text-xs font-bold text-zinc-900 focus:ring-4 focus:ring-orange-100 focus:bg-white outline-none transition-all"
                              placeholder="0.00"
                            />
                          </div>
                        </div>

                        {/* Payment Mode Selector Pills */}
                        <div className="space-y-1.5">
                          <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest ml-1">Payment Method *</label>
                          <div className="grid grid-cols-3 gap-2">
                            {["CASH", "UPI", "CARD", "BANK", "ONLINE"].map((mode) => (
                              <button
                                key={mode}
                                type="button"
                                onClick={() => setPaymentMode(mode)}
                                className={cn(
                                  "py-3 px-1 rounded-xl border text-[9px] font-bold uppercase tracking-wider transition-all cursor-pointer text-center min-h-[44px]",
                                  paymentMode === mode
                                    ? "bg-orange-500 border-orange-500 text-white shadow-md shadow-orange-100"
                                    : "bg-zinc-50 border-zinc-200 text-zinc-500 hover:border-zinc-350"
                                )}
                              >
                                {mode}
                              </button>
                            ))}
                          </div>
                        </div>

                      </div>

                      {/* Live Payment Allocation Preview */}
                      {legacyAllocationPreview.rows.length > 0 && (
                        <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 space-y-2.5" aria-label="Payment allocation preview">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-black uppercase tracking-wider text-zinc-600">Payment allocation preview</span>
                            <span className="text-[9px] font-semibold text-zinc-400">Previewed in selected order | Server revalidates</span>
                          </div>
                          <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                            {legacyAllocationPreview.rows.map((row) => (
                              <div key={row.key} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200/70 bg-white px-3 py-2 text-[10px]">
                                <span className="font-bold text-zinc-800">{row.period} — {row.head}{row.isBackDue ? ' — Back due' : ''}</span>
                                <span className="text-zinc-500">Orig {formatToINR(row.original)} | Prev {formatToINR(row.previouslyPaid)}</span>
                                <span className="font-black text-emerald-700">Alloc {formatToINR(row.allocation)}</span>
                                <span className="font-bold text-zinc-700">Rem {formatToINR(row.remaining)}</span>
                                <span className={cn('rounded-full px-2 py-0.5 text-[8px] font-black uppercase', row.finalStatus === 'PAID' ? 'bg-emerald-50 text-emerald-700' : row.finalStatus === 'PARTIAL' ? 'bg-amber-50 text-amber-700' : 'bg-rose-50 text-rose-600')}>
                                  {row.finalStatus}
                                </span>
                              </div>
                            ))}
                          </div>
                          <div className="grid grid-cols-3 gap-2 border-t border-zinc-200 pt-2 text-[10px]">
                            <div><span className="text-zinc-400 block">Expected</span><b className="text-zinc-800">{formatToINR(legacyAllocationPreview.expectedTotal)}</b></div>
                            <div><span className="text-zinc-400 block">Received</span><b className="text-zinc-800">{formatToINR(legacyAllocationPreview.receivedTotal)}</b></div>
                            <div><span className="text-zinc-400 block">Remaining due</span><b className={legacyAllocationPreview.remainingTotal > 0 ? 'text-rose-600' : 'text-emerald-700'}>{formatToINR(legacyAllocationPreview.remainingTotal)}</b></div>
                          </div>
                        </div>
                      )}

                      {/* Submit CTA */}
                      <div className="pt-4">
                        <Button
                          onClick={() => handlePayment()}
                          loading={loading}
                          disabled={loading || !amount || amount <= 0 || (selectedMonths.length === 0 && selectedCustomFees.length === 0)}
                          className="w-full py-4 bg-orange-500 hover:bg-orange-600 text-white rounded-2xl text-xs font-bold uppercase tracking-widest flex items-center justify-center gap-2 shadow-md shadow-orange-100 active:scale-98 transition-transform"
                        >
                          Confirm payment entry & Print receipt
                        </Button>
                      </div>

                    </div>

                    {/* Settlement Records History Table */}
                    <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-6 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-150 pb-4">
                        <div>
                          <h5 className="text-xs font-bold text-zinc-800 uppercase tracking-wider">Settlement Records</h5>
                          <span className="text-[9px] font-bold text-zinc-400 uppercase tracking-wider">Showing last 5 entries</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={handleExportCSV}
                            disabled={transactions.length === 0}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-zinc-200 rounded-lg text-[9px] font-bold text-zinc-500 hover:text-zinc-800 hover:border-zinc-300 transition-colors uppercase tracking-wider cursor-pointer disabled:opacity-50"
                          >
                            <FileSpreadsheet size={12} /> Export CSV
                          </button>
                        </div>
                      </div>

                      <div className="overflow-x-auto custom-scrollbar">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="text-[10px] font-bold text-zinc-400 border-b border-zinc-100 uppercase tracking-wider">
                              <th className="py-3 px-3">Receipt</th>
                              <th className="py-3 px-3">Month</th>
                              <th className="py-3 px-3">Amount</th>
                              <th className="py-3 px-3">Date</th>
                              <th className="py-3 px-3 text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-50 text-xs">
                            {transactions.length === 0 ? (
                              <tr>
                                <td colSpan="5" className="py-8 text-center text-zinc-400 font-bold uppercase tracking-wide">
                                  No recent receipts found for this student.
                                </td>
                              </tr>
                            ) : (
                              transactions.slice(0, 5).map((tx, index) => (
                                <tr key={tx._id || index} className="hover:bg-zinc-50/50 transition-colors text-zinc-700 font-semibold rounded-lg">
                                  <td className="py-3 px-3 text-orange-600 font-bold uppercase">
                                    {tx.receiptNumber || (tx._id ? tx._id.toString().slice(-6).toUpperCase() : "N/A")}
                                  </td>
                                  <td className="py-3 px-3 uppercase">{Array.isArray(tx.month) ? tx.month.join(", ") : tx.month}</td>
                                  <td className="py-3 px-3 text-zinc-900 font-bold">{formatToINR(tx.amount)}</td>
                                  <td className="py-3 px-3 text-zinc-400 font-medium">{new Date(tx.createdAt).toLocaleDateString()}</td>
                                  <td className="py-3 px-3 text-right">
                                    <button
                                      onClick={() => handleDownloadReceipt(tx)}
                                      className="p-2 text-orange-600 hover:text-orange-700 bg-orange-50 hover:bg-orange-100 border border-transparent rounded-lg transition-all inline-flex items-center justify-center cursor-pointer"
                                      title="Open Receipt Preview"
                                    >
                                      <Download size={13} />
                                    </button>
                                    {tx.financialSchemaVersion !== 2 && tx.status === 'Paid' && (
                                      <button type="button" onClick={() => handleReverseLegacyReceipt(tx)} disabled={!tx.legacyAllocationSnapshot?.length} className="ml-1 p-2 text-rose-600 bg-rose-50 rounded-lg disabled:opacity-40" title={tx.legacyAllocationSnapshot?.length ? 'Reverse payment' : 'Historical receipt has no verified allocation snapshot'}>
                                        <Trash2 size={13} />
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>

                  </div>

                  {/* FULL-WIDTH BOTTOM: Fee Activity & Adjustments (Legacy Scope) */}
                  {studentLedgerClassification?.ledgerVersion === 'LEGACY_RUPEES' && studentLedgerSessionId === dashboardSessionId && (
                    <section data-testid="legacy-fee-activity-section" className="lg:col-span-12 bg-white rounded-2xl border border-zinc-200 shadow-sm p-6 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-3">
                        <div>
                          <h5 className="text-xs font-black text-zinc-800 uppercase tracking-wider">Fee activity & adjustments</h5>
                          <p className="text-[10px] text-zinc-400 font-medium">Legacy rupee payments and exempted months from authoritative records</p>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {[['PAYMENTS', 'Payments'], ['WAIVED', 'Waived fees'], ['ALL', 'All activity']].map(([key, label]) => (
                            <button
                              key={key}
                              type="button"
                              onClick={() => setLegacyActivityTab(key)}
                              className={cn(
                                'rounded-lg border px-2.5 py-1.5 text-[9px] font-black uppercase tracking-wider cursor-pointer transition-colors',
                                legacyActivityTab === key ? 'border-orange-500 bg-orange-500 text-white' : 'border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100'
                              )}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[680px] text-left text-xs">
                          <thead className="bg-zinc-50 text-[10px] uppercase text-zinc-500">
                            <tr>
                              <th className="p-2.5">Date</th>
                              <th className="p-2.5">Period</th>
                              <th className="p-2.5">Activity</th>
                              <th className="p-2.5">Reference</th>
                              <th className="p-2.5">Status</th>
                              <th className="p-2.5">Mode / Source</th>
                              <th className="p-2.5">Reason</th>
                              <th className="p-2.5 text-right">Amount</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-100">
                            {legacyActivityRows.length === 0 ? (
                              <tr><td colSpan="8" className="py-6 text-center text-zinc-400 font-semibold">No activity records match the selected tab.</td></tr>
                            ) : (
                              legacyActivityRows.map((row) => (
                                <tr key={row.id} className="hover:bg-zinc-50/50">
                                  <td className="p-2.5 whitespace-nowrap">{row.date ? new Date(row.date).toLocaleDateString('en-IN') : 'â€”'}</td>
                                  <td className="p-2.5">{row.period}</td>
                                  <td className="p-2.5 font-bold">{row.type}</td>
                                  <td className="p-2.5 font-medium text-zinc-600">{row.reference}</td>
                                  <td className="p-2.5">{row.status}</td>
                                  <td className="p-2.5">{row.actor}</td>
                                  <td className="p-2.5 max-w-[200px] truncate" title={row.reason}>{row.reason}</td>
                                  <td className="p-2.5 text-right font-black">{formatToINR(row.amount)}</td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}

                </div>
              )
            )}

          </div>

        </div>

      </div>

      {/* Success Modal */}
      <Modal
        isOpen={isSuccessModalOpen}
        onClose={() => {
          setIsSuccessModalOpen(false);
          const retainedStudent = activeStudentRef.current;
          if (retainedStudent) {
            setStudent((current) => current || retainedStudent);
            setCurrentStep("active");
          }
        }}
        maxWidth="3xl"
        className="rounded-3xl border border-zinc-100 shadow-xl overflow-hidden"
        footer={
          <div className="flex flex-col sm:flex-row gap-2 sm:gap-3 w-full p-2">
            <div className="flex gap-2 sm:gap-3 flex-1 min-w-0">
              <Button
                variant="secondary"
                icon={Printer}
                onClick={() => receiptRef.current?.handlePrint()}
                className="flex-1 py-3 sm:py-3.5 rounded-2xl text-[10px] sm:text-xs font-bold text-zinc-600 border border-zinc-200 hover:bg-zinc-50 uppercase tracking-wider cursor-pointer"
              >
                Print PDF
              </Button>
              <Button
                variant="primary"
                icon={Download}
                onClick={() => receiptRef.current?.handleDownload()}
                className="flex-1 py-3 sm:py-3.5 rounded-2xl bg-orange-500 hover:bg-orange-600 text-white text-[10px] sm:text-xs font-bold uppercase tracking-wider cursor-pointer shadow-lg shadow-orange-100"
              >
                Download PDF
              </Button>
            </div>
            <Button
              variant="secondary"
              className="w-full sm:w-auto sm:px-6 py-3 sm:py-3.5 rounded-2xl text-[10px] sm:text-xs font-bold text-zinc-400 border border-zinc-150 hover:bg-zinc-50 uppercase tracking-wider cursor-pointer"
              onClick={() => {
                setIsSuccessModalOpen(false);
                const retainedStudent = activeStudentRef.current;
                if (retainedStudent) {
                  setStudent((current) => current || retainedStudent);
                  setCurrentStep("active");
                }
              }}
            >
              Close
            </Button>
          </div>
        }
      >
        <div className="p-2 md:p-4 bg-zinc-50 rounded-2xl">
          {whatsappStatus && (
            <div className="mt-4 rounded-xl border border-emerald-100 bg-white p-3 flex items-start gap-3">
              <MessageCircle size={18} className="mt-0.5 text-emerald-600 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-zinc-800">WhatsApp Fee Receipt</p>
                <p className="text-[11px] text-zinc-500 mt-1">
                  {whatsappStatus.status === "queued" || whatsappStatus.status === "processing"
                    ? "Notification queued. It will be sent automatically when the WhatsApp service is configured and available."
                    : whatsappStatus.status === "sent"
                      ? "Fee receipt message accepted by WhatsApp. Delivery confirmation may follow."
                      : whatsappStatus.status === "delivered" || whatsappStatus.status === "read"
                        ? `Message ${whatsappStatus.status}.`
                        : whatsappStatus.status === "not_queued" || whatsappStatus.reason === "parent_consent_not_recorded"
                          ? "Not sent: parent WhatsApp number and consent have not been recorded."
                          : whatsappStatus.lastError || whatsappStatus.reason || `Notification status: ${whatsappStatus.status}`}
                </p>
              </div>
              <span className="ml-auto text-[9px] font-bold uppercase text-zinc-500">{whatsappStatus.status || "pending"}</span>
            </div>
          )}          {transaction && (
            <ReceiptPreview
              ref={receiptRef}
              transaction={transaction}
              student={student}
            />
          )}
        </div>
      </Modal>

      {/* Configure Due Date Day Modal */}
      <Modal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        maxWidth="md"
        className="rounded-3xl border border-zinc-150 shadow-xl overflow-hidden"
        title="Configure Monthly Due Date"
      >
        <div className="p-6 space-y-6">
          <div className="bg-orange-50/20 border border-orange-100 p-4 rounded-xl space-y-2">
            <span className="text-[10px] font-black uppercase text-orange-605 tracking-wider">Accounting Standard Note</span>
            <p className="text-xs text-zinc-655 leading-relaxed">
              Fees of any month are flagged as <strong>Upcoming</strong> before the configured due date day day-of-month. Once that day is reached (or has passed), the month changes to <strong>Due</strong>.
            </p>
          </div>
          
          <div className="space-y-2">
            <label className="text-xs font-bold text-zinc-500 uppercase tracking-widest block">Monthly Due Day (1st - 28th)</label>
            <div className="flex gap-2 items-center">
              <select
                value={selectedDueDate}
                onChange={(e) => setSelectedDueDate(parseInt(e.target.value))}
                className="w-full px-4 py-3 rounded-xl border border-zinc-200 text-sm font-bold text-zinc-800 bg-zinc-50 hover:bg-zinc-100 hover:border-zinc-300 focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 transition-all cursor-pointer font-sans"
              >
                {Array.from({ length: 28 }, (_, i) => i + 1).map((day) => (
                  <option key={day} value={day}>
                    {day}th of every month
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex gap-3 pt-4">
            <Button
              variant="secondary"
              className="flex-1 py-3 rounded-xl text-xs font-bold text-zinc-500 border border-zinc-200 hover:bg-zinc-50 uppercase tracking-wider cursor-pointer"
              onClick={() => setIsSettingsModalOpen(false)}
                >
              Cancel
            </Button>
            <Button
              variant="primary"
              className="flex-1 py-3 bg-orange-500 hover:bg-orange-600 text-white rounded-xl text-xs font-bold uppercase tracking-wider cursor-pointer"
              onClick={handleSaveDueDate}
            >
              Save Configuration
            </Button>
          </div>
        </div>
      </Modal>

      {/* Add Custom Fee Modal */}
      <Modal
        isOpen={isAddCustomFeeModalOpen}
        onClose={() => setIsAddCustomFeeModalOpen(false)}
        maxWidth="md"
        className="rounded-3xl border border-zinc-150 shadow-xl overflow-hidden"
        title="Add Custom Fee"
      >
        <form onSubmit={handleAddCustomFee} className="p-6 space-y-5">
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-zinc-600 uppercase tracking-wider block">
              Fee Name *
            </label>
            <input
              type="text"
              placeholder="e.g. Exam Fee, Annual Function Fee"
              value={customFeeName}
              onChange={(e) => setCustomFeeName(e.target.value)}
              className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900 focus:bg-white focus:border-orange-500 focus:ring-2 focus:ring-orange-100 outline-none transition-all"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-zinc-600 uppercase tracking-wider block">
              Amount (₹) *
            </label>
            <input
              type="number"
              min="1"
              step="any"
              placeholder="e.g. 500"
              value={customFeeAmount}
              onChange={(e) => setCustomFeeAmount(e.target.value)}
              className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900 focus:bg-white focus:border-orange-500 focus:ring-2 focus:ring-orange-100 outline-none transition-all"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-zinc-600 uppercase tracking-wider block">
              Remarks (Optional)
            </label>
            <input
              type="text"
              placeholder="e.g. Annual Examination Fee"
              value={customFeeRemarks}
              onChange={(e) => setCustomFeeRemarks(e.target.value)}
              className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-medium text-zinc-900 focus:bg-white focus:border-orange-500 focus:ring-2 focus:ring-orange-100 outline-none transition-all"
            />
          </div>

          <div className="flex gap-3 pt-4 border-t border-zinc-100">
            <Button
              type="button"
              variant="secondary"
              className="flex-1 py-3 rounded-xl text-xs font-bold text-zinc-500 border border-zinc-200 hover:bg-zinc-50 uppercase tracking-wider cursor-pointer"
              onClick={() => setIsAddCustomFeeModalOpen(false)}
              disabled={isSavingCustomFee}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              loading={isSavingCustomFee}
              disabled={!customFeeName.trim() || !customFeeAmount || parseFloat(customFeeAmount) <= 0}
              className="flex-1 py-3 bg-orange-500 hover:bg-orange-600 text-white rounded-xl text-xs font-bold uppercase tracking-wider cursor-pointer shadow-md shadow-orange-100"
            >
              Add Fee
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default FeeCollection;
