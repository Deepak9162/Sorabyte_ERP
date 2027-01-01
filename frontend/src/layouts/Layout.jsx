import React, { useState, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  LayoutDashboard,
  Users,
  UserSquare2,
  CalendarCheck,
  CreditCard,
  LogOut,
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Bell,
  User as UserIcon,
  BarChart3,
  BookOpen,
  Network,
  Calendar,
  FileText,
  KeyRound,
  UserPlus,
  Search,
  Award,
  HelpCircle,
  ShieldCheck,
} from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

import { cn } from "../utils/cn";
import SchoolLogo from "../components/ui/SchoolLogo";
import NotificationDropdown from "../components/NotificationDropdown";
import ThemeSwitcher from "../components/ui/ThemeSwitcher";
import TeacherShell from "../components/teacher-portal/TeacherShell";
import api from "../services/api";
import { STALE_TIMES, queryKeys } from "../lib/queryKeys";
import { invalidateAdmissionQueries } from "../lib/queryClient";
import "../components/dashboard/adminDashboardTheme.css";

const prefetchedRoutes = new Set();
const ROUTE_PREFETCH_MAP = {
  "/students": () => import("../pages/student/StudentList"),
  "/fees": () => import("../pages/FeeCollection"),
  "/attendance": () => import("../pages/Attendance"),
  "/admission-requests": () => import("../pages/admission/AdmissionRequestList"),
  "/teachers": () => import("../pages/TeacherManagement"),
  "/id-cards": () => import("../pages/admin/IdentityCardManagement"),
  "/classes": () => import("../pages/ClassManagement"),
  "/reports": () => import("../pages/FeeReports"),
  "/reports/fees-register": () => import("../pages/FeeReportsRegister"),
  "/homework": () => import("../pages/admin/AdminHomework"),
  "/academic/exams/dashboard": () => import("../pages/exams/ExamDashboard"),
  "/academic/exams/marks-entry": () => import("../pages/MarksEntry"),
};

function prefetchRoute(path) {
  if (!path || prefetchedRoutes.has(path)) return;
  const loader = ROUTE_PREFETCH_MAP[path];
  if (!loader) return;
  prefetchedRoutes.add(path);
  loader().catch(() => {
    prefetchedRoutes.delete(path);
  });
}

