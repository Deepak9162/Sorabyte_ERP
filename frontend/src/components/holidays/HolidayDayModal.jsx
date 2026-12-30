import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  formatDurationLabel,
  formatHolidayDate,
  formatHolidayRange,
  getApplicableLabel,
  getHolidayCategory,
  getHolidayStatus,
  isSunday,
} from '../../utils/holidayUtils';

const HolidayDayModal = ({
  dateKey,
  dayHolidays = [],
  referenceDateKey,
  isDeleting = false,
  onClose,
  onAddHoliday,
  onEditHoliday,
  onDeleteHoliday,
}) => {
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  useEffect(() => {
    const handleKey = (e) => {
      if (e.key === 'Escape' && !isDeleting) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isDeleting, onClose]);

  const [y, m, d] = String(dateKey).split('-').map(Number);
  const sunday = y && m && d ? isSunday(d, m, y) : false;
  const heading = formatHolidayDate(dateKey, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return createPortal(
    <div
      className="lfes-nh-portal lfes-nh-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="nh-detail-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isDeleting) onClose();
      }}
    >
      <div className="lfes-nh-modal">
        <div className="lfes-nh-modal-head">
          <h2 id="nh-detail-modal-title">{heading || 'Holiday Details'}</h2>
          <button
            type="button"
            className="lfes-nh-modal-close"
            aria-label="Close dialog"
            disabled={isDeleting}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="lfes-nh-modal-body">
          {dayHolidays.length === 0 && !sunday ? (
            <>
              <p className="lfes-nh-detail-heading">No holidays declared on this date.</p>
              <div className="lfes-nh-modal-footer">
                <button
                  type="button"
                  className="lfes-nh-btn lfes-nh-btn--soft"
                  onClick={onClose}
                >
                  Close
                </button>
                <button
                  type="button"
                  className="lfes-nh-btn lfes-nh-btn--primary"
                  onClick={() => onAddHoliday(dateKey)}
                >
                  + Add Holiday on This Date
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="lfes-nh-detail-list">
                {sunday && (
                  <article className="lfes-nh-detail-card cat-sunday">
                    <div className="lfes-nh-detail-top">
                      <h3>Sunday / Weekly Off</h3>
                      <span className="lfes-nh-detail-badge">Weekly Off</span>
                    </div>
                    <p className="lfes-nh-detail-desc">
                      Regular weekly school off observed every Sunday.
                    </p>
                  </article>
                )}

                {dayHolidays.map((holiday) => {
                  const cat = getHolidayCategory(holiday.type);
                  const statusInfo = getHolidayStatus(holiday, referenceDateKey);
                  const createdByName =
                    typeof holiday.createdBy === 'object' && holiday.createdBy?.name
                      ? holiday.createdBy.name
                      : '';
                  const isConfirming = confirmDeleteId === holiday._id;

                  return (
                    <article
                      key={holiday._id}
                      className={`lfes-nh-detail-card cat-${cat.colorClass}`}
                    >
                      <div className="lfes-nh-detail-top">
                        <h3>{holiday.name}</h3>
                        <span className="lfes-nh-detail-badge">
                          <span
                            className={`lfes-nh-dot cat-${cat.colorClass}`}
                            style={{ margin: 0, width: 8, height: 8 }}
                            aria-hidden="true"
                          />
                          {cat.label}
                        </span>
                      </div>

                      <div className="lfes-nh-detail-meta">
                        <div>
                          <strong>Date</strong>
                          {formatHolidayRange(holiday.startDate, holiday.endDate)}
                        </div>
                        <div>
                          <strong>Duration &amp; Status</strong>
                          {formatDurationLabel(statusInfo.daysDuration)} · {statusInfo.label}
                        </div>
                        <div>
                          <strong>ERP Type</strong>
                          {holiday.type}
                        </div>
                        <div>
                          <strong>Applicable To</strong>
                          {getApplicableLabel(holiday.applicableTo)}
                        </div>
                        {createdByName && (
                          <div>
                            <strong>Created By</strong>
                            {createdByName}
                          </div>
                        )}
                      </div>

                      {holiday.description && (
                        <p className="lfes-nh-detail-desc">{holiday.description}</p>
                      )}

                      {isConfirming ? (
                        <div className="lfes-nh-confirm-strip">
                          <span>Delete &ldquo;{holiday.name}&rdquo; permanently?</span>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              type="button"
                              className="lfes-nh-btn lfes-nh-btn--soft"
                              style={{ minHeight: 32, padding: '4px 12px', fontSize: '0.74rem' }}
                              disabled={isDeleting}
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="lfes-nh-btn lfes-nh-btn--danger"
                              style={{ minHeight: 32, padding: '4px 12px', fontSize: '0.74rem' }}
                              disabled={isDeleting}
                              onClick={() => onDeleteHoliday(holiday._id)}
                            >
                              {isDeleting ? 'Deleting...' : 'Confirm'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="lfes-nh-detail-actions">
                          <button
                            type="button"
                            className="lfes-nh-btn lfes-nh-btn--soft"
                            style={{ minHeight: 34, padding: '4px 12px', fontSize: '0.76rem' }}
                            disabled={isDeleting}
                            onClick={() => onEditHoliday(holiday)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="lfes-nh-btn lfes-nh-btn--danger-soft"
                            style={{ minHeight: 34, padding: '4px 12px', fontSize: '0.76rem' }}
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(holiday._id)}
                          >
                            Remove
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>

              <div className="lfes-nh-modal-footer">
                <button
                  type="button"
                  className="lfes-nh-btn lfes-nh-btn--soft"
                  disabled={isDeleting}
                  onClick={onClose}
                >
                  Close
                </button>
                <button
                  type="button"
                  className="lfes-nh-btn lfes-nh-btn--primary"
                  disabled={isDeleting}
                  onClick={() => onAddHoliday(dateKey)}
                >
                  + Add Another Holiday
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

export default HolidayDayModal;
