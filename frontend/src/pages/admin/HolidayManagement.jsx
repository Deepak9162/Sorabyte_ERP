import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
  Sun,
} from 'lucide-react';
import {
  createHoliday,
  deleteHoliday,
  getHolidays,
  updateHoliday,
} from '../../services/holidayApi';
import { STALE_TIMES, queryKeys } from '../../lib/queryKeys';
import { invalidateHolidayQueries } from '../../lib/queryClient';
import { useToast } from '../../context/ToastContext';
import {
  CATEGORY_PRIORITY,
  HOLIDAY_CATEGORIES,
  IST_TIMEZONE,
  LEGEND_ITEMS,
  MONTH_NAMES,
  buildDateKey,
  computeHolidaySummary,
  formatHolidayDate,
  formatHolidayRange,
  getDaysInMonth,
  getFirstDayOfMonth,
  getHolidayCategory,
  getSelectableYears,
  getTodayISTParts,
  holidayOverlapsDateKey,
  holidayOverlapsYear,
  isSunday as checkIsSunday,
} from '../../utils/holidayUtils';
import HolidayFormModal from '../../components/holidays/HolidayFormModal';
import HolidayDayModal from '../../components/holidays/HolidayDayModal';
import '../../components/holidays/holidayCalendar.css';

const WEEKDAY_LABELS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

const pad2 = (n) => String(n).padStart(2, '0');

const formatLiveTimeIST = (date) =>
  date
    .toLocaleTimeString('en-IN', {
      timeZone: IST_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    })
    .toUpperCase();

const formatLiveDateIST = (date) =>
  date.toLocaleDateString('en-IN', {
    timeZone: IST_TIMEZONE,
    weekday: 'long',
    month: 'long',
    year: 'numeric',
  });

