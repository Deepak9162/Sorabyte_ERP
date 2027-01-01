import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Calendar, LogOut, Menu } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import api from '../../services/api';
import schoolLogo from '../../assets/schoollogo.png';
import {
  SpAvatar,
  SpDetailModal,
  SpIcon,
  SpQuickSheet,
  SpThemeSwitch,
} from './portal/StudentPortalShared';
import {
  AttendancePage,
  FeesPage,
  HomePage,
  HomeworkPage,
} from './portal/StudentPortalPagesA';
import {
  IdCardPage,
  NotesPage,
  NoticesPage,
  ProfilePage,
  ResultsPage,
  TestResultsPage,
} from './portal/StudentPortalPagesB';
import { formatIstDateLong, NAV_ITEMS } from './portal/studentPortalUtils';
import { StudentPageSkeleton } from './portal/StudentPortalSkeleton';
import './portal/studentPortal.css';

const THEME_STORAGE_KEY = 'lfes-student-theme';
const VALID_PAGE_IDS = new Set(NAV_ITEMS.map((i) => i.id));

const StudentDashboard = () => {
  const { user, logout } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const rawPage = searchParams.get('page') || 'Home';
  const activePage = VALID_PAGE_IDS.has(rawPage) ? rawPage : 'Home';
  const [themePref, setThemePref] = useState(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) || 'system';
    } catch {
      return 'system';
    }
  });
  const [systemDark, setSystemDark] = useState(() =>
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches)
  );
  const effectiveTheme = themePref === 'system' ? (systemDark ? 'dark' : 'light') : themePref;

  const [sheetOpen, setSheetOpen] = useState(false);
  const [modal, setModal] = useState(null);
  const [loading, setLoading] = useState(true);

  const [profile, setProfile] = useState(null);
  const [attendance, setAttendance] = useState(null);
  const [fees, setFees] = useState(null);
  const [homework, setHomework] = useState([]);
  const [notesSubjects, setNotesSubjects] = useState([]);
  const [notices, setNotices] = useState([]);
  const [publishedExams, setPublishedExams] = useState([]);
  const [idCard, setIdCard] = useState(null);
  const [institute, setInstitute] = useState(null);

  // Hide window scrollbar visually ONLY while Student Portal is mounted
  useEffect(() => {
    document.documentElement.classList.add('lfes-sp-active');
    document.body.classList.add('lfes-sp-active');
    return () => {
      document.documentElement.classList.remove('lfes-sp-active');
      document.body.classList.remove('lfes-sp-active');
    };
  }, []);

  // Persist theme preference & subscribe to OS dark mode when in 'system' mode
  useEffect(() => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, themePref);
    } catch {
      // ignore
    }
    if (themePref !== 'system' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e) => setSystemDark(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, [themePref]);

  // Fetch all live read-only Student Portal datasets strictly from /api/student/me/*
  useEffect(() => {
    let active = true;
    const loadPortal = async () => {
      setLoading(true);
      const settled = await Promise.allSettled([
        api.get('/student/me/profile'),
        api.get('/student/me/attendance'),
        api.get('/student/me/fees'),
        api.get('/student/me/homework'),
        api.get('/student/me/notes'),
        api.get('/student/me/announcements'),
        api.get('/student/me/results'),
        api.get('/student/me/id-card'),
        api.get('/settings/institute-profile'),
      ]);
      if (!active) return;

      const val = (idx, fallback) =>
        settled[idx].status === 'fulfilled' ? settled[idx].value?.data?.data ?? fallback : fallback;

      setProfile(val(0, null));
      setAttendance(val(1, null));
      setFees(val(2, null));
      setHomework(val(3, []));
      setNotesSubjects(val(4, { subjects: [] })?.subjects || []);
      setNotices(val(5, []));
      setPublishedExams(val(6, []));
      setIdCard(val(7, null));
      setInstitute(val(8, null));
      setLoading(false);
    };

    loadPortal();
    return () => {
      active = false;
    };
  }, []);

  const displayName = profile?.fullName || user?.name || 'Student';
  const displayPhoto = profile?.studentPhoto || profile?.photoUrl || user?.photo || '';
  const activeNavMeta = NAV_ITEMS.find((i) => i.id === activePage) || NAV_ITEMS[0];
  const schoolName = institute?.schoolName || 'Sorabyte Public School';
  const schoolWords = schoolName.trim().split(/\s+/);
  const schoolTitle = schoolWords.length >= 3 ? schoolWords.slice(0, 2).join(' ') : schoolName;
  const schoolSub = schoolWords.length >= 3 ? schoolWords.slice(2).join(' ') : 'Student Portal';

  const handleNavigate = (pageId) => {
    const safePage = VALID_PAGE_IDS.has(pageId) ? pageId : 'Home';
    setSheetOpen(false);
    setModal(null);

    const currentParamPage = searchParams.get('page') || 'Home';
    const hasSubParams = Boolean(searchParams.get('subject') || searchParams.get('chapter'));

    if (safePage !== currentParamPage || hasSubParams) {
      if (safePage === 'Home') {
        setSearchParams({}, { replace: false });
      } else {
        setSearchParams({ page: safePage }, { replace: false });
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="lfes-sp-root" data-sp-theme={effectiveTheme}>
      <div className="lfes-sp-shell">
        {/* Desktop Sidebar — 10 items in exact handoff order */}
        <aside className="lfes-sp-sidebar" aria-label="Student Portal Sidebar">
          <div className="lfes-sp-brand">
            <div className="lfes-sp-brand-logo">
              <img
                src={schoolLogo}
                alt={schoolName}
                style={{ width: '100%', height: '100%', objectFit: 'contain' }}
              />
            </div>
            <div className="lfes-sp-brand-text">
              <strong style={{ fontSize: '15px', lineHeight: 1.15 }}>{schoolTitle}</strong>
              <span
                style={{
                  fontSize: '9.5px',
                  fontWeight: 800,
                  letterSpacing: '0.09em',
                  textTransform: 'uppercase',
                  color: 'var(--sp-accent)',
                  marginTop: '1px',
                }}
              >
                {schoolSub}
              </span>
            </div>
          </div>

          <nav className="lfes-sp-nav">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="lfes-sp-nav-item"
                aria-current={activePage === item.id ? 'page' : undefined}
                onClick={() => handleNavigate(item.id)}
              >
                <SpIcon name={item.id} size={18} />
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              padding: '8px 10px',
              borderRadius: '14px',
              background: 'var(--sp-bg-card)',
              border: '1px solid var(--sp-line)',
            }}
          >
            <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--sp-muted)' }}>
              Theme
            </span>
            <SpThemeSwitch pref={themePref} onChange={setThemePref} />
          </div>
        </aside>

        {/* Main Column */}
        <div className="lfes-sp-content-col">
          <header className="lfes-sp-topbar">
            <div className="lfes-sp-top-left">
              <div className="lfes-sp-mobile-brand">
                <div className="lfes-sp-brand-logo" style={{ width: '36px', height: '36px' }}>
                  <img
                    src={schoolLogo}
                    alt={schoolName}
                    style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                  />
                </div>
                <div style={{ minWidth: 0, lineHeight: 1.12 }}>
                  <strong style={{ display: 'block', fontSize: '14px', fontWeight: 800 }}>{schoolTitle}</strong>
                  <span
                    style={{
                      display: 'block',
                      fontSize: '8.5px',
                      fontWeight: 800,
                      letterSpacing: '0.09em',
                      textTransform: 'uppercase',
                      color: 'var(--sp-accent)',
                      marginTop: '1px',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {schoolSub}
                  </span>
                </div>
              </div>

              <div className="lfes-sp-breadcrumb">
                <span>Student Portal</span>
                <span>/</span>
                <strong>{activeNavMeta.label}</strong>
              </div>
            </div>

            <div className="lfes-sp-top-right">
              <div className="lfes-sp-date-pill">
                <Calendar size={13} />
                <span>{formatIstDateLong()}</span>
              </div>

              <button
                type="button"
                className="lfes-sp-avatar-btn"
                aria-label="Open My Profile"
                onClick={() => handleNavigate('Profile')}
              >
                {displayPhoto ? (
                  <img src={displayPhoto} alt={displayName} />
                ) : (
                  (displayName || 'S').slice(0, 1).toUpperCase()
                )}
              </button>

              <button
                type="button"
                className="lfes-sp-icon-btn"
                aria-label="Logout"
                onClick={() => {
                  setSheetOpen(false);
                  logout(false);
                }}
              >
                <LogOut size={15} />
                <span className="lfes-sp-logout-label">Logout</span>
              </button>
            </div>
          </header>

          <main className="lfes-sp-main">
            {loading ? (
              <StudentPageSkeleton page={activePage} />
            ) : (
              <>
                {activePage === 'Home' && (
                  <HomePage
                    profile={profile}
                    attendance={attendance}
                    fees={fees}
                    homework={homework}
                    notices={notices}
                    institute={institute}
                    onNavigate={handleNavigate}
                    onOpenModal={setModal}
                  />
                )}
                {activePage === 'Attendance' && (
                  <AttendancePage profile={profile} attendance={attendance} />
                )}
                {activePage === 'Fees' && <FeesPage fees={fees} />}
                {activePage === 'Homework' && (
                  <HomeworkPage homework={homework} onOpenModal={setModal} />
                )}
                {activePage === 'Notes' && <NotesPage subjects={notesSubjects} />}
                {activePage === 'Notices' && (
                  <NoticesPage profile={profile} notices={notices} onOpenModal={setModal} />
                )}
                {activePage === 'Results' && (
                  <ResultsPage profile={profile} publishedExams={publishedExams} />
                )}
                {activePage === 'TestResults' && (
                  <TestResultsPage profile={profile} publishedExams={publishedExams} />
                )}
                {activePage === 'IDCard' && (
                  <IdCardPage profile={profile} idCard={idCard} institute={institute} />
                )}
                {activePage === 'Profile' && <ProfilePage profile={profile} />}
              </>
            )}
          </main>
        </div>
      </div>

      {/* Mobile Bottom Dock (<= 767px) — exact 4 buttons */}
      <nav className="lfes-sp-dock" aria-label="Mobile Navigation">
        <button
          type="button"
          className="lfes-sp-dock-btn"
          aria-current={activePage === 'Home' ? 'page' : undefined}
          onClick={() => handleNavigate('Home')}
        >
          <SpIcon name="Home" size={18} />
          <span>Home</span>
        </button>

        <button
          type="button"
          className="lfes-sp-dock-btn"
          aria-expanded={sheetOpen}
          onClick={() => setSheetOpen(true)}
        >
          <Menu size={18} />
          <span>Menu</span>
        </button>

        <button
          type="button"
          className="lfes-sp-dock-btn"
          aria-current={activePage === 'Notices' ? 'page' : undefined}
          onClick={() => handleNavigate('Notices')}
        >
          <SpIcon name="Notices" size={18} />
          <span>Notices</span>
        </button>

        <button
          type="button"
          className="lfes-sp-dock-btn"
          aria-current={activePage === 'Profile' ? 'page' : undefined}
          onClick={() => handleNavigate('Profile')}
        >
          <SpIcon name="Profile" size={18} />
          <span>Profile</span>
        </button>
      </nav>

      <SpQuickSheet
        open={sheetOpen}
        activePage={activePage}
        onSelect={handleNavigate}
        onClose={() => setSheetOpen(false)}
        themePref={themePref}
        onThemeChange={setThemePref}
      />

      <SpDetailModal modal={modal} onClose={() => setModal(null)} />
    </div>
  );
};

export default StudentDashboard;
