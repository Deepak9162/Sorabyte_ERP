import React, { useState, useEffect, useMemo, useRef } from "react";
import { useLocation } from "react-router-dom";
import api from "../services/api";
import { STALE_TIMES, queryKeys } from "../lib/queryKeys";
import { queryClient, invalidateFeeQueries } from "../lib/queryClient";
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
  MessageCircle,
  Loader2
} from "lucide-react";
import Button from "../components/ui/Button";
import Input from "../components/ui/Input";
import Modal from "../components/ui/Modal";
import AppCombobox from "../components/ui/AppCombobox";
import { useToast } from "../context/ToastContext";
import { useAuth } from "../context/AuthContext";
import { cn } from "../utils/cn";
import { formatToINR } from "../utils/format";
import ReceiptPreview from "../components/ui/ReceiptPreview";
import FeeMetricCardsV3 from "../components/fee-collection-v3/FeeMetricCardsV3";
import ClassSelectV3 from "../components/fee-collection-v3/ClassSelectV3";
import FeeReminderModalV3 from "../components/fee-collection-v3/FeeReminderModalV3";
import DeleteReceiptModalV3 from "../components/fee-collection-v3/DeleteReceiptModalV3";
import "../components/fee-collection-v3/FeeCollectionV3.css";

const academicMonthOrder = [
  'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December', 'January', 'February', 'March'
];

const getFirstUnpaidMonth = (monthlyBreakdown) => {
  if (!monthlyBreakdown || !Array.isArray(monthlyBreakdown)) return null;
  const sorted = [...monthlyBreakdown].sort((a, b) => {
    return academicMonthOrder.indexOf(a.month) - academicMonthOrder.indexOf(b.month);
  });
  return sorted.find((m) => m.status === "DUE" || m.status === "PARTIAL");
};

const FC_WORKSPACE_CACHE_KEY = "fc_v3_workspace_state_v1";

