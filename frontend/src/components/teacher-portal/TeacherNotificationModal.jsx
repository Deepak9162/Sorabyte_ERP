import React, { useEffect, useRef } from "react";
import { ChevronRight, X } from "lucide-react";

const formatNoticeTimestamp = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
};

const TeacherNotificationModal = ({
  isOpen,
  onClose,
  absenceData,
  absenceLoading,
  notifications = [],
  notificationsLoading = false,
  latestAnnouncement = null,
  onOpenAbsenceReport,
  onSelectNotification,
  onViewAllNotices,
}) => {
  const closeRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    closeRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const alertCount = Number(absenceData?.totalAlertCount || 0);
  const items = [];

  if (latestAnnouncement?.title) {
    items.push({
      id: `announcement-${latestAnnouncement._id || "latest"}`,
      title: latestAnnouncement.title,
      subtitle: formatNoticeTimestamp(latestAnnouncement.createdAt) || "Latest school notice",
      raw: latestAnnouncement,
      kind: "announcement",
    });
  }

  notifications.forEach((notif) => {
    items.push({
      id: notif._id,
      title: notif.title || "Notification",
      subtitle: formatNoticeTimestamp(notif.createdAt) || notif.message || "",
      raw: notif,
      kind: "notification",
    });
  });

  return (
    <div
      className="tp-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="tp-dialog tp-dialog--narrow"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tp-notif-title"
      >
        <div className="tp-dialog-head">
          <h2 id="tp-notif-title" className="tp-dialog-title">
            Notifications
          </h2>
          <button
            ref={closeRef}
            type="button"
            className="tp-dialog-close"
            aria-label="Close notifications"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        {/* Extended Absence summary stays pinned above notices */}
        <div className="tp-notif-block">
          <h3 className="tp-notif-heading">Extended Absence</h3>
          <p className="tp-notif-copy">
            {absenceLoading
              ? "Checking attendance records..."
              : absenceData == null
                ? "Extended absence summary is currently unavailable."
                : alertCount > 0
                  ? `${alertCount} ${alertCount === 1 ? "student" : "students"} absent for more than 7 working days.`
                  : "No students absent for more than 7 working days."}
          </p>
          <button
            type="button"
            className="tp-notif-action-link"
            onClick={onOpenAbsenceReport}
          >
            <span>View Absence Report</span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>

        {/* Notices / Unread Notifications loaded independently */}
        <div className="tp-notif-block">
          <h3 className="tp-notif-heading">
            <span>Notice Board</span>
            {items.length > 0 && (
              <span style={{ fontSize: 12, color: "#616985", fontWeight: 700 }}>
                {items.length}
              </span>
            )}
          </h3>

          {notificationsLoading ? (
            <p className="tp-notif-copy">Loading notices...</p>
          ) : items.length === 0 ? (
            <p className="tp-notif-copy">No unread notices right now.</p>
          ) : (
            <div className="tp-notif-list">
              {items.slice(0, 5).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="tp-notif-item"
                  onClick={() => onSelectNotification?.(item)}
                >
                  <span style={{ minWidth: 0 }}>
                    <strong>{item.title}</strong>
                    {item.subtitle && <small>{item.subtitle}</small>}
                  </span>
                  <ChevronRight size={16} aria-hidden="true" style={{ flexShrink: 0, color: "#67708e" }} />
                </button>
              ))}
            </div>
          )}

          {onViewAllNotices && (
            <button
              type="button"
              className="tp-notif-all-btn"
              onClick={onViewAllNotices}
            >
              View all notices
            </button>
          )}
        </div>
      </section>
    </div>
  );
};

export default TeacherNotificationModal;
