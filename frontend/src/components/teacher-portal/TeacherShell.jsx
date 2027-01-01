import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Award,
  Bell,
  BookOpen,
  Calendar,
  CalendarCheck,
  ClipboardCheck,
  Clock,
  FileText,
  GraduationCap,
  Home,
  LayoutGrid,
  LogOut,
  Megaphone,
  User,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import schoolLogo from "../../assets/schoollogo.png";
import api from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import TeacherNotificationModal from "./TeacherNotificationModal";
import ExtendedAbsenceModal from "./ExtendedAbsenceModal";
import {
  prefetchAllTeacherRoutes,
  prefetchTeacherRoute,
} from "../../utils/teacherRoutePrefetch";
import {
  TEACHER_MENU_MODULES,
  formatSchoolDate,
  isModuleActive,
} from "./teacherPortalConfig";
import "./TeacherPortal.css";

const MODULE_ICON_MAP = {
  dashboard: Home,
  "student-attendance": ClipboardCheck,
  "my-attendance": Clock,
  homework: BookOpen,
  notes: FileText,
  "my-classes": GraduationCap,
  students: Users,
  examination: Award,
  admissions: UserPlus,
  notices: Megaphone,
  profile: User,
};

const TeacherShell = ({
  children,
  headerTitle,
  headerSubtitle,
  headerCategory,
  heroContent = null,
  externalAbsenceData = undefined,
  externalUnreadCount = undefined,
  onBellClick = null,
}) => {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [menuOpen, setMenuOpen] = useState(false);
  const [navPending, setNavPending] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [absenceOpen, setAbsenceOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifications, setNotifications] = useState([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [latestAnnouncement, setLatestAnnouncement] = useState(null);
  const [absenceData, setAbsenceData] = useState(null);
  const [absenceLoading, setAbsenceLoading] = useState(false);
  const [schoolDate, setSchoolDate] = useState(() => formatSchoolDate());
  const triggerRef = useRef(null);
  const closeBtnRef = useRef(null);

  const displayedUnread =
    externalUnreadCount !== undefined ? externalUnreadCount : unreadCount;
  const displayedAbsence =
    externalAbsenceData !== undefined ? externalAbsenceData : absenceData;

  const isDashboard =
    location.pathname === "/dashboard" || location.pathname === "/";
  const isProfile = location.pathname.startsWith("/teacher/profile");
  const isMyAttendance = location.pathname.startsWith("/teacher/my-attendance");
  const isHomework = location.pathname.startsWith("/teacher/homework");
  const isNotes = location.pathname.startsWith("/teacher/notes");
  const isAttendance = location.pathname.startsWith("/attendance");
  const isTimetable = location.pathname.startsWith("/teacher/timetable");
  const isStudents = location.pathname.startsWith("/teacher/students");
  const isExamHub = location.pathname.startsWith("/academic/exams/dashboard");
  const isNotices = location.pathname.startsWith("/teacher/notices");
  const isAdmissions = location.pathname.startsWith("/admissions/requests");
  const isCustomShellPage =
    isDashboard ||
    isProfile ||
    isMyAttendance ||
    isHomework ||
    isNotes ||
    isAttendance ||
    isTimetable ||
    isStudents ||
    isExamHub ||
    isNotices ||
    isAdmissions;

  // Keep school-local date fresh across midnight (Asia/Kolkata)
  useEffect(() => {
    const timer = setInterval(() => {
      const next = formatSchoolDate();
      setSchoolDate((prev) => (prev === next ? prev : next));
    }, 60_000);
    return () => clearInterval(timer);
  }, []);

  // Preload teacher route chunks in background so navigation feels instantaneous
  useEffect(() => {
    prefetchAllTeacherRoutes();
  }, []);

  // Clear instant navigation progress bar when route changes
  useEffect(() => {
    const t = setTimeout(() => setNavPending(false), 0);
    return () => clearTimeout(t);
  }, [location.pathname]);

  // Poll real unread notification count only when the page does not manage it externally
  useEffect(() => {
    if (externalUnreadCount !== undefined) return undefined;
    let active = true;
    const fetchUnread = async () => {
      const results = await Promise.allSettled([
        api.get("/notifications/unread-count"),
        api.get("/announcements/unread-count"),
      ]);
      if (!active) return;
      const notificationCount = results[0].status === "fulfilled" && results[0].value.data?.success
        ? Number(results[0].value.data.data?.unreadCount || 0) : 0;
      const noticeCount = results[1].status === "fulfilled" && results[1].value.data?.success
        ? Number(results[1].value.data.data?.unreadCount || 0) : 0;
      if (results.some((result) => result.status === "fulfilled" && result.value.data?.success)) {
        setUnreadCount(notificationCount + noticeCount);
      }
    };
    fetchUnread();
    const interval = setInterval(fetchUnread, 30_000);
    const onUpdate = () => fetchUnread();
    window.addEventListener("notification-updated", onUpdate);
    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener("notification-updated", onUpdate);
    };
  }, [externalUnreadCount]);

  // Focus management & Escape dismissal for Main Menu modal
  useEffect(() => {
    if (!menuOpen) return undefined;
    closeBtnRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  const openNotifications = async () => {
    if (onBellClick) {
      onBellClick();
      return;
    }
    setNotifOpen(true);
    setNotificationsLoading(true);
    if (externalAbsenceData === undefined) setAbsenceLoading(true);

    // Load notification types independently; opening the bell never marks read.
    const tasks = [
      api.get("/notifications?limit=10"),
      api.get("/announcements/latest"),
    ];
    if (externalAbsenceData === undefined) {
      tasks.push(api.get("/teachers/dashboard/stats"));
    }

    const results = await Promise.allSettled(tasks);
    const notifRes = results[0];
    const announceRes = results[1];
    const statsRes = results[2];

    if (notifRes?.status === "fulfilled" && notifRes.value?.data?.success) {
      setNotifications(notifRes.value.data.data?.notifications || []);
    }
    if (announceRes?.status === "fulfilled" && announceRes.value?.data?.success) {
      setLatestAnnouncement(announceRes.value.data.data || null);
    }
    if (statsRes?.status === "fulfilled" && statsRes.value?.data?.success) {
      setAbsenceData(statsRes.value.data.data?.extendedAbsenceAlerts || null);
    }
    setNotificationsLoading(false);
    setAbsenceLoading(false);
  };

  const handleSelectNotification = async (item) => {
    setNotifOpen(false);
    if (item.kind === "announcement") {
      navigate("/teacher/notices");
      return;
    }
    if (item.kind === "notification" && item.raw?._id) {
      try {
        await api.put(`/notifications/${item.raw._id}/read`);
        setNotifications((prev) => prev.filter((n) => n._id !== item.raw._id));
        setUnreadCount((prev) => Math.max(0, prev - 1));
        window.dispatchEvent(new Event("notification-updated"));
      } catch {
        // Keep UI safe if marking read fails
      }
      if (item.raw.link) navigate(item.raw.link);
    }
  };

  const openMenu = (event) => {
    triggerRef.current = event.currentTarget;
    setMenuOpen(true);
  };

  const closeMenu = () => {
    setMenuOpen(false);
    triggerRef.current?.focus();
  };

  const handleNavigate = (path) => {
    setMenuOpen(false);
    if (path && path !== location.pathname) {
      prefetchTeacherRoute(path);
      setNavPending(true);
    }
    navigate(path);
  };

  const activeNavKey = isDashboard
    ? "home"
    : location.pathname.startsWith("/teacher/profile")
      ? "profile"
      : menuOpen
        ? "menu"
        : "";

  return (
    <div className="tp-portal">
      {navPending && (
        <div
          className="tp-nav-progress"
          role="progressbar"
          aria-label="Loading page"
        />
      )}
      <div className="tp-viewport" id="main-scroll-container">
        <header className="tp-header">
          <div className="tp-wrap">
            <div className={`tp-topbar ${isDashboard ? "" : "tp-topbar--compact"}`}>
              <Link to="/dashboard" className="tp-brand">
                <span className="tp-logo-frame">
                  <img
                    src={schoolLogo}
                    alt="Sorabyte Public School logo"
                  />
                </span>
                <span className="tp-brand-text">
                  <span className="tp-brand-name">Sorabyte</span>
                  <span className="tp-brand-sub">English School</span>
                </span>
              </Link>

              <span className="tp-date-chip" aria-label={`Today is ${schoolDate}`}>
                <Calendar size={17} aria-hidden="true" />
                <span>{schoolDate}</span>
              </span>

              <button
                type="button"
                className="tp-frost tp-bell-btn"
                aria-label={
                  displayedUnread > 0
                    ? `Notifications (${displayedUnread} unread)`
                    : "Notifications"
                }
                onClick={openNotifications}
                title="Notifications"
              >
                <Bell size={19} aria-hidden="true" />
                {displayedUnread > 0 && (
                  <span className="tp-bell-badge" aria-hidden="true">
                    {displayedUnread > 9 ? "9+" : displayedUnread}
                  </span>
                )}
              </button>

              <button
                type="button"
                className="tp-frost tp-desktop-only"
                onClick={openMenu}
                aria-haspopup="dialog"
                aria-expanded={menuOpen}
              >
                <LayoutGrid size={18} aria-hidden="true" />
                <span>Menu</span>
              </button>
            </div>

            {heroContent ? (
              heroContent
            ) : !isDashboard ? (
              <div className="tp-page-heading">
                {headerCategory && (
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      letterSpacing: "0.08em",
                      textTransform: "uppercase",
                      color: "#b8c6ff",
                    }}
                  >
                    {headerCategory}
                  </span>
                )}
                <h1>{headerTitle || "Teacher Portal"}</h1>
                {headerSubtitle && <p>{headerSubtitle}</p>}
              </div>
            ) : (
              <div className="tp-header-spacer" />
            )}
          </div>

          <svg
            className={`tp-wave ${isDashboard ? "" : "tp-wave--compact"}`}
            viewBox="0 0 1000 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              fill="#8995d7"
              opacity=".3"
              d="M0 0C90 93 710 12 1000 71V100H0Z"
            />
            <path
              fill="#edf0fa"
              d="M0 10C105 114 853 5 1000 99V100H0Z"
            />
          </svg>
        </header>

        <main className={`tp-wrap tp-main ${isCustomShellPage ? "" : "tp-main--subpage"}`}>
          <span
            key={`tp-bar-${location.pathname}`}
            className="erp-route-bar"
            aria-hidden="true"
          />
          {isCustomShellPage ? (
            <div key={location.pathname} className="erp-page-transition">
              {children}
            </div>
          ) : (
            <div key={location.pathname} className="tp-surface erp-page-transition">
              {children}
            </div>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation (<=720px) */}
      <nav className="tp-bottom-nav" aria-label="Teacher navigation">
        <button
          type="button"
          className={activeNavKey === "home" ? "is-active" : ""}
          onMouseEnter={() => prefetchTeacherRoute("/dashboard")}
          onTouchStart={() => prefetchTeacherRoute("/dashboard")}
          onClick={() => handleNavigate("/dashboard")}
        >
          <Home size={20} aria-hidden="true" />
          <span>Home</span>
        </button>
        <button
          type="button"
          className={menuOpen ? "is-active" : ""}
          onClick={openMenu}
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
        >
          <LayoutGrid size={20} aria-hidden="true" />
          <span>Menu</span>
        </button>
        <button
          type="button"
          className={activeNavKey === "profile" ? "is-active" : ""}
          onMouseEnter={() => prefetchTeacherRoute("/teacher/profile")}
          onTouchStart={() => prefetchTeacherRoute("/teacher/profile")}
          onClick={() => handleNavigate("/teacher/profile")}
        >
          <User size={20} aria-hidden="true" />
          <span>Profile</span>
        </button>
      </nav>

      {/* Main Menu Modal */}
      {menuOpen && (
        <div
          className="tp-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeMenu();
          }}
        >
          <section
            className="tp-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="tp-main-menu-title"
          >
            <div className="tp-dialog-head">
              <div>
                <h2 id="tp-main-menu-title" className="tp-dialog-title">
                  Main Menu
                </h2>
                <p className="tp-dialog-sub">
                  {user?.name || "Teacher"} · Sorabyte Public School
                </p>
              </div>
              <button
                ref={closeBtnRef}
                type="button"
                className="tp-dialog-close"
                aria-label="Close menu"
                onClick={closeMenu}
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <div className="tp-menu-grid">
              {TEACHER_MENU_MODULES.map((item) => {
                const Icon = MODULE_ICON_MAP[item.id] || CalendarCheck;
                const active = isModuleActive(item, location.pathname);
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`tp-menu-item ${active ? "is-active" : ""}`}
                    onMouseEnter={() => prefetchTeacherRoute(item.path)}
                    onFocus={() => prefetchTeacherRoute(item.path)}
                    onTouchStart={() => prefetchTeacherRoute(item.path)}
                    onClick={() => handleNavigate(item.path)}
                  >
                    <span className="tp-menu-icon" aria-hidden="true">
                      <Icon size={19} />
                    </span>
                    <span className="tp-menu-text">
                      <strong>{item.label}</strong>
                      <span>
                        {item.note ? `${item.description} · ${item.note}` : item.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="tp-dialog-footer">
              <span className="tp-dialog-school-date">
                School date: {schoolDate}
              </span>
              <button
                type="button"
                className="tp-logout-btn"
                aria-label="Sign out of the teacher portal"
                onClick={() => {
                  setMenuOpen(false);
                  logout();
                }}
              >
                <LogOut size={18} strokeWidth={2.2} aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            </div>
          </section>
        </div>
      )}
      <TeacherNotificationModal
        isOpen={notifOpen}
        onClose={() => setNotifOpen(false)}
        absenceData={displayedAbsence}
        absenceLoading={absenceLoading}
        notifications={notifications}
        notificationsLoading={notificationsLoading}
        latestAnnouncement={latestAnnouncement}
        onOpenAbsenceReport={() => {
          setNotifOpen(false);
          setAbsenceOpen(true);
        }}
        onSelectNotification={handleSelectNotification}
        onViewAllNotices={() => { setNotifOpen(false); navigate("/teacher/notices"); }}
      />

      <ExtendedAbsenceModal
        isOpen={absenceOpen}
        onClose={() => setAbsenceOpen(false)}
        absenceData={displayedAbsence}
        loading={absenceLoading}
      />
    </div>
  );
};

export default TeacherShell;
