import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bell,
  BookOpen,
  ChevronDown,
  ChevronUp,
  FileText,
  Megaphone,
  RefreshCw,
  Search,
} from "lucide-react";
import api from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import TeacherShell from "../../components/teacher-portal/TeacherShell";
import "./TeacherNotices.css";

const readNoticesCache = (key) => {
  if (!key) return null;
  try {
    const raw = sessionStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const writeNoticesCache = (key, value) => {
  if (!key) return;
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
};

const formatNoticeTime = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
};

const normalizeNotice = (notice) => ({
  id: String(notice?.id || notice?._id || ""),
  title: String(notice?.title || "School Announcement"),
  body: String(notice?.body ?? notice?.content ?? ""),
  publisher: String(notice?.publisher || notice?.createdBy?.name || "School Administration"),
  time: notice?.time || notice?.createdAt || null,
  unread: Boolean(notice?.unread),
  important: notice?.important === true,
  category: typeof notice?.category === "string" && notice.category.trim() ? notice.category.trim() : "",
  files: Array.isArray(notice?.files) ? notice.files : [],
});

const TeacherNotices = () => {
  const { user } = useAuth();
  const userId = user?.id || user?._id || "";
  const cacheKey = userId ? `tp_notices:${userId}` : "";
  const cachedNotices = readNoticesCache(cacheKey);

  const [notices, setNotices] = useState(() => cachedNotices || []);
  const [loading, setLoading] = useState(() => cachedNotices === null);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [selectedFilter, setSelectedFilter] = useState("all");
  const [expandedId, setExpandedId] = useState("");
  const [readError, setReadError] = useState("");
  const [readingId, setReadingId] = useState("");
  const scrollPositionRef = useRef(0);
  const requestRef = useRef(0);

  const loadNotices = useCallback(async ({ silent = false } = {}) => {
    const requestId = ++requestRef.current;
    if (!silent) setLoading(true);
    setLoadError("");
    try {
      const response = await api.get("/announcements/feed?limit=100");
      if (requestId !== requestRef.current) return;
      if (!response.data?.success) throw new Error(response.data?.message || "Unable to load notices.");
      const rows = response.data?.data?.notices;
      if (!Array.isArray(rows)) throw new Error("The notice service returned an invalid response.");
      const normalized = rows.map(normalizeNotice).filter((notice) => notice.id);
      setNotices(normalized);
      writeNoticesCache(cacheKey, normalized);
    } catch (error) {
      if (requestId !== requestRef.current) return;
      if (!silent) {
        setLoadError(error.response?.data?.message || error.message || "Unable to load notices. Please try again.");
        setNotices([]);
      }
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, [cacheKey]);

  useEffect(() => {
    loadNotices({ silent: readNoticesCache(cacheKey) !== null });
    return () => { requestRef.current += 1; };
  }, [loadNotices, cacheKey]);

  const categories = useMemo(() => [...new Set(notices.map((notice) => notice.category).filter(Boolean))], [notices]);
  const filters = useMemo(() => [
    { value: "all", label: "All Notices" },
    ...(notices.some((notice) => notice.unread) ? [{ value: "unread", label: "Unread" }] : []),
    ...(notices.some((notice) => notice.important) ? [{ value: "important", label: "Important" }] : []),
    ...categories.map((category) => ({ value: `category:${category}`, label: category })),
  ], [categories, notices]);

  const visibleNotices = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return notices.filter((notice) => {
      const matchesFilter = expandedId === notice.id
        || selectedFilter === "all"
        || (selectedFilter === "unread" && notice.unread)
        || (selectedFilter === "important" && notice.important)
        || (selectedFilter.startsWith("category:") && notice.category === selectedFilter.slice(9));
      const matchesSearch = !query || [notice.title, notice.body, notice.publisher, notice.category]
        .join(" ").toLocaleLowerCase().includes(query);
      return matchesFilter && matchesSearch;
    });
  }, [expandedId, notices, search, selectedFilter]);

  const toggleNotice = async (notice) => {
    if (expandedId === notice.id) {
      setExpandedId("");
      setReadError("");
      requestAnimationFrame(() => {
        const container = document.getElementById("main-scroll-container");
        if (container) container.scrollTop = scrollPositionRef.current;
      });
      return;
    }

    const container = document.getElementById("main-scroll-container");
    scrollPositionRef.current = container?.scrollTop || 0;
    setExpandedId(notice.id);
    setReadError("");
    if (!notice.unread) return;

    setReadingId(notice.id);
    try {
      const response = await api.put(`/announcements/${encodeURIComponent(notice.id)}/read`);
      if (!response.data?.success) throw new Error(response.data?.message || "Unable to mark this notice as read.");
      setNotices((current) => {
        const next = current.map((item) => item.id === notice.id ? { ...item, unread: false } : item);
        writeNoticesCache(cacheKey, next);
        return next;
      });
      window.dispatchEvent(new Event("notification-updated"));
    } catch (error) {
      setReadError(error.response?.data?.message || error.message || "Could not update this notice's read status.");
    } finally {
      setReadingId("");
    }
  };

  const heroContent = (
    <div className="tp-notices-hero">
      <div>
        <p className="tp-notices-kicker">SCHOOL UPDATES</p>
        <h1>Notice Board</h1>
        <p>Official school announcements</p>
        <div className="tp-notices-intro">
          <span>Stay informed, stay updated.</span>
          {notices.some((notice) => notice.unread) && <span className="tp-notices-unread-chip"><Bell size={13} /> {notices.filter((notice) => notice.unread).length} unread</span>}
        </div>
      </div>
      <div className="tp-notices-hero-icon" aria-hidden="true"><Megaphone size={42} strokeWidth={1.7} /></div>
    </div>
  );

  return (
    <TeacherShell heroContent={heroContent}>
      <section className="tp-notices-page" aria-label="School notice board">
        {!loading && !loadError && notices.length > 0 && (
          <div className="tp-notices-controls">
            <label className="tp-notices-search">
              <Search size={19} aria-hidden="true" />
              <span className="tp-sr-only">Search notices</span>
              <input
                type="search"
                value={search}
                onChange={(event) => { setSearch(event.target.value); setExpandedId(""); }}
                placeholder="Search notices…"
                autoComplete="off"
              />
            </label>
            <div className="tp-notices-filters" role="group" aria-label="Filter notices">
              {filters.map((filter) => (
                <button
                  key={filter.value}
                  type="button"
                  aria-pressed={selectedFilter === filter.value}
                  className={selectedFilter === filter.value ? "is-selected" : ""}
                  onClick={() => { setSelectedFilter(filter.value); setExpandedId(""); }}
                >
                  {filter.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {loading && (
          <div className="tp-notices-grid" role="status" aria-label="Loading notices">
            {[0, 1, 2].map((item) => <div className="tp-notices-card tp-notices-skeleton" key={item}><i /><i /><i /></div>)}
          </div>
        )}

        {!loading && loadError && (
          <div className="tp-notices-empty" role="alert">
            <AlertTriangle size={26} aria-hidden="true" />
            <h2>Notices unavailable</h2>
            <p>{loadError}</p>
            <button type="button" onClick={() => loadNotices()}><RefreshCw size={16} /> Retry</button>
          </div>
        )}

        {!loading && !loadError && notices.length === 0 && (
          <div className="tp-notices-empty" role="status">
            <Megaphone size={28} aria-hidden="true" />
            <h2>No notices available</h2>
            <p>New announcements from the school administration will appear here.</p>
          </div>
        )}

        {!loading && !loadError && notices.length > 0 && visibleNotices.length === 0 && (
          <div className="tp-notices-empty" role="status">
            <Search size={26} aria-hidden="true" />
            <h2>No matching notices</h2>
            <p>Try another search or clear the selected filter.</p>
            <button type="button" onClick={() => { setSearch(""); setSelectedFilter("all"); }}>All Notices</button>
          </div>
        )}

        {!loading && !loadError && visibleNotices.length > 0 && (
          <div className={`tp-notices-grid ${expandedId ? "has-expanded" : ""}`} aria-live="polite">
            {visibleNotices.map((notice) => {
              const expanded = expandedId === notice.id;
              return (
                <article key={notice.id} className={`tp-notices-card ${notice.important ? "is-important" : ""} ${expanded ? "is-expanded" : ""}`}>
                  <button
                    type="button"
                    className="tp-notices-card-head"
                    aria-expanded={expanded}
                    aria-controls={`notice-body-${notice.id}`}
                    onClick={() => toggleNotice(notice)}
                  >
                    <span className="tp-notices-card-icon"><BookOpen size={27} aria-hidden="true" /></span>
                    <span className="tp-notices-card-labels">
                      {notice.category && <span className="tp-notices-category">{notice.category}</span>}
                      {notice.important && <span className="tp-notices-important"><AlertTriangle size={13} /> Important</span>}
                      {notice.unread && <span className="tp-notices-new">New</span>}
                    </span>
                    <strong>{notice.title}</strong>
                    <span className="tp-notices-meta">{notice.publisher}{notice.time ? ` · ${formatNoticeTime(notice.time)}` : ""}</span>
                  </button>
                  <div id={`notice-body-${notice.id}`} className="tp-notices-body" hidden={!expanded}>
                    <p>{notice.body}</p>
                    {readingId === notice.id && <span className="tp-notices-read-status" role="status">Updating read status…</span>}
                    {readError && expanded && <span className="tp-notices-read-error" role="alert">{readError}</span>}
                    {notice.files.length > 0 && (
                      <div className="tp-notices-attachments">
                        {notice.files.map((file) => <div key={file.id || file.name}><FileText size={17} /> <span>{file.name}</span><small>{file.type || "Attachment"}</small></div>)}
                        <p>Secure attachment access is not available for this notice yet.</p>
                      </div>
                    )}
                  </div>
                  <div className="tp-notices-card-footer">
                    <span>{notice.files.length > 0 ? `${notice.files.length} attachment(s)` : ""}</span>
                    <button type="button" onClick={() => toggleNotice(notice)} aria-label={expanded ? "Collapse notice" : `View full notice: ${notice.title}`}>
                      {expanded ? "Collapse" : "View Full Notice"}
                      {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </TeacherShell>
  );
};

export default TeacherNotices;
