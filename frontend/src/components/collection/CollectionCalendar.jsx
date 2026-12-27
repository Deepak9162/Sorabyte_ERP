import React, { useEffect, useMemo, useRef, useState } from "react";
import { formatCollectionDate } from "./collectionUtils";

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

const formatMonthYear = new Intl.DateTimeFormat("en-IN", {
  month: "long",
  year: "numeric",
});

const parseYearMonth = (dateKey) => {
  const [y, m] = String(dateKey || "").split("-").map(Number);
  if (Number.isFinite(y) && Number.isFinite(m) && m >= 1 && m <= 12) {
    return { year: y, month: m - 1 };
  }
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() };
};

const pad2 = (n) => String(n).padStart(2, "0");

const CollectionCalendar = ({
  id = "sb-coll-calendar",
  isOpen = false,
  selectedDate,
  todayDate,
  onSelectDate,
  onClose,
  anchorRef = null,
}) => {
  const popoverRef = useRef(null);
  const todayYM = useMemo(() => parseYearMonth(todayDate), [todayDate]);
  const [view, setView] = useState(() => parseYearMonth(selectedDate || todayDate));

  // Dismiss on outside click
  useEffect(() => {
    if (!isOpen) return undefined;
    const onPointerDown = (event) => {
      if (
        popoverRef.current?.contains(event.target) ||
        anchorRef?.current?.contains(event.target)
      ) {
        return;
      }
      if (onClose) onClose();
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [isOpen, onClose, anchorRef]);

  const monthData = useMemo(() => {
    const { year, month } = view;
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0).getDate();
    const leadingSpaces = firstDay.getDay();
    const days = [];
    for (let day = 1; day <= lastDay; day += 1) {
      const key = `${year}-${pad2(month + 1)}-${pad2(day)}`;
      days.push({
        day,
        key,
        disabled: key > todayDate,
        ariaLabel: formatCollectionDate(key),
      });
    }
    return {
      label: formatMonthYear.format(firstDay),
      leadingSpaces,
      days,
      isCurrentOrFutureMonth:
        year > todayYM.year || (year === todayYM.year && month >= todayYM.month),
    };
  }, [view, todayDate, todayYM]);

  const shiftMonth = (offset) => {
    setView((prev) => {
      const d = new Date(prev.year, prev.month + offset, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  };

  if (!isOpen) return null;

  return (
    <div
      ref={popoverRef}
      id={id}
      className="sb-coll-calendar"
      role="group"
      aria-label="Payment date calendar"
    >
      <div className="sb-coll-calendar-bar">
        <button
          type="button"
          aria-label="Previous month"
          onClick={() => shiftMonth(-1)}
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
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>

        <strong aria-live="polite">{monthData.label}</strong>

        <button
          type="button"
          aria-label="Next month"
          disabled={monthData.isCurrentOrFutureMonth}
          onClick={() => shiftMonth(1)}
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
            <path d="m9 18 6-6-6-6" />
          </svg>
        </button>
      </div>

      <div className="sb-coll-calendar-grid">
        {WEEKDAYS.map((wd) => (
          <span key={wd}>{wd}</span>
        ))}
        {Array.from({ length: monthData.leadingSpaces }).map((_, idx) => (
          <span key={`sp-${idx}`} aria-hidden="true" />
        ))}
        {monthData.days.map((item) => (
          <button
            key={item.key}
            type="button"
            disabled={item.disabled}
            aria-label={item.ariaLabel}
            aria-pressed={item.key === selectedDate}
            onClick={() => {
              if (onSelectDate) onSelectDate(item.key);
            }}
          >
            {item.day}
          </button>
        ))}
      </div>
    </div>
  );
};

export default CollectionCalendar;
