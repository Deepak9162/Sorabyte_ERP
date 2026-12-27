import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, X } from "lucide-react";
import { formatToINR } from "../../utils/format";

/**
 * DeleteReceiptModalV3 — Production-grade receipt reversal confirmation dialog (Step 27).
 * Uses createPortal + z-[9999] so it renders cleanly above the ERP topbar.
 * Calls atomic backend reversal (marks status='Reversed', restores FeeLedger balances,
 * preserves immutable audit trail & receipt number).
 */
export default function DeleteReceiptModalV3({
  transaction,
  student,
  onClose,
  onReverse,
}) {
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (!transaction) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e) => {
      if (e.key === "Escape" && !submitting) onClose?.();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [transaction, onClose, submitting]);

  if (!transaction) return null;

  const receiptRef =
    transaction.receiptNumber ||
    (transaction._id ? transaction._id.toString().slice(-6).toUpperCase() : "N/A");
  const monthsText = Array.isArray(transaction.month)
    ? transaction.month.join(", ")
    : transaction.month || "—";

  const handleConfirm = async () => {
    if (submitting) return;
    setSubmitting(true);
    setErrorMsg("");
    try {
      await onReverse?.(transaction, reason.trim());
    } catch (err) {
      setErrorMsg(
        err?.response?.data?.message ||
          err?.message ||
          "Unable to reverse this receipt. No balances were changed."
      );
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-[#172342]/50 backdrop-blur-[3px] p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fc-del-receipt-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose?.();
      }}
    >
      <div className="w-full max-w-[440px] bg-white rounded-[24px] border border-[#dfe5f3] shadow-[0_24px_60px_#17234240] overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-6 pt-5 pb-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#ffebec] text-[#c73742] flex items-center justify-center shrink-0">
              <AlertTriangle size={19} strokeWidth={2.2} />
            </div>
            <div>
              <h3 id="fc-del-receipt-title" className="text-[16px] font-extrabold text-[#172342]">
                Reverse payment receipt?
              </h3>
              <p className="text-[11.5px] font-medium text-[#6b7a99]">
                Restores student balances &amp; preserves audit history
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close delete receipt dialog"
            className="w-8 h-8 rounded-full bg-[#f4f6fc] text-[#53617b] hover:text-[#172342] inline-flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X size={15} />
          </button>
        </div>

        {/* Details */}
        <div className="px-6 py-3 space-y-3">
          <div className="rounded-2xl bg-[#f7f9ff] border border-[#e3e9f6] p-4 space-y-2 text-[12.5px]">
            <div className="flex justify-between gap-3">
              <span className="text-[#6b7a99] font-medium">Student</span>
              <span className="font-bold text-[#172342] text-right truncate">
                {student?.name || "—"} {student?.class ? `(${student.class})` : ""}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-[#6b7a99] font-medium">Receipt</span>
              <span className="font-bold text-[#3558d4]">{receiptRef}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-[#6b7a99] font-medium">Amount</span>
              <span className="font-extrabold text-[#172342] tabular-nums">
                {formatToINR(transaction.amount)}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-[#6b7a99] font-medium shrink-0">Included months</span>
              <span className="font-semibold text-[#394464] text-right">
                {monthsText}
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="fc-reversal-reason"
              className="text-[10.5px] font-bold text-[#53617b] uppercase tracking-wider block"
            >
              Reason for reversal (optional)
            </label>
            <input
              id="fc-reversal-reason"
              type="text"
              maxLength={160}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={submitting}
              placeholder="e.g. Wrong amount entered / Duplicate payment"
              className="w-full px-3.5 py-2.5 bg-[#f7f9ff] border border-[#dbe1ef] rounded-xl text-[12.5px] font-medium text-[#172342] placeholder:text-[#8692ad] focus:bg-white focus:border-[#4569ea] focus:ring-2 focus:ring-[#dce4ff] outline-none"
            />
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl bg-[#ffeff0] border border-[#f5c2c7] p-3 text-[11.5px] font-semibold text-[#b42332] leading-snug"
            >
              {errorMsg}
            </div>
          )}

          <p className="text-[10.5px] font-medium text-[#6b7a99] leading-relaxed">
            The receipt reference <strong>{receiptRef}</strong> stays preserved in audit records as <strong>Reversed</strong> and will never be recycled.
          </p>
        </div>

        {/* Footer */}
        <div className="flex gap-2.5 px-6 py-4 border-t border-[#edf1f9] bg-[#fafbff]">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="flex-1 py-2.5 px-4 rounded-full bg-white border border-[#dbe1ef] text-[#394464] text-[12.5px] font-bold hover:border-[#b7c5e8] cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={submitting}
            className="flex-1 py-2.5 px-4 rounded-full bg-[#e04855] hover:bg-[#c93643] text-white text-[12.5px] font-bold shadow-[0_6px_16px_#e0485530] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {submitting ? "Reversing..." : "Reverse receipt"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
