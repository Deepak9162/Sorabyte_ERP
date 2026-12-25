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

const TeacherExamHub = () => {
  const navigate = useNavigate();
  const [sessionLabel, setSessionLabel] = useState(getCurrentAcademicSession);
  const [examCount, setExamCount] = useState(null);
  const [activeWorkspace, setActiveWorkspace] = useState(null);

  useEffect(() => {
    let active = true;
    const loadMeta = async () => {
      try {
        const res = await api.get("/exams");
        if (!active) return;
        const rows = Array.isArray(res.data?.data) ? res.data.data : [];
        setExamCount(rows.length);
        const firstSession = rows.find((e) => e?.academicYear)?.academicYear;
        if (firstSession) setSessionLabel(firstSession);
      } catch {
        if (active) setExamCount(null);
      }
    };
    loadMeta();
    return () => {
      active = false;
    };
  }, []);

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
            {examCount !== null && (
              <span className="tp-ex-badge">
                {examCount} {examCount === 1 ? "Exam" : "Exams"}
              </span>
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