const routeHeaderConfig = {
  "/dashboard": {
    category: "ERP Admin Hub",
    title: "Admin Dashboard",
    description: "Welcome back! Here's a summary of the school's performance.",
  },
  "/": {
    category: "ERP Admin Hub",
    title: "Admin Dashboard",
    description: "Welcome back! Here's a summary of the school's performance.",
  },
  "/reports/fees-register": {
    category: "Finance & Fee Reports",
    title: "Fee Reports & Statements",
    description: "Review live fee collections, student fee registers, outstanding balances and concessions.",
  },
  "/fees": {
    category: "ERP Finance Hub",
    title: "Finances & Fee Center",
    description:
      "Monitor class performance, expected collection ratio, and record student receipts.",
  },
  "/classes": {
    category: "Academic Setup",
    title: "Class Management",
    description: "Define class groups, sections, and monthly fee structures.",
  },
  "/students": {
    category: "Student Directory",
    title: "Student Registry",
    description:
      "View, search, and manage student enrollments, sections, and records.",
  },
  "/students/new": {
    category: "Student Directory",
    title: "Enroll Student",
    description: "Register and admit a new student into the school system.",
  },
  "/students/bulk-idcards": {
    category: "Student Directory",
    title: "Bulk ID Cards Console",
    description: "Generate and download student ID cards in bulk.",
  },
  "/teachers": {
    category: "Staff Management",
    title: "Teacher Registry",
    description: "Manage school teachers, roles, and profiles.",
  },
  "/attendance": {
    category: "Daily Attendance",
    title: "Daily Attendance Tracker",
    description: "Track, mark, and monitor daily student and staff attendance.",
  },
  "/reports/attendance": {
    category: "Reports & Analytics",
    title: "Attendance Analytics",
    description:
      "Monitor attendance metrics, absent summaries, and monthly reports.",
  },
  "/academic/subjects": {
    category: "Academic Setup",
    title: "Subject Master",
    description: "Configure subjects, subject codes, and academic curriculum.",
  },
  "/academic/mappings": {
    category: "Academic Setup",
    title: "Class Mappings",
    description: "Map subjects to classes and assign class teachers.",
  },
  "/academic/marks-entry": {
    category: "Academic Examination Console",
    title: "Marks Entry Console",
    description: "Enter, validate, and bulk-save class examination marks.",
  },
  "/academic/exams/dashboard": {
    category: "Academic Examination Console",
    title: "Examinations Dashboard",
    description: "Overview of school examinations, progress, and quick reporting shortcuts.",
  },
  "/academic/exams/monthly-results": {
    category: "Reports & Analytics",
    title: "Monthly Results Matrix",
    description: "Class-wise monthly examination performance matrix and ranking.",
  },
  "/academic/exams/half-yearly-results": {
    category: "Reports & Analytics",
    title: "Half Yearly Examination Results",
    description: "Class summary matrix and individual student half-yearly marksheets.",
  },
  "/academic/exams/annual-results": {
    category: "Reports & Analytics",
    title: "Annual Examination Results",
    description: "Final annual class summary matrix and printable student marksheets.",
  },
  "/academic/exams/analytics": {
    category: "Reports & Analytics",
    title: "Academic Result Analytics",
    description: "Class performance metrics, subject averages, top performers & academic support insights.",
  },
  "/academic/exams/management": {
    category: "System Administration",
    title: "Exam Setup & Administration",
    description: "Configure academic examinations, target classes, subjects, max/pass marks, and schedules.",
  },
  "/academic/exams/schedule-admitcards": {
    category: "Academic Examination Console",
    title: "Exam Date Sheet & Admit Cards",
    description: "Manage subject date sheets, publish exam schedules, and print student admit cards.",
  },
  "/academic/exams/corrections": {
    category: "Academic Examination Console",
    title: "Marks Correction Queue",
    description: "Review, approve, or reject student marks correction and rechecking requests.",
  },
  "/academic/timetable": {
    category: "Academic Setup",
    title: "Timetable Management",
    description: "Create, manage, and view class and teacher schedules.",
  },
  "/admin/credentials": {
    category: "System Administration",
    title: "Credentials Manager",
    description: "Manage staff accounts, credentials, and access roles.",
  },
  "/admin/student-accounts": {
    category: "Student Directory",
    title: "Student Accounts",
    description: "Generate, reset, and manage class-wise student login passwords.",
  },
  "/admissions/requests": {
    category: "Enrollment Center",
    title: "Admission Requests",
    description: "Review and process student admission applications.",
  },
  "/admin/holidays": {
    category: "System Administration",
    title: "Holiday Calendar",
    description: "Manage academic holidays, vacations, and emergency closures.",
  },
  "/reports/fees": {
    category: "Finance & Fee Management",
    title: "Fee Reports & Statements",
    description: "Generate class-wise and month-wise fee collection reports.",
  },
  "/teacher/homework": {
    category: "Academic Workspace",
    title: "Homework Management",
    description:
      "Submit daily subject homework and review assigned class submissions.",
  },
  "/admin/homework": {
    category: "ERP Executive Console",
    title: "Homework Management Center",
    description:
      "Review, approve, and export class consolidated homework summaries.",
  },
  "/admin/notes": {
    category: "ERP Executive Console",
    title: "Notes Management Center",
    description:
      "Monitor teacher-wise note counts and inspect chapter study materials.",
  },
  "/admin/staff/attendance-history": {
    category: "Staff Management",
    title: "Staff Attendance History",
    description: "View and analyze individual staff attendance records.",
  },
  "/teacher/my-attendance": {
    category: "Personal Workspace",
    title: "My Attendance & Leaves",
    description: "Track your attendance history and submit leave requests.",
  },
};

