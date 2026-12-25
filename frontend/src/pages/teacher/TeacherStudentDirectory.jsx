import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ChevronRight,
  Copy,
  FileText,
  GraduationCap,
  MapPin,
  MessageCircle,
  Phone,
  Search,
  Users,
} from "lucide-react";
import api from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import TeacherShell from "../../components/teacher-portal/TeacherShell";
import { SCHOOL_TIMEZONE } from "../../components/teacher-portal/teacherPortalConfig";

const pad2 = (n) => String(n).padStart(2, "0");

const getInitials = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("") || "S";

const formatDateLong = (value) => {
  if (!value) return "Not Provided";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "Not Provided";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: SCHOOL_TIMEZONE,
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(d);
};

const normalizePhoneDigits = (raw = "") => {
  const digits = String(raw).replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10) return `91${digits}`;
  return digits;
};

const KVRow = ({ label, value }) => {
  const missing = value === undefined || value === null || String(value).trim() === "";
  return (
    <div>
      <dt>{label}</dt>
      <dd className={missing ? "is-empty" : ""}>{missing ? "Not Provided" : value}</dd>
    </div>
  );
};

const TeacherStudentDirectory = () => {
  const { user } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [classes, setClasses] = useState([]);
  const [classTeacherIds, setClassTeacherIds] = useState(new Set());
  const [selectedClassId, setSelectedClassId] = useState("");
  const [totalStudentsAll, setTotalStudentsAll] = useState(0);

  const [students, setStudents] = useState([]);
  const [loadingClasses, setLoadingClasses] = useState(true);
  const [loadingStudents, setLoadingStudents] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL"); // ALL | ACTIVE | INACTIVE
  const [selectedStudent, setSelectedStudent] = useState(null);

  useEffect(() => {
    let active = true;
    const loadClasses = async () => {
      setLoadingClasses(true);
      try {
        const res = await api.get("/teachers/dashboard/stats");
        if (!active) return;
        const payload = res.data?.data || {};
        const ctSet = new Set((payload.classTeacherOf || []).map((c) => String(c.id || c._id)));
        const list = Array.isArray(payload.assignedClasses) ? payload.assignedClasses : [];
        setClassTeacherIds(ctSet);
        setClasses(list);
        setTotalStudentsAll(Number(payload.totalStudents || 0));

        const requested = location.state?.classId;
        const found = list.find((c) => String(c.id) === String(requested));
        setSelectedClassId(found?.id || list[0]?.id || "");
      } catch {
        if (active) setClasses([]);
      } finally {
        if (active) setLoadingClasses(false);
      }
    };
    loadClasses();
    return () => {
      active = false;
    };
  }, [location.state?.classId]);

  useEffect(() => {
    if (!selectedClassId) return undefined;
    let active = true;
    const loadStudents = async () => {
      setLoadingStudents(true);
      try {
        const res = await api.get(`/admin/classes/${selectedClassId}/students`);
        if (active && res.data?.success) {
          setStudents(Array.isArray(res.data.data) ? res.data.data : []);
        }
      } catch {
        if (active) setStudents([]);
      } finally {
        if (active) setLoadingStudents(false);
      }
    };
    loadStudents();
    return () => {
      active = false;
    };
  }, [selectedClassId]);

  const activeCount = useMemo(
    () => students.filter((s) => !s.status || s.status === "Active").length,
    [students]
  );
  const inactiveCount = students.length - activeCount;

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students.filter((s) => {
      const isActive = !s.status || s.status === "Active";
      if (statusFilter === "ACTIVE" && !isActive) return false;
      if (statusFilter === "INACTIVE" && isActive) return false;
      if (!q) return true;
      return (
        String(s.fullName || "").toLowerCase().includes(q) ||
        String(s.rollNumber || "").toLowerCase().includes(q) ||
        String(s.admissionNumber || s.studentId || "").toLowerCase().includes(q)
      );
    });
  }, [students, searchQuery, statusFilter]);

  const currentClass = classes.find((c) => String(c.id) === String(selectedClassId));
  const isCurrentCT = classTeacherIds.has(String(selectedClassId));
  const currentClassLabel = currentClass
    ? /^class\b/i.test(String(currentClass.name))
      ? currentClass.name
      : `Class ${currentClass.name}`
    : "";

  const handleCopyPhone = async (phone) => {
    if (!phone) return;
    try {
      await navigator.clipboard.writeText(phone);
      addToast("Contact number copied.", "success");
    } catch {
      addToast("Unable to copy number on this device.", "warning");
    }
  };

  // Full Student Profile View (IDs 28-32)
  if (selectedStudent) {
    const isActive = !selectedStudent.status || selectedStudent.status === "Active";
    const photo = selectedStudent.photoUrl || selectedStudent.studentPhoto || "";
    const primaryPhone =
      selectedStudent.emergencyContact || selectedStudent.phone || "";
    const waPhoneRaw = selectedStudent.whatsappNumber || primaryPhone;
    const waDigits = normalizePhoneDigits(waPhoneRaw);

    const profileHero = (
      <>
        <div className="tp-profile-top">
          <button
            type="button"
            className="tp-frost"
            onClick={() => setSelectedStudent(null)}
          >
            <ArrowLeft size={17} aria-hidden="true" />
            <span>Student Profile</span>
          </button>
        </div>
        <div className="tp-sp-hero">
          <div className="tp-sp-avatar">
            {photo ? (
              <img src={photo} alt={selectedStudent.fullName} />
            ) : (
              getInitials(selectedStudent.fullName)
            )}
          </div>
          <h1 className="tp-sp-name">{selectedStudent.fullName}</h1>
          <p className="tp-sp-sub">
            {currentClassLabel || selectedStudent.className || "—"} · Roll No.{" "}
            {selectedStudent.rollNumber || "—"}
          </p>
          <span className={`tp-sp-status ${isActive ? "is-active" : "is-inactive"}`}>
            {selectedStudent.status || "Active"}
          </span>
        </div>
      </>
    );

    return (
      <TeacherShell heroContent={profileHero}>
        <div className="tp-sp-stack">
          {/* Personal Information */}
          <section className="tp-sp-card">
            <h2 className="tp-sp-card-title">
              <FileText size={20} aria-hidden="true" />
              <span>Personal Information</span>
            </h2>
            <dl className="tp-sp-kv">
              <KVRow label="Student ID" value={selectedStudent.studentId} />
              <KVRow label="Admission No." value={selectedStudent.admissionNumber} />
              <KVRow
                label="Date of Birth"
                value={selectedStudent.dob ? formatDateLong(selectedStudent.dob) : ""}
              />
              <KVRow label="Gender" value={selectedStudent.gender} />
              <KVRow label="Blood Group" value={selectedStudent.bloodGroup} />
              <KVRow
                label="Admission Date"
                value={
                  selectedStudent.admissionDate
                    ? formatDateLong(selectedStudent.admissionDate)
                    : ""
                }
              />
            </dl>
          </section>

          {/* Parent Information */}
          <h2 className="tp-sp-section-heading">
            <Users size={20} aria-hidden="true" />
            <span>Parent Information</span>
          </h2>

          {/* Father's Details */}
          <section className="tp-parent-card is-father">
            <div className="tp-parent-top">
              <span className="tp-parent-avatar" aria-hidden="true">
                {getInitials(selectedStudent.fatherName || "F")}
              </span>
              <div className="tp-parent-meta">
                <small>Father&apos;s Details</small>
                <strong>{selectedStudent.fatherName || "Not Provided"}</strong>
                <span>Primary Parent / Guardian</span>
              </div>
            </div>

            {primaryPhone ? (
              <>
                <div className="tp-parent-number-row">
                  <div>
                    <small>Contact number</small>
                    <strong>{primaryPhone}</strong>
                  </div>
                  <button
                    type="button"
                    className="tp-copy-btn"
                    aria-label="Copy contact number"
                    onClick={() => handleCopyPhone(primaryPhone)}
                  >
                    <Copy size={17} aria-hidden="true" />
                  </button>
                </div>
                <div className="tp-parent-actions">
                  <a href={`tel:${primaryPhone}`} className="tp-comm-btn is-call">
                    <Phone size={16} aria-hidden="true" />
                    <span>Call</span>
                  </a>
                  <a
                    href={`https://wa.me/${waDigits}`}
                    target="_blank"
                    rel="noreferrer"
                    className="tp-comm-btn is-wa"
                  >
                    <MessageCircle size={16} aria-hidden="true" />
                    <span>WhatsApp</span>
                  </a>
                </div>
              </>
            ) : (
              <p className="tp-notif-copy" style={{ margin: 0 }}>
                Contact number unavailable.
              </p>
            )}
          </section>

          {/* Mother's Details */}
          <section className="tp-parent-card is-mother">
            <div className="tp-parent-top" style={{ marginBottom: 0 }}>
              <span className="tp-parent-avatar" aria-hidden="true">
                {getInitials(selectedStudent.motherName || "M")}
              </span>
              <div className="tp-parent-meta">
                <small>Mother&apos;s Details</small>
                <strong>{selectedStudent.motherName || "Not Provided"}</strong>
                <span>Mother / Guardian</span>
              </div>
            </div>
          </section>

          <p className="tp-comm-note">
            For authorized school communication only.
          </p>

          {/* Academic Information */}
          <section className="tp-sp-card">
            <h2 className="tp-sp-card-title">
              <GraduationCap size={21} aria-hidden="true" />
              <span>Academic Information</span>
            </h2>
            <dl className="tp-sp-kv">
              <KVRow label="Current Class" value={currentClassLabel || selectedStudent.className} />
              <KVRow label="Section" value={selectedStudent.section} />
              <KVRow label="Roll Number" value={selectedStudent.rollNumber} />
              <KVRow label="Academic Session" value={selectedStudent.session} />
              <KVRow
                label="Class Teacher"
                value={isCurrentCT ? user?.name || "" : ""}
              />
              <KVRow label="Admission Status" value={selectedStudent.status || "Active"} />
              <KVRow label="Transport Mode" value={selectedStudent.transportMode} />
            </dl>
          </section>

          {/* Residential Address */}
          <section className="tp-sp-card">
            <h2 className="tp-sp-card-title">
              <MapPin size={20} aria-hidden="true" />
              <span>Residential Address</span>
            </h2>
            <p className="tp-notif-copy" style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
              {selectedStudent.address || "Not Provided"}
            </p>
          </section>

          <p className="tp-comm-note" style={{ marginTop: 2, marginBottom: 18 }}>
            Student records are managed by the administrator.
          </p>
        </div>
      </TeacherShell>
    );
  }

  // Directory List View (ID 27)
  const heroContent = (
    <>
      <div className="tp-profile-top">
        <button type="button" className="tp-frost" onClick={() => navigate("/dashboard")}>
          <ArrowLeft size={17} aria-hidden="true" />
          <span>Student Information</span>
        </button>
      </div>
      <div className="tp-hero-stats">
        <div className="tp-hero-stat">
          <strong>{pad2(classes.length)}</strong>
          <span>Authorized Classes</span>
        </div>
        <div className="tp-hero-stat">
          <strong>{totalStudentsAll}</strong>
          <span>Total Students</span>
        </div>
      </div>
    </>
  );

  return (
    <TeacherShell heroContent={heroContent}>
      <section className="tp-room-panel">
        <h2>Select Classroom</h2>
        {loadingClasses ? (
          <p className="tp-notif-copy" style={{ margin: 0 }}>
            Loading authorized classes...
          </p>
        ) : classes.length === 0 ? (
          <p className="tp-notif-copy" style={{ margin: 0 }}>
            No classes are authorized for your account.
          </p>
        ) : (
          <div className="tp-room-grid">
            {classes.map((cls, idx) => {
              const selected = String(cls.id) === String(selectedClassId);
              const label = /^class\b/i.test(String(cls.name)) ? cls.name : `Class ${cls.name}`;
              return (
                <button
                  key={cls.id}
                  type="button"
                  className={`tp-room-tile is-t${idx % 5} ${selected ? "is-selected" : ""}`}
                  onClick={() => setSelectedClassId(cls.id)}
                >
                  <strong>{label}</strong>
                  <span>{cls.studentCount ?? 0} Students</span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {currentClass && (
        <section>
          <div className="tp-dir-head">
            <div>
              <h2>{currentClassLabel} Students</h2>
              <small>
                {students.length} Total · {activeCount} Active · {inactiveCount} Inactive
              </small>
            </div>
            <span className={`tp-role-chip ${isCurrentCT ? "is-ct" : "is-st"}`}>
              {isCurrentCT ? "Class Teacher" : "Subject Teacher"}
            </span>
          </div>

          <div className="tp-dir-search">
            <Search size={17} aria-hidden="true" />
            <input
              type="search"
              placeholder="Name, roll, ID or admission no."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="tp-seg-tabs" role="tablist">
            {[
              ["ALL", "All"],
              ["ACTIVE", "Active"],
              ["INACTIVE", "Inactive"],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={statusFilter === key}
                className={statusFilter === key ? "is-active" : ""}
                onClick={() => setStatusFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {loadingStudents ? (
            <div className="tp-panel">
              <p className="tp-notif-copy" style={{ margin: 0 }}>
                Loading students...
              </p>
            </div>
          ) : filteredStudents.length === 0 ? (
            <div className="tp-panel">
              <p className="tp-notif-copy" style={{ margin: 0 }}>
                No students match your current filter.
              </p>
            </div>
          ) : (
            <div className="tp-dir-list">
              {filteredStudents.map((student) => {
                const isActive = !student.status || student.status === "Active";
                return (
                  <button
                    key={student._id}
                    type="button"
                    className="tp-dir-row"
                    onClick={() => setSelectedStudent(student)}
                  >
                    <span className="tp-sa-initials" style={{ width: 42, height: 42 }}>
                      {getInitials(student.fullName)}
                    </span>
                    <span className="tp-dir-row-info">
                      <strong>{student.fullName}</strong>
                      <small>
                        Roll {pad2(student.rollNumber || 0)} ·{" "}
                        {student.admissionNumber || student.studentId || "—"}
                      </small>
                    </span>
                    <span className={`tp-sa-pill ${isActive ? "is-present" : "is-inactive"}`}>
                      {isActive ? "Active" : student.status}
                    </span>
                    <ChevronRight size={17} color="#7c86a5" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}
    </TeacherShell>
  );
};

export default TeacherStudentDirectory;
