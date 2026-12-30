import React, { useState, useMemo, useEffect } from "react";
import { createPortal } from "react-dom";
import { Copy, Check, X, Send } from "lucide-react";
import { formatToINR } from "../../utils/format";

const MODE_OPTIONS = [
  { id: "FEE", label: "Fee Reminder" },
  { id: "DUE", label: "Due Reminder" },
  { id: "COMBINED", label: "Fee + Due Reminder" },
];

function getInitials(name = "") {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "ST";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function normalizeWhatsAppPhone(rawPhone) {
  const digits = String(rawPhone || "").replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return "";
}

function getMonthBalance(m) {
  return Math.max(
    0,
    Number(m?.amount || 0) - Number(m?.paidAmount || 0) - Number(m?.waivedAmount || 0)
  );
}

/**
 * FeeReminderModalV3 — Exact v3 3-mode Send Fee Reminder dialog
 * (Fee Reminder, Due Reminder, Fee + Due Reminder + Advance opt-in).
 * Read-only preview: never mutates balances or auto-sends messages.
 */
export default function FeeReminderModalV3({
  isOpen,
  onClose,
  student,
  academicYear,
  schoolName = "Sorabyte Public School",
}) {
  const [mode, setMode] = useState("COMBINED"); // FEE | DUE | COMBINED
  const [includeAdvance, setIncludeAdvance] = useState(false);

  const allOpenItems = useMemo(() => {
    const list = student?.ledger?.monthlyBreakdown;
    if (!Array.isArray(list)) return [];
    return list
      .filter((m) => {
        const status = String(m.status || "").toUpperCase();
        return (
          (status === "DUE" || status === "PARTIAL" || status === "UPCOMING") &&
          getMonthBalance(m) > 0
        );
      })
      .map((m) => {
        const status = String(m.status || "").toUpperCase();
        const isPartial = status === "PARTIAL";
        const isAdvance = status === "UPCOMING";
        return {
          ...m,
          status,
          isPartial,
          isAdvance,
          balance: getMonthBalance(m),
          original: Number(m.amount || 0),
          paid: Number(m.paidAmount || 0),
          waived: Number(m.waivedAmount || 0),
        };
      });
  }, [student]);

  const visibleItems = useMemo(() => {
    return allOpenItems.filter((m) => {
      if (m.isAdvance) return includeAdvance;
      if (mode === "FEE") return !m.isPartial;
      if (mode === "DUE") return m.isPartial;
      return true; // COMBINED
    });
  }, [allOpenItems, mode, includeAdvance]);

  const [selectedMonths, setSelectedMonths] = useState(() =>
    allOpenItems.filter((m) => !m.isAdvance).map((m) => m.month)
  );
  const [customMessage, setCustomMessage] = useState("");
  const [copied, setCopied] = useState(false);

  const activeItems = useMemo(
    () => visibleItems.filter((m) => selectedMonths.includes(m.month)),
    [visibleItems, selectedMonths]
  );

  const totals = useMemo(() => {
    let unpaid = 0;
    let partialDue = 0;
    let advance = 0;
    activeItems.forEach((m) => {
      if (m.isAdvance) advance += m.balance;
      else if (m.isPartial) partialDue += m.balance;
      else unpaid += m.balance;
    });
    return {
      unpaid,
      partialDue,
      advance,
      total: unpaid + partialDue + advance,
    };
  }, [activeItems]);

  const normalizedPhone = useMemo(
    () => normalizeWhatsAppPhone(student?.phone),
    [student?.phone]
  );

  const generatedMessage = useMemo(() => {
    if (!student || activeItems.length === 0) return "";

    const unpaidList = activeItems.filter((m) => !m.isPartial && !m.isAdvance);
    const dueList = activeItems.filter((m) => m.isPartial);
    const advList = activeItems.filter((m) => m.isAdvance);

    const lines = [
      `*${schoolName}*`,
      "",
      "*Fee Payment Reminder*",
      "",
      "Dear Parent,",
      "",
      unpaidList.length === 0 && dueList.length === 0 && advList.length > 0
        ? "Kindly review the optional upcoming advance fee details for your child."
        : "Kindly review the following pending fee details for your child.",
      "",
      `Student Name: ${student.name}`,
      `Class: ${student.class}`,
      `Roll No.: ${student.roll}`,
      `Academic Session: ${academicYear}`,
    ];

    if (unpaidList.length > 0) {
      lines.push("", "*Unpaid Monthly Fees:*");
      unpaidList.forEach((m) => {
        lines.push(`• ${m.month}: ${formatToINR(m.balance)}`);
      });
      lines.push(`Subtotal (Unpaid): ${formatToINR(totals.unpaid)}`);
    }

    if (dueList.length > 0) {
      lines.push("", "*Previous Payment Dues:*");
      dueList.forEach((m) => {
        lines.push(
          `• ${m.month}: ${formatToINR(m.balance)} left (Original ${formatToINR(m.original)}, Paid ${formatToINR(m.paid)}${m.waived > 0 ? `, Waived ${formatToINR(m.waived)}` : ""})`
        );
      });
      lines.push(`Subtotal (Previous Dues): ${formatToINR(totals.partialDue)}`);
    }

    if (advList.length > 0) {
      lines.push("", "*Optional Advance Fees (Upcoming):*");
      advList.forEach((m) => {
        lines.push(`• ${m.month}: ${formatToINR(m.balance)}`);
      });
      lines.push(`Subtotal (Advance): ${formatToINR(totals.advance)}`);
    }

    lines.push(
      "",
      `*Total Payable: ${formatToINR(totals.total)}*`,
      "",
      "Kindly complete the payment at the school office and collect your receipt.",
      "Thank you."
    );

    return lines.join("\n");
  }, [student, activeItems, schoolName, academicYear, totals]);

  const messageValue = customMessage !== "" ? customMessage : generatedMessage;

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen || !student) return null;

  const applyMode = (nextMode) => {
    setMode(nextMode);
    setCustomMessage("");
    const nextVisible = allOpenItems.filter((m) => {
      if (m.isAdvance) return includeAdvance;
      if (nextMode === "FEE") return !m.isPartial;
      if (nextMode === "DUE") return m.isPartial;
      return true;
    });
    setSelectedMonths(nextVisible.map((m) => m.month));
  };

  const handleAdvanceToggle = (checked) => {
    setIncludeAdvance(checked);
    setCustomMessage("");
    if (checked) {
      const advMonths = allOpenItems.filter((m) => m.isAdvance).map((m) => m.month);
      setSelectedMonths((prev) => Array.from(new Set([...prev, ...advMonths])));
    } else {
      const advSet = new Set(allOpenItems.filter((m) => m.isAdvance).map((m) => m.month));
      setSelectedMonths((prev) => prev.filter((m) => !advSet.has(m)));
    }
  };

  const toggleMonth = (month) => {
    setCustomMessage("");
    setSelectedMonths((prev) =>
      prev.includes(month) ? prev.filter((m) => m !== month) : [...prev, month]
    );
  };

  const handleSelectAll = () => {
    setCustomMessage("");
    setSelectedMonths(visibleItems.map((m) => m.month));
  };

  const handleClear = () => {
    setCustomMessage("");
    setSelectedMonths([]);
  };

  const handleCopy = async () => {
    if (!messageValue.trim()) return;
    try {
      await navigator.clipboard.writeText(messageValue);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleWhatsAppOpen = () => {
    if (!normalizedPhone || !messageValue.trim() || totals.total <= 0) return;
    const url = `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(messageValue)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  return createPortal(
    <div
      className="fc-rem-v3 fixed inset-0 z-[9999] flex items-center justify-center bg-[#172342]/50 backdrop-blur-[3px] p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fc-reminder-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="w-full max-w-[980px] max-h-[calc(100dvh-24px)] sm:max-h-[calc(100dvh-40px)] bg-[#f4f7fc] rounded-[22px] sm:rounded-[24px] border border-[#dfe5f3] shadow-[0_24px_60px_#17234240] flex flex-col overflow-hidden my-auto">
        {/* Sticky Header */}
        <div className="flex items-start justify-between gap-3 px-5 sm:px-6 pt-4 pb-3 bg-white border-b border-[#e8edf7]">
          <div>
            <div className="text-[10px] font-extrabold tracking-[0.14em] uppercase text-[#0f8c66]">
              {schoolName} / Fee Collection
            </div>
            <h3
              id="fc-reminder-title"
              className="text-[20px] font-extrabold text-[#172342] tracking-tight mt-0.5"
            >
              Send Fee Reminder
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reminder dialog"
            className="w-9 h-9 rounded-full bg-gradient-to-b from-white to-[#eef2fa] border border-[#dbe1ef] text-[#394464] hover:border-[#b7c5e8] shadow-sm inline-flex items-center justify-center cursor-pointer shrink-0"
          >
            <X size={16} strokeWidth={2.2} />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto custom-scrollbar px-4 sm:px-6 py-4 space-y-4">
          {/* Student Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-[#dff2ea] text-[#0c7c59] text-[13px] font-extrabold flex items-center justify-center shrink-0">
                {getInitials(student.name)}
              </div>
              <div className="min-w-0">
                <div className="text-[14.5px] font-extrabold text-[#172342] truncate">
                  {student.name}
                </div>
                <div className="text-[11.5px] font-medium text-[#53617b] truncate">
                  Class {student.class} · Roll {student.roll} · {academicYear}
                </div>
              </div>
            </div>
            <div className="text-left sm:text-right">
              <div className="text-[10.5px] font-semibold text-[#6b7a99]">
                Parent / guardian
              </div>
              <div className="text-[12.5px] font-extrabold text-[#172342]">
                {normalizedPhone ? student.phone : "No valid number on file"}
              </div>
            </div>
          </div>

          {/* 2-Column Body */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            {/* Left Selection Panel */}
            <div className="bg-white rounded-[20px] border border-[#e3e9f6] shadow-[0_6px_18px_#2d3d710c] p-4 space-y-3.5">
              {/* 3 Mode Tabs */}
              <div
                className="grid grid-cols-3 gap-1 p-1 rounded-[14px] bg-[#edf2fa] border border-[#e1e8f5]"
                role="tablist"
                aria-label="Reminder mode"
              >
                {MODE_OPTIONS.map((opt) => {
                  const active = mode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => applyMode(opt.id)}
                      className={[
                        "py-2 px-1.5 rounded-[10px] text-[11px] font-bold transition-all cursor-pointer text-center leading-tight",
                        active
                          ? "bg-white text-[#2354c4] shadow-sm ring-1 ring-[#dbe4f8]"
                          : "text-[#53617b] hover:text-[#172342]",
                      ].join(" ")}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {/* Include Advance Checkbox */}
              <label className="flex items-center gap-2.5 px-1 cursor-pointer text-[12px] font-semibold text-[#394464]">
                <input
                  type="checkbox"
                  checked={includeAdvance}
                  onChange={(e) => handleAdvanceToggle(e.target.checked)}
                  className="w-4 h-4 rounded accent-[#6d28d9] cursor-pointer"
                />
                <span>Include Advance Fee Reminder</span>
              </label>

              {/* Count + Select All / Clear */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <span className="text-[12px] font-extrabold text-[#172342] tabular-nums">
                  {activeItems.length} of {visibleItems.length} selected
                </span>
                <div className="flex items-center gap-3 text-[11.5px] font-bold">
                  <button
                    type="button"
                    onClick={handleSelectAll}
                    className="text-[#2354c4] hover:underline cursor-pointer"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={handleClear}
                    className="text-[#2354c4] hover:underline cursor-pointer"
                  >
                    Clear Selection
                  </button>
                </div>
              </div>

              {/* Month Cards */}
              {visibleItems.length === 0 ? (
                <div className="p-6 rounded-2xl bg-[#f7f9ff] border border-[#e3e9f6] text-center text-[12.5px] font-medium text-[#6b7a99]">
                  {mode === "DUE"
                    ? "No partial previous dues found for this student."
                    : mode === "FEE"
                      ? "No unpaid monthly fees found for this student."
                      : "No pending fee items qualify for a reminder."}
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[250px] overflow-y-auto custom-scrollbar pr-1">
                  {visibleItems.map((m) => {
                    const checked = selectedMonths.includes(m.month);
                    return (
                      <label
                        key={m.month}
                        className={[
                          "flex items-start gap-2.5 p-3 rounded-[14px] border cursor-pointer transition-colors",
                          checked
                            ? m.isAdvance
                              ? "bg-[#f8f5ff] border-[#c4b5fd]"
                              : "bg-[#f6f9ff] border-[#a9c0f8]"
                            : "bg-white border-[#e6ecf7] hover:border-[#cbd5ee]",
                        ].join(" ")}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleMonth(m.month)}
                          className="w-4 h-4 mt-0.5 rounded accent-[#0c7c59] cursor-pointer shrink-0"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[12.5px] font-extrabold text-[#172342] truncate">
                              {m.month}
                            </span>
                            <span className="text-[12.5px] font-extrabold text-[#172342] tabular-nums shrink-0">
                              {formatToINR(m.balance)} left
                            </span>
                          </div>
                          <div>
                            {m.isAdvance ? (
                              <span className="inline-block px-2 py-0.5 rounded-full bg-[#ede9fe] text-[#6d28d9] text-[10px] font-bold">
                                Advance
                              </span>
                            ) : m.isPartial ? (
                              <span className="inline-block px-2 py-0.5 rounded-full bg-[#fff1cc] text-[#9a6000] text-[10px] font-bold">
                                Previous due
                              </span>
                            ) : (
                              <span className="inline-block px-2 py-0.5 rounded-full bg-[#ffebec] text-[#c73742] text-[10px] font-bold">
                                Unpaid
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] font-medium text-[#53617b] tabular-nums">
                            Original {formatToINR(m.original)} · Paid {formatToINR(m.paid)}
                            {m.waived > 0 ? ` · Waived ${formatToINR(m.waived)}` : ""}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}

              {/* Totals Summary */}
              <div className="pt-2 border-t border-[#edf1f9] space-y-1.5 text-[12px]">
                <div className="flex items-center justify-between text-[#53617b]">
                  <span>Unpaid monthly fees</span>
                  <span className="font-bold text-[#172342] tabular-nums">
                    {formatToINR(totals.unpaid)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[#53617b]">
                  <span>Previous payment dues</span>
                  <span className="font-bold text-[#172342] tabular-nums">
                    {formatToINR(totals.partialDue)}
                  </span>
                </div>
                {includeAdvance && (
                  <div className="flex items-center justify-between text-[#6d28d9]">
                    <span>Advance upcoming fees</span>
                    <span className="font-bold tabular-nums">
                      {formatToINR(totals.advance)}
                    </span>
                  </div>
                )}
              </div>

              {/* Total Payable Highlight */}
              <div className="px-4 py-3 rounded-[14px] bg-[#e6f6ee] flex items-center justify-between">
                <span className="text-[13px] font-bold text-[#0c7c59]">Total payable</span>
                <span className="text-[20px] font-extrabold text-[#0c7c59] tabular-nums">
                  {formatToINR(totals.total)}
                </span>
              </div>
            </div>

            {/* Right WhatsApp Message Panel */}
            <div className="bg-white rounded-[20px] border border-[#e3e9f6] shadow-[0_6px_18px_#2d3d710c] p-4 space-y-3 flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-[13.5px] font-extrabold text-[#172342]">
                  WhatsApp message
                </h4>
                <button
                  type="button"
                  onClick={() => setCustomMessage("")}
                  disabled={customMessage === ""}
                  className="text-[11.5px] font-bold text-[#2354c4] hover:underline disabled:opacity-40 cursor-pointer"
                >
                  Reset to Default Template
                </button>
              </div>
              <textarea
                value={messageValue}
                onChange={(e) => setCustomMessage(e.target.value)}
                rows={13}
                placeholder="Select one or more fee months to generate the reminder message."
                className="w-full min-h-[270px] px-4 py-3 rounded-[14px] bg-[#f8faff] border border-[#dbe1ef] text-[12.5px] leading-relaxed text-[#172342] font-medium focus:bg-white focus:border-[#4569ea] focus:ring-3 focus:ring-[#dce4ff] outline-none resize-y"
              />
              <p className="text-[11px] font-medium text-[#6b7a99]">
                Changing months or reminder type replaces your edits. Review the message before sending.
              </p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 sm:px-6 py-3.5 bg-white border-t border-[#e8edf7]">
          <span className="text-[11.5px] font-medium text-[#53617b]">
            {normalizedPhone
              ? `Direct chat ready for ${student.phone}.`
              : "Direct chat unavailable. Copy the message instead."}
          </span>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleCopy}
              disabled={!messageValue.trim()}
              className="fc-v3-soft-btn !px-4 !py-2 !text-[12.5px] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {copied ? <Check size={14} className="text-[#0c7c59]" /> : <Copy size={14} />}
              <span>{copied ? "Copied!" : "Copy Message"}</span>
            </button>
            <button
              type="button"
              onClick={handleWhatsAppOpen}
              disabled={!normalizedPhone || !messageValue.trim() || totals.total <= 0}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[#e6f1ff] border border-[#cfe2ff] text-[#1d5ec9] text-[12.5px] font-bold hover:bg-[#d8e8ff] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              <Send size={14} />
              <span>Send via WhatsApp</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
