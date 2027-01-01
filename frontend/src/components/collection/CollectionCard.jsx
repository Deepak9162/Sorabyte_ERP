import React from "react";
import { Download, Loader2, MessageCircle } from "lucide-react";
import {
  formatClassGroup,
  formatPaidTime,
  formatPaiseINR,
  formatPaymentDescription,
} from "./collectionUtils";

const normalizeWhatsAppPhone = (raw = "") => {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`;
  return digits;
};

const CollectionCard = ({
  payment,
  busyReceipt = { id: "", action: "" },
  onDownloadReceipt,
  onShareWhatsApp,
}) => {
  const amountPaise = Number.isFinite(Number(payment.amountPaise))
    ? Math.round(Number(payment.amountPaise))
    : Math.round(Number(payment.amount || 0) * 100);
  const receipt = payment.receiptNumber || payment.transactionId || "—";
  const txKey = String(payment._id || payment.transactionId || payment.receiptNumber || "");
  const isThisDownloading = busyReceipt.id === txKey && busyReceipt.action === "pdf";
  const isThisSharing = busyReceipt.id === txKey && busyReceipt.action === "wa";
  const isAnyBusy = Boolean(busyReceipt.id);

  const rawParentPhone =
    payment.parentPhone ||
    payment.whatsappNumber ||
    payment.emergencyContact ||
    payment.phone ||
    "";
  const waPhone = normalizeWhatsAppPhone(rawParentPhone);
  const safeFileBase = String(receipt !== "—" ? receipt : txKey || "receipt").replace(
    /[^a-zA-Z0-9_-]/g,
    "_"
  );
  const fileName = /^SCH-/i.test(safeFileBase)
    ? `${safeFileBase}.pdf`
    : `Receipt_${safeFileBase}.pdf`;

  return (
    <article className="sb-coll-payment">
      <header>
        <span className="sb-coll-student-name">
          {payment.studentName || "Student details unavailable"}
        </span>
        <span className="sb-coll-payment-amount">{formatPaiseINR(amountPaise)}</span>
      </header>
      <p className="sb-coll-class-line">
        {formatClassGroup(payment)}{" "}
        <span>· Adm. {payment.admissionNumber || "—"}</span>
      </p>
      <dl>
        <div>
          <dt>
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
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m12-14a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z" />
            </svg>
            Father:
          </dt>
          <dd> {payment.fatherName || "—"}</dd>
        </div>
        <div>
          <dt>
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
              <path d="M5 3l2 2 2-2 3 2 3-2 2 2 2-2v18l-2-2-2 2-3-2-3 2-2-2-2 2ZM9 9h6m-6 4h6m-6 4h3" />
            </svg>
            Payment:
          </dt>
          <dd> {formatPaymentDescription(payment)}</dd>
        </div>
        <div>
          <dt>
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
              <path d="M3 9h18M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm2 10h4" />
            </svg>
            Mode:
          </dt>
          <dd> {payment.paymentMode || "—"}</dd>
        </div>
        <div>
          <dt>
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
            Receipt:
          </dt>
          <dd> {receipt}</dd>
        </div>
        <div>
          <dt>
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
              <path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
            </svg>
            Address:
          </dt>
          <dd> {payment.address || "—"}</dd>
        </div>
      </dl>

      <div className="sb-coll-card-footer">
        <p className="sb-coll-paid-time">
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
            <path d="M12 7v5l3 2m7-2a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z" />
          </svg>
          Paid at: {formatPaidTime(payment.paymentDate)}
        </p>

        {txKey && (
          <div className="sb-coll-card-actions">
            <button
              type="button"
              className="sb-coll-action-btn sb-coll-action-btn--pdf"
              onClick={() => onDownloadReceipt?.(payment)}
              disabled={isAnyBusy}
              title={`Download ${fileName}`}
            >
              {isThisDownloading ? (
                <Loader2 size={14} className="sb-coll-spin" aria-hidden="true" />
              ) : (
                <Download size={14} aria-hidden="true" />
              )}
              <span>{isThisDownloading ? "Generating…" : "Receipt PDF"}</span>
            </button>

            <button
              type="button"
              className="sb-coll-action-btn sb-coll-action-btn--wa"
              onClick={() => onShareWhatsApp?.(payment)}
              disabled={isAnyBusy}
              title={
                waPhone
                  ? `Share receipt PDF on WhatsApp (+${waPhone})`
                  : "Parent WhatsApp number not available"
              }
            >
              {isThisSharing ? (
                <Loader2 size={14} className="sb-coll-spin" aria-hidden="true" />
              ) : (
                <MessageCircle size={14} aria-hidden="true" />
              )}
              <span>{isThisSharing ? "Preparing…" : "WhatsApp"}</span>
            </button>
          </div>
        )}
      </div>
    </article>
  );
};

export default CollectionCard;