function readWorkspaceCache() {
  try {
    const raw = sessionStorage.getItem(FC_WORKSPACE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

const FeeCollection = () => {
  const { addToast } = useToast();
  const location = useLocation();
  const { user } = useAuth();

  const cachedStateRef = useRef(null);
  if (cachedStateRef.current === null) {
    cachedStateRef.current = readWorkspaceCache() || {};
  }
  const initialCache = cachedStateRef.current;

  // Core State variables (instant restore from sessionStorage on page switch)
  const [classes, setClasses] = useState(() => (Array.isArray(initialCache.classes) ? initialCache.classes : []));
  const [selectedClass, setSelectedClass] = useState(() => initialCache.selectedClass || "");
  const [searchQuery, setSearchQuery] = useState(() => initialCache.searchQuery || "");
  const [student, setStudent] = useState(() => initialCache.student || null);
  const [loading, setLoading] = useState(false);
  const [isPaymentSubmitting, setIsPaymentSubmitting] = useState(false);
  const paymentInFlightRef = useRef(false);
  const paymentAttemptIdRef = useRef(null);
  const [amount, setAmount] = useState("");
  const [paymentMode, setPaymentMode] = useState("CASH");
  const [isSuccessModalOpen, setIsSuccessModalOpen] = useState(false);
  const receiptRef = useRef(null);
  const paymentSubmissionRef = useRef(false);
  const [transaction, setTransaction] = useState(null);
  const [whatsappStatus, setWhatsappStatus] = useState(null);
  const [transactions, setTransactions] = useState(() => (Array.isArray(initialCache.transactions) ? initialCache.transactions : []));
  const [currentStep, setCurrentStep] = useState(() =>
    initialCache.student && initialCache.currentStep === "active" ? "active" : "selector"
  );
  const [selectedMonths, setSelectedMonths] = useState(() =>
    Array.isArray(initialCache.selectedMonths) ? initialCache.selectedMonths : []
  );
  const [includeTransport, setIncludeTransport] = useState(false);
  const [isEditingTransportFee, setIsEditingTransportFee] = useState(false);
  const [tempTransportFee, setTempTransportFee] = useState("");
  const [isUpdatingFee, setIsUpdatingFee] = useState(false);
  const [academicYear] = useState("2026-2027");
  const [classSummary, setClassSummary] = useState(() => initialCache.classSummary || null);
  const [isSummaryLoading, setIsSummaryLoading] = useState(false);
  const [schoolStats, setSchoolStats] = useState(() => initialCache.schoolStats || null);

  // Redesign UX State variables
  const [classSearchQuery, setClassSearchQuery] = useState("");
  const [isClassDropdownOpen, setIsClassDropdownOpen] = useState(false);
  const [recentStudents, setRecentStudents] = useState([]);
  const [classFilter, setClassFilter] = useState("ALL"); // ALL, PRIMARY, MIDDLE

  // Due Date & Timeline Filter State variables
  const [monthlyFeeDueDate, setMonthlyFeeDueDate] = useState(10);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [selectedDueDate, setSelectedDueDate] = useState(10);
  const [timelineFilter, setTimelineFilter] = useState("ALL");
  const [activityTab, setActivityTab] = useState("PAYMENTS");
  const [isReminderModalOpen, setIsReminderModalOpen] = useState(false);
  const [receiptToDelete, setReceiptToDelete] = useState(null);

  // Roster, stats & mobile filter states
  const [pendingStudents, setPendingStudents] = useState([]);
  const [classStudents, setClassStudents] = useState([]);
  const [isClassStudentsLoading, setIsClassStudentsLoading] = useState(false);
  const [monthlySummary, setMonthlySummary] = useState([]);
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);

  // Custom Fee State variables
  const [isAddCustomFeeModalOpen, setIsAddCustomFeeModalOpen] = useState(false);
  const [customFeeName, setCustomFeeName] = useState("");
  const [customFeeAmount, setCustomFeeAmount] = useState("");
  const [customFeeRemarks, setCustomFeeRemarks] = useState("");
  const [isSavingCustomFee, setIsSavingCustomFee] = useState(false);
  const [selectedCustomFees, setSelectedCustomFees] = useState([]);
  const [deletingCustomFeeId, setDeletingCustomFeeId] = useState(null);
  const [feeWaiverRows] = useState([]);
  const [isWaiveModalOpen, setIsWaiveModalOpen] = useState(false);
  const [waiveMonthsSelected, setWaiveMonthsSelected] = useState([]);
  const [waiveIncludeTransport, setWaiveIncludeTransport] = useState(true);
  const [waiveReason, setWaiveReason] = useState("");
  const [isSubmittingWaive, setIsSubmittingWaive] = useState(false);

  // Persist active Fee Collection workspace state across page switches
  useEffect(() => {
    try {
      sessionStorage.setItem(
        FC_WORKSPACE_CACHE_KEY,
        JSON.stringify({
          classes,
          selectedClass,
          searchQuery,
          currentStep,
          student,
          transactions,
          selectedMonths,
          classSummary,
          schoolStats,
        })
      );
    } catch {
      // Ignore quota / privacy mode errors
    }
  }, [
    classes,
    selectedClass,
    searchQuery,
    currentStep,
    student,
    transactions,
    selectedMonths,
    classSummary,
    schoolStats,
  ]);
  const [sharingWhatsApp, setSharingWhatsApp] = useState(false);

  useEffect(() => {
    if (!isSuccessModalOpen || !transaction?._id) {
      return undefined;
    }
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
            
            const feeRes = await api.get(`/fees/${classId}/${s.rollNumber}?academicYear=2026-2027`);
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
  }, [location.state, addToast]);

  // Fetch classes on mount (reuse shared MASTER cache)
  useEffect(() => {
    const fetchClasses = async () => {
      try {
        const data = await queryClient.fetchQuery({
          queryKey: queryKeys.classes.list(),
          staleTime: STALE_TIMES.MASTER,
          queryFn: async () => {
            const res = await api.get("/admin/classes");
            return res.data.success ? res.data.data || [] : [];
          },
        });
        setClasses(data);
      } catch (error) {
        console.error("Error fetching classes:", error);
      }
    };
    fetchClasses();
  }, []);

  // Fetch school stats, configured due date day, pending students and monthly collection summary
  // Reuses shared TanStack Query caches from Dashboard / Fee Reports so navigation is instant.
  useEffect(() => {
    const fetchInitialData = async () => {
      try {
        const [statsData, dueDateData, pendingData, summaryData] =
          await Promise.all([
            queryClient.fetchQuery({
              queryKey: queryKeys.dashboard.stats(),
              staleTime: STALE_TIMES.DASHBOARD,
              queryFn: async () => {
                const res = await api.get("/admin/stats");
                return res.data.success ? res.data.data : null;
              },
            }),
            queryClient.fetchQuery({
              queryKey: queryKeys.settings.feeDueDate(),
              staleTime: STALE_TIMES.MASTER,
              queryFn: async () => {
                const res = await api.get("/settings/fee-due-date");
                return res.data.success ? res.data.data : null;
              },
            }),
            queryClient.fetchQuery({
              queryKey: queryKeys.dashboard.pendingStudents(),
              staleTime: STALE_TIMES.DASHBOARD,
              queryFn: async () => {
                const res = await api.get("/fees/pending-students");
                return res.data.success ? res.data.data || [] : [];
              },
            }),
            queryClient.fetchQuery({
              queryKey: queryKeys.dashboard.financialSummary(),
              staleTime: STALE_TIMES.DASHBOARD,
              queryFn: async () => {
                const res = await api.get("/fees/monthly-summary");
                return res.data.success
                  ? res.data.data?.monthlyData || []
                  : [];
              },
            }),
          ]);
        if (statsData) setSchoolStats(statsData);
        if (dueDateData !== null && dueDateData !== undefined) {
          setMonthlyFeeDueDate(dueDateData);
          setSelectedDueDate(dueDateData);
        }
        if (Array.isArray(pendingData)) setPendingStudents(pendingData);
        if (Array.isArray(summaryData)) setMonthlySummary(summaryData);
      } catch (error) {
        console.error(
          "Error fetching initial dashboard statistics or settings:",
          error,
        );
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
        void queryClient.invalidateQueries({
          queryKey: queryKeys.settings.feeDueDate(),
        });
        void invalidateFeeQueries();
        // Refresh school stats, pending list, monthly summary and active student ledger (if loaded)
        const [statsRes, pendingRes, summaryRes] = await Promise.all([
          api.get("/admin/stats"),
          api.get("/fees/pending-students"),
          api.get("/fees/monthly-summary")
        ]);
        if (statsRes.data.success) {
          setSchoolStats(statsRes.data.data);
        }
        if (pendingRes.data.success) {
          setPendingStudents(pendingRes.data.data || []);
        }
        if (summaryRes.data.success) {
          setMonthlySummary(summaryRes.data.data.monthlyData || []);
        }
        if (selectedClass) {
          const summaryClassRes = await api.get(`/admin/classes/${selectedClass}/summary`);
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
          api.get(`/admin/classes/${selectedClass}/summary`),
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
    setStudent(null);
    setCurrentStep("selector");
  }, [selectedClass, classes]);

  // Reactively calculate total payment amount based on selected months, transport toggle, and custom fees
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
          const baseFee = student.transportFee !== undefined && student.transportFee !== null ? student.transportFee : 500;
          return sum + (mInfo ? (mInfo.transportPending !== undefined ? mInfo.transportPending : baseFee) : baseFee);
        }, 0)
      : 0;

    // Sum selected custom fees pending amounts
    const customFeesPending = selectedCustomFees.reduce((sum, cfId) => {
      const cfInfo = customFees.find(cf => cf._id === cfId);
      return sum + (cfInfo ? (cfInfo.pending !== undefined ? cfInfo.pending : Math.max(0, cfInfo.amount - (cfInfo.paidAmount || 0))) : 0);
    }, 0);

    setAmount((tuitionPending + transportPending + customFeesPending).toString());
  }, [selectedMonths, includeTransport, selectedCustomFees, student]);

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
        void invalidateFeeQueries();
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
        void invalidateFeeQueries();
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

  // Dynamic Overall Collection calculation (when selectedClass is empty)
  const overallCollectionStats = useMemo(() => {
    if (!classes || classes.length === 0) return { expected: 0, collected: 0, pending: 0 };
    const expected = classes.reduce((sum, c) => sum + (c.tuitionFee || 1500) * (c.students?.length || 0) * 12, 0);
    const collected = schoolStats?.totalFeesCollected || 0;
    const pending = Math.max(0, expected - collected);
    return { expected, collected, pending };
  }, [classes, schoolStats]);

  // Filter classes by search query
  const filteredClassesList = useMemo(() => {
    return classes.filter(cls => {
      const className = cls.name || "";
      return className.toLowerCase().includes(classSearchQuery.toLowerCase());
    });
  }, [classes, classSearchQuery]);

  // Actions
  const handleSearch = async ({ suppressErrorToast = false } = {}) => {
    if (!selectedClass) {
      addToast("Please select a class first", "error");
      return;
    }
    if (!searchQuery.trim()) return;
    setLoading(true);
    try {
      // Send the original search term to the backend so every identifier is
      // resolved against the authoritative student record and class mapping.
      const normalizedSearch = searchQuery.trim();
      const res = await api.get(`/fees/${encodeURIComponent(selectedClass)}/${encodeURIComponent(normalizedSearch)}?academicYear=${encodeURIComponent(academicYear)}`);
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
        
        addToast("Student record loaded successfully", "success");
        setCurrentStep("active");
      }
    } catch (error) {
      console.error("Fetch Student Error:", error);
      if (suppressErrorToast) throw error;
      addToast(error.response?.data?.message || `Unable to find student "${searchQuery.trim()}" in the selected class`, "error");
    } finally {
      setLoading(false);
    }
  };

  const handleRecentStudentClick = async (recentStud) => {
    setLoading(true);
    try {
      setSelectedClass(recentStud.classId);
      setSearchQuery(recentStud.roll);
      
      const res = await api.get(`/fees/${recentStud.classId}/${recentStud.roll}?academicYear=2026-2027`);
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
        void invalidateFeeQueries();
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
        await handleSearch({ suppressErrorToast: true });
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

  const handlePrintTable = () => {
    window.print();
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
    if (!student || !student.totalFee) return 0;
    return Math.min(100, Math.round((student.paidFee / student.totalFee) * 100));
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
    return breakdown;
  }, [student, timelineFilter]);

  const selectedClassName = useMemo(() => {
    return classes.find(c => c._id === selectedClass)?.name || "";
  }, [selectedClass, classes]);

  const classPendingStudents = useMemo(() => {
    if (!selectedClass || !selectedClassName) return [];
    return pendingStudents.filter(s => s.className === selectedClassName);
  }, [pendingStudents, selectedClass, selectedClassName]);

  const kpiStats = useMemo(() => {
    const totalStudents = selectedClass 
      ? (classSummary?.studentCount || 0) 
      : (schoolStats?.totalStudents || 0);

    const dueStudentsCount = selectedClass
      ? classPendingStudents.length
      : pendingStudents.length;

    const paidStudentsCount = Math.max(0, totalStudents - dueStudentsCount);

    const monthlyCollection = selectedClass
      ? (classSummary?.totalCollectedThisMonth !== undefined ? classSummary.totalCollectedThisMonth : (classSummary?.totalCollected || 0))
      : (schoolStats?.collectedThisMonth || 0);

    return {
      totalStudents,
      dueStudents: dueStudentsCount,
      paidStudents: paidStudentsCount,
      collection: monthlyCollection
    };
  }, [selectedClass, classSummary, schoolStats, pendingStudents, classPendingStudents]);

  const openIndependentWaiveModal = () => {
    const eligible = (student?.ledger?.monthlyBreakdown || [])
      .filter((m) => m.status !== "PAID" && m.status !== "EXEMPTED" && Number(m.paidAmount || 0) <= 0)
      .map((m) => m.month);
    const preselected = selectedMonths.filter((m) => eligible.includes(m));
    setWaiveMonthsSelected(preselected);
    setWaiveIncludeTransport(Boolean(student?.transportMode === "School Bus" && includeTransport));
    setWaiveReason("");
    setIsWaiveModalOpen(true);
  };

  const toggleWaiveMonth = (monthName) => {
    setWaiveMonthsSelected((prev) =>
      prev.includes(monthName) ? prev.filter((m) => m !== monthName) : [...prev, monthName]
    );
  };

  const handleConfirmWaiveMonths = async () => {
    if (!student?.id) return;
    if (waiveMonthsSelected.length === 0) {
      addToast("Please select at least one unpaid month to waive.", "warning");
      return;
    }
    setIsSubmittingWaive(true);
    try {
      const res = await api.post("/fees/waive-months", {
        studentId: student.id,
        academicYear,
        months: waiveMonthsSelected,
        includeTransport: student.transportMode === "School Bus" ? waiveIncludeTransport : false,
        reason: waiveReason,
      });
      if (res.data?.success) {
        const updated = res.data.data?.studentDetails;
        if (updated?.student) {
          const { student: sData, feeSummary, ledger, transactions: txs } = updated;
          setStudent((prev) => ({
            ...prev,
            id: sData._id,
            name: sData.fullName,
            admissionNumber: sData.admissionNumber,
            rollNumber: sData.rollNumber,
            fatherName: sData.fatherName,
            phone: sData.phone,
            section: sData.section,
            totalFee: feeSummary.totalFee,
            paidFee: feeSummary.paidFee,
            dueFee: feeSummary.dueFee,
            upcomingFee: feeSummary.upcomingFee || 0,
            class: sData.class?.name || sData.class,
            ledger,
            transportMode: sData.transportMode || "Private",
            transportFee: sData.transportFee || 0,
          }));
          if (Array.isArray(txs)) setTransactions(txs);
          const remaining = selectedMonths.filter((m) => !waiveMonthsSelected.includes(m));
          setSelectedMonths(remaining);
        }
        setIsWaiveModalOpen(false);
        setWaiveMonthsSelected([]);
        setWaiveReason("");
        addToast(res.data.message || "Selected month(s) waived successfully!", "success");
      }
    } catch (error) {
      addToast(error.response?.data?.message || "Failed to waive selected months.", "error");
    } finally {
      setIsSubmittingWaive(false);
    }
  };

  const activeClassLabel = (() => {
    if (!selectedClass) return "All classes";
    const match = classes.find((c) => String(c._id) === String(selectedClass));
    return match?.name || "Selected class";
  })();
  const todayIstLabel = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(new Date());

  return (
    <div className="fc-v3">
      <div className="fc-v3-wrap">
        {/* Topbar inside curved navy header */}
        <div className="fc-v3-topbar">
          <div className="fc-v3-crumb">
            Finance &amp; Fees <span> / </span> <b>Fee Collection</b>
          </div>
          <div className="fc-v3-top-actions">
            <span className="fc-v3-pill">● &nbsp;{todayIstLabel}</span>
            <button
              type="button"
              onClick={() => setIsSettingsModalOpen(true)}
              className="fc-v3-pill cursor-pointer"
            >
              Due date: {monthlyFeeDueDate || 10}th of month
            </button>
          </div>
        </div>

        {/* Hero Heading */}
        <div className="fc-v3-head">
          <div>
            <div className="fc-v3-eyebrow">Finance · Student billing</div>
            <h1>Fee Collection</h1>
            <p>Review the student’s monthly balance and record the amount actually received.</p>
          </div>
          <span className="fc-v3-pill">Academic session · {academicYear}</span>
        </div>

        {/* 4 Illustrated v3 Metric Cards (Real Database Figures) */}
        <FeeMetricCardsV3
          totalStudents={kpiStats.totalStudents}
          dueStudents={kpiStats.dueStudents}
          paidStudents={kpiStats.paidStudents}
          collectedAmount={kpiStats.collection}
          scopeLabel={activeClassLabel}
          sessionLabel={academicYear}
        />

        <div className="space-y-5">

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
            {/* ── LOOKUP CONTROLLER CARD (v3 Step 03) ────────────────── */}
            <div className="bg-white rounded-[20px] border border-zinc-200/70 shadow-sm p-5 space-y-4">

              {/* ── Header + Raised Class Roster Pill ──────────────────── */}
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-zinc-100/80">
                <div className="min-w-0">
                  <h4 className="text-[15px] font-bold text-[#172342] leading-tight tracking-tight">
                    Lookup Controller
                  </h4>
                  <p className="text-[11px] text-[#53617b] font-medium mt-0.5 tracking-tight">
                    Select an academic segment
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCurrentStep("selector")}
                  className="fc-v3-soft-btn shrink-0 !px-3 !py-1.5 !text-[11px]"
                  title="View Class Roster"
                >
                  <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 text-[#3558d4]" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                  <span>Class Roster</span>
                </button>
              </div>

              {/* ── Academic Class Dropdown (Professional v3 searchable) ── */}
              <ClassSelectV3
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

              {/* ── Search Student Input ─────────────────────────────────── */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-[#53617b] uppercase tracking-widest ml-0.5">
                  Search Student
                </label>
                <div className="relative group">
                  <Search
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6b7a99] group-focus-within:text-[#3558d4] transition-colors duration-200"
                    size={15}
                  />
                  <input
                    type="text"
                    placeholder="Roll No / Name"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleSearch()}
                    className="w-full pl-10 pr-4 py-2.5 bg-[#f7f9ff] border border-[#dbe1ef] rounded-[12px] text-[13px] font-medium text-[#172342] placeholder:text-[#7c89a6] focus:outline-none focus:bg-white focus:border-[#4569ea] focus:ring-3 focus:ring-[#dce4ff] hover:border-[#b7c5e8] hover:bg-white transition-all duration-200"
                  />
                </div>
                <p className="text-[10px] text-[#6b7a99] font-medium ml-0.5 tracking-tight">
                  Press Enter to search instantly
                </p>
              </div>

              {/* ── Wide Soft Raised Process Billing Button ─────────────── */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={handleSearch}
                  disabled={loading || !selectedClass || !searchQuery}
                  className="fc-v3-soft-btn w-full h-[46px] disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none"
                >
                  <span className="w-6 h-6 rounded-full bg-[#e8eeff] text-[#3558d4] inline-flex items-center justify-center shrink-0">
                    <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                      <polyline points="14 2 14 8 20 8" />
                      <line x1="16" y1="13" x2="8" y2="13" />
                      <line x1="16" y1="17" x2="8" y2="17" />
                    </svg>
                  </span>
                  <span>{loading ? "Searching..." : "Process Billing"}</span>
                </button>
              </div>
            </div>



            {/* RECENT STUDENTS LIST CARD (v3 Step 03) */}
            {recentStudents.length > 0 && (
              <div className="bg-white rounded-[20px] border border-zinc-200 p-5 space-y-3.5 shadow-sm animate-in fade-in duration-300">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h5 className="text-[13px] font-bold text-[#172342] leading-tight">Recent lookups</h5>
                    <p className="text-[10.5px] text-[#6b7a99] font-medium mt-0.5">Your recently opened students</p>
                  </div>
                  <span className="rounded-full bg-[#e3f8f0] text-[#0d8b6b] px-2.5 py-0.5 text-[10px] font-bold shrink-0">
                    History
                  </span>
                </div>
                <div className="space-y-2">
                  {recentStudents.map((rs) => (
                    <button
                      type="button"
                      key={rs.studentId || rs._id}
                      onClick={() => handleRecentStudentClick(rs)}
                      className="flex items-center justify-between p-2.5 bg-[#f7f9ff] border border-[#e3e9f6] hover:border-[#b7c5e8] hover:bg-white rounded-xl cursor-pointer transition-all duration-200 group overflow-hidden w-full gap-2 text-left"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="w-8 h-8 bg-[#4569ea] text-white rounded-xl flex items-center justify-center text-[11px] font-bold shrink-0 shadow-sm">
                          {getStudentInitials(rs.name)}
                        </div>
                        <div className="space-y-0.5 min-w-0 flex-1">
                          <p className="text-[12.5px] font-bold text-[#172342] truncate group-hover:text-[#3558d4] transition-colors">
                            {rs.name}
                          </p>
                          <p className="text-[10px] text-[#6b7a99] font-medium truncate">
                            Class {rs.className} · Roll {rs.roll}
                          </p>
                        </div>
                      </div>
                      <span className="text-[10px] font-bold text-[#0d8b6b] bg-[#e3f8f0] px-2.5 py-1 rounded-full shrink-0 whitespace-nowrap">
                        Open
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* DYNAMIC REGION: CENTER & RIGHT PANELS */}
          <div className="lg:col-span-9">
            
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
                  <div className="animate-in fade-in duration-300">
                    {/* In-Place Class Roster Card (exact match to 04-roster.png) */}
                    <div className="bg-white rounded-[21px] border border-white/90 shadow-[0_8px_22px_#2d3d7110,0_2px_4px_#263b7310] p-6 sm:p-7">
                      <h3 className="text-[19px] sm:text-[21px] font-extrabold text-[#172342] tracking-tight mb-5">
                        {classSummary.className ? `${classSummary.className} roster` : `${activeClassLabel} roster`}
                      </h3>

                      {isClassStudentsLoading ? (
                        <div className="py-12 flex flex-col items-center justify-center text-[#6b7a99]">
                          <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-[#4569ea] mb-3"></div>
                          <span className="text-[11px] font-semibold">Loading class roster...</span>
                        </div>
                      ) : classStudents.length === 0 ? (
                        <div className="py-12 text-center text-[#6b7a99] font-medium text-[13px]">
                          No enrolled students found in this class.
                        </div>
                      ) : (
                        <div className="overflow-x-auto custom-scrollbar">
                          {/* Desktop Table View matching 04-roster.png */}
                          <table className="w-full text-left border-collapse hidden sm:table">
                            <thead>
                              <tr className="text-[10.5px] font-bold text-[#6b7a99] border-b border-[#e8edf7] uppercase tracking-wider">
                                <th className="py-3 pr-4 w-20">Roll</th>
                                <th className="py-3 px-4">Student</th>
                                <th className="py-3 px-4">Back Due</th>
                                <th className="py-3 pl-4 w-44" aria-label="Select action"></th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#edf1f9] text-[13.5px] text-[#394464]">
                              {[...classStudents]
                                .sort((a, b) => Number(a.rollNumber || 0) - Number(b.rollNumber || 0))
                                .map((stud) => {
                                  const pendingMatch = classPendingStudents.find(
                                    (p) => String(p.rollNumber) === String(stud.rollNumber)
                                  );
                                  const backDueAmount = pendingMatch ? Number(pendingMatch.pendingAmount || 0) : 0;
                                  return (
                                    <tr key={stud._id} className="hover:bg-[#f7f9ff] transition-colors">
                                      <td className="py-4 pr-4 text-[#53617b] font-medium tabular-nums">
                                        {stud.rollNumber}
                                      </td>
                                      <td className="py-4 px-4 font-semibold text-[#172342]">
                                        {stud.fullName}
                                      </td>
                                      <td className="py-4 px-4 font-semibold text-[#394464] tabular-nums">
                                        {formatToINR(backDueAmount)}
                                      </td>
                                      <td className="py-4 pl-4 text-right">
                                        <button
                                          type="button"
                                          onClick={async () => {
                                            setSearchQuery(stud.rollNumber);
                                            setLoading(true);
                                            try {
                                              const res = await api.get(`/fees/${selectedClass}/${stud.rollNumber}?academicYear=${encodeURIComponent(academicYear)}`);
                                              if (res.data.success) {
                                                const { student: sData, feeSummary, ledger, transactions: txs } = res.data.data;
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
                                                  aadhar: sData.aadhar || "",
                                                  address: sData.address || "",
                                                  totalFee: feeSummary.totalFee,
                                                  paidFee: feeSummary.paidFee,
                                                  dueFee: feeSummary.dueFee,
                                                  upcomingFee: feeSummary.upcomingFee || 0,
                                                  class: sData.class?.name || sData.class,
                                                  ledger,
                                                  transportMode: sData.transportMode || "Private",
                                                  transportFee: sData.transportFee || 0,
                                                };
                                                setStudent(activeStudent);
                                                setTransactions(txs || []);
                                                setIncludeTransport(false);
                                                const firstUnpaid = getFirstUnpaidMonth(ledger?.monthlyBreakdown);
                                                if (firstUnpaid) {
                                                  setSelectedMonths([firstUnpaid.month]);
                                                } else {
                                                  setSelectedMonths([]);
                                                }
                                                setCurrentStep("active");
                                              }
                                            } catch (error) {
                                              console.error(error);
                                              addToast("Failed to load student details", "error");
                                            } finally {
                                              setLoading(false);
                                            }
                                          }}
                                          className="fc-v3-soft-btn !px-3.5 !py-1.5 !text-[12.5px] whitespace-nowrap"
                                        >
                                          <span className="w-6 h-6 rounded-full bg-[#dff7ef] text-[#0f9f7b] inline-flex items-center justify-center shrink-0">
                                            <Check size={13} strokeWidth={2.6} />
                                          </span>
                                          <span>Select &amp; pay</span>
                                        </button>
                                      </td>
                                    </tr>
                                  );
                                })}
                            </tbody>
                          </table>

                          {/* Mobile Cards View matching 04-roster.png */}
                          <div className="block sm:hidden divide-y divide-[#edf1f9]">
                            {[...classStudents]
                              .sort((a, b) => Number(a.rollNumber || 0) - Number(b.rollNumber || 0))
                              .map((stud) => {
                                const pendingMatch = classPendingStudents.find(
                                  (p) => String(p.rollNumber) === String(stud.rollNumber)
                                );
                                const backDueAmount = pendingMatch ? Number(pendingMatch.pendingAmount || 0) : 0;
                                return (
                                  <div key={stud._id} className="py-3.5 flex items-center justify-between gap-3">
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-2">
                                        <span className="text-[11px] font-bold text-[#6b7a99] tabular-nums">
                                          {stud.rollNumber}
                                        </span>
                                        <span className="font-semibold text-[#172342] text-[13px] truncate">
                                          {stud.fullName}
                                        </span>
                                      </div>
                                      <div className="text-[11px] font-medium text-[#53617b] mt-0.5 tabular-nums">
                                        Back due: <strong className="text-[#172342]">{formatToINR(backDueAmount)}</strong>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        setSearchQuery(stud.rollNumber);
                                        setLoading(true);
                                        try {
                                          const res = await api.get(`/fees/${selectedClass}/${stud.rollNumber}?academicYear=${encodeURIComponent(academicYear)}`);
                                          if (res.data.success) {
                                            const { student: sData, feeSummary, ledger, transactions: txs } = res.data.data;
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
                                              aadhar: sData.aadhar || "",
                                              address: sData.address || "",
                                              totalFee: feeSummary.totalFee,
                                              paidFee: feeSummary.paidFee,
                                              dueFee: feeSummary.dueFee,
                                              upcomingFee: feeSummary.upcomingFee || 0,
                                              class: sData.class?.name || sData.class,
                                              ledger,
                                              transportMode: sData.transportMode || "Private",
                                              transportFee: sData.transportFee || 0,
                                            };
                                            setStudent(activeStudent);
                                            setTransactions(txs || []);
                                            setIncludeTransport(false);
                                            const firstUnpaid = getFirstUnpaidMonth(ledger?.monthlyBreakdown);
                                            if (firstUnpaid) {
                                              setSelectedMonths([firstUnpaid.month]);
                                            } else {
                                              setSelectedMonths([]);
                                            }
                                            setCurrentStep("active");
                                          }
                                        } catch (error) {
                                          console.error(error);
                                          addToast("Failed to load student details", "error");
                                        } finally {
                                          setLoading(false);
                                        }
                                      }}
                                      className="fc-v3-soft-btn !px-3 !py-1.5 !text-[11.5px] shrink-0 whitespace-nowrap"
                                    >
                                      <span className="w-5 h-5 rounded-full bg-[#dff7ef] text-[#0f9f7b] inline-flex items-center justify-center shrink-0">
                                        <Check size={11} strokeWidth={2.6} />
                                      </span>
                                      <span>Select &amp; pay</span>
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

                {/* Secondary Analytics & Trend Charts (Only when no class roster is active) */}
                {!selectedClass && (
                <div className="border-t border-zinc-200/60 pt-8 space-y-6">
                  <div>
                    <h4 className="text-xs font-bold text-zinc-400 uppercase tracking-widest">Secondary Analytics & Trend Charts</h4>
                    <p className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider mt-0.5">Yearly projections, pending offsets, and historical collection patterns</p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                    <div className="p-5 bg-white border border-zinc-200 rounded-2xl shadow-sm space-y-2">
                      <span className="text-[9px] font-bold text-zinc-400 uppercase tracking-widest">Expected Yearly Revenue</span>
                      <h4 className="text-xl font-extrabold text-zinc-800">{formatToINR(overallCollectionStats.expected)}</h4>
                      <p className="text-[9px] text-zinc-450 font-medium">Computed yearly base</p>
                    </div>

                    <div className="p-5 bg-white border border-zinc-200 rounded-2xl shadow-sm space-y-2">
                      <span className="text-[9px] font-bold text-amber-605 uppercase tracking-widest">Outstanding Balance</span>
                      <h4 className="text-xl font-extrabold text-amber-605">{formatToINR(overallCollectionStats.pending)}</h4>
                      <p className="text-[9px] text-zinc-450 font-medium">Overdue fees till today</p>
                    </div>

                    <div className="p-5 bg-white border border-zinc-200 rounded-2xl shadow-sm space-y-2">
                      <span className="text-[9px] font-bold text-indigo-600 uppercase tracking-widest">Upcoming Collection</span>
                      <h4 className="text-xl font-extrabold text-indigo-650">{formatToINR(schoolStats?.upcomingFeeAmount || 0)}</h4>
                      <p className="text-[9px] text-zinc-450 font-medium">Future installment ledger</p>
                    </div>
                  </div>

                  {/* Monthly Collection Trend representation */}
                  {monthlySummary && monthlySummary.length > 0 && (
                    <div className="bg-white border border-zinc-200 rounded-2xl shadow-sm p-6 space-y-6">
                      <div className="flex justify-between items-center border-b border-zinc-100 pb-3">
                        <span className="text-xs font-bold text-zinc-700 uppercase tracking-wider">Historical Monthly Collection Trends</span>
                        <span className="text-[9px] font-black text-zinc-450 uppercase tracking-wider">Academic Year 2026-2027</span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4">
                        {monthlySummary.map((m) => {
                          const percent = Math.min(100, Math.round((m.collected / (m.expected || 1)) * 100)) || 0;
                          return (
                            <div key={m.month} className="p-3 bg-zinc-50 border border-zinc-150 rounded-xl space-y-2.5 hover:border-orange-200 transition-colors">
                              <span className="text-[10px] font-black text-zinc-650 uppercase tracking-wider block">{m.month}</span>
                              <div className="space-y-1">
                                <div className="flex justify-between text-[9px] font-semibold text-zinc-400">
                                  <span>Collected:</span>
                                  <span className="text-zinc-800 font-bold">{formatToINR(m.collected)}</span>
                                </div>
                                <div className="flex justify-between text-[9px] font-semibold text-zinc-400">
                                  <span>Expected:</span>
                                  <span className="text-zinc-800 font-bold">{formatToINR(m.expected)}</span>
                                </div>
                              </div>
                              <div className="space-y-1">
                                <div className="flex justify-between items-center text-[8px] font-bold text-zinc-405">
                                  <span>Ratio:</span>
                                  <span className="text-orange-500 font-extrabold">{percent}%</span>
                                </div>
                                <div className="h-1.5 w-full bg-zinc-200 rounded-full overflow-hidden p-0">
                                  <div
                                    className="h-full bg-orange-500 rounded-full transition-all"
                                    style={{ width: `${percent}%` }}
                                  ></div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
                )}

              </div>
            ) : (
              
              /* STEP 2: ACTIVE STUDENT BILLING DETAILS PORTAL */
              student && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start animate-in fade-in duration-300">
                  
                  {/* CENTER PANEL (Student Profile & Billing Summary - 5 cols) */}
                  <div className="lg:col-span-5 space-y-6">
                    
                    {/* Student Profile Info Card (v3 Step 05) */}
                    <div className="bg-white rounded-[20px] border border-zinc-200 shadow-sm p-5 relative overflow-hidden">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="w-12 h-12 bg-gradient-to-br from-[#5d7ff0] to-[#3957d4] text-white rounded-[14px] flex items-center justify-center text-[15px] font-extrabold tracking-tight shrink-0 shadow-sm">
                            {getStudentInitials(student.name)}
                          </div>
                          <div className="min-w-0 space-y-0.5">
                            <h4 className="text-[15px] font-extrabold text-[#172342] tracking-tight leading-snug truncate">
                              {student.name}
                            </h4>
                            <p className="text-[11.5px] font-medium text-[#53617b] truncate">
                              Class {student.class} · Roll {student.roll}
                            </p>
                          </div>
                        </div>
                        {student.dueFee <= 0 ? (
                          <span className="px-2.5 py-1 bg-[#e3f8f0] text-[#0d8b6b] rounded-full text-[9.5px] font-extrabold uppercase tracking-wider shrink-0">
                            Clear
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 bg-[#ffebec] text-[#c73742] rounded-full text-[9.5px] font-extrabold uppercase tracking-wider shrink-0">
                            Back Due
                          </span>
                        )}
                      </div>

                      {/* Expanded Student Profile Details */}
                      <div className="mt-4 pt-4 border-t border-[#e8edf7] grid grid-cols-2 gap-x-4 gap-y-3 text-[11px] text-[#53617b]">
                        <div>
                          <span className="text-[9px] font-bold text-[#7583a1] uppercase tracking-wider block mb-0.5">Father&apos;s Name</span>
                          <span className="font-bold text-[#172342] block truncate">{student.fatherName || "N/A"}</span>
                        </div>
                        <div>
                          <span className="text-[9px] font-bold text-[#7583a1] uppercase tracking-wider block mb-0.5">Mobile Number</span>
                          <span className="font-bold text-[#172342] block truncate">{student.phone || "N/A"}</span>
                        </div>
                        <div>
                          <span className="text-[9px] font-bold text-[#7583a1] uppercase tracking-wider block mb-0.5">Aadhaar Number</span>
                          <span className="font-bold text-[#172342] block truncate">{student.aadhar || "N/A"}</span>
                        </div>
                        <div>
                          <span className="text-[9px] font-bold text-[#7583a1] uppercase tracking-wider block mb-0.5">Address</span>
                          <span className="font-bold text-[#172342] block truncate" title={student.address}>{student.address || "N/A"}</span>
                        </div>
                      </div>
                    </div>

                    {/* Student Ledger Financials Summary (v3 Step 06) */}
                    <div className="bg-white rounded-[20px] border border-zinc-200 shadow-sm p-5 space-y-5">
                      <div className="flex items-center justify-between gap-2 border-b border-[#e8edf7] pb-3">
                        <h5 className="text-[13.5px] font-bold text-[#172342] tracking-tight">Student billing summary</h5>
                        <span className="rounded-full bg-[#e3f8f0] text-[#0d8b6b] px-2.5 py-0.5 text-[10px] font-bold shrink-0">
                          {academicYear}
                        </span>
                      </div>
                      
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
                                  {formatToINR(student.transportFee !== undefined && student.transportFee !== null ? student.transportFee : 500)} <span className="text-[10px] text-zinc-400 font-medium">/ Mo</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTempTransportFee((student.transportFee !== undefined && student.transportFee !== null ? student.transportFee : 500).toString());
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

                      <button
                        type="button"
                        onClick={() => setIsReminderModalOpen(true)}
                        className="fc-v3-soft-btn w-full h-[44px]"
                      >
                        <span className="w-6 h-6 rounded-full bg-[#e6f0ff] text-[#3558d4] inline-flex items-center justify-center shrink-0">
                          <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <line x1="22" y1="2" x2="11" y2="13" />
                            <polygon points="22 2 15 22 11 13 2 9 22 2" />
                          </svg>
                        </span>
                        <span>Send Fee Reminder</span>
                      </button>
                    </div>

                    {/* Custom Fees Breakdown Card (v3 Steps 08–10) */}
                    <div className="bg-white rounded-[20px] border border-zinc-200 shadow-sm p-5 space-y-4">
                      <div className="flex items-center justify-between gap-2 border-b border-[#e8edf7] pb-3">
                        <h5 className="text-[13.5px] font-bold text-[#172342] tracking-tight">Custom / Other Fees</h5>
                        <button
                          type="button"
                          onClick={() => setIsAddCustomFeeModalOpen(true)}
                          className="fc-v3-soft-btn !px-3 !py-1.5 !text-[11px] shrink-0"
                        >
                          <span className="w-5 h-5 rounded-full bg-[#e3f8f0] text-[#0d8b6b] inline-flex items-center justify-center shrink-0">
                            <Plus size={12} strokeWidth={2.5} />
                          </span>
                          <span>Add custom fee</span>
                        </button>
                      </div>

                      {(!student.ledger?.customFees || student.ledger.customFees.length === 0) ? (
                        <div className="py-3 text-[#6b7a99] text-[12px] font-medium">
                          No custom fees added.
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {student.ledger.customFees.map((cf) => (
                            <div key={cf._id} className="p-3.5 bg-[#f9fbff] border border-[#e3e9f6] rounded-2xl flex items-start justify-between gap-3 hover:border-[#b7c5e8] transition-colors">
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-bold text-[12.5px] text-[#172342] truncate">{cf.name}</span>
                                  <span className={cn(
                                    "px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider",
                                    cf.status === "PAID"
                                      ? "bg-[#e3f8f0] text-[#0d8b6b]"
                                      : cf.status === "PARTIAL"
                                        ? "bg-[#fff2d9] text-[#b4690e]"
                                        : "bg-[#ffebec] text-[#c73742]"
                                  )}>
                                    {cf.status}
                                  </span>
                                </div>
                                {cf.remarks && (
                                  <p className="text-[10.5px] text-[#6b7a99] truncate">{cf.remarks}</p>
                                )}
                                <div className="text-[10.5px] font-semibold text-[#53617b] tabular-nums">
                                  Total {formatToINR(cf.amount)} · Paid {formatToINR(cf.paidAmount)} · Pending <span className="text-[#172342] font-extrabold">{formatToINR(cf.pending)}</span>
                                </div>
                              </div>

                              {(cf.paidAmount === 0 && cf.status === "UNPAID") && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteCustomFee(cf._id)}
                                  disabled={deletingCustomFeeId === cf._id}
                                  className="p-2 text-[#94a3b8] hover:text-[#c73742] hover:bg-[#ffebec] rounded-xl transition-colors cursor-pointer shrink-0"
                                  title="Delete unpaid custom fee"
                                  aria-label={`Delete ${cf.name}`}
                                >
                                  {deletingCustomFeeId === cf._id ? (
                                    <span className="text-[10px] font-bold">...</span>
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

                    {/* Statement Breakdown (v3 Step 11) */}
                    <div className="bg-white rounded-[20px] border border-zinc-200 shadow-sm p-5 space-y-4">
                      <div className="space-y-2.5 border-b border-[#e8edf7] pb-3">
                        <div>
                          <h5 className="text-[13.5px] font-bold text-[#172342] tracking-tight">Statement breakdown</h5>
                          <p className="text-[11px] text-[#6b7a99] font-medium mt-0.5">Month-wise fee status</p>
                        </div>
                        <div className="inline-flex flex-wrap gap-1 p-1 rounded-xl bg-[#f3f6fc] border border-[#e3e9f6]" role="tablist" aria-label="Filter fee statement">
                          {["ALL", "DUE", "UPCOMING", "PAID", "WAIVED"].map((filter) => (
                            <button
                              key={filter}
                              type="button"
                              role="tab"
                              aria-selected={timelineFilter === filter}
                              onClick={() => setTimelineFilter(filter)}
                              className={cn(
                                "px-2.5 py-1 rounded-lg text-[10.5px] font-bold capitalize transition-all cursor-pointer",
                                timelineFilter === filter
                                  ? "bg-white text-[#172342] shadow-sm ring-1 ring-[#dbe3f5]"
                                  : "text-[#53617b] hover:text-[#172342]"
                              )}
                            >
                              {filter.charAt(0) + filter.slice(1).toLowerCase()}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-2 max-h-72 overflow-y-auto custom-scrollbar pr-1">
                        {filteredTimelineMonths.length === 0 ? (
                          <div className="text-center py-6 text-[#6b7a99] text-[12px] font-medium">
                            No months match the selected filter.
                          </div>
                        ) : (
                          filteredTimelineMonths.map((monthInfo) => {
                            const paidAmt = Number(monthInfo.paidAmount || 0);
                            const waivedAmt = Number(monthInfo.waivedAmount || 0);
                            const dotColor =
                              monthInfo.status === "PAID"
                                ? "bg-[#12b38e]"
                                : monthInfo.status === "EXEMPTED"
                                  ? "bg-[#7c89a6]"
                                  : monthInfo.status === "DUE"
                                    ? "bg-[#e04f5f]"
                                    : monthInfo.status === "PARTIAL"
                                      ? "bg-[#f59e0b]"
                                      : "bg-[#94a3b8]";
                            const badgeStyle =
                              monthInfo.status === "PAID"
                                ? "bg-[#e3f8f0] text-[#0d8b6b]"
                                : monthInfo.status === "PARTIAL"
                                  ? "bg-[#fff2d9] text-[#b4690e]"
                                  : monthInfo.status === "EXEMPTED"
                                    ? "bg-[#edf2ff] text-[#3558d4]"
                                    : monthInfo.status === "DUE"
                                      ? "bg-[#ffebec] text-[#c73742]"
                                      : "bg-[#f1f4fa] text-[#53617b]";
                            const badgeLabel =
                              monthInfo.status === "PAID"
                                ? "PAID"
                                : monthInfo.status === "PARTIAL"
                                  ? "PARTIAL"
                                  : monthInfo.status === "EXEMPTED"
                                    ? "WAIVED"
                                    : monthInfo.status === "DUE"
                                      ? "DUE"
                                      : "UNPAID";

                            return (
                              <div
                                key={monthInfo.month}
                                className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl border border-[#e6ecf7] bg-[#fbfcff] hover:border-[#c8d4f0] transition-colors"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <span className={cn("w-2 h-2 rounded-full shrink-0", dotColor)} aria-hidden="true" />
                                  <div className="min-w-0">
                                    <div className="text-[11.5px] font-extrabold text-[#172342] uppercase tracking-wide truncate">
                                      {monthInfo.month}
                                    </div>
                                    <div className="text-[9.5px] font-semibold text-[#6b7a99] uppercase tabular-nums truncate">
                                      Paid {formatToINR(paidAmt)} · Waived {formatToINR(waivedAmt)}
                                    </div>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="text-[12.5px] font-extrabold text-[#172342] tabular-nums">
                                    {formatToINR(monthInfo.amount)}
                                  </span>
                                  <span className={cn("px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider", badgeStyle)}>
                                    {badgeLabel}
                                  </span>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>

                  </div>

                  {/* RIGHT PANEL (Payment Form & History Table - 7 cols) */}
                  <div className="lg:col-span-7 space-y-6">
                    
                    {/* Record Fee Payment Form (v3 Steps 12–13) */}
                    <div className="bg-white rounded-[20px] border border-zinc-200 shadow-sm p-6 sm:p-7 space-y-5">
                      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#e8edf7] pb-3.5">
                        <div className="space-y-1">
                          <h4 className="text-[16px] font-bold text-[#172342] tracking-tight">Record fee settlement</h4>
                          <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-[#53617b]">
                            <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[#e04f5f]" />Due</span>
                            <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[#12b38e]" />Paid</span>
                            <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[#4569ea]" />Waived</span>
                            <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[#f59e0b]" />Partial</span>
                          </div>
                        </div>
                        <span className="rounded-full bg-[#e3f8f0] text-[#0d8b6b] px-2.5 py-0.5 text-[10.5px] font-bold shrink-0">
                          {academicYear}
                        </span>
                      </div>

                      {/* Month Picker Selection Grid */}
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[10.5px] font-bold text-[#53617b] uppercase tracking-widest">Fee Month(s) *</label>
                          <span className="rounded-full bg-[#e3f8f0] text-[#0d8b6b] px-2.5 py-0.5 text-[10px] font-bold">
                            Select one or more
                          </span>
                        </div>
                        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                          {[...(student.ledger?.monthlyBreakdown || [])].sort((a, b) => {
                            return academicMonthOrder.indexOf(a.month) - academicMonthOrder.indexOf(b.month);
                          }).map((m) => {
                            const isSelected = selectedMonths.includes(m.month);
                            const isPaid = m.status === "PAID";
                            const isPartial = m.status === "PARTIAL";
                            const isDue = m.status === "DUE";
                            const isWaived = m.status === "EXEMPTED";
                            const isUpcoming = m.status === "UPCOMING";

                            return (
                              <button
                                key={m.month}
                                type="button"
                                onClick={() => handleMonthClick(m.month)}
                                disabled={!["DUE", "PARTIAL", "UPCOMING"].includes(m.status)}
                                title={`${m.month} — ${isWaived ? "Waived" : m.status}`}
                                className={cn(
                                  "relative py-2.5 px-2 rounded-xl text-[10.5px] font-bold uppercase tracking-wider transition-all border text-center flex items-center justify-center min-h-[44px]",
                                  isSelected
                                    ? "bg-[#4569ea] border-[#4569ea] text-white shadow-[0_6px_14px_#4569ea30]"
                                    : isPaid
                                      ? "bg-[#e3f8f0] border-[#bcead8] text-[#0d8b6b] cursor-not-allowed"
                                      : isPartial
                                        ? "bg-[#fff4e0] border-[#f6c978] text-[#b4690e] hover:bg-[#ffecd0] hover:border-[#e5a638] cursor-pointer"
                                        : isDue
                                          ? "bg-[#ffeff0] border-[#f5c2c7] text-[#c73742] hover:bg-[#ffe3e5] hover:border-[#e398a0] cursor-pointer"
                                          : isWaived
                                            ? "bg-[#eef2ff] border-[#c8d5fa] text-[#3558d4] cursor-not-allowed"
                                            : isUpcoming
                                              ? "bg-white border-[#dbe3f2] text-[#394464] hover:border-[#8ba3f5] hover:bg-[#f4f7ff] cursor-pointer"
                                              : "bg-zinc-50 border-zinc-200 text-zinc-500 cursor-pointer",
                                )}
                              >
                                <span>{m.month.substring(0, 3)}</span>
                                {isPaid && (
                                  <span
                                    className="absolute -top-1 -right-1 bg-[#12b38e] text-white w-4 h-4 rounded-full flex items-center justify-center border-2 border-white text-[8px]"
                                    aria-hidden="true"
                                  >
                                    ✓
                                  </span>
                                )}
                                {isSelected && (
                                  <span
                                    className="absolute top-1 right-1.5 text-white text-[9px] font-black"
                                    aria-hidden="true"
                                  >
                                    ✓
                                  </span>
                                )}
                                {!isSelected && isDue && (
                                  <span
                                    className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#e04f5f]"
                                    aria-hidden="true"
                                  />
                                )}
                                {!isSelected && isPartial && (
                                  <span
                                    className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#f59e0b]"
                                    aria-hidden="true"
                                  />
                                )}
                              </button>
                            );
                          })}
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
                            Include Transport Fee <span className="text-orange-600 font-black">(₹{student.transportFee !== undefined && student.transportFee !== null ? student.transportFee : 500} / Month)</span>
                          </label>
                        </div>
                      )}

                      {/* Independent Waive Fee Button + Suggested Info Banner */}
                      <div className="space-y-2.5">
                        {String(user?.role || "").toLowerCase() === "admin" && (
                          <button
                            type="button"
                            onClick={openIndependentWaiveModal}
                            className="fc-v3-soft-btn w-full h-[46px]"
                          >
                            <span className="w-7 h-7 rounded-full bg-[#efe8ff] text-[#6d45d8] text-[13px] font-extrabold inline-flex items-center justify-center shrink-0">
                              %
                            </span>
                            <span>Waive Fee</span>
                          </button>
                        )}
                        <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#ecf8f2] border border-[#cdeedd] text-[11.5px] font-medium text-[#2c6b53]">
                          <span className="w-5 h-5 rounded-full bg-[#d2f1e2] text-[#0c7c59] inline-flex items-center justify-center shrink-0">
                            <Check size={12} strokeWidth={2.6} />
                          </span>
                          <span>Suggested fee is filled automatically. Change the amount to match what you received.</span>
                        </div>
                      </div>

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

                      {/* Amount & Mode Selector Row (stacked so all 5 pills align neatly) */}
                      <div className="flex flex-col gap-4">
                        
                        {/* Amount Entry Input */}
                        <div className="space-y-1.5">
                          <label className="text-[10.5px] font-bold text-zinc-400 uppercase tracking-widest ml-0.5">Amount Received *</label>
                          <div className="relative">
                            <span className="absolute left-4 top-1/2 -translate-y-1/2 font-bold text-zinc-400 text-xs">₹</span>
                            <input
                              type="number"
                              value={amount}
                              onChange={(e) => setAmount(e.target.value)}
                              className="w-full pl-8 pr-4 py-3 bg-zinc-50/50 border border-zinc-200 rounded-2xl text-xs font-bold text-zinc-900 focus:ring-4 focus:ring-orange-100 focus:bg-white outline-none transition-all min-h-[44px]"
                              placeholder="0.00"
                            />
                          </div>
                        </div>

                        {/* Payment Mode Selector Pills (responsive single row on sm+, balanced grid on mobile) */}
                        <div className="space-y-1.5">
                          <label className="text-[10.5px] font-bold text-[#53617b] uppercase tracking-widest ml-0.5">Payment Method *</label>
                          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                            {["CASH", "UPI", "CARD", "BANK", "ONLINE"].map((mode) => (
                              <button
                                key={mode}
                                type="button"
                                onClick={() => setPaymentMode(mode)}
                                className={cn(
                                  "w-full py-2.5 px-2 rounded-xl border text-[11px] font-bold uppercase tracking-wider transition-all cursor-pointer text-center min-h-[42px] whitespace-nowrap",
                                  paymentMode === mode
                                    ? "bg-[#eef2ff] border-[#4569ea] text-[#2354c4] shadow-sm ring-1 ring-[#c8d5fa]"
                                    : "bg-white border-[#dbe1ef] text-[#394464] hover:border-[#b7c5e8] hover:bg-[#f7f9ff]"
                                )}
                              >
                                {mode}
                              </button>
                            ))}
                          </div>
                        </div>

                      </div>

                      {/* Suggested Summary Bar + Live Payment Allocation Preview (exact backend allocation order) */}
                      {(() => {
                        const orderedMonths = [...selectedMonths].sort(
                          (a, b) => academicMonthOrder.indexOf(a) - academicMonthOrder.indexOf(b)
                        );
                        const previewItems = [];
                        let expectedTotal = 0;

                        // 1. Custom fees (allocated first by backend recordPayment)
                        (student.ledger?.customFees || [])
                          .filter((cf) => selectedCustomFees.includes(cf._id) && cf.status !== "PAID")
                          .forEach((cf) => {
                            const cfPending = Math.max(0, Number(cf.amount || 0) - Number(cf.paidAmount || 0));
                            if (cfPending > 0) {
                              expectedTotal += cfPending;
                              previewItems.push({
                                key: `cf-${cf._id}`,
                                label: cf.name,
                                expected: cfPending,
                                badge: "Custom fee",
                                badgeTone: "indigo",
                                breakdown: `Pending ${formatToINR(cfPending)}`,
                              });
                            }
                          });

                        // 2. Selected monthly tuition (+ transport if enabled)
                        orderedMonths.forEach((mName) => {
                          const entry = (student.ledger?.monthlyBreakdown || []).find((m) => m.month === mName);
                          if (!entry || entry.status === "EXEMPTED") return;
                          const tPending =
                            includeTransport &&
                            student.transportMode === "School Bus" &&
                            entry.transportStatus !== "EXEMPTED"
                              ? Math.max(
                                  0,
                                  Number(entry.transportAmount || student.transportFee || 500) -
                                    Number(entry.transportPaidAmount || 0)
                                )
                              : 0;
                          const tuPending = Math.max(0, Number(entry.amount || 0) - Number(entry.paidAmount || 0));
                          const itemExpected = tPending + tuPending;
                          if (itemExpected > 0) {
                            expectedTotal += itemExpected;
                            const isPartialDue = entry.status === "PARTIAL";
                            const parts = [];
                            if (tuPending > 0) {
                              parts.push(`${isPartialDue ? "Due" : "Tuition"} ${formatToINR(tuPending)}`);
                            }
                            if (tPending > 0) {
                              parts.push(`Transport ${formatToINR(tPending)}`);
                            }
                            previewItems.push({
                              key: `m-${mName}`,
                              label: mName.substring(0, 3),
                              expected: itemExpected,
                              badge: isPartialDue ? "Previous due" : tPending > 0 ? "Tuition + Transport" : null,
                              badgeTone: isPartialDue ? "amber" : "blue",
                              breakdown: parts.join(" · "),
                            });
                          }
                        });

                        const receivedNum = Math.max(0, Number(amount || 0));
                        let pool = receivedNum;
                        const allocatedRows = previewItems.map((item) => {
                          const applied = Math.min(item.expected, Math.max(0, pool));
                          pool = Math.max(0, pool - applied);
                          const status =
                            applied >= item.expected
                              ? "Paid"
                              : applied > 0
                                ? "Partial"
                                : "Unpaid";
                          return { ...item, applied, status };
                        });
                        const remainingDue = Math.max(0, expectedTotal - receivedNum);

                        return (
                          <div className="space-y-3">
                            {/* Summary Bar */}
                            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 rounded-2xl bg-[#f4f7fc] border border-[#dfe6f4]">
                              <span className="text-[12.5px] text-[#53617b]">
                                <strong className="text-[#0c7c59]">
                                  {orderedMonths.length} month{orderedMonths.length === 1 ? "" : "s"} selected
                                </strong>
                                {selectedCustomFees.length > 0 && ` + ${selectedCustomFees.length} custom fee`}
                                {" · Suggested total"}
                              </span>
                              <span className="text-[15px] font-extrabold text-[#0c7c59] tabular-nums">
                                {formatToINR(expectedTotal)}
                              </span>
                            </div>

                            {/* Allocation Preview */}
                            <div className="p-4 rounded-2xl bg-[#f8faff] border border-[#dfe6f4] space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[12px] font-bold text-[#0c7c59]">Payment allocation preview</span>
                                <span className="text-[10.5px] font-medium text-[#6b7a99]">
                                  Payments cover selected months in order
                                </span>
                              </div>

                              {allocatedRows.length === 0 ? (
                                <div className="py-2 text-[11.5px] font-medium text-[#6b7a99]">
                                  Select one or more months or custom fees to preview allocation.
                                </div>
                              ) : (
                                <div className="space-y-1.5">
                                  {allocatedRows.map((row) => (
                                    <div
                                      key={row.key}
                                      className="px-3.5 py-2.5 rounded-xl bg-white border border-[#e6ecf7] space-y-1"
                                    >
                                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                                        <span className="inline-flex items-center gap-2">
                                          <span className="font-bold text-[#172342]">{row.label}</span>
                                          {row.badge && (
                                            <span
                                              className={cn(
                                                "px-2 py-0.5 rounded-full text-[9px] font-bold whitespace-nowrap",
                                                row.badgeTone === "amber"
                                                  ? "bg-[#fff1cc] text-[#9a6000]"
                                                  : row.badgeTone === "indigo"
                                                    ? "bg-[#eef2ff] text-[#3558d4]"
                                                    : "bg-[#e8f1ff] text-[#1d5ec9]"
                                              )}
                                            >
                                              {row.badge}
                                            </span>
                                          )}
                                        </span>
                                        <span className="inline-flex items-center gap-4 tabular-nums">
                                          <span className="text-[#53617b]">Fee {formatToINR(row.expected)}</span>
                                          <span className="text-[#53617b]">Paid {formatToINR(row.applied)}</span>
                                          <span
                                            className={cn(
                                              "text-[11px] font-extrabold min-w-[42px] text-right",
                                              row.status === "Paid"
                                                ? "text-[#0c7c59]"
                                                : row.status === "Partial"
                                                  ? "text-[#b4690e]"
                                                  : "text-[#c73742]"
                                            )}
                                          >
                                            {row.status}
                                          </span>
                                        </span>
                                      </div>
                                      {row.breakdown && (
                                        <div className="text-[10.5px] font-medium text-[#6b7a99] tabular-nums">
                                          {row.breakdown}
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}

                              <div className="pt-2 border-t border-[#e6ecf7] grid grid-cols-3 gap-2 text-[11.5px]">
                                <div>
                                  <div className="text-[#6b7a99] font-medium">Expected</div>
                                  <div className="text-[13px] font-extrabold text-[#172342] tabular-nums">
                                    {formatToINR(expectedTotal)}
                                  </div>
                                </div>
                                <div className="text-center">
                                  <div className="text-[#6b7a99] font-medium">Received</div>
                                  <div className="text-[13px] font-extrabold text-[#172342] tabular-nums">
                                    {formatToINR(receivedNum)}
                                  </div>
                                </div>
                                <div className="text-right">
                                  <div className="text-[#6b7a99] font-medium">Remaining due</div>
                                  <div
                                    className={cn(
                                      "text-[13px] font-extrabold tabular-nums",
                                      remainingDue > 0 ? "text-[#c73742]" : "text-[#0c7c59]"
                                    )}
                                  >
                                    {formatToINR(remainingDue)}
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      {/* Wide Soft Raised Submit CTA */}
                      <div className="space-y-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handlePayment()}
                          disabled={loading || !amount || Number(amount) <= 0 || (selectedMonths.length === 0 && selectedCustomFees.length === 0)}
                          className="fc-v3-soft-btn w-full h-[50px] !text-[14px] disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none"
                        >
                          <span className="w-7 h-7 rounded-full bg-[#dff7ef] text-[#0b8a64] inline-flex items-center justify-center shrink-0">
                            <Check size={15} strokeWidth={2.5} />
                          </span>
                          <span>{loading ? "Recording payment..." : "Record payment"}</span>
                        </button>
                        <p className="text-[10.5px] font-medium text-[#6b7a99] px-1">
                          Receipt shows fee month, amount received, remaining due, and actual payment date.
                        </p>
                      </div>

                    </div>

                    {/* Settlement Records History Table (exact match to v3 Step 24 screenshot) */}
                    <div className="bg-white rounded-[21px] border border-white/90 shadow-[0_8px_22px_#2d3d7110,0_2px_4px_#263b7310] p-5 sm:p-6 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h5 className="text-[16px] font-extrabold text-[#172342] tracking-tight">Settlement records</h5>
                          <p className="text-[11.5px] font-medium text-[#6b7a99] mt-0.5">
                            Payment receipts
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={handleExportCSV}
                          disabled={transactions.length === 0}
                          className="fc-v3-soft-btn !px-4 !py-2 !text-[12.5px] disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <span className="w-6 h-6 rounded-full bg-[#e3ecff] text-[#3558d4] inline-flex items-center justify-center shrink-0">
                            <Download size={13} strokeWidth={2.2} />
                          </span>
                          <span>Export CSV</span>
                        </button>
                      </div>

                      {/* Desktop / Tablet Compact Table — matches Statement breakdown height with scrollbar */}
                      <div className="hidden sm:block max-h-72 overflow-y-auto overflow-x-auto custom-scrollbar pr-1">
                        <table className="w-full text-left border-collapse">
                          <thead className="sticky top-0 z-10 bg-white">
                            <tr className="text-[10px] font-bold text-[#53617b] border-b border-[#e8edf7] uppercase tracking-wider">
                              <th className="py-2.5 pr-2">Receipt</th>
                              <th className="py-2.5 px-2">Fee month</th>
                              <th className="py-2.5 px-2">Amount</th>
                              <th className="py-2.5 px-2 whitespace-nowrap">Paid on</th>
                              <th className="py-2.5 pl-2 text-center w-[76px]">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#edf1f9] text-[12px]">
                            {transactions.length === 0 ? (
                              <tr>
                                <td colSpan="5" className="py-8 text-center text-[#6b7a99] font-medium">
                                  No receipts recorded for this student yet.
                                </td>
                              </tr>
                            ) : (
                              transactions.map((tx, index) => {
                                const receiptRef = tx.receiptNumber || (tx._id ? tx._id.toString().slice(-6).toUpperCase() : "N/A");
                                const monthsText = Array.isArray(tx.month) ? tx.month.join(", ") : tx.month || "—";
                                return (
                                  <tr key={tx._id || index} className="hover:bg-[#f7f9ff] transition-colors">
                                    <td className="py-3 pr-2 font-semibold text-[#394464] text-[11px] break-all max-w-[110px]">
                                      {receiptRef}
                                    </td>
                                    <td className="py-3 px-2 text-[#394464] font-medium text-[11.5px] leading-snug max-w-[110px]">
                                      {monthsText}
                                    </td>
                                    <td className="py-3 px-2 text-[#172342] font-bold tabular-nums whitespace-nowrap text-[12px]">
                                      {formatToINR(tx.amount)}
                                    </td>
                                    <td className="py-3 px-2 text-[#394464] font-medium tabular-nums whitespace-nowrap text-[11px]">
                                      {new Date(tx.createdAt).toLocaleDateString("en-IN", {
                                        timeZone: "Asia/Kolkata",
                                        day: "2-digit",
                                        month: "short",
                                        year: "numeric",
                                      })}
                                    </td>
                                    <td className="py-3 pl-2">
                                      <div className="flex items-center justify-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => handleDownloadReceipt(tx)}
                                          className="w-8 h-8 rounded-full bg-white border border-[#e3e9f6] shadow-[0_3px_8px_#2d3d7112] inline-flex items-center justify-center hover:-translate-y-0.5 transition-all cursor-pointer shrink-0"
                                          title={`Share / download receipt ${receiptRef}`}
                                          aria-label={`Share receipt ${receiptRef}`}
                                        >
                                          <span className="w-6 h-6 rounded-full bg-[#dff7ef] text-[#0b8a64] inline-flex items-center justify-center">
                                            <svg viewBox="0 0 24 24" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                              <path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7" />
                                              <polyline points="16 6 12 2 8 6" />
                                              <line x1="12" y1="2" x2="12" y2="15" />
                                            </svg>
                                          </span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setReceiptToDelete(tx)}
                                          className="w-8 h-8 rounded-full bg-white border border-[#e3e9f6] shadow-[0_3px_8px_#2d3d7112] inline-flex items-center justify-center hover:-translate-y-0.5 transition-all cursor-pointer shrink-0"
                                          title={`Delete / reverse receipt ${receiptRef}`}
                                          aria-label={`Delete receipt ${receiptRef}`}
                                        >
                                          <span className="w-6 h-6 rounded-full bg-[#ffe8eb] text-[#d63646] inline-flex items-center justify-center">
                                            <Trash2 size={12} strokeWidth={2.3} />
                                          </span>
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>

                      {/* Mobile Card List — zero clipping */}
                      <div className="block sm:hidden max-h-72 overflow-y-auto custom-scrollbar pr-1 divide-y divide-[#edf1f9]">
                        {transactions.length === 0 ? (
                          <div className="py-6 text-center text-[12.5px] text-[#6b7a99] font-medium">
                            No receipts recorded for this student yet.
                          </div>
                        ) : (
                          transactions.slice(0, 10).map((tx, index) => {
                            const receiptRef = tx.receiptNumber || (tx._id ? tx._id.toString().slice(-6).toUpperCase() : "N/A");
                            const monthsText = Array.isArray(tx.month) ? tx.month.join(", ") : tx.month || "—";
                            return (
                              <div key={`mob-${tx._id || index}`} className="py-3 flex items-start justify-between gap-3">
                                <div className="min-w-0 space-y-0.5">
                                  <div className="text-[12px] font-bold text-[#172342] truncate">{receiptRef}</div>
                                  <div className="text-[11px] font-medium text-[#53617b]">{monthsText}</div>
                                  <div className="text-[11px] font-semibold text-[#394464] tabular-nums">
                                    {formatToINR(tx.amount)} ·{" "}
                                    {new Date(tx.createdAt).toLocaleDateString("en-IN", {
                                      timeZone: "Asia/Kolkata",
                                      day: "2-digit",
                                      month: "short",
                                      year: "numeric",
                                    })}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                                  <button
                                    type="button"
                                    onClick={() => handleDownloadReceipt(tx)}
                                    className="w-8 h-8 rounded-full bg-white border border-[#e3e9f6] shadow-sm inline-flex items-center justify-center cursor-pointer"
                                    aria-label={`Share receipt ${receiptRef}`}
                                  >
                                    <span className="w-6 h-6 rounded-full bg-[#dff7ef] text-[#0b8a64] inline-flex items-center justify-center">
                                      <svg viewBox="0 0 24 24" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                        <path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7" />
                                        <polyline points="16 6 12 2 8 6" />
                                        <line x1="12" y1="2" x2="12" y2="15" />
                                      </svg>
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setReceiptToDelete(tx)}
                                    className="w-8 h-8 rounded-full bg-white border border-[#e3e9f6] shadow-sm inline-flex items-center justify-center cursor-pointer"
                                    aria-label={`Delete receipt ${receiptRef}`}
                                  >
                                    <span className="w-6 h-6 rounded-full bg-[#ffe8eb] text-[#d63646] inline-flex items-center justify-center">
                                      <Trash2 size={12} strokeWidth={2.3} />
                                    </span>
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>

                  </div>

                </div>
              )
            )}

          </div>

        </div>

        {/* Fee Activity & Adjustments — Full Width Below Main Grid */}
        {currentStep === "active" && student && (
          <div className="bg-white rounded-[20px] border border-zinc-200 shadow-sm p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e8edf7] pb-3.5">
              <div>
                <h5 className="text-[14px] font-bold text-[#172342] tracking-tight">Fee activity &amp; adjustments</h5>
                <p className="text-[11px] font-medium text-[#6b7a99] mt-0.5">
                  History for {student.name} · Session {academicYear}
                </p>
              </div>
              <div className="inline-flex flex-wrap gap-1 p-1 rounded-xl bg-[#f3f6fc] border border-[#e3e9f6]" role="tablist" aria-label="Activity filter">
                {[
                  { id: "PAYMENTS", label: `Payments (${transactions.length})` },
                  {
                    id: "WAIVERS",
                    label: `Waived fees (${
                      feeWaiverRows.filter(
                        (w) =>
                          String(w.admissionNumber || "") === String(student.admissionNumber || "") ||
                          String(w.studentId || "") === String(student.id || "")
                      ).length +
                      (student.ledger?.monthlyBreakdown || []).filter((m) => m.manualWaived).length
                    })`,
                  },
                  { id: "ALL", label: "All activity" },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={activityTab === tab.id}
                    onClick={() => setActivityTab(tab.id)}
                    className={cn(
                      "px-2.5 py-1 rounded-lg text-[10.5px] font-bold transition-all cursor-pointer whitespace-nowrap",
                      activityTab === tab.id
                        ? "bg-white text-[#172342] shadow-sm ring-1 ring-[#dbe3f5]"
                        : "text-[#53617b] hover:text-[#172342]"
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto custom-scrollbar">
              <table className="w-full min-w-[680px] text-left border-collapse">
                <thead>
                  <tr className="text-[10px] font-bold text-[#6b7a99] border-b border-[#e8edf7] uppercase tracking-wider">
                    <th className="py-2.5 pr-3">Student</th>
                    <th className="py-2.5 px-3">Fee month</th>
                    <th className="py-2.5 px-3">Activity</th>
                    <th className="py-2.5 px-3">Amount</th>
                    <th className="py-2.5 px-3">Reason / receipt</th>
                    <th className="py-2.5 pl-3">Recorded</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#edf1f9] text-[12px]">
                  {(() => {
                    const studentWaivers = feeWaiverRows.filter(
                      (w) =>
                        String(w.admissionNumber || "") === String(student.admissionNumber || "") ||
                        String(w.studentId || "") === String(student.id || "")
                    );
                    const paymentEvents = transactions.map((tx, idx) => ({
                      key: `pay-${tx._id || idx}`,
                      kind: "PAYMENT",
                      timestamp: new Date(tx.createdAt).getTime() || 0,
                      month: Array.isArray(tx.month) ? tx.month.join(", ") : tx.month || "—",
                      activity: `Payment (${tx.paymentMode || "CASH"})`,
                      amount: tx.amount,
                      ref: tx.receiptNumber || (tx._id ? tx._id.toString().slice(-6).toUpperCase() : "N/A"),
                      recorded: new Date(tx.createdAt).toLocaleString("en-IN", {
                        timeZone: "Asia/Kolkata",
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      }),
                    }));
                    const monthlyWaiverEvents = (student.ledger?.monthlyBreakdown || [])
                      .filter((m) => m.manualWaived)
                      .map((m) => ({
                        key: `mwaiv-${m.month}`,
                        kind: "WAIVER",
                        timestamp: m.waivedAt ? new Date(m.waivedAt).getTime() : 0,
                        month: m.month,
                        activity: "Month Waived",
                        amount: Number(m.waivedAmount || 0),
                        ref: m.waiverReason || "Admin fee waiver",
                        recorded: m.waivedAt
                          ? new Date(m.waivedAt).toLocaleString("en-IN", {
                              timeZone: "Asia/Kolkata",
                              day: "2-digit",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "Waived",
                      }));
                    const waiverEvents = [
                      ...monthlyWaiverEvents,
                      ...studentWaivers.map((w, idx) => ({
                        key: `waiv-${w.waiverId || idx}`,
                        kind: "WAIVER",
                        timestamp: new Date(w.createdAt || w.effectiveFrom || Date.now()).getTime() || 0,
                        month: w.academicYear || academicYear,
                        activity: "Waiver (100%)",
                        amount: w.waivedAmount || 0,
                        ref: w.remarks || "Authorized fee waiver",
                        recorded: w.effectiveFrom || "Active",
                      })),
                    ];

                    const rows =
                      activityTab === "PAYMENTS"
                        ? paymentEvents
                        : activityTab === "WAIVERS"
                          ? waiverEvents
                          : [...paymentEvents, ...waiverEvents].sort((a, b) => b.timestamp - a.timestamp);

                    if (rows.length === 0) {
                      return (
                        <tr>
                          <td colSpan="6" className="py-8 text-center text-[#6b7a99] font-medium">
                            {activityTab === "WAIVERS"
                              ? "No fee waivers recorded for this student."
                              : "No payment activity recorded for this student yet."}
                          </td>
                        </tr>
                      );
                    }

                    return rows.map((ev) => (
                      <tr key={ev.key} className="hover:bg-[#f7f9ff] transition-colors">
                        <td className="py-2.5 pr-3 font-semibold text-[#172342] whitespace-nowrap">
                          {student.name}
                        </td>
                        <td className="py-2.5 px-3 text-[#394464]">
                          {ev.month}
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={cn(
                              "px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap",
                              ev.kind === "WAIVER"
                                ? "bg-[#eef2ff] text-[#3558d4]"
                                : "bg-[#e3f8f0] text-[#0d8b6b]"
                            )}
                          >
                            {ev.activity}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-bold text-[#172342] tabular-nums whitespace-nowrap">
                          {formatToINR(ev.amount)}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-[#3558d4] max-w-[260px] truncate" title={ev.ref}>
                          {ev.ref}
                        </td>
                        <td className="py-2.5 pl-3 text-[#53617b] tabular-nums whitespace-nowrap">
                          {ev.recorded}
                        </td>
                      </tr>
                    ));
                  })()}
                </tbody>
              </table>
            </div>
          </div>
        )}

      </div>

      {/* Success Modal */}
      <Modal
        isOpen={isSuccessModalOpen}
        onClose={() => setIsSuccessModalOpen(false)}
        size="xl"
        className="rounded-3xl border border-zinc-100 shadow-xl overflow-hidden"
        footer={
          <div className="flex flex-col sm:flex-row gap-2 sm:gap-3 w-full p-1 sm:p-2">
            <div className="grid grid-cols-2 sm:flex sm:flex-row gap-2 sm:gap-3 flex-1 min-w-0">
              <Button
                variant="secondary"
                icon={Printer}
                onClick={() => receiptRef.current?.handlePrint()}
                className="w-full sm:flex-1 py-2.5 sm:py-3.5 px-2.5 sm:px-4 rounded-2xl text-[10px] sm:text-xs font-bold text-zinc-600 border border-zinc-200 hover:bg-zinc-50 uppercase tracking-wider cursor-pointer whitespace-nowrap"
              >
                Print PDF
              </Button>
              <Button
                variant="primary"
                icon={Download}
                onClick={() => receiptRef.current?.handleDownload()}
                className="w-full sm:flex-1 py-2.5 sm:py-3.5 px-2.5 sm:px-4 rounded-2xl bg-orange-500 hover:bg-orange-600 text-white text-[10px] sm:text-xs font-bold uppercase tracking-wider cursor-pointer shadow-lg shadow-orange-100 whitespace-nowrap"
              >
                Download PDF
              </Button>
              <button
                type="button"
                disabled={sharingWhatsApp}
                onClick={async () => {
                  if (sharingWhatsApp) return;

                  const rawPhone =
                    student?.phone ||
                    student?.mobile ||
                    student?.whatsappNumber ||
                    student?.parentPhone ||
                    student?.fatherPhone ||
                    transaction?.student?.phone ||
                    transaction?.student?.mobile ||
                    transaction?.phone ||
                    transaction?.mobile ||
                    "";
                  const digits = String(rawPhone).replace(/\D/g, "");
                  const waPhone =
                    digits.length === 10
                      ? `91${digits}`
                      : digits.length === 11 && digits.startsWith("0")
                        ? `91${digits.slice(1)}`
                        : digits.length === 12 && digits.startsWith("91")
                          ? digits
                          : digits.length >= 10
                            ? digits
                            : "";
                  const displayPhone =
                    digits.length === 10
                      ? digits
                      : digits.length === 11 && digits.startsWith("0")
                        ? digits.slice(1)
                        : digits.length === 12 && digits.startsWith("91")
                          ? digits.slice(2)
                          : String(rawPhone).trim();

                  if (!waPhone) {
                    addToast("Parent WhatsApp / phone number not found for this student.", "error");
                    return;
                  }

                  const sName = student?.name || student?.fullName || transaction?.student?.fullName || "Student";
                  const rawClass = String(student?.class || transaction?.student?.class?.name || "").replace(/^class\s+/i, "").trim();
                  const sRoll = student?.roll || student?.rollNumber || transaction?.student?.rollNumber || "";
                  const receiptNo =
                    transaction?.receiptNumber ||
                    (transaction?._id ? String(transaction._id).slice(-6).toUpperCase() : "N/A");
                  const monthsStr = Array.isArray(transaction?.month)
                    ? transaction.month.join(", ")
                    : transaction?.month || "Current Month";
                  const paidAmt = formatToINR(transaction?.amount || 0);
                  const mode = transaction?.paymentMode || "CASH";
                  const paidDate = transaction?.createdAt
                    ? new Date(transaction.createdAt).toLocaleDateString("en-IN", {
                        timeZone: "Asia/Kolkata",
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      })
                    : "";

                  const buildReceiptMessage = (attachmentNote) =>
                    [
                      "*SORABYTE PUBLIC SCHOOL*",
                      "Fee Payment Receipt",
                      "",
                      "Dear Parent,",
                      `Thank you! Fee payment for *${sName}* has been received.`,
                      "",
                      `• Receipt No.: ${receiptNo}`,
                      `• Student: ${sName}${rawClass ? ` (Class ${rawClass}${sRoll ? ` · Roll ${sRoll}` : ""})` : ""}`,
                      `• Fee Month(s): ${monthsStr}`,
                      `• Amount Paid: ${paidAmt}`,
                      `• Payment Mode: ${mode}`,
                      paidDate ? `• Payment Date: ${paidDate}` : null,
                      `• Session: ${academicYear}`,
                      "",
                      attachmentNote,
                      "",
                      "Thank you,",
                      "Finance Department",
                      "Sorabyte Public School",
                    ]
                      .filter((line) => line !== null)
                      .join("\n");

                  const safeReceiptKey = String(receiptNo || "")
                    .replace(/[^a-zA-Z0-9_-]+/g, "-")
                    .replace(/^-+|-+$/g, "");
                  const desiredFileName =
                    safeReceiptKey && safeReceiptKey !== "N-A"
                      ? safeReceiptKey.toLowerCase().startsWith("receipt-")
                        ? `${safeReceiptKey}.pdf`
                        : `Receipt-${safeReceiptKey}.pdf`
                      : `Receipt-${sName.replace(/[^a-zA-Z0-9]+/g, "_")}.pdf`;

                  const isMobileDevice =
                    typeof navigator !== "undefined" &&
                    (typeof navigator.userAgentData?.mobile === "boolean"
                      ? navigator.userAgentData.mobile
                      : /Android|iPhone|iPad|iPod|IEMobile|Opera Mini/i.test(navigator.userAgent || ""));

                  const triggerBlobDownload = (blob, fileName) => {
                    const url = window.URL.createObjectURL(blob);
                    const link = document.createElement("a");
                    link.href = url;
                    link.setAttribute("download", fileName);
                    link.style.display = "none";
                    document.body.appendChild(link);
                    link.click();
                    link.remove();
                    setTimeout(() => window.URL.revokeObjectURL(url), 15000);
                  };

                  const copyTextToClipboard = async (text) => {
                    try {
                      if (navigator.clipboard?.writeText) {
                        await navigator.clipboard.writeText(text);
                        return true;
                      }
                    } catch {
                      // Fall through to execCommand fallback
                    }
                    try {
                      const ta = document.createElement("textarea");
                      ta.value = text;
                      ta.setAttribute("readonly", "");
                      ta.style.position = "fixed";
                      ta.style.top = "-9999px";
                      ta.style.left = "-9999px";
                      document.body.appendChild(ta);
                      ta.select();
                      const ok = document.execCommand("copy");
                      ta.remove();
                      return ok;
                    } catch {
                      return false;
                    }
                  };

                  const openDesktopWhatsAppFallback = (pdfBlob, fileName, preOpenedTab) => {
                    const desktopMessage = buildReceiptMessage(
                      "_(Please attach the downloaded Fee Receipt PDF.)_"
                    );
                    const waUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(desktopMessage)}`;

                    // 1. Download the generated PDF file
                    triggerBlobDownload(pdfBlob, fileName);

                    // 2. Open WhatsApp Web with prefilled message
                    let opened = false;
                    if (preOpenedTab && !preOpenedTab.closed) {
                      try {
                        preOpenedTab.location.replace(waUrl);
                        opened = true;
                      } catch {
                        preOpenedTab.close();
                      }
                    }
                    if (!opened) {
                      const newTab = window.open(waUrl, "_blank", "noopener,noreferrer");
                      opened = Boolean(newTab);
                    }

                    // 3. Honest user notification
                    if (opened) {
                      addToast(
                        "Receipt PDF downloaded successfully. Please attach the downloaded PDF before sending.",
                        "info"
                      );
                    } else {
                      addToast(
                        "Receipt PDF downloaded successfully. Popup was blocked — please open WhatsApp manually and attach the PDF.",
                        "warning"
                      );
                    }
                  };

                  // On desktop, reserve a blank tab synchronously inside the click gesture
                  // so Chrome/Edge won't block WhatsApp Web after async PDF generation.
                  let desktopWaTab = null;
                  if (!isMobileDevice) {
                    try {
                      desktopWaTab = window.open("", "_blank");
                      if (desktopWaTab) {
                        desktopWaTab.opener = null;
                        desktopWaTab.document.title = "Opening WhatsApp...";
                      }
                    } catch {
                      desktopWaTab = null;
                    }
                  }

                  const mobileMessage = buildReceiptMessage("_(Fee Receipt PDF is attached.)_");
                  // Start clipboard copy synchronously inside the click gesture on mobile
                  // (Android WhatsApp often drops EXTRA_TEXT when a PDF file is attached).
                  const mobileCopyPromise = isMobileDevice
                    ? copyTextToClipboard(mobileMessage)
                    : Promise.resolve(false);

                  setSharingWhatsApp(true);
                  try {
                    const pdfResult = await receiptRef.current?.getReceiptPdfFile(desiredFileName);
                    if (!pdfResult || !pdfResult.blob) {
                      if (desktopWaTab && !desktopWaTab.closed) desktopWaTab.close();
                      addToast("Failed to generate receipt PDF. Please try again.", "error");
                      return;
                    }

                    const { file, blob, fileName } = pdfResult;
                    const canShareFilesAndText =
                      isMobileDevice &&
                      Boolean(file) &&
                      typeof navigator.share === "function" &&
                      typeof navigator.canShare === "function" &&
                      navigator.canShare({
                        files: [file],
                        text: mobileMessage,
                      });
                    const canShareFilesOnly =
                      isMobileDevice &&
                      Boolean(file) &&
                      typeof navigator.share === "function" &&
                      typeof navigator.canShare === "function" &&
                      navigator.canShare({ files: [file] });

                    if (canShareFilesAndText || canShareFilesOnly) {
                      const shareTitle = fileName.replace(/\.pdf$/i, "");
                      const sharePayload = canShareFilesAndText
                        ? { files: [file], title: shareTitle, text: mobileMessage }
                        : { files: [file], title: shareTitle };

                      try {
                        await navigator.share(sharePayload);
                        const copied = await mobileCopyPromise;
                        addToast(
                          copied
                            ? `Receipt PDF shared! Parent no.: ${displayPhone}. Message copied in case WhatsApp clears the caption.`
                            : `Receipt PDF shared! Select parent no.: ${displayPhone} in WhatsApp.`,
                          "success"
                        );
                        return;
                      } catch (shareErr) {
                        if (shareErr?.name === "AbortError") {
                          addToast("Receipt sharing cancelled.", "info");
                          return;
                        }
                        console.warn("Native file share failed, falling back to download + wa.me:", shareErr);
                      }
                    }

                    openDesktopWhatsAppFallback(blob, fileName, desktopWaTab);
                  } catch (error) {
                    if (desktopWaTab && !desktopWaTab.closed) desktopWaTab.close();
                    console.error("WhatsApp receipt share error:", error);
                    addToast("Unable to share receipt PDF. Please try Download PDF.", "error");
                  } finally {
                    setSharingWhatsApp(false);
                  }
                }}
                className="col-span-2 sm:col-span-1 sm:flex-1 py-2.5 sm:py-3.5 px-3 rounded-2xl bg-[#16a34a] hover:bg-[#15803d] disabled:opacity-70 disabled:cursor-wait text-white text-[11px] sm:text-xs font-bold uppercase tracking-wider cursor-pointer shadow-lg shadow-emerald-950/20 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                {sharingWhatsApp ? (
                  <Loader2 size={15} className="shrink-0 animate-spin" />
                ) : (
                  <MessageCircle size={15} className="shrink-0" />
                )}
                <span>{sharingWhatsApp ? "Preparing..." : "WhatsApp"}</span>
              </button>
            </div>
            <Button
              variant="secondary"
              className="w-full sm:w-auto sm:px-6 py-2.5 sm:py-3.5 rounded-2xl text-[10px] sm:text-xs font-bold text-zinc-400 border border-zinc-150 hover:bg-zinc-50 uppercase tracking-wider cursor-pointer"
              onClick={() => setIsSuccessModalOpen(false)}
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
              className="flex-1 py-3 bg-[#4569ea] hover:bg-[#3456d6] text-white rounded-full text-xs font-bold uppercase tracking-wider cursor-pointer shadow-[0_6px_16px_#4569ea30]"
              onClick={handleSaveDueDate}
            >
              Save Configuration
            </Button>
          </div>
        </div>
      </Modal>

      {/* Add Custom Fee Modal (v3 Step 08 — indigo theme) */}
      <Modal
        isOpen={isAddCustomFeeModalOpen}
        onClose={() => setIsAddCustomFeeModalOpen(false)}
        maxWidth="md"
        className="rounded-[24px] border border-[#dfe5f3] shadow-[0_20px_50px_#1f2d5924] overflow-hidden"
        title="Add custom fee"
      >
        <form onSubmit={handleAddCustomFee} className="p-6 space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="fc-v3-custom-fee-name"
              className="text-[11px] font-bold text-[#53617b] uppercase tracking-wider block"
            >
              Fee name *
            </label>
            <input
              id="fc-v3-custom-fee-name"
              type="text"
              maxLength={45}
              placeholder="e.g. Exam Fee, Annual Sports Fee"
              value={customFeeName}
              onChange={(e) => setCustomFeeName(e.target.value)}
              className="w-full px-4 py-2.5 bg-[#f7f9ff] border border-[#dbe1ef] rounded-[12px] text-[13px] font-semibold text-[#172342] placeholder:text-[#8692ad] focus:bg-white focus:border-[#4569ea] focus:ring-3 focus:ring-[#dce4ff] outline-none transition-all"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="fc-v3-custom-fee-remarks"
              className="text-[11px] font-bold text-[#53617b] uppercase tracking-wider block"
            >
              Description (Optional)
            </label>
            <input
              id="fc-v3-custom-fee-remarks"
              type="text"
              maxLength={80}
              placeholder="e.g. School sports day / Annual examination"
              value={customFeeRemarks}
              onChange={(e) => setCustomFeeRemarks(e.target.value)}
              className="w-full px-4 py-2.5 bg-[#f7f9ff] border border-[#dbe1ef] rounded-[12px] text-[13px] font-medium text-[#172342] placeholder:text-[#8692ad] focus:bg-white focus:border-[#4569ea] focus:ring-3 focus:ring-[#dce4ff] outline-none transition-all"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="fc-v3-custom-fee-amount"
              className="text-[11px] font-bold text-[#53617b] uppercase tracking-wider block"
            >
              Amount (₹) *
            </label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[13px] font-bold text-[#6b7a99]">₹</span>
              <input
                id="fc-v3-custom-fee-amount"
                type="number"
                min="1"
                max="999999"
                step="1"
                placeholder="e.g. 500"
                value={customFeeAmount}
                onChange={(e) => setCustomFeeAmount(e.target.value)}
                className="w-full pl-8 pr-4 py-2.5 bg-[#f7f9ff] border border-[#dbe1ef] rounded-[12px] text-[13px] font-bold text-[#172342] placeholder:text-[#8692ad] focus:bg-white focus:border-[#4569ea] focus:ring-3 focus:ring-[#dce4ff] outline-none transition-all tabular-nums"
                required
              />
            </div>
          </div>

          <div className="flex gap-3 pt-4 border-t border-[#e8edf7]">
            <button
              type="button"
              onClick={() => setIsAddCustomFeeModalOpen(false)}
              disabled={isSavingCustomFee}
              className="flex-1 py-2.5 px-4 rounded-full bg-gradient-to-b from-white to-[#f4f6fc] border border-[#dde3f2] text-[#394464] text-[12.5px] font-bold shadow-[0_3px_8px_#2d3d7110] hover:border-[#c6d2f5] transition-all cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSavingCustomFee || !customFeeName.trim() || !customFeeAmount || parseFloat(customFeeAmount) <= 0}
              className="flex-1 py-2.5 px-4 rounded-full bg-[#4569ea] hover:bg-[#3456d6] text-white text-[12.5px] font-bold shadow-[0_6px_16px_#4569ea30] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:shadow-none"
            >
              {isSavingCustomFee ? "Saving..." : "Add fee"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Send Fee Reminder Modal (v3 Steps 17, 20, 21 — Read-only preview & copy) */}
      <FeeReminderModalV3
        key={`rem-${student?.id || "none"}-${isReminderModalOpen ? "open" : "closed"}`}
        isOpen={isReminderModalOpen}
        onClose={() => setIsReminderModalOpen(false)}
        student={student}
        academicYear={academicYear}
        schoolName="Sorabyte Public School"
      />

      {/* Delete / Reverse Receipt Confirmation Modal (v3 Step 27 — atomic backend reversal) */}
      <DeleteReceiptModalV3
        key={receiptToDelete?._id || "none"}
        transaction={receiptToDelete}
        student={student}
        onClose={() => setReceiptToDelete(null)}
        onReverse={async (tx, reason) => {
          const res = await api.post(`/fees/receipt/${tx._id}/reverse`, { reason });
          const payload = res.data?.data;
          if (payload?.studentDetails) {
            const { student: sData, feeSummary, ledger, transactions: txs } = payload.studentDetails;
            setStudent({
              id: sData.id,
              name: sData.fullName,
              roll: sData.rollNumber,
              rollNumber: sData.rollNumber,
              admissionNumber: sData.admissionNumber,
              studentId: sData.studentId,
              fatherName: sData.fatherName,
              phone: sData.phone,
              section: sData.section,
              aadhar: sData.aadhar || "",
              address: sData.address || "",
              totalFee: feeSummary.totalFee,
              paidFee: feeSummary.paidFee,
              dueFee: feeSummary.dueFee,
              upcomingFee: feeSummary.upcomingFee || 0,
              class: sData.class?.name || sData.class,
              ledger,
              transportMode: sData.transportMode || "Private",
              transportFee: sData.transportFee || 0,
            });
            setTransactions(txs || []);
            const firstUnpaid = getFirstUnpaidMonth(ledger?.monthlyBreakdown);
            setSelectedMonths(firstUnpaid ? [firstUnpaid.month] : []);
          }
          setReceiptToDelete(null);
          addToast(
            `Receipt ${payload?.reversedReceipt?.receiptNumber || tx.receiptNumber || ""} reversed and balances restored.`,
            "success"
          );
          // Refresh KPIs / class pending / monthly summary
          if (typeof fetchSchoolStats === "function") fetchSchoolStats();
          if (typeof fetchPendingStudents === "function") fetchPendingStudents();
          if (typeof fetchMonthlySummary === "function") fetchMonthlySummary();
        }}
      />

      {/* Independent Multi-Month Fee Waiver Modal */}
      {isWaiveModalOpen && student && (
        <Modal
          isOpen={isWaiveModalOpen}
          onClose={() => !isSubmittingWaive && setIsWaiveModalOpen(false)}
          title="Waive Selected Fee Month(s)"
        >
          <div className="space-y-4">
            <div
              className="rounded-xl p-3 text-xs flex flex-wrap items-center justify-between gap-2"
              style={{
                background: "var(--bg-inset)",
                border: "1px solid var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              <div>
                <p className="font-bold text-sm" style={{ color: "var(--text-primary)" }}>
                  {student.name}
                </p>
                <p>
                  {student.class} · Roll {student.rollNumber} · {academicYear}
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#4569ea]/15 text-[#6c8cff]">
                {waiveMonthsSelected.length} month{waiveMonthsSelected.length === 1 ? "" : "s"} selected
              </span>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  className="text-[11px] font-bold uppercase tracking-wider"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Select month(s) to waive
                </label>
                <span className="text-[10.5px]" style={{ color: "var(--text-muted)" }}>
                  Tap 1, 2, 3 or more unpaid months
                </span>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {[...(student.ledger?.monthlyBreakdown || [])]
                  .sort((a, b) => academicMonthOrder.indexOf(a.month) - academicMonthOrder.indexOf(b.month))
                  .map((m) => {
                    const isPaid = m.status === "PAID" || Number(m.paidAmount || 0) > 0;
                    const isWaived = m.status === "EXEMPTED";
                    const disabled = isPaid || isWaived;
                    const picked = waiveMonthsSelected.includes(m.month);

                    return (
                      <button
                        key={m.month}
                        type="button"
                        disabled={disabled}
                        onClick={() => toggleWaiveMonth(m.month)}
                        className={cn(
                          "rounded-xl px-2 py-2.5 text-xs font-bold border transition-all text-center",
                          disabled && "opacity-45 cursor-not-allowed",
                          !disabled && "cursor-pointer",
                          picked
                            ? "bg-[#4569ea] text-white border-[#4569ea] shadow-sm"
                            : ""
                        )}
                        style={
                          picked
                            ? undefined
                            : {
                                background: "var(--bg-inset)",
                                borderColor: "var(--border-subtle)",
                                color: "var(--text-primary)",
                              }
                        }
                      >
                        <div>{m.month.slice(0, 3).toUpperCase()}</div>
                        <div className="text-[9.5px] font-medium opacity-80 mt-0.5">
                          {isWaived ? "Waived" : isPaid ? "Paid" : formatToINR(Number(m.amount || 0))}
                        </div>
                      </button>
                    );
                  })}
              </div>
            </div>

            {student.transportMode === "School Bus" && (
              <label
                className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-semibold cursor-pointer select-none"
                style={{
                  background: "var(--bg-inset)",
                  border: "1px solid var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              >
                <input
                  type="checkbox"
                  checked={waiveIncludeTransport}
                  onChange={(e) => setWaiveIncludeTransport(e.target.checked)}
                  className="w-4 h-4 accent-[#4569ea]"
                />
                <span>
                  Also waive transport fee ({formatToINR(student.transportFee || 0)} / month)
                </span>
              </label>
            )}

            <div className="space-y-1.5">
              <label
                className="text-[11px] font-bold uppercase tracking-wider"
                style={{ color: "var(--text-secondary)" }}
              >
                Reason / Remarks (optional)
              </label>
              <input
                type="text"
                value={waiveReason}
                onChange={(e) => setWaiveReason(e.target.value)}
                placeholder="e.g. Principal approved 2-month fee waiver"
                className="w-full rounded-xl px-3 py-2.5 text-xs outline-none"
                style={{
                  background: "var(--bg-inset)",
                  border: "1px solid var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
            </div>

            {(() => {
              const totalWaive = (student.ledger?.monthlyBreakdown || [])
                .filter((m) => waiveMonthsSelected.includes(m.month))
                .reduce((sum, m) => {
                  const tuition = Math.max(0, Number(m.amount || 0));
                  const trans =
                    student.transportMode === "School Bus" && waiveIncludeTransport && m.transportStatus !== "EXEMPTED"
                      ? Math.max(0, Number(m.transportAmount || 0))
                      : 0;
                  return sum + tuition + trans;
                }, 0);

              return (
                <div
                  className="rounded-xl px-3.5 py-2.5 flex items-center justify-between text-xs"
                  style={{
                    background: "rgba(69, 105, 234, 0.12)",
                    border: "1px solid rgba(69, 105, 234, 0.28)",
                    color: "var(--text-primary)",
                  }}
                >
                  <span className="font-semibold">Total amount to be waived</span>
                  <span className="text-sm font-black text-[#6c8cff]">{formatToINR(totalWaive)}</span>
                </div>
              );
            })()}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={isSubmittingWaive}
                onClick={() => setIsWaiveModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                style={{
                  background: "var(--bg-inset)",
                  border: "1px solid var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmittingWaive || waiveMonthsSelected.length === 0}
                onClick={handleConfirmWaiveMonths}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-[#4569ea] hover:bg-[#3858cf] disabled:opacity-50 cursor-pointer"
              >
                {isSubmittingWaive
                  ? "Waiving..."
                  : `Waive ${waiveMonthsSelected.length} Month${waiveMonthsSelected.length === 1 ? "" : "s"}`}
              </button>
            </div>
          </div>
        </Modal>
      )}
      </div>
    </div>
  );
};

export default FeeCollection;
