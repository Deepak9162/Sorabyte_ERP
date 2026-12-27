import React from "react";
import { formatPaiseINR, formatPaymentCountToday } from "./collectionUtils";
import "./collection.css";

const CollectionWidget = ({
  totalPaise = 0,
  transactionCount = 0,
  hasLoaded = false,
  loading = false,
  isLive = false,
  error = "",
  onRetry,
  onOpenPayments,
  openButtonRef = null,
}) => {
  const showError = Boolean(error) && !loading;
  const showAmount = hasLoaded && !showError;

  return (
    <div className="sb-coll sb-coll-widget">
      <div className="sb-coll-card">
        <span className="sb-coll-icon-badge" aria-hidden="true">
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
        </span>

        <b className="sb-coll-label">TODAY’S COLLECTION</b>

        {showAmount ? (
          <strong className="sb-coll-amount">{formatPaiseINR(totalPaise)}</strong>
        ) : showError ? (
          <strong className="sb-coll-amount" aria-label="Collection unavailable">
            —
          </strong>
        ) : (
          <span className="sb-coll-skeleton" aria-label="Loading today's collection" />
        )}

        <footer className="sb-coll-card-footer">
          {showError ? (
            <div className="sb-coll-error-row" style={{ width: "100%" }}>
              <span>Unable to load</span>
              {onRetry && (
                <button
                  type="button"
                  className="sb-coll-retry"
                  onClick={onRetry}
                >
                  Retry
                </button>
              )}
            </div>
          ) : (
            <>
              <span>
                {showAmount
                  ? formatPaymentCountToday(transactionCount)
                  : "Loading payments…"}
              </span>
              {isLive && showAmount && !loading && (
                <span className="sb-coll-live">Live</span>
              )}
            </>
          )}
        </footer>
      </div>

      <div className="sb-coll-open-wrap">
        <button
          ref={openButtonRef}
          type="button"
          className="sb-coll-open"
          onClick={onOpenPayments}
        >
          <span>View Payments</span>
          <svg
            className="sb-ui-icon sb-icon-arrow"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M7 17 17 7M7 7h10v10" />
          </svg>
        </button>
      </div>
    </div>
  );
};

export default CollectionWidget;
