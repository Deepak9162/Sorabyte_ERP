import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BadgePercent, BarChart3, CalendarDays, CheckCircle2, Clock3, Download,
  FileSpreadsheet, FileText, Filter, IndianRupee, Printer, RefreshCw,
  Search, ShieldCheck, Users, Wallet, X, ChevronLeft, ChevronRight,
} from "lucide-react";
import * as XLSX from "xlsx";
import api from "../services/api";
import { STALE_TIMES, queryKeys } from "../lib/queryKeys";
import Button from "../components/ui/Button";
import { useToast } from "../context/ToastContext";
import { formatToINR } from "../utils/format";

const MONTHS = [
  "April", "May", "June", "July", "August", "September",
  "October", "November", "December", "January", "February", "March",
];
const STATUS_OPTIONS = [
  { value: "ALL", label: "All statuses" },
  { value: "PAID", label: "Paid only" },
  { value: "PARTIAL", label: "Partially paid" },
  { value: "DUE", label: "Unpaid / due" },
  { value: "SETTLED_MAAFI", label: "Settled / Maafi" },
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
  PAID: "PAID", PARTIAL: "PARTIAL", DUE: "DUE", UNPAID: "DUE",
  EXEMPTED: "MAAFI / WAIVED", SETTLED_MAAFI: "SETTLED / MAAFI", UPCOMING: "UPCOMING",
}[status] || status || "—");
const statusClass = (status) => {
  const key = String(status || "").toUpperCase();
  if (key.includes("SETTLED")) return "bg-violet-50 text-violet-800 ring-violet-200";
  if (key.includes("MAAFI") || key === "WAIVED") return "bg-violet-50 text-violet-700 ring-violet-200";
  return ({
    PAID: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    PARTIAL: "bg-amber-50 text-amber-700 ring-amber-200",
    DUE: "bg-rose-50 text-rose-700 ring-rose-200",
    UNPAID: "bg-rose-50 text-rose-700 ring-rose-200",
    EXEMPTED: "bg-violet-50 text-violet-700 ring-violet-200",
    UPCOMING: "bg-sky-50 text-sky-700 ring-sky-200",
  }[key] || "bg-slate-50 text-slate-600 ring-slate-200");
};

