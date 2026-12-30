import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  APPLICABLE_OPTIONS,
  HOLIDAY_TYPES,
  formatDurationLabel,
  formatHolidayRange,
  getHolidayDurationDays,
  toISTDateKey,
} from '../../utils/holidayUtils';

const buildInitialForm = (holiday, defaultDateKey = '') => {
  if (holiday) {
    return {
      name: holiday.name || '',
      type: holiday.type || 'School Holiday',
      startDate: toISTDateKey(holiday.startDate),
      endDate: toISTDateKey(holiday.endDate || holiday.startDate),
      applicableTo: holiday.applicableTo || 'Both',
      description: holiday.description || '',
      status: holiday.status || 'Active',
    };
  }
  return {
    name: '',
    type: 'School Holiday',
    startDate: defaultDateKey,
    endDate: defaultDateKey,
    applicableTo: 'Both',
    description: '',
    status: 'Active',
  };
};

const HolidayFormModal = ({
  holiday = null,
  defaultDateKey = '',
  isSubmitting = false,
  apiError = '',
  onClose,
  onSubmit,
}) => {
  const [formData, setFormData] = useState(() => buildInitialForm(holiday, defaultDateKey));
  const [validationError, setValidationError] = useState('');

  useEffect(() => {
    const handleKey = (e) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isSubmitting, onClose]);

  const dateRangeInvalid = Boolean(
    formData.startDate && formData.endDate && formData.endDate < formData.startDate
  );

  const previewDuration = useMemo(() => {
    if (!formData.startDate || !formData.endDate || dateRangeInvalid) return 0;
    return getHolidayDurationDays(formData.startDate, formData.endDate);
  }, [formData.startDate, formData.endDate, dateRangeInvalid]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setValidationError('');
    setFormData((prev) => {
      const next = { ...prev, [name]: value };
      if (name === 'startDate' && value && !prev.endDate) {
        next.endDate = value;
      }
      return next;
    });
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmedName = formData.name.trim();
    if (!trimmedName || !formData.startDate || !formData.endDate) {
      setValidationError('Please fill in Holiday Name, Start Date, and End Date.');
      return;
    }
    if (formData.endDate < formData.startDate) {
      setValidationError('End Date cannot be earlier than Start Date.');
      return;
    }
    onSubmit({
      name: trimmedName,
      type: formData.type,
      startDate: formData.startDate,
      endDate: formData.endDate,
      applicableTo: formData.applicableTo,
      description: formData.description.trim(),
      status: formData.status,
    });
  };

  const errorMessage = validationError || apiError;

  return createPortal(
    <div
      className="lfes-nh-portal lfes-nh-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="nh-add-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
    >
      <div className="lfes-nh-modal">
        <div className="lfes-nh-modal-head">
          <h2 id="nh-add-modal-title">{holiday ? 'Edit Holiday' : 'Add Holiday'}</h2>
          <button
            type="button"
            className="lfes-nh-modal-close"
            aria-label="Close dialog"
            disabled={isSubmitting}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="lfes-nh-modal-body">
          {errorMessage && (
            <div className="lfes-nh-modal-error" role="alert">
              {errorMessage}
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate>
            <div className="lfes-nh-field">
              <label htmlFor="nh-holiday-name">
                Holiday Name <span className="lfes-nh-req">*</span>
              </label>
              <input
                id="nh-holiday-name"
                name="name"
                type="text"
                placeholder="e.g., Summer Vacation"
                maxLength={100}
                value={formData.name}
                onChange={handleChange}
                required
                autoFocus
              />
            </div>

            <div className="lfes-nh-row-2">
              <div className="lfes-nh-field">
                <label htmlFor="nh-holiday-start">
                  Start Date <span className="lfes-nh-req">*</span>
                </label>
                <input
                  id="nh-holiday-start"
                  name="startDate"
                  type="date"
                  value={formData.startDate}
                  onChange={handleChange}
                  required
                />
              </div>
              <div className="lfes-nh-field">
                <label htmlFor="nh-holiday-end">
                  End Date <span className="lfes-nh-req">*</span>
                </label>
                <input
                  id="nh-holiday-end"
                  name="endDate"
                  type="date"
                  min={formData.startDate || undefined}
                  value={formData.endDate}
                  onChange={handleChange}
                  required
                />
              </div>
            </div>

            {formData.startDate && formData.endDate && !dateRangeInvalid && (
              <div className="lfes-nh-preview-pill">
                <span>{formatHolidayRange(formData.startDate, formData.endDate)}</span>
                <span>{formatDurationLabel(previewDuration)}</span>
              </div>
            )}

            <div className="lfes-nh-row-2">
              <div className="lfes-nh-field">
                <label htmlFor="nh-holiday-type">Type</label>
                <select
                  id="nh-holiday-type"
                  name="type"
                  value={formData.type}
                  onChange={handleChange}
                >
                  {HOLIDAY_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lfes-nh-field">
                <label htmlFor="nh-holiday-applicable">Applicable To</label>
                <select
                  id="nh-holiday-applicable"
                  name="applicableTo"
                  value={formData.applicableTo}
                  onChange={handleChange}
                >
                  {APPLICABLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="lfes-nh-field">
              <label htmlFor="nh-holiday-desc">Description (Optional)</label>
              <textarea
                id="nh-holiday-desc"
                name="description"
                rows={3}
                maxLength={400}
                placeholder="Add reason, circular details, or notes..."
                value={formData.description}
                onChange={handleChange}
              />
            </div>

            {holiday && (
              <div className="lfes-nh-field">
                <label htmlFor="nh-holiday-status">Status</label>
                <select
                  id="nh-holiday-status"
                  name="status"
                  value={formData.status}
                  onChange={handleChange}
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive (Cancelled)</option>
                </select>
              </div>
            )}

            <div className="lfes-nh-modal-footer">
              <button
                type="button"
                className="lfes-nh-btn lfes-nh-btn--soft"
                disabled={isSubmitting}
                onClick={onClose}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="lfes-nh-btn lfes-nh-btn--primary"
                disabled={isSubmitting || dateRangeInvalid}
              >
                {isSubmitting ? 'Saving...' : holiday ? 'Update Holiday' : 'Save Holiday'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default HolidayFormModal;
