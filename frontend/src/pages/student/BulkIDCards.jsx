import React, { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, FileText, Loader2, Printer } from "lucide-react";
import api from "../../services/api";
import { useToast } from "../../context/ToastContext";
import { resolveStudentPhotoUrl } from "../../utils/imageUtils";
import { StudentIdCardCR80 } from "../../components/id-cards/ApprovedIdCard";
import {
  exportBulkCardsPdf,
  formatSchoolLocation,
  printCardElements,
} from "../../utils/idCardExport";
import "../../components/id-cards/idCardApproved.css";

const BulkIDCards = () => {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const [searchParams] = useSearchParams();

  const [students, setStudents] = useState([]);
  const [qrMap, setQrMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [progressText, setProgressText] = useState("");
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
    const fetchStudentsBatch = async () => {
      try {
        setLoading(true);
        const idsString = searchParams.get("ids");
        if (!idsString) {
          addToast("No student records selected for generation", "error");
          navigate("/students");
          return;
        }

        const idsArray = idsString.split(",").filter(Boolean);
        const gatheredStudents = [];
        for (let i = 0; i < idsArray.length; i += 1) {
          const res = await api.get(`/students/${idsArray[i]}/profile`);
          if (res.data.success) gatheredStudents.push(res.data.data);
        }
        setStudents(gatheredStudents);

        const subjectIds = gatheredStudents
          .map((s) => s?._id || s?.personalDetails?._id)
          .filter(Boolean);
        if (subjectIds.length > 0) {
          try {
            const qrRes = await api.post("/identity/cards/batch-qr", {
              subjectType: "student",
              subjectIds,
            });
            setQrMap(qrRes?.data?.data?.qrMap || {});
          } catch {
            // Keep pending state if unavailable
          }
        }
      } catch (error) {
        console.error("Bulk ID card loading failed:", error);
        addToast("Failed to load selected student records", "error");
      } finally {
        setLoading(false);
      }
    };
    fetchStudentsBatch();
  }, [searchParams, addToast, navigate]);

  const getNodes = () =>
    Array.from(document.querySelectorAll("#lfes-bulk-cards-grid .lfes-id-card"));

  const handlePrintAll = async () => {
    setDownloading(true);
    try {
      await printCardElements(getNodes(), "bulk");
    } catch (err) {
      console.error(err);
      addToast("Unable to prepare bulk print sheet.", "error");
    } finally {
      setDownloading(false);
    }
  };

  const handleExportPDF = async () => {
    if (students.length === 0) return;
    setDownloading(true);
    setProgressText(`Preparing ${students.length} card(s)...`);
    try {
      await exportBulkCardsPdf(
        getNodes(),
        `LFES_Student_IDs_A4_${Date.now()}.pdf`,
        (done, total) => setProgressText(`Rendering ${done} / ${total}...`),
      );
      addToast(`${students.length} ID cards exported to A4 9-Up PDF!`, "success");
    } catch (err) {
      console.error(err);
      addToast("PDF export failed.", "error");
    } finally {
      setDownloading(false);
      setProgressText("");
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-32 gap-3">
        <Loader2 className="w-9 h-9 text-indigo-600 animate-spin" />
        <p className="text-sm font-semibold" style={{ color: "var(--text-secondary)" }}>
          Compiling selected student ID cards...
        </p>
      </div>
    );
  }

  return (
    <div className="lfes-idm-page">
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
            <h1 style={{ fontSize: 18 }}>Bulk Student ID Cards ({students.length})</h1>
            <p>
              {progressText || "Original ID Card artwork · 2:3 print ratio · A4 9-Up PDF ready."}
            </p>
          </div>
        </div>

        <div className="lfes-idm-head-actions">
          <button
            type="button"
            disabled={downloading}
            onClick={handleExportPDF}
            className="lfes-idm-btn lfes-idm-btn--soft"
          >
            <FileText size={15} />
            <span>{downloading ? "Exporting..." : "Export A4 9-Up PDF"}</span>
          </button>
          <button
            type="button"
            disabled={downloading}
            onClick={handlePrintAll}
            className="lfes-idm-btn lfes-idm-btn--primary"
          >
            <Printer size={15} />
            <span>Print All Cards</span>
          </button>
        </div>
      </div>

      <div
        id="lfes-bulk-cards-grid"
        className="lfes-idm-studio-mat"
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 24,
          justifyContent: "center",
          padding: 28,
        }}
      >
        {students.map((student, idx) => {
          const personal = student?.personalDetails || student || {};
          const academic = student?.academicDetails || student || {};
          const contact = student?.contactDetails || student || {};
          const sid = String(student?._id || personal?._id || idx);
          const photoUrl = resolveStudentPhotoUrl(student, apiHost) || "";
          const rawQr = qrMap[sid] || student?.identityQrDataUrl || "";

          return (
            <StudentIdCardCR80
              key={sid}
              id={`bulk-card-${sid}`}
              name={personal?.name || personal?.fullName || student?.fullName || "Student"}
              className={academic?.className || student?.className || ""}
              section={academic?.section || student?.section || ""}
              rollNumber={personal?.rollNumber || student?.rollNumber || ""}
              studentId={
                personal?.studentId ||
                student?.studentId ||
                personal?.admissionNumber ||
                student?.admissionNumber ||
                ""
              }
              admissionNumber={
                personal?.admissionNumber ||
                student?.admissionNumber ||
                personal?.studentId ||
                student?.studentId ||
                ""
              }
              fatherName={contact?.fatherName || personal?.fatherName || student?.fatherName || ""}
              motherName={contact?.motherName || personal?.motherName || student?.motherName || ""}
              dob={personal?.dob || student?.dob || null}
              bloodGroup={personal?.bloodGroup || student?.bloodGroup || ""}
              phone={
                contact?.phone ||
                personal?.phone ||
                student?.phone ||
                contact?.emergencyContact ||
                ""
              }
              address={contact?.address || personal?.address || student?.address || ""}
              photoUrl={photoUrl}
              qrDataUrl={rawQr}
              {...schoolInfo}
              showSlotGuide={false}
              width={290}
            />
          );
        })}
      </div>
    </div>
  );
};

export default BulkIDCards;
