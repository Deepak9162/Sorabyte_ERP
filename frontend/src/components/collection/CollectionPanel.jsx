import React, { useCallback, useEffect, useRef, useState } from "react";
import api from "../../services/api";
import CollectionToolbar from "./CollectionToolbar";
import CollectionCalendar from "./CollectionCalendar";
import CollectionSummary from "./CollectionSummary";
import CollectionList from "./CollectionList";
import { getSchoolDateKey, resolveTotalPaise } from "./collectionUtils";
import { downloadCollectionExcel, downloadCollectionPdf } from "./collectionExports";
import "./collection.css";

const CollectionPanel = ({
  isOpen = false,
  onClose,
  returnFocusRef = null,
}) => {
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

  // Open on today's date, load fresh data, and focus the date button
  useEffect(() => {
    if (!isOpen) {
      abortRef.current?.abort();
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
          />
        </div>
      </section>
    </div>
  );
};

export default CollectionPanel;