const FeeReportsRegister = () => {
  const { addToast } = useToast();
  const [academicYear, setAcademicYear] = useState(academicYearNow);
  const [classId, setClassId] = useState("ALL");
  const [months, setMonths] = useState([]);
  const [paymentStatus, setPaymentStatus] = useState("ALL");
  const [studentProfile, setStudentProfile] = useState("ALL");
  const [activeTab, setActiveTab] = useState("transactions");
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
      address: "Your School Campus, City, State",
      website: "www.sorabyte.in",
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

  const generateReport = useCallback(async () => {
    const nextFilters = {
      academicYear,
      classId,
      month: months.length ? months.join(",") : "ALL",
      reportType: "class-month-detail",
      paymentStatus,
    };
    setActiveTab("transactions");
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
  }, [academicYear, classId, months, paymentStatus, appliedFilters, reportQuery, addToast]);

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
  const registerRows = useMemo(() => filteredStudents.flatMap((student) => {
    const customFees = Array.isArray(student.customFees) ? student.customFees : [];
    const customTotal = customFees.reduce((sum, fee) => sum + Number(fee.amount || 0), 0);
    const customPaid = customFees.reduce((sum, fee) => sum + Number(fee.paidAmount || 0), 0);
    const settledByMaafi = ["SETTLED_MAAFI", "EXEMPTED"].includes(student.paymentStatus) && Number(student.waivedAmount || 0) > 0;
    const monthlyRows = (student.monthBreakdown || [])
      .filter((month) => selectedMonthNames.includes(month.month))
      .map((month) => ({
        student: student.fullName || "—",
        father: student.fatherName || "—",
        className: student.className || "—",
        month: month.month,
        tuition: Number(month.tuitionExpected ?? Math.max(0, Number(month.expected || 0) - Number(month.transportExpected || 0))),
        transport: Number(month.transportExpected || 0),
        customFees: "—",
        totalFee: Number(month.expected || 0),
        paymentDate: dateLabel(month.paidOn || student.lastPaymentDate),
        received: Number(month.paid || 0),
        dueAtPresent: settledByMaafi ? 0 : Number(month.due || 0),
        duePaidLater: "—",
        waiver: Number(month.discountAmount || 0) > 0 ? `${Number(student.discountPercentage || 0) > 0 ? "Admission discount" : "Fee maafi / ledger exemption"} ${money(month.discountAmount)}` : settledByMaafi ? "Approved / recorded fee maafi" : month.status === "EXEMPTED" ? "Exempted" : "—",
        totalReceived: Number(month.paid || 0),
        balance: settledByMaafi ? 0 : Number(month.due || 0),
        status: settledByMaafi ? student.paymentStatus : month.status,
      }));
    const customDue = Math.max(0, customTotal - customPaid);
    const customRows = customFees.length ? [{
      student: student.fullName || "—",
      father: student.fatherName || "—",
      className: student.className || "—",
      month: "Custom / Other",
      tuition: 0,
      transport: 0,
      customFees: customFees.map((fee) => `${fee.name}: ${money(fee.amount)} (Paid ${money(fee.paidAmount)})`).join(" · "),
      totalFee: customTotal,
      paymentDate: "—",
      received: customPaid,
      dueAtPresent: settledByMaafi ? 0 : customDue,
      duePaidLater: "—",
      waiver: settledByMaafi ? "Approved / recorded fee maafi" : "—",
      totalReceived: customPaid,
      balance: settledByMaafi ? 0 : customDue,
      status: settledByMaafi ? student.paymentStatus : customDue <= 0 ? "PAID" : customPaid > 0 ? "PARTIAL" : "UNPAID",
    }] : [];
    return [...monthlyRows, ...customRows];
  }), [filteredStudents, selectedMonthNames, paymentStatus]);

  const transactions = useMemo(() => {
    const ids = new Set(filteredStudents.map((student) => String(student.id)));
    return (reportData?.transactionsList || []).filter((tx) => {
      if (!ids.has(String(tx.studentObjId))) return false;
      if (!(Number(tx.transactionAmount) > 0) || !tx.receiptNumber || tx.receiptNumber === "-") return false;
      if (!months.length) return true;
      const txMonths = String(tx.month || "").split(",").map((item) => item.trim());
      return txMonths.some((month) => months.includes(month));
    });
  }, [reportData, filteredStudents, months]);

  const backDueRows = useMemo(() => {
    if (!dueDay) return [];
    const rows = [];
    transactions.forEach((tx) => {
      const txMonths = String(tx.month || "").split(",").map((item) => item.trim()).filter(Boolean);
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
    const ledgerEntries = filteredStudents.flatMap((student) => {
    const entries = (student.monthBreakdown || []).filter((month) =>
      selectedMonthNames.includes(month.month) &&
      Number(month.discountAmount || 0) > 0
    ).map((month) => ({
      student: student.fullName, className: student.className || "—",
      month: month.month,
      type: Number(student.discountPercentage) === 100 ? "100% admission fee waiver" : "Exempted / concession",
      amount: Number(month.discountAmount || 0),
      reason: Number(student.discountPercentage) === 100 ? "Admission-time fee discount" : "Ledger marked exempted",
      recorded: "—",
    }));
    return entries;
    });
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
    const studentIds = new Set(filteredStudents.map((student) => student.fullName));
    const received = registerRows.reduce((sum, row) => sum + row.received, 0);
    const due = registerRows.reduce((sum, row) => sum + row.balance, 0);
    const waived = waivedRows.reduce((sum, row) => sum + row.amount, 0);
    const expected = received + due + waived;
    const byStudent = new Map();
    registerRows.forEach((row) => {
      const current = byStudent.get(row.student) || { paid: 0, due: 0 };
      current.paid += row.received;
      current.due += row.balance;
      byStudent.set(row.student, current);
    });
    filteredStudents.forEach((student) => {
      const current = byStudent.get(student.fullName) || { paid: 0, due: 0 };
      (student.customFees || []).forEach((fee) => {
        current.paid += Number(fee.paidAmount || 0);
        current.due += Math.max(0, Number(fee.amount || 0) - Number(fee.paidAmount || 0));
      });
      byStudent.set(student.fullName, current);
    });
    return {
      totalStudents: studentIds.size,
      paidStudents: [...byStudent.values()].filter((item) => item.paid > 0 && item.due <= 0).length,
      partiallyPaidStudents: [...byStudent.values()].filter((item) => item.paid > 0 && item.due > 0).length,
      dueStudents: [...byStudent.values()].filter((item) => item.paid <= 0 && item.due > 0).length,
      totalExpected: expected,
      totalCollected: received,
      totalDue: due,
      totalWaived: waived,
    };
  }, [registerRows, waivedRows]);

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

  useEffect(() => { setCurrentPage(1); }, [activeTab, search, pageSize, reportData, months, classId, paymentStatus, studentProfile]);

  return (
    <div className="pb-8">
      <div className="space-y-5 fee-report-screen">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-1 flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.16em] text-orange-600">
            <BarChart3 size={14} /> Finance · Reports & analytics
          </div>
          <h1 className="text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">Fee reports & statements</h1>
          <p className="mt-1 text-sm text-slate-500">Live fee register, payment receipts, outstanding balances and fee concessions.</p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button onClick={handlePrint} variant="secondary" className="!border-slate-200 !bg-white !text-slate-700">
            <Printer size={15} className="mr-2" /> Print / Save PDF
          </Button>
          <Button onClick={handleExcelExport} className="!bg-orange-600 hover:!bg-orange-700">
            <FileSpreadsheet size={15} className="mr-2" /> Download Excel
          </Button>
        </div>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 print:hidden">
        <div className="mb-4 flex items-center gap-2 text-sm font-extrabold text-slate-800">
          <Filter size={16} className="text-orange-600" /> Report filters
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6">
          <label className="text-xs font-bold text-slate-600">
            Academic session
            <select value={academicYear} onChange={(event) => setAcademicYear(event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100">
              {[academicYearNow(), ...Array.from({ length: 5 }, (_, index) => {
                const start = Number(academicYearNow().split("-")[0]) - index - 1;
                return `${start}-${start + 1}`;
              })].filter((value, index, all) => all.indexOf(value) === index).map((year) => <option key={year} value={year}>{year.replace("-", "–")}</option>)}
            </select>
          </label>
          <label className="text-xs font-bold text-slate-600">
            Academic class
            <select value={classId} onChange={(event) => setClassId(event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100">
              <option value="ALL">All classes</option>
              {classes.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}
            </select>
          </label>
          <div className="relative text-xs font-bold text-slate-600">
            Fee month
            <button type="button" onClick={() => setMonthPickerOpen((open) => !open)} className="mt-1.5 flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-left text-sm font-semibold text-slate-800">
              <span className="truncate">{months.length ? `${months.length} month(s) selected` : "All months"}</span>
              <CalendarDays size={15} className="shrink-0 text-slate-400" />
            </button>
            {monthPickerOpen && <div className="absolute left-0 top-full z-30 mt-2 max-h-64 w-full min-w-[220px] overflow-auto rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
              <button type="button" onClick={() => setMonths([])} className="mb-1 w-full rounded-lg px-2 py-2 text-left text-xs font-bold text-orange-700 hover:bg-orange-50">All months</button>
              {MONTHS.map((month) => <label key={month} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                <input type="checkbox" checked={months.includes(month)} onChange={() => toggleMonth(month)} className="accent-orange-600" /> {month}
              </label>)}
            </div>}
          </div>
          <label className="text-xs font-bold text-slate-600">
            Payment status
            <select value={paymentStatus} onChange={(event) => setPaymentStatus(event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100">
              {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label className="text-xs font-bold text-slate-600">
            Student profile
            <select value={studentProfile} onChange={(event) => setStudentProfile(event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100">
              <option value="ALL">All students</option>
              <option value="FREE">100% fee waiver students</option>
            </select>
          </label>
          <div className="flex items-end">
            <Button onClick={generateReport} disabled={loading} className="w-full !bg-orange-600 hover:!bg-orange-700">
              {loading ? <RefreshCw size={15} className="mr-2 animate-spin" /> : <BarChart3 size={15} className="mr-2" />}
              Generate report
            </Button>
          </div>
        </div>
      </section>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-xs font-semibold text-slate-500">
          {academicYear.replace("-", "–")} <span className="mx-1 text-slate-300">·</span> {activeClassName}
          <span className="mx-1 text-slate-300">·</span> {months.length ? months.join(", ") : "All months"}
          <span className="mx-1 text-slate-300">·</span> {STATUS_OPTIONS.find((item) => item.value === paymentStatus)?.label}
        </div>
        <div className="relative w-full sm:max-w-xs print:hidden">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search student, roll, ID, father..." className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-9 text-xs outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100" />
          {search && <button type="button" onClick={() => setSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"><X size={14} /></button>}
        </div>
      </div>

      {loading && !reportData ? <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm font-semibold text-slate-500">Loading live fee records…</div> : <>
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-7">
          <Metric title="Total students" value={summary.totalStudents} icon={Users} tone="slate" />
          <Metric title="Paid students" value={summary.paidStudents} icon={CheckCircle2} tone="green" />
          <Metric title="Partially paid" value={summary.partiallyPaidStudents} icon={Wallet} tone="amber" />
          <Metric title="Due / pending" value={summary.dueStudents} icon={Clock3} tone="rose" />
          <Metric title="Total expected" value={money(summary.totalExpected)} icon={FileText} tone="blue" />
          <Metric title="Total due amount" value={money(summary.totalDue)} icon={IndianRupee} tone="rose" />
          <Metric title="Total maafi" value={money(summary.totalWaived)} icon={BadgePercent} tone="violet" />
        </section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">Fee report details</h2>
              <p className="mt-0.5 text-[11px] text-slate-500">Generated from Sorabyte ERP student records, fee ledgers and payment receipts.</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {tabs.map((tab) => <button key={tab.id} type="button" onClick={() => setActiveTab(tab.id)} className={`rounded-lg px-3 py-2 text-[11px] font-extrabold transition ${activeTab === tab.id ? "bg-orange-600 text-white shadow-sm" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
                {tab.label} <span className={activeTab === tab.id ? "ml-1 text-orange-100" : "ml-1 text-slate-400"}>({tab.count})</span>
              </button>)}
            </div>
          </div>
          <div className="overflow-x-auto">
            {activeTab === "transactions" && <ReportTable headers={["S.No.", "Student", "Student ID", "Class", "Fee month", "Payment date", "Amount paid", "Mode", "Receipt no."]} rows={visibleRows.map((tx, index) => [pageStart + index + 1, tx.fullName, tx.studentId, tx.className, tx.month, dateLabel(tx.paymentDate), money(tx.transactionAmount), tx.paymentMode, tx.receiptNumber])} empty="No payment transactions match these filters." />}
            {activeTab === "register" && <ReportTable headers={["Student", "Father's name", "Class", "Fee month", "Tuition", "Transport", "Custom fees", "Total fee", "Payment date", "Received", "Due", "Waiver", "Balance now", "Status"]} rows={visibleRows.map((row) => [row.student, row.father, row.className, row.month, money(row.tuition), money(row.transport), row.customFees, money(row.totalFee), row.paymentDate, money(row.received), money(row.dueAtPresent), row.waiver, money(row.balance), statusLabel(row.status)])} statusColumn={13} empty="No fee register rows match these filters." />}
            {activeTab === "backdue" && <ReportTable headers={["Student", "Class", "Original fee month", "Received on", "Received amount", "Mode", "Receipt"]} rows={visibleRows.map((row) => [row.student, row.className, row.month, row.paidOn, money(row.amount), row.mode, row.receipt])} empty="No late / back-due receipts found for the selected filters." />}
            {activeTab === "waived" && <ReportTable headers={["Student", "Class", "Fee month", "Maafi type", "Waived amount", "Reason / source", "Recorded"]} rows={visibleRows.map((row) => [row.student, row.className, row.month, row.type, money(row.amount), row.reason, row.recorded])} empty="No fee waiver or exempted ledger entries found." />}
          </div>
          <div className="flex flex-col gap-3 border-t border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between print:hidden">
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-500">
              <span>{activeRows.length ? `Showing ${pageStart + 1}–${pageEnd} of ${activeRows.length} records` : "0 records"}</span>
              <label className="flex items-center gap-2">Rows per page
                <select value={pageSize} onChange={(event) => setPageSize(Number(event.target.value))} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-orange-400">
                  {[25, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
                </select>
              </label>
              <span className="hidden sm:inline">Generated {dateLabel(reportData?.metadata?.generatedAt || new Date())}</span>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button type="button" onClick={() => setCurrentPage((page) => Math.max(1, page - 1))} disabled={safePage <= 1} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"><ChevronLeft size={14} /> Previous</button>
              <span className="min-w-[86px] text-center text-xs font-extrabold text-slate-700">Page {safePage} / {totalPages}</span>
              <button type="button" onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))} disabled={safePage >= totalPages} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">Next <ChevronRight size={14} /></button>
            </div>
          </div>
        </section>
      </>}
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
        <p className="mt-1 text-xs font-semibold text-black">{school.address || 'Your School Campus, City, State'}</p>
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
      {printTable(['S.No.', 'Student', 'Father Name', 'Class', 'Month', 'Tuition', 'Transport', 'Other Fees', 'Total Fee', 'Payment Date', 'Received', 'Balance', 'Waiver / Maafi', 'Status'], registerPrintRows, 'No student fee records found.')}
    </section>}
    {activeTab === "backdue" && <section className="fee-print-section fee-print-first-section mb-4">
      <h2 className="mb-2 border-b border-black pb-1 text-sm font-black uppercase">Back Due Collected ({backDueRows.length})</h2>
      {printTable(['S.No.', 'Student', 'Class', 'Original Fee Month', 'Received On', 'Amount', 'Mode', 'Receipt'], backDuePrintRows, 'No back-due collections found.')}
    </section>}
    {activeTab === "waived" && <section className="fee-print-section fee-print-first-section mb-4">
      <h2 className="mb-2 border-b border-black pb-1 text-sm font-black uppercase">Fees Waived / Maafi ({waivedRows.length})</h2>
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

const Metric = ({ title, value, icon: Icon, tone }) => {
  const tones = {
    slate: "bg-slate-50 text-slate-600",
    green: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-700",
    rose: "bg-rose-50 text-rose-700",
    blue: "bg-sky-50 text-sky-700",
    violet: "bg-violet-50 text-violet-700",
  };
  return <article className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
    <div className="flex items-center justify-between gap-2">
      <span className="truncate text-[10px] font-extrabold uppercase tracking-wide text-slate-500">{title}</span>
      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl ${tones[tone]}`}><Icon size={16} /></span>
    </div>
    <div className="mt-2 break-words text-lg font-black tracking-tight text-slate-900 sm:text-xl">{value}</div>
  </article>;
};

const ReportTable = ({ headers, rows, empty, statusColumn }) => {
  if (!rows.length) return <div className="p-10 text-center text-sm font-semibold text-slate-400">{empty}</div>;
  return <table className="min-w-[1050px] w-full border-collapse text-left text-[11px]">
    <thead className="bg-slate-50 text-[9px] font-black uppercase tracking-wider text-slate-500">
      <tr>{headers.map((header) => <th key={header} className="whitespace-nowrap border-b border-slate-200 px-3 py-3">{header}</th>)}</tr>
    </thead>
    <tbody>{rows.map((row, rowIndex) => <tr key={rowIndex} className="transition hover:bg-orange-50/30">
      {row.map((value, index) => <td key={index} className="max-w-[260px] border-b border-slate-100 px-3 py-3 align-top text-slate-600">
        {statusColumn === index ? <span className={`inline-flex rounded-full px-2 py-1 text-[9px] font-black ring-1 ring-inset ${statusClass(String(value).toUpperCase() === "WAIVED" ? "EXEMPTED" : String(value).toUpperCase())}`}>{value}</span> : <span className={index === 0 ? "font-extrabold text-slate-800" : ""}>{value ?? "—"}</span>}
      </td>)}
    </tr>)}</tbody>
  </table>;
};

export default FeeReportsRegister;