const getRouteHeader = (path, getPageTitle) => {
  if (path.startsWith("/students/edit/")) {
    return {
      category: "Student Directory",
      title: "Edit Student Profile",
      description: "Modify the profile details of an enrolled student.",
    };
  }
  if (path.startsWith("/students/")) {
    if (path.endsWith("/idcard")) {
      return {
        category: "Student Directory",
        title: "ID Card Console",
        description: "Generate and customize a student ID card.",
      };
    }
    return {
      category: "Student Directory",
      title: "Student Profile Details",
      description:
        "View student academic records, ledger, and profile details.",
    };
  }
  if (
    path.startsWith("/admissions/requests/new") ||
    path.startsWith("/admissions/requests/edit/")
  ) {
    return {
      category: "Enrollment Center",
      title: "Admission Form",
      description: "Fill out admission request details.",
    };
  }
  if (path.startsWith("/admissions/requests/details/")) {
    return {
      category: "Enrollment Center",
      title: "Admission Request Details",
      description: "Review detailed admission request information.",
    };
  }
  if (path.startsWith("/reports/attendance/student/")) {
    return {
      category: "Reports & Analytics",
      title: "Student Attendance Record",
      description: "Detailed daily attendance breakdown for this student.",
    };
  }
  if (path.startsWith("/reports/attendance/analysis/student/")) {
    return {
      category: "Reports & Analytics",
      title: "Student Attendance Analysis",
      description: "Long-term attendance stats and analytics for this student.",
    };
  }
  if (path.startsWith("/reports/attendance/analysis/staff/")) {
    return {
      category: "Reports & Analytics",
      title: "Staff Attendance Analysis",
      description:
        "Long-term attendance stats and analytics for this staff member.",
    };
  }

  return (
    routeHeaderConfig[path] || {
      category: "Sorabyte Educational Enterprise",
      title: getPageTitle(),
      description: "School ERP Management Hub",
    }
  );
};

