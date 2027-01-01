import React, { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, CornerUpLeft } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import SchoolLogo from "../components/ui/SchoolLogo";
import "./notFound.css";

/**
 * Floating 3D-inspired browser window + fractured document illustration.
 * Uses semantic CSS classes from notFound.css so Light & Dark themes
 * render cleanly without hard-coded palettes.
 */
const MissingPageIllustration = () => (
  <svg
    className="nf-illustration"
    viewBox="0 0 360 205"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    role="img"
    aria-label="Illustration of a browser window displaying a missing document"
  >
    <defs>
      <filter id="nfWinShadow" x="-15%" y="-15%" width="135%" height="145%">
        <feDropShadow dx="0" dy="14" stdDeviation="14" floodColor="#1b1f40" floodOpacity="0.16" />
      </filter>
      <filter id="nfDocShadow" x="-25%" y="-25%" width="150%" height="160%">
        <feDropShadow dx="0" dy="8" stdDeviation="7" floodColor="#1b1f40" floodOpacity="0.16" />
      </filter>
      <filter id="nfChipShadow" x="-30%" y="-30%" width="160%" height="170%">
        <feDropShadow dx="0" dy="6" stdDeviation="6" floodColor="#1b1f40" floodOpacity="0.18" />
      </filter>
      <linearGradient id="nfAccentGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" className="nf-svg-hero-grad-start" />
        <stop offset="100%" className="nf-svg-hero-grad-end" />
      </linearGradient>
    </defs>

    {/* Ground shadow */}
    <ellipse
      className="nf-svg-shadow nf-shadow-ellipse"
      cx="180"
      cy="186"
      rx="108"
      ry="9"
    />

    {/* Back tilted sheet for subtle 3D depth */}
    <g transform="rotate(-5.5 180 104)">
      <rect
        className="nf-svg-back-sheet"
        x="72"
        y="34"
        width="216"
        height="132"
        rx="14"
        strokeWidth="1.2"
      />
    </g>

    {/* Main floating browser window */}
    <g filter="url(#nfWinShadow)">
      <rect
        className="nf-svg-window"
        x="68"
        y="28"
        width="224"
        height="140"
        rx="14"
        strokeWidth="1.2"
      />

      {/* Deep Navy Top Header Bar */}
      <path
        className="nf-svg-topbar"
        d="M68 42C68 34.268 74.268 28 82 28H278C285.732 28 292 34.268 292 42V58H68V42Z"
      />

      {/* Window Controls */}
      <circle className="nf-svg-dot-accent" cx="84" cy="43" r="3.4" />
      <circle className="nf-svg-dot-muted" cx="95" cy="43" r="3.4" />
      <circle className="nf-svg-dot-muted" cx="106" cy="43" r="3.4" />

      {/* Address bar */}
      <rect
        className="nf-svg-urlbar"
        x="120"
        y="35"
        width="156"
        height="16"
        rx="8"
        strokeWidth="0.9"
      />
      <rect x="131" y="41.5" width="46" height="3" rx="1.5" fill="#ffffff" fillOpacity="0.45" />
      <rect x="182" y="41.5" width="22" height="3" rx="1.5" fill="#ffffff" fillOpacity="0.22" />

      {/* Subtle layout skeleton inside browser viewport */}
      <rect className="nf-svg-skeleton" x="84" y="72" width="38" height="80" rx="6" />
      <rect className="nf-svg-skeleton-strong" x="90" y="80" width="26" height="6" rx="3" />
      <rect className="nf-svg-skeleton" x="90" y="92" width="22" height="5" rx="2.5" opacity="0.7" />
      <rect className="nf-svg-skeleton" x="90" y="102" width="26" height="5" rx="2.5" opacity="0.7" />
      <rect className="nf-svg-skeleton" x="90" y="112" width="18" height="5" rx="2.5" opacity="0.7" />

      {/* Faint background lines right panel */}
      <rect className="nf-svg-skeleton" x="134" y="72" width="142" height="10" rx="5" opacity="0.65" />
      <rect className="nf-svg-skeleton" x="134" y="140" width="142" height="12" rx="6" opacity="0.45" />
    </g>

    {/* Elevated 3D broken document centered over right pane */}
    <g filter="url(#nfDocShadow)">
      {/* Upper half of document (slightly offset up-left) */}
      <g transform="translate(-3, -3) rotate(-2.5 198 102)">
        {/* Subtle 3D thickness edge */}
        <path
          className="nf-svg-doc-edge"
          d="M178 73H212L224 85V106L210 101L200 109L188 103L178 109V73Z"
        />
        {/* Face */}
        <path
          className="nf-svg-doc-face"
          d="M176 70H210L222 82V103L208 98L198 106L186 100L176 106V70Z"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        {/* Corner fold */}
        <path
          className="nf-svg-doc-fold"
          d="M210 70V82H222L210 70Z"
          strokeWidth="1"
          strokeLinejoin="round"
        />
        {/* Document content lines */}
        <rect className="nf-svg-doc-line" x="184" y="80" width="19" height="3.2" rx="1.6" />
        <rect className="nf-svg-doc-line" x="184" y="87" width="30" height="3.2" rx="1.6" />
        <rect className="nf-svg-doc-line" x="184" y="94" width="22" height="3.2" rx="1.6" />
      </g>

      {/* Clean architectural gap indicator */}
      <line
        className="nf-svg-crack-line"
        x1="173"
        y1="108"
        x2="225"
        y2="108"
        strokeWidth="1.3"
        strokeDasharray="3.5 3.5"
        strokeLinecap="round"
      />

      {/* Lower half of document (slightly offset down-right) */}
      <g transform="translate(3, 4) rotate(2.5 202 126)">
        <path
          className="nf-svg-doc-edge"
          d="M180 116L190 110L202 116L212 108L226 113V140C226 143.314 223.314 146 220 146H186C182.686 146 180 143.314 180 140V116Z"
        />
        <path
          className="nf-svg-doc-face"
          d="M178 113L188 107L200 113L210 105L224 110V137C224 140.314 221.314 143 218 143H184C180.686 143 178 140.314 178 137V113Z"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <rect className="nf-svg-doc-line" x="186" y="120" width="28" height="3.2" rx="1.6" />
        <rect className="nf-svg-doc-line" x="186" y="127" width="19" height="3.2" rx="1.6" />
        <rect className="nf-svg-skeleton-strong" x="186" y="134" width="12" height="3" rx="1.5" />
      </g>
    </g>

    {/* Top-right floating 3D status chip (X / Missing Route) */}
    <g filter="url(#nfChipShadow)" transform="translate(274, 16)">
      <rect
        className="nf-svg-badge-card"
        x="0"
        y="0"
        width="36"
        height="36"
        rx="11"
        strokeWidth="1.2"
      />
      <circle className="nf-svg-badge-ring" cx="18" cy="18" r="10.5" />
      <path
        className="nf-svg-accent-stroke"
        d="M14.5 14.5L21.5 21.5M21.5 14.5L14.5 21.5"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    </g>

    {/* Bottom-left subtle floating search / missing tile */}
    <g filter="url(#nfChipShadow)" transform="translate(46, 128)">
      <rect
        className="nf-svg-badge-card"
        x="0"
        y="0"
        width="34"
        height="34"
        rx="10"
        strokeWidth="1.2"
      />
      <circle
        cx="16"
        cy="15.5"
        r="5.5"
        stroke="url(#nfAccentGrad)"
        strokeWidth="2"
        fill="none"
      />
      <path
        d="M20.2 19.7L23.5 23"
        stroke="url(#nfAccentGrad)"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </g>

    {/* Tiny restrained geometric accents */}
    <circle className="nf-svg-accent-fill" cx="318" cy="96" r="3" opacity="0.32" />
    <circle className="nf-svg-accent-fill" cx="44" cy="70" r="2.5" opacity="0.28" />
    <rect
      className="nf-svg-accent-fill"
      x="306"
      y="148"
      width="7"
      height="7"
      rx="2"
      transform="rotate(20 309.5 151.5)"
      opacity="0.22"
    />
  </svg>
);

