import React from "react";
import { formatPaiseINR } from "./collectionUtils";

const CollectionSummary = ({
  totalPaise = 0,
  transactionCount = 0,
  loading = false,
  error = "",
}) => {
  const showValues = !loading && !error;
  return (
    <div className="sb-coll-summary" aria-live="polite">
      <div className="sb-coll-sum-card sb-is-total">
        <span>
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
            <path d="M20 8V6a2 2 0 0 0-2-2H6a3 3 0 0 0 0 6h14a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a3 3 0 0 1-3-3V7m19 6h-5a2 2 0 0 0 0 4h5" />
          </svg>
          TOTAL COLLECTED
        </span>
        <strong>{showValues ? formatPaiseINR(totalPaise) : "—"}</strong>
      </div>

      <div className="sb-coll-sum-card sb-is-count">
        <span>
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
          TOTAL PAYMENTS
        </span>
        <strong>{showValues ? transactionCount : "—"}</strong>
      </div>
    </div>
  );
};

export default CollectionSummary;
