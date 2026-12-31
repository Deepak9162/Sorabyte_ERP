import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Download,
  FileText,
  Printer,
  Scissors,
  ShieldCheck,
  ZoomIn,
} from "lucide-react";
import api from "../../services/api";
import { useToast } from "../../context/ToastContext";
import { resolveStudentPhotoUrl } from "../../utils/imageUtils";
import { StudentIdCardCR80 } from "../../components/id-cards/ApprovedIdCard";
import {
  exportSingleCardPdf,
  exportSingleCardPng,
  formatSchoolLocation,
  printCardElements,
} from "../../utils/idCardExport";
import "../../components/id-cards/idCardApproved.css";

const extractStudentProps = (student, photoUrl, qrDataUrl) => {
  const personal = student?.personalDetails || student || {};
  const academic = student?.academicDetails || student || {};
  const contact = student?.contactDetails || student || {};
  return {
    name: personal?.name || personal?.fullName || student?.fullName || "Student",
    className: academic?.className || student?.className || "",
    section: academic?.section || student?.section || "",
    studentId:
      personal?.studentId ||
      student?.studentId ||
      personal?.admissionNumber ||
      student?.admissionNumber ||
      "",
    rollNumber: personal?.rollNumber || student?.rollNumber || "",
    admissionNumber:
      personal?.admissionNumber ||
      student?.admissionNumber ||
      personal?.studentId ||
      student?.studentId ||
      "",
    fatherName:
      contact?.fatherName || personal?.fatherName || student?.fatherName || "",
    motherName:
      contact?.motherName || personal?.motherName || student?.motherName || "",
    dob: personal?.dob || student?.dob || null,
    bloodGroup:
      personal?.bloodGroup || student?.bloodGroup || "",
    phone:
      contact?.phone ||
      personal?.phone ||
      student?.phone ||
      contact?.emergencyContact ||
      "",
    address: contact?.address || personal?.address || student?.address || "",
    photoUrl: photoUrl || "",
    qrDataUrl: qrDataUrl || "",
  };
};

