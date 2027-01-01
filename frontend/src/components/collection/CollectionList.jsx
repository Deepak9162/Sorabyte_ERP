import React, { useEffect, useRef } from "react";
import CollectionCard from "./CollectionCard";

const CollectionList = ({
  payments = [],
  loading = false,
  error = "",
  onRetry,
  scrollResetKey = "",
  busyReceipt = { id: "", action: "" },
  onDownloadReceipt,
  onShareWhatsApp,
}) => {
  const listRef = useRef(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
  }, [scrollResetKey, payments]);

  if (loading) {
    return (
      <div className="sb-coll-list" ref={listRef} aria-busy="true" aria-label="Loading payments">
        {[0, 1].map((idx) => (
          <div className="sb-coll-skeleton-card" key={idx} aria-hidden="true">
            <div className="sb-coll-skeleton-row">
              <div className="sb-coll-skel sb-coll-skel-name" />
              <div className="sb-coll-skel sb-coll-skel-amt" />
            </div>
            <div className="sb-coll-skel sb-coll-skel-meta" />
            <div className="sb-coll-skeleton-divider" />
            <div className="sb-coll-skeleton-grid">
              <div className="sb-coll-skel sb-coll-skel-line" />
              <div className="sb-coll-skel sb-coll-skel-line" />
              <div className="sb-coll-skel sb-coll-skel-line" />
              <div className="sb-coll-skel sb-coll-skel-line" />
            </div>
            <div className="sb-coll-skel sb-coll-skel-foot" />
          </div>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="sb-coll-list" ref={listRef}>
        <div className="sb-coll-empty" role="alert">
          <p>{error}</p>
          {onRetry && (
            <button
              type="button"
              className="sb-coll-retry"
              style={{ marginTop: 10 }}
              onClick={onRetry}
            >
              Retry
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!payments.length) {
    return (
      <div className="sb-coll-list" ref={listRef}>
        <p className="sb-coll-empty">No payments recorded for this date.</p>
      </div>
    );
  }

  return (
    <div className="sb-coll-list" ref={listRef}>
      {payments.map((payment, idx) => (
        <CollectionCard
          key={payment._id || payment.transactionId || payment.receiptNumber || idx}
          payment={payment}
          busyReceipt={busyReceipt}
          onDownloadReceipt={onDownloadReceipt}
          onShareWhatsApp={onShareWhatsApp}
        />
      ))}
    </div>
  );
};

export default CollectionList;