const Layout = ({ children }) => {
  const { user, logout } = useAuth();
  const location = useLocation();
  const mainScrollRef = useRef(null);

  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
  }, [location.pathname]);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [openGroups, setOpenGroups] = useState({});

  const isAdminRole = String(user?.role || "").toLowerCase() === "admin";

  // Lightweight live pending count for Admission Requests red dot (re-uses admissions cache root)
  const pendingAdmissionsQuery = useQuery({
    queryKey: [...queryKeys.admissions.all, "pending-badge-count"],
    enabled: isAdminRole,
    staleTime: STALE_TIMES.LIVE,
    refetchInterval: 15 * 1000,
    refetchIntervalInBackground: false,
    queryFn: async ({ signal }) => {
      const [submittedRes, underReviewRes] = await Promise.all([
        api.get("/admission-requests", {
          params: { status: "Submitted", limit: 1 },
          signal,
        }),
        api.get("/admission-requests", {
          params: { status: "Under Review", limit: 1 },
          signal,
        }),
      ]);
      const submittedCount = submittedRes?.data?.data?.pagination?.total || 0;
      const underReviewCount = underReviewRes?.data?.data?.pagination?.total || 0;
      return submittedCount + underReviewCount;
    },
  });

  const pendingAdmissionsCount = pendingAdmissionsQuery.data || 0;
  const prevPendingCountRef = useRef(null);

  // Sync Admission Requests page caches whenever live pending count changes
  useEffect(() => {
    if (!isAdminRole || typeof pendingAdmissionsQuery.data !== "number") return;
    if (
      prevPendingCountRef.current !== null &&
      prevPendingCountRef.current !== pendingAdmissionsQuery.data
    ) {
      void invalidateAdmissionQueries();
    }
    prevPendingCountRef.current = pendingAdmissionsQuery.data;
  }, [isAdminRole, pendingAdmissionsQuery.data]);

  // Tag document.body while the Admin shell is mounted so document.body portals
  // (AppModal, AppConfirmDialog, AppDrawer, AppSelect, etc.) inherit the dashboard theme.
  useEffect(() => {
    const isAdminShell = String(user?.role || "").toLowerCase() !== "teacher";
    document.body.classList.toggle("lfes-admin-active", isAdminShell);
    return () => {
      document.body.classList.remove("lfes-admin-active");
    };
  }, [user?.role]);

  // Idle background prefetch of most-used Admin pages so clicks open instantly
  useEffect(() => {
    if (String(user?.role || "").toLowerCase() !== "admin") return;
    const warm = () => {
      ["/students", "/fees", "/attendance", "/admission-requests"].forEach(prefetchRoute);
    };
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(warm, { timeout: 2500 });
      return () => window.cancelIdleCallback(id);
    }
    const t = window.setTimeout(warm, 1500);
    return () => window.clearTimeout(t);
  }, [user?.role]);

  React.useEffect(() => {
    const mainEl = document.getElementById("main-scroll-container");
    const handleScroll = () => {
      if (mainEl) {
        const scrolled = mainEl.scrollTop > 10;
        setIsScrolled((prev) => (prev !== scrolled ? scrolled : prev));
      }
    };
    if (mainEl) {
      mainEl.addEventListener("scroll", handleScroll, { passive: true });
    }
    return () => {
      if (mainEl) mainEl.removeEventListener("scroll", handleScroll);
    };
  }, []);

  const menuItems = [
    {
      id: "dashboard",
      path: "/dashboard",
      label: user.role === "admin" ? "Admin Dashboard" : "Teacher Dashboard",
      icon: LayoutDashboard,
      roles: ["admin", "teacher"],
    },
    {
      id: "students",
      path: "/students",
      label: "Students",
      icon: Users,
      roles: ["admin"],
      children: [
        {
          id: "admissions",
          path: "/admissions/requests",
          label: "Admission Requests",
          icon: UserPlus,
          roles: ["admin", "teacher"],
        },
        {
          id: "id-cards",
          path: "/id-cards",
          label: "ID Cards & QR",
          icon: ShieldCheck,
          roles: ["admin"],
        },
        {
          id: "student-accounts",
          path: "/admin/student-accounts",
          label: "Student Accounts",
          icon: KeyRound,
          roles: ["admin"],
        },
      ],
    },
    {
      id: "attendance",
      path: "/attendance",
      label: "Attendance",
      icon: CalendarCheck,
      roles: ["admin", "teacher"],
      children: [
        {
          id: "analytics",
          path: "/reports/attendance",
          label: "Attendance Analytics",
          icon: BarChart3,
          roles: ["admin"],
        },
        {
          id: "staff-attendance-history",
          path: "/admin/staff/attendance-history",
          label: "Staff Attendance History",
          icon: CalendarCheck,
          roles: ["admin"],
        },
      ],
    },
    {
      id: "exam-dashboard",
      path: "/academic/exams/dashboard",
      label: "Exam Dashboard",
      icon: Award,
      roles: ["admin", "teacher"],
      children: [
        {
          id: "marks-entry",
          path: "/academic/marks-entry",
          label: "Marks Entry",
          icon: BookOpen,
          roles: ["admin", "teacher"],
        },
        {
          id: "monthly-results",
          path: "/academic/exams/monthly-results",
          label: "Monthly Results",
          icon: BarChart3,
          roles: ["admin", "teacher"],
        },
        {
          id: "half-yearly-results",
          path: "/academic/exams/half-yearly-results",
          label: "Half Yearly Results",
          icon: Award,
          roles: ["admin", "teacher"],
        },
        {
          id: "annual-results",
          path: "/academic/exams/annual-results",
          label: "Annual Results",
          icon: BookOpen,
          roles: ["admin", "teacher"],
        },
        {
          id: "schedule-admitcards",
          path: "/academic/exams/schedule-admitcards",
          label: "Date Sheet & Admit Cards",
          icon: Calendar,
          roles: ["admin", "teacher"],
        },
        {
          id: "corrections",
          path: "/academic/exams/corrections",
          label: "Marks Correction Queue",
          icon: HelpCircle,
          roles: ["admin", "teacher"],
        },
      ],
    },
    {
      id: "teacher-timetable",
      path: "/teacher/timetable",
      label: "My Schedule",
      icon: Calendar,
      roles: ["teacher"],
    },
    {
      id: "my-attendance",
      path: "/teacher/my-attendance",
      label: "My Attendance",
      icon: CalendarCheck,
      roles: ["teacher"],
    },
    {
      id: "teacher-homework",
      path: "/teacher/homework",
      label: "Homework",
      icon: BookOpen,
      roles: ["teacher"],
    },
    {
      id: "academics",
      path: "/classes",
      label: "Academics",
      icon: BookOpen,
      roles: ["admin"],
      children: [
        {
          id: "subjects",
          path: "/academic/subjects",
          label: "Subject Master",
          icon: BookOpen,
          roles: ["admin"],
        },
        {
          id: "mappings",
          path: "/academic/mappings",
          label: "Class Mappings",
          icon: Network,
          roles: ["admin"],
        },
        {
          id: "timetable",
          path: "/academic/timetable",
          label: "Timetable Management",
          icon: Calendar,
          roles: ["admin"],
        },
        {
          id: "admin-notes",
          path: "/admin/notes",
          label: "Notes Center",
          icon: FileText,
          roles: ["admin"],
        },
      ],
    },
    {
      id: "teachers",
      path: "/teachers",
      label: "Staff",
      icon: UserSquare2,
      roles: ["admin"],
      children: [
        {
          id: "credentials",
          path: "/admin/credentials",
          label: "Credentials Manager",
          icon: KeyRound,
          roles: ["admin"],
        },
      ],
    },
    {
      id: "fees",
      path: "/fees",
      label: "Finances & Reports",
      icon: CreditCard,
      roles: ["admin"],
      children: [
        {
          id: "fee-reports-register",
          path: "/reports/fees-register",
          label: "Fee Reports",
          icon: BarChart3,
          roles: ["admin"],
        },
      ],
    },
    {
      id: "holidays",
      path: "/admin/holidays",
      label: "Holiday Calendar",
      icon: CalendarCheck,
      roles: ["admin"],
    },
    {
      id: "admin-homework",
      path: "/admin/homework",
      label: "Homework Center",
      icon: BookOpen,
      roles: ["admin"],
    },
  ];

  const filteredMenu = menuItems.filter((item) =>
    item.roles.includes(user.role),
  );

  const toggleSidebar = () => setIsSidebarOpen(!isSidebarOpen);
  const toggleMobileMenu = () => setIsMobileMenuOpen(!isMobileMenuOpen);

  const activeItem = filteredMenu.find((item) =>
    location.pathname.startsWith(item.path),
  );
  const activeTabLabel = activeItem ? activeItem.label : "Dashboard";

  const getPageTitle = () => {
    const path = location.pathname;

    // Specific custom titles
    if (path.startsWith("/students/edit/")) return "Edit Student Profile";
    if (path.includes("/idcard")) return "ID Card Console";
    if (path === "/students/new") return "Enroll Student";
    if (path === "/students/bulk-idcards") return "Bulk ID Cards";
    if (path === "/reports/fees-register") return "Fee Reports & Statements";
    if (path === "/reports/attendance") return "Attendance Analytics";
    if (path === "/id-cards") return "ID Card Management";
    if (path === "/admin/credentials") return "Credentials Manager";
    if (path === "/admin/student-accounts") return "Student Accounts";
    if (path === "/academic/timetable") return "Timetable Management";
    if (path === "/academic/subjects") return "Subject Master";
    if (path === "/academic/mappings") return "Class Mappings";

    const segments = path.split("/").filter(Boolean);
    if (segments.length === 0) return "Dashboard";

    const lastSegment = segments[segments.length - 1];

    // Check if the last segment is a 24-character MongoDB ObjectId
    const isMongoId = /^[0-9a-fA-F]{24}$/.test(lastSegment);
    if (isMongoId) {
      if (segments.length > 1) {
        const prevSegment = segments[segments.length - 2];
        if (prevSegment === "edit") return "Edit Student Profile";
        if (prevSegment === "students") return "Student Profile";
        return prevSegment.replace("-", " ");
      }
      return "Detail View";
    }

    // Check if the last segment is a formatted Student ID (STU-XXXX-XXXX)
    if (lastSegment.startsWith("STU-")) {
      return "Student Profile";
    }

    return lastSegment
      .split("-")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
  };

  const headerInfo = getRouteHeader(location.pathname, getPageTitle);

  if (String(user?.role || "").toLowerCase() === "teacher") {
    const ownsOwnShell =
      location.pathname === "/dashboard" ||
      location.pathname === "/" ||
      location.pathname.startsWith("/teacher/profile") ||
      location.pathname.startsWith("/teacher/my-attendance") ||
      location.pathname.startsWith("/teacher/homework") ||
      location.pathname.startsWith("/teacher/timetable") ||
      location.pathname.startsWith("/teacher/students") ||
      location.pathname.startsWith("/teacher/notices") ||
      location.pathname.startsWith("/admissions/requests") ||
      location.pathname.startsWith("/academic/exams/dashboard") ||
      location.pathname.startsWith("/attendance");
    if (ownsOwnShell) return children;
    return (
      <TeacherShell
        headerCategory={headerInfo.category}
        headerTitle={headerInfo.title}
        headerSubtitle={headerInfo.description}
      >
        {children}
      </TeacherShell>
    );
  }

  const isAdminDashboardRoute =
    location.pathname === "/dashboard" || location.pathname === "/";

  return (
    <div className="lfes-dash-shell flex h-screen h-[100dvh] max-h-[100dvh] overflow-hidden">
      {isMobileMenuOpen && (
        <div
          className="lfes-sidebar-backdrop"
          onClick={toggleMobileMenu}
        />
      )}

      <aside
        className={cn(
          "lfes-sidebar",
          !isSidebarOpen && "collapsed",
          isMobileMenuOpen && "mobile-open",
        )}
        aria-label="Primary Navigation"
      >
        <div className="lfes-sidebar-brand">
          <div
            className={cn(
              "flex items-center gap-2 overflow-hidden min-w-0",
              !isSidebarOpen && !isMobileMenuOpen && "justify-center w-full",
            )}
          >
            <SchoolLogo
              className="w-8 h-8 flex-shrink-0"
              showText={isSidebarOpen || isMobileMenuOpen}
            />
          </div>
          {isMobileMenuOpen && (
            <button
              type="button"
              onClick={toggleMobileMenu}
              className="lfes-sidebar-close"
              aria-label="Close navigation menu"
            >
              <X size={16} />
            </button>
          )}
        </div>

        <nav className="lfes-sidebar-nav">
          {filteredMenu.map((item) => {
            const visibleChildren = Array.isArray(item.children)
              ? item.children.filter((child) => child.roles.includes(user.role))
              : null;

            if (visibleChildren && visibleChildren.length > 0) {
              const isParentExactActive = location.pathname === item.path;
              const isChildActive = visibleChildren.some(
                (child) => location.pathname === child.path,
              );
              const isGroupActive = isParentExactActive || isChildActive;
              const isExpanded =
                openGroups[item.id] !== undefined
                  ? openGroups[item.id]
                  : isGroupActive;
              const showExpanded = isExpanded && (isSidebarOpen || isMobileMenuOpen);

              return (
                <div
                  key={item.id}
                  className={cn("lfes-nav-group", showExpanded && "is-open")}
                >
                  <div
                    className={cn(
                      "lfes-nav-group-row",
                      isGroupActive && "active",
                      isParentExactActive && "exact-active",
                    )}
                  >
                    <Link
                      to={item.path}
                      title={!isSidebarOpen && !isMobileMenuOpen ? item.label : undefined}
                      onMouseEnter={() => prefetchRoute(item.path)}
                      onFocus={() => prefetchRoute(item.path)}
                      onTouchStart={() => prefetchRoute(item.path)}
                      onClick={() => {
                        setOpenGroups((prev) => ({ ...prev, [item.id]: true }));
                        setIsMobileMenuOpen(false);
                      }}
                      className="lfes-nav-group-link"
                    >
                      <item.icon size={17} strokeWidth={1.95} />
                      <span className="lfes-nav-label">{item.label}</span>
                      {item.id === "students" && pendingAdmissionsCount > 0 && (
                        <span
                          className="lfes-nav-badge-dot"
                          title={`${pendingAdmissionsCount} pending admission request${pendingAdmissionsCount === 1 ? "" : "s"}`}
                          aria-label={`${pendingAdmissionsCount} pending admission request${pendingAdmissionsCount === 1 ? "" : "s"}`}
                        />
                      )}
                    </Link>

                    {(isSidebarOpen || isMobileMenuOpen) && (
                      <button
                        type="button"
                        className={cn("lfes-nav-group-toggle", isExpanded && "is-open")}
                        aria-label={isExpanded ? `Collapse ${item.label}` : `Expand ${item.label}`}
                        aria-expanded={isExpanded}
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenGroups((prev) => ({
                            ...prev,
                            [item.id]: !isExpanded,
                          }));
                        }}
                      >
                        <ChevronDown size={15} className="lfes-nav-chevron" />
                      </button>
                    )}
                  </div>

                  <div
                    className={cn("lfes-nav-collapse", showExpanded && "is-open")}
                    aria-hidden={!showExpanded}
                  >
                    <div className="lfes-nav-collapse-inner">
                      <div
                        className="lfes-nav-submenu"
                        role="group"
                        aria-label={`${item.label} submenu`}
                      >
                        {visibleChildren.map((child, childIdx) => {
                          const isActiveChild = location.pathname === child.path;
                          return (
                            <Link
                              key={child.id}
                              to={child.path}
                              tabIndex={showExpanded ? 0 : -1}
                              style={{ "--lfes-sub-idx": childIdx }}
                              onMouseEnter={() => prefetchRoute(child.path)}
                              onFocus={() => prefetchRoute(child.path)}
                              onTouchStart={() => prefetchRoute(child.path)}
                              onClick={() => setIsMobileMenuOpen(false)}
                              className={cn(
                                "lfes-nav-subitem",
                                isActiveChild && "active",
                              )}
                            >
                              <span className="lfes-nav-subdot" aria-hidden="true" />
                              <child.icon size={15} strokeWidth={1.9} />
                              <span className="lfes-nav-label">{child.label}</span>
                              {child.id === "admissions" && pendingAdmissionsCount > 0 && (
                                <span
                                  className="lfes-nav-badge-dot lfes-nav-badge-dot--sub"
                                  title={`${pendingAdmissionsCount} pending admission request${pendingAdmissionsCount === 1 ? "" : "s"}`}
                                  aria-label={`${pendingAdmissionsCount} pending admission request${pendingAdmissionsCount === 1 ? "" : "s"}`}
                                />
                              )}
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              );
            }

            const isActive = location.pathname === item.path;
            return (
              <Link
                key={item.id}
                to={item.path}
                title={!isSidebarOpen && !isMobileMenuOpen ? item.label : undefined}
                onMouseEnter={() => prefetchRoute(item.path)}
                onFocus={() => prefetchRoute(item.path)}
                onTouchStart={() => prefetchRoute(item.path)}
                onClick={() => setIsMobileMenuOpen(false)}
                className={cn("lfes-nav-item", isActive && "active")}
              >
                <item.icon size={17} strokeWidth={1.95} />
                <span className="lfes-nav-label">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="lfes-sidebar-footer">
          <div className="lfes-sidebar-theme-slot">
            <ThemeSwitcher />
          </div>
          <button
            type="button"
            onClick={toggleSidebar}
            className="lfes-collapse-btn"
            aria-label={isSidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
          >
            {isSidebarOpen ? (
              <ChevronLeft size={16} />
            ) : (
              <ChevronRight size={16} />
            )}
          </button>
        </div>
      </aside>

      <div
        className={cn(
          "lfes-main-col",
          !isAdminDashboardRoute && "lfes-main-col--page",
        )}
      >
        <header className={cn("lfes-topbar", isScrolled && "is-scrolled")}>
          <div className="lfes-topbar-left">
            <button
              type="button"
              onClick={toggleMobileMenu}
              className="lfes-mobile-menu-btn"
              aria-label="Open menu"
            >
              <Menu size={18} />
            </button>
            <div className="min-w-0">
              <div className="lfes-topbar-eyebrow">
                {headerInfo.category || "ERP Admin Hub"}
              </div>
              <h1 className="lfes-topbar-title">{headerInfo.title}</h1>
            </div>
          </div>

          <div className="hidden lg:flex items-center gap-2.5">
            <div className="lfes-date-chip">
              <span className="lfes-dot-green" />
              <span>
                {new Date().toLocaleDateString("en-US", {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                })}
              </span>
            </div>
            {location.pathname === "/fees" && (
              <div className="lfes-date-chip lfes-date-chip--session">
                <span className="lfes-session-dot" />
                <span>Session 2026-2027</span>
              </div>
            )}
          </div>

          <div className="lfes-topbar-right">
            <div className="lfes-notif-slot relative flex items-center">
              <NotificationDropdown />
            </div>

            <div className="lfes-profile-pill">
              <div className="lfes-profile-avatar">
                {user.name ? user.name.charAt(0) : "A"}
              </div>
              <div className="lfes-profile-meta">
                <div className="lfes-profile-name">{user.name}</div>
                <div className="lfes-profile-status">
                  <span className="lfes-dot-green lfes-dot-green--xs" />
                  {user.role} Secured
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={logout}
              className="lfes-icon-btn lfes-icon-btn--danger"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut size={16} />
            </button>
          </div>
        </header>

        <main
          ref={mainScrollRef}
          id="main-scroll-container"
          className={cn(
            "lfes-main-scroll",
            !isAdminDashboardRoute && "lfes-main-scroll--page",
            !isAdminDashboardRoute &&
              (location.pathname === "/fees"
                ? "p-0"
                : "px-4 py-4 sm:px-6 lg:px-8"),
          )}
        >
          <span
            key={`bar-${location.pathname}`}
            className="erp-route-bar"
            aria-hidden="true"
          />
          {isAdminDashboardRoute ? (
            <div key={location.pathname} className="erp-page-transition">
              {children}
            </div>
          ) : (
            <div
              key={location.pathname}
              className={cn(
                "erp-page-transition",
                location.pathname === "/fees"
                  ? "w-full"
                  : "max-w-7xl mx-auto pb-16",
              )}
            >
              {children}
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

export default Layout;
