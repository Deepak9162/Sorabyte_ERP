import React from "react";
import { Clock, GraduationCap, ShieldCheck, Wallet } from "lucide-react";
import { formatToINR } from "../../utils/format";

const FeeMetricCardsV3 = ({
  totalStudents = 0,
  dueStudents = 0,
  paidStudents = 0,
  collectedAmount = 0,
  scopeLabel = "All classes",
  sessionLabel = "2026-27",
}) => {
  const safeTotal = Math.max(0, Number(totalStudents || 0));
  const duePct = safeTotal > 0 ? Math.round((Number(dueStudents || 0) / safeTotal) * 100) : 0;
  const paidPct = safeTotal > 0 ? Math.round((Number(paidStudents || 0) / safeTotal) * 100) : 0;

  return (
    <section className="fc-v3-stats" aria-label="Class fee summary">
      {/* 1. Students */}
      <article
        className="fc-v3-stat"
        style={{ "--tint": "#e1eaff", "--hue": "#4569ea" }}
      >
        <div className="fc-v3-stat-top">Students</div>
        <strong>{safeTotal}</strong>
        <small>{scopeLabel}</small>
        <span className="fc-v3-metric-icon fc-v3-metric-icon--indigo" aria-hidden="true">
          <GraduationCap size={34} strokeWidth={1.85} />
        </span>
      </article>

      {/* 2. With back due */}
      <article
        className="fc-v3-stat"
        style={{ "--tint": "#ffebce", "--hue": "#ff992f" }}
      >
        <div className="fc-v3-stat-top">With back due</div>
        <strong>{Number(dueStudents || 0)}</strong>
        <small>{duePct}% of class</small>
        <span className="fc-v3-metric-icon fc-v3-metric-icon--amber" aria-hidden="true">
          <Clock size={33} strokeWidth={1.85} />
        </span>
      </article>

      {/* 3. No back due */}
      <article
        className="fc-v3-stat"
        style={{ "--tint": "#d2f4eb", "--hue": "#12b38e" }}
      >
        <div className="fc-v3-stat-top">No back due</div>
        <strong>{Number(paidStudents || 0)}</strong>
        <small>{paidPct}% of class</small>
        <span className="fc-v3-metric-icon fc-v3-metric-icon--green" aria-hidden="true">
          <ShieldCheck size={34} strokeWidth={1.85} />
        </span>
      </article>

      {/* 4. Fees collected */}
      <article
        className="fc-v3-stat is-large-sum"
        style={{ "--tint": "#eae0ff", "--hue": "#8252e3" }}
      >
        <div className="fc-v3-stat-top">Fees collected</div>
        <strong>{formatToINR(collectedAmount || 0)}</strong>
        <small>Session {sessionLabel}</small>
        <span className="fc-v3-metric-icon fc-v3-metric-icon--purple" aria-hidden="true">
          <Wallet size={33} strokeWidth={1.85} />
        </span>
      </article>
    </section>
  );
};

export default FeeMetricCardsV3;
