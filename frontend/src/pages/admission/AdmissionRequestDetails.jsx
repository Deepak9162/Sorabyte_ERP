import React, { useState, useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { formatDateString } from "../../utils/dateUtils";
import {
  ArrowLeft,
  Check,
  X,
  MessageSquare,
  Clock,
  User,
  Users,
  MapPin,
  AlertCircle,
  FileText,
  Printer,
  Phone,
  Send,
  Eye,
  Download,
  GraduationCap,
  CalendarClock,
  ClipboardList,
  CheckCircle2,
  XCircle,
  FileUp,
} from "lucide-react";
import { CardSkeleton } from "../../components/ui/Skeleton";
import ConfirmModal from "../../components/ui/ConfirmModal";
import { useToast } from "../../context/ToastContext";
import { useAuth } from "../../context/AuthContext";
import api from "../../services/api";
import {
  invalidateAdmissionQueries,
  invalidateStudentQueries,
} from "../../lib/queryClient";
import { cn } from "../../utils/cn";
import TeacherAdmissionPortal from "../../components/teacher-portal/TeacherAdmissionPortal";
import "./admissionRequestDetails.css";

const AdmissionRequestDetails = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { addToast } = useToast();
  const [request, setRequest] = useState(null);
  const [loading, setLoading] = useState(true);

  // Review modals
  const [isApproveOpen, setIsApproveOpen] = useState(false);
  const [isRejectOpen, setIsRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");

  // Comments state
  const [commentText, setCommentText] = useState("");
  const [submittingComment, setSubmittingComment] = useState(false);

  // Authenticated private document preview state: { url, isPdf, fileName, pathStr }
  const [previewDoc, setPreviewDoc] = useState(null);
  const [docLoadingPath, setDocLoadingPath] = useState("");

  const resolveAuthorizedDocApiPath = (pathStr = "") => {
    const raw = String(pathStr || "").trim();
    if (!raw) return "";
    if (raw.startsWith("/api/files/")) return raw.replace(/^\/api/, "");
    if (raw.startsWith("/uploads/students/")) {
      const fileName = raw.split("/").pop();
      return `/files/students/${encodeURIComponent(fileName)}`;
    }
    if (raw.startsWith("/uploads/private/")) {
      const fileName = raw.split("/").pop();
      return `/files/private/${encodeURIComponent(fileName)}`;
    }
    return raw;
  };

  const closePreviewDoc = () => {
    if (previewDoc?.url && previewDoc.url.startsWith("blob:")) {
      URL.revokeObjectURL(previewDoc.url);
    }
    setPreviewDoc(null);
  };

  useEffect(() => {
    return () => {
      if (previewDoc?.url && previewDoc.url.startsWith("blob:")) {
        URL.revokeObjectURL(previewDoc.url);
      }
    };
  }, [previewDoc]);

  const handleOpenDoc = async (pathStr, fileName, mode = "preview") => {
    const isRemote = /^https?:\/\//i.test(String(pathStr || ""));
    const isPdf = String(fileName || pathStr || "").toLowerCase().endsWith(".pdf");

    if (isRemote) {
      if (mode === "download") {
        window.open(pathStr, "_blank", "noopener,noreferrer");
      } else {
        setPreviewDoc({ url: pathStr, isPdf, fileName, pathStr });
      }
      return;
    }

    const apiPath = resolveAuthorizedDocApiPath(pathStr);
    setDocLoadingPath(pathStr);
    try {
      const res = await api.get(apiPath, { responseType: "blob" });
      const blob = res.data;
      const mimeType = isPdf ? "application/pdf" : blob.type || "application/octet-stream";
      const objectUrl = URL.createObjectURL(new Blob([blob], { type: mimeType }));

      if (mode === "download") {
        const link = document.createElement("a");
        link.href = objectUrl;
        link.download = fileName || "document";
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      } else {
        if (previewDoc?.url && previewDoc.url.startsWith("blob:")) {
          URL.revokeObjectURL(previewDoc.url);
        }
        setPreviewDoc({ url: objectUrl, isPdf, fileName, pathStr });
      }
    } catch {
      addToast("Unable to access document. Please verify your permissions.", "error");
    } finally {
      setDocLoadingPath("");
    }
  };

  // Derive API host for building absolute media URLs
  const apiHost = api.defaults.baseURL
    ? api.defaults.baseURL.replace("/api", "")
    : "";

  const fetchRequestDetails = async () => {
    try {
      const res = await api.get(`/admission-requests/${id}`);
      if (res.data.success) {
        setRequest(res.data.data);
      }
    } catch (err) {
      addToast(
        err.response?.data?.message || "Failed to fetch request details",
        "error",
      );
      navigate("/admissions/requests");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRequestDetails();
  }, [id]);

  const handleReviewAction = async (status, notes = "") => {
    try {
      setLoading(true);
      const res = await api.post(`/admission-requests/${id}/review`, {
        status,
        reviewNotes: notes,
      });
      if (res.data.success) {
        addToast(
          `Admission request status set to ${status} successfully!`,
          "success",
        );
        // Immediately invalidate admission caches (list, stats, sidebar red dot)
        // and student/dashboard caches when approved so UI never shows stale data.
        const tasks = [invalidateAdmissionQueries()];
        if (status === "Approved") {
          tasks.push(invalidateStudentQueries());
        }
        await Promise.all(tasks);
        fetchRequestDetails();
      }
    } catch (err) {
      addToast(
        err.response?.data?.message ||
          `Failed to ${status.toLowerCase()} request`,
        "error",
      );
      setLoading(false);
    }
  };

  const handleAddComment = async (e) => {
    e.preventDefault();
    if (!commentText.trim()) return;

    setSubmittingComment(true);
    try {
      const res = await api.post(`/admission-requests/${id}/comments`, {
        comment: commentText,
      });
      if (res.data.success) {
        addToast("Comment posted successfully", "success");
        setCommentText("");
        fetchRequestDetails();
      }
    } catch (err) {
      addToast("Failed to post comment", "error");
    } finally {
      setSubmittingComment(false);
    }
  };

  const handlePrint = () => {
    const session = (() => {
      const m = request.additionalNotes?.remarks?.match(/Academic Session:\s*([^\s|]+)/);
      return m ? m[1] : "2026-2027";
    })();
    const discount = (() => {
      const m = request.additionalNotes?.remarks?.match(/Discount:\s*(\d+)%/);
      return m ? `${m[1]}%` : "0%";
    })();
    const admissionDate = (() => {
      const m = request.additionalNotes?.remarks?.match(/Admission Date:\s*([^\s|]+)/);
      return m ? m[1] : formatDateString(request.createdAt);
    })();
    const photoUrl = request.studentInfo?.studentPhoto
      ? `${apiHost}${request.studentInfo.studentPhoto}`
      : null;
    const dob = request.studentInfo?.dob
      ? new Date(request.studentInfo.dob).toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" })
      : "N/A";
    const submittedOn = request.submittedAt
      ? new Date(request.submittedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" })
      : new Date(request.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" });

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Admission Form – ${request.studentInfo?.fullName || "Student"}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: 'Times New Roman', Times, serif;
      font-size: 11pt;
      color: #1a1a1a;
      background: #fff;
      padding: 20mm 18mm 18mm 18mm;
    }

    /* ── HEADER ── */
    .school-header {
      text-align: center;
      border-bottom: 3px double #1a1a1a;
      padding-bottom: 12px;
      margin-bottom: 14px;
    }
    .school-header .school-name {
      font-size: 22pt;
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 2px;
    }
    .school-header .school-tagline {
      font-size: 9pt;
      color: #555;
      margin-top: 2px;
      font-style: italic;
    }
    .school-header .school-contact {
      font-size: 8.5pt;
      color: #444;
      margin-top: 3px;
    }
    .form-title-box {
      display: inline-block;
      margin-top: 10px;
      border: 2px solid #1a1a1a;
      padding: 5px 24px;
      font-size: 12pt;
      font-weight: bold;
      text-transform: uppercase;
      letter-spacing: 1.5px;
      border-radius: 4px;
    }

    /* ── APPLICATION META ── */
    .meta-row {
      display: flex;
      justify-content: space-between;
      font-size: 8.5pt;
      color: #444;
      border-bottom: 1px solid #ddd;
      padding-bottom: 8px;
      margin-bottom: 14px;
    }
    .meta-row span { font-weight: bold; color: #1a1a1a; }

    /* ── PHOTO + BASIC INFO ── */
    .top-section {
      display: flex;
      gap: 20px;
      margin-bottom: 16px;
      align-items: flex-start;
    }
    .photo-box {
      width: 110px;
      height: 130px;
      border: 2px solid #1a1a1a;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 8pt;
      color: #888;
      text-align: center;
      overflow: hidden;
    }
    .photo-box img { width: 100%; height: 100%; object-fit: cover; }

    .basic-table {
      flex: 1;
      border-collapse: collapse;
      width: 100%;
      font-size: 10pt;
    }
    .basic-table td {
      padding: 5px 8px;
      border: 1px solid #ccc;
      vertical-align: top;
    }
    .basic-table .label {
      font-weight: bold;
      background: #f5f5f5;
      white-space: nowrap;
      width: 36%;
      font-size: 9pt;
      text-transform: uppercase;
      color: #444;
    }

    /* ── SECTION HEADINGS ── */
    .section-heading {
      font-size: 10pt;
      font-weight: bold;
      text-transform: uppercase;
      letter-spacing: 0.8px;
      background: #f0f0f0;
      padding: 5px 10px;
      border-left: 4px solid #1a1a1a;
      margin: 14px 0 8px;
    }

    /* ── DATA TABLE ── */
    .data-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 10pt;
    }
    .data-table td {
      padding: 5px 8px;
      border: 1px solid #ccc;
      vertical-align: top;
    }
    .data-table .label {
      font-weight: bold;
      background: #f9f9f9;
      white-space: nowrap;
      font-size: 9pt;
      text-transform: uppercase;
      color: #555;
      width: 30%;
    }

    /* ── ADDRESS BOX ── */
    .address-box {
      border: 1px solid #ccc;
      padding: 8px 10px;
      font-size: 10pt;
      min-height: 44px;
      border-radius: 2px;
    }

    /* ── DECLARATION ── */
    .declaration {
      margin-top: 20px;
      font-size: 9pt;
      color: #444;
      font-style: italic;
      line-height: 1.6;
    }

    /* ── SIGNATURE BLOCK ── */
    .sig-block {
      display: flex;
      justify-content: space-between;
      margin-top: 36px;
      gap: 20px;
    }
    .sig-item {
      flex: 1;
      text-align: center;
    }
    .sig-line {
      border-top: 1.5px solid #1a1a1a;
      padding-top: 6px;
      font-size: 9pt;
      font-weight: bold;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }

    /* ── FOOTER ── */
    .footer {
      margin-top: 18px;
      text-align: center;
      font-size: 8pt;
      color: #888;
      border-top: 1px dashed #ccc;
      padding-top: 8px;
    }

    @page { margin: 0; }
    @media print {
      body { padding: 12mm 14mm 12mm 14mm; }
    }
  </style>
</head>
<body>

  <!-- SCHOOL HEADER -->
  <div class="school-header">
    <div class="school-name">Sorabyte Public School</div>
    <div class="school-tagline">School Campus, City, State</div>
    <div class="school-contact"> Phone: +91 00000 00000 &nbsp;|&nbsp; Email: contact@sorabyte.in</div>
    <div class="form-title-box">Admission Application Form</div>
  </div>

  <!-- APPLICATION META -->
  <div class="meta-row">
    <div>Application ID: <span>${request._id}</span></div>
    <div>Date of Submission: <span>${submittedOn}</span></div>
    <div>Status: <span>${request.status.toUpperCase()}</span></div>
    <div>Academic Year: <span>${session}</span></div>
  </div>

  <!-- PHOTO + BASIC INFO -->
  <div class="top-section">
    <div class="photo-box">
      ${photoUrl
        ? `<img src="${photoUrl}" alt="Student Photo" />`
        : `Affix Recent<br/>Passport Size<br/>Photograph`}
    </div>
    <table class="basic-table">
      <tr>
        <td class="label">Full Name of Student</td>
        <td><strong>${request.studentInfo?.fullName || "—"}</strong></td>
        <td class="label">Gender</td>
        <td>${request.studentInfo?.gender || "—"}</td>
      </tr>
      <tr>
        <td class="label">Date of Birth</td>
        <td>${dob}</td>
        <td class="label">Blood Group</td>
        <td>${request.studentInfo?.bloodGroup || "—"}</td>
      </tr>
      <tr>
        <td class="label">Seeking Admission In</td>
        <td><strong>Class ${request.studentInfo?.admissionClass || "—"} – Section ${request.studentInfo?.section || "—"}</strong></td>
        <td class="label">Category / Caste</td>
        <td>${request.studentInfo?.category || "—"}</td>
      </tr>
      <tr>
        <td class="label">Aadhaar Card No.</td>
        <td>${request.studentInfo?.aadhar || "Not Provided"}</td>
        <td class="label">Admission Date</td>
        <td>${admissionDate}</td>
      </tr>
      <tr>
        <td class="label">Student Email</td>
        <td>${request.parentInfo?.email || "—"}</td>
        <td class="label">Student Phone</td>
        <td>${request.parentInfo?.phone || "—"}</td>
      </tr>
    </table>
  </div>

  <!-- SECTION 1: PARENT DETAILS -->
  <div class="section-heading">1. Parent / Guardian Information</div>
  <table class="data-table">
    <tr>
      <td class="label">Father's Full Name</td>
      <td>${request.parentInfo?.fatherName || "—"}</td>
      <td class="label">Mother's Full Name</td>
      <td>${request.parentInfo?.motherName || "—"}</td>
    </tr>
    <tr>
      <td class="label">Emergency Contact No.</td>
      <td><strong>${request.emergencyContact?.phone || "—"}</strong></td>
      <td class="label">Relationship</td>
      <td>${request.emergencyContact?.relationship || "Parent / Guardian"}</td>
    </tr>
  </table>

  <!-- SECTION 2: RESIDENTIAL ADDRESS -->
  <div class="section-heading">2. Residential Address</div>
  <div class="address-box">${request.address?.currentAddress || "Not Provided"}</div>

  <!-- SECTION 3: ACADEMIC & LOGISTICS -->
  <div class="section-heading">3. Academic Alignment & Facilities</div>
  <table class="data-table">
    <tr>
      <td class="label">Academic Session</td>
      <td>${session}</td>
      <td class="label">Transport Requirement</td>
      <td>${request.transport?.busRequired ? "School Bus Facility Required" : "Private / Self Transport"}</td>
    </tr>
    <tr>
      <td class="label">Hostel Requirement</td>
      <td>${request.hostel?.hostelRequired ? "Hostel Accommodation Required" : "Day Scholar (No Hostel)"}</td>
      <td class="label">Fee Discount Applied</td>
      <td>${discount}</td>
    </tr>
    <tr>
      <td class="label">Previous School Name</td>
      <td colspan="3">${request.studentInfo?.previousSchool || "Fresh Admission / None"}</td>
    </tr>
  </table>

  <!-- DECLARATION -->
  <div class="declaration">
    <strong>Declaration:</strong> I hereby solemnly declare that all the information provided above is true and correct to the best of my knowledge and belief.
    I understand that any misrepresentation of facts may result in cancellation of admission at any stage.
  </div>

  <!-- SIGNATURE BLOCK -->
  <div class="sig-block">
    <div class="sig-item">
      <div style="height:40px;"></div>
      <div class="sig-line">Parent / Guardian Signature</div>
    </div>
    <div class="sig-item">
      <div style="height:40px;"></div>
      <div class="sig-line">Teacher / Verifier Signature</div>
    </div>
    <div class="sig-item">
      <div style="height:40px;"></div>
      <div class="sig-line">Principal Signature & Stamp</div>
    </div>
  </div>

  <!-- FOOTER -->
  <div class="footer">
    This form is computer-generated via Sorabyte Public School ERP System &nbsp;|&nbsp; Application ID: ${request._id} &nbsp;|&nbsp; Printed on: ${new Date().toLocaleDateString("en-IN")}
  </div>

  <script>
    window.onload = function() {
      window.print();
      window.onafterprint = function() { window.close(); };
    };
  </script>
</body>
</html>`;

    const printWindow = window.open("", "_blank", "width=900,height=700");
    if (printWindow) {
      printWindow.document.write(html);
      printWindow.document.close();
    } else {
      addToast("Please allow popups for this site to print the admission form.", "error");
    }
  };

  const getStatusClass = (status) => {
    switch (status) {
      case "Draft":
        return "ard-status-badge--draft";
      case "Submitted":
        return "ard-status-badge--submitted";
      case "Under Review":
        return "ard-status-badge--review";
      case "Approved":
        return "ard-status-badge--approved";
      case "Rejected":
        return "ard-status-badge--rejected";
      default:
        return "ard-status-badge--draft";
    }
  };

  const getTimelineMeta = (action = "") => {
    const a = String(action).toLowerCase();
    if (a.includes("approv")) return { mod: "ard-tl-dot--approved", Icon: CheckCircle2 };
    if (a.includes("reject")) return { mod: "ard-tl-dot--rejected", Icon: XCircle };
    if (a.includes("review") || a.includes("pending")) return { mod: "ard-tl-dot--pending", Icon: Clock };
    return { mod: "", Icon: CalendarClock };
  };

  const formatRemarkMatch = (regex, fallback) => {
    const match = request?.additionalNotes?.remarks?.match(regex);
    return match ? match[1] : fallback;
  };

  if (loading || !request) {
    return <CardSkeleton />;
  }

  const timelineList = Array.isArray(request.timeline) ? request.timeline : [];
  const workflowEvents = timelineList.filter((t) => t.action !== "CommentAdded");
  const commentEvents = timelineList.filter((t) => t.action === "CommentAdded");
  const documentEntries = Object.entries(request.documents || {}).filter(([, val]) => Boolean(val));

  const academicSession = formatRemarkMatch(/Academic Session:\s*([^\s|]+)/, "N/A");
  const admissionDate = formatRemarkMatch(/Admission Date:\s*([^\s|]+)/, formatDateString(request.createdAt) || "N/A");
  const feeDiscount = (() => {
    const match = request?.additionalNotes?.remarks?.match(/Discount:\s*(\d+)%/);
    return match ? `${match[1]}%` : "0%";
  })();
  const formattedDob = request.studentInfo?.dob
    ? new Date(request.studentInfo.dob).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "long",
        year: "numeric",
      })
    : "Not Provided";

  return (
    <div className="ard-page print:p-0">
      {/* 1. Application Header (Full Width) */}
      <header className="ard-header print:hidden">
        <div className="ard-header-left">
          <button
            type="button"
            onClick={() => navigate("/admissions/requests")}
            className="ard-back-btn"
          >
            <ArrowLeft size={14} /> Back to Registry
          </button>

          <div className="ard-title-row">
            <h2 className="ard-title">Application Dossier</h2>
            <span className={cn("ard-status-badge", getStatusClass(request.status))}>
              {request.status}
            </span>
          </div>

          <p className="ard-app-id">
            Application ID: <span>{request._id}</span>
          </p>
        </div>

        <div className="ard-header-actions">
          <button
            type="button"
            onClick={handlePrint}
            className="ard-btn ard-btn--secondary ard-btn--print"
          >
            <Printer size={15} />
            <span>Print Application</span>
          </button>

          {user.role === "admin" && request.status !== "Approved" && (
            <>
              {request.status !== "Under Review" && (
                <button
                  type="button"
                  onClick={() =>
                    handleReviewAction(
                      "Under Review",
                      "Administrator started reviewing",
                    )
                  }
                  className="ard-btn ard-btn--amber"
                >
                  Mark Under Review
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsApproveOpen(true)}
                className="ard-btn ard-btn--approve"
              >
                <Check size={15} />
                <span>Approve</span>
              </button>
              <button
                type="button"
                onClick={() => setIsRejectOpen(true)}
                className="ard-btn ard-btn--reject"
              >
                <X size={15} />
                <span>Reject</span>
              </button>
            </>
          )}
        </div>
      </header>

      {/* 2. Balanced Overview Row: Student Dossier | Metadata | Workflow Timeline */}
      <div className="ard-overview-grid">
        {/* Student Dossier */}
        <section className="ard-card ard-card--student">
          <div className="ard-card-head">
            <h3 className="ard-card-title">
              <span className="ard-card-title-icon">
                <User size={16} />
              </span>
              <span>1. Student Dossier</span>
            </h3>
            <span className="ard-card-count">
              Class {request.studentInfo?.admissionClass || "N/A"} - {request.studentInfo?.section || "N/A"}
            </span>
          </div>

          <div className="ard-identity">
            <div className="ard-photo-frame">
              {request.studentInfo?.studentPhoto ? (
                <img
                  src={`${apiHost}${request.studentInfo.studentPhoto}`}
                  alt={request.studentInfo?.fullName || "Student Photo"}
                />
              ) : (
                <User size={34} strokeWidth={1.6} />
              )}
            </div>

            <div className="ard-identity-info">
              <h4 className="ard-student-name">
                {request.studentInfo?.fullName || "Not Provided"}
              </h4>

              <div className="ard-identity-grid">
                <div className="ard-field">
                  <span className="ard-field-label">Gender</span>
                  <p className="ard-field-value">{request.studentInfo?.gender || "N/A"}</p>
                </div>
                <div className="ard-field">
                  <span className="ard-field-label">Date of Birth</span>
                  <p className="ard-field-value">{formattedDob}</p>
                </div>
                <div className="ard-field">
                  <span className="ard-field-label">Admission Target</span>
                  <p className="ard-field-value ard-field-value--accent">
                    Class {request.studentInfo?.admissionClass || "N/A"} - {request.studentInfo?.section || "N/A"}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="ard-field-grid">
            <div className="ard-field">
              <span className="ard-field-label">Blood Group</span>
              <p className={cn("ard-field-value", !request.studentInfo?.bloodGroup && "ard-field-value--muted")}>
                {request.studentInfo?.bloodGroup || "Not Provided"}
              </p>
            </div>
            <div className="ard-field">
              <span className="ard-field-label">Category / Caste</span>
              <p className="ard-field-value">
                {request.studentInfo?.category || "Not Provided"}
              </p>
            </div>
            <div className="ard-field">
              <span className="ard-field-label">Personal Phone</span>
              <p className={cn("ard-field-value", !request.parentInfo?.phone && "ard-field-value--muted")}>
                {request.parentInfo?.phone || "Not Provided"}
              </p>
            </div>
            <div className="ard-field">
              <span className="ard-field-label">Personal Email</span>
              <p className={cn("ard-field-value", !request.parentInfo?.email && "ard-field-value--muted")}>
                {request.parentInfo?.email || "Not Provided"}
              </p>
            </div>
            <div className="ard-field">
              <span className="ard-field-label">Aadhaar Card Number</span>
              <p className={cn("ard-field-value", !request.studentInfo?.aadhar && "ard-field-value--muted")}>
                {request.studentInfo?.aadhar || "Not Provided"}
              </p>
            </div>
          </div>
        </section>

        {/* Application Metadata */}
        <aside className="ard-card print:hidden">
          <div className="ard-card-head">
            <h3 className="ard-card-title">
              <span className="ard-card-title-icon">
                <ClipboardList size={16} />
              </span>
              <span>Application Metadata</span>
            </h3>
          </div>

          <div className="ard-meta-list">
            <div className="ard-meta-row">
              <span className="ard-meta-k">Created By</span>
              <span className="ard-meta-v">{request.createdBy?.name || "System"}</span>
            </div>
            <div className="ard-meta-row">
              <span className="ard-meta-k">Role</span>
              <span className="ard-meta-v capitalize">{request.createdBy?.role || "N/A"}</span>
            </div>
            {request.submittedAt && (
              <>
                <div className="ard-meta-row">
                  <span className="ard-meta-k">Submitted By</span>
                  <span className="ard-meta-v">
                    {request.submittedBy?.name || request.createdBy?.name || "System"}
                  </span>
                </div>
                <div className="ard-meta-row">
                  <span className="ard-meta-k">Submitter Role</span>
                  <span className="ard-meta-v capitalize">
                    {request.submittedBy?.role || request.createdBy?.role || "User"}
                  </span>
                </div>
              </>
            )}
            <div className="ard-meta-row">
              <span className="ard-meta-k">Created Date</span>
              <span className="ard-meta-v">
                {new Date(request.createdAt).toLocaleDateString("en-IN", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
              </span>
            </div>
            {request.submittedAt && (
              <div className="ard-meta-row">
                <span className="ard-meta-k">Submitted At</span>
                <span className="ard-meta-v">
                  {new Date(request.submittedAt).toLocaleDateString("en-IN", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}
                </span>
              </div>
            )}
            {request.status === "Approved" && (
              <div className="ard-meta-row ard-meta-row--approved">
                <span className="ard-meta-k">Approved By</span>
                <span className="ard-meta-v">{request.approvedBy?.name || "Admin"}</span>
              </div>
            )}
            {request.status === "Rejected" && (
              <div className="ard-meta-row ard-meta-row--rejected">
                <span className="ard-meta-k">Rejected By</span>
                <span className="ard-meta-v">{request.rejectedBy?.name || "Admin"}</span>
              </div>
            )}
          </div>

          {request.reviewNotes && (
            <div className="ard-remarks-box">
              <span className="ard-remarks-label">
                <AlertCircle size={12} /> Admin Remarks
              </span>
              <p className="ard-remarks-text">{request.reviewNotes}</p>
            </div>
          )}
        </aside>

        {/* Workflow Timeline */}
        <aside className="ard-card print:hidden">
          <div className="ard-card-head">
            <h3 className="ard-card-title">
              <span className="ard-card-title-icon">
                <Clock size={16} />
              </span>
              <span>Workflow Timeline</span>
            </h3>
            <span className="ard-card-count">{workflowEvents.length}</span>
          </div>

          {workflowEvents.length === 0 ? (
            <div className="ard-empty-inline">
              <Clock size={15} />
              <span>No workflow events recorded yet.</span>
            </div>
          ) : (
            <div className="ard-timeline">
              {workflowEvents.map((t, idx) => {
                const { mod, Icon } = getTimelineMeta(t.action);
                return (
                  <div key={idx} className="ard-tl-item">
                    <span className={cn("ard-tl-dot", mod)}>
                      <Icon size={11} strokeWidth={2.4} />
                    </span>
                    <h5 className="ard-tl-title">{t.action}</h5>
                    {t.performedByName && (
                      <p className="ard-tl-actor">{t.performedByName}</p>
                    )}
                    {t.notes && <p className="ard-tl-note">{t.notes}</p>}
                    {t.timestamp && (
                      <span className="ard-tl-time">
                        <Clock size={10} />
                        {new Date(t.timestamp).toLocaleDateString("en-IN", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}{" "}
                        at{" "}
                        {new Date(t.timestamp).toLocaleTimeString("en-IN", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </aside>
      </div>

      {/* 3. Parent & Residential Address Dossier (Full Width) */}
      <section className="ard-card">
        <div className="ard-card-head">
          <h3 className="ard-card-title">
            <span className="ard-card-title-icon">
              <Users size={16} />
            </span>
            <span>2. Parent &amp; Residential Address Dossier</span>
          </h3>
        </div>

        <div className="ard-field-grid ard-field-grid--3">
          <div className="ard-field">
            <span className="ard-field-label">Father&apos;s Name</span>
            <p className="ard-field-value ard-field-value--strong">
              {request.parentInfo?.fatherName || "Not Provided"}
            </p>
          </div>
          <div className="ard-field">
            <span className="ard-field-label">Mother&apos;s Name</span>
            <p className="ard-field-value ard-field-value--strong">
              {request.parentInfo?.motherName || "Not Provided"}
            </p>
          </div>
          <div className="ard-field">
            <span className="ard-field-label">Emergency Contact Phone</span>
            {request.emergencyContact?.phone ? (
              <p className="ard-field-value--emergency">
                <Phone size={13} />
                {request.emergencyContact.phone}
              </p>
            ) : (
              <p className="ard-field-value ard-field-value--muted">Not Provided</p>
            )}
          </div>
        </div>

        <div className="ard-address-box">
          <MapPin size={16} className="ard-address-icon" />
          <div className="min-w-0 flex-1">
            <span className="ard-field-label">Residential Address</span>
            <p className="ard-address-text">
              {request.address?.currentAddress || "Not Provided"}
            </p>
          </div>
        </div>
      </section>

      {/* 4. Academic, Hostel & Logistics Dossier (Full Width) */}
      <section className="ard-card">
        <div className="ard-card-head">
          <h3 className="ard-card-title">
            <span className="ard-card-title-icon">
              <GraduationCap size={16} />
            </span>
            <span>3. Academic, Hostel &amp; Logistics Dossier</span>
          </h3>
        </div>

        <div className="ard-field-grid ard-field-grid--3">
          <div className="ard-field">
            <span className="ard-field-label">Academic Session</span>
            <p className="ard-field-value ard-field-value--strong">{academicSession}</p>
          </div>
          <div className="ard-field">
            <span className="ard-field-label">Transport Mode</span>
            <p className="ard-field-value">
              {request.transport?.busRequired ? "School Bus" : "Private"}
            </p>
          </div>
          <div className="ard-field">
            <span className="ard-field-label">Hostel Accommodation</span>
            <p className="ard-field-value">
              {request.hostel?.hostelRequired ? "Required" : "Not Required"}
            </p>
          </div>
          <div className="ard-field">
            <span className="ard-field-label">Previous School Details</span>
            <p className={cn("ard-field-value", !request.studentInfo?.previousSchool && "ard-field-value--muted")}>
              {request.studentInfo?.previousSchool || "Not Provided"}
            </p>
          </div>
          <div className="ard-field">
            <span className="ard-field-label">Admission Date</span>
            <p className="ard-field-value">{admissionDate}</p>
          </div>
          <div className="ard-field">
            <span className="ard-field-label">Fee Discount</span>
            <p className="ard-field-value ard-field-value--accent">{feeDiscount}</p>
          </div>
        </div>
      </section>

      {/* 5. Uploaded Documentation (Full Width) */}
      <section className="ard-card print:hidden">
        <div className="ard-card-head">
          <h3 className="ard-card-title">
            <span className="ard-card-title-icon">
              <FileUp size={16} />
            </span>
            <span>4. Uploaded Documentation</span>
          </h3>
          <span className="ard-card-count">{documentEntries.length}</span>
        </div>

        {documentEntries.length === 0 ? (
          <div className="ard-empty-inline">
            <FileText size={16} />
            <span>No documents were uploaded with this request.</span>
          </div>
        ) : (
          <div className="ard-docs-grid">
            {documentEntries.map(([key, pathStr]) => {
              const fileName = String(pathStr).split("/").pop() || key;
              const ext = fileName.includes(".") ? fileName.split(".").pop().toUpperCase() : "FILE";
              const isLoadingDoc = docLoadingPath === pathStr;
              return (
                <div key={key} className="ard-doc-item">
                  <div className="ard-doc-left">
                    <span className="ard-doc-ico">
                      <FileText size={18} />
                    </span>
                    <div className="ard-doc-info">
                      <p className="ard-doc-type">
                        {key.replace(/([A-Z])/g, " $1").trim()}
                      </p>
                      <p className="ard-doc-meta" title={fileName}>
                        {ext} · {fileName}
                      </p>
                    </div>
                  </div>
                  <div className="ard-doc-actions">
                    <button
                      type="button"
                      disabled={isLoadingDoc}
                      onClick={() => handleOpenDoc(pathStr, fileName, "preview")}
                      className="ard-icon-btn"
                      title="Preview Document"
                      aria-label="Preview Document"
                    >
                      <Eye size={15} />
                    </button>
                    <button
                      type="button"
                      disabled={isLoadingDoc}
                      onClick={() => handleOpenDoc(pathStr, fileName, "download")}
                      className="ard-icon-btn"
                      title="Download Document"
                      aria-label="Download Document"
                    >
                      <Download size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 6. Discussion & Review Comments (Full Width) */}
      <section className="ard-card print:hidden">
        <div className="ard-card-head">
          <h3 className="ard-card-title">
            <span className="ard-card-title-icon">
              <MessageSquare size={16} />
            </span>
            <span>5. Discussion &amp; Review Comments</span>
          </h3>
          <span className="ard-card-count">{commentEvents.length}</span>
        </div>

        {commentEvents.length === 0 ? (
          <div className="ard-empty-inline">
            <MessageSquare size={15} />
            <span>No comments posted yet. Start the discussion below.</span>
          </div>
        ) : (
          <div className="ard-comments-list custom-scrollbar">
            {commentEvents.map((t, idx) => (
              <div key={idx} className="ard-comment-item">
                <div className="ard-comment-head">
                  <span className="ard-comment-author">
                    {t.performedByName || "User"}
                    {t.performedByRole && (
                      <span className="ard-comment-role">{t.performedByRole}</span>
                    )}
                  </span>
                  {t.timestamp && (
                    <span className="ard-comment-time">
                      {new Date(t.timestamp).toLocaleDateString("en-IN", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}{" "}
                      ·{" "}
                      {new Date(t.timestamp).toLocaleTimeString("en-IN", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  )}
                </div>
                <p className="ard-comment-body">{t.notes}</p>
              </div>
            ))}
          </div>
        )}

        <form onSubmit={handleAddComment} className="ard-comment-form">
          <input
            type="text"
            placeholder="Type internal comment or request information..."
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            className="ard-comment-input"
          />
          <button
            type="submit"
            disabled={submittingComment || !commentText.trim()}
            className="ard-btn ard-btn--primary"
          >
            <Send size={15} />
            <span>{submittingComment ? "Sending..." : "Send"}</span>
          </button>
        </form>
      </section>

      {/* Document Preview Modal */}
      {previewDoc && (
        <div
          className="ard-modal-backdrop"
          onClick={closePreviewDoc}
        >
          <div
            className="ard-preview-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Document Preview"
          >
            <div className="ard-modal-head">
              <h3 className="ard-modal-title">
                <FileText size={17} style={{ color: "var(--accent-indigo)" }} />
                Document Preview
              </h3>
              <div className="ard-doc-actions">
                <button
                  type="button"
                  onClick={() => handleOpenDoc(previewDoc.pathStr, previewDoc.fileName, "download")}
                  className="ard-icon-btn"
                  title="Download Document"
                  aria-label="Download Document"
                >
                  <Download size={15} />
                </button>
                <button
                  type="button"
                  onClick={closePreviewDoc}
                  className="ard-icon-btn"
                  aria-label="Close Preview"
                >
                  <X size={17} />
                </button>
              </div>
            </div>
            <div className="ard-preview-body">
              {previewDoc.isPdf ? (
                <iframe
                  src={previewDoc.url}
                  title="Document Preview"
                  className="w-full h-full rounded-xl"
                  style={{ border: "1px solid var(--border-subtle)" }}
                />
              ) : (
                <img
                  src={previewDoc.url}
                  alt="Document Preview"
                  className="max-w-full max-h-full rounded-xl object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirm Approve Modal */}
      <ConfirmModal
        isOpen={isApproveOpen}
        onClose={() => setIsApproveOpen(false)}
        onConfirm={() => {
          setIsApproveOpen(false);
          handleReviewAction(
            "Approved",
            "Admission request approved, student profile created successfully.",
          );
        }}
        title="Approve Admission Request"
        message={`Are you sure you want to approve this admission request? This will automatically create a new active student profile for ${request.studentInfo?.fullName} and generate their roll number and admission number.`}
        confirmLabel="Approve & Enroll"
        variant="success"
      />

      {/* Reject Modal */}
      {isRejectOpen && (
        <div
          className="ard-modal-backdrop"
          onClick={() => setIsRejectOpen(false)}
        >
          <div
            className="ard-reject-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Reject Admission Request"
          >
            <div>
              <h3 className="ard-title" style={{ fontSize: "17px" }}>
                Reject Admission Request
              </h3>
              <p className="ard-field-label" style={{ marginTop: "4px" }}>
                Specify rejection reason below
              </p>
            </div>

            <div className="ard-field" style={{ gap: "6px" }}>
              <label className="ard-field-label">Rejection Reason *</label>
              <textarea
                placeholder="Specify reason (e.g. Invalid documents, missing details...)"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                className="ard-reject-textarea"
              />
            </div>

            <div className="flex gap-2.5 justify-end flex-wrap">
              <button
                type="button"
                onClick={() => setIsRejectOpen(false)}
                className="ard-btn ard-btn--secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!rejectReason.trim()) {
                    addToast("Please provide a rejection reason", "error");
                    return;
                  }
                  setIsRejectOpen(false);
                  handleReviewAction("Rejected", rejectReason);
                }}
                className="ard-btn ard-btn--reject"
              >
                Reject Request
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const AdmissionRequestDetailsPage = () => {
  const { user } = useAuth();
  if (String(user?.role || "").toLowerCase() === "teacher") {
    return <TeacherAdmissionPortal mode="details" />;
  }
  return <AdmissionRequestDetails />;
};

export default AdmissionRequestDetailsPage;
