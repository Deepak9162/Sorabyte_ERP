import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useUrlTab } from "../hooks/useUrlState";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft, BadgePercent, BarChart3, CalendarDays, CheckCircle2, Clock3, Download,
  FileSpreadsheet, FileText, Filter, IndianRupee, Printer, RefreshCw,
  Search, ShieldCheck, Users, Wallet, X, ChevronDown, ChevronLeft, ChevronRight, Check,
} from "lucide-react";
import * as XLSX from "xlsx";
import api from "../services/api";
import { STALE_TIMES, queryKeys } from "../lib/queryKeys";
import { useToast } from "../context/ToastContext";
import { formatToINR } from "../utils/format";
import "./feeReportsRegister.css";

const MONTHS = [
  "April", "May", "June", "July", "August", "September",
  "October", "November", "December", "January", "February", "March",
];
const STATUS_OPTIONS = [
  { value: "ALL", label: "All statuses" },
  { value: "PAID", label: "Paid only" },
  { value: "PARTIAL", label: "Partially paid" },
  { value: "DUE", label: "Unpaid / due" },
  { value: "SETTLED_MAAFI", label: "Settled / Waived" },
];
const money = (value) => formatToINR(Number(value) || 0);
const academicYearNow = () => {
  const now = new Date();
  const year = now.getFullYear() - (now.getMonth() < 3 ? 1 : 0);
  return `${year}-${year + 1}`;
};
const dateLabel = (value) => value
  ? new Date(value).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
  : "—";
const statusLabel = (status) => ({
  PAID: "Paid", PARTIAL: "Partially Paid", DUE: "Unpaid", UNPAID: "Unpaid",
  EXEMPTED: "Settled · Waived", SETTLED_MAAFI: "Settled · Waived", UPCOMING: "Upcoming", FREE: "Free",
}[status] || status || "—");
const stateKey = (status) => {
  const key = String(status || "").toUpperCase();
  if (key === "FREE") return "FREE";
  if (key === "PAID") return "PAID";
  if (key === "PARTIAL") return "PARTIAL";
  if (key === "DUE" || key === "UNPAID") return "UNPAID";
  return "MAAFI";
};