const HolidayManagement = () => {
  const { addToast } = useToast();
  const initialToday = useMemo(() => getTodayISTParts(), []);

  const [now, setNow] = useState(() => new Date());
  const [viewYear, setViewYear] = useState(initialToday.year);
  const [viewMonth, setViewMonth] = useState(initialToday.month);
  const [selectedDateKey, setSelectedDateKey] = useState(initialToday.key);
  const [listScope, setListScope] = useState('year'); // 'month' | 'year'

  const [detailDateKey, setDetailDateKey] = useState('');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingHoliday, setEditingHoliday] = useState(null);
  const [formDefaultDate, setFormDefaultDate] = useState('');
  const [formApiError, setFormApiError] = useState('');
  const [isMutating, setIsMutating] = useState(false);

  // Live clock pill ticks every 30s in Asia/Kolkata timezone
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const holidaysQuery = useQuery({
    queryKey: queryKeys.holidays.byYear(viewYear),
    staleTime: STALE_TIMES.ANALYTICS,
    refetchOnMount: 'always',
    queryFn: async () => {
      const data = await getHolidays({ year: viewYear });
      return Array.isArray(data) ? data : [];
    },
  });

  const allHolidays = useMemo(() => holidaysQuery.data || [], [holidaysQuery.data]);
  const activeHolidays = useMemo(
    () => allHolidays.filter((h) => h && h.status !== 'Inactive'),
    [allHolidays]
  );

  const todayKey = initialToday.key;
  const isLoading = holidaysQuery.isPending;
  const queryError =
    holidaysQuery.isError && !holidaysQuery.data
      ? holidaysQuery.error?.response?.data?.message || 'Failed to load holidays.'
      : '';

  // Dynamic selectable years (never hardcoded solely to 2026)
  const yearOptions = useMemo(() => {
    const base = new Set(getSelectableYears(activeHolidays, initialToday.year));
    for (let y = 2024; y <= 2030; y += 1) base.add(y);
    return Array.from(base).sort((a, b) => a - b);
  }, [activeHolidays, initialToday.year]);

  // Dynamic ongoing holiday highlight summary
  const summary = useMemo(
    () => computeHolidaySummary(activeHolidays, viewYear, todayKey),
    [activeHolidays, viewYear, todayKey]
  );

  // Month holidays overlapping the currently displayed month
  const monthHolidays = useMemo(() => {
    const firstKey = buildDateKey(viewYear, viewMonth, 1);
    const lastKey = buildDateKey(viewYear, viewMonth, getDaysInMonth(viewYear, viewMonth));
    return activeHolidays
      .filter((h) => {
        const s = holidayOverlapsDateKey(h, firstKey)
          ? firstKey
          : formatHolidayKey(h.startDate);
        const e = formatHolidayKey(h.endDate || h.startDate);
        return Boolean(s && e && s <= lastKey && e >= firstKey);
      })
      .sort((a, b) =>
        formatHolidayKey(a.startDate).localeCompare(formatHolidayKey(b.startDate))
      );
  }, [activeHolidays, viewYear, viewMonth]);

  // Year holidays overlapping currently displayed year
  const yearHolidays = useMemo(
    () =>
      activeHolidays
        .filter((h) => holidayOverlapsYear(h, viewYear))
        .sort((a, b) =>
          formatHolidayKey(a.startDate).localeCompare(formatHolidayKey(b.startDate))
        ),
    [activeHolidays, viewYear]
  );

  // Sunday count in currently displayed month
  const monthSundayCount = useMemo(() => {
    const days = getDaysInMonth(viewYear, viewMonth);
    let count = 0;
    for (let d = 1; d <= days; d += 1) {
      if (checkIsSunday(d, viewMonth + 1, viewYear)) count += 1;
    }
    return count;
  }, [viewYear, viewMonth]);

  // Exact 6-category legend dynamic counts
  const legendCounts = useMemo(() => {
    const counts = {
      casual: 0,
      national: 0,
      emergency: 0,
      festival: 0,
      vacation: 0,
      sunday: monthSundayCount,
    };
    yearHolidays.forEach((h) => {
      const key = getHolidayCategory(h.type).key;
      if (counts[key] !== undefined) counts[key] += 1;
    });
    return counts;
  }, [yearHolidays, monthSundayCount]);

  // Mini selected-day summary widget computations
  const miniSummary = useMemo(() => {
    const [sy, sm, sd] = String(selectedDateKey).split('-').map(Number);
    const daysInSelMonth = getDaysInMonth(sy, sm - 1);
    const pct = Math.min(100, Math.round((sd / daysInSelMonth) * 100));
    const selDateHolidays = activeHolidays.filter((h) =>
      holidayOverlapsDateKey(h, selectedDateKey)
    );
    const weekdayName = formatHolidayDate(selectedDateKey, { weekday: 'long' }).split(',')[0];
    const isSelSunday = checkIsSunday(sd, sm, sy);
    const statusText = selDateHolidays.length
      ? `${weekdayName} · ${selDateHolidays.length} holiday${selDateHolidays.length > 1 ? 's' : ''}`
      : isSelSunday
        ? `${weekdayName} · Weekly Off`
        : weekdayName;

    return {
      dayStr: pad2(sd),
      monthYearStr: `${MONTH_NAMES[sm - 1]} ${sy}`,
      pct,
      statusText,
      monthCountLabel: `${monthHolidays.length} in ${MONTH_NAMES[viewMonth].slice(0, 3)}`,
    };
  }, [selectedDateKey, activeHolidays, monthHolidays.length, viewMonth]);

  // Navigation
  const shiftMonth = (delta) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const jumpToToday = () => {
    const current = getTodayISTParts();
    setViewYear(current.year);
    setViewMonth(current.month);
    setSelectedDateKey(current.key);
    addToast('Jumped to today.', 'info');
  };

  // Modal handlers
  const openAddModal = (prefillDateKey = '') => {
    setDetailDateKey('');
    setEditingHoliday(null);
    setFormDefaultDate(prefillDateKey || selectedDateKey);
    setFormApiError('');
    setIsFormOpen(true);
  };

  const openEditModal = (holiday) => {
    setDetailDateKey('');
    setEditingHoliday(holiday);
    setFormDefaultDate('');
    setFormApiError('');
    setIsFormOpen(true);
  };

  const openDayDetails = (dateKey) => {
    setSelectedDateKey(dateKey);
    setDetailDateKey(dateKey);
  };

  const handleOpenListHoliday = (holiday) => {
    const startKey = formatHolidayKey(holiday.startDate);
    if (!startKey) return;
    const [sy, sm] = startKey.split('-').map(Number);
    setViewYear(sy);
    setViewMonth(sm - 1);
    openDayDetails(startKey);
  };

  const handleFormSubmit = async (payload) => {
    try {
      setIsMutating(true);
      setFormApiError('');

      if (editingHoliday) {
        await updateHoliday(editingHoliday._id, payload);
        addToast(`Updated "${payload.name}".`, 'success');
      } else {
        await createHoliday(payload);
        addToast(`Added "${payload.name}".`, 'success');
      }

      const [sy, sm] = String(payload.startDate).split('-').map(Number);
      if (sy && sm) {
        setViewYear(sy);
        setViewMonth(sm - 1);
        setSelectedDateKey(payload.startDate);
      }

      setIsFormOpen(false);
      setEditingHoliday(null);
      await invalidateHolidayQueries();
    } catch (err) {
      const msg = err?.response?.data?.message || 'Failed to save holiday.';
      setFormApiError(msg);
      addToast(msg, 'error');
    } finally {
      setIsMutating(false);
    }
  };

  const handleDeleteHoliday = async (id) => {
    try {
      setIsMutating(true);
      await deleteHoliday(id);
      setDetailDateKey('');
      addToast('Holiday removed successfully.', 'success');
      await invalidateHolidayQueries();
    } catch (err) {
      addToast(err?.response?.data?.message || 'Failed to delete holiday.', 'error');
    } finally {
      setIsMutating(false);
    }
  };

  // List scope rows
  const listItems = listScope === 'month' ? monthHolidays : yearHolidays;
  const listHeading =
    listScope === 'month'
      ? `${MONTH_NAMES[viewMonth]} Holidays`
      : `Holidays in ${viewYear}`;

  // Build calendar cells (leading + current + trailing overflow days)
  const calendarCells = useMemo(() => {
    const firstDow = getFirstDayOfMonth(viewYear, viewMonth);
    const daysInMonth = getDaysInMonth(viewYear, viewMonth);
    const prevMonthDays = getDaysInMonth(viewYear, viewMonth - 1);
    const cells = [];

    for (let i = firstDow - 1; i >= 0; i -= 1) {
      cells.push({
        key: `prev-${prevMonthDays - i}`,
        day: prevMonthDays - i,
        outside: true,
      });
    }

    for (let d = 1; d <= daysInMonth; d += 1) {
      const dateKey = buildDateKey(viewYear, viewMonth, d);
      const dayHolidays = activeHolidays.filter((h) =>
        holidayOverlapsDateKey(h, dateKey)
      );
      const sunday = checkIsSunday(d, viewMonth + 1, viewYear);
      const isToday = dateKey === todayKey;
      const isSelected = dateKey === selectedDateKey;

      // Exact priority order: National > Emergency > Festival > Vacation > Casual > Sunday
      let primaryCat = null;
      for (const p of CATEGORY_PRIORITY) {
        if (dayHolidays.some((h) => getHolidayCategory(h.type).key === p)) {
          primaryCat = HOLIDAY_CATEGORIES[p];
          break;
        }
      }

      cells.push({
        key: dateKey,
        dateKey,
        day: d,
        outside: false,
        dayHolidays,
        sunday,
        isToday,
        isSelected,
        primaryCat,
      });
    }

    const totalRendered = firstDow + daysInMonth;
    const remainder = totalRendered % 7;
    if (remainder !== 0) {
      const trailing = 7 - remainder;
      for (let d = 1; d <= trailing; d += 1) {
        cells.push({
          key: `next-${d}`,
          day: d,
          outside: true,
        });
      }
    }

    return cells;
  }, [viewYear, viewMonth, activeHolidays, todayKey, selectedDateKey]);

  const detailDayHolidays = useMemo(() => {
    if (!detailDateKey) return [];
    return activeHolidays.filter((h) => holidayOverlapsDateKey(h, detailDateKey));
  }, [activeHolidays, detailDateKey]);

  return (
    <div className="lfes-nh-page">
      {/* Sub-Header Row */}
      <section className="lfes-nh-subheader">
        <p className="lfes-nh-subtitle">
          Manage academic holidays, vacations, and emergency closures
        </p>
        <button
          type="button"
          className="lfes-nh-btn lfes-nh-btn--primary"
          onClick={() => openAddModal()}
        >
          <Plus size={16} strokeWidth={2.3} />
          Add Holiday
        </button>
      </section>

      {/* Ongoing Holiday Strip (auto-shows only when a holiday is active today in IST) */}
      {summary.ongoingList.length > 0 && (
        <div className="lfes-nh-ongoing-strip" role="status">
          <div className="lfes-nh-ongoing-left">
            <CalendarCheck size={17} />
            <span>
              <strong>Holiday Ongoing:</strong>{' '}
              {summary.ongoingList[0].name} (
              {formatHolidayRange(
                summary.ongoingList[0].startDate,
                summary.ongoingList[0].endDate
              )}
              ) — {summary.ongoingList[0]._status.shortNote}
            </span>
          </div>
          <button
            type="button"
            className="lfes-nh-btn lfes-nh-btn--soft"
            style={{ minHeight: 32, padding: '4px 12px', fontSize: '0.76rem' }}
            onClick={() => handleOpenListHoliday(summary.ongoingList[0])}
          >
            View Details
          </button>
        </div>
      )}

      {/* Error Bar */}
      {queryError && (
        <div className="lfes-nh-error-bar" role="alert">
          <span>{queryError}</span>
          <button
            type="button"
            className="lfes-nh-btn lfes-nh-btn--soft"
            style={{ minHeight: 32, padding: '4px 12px', fontSize: '0.76rem' }}
            onClick={() => holidaysQuery.refetch()}
          >
            <RefreshCw size={13} />
            Retry
          </button>
        </div>
      )}

      {/* Control Bar (NeuCalendar reference: Sun Clock Pill + Circular Nav + Month/Year Pills) */}
      <section className="lfes-nh-control-bar" aria-label="Calendar navigation">
        <div className="lfes-nh-clock-pill">
          <span className="lfes-nh-sun-badge" aria-hidden="true">
            <Sun size={22} strokeWidth={1.9} />
          </span>
          <div className="lfes-nh-clock-text">
            <strong>{formatLiveTimeIST(now)}</strong>
            <small>{formatLiveDateIST(now)}</small>
          </div>
        </div>

        <div className="lfes-nh-nav-controls">
          <button
            type="button"
            className="lfes-nh-circle-btn"
            aria-label="Previous month"
            title="Previous month"
            onClick={() => shiftMonth(-1)}
          >
            <ChevronLeft size={18} strokeWidth={2.2} />
          </button>
          <button
            type="button"
            className="lfes-nh-circle-btn"
            aria-label="Next month"
            title="Next month"
            onClick={() => shiftMonth(1)}
          >
            <ChevronRight size={18} strokeWidth={2.2} />
          </button>
          <button
            type="button"
            className="lfes-nh-pill-btn"
            onClick={jumpToToday}
          >
            Today
          </button>

          <select
            className="lfes-nh-pill-select lfes-nh-pill-select--month"
            aria-label="Select month"
            value={viewMonth}
            onChange={(e) => setViewMonth(Number(e.target.value))}
          >
            {MONTH_NAMES.map((name, idx) => (
              <option key={name} value={idx}>
                {name}
              </option>
            ))}
          </select>

          <select
            className="lfes-nh-pill-select lfes-nh-pill-select--year"
            aria-label="Select year"
            value={viewYear}
            onChange={(e) => setViewYear(Number(e.target.value))}
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Main Two-Column Workspace */}
      <main className="lfes-nh-workspace">
        {/* Left Column: Mini Day Widget + Holidays Card + 6-Category Legend */}
        <aside className="lfes-nh-left-col">
          {/* Mini Day Widget */}
          <section className="lfes-nh-card lfes-nh-mini-card" aria-label="Selected day summary">
            <div className="lfes-nh-mini-top">
              <div>
                <div className="lfes-nh-mini-num">{miniSummary.dayStr}</div>
                <div className="lfes-nh-mini-month">{miniSummary.monthYearStr}</div>
              </div>
              <div className="lfes-nh-mini-cal-icon" aria-hidden="true">
                <div className="lfes-nh-mini-cal-head" />
                <div className="lfes-nh-mini-cal-dots">
                  {Array.from({ length: 12 }).map((_, i) => (
                    <span key={i} />
                  ))}
                </div>
              </div>
            </div>

            <div>
              <div className="lfes-nh-progress-track">
                <div
                  className="lfes-nh-progress-fill"
                  style={{ width: `${miniSummary.pct}%` }}
                />
              </div>
              <div className="lfes-nh-progress-meta">
                <span>{miniSummary.statusText}</span>
                <span>{miniSummary.monthCountLabel}</span>
              </div>
            </div>
          </section>

          {/* Holidays List Card */}
          <section className="lfes-nh-card" aria-labelledby="nh-holidays-card-title">
            <div className="lfes-nh-card-head">
              <h2 id="nh-holidays-card-title">{listHeading}</h2>
              <select
                className="lfes-nh-mini-select"
                aria-label="Filter holiday list scope"
                value={listScope}
                onChange={(e) => setListScope(e.target.value)}
              >
                <option value="month">This Month</option>
                <option value="year">Full Year</option>
              </select>
            </div>

            <div className="lfes-nh-holiday-list">
              {isLoading ? (
                <div className="lfes-nh-skeleton" style={{ height: 96 }} />
              ) : listItems.length === 0 ? (
                <div className="lfes-nh-empty-list">
                  No holidays declared for this {listScope === 'month' ? 'month' : 'year'}.
                </div>
              ) : (
                listItems.map((h) => {
                  const cat = getHolidayCategory(h.type);
                  return (
                    <button
                      key={h._id}
                      type="button"
                      className="lfes-nh-holiday-pill"
                      onClick={() => handleOpenListHoliday(h)}
                    >
                      <span
                        className={`lfes-nh-dot cat-${cat.colorClass}`}
                        aria-hidden="true"
                      />
                      <span className="lfes-nh-pill-body">
                        <span className="lfes-nh-pill-title">{h.name}</span>
                        <span className="lfes-nh-pill-meta">
                          {formatHolidayRange(h.startDate, h.endDate)} · {h.type}
                        </span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <button
              type="button"
              className="lfes-nh-add-inline"
              onClick={() => openAddModal()}
            >
              <Plus size={15} strokeWidth={2.3} />
              Add New Holiday
            </button>
          </section>

          {/* 6-Category Color Legend Card */}
          <section className="lfes-nh-card" aria-labelledby="nh-legend-title">
            <h2 id="nh-legend-title" className="lfes-nh-legend-heading">
              Holiday Categories
            </h2>
            <div className="lfes-nh-legend-grid">
              {LEGEND_ITEMS.map((cat) => (
                <div key={cat.key} className={`lfes-nh-legend-item cat-${cat.colorClass}`}>
                  <span className="lfes-nh-legend-left">
                    <span className="lfes-nh-legend-swatch" aria-hidden="true" />
                    <span>{cat.label}</span>
                  </span>
                  <span
                    className="lfes-nh-legend-count"
                    title={cat.key === 'sunday' ? 'Sundays this month' : 'Holidays this year'}
                  >
                    {legendCounts[cat.key] ?? 0}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </aside>

        {/* Right Column: Monthly Calendar Grid */}
        <section className="lfes-nh-card lfes-nh-cal-card" aria-label="Monthly Holiday Calendar">
          <div className="lfes-nh-cal-head">
            <div>
              <h2>
                {MONTH_NAMES[viewMonth]} {viewYear}
              </h2>
              <p className="lfes-nh-cal-sub">
                Click any highlighted date to view full holiday details
              </p>
            </div>
            <div className="lfes-nh-stat-pills">
              <span className="lfes-nh-stat-chip">
                {monthHolidays.length} Holiday{monthHolidays.length === 1 ? '' : 's'}
              </span>
              <span className="lfes-nh-stat-chip">{monthSundayCount} Sundays</span>
            </div>
          </div>

          <div className="lfes-nh-weekdays" aria-hidden="true">
            {WEEKDAY_LABELS.map((wd, idx) => (
              <span key={wd} className={idx === 0 ? 'wk-sun' : ''}>
                {wd}
              </span>
            ))}
          </div>

          {isLoading ? (
            <div className="lfes-nh-skeleton" style={{ height: 520 }} />
          ) : (
            <div className="lfes-nh-grid" role="grid">
              {calendarCells.map((cell) => {
                if (cell.outside) {
                  return (
                    <div
                      key={cell.key}
                      className="lfes-nh-day outside-month"
                      aria-hidden="true"
                    >
                      <div className="lfes-nh-day-top">
                        <span className="lfes-nh-day-num">{pad2(cell.day)}</span>
                      </div>
                    </div>
                  );
                }

                const classes = ['lfes-nh-day'];
                if (cell.sunday) classes.push('is-sunday');
                if (cell.primaryCat) classes.push(`has-cat-${cell.primaryCat.colorClass}`);
                if (cell.isToday) classes.push('is-today');
                if (cell.isSelected) classes.push('is-selected');

                const maxTags = 2;
                const labelParts = [formatHolidayDate(cell.dateKey)];
                if (cell.sunday) labelParts.push('Sunday Weekly Off');
                cell.dayHolidays.forEach((h) =>
                  labelParts.push(`${h.name} (${getHolidayCategory(h.type).label})`)
                );

                return (
                  <button
                    key={cell.key}
                    type="button"
                    className={classes.join(' ')}
                    aria-label={labelParts.join(', ')}
                    onClick={() => openDayDetails(cell.dateKey)}
                  >
                    <div className="lfes-nh-day-top">
                      <span className="lfes-nh-day-num">{pad2(cell.day)}</span>
                      <span className="lfes-nh-day-dots">
                        {cell.dayHolidays.slice(0, 4).map((h) => (
                          <span
                            key={h._id}
                            className={`lfes-nh-day-dot dot-${getHolidayCategory(h.type).colorClass}`}
                            aria-hidden="true"
                          />
                        ))}
                        {cell.dayHolidays.length === 0 && cell.sunday && (
                          <span className="lfes-nh-day-dot dot-sunday" aria-hidden="true" />
                        )}
                      </span>
                    </div>

                    <div className="lfes-nh-day-tags">
                      {cell.dayHolidays.slice(0, maxTags).map((h) => {
                        const c = getHolidayCategory(h.type);
                        return (
                          <span
                            key={h._id}
                            className={`lfes-nh-day-tag cat-${c.colorClass}`}
                            title={`${h.name} (${c.label})`}
                          >
                            {h.name}
                          </span>
                        );
                      })}
                      {cell.dayHolidays.length > maxTags && (
                        <span className="lfes-nh-day-more">
                          +{cell.dayHolidays.length - maxTags} more
                        </span>
                      )}
                      {cell.dayHolidays.length === 0 && cell.sunday && (
                        <span className="lfes-nh-day-tag sunday-tag">Sunday</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Day & Holiday Details Modal */}
      {detailDateKey && (
        <HolidayDayModal
          key={detailDateKey}
          dateKey={detailDateKey}
          dayHolidays={detailDayHolidays}
          referenceDateKey={todayKey}
          isDeleting={isMutating}
          onClose={() => setDetailDateKey('')}
          onAddHoliday={openAddModal}
          onEditHoliday={openEditModal}
          onDeleteHoliday={handleDeleteHoliday}
        />
      )}

      {/* Add / Edit Holiday Modal */}
      {isFormOpen && (
        <HolidayFormModal
          key={editingHoliday?._id || `new-${formDefaultDate}`}
          holiday={editingHoliday}
          defaultDateKey={formDefaultDate}
          isSubmitting={isMutating}
          apiError={formApiError}
          onClose={() => {
            setIsFormOpen(false);
            setEditingHoliday(null);
            setFormApiError('');
          }}
          onSubmit={handleFormSubmit}
        />
      )}
    </div>
  );
};

// Small internal wrapper to avoid importing toISTDateKey twice
function formatHolidayKey(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export default HolidayManagement;