const StudentIDCard = () => {
  const { studentId } = useParams();
  const navigate = useNavigate();
  const { addToast } = useToast();

  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [issuedQrUrl, setIssuedQrUrl] = useState("");
  const [issuingQr, setIssuingQr] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [showSlotGuide, setShowSlotGuide] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [photoUrl, setPhotoUrl] = useState("");
  const [schoolInfo, setSchoolInfo] = useState({});

  const apiHost = api.defaults.baseURL
    ? api.defaults.baseURL.replace(/\/api\/?$/, "")
    : "";

  useEffect(() => {
    let active = true;
    api
      .get("/settings/institute-profile")
      .then((res) => {
        if (!active || !res?.data?.data) return;
        const data = res.data.data;
        setSchoolInfo({
          schoolName: data.schoolName || undefined,
          city: data.address ? formatSchoolLocation(data.address) : undefined,
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const fetchStudent = async () => {
      try {
        const res = await api.get(`/students/${studentId}/profile`);
        if (res.data.success) {
          const st = res.data.data;
          setStudent(st);

          const pUrl = resolveStudentPhotoUrl(st, apiHost);
          if (pUrl) setPhotoUrl(pUrl);

          // Auto-load existing server-issued active QR PNG
          const resolvedId = st?._id || st?.personalDetails?._id || studentId;
          if (resolvedId) {
            try {
              const qrRes = await api.get("/identity/cards/active-qr", {
                params: { subjectType: "student", subjectId: resolvedId },
              });
              const qrDataUrl = qrRes?.data?.data?.qrDataUrl || "";
              if (qrDataUrl) setIssuedQrUrl(qrDataUrl);
            } catch {
              // Keep neutral QR Pending state if unissued
            }
          }
        }
      } catch (error) {
        console.error(error);
        addToast("Failed to load student record", "error");
      } finally {
        setLoading(false);
      }
    };
    fetchStudent();
  }, [studentId, apiHost, addToast]);

  const handleExportPNG = async () => {
    const node = document.getElementById("lfes-student-id-card-preview");
    if (!node || !student) return;
    setExporting(true);
    try {
      const adm =
        student.personalDetails?.admissionNumber ||
        student.personalDetails?.studentId ||
        "Student";
      await exportSingleCardPng(node, `LFES_Student_ID_${adm}.png`);
      addToast("Student ID Card PNG downloaded!", "success");
    } catch (err) {
      console.error(err);
      addToast("Failed to export PNG", "error");
    } finally {
      setExporting(false);
    }
  };

  const handleExportPDF = async () => {
    const node = document.getElementById("lfes-student-id-card-preview");
    if (!node || !student) return;
    setExporting(true);
    try {
      const adm =
        student.personalDetails?.admissionNumber ||
        student.personalDetails?.studentId ||
        "Student";
      await exportSingleCardPdf(node, `LFES_Student_ID_${adm}.pdf`);
      addToast("Student ID Card PDF downloaded!", "success");
    } catch (err) {
      console.error(err);
      addToast("Failed to export PDF", "error");
    } finally {
      setExporting(false);
    }
  };

  const handlePrint = async () => {
    const node = document.getElementById("lfes-student-id-card-preview");
    if (!node) return;
    setExporting(true);
    try {
      await printCardElements([node], "single");
    } catch (err) {
      console.error(err);
      addToast("Failed to print ID Card", "error");
    } finally {
      setExporting(false);
    }
  };

  const handleIssueSecureQR = async () => {
    const resolvedId = student?._id || student?.personalDetails?._id || studentId;
    if (!resolvedId) return;

    setIssuingQr(true);
    try {
      const res = await api.post("/identity/cards", {
        subjectType: "student",
        subjectId: resolvedId,
      });
      const qrDataUrl = res?.data?.data?.qrDataUrl || "";
      if (qrDataUrl) {
        setIssuedQrUrl(qrDataUrl);
        addToast("Secure QR issued! Embedded live on card.", "success");
      }
    } catch (err) {
      if (err?.response?.status === 409) {
        try {
          const listRes = await api.get("/identity/cards", {
            params: { subjectType: "student", status: "active", limit: 100 },
          });
          const activeCard = (listRes?.data?.data?.items || []).find(
            (c) => String(c.subjectId) === String(resolvedId),
          );
          if (!activeCard) {
            addToast("Active card exists. Open ID Cards & QR page to reissue.", "error");
            return;
          }
          const reissueRes = await api.post(`/identity/cards/${activeCard._id}/reissue`, {
            reason: "Reissued from Student ID Card Console",
          });
          const qrDataUrl = reissueRes?.data?.data?.qrDataUrl || "";
          if (qrDataUrl) {
            setIssuedQrUrl(qrDataUrl);
            addToast("QR reissued! Previous QR is now REPLACED.", "success");
          }
        } catch (reissueErr) {
          addToast(reissueErr?.response?.data?.message || "Failed to reissue QR", "error");
        }
      } else {
        addToast(err?.response?.data?.message || "Failed to issue secure QR", "error");
      }
    } finally {
      setIssuingQr(false);
    }
  };

  if (loading || !student) {
    return (
      <div className="flex justify-center items-center h-96">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-indigo-600" />
      </div>
    );
  }

  const cardProps = extractStudentProps(student, photoUrl, issuedQrUrl);

  return (
    <div className="lfes-idm-page" style={{ maxWidth: 960 }}>
      <div className="lfes-idm-toolbar">
        <div className="lfes-idm-title-wrap">
          <button
            type="button"
            onClick={() => navigate("/students")}
            className="lfes-idm-btn lfes-idm-btn--soft"
            style={{ width: 38, padding: 0 }}
            aria-label="Back to students"
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <h1 style={{ fontSize: 18 }}>Student ID Card</h1>
            <p>{cardProps.name}</p>
          </div>
        </div>

        <div className="lfes-idm-head-actions">
          <button
            type="button"
            onClick={handleIssueSecureQR}
            disabled={issuingQr || exporting}
            className="lfes-idm-btn lfes-idm-btn--soft"
            style={{ borderColor: "var(--green-border)", color: "var(--green-solid)" }}
          >
            <ShieldCheck size={15} />
            <span>
              {issuingQr ? "Issuing..." : issuedQrUrl ? "Reissue QR" : "Issue Secure QR"}
            </span>
          </button>
          <button
            type="button"
            onClick={handleExportPNG}
            disabled={exporting}
            className="lfes-idm-btn lfes-idm-btn--soft"
          >
            <Download size={15} />
            <span>Download PNG</span>
          </button>
          <button
            type="button"
            onClick={handleExportPDF}
            disabled={exporting}
            className="lfes-idm-btn lfes-idm-btn--soft"
          >
            <FileText size={15} />
            <span>Export PDF</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            disabled={exporting}
            className="lfes-idm-btn lfes-idm-btn--primary"
          >
            <Printer size={15} />
            <span>Print Card</span>
          </button>
        </div>
      </div>

      <div className="lfes-idm-card-panel" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="lfes-idm-preview-head">
          <h2>Student ID Card Preview (2:3 Print Ratio)</h2>
          <div className="lfes-idm-toggle-row">
            <button
              type="button"
              className={`lfes-idm-toggle-chip ${showSlotGuide ? "is-on" : ""}`}
              onClick={() => setShowSlotGuide((v) => !v)}
            >
              <Scissors size={11} /> Trim Guide
            </button>
            <button
              type="button"
              className={`lfes-idm-toggle-chip ${zoomed ? "is-on" : ""}`}
              onClick={() => setZoomed((v) => !v)}
            >
              <ZoomIn size={11} /> {zoomed ? "115%" : "100%"}
            </button>
          </div>
        </div>

        <div className="lfes-idm-studio-mat" style={{ minHeight: zoomed ? 620 : 540 }}>
          <StudentIdCardCR80
            id="lfes-student-id-card-preview"
            {...cardProps}
            {...schoolInfo}
            showSlotGuide={showSlotGuide}
            scale={zoomed ? 1.15 : 1}
          />
        </div>
      </div>
    </div>
  );
};

export default StudentIDCard;
