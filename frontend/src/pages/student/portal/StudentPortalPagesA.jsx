import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  Phone,
  CheckCircle2,
  Clock,
  Wallet,
} from 'lucide-react';
import api from '../../../services/api';
import { SpAvatar, SpBadge, SpEmptyState, SpIcon } from './StudentPortalShared';
import {
  computeAttendanceRate,
  formatClassLabel,
  formatDayMonth,
  formatIstDateLong,
  formatMoney,
  formatShortDate,
  getFirstName,
  getGreeting,
  toIsoDateKey,
} from './studentPortalUtils';

const MONTH_LABELS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const buildHolidayDateMap = (holidays = []) => {
  const map = new Map();
  if (!Array.isArray(holidays)) return map;
  holidays.forEach((h) => {
    const startKey = String(h?.startDate || '').slice(0, 10);
    const endKey = String(h?.endDate || h?.startDate || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startKey) || !/^\d{4}-\d{2}-\d{2}$/.test(endKey)) return;
    const [sy, sm, sd] = startKey.split('-').map(Number);
    const [ey, em, ed] = endKey.split('-').map(Number);
    const cursor = new Date(Date.UTC(sy, sm - 1, sd));
    const end = new Date(Date.UTC(ey, em - 1, ed));
    let guard = 0;
    while (cursor <= end && guard < 400) {
      const key = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}-${String(cursor.getUTCDate()).padStart(2, '0')}`;
      if (!map.has(key)) {
        map.set(key, h.name || 'Holiday');
      }
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      guard += 1;
    }
  });
  return map;
};

const parseYearMonthKey = (dateInput) => {
  if (!dateInput) return null;
  const s = String(dateInput).trim();
  const isoMatch = s.match(/^(\d{4})-(\d{2})/);
  if (isoMatch) {
    return { year: Number(isoMatch[1]), monthIdx: Number(isoMatch[2]) - 1 };
  }
  const dt = new Date(dateInput);
  if (Number.isNaN(dt.getTime())) return null;
  return { year: dt.getFullYear(), monthIdx: dt.getMonth() };
};

const parseAttendanceMonths = (attendanceBundle, fallbackAdmissionDate = null) => {
  const records =
    attendanceBundle?.report?.records ||
    attendanceBundle?.report?.attendance ||
    attendanceBundle?.analysis?.records ||
    [];
  const holidayMap = buildHolidayDateMap(attendanceBundle?.holidays || []);
  const byMonth = new Map();

  const ensureMonth = (year, monthIdx) => {
    const ym = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
    if (!byMonth.has(ym)) {
      byMonth.set(ym, {
        key: ym,
        year,
        monthIdx,
        label: `${MONTH_LABELS[monthIdx]} ${year}`,
        days: {},
        holidayNames: {},
      });
    }
    return byMonth.get(ym);
  };

  if (Array.isArray(records)) {
    records.forEach((rec) => {
      const dtStr = rec.date || rec.attendanceDate;
      const dt = new Date(dtStr);
      if (Number.isNaN(dt.getTime())) return;
      const monthObj = ensureMonth(dt.getFullYear(), dt.getMonth());
      const statusRaw = String(rec.status || '').toLowerCase();
      let mapped = 'unmarked';
      if (statusRaw.startsWith('p')) mapped = 'present';
      else if (statusRaw.startsWith('a')) mapped = 'absent';
      else if (statusRaw.startsWith('h') || statusRaw.includes('holiday')) mapped = 'holiday';
      monthObj.days[dt.getDate()] = mapped;
    });
  }

  // Dynamically fill continuous months from admissionDate (or earliest record) through today (e.g. Jan 2027)
  const todayYm = parseYearMonthKey(attendanceBundle?.today) || parseYearMonthKey(new Date());
  const admYm = parseYearMonthKey(attendanceBundle?.admissionDate || fallbackAdmissionDate);
  const existingKeys = Array.from(byMonth.keys()).sort();
  const earliestRecYm = existingKeys.length ? parseYearMonthKey(`${existingKeys[0]}-01`) : null;
  const latestRecYm = existingKeys.length ? parseYearMonthKey(`${existingKeys[existingKeys.length - 1]}-01`) : null;

  const toLinear = (ym) => ym.year * 12 + ym.monthIdx;
  let startLin = null;
  if (admYm && earliestRecYm) startLin = Math.min(toLinear(admYm), toLinear(earliestRecYm));
  else if (admYm) startLin = toLinear(admYm);
  else if (earliestRecYm) startLin = toLinear(earliestRecYm);
  else if (todayYm) startLin = toLinear(todayYm);

  let endLin = todayYm ? toLinear(todayYm) : startLin;
  if (latestRecYm && endLin !== null) {
    endLin = Math.max(endLin, toLinear(latestRecYm));
  }

  if (startLin !== null && endLin !== null && endLin >= startLin) {
    // Safety cap: at most 60 continuous months (5 years)
    const cappedStart = Math.max(startLin, endLin - 59);
    for (let lin = cappedStart; lin <= endLin; lin += 1) {
      ensureMonth(Math.floor(lin / 12), lin % 12);
    }
  }

  // Overlay official active holidays & Sunday weekly offs on unmarked days
  byMonth.forEach((monthObj) => {
    const daysInMonth = new Date(monthObj.year, monthObj.monthIdx + 1, 0).getDate();
    for (let d = 1; d <= daysInMonth; d += 1) {
      const dateKey = `${monthObj.year}-${String(monthObj.monthIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const officialHolidayName = holidayMap.get(dateKey);
      const isSunday = new Date(monthObj.year, monthObj.monthIdx, d).getDay() === 0;
      const existing = monthObj.days[d];

      if (officialHolidayName && (!existing || existing === 'unmarked' || existing === 'holiday')) {
        monthObj.days[d] = 'holiday';
        monthObj.holidayNames[d] = officialHolidayName;
      } else if (isSunday && (!existing || existing === 'unmarked' || existing === 'holiday')) {
        monthObj.days[d] = 'holiday';
        monthObj.holidayNames[d] = monthObj.holidayNames[d] || 'Sunday (Weekly Off)';
      }
    }
  });

  return Array.from(byMonth.values()).sort((a, b) => a.key.localeCompare(b.key));
};

