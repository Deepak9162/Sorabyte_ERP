import React, { useEffect, useImperativeHandle, forwardRef, useRef, useState } from "react";
import {
  Printer,
  Download,
  CheckCircle2,
  Receipt as ReceiptIcon,
  ShieldCheck,
  MapPin,
  Phone,
  Globe,
  Mail,
  User,
  Calendar,
  Hash,
  CreditCard,
  BookOpen,
} from "lucide-react";
import Button from "./Button";
import { cn } from "../../utils/cn";
import { formatToINR } from "../../utils/format";
import { useToast } from "../../context/ToastContext";
import api from "../../services/api";
import SchoolLogo from "./SchoolLogo";
import html2canvas from "html2canvas-pro";
import { jsPDF } from "jspdf";

const ReceiptPreview = forwardRef(({ transaction, student, className }, ref) => {
  const { addToast } = useToast();
  const [verifyQrDataUrl, setVerifyQrDataUrl] = useState("");
  const [qrLoading, setQrLoading] = useState(false);
  const qrPromiseRef = useRef(Promise.resolve());

  const qrLookupId = transaction?._id || transaction?.mongoId || transaction?.receiptNumber || "";

  useEffect(() => {
    if (!qrLookupId) {
      setVerifyQrDataUrl("");
      setQrLoading(false);
      qrPromiseRef.current = Promise.resolve();
      return undefined;
    }

    let cancelled = false;
    setQrLoading(true);
    setVerifyQrDataUrl("");

    const promise = api
      .get(`/fees/receipt/${encodeURIComponent(String(qrLookupId))}/verify-qr`)
      .then((res) => {
        if (cancelled) return;
        const dataUrl = res?.data?.data?.qrDataUrl || "";
        if (dataUrl) setVerifyQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setVerifyQrDataUrl("");
      })
      .finally(() => {
        if (!cancelled) setQrLoading(false);
      });

    qrPromiseRef.current = promise;
    return () => {
      cancelled = true;
    };
  }, [qrLookupId]);

  if (!transaction) return null;

  // Robust field mappings to support all backend/frontend schema variations
  const receiptNo =
    transaction.receiptNumber || transaction.id || transaction._id || "N/A";
  const session = transaction.academicYear || "2026 - 2027";
  const rawDate =
    transaction.paymentDate ||
    transaction.createdAt ||
    transaction.date ||
    new Date();
  const formattedDate = new Date(rawDate).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  const paymentStatus = (transaction.status || "SUCCESS").toUpperCase();
  const paymentMode = (
    transaction.paymentMode ||
    transaction.mode ||
    "CASH"
  ).toUpperCase();

  const studentName =
    student?.name ||
    student?.fullName ||
    transaction.studentName ||
    (transaction.student &&
      (transaction.student.fullName || transaction.student.name)) ||
    transaction.name ||
    "N/A";

  const rollNumber =
    student?.rollNumber ||
    student?.roll ||
    transaction.roll ||
    transaction.rollNumber ||
    (transaction.student &&
      (transaction.student.rollNumber || transaction.student.roll)) ||
    "N/A";

  const admissionNo =
    student?.studentId ||
    student?.admissionNumber ||
    transaction.studentId ||
    transaction.admissionNumber ||
    (transaction.student &&
      (transaction.student.studentId || transaction.student.admissionNumber)) ||
    (rollNumber !== "N/A" ? `LFES-${rollNumber}` : "N/A");

  const fatherName =
    student?.fatherName ||
    transaction.fatherName ||
    (transaction.student && transaction.student.fatherName) ||
    "N/A";

  const classNameVal =
    student?.class ||
    transaction.class ||
    transaction.className ||
    (transaction.student &&
      (transaction.student.class?.name || transaction.student.class)) ||
    "N/A";

  const section =
    student?.section ||
    transaction.section ||
    (transaction.student && transaction.student.section) ||
    "A";

  const mobile =
    student?.phone ||
    student?.mobile ||
    transaction.phone ||
    transaction.mobile ||
    (transaction.student &&
      (transaction.student.phone || transaction.student.mobile)) ||
    "N/A";

  const aadharNo =
    student?.aadhar ||
    student?.aadharNumber ||
    transaction.aadhar ||
    transaction.aadharNumber ||
    (transaction.student &&
      (transaction.student.aadhar || transaction.student.aadharNumber)) ||
    "N/A";

  // ── Shared PDF generator (used by both Print and Download) ──
  // scale=2 + JPEG for fast print, scale=3 + PNG for high-quality download
  const generatePDF = async ({ scale = 2, format = "JPEG", quality = 0.85 } = {}) => {
    const element = document.getElementById("receipt-content");
    if (!element) {
      addToast("Receipt element not found", "error");
      return null;
    }

    // Save original styles
    const originalWidth = element.style.width;
    const originalMaxWidth = element.style.maxWidth;
    const originalBoxShadow = element.style.boxShadow;
    const originalBorder = element.style.border;
    const originalBorderRadius = element.style.borderRadius;

    try {
      // Wait briefly for the real server-signed verification QR PNG to render before capture
      await Promise.race([
        qrPromiseRef.current,
        new Promise((resolve) => setTimeout(resolve, 2500)),
      ]);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

      // Force standard A4 print dimensions and clear card decorations
      element.style.width = "794px";
      element.style.maxWidth = "none";
      element.style.boxShadow = "none";
      element.style.border = "none";
      element.style.borderRadius = "0px";

      const canvas = await html2canvas(element, {
        scale,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false,
        allowTaint: true,
        windowWidth: 1024,
        onclone: (clonedDoc) => {
          clonedDoc.documentElement.setAttribute("data-theme", "light");
          clonedDoc.documentElement.classList.remove("dark");
        },
      });

      const imgData = format === "JPEG"
        ? canvas.toDataURL("image/jpeg", quality)
        : canvas.toDataURL("image/png");

      const pdf = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
      });

      const imgWidth = 210;
      const imgHeight = (canvas.height * imgWidth) / canvas.width;

      pdf.addImage(imgData, format, 0, 0, imgWidth, imgHeight);

      return pdf;
    } catch (error) {
      console.error("PDF generation failed:", error);
      return null;
    } finally {
      element.style.width = originalWidth;
      element.style.maxWidth = originalMaxWidth;
      element.style.boxShadow = originalBoxShadow;
      element.style.border = originalBorder;
      element.style.borderRadius = originalBorderRadius;
    }
  };

  // ── Shared PDF Blob / File generator (used by WhatsApp Web Share API) ──
  const buildSafeFileName = (customFileName) => {
    if (customFileName) {
      const cleaned = String(customFileName).replace(/[<>:"/\\|?*]+/g, "-").trim();
      if (cleaned) return cleaned.toLowerCase().endsWith(".pdf") ? cleaned : `${cleaned}.pdf`;
    }
    const rawReceipt = String(receiptNo || "").trim();
    if (rawReceipt && rawReceipt !== "N/A") {
      const cleanedReceipt = rawReceipt.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
      if (cleanedReceipt) {
        return cleanedReceipt.toLowerCase().startsWith("receipt-")
          ? `${cleanedReceipt}.pdf`
          : `Receipt-${cleanedReceipt}.pdf`;
      }
    }
    const cleanedName = String(studentName || "Student")
      .replace(/[^a-zA-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
    return `Receipt-${cleanedName || "Student"}.pdf`;
  };

  const getReceiptPdfFile = async (customFileName) => {
    const fileName = buildSafeFileName(customFileName);
    let blob = null;

    // Fast, crisp client-side PDF generation (scale=2 JPEG stays well inside mobile share limits)
    const pdf = await generatePDF({ scale: 2, format: "JPEG", quality: 0.92 });
    if (pdf) {
      blob = pdf.output("blob");
    }

    // Fallback to existing server-side free PDF endpoint if client-side canvas fails
    if (!blob || blob.size === 0) {
      try {
        const downloadId =
          transaction._id || transaction.mongoId || transaction.id;
        if (downloadId) {
          const res = await api.get(`/fees/receipt/${downloadId}`, {
            responseType: "blob",
          });
          if (res?.data && res.data.size > 0) {
            blob = new Blob([res.data], { type: "application/pdf" });
          }
        }
      } catch (srvError) {
        console.error("Server-side PDF fallback failed:", srvError);
      }
    }

    if (!blob || blob.size === 0) {
      return null;
    }

    const file =
      typeof File === "function"
        ? new File([blob], fileName, { type: "application/pdf" })
        : null;

    return { file, blob, fileName };
  };

  // Expose handlePrint, handleDownload, and getReceiptPdfFile to parent via ref
  useImperativeHandle(ref, () => ({
    handlePrint,
    handleDownload,
    getReceiptPdfFile,
  }));

  // ── Print Receipt: Generate PDF → open in hidden iframe → trigger print ──
  const handlePrint = async () => {
    addToast("Generating receipt for printing...", "info");

    const pdf = await generatePDF({ scale: 2, format: "JPEG", quality: 0.8 });
    if (!pdf) {
      addToast("Failed to generate receipt PDF for printing", "error");
      return;
    }

    try {
      // Get PDF as blob URL
      const pdfBlob = pdf.output("blob");
      const pdfUrl = URL.createObjectURL(pdfBlob);

      // Remove any previous print iframe
      const existingFrame = document.getElementById("receipt-print-iframe");
      if (existingFrame) existingFrame.remove();

      // Create hidden iframe to hold the PDF
      const iframe = document.createElement("iframe");
      iframe.id = "receipt-print-iframe";
      iframe.style.position = "fixed";
      iframe.style.top = "-10000px";
      iframe.style.left = "-10000px";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "none";
      document.body.appendChild(iframe);

      iframe.src = pdfUrl;

      iframe.onload = () => {
        try {
          iframe.contentWindow.focus();
          iframe.contentWindow.print();
        } catch (e) {
          // If iframe print fails (cross-origin), open PDF in new tab for printing
          console.warn("Iframe print failed, opening PDF in new tab:", e);
          const printWindow = window.open(pdfUrl, "_blank");
          if (printWindow) {
            printWindow.addEventListener("load", () => {
              printWindow.print();
            });
          }
        }

        // Cleanup after a delay
        setTimeout(() => {
          iframe.remove();
          URL.revokeObjectURL(pdfUrl);
        }, 60000); // Keep alive for 60s for printing to complete
      };
    } catch (error) {
      console.error("Print via PDF failed:", error);
      addToast("Print failed, please use Download PDF instead", "error");
    }
  };

  // ── Download PDF: Generate PDF → save as file ──
  const handleDownload = async () => {
    addToast("Generating your high-resolution receipt PDF...", "info");

    const pdf = await generatePDF({ scale: 3, format: "PNG" });
    if (pdf) {
      pdf.save(`receipt_${studentName.replace(/\s+/g, "_")}.pdf`);
      addToast("Receipt PDF downloaded successfully!", "success");
      return;
    }

    // Fallback to server download if client-side fails
    try {
      const downloadId =
        transaction._id || transaction.mongoId || transaction.id;
      const res = await api.get(`/fees/receipt/${downloadId}`, {
        responseType: "blob",
      });
      const blob = new Blob([res.data], { type: "application/pdf" });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute(
        "download",
        `receipt_${studentName.replace(/\s+/g, "_")}.pdf`,
      );
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      addToast("Receipt downloaded successfully (server copy)", "success");
    } catch (srvError) {
      console.error("Server-side fallback also failed:", srvError);
      addToast("Failed to download receipt", "error");
    }
  };

  const totalAmount = transaction.amount || 0;
  const transportPaid = transaction.transportAmount || 0;
  const customFeesPaid = Array.isArray(transaction.customFees) ? transaction.customFees : [];
  const customFeesTotalPaid = customFeesPaid.reduce((acc, cf) => acc + (cf.amount || 0), 0);
  const tuitionPaid = Math.max(0, totalAmount - transportPaid - customFeesTotalPaid);
  const monthsPaid = Array.isArray(transaction.month)
    ? transaction.month.join(", ")
    : transaction.month || "Current Month";

  // Number to Words Converter (INR)
  const numberToWords = (num) => {
    const ones = [
      "",
      "One",
      "Two",
      "Three",
      "Four",
      "Five",
      "Six",
      "Seven",
      "Eight",
      "Nine",
      "Ten",
      "Eleven",
      "Twelve",
      "Thirteen",
      "Fourteen",
      "Fifteen",
      "Sixteen",
      "Seventeen",
      "Eighteen",
      "Nineteen",
    ];
    const tens = [
      "",
      "",
      "Twenty",
      "Thirty",
      "Forty",
      "Fifty",
      "Sixty",
      "Seventy",
      "Eighty",
      "Ninety",
    ];

    if (num === 0) return "Zero";

    const convert = (n) => {
      if (n < 20) return ones[n];
      if (n < 100)
        return (
          tens[Math.floor(n / 10)] + (n % 10 !== 0 ? " " + ones[n % 10] : "")
        );
      if (n < 1000)
        return (
          ones[Math.floor(n / 100)] +
          " Hundred" +
          (n % 100 !== 0 ? " " + convert(n % 100) : "")
        );
      if (n < 100000)
        return (
          convert(Math.floor(n / 1000)) +
          " Thousand" +
          (n % 1000 !== 0 ? " " + convert(n % 1000) : "")
        );
      if (n < 10000000)
        return (
          convert(Math.floor(n / 100000)) +
          " Lakh" +
          (n % 100000 !== 0 ? " " + convert(n % 100000) : "")
        );
      return "";
    };

    return convert(num) + " Rupees Only";
  };

  const qrCodeUrl = verifyQrDataUrl;

  return (
    <div className={cn("space-y-4 w-full mx-auto", className)}>
      {/* Success Decoration */}
      <div className="flex flex-col items-center text-center space-y-2 mb-4 md:hidden">
        <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center shadow-inner">
          <CheckCircle2 size={24} />
        </div>
        <h4 className="text-base font-black text-gray-900">
          Payment Processed
        </h4>
        <p className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">
          Receipt #{receiptNo}
        </p>
      </div>

      {/* The Printable A4 Receipt Container */}
      <div
        id="receipt-content"
        className="bg-white border border-gray-200 rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 md:p-8 space-y-4 sm:space-y-5 relative overflow-hidden shadow-md print:border-none print:shadow-none print:p-0 print:m-0 print:rounded-none"
      >
        {/* Anti-fraud background watermark */}
        <div className="absolute inset-0 flex items-center justify-center opacity-[0.02] pointer-events-none select-none rotate-12 overflow-hidden">
          <ShieldCheck size={420} className="max-w-full" />
        </div>

        {/* 1. Header Section */}
        <div className="flex flex-col sm:flex-row justify-between items-start border-b-2 border-gray-150 pb-4 gap-3 relative">
          <div className="flex items-center gap-3 min-w-0">
            <SchoolLogo className="w-11 h-11 sm:w-14 sm:h-14 md:w-16 md:h-16 shrink-0" />
            <div className="min-w-0">
              <h1 className="text-[13px] sm:text-base md:text-xl font-black text-indigo-900 tracking-tight leading-tight break-words">
                SORABYTE PUBLIC SCHOOL
              </h1>
              <p className="text-[10px] md:text-xs font-bold text-gray-500 mt-0.5 leading-snug">
                School Campus, City, State
              </p>
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[9px] md:text-[10px] font-black text-orange-500 uppercase tracking-wider mt-1">
                <span className="flex items-center gap-1">
                  <Globe size={10} /> www.sorabyte.in
                </span>
                <span className="flex items-center gap-1">
                  <Phone size={10} /> +91 00000 00000
                </span>
              </div>
            </div>
          </div>
          <div className="text-left sm:text-right shrink-0 flex flex-row sm:flex-col items-center sm:items-end justify-between w-full sm:w-auto gap-2">
            <div className="inline-block px-3 py-1 bg-orange-50 text-orange-600 rounded-full text-[9px] md:text-xs font-black uppercase tracking-widest border border-orange-100 whitespace-nowrap">
              Fee Collection Receipt
            </div>
            <p className="text-[9px] md:text-[10px] font-black text-gray-400 uppercase tracking-wider whitespace-nowrap">
              Session: <span className="text-gray-900">{session}</span>
            </p>
          </div>
        </div>

        {/* 2. Receipt Information */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-gray-50/50 border border-gray-100 rounded-2xl p-3 md:p-4 text-[10px] md:text-xs font-bold">
          <div className="space-y-2">
            <div className="flex justify-between border-b border-gray-100/50 pb-1.5">
              <span className="text-gray-400 uppercase tracking-wider text-[9px]">
                Receipt Number
              </span>
              <span className="text-gray-900 font-extrabold">{receiptNo}</span>
            </div>
            <div className="flex justify-between border-b border-gray-100/50 pb-1.5">
              <span className="text-gray-400 uppercase tracking-wider text-[9px]">
                Academic Session
              </span>
              <span className="text-gray-800">{session}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-400 uppercase tracking-wider text-[9px]">
                Receipt Issued Date
              </span>
              <span className="text-gray-800">{formattedDate}</span>
            </div>
          </div>
          <div className="space-y-2 md:border-l border-gray-100 md:pl-4">
            <div className="flex justify-between border-b border-gray-100/50 pb-1.5">
              <span className="text-gray-400 uppercase tracking-wider text-[9px]">
                Payment Date
              </span>
              <span className="text-gray-800">{formattedDate}</span>
            </div>
            <div className="flex justify-between border-b border-gray-100/50 pb-1.5 items-center">
              <span className="text-gray-400 uppercase tracking-wider text-[9px]">
                Payment Status
              </span>
              <span className="bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-md text-[9px] border border-emerald-100 font-black uppercase">
                {paymentStatus}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-gray-400 uppercase tracking-wider text-[9px]">
                Payment Mode
              </span>
              <span className="bg-indigo-50 text-indigo-750 px-2 py-0.5 rounded-md text-[9px] border border-indigo-100/50 font-black uppercase">
                {paymentMode}
              </span>
            </div>
          </div>
        </div>

        {/* 3. Student Information Card */}
        <div className="border border-gray-150 rounded-2xl p-3 md:p-5 space-y-3">
          <div className="flex items-center gap-2 border-b border-gray-100 pb-2">
            <User size={14} className="text-indigo-600" />
            <h4 className="text-[10px] font-black text-gray-400 uppercase tracking-widest">
              Student Profile Information
            </h4>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
            <div>
              <span className="text-[9px] text-gray-400 uppercase font-bold block mb-0.5">
                Student Name
              </span>
              <span className="font-extrabold text-gray-900 uppercase">
                {studentName}
              </span>
            </div>
            <div>
              <span className="text-[9px] text-gray-400 uppercase font-bold block mb-0.5">
                Aadhaar Number
              </span>
              <span className="font-bold text-gray-800 uppercase">
                {aadharNo}
              </span>
            </div>
            <div>
              <span className="text-[9px] text-gray-400 uppercase font-bold block mb-0.5">
                Class & Section
              </span>
              <span className="font-bold text-gray-800">
                Class {classNameVal} • Section {section}
              </span>
            </div>
            <div>
              <span className="text-[9px] text-gray-400 uppercase font-bold block mb-0.5">
                Roll Number
              </span>
              <span className="font-bold text-gray-800">{rollNumber}</span>
            </div>
            <div>
              <span className="text-[9px] text-gray-400 uppercase font-bold block mb-0.5">
                Father Name
              </span>
              <span className="font-bold text-gray-800 uppercase">
                {fatherName}
              </span>
            </div>
            <div>
              <span className="text-[9px] text-gray-400 uppercase font-bold block mb-0.5">
                Contact Number
              </span>
              <span className="font-bold text-gray-800">{mobile}</span>
            </div>
            <div>
              <span className="text-[9px] text-gray-400 uppercase font-bold block mb-0.5">
                Academic Session
              </span>
              <span className="font-bold text-gray-800">{session}</span>
            </div>
            <div>
              <span className="text-[9px] text-gray-400 uppercase font-bold block mb-0.5">
                Status
              </span>
              <span className="text-emerald-600 font-extrabold">
                ACTIVE ENROLMENT
              </span>
            </div>
          </div>
        </div>

        {/* 4. Payment Details Table */}
        <div className="border border-gray-150 rounded-2xl overflow-x-auto shadow-sm">
          <table className="w-full border-collapse text-left text-[10px] md:text-xs min-w-[400px]">
            <thead>
              <tr className="border-b-2 border-gray-400 text-gray-900 uppercase tracking-wide">
                <th className="px-5 py-3 text-[11px] font-extrabold">
                  Particular
                </th>
                <th className="px-5 py-3 text-[11px] font-extrabold">Month</th>
                <th className="px-5 py-3 text-right text-[11px] font-extrabold">
                  Billed Amt
                </th>
                <th className="px-5 py-3 text-right text-[11px] font-extrabold">
                  Paid Amount
                </th>
                <th className="px-5 py-3 text-right text-[11px] font-extrabold">
                  Balance Due
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-150">
              {Array.isArray(transaction.allocations) && transaction.allocations.length > 0 ? (
                transaction.allocations.flatMap((alloc, aIdx) => {
                  const rows = [];
                  const tuPaid = Number(alloc.tuitionAmount || 0);
                  const trPaid = Number(alloc.transportAmount || 0);
                  const tuBilled = Number(alloc.tuitionBilled || tuPaid);
                  const trBilled = Number(alloc.transportBilled || trPaid);
                  const tuDue = Math.max(0, tuBilled - tuPaid);
                  const trDue = Math.max(0, trBilled - trPaid);
                  const isDuePayment = Number(alloc.previouslyPaid || 0) > 0;
                  if (tuPaid > 0 || tuBilled > 0) {
                    rows.push(
                      <tr key={`alloc-tu-${aIdx}`} className="hover:bg-gray-50/50 transition-colors">
                        <td className="px-5 py-3 font-extrabold text-gray-900">
                          {isDuePayment ? "Tuition Fee (Due)" : "Tuition Fee"}
                        </td>
                        <td className="px-5 py-3 font-semibold text-gray-600">
                          {alloc.month}
                        </td>
                        <td className="px-5 py-3 text-right font-semibold text-gray-700 tabular-nums">
                          {formatToINR(tuBilled)}
                        </td>
                        <td className="px-5 py-3 text-right font-extrabold text-emerald-700 tabular-nums">
                          {formatToINR(tuPaid)}
                        </td>
                        <td className={`px-5 py-3 text-right font-extrabold tabular-nums ${tuDue > 0 ? "text-rose-600" : "text-gray-400"}`}>
                          {formatToINR(tuDue)}
                        </td>
                      </tr>
                    );
                  }
                  if (trPaid > 0 || trBilled > 0) {
                    rows.push(
                      <tr key={`alloc-tr-${aIdx}`} className="bg-gray-50/20 hover:bg-gray-50/50 transition-colors">
                        <td className="px-5 py-3 font-extrabold text-gray-900">
                          {isDuePayment ? "Transport Fee (Due)" : "Transport Fee"}
                        </td>
                        <td className="px-5 py-3 font-semibold text-gray-600">
                          {alloc.month}
                        </td>
                        <td className="px-5 py-3 text-right font-semibold text-gray-700 tabular-nums">
                          {formatToINR(trBilled)}
                        </td>
                        <td className="px-5 py-3 text-right font-extrabold text-emerald-700 tabular-nums">
                          {formatToINR(trPaid)}
                        </td>
                        <td className={`px-5 py-3 text-right font-extrabold tabular-nums ${trDue > 0 ? "text-rose-600" : "text-gray-400"}`}>
                          {formatToINR(trDue)}
                        </td>
                      </tr>
                    );
                  }
                  return rows;
                })
              ) : (
                <>
                  {(tuitionPaid > 0 || (transportPaid === 0 && customFeesPaid.length === 0)) && (
                    <tr className="hover:bg-gray-50/50 transition-colors">
                      <td className="px-5 py-3 font-extrabold text-gray-900">
                        {transaction.type || "Tuition"} Fee
                      </td>
                      <td className="px-5 py-3 font-semibold text-gray-550">
                        {monthsPaid}
                      </td>
                      <td className="px-5 py-3 text-right font-medium text-gray-600 tabular-nums">
                        {formatToINR(tuitionPaid > 0 ? tuitionPaid : totalAmount)}
                      </td>
                      <td className="px-5 py-3 text-right font-medium text-gray-400 tabular-nums">
                        ₹0.00
                      </td>
                      <td className="px-5 py-3 text-right font-extrabold text-gray-900 tabular-nums">
                        {formatToINR(tuitionPaid > 0 ? tuitionPaid : totalAmount)}
                      </td>
                    </tr>
                  )}
                  {transportPaid > 0 && (
                    <tr className="bg-gray-50/20 hover:bg-gray-50/50 transition-colors">
                      <td className="px-5 py-3 font-extrabold text-gray-900">
                        Transport Fee
                      </td>
                      <td className="px-5 py-3 font-semibold text-gray-550">
                        {monthsPaid}
                      </td>
                      <td className="px-5 py-3 text-right font-medium text-gray-600 tabular-nums">
                        {formatToINR(transportPaid)}
                      </td>
                      <td className="px-5 py-3 text-right font-medium text-gray-400 tabular-nums">
                        ₹0.00
                      </td>
                      <td className="px-5 py-3 text-right font-extrabold text-gray-900 tabular-nums">
                        {formatToINR(transportPaid)}
                      </td>
                    </tr>
                  )}
                </>
              )}
              {customFeesPaid.length > 0 && customFeesPaid.map((cf, idx) => (
                <tr key={idx} className="hover:bg-gray-50/50 transition-colors">
                  <td className="px-5 py-3 font-extrabold text-gray-900">
                    <div>{cf.name}</div>
                    {cf.remarks && (
                      <div className="text-[9px] font-normal text-gray-500 italic mt-0.5">
                        {cf.remarks}
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-3 font-semibold text-gray-550">
                    {monthsPaid}
                  </td>
                  <td className="px-5 py-3 text-right font-medium text-gray-600 tabular-nums">
                    {formatToINR(cf.amount)}
                  </td>
                  <td className="px-5 py-3 text-right font-medium text-gray-400 tabular-nums">
                    ₹0.00
                  </td>
                  <td className="px-5 py-3 text-right font-extrabold text-gray-900 tabular-nums">
                    {formatToINR(cf.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* 4b. Detailed Per-Month Payment Breakdown (matching v3 receipt details format) */}
        {(Array.isArray(transaction.allocations) && transaction.allocations.length > 0) && (
          <div className="border border-emerald-200/80 rounded-2xl p-4 bg-emerald-50/25 space-y-3 text-xs">
            <div className="text-[11px] font-extrabold text-emerald-800 uppercase tracking-wider">
              Payment Details
            </div>
            <div className="space-y-2.5">
              {transaction.allocations.map((alloc, idx) => {
                const tAmt = Number(alloc.tuitionAmount || 0);
                const trAmt = Number(alloc.transportAmount || 0);
                const remAmt = Math.max(0, Number(alloc.remainingDue || 0));
                const rowReceived = tAmt + trAmt;
                if (rowReceived <= 0) return null;
                const detailParts = [];
                if (tAmt > 0) detailParts.push(`Tuition Fee: ${formatToINR(tAmt)}`);
                if (trAmt > 0) detailParts.push(`Transport Fee: ${formatToINR(trAmt)}`);
                return (
                  <div key={`det-${alloc.month}-${idx}`} className="border-b border-emerald-100 last:border-b-0 pb-2 last:pb-0">
                    <div className="font-extrabold text-emerald-800">
                      {alloc.month} · Received {formatToINR(rowReceived)}
                    </div>
                    <div className="text-[11px] font-medium text-gray-600 mt-0.5 tabular-nums">
                      {detailParts.join(" · ")}
                    </div>
                    <div className="text-[11px] font-semibold text-gray-700 mt-0.5 tabular-nums">
                      Received: {formatToINR(rowReceived)} | Remaining:{" "}
                      <span className={remAmt > 0 ? "text-rose-600 font-extrabold" : "text-emerald-700 font-extrabold"}>
                        {formatToINR(remAmt)}
                      </span>
                    </div>
                  </div>
                );
              })}
              {customFeesPaid.length > 0 && customFeesPaid.map((cf, cIdx) => (
                <div key={`det-cf-${cIdx}`} className="border-b border-emerald-100 last:border-b-0 pb-2 last:pb-0">
                  <div className="font-extrabold text-emerald-800">
                    {cf.name} · Received {formatToINR(cf.amount)}
                  </div>
                  {cf.remarks && (
                    <div className="text-[11px] font-medium text-gray-600 mt-0.5">{cf.remarks}</div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 5. Total Summary, Amount in Words, QR & Principal Stamp (compact 2-column A4 fit) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
          <div className="flex flex-col justify-between gap-4">
            <div className="border border-gray-150 rounded-2xl p-4 bg-gray-50/30">
              <span className="text-[9px] text-gray-400 uppercase font-black tracking-wider block mb-1">
                Amount in Words
              </span>
              <p className="text-xs font-black text-gray-800 italic leading-relaxed">
                {numberToWords(totalAmount)}
              </p>
            </div>

            {/* QR Verification + Principal Stamp & Signature inside left free space */}
            <div className="flex flex-wrap justify-between items-end gap-3 pt-2 border-t border-gray-100">
              {/* QR Verification */}
              <div className="flex items-center gap-2.5">
                <div className="w-16 h-16 border border-gray-200 rounded-xl p-1 bg-white shrink-0 shadow-sm flex items-center justify-center">
                  {qrCodeUrl ? (
                    <img
                      src={qrCodeUrl}
                      alt="Verification QR Code"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-[7px] font-bold text-gray-400 text-center leading-tight uppercase">
                      {qrLoading ? "Loading QR" : "QR N/A"}
                    </span>
                  )}
                </div>
                <div className="space-y-0.5">
                  <p className="text-[9px] font-black text-gray-900 tracking-tight uppercase flex items-center gap-1">
                    <ShieldCheck size={11} className="text-emerald-600" /> Verified
                  </p>
                  <p className="text-[7px] text-gray-400 font-bold uppercase leading-tight">
                    Scan to Verify
                  </p>
                  <p className="text-[7px] text-gray-450 font-mono tracking-tighter max-w-[110px] truncate">
                    ID: {receiptNo}
                  </p>
                </div>
              </div>

              {/* Overlapping Stamp & Signature */}
              <div className="relative text-right w-40 h-28 flex flex-col justify-end items-end shrink-0">
                <img
                  src="/assets/official/principal-signature.png"
                  alt="Principal Signature"
                  className="absolute bottom-9 right-2 w-24 h-auto z-20 pointer-events-none select-none"
                />
                <img
                  src="/assets/official/school-stamp.png"
                  alt="Official School Stamp"
                  className="absolute bottom-3 right-6 w-28 h-auto z-10 opacity-85 pointer-events-none select-none"
                />
                <div className="w-full border-t border-gray-200 pt-1 relative z-30 bg-white/70 backdrop-blur-sm text-right">
                  <p className="text-[9px] font-black text-gray-900 leading-none">
                    Principal
                  </p>
                  <p className="text-[7px] font-bold text-gray-400 mt-0.5 leading-none">
                    Sorabyte Public School
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* <div className="bg-indigo-900 text-white rounded-2xl p-5 space-y-2.5 shadow-md">
           */}
          <div className="border border-indigo-300 rounded-2xl p-5 space-y-2.5 bg-transparent shadow-sm">
            <div className="flex justify-between items-center text-xs font-bold opacity-80">
              <span>Subtotal</span>
              <span>{formatToINR(totalAmount)}</span>
            </div>
            <div className="flex justify-between items-center text-xs font-bold opacity-80">
              <span>Discount Total</span>
              <span>₹0.00</span>
            </div>
            <div className="flex justify-between items-center text-xs font-bold opacity-80">
              <span>Late Fee / Fine</span>
              <span>₹0.00</span>
            </div>
            <div className="h-px bg-white/10 my-2" />
            <div className="flex justify-between items-center">
              <span className="text-xs font-black uppercase tracking-wider">
                Grand Total
              </span>
              <span className="text-lg font-black text-orange-400">
                {formatToINR(totalAmount)}
              </span>
            </div>
            {(() => {
              const balanceDue = Math.max(0, Number(transaction.balanceDueAfterPayment || 0));
              const totalBilledForReceipt = totalAmount + balanceDue;
              return (
                <>
                  <div className="flex justify-between items-center text-xs font-bold">
                    <span>Total Billed (Included)</span>
                    <span className="tabular-nums">{formatToINR(totalBilledForReceipt)}</span>
                  </div>
                  <div className="flex justify-between items-center text-xs font-bold">
                    <span>Paid Amount</span>
                    <span className="text-emerald-600 font-extrabold tabular-nums">
                      {formatToINR(totalAmount)}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-xs font-bold border-t border-gray-200 pt-1.5">
                    <span>Balance Due</span>
                    <span className={balanceDue > 0 ? "text-rose-600 font-extrabold tabular-nums" : "text-emerald-700 font-extrabold tabular-nums"}>
                      {formatToINR(balanceDue)}
                    </span>
                  </div>
                </>
              );
            })()}
          </div>
        </div>

        {/* 6. Legal Disclaimer Footer */}
        <div className="border-t border-gray-100 pt-3 text-center space-y-1">
          <p className="text-[8px] text-gray-400 font-bold tracking-tight">
            * This is a computer-generated fee receipt and does not require a
            physical signature.
          </p>
          <div className="flex justify-center gap-4 text-[8px] text-indigo-405 font-black uppercase tracking-widest opacity-80">
            <span>ERP Generated Receipt</span>
            <span>•</span>
            <span>Receipt Verification Available via QR Code</span>
          </div>
        </div>
      </div>

    </div>
  );
});

export default ReceiptPreview;
