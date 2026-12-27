import React from "react";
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
      {/* 1. Students (Graduation Cap) */}
      <article
        className="fc-v3-stat"
        style={{ "--tint": "#e1eaff", "--hue": "#4569ea" }}
      >
        <div className="fc-v3-stat-top">Students</div>
        <strong>{safeTotal}</strong>
        <small>{scopeLabel}</small>
        <span className="fc-v3-metric-art" aria-hidden="true">
          <svg viewBox="0 0 100 100">
            <defs>
              <linearGradient id="fcSun0" x2=".65" y2="1">
                <stop stopColor="#91b8ff" />
                <stop offset="1" stopColor="#4569ea" />
              </linearGradient>
              <linearGradient id="fcDeep0" x2=".4" y2="1">
                <stop stopColor="#4569ea" />
                <stop offset="1" stopColor="#223da2" />
              </linearGradient>
            </defs>
            <path d="M22 43v19Q50 82 78 62V43" fill="url(#fcDeep0)" />
            <path d="M22 47v10Q51 76 78 57V47" fill="url(#fcSun0)" />
            <path d="M8 39q-5-3 0-6l39-17q3-1 6 0l39 17q4 2 3 7v3L51 64 6 43v-6" fill="url(#fcDeep0)" />
            <path d="M8 38q-4-2 0-5l39-17q3-1 6 0l39 17q5 3 0 5L53 57q-3 1-6 0Z" fill="url(#fcSun0)" stroke="#ffffff69" strokeWidth="1.4" />
            <path d="M50 36 16 49v17" stroke="#ffd267" strokeWidth="4" strokeLinecap="round" fill="none" />
            <circle cx="50" cy="36" r="5" fill="#ffdf84" />
            <path d="M13 66q3-4 6 0l3 10q-6 4-12 0Z" fill="#ffb638" />
            <circle cx="16" cy="64" r="4" fill="#ffe396" />
          </svg>
        </span>
      </article>

      {/* 2. With back due (Clock) */}
      <article
        className="fc-v3-stat"
        style={{ "--tint": "#ffebce", "--hue": "#ff992f" }}
      >
        <div className="fc-v3-stat-top">With back due</div>
        <strong>{Number(dueStudents || 0)}</strong>
        <small>{duePct}% of class</small>
        <span className="fc-v3-metric-art" aria-hidden="true">
          <svg viewBox="0 0 100 100">
            <defs>
              <linearGradient id="fcSun1" x2=".65" y2="1">
                <stop stopColor="#ffdb76" />
                <stop offset="1" stopColor="#ff992f" />
              </linearGradient>
              <linearGradient id="fcDeep1" x2=".4" y2="1">
                <stop stopColor="#ff992f" />
                <stop offset="1" stopColor="#ca5b11" />
              </linearGradient>
            </defs>
            <circle cx="53" cy="51" r="38" fill="url(#fcDeep1)" />
            <circle cx="48" cy="47" r="38" fill="url(#fcSun1)" stroke="#fff6df" strokeWidth="1.3" />
            <circle cx="48" cy="47" r="30" fill="#e79421" />
            <circle cx="48" cy="48" r="29" fill="#fff9eb" />
            <path d="M48 29v19l13 8" fill="none" stroke="#91491b" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="48" cy="48" r="4" fill="#fa992f" />
            <g fill="#ebad54">
              <circle cx="25" cy="48" r="2.3" />
              <circle cx="48" cy="71" r="2.3" />
              <circle cx="71" cy="48" r="2.3" />
            </g>
          </svg>
        </span>
      </article>

      {/* 3. No back due (Shield Check) */}
      <article
        className="fc-v3-stat"
        style={{ "--tint": "#d2f4eb", "--hue": "#12b38e" }}
      >
        <div className="fc-v3-stat-top">No back due</div>
        <strong>{Number(paidStudents || 0)}</strong>
        <small>{paidPct}% of class</small>
        <span className="fc-v3-metric-art" aria-hidden="true">
          <svg viewBox="0 0 100 100">
            <defs>
              <linearGradient id="fcSun2" x2=".65" y2="1">
                <stop stopColor="#79ecc9" />
                <stop offset="1" stopColor="#12b38e" />
              </linearGradient>
              <linearGradient id="fcDeep2" x2=".4" y2="1">
                <stop stopColor="#12b38e" />
                <stop offset="1" stopColor="#047d70" />
              </linearGradient>
            </defs>
            <path d="M53 10Q70 20 88 23Q91 76 53 91Q15 78 16 23Q36 20 53 10" fill="url(#fcDeep2)" />
            <path d="M48 7Q68 18 83 19Q87 69 48 86Q11 71 12 19Q30 17 48 7" fill="url(#fcSun2)" stroke="#b5ffea" strokeWidth="2" />
            <path d="M48 15Q62 23 76 25Q76 65 48 78Q22 66 20 25Q33 23 48 15" fill="none" stroke="#ffffff59" strokeWidth="2" />
            <path d="m32 46 11 11 21-24" fill="none" stroke="#079676" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
            <path d="m32 43 11 11 21-24" fill="none" stroke="white" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </article>

      {/* 4. Fees collected (Wallet) */}
      <article
        className="fc-v3-stat is-large-sum"
        style={{ "--tint": "#eae0ff", "--hue": "#8252e3" }}
      >
        <div className="fc-v3-stat-top">Fees collected</div>
        <strong>{formatToINR(collectedAmount || 0)}</strong>
        <small>Session {sessionLabel}</small>
        <span className="fc-v3-metric-art" aria-hidden="true">
          <svg viewBox="0 0 100 100">
            <defs>
              <linearGradient id="fcSun3" x2=".65" y2="1">
                <stop stopColor="#c29aff" />
                <stop offset="1" stopColor="#8252e3" />
              </linearGradient>
              <linearGradient id="fcDeep3" x2=".4" y2="1">
                <stop stopColor="#8252e3" />
                <stop offset="1" stopColor="#5029ad" />
              </linearGradient>
            </defs>
            <rect x="9" y="23" width="80" height="59" rx="13" fill="url(#fcDeep3)" />
            <rect x="18" y="20" width="59" height="36" rx="6" fill="#ffb948" transform="rotate(-14 18 20)" />
            <rect x="21" y="22" width="60" height="29" rx="5" fill="#ffe598" transform="rotate(-7 21 22)" />
            <rect x="8" y="29" width="82" height="50" rx="11" fill="url(#fcSun3)" stroke="#ffffff64" strokeWidth="1.6" />
            <path d="M26 42h19m-19 6h19m-16-6c14 0 14 13-2 13l12 12" stroke="white" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <rect x="61" y="45" width="34" height="22" rx="9" fill="url(#fcDeep3)" />
            <circle cx="72" cy="55" r="4" fill="#ffe4a2" />
          </svg>
        </span>
      </article>
    </section>
  );
};

export default FeeMetricCardsV3;
