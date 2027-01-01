import React, { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import {
  Plus,
  Search,
  Eye,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Edit2,
  Trash2,
  Send,
  FileText,
  UserCheck,
  ChevronDown,
  Check,
  X,
} from "lucide-react";
import { TableSkeleton } from "../../components/ui/Skeleton";
import EmptyState from "../../components/ui/EmptyState";
import ConfirmModal from "../../components/ui/ConfirmModal";
import { useToast } from "../../context/ToastContext";
import { cn } from "../../utils/cn";
import { useAuth } from "../../context/AuthContext";
import api from "../../services/api";
import TeacherAdmissionPortal from "../../components/teacher-portal/TeacherAdmissionPortal";
import { STALE_TIMES, queryKeys } from "../../lib/queryKeys";
import { invalidateAdmissionQueries } from "../../lib/queryClient";
import "./admissionRequestList.css";

const formatClassLabel = (admissionClass = "", section = "") => {
  const raw = String(admissionClass || "").trim();
  if (!raw) return { primary: "—", section: "", showSection: false };
  const cleaned = raw.replace(/^class\s+/i, "").trim();
  const formatted = `Class ${cleaned}`;
  const sec = String(section || "").trim();
  const alreadyHasSection =
    !sec ||
    new RegExp(`[-\\s]${sec}$`, "i").test(cleaned) ||
    cleaned.toUpperCase() === sec.toUpperCase();
  return {
    primary: formatted,
    section: sec,
    showSection: !alreadyHasSection,
  };
};

const FilterPillDropdown = ({
  prefix,
  value,
  options,
  onChange,
  isFiltered = false,
  ariaLabel,
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDocDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const activeOpt = options.find((opt) => opt.value === value) || options[0];

  return (
    <div className="arl-dd-wrap" ref={wrapRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          "arl-dd-trigger",
          open && "is-open",
          isFiltered && "is-filtered",
        )}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel || prefix}
      >
        <span className="arl-dd-prefix">{prefix}:</span>
        <span className="arl-dd-val">{activeOpt?.label}</span>
        <ChevronDown size={14} className="arl-dd-caret" />
      </button>

      {open && (
        <div className="arl-dd-menu custom-scrollbar" role="listbox">
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={cn("arl-dd-opt", selected && "is-selected")}
              >
                <span>{opt.label}</span>
                {selected && <Check size={14} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

const AdmissionRequestList = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { addToast } = useToast();

  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isSubmitOpen, setIsSubmitOpen] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState(null);

  // Filters & Search
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [classFilter, setClassFilter] = useState("all");
  const [sortBy, setSortBy] = useState("latest");

  // Pagination
  const [page, setPage] = useState(1);

  const classesList = [
    "Nursery",
    "LKG",
    "UKG",
    "1st",
    "2nd",
    "3rd",
    "4th",
    "5th",
    "6th",
    "7th",
    "8th",
    "9th",
    "10th",
    "11th",
    "12th",
  ];

  const listParams = useMemo(
    () => ({
      page,
      limit: 10,
      sort: sortBy,
      ...(appliedSearch.trim() ? { search: appliedSearch } : {}),
      ...(statusFilter !== "all" ? { status: statusFilter } : {}),
      ...(classFilter !== "all" ? { admissionClass: classFilter } : {}),
    }),
    [page, sortBy, appliedSearch, statusFilter, classFilter],
  );

  const requestsQuery = useQuery({
    queryKey: queryKeys.admissions.list(listParams),
    staleTime: STALE_TIMES.LIVE,
    refetchOnMount: "always",
    refetchInterval: 15 * 1000,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const res = await api.get("/admission-requests", {
        params: listParams,
        signal,
      });
      if (!res.data.success) {
        throw new Error(
          res.data?.message || "Failed to fetch admission requests",
        );
      }
      return {
        requests: res.data.data.requests || [],
        totalCount: res.data.data.pagination?.total || 0,
        totalPages: res.data.data.pagination?.pages || 1,
      };
    },
  });

  const statsQuery = useQuery({
    queryKey: queryKeys.admissions.stats(),
    staleTime: STALE_TIMES.LIVE,
    refetchOnMount: "always",
    refetchInterval: 15 * 1000,
    refetchIntervalInBackground: false,
    enabled: user?.role === "admin",
    queryFn: async ({ signal }) => {
      const res = await api.get("/admission-requests", {
        params: { limit: 10000 },
        signal,
      });
      if (!res.data.success) {
        return {
          pending: 0,
          underReview: 0,
          approved: 0,
          rejected: 0,
          today: 0,
          total: 0,
        };
      }
      const allReqs = res.data.data.requests || [];
      const todayStr = new Date().toDateString();
      const counts = allReqs.reduce(
        (acc, req) => {
          if (req.status === "Submitted") acc.pending++;
          else if (req.status === "Under Review") acc.underReview++;
          else if (req.status === "Approved") acc.approved++;
          else if (req.status === "Rejected") acc.rejected++;
          if (new Date(req.createdAt).toDateString() === todayStr) {
            acc.today++;
          }
          return acc;
        },
        { pending: 0, underReview: 0, approved: 0, rejected: 0, today: 0 },
      );
      return { ...counts, total: allReqs.length };
    },
  });

  const requests = requestsQuery.data?.requests || [];
  const totalCount = requestsQuery.data?.totalCount || 0;
  const totalPages = requestsQuery.data?.totalPages || 1;
  const loading = requestsQuery.isPending;
  const stats = statsQuery.data || {
    pending: 0,
    underReview: 0,
    approved: 0,
    rejected: 0,
    today: 0,
    total: 0,
  };

  useEffect(() => {
    if (requestsQuery.isError && !requestsQuery.data) {
      addToast(
        requestsQuery.error?.response?.data?.message ||
          "Failed to fetch admission requests",
        "error",
      );
    }
  }, [
    requestsQuery.isError,
    requestsQuery.data,
    requestsQuery.error,
    addToast,
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (appliedSearch !== search) {
        setPage(1);
        setAppliedSearch(search);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search, appliedSearch]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    if (appliedSearch === search) {
      void requestsQuery.refetch();
    } else {
      setAppliedSearch(search);
    }
  };

  const hasActiveFilters =
    Boolean(search.trim()) ||
    statusFilter !== "all" ||
    classFilter !== "all" ||
    sortBy !== "latest";

  const handleClearFilters = () => {
    setSearch("");
    setAppliedSearch("");
    setStatusFilter("all");
    setClassFilter("all");
    setSortBy("latest");
    setPage(1);
  };

  const handleDeleteClick = (req) => {
    setSelectedRequest(req);
    setIsDeleteOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!selectedRequest) return;
    try {
      const res = await api.delete(
        `/admission-requests/${selectedRequest._id}`,
      );
      if (res.data.success) {
        addToast("Admission request deleted successfully", "success");
        void invalidateAdmissionQueries();
      }
    } catch (err) {
      addToast(
        err.response?.data?.message || "Failed to delete request",
        "error",
      );
    } finally {
      setIsDeleteOpen(false);
      setSelectedRequest(null);
    }
  };

  const handleSubmitClick = (req) => {
    setSelectedRequest(req);
    setIsSubmitOpen(true);
  };

  const handleConfirmSubmit = async () => {
    if (!selectedRequest) return;
    try {
      const res = await api.post(
        `/admission-requests/${selectedRequest._id}/submit`,
      );
      if (res.data.success) {
        addToast("Admission request submitted for review", "success");
        void invalidateAdmissionQueries();
      }
    } catch (err) {
      addToast(
        err.response?.data?.message || "Failed to submit request",
        "error",
      );
    } finally {
      setIsSubmitOpen(false);
      setSelectedRequest(null);
    }
  };

  const handleDuplicate = (req) => {
    navigate("/admissions/requests/new", { state: { duplicateData: req } });
  };

  const getStatusClass = (status) => {
    switch (status) {
      case "Draft":
        return "arl-status-badge--draft";
      case "Submitted":
        return "arl-status-badge--submitted";
      case "Under Review":
        return "arl-status-badge--review";
      case "Approved":
        return "arl-status-badge--approved";
      case "Rejected":
        return "arl-status-badge--rejected";
      case "Cancelled":
        return "arl-status-badge--cancelled";
      default:
        return "arl-status-badge--draft";
    }
  };

  const getStatusIcon = (status) => {
    switch (status) {
      case "Draft":
        return <FileText size={12} />;
      case "Submitted":
        return <Clock size={12} />;
      case "Under Review":
        return <AlertCircle size={12} />;
      case "Approved":
        return <CheckCircle2 size={12} />;
      case "Rejected":
        return <XCircle size={12} />;
      default:
        return null;
    }
  };

  const statusOptions = [
    { value: "all", label: "All Statuses" },
    { value: "Draft", label: "Draft" },
    { value: "Submitted", label: "Submitted" },
    { value: "Under Review", label: "Under Review" },
    { value: "Approved", label: "Approved" },
    { value: "Rejected", label: "Rejected" },
  ];

  const classOptions = [
    { value: "all", label: "All Classes" },
    ...classesList.map((c) => ({ value: c, label: c })),
  ];

  const sortOptions = [
    { value: "latest", label: "Newest" },
    { value: "oldest", label: "Oldest" },
    { value: "alphabetical", label: "A–Z" },
    { value: "status", label: "By Status" },
  ];

  return (
    <div className="arl-page">
      {/* Compact Top Summary & Primary Action */}
      <div className="arl-head">
        <div className="arl-head-summary">
          <p className="arl-head-title">
            Review, approve and track student admission applications
          </p>
          <span className="arl-count-chip">
            {totalCount} {totalCount === 1 ? "Application" : "Applications"}
          </span>
        </div>

        {user.role === "teacher" && (
          <button
            type="button"
            onClick={() => navigate("/admissions/requests/new")}
            className="arl-new-btn"
          >
            <Plus size={16} strokeWidth={2.5} />
            <span>New Request</span>
          </button>
        )}
        {user.role === "admin" && (
          <button
            type="button"
            onClick={() => navigate("/admissions/requests/direct")}
            className="arl-new-btn"
          >
            <Plus size={16} strokeWidth={2.5} />
            <span>New Admission</span>
          </button>
        )}
      </div>

      {/* 4 Interactive Admin Stat Cards */}
      {user.role === "admin" && (
        <div className="arl-stats-grid">
          <button
            type="button"
            onClick={() => {
              setStatusFilter((prev) =>
                prev === "Submitted" ? "all" : "Submitted",
              );
              setPage(1);
            }}
            className={cn(
              "arl-stat-card arl-tone-blue",
              statusFilter === "Submitted" && "is-active",
            )}
          >
            <div>
              <span className="arl-stat-label">Pending</span>
              <span className="arl-stat-value">{stats.pending}</span>
            </div>
            <div className="arl-stat-icon">
              <Clock size={18} />
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter((prev) =>
                prev === "Under Review" ? "all" : "Under Review",
              );
              setPage(1);
            }}
            className={cn(
              "arl-stat-card arl-tone-amber",
              statusFilter === "Under Review" && "is-active",
            )}
          >
            <div>
              <span className="arl-stat-label">Under Review</span>
              <span className="arl-stat-value">{stats.underReview}</span>
            </div>
            <div className="arl-stat-icon">
              <AlertCircle size={18} />
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter((prev) =>
                prev === "Approved" ? "all" : "Approved",
              );
              setPage(1);
            }}
            className={cn(
              "arl-stat-card arl-tone-green",
              statusFilter === "Approved" && "is-active",
            )}
          >
            <div>
              <span className="arl-stat-label">Approved</span>
              <span className="arl-stat-value">{stats.approved}</span>
            </div>
            <div className="arl-stat-icon">
              <CheckCircle2 size={18} />
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter((prev) =>
                prev === "Rejected" ? "all" : "Rejected",
              );
              setPage(1);
            }}
            className={cn(
              "arl-stat-card arl-tone-red",
              statusFilter === "Rejected" && "is-active",
            )}
          >
            <div>
              <span className="arl-stat-label">Rejected</span>
              <span className="arl-stat-value">{stats.rejected}</span>
            </div>
            <div className="arl-stat-icon">
              <XCircle size={18} />
            </div>
          </button>
        </div>
      )}

      {/* Main Directory Card with Deep Neumorphic Search & Filter Bar */}
      <div className="arl-directory-card">
        <div className="arl-toolbar">
          <form onSubmit={handleSearchSubmit} className="arl-search-form">
            <Search size={16} className="arl-search-icon" />
            <input
              type="text"
              placeholder="Search student, father name, phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="arl-search-input"
              aria-label="Search admission requests"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setAppliedSearch("");
                  setPage(1);
                }}
                className="arl-search-clear"
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </form>

          <div className="arl-filters-row">
            <FilterPillDropdown
              prefix="Status"
              value={statusFilter}
              options={statusOptions}
              isFiltered={statusFilter !== "all"}
              ariaLabel="Filter by status"
              onChange={(val) => {
                setStatusFilter(val);
                setPage(1);
              }}
            />

            <FilterPillDropdown
              prefix="Class"
              value={classFilter}
              options={classOptions}
              isFiltered={classFilter !== "all"}
              ariaLabel="Filter by class"
              onChange={(val) => {
                setClassFilter(val);
                setPage(1);
              }}
            />

            <FilterPillDropdown
              prefix="Sort"
              value={sortBy}
              options={sortOptions}
              isFiltered={sortBy !== "latest"}
              ariaLabel="Sort admission requests"
              onChange={(val) => setSortBy(val)}
            />

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="arl-clear-btn"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <TableSkeleton rows={5} cols={user.role === "admin" ? 7 : 6} />
        ) : requests.length === 0 ? (
          <div style={{ padding: "28px 16px" }}>
            <EmptyState
              title="No admission requests found"
              description="Try adjusting your search or filter selections, or create a new admission."
            />
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="arl-table-wrap">
              <table className="arl-table">
                <thead>
                  <tr>
                    <th>Student Details</th>
                    <th>Class Info</th>
                    <th>Parent / Phone</th>
                    {user.role === "admin" && <th>Submitted By</th>}
                    <th>Date</th>
                    <th>Status</th>
                    <th className="is-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {requests.map((req) => {
                    const cls = formatClassLabel(
                      req.studentInfo?.admissionClass,
                      req.studentInfo?.section,
                    );
                    return (
                      <tr
                        key={req._id}
                        onClick={() =>
                          navigate(`/admissions/requests/details/${req._id}`)
                        }
                      >
                        <td>
                          <div className="arl-student-cell">
                            <div className="arl-avatar">
                              {req.studentInfo?.fullName?.charAt(0) || "?"}
                            </div>
                            <div className="min-w-0">
                              <p className="arl-primary-text">
                                {req.studentInfo?.fullName || "—"}
                              </p>
                              <p className="arl-secondary-text arl-secondary-text--upper">
                                {req.studentInfo?.gender || "—"}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td>
                          <p className="arl-primary-text">{cls.primary}</p>
                          {cls.showSection && (
                            <p className="arl-secondary-text">
                              Section {cls.section}
                            </p>
                          )}
                        </td>
                        <td>
                          <p className="arl-primary-text">
                            {req.parentInfo?.fatherName || "—"}
                          </p>
                          <p className="arl-secondary-text">
                            {req.parentInfo?.phone || "—"}
                          </p>
                        </td>
                        {user.role === "admin" && (
                          <td>
                            <p className="arl-primary-text">
                              {req.submittedBy?.name ||
                                req.createdBy?.name ||
                                "System"}
                            </p>
                            <p className="arl-secondary-text arl-secondary-text--upper">
                              {req.submittedBy?.role ||
                                req.createdBy?.role ||
                                "User"}
                            </p>
                          </td>
                        )}
                        <td>
                          <span className="arl-date-text">
                            {new Date(req.createdAt).toLocaleDateString(
                              "en-IN",
                              {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              },
                            )}
                          </span>
                        </td>
                        <td>
                          <span
                            className={cn(
                              "arl-status-badge",
                              getStatusClass(req.status),
                            )}
                          >
                            {getStatusIcon(req.status)}
                            <span>{req.status}</span>
                          </span>
                        </td>
                        <td
                          className="is-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="arl-actions">
                            <button
                              type="button"
                              onClick={() =>
                                navigate(
                                  `/admissions/requests/details/${req._id}`,
                                )
                              }
                              className="arl-act-btn"
                              title="View Details"
                              aria-label="View Details"
                            >
                              <Eye size={16} />
                            </button>

                            {user.role === "teacher" &&
                              req.status === "Draft" && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleSubmitClick(req)}
                                    className="arl-act-btn"
                                    title="Submit Request"
                                    aria-label="Submit Request"
                                  >
                                    <Send size={15} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      navigate(
                                        `/admissions/requests/edit/${req._id}`,
                                      )
                                    }
                                    className="arl-act-btn arl-act-btn--warn"
                                    title="Edit Request"
                                    aria-label="Edit Request"
                                  >
                                    <Edit2 size={15} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteClick(req)}
                                    className="arl-act-btn arl-act-btn--danger"
                                    title="Delete Draft"
                                    aria-label="Delete Draft"
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                </>
                              )}

                            {user.role === "teacher" &&
                              req.status === "Rejected" && (
                                <button
                                  type="button"
                                  onClick={() => handleDuplicate(req)}
                                  className="arl-act-btn arl-act-btn--success"
                                  title="Duplicate & Re-apply"
                                  aria-label="Duplicate & Re-apply"
                                >
                                  <UserCheck size={15} />
                                </button>
                              )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="arl-mobile-list">
              {requests.map((req) => {
                const cls = formatClassLabel(
                  req.studentInfo?.admissionClass,
                  req.studentInfo?.section,
                );
                return (
                  <div key={req._id} className="arl-mobile-card">
                    <div className="arl-mobile-top">
                      <div className="arl-student-cell">
                        <div className="arl-avatar">
                          {req.studentInfo?.fullName?.charAt(0) || "?"}
                        </div>
                        <div className="min-w-0">
                          <p
                            className="arl-primary-text"
                            style={{ whiteSpace: "normal" }}
                          >
                            {req.studentInfo?.fullName || "—"}
                          </p>
                          <p className="arl-secondary-text">
                            {cls.primary}
                            {cls.showSection ? ` - ${cls.section}` : ""} •{" "}
                            {req.studentInfo?.gender || "—"}
                          </p>
                        </div>
                      </div>
                      <span
                        className={cn(
                          "arl-status-badge",
                          getStatusClass(req.status),
                        )}
                      >
                        {getStatusIcon(req.status)}
                        <span>{req.status}</span>
                      </span>
                    </div>

                    <div className="arl-mobile-meta">
                      <div className="arl-meta-cell">
                        <span>Parent</span>
                        <strong>{req.parentInfo?.fatherName || "—"}</strong>
                      </div>
                      <div className="arl-meta-cell">
                        <span>Phone</span>
                        <strong>{req.parentInfo?.phone || "—"}</strong>
                      </div>
                      <div className="arl-meta-cell">
                        <span>Applied Date</span>
                        <strong>
                          {new Date(req.createdAt).toLocaleDateString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })}
                        </strong>
                      </div>
                      {user.role === "admin" && (
                        <div className="arl-meta-cell">
                          <span>Submitted By</span>
                          <strong>
                            {req.submittedBy?.name ||
                              req.createdBy?.name ||
                              "System"}
                          </strong>
                        </div>
                      )}
                    </div>

                    <div className="arl-mobile-actions">
                      <button
                        type="button"
                        onClick={() =>
                          navigate(`/admissions/requests/details/${req._id}`)
                        }
                        className="arl-mob-btn arl-mob-btn--primary"
                      >
                        <Eye size={14} /> View
                      </button>
                      {user.role === "teacher" && req.status === "Draft" && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSubmitClick(req)}
                            className="arl-mob-btn"
                          >
                            <Send size={13} /> Submit
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              navigate(`/admissions/requests/edit/${req._id}`)
                            }
                            className="arl-mob-btn"
                          >
                            <Edit2 size={13} /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteClick(req)}
                            className="arl-mob-btn arl-mob-btn--danger"
                            aria-label="Delete Draft"
                          >
                            <Trash2 size={13} />
                          </button>
                        </>
                      )}
                      {user.role === "teacher" && req.status === "Rejected" && (
                        <button
                          type="button"
                          onClick={() => handleDuplicate(req)}
                          className="arl-mob-btn"
                        >
                          <UserCheck size={13} /> Re-apply
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="arl-pagination">
            <span className="arl-page-info">
              Showing {(page - 1) * 10 + 1} to {Math.min(page * 10, totalCount)}{" "}
              of {totalCount} requests
            </span>
            <div className="arl-page-btns">
              <button
                type="button"
                disabled={page === 1}
                onClick={() => setPage((p) => Math.max(p - 1, 1))}
                className="arl-page-btn"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page === totalPages}
                onClick={() => setPage((p) => Math.min(p + 1, totalPages))}
                className="arl-page-btn"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Confirmation Modals */}
      <ConfirmModal
        isOpen={isDeleteOpen}
        onClose={() => setIsDeleteOpen(false)}
        onConfirm={handleConfirmDelete}
        title="Delete Admission Draft"
        message="Are you sure you want to delete this admission request draft? This action is permanent and cannot be undone."
        confirmText="Delete"
        variant="danger"
      />

      <ConfirmModal
        isOpen={isSubmitOpen}
        onClose={() => setIsSubmitOpen(false)}
        onConfirm={handleConfirmSubmit}
        title="Submit Admission Request"
        message="Are you sure you want to submit this admission request for review? Once submitted, the Admin will review and process this student enrolment request."
        confirmText="Submit"
        variant="primary"
      />
    </div>
  );
};

const AdmissionRequestListPage = () => {
  const { user } = useAuth();
  if (String(user?.role || "").toLowerCase() === "teacher") {
    return <TeacherAdmissionPortal mode="list" />;
  }
  return <AdmissionRequestList />;
};

export default AdmissionRequestListPage;
