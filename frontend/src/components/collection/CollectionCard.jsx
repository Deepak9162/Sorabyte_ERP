import React from "react";
import {
  formatClassGroup,
  formatPaidTime,
  formatPaiseINR,
  formatPaymentDescription,
} from "./collectionUtils";

const CollectionCard = ({ payment }) => {
  const amountPaise = Number.isFinite(Number(payment.amountPaise))
    ? Math.round(Number(payment.amountPaise))
    : Math.round(Number(payment.amount || 0) * 100);
  const receipt = payment.receiptNumber || payment.transactionId || "—";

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
    </article>
  );
};

export default CollectionCard;