const summarizeMonth = (monthObj) => {
  if (!monthObj) return { present: 0, absent: 0, holiday: 0, unmarked: 0, rate: null };
  const daysInMonth = new Date(monthObj.year, monthObj.monthIdx + 1, 0).getDate();
  let present = 0;
  let absent = 0;
  let holiday = 0;
  let unmarked = 0;
  for (let d = 1; d <= daysInMonth; d += 1) {
    const st = monthObj.days[d] || 'unmarked';
    if (st === 'present') present += 1;
    else if (st === 'absent') absent += 1;
    else if (st === 'holiday') holiday += 1;
    else unmarked += 1;
  }
  return {
    present,
    absent,
    holiday,
    unmarked,
    daysInMonth,
    rate: computeAttendanceRate(present, absent),
  };
};

/* ──────────────────────────────────────────────
   Page 02 — Dashboard / Home (NO Quick Access!)
   ────────────────────────────────────────────── */
export const HomePage = ({
  profile,
  attendance,
  fees,
  homework = [],
  notices = [],
  onNavigate,
  onOpenModal,
  institute,
}) => {
  const classLabel = formatClassLabel(profile?.className, profile?.section);
  const sessionLabel = profile?.session || '—';
  const photo = profile?.studentPhoto || profile?.photoUrl || '';

  const months = useMemo(
    () => parseAttendanceMonths(attendance, profile?.admissionDate),
    [attendance, profile?.admissionDate]
  );
  const latestMonth = useMemo(() => {
    if (!months.length) return null;
    for (let i = months.length - 1; i >= 0; i -= 1) {
      const hasMarked = Object.values(months[i].days || {}).some(
        (v) => v === 'present' || v === 'absent'
      );
      if (hasMarked) return months[i];
    }
    return months[months.length - 1];
  }, [months]);
  const attSummary = useMemo(() => summarizeMonth(latestMonth), [latestMonth]);

  const activeFeeSession =
    fees?.bySession?.[sessionLabel] ||
    (fees?.sessions?.length ? fees.bySession?.[fees.sessions[0]] : null);
  const feeDue = activeFeeSession?.summary?.due ?? 0;

  const latestHw = homework[0] || null;
  const latestNotice = notices[0] || null;
  const todayIso = toIsoDateKey(new Date());
  const todayHwCount = homework.filter((h) => toIsoDateKey(h.homeworkDate) === todayIso).length || homework.length;

  return (
    <>
      <section className="lfes-sp-hero">
        <div className="lfes-sp-hero-top-meta">
          <span className="lfes-sp-hero-date">
            <Calendar size={13} />
            <time>{formatIstDateLong()}</time>
          </span>
          <span className="lfes-sp-chip">Session {sessionLabel}</span>
        </div>

        <div className="lfes-sp-hero-main-row">
          <div className="lfes-sp-hero-identity">
            <SpAvatar src={photo} name={profile?.fullName} />
            <div style={{ minWidth: 0 }}>
              <h1>
                {getGreeting()}, <span>{getFirstName(profile?.fullName)}</span>
              </h1>
              <div className="lfes-sp-hero-chips">
                <span className="lfes-sp-chip">{classLabel}</span>
                <span className="lfes-sp-chip">Roll No. {profile?.rollNumber || '—'}</span>
              </div>
            </div>
          </div>

          <button type="button" className="lfes-sp-btn" onClick={() => onNavigate('Profile')}>
            <SpIcon name="Profile" size={15} />
            My Profile
          </button>
        </div>
      </section>

      {/* Strictly 2x2 KPI Grid across desktop, tablet, and narrow mobile */}
      <section className="lfes-sp-kpi-grid" aria-label="Overview metrics">
        <button type="button" className="lfes-sp-kpi-card" onClick={() => onNavigate('Attendance')}>
          <div className="lfes-sp-kpi-icon lfes-sp-tone-ok">
            <SpIcon name="Attendance" size={20} />
          </div>
          <div className="lfes-sp-kpi-body">
            <div className="lfes-sp-kpi-label">Attendance</div>
            <div className="lfes-sp-kpi-value lfes-sp-tabular">
              {attSummary.rate !== null ? `${attSummary.rate}%` : '—'}
            </div>
            <div className="lfes-sp-kpi-sub">{latestMonth ? latestMonth.label : 'No logs yet'}</div>
          </div>
        </button>

        <button type="button" className="lfes-sp-kpi-card" onClick={() => onNavigate('Fees')}>
          <div className={`lfes-sp-kpi-icon ${feeDue > 0 ? 'lfes-sp-tone-warn' : 'lfes-sp-tone-ok'}`}>
            <SpIcon name="Fees" size={20} />
          </div>
          <div className="lfes-sp-kpi-body">
            <div className="lfes-sp-kpi-label">Fees</div>
            <div className="lfes-sp-kpi-value lfes-sp-tabular">
              {feeDue > 0 ? `${formatMoney(feeDue)} due` : 'All paid'}
            </div>
            <div className="lfes-sp-kpi-sub">Current session</div>
          </div>
        </button>

        <button type="button" className="lfes-sp-kpi-card" onClick={() => onNavigate('Homework')}>
          <div className="lfes-sp-kpi-icon lfes-sp-tone-info">
            <SpIcon name="Homework" size={20} />
          </div>
          <div className="lfes-sp-kpi-body">
            <div className="lfes-sp-kpi-label">Homework</div>
            <div className="lfes-sp-kpi-value lfes-sp-tabular">{todayHwCount} assigned</div>
            <div className="lfes-sp-kpi-sub">{latestHw ? formatDayMonth(latestHw.homeworkDate) : 'Up to date'}</div>
          </div>
        </button>

        <button type="button" className="lfes-sp-kpi-card" onClick={() => onNavigate('Notices')}>
          <div className="lfes-sp-kpi-icon lfes-sp-tone-purple">
            <SpIcon name="Notices" size={20} />
          </div>
          <div className="lfes-sp-kpi-body">
            <div className="lfes-sp-kpi-label">Notices</div>
            <div className="lfes-sp-kpi-value lfes-sp-tabular">{notices.length} notices</div>
            <div className="lfes-sp-kpi-sub">School and class</div>
          </div>
        </button>
      </section>

      {/* Bottom Preview Grid: EXACTLY 1 Homework + EXACTLY 1 Notice */}
      <section className="lfes-sp-dashboard-bottom">
        <div className="lfes-sp-card">
          <div className="lfes-sp-card-hdr">
            <h2 className="lfes-sp-card-title">
              Homework {latestHw ? `· ${formatDayMonth(latestHw.homeworkDate)}` : ''}
            </h2>
            <button type="button" className="lfes-sp-link-btn" onClick={() => onNavigate('Homework')}>
              View all <ArrowRight size={13} />
            </button>
          </div>
          {latestHw ? (
            <button
              type="button"
              className="lfes-sp-item-card"
              onClick={() =>
                onOpenModal({
                  tag: latestHw.subjectName || 'Homework',
                  title: latestHw.title,
                  body: latestHw.description,
                  meta: [
                    { label: 'Due Date', value: formatShortDate(latestHw.submissionDate) },
                    { label: 'Teacher', value: latestHw.teacherName },
                    { label: 'Assigned', value: formatShortDate(latestHw.homeworkDate) },
                    { label: 'Type', value: latestHw.homeworkType },
                  ],
                })
              }
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <span className="lfes-sp-chip lfes-sp-tone-info">{latestHw.subjectName}</span>
                <span className="lfes-sp-card-sub">Due {formatDayMonth(latestHw.submissionDate)}</span>
              </div>
              <h4>{latestHw.title}</h4>
              <p>{latestHw.description}</p>
            </button>
          ) : (
            <SpEmptyState message="No homework assigned right now." icon="Homework" />
          )}
        </div>

        <div className="lfes-sp-card">
          <div className="lfes-sp-card-hdr">
            <h2 className="lfes-sp-card-title">School notices</h2>
            <button type="button" className="lfes-sp-link-btn" onClick={() => onNavigate('Notices')}>
              View all <ArrowRight size={13} />
            </button>
          </div>
          {latestNotice ? (
            <button
              type="button"
              className="lfes-sp-notice-row"
              onClick={() =>
                onOpenModal({
                  tag: 'School Notice',
                  title: latestNotice.title,
                  body: latestNotice.content,
                  meta: [
                    { label: 'Published by', value: latestNotice.publisher },
                    { label: 'Date', value: formatShortDate(latestNotice.createdAt) },
                  ],
                })
              }
            >
              <div className="lfes-sp-notice-icon">
                <SpIcon name="Notices" size={18} />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '3px', flexWrap: 'wrap' }}>
                  <span className="lfes-sp-chip lfes-sp-tone-purple">School notice</span>
                  <span className="lfes-sp-card-sub">{formatShortDate(latestNotice.createdAt)}</span>
                </div>
                <div style={{ fontWeight: 700, color: 'var(--sp-ink)', fontSize: '14px' }}>
                  {latestNotice.title}
                </div>
              </div>
            </button>
          ) : (
            <SpEmptyState message="No active notices right now." icon="Notices" />
          )}
        </div>
      </section>

      <section className="lfes-sp-card lfes-sp-footer-card">
        <div>
          <h3>School Notice</h3>
          <p>Need a correction to your school record or student details?</p>
        </div>
        <button
          type="button"
          className="lfes-sp-btn"
          onClick={() => {
            const officePhone = institute?.phone || '+91 00000 00000';
            const officeWa = institute?.whatsapp || '+91 00000 00000';
            const officeEmail = institute?.email || 'lfesCity@email.com';
            const telHref = `tel:${officePhone.replace(/[^\d+]/g, '')}`;
            const waDigits = officeWa.replace(/\D/g, '');
            const waHref = `https://wa.me/${waDigits.length === 10 ? `91${waDigits}` : waDigits}`;

            onOpenModal({
              tag: 'School Office',
              title: institute?.schoolName || 'School Administration',
              body: 'Contact the school office during working hours for record corrections.',
              meta: [
                { label: 'Office Phone', value: officePhone, href: telHref },
                { label: 'WhatsApp Support', value: officeWa, href: waHref, external: true },
                { label: 'Email', value: officeEmail, href: `mailto:${officeEmail}` },
                { label: 'Office Timings', value: 'Mon – Sat | 8:00 AM – 2:00 PM' },
                { label: 'Sunday & Holidays', value: 'Closed' },
                { label: 'Address', value: institute?.address || 'School Campus' },
              ],
              footer: (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <a href={telHref} className="lfes-sp-btn lfes-sp-btn-primary" style={{ padding: '10px 10px' }}>
                    <Phone size={14} /> Call Now
                  </a>
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="lfes-sp-btn"
                    style={{ padding: '10px 10px' }}
                  >
                    WhatsApp
                  </a>
                </div>
              ),
            });
          }}
        >
          <Phone size={14} />
          Contact school office
        </button>
      </section>
    </>
  );
};

