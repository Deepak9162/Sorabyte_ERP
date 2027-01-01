/**
 * Shared formatting, date, attendance, and helper utilities for Student Portal.
 */

export const NAV_ITEMS = [
  { id: 'Home', label: 'Home' },
  { id: 'Attendance', label: 'Attendance' },
  { id: 'Fees', label: 'Fees' },
  { id: 'Homework', label: 'Homework' },
  { id: 'Notes', label: 'Notes' },
  { id: 'Notices', label: 'Notices' },
  { id: 'Results', label: 'Results' },
  { id: 'TestResults', label: 'Test Results' },
  { id: 'IDCard', label: 'ID Card' },
  { id: 'Profile', label: 'My Profile' },
];

export const formatMoney = (val) => {
  const num = Number(val) || 0;
  return `₹${num.toLocaleString('en-IN')}`;
};

export const formatIstDateLong = (date = new Date()) =>
  new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);

export const formatShortDate = (val) => {
  if (!val) return '—';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
};

export const formatDayMonth = (val) => {
  if (!val) return '—';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
  });
};

export const toIsoDateKey = (val) => {
  if (!val) return '';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dt);
  return parts;
};

export const getGreeting = () => {
  const hourStr = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    hour12: false,
  }).format(new Date());
  const hour = Number(hourStr);
  if (hour < 12) return 'Good Morning';
  if (hour < 17) return 'Good Afternoon';
  return 'Good Evening';
};

export const getFirstName = (fullName) => {
  const parts = String(fullName || 'Student').trim().split(/\s+/);
  return parts[0] || 'Student';
};

export const getInitials = (fullName) => {
  const parts = String(fullName || 'S').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'S';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

export const computeAttendanceRate = (present = 0, absent = 0) => {
  const denom = Number(present) + Number(absent);
  if (denom <= 0) return null;
  return Math.round((Number(present) / denom) * 100);
};

export const buildSubjectTone = (name = '') => {
  const s = String(name).toLowerCase();
  if (s.includes('math')) return 'indigo';
  if (s.includes('sci') || s.includes('phys') || s.includes('chem') || s.includes('bio')) return 'ok';
  if (s.includes('eng') || s.includes('lit')) return 'info';
  if (s.includes('hindi') || s.includes('sans')) return 'warn';
  if (s.includes('hist') || s.includes('soc') || s.includes('geo')) return 'purple';
  return 'indigo';
};

/**
 * Formats class + section without duplicating section suffix (e.g. "CLASS 1-A" + "A" -> "CLASS 1-A").
 */
export const formatClassLabel = (className = '', section = '') => {
  const base = String(className || '').trim();
  const sec = String(section || '').trim();
  if (!base) return sec ? `CLASS ${sec}` : '—';
  if (!sec) return base;
  if (new RegExp(`[-\\s]${sec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i').test(base)) {
    return base;
  }
  return `${base}-${sec}`;
};
