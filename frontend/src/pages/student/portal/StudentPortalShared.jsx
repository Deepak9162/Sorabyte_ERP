import React, { useEffect } from 'react';
import {
  Home,
  CalendarCheck,
  Wallet,
  BookOpen,
  NotebookPen,
  Megaphone,
  Award,
  ClipboardCheck,
  IdCard,
  UserRound,
  Sun,
  Moon,
  Monitor,
  X,
} from 'lucide-react';
import { getInitials, NAV_ITEMS } from './studentPortalUtils';

const SP_ICON_MAP = {
  Home,
  Attendance: CalendarCheck,
  Fees: Wallet,
  Homework: BookOpen,
  Notes: NotebookPen,
  Notices: Megaphone,
  Results: Award,
  TestResults: ClipboardCheck,
  IDCard: IdCard,
  Profile: UserRound,
};

export const SpIcon = ({ name, size = 18, className = '' }) => {
  const IconComp = SP_ICON_MAP[name] || Home;
  return <IconComp size={size} strokeWidth={1.8} className={className} />;
};

export const SpThemeSwitch = ({ pref, onChange }) => (
  <div className="lfes-sp-theme-switch" role="group" aria-label="Theme preference">
    {[
      { id: 'light', label: 'Light theme', icon: Sun },
      { id: 'system', label: 'System theme', icon: Monitor },
      { id: 'dark', label: 'Dark theme', icon: Moon },
    ].map((opt) => (
      <button
        key={opt.id}
        type="button"
        className="lfes-sp-theme-btn"
        aria-pressed={pref === opt.id}
        aria-label={opt.label}
        title={opt.label}
        onClick={() => onChange(opt.id)}
      >
        {React.createElement(opt.icon, { size: 14, strokeWidth: 1.9 })}
      </button>
    ))}
  </div>
);

export const SpAvatar = ({ src, name, className = '' }) => (
  <div className={`lfes-sp-avatar ${className}`.trim()}>
    {src ? <img src={src} alt={name || 'Student'} /> : <span>{getInitials(name)}</span>}
  </div>
);

export const SpBadge = ({ label, tone = 'neutral' }) => (
  <span className={`lfes-sp-badge lfes-sp-tone-${tone}`}>{label}</span>
);

export const SpEmptyState = ({ message, icon = 'Home' }) => (
  <div className="lfes-sp-empty">
    <div className="lfes-sp-empty-icon">
      <SpIcon name={icon} size={20} />
    </div>
    <p style={{ margin: 0, fontSize: '13px', fontWeight: 600 }}>{message}</p>
  </div>
);

export const SpDetailModal = ({ modal, onClose }) => {
  useEffect(() => {
    if (!modal) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal, onClose]);

  if (!modal) return null;

  return (
    <div
      className="lfes-sp-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={modal.title || 'Details'}
      onClick={onClose}
    >
      <div className="lfes-sp-modal" onClick={(e) => e.stopPropagation()}>
        <div className="lfes-sp-card-hdr" style={{ marginBottom: '12px' }}>
          <div style={{ minWidth: 0 }}>
            {modal.tag && (
              <span className="lfes-sp-chip" style={{ marginBottom: '6px' }}>
                {modal.tag}
              </span>
            )}
            <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--sp-ink)' }}>
              {modal.title}
            </h3>
          </div>
          <button
            type="button"
            className="lfes-sp-icon-btn"
            aria-label="Close modal"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        {modal.body && (
          <p
            style={{
              margin: '0 0 11px',
              fontSize: '13px',
              color: 'var(--sp-ink-secondary)',
              whiteSpace: 'pre-line',
              lineHeight: 1.5,
            }}
          >
            {modal.body}
          </p>
        )}

        {Array.isArray(modal.meta) && modal.meta.length > 0 && (
          <div className="lfes-sp-modal-meta">
            {modal.meta.map((m) => (
              <div key={m.label} className="lfes-sp-modal-meta-item">
                <div className="lfes-sp-modal-meta-label">{m.label}</div>
                {m.href ? (
                  <a
                    href={m.href}
                    target={m.external ? '_blank' : undefined}
                    rel={m.external ? 'noopener noreferrer' : undefined}
                    className="lfes-sp-modal-meta-val is-link"
                  >
                    {m.value || '—'}
                  </a>
                ) : (
                  <div className="lfes-sp-modal-meta-val">{m.value || '—'}</div>
                )}
              </div>
            ))}
          </div>
        )}

        {modal.footer && <div>{modal.footer}</div>}
      </div>
    </div>
  );
};