const NotFound = ({
  code = "404",
  title = "Oops! Page Not Found",
  description = "The page you're looking for doesn't exist, has been moved, or may no longer be available.",
  supportText = "Need assistance? Contact your system administrator.",
}) => {
  const navigate = useNavigate();
  const { user, loading } = useAuth();

  // Dashboard route respects auth state without creating fake routes
  const dashboardPath = !loading && !user ? "/login" : "/dashboard";

  useEffect(() => {
    const previousTitle = document.title;
    document.title = `${code} — Page Not Found | Sorabyte Public School ERP`;
    return () => {
      document.title = previousTitle;
    };
  }, [code]);

  const handleBackToDashboard = () => {
    navigate(dashboardPath, { replace: false });
  };

  const handleGoBack = () => {
    const historyIdx = typeof window !== "undefined" ? window.history.state?.idx ?? 0 : 0;
    if (historyIdx > 0 && window.history.length > 1) {
      navigate(-1);
    } else {
      navigate(dashboardPath, { replace: true });
    }
  };

  return (
    <div className="nf-page">
      <div className="nf-bg-grid" aria-hidden="true" />

      {/* Top School Branding */}
      <header className="nf-brand">
        <div className="nf-brand-logo-wrap">
          <SchoolLogo className="nf-brand-logo" />
        </div>
        <div className="nf-brand-text">
          <div className="nf-brand-name-row">
            <span className="nf-brand-name">SORABYTE PUBLIC SCHOOL</span>
            <span className="nf-brand-pill">ERP</span>
          </div>
        </div>
      </header>

      {/* Main Centered Error Card */}
      <main className="nf-main" aria-labelledby="nf-heading">
        <section className="nf-visual-card">
          <div className="nf-hero">
            <div className="nf-code-row">
              <div className="nf-illustration-wrap">
                <MissingPageIllustration />
              </div>
              <p className="nf-code" aria-label={`Error ${code}`}>
                {code}
              </p>
            </div>
          </div>

          <h1 id="nf-heading" className="nf-title">
            {title}
          </h1>

          <p className="nf-description">{description}</p>

          <div className="nf-actions">
            <button
              type="button"
              className="nf-btn nf-btn-primary"
              onClick={handleBackToDashboard}
            >
              <ArrowLeft className="nf-btn-icon" aria-hidden="true" />
              <span>Back to Dashboard</span>
            </button>

            <button
              type="button"
              className="nf-btn nf-btn-secondary"
              onClick={handleGoBack}
            >
              <CornerUpLeft className="nf-btn-icon" aria-hidden="true" />
              <span>Go Back</span>
            </button>
          </div>

          <p className="nf-support">{supportText}</p>
        </section>
      </main>

      <footer className="nf-footer-meta">
        © {new Date().getFullYear()} Sorabyte Public School • Academic ERP Portal
      </footer>
    </div>
  );
};

export default NotFound;
