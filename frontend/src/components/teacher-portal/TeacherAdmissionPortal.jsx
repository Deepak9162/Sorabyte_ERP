import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  FileText,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  User,
  Users,
  X,
} from "lucide-react";
import api from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import TeacherShell from "./TeacherShell";
import { SCHOOL_TIMEZONE } from "./teacherPortalConfig";
import "./TeacherAdmissionPortal.css";

const readAdmissionCache = (key) => {
  if (!key) return null;
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const writeAdmissionCache = (key, value) => {
  if (!key) return;
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
};

const AdmissionListSkeleton = () => (
  <div className="space-y-3 animate-pulse" aria-busy="true" aria-label="Loading admission requests">
    {[0, 1, 2, 3].map((i) => (
      <section key={i} className="tp-ar-card" style={{ display: "flex", alignItems: "center", gap: 14, padding: 16 }}>
        <div style={{ width: 44, height: 44, borderRadius: 14, background: "#e2e8f0", flexShrink: 0 }} />
        <div style={{ flex: 1, display: "grid", gap: 7 }}>
          <div style={{ height: 15, width: "44%", borderRadius: 6, background: "#e2e8f0" }} />
          <div style={{ height: 12, width: "68%", borderRadius: 6, background: "#eef2f7" }} />
        </div>
        <div style={{ width: 84, height: 26, borderRadius: 999, background: "#e2e8f0", flexShrink: 0 }} />
      </section>
    ))}
  </div>
);

const AdmissionDetailSkeleton = () => (
  <div className="space-y-3 animate-pulse" aria-busy="true" aria-label="Loading request details">
    <section className="tp-ar-card" style={{ display: "grid", gap: 12, padding: 18 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <div style={{ height: 20, width: "42%", borderRadius: 8, background: "#e2e8f0" }} />
        <div style={{ height: 26, width: 92, borderRadius: 999, background: "#e2e8f0" }} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12 }}>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} style={{ display: "grid", gap: 6 }}>
            <div style={{ height: 11, width: "45%", borderRadius: 6, background: "#eef2f7" }} />
            <div style={{ height: 15, width: "80%", borderRadius: 6, background: "#e2e8f0" }} />
          </div>
        ))}
      </div>
    </section>
    <section className="tp-ar-card" style={{ display: "grid", gap: 10, padding: 18 }}>
      <div style={{ height: 16, width: "30%", borderRadius: 6, background: "#e2e8f0" }} />
      <div style={{ height: 13, width: "72%", borderRadius: 6, background: "#eef2f7" }} />
      <div style={{ height: 13, width: "58%", borderRadius: 6, background: "#eef2f7" }} />
    </section>
  </div>
);

const getIndiaDateKey = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SCHOOL_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const y = parts.find((p) => p.type === "year")?.value || "0000";
  const m = parts.find((p) => p.type === "month")?.value || "01";
  const d = parts.find((p) => p.type === "day")?.value || "01";
  return `${y}-${m}-${d}`;
};

const getInitials = (name = "") =>
  String(name)
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("") || "S";

const getShortRef = (id = "") => {
  const clean = String(id || "").trim();
  if (!clean) return "REQ-PENDING";
  return `REQ-${clean.slice(-6).toUpperCase()}`;
};

const formatIstDateTime = (value) => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: SCHOOL_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(d);
};

const formatIstDate = (value) => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: SCHOOL_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
};

const getStatusMeta = (status = "") => {
  const s = String(status).trim().toLowerCase();
  if (s === "approved") return { label: "Approved", cls: "is-approved" };
  if (s === "rejected" || s === "cancelled") {
    return { label: status || "Rejected", cls: "is-rejected" };
  }
  if (s === "under review") return { label: "Under Review", cls: "is-review" };
  if (s === "draft") return { label: "Draft", cls: "is-draft" };
  return { label: status || "Submitted", cls: "is-pending" };
};

const emptyForm = () => ({
  fullName: "",
  admissionClass: "",
  dob: "",
  gender: "",
  previousSchool: "",
  fatherName: "",
  fatherMobile: "",
  fatherOccupation: "",
  motherName: "",
  motherMobile: "",
  motherOccupation: "",
  currentAddress: "",
  city: "",
  district: "",
  state: "",
  pinCode: "",
  previousLastClass: "",
  remarks: "",
});

const sanitizePhone = (value = "") => String(value).replace(/\D/g, "").slice(0, 10);