export const SpQuickSheet = ({ open, activePage, onSelect, onClose, themePref, onThemeChange }) => {
  if (!open) return null;
  return (
    <div
      className="lfes-sp-backdrop lfes-sp-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Student Portal Navigation"
      onClick={onClose}
    >
      <div className="lfes-sp-modal lfes-sp-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="lfes-sp-card-hdr" style={{ marginBottom: '6px' }}>
          <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>All Modules</h3>
          <button type="button" className="lfes-sp-icon-btn" onClick={onClose} aria-label="Close menu">
            <X size={16} />
          </button>
        </div>
        <div className="lfes-sp-sheet-grid">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className="lfes-sp-sheet-tile"
              aria-current={activePage === item.id ? 'page' : undefined}
              onClick={() => {
                onSelect(item.id);
                onClose();
              }}
            >
              <SpIcon name={item.id} size={17} />
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        <div
          style={{
            marginTop: '14px',
            paddingTop: '12px',
            borderTop: '1px solid var(--sp-line)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
          }}
        >
          <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--sp-ink-secondary)' }}>
            Appearance
          </span>
          <SpThemeSwitch pref={themePref} onChange={onThemeChange} />
        </div>
      </div>
    </div>
  );
};

export const SpExamReportCard = ({ title, subtitle, rows = [], pdfAction }) => {
  const validRows = Array.isArray(rows) ? rows : [];
  const totalMax = validRows.reduce((s, r) => s + (Number(r.maxMarks) || 0), 0);
  const totalObt = validRows.reduce((s, r) => s + (r.isAbsent ? 0 : Number(r.obtained) || 0), 0);
  const percentage = totalMax > 0 ? ((totalObt / totalMax) * 100).toFixed(1) : '0.0';
  const allPass =
    validRows.length > 0 &&
    validRows.every((r) => !r.isAbsent && (Number(r.obtained) || 0) >= (Number(r.passingMarks) || 0));

  return (
    <div className="lfes-sp-card">
      <div className="lfes-sp-card-hdr">
        <div>
          <h2 className="lfes-sp-card-title">{title}</h2>
          <span className="lfes-sp-card-sub">
            {subtitle ? `${subtitle} · ` : ''}
            {validRows.length} subjects
          </span>
        </div>
        {pdfAction}
      </div>

      <div className="lfes-sp-table-wrap">
        <table className="lfes-sp-table">
          <thead>
            <tr>
              <th>Subject</th>
              <th className="lfes-sp-num">Full marks</th>
              <th className="lfes-sp-num">Passing</th>
              <th className="lfes-sp-num">Obtained</th>
            </tr>
          </thead>
          <tbody>
            {validRows.map((row) => {
              const max = Number(row.maxMarks) || 100;
              const obt = row.isAbsent ? 0 : Number(row.obtained) || 0;
              const pct = Math.max(0, Math.min(100, Math.round((obt / max) * 100)));
              return (
                <tr key={row.subject}>
                  <td style={{ fontWeight: 700, color: 'var(--sp-ink)' }}>{row.subject}</td>
                  <td className="lfes-sp-num">{row.maxMarks}</td>
                  <td className="lfes-sp-num">{row.passingMarks}</td>
                  <td className="lfes-sp-num">
                    <div className="lfes-sp-marks-cell">
                      <div className="lfes-sp-marks-bar" aria-hidden="true">
                        <i style={{ width: `${pct}%` }} />
                      </div>
                      <strong className="lfes-sp-tabular" style={{ color: 'var(--sp-ink)' }}>
                        {row.isAbsent ? 'ABS' : row.obtained}
                      </strong>
                    </div>
                  </td>
                </tr>
              );
            })}
            <tr>
              <td style={{ fontWeight: 800, color: 'var(--sp-ink)' }}>Total</td>
              <td className="lfes-sp-num" style={{ fontWeight: 800, color: 'var(--sp-ink)' }}>
                {totalMax}
              </td>
              <td className="lfes-sp-num">—</td>
              <td className="lfes-sp-num" style={{ fontWeight: 800, color: 'var(--sp-ink)' }}>
                {totalObt}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="lfes-sp-results-footer">
        <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--sp-ink)' }}>
          Percentage <span className="lfes-sp-tabular" style={{ color: 'var(--sp-accent)' }}>{percentage}%</span>
        </div>
        <SpBadge label={allPass ? 'Passed' : 'Needs improvement'} tone={allPass ? 'ok' : 'warn'} />
      </div>
    </div>
  );
};
