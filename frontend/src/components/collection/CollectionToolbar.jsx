import React from "react";
import { formatCollectionDate, formatDateButtonLabel } from "./collectionUtils";

const CollectionToolbar = ({
  selectedDate,
  todayDate,
  dateButtonRef,
  calendarOpen = false,
  onToggleCalendar,
  calendarSlot = null,
  exportsDisabled = false,
  onExportPdf,
  onExportExcel,
}) => {
  const fullLabel = formatCollectionDate(selectedDate);
  const displayLabel = formatDateButtonLabel(selectedDate, todayDate);

  return (
    <div className="sb-coll-toolbar">
      <div className="sb-coll-date">
        <button
          ref={dateButtonRef}
          id="payment-date"
          type="button"
          className="sb-coll-date-btn"
          aria-expanded={calendarOpen}
          aria-controls="sb-coll-calendar"
          aria-label={`Payment date, ${fullLabel}`}
          onClick={onToggleCalendar}
        >
          <span className="sb-coll-date-icon" aria-hidden="true">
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
              <path d="M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm3 10h2m4 0h2m-8 3h2" />
            </svg>
          </span>
          <span id="selected-date">{displayLabel}</span>
          <span className="sb-coll-chevron" aria-hidden="true">
            <svg
              className="sb-ui-icon sb-icon-chevron"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              focusable="false"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </span>
        </button>
        {calendarSlot}
      </div>

      <div className="sb-coll-downloads" aria-label="Collection exports">
        <button
          type="button"
          id="sb-coll-pdf"
          className="sb-coll-export-btn"
          aria-label="Download PDF"
          disabled={exportsDisabled}
          onClick={onExportPdf}
        >
          <span className="sb-coll-export-icon sb-is-pdf" aria-hidden="true">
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
              <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Zm0 0v7h7M8 13h8m-8 4h6" />
            </svg>
          </span>
          <span>PDF</span>
        </button>

        <button
          type="button"
          id="sb-coll-excel"
          className="sb-coll-export-btn"
          aria-label="Download Excel"
          disabled={exportsDisabled}
          onClick={onExportExcel}
        >
          <span className="sb-coll-export-icon sb-is-excel" aria-hidden="true">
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
              <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Zm0 0v7h7M8 12h8v6H8Zm0 3h8m-4-3v6" />
            </svg>
          </span>
          <span>Excel</span>
        </button>
      </div>
    </div>
  );
};

export default CollectionToolbar;