/* ──────────────────────────────────────────────
   Page 03 — Attendance
   ────────────────────────────────────────────── */
export const AttendancePage = ({ profile, attendance }) => {
  const sessionLabel = profile?.session || 'Current Session';
  const months = useMemo(
    () => parseAttendanceMonths(attendance, profile?.admissionDate),
    [attendance, profile?.admissionDate]
  );
  const [selectedKey, setSelectedKey] = useState(null);
  const todayKey = useMemo(() => {
    const t = attendance?.today;
    if (typeof t === 'string' && /^\d{4}-\d{2}/.test(t)) return t.slice(0, 7);
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }, [attendance?.today]);

  const safeIdx = useMemo(() => {
    if (!months.length) return 0;
    if (selectedKey) {
      const found = months.findIndex((m) => m.key === selectedKey);
      if (found >= 0) return found;
    }
    const todayIdx = months.findIndex((m) => m.key === todayKey);
    if (todayIdx >= 0) return todayIdx;
    return months.length - 1;
  }, [months, selectedKey, todayKey]);

  const activeMonth = months[safeIdx] || null;
  const summary = useMemo(() => summarizeMonth(activeMonth), [activeMonth]);

  const leadingBlanks = activeMonth
    ? new Date(activeMonth.year, activeMonth.monthIdx, 1).getDay()
    : 0;
  const ratePct = summary.rate ?? 0;

  return (
    <>
      <div className="lfes-sp-page-hdr">
        <div>
          <h1>My Attendance</h1>
          <p>Session {sessionLabel}</p>
        </div>
        {months.length > 0 && (
          <div className="lfes-sp-select-group">
            <label htmlFor="sp-att-month">Month</label>
            <select
              id="sp-att-month"
              className="lfes-sp-select"
              value={safeIdx}
              onChange={(e) => {
                const picked = months[Number(e.target.value)];
                if (picked) setSelectedKey(picked.key);
              }}
            >
              {months.map((m, idx) => (
                <option key={m.key} value={idx}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {!activeMonth ? (
        <div className="lfes-sp-card">
          <SpEmptyState
            message={`No attendance records are available for Session ${sessionLabel} yet.`}
            icon="Attendance"
          />
        </div>
      ) : (
        <div className="lfes-sp-columns lfes-sp-attendance-layout">
          <div className="lfes-sp-card">
            <div className="lfes-sp-cal-controls">
              <button
                type="button"
                className="lfes-sp-icon-btn"
                disabled={safeIdx <= 0}
                onClick={() => {
                  const prev = months[safeIdx - 1];
                  if (prev) setSelectedKey(prev.key);
                }}
                aria-label="Previous month"
              >
                <ChevronLeft size={16} />
              </button>
              <h3>{activeMonth.label}</h3>
              <button
                type="button"
                className="lfes-sp-icon-btn"
                disabled={safeIdx >= months.length - 1}
                onClick={() => {
                  const next = months[safeIdx + 1];
                  if (next) setSelectedKey(next.key);
                }}
                aria-label="Next month"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            <div className="lfes-sp-cal-grid">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div key={d} className="lfes-sp-cal-wd">
                  {d}
                </div>
              ))}
              {Array.from({ length: leadingBlanks }).map((_, i) => (
                <div key={`blank-${i}`} />
              ))}
              {Array.from({ length: summary.daysInMonth }).map((_, idx) => {
                const day = idx + 1;
                const st = activeMonth.days[day] || 'unmarked';
                const short = st === 'present' ? 'Pre' : st === 'absent' ? 'Abs' : st === 'holiday' ? 'Hol' : '';
                const dayTitle =
                  st === 'holiday' && activeMonth.holidayNames?.[day]
                    ? `${day} ${activeMonth.label}: ${activeMonth.holidayNames[day]}`
                    : `${day} ${activeMonth.label}: ${st}`;
                return (
                  <div
                    key={day}
                    className={`lfes-sp-cal-day is-${st}`}
                    title={dayTitle}
                  >
                    <span>{day}</span>
                    {short && <small>{short}</small>}
                  </div>
                );
              })}
            </div>

            <div className="lfes-sp-legend">
              <span><i style={{ background: 'var(--sp-ok-dot)' }} /> Present</span>
              <span><i style={{ background: 'var(--sp-err-dot)' }} /> Absent</span>
              <span><i style={{ background: 'var(--sp-info-dot)' }} /> Holiday</span>
              <span><i style={{ background: 'var(--sp-muted)' }} /> Unmarked</span>
            </div>
          </div>

          <div className="lfes-sp-card">
            <div className="lfes-sp-card-hdr">
              <h2 className="lfes-sp-card-title">Monthly summary</h2>
              <span className="lfes-sp-card-sub">{activeMonth.label}</span>
            </div>
            <div className="lfes-sp-donut-wrap">
              <div
                className="lfes-sp-donut"
                style={{
                  background: `conic-gradient(var(--sp-ok-dot) 0 ${ratePct}%, var(--sp-bg-well) ${ratePct}% 100%)`,
                }}
              >
                <div className="lfes-sp-donut-inner">
                  <strong className="lfes-sp-tabular">
                    {summary.rate !== null ? `${summary.rate}%` : '—'}
                  </strong>
                  <span>Attendance</span>
                </div>
              </div>

              <div className="lfes-sp-summary-list">
                <div className="lfes-sp-summary-item">
                  <span>Present</span>
                  <strong className="lfes-sp-tabular" style={{ color: 'var(--sp-ok-ink)' }}>
                    {summary.present}
                  </strong>
                </div>
                <div className="lfes-sp-summary-item">
                  <span>Absent</span>
                  <strong className="lfes-sp-tabular" style={{ color: 'var(--sp-err-ink)' }}>
                    {summary.absent}
                  </strong>
                </div>
                <div className="lfes-sp-summary-item">
                  <span>Holiday</span>
                  <strong className="lfes-sp-tabular" style={{ color: 'var(--sp-info-ink)' }}>
                    {summary.holiday}
                  </strong>
                </div>
                <div className="lfes-sp-summary-item">
                  <span>Unmarked</span>
                  <strong className="lfes-sp-tabular">{summary.unmarked}</strong>
                </div>
              </div>
              <p style={{ margin: 0, fontSize: '11.5px', color: 'var(--sp-muted)', textAlign: 'center' }}>
                Rate = Present ÷ (Present + Absent). Holidays &amp; unmarked days are excluded.
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

/* ──────────────────────────────────────────────
   Page 04 — Fees (Read-Only)
   ────────────────────────────────────────────── */
export const FeesPage = ({ fees }) => {
  const sessions = fees?.sessions || [];
  const [selectedSession, setSelectedSession] = useState(sessions[0] || '');
  const activeKey = selectedSession && fees?.bySession?.[selectedSession] ? selectedSession : sessions[0] || '';
  const data = activeKey ? fees?.bySession?.[activeKey] : null;

  return (
    <>
      <div className="lfes-sp-page-hdr">
        <div>
          <h1>My Fees</h1>
          <p>Fee status and payment history</p>
        </div>
        {sessions.length > 0 && (
          <div className="lfes-sp-select-group">
            <label htmlFor="sp-fee-session">Session</label>
            <select
              id="sp-fee-session"
              className="lfes-sp-select"
              value={activeKey}
              onChange={(e) => setSelectedSession(e.target.value)}
            >
              {sessions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {!data ? (
        <div className="lfes-sp-card">
          <SpEmptyState message="No fee ledger records found for your account yet." icon="Fees" />
        </div>
      ) : (
        <>
          <div className="lfes-sp-stats-3">
            <div className="lfes-sp-card" style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div className="lfes-sp-kpi-icon lfes-sp-tone-indigo">
                <Wallet size={20} />
              </div>
              <div>
                <div className="lfes-sp-kpi-label">Total Fees</div>
                <div className="lfes-sp-kpi-value lfes-sp-tabular">{formatMoney(data.summary.total)}</div>
              </div>
            </div>

            <div className="lfes-sp-card" style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div className="lfes-sp-kpi-icon lfes-sp-tone-ok">
                <CheckCircle2 size={20} />
              </div>
              <div>
                <div className="lfes-sp-kpi-label">Paid</div>
                <div className="lfes-sp-kpi-value lfes-sp-tabular">{formatMoney(data.summary.paid)}</div>
              </div>
            </div>

            <div className="lfes-sp-card" style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div className={`lfes-sp-kpi-icon ${data.summary.due > 0 ? 'lfes-sp-tone-warn' : 'lfes-sp-tone-ok'}`}>
                <Clock size={20} />
              </div>
              <div>
                <div className="lfes-sp-kpi-label">Due</div>
                <div className="lfes-sp-kpi-value lfes-sp-tabular">{formatMoney(data.summary.due)}</div>
              </div>
            </div>
          </div>

          <div className="lfes-sp-card">
            <div className="lfes-sp-card-hdr">
              <h2 className="lfes-sp-card-title">Monthly Fees</h2>
              <span className="lfes-sp-card-sub">Tuition &amp; Transport</span>
            </div>
            <div className="lfes-sp-table-wrap">
              <table className="lfes-sp-table">
                <thead>
                  <tr>
                    <th>Month</th>
                    <th className="lfes-sp-num">Fee</th>
                    <th className="lfes-sp-num">Paid</th>
                    <th className="lfes-sp-num">Due</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(data.months || []).map((m) => {
                    const matchedReceipts = (data.payments || []).filter((p) =>
                      (p.allocations || []).some((a) => a.month === m.month && a.amount > 0)
                    );
                    const tone = m.status === 'Paid' ? 'ok' : m.status === 'Partially Paid' ? 'warn' : 'err';
                    return (
                      <tr key={m.month}>
                        <td>
                          {matchedReceipts.length > 0 ? (
                            <details className="lfes-sp-receipt">
                              <summary>{m.month}</summary>
                              <div className="lfes-sp-receipt-body">
                                {matchedReceipts.map((r) => {
                                  const alloc = (r.allocations || []).find((a) => a.month === m.month);
                                  return (
                                    <div key={r._id} style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                                      <span>{r.receiptNumber} · {formatShortDate(r.paymentDate)}</span>
                                      <strong>{formatMoney(alloc?.amount || 0)}</strong>
                                    </div>
                                  );
                                })}
                              </div>
                            </details>
                          ) : (
                            <strong style={{ color: 'var(--sp-ink)' }}>{m.month}</strong>
                          )}
                        </td>
                        <td className="lfes-sp-num">{formatMoney(m.fee)}</td>
                        <td className="lfes-sp-num">{formatMoney(m.received)}</td>
                        <td className="lfes-sp-num">{formatMoney(m.due)}</td>
                        <td>
                          <SpBadge label={m.isWaived ? 'Waived' : m.status} tone={tone} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lfes-sp-card">
            <div className="lfes-sp-card-hdr">
              <h2 className="lfes-sp-card-title">Payment History</h2>
              <span className="lfes-sp-card-sub">{(data.payments || []).length} receipts</span>
            </div>
            {(data.payments || []).length === 0 ? (
              <SpEmptyState message="No payment receipts recorded for this session." icon="Fees" />
            ) : (
              <div className="lfes-sp-table-wrap">
                <table className="lfes-sp-table">
                  <thead>
                    <tr>
                      <th>Paid on</th>
                      <th>Receipt number</th>
                      <th className="lfes-sp-num">Amount</th>
                      <th>Applied to</th>
                      <th>Mode</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.payments.map((p) => (
                      <tr key={p._id}>
                        <td>{formatShortDate(p.paymentDate)}</td>
                        <td style={{ fontWeight: 700, color: 'var(--sp-ink)', fontFamily: 'monospace' }}>
                          {p.receiptNumber}
                        </td>
                        <td className="lfes-sp-num" style={{ fontWeight: 700, color: 'var(--sp-ink)' }}>
                          {formatMoney(p.amount)}
                        </td>
                        <td>
                          {(p.allocations || []).map((a) => (
                            <div key={a.month}>
                              {a.month}: {formatMoney(a.amount)}
                            </div>
                          ))}
                          {(p.customFees || []).map((c, idx) => (
                            <div key={`${c.name}-${idx}`}>
                              {c.name}: {formatMoney(c.amount)}
                            </div>
                          ))}
                        </td>
                        <td>
                          <span className="lfes-sp-chip">{p.paymentMode}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
};

/* ──────────────────────────────────────────────
   Page 05 — Homework
   ────────────────────────────────────────────── */
export const HomeworkPage = ({ homework = [], onOpenModal }) => {
  const dates = useMemo(() => {
    const uniq = Array.from(new Set(homework.map((h) => toIsoDateKey(h.homeworkDate)).filter(Boolean)));
    return uniq.sort((a, b) => b.localeCompare(a));
  }, [homework]);

  const [selectedDate, setSelectedDate] = useState(dates[0] || '');
  const activeDate = selectedDate && dates.includes(selectedDate) ? selectedDate : dates[0] || '';
  const visible = useMemo(
    () => (activeDate ? homework.filter((h) => toIsoDateKey(h.homeworkDate) === activeDate) : homework),
    [homework, activeDate]
  );

  const handleDownloadAttachment = async (e, hw) => {
    e.stopPropagation();
    if (!hw.attachment?.downloadUrl) return;
    try {
      const pathOnly = hw.attachment.downloadUrl.replace(/^\/api/, '');
      const res = await api.get(pathOnly, { responseType: 'blob' });
      const url = window.URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = hw.attachment.fileName || 'homework-attachment';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      // Silent fallback
    }
  };

  return (
    <>
      <div className="lfes-sp-page-hdr">
        <div>
          <h1>Homework</h1>
          <p>Daily class assignments from the last 7 days</p>
        </div>
      </div>

      {dates.length > 0 && (
        <div className="lfes-sp-day-strip" role="group" aria-label="Homework dates">
          {dates.map((d) => (
            <button
              key={d}
              type="button"
              className="lfes-sp-day-pill"
              aria-pressed={activeDate === d}
              onClick={() => setSelectedDate(d)}
            >
              {formatDayMonth(d)}
            </button>
          ))}
        </div>
      )}

      {visible.length === 0 ? (
        <div className="lfes-sp-card">
          <SpEmptyState message="No homework assigned for the selected date." icon="Homework" />
        </div>
      ) : (
        <div className="lfes-sp-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {visible.map((hw) => (
            <button
              key={hw._id}
              type="button"
              className="lfes-sp-item-card"
              onClick={() =>
                onOpenModal({
                  tag: hw.subjectName || 'Homework',
                  title: hw.title,
                  body: hw.description,
                  meta: [
                    { label: 'Due Date', value: formatShortDate(hw.submissionDate) },
                    { label: 'Teacher', value: hw.teacherName },
                    { label: 'Assigned', value: formatShortDate(hw.homeworkDate) },
                    { label: 'Type', value: hw.homeworkType },
                  ],
                  footer: hw.attachment?.downloadUrl ? (
                    <button
                      type="button"
                      className="lfes-sp-btn lfes-sp-btn-primary"
                      onClick={(ev) => handleDownloadAttachment(ev, hw)}
                    >
                      <Download size={14} /> Download {hw.attachment.fileName}
                    </button>
                  ) : null,
                })
              }
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                <span className="lfes-sp-chip lfes-sp-tone-info">{hw.subjectName}</span>
                <span className="lfes-sp-card-sub">
                  Due {formatShortDate(hw.submissionDate)} · {hw.teacherName}
                </span>
              </div>
              <h4>{hw.title}</h4>
              <p>{hw.description}</p>
            </button>
          ))}
        </div>
      )}
    </>
  );
};