const buildIdempotencyKey = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `adm-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

const HeroBadge = () => (
  <div className="tp-ar-hero-badge" aria-hidden="true">
    <ClipboardList size={42} strokeWidth={1.7} />
    <span className="tp-ar-hero-check">
      <Check size={16} strokeWidth={3} />
    </span>
  </div>
);

const TeacherAdmissionList = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const userId = user?.id || user?._id || "";
  const listCacheKey = userId ? `tp_adm_list:${userId}` : "";
  const cachedList = readAdmissionCache(listCacheKey);

  const [requests, setRequests] = useState(() =>
    Array.isArray(cachedList?.requests) ? cachedList.requests : []
  );
  const [schoolClasses, setSchoolClasses] = useState(() =>
    Array.isArray(cachedList?.schoolClasses) ? cachedList.schoolClasses : []
  );
  const [loading, setLoading] = useState(() => !cachedList);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const loadData = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError("");
    const [reqRes, clsRes] = await Promise.allSettled([
      api.get("/admission-requests", { params: { limit: 100, sort: "latest" } }),
      api.get("/admin/classes", { params: { all: "true" } }),
    ]);

    const prev = readAdmissionCache(listCacheKey) || {};
    let nextRequests = Array.isArray(prev.requests) ? prev.requests : [];
    let nextClasses = Array.isArray(prev.schoolClasses) ? prev.schoolClasses : [];

    if (reqRes.status === "fulfilled" && reqRes.value?.data?.success) {
      nextRequests = Array.isArray(reqRes.value.data.data?.requests)
        ? reqRes.value.data.data.requests
        : [];
      setRequests(nextRequests);
    } else if (!silent) {
      const msg =
        reqRes.status === "rejected"
          ? reqRes.reason?.response?.data?.message || reqRes.reason?.message
          : reqRes.value?.data?.message;
      setError(msg || "Unable to load admission requests right now.");
      setRequests([]);
    }

    if (clsRes.status === "fulfilled" && clsRes.value?.data?.success) {
      const list = Array.isArray(clsRes.value.data.data) ? clsRes.value.data.data : [];
      nextClasses = list.map((c) => String(c.name || "").trim()).filter(Boolean);
      setSchoolClasses(nextClasses);
    }

    if (reqRes.status === "fulfilled" || clsRes.status === "fulfilled") {
      writeAdmissionCache(listCacheKey, {
        requests: nextRequests,
        schoolClasses: nextClasses,
      });
    }
    setLoading(false);
  }, [listCacheKey]);

  useEffect(() => {
    const hasCache = Boolean(readAdmissionCache(listCacheKey));
    const timer = setTimeout(() => {
      loadData({ silent: hasCache });
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData, listCacheKey]);

  const classOptions = useMemo(() => {
    const set = new Set(schoolClasses);
    requests.forEach((r) => {
      const cls = String(r.studentInfo?.admissionClass || "").trim();
      if (cls) set.add(cls);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [schoolClasses, requests]);

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase();
    return requests.filter((req) => {
      const cls = String(req.studentInfo?.admissionClass || "").trim();
      const status = String(req.status || "").trim();
      if (classFilter && cls !== classFilter) return false;
      if (statusFilter && status.toLowerCase() !== statusFilter.toLowerCase()) return false;
      if (!q) return true;
      const hay = [
        req.studentInfo?.fullName,
        getShortRef(req._id),
        req.parentInfo?.fatherName,
        req.parentInfo?.motherName,
        req.parentInfo?.phone,
        cls,
      ]
        .join(" ")
        .toLocaleLowerCase();
      return hay.includes(q);
    });
  }, [requests, search, classFilter, statusFilter]);

  const hasFilters = Boolean(search.trim() || classFilter || statusFilter);

  const heroContent = (
    <div className="tp-ar-hero">
      <div className="tp-ar-hero-left">
        <button
          type="button"
          className="tp-ar-back"
          aria-label="Back to dashboard"
          onClick={() => navigate("/dashboard")}
        >
          <ArrowLeft size={19} />
        </button>
        <div>
          <h1>Admission Requests</h1>
          <p>Submit new student admission requests to the Admin Office.</p>
          <div className="tp-ar-hero-actions">
            <button
              type="button"
              className="tp-ar-new-btn"
              onClick={() => navigate("/admissions/requests/new")}
            >
              <Plus size={17} strokeWidth={2.6} />
              <span>New Admission Request</span>
            </button>
            <span className="tp-ar-hero-note">Official teacher submissions</span>
          </div>
        </div>
      </div>
      <HeroBadge />
    </div>
  );

  return (
    <TeacherShell heroContent={heroContent}>
      <div className="tp-ar-body">
        <section className="tp-ar-card">
          <div className="tp-ar-card-head">
            <h2>My Admission Requests</h2>
            <span className="tp-ar-count">
              {loading ? (
                <span
                  className="inline-block animate-pulse"
                  style={{ width: 68, height: 14, borderRadius: 6, background: "#e2e8f0", verticalAlign: "middle" }}
                  aria-label="Loading count"
                />
              ) : (
                `${filtered.length} request${filtered.length === 1 ? "" : "s"}`
              )}
            </span>
          </div>
          <div className="tp-ar-filters">
            <label className="tp-ar-search">
              <Search size={17} aria-hidden="true" />
              <input
                type="search"
                placeholder="Search student name or reference..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search admission requests"
              />
            </label>
            <select
              className="tp-ar-select"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              aria-label="Filter by class"
            >
              <option value="">All classes</option>
              {classOptions.map((cls) => (
                <option key={cls} value={cls}>
                  {cls}
                </option>
              ))}
            </select>
            <select
              className="tp-ar-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
            >
              <option value="">All statuses</option>
              <option value="Submitted">Submitted</option>
              <option value="Under Review">Under Review</option>
              <option value="Approved">Approved</option>
              <option value="Rejected">Rejected</option>
              <option value="Draft">Draft</option>
            </select>
            <button
              type="button"
              className="tp-btn-soft tp-ar-refresh-btn"
              onClick={loadData}
              disabled={loading}
            >
              <RefreshCw size={15} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        </section>

        {loading ? (
          <AdmissionListSkeleton />
        ) : error ? (
          <section className="tp-ar-card" role="alert">
            <div className="tp-ar-empty">
              <AlertTriangle size={28} color="#b91c1c" />
              <h3>Admission requests unavailable</h3>
              <p>{error}</p>
              <button type="button" className="tp-btn-primary" onClick={loadData}>
                <RefreshCw size={15} />
                <span>Retry</span>
              </button>
            </div>
          </section>
        ) : filtered.length === 0 ? (
          <section className="tp-ar-card">
            <div className="tp-ar-empty">
              <ClipboardList size={30} color="#6374b3" />
              <h3>{hasFilters ? "No matching requests" : "No admission requests yet"}</h3>
              <p>
                {hasFilters
                  ? "Try clearing your search or changing the selected class/status filter."
                  : "Submit a new admission request to send student inquiry details to the Admin Office."}
              </p>
              {hasFilters ? (
                <button
                  type="button"
                  className="tp-btn-soft"
                  onClick={() => {
                    setSearch("");
                    setClassFilter("");
                    setStatusFilter("");
                  }}
                >
                  Clear Filters
                </button>
              ) : (
                <button
                  type="button"
                  className="tp-btn-primary"
                  onClick={() => navigate("/admissions/requests/new")}
                >
                  <Plus size={15} />
                  <span>New Admission Request</span>
                </button>
              )}
            </div>
          </section>
        ) : (
          <>
            <div className="tp-ar-table-wrap">
              <table className="tp-ar-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Requested class</th>
                    <th>Submitted</th>
                    <th>Status</th>
                    <th style={{ width: 150 }}>Request</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((req, idx) => {
                    const st = getStatusMeta(req.status);
                    const altCls = idx % 3 === 1 ? "is-alt-1" : idx % 3 === 2 ? "is-alt-2" : "";
                    return (
                      <tr key={req._id}>
                        <td>
                          <div className="tp-ar-student-cell">
                            <span className={`tp-ar-avatar ${altCls}`}>
                              {getInitials(req.studentInfo?.fullName)}
                            </span>
                            <div className="tp-ar-student-meta">
                              <strong>{req.studentInfo?.fullName || "Unnamed Student"}</strong>
                              <small>{getShortRef(req._id)}</small>
                            </div>
                          </div>
                        </td>
                        <td><strong>{req.studentInfo?.admissionClass || "—"}</strong></td>
                        <td>{formatIstDateTime(req.submittedAt || req.createdAt)}</td>
                        <td>
                          <span className={`tp-ar-status ${st.cls}`}>{st.label}</span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="tp-ar-view-btn"
                            onClick={() => navigate(`/admissions/requests/details/${req._id}`)}
                          >
                            <span>View Details</span>
                            <ChevronRight size={15} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="tp-ar-mobile-list">
              {filtered.map((req, idx) => {
                const st = getStatusMeta(req.status);
                const altCls = idx % 3 === 1 ? "is-alt-1" : idx % 3 === 2 ? "is-alt-2" : "";
                return (
                  <article key={req._id} className="tp-ar-mobile-card">
                    <div className="tp-ar-mobile-top">
                      <div className="tp-ar-student-cell">
                        <span className={`tp-ar-avatar ${altCls}`}>
                          {getInitials(req.studentInfo?.fullName)}
                        </span>
                        <div className="tp-ar-student-meta">
                          <strong>{req.studentInfo?.fullName || "Unnamed Student"}</strong>
                          <small>{getShortRef(req._id)}</small>
                        </div>
                      </div>
                      <span className={`tp-ar-status ${st.cls}`}>{st.label}</span>
                    </div>
                    <div className="tp-ar-mobile-bottom">
                      <div>
                        <strong>{req.studentInfo?.admissionClass || "—"}</strong>
                        <small>{formatIstDateTime(req.submittedAt || req.createdAt)}</small>
                      </div>
                      <button
                        type="button"
                        className="tp-ar-view-btn"
                        onClick={() => navigate(`/admissions/requests/details/${req._id}`)}
                      >
                        <span>View Details</span>
                        <ChevronRight size={15} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </div>
    </TeacherShell>
  );
};

const TeacherAdmissionDetails = () => {
  const { user } = useAuth();
  const { id } = useParams();
  const navigate = useNavigate();
  const userId = user?.id || user?._id || "";
  const detailCacheKey = userId && id ? `tp_adm_detail:${userId}:${id}` : "";
  const cachedDetail = readAdmissionCache(detailCacheKey);

  const [request, setRequest] = useState(() => cachedDetail || null);
  const [loading, setLoading] = useState(() => !cachedDetail);
  const [error, setError] = useState("");

  const loadDetails = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const res = await api.get(`/admission-requests/${encodeURIComponent(id || "")}`);
      if (!res.data?.success || !res.data?.data) {
        throw new Error(res.data?.message || "Admission request not found.");
      }
      setRequest(res.data.data);
      writeAdmissionCache(detailCacheKey, res.data.data);
    } catch (err) {
      if (!silent) {
        setError(
          err.response?.data?.message ||
            err.message ||
            "You do not have permission to view this admission request."
        );
        setRequest(null);
      }
    } finally {
      setLoading(false);
    }
  }, [id, detailCacheKey]);

  useEffect(() => {
    loadDetails({ silent: Boolean(readAdmissionCache(detailCacheKey)) });
  }, [loadDetails, detailCacheKey]);

  const st = getStatusMeta(request?.status);

  const heroContent = (
    <div className="tp-ar-hero">
      <div className="tp-ar-hero-left">
        <button
          type="button"
          className="tp-ar-back"
          aria-label="Back to admission requests"
          onClick={() => navigate("/admissions/requests")}
        >
          <ArrowLeft size={19} />
        </button>
        <div>
          <h1>Request Details</h1>
          <p>
            {request
              ? `${getShortRef(request._id)} · ${formatIstDateTime(request.submittedAt || request.createdAt)}`
              : "Read-only admission inquiry"}
          </p>
        </div>
      </div>
      <HeroBadge />
    </div>
  );

  return (
    <TeacherShell heroContent={heroContent}>
      <div className="tp-ar-body">
        {loading ? (
          <AdmissionDetailSkeleton />
        ) : error ? (
          <section className="tp-ar-card" role="alert">
            <div className="tp-ar-empty">
              <AlertTriangle size={28} color="#b91c1c" />
              <h3>Unable to open request</h3>
              <p>{error}</p>
              <button
                type="button"
                className="tp-btn-primary"
                onClick={() => navigate("/admissions/requests")}
              >
                Back to Admission Requests
              </button>
            </div>
          </section>
        ) : (
          <>
            <section className="tp-ar-card">
              <div className="tp-ar-card-head" style={{ marginBottom: 4 }}>
                <h2>{request.studentInfo?.fullName || "Unnamed Student"}</h2>
                <span className={`tp-ar-status ${st.cls}`}>{st.label}</span>
              </div>
              <p style={{ margin: 0, color: "#5e6a8a", fontSize: 13.5, fontWeight: 600 }}>
                Request status only. Approval, enrollment, roll numbers, and fee setup are handled
                by the Admin Office.
              </p>
            </section>

            <section className="tp-ar-card">
              <div className="tp-ar-section-head">
                <span className="tp-ar-section-icon">
                  <User size={19} />
                </span>
                <h2>Student Information</h2>
              </div>
              <div className="tp-ar-grid-2">
                <div className="tp-ar-detail-item">
                  <label>Student Full Name</label>
                  <span>{request.studentInfo?.fullName || "—"}</span>
                </div>
                <div className="tp-ar-detail-item">
                  <label>Admission Class</label>
                  <span>{request.studentInfo?.admissionClass || "—"}</span>
                </div>
                <div className="tp-ar-detail-item">
                  <label>Date of Birth</label>
                  <span>{formatIstDate(request.studentInfo?.dob)}</span>
                </div>
                <div className="tp-ar-detail-item">
                  <label>Gender</label>
                  <span>{request.studentInfo?.gender || "—"}</span>
                </div>
                <div className="tp-ar-detail-item">
                  <label>Previous School</label>
                  <span>{request.studentInfo?.previousSchool || "—"}</span>
                </div>
                <div className="tp-ar-detail-item">
                  <label>Previous Last Class</label>
                  <span>{request.studentInfo?.previousLastClass || "—"}</span>
                </div>
              </div>
            </section>

            <section className="tp-ar-card">
              <div className="tp-ar-section-head">
                <span className="tp-ar-section-icon is-green">
                  <Users size={19} />
                </span>
                <h2>Father&apos;s Information</h2>
              </div>
              <div className="tp-ar-grid-2">
                <div className="tp-ar-detail-item">
                  <label>Father&apos;s Name</label>
                  <span>{request.parentInfo?.fatherName || "—"}</span>
                </div>
                <div className="tp-ar-detail-item">
                  <label>Father&apos;s Contact Number</label>
                  <span>{request.parentInfo?.fatherMobile || request.parentInfo?.phone || "—"}</span>
                </div>
                <div className="tp-ar-detail-item">
                  <label>Father&apos;s Occupation</label>
                  <span>{request.parentInfo?.fatherOccupation || "—"}</span>
                </div>
              </div>
            </section>

            <section className="tp-ar-card">
              <div className="tp-ar-section-head">
                <span className="tp-ar-section-icon is-rose">
                  <Users size={19} />
                </span>
                <h2>Mother&apos;s Information</h2>
              </div>
              <div className="tp-ar-grid-2">
                <div className="tp-ar-detail-item">
                  <label>Mother&apos;s Name</label>
                  <span>{request.parentInfo?.motherName || "—"}</span>
                </div>
                <div className="tp-ar-detail-item">
                  <label>Mother&apos;s Contact Number</label>
                  <span>{request.parentInfo?.motherMobile || "—"}</span>
                </div>
                <div className="tp-ar-detail-item">
                  <label>Mother&apos;s Occupation</label>
                  <span>{request.parentInfo?.motherOccupation || "—"}</span>
                </div>
              </div>
            </section>

            <section className="tp-ar-card">
              <div className="tp-ar-section-head">
                <span className="tp-ar-section-icon is-amber">
                  <MapPin size={19} />
                </span>
                <h2>Address &amp; Additional Details</h2>
              </div>
              <div className="tp-ar-grid-2">
                <div className="tp-ar-detail-item tp-ar-span-full">
                  <label>Residential Address</label>
                  <span>
                    {request.address?.currentAddress || request.address?.permanentAddress || "—"}
                  </span>
                </div>
                <div className="tp-ar-detail-item">
                  <label>Town / City</label>
                  <span>{request.address?.city || "—"}</span>
                </div>
                <div className="tp-ar-detail-item">
                  <label>District</label>
                  <span>{request.address?.district || "—"}</span>
                </div>
                <div className="tp-ar-detail-item">
                  <label>State</label>
                  <span>{request.address?.state || "—"}</span>
                </div>
                <div className="tp-ar-detail-item">
                  <label>PIN Code</label>
                  <span>{request.address?.pinCode || "—"}</span>
                </div>
                <div className="tp-ar-detail-item tp-ar-span-full">
                  <label>Teacher Remarks</label>
                  <span>{request.additionalNotes?.remarks || "—"}</span>
                </div>
                {request.reviewNotes && (
                  <div className="tp-ar-detail-item tp-ar-span-full">
                    <label>Admin Office Notes</label>
                    <span>{request.reviewNotes}</span>
                  </div>
                )}
              </div>
            </section>
          </>
        )}
      </div>
    </TeacherShell>
  );
};

const TeacherAdmissionForm = () => {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const idempotencyRef = useRef(buildIdempotencyKey());
  const formRef = useRef(null);

  const [form, setForm] = useState(emptyForm);
  const [classes, setClasses] = useState([]);
  const [existingRequests, setExistingRequests] = useState([]);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState("");
  const [duplicateWarning, setDuplicateWarning] = useState("");
  const [dirty, setDirty] = useState(false);

  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState(null);

  const todayKey = useMemo(() => getIndiaDateKey(new Date()), []);

  useEffect(() => {
    let active = true;
    const loadOptions = async () => {
      const [clsRes, reqRes] = await Promise.allSettled([
        api.get("/admin/classes", { params: { all: "true" } }),
        api.get("/admission-requests", { params: { limit: 100 } }),
      ]);
      if (!active) return;
      if (clsRes.status === "fulfilled" && clsRes.value?.data?.success) {
        const list = Array.isArray(clsRes.value.data.data) ? clsRes.value.data.data : [];
        const unique = Array.from(
          new Set(list.map((c) => String(c.name || "").trim()).filter(Boolean))
        ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
        setClasses(unique);
      }
      if (reqRes.status === "fulfilled" && reqRes.value?.data?.success) {
        setExistingRequests(
          Array.isArray(reqRes.value.data.data?.requests) ? reqRes.value.data.data.requests : []
        );
      }
    };
    loadOptions();
    return () => {
      active = false;
    };
  }, []);

  // Native unload protection while form has unsaved edits (ID 79)
  useEffect(() => {
    if (!dirty || receipt) return undefined;
    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [dirty, receipt]);

  const setField = (key, value) => {
    setDirty(true);
    setServerError("");
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const validate = () => {
    const next = {};
    if (!form.fullName.trim()) next.fullName = "Student full name is required.";
    if (!form.admissionClass.trim()) next.admissionClass = "Please select an admission class.";
    if (!form.dob) {
      next.dob = "Date of birth is required.";
    } else if (form.dob > todayKey) {
      next.dob = "Date of birth cannot be in the future.";
    }
    if (!form.gender) next.gender = "Please select gender.";

    const fatherComplete = Boolean(form.fatherName.trim() && sanitizePhone(form.fatherMobile).length === 10);
    const motherComplete = Boolean(form.motherName.trim() && sanitizePhone(form.motherMobile).length === 10);

    if (form.fatherMobile && sanitizePhone(form.fatherMobile).length !== 10) {
      next.fatherMobile = "Enter a valid 10-digit mobile number.";
    }
    if (form.motherMobile && sanitizePhone(form.motherMobile).length !== 10) {
      next.motherMobile = "Enter a valid 10-digit mobile number.";
    }
    if (!fatherComplete && !motherComplete) {
      next.fatherName = "Enter the name and 10-digit mobile number of at least one parent.";
    }

    if (form.pinCode.trim() && !/^\d{6}$/.test(form.pinCode.trim())) {
      next.pinCode = "PIN code must be 6 digits.";
    }

    setErrors(next);

    // Possible duplicate warning (non-blocking for siblings with shared family phone!)
    const nameNorm = form.fullName.trim().toLocaleLowerCase();
    const activePhone = sanitizePhone(form.fatherMobile || form.motherMobile);
    const dup = existingRequests.find((r) => {
      const rName = String(r.studentInfo?.fullName || "").trim().toLocaleLowerCase();
      const rClass = String(r.studentInfo?.admissionClass || "").trim();
      const rDob = r.studentInfo?.dob ? getIndiaDateKey(new Date(r.studentInfo.dob)) : "";
      const rPhone = sanitizePhone(r.parentInfo?.phone || r.parentInfo?.fatherMobile || "");
      return rName === nameNorm && rClass === form.admissionClass && rDob === form.dob && rPhone === activePhone;
    });
    setDuplicateWarning(
      dup
        ? `Possible duplicate found: ${getShortRef(dup._id)} (${dup.studentInfo?.fullName} for ${dup.studentInfo?.admissionClass}). Please confirm before submitting.`
        : ""
    );

    const firstKey = Object.keys(next)[0];
    if (firstKey) {
      requestAnimationFrame(() => {
        const el = formRef.current?.querySelector(`[name="${firstKey}"]`);
        el?.focus();
      });
      return false;
    }
    return true;
  };

  const handleOpenConfirm = (e) => {
    e.preventDefault();
    if (!validate()) return;
    setConfirmSubmitOpen(true);
  };

  const handleSubmitConfirmed = async () => {
    if (submitting) return;
    setSubmitting(true);
    setServerError("");

    const fatherMobile = sanitizePhone(form.fatherMobile);
    const motherMobile = sanitizePhone(form.motherMobile);
    const useFather = Boolean(form.fatherName.trim() && fatherMobile.length === 10);
    const primaryPhone = useFather ? fatherMobile : motherMobile;
    const primaryContactName = useFather ? form.fatherName.trim() : form.motherName.trim();
    const primaryRelation = useFather ? "Father" : "Mother";

    const payload = {
      status: "Submitted",
      idempotencyKey: idempotencyRef.current,
      studentInfo: {
        fullName: form.fullName.trim(),
        admissionClass: form.admissionClass.trim(),
        dob: form.dob,
        gender: form.gender,
        previousSchool: form.previousSchool.trim(),
        previousLastClass: form.previousLastClass.trim(),
      },
      parentInfo: {
        fatherName: form.fatherName.trim() || "Not Provided",
        fatherMobile,
        fatherOccupation: form.fatherOccupation.trim(),
        motherName: form.motherName.trim() || "Not Provided",
        motherMobile,
        motherOccupation: form.motherOccupation.trim(),
        phone: primaryPhone,
        alternativePhone: useFather ? motherMobile : fatherMobile,
      },
      address: {
        currentAddress: form.currentAddress.trim(),
        city: form.city.trim(),
        district: form.district.trim(),
        state: form.state.trim(),
        pinCode: form.pinCode.trim(),
      },
      emergencyContact: {
        contactPerson: primaryContactName,
        relationship: primaryRelation,
        phone: primaryPhone,
      },
      additionalNotes: {
        remarks: form.remarks.trim(),
      },
    };

    try {
      const res = await api.post("/admission-requests", payload);
      if (!res.data?.success || !res.data?.data) {
        throw new Error(res.data?.message || "Failed to submit admission request.");
      }
      const created = res.data.data;
      setReceipt(created);
      setDirty(false);
      setConfirmSubmitOpen(false);
      addToast("Admission request submitted to the Admin Office.", "success");
    } catch (err) {
      setConfirmSubmitOpen(false);
      setServerError(
        err.response?.data?.message ||
          err.message ||
          "Could not submit the admission request. Your entries have been preserved — please retry."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleLeave = () => {
    if (dirty && !receipt) {
      setDiscardOpen(true);
    } else {
      navigate("/admissions/requests");
    }
  };

  const handleSubmitAnother = () => {
    idempotencyRef.current = buildIdempotencyKey();
    setForm(emptyForm());
    setErrors({});
    setServerError("");
    setDuplicateWarning("");
    setDirty(false);
    setReceipt(null);
  };

  const heroContent = (
    <div className="tp-ar-hero">
      <div className="tp-ar-hero-left">
        <button
          type="button"
          className="tp-ar-back"
          aria-label="Back to admission requests"
          onClick={handleLeave}
        >
          <ArrowLeft size={19} />
        </button>
        <div>
          <h1>{receipt ? "Admission Requests" : "New Admission Request"}</h1>
          <p>
            {receipt
              ? "Submission confirmation"
              : "Enter student details to submit to the Admin Office."}
          </p>
        </div>
      </div>
      <HeroBadge />
    </div>
  );

  if (receipt) {
    const st = getStatusMeta(receipt.status);
    return (
      <TeacherShell heroContent={heroContent}>
        <div className="tp-ar-body">
          <section className="tp-ar-receipt">
            <div className="tp-ar-receipt-icon">
              <CheckCircle2 size={32} />
            </div>
            <h2>Admission request submitted</h2>
            <p>
              This request has been sent to the Admin Office for review. It is not completed
              enrollment until approved by an administrator.
            </p>
            <div className="tp-ar-receipt-box">
              <strong>
                {receipt.studentInfo?.fullName} · {receipt.studentInfo?.admissionClass}
              </strong>
              <span>
                {getShortRef(receipt._id)} · {formatIstDateTime(receipt.submittedAt || receipt.createdAt)}
              </span>
              <span className={`tp-ar-status ${st.cls}`}>{st.label}</span>
            </div>
            <div className="tp-ar-receipt-actions">
              <button
                type="button"
                className="tp-btn-soft"
                onClick={() => navigate("/admissions/requests")}
              >
                Back to Admission Requests
              </button>
              <button
                type="button"
                className="tp-btn-primary"
                onClick={handleSubmitAnother}
              >
                Submit Another Request
              </button>
            </div>
          </section>
        </div>
      </TeacherShell>
    );
  }

  return (
    <TeacherShell heroContent={heroContent}>
      <form ref={formRef} className="tp-ar-body" onSubmit={handleOpenConfirm} noValidate>
        <div className="tp-ar-info-banner">
          Fields marked <span className="tp-ar-req">*</span> are required. Enter the name and mobile
          number of at least one parent.
        </div>

        {serverError && (
          <div className="tp-ar-info-banner is-error" role="alert">
            {serverError}
          </div>
        )}

        {duplicateWarning && (
          <div className="tp-ar-info-banner is-warn" role="status">
            {duplicateWarning}
          </div>
        )}

        {/* Student Information (ID 75) */}
        <section className="tp-ar-card">
          <div className="tp-ar-section-head">
            <span className="tp-ar-section-icon">
              <User size={19} />
            </span>
            <div>
              <h2>Student Information</h2>
            </div>
          </div>
          <div className="tp-ar-grid-2">
            <div className="tp-ar-field">
              <label htmlFor="ar-fullName">
                Student Full Name <span className="tp-ar-req">*</span>
              </label>
              <input
                id="ar-fullName"
                name="fullName"
                className={`tp-ar-input ${errors.fullName ? "is-invalid" : ""}`}
                placeholder="Enter full name"
                value={form.fullName}
                onChange={(e) => setField("fullName", e.target.value)}
                aria-invalid={Boolean(errors.fullName)}
                aria-describedby={errors.fullName ? "err-fullName" : undefined}
              />
              {errors.fullName && (
                <span id="err-fullName" className="tp-ar-error-text">
                  {errors.fullName}
                </span>
              )}
            </div>

            <div className="tp-ar-field">
              <label htmlFor="ar-admissionClass">
                Admission Class <span className="tp-ar-req">*</span>
              </label>
              <select
                id="ar-admissionClass"
                name="admissionClass"
                className={`tp-ar-select ${errors.admissionClass ? "is-invalid" : ""}`}
                value={form.admissionClass}
                onChange={(e) => setField("admissionClass", e.target.value)}
                aria-invalid={Boolean(errors.admissionClass)}
                aria-describedby={errors.admissionClass ? "err-admissionClass" : undefined}
              >
                <option value="">Select class</option>
                {classes.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
              {errors.admissionClass && (
                <span id="err-admissionClass" className="tp-ar-error-text">
                  {errors.admissionClass}
                </span>
              )}
            </div>

            <div className="tp-ar-field">
              <label htmlFor="ar-dob">
                Date of Birth <span className="tp-ar-req">*</span>
              </label>
              <input
                id="ar-dob"
                name="dob"
                type="date"
                max={todayKey}
                className={`tp-ar-input ${errors.dob ? "is-invalid" : ""}`}
                value={form.dob}
                onChange={(e) => setField("dob", e.target.value)}
                aria-invalid={Boolean(errors.dob)}
                aria-describedby={errors.dob ? "err-dob" : undefined}
              />
              {errors.dob && (
                <span id="err-dob" className="tp-ar-error-text">
                  {errors.dob}
                </span>
              )}
            </div>

            <div className="tp-ar-field">
              <label htmlFor="ar-gender">
                Gender <span className="tp-ar-req">*</span>
              </label>
              <select
                id="ar-gender"
                name="gender"
                className={`tp-ar-select ${errors.gender ? "is-invalid" : ""}`}
                value={form.gender}
                onChange={(e) => setField("gender", e.target.value)}
                aria-invalid={Boolean(errors.gender)}
                aria-describedby={errors.gender ? "err-gender" : undefined}
              >
                <option value="">Select gender</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
              {errors.gender && (
                <span id="err-gender" className="tp-ar-error-text">
                  {errors.gender}
                </span>
              )}
            </div>

            <div className="tp-ar-field tp-ar-span-full">
              <label htmlFor="ar-previousSchool">Previous School</label>
              <input
                id="ar-previousSchool"
                name="previousSchool"
                className="tp-ar-input"
                placeholder="School name, if applicable"
                value={form.previousSchool}
                onChange={(e) => setField("previousSchool", e.target.value)}
              />
            </div>
          </div>
        </section>

        {/* Father's Information (ID 76) */}
        <section className="tp-ar-card">
          <div className="tp-ar-section-head">
            <span className="tp-ar-section-icon is-green">
              <Users size={19} />
            </span>
            <div>
              <h2>Father&apos;s Information</h2>
              <p className="tp-ar-section-sub">
                Provide one complete parent contact in either parent section.
              </p>
            </div>
          </div>
          <div className="tp-ar-grid-2">
            <div className="tp-ar-field">
              <label htmlFor="ar-fatherName">Father&apos;s Name</label>
              <input
                id="ar-fatherName"
                name="fatherName"
                className={`tp-ar-input ${errors.fatherName ? "is-invalid" : ""}`}
                placeholder="Enter full name"
                value={form.fatherName}
                onChange={(e) => setField("fatherName", e.target.value)}
                aria-invalid={Boolean(errors.fatherName)}
                aria-describedby={errors.fatherName ? "err-fatherName" : undefined}
              />
              {errors.fatherName && (
                <span id="err-fatherName" className="tp-ar-error-text">
                  {errors.fatherName}
                </span>
              )}
            </div>

            <div className="tp-ar-field">
              <label htmlFor="ar-fatherMobile">Father&apos;s Contact Number</label>
              <input
                id="ar-fatherMobile"
                name="fatherMobile"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                className={`tp-ar-input ${errors.fatherMobile ? "is-invalid" : ""}`}
                placeholder="10-digit mobile number"
                value={form.fatherMobile}
                onChange={(e) => setField("fatherMobile", sanitizePhone(e.target.value))}
                aria-invalid={Boolean(errors.fatherMobile)}
                aria-describedby={errors.fatherMobile ? "err-fatherMobile" : undefined}
              />
              {errors.fatherMobile && (
                <span id="err-fatherMobile" className="tp-ar-error-text">
                  {errors.fatherMobile}
                </span>
              )}
            </div>

            <div className="tp-ar-field">
              <label htmlFor="ar-fatherOccupation">Father&apos;s Occupation</label>
              <input
                id="ar-fatherOccupation"
                name="fatherOccupation"
                className="tp-ar-input"
                placeholder="Occupation"
                value={form.fatherOccupation}
                onChange={(e) => setField("fatherOccupation", e.target.value)}
              />
            </div>
          </div>
        </section>

        {/* Mother's Information (ID 76) */}
        <section className="tp-ar-card">
          <div className="tp-ar-section-head">
            <span className="tp-ar-section-icon is-rose">
              <Users size={19} />
            </span>
            <div>
              <h2>Mother&apos;s Information</h2>
            </div>
          </div>
          <div className="tp-ar-grid-2">
            <div className="tp-ar-field">
              <label htmlFor="ar-motherName">Mother&apos;s Name</label>
              <input
                id="ar-motherName"
                name="motherName"
                className="tp-ar-input"
                placeholder="Enter full name"
                value={form.motherName}
                onChange={(e) => setField("motherName", e.target.value)}
              />
            </div>

            <div className="tp-ar-field">
              <label htmlFor="ar-motherMobile">Mother&apos;s Contact Number</label>
              <input
                id="ar-motherMobile"
                name="motherMobile"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                className={`tp-ar-input ${errors.motherMobile ? "is-invalid" : ""}`}
                placeholder="10-digit mobile number"
                value={form.motherMobile}
                onChange={(e) => setField("motherMobile", sanitizePhone(e.target.value))}
                aria-invalid={Boolean(errors.motherMobile)}
                aria-describedby={errors.motherMobile ? "err-motherMobile" : undefined}
              />
              {errors.motherMobile && (
                <span id="err-motherMobile" className="tp-ar-error-text">
                  {errors.motherMobile}
                </span>
              )}
            </div>

            <div className="tp-ar-field">
              <label htmlFor="ar-motherOccupation">Mother&apos;s Occupation</label>
              <input
                id="ar-motherOccupation"
                name="motherOccupation"
                className="tp-ar-input"
                placeholder="Occupation"
                value={form.motherOccupation}
                onChange={(e) => setField("motherOccupation", e.target.value)}
              />
            </div>
          </div>
        </section>

        {/* Address & Remarks (ID 77) */}
        <section className="tp-ar-card">
          <div className="tp-ar-section-head">
            <span className="tp-ar-section-icon is-amber">
              <MapPin size={19} />
            </span>
            <div>
              <h2>Address &amp; Remarks</h2>
            </div>
          </div>
          <div className="tp-ar-grid-2">
            <div className="tp-ar-field tp-ar-span-full">
              <label htmlFor="ar-currentAddress">Full Address</label>
              <input
                id="ar-currentAddress"
                name="currentAddress"
                className="tp-ar-input"
                placeholder="House no., village / street, landmark"
                value={form.currentAddress}
                onChange={(e) => setField("currentAddress", e.target.value)}
              />
            </div>

            <div className="tp-ar-field">
              <label htmlFor="ar-city">Town / City</label>
              <input
                id="ar-city"
                name="city"
                className="tp-ar-input"
                placeholder="Town or city"
                value={form.city}
                onChange={(e) => setField("city", e.target.value)}
              />
            </div>

            <div className="tp-ar-field">
              <label htmlFor="ar-district">District</label>
              <input
                id="ar-district"
                name="district"
                className="tp-ar-input"
                placeholder="District"
                value={form.district}
                onChange={(e) => setField("district", e.target.value)}
              />
            </div>

            <div className="tp-ar-field">
              <label htmlFor="ar-state">State</label>
              <input
                id="ar-state"
                name="state"
                className="tp-ar-input"
                placeholder="State"
                value={form.state}
                onChange={(e) => setField("state", e.target.value)}
              />
            </div>

            <div className="tp-ar-field">
              <label htmlFor="ar-pinCode">PIN Code</label>
              <input
                id="ar-pinCode"
                name="pinCode"
                type="tel"
                inputMode="numeric"
                maxLength={6}
                className={`tp-ar-input ${errors.pinCode ? "is-invalid" : ""}`}
                placeholder="6-digit PIN code"
                value={form.pinCode}
                onChange={(e) => setField("pinCode", e.target.value.replace(/\D/g, "").slice(0, 6))}
                aria-invalid={Boolean(errors.pinCode)}
                aria-describedby={errors.pinCode ? "err-pinCode" : undefined}
              />
              {errors.pinCode && (
                <span id="err-pinCode" className="tp-ar-error-text">
                  {errors.pinCode}
                </span>
              )}
            </div>

            <div className="tp-ar-field tp-ar-span-full">
              <label htmlFor="ar-previousLastClass">Previous Last Class</label>
              <input
                id="ar-previousLastClass"
                name="previousLastClass"
                className="tp-ar-input"
                placeholder="Last class studied, if applicable"
                value={form.previousLastClass}
                onChange={(e) => setField("previousLastClass", e.target.value)}
              />
            </div>

            <div className="tp-ar-field tp-ar-span-full">
              <label htmlFor="ar-remarks">Remarks</label>
              <textarea
                id="ar-remarks"
                name="remarks"
                className="tp-ar-textarea"
                placeholder="Additional details in English or Hindi"
                value={form.remarks}
                onChange={(e) => setField("remarks", e.target.value)}
              />
            </div>
          </div>
        </section>

        <div className="tp-ar-form-actions">
          <button type="button" className="tp-btn-soft" onClick={handleLeave}>
            Cancel
          </button>
          <button type="submit" className="tp-btn-primary" disabled={submitting}>
            <FileText size={16} />
            <span>Submit Admission Request</span>
          </button>
        </div>
      </form>

      {/* Submission Confirmation Modal (ID 80) */}
      {confirmSubmitOpen && (
        <div
          className="tp-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) setConfirmSubmitOpen(false);
          }}
        >
          <section className="tp-dialog tp-dialog--narrow" role="dialog" aria-modal="true">
            <div className="tp-dialog-head">
              <h2 className="tp-dialog-title">Confirm Submission</h2>
              <button
                type="button"
                className="tp-dialog-close"
                aria-label="Close confirmation"
                disabled={submitting}
                onClick={() => setConfirmSubmitOpen(false)}
              >
                <X size={20} />
              </button>
            </div>
            <p className="tp-dialog-sub" style={{ marginTop: 0 }}>
              Send this admission request for <strong>{form.fullName.trim()}</strong> to{" "}
              <strong>{form.admissionClass}</strong>? The Admin Office will review and decide on
              approval.
            </p>
            {duplicateWarning && (
              <div className="tp-ar-info-banner is-warn" style={{ marginBottom: 14 }}>
                {duplicateWarning}
              </div>
            )}
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button
                type="button"
                className="tp-btn-soft"
                disabled={submitting}
                onClick={() => setConfirmSubmitOpen(false)}
              >
                Review Form
              </button>
              <button
                type="button"
                className="tp-btn-primary"
                disabled={submitting}
                onClick={handleSubmitConfirmed}
              >
                <span>{submitting ? "Submitting..." : "Confirm & Submit"}</span>
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Unsaved Changes Modal (ID 79) */}
      {discardOpen && (
        <div
          className="tp-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDiscardOpen(false);
          }}
        >
          <section className="tp-dialog tp-dialog--narrow" role="dialog" aria-modal="true">
            <div className="tp-dialog-head">
              <h2 className="tp-dialog-title">Unsaved changes</h2>
              <button
                type="button"
                className="tp-dialog-close"
                aria-label="Continue editing"
                onClick={() => setDiscardOpen(false)}
              >
                <X size={20} />
              </button>
            </div>
            <p className="tp-dialog-sub" style={{ marginTop: 0 }}>
              You have unsaved details in this admission request. Leaving now will discard your
              entries.
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button
                type="button"
                className="tp-btn-soft"
                onClick={() => setDiscardOpen(false)}
              >
                Continue Editing
              </button>
              <button
                type="button"
                className="tp-btn-primary"
                style={{ background: "#dc2626" }}
                onClick={() => navigate("/admissions/requests")}
              >
                Discard Changes
              </button>
            </div>
          </section>
        </div>
      )}
    </TeacherShell>
  );
};

export const TeacherAdmissionPortal = ({ mode = "list" }) => {
  if (mode === "details") return <TeacherAdmissionDetails />;
  if (mode === "form") return <TeacherAdmissionForm />;
  return <TeacherAdmissionList />;
};

export default TeacherAdmissionPortal;
