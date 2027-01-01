import React, { useCallback, useEffect, useRef, useState } from "react";
import api from "../../services/api";
import { useToast } from "../../context/ToastContext";
import ReceiptPreview from "../ui/ReceiptPreview";
import CollectionToolbar from "./CollectionToolbar";
import CollectionCalendar from "./CollectionCalendar";
import CollectionSummary from "./CollectionSummary";
import CollectionList from "./CollectionList";
import {
  formatClassGroup,
  formatPaiseINR,
  formatPaymentDescription,
  getSchoolDateKey,
  resolveTotalPaise,
} from "./collectionUtils";
import { downloadCollectionExcel, downloadCollectionPdf } from "./collectionExports";
import "./collection.css";

const normalizeWhatsAppPhone = (raw = "") => {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`;
  return digits;
};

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
    // Fallback below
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

const buildReceiptPayload = (payment) => {
  const amountPaise = Number.isFinite(Number(payment.amountPaise))
    ? Math.round(Number(payment.amountPaise))
    : Math.round(Number(payment.amount || 0) * 100);
  const txId = String(payment._id || payment.transactionId || payment.receiptNumber || "");
  const monthsValue =
    typeof payment.month === "string" && payment.month !== "—"
      ? payment.month
      : Array.isArray(payment.month)
        ? payment.month.join(", ")
        : "";

  const transaction = {
    _id: txId,
    receiptNumber: payment.receiptNumber || payment.transactionId || "",
    academicYear: payment.academicYear || undefined,
    paymentDate: payment.paymentDate || new Date().toISOString(),
    createdAt: payment.paymentDate || new Date().toISOString(),
    status: payment.status || "Paid",
    paymentMode: payment.paymentMode || "CASH",
    amount: amountPaise / 100,
    type: payment.type || "Fee",
    month: monthsValue,
    transportAmount: Number(payment.transportAmount || 0),
    customFees: Array.isArray(payment.customFees) ? payment.customFees : [],
    allocations: Array.isArray(payment.allocations) ? payment.allocations : [],
    remarks: payment.remarks || "",
  };

  const student = {
    id: payment.studentId || "",
    name: payment.studentName || "N/A",
    fullName: payment.studentName || "N/A",
    studentId: payment.studentCode || payment.admissionNumber || "",
    admissionNumber: payment.admissionNumber || "",
    rollNumber: payment.rollNumber || "",
    fatherName: payment.fatherName || "N/A",
    class: payment.className || "N/A",
    className: payment.className || "N/A",
    section: payment.section || "",
    address: payment.address || "",
    phone: payment.parentPhone || payment.whatsappNumber || payment.emergencyContact || payment.phone || "",
    mobile: payment.parentPhone || payment.whatsappNumber || payment.emergencyContact || payment.phone || "",
  };

  const rawReceipt = String(payment.receiptNumber || payment.transactionId || txId || "receipt").trim();
  const safeKey = rawReceipt.replace(/[^a-zA-Z0-9_-]+/g, "_");
  const fileName = /^receipt/i.test(safeKey) || /^SCH-/i.test(safeKey)
    ? `${safeKey}.pdf`
    : `Receipt_${safeKey}.pdf`;

  return { transaction, student, fileName, amountPaise };
};

const waitForPaint = () =>
  new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 60)))
  );

const CollectionPanel = ({
  isOpen = false,
  onClose,
  returnFocusRef = null,
}) => {
  const { addToast } = useToast();
  const [todayDate, setTodayDate] = useState(() => getSchoolDateKey());
  const [selectedDate, setSelectedDate] = useState(() => getSchoolDateKey());
  const [payments, setPayments] = useState([]);
  const [totalPaise, setTotalPaise] = useState(0);
  const [transactionCount, setTransactionCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [exportingType, setExportingType] = useState("");

  // Hidden off-screen ReceiptPreview state (exact same PDF format as FeeCollection Settlement records)
  const receiptRef = useRef(null);
  const [activeReceipt, setActiveReceipt] = useState(null);
  const [busyReceipt, setBusyReceipt] = useState({ id: "", action: "" });

  const dateButtonRef = useRef(null);
  const requestSeqRef = useRef(0);
  const abortRef = useRef(null);

  const fetchForDate = useCallback(async (dateKey) => {
    const seq = ++requestSeqRef.current;
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError("");
    setStatusMessage("");
    try {
      const res = await api.get("/dashboard/today-collection", {
        params: { date: dateKey, t: Date.now() },
        signal: controller.signal,
      });
      if (seq !== requestSeqRef.current) return;
      if (!res?.data?.success || !res?.data?.data) {
        throw new Error(res?.data?.message || "Invalid response from server.");
      }
      const d = res.data.data;
      if (d.todayDate) setTodayDate(d.todayDate);
      setPayments(Array.isArray(d.payments) ? d.payments : []);
      setTotalPaise(resolveTotalPaise(d));
      setTransactionCount(Number(d.transactionCount || 0));
    } catch (err) {
      if (
        seq !== requestSeqRef.current ||
        err?.name === "CanceledError" ||
        err?.code === "ERR_CANCELED"
      ) {
        return;
      }
      setPayments([]);
      setTotalPaise(0);
      setTransactionCount(0);
      setError(
        err?.response?.data?.message ||
          err?.message ||
          "Unable to load fee collection for this date."
      );
    } finally {
      if (seq === requestSeqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      abortRef.current?.abort();
      setActiveReceipt(null);
      return undefined;
    }
    const currentToday = getSchoolDateKey();
    setTodayDate(currentToday);
    setSelectedDate(currentToday);
    setCalendarOpen(false);
    setStatusMessage("");
    fetchForDate(currentToday);

    const raf = requestAnimationFrame(() => {
      dateButtonRef.current?.focus();
    });
    return () => {
      cancelAnimationFrame(raf);
      abortRef.current?.abort();
    };
  }, [isOpen, fetchForDate]);

  const handleSelectDate = useCallback(
    (nextDateKey) => {
      setSelectedDate(nextDateKey);
      setCalendarOpen(false);
      fetchForDate(nextDateKey);
      requestAnimationFrame(() => {
        dateButtonRef.current?.focus();
      });
    },
    [fetchForDate]
  );

  const handleClose = useCallback(() => {
    setCalendarOpen(false);
    setStatusMessage("");
    setActiveReceipt(null);
    if (onClose) onClose();
    requestAnimationFrame(() => {
      returnFocusRef?.current?.focus();
    });
  }, [onClose, returnFocusRef]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        if (calendarOpen) {
          event.stopPropagation();
          setCalendarOpen(false);
          dateButtonRef.current?.focus();
        } else {
          handleClose();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, calendarOpen, handleClose]);

  const renderReceiptPdfFile = async (payment) => {
    const payload = buildReceiptPayload(payment);
    setActiveReceipt(payload);
    await waitForPaint();
    const pdfResult = await receiptRef.current?.getReceiptPdfFile(payload.fileName);
    return { pdfResult, payload };
  };

  const handleDownloadReceipt = async (payment) => {
    const txKey = String(payment._id || payment.transactionId || payment.receiptNumber || "");
    if (!txKey || busyReceipt.id) return;
    setBusyReceipt({ id: txKey, action: "pdf" });
    setStatusMessage(`Preparing official receipt PDF…`);
    try {
      const { pdfResult, payload } = await renderReceiptPdfFile(payment);
      if (!pdfResult || !pdfResult.blob) {
        addToast("Failed to generate receipt PDF. Please try again.", "error");
        setStatusMessage("Receipt PDF generation failed.");
        return;
      }
      triggerBlobDownload(pdfResult.blob, pdfResult.fileName || payload.fileName);
      addToast(`Downloaded ${pdfResult.fileName || payload.fileName}`, "success");
      setStatusMessage(`Downloaded ${pdfResult.fileName || payload.fileName}`);
    } catch (err) {
      console.error("Receipt PDF download error:", err);
      addToast("Failed to download receipt PDF. Please try again.", "error");
      setStatusMessage("Receipt PDF generation failed.");
    } finally {
      setActiveReceipt(null);
      setBusyReceipt({ id: "", action: "" });
    }
  };

  const handleShareWhatsApp = async (payment) => {
    const txKey = String(payment._id || payment.transactionId || payment.receiptNumber || "");
    if (!txKey || busyReceipt.id) return;

    const rawPhone =
      payment.parentPhone ||
      payment.whatsappNumber ||
      payment.emergencyContact ||
      payment.phone ||
      "";
    const waPhone = normalizeWhatsAppPhone(rawPhone);
    if (!waPhone) {
      addToast("Parent WhatsApp / phone number is not saved for this student.", "error");
      return;
    }

    const isMobileDevice =
      typeof navigator !== "undefined" &&
      (typeof navigator.userAgentData?.mobile === "boolean"
        ? navigator.userAgentData.mobile
        : /Android|iPhone|iPad|iPod|IEMobile|Opera Mini/i.test(navigator.userAgent || ""));

    // Open a blank tab synchronously WITHOUT noopener in features so we retain the handle
    // to redirect it cleanly to WhatsApp Web after async PDF generation.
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

    const receiptNo = payment.receiptNumber || payment.transactionId || "—";
    const amountPaise = Number.isFinite(Number(payment.amountPaise))
      ? Math.round(Number(payment.amountPaise))
      : Math.round(Number(payment.amount || 0) * 100);

    const buildMessage = (tailLine) =>
      [
        "*SORABYTE PUBLIC SCHOOL*",
        "Fee Payment Receipt",
        "-----------------------------------",
        `Student: *${payment.studentName || "Student"}*`,
        `Class: ${formatClassGroup(payment)}`,
        `Receipt No.: *${receiptNo}*`,
        `Amount Paid: *${formatPaiseINR(amountPaise)}*`,
        `Payment: ${formatPaymentDescription(payment)}`,
        `Mode: ${payment.paymentMode || "—"}`,
        "",
        tailLine,
        "",
        "Thank you for your timely payment.",
      ].join("\n");

    const mobileMessage = buildMessage("_(Official Fee Receipt PDF is attached.)_");
    const mobileCopyPromise = isMobileDevice
      ? copyTextToClipboard(mobileMessage)
      : Promise.resolve(false);

    setBusyReceipt({ id: txKey, action: "wa" });
    setStatusMessage(`Preparing receipt PDF for WhatsApp…`);

    try {
      const { pdfResult, payload } = await renderReceiptPdfFile(payment);
      if (!pdfResult || !pdfResult.blob) {
        if (desktopWaTab && !desktopWaTab.closed) desktopWaTab.close();
        addToast("Failed to generate receipt PDF. Please try again.", "error");
        setStatusMessage("Receipt PDF generation failed.");
        return;
      }

      const { file, blob, fileName } = pdfResult;
      const resolvedFileName = fileName || payload.fileName;

      // Mobile native share sheet attaches the ACTUAL official PDF file directly to WhatsApp
      const canShareFilesAndText =
        isMobileDevice &&
        Boolean(file) &&
        typeof navigator.share === "function" &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [file], text: mobileMessage });
      const canShareFilesOnly =
        isMobileDevice &&
        Boolean(file) &&
        typeof navigator.share === "function" &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [file] });

      if (canShareFilesAndText || canShareFilesOnly) {
        const shareTitle = resolvedFileName.replace(/\.pdf$/i, "");
        const sharePayload = canShareFilesAndText
          ? { files: [file], title: shareTitle, text: mobileMessage }
          : { files: [file], title: shareTitle };
        try {
          await navigator.share(sharePayload);
          const copied = await mobileCopyPromise;
          addToast(
            copied
              ? `Receipt PDF shared! Parent no.: +${waPhone}. Message copied as backup.`
              : `Receipt PDF shared! Select parent no.: +${waPhone} in WhatsApp.`,
            "success"
          );
          setStatusMessage(`Shared ${resolvedFileName} via WhatsApp.`);
          return;
        } catch (shareErr) {
          if (shareErr?.name === "AbortError") {
            addToast("Receipt sharing cancelled.", "info");
            setStatusMessage("");
            return;
          }
          console.warn("Native share failed, falling back to wa.me:", shareErr);
        }
      }

      // Desktop fallback: download the exact official PDF + open WhatsApp Web cleanly
      const desktopMessage = buildMessage("_(Please attach the downloaded Fee Receipt PDF.)_");
      const waUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(desktopMessage)}`;

      triggerBlobDownload(blob, resolvedFileName);

      let opened = false;
      if (desktopWaTab && !desktopWaTab.closed) {
        try {
          desktopWaTab.location.replace(waUrl);
          opened = true;
        } catch {
          desktopWaTab.close();
        }
      }
      if (!opened) {
        const newTab = window.open(waUrl, "_blank", "noopener,noreferrer");
        opened = Boolean(newTab);
      }

      if (opened) {
        addToast(
          "Official Receipt PDF downloaded! Opening WhatsApp — please attach the PDF before sending.",
          "info"
        );
        setStatusMessage(`Downloaded ${resolvedFileName} and opened WhatsApp.`);
      } else {
        await copyTextToClipboard(desktopMessage);
        addToast(
          "Receipt PDF downloaded & message copied. Popup was blocked — please open WhatsApp manually.",
          "warning"
        );
        setStatusMessage(`Downloaded ${resolvedFileName} (popup blocked).`);
      }
    } catch (err) {
      if (desktopWaTab && !desktopWaTab.closed) desktopWaTab.close();
      console.error("WhatsApp receipt share error:", err);
      addToast("Unable to share receipt PDF. Please try Receipt PDF download.", "error");
      setStatusMessage("WhatsApp share failed.");
    } finally {
      setActiveReceipt(null);
      setBusyReceipt({ id: "", action: "" });
    }
  };

  const handleExportPdf = async () => {
    if (loading || payments.length === 0 || error || exportingType) return;
    setExportingType("pdf");
    setStatusMessage(`Preparing Fee_Collection_${selectedDate}.pdf…`);
    try {
      await downloadCollectionPdf({
        selectedDate,
        totalPaise,
        transactionCount,
        payments,
      });
      setStatusMessage(`Downloaded Fee_Collection_${selectedDate}.pdf`);
    } catch (err) {
      setStatusMessage(
        err?.message
          ? `PDF export failed: ${err.message}. Please retry.`
          : "PDF export failed. Please retry."
      );
    } finally {
      setExportingType("");
    }
  };

  const handleExportExcel = () => {
    if (loading || payments.length === 0 || error || exportingType) return;
    setExportingType("excel");
    setStatusMessage(`Preparing Fee_Collection_${selectedDate}.xlsx…`);
    try {
      downloadCollectionExcel({
        selectedDate,
        totalPaise,
        transactionCount,
        payments,
      });
      setStatusMessage(`Downloaded Fee_Collection_${selectedDate}.xlsx`);
    } catch (err) {
      setStatusMessage(
        err?.message
          ? `Excel export failed: ${err.message}. Please retry.`
          : "Excel export failed. Please retry."
      );
    } finally {
      setExportingType("");
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="sb-coll sb-coll-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <section
        className="sb-coll-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sb-coll-title"
      >
        <header className="sb-coll-panel-header">
          <h1 id="sb-coll-title">Fee Collection</h1>
          <p className="sb-coll-muted">
            All successful fee payments for the selected date.
          </p>
          <button
            type="button"
            className="sb-coll-close"
            aria-label="Close collection"
            onClick={handleClose}
          >
            <svg
              className="sb-ui-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              focusable="false"
            >
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </header>

        <div className="sb-coll-inner">
          <CollectionToolbar
            selectedDate={selectedDate}
            todayDate={todayDate}
            dateButtonRef={dateButtonRef}
            calendarOpen={calendarOpen}
            onToggleCalendar={() => setCalendarOpen((prev) => !prev)}
            calendarSlot={
              calendarOpen ? (
                <CollectionCalendar
                  key={`${selectedDate}-${todayDate}`}
                  id="sb-coll-calendar"
                  isOpen={calendarOpen}
                  selectedDate={selectedDate}
                  todayDate={todayDate}
                  anchorRef={dateButtonRef}
                  onSelectDate={handleSelectDate}
                  onClose={() => setCalendarOpen(false)}
                />
              ) : null
            }
            exportsDisabled={
              loading || payments.length === 0 || Boolean(error) || Boolean(exportingType)
            }
            onExportPdf={handleExportPdf}
            onExportExcel={handleExportExcel}
          />

          <p className="sb-coll-status" role="status">
            {statusMessage}
          </p>

          <CollectionSummary
            totalPaise={totalPaise}
            transactionCount={transactionCount}
            loading={loading}
            error={error}
          />

          <CollectionList
            payments={payments}
            loading={loading}
            error={error}
            scrollResetKey={selectedDate}
            onRetry={() => fetchForDate(selectedDate)}
            busyReceipt={busyReceipt}
            onDownloadReceipt={handleDownloadReceipt}
            onShareWhatsApp={handleShareWhatsApp}
          />
        </div>
      </section>

      {/* Off-screen ReceiptPreview so PDFs match Settlement Records pixel-for-pixel */}
      {activeReceipt && (
        <div
          aria-hidden="true"
          style={{
            position: "fixed",
            left: "-12000px",
            top: 0,
            width: "794px",
            pointerEvents: "none",
            opacity: 1,
            background: "#ffffff",
            zIndex: -1,
          }}
        >
          <ReceiptPreview
            ref={receiptRef}
            transaction={activeReceipt.transaction}
            student={activeReceipt.student}
          />
        </div>
      )}
    </div>
  );
};

export default CollectionPanel;