const FeeReportsRegister = () => {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const monthPickerRef = useRef(null);
  const [academicYear, setAcademicYear] = useState(academicYearNow);
  const [classId, setClassId] = useState("ALL");
  const [months, setMonths] = useState([]);
  const [paymentStatus, setPaymentStatus] = useState("ALL");
  const [studentProfile, setStudentProfile] = useState("ALL");
  const [activeTab, setActiveTab] = useUrlTab("tab", "transactions", ["transactions", "register", "backdue", "waived"]);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [appliedFilters, setAppliedFilters] = useState({
    academicYear,
    classId,
    month: months.length ? months.join(",") : "ALL",
    reportType: "class-month-detail",
    paymentStatus,
  });

  // ── TanStack Query: Reuse shared classes/settings caches & cache live report ──
  const classesQuery = useQuery({
    queryKey: queryKeys.classes.list(),
    staleTime: STALE_TIMES.MASTER,
    queryFn: async ({ signal }) => {
      const res = await api.get("/admin/classes", { signal });
      return res?.data?.success ? res.data.data || [] : [];
    },
  });

  const dueDateQuery = useQuery({
    queryKey: queryKeys.settings.feeDueDate(),
    staleTime: STALE_TIMES.MASTER,
    queryFn: async ({ signal }) => {
      const res = await api.get("/settings/fee-due-date", { signal });
      return res?.data?.success && Number(res.data.data) > 0
        ? Number(res.data.data)
        : null;
    },
  });

  const instituteProfileQuery = useQuery({
    queryKey: queryKeys.settings.instituteProfile(),
    staleTime: STALE_TIMES.MASTER,
    queryFn: async ({ signal }) => {
      const res = await api.get("/settings/institute-profile", { signal });
      return res?.data?.success && res.data.data ? res.data.data : null;
    },
  });

  const reportQuery = useQuery({
    queryKey: queryKeys.fees.reports(appliedFilters),
    staleTime: STALE_TIMES.ANALYTICS,
    queryFn: async ({ signal }) => {
      const response = await api.get("/fees/reports", {
        params: appliedFilters,
        signal,
      });
      if (!response.data?.success) {
        throw new Error(
          response.data?.message || "Report could not be generated",
        );
      }
      return response.data.data || null;
    },
  });

  const classes = classesQuery.data || [];
  const dueDay = dueDateQuery.data ?? null;
  const schoolProfile = useMemo(
    () => ({
      schoolName: "Sorabyte Public School",
      address: "School Campus, City, State",
      website: "www.lfesCity.in",
      logo: "/schoollogo.png",
      ...(instituteProfileQuery.data || {}),
    }),
    [instituteProfileQuery.data],
  );
  const reportData = reportQuery.data || null;
  const loading = reportQuery.isFetching;

  useEffect(() => {
    if (reportQuery.isError && !reportQuery.data) {
      addToast(
        reportQuery.error?.response?.data?.message ||
          reportQuery.error?.message ||
          "Failed to generate fee report",
        "error",
      );
    }
  }, [reportQuery.isError, reportQuery.data, reportQuery.error, addToast]);

  useEffect(() => {
    if (!monthPickerOpen) return undefined;
    const onDocClick = (e) => {
      if (monthPickerRef.current && !monthPickerRef.current.contains(e.target)) {
        setMonthPickerOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [monthPickerOpen]);

  const generateReport = useCallback(async () => {
    setMonthPickerOpen(false);
    const nextFilters = {
      academicYear,
      classId,
      month: months.length ? months.join(",") : "ALL",
      reportType: "class-month-detail",
      paymentStatus,
    };
    setActiveTab("register");
    if (JSON.stringify(nextFilters) === JSON.stringify(appliedFilters)) {
      const result = await reportQuery.refetch();
      if (result.isError) {
        addToast(
          result.error?.response?.data?.message ||
            result.error?.message ||
            "Failed to generate fee report",
          "error",
        );
      }
    } else {
      setAppliedFilters(nextFilters);
    }
  }, [academicYear, classId, months, paymentStatus, appliedFilters, reportQuery, addToast, setActiveTab]);

  const allStudents = reportData?.details || [];
  const filteredStudents = useMemo(() => {
    const query = search.trim().toLowerCase();
    return allStudents.filter((student) => {
      if (studentProfile === "FREE" && Number(student.discountPercentage) !== 100) return false;
      if (!query) return true;
      return [
        student.fullName, student.studentId, student.rollNumber,
        student.className, student.fatherName, student.parentPhone,
      ].some((value) => String(value || "").toLowerCase().includes(query));
    });
  }, [allStudents, search, studentProfile]);

  const selectedMonthNames = months.length ? months : MONTHS;
  const isAllMonthsSelected = months.length === 0;
  const transactionsByStudentId = useMemo(() => {
    const map = new Map();
    (reportData?.transactionsList || []).forEach((tx) => {
      if (!(Number(tx.transactionAmount) > 0) || !tx.receiptNumber || tx.receiptNumber === "-") return;
      const key = String(tx.studentObjId || "");
      if (!key) return;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(tx);
    });
    return map;
  }, [reportData]);

  const registerRows = useMemo(() => filteredStudents.flatMap((student) => {
    const sId = String(student.id);
    const customFees = Array.isArray(student.customFees) ? student.customFees : [];
    const settledByMaafi = ["SETTLED_MAAFI", "EXEMPTED"].includes(student.paymentStatus) && Number(student.waivedAmount || 0) > 0;
    const studentTxs = transactionsByStudentId.get(sId) || [];

    const monthlyRows = (student.monthBreakdown || [])
      .filter((month) => selectedMonthNames.includes(month.month))
      .map((month) => {
        const hasPaid = Number(month.paid || 0) > 0;
        const matchedMonthTx = hasPaid && !month.paidOn
          ? studentTxs.find((tx) => {
              const allocHit = Array.isArray(tx.allocations) && tx.allocations.some(
                (a) => a.month === month.month && (Number(a.tuitionAmount || 0) + Number(a.transportAmount || 0)) > 0
              );
              if (allocHit) return true;
              const feeMonths = Array.isArray(tx.feeMonths) && tx.feeMonths.length > 0
                ? tx.feeMonths
                : String(tx.month || "").split(",").map((m) => m.trim());
              return feeMonths.includes(month.month);
            })
          : null;
        const paidOnText = hasPaid
          ? dateLabel(month.paidOn || matchedMonthTx?.paymentDate || student.lastPaymentDate)
          : "—";
        const waiverText = Number(month.discountAmount || 0) > 0
          ? month.manualWaived
            ? `${month.waiverReason || "Month fee waived"} (${money(month.discountAmount)})`
            : `${Number(student.discountPercentage || 0) > 0 ? "Admission discount" : "Ledger exemption"} (${money(month.discountAmount)})`
          : settledByMaafi
            ? "Approved fee waiver"
            : month.status === "EXEMPTED"
              ? "Exempted"
              : "—";

        return {
          studentKey: sId,
          student: student.fullName || "—",
          father: student.fatherName || "—",
          className: student.className || "—",
          month: month.month,
          tuition: Number(month.tuitionExpected ?? Math.max(0, Number(month.expected || 0) - Number(month.transportExpected || 0))),
          transport: Number(month.transportExpected || 0),
          customFees: "—",
          totalFee: Number(month.expected || 0),
          paymentDate: paidOnText,
          received: Number(month.paid || 0),
          dueAtPresent: settledByMaafi ? 0 : Number(month.due || 0),
          duePaidLater: "—",
          waiver: waiverText,
          totalReceived: Number(month.paid || 0),
          balance: settledByMaafi ? 0 : Number(month.due || 0),
          status: settledByMaafi ? student.paymentStatus : month.status,
        };
      });

    // Map each custom fee strictly by its actual collection month (for paid slices)
    // and creation month (for unpaid balance). Never duplicate across unrelated months.
    const customRows = [];
    customFees.forEach((fee) => {
      const feeName = fee.name || "Custom Fee";
      const totalAmount = Math.max(0, Number(fee.amount || 0));
      const totalPaid = Math.max(0, Number(fee.paidAmount || 0));
      const dueAmount = Math.max(0, Number(fee.dueAmount ?? (totalAmount - totalPaid)));
      const payments = Array.isArray(fee.payments) ? fee.payments : [];
      const createdMonth = fee.createdMonth || null;
      const unmappedPaidRemainder = Math.max(0, Number(fee.unmappedPaidRemainder || 0));

      // Group paid slices by actual collection month
      const paidSlicesByMonth = new Map();
      payments.forEach((p) => {
        const colMonth = p.collectionMonth || null;
        if (!colMonth) return;
        const curr = paidSlicesByMonth.get(colMonth) || { paid: 0, latestDate: null };
        curr.paid += Math.max(0, Number(p.amount || 0));
        if (p.paymentDate && (!curr.latestDate || new Date(p.paymentDate) > new Date(curr.latestDate))) {
          curr.latestDate = p.paymentDate;
        }
        paidSlicesByMonth.set(colMonth, curr);
      });

      let dueAttached = false;
      paidSlicesByMonth.forEach((sliceInfo, colMonth) => {
        if (!selectedMonthNames.includes(colMonth)) return;
        const attachDue = dueAmount > 0 && createdMonth === colMonth;
        if (attachDue) dueAttached = true;
        const rowDue = attachDue ? dueAmount : 0;
        const rowExpected = sliceInfo.paid + rowDue;
        customRows.push({
          studentKey: sId,
          student: student.fullName || "—",
          father: student.fatherName || "—",
          className: student.className || "—",
          month: `${colMonth} (Custom)`,
          tuition: 0,
          transport: 0,
          customFees: `${feeName}: ${money(rowExpected)} (Paid ${money(sliceInfo.paid)})`,
          totalFee: rowExpected,
          paymentDate: sliceInfo.latestDate ? dateLabel(sliceInfo.latestDate) : "—",
          received: sliceInfo.paid,
          dueAtPresent: settledByMaafi ? 0 : rowDue,
          duePaidLater: "—",
          waiver: settledByMaafi ? "Approved fee waiver" : "—",
          totalReceived: sliceInfo.paid,
          balance: settledByMaafi ? 0 : rowDue,
          status: settledByMaafi ? student.paymentStatus : rowDue <= 0 ? "PAID" : "PARTIAL",
        });
      });

      // Any remaining unpaid custom fee balance belongs to its creation month (if known)
      if (dueAmount > 0 && !dueAttached) {
        if (createdMonth && selectedMonthNames.includes(createdMonth)) {
          customRows.push({
            studentKey: sId,
            student: student.fullName || "—",
            father: student.fatherName || "—",
            className: student.className || "—",
            month: `${createdMonth} (Custom)`,
            tuition: 0,
            transport: 0,
            customFees: `${feeName}: ${money(dueAmount)} (Paid ${money(0)})`,
            totalFee: dueAmount,
            paymentDate: "—",
            received: 0,
            dueAtPresent: settledByMaafi ? 0 : dueAmount,
            duePaidLater: "—",
            waiver: settledByMaafi ? "Approved fee waiver" : "—",
            totalReceived: 0,
            balance: settledByMaafi ? 0 : dueAmount,
            status: settledByMaafi ? student.paymentStatus : "UNPAID",
          });
        } else if (!createdMonth && isAllMonthsSelected) {
          customRows.push({
            studentKey: sId,
            student: student.fullName || "—",
            father: student.fatherName || "—",
            className: student.className || "—",
            month: "Custom / Unmapped",
            tuition: 0,
            transport: 0,
            customFees: `${feeName}: ${money(dueAmount)} (Paid ${money(0)})`,
            totalFee: dueAmount,
            paymentDate: "—",
            received: 0,
            dueAtPresent: settledByMaafi ? 0 : dueAmount,
            duePaidLater: "—",
            waiver: settledByMaafi ? "Approved fee waiver" : "—",
            totalReceived: 0,
            balance: settledByMaafi ? 0 : dueAmount,
            status: settledByMaafi ? student.paymentStatus : "UNPAID",
          });
        }
      }

      // Legacy custom fee payments without matched receipt date:
      // never fabricate a month; show only in All Months view so session totals reconcile.
      if (unmappedPaidRemainder > 0 && isAllMonthsSelected) {
        customRows.push({
          studentKey: sId,
          student: student.fullName || "—",
          father: student.fatherName || "—",
          className: student.className || "—",
          month: "Custom / Unmapped",
          tuition: 0,
          transport: 0,
          customFees: `${feeName}: ${money(unmappedPaidRemainder)} (Paid ${money(unmappedPaidRemainder)})`,
          totalFee: unmappedPaidRemainder,
          paymentDate: "—",
          received: unmappedPaidRemainder,
          dueAtPresent: 0,
          duePaidLater: "—",
          waiver: settledByMaafi ? "Approved fee waiver" : "—",
          totalReceived: unmappedPaidRemainder,
          balance: 0,
          status: settledByMaafi ? student.paymentStatus : "PAID",
        });
      }
    });

    return [...monthlyRows, ...customRows];
  }), [filteredStudents, selectedMonthNames, isAllMonthsSelected, transactionsByStudentId]);

  const transactions = useMemo(() => {
    const ids = new Set(filteredStudents.map((student) => String(student.id)));
    const expanded = [];

    (reportData?.transactionsList || []).forEach((tx) => {
      if (!ids.has(String(tx.studentObjId))) return;
      if (!(Number(tx.transactionAmount) > 0) || !tx.receiptNumber || tx.receiptNumber === "-") return;

      const txCustomFees = Array.isArray(tx.customFees) ? tx.customFees : [];
      const txAllocations = Array.isArray(tx.allocations) ? tx.allocations : [];
      const colMonth = tx.collectionMonth || null;

      // Case 1: Receipt has itemized allocations and/or custom fee line items.
      // Emit each category separately so combined receipts never mix fee months and collection months.
      if (txAllocations.length > 0 || txCustomFees.length > 0) {
        if (txAllocations.length > 0) {
          txAllocations.forEach((alloc) => {
            const allocAmt = Math.max(0, Number(alloc.tuitionAmount || 0) + Number(alloc.transportAmount || 0));
            if (allocAmt <= 0 || !alloc.month) return;
            expanded.push({
              ...tx,
              id: `${tx.id}-reg-${alloc.month}`,
              itemCategory: "REGULAR",
              feeMonthKey: alloc.month,
              month: alloc.month,
              transactionAmount: allocAmt,
            });
          });
        } else {
          // Legacy combined receipt: customFees recorded, regular allocations not yet recorded.
          const customTotal = txCustomFees.reduce((sum, cf) => sum + Math.max(0, Number(cf.amount || 0)), 0);
          const regRemainder = Math.max(0, Number(tx.transactionAmount || 0) - customTotal);
          const regMonths = (Array.isArray(tx.feeMonths) && tx.feeMonths.length > 0
            ? tx.feeMonths
            : String(tx.month || "").split(",").map((m) => m.trim())
          ).filter((m) => m && m.toLowerCase() !== "custom fee");
          if (regRemainder > 0) {
            expanded.push({
              ...tx,
              id: `${tx.id}-reg-legacy`,
              itemCategory: "REGULAR",
              feeMonthKey: regMonths.join(", "),
              month: regMonths.join(", ") || tx.month,
              transactionAmount: regRemainder,
              _matchMonths: regMonths,
            });
          }
        }

        txCustomFees.forEach((cf, idx) => {
          const cfAmt = Math.max(0, Number(cf.amount || 0));
          if (cfAmt <= 0) return;
          expanded.push({
            ...tx,
            id: `${tx.id}-cf-${cf.customFeeId || idx}`,
            itemCategory: "CUSTOM",
            feeMonthKey: colMonth || "",
            month: colMonth ? `${cf.name || "Custom Fee"} (Custom · ${colMonth})` : `${cf.name || "Custom Fee"} (Custom)`,
            transactionAmount: cfAmt,
          });
        });
        return;
      }

      // Case 2: Legacy receipt without item-level arrays — preserve as-is.
      const legacyMonths = String(tx.month || "").split(",").map((m) => m.trim()).filter(Boolean);
      const isCustomOnly = legacyMonths.length > 0 && legacyMonths.every((m) => m.toLowerCase() === "custom fee");
      expanded.push({
        ...tx,
        itemCategory: isCustomOnly ? "CUSTOM" : "REGULAR",
        feeMonthKey: isCustomOnly ? (colMonth || "") : tx.month,
        month: isCustomOnly && colMonth ? `Custom Fee (${colMonth})` : tx.month,
        _matchMonths: isCustomOnly ? (colMonth ? [colMonth] : []) : legacyMonths,
      });
    });

    if (!months.length) return expanded;
    return expanded.filter((item) => {
      if (item.itemCategory === "CUSTOM") {
        return Boolean(item.feeMonthKey) && months.includes(item.feeMonthKey);
      }
      const matchMonths = Array.isArray(item._matchMonths)
        ? item._matchMonths
        : [item.feeMonthKey].filter(Boolean);
      return matchMonths.some((m) => months.includes(m));
    });
  }, [reportData, filteredStudents, months]);

  const backDueRows = useMemo(() => {
    if (!dueDay) return [];
    const rows = [];
    transactions.forEach((tx) => {
      // Custom fees are collected on-demand and never qualify as late regular monthly fees.
      if (tx.itemCategory === "CUSTOM") return;
      const txMonths = Array.isArray(tx._matchMonths)
        ? tx._matchMonths
        : String(tx.feeMonthKey || tx.month || "").split(",").map((item) => item.trim()).filter(Boolean);
      if (!tx.paymentDate) return;
      const startYear = Number(String(academicYear).split("-")[0]);
      const lateMonths = txMonths.filter((month) => {
        const monthIndex = MONTHS.indexOf(month);
        if (monthIndex < 0) return false;
        const monthYear = startYear + (monthIndex >= 9 ? 1 : 0);
        const calendarMonth = (monthIndex + 3) % 12;
        const dueDate = new Date(monthYear, calendarMonth, dueDay, 23, 59, 59, 999);
        return new Date(tx.paymentDate) > dueDate;
      });
      if (lateMonths.length) rows.push({
        student: tx.fullName, className: tx.className, month: lateMonths.join(", "),
        paidOn: dateLabel(tx.paymentDate), amount: Number(tx.transactionAmount || 0),
        receipt: tx.receiptNumber || "—", mode: tx.paymentMode || "—",
      });
    });
    return rows;
  }, [transactions, academicYear, dueDay]);

  const waivedRows = useMemo(() => {
    const ledgerEntries = filteredStudents.flatMap((student) =>
      (student.monthBreakdown || [])
        .filter((month) => selectedMonthNames.includes(month.month) && Number(month.discountAmount || 0) > 0)
        .map((month) => ({
          student: student.fullName,
          className: student.className || "—",
          month: month.month,
          type: month.manualWaived
            ? "Admin monthly waiver"
            : Number(student.discountPercentage) === 100
              ? "100% admission fee waiver"
              : Number(student.discountPercentage) > 0
                ? `${Number(student.discountPercentage)}% admission discount`
                : "Exempted / concession",
          amount: Number(month.discountAmount || 0),
          reason: month.manualWaived
            ? month.waiverReason || "Admin fee waiver"
            : Number(student.discountPercentage) > 0
              ? "Admission-time fee discount"
              : "Ledger marked exempted",
          recorded: month.manualWaived && month.waivedAt
            ? dateLabel(month.waivedAt)
            : month.paidOn
              ? dateLabel(month.paidOn)
              : dateLabel(student.admissionDate),
        }))
    );
    const includedIds = new Set(filteredStudents.map((student) => String(student.id)));
    const fullWaivers = (reportData?.feeWaivers || [])
      .filter((waiver) => includedIds.has(String(waiver.studentId)))
      .map((waiver) => ({
        student: waiver.studentName,
        className: waiver.className,
        month: "Session",
        type: `${Number(waiver.percentage) || 100}% full fee waiver`,
        amount: Number(waiver.waivedAmount) || 0,
        reason: waiver.reason || "Approved full fee waiver",
        recorded: dateLabel(waiver.effectiveFrom),
      }));
    return [...ledgerEntries, ...fullWaivers];
  }, [filteredStudents, selectedMonthNames, reportData]);

  const summary = useMemo(() => {
    const studentIdSet = new Set(filteredStudents.map((student) => String(student.id)));
    const received = registerRows.reduce((sum, row) => sum + Number(row.received || 0), 0);
    const due = registerRows.reduce((sum, row) => sum + Number(row.balance || 0), 0);
    const waived = waivedRows.reduce((sum, row) => sum + Number(row.amount || 0), 0);
    const expected = received + due + waived;

    const byStudent = new Map();
    registerRows.forEach((row) => {
      const key = row.studentKey;
      const current = byStudent.get(key) || { paid: 0, due: 0 };
      current.paid += Number(row.received || 0);
      current.due += Number(row.balance || 0);
      byStudent.set(key, current);
    });

    return {
      totalStudents: studentIdSet.size,
      paidStudents: [...byStudent.values()].filter((item) => item.paid > 0 && item.due <= 0).length,
      partiallyPaidStudents: [...byStudent.values()].filter((item) => item.paid > 0 && item.due > 0).length,
      dueStudents: [...byStudent.values()].filter((item) => item.paid <= 0 && item.due > 0).length,
      totalExpected: expected,
      totalCollected: received,
      totalDue: due,
      totalWaived: waived,
    };
  }, [filteredStudents, registerRows, waivedRows]);

  const toggleMonth = (month) => setMonths((current) =>
    current.includes(month) ? current.filter((item) => item !== month) : [...MONTHS.filter((item) => current.includes(item) || item === month)]
  );

  const exportRows = useMemo(() => ({
    "Payment transactions log": transactions.map((tx, index) => [
      index + 1, tx.fullName, tx.studentId, tx.className, tx.month,
      dateLabel(tx.paymentDate), tx.transactionAmount, tx.paymentMode, tx.receiptNumber,
    ]),
    "Student fee register": registerRows.map((row) => [
      row.student, row.father, row.className, row.month, row.tuition, row.transport,
      row.customFees, row.totalFee, row.paymentDate, row.received, row.dueAtPresent,
      row.duePaidLater, row.waiver, row.totalReceived, row.balance, statusLabel(row.status),
    ]),
    "Back due collected": backDueRows.map((row) => [
      row.student, row.className, row.month, row.paidOn, row.amount, row.mode, row.receipt,
    ]),
    "Fees waived": waivedRows.map((row) => [
      row.student, row.className, row.month, row.type, row.amount, row.reason, row.recorded,
    ]),
  }), [transactions, registerRows, backDueRows, waivedRows]);

  const handleExcelExport = () => {
    const workbook = XLSX.utils.book_new();
    Object.entries(exportRows).forEach(([sheetName, rows]) => {
      const headers = {
        "Payment transactions log": ["S.No.", "Student", "Student ID", "Class", "Fee month", "Payment date", "Amount paid", "Mode", "Receipt no."],
        "Student fee register": ["Student", "Father's name", "Class", "Fee month", "Tuition", "Transport", "Custom fees", "Total fee", "Payment date", "First received", "Due at the time", "Due paid later", "Waiver", "Total received", "Balance now", "Status"],
        "Back due collected": ["Student", "Class", "Original fee month", "Received on", "Received", "Mode", "Receipt"],
        "Fees waived": ["Student", "Class", "Fee month", "Waiver type", "Waived", "Reason", "Recorded"],
      }[sheetName];
      const sheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
      XLSX.utils.book_append_sheet(workbook, sheet, sheetName.slice(0, 31));
    });
    XLSX.writeFile(workbook, `LBS-Fee-Report-${academicYear}.xlsx`);
  };

  const handlePrint = () => {
    if (!reportData) {
      addToast('Generate the fee report before printing.', 'error');
      return;
    }
    window.print();
  };

  const tabs = [
    { id: "transactions", label: "Payment transactions log", count: transactions.length, icon: ReceiptIcon },
    { id: "register", label: "Student fee register", count: registerRows.length, icon: FileText },
    { id: "backdue", label: "Back due collected", count: backDueRows.length, icon: Clock3 },
    { id: "waived", label: "Fees waived", count: waivedRows.length, icon: ShieldCheck },
  ];
  const activeClassName = classes.find((item) => item._id === classId)?.name || "All classes";
  const activeRows = activeTab === "transactions" ? transactions
    : activeTab === "register" ? registerRows
      : activeTab === "backdue" ? backDueRows : waivedRows;
  const totalPages = Math.max(1, Math.ceil(activeRows.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pageStart = activeRows.length ? (safePage - 1) * pageSize : 0;
  const pageEnd = Math.min(pageStart + pageSize, activeRows.length);
  const visibleRows = activeRows.slice(pageStart, pageEnd);

  const freeCount = useMemo(
    () => filteredStudents.filter((s) => Number(s.discountPercentage) === 100).length,
    [filteredStudents],
  );
  const activeStatusLabel =
    STATUS_OPTIONS.find((item) => item.value === paymentStatus)?.label || "All statuses";
  const activeProfileLabel =
    studentProfile === "FREE" ? "100% fee waiver" : "All students";
  const activeMonthLabel = months.length
    ? months.length <= 3
      ? months.join(", ")
      : `${months.length} months`
    : "All months";
  const activeTabTitle =
    tabs.find((item) => item.id === activeTab)?.label || "Report details";

  useEffect(() => { setCurrentPage(1); }, [activeTab, search, pageSize, reportData, months, classId, paymentStatus, studentProfile]);

  return (
    <div className="lfr-page">
      <div className="lfr-stack fee-report-screen">
        {/* 1. Report Hero Header Card */}
        <header className="lfr-head">
          <div className="lfr-head-copy">
            <div className="lfr-eyebrow">School Finance</div>
            <h1>
              Fee reports <em>&amp; statements</em>
            </h1>
            <p className="lfr-head-sub">
              Filter sessions, classes, months and payment statuses to review collections, dues and waivers.
            </p>
          </div>
          <div className="lfr-head-right print:hidden">
            <div className="lfr-ledger-art" aria-hidden="true">
              <FileText size={22} />
            </div>
            <button
              type="button"
              onClick={() => navigate("/fees")}
              className="lfr-btn lfr-btn--back"
            >
              <ArrowLeft size={15} />
              <span>Fee collection</span>
            </button>
          </div>
        </header>

        {/* 2. Report Filters Card (3-col Desktop Grid) */}
        <section className="lfr-card lfr-filters-card print:hidden">
          <div className="lfr-filters-head">
            <h2 className="lfr-filters-title">
              <Filter size={16} />
              <span>Report filters</span>
            </h2>
            <span className="lfr-filters-hint">
              Select parameters and generate updated statements
            </span>
          </div>

          <div className="lfr-filters-grid">
            <div className="lfr-field-wrap">
              <span className="lfr-field-label">Academic session</span>
              <ReportSelect
                value={academicYear}
                onChange={setAcademicYear}
                ariaLabel="Academic session"
                options={[
                  academicYearNow(),
                  ...Array.from({ length: 5 }, (_, index) => {
                    const start = Number(academicYearNow().split("-")[0]) - index - 1;
                    return `${start}-${start + 1}`;
                  }),
                ]
                  .filter((value, index, all) => all.indexOf(value) === index)
                  .map((year) => ({ value: year, label: year.replace("-", "–") }))}
              />
            </div>

            <div className="lfr-field-wrap">
              <span className="lfr-field-label">Academic class</span>
              <ReportSelect
                value={classId}
                onChange={setClassId}
                ariaLabel="Academic class"
                options={[
                  { value: "ALL", label: "All classes" },
                  ...classes.map((item) => ({ value: item._id, label: item.name })),
                ]}
              />
            </div>

            <div className="lfr-field-wrap" ref={monthPickerRef}>
              <span className="lfr-field-label">Fee month</span>
              <button
                type="button"
                aria-expanded={monthPickerOpen}
                onClick={() => setMonthPickerOpen((open) => !open)}
                className="lfr-field lfr-month-trigger"
              >
                <span className="truncate">
                  {months.length ? `${months.length} month(s) selected` : "All months"}
                </span>
                <CalendarDays size={15} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
              </button>
              {monthPickerOpen && (
                <div className="lfr-month-popover" role="group" aria-label="Select fee months">
                  <button
                    type="button"
                    onClick={() => {
                      setMonths([]);
                      setMonthPickerOpen(false);
                    }}
                    className={`lfr-month-pill lfr-month-pill--all ${months.length === 0 ? "is-selected" : ""}`}
                  >
                    All Months
                  </button>
                  {MONTHS.map((month) => (
                    <button
                      key={month}
                      type="button"
                      onClick={() => {
                        toggleMonth(month);
                        setMonthPickerOpen(false);
                      }}
                      className={`lfr-month-pill ${months.includes(month) ? "is-selected" : ""}`}
                    >
                      {month.slice(0, 3)}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="lfr-field-wrap">
              <span className="lfr-field-label">Payment status</span>
              <ReportSelect
                value={paymentStatus}
                onChange={setPaymentStatus}
                ariaLabel="Payment status"
                options={STATUS_OPTIONS}
              />
            </div>

            <div className="lfr-field-wrap">
              <span className="lfr-field-label">Student profile</span>
              <ReportSelect
                value={studentProfile}
                onChange={setStudentProfile}
                ariaLabel="Student profile"
                options={[
                  { value: "ALL", label: "All students" },
                  { value: "FREE", label: "100% fee waiver students" },
                ]}
              />
            </div>

            <div className="lfr-field-wrap">
              <span className="lfr-field-label" aria-hidden="true" style={{ visibility: "hidden" }}>
                Action
              </span>
              <button
                type="button"
                onClick={generateReport}
                disabled={loading}
                className="lfr-btn lfr-btn--primary"
                style={{ width: "100%" }}
              >
                {loading ? <RefreshCw size={15} className="animate-spin" /> : <BarChart3 size={15} />}
                <span>Generate Report</span>
              </button>
            </div>
          </div>
        </section>

        {/* 3. Summary KPI Cards (4 Count Cards + 3 Currency Cards = 12-Col Grid) */}
        {loading && !reportData ? (
          <div className="lfr-card lfr-empty">Loading live fee records…</div>
        ) : (
          <>
            <section className="lfr-kpis" aria-label="Financial summary">
              <Metric title="Total students" value={summary.totalStudents} icon={Users} tone="accent" />
              <Metric title="Paid students" value={summary.paidStudents} icon={CheckCircle2} tone="green" />
              <Metric title="Partially paid" value={summary.partiallyPaidStudents} icon={Wallet} tone="amber" />
              <Metric title="Due / pending" value={summary.dueStudents} icon={Clock3} tone="red" />
              <Metric title="Total expected" value={money(summary.totalExpected)} icon={FileText} tone="blue" isCurrency />
              <Metric title="Total due amount" value={money(summary.totalDue)} icon={IndianRupee} tone="red" isCurrency />
              <Metric title="Total waived" value={money(summary.totalWaived)} icon={BadgePercent} tone="purple" isCurrency />
            </section>

            {/* 4. Export Action Bar */}
            <section className="lfr-card lfr-export print:hidden">
              <div className="lfr-export-info">
                <span className="lfr-export-ico" aria-hidden="true">
                  <Download size={17} />
                </span>
                <div>
                  <strong>Export report</strong>
                  <span>Summary, register and transaction details</span>
                </div>
              </div>
              <div className="lfr-export-actions">
                <button type="button" onClick={handlePrint} className="lfr-btn lfr-btn--pdf">
                  <Printer size={15} />
                  <span>Print / Save PDF</span>
                </button>
                <button type="button" onClick={handleExcelExport} className="lfr-btn lfr-btn--excel">
                  <FileSpreadsheet size={15} />
                  <span>Download Excel</span>
                </button>
              </div>
            </section>

            {/* 5. Compact Grouped #filterCaption Bar + Quick Search */}
            <div className="lfr-meta-row">
              <div id="filterCaption" className="lfr-filter-caption">
                <div className="lfr-fc-group">
                  <span className="lfr-fc-item">
                    <span className="lfr-fc-k">Session</span>
                    <span className="lfr-fc-v">{academicYear.replace("-", "–")}</span>
                  </span>
                  <span className="lfr-fc-sep" aria-hidden="true" />
                  <span className="lfr-fc-item">
                    <span className="lfr-fc-k">Class</span>
                    <span className="lfr-fc-v">{activeClassName}</span>
                  </span>
                </div>
                <div className="lfr-fc-group">
                  <span className="lfr-fc-item">
                    <span className="lfr-fc-k">Month</span>
                    <span className="lfr-fc-v">{activeMonthLabel}</span>
                  </span>
                </div>
                <div className="lfr-fc-group lfr-fc-group--status">
                  <span className="lfr-fc-item">
                    <span className="lfr-fc-k">Status</span>
                    <span className="lfr-fc-v">{activeStatusLabel}</span>
                  </span>
                  <span className="lfr-fc-sep" aria-hidden="true" />
                  <span className="lfr-fc-item">
                    <span className="lfr-fc-k">Profile</span>
                    <span className="lfr-fc-v">{activeProfileLabel}</span>
                  </span>
                </div>
                <div className="lfr-fc-group lfr-fc-group--count">
                  <span className="lfr-fc-item">
                    <span className="lfr-fc-k">Free</span>
                    <span className="lfr-fc-v">{freeCount}</span>
                  </span>
                </div>
              </div>

              <div className="lfr-search-wrap print:hidden">
                <Search size={14} />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search student, roll, ID, father..."
                  className="lfr-search-input"
                  aria-label="Search fee report records"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="lfr-search-clear"
                    aria-label="Clear search"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>

            {/* 6. Attached Report Category Tabs + Data Tables */}
            <div className="lfr-tabs-shell">
              <div className="lfr-tabs" role="tablist" aria-label="Fee report tables">
                {tabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={`lfr-tab ${activeTab === tab.id ? "is-active" : ""}`}
                  >
                    <span>{tab.label}</span>
                    <span style={{ opacity: activeTab === tab.id ? 0.9 : 0.65 }}>({tab.count})</span>
                  </button>
                ))}
              </div>

              <section className="lfr-card lfr-table-card">
                <div className="lfr-table-title-row">
                  <h2>{activeTabTitle}</h2>
                  <span>
                    {activeRows.length} record{activeRows.length === 1 ? "" : "s"}
                  </span>
                </div>

                {activeTab === "transactions" && (
                  <ReportTable
                    headers={[
                      { label: "S.No." },
                      { label: "Student" },
                      { label: "Student ID" },
                      { label: "Class" },
                      { label: "Fee month" },
                      { label: "Payment date" },
                      { label: "Amount paid", num: true, kind: "paid" },
                      { label: "Mode" },
                      { label: "Receipt no." },
                    ]}
                    rows={visibleRows.map((tx, index) => [
                      pageStart + index + 1,
                      tx.fullName,
                      tx.studentId,
                      tx.className,
                      tx.month,
                      dateLabel(tx.paymentDate),
                      tx.transactionAmount,
                      tx.paymentMode,
                      tx.receiptNumber,
                    ])}
                    empty="No payment transactions match these filters."
                  />
                )}

                {activeTab === "register" && (
                  <ReportTable
                    headers={[
                      { label: "Student" },
                      { label: "Father's name" },
                      { label: "Class" },
                      { label: "Fee month" },
                      { label: "Tuition", num: true },
                      { label: "Transport", num: true },
                      { label: "Custom fees" },
                      { label: "Total fee", num: true },
                      { label: "Payment date" },
                      { label: "Received", num: true, kind: "paid" },
                      { label: "Due", num: true, kind: "due" },
                      { label: "Waiver", kind: "maafi" },
                      { label: "Balance now", num: true, kind: "due" },
                      { label: "Status", kind: "status" },
                    ]}
                    rows={visibleRows.map((row) => [
                      row.student,
                      row.father,
                      row.className,
                      row.month,
                      row.tuition,
                      row.transport,
                      row.customFees,
                      row.totalFee,
                      row.paymentDate,
                      row.received,
                      row.dueAtPresent,
                      row.waiver,
                      row.balance,
                      row.status,
                    ])}
                    empty="No fee register rows match these filters."
                  />
                )}

                {activeTab === "backdue" && (
                  <ReportTable
                    headers={[
                      { label: "Student" },
                      { label: "Class" },
                      { label: "Original fee month" },
                      { label: "Received on" },
                      { label: "Received amount", num: true, kind: "paid" },
                      { label: "Mode" },
                      { label: "Receipt" },
                    ]}
                    rows={visibleRows.map((row) => [
                      row.student,
                      row.className,
                      row.month,
                      row.paidOn,
                      row.amount,
                      row.mode,
                      row.receipt,
                    ])}
                    empty="No late / back-due receipts found for the selected filters."
                  />
                )}

                {activeTab === "waived" && (
                  <ReportTable
                    headers={[
                      { label: "Student" },
                      { label: "Class" },
                      { label: "Fee month" },
                      { label: "Waiver type", kind: "waiverType" },
                      { label: "Waived amount", num: true, kind: "maafi" },
                      { label: "Reason / source" },
                      { label: "Recorded" },
                    ]}
                    rows={visibleRows.map((row) => [
                      row.student,
                      row.className,
                      row.month,
                      row.type,
                      row.amount,
                      row.reason,
                      row.recorded,
                    ])}
                    empty="No fee waiver or exempted ledger entries found."
                  />
                )}

                <div className="lfr-pagination print:hidden">
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
                    <span>
                      {activeRows.length
                        ? `Showing ${pageStart + 1}–${pageEnd} of ${activeRows.length} records`
                        : "0 records"}
                    </span>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <span>Rows per page</span>
                      <ReportSelect
                        value={pageSize}
                        onChange={(val) => setPageSize(Number(val))}
                        ariaLabel="Rows per page"
                        compact
                        direction="up"
                        options={[25, 50, 100].map((size) => ({
                          value: size,
                          label: String(size),
                        }))}
                      />
                    </div>
                    <span>Generated {dateLabel(reportData?.metadata?.generatedAt || new Date())}</span>
                  </div>

                  <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <button
                      type="button"
                      onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                      disabled={safePage <= 1}
                      className="lfr-page-btn"
                    >
                      <ChevronLeft size={14} /> Previous
                    </button>
                    <span style={{ fontWeight: 700, minWidth: 82, textAlign: "center", color: "var(--text-primary)" }}>
                      Page {safePage} / {totalPages}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                      disabled={safePage >= totalPages}
                      className="lfr-page-btn"
                    >
                      Next <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              </section>
            </div>
          </>
        )}
      </div>
      <FeeReportPrintDocument school={schoolProfile} academicYear={academicYear} className={activeClassName} months={months.length ? months : MONTHS} generatedAt={reportData?.metadata?.generatedAt} summary={summary} activeTab={activeTab} transactions={transactions} registerRows={registerRows} backDueRows={backDueRows} waivedRows={waivedRows} />
      <style>{`@page { size: A4 landscape; margin: 12mm 10mm; } @media print { html, body, #root, #root > div { width: 100% !important; height: auto !important; min-height: 0 !important; max-height: none !important; overflow: visible !important; background: #fff !important; color: #000 !important; } #main-scroll-container, #main-scroll-container > div, .flex-1.flex.flex-col.min-w-0.overflow-hidden.relative { display: block !important; height: auto !important; min-height: 0 !important; max-height: none !important; overflow: visible !important; } body * { visibility: hidden !important; } .fee-report-print, .fee-report-print * { visibility: visible !important; } .fee-report-print { display: block !important; position: static !important; left: auto !important; top: auto !important; width: 100% !important; height: auto !important; overflow: visible !important; color: #000 !important; background: #fff !important; } .fee-print-section { display: block !important; height: auto !important; overflow: visible !important; break-inside: auto !important; page-break-inside: auto !important; } .fee-print-table { break-inside: auto !important; page-break-inside: auto !important; } .fee-print-table tbody { display: table-row-group !important; } .fee-report-screen, aside, header, nav, button, input, select { display: none !important; } .fee-print-section { break-before: page; page-break-before: always; } .fee-print-first-section { break-before: auto !important; page-break-before: auto !important; } .fee-print-table { width: 100%; border-collapse: collapse; table-layout: auto; font-size: 8px; } .fee-print-table thead { display: table-header-group; } .fee-print-table tr { break-inside: avoid; page-break-inside: avoid; } .fee-print-table th, .fee-print-table td { border: 1px solid #777; padding: 4px 5px; text-align: left; vertical-align: top; color: #000 !important; } .fee-print-table th { background: #eee !important; font-weight: 700; -webkit-print-color-adjust: exact; print-color-adjust: exact; } .fee-print-muted { color: #333 !important; } .fee-print-summary { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; } .fee-print-summary > div { border: 1px solid #777; padding: 7px; } .fee-print-no-break { break-inside: avoid; page-break-inside: avoid; } } @media screen { .fee-report-print { display: none; } }`}</style>
    </div>
  );
};

const FeeReportPrintDocument = ({ school, academicYear, className, months, generatedAt, summary, activeTab, transactions, registerRows, backDueRows, waivedRows }) => {
  const generated = dateLabel(generatedAt || new Date());
  const printTable = (headers, rows, emptyText) => (
    <table className="fee-print-table">
      <thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead>
      <tbody>{rows.length ? rows.map((row, index) => <tr key={index}>{row.map((value, cellIndex) => <td key={cellIndex}>{value ?? '—'}</td>)}</tr>) : <tr><td colSpan={headers.length}>{emptyText}</td></tr>}</tbody>
    </table>
  );
  const transactionPrintRows = transactions.map((tx, index) => [index + 1, tx.fullName, tx.studentId, tx.className, tx.month, dateLabel(tx.paymentDate), money(tx.transactionAmount), tx.paymentMode, tx.receiptNumber]);
  const registerPrintRows = registerRows.map((row, index) => [index + 1, row.student, row.father, row.className, row.month, money(row.tuition), money(row.transport), row.customFees, money(row.totalFee), row.paymentDate, money(row.received), money(row.balance), row.waiver, statusLabel(row.status)]);
  const backDuePrintRows = backDueRows.map((row, index) => [index + 1, row.student, row.className, row.month, row.paidOn, money(row.amount), row.mode, row.receipt]);
  const waivedPrintRows = waivedRows.map((row, index) => [index + 1, row.student, row.className, row.month, row.type, money(row.amount), row.reason, row.recorded]);
  return <article className="fee-report-print" aria-hidden="true">
    <div className="mb-4 flex items-center gap-4 border-b-2 border-black pb-3">
      <img src={school.logo || '/schoollogo.png'} alt="School logo" className="h-16 w-16 object-contain" />
      <div className="min-w-0 flex-1 text-center">
        <h1 className="text-xl font-black uppercase tracking-wide text-black">{school.schoolName || 'Sorabyte Public School'}</h1>
        <p className="mt-1 text-xs font-semibold text-black">{school.address || 'School Campus, City, State'}</p>
        <p className="mt-1 text-[10px] text-black">{[school.phone && `Phone: ${school.phone}`, school.email && `Email: ${school.email}`, school.website].filter(Boolean).join('  |  ')}</p>
        <p className="mt-2 text-sm font-black uppercase tracking-widest text-black">Fee Reports & Financial Statement</p>
      </div>
    </div>
    <div className="mb-3 grid grid-cols-3 gap-2 border border-black p-2 text-[10px] text-black">
      <div><b>Academic Session:</b> {academicYear.replace('-', '–')}</div><div><b>Class:</b> {className}</div><div><b>Fee Period:</b> {months.join(', ')}</div>
      <div><b>UDISE Code:</b> {school.udiseCode || '—'}</div><div><b>Registration No.:</b> {school.registrationNo || '—'}</div><div><b>Generated On:</b> {generated}</div>
      {school.affiliation && <div><b>Affiliation:</b> {school.affiliation}</div>}
      {school.principalName && <div><b>Principal:</b> {school.principalName}</div>}
      {school.directorName && <div><b>Director:</b> {school.directorName}</div>}
    </div>
    <section className="fee-print-no-break mb-4">
      <h2 className="mb-2 border-b border-black pb-1 text-sm font-black uppercase">Executive Summary</h2>
      <div className="fee-print-summary text-[10px] text-black">
        {[
          ['Total Students', summary.totalStudents], ['Paid Students', summary.paidStudents],
          ['Partially Paid', summary.partiallyPaidStudents], ['Due / Pending', summary.dueStudents],
          ['Total Expected', money(summary.totalExpected)], ['Total Collected', money(summary.totalCollected)],
          ['Total Outstanding', money(summary.totalDue)], ['Total Fee Waived', money(summary.totalWaived)],
        ].map(([label, value]) => <div key={label}><div className="font-semibold">{label}</div><strong className="mt-1 block text-sm">{value}</strong></div>)}
      </div>
    </section>
    {activeTab === "transactions" && <section className="fee-print-section fee-print-first-section mb-4">
      <h2 className="mb-2 border-b border-black pb-1 text-sm font-black uppercase">Payment Transactions Log ({transactions.length})</h2>
      {printTable(['S.No.', 'Student', 'Student ID', 'Class', 'Fee Month', 'Payment Date', 'Amount', 'Mode', 'Receipt No.'], transactionPrintRows, 'No payment transactions found.')}
    </section>}
    {activeTab === "register" && <section className="fee-print-section fee-print-first-section mb-4">
      <h2 className="mb-2 border-b border-black pb-1 text-sm font-black uppercase">Student Fee Register ({registerRows.length})</h2>
      {printTable(['S.No.', 'Student', 'Father Name', 'Class', 'Month', 'Tuition', 'Transport', 'Other Fees', 'Total Fee', 'Payment Date', 'Received', 'Balance', 'Waiver', 'Status'], registerPrintRows, 'No student fee records found.')}
    </section>}
    {activeTab === "backdue" && <section className="fee-print-section fee-print-first-section mb-4">
      <h2 className="mb-2 border-b border-black pb-1 text-sm font-black uppercase">Back Due Collected ({backDueRows.length})</h2>
      {printTable(['S.No.', 'Student', 'Class', 'Original Fee Month', 'Received On', 'Amount', 'Mode', 'Receipt'], backDuePrintRows, 'No back-due collections found.')}
    </section>}
    {activeTab === "waived" && <section className="fee-print-section fee-print-first-section mb-4">
      <h2 className="mb-2 border-b border-black pb-1 text-sm font-black uppercase">Fees Waived ({waivedRows.length})</h2>
      {printTable(['S.No.', 'Student', 'Class', 'Fee Month', 'Waiver Type', 'Waived Amount', 'Reason / Source', 'Recorded'], waivedPrintRows, 'No fee waivers found.')}
    </section>}
    <footer className="mt-8 flex justify-between gap-8 border-t border-black pt-3 text-[10px] text-black">
      <div><b>Prepared By</b><div className="mt-8 border-t border-black pt-1">Accounts Department</div></div>
      <div className="text-right"><b>Authorized Signature</b><div className="mt-8 border-t border-black pt-1">Principal / Management</div></div>
    </footer>
    <p className="mt-3 text-center text-[9px] text-black">This is a computer-generated fee statement. Please verify entries with the official school accounts records.</p>
  </article>;
};

function ReceiptIcon(props) { return <FileText {...props} />; }

const ReportSelect = ({
  value,
  onChange,
  options,
  ariaLabel,
  compact = false,
  direction = "down",
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  const active = options.find((opt) => String(opt.value) === String(value)) || options[0];

  return (
    <div ref={rootRef} className={`lfr-select ${compact ? "lfr-select--compact" : ""}`}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="lfr-select-trigger"
      >
        <span className="lfr-select-value">{active?.label ?? value}</span>
        <ChevronDown size={compact ? 13 : 15} className="lfr-select-chevron" />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className={`lfr-select-menu ${direction === "up" ? "lfr-select-menu--up" : ""}`}
        >
          {options.map((opt) => {
            const selected = String(opt.value) === String(value);
            return (
              <button
                key={String(opt.value)}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`lfr-select-option ${selected ? "is-selected" : ""}`}
              >
                <span className="lfr-select-value">{opt.label}</span>
                {selected && <Check size={13} className="lfr-select-check" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

const Metric = ({ title, value, icon: Icon, tone, isCurrency = false }) => (
  <article className={`lfr-kpi lfr-kpi--${tone}${isCurrency ? " lfr-kpi--currency" : ""}`}>
    <span className="lfr-kpi-icon" aria-hidden="true">
      <Icon size={20} />
    </span>
    <div className="lfr-kpi-copy">
      <div className="lfr-kpi-label">{title}</div>
      <div className="lfr-kpi-val" title={String(value)}>{value}</div>
    </div>
  </article>
);

const ReportTable = ({ headers, rows, empty }) => {
  if (!rows.length) return <div className="lfr-empty">{empty}</div>;
  return (
    <div className="lfr-table-wrap">
      <table className="lfr-table">
        <thead>
          <tr>
            {headers.map((header) => (
              <th key={header.label} className={header.num ? "num-head" : undefined}>
                {header.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((value, index) => {
                const col = headers[index] || {};
                if (col.kind === "status") {
                  return (
                    <td key={index}>
                      <span className="lfr-state" data-state={stateKey(value)}>
                        {statusLabel(value)}
                      </span>
                    </td>
                  );
                }
                if (col.kind === "waiverType") {
                  return (
                    <td key={index}>
                      <span className="lfr-waiver-pill">{value || "—"}</span>
                    </td>
                  );
                }
                if (col.num) {
                  const numVal = Number(value) || 0;
                  const cls = [
                    "num-cell",
                    numVal <= 0
                      ? "amt-zero"
                      : col.kind === "paid"
                        ? "amt-paid"
                        : col.kind === "due"
                          ? "amt-due"
                          : col.kind === "maafi"
                            ? "maafi-cell"
                            : "",
                  ]
                    .filter(Boolean)
                    .join(" ");
                  return (
                    <td key={index} className={cls}>
                      {col.label === "S.No." ? value : money(numVal)}
                    </td>
                  );
                }
                if (col.kind === "maafi") {
                  const hasMaafi = value && value !== "—";
                  return (
                    <td key={index} className={hasMaafi ? "maafi-cell" : undefined}>
                      {value ?? "—"}
                    </td>
                  );
                }
                return (
                  <td key={index} className={index === 0 ? "is-primary" : undefined}>
                    {value ?? "—"}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export default FeeReportsRegister;
