import React, { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  UserRound,
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  Loader2,
  ArrowRight,
  GraduationCap,
  BookOpen,
  Wallet,
  BarChart3,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import SchoolLogo from "../components/ui/SchoolLogo";
import "./Login.css";

const Login = () => {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [error, setError] = useState("");
  const [showPageLoader, setShowPageLoader] = useState(true);

  const { login, logout } = useAuth();
  const navigate = useNavigate();
  const hasLoggedInRef = useRef(false);
  const isSubmittingRef = useRef(false);
  const redirectTimerRef = useRef(null);

  useEffect(() => {
    const loaderTimeout = window.setTimeout(() => setShowPageLoader(false), 520);
    return () => {
      window.clearTimeout(loaderTimeout);
      if (redirectTimerRef.current) window.clearTimeout(redirectTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (hasLoggedInRef.current) return;

    // Check if redirected due to inactivity
    const wasInactive = localStorage.getItem("inactivityLogout");
    if (wasInactive) {
      setError("Your session has expired due to inactivity. Please log in again.");
      localStorage.removeItem("inactivityLogout");
    }
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isLoading || isSuccess || isSubmittingRef.current) return;

    isSubmittingRef.current = true;
    setIsLoading(true);
    setError("");

    try {
      const trimmed = identifier.trim();
      const normalizedIdentifier = trimmed.includes("@")
        ? trimmed.toLowerCase()
        : trimmed.toUpperCase();
      const user = await login(normalizedIdentifier, password);
      hasLoggedInRef.current = true;
      setIsLoading(false);
      setIsSuccess(true);
      // Let the button morph into a verified checkmark before redirecting
      const targetRoute = user?.role === "student" ? "/student/dashboard" : "/dashboard";
      redirectTimerRef.current = window.setTimeout(() => {
        navigate(targetRoute, { replace: true });
      }, 680);
    } catch (err) {
      setError(err);
      setIsLoading(false);
      setIsSuccess(false);
      isSubmittingRef.current = false;
    }
  };

  const featureCards = [
    {
      icon: GraduationCap,
      title: "Student Management",
      desc: "Complete profiles, roll numbers & academic tracking.",
      color: "erp-login-card-icon",
    },
    {
      icon: BookOpen,
      title: "Academics & Classes",
      desc: "Timetables, subject mapping & curriculum organization.",
      color: "erp-login-card-icon",
    },
    {
      icon: Wallet,
      title: "Fees & Finance",
      desc: "Seamless fee collection, transaction logs & instant receipts.",
      color: "erp-login-card-icon",
    },
    {
      icon: BarChart3,
      title: "Reports & Analytics",
      desc: "Real-time attendance insights & institutional metrics.",
      color: "erp-login-card-icon",
    },
  ];

  return (
    <div
      className="erp-login-page min-h-screen relative overflow-hidden flex flex-col items-center justify-center p-4 sm:p-6 lg:p-10 font-sans selection:bg-[#4e5bc9] selection:text-white"
    >
      {showPageLoader && (
        <div className="erp-login-loader" role="status" aria-label="Loading school portal">
          <div className="erp-login-loader-card">
            <div className="erp-login-loader-logo"><SchoolLogo className="w-16 h-16" /></div>
            <span className="erp-login-loader-ring" aria-hidden="true" />
            <strong>Sorabyte Public School</strong>
            <span className="erp-login-loader-caption">Preparing your school portal</span>
          </div>
        </div>
      )}

      {/* Decorative Background Elements */}
      <div className="absolute -top-24 -left-24 w-96 h-96 bg-indigo-300/20 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-24 -right-24 w-96 h-96 bg-indigo-400/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-sky-200/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute inset-0 bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:24px_24px] opacity-40 pointer-events-none" />

      {/* Main Container */}
      <div className="erp-login-layout w-full max-w-6xl relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-12 items-center my-auto">
        
        {/* Mobile-Only Header Branding (Displays top on mobile only) */}
        <div className="erp-login-mobile-brand lg:hidden space-y-3.5 animate-in fade-in slide-in-from-top-4 duration-700">
          <div className="erp-login-mobile-badge inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-indigo-100/80 border border-indigo-200/80 text-indigo-700 text-xs font-bold uppercase tracking-wider backdrop-blur-md shadow-sm">
            <Sparkles size={14} className="text-[#4e5bc9]" />
            Official ERP Portal
          </div>

          <div className="flex items-center gap-3.5">
            <div className="p-1 bg-white rounded-2xl shadow-md border border-slate-100 shrink-0">
              <SchoolLogo className="w-12 h-12 sm:w-14 sm:h-14" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight leading-tight">
                Sorabyte Public School
              </h1>
              <p className="text-xs sm:text-sm font-bold bg-gradient-to-r from-[#4e5bc9] to-indigo-900 bg-clip-text text-transparent mt-0.5">
                Nurturing Knowledge, Building Character
              </p>
            </div>
          </div>
        </div>

        {/* Right Section: Floating Glass Login Card (Appears Second on Mobile, Right on Desktop) */}
        <div className="erp-login-card-wrap lg:col-span-5 lg:order-2 animate-in fade-in slide-in-from-right-6 duration-700">
          <div className="erp-login-card bg-white/85 backdrop-blur-xl border border-white/90 rounded-3xl p-6 sm:p-9 shadow-2xl shadow-slate-900/10 relative overflow-hidden">
            {/* Top Accent Gradient Bar */}
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-[#22264d] via-[#4e5bc9] to-[#6d6af7]" />

            {/* Card Header */}
            <div className="space-y-2 mb-6">
              <div className="w-11 h-11 rounded-2xl bg-slate-900 flex items-center justify-center shadow-md text-white mb-3">
                <ShieldCheck size={22} className="text-[#a5b4ff]" />
              </div>
              <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                Welcome Back
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 font-medium">
                Sign in to continue to your school dashboard.
              </p>
            </div>

            {/* Error Notification */}
            {error && (
              <div className="mb-6 p-4 bg-rose-50/90 border border-rose-200/80 rounded-2xl flex items-start gap-3 text-rose-800 text-xs sm:text-sm font-semibold shadow-sm animate-in fade-in slide-in-from-top-2">
                <AlertCircle className="text-rose-500 shrink-0 mt-0.5" size={18} />
                <div>
                  <p className="text-[10px] font-black text-rose-500 uppercase tracking-wider mb-0.5">
                    Authentication Error
                  </p>
                  <p className="text-xs font-bold text-rose-800">{error}</p>
                </div>
              </div>
            )}

            {/* Unified Login Form (Admin, Teacher & Student — no role selector) */}
            <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-5">
              {/* Login ID / Email Input */}
              <div className="space-y-1.5">
                <label htmlFor="login-identifier" className="erp-login-label block">
                  Login ID / Email
                </label>
                <div className="erp-login-input-wrap relative group">
                  <span className="erp-login-input-icon" aria-hidden="true">
                    <UserRound size={18} />
                  </span>
                  <span className="erp-login-input-divider" aria-hidden="true" />
                  <input
                    id="login-identifier"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    type="text"
                    placeholder="Enter your login ID"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    required
                    className="erp-login-input w-full outline-none transition-all"
                  />
                </div>
              </div>

              {/* Password Input */}
              <div className="space-y-1.5">
                <label htmlFor="login-password" className="erp-login-label block">
                  Password
                </label>
                <div className="erp-login-input-wrap relative group">
                  <span className="erp-login-input-icon" aria-hidden="true">
                    <Lock size={18} />
                  </span>
                  <span className="erp-login-input-divider" aria-hidden="true" />
                  <input
                    id="login-password"
                    autoComplete="current-password"
                    type={showPassword ? "text" : "password"}
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    className="erp-login-input erp-login-input-password w-full outline-none transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="erp-login-eye-btn"
                    tabIndex="0"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              {/* Submit Button — morphs smoothly into a verified checkmark on success */}
              <div className="erp-login-submit-wrap">
                <button
                  type="submit"
                  disabled={isLoading || isSuccess}
                  aria-label={isSuccess ? "Signed in successfully" : isLoading ? "Signing in" : "Sign In Securely"}
                  className={`erp-login-submit cursor-pointer disabled:cursor-not-allowed ${
                    isSuccess ? "is-success" : isLoading ? "is-loading" : ""
                  }`}
                >
                  {isSuccess ? (
                    <svg
                      className="erp-login-tick-svg"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path className="erp-login-tick-path" d="M5 13l4 4L19 7" />
                    </svg>
                  ) : isLoading ? (
                    <span className="erp-login-submit-content">
                      <Loader2 size={20} className="animate-spin text-white" />
                      <span>Signing in...</span>
                    </span>
                  ) : (
                    <>
                      <span className="erp-login-submit-label">Sign In Securely</span>
                      <span className="erp-login-submit-arrow" aria-hidden="true">
                        <ArrowRight size={18} />
                      </span>
                    </>
                  )}
                </button>
              </div>
            </form>

            {/* Footer Links inside Login Box */}
            <div className="erp-login-card-footer mt-6 pt-5 space-y-2">
              <div className="erp-login-copyright text-center">
                <span>© 2026 Sorabyte Public School</span>
              </div>

              {/* Sorabyte Branding */}
              <div className="erp-login-credit text-center">
                Powered &amp; Developed by{" "}
                <a
                  href="https://www.sorabyte.in"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="erp-login-credit-link"
                >
                  Sorabyte
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* Left Section: Desktop Full Branding & Mobile Feature Cards */}
        <div className="erp-login-brand lg:col-span-7 lg:order-1 space-y-6 sm:space-y-7">
          {/* Desktop Only Header & Logo */}
          <div className="erp-login-desktop-brand hidden lg:block space-y-4">
            <div className="erp-login-badge inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider">
              <Sparkles size={14} />
              Official ERP Portal
            </div>

            <div className="flex items-center gap-4">
              <div className="erp-login-logo-tile bg-white rounded-2xl shrink-0">
                <SchoolLogo className="w-14 h-14 sm:w-16 sm:h-16" />
              </div>
              <div>
                <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black tracking-tight leading-tight">
                  Sorabyte Public School
                </h1>
                <p className="erp-login-tagline text-sm sm:text-base font-bold mt-0.5">
                  Nurturing Knowledge, Building Character
                </p>
              </div>
            </div>
          </div>

          <p className="erp-login-intro text-sm sm:text-base font-medium leading-relaxed max-w-xl">
            An integrated, enterprise-grade school management platform designed for students, parents, teachers, and administrators.
          </p>

          {/* 4 Feature Cards */}
          <div className="erp-login-features grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
            {featureCards.map((card, idx) => (
              <div
                key={idx}
                className="erp-login-feature-card flex gap-3.5 items-start"
              >
                <div className={`${card.color} shrink-0 flex items-center justify-center`}>
                  <card.icon size={20} />
                </div>
                <div className="min-w-0">
                  <h4>{card.title}</h4>
                  <p>{card.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

      </div>

      {/* Global Page Footer Branding */}
      <div className="erp-login-global-footer w-full max-w-6xl relative z-10 text-center mt-4 sm:mt-6 text-xs font-semibold text-slate-400">
        <span>© 2026 Sorabyte Public School • Powered & Developed by </span>
        <a
          href="https://www.sorabyte.in"
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#4e5bc9] hover:text-[#22264d] font-extrabold transition-colors underline underline-offset-2"
        >
          Sorabyte
        </a>
      </div>
    </div>
  );
};

export default Login;
