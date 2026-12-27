import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  ChevronRight,
  ClipboardList,
  GraduationCap,
  IdCard,
  Table2,
} from "lucide-react";
import api from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import TeacherShell from "./TeacherShell";
import TeacherExamWorkspace from "./TeacherExamWorkspaces";
import homeworkIcon from "../../assets/teacher-portal/Homework.webp";

const EXAM_TILES = [
  {
    id: "monthly",
    title: "Monthly Test",
    description: "Create, manage, publish and modify tests",
    icon: ClipboardList,
    tone: "is-blue",
    wide: true,
  },
  {
    id: "half-yearly",
    title: "Half-Yearly Examination",
    description: "Enter and review assigned subject marks",
    icon: BookOpen,
    tone: "is-amber",
  },
  {
    id: "annual",
    title: "Annual Examination",
    description: "Enter and review assigned subject marks",
    icon: GraduationCap,
    tone: "is-purple",
  },
  {
    id: "results",
    title: "Result Sheet",
    description: "All subjects, totals, percentages and ranks",
    icon: Table2,
    tone: "is-green",
  },
  {
    id: "admit-schedule",
    title: "Admit Cards & Schedule",
    description: "View schedules and individual admit cards",
    icon: IdCard,
    tone: "is-cyan",
  },
];

const getCurrentAcademicSession = () => {
  const now = new Date();
  const startYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return `${startYear}-${String(startYear + 1).slice(-2)}`;
};

const readExamHubCache = (key) => {
  if (!key) return null;
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const writeExamHubCache = (key, value) => {
  if (!key) return;
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
};

const TeacherExamHub = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const userId = user?.id || user?._id || "";
  const cacheKey = userId ? `tp_exam_hub:${userId}` : "";
  const cached = readExamHubCache(cacheKey);
  const [sessionLabel, setSessionLabel] = useState(
    () => cached?.sessionLabel || getCurrentAcademicSession()
  );
  const [examCount, setExamCount] = useState(() =>
    cached && typeof cached.examCount === "number" ? cached.examCount : null
  );
  const [activeWorkspace, setActiveWorkspace] = useState(null);

  useEffect(() => {
    let active = true;
    const loadMeta = async () => {
      try {
        const res = await api.get("/exams");
        if (!active) return;
        const rows = Array.isArray(res.data?.data) ? res.data.data : [];
        const nextCount = rows.length;
        const firstSession = rows.find((e) => e?.academicYear)?.academicYear;
        setExamCount(nextCount);
        if (firstSession) setSessionLabel(firstSession);
        writeExamHubCache(cacheKey, {
          examCount: nextCount,
          sessionLabel: firstSession || getCurrentAcademicSession(),
        });
      } catch {
        if (active && !readExamHubCache(cacheKey)) setExamCount(null);
      }
    };
    loadMeta();
    return () => {
      active = false;
    };
  }, [cacheKey]);

  if (activeWorkspace) {
    return (
      <TeacherExamWorkspace
        mode={activeWorkspace}
        sessionLabel={sessionLabel}
        onBack={() => setActiveWorkspace(null)}
      />
    );
  }

  const heroContent = (
    <>
      <div className="tp-profile-top">
        <button type="button" className="tp-frost" onClick={() => navigate("/dashboard")}>
          <ArrowLeft size={17} aria-hidden="true" />
          <span>Dashboard</span>
        </button>
      </div>
      <div className="tp-ex-hero">
        <div>
          <h1>Examination</h1>
          <p>Assessments &amp; Academic Results</p>
          <div className="tp-ex-meta">
            <span className="tp-ex-session">
              <Calendar size={15} aria-hidden="true" />
              <span>{sessionLabel}</span>
            </span>
            {examCount !== null ? (
              <span className="tp-ex-badge">
                {examCount} {examCount === 1 ? "Exam" : "Exams"}
              </span>
            ) : (
              <span
                className="tp-ex-badge animate-pulse"
                style={{ width: 72, height: 24, opacity: 0.6 }}
                aria-hidden="true"
              />
            )}
          </div>
        </div>
        <div className="tp-hw-notebook" aria-hidden="true">
          <img src={homeworkIcon} alt="" />
        </div>
      </div>
    </>
  );

  return (
    <TeacherShell heroContent={heroContent}>
      <div className="tp-ex-grid">
        {EXAM_TILES.map((tile) => {
          const Icon = tile.icon;
          return (
            <button
              key={tile.id}
              type="button"
              className={`tp-ex-tile ${tile.wide ? "tp-ex-tile--wide" : ""}`}
              onClick={() => setActiveWorkspace(tile.id)}
            >
              <span className={`tp-ex-icon ${tile.tone}`} aria-hidden="true">
                <Icon size={25} strokeWidth={2.1} />
              </span>
              <span className="tp-ex-tile-text">
                <strong>{tile.title}</strong>
                <span>{tile.description}</span>
              </span>
              <ChevronRight size={20} color="#7c86a5" aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </TeacherShell>
  );
};

export default TeacherExamHub;
