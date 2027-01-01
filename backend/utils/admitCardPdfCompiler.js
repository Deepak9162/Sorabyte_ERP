/**
 * Exam Date Sheet & Student Admit Card PDF Compiler
 *
 * Ink-friendly A4 Portrait print design inspired by the Weekly Academic Timetable:
 * - Pure white background (#FFFFFF)
 * - Navy blue headings & typography (#1B1F45)
 * - Subtle light blue/grey header surfaces (#EEF1FA / #F6F7FB)
 * - Thin borders (#C8D0E6) — minimal printer ink consumption
 * - Dynamic examination type headings (never hardcoded)
 * - Dynamic Single Shift vs Double / Multi-Shift column layouts
 * - Multi-page Date Sheet pagination with repeated table headers
 * - Individual & Bulk Student Admit Cards (1 page per student, real photo or placeholder)
 */

const fs = require('fs');
const path = require('path');
const axios = require('axios');
const PDFDocument = require('pdfkit');
const Exam = require('../models/Exam');
const Student = require('../models/Student');
const InstituteSettings = require('../models/InstituteSettings');

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 32;
const MARGIN_TOP = 24;
const CONTENT_W = PAGE_W - MARGIN_X * 2; // 531.28

const COLORS = {
  navy: '#1B1F45',
  indigo: '#5159C9',
  headerBg: '#EEF1FA',
  metaBg: '#F7F8FC',
  rowAlt: '#FAFBFD',
  white: '#FFFFFF',
  border: '#C5CEE6',
  borderLight: '#DDE2F2',
  text: '#1B1F45',
  secondary: '#465073',
  muted: '#6B7496',
};

const LOGO_PATH = path.resolve(__dirname, '../assets/schoollogo.png');
const UPLOADS_ROOT = path.resolve(__dirname, '../uploads');

const EXAM_TYPE_LABELS = {
  MONTHLY: 'MONTHLY EXAMINATION',
  HALF_YEARLY: 'HALF YEARLY EXAMINATION',
  ANNUAL: 'ANNUAL EXAMINATION',
};

const resolveExamTypeLabel = (examLike) => {
  if (examLike?.examTypeLabel) return String(examLike.examTypeLabel).trim().toUpperCase();
  const raw = String(examLike?.examType || '').trim().toUpperCase();
  if (EXAM_TYPE_LABELS[raw]) return EXAM_TYPE_LABELS[raw];
  if (raw) return `${raw.replace(/_/g, ' ')} EXAMINATION`;
  const name = String(examLike?.name || '').trim().toUpperCase();
  if (name.includes('HALF')) return 'HALF YEARLY EXAMINATION';
  if (name.includes('MONTH')) return 'MONTHLY EXAMINATION';
  if (name.includes('ANNUAL')) return 'ANNUAL EXAMINATION';
  return name || 'EXAMINATION';
};

const parseTimeToMinutes = (str) => {
  if (!str || typeof str !== 'string') return null;
  const cleaned = str.trim().toUpperCase();
  const m12 = cleaned.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/);
  if (m12) {
    let h = parseInt(m12[1], 10);
    const m = parseInt(m12[2], 10);
    if (h < 1 || h > 12 || m < 0 || m > 59) return null;
    if (m12[3] === 'PM' && h !== 12) h += 12;
    if (m12[3] === 'AM' && h === 12) h = 0;
    return h * 60 + m;
  }
  const m24 = cleaned.match(/^(\d{1,2}):(\d{2})$/);
  if (m24) {
    const h = parseInt(m24[1], 10);
    const m = parseInt(m24[2], 10);
    if (h < 0 || h > 23 || m < 0 || m > 59) return null;
    return h * 60 + m;
  }
  return null;
};

const computeDurationLabel = (item) => {
  if (item?.duration && String(item.duration).trim()) {
    return String(item.duration).trim();
  }
  const start = parseTimeToMinutes(item?.startTime);
  const end = parseTimeToMinutes(item?.endTime);
  if (start === null || end === null || end <= start) return '-';
  const diff = end - start;
  const hrs = Math.floor(diff / 60);
  const mins = diff % 60;
  if (hrs > 0 && mins > 0) return `${hrs} hr${hrs > 1 ? 's' : ''} ${mins} min`;
  if (hrs > 0) return `${hrs} hr${hrs > 1 ? 's' : ''}`;
  return `${mins} min`;
};

const formatExamDate = (val) => {
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return { date: '-', day: '-' };
  return {
    date: dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
    day: dt.toLocaleDateString('en-IN', { weekday: 'long' }),
  };
};

const formatClassAndSection = (exam, student = null) => {
  const baseName =
    student?.className ||
    exam?.class?.name ||
    (typeof exam?.class === 'string' ? exam.class : '-');
  const sec = student?.section || exam?.section || exam?.class?.section || '';
  if (!sec) return String(baseName);
  if (new RegExp(`[-\\s]${sec}$`, 'i').test(String(baseName))) return String(baseName);
  return `${baseName} - ${sec}`;
};

const resolveShiftOrdinal = (idx) => {
  if (idx === 0) return '1st Shift';
  if (idx === 1) return '2nd Shift';
  if (idx === 2) return '3rd Shift';
  return `${idx + 1}th Shift`;
};

/**
 * Dynamically detects Single Shift vs Double / Multi-Shift schedule.
 * - Uses explicit `item.shift` values when present.
 * - Otherwise auto-detects multiple distinct timing slots occurring on the same date.
 */
const normalizeScheduleWithShifts = (rawSchedule = []) => {
  const sorted = [...rawSchedule].sort((a, b) => {
    const da = new Date(a.examDate).getTime() || 0;
    const db = new Date(b.examDate).getTime() || 0;
    if (da !== db) return da - db;
    const ta = parseTimeToMinutes(a.startTime) ?? 0;
    const tb = parseTimeToMinutes(b.startTime) ?? 0;
    return ta - tb;
  });

  const explicitShifts = Array.from(
    new Set(sorted.map((item) => String(item.shift || '').trim()).filter(Boolean))
  );

  let isDoubleShift = explicitShifts.length >= 2;
  const dateSlotMap = new Map();

  if (!isDoubleShift && explicitShifts.length === 0) {
    // Check if any exam date has >= 2 distinct timing pairs
    sorted.forEach((item) => {
      const dtKey = new Date(item.examDate).toISOString().slice(0, 10);
      const slotKey = `${String(item.startTime || '').trim()}|${String(item.endTime || '').trim()}`;
      if (!dateSlotMap.has(dtKey)) dateSlotMap.set(dtKey, new Set());
      dateSlotMap.get(dtKey).add(slotKey);
    });
    for (const set of dateSlotMap.values()) {
      if (set.size >= 2) {
        isDoubleShift = true;
        break;
      }
    }
  }

  // Assign deterministic slot labels when auto-detected
  const globalSlots = Array.from(
    new Set(
      sorted.map((item) => `${String(item.startTime || '').trim()}|${String(item.endTime || '').trim()}`)
    )
  ).sort((a, b) => {
    const sa = parseTimeToMinutes(a.split('|')[0]) ?? 0;
    const sb = parseTimeToMinutes(b.split('|')[0]) ?? 0;
    return sa - sb;
  });

  const rows = sorted.map((item) => {
    const { date, day } = formatExamDate(item.examDate);
    const dtObj = new Date(item.examDate);
    const dateKey = Number.isNaN(dtObj.getTime()) ? String(item.examDate || '') : dtObj.toISOString().slice(0, 10);
    const explicit = String(item.shift || '').trim();
    let shiftLabel = explicit;
    if (!shiftLabel && isDoubleShift) {
      const slotKey = `${String(item.startTime || '').trim()}|${String(item.endTime || '').trim()}`;
      const idx = Math.max(0, globalSlots.indexOf(slotKey));
      shiftLabel = resolveShiftOrdinal(idx);
    }
    const startTime = String(item.startTime || '').trim();
    const endTime = String(item.endTime || '').trim();
    const timing =
      startTime && endTime
        ? `${startTime} – ${endTime}`
        : startTime || endTime || '-';
    return {
      dateKey,
      subjectName: item.subject?.name || item.subjectName || 'Subject',
      date,
      day,
      shift: shiftLabel || '1st Shift',
      startTime: startTime || '-',
      endTime: endTime || '-',
      timing,
      duration: computeDurationLabel(item),
      reportingTime: String(item.reportingTime || '').trim(),
    };
  });

  // Determine ordered shift column labels (supports 2+ shifts dynamically)
  const shiftOrderSet = new Set();
  if (isDoubleShift) {
    rows.forEach((r) => {
      if (r.shift) shiftOrderSet.add(r.shift);
    });
  }
  const shiftLabels = Array.from(shiftOrderSet).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true })
  );
  // Guarantee at least 2 columns when double shift is active
  if (isDoubleShift && shiftLabels.length < 2) {
    if (!shiftLabels.includes('1st Shift')) shiftLabels.unshift('1st Shift');
    if (!shiftLabels.includes('2nd Shift')) shiftLabels.push('2nd Shift');
  }

  // Group rows strictly by exam date — NEVER duplicate date rows & NEVER drop records
  const dateGroupMap = new Map();
  rows.forEach((row) => {
    if (!dateGroupMap.has(row.dateKey)) {
      const buckets = {};
      shiftLabels.forEach((lbl) => { buckets[lbl] = []; });
      dateGroupMap.set(row.dateKey, {
        dateKey: row.dateKey,
        date: row.date,
        day: row.day,
        shifts: buckets,
      });
    }
    const group = dateGroupMap.get(row.dateKey);
    const targetKey = shiftLabels.includes(row.shift) ? row.shift : shiftLabels[0];
    if (targetKey) {
      if (!group.shifts[targetKey]) group.shifts[targetKey] = [];
      group.shifts[targetKey].push(row);
    }
  });

  const groupedDateRows = isDoubleShift
    ? Array.from(dateGroupMap.values()).sort((a, b) => a.dateKey.localeCompare(b.dateKey))
    : [];

  return {
    isDoubleShift,
    shiftLabels,
    rows,
    groupedDateRows,
  };
};

const isSupportedPdfImageBuffer = (buf) => {
  if (!Buffer.isBuffer(buf) || buf.length < 8) return false;
  // JPEG (FF D8 FF)
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // PNG (89 50 4E 47)
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
  return false;
};

/**
 * Safely resolve student photograph from local uploads, data URL, or trusted remote HTTPS URL (e.g. Cloudinary).
 */
const resolveStudentPhotoBuffer = async (student) => {
  const raw = String(student?.studentPhoto || student?.photoUrl || '').trim();
  if (!raw) return null;

  if (raw.startsWith('data:image/')) {
    const m = raw.match(/^data:image\/(png|jpe?g);base64,(.+)$/i);
    if (!m) return null;
    try {
      const buf = Buffer.from(m[2], 'base64');
      return isSupportedPdfImageBuffer(buf) ? buf : null;
    } catch {
      return null;
    }
  }

  // Only allow safe local files inside backend/uploads
  if (raw.startsWith('/uploads/') || raw.startsWith('uploads/')) {
    const cleanRel = raw.replace(/^\/?uploads\//, '');
    if (cleanRel.includes('..')) return null;
    const candidate = path.resolve(UPLOADS_ROOT, cleanRel);
    if (!candidate.startsWith(UPLOADS_ROOT + path.sep)) return null;
    if (fs.existsSync(candidate)) {
      const ext = path.extname(candidate).toLowerCase();
      if (['.jpg', '.jpeg', '.png'].includes(ext)) {
        return candidate;
      }
    }
    return null;
  }

  // Safe remote HTTPS image fetch (e.g. Cloudinary student portraits)
  if (raw.startsWith('https://')) {
    try {
      const parsed = new URL(raw);
      const allowedHost =
        parsed.hostname === 'res.cloudinary.com' ||
        parsed.hostname.endsWith('.cloudinary.com');
      if (!allowedHost) return null;
      const res = await axios.get(raw, {
        responseType: 'arraybuffer',
        timeout: 5000,
        maxContentLength: 5 * 1024 * 1024,
      });
      const buf = Buffer.from(res.data);
      return isSupportedPdfImageBuffer(buf) ? buf : null;
    } catch {
      return null;
    }
  }

  return null;
};

const drawDocumentHeader = (doc, { institute, title, subtitle }) => {
  // Always white background
  doc.rect(0, 0, PAGE_W, PAGE_H).fill(COLORS.white);

  // Subtle top Navy + Indigo split accent line (minimal ink!)
  doc.rect(MARGIN_X, MARGIN_TOP - 8, CONTENT_W * 0.72, 2.5).fill(COLORS.navy);
  doc.rect(MARGIN_X + CONTENT_W * 0.72, MARGIN_TOP - 8, CONTENT_W * 0.28, 2.5).fill(COLORS.indigo);

  const schoolName = String(institute?.schoolName || 'Sorabyte Public School').toUpperCase();
  const address = String(institute?.address || 'School Campus, City, State');
  const contactParts = [
    institute?.phone ? `Phone: ${institute.phone}` : '',
    institute?.email ? `Email: ${institute.email}` : '',
    institute?.website ? `${institute.website}` : '',
  ].filter(Boolean);
  const contactLine = contactParts.join('  |  ') || 'Official Examination Document';

  const hasLogo = fs.existsSync(LOGO_PATH);
  const headerCenterY = MARGIN_TOP + 26;

  if (hasLogo) {
    doc.save();
    doc.circle(MARGIN_X + 24, headerCenterY, 22).clip();
    doc.image(LOGO_PATH, MARGIN_X + 2, headerCenterY - 22, { width: 44, height: 44 });
    doc.restore();
    doc.circle(MARGIN_X + 24, headerCenterY, 22).strokeColor(COLORS.border).lineWidth(0.75).stroke();
  }

  const textX = hasLogo ? MARGIN_X + 58 : MARGIN_X;
  const textW = hasLogo ? CONTENT_W - 116 : CONTENT_W;

  doc.fillColor(COLORS.navy)
    .font('Helvetica-Bold')
    .fontSize(15.5)
    .text(schoolName, textX, MARGIN_TOP + 4, { width: textW, align: 'center' });

  doc.fillColor(COLORS.secondary)
    .font('Helvetica')
    .fontSize(8)
    .text(address, textX, MARGIN_TOP + 24, { width: textW, align: 'center' });

  doc.fillColor(COLORS.muted)
    .font('Helvetica')
    .fontSize(7.5)
    .text(contactLine, textX, MARGIN_TOP + 36, { width: textW, align: 'center' });

  // Ink-friendly light title strip (NO solid dark box!)
  const stripY = MARGIN_TOP + 54;
  const stripH = subtitle ? 30 : 22;
  doc.rect(MARGIN_X, stripY, CONTENT_W, stripH).fillAndStroke(COLORS.headerBg, COLORS.border);
  doc.rect(MARGIN_X, stripY, 3, stripH).fill(COLORS.navy);

  doc.fillColor(COLORS.navy)
    .font('Helvetica-Bold')
    .fontSize(11)
    .text(title, MARGIN_X + 6, stripY + 5, { width: CONTENT_W - 12, align: 'center' });

  if (subtitle) {
    doc.fillColor(COLORS.indigo)
      .font('Helvetica-Bold')
      .fontSize(8)
      .text(subtitle, MARGIN_X + 6, stripY + 18, { width: CONTENT_W - 12, align: 'center' });
  }

  return stripY + stripH + 10;
};

const drawTableHeader = (doc, y, columns, headerH = 24) => {
  doc.rect(MARGIN_X, y, CONTENT_W, headerH).fillAndStroke('#E6EAF7', COLORS.navy);
  let x = MARGIN_X;
  columns.forEach((col, i) => {
    if (i > 0) {
      doc.moveTo(x, y).lineTo(x, y + headerH).strokeColor(COLORS.border).lineWidth(0.7).stroke();
    }
    doc.fillColor(COLORS.navy)
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .text(String(col.label || '').toUpperCase(), x + 5, y + (headerH - 8.5) / 2, {
        width: col.width - 10,
        align: col.align || 'left',
        lineBreak: false,
      });
    x += col.width;
  });
  return y + headerH;
};

const drawInstructionsBox = (doc, y, instructions) => {
  const cleanText =
    String(instructions || '').trim() ||
    '1. Report to the examination hall 30 minutes before exam commencement.\n2. Carry your official printed Admit Card to the examination hall.\n3. Mobile phones and electronic gadgets are strictly prohibited.';

  doc.font('Helvetica').fontSize(7.8);
  const textH = doc.heightOfString(cleanText, { width: CONTENT_W - 22, lineGap: 2 });
  const boxH = Math.max(46, textH + 26);

  doc.rect(MARGIN_X, y, CONTENT_W, boxH).fillAndStroke(COLORS.white, COLORS.border);
  doc.rect(MARGIN_X, y, 3, boxH).fill(COLORS.indigo);

  doc.fillColor(COLORS.navy)
    .font('Helvetica-Bold')
    .fontSize(8)
    .text('IMPORTANT EXAMINATION INSTRUCTIONS', MARGIN_X + 12, y + 7);

  doc.fillColor(COLORS.secondary)
    .font('Helvetica')
    .fontSize(7.8)
    .text(cleanText, MARGIN_X + 12, y + 19, { width: CONTENT_W - 22, lineGap: 2 });

  return y + boxH;
};

const drawSignatureRow = (doc, y, { classTeacher = '', principalName = '' } = {}) => {
  const colW = CONTENT_W / 3;
  const lineY = y + 34;

  const sigs = [
    { label: 'Class Teacher', sub: classTeacher },
    { label: 'Examination In-charge', sub: '' },
    { label: 'Principal', sub: principalName },
  ];

  sigs.forEach((sig, i) => {
    const cx = MARGIN_X + i * colW;
    doc.moveTo(cx + 18, lineY).lineTo(cx + colW - 18, lineY).strokeColor(COLORS.border).lineWidth(0.8).stroke();
    doc.fillColor(COLORS.navy)
      .font('Helvetica-Bold')
      .fontSize(8.2)
      .text(sig.label, cx + 8, lineY + 5, { width: colW - 16, align: 'center' });
    if (sig.sub) {
      doc.fillColor(COLORS.muted)
        .font('Helvetica')
        .fontSize(7.2)
        .text(sig.sub, cx + 8, lineY + 16, { width: colW - 16, align: 'center' });
    }
  });

  return lineY + 30;
};

const addPageFooters = (doc, { schoolName, session }) => {
  const range = doc.bufferedPageRange();
  const total = range.count;
  for (let i = range.start; i < range.start + total; i++) {
    doc.switchToPage(i);
    const fy = PAGE_H - 26;
    doc.moveTo(MARGIN_X, fy - 4).lineTo(MARGIN_X + CONTENT_W, fy - 4).strokeColor(COLORS.borderLight).lineWidth(0.6).stroke();
    doc.fillColor(COLORS.muted)
      .font('Helvetica')
      .fontSize(7)
      .text(`${schoolName}  •  Session ${session}`, MARGIN_X, fy, { width: CONTENT_W / 2, align: 'left' });
    doc.text(`Page ${i - range.start + 1} of ${total}`, MARGIN_X + CONTENT_W / 2, fy, {
      width: CONTENT_W / 2,
      align: 'right',
    });
  }
};

/**
 * Draw metadata bar for Date Sheet
 */
const drawDateSheetMeta = (doc, y, { classLabel, session, examTypeLabel, term, generatedDate }) => {
  const boxH = 38;
  doc.rect(MARGIN_X, y, CONTENT_W, boxH).fillAndStroke(COLORS.metaBg, COLORS.border);

  const fields = [
    { label: 'CLASS & SECTION', value: classLabel, w: 0.19 },
    { label: 'ACADEMIC SESSION', value: session, w: 0.17 },
    { label: 'EXAMINATION TYPE', value: examTypeLabel, w: 0.25 },
    { label: 'EXAMINATION TERM', value: term, w: 0.22 },
    { label: 'GENERATED DATE', value: generatedDate, w: 0.17 },
  ];

  let x = MARGIN_X;
  fields.forEach((f, idx) => {
    const cw = CONTENT_W * f.w;
    if (idx > 0) {
      doc.moveTo(x, y + 6).lineTo(x, y + boxH - 6).strokeColor(COLORS.borderLight).lineWidth(0.6).stroke();
    }
    doc.fillColor(COLORS.muted)
      .font('Helvetica-Bold')
      .fontSize(6.2)
      .text(f.label, x + 7, y + 8, { width: cw - 12, lineBreak: false });
    doc.fillColor(COLORS.navy)
      .font('Helvetica-Bold')
      .fontSize(7.8)
      .text(String(f.value || '-'), x + 7, y + 18, { width: cw - 12, height: 14, ellipsis: true });
    x += cw;
  });

  return y + boxH + 12;
};

/**
 * Measures the required height of a side-by-side shift cell (handles 1 or multiple subjects).
 */
const measureShiftCellHeight = (doc, items, cellW) => {
  if (!Array.isArray(items) || items.length === 0) return 30;
  const innerW = cellW - 14;
  let totalH = 9; // top padding
  items.forEach((it, i) => {
    if (i > 0) totalH += 8; // divider gap between multiple subjects
    doc.font('Helvetica-Bold').fontSize(8.8);
    totalH += doc.heightOfString(String(it.subjectName || 'Subject'), { width: innerW }) + 3;
    totalH += 10; // timing (+ optional duration) line
  });
  totalH += 9; // bottom padding
  return Math.max(36, totalH);
};

/**
 * Draws one side-by-side shift cell (clean bold subject + muted timing, no redundant badge).
 */
const drawShiftCell = (doc, { x, y, w, h, items }) => {
  if (!Array.isArray(items) || items.length === 0) {
    doc.fillColor(COLORS.muted)
      .font('Helvetica')
      .fontSize(9)
      .text('—', x + 6, y + (h - 9) / 2, { width: w - 12, align: 'center' });
    return;
  }

  const innerW = w - 14;
  const contentH = measureShiftCellHeight(doc, items, w);
  let cy = y + Math.max(9, (h - contentH) / 2 + 9);

  items.forEach((it, i) => {
    if (i > 0) {
      doc.moveTo(x + 8, cy - 4).lineTo(x + w - 8, cy - 4).strokeColor(COLORS.borderLight).lineWidth(0.5).stroke();
      cy += 4;
    }

    // Bold Subject Name
    doc.fillColor(COLORS.navy).font('Helvetica-Bold').fontSize(8.8);
    const subjText = String(it.subjectName || 'Subject');
    const subjH = doc.heightOfString(subjText, { width: innerW });
    doc.text(subjText, x + 7, cy, { width: innerW });
    cy += subjH + 3;

    // Smaller secondary timing (+ duration when valid)
    const durSuffix = it.duration && it.duration !== '-' ? `  •  ${it.duration}` : '';
    doc.fillColor(COLORS.secondary).font('Helvetica').fontSize(7.4).text(`${it.timing}${durSuffix}`, x + 7, cy, { width: innerW });
    cy += 10;
  });
};

/**
 * Renders the side-by-side double-shift table (Date Sheet & Admit Card shared).
 */
const drawSideBySideShiftTable = (doc, { startY, groupedDateRows, shiftLabels, institute, titleContinued, subtitleContinued, bottomReserve = 64 }) => {
  const snoW = 36;
  const dateW = 78;
  const dayW = 68;
  const fixedW = snoW + dateW + dayW;
  const shiftCount = Math.max(2, shiftLabels.length);
  const shiftColW = (CONTENT_W - fixedW) / shiftCount;

  const columns = [
    { label: 'S. No.', width: snoW, align: 'center' },
    { label: 'Exam Date', width: dateW, align: 'center' },
    { label: 'Day', width: dayW, align: 'center' },
    ...shiftLabels.map((lbl) => ({ label: lbl, width: shiftColW, align: 'left' })),
  ];

  let y = drawTableHeader(doc, startY, columns, 24);

  if (groupedDateRows.length === 0) {
    doc.rect(MARGIN_X, y, CONTENT_W, 28).fillAndStroke(COLORS.white, COLORS.border);
    doc.fillColor(COLORS.muted)
      .font('Helvetica-Oblique')
      .fontSize(8.5)
      .text('No subject schedule items configured for this examination.', MARGIN_X + 12, y + 9);
    return y + 28;
  }

  groupedDateRows.forEach((group, idx) => {
    const heights = shiftLabels.map((lbl) => measureShiftCellHeight(doc, group.shifts[lbl], shiftColW));
    const rowH = Math.max(42, ...heights);

    // Multi-page break — never split a date row across pages & repeat header
    if (y + rowH > PAGE_H - bottomReserve) {
      doc.addPage();
      y = drawDocumentHeader(doc, {
        institute,
        title: titleContinued,
        subtitle: subtitleContinued,
      });
      y = drawTableHeader(doc, y, columns, 24);
    }

    const bg = idx % 2 === 0 ? COLORS.white : COLORS.rowAlt;
    doc.rect(MARGIN_X, y, CONTENT_W, rowH).fillAndStroke(bg, COLORS.border);

    let x = MARGIN_X;
    // S. No.
    doc.fillColor(COLORS.text).font('Helvetica').fontSize(8).text(String(idx + 1), x + 4, y + (rowH - 8) / 2, { width: snoW - 8, align: 'center' });
    x += snoW;

    // Exam Date
    doc.moveTo(x, y).lineTo(x, y + rowH).strokeColor(COLORS.borderLight).lineWidth(0.6).stroke();
    doc.fillColor(COLORS.navy).font('Helvetica-Bold').fontSize(7.9).text(group.date, x + 4, y + (rowH - 8) / 2, { width: dateW - 8, align: 'center' });
    x += dateW;

    // Day
    doc.moveTo(x, y).lineTo(x, y + rowH).strokeColor(COLORS.borderLight).lineWidth(0.6).stroke();
    doc.fillColor(COLORS.secondary).font('Helvetica').fontSize(7.7).text(group.day, x + 4, y + (rowH - 8) / 2, { width: dayW - 8, align: 'center' });
    x += dayW;

    // Side-by-side shift columns with clear vertical divider
    shiftLabels.forEach((lbl) => {
      doc.moveTo(x, y).lineTo(x, y + rowH).strokeColor(COLORS.border).lineWidth(0.8).stroke();
      drawShiftCell(doc, { x, y, w: shiftColW, h: rowH, items: group.shifts[lbl], shiftLabel: lbl });
      x += shiftColW;
    });

    y += rowH;
  });

  return y;
};

/**
 * Draw Student Admit Card page (pure white, ink-friendly A4 portrait)
 */
const drawSingleAdmitCard = (doc, { institute, student, photoSrc, exam, scheduleRows, groupedDateRows, shiftLabels, isDoubleShift, examTypeLabel, classTeacher, instructions }) => {
  const generatedDate = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  let y = drawDocumentHeader(doc, {
    institute,
    title: 'ADMIT CARD',
    subtitle: `${examTypeLabel}  •  SESSION ${exam?.session || '-'}`,
  });

  // Student Information Box + Exact Passport Size Photograph (35mm x 45mm = 99.2pt x 127.6pt)
  const photoW = 99.2;
  const photoH = 127.6;
  const infoW = CONTENT_W - photoW - 10;
  const infoH = photoH;

  doc.rect(MARGIN_X, y, infoW, infoH).fillAndStroke(COLORS.metaBg, COLORS.border);

  const infoRows = [
    ['Student Name', student?.fullName || '-', 'Roll Number', student?.rollNumber || '-'],
    ["Father's Name", student?.fatherName || '-', 'Admission No.', student?.admissionNumber || student?.studentId || '-'],
    ['Class & Section', formatClassAndSection(exam, student), 'Academic Session', exam?.session || '-'],
    ['Exam Type', examTypeLabel, 'Exam Term', exam?.name || examTypeLabel],
  ];

  const rowStep = infoH / infoRows.length;
  infoRows.forEach((r, idx) => {
    const ry = y + idx * rowStep;
    if (idx > 0) {
      doc.moveTo(MARGIN_X + 6, ry).lineTo(MARGIN_X + infoW - 6, ry).strokeColor(COLORS.borderLight).lineWidth(0.5).stroke();
    }
    // Left pair
    doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(6.5).text(r[0].toUpperCase(), MARGIN_X + 10, ry + 5, { width: 82 });
    doc.fillColor(COLORS.navy).font('Helvetica-Bold').fontSize(8.2).text(String(r[1]), MARGIN_X + 10, ry + 13, { width: infoW * 0.50 - 16, height: 11, ellipsis: true });
    // Vertical divider
    const midX = MARGIN_X + infoW * 0.52;
    doc.moveTo(midX, ry + 4).lineTo(midX, ry + rowStep - 4).strokeColor(COLORS.borderLight).lineWidth(0.5).stroke();
    // Right pair
    doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(6.5).text(r[2].toUpperCase(), midX + 8, ry + 5, { width: 88 });
    doc.fillColor(COLORS.navy).font('Helvetica-Bold').fontSize(8.2).text(String(r[3]), midX + 8, ry + 13, { width: infoW * 0.48 - 16, height: 11, ellipsis: true });
  });

  // Photo box (right)
  const photoX = MARGIN_X + infoW + 10;
  doc.rect(photoX, y, photoW, photoH).fillAndStroke(COLORS.white, COLORS.border);
  if (photoSrc) {
    try {
      doc.save();
      doc.rect(photoX + 2, y + 2, photoW - 4, photoH - 4).clip();
      doc.image(photoSrc, photoX + 2, y + 2, {
        cover: [photoW - 4, photoH - 4],
        align: 'center',
        valign: 'top',
      });
      doc.restore();
    } catch {
      doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.2).text('STUDENT\nPHOTOGRAPH\n(35 × 45 mm)', photoX + 6, y + 48, {
        width: photoW - 12,
        align: 'center',
      });
    }
  } else {
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.2).text('STUDENT\nPHOTOGRAPH\n(35 × 45 mm)', photoX + 6, y + 48, {
      width: photoW - 12,
      align: 'center',
    });
  }

  y += infoH + 14;

  // Examination Schedule Heading
  doc.fillColor(COLORS.navy).font('Helvetica-Bold').fontSize(8.5).text('EXAMINATION SCHEDULE', MARGIN_X, y);
  y += 13;

  if (isDoubleShift) {
    // Side-by-side Double-Shift Admit Card table (consistent with Date Sheet!)
    y = drawSideBySideShiftTable(doc, {
      startY: y,
      groupedDateRows,
      shiftLabels,
      institute,
      titleContinued: 'ADMIT CARD (CONTINUED)',
      subtitleContinued: `${student?.fullName || '-'}  •  ${examTypeLabel}`,
      bottomReserve: 135,
    });
  } else {
    // Existing Single-Shift Admit Card table
    const columns = [
      { label: 'S. No.', width: 38, align: 'center', key: 'sno' },
      { label: 'Subject', width: 185, align: 'left', key: 'subjectName' },
      { label: 'Exam Date', width: 88, align: 'center', key: 'date' },
      { label: 'Day', width: 82, align: 'center', key: 'day' },
      { label: 'Exam Timing', width: 138.28, align: 'center', key: 'timing' },
    ];

    y = drawTableHeader(doc, y, columns, 22);

    if (scheduleRows.length === 0) {
      doc.rect(MARGIN_X, y, CONTENT_W, 24).fillAndStroke(COLORS.white, COLORS.border);
      doc.fillColor(COLORS.muted).font('Helvetica-Oblique').fontSize(8).text('No examination schedule entries configured.', MARGIN_X + 10, y + 8);
      y += 24;
    } else {
      scheduleRows.forEach((row, idx) => {
        const subjectCol = columns.find((c) => c.key === 'subjectName');
        doc.font('Helvetica-Bold').fontSize(8);
        const textH = doc.heightOfString(row.subjectName, { width: subjectCol.width - 10 });
        const rowH = Math.max(20, textH + 10);

        if (y + rowH > PAGE_H - 135) {
          doc.addPage();
          y = drawDocumentHeader(doc, {
            institute,
            title: 'ADMIT CARD (CONTINUED)',
            subtitle: `${student?.fullName || '-'}  •  ${examTypeLabel}`,
          });
          y = drawTableHeader(doc, y, columns, 22);
        }

        const bg = idx % 2 === 0 ? COLORS.white : COLORS.rowAlt;
        doc.rect(MARGIN_X, y, CONTENT_W, rowH).fillAndStroke(bg, COLORS.border);

        let x = MARGIN_X;
        columns.forEach((col, cIdx) => {
          if (cIdx > 0) {
            doc.moveTo(x, y).lineTo(x, y + rowH).strokeColor(COLORS.borderLight).lineWidth(0.5).stroke();
          }
          const val = col.key === 'sno' ? String(idx + 1) : String(row[col.key] || '-');
          doc.font(col.key === 'subjectName' ? 'Helvetica-Bold' : 'Helvetica')
            .fontSize(col.key === 'subjectName' ? 8 : 7.6)
            .fillColor(COLORS.text)
            .text(val, x + 5, y + (rowH - (col.key === 'subjectName' ? textH : 8)) / 2, {
              width: col.width - 10,
              align: col.align || 'left',
            });
          x += col.width;
        });
        y += rowH;
      });
    }
  }

  y += 14;

  // Ensure instructions + signatures stay together cleanly
  if (y + 135 > PAGE_H - 36) {
    doc.addPage();
    y = MARGIN_TOP + 16;
  }

  y = drawInstructionsBox(doc, y, instructions);
  y += 18;
  drawSignatureRow(doc, y, {
    classTeacher,
    principalName: institute?.principalName || '',
  });

  doc.fillColor(COLORS.muted)
    .font('Helvetica')
    .fontSize(7)
    .text(`Generated Date: ${generatedDate}  •  This is an official computer-generated Admit Card.`, MARGIN_X, PAGE_H - 44, {
      width: CONTENT_W,
      align: 'center',
    });
};

/**
 * 1. Compile Class Date Sheet PDF Stream (A4 Portrait, multi-page safe)
 */
const compileDateSheetPdf = async (data, outStream) => {
  const institute =
    data?.institute ||
    (await InstituteSettings.findOne()
      .select('schoolName address phone email website affiliation principalName')
      .lean()) ||
    {};

  const examObj = data?.exam || data || {};
  const examTypeLabel = resolveExamTypeLabel(examObj);
  const termLabel = data?.term || examObj?.name || examTypeLabel;
  const sessionLabel = examObj?.session || '-';
  const classLabel = formatClassAndSection(examObj);
  const classTeacher = data?.classTeacher || '';
  const schoolName = String(institute?.schoolName || 'Sorabyte Public School').toUpperCase();
  const generatedDate = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const { isDoubleShift, shiftLabels, rows, groupedDateRows } = normalizeScheduleWithShifts(data?.schedule || []);

  const columns = [
    { label: 'S. No.', width: 34, align: 'center', key: 'sno' },
    { label: 'Exam Date', width: 78, align: 'center', key: 'date' },
    { label: 'Day', width: 72, align: 'center', key: 'day' },
    { label: 'Subject', width: 153.28, align: 'left', key: 'subjectName' },
    { label: 'Start Time', width: 66, align: 'center', key: 'startTime' },
    { label: 'End Time', width: 66, align: 'center', key: 'endTime' },
    { label: 'Duration', width: 62, align: 'center', key: 'duration' },
  ];

  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        layout: 'portrait',
        margin: 0,
        bufferPages: true,
        info: {
          Title: `${examTypeLabel} Date Sheet - ${classLabel}`,
          Author: schoolName,
        },
      });

      outStream.on('finish', resolve);
      outStream.on('error', reject);
      doc.on('error', reject);
      doc.pipe(outStream);

      let y = drawDocumentHeader(doc, {
        institute,
        title: 'EXAMINATION DATE SHEET',
        subtitle: examTypeLabel,
      });

      y = drawDateSheetMeta(doc, y, {
        classLabel,
        session: sessionLabel,
        examTypeLabel,
        term: termLabel,
        generatedDate,
      });

      if (isDoubleShift) {
        y = drawSideBySideShiftTable(doc, {
          startY: y,
          groupedDateRows,
          shiftLabels,
          institute,
          titleContinued: 'EXAMINATION DATE SHEET (CONTINUED)',
          subtitleContinued: `${examTypeLabel}  •  ${classLabel}`,
          bottomReserve: 64,
        });
      } else {
        y = drawTableHeader(doc, y, columns, 24);

        if (rows.length === 0) {
          doc.rect(MARGIN_X, y, CONTENT_W, 28).fillAndStroke(COLORS.white, COLORS.border);
          doc.fillColor(COLORS.muted)
            .font('Helvetica-Oblique')
            .fontSize(8.5)
            .text('No subject schedule items configured for this examination.', MARGIN_X + 12, y + 9);
          y += 28;
        } else {
          rows.forEach((row, idx) => {
            const subjectCol = columns.find((c) => c.key === 'subjectName');
            doc.font('Helvetica-Bold').fontSize(8.2);
            const textH = doc.heightOfString(row.subjectName, { width: subjectCol.width - 10 });
            const rowH = Math.max(22, textH + 10);

            if (y + rowH > PAGE_H - 64) {
              doc.addPage();
              y = drawDocumentHeader(doc, {
                institute,
                title: 'EXAMINATION DATE SHEET (CONTINUED)',
                subtitle: `${examTypeLabel}  •  ${classLabel}`,
              });
              y = drawTableHeader(doc, y, columns, 24);
            }

            const bg = idx % 2 === 0 ? COLORS.white : COLORS.rowAlt;
            doc.rect(MARGIN_X, y, CONTENT_W, rowH).fillAndStroke(bg, COLORS.border);

            let x = MARGIN_X;
            columns.forEach((col, cIdx) => {
              if (cIdx > 0) {
                doc.moveTo(x, y).lineTo(x, y + rowH).strokeColor(COLORS.borderLight).lineWidth(0.5).stroke();
              }
              const val = col.key === 'sno' ? String(idx + 1) : String(row[col.key] || '-');
              doc.font(col.key === 'subjectName' ? 'Helvetica-Bold' : 'Helvetica')
                .fontSize(col.key === 'subjectName' ? 8.2 : 7.8)
                .fillColor(COLORS.text)
                .text(val, x + 5, y + (rowH - (col.key === 'subjectName' ? textH : 8)) / 2, {
                  width: col.width - 10,
                  align: col.align || 'left',
                });
              x += col.width;
            });
            y += rowH;
          });
        }
      }

      y += 16;

      if (y + 135 > PAGE_H - 42) {
        doc.addPage();
        y = drawDocumentHeader(doc, {
          institute,
          title: 'EXAMINATION DATE SHEET',
          subtitle: `${examTypeLabel}  •  ${classLabel}`,
        });
      }

      y = drawInstructionsBox(doc, y, data?.instructions);
      y += 18;
      drawSignatureRow(doc, y, {
        classTeacher,
        principalName: institute?.principalName || '',
      });

      addPageFooters(doc, { schoolName, session: sessionLabel });
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
};

/**
 * 2. Compile Individual or Bulk Class Admit Cards PDF Stream (A4 Portrait, 1+ page per student)
 */
const compileBulkAdmitCardsPdf = async ({ examId, classId, section, studentId }, outStream) => {
  const exam = await Exam.findById(examId)
    .populate({
      path: 'class',
      select: 'name section teacher',
      populate: { path: 'teacher', select: 'firstName lastName' },
    })
    .populate('schedule.subject', 'name type')
    .lean();

  if (!exam) throw new Error('Exam not found');

  const institute =
    (await InstituteSettings.findOne()
      .select('schoolName address phone email website affiliation principalName')
      .lean()) || {};

  const targetClassId = classId || exam.class?._id;
  let studentQuery;
  if (studentId) {
    // Individual admit card lookup: match exact student ID scoped to this exam's class
    studentQuery = { _id: studentId, class: targetClassId };
  } else {
    studentQuery = { class: targetClassId, status: 'Active' };
    if (section) studentQuery.section = new RegExp(`^${String(section).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  }

  const students = await Student.find(studentQuery)
    .sort({ rollNumber: 1, fullName: 1 })
    .lean();

  if (!students || students.length === 0) {
    throw new Error('No active students found for Admit Card generation');
  }

  // Pre-fetch student portrait buffers in parallel (safe bounded batch)
  const photoBuffers = await Promise.all(students.map((st) => resolveStudentPhotoBuffer(st)));

  const examTypeLabel = resolveExamTypeLabel(exam);
  const classTeacher = exam.class?.teacher
    ? `${exam.class.teacher.firstName || ''} ${exam.class.teacher.lastName || ''}`.trim()
    : '';
  const { isDoubleShift, shiftLabels, rows: scheduleRows, groupedDateRows } = normalizeScheduleWithShifts(exam.schedule || []);
  const schoolName = String(institute?.schoolName || 'Sorabyte Public School').toUpperCase();

  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        layout: 'portrait',
        margin: 0,
        bufferPages: true,
        info: {
          Title: `${examTypeLabel} Admit Cards`,
          Author: schoolName,
        },
      });

      outStream.on('finish', resolve);
      outStream.on('error', reject);
      doc.on('error', reject);
      doc.pipe(outStream);

      students.forEach((student, idx) => {
        if (idx > 0) doc.addPage();
        drawSingleAdmitCard(doc, {
          institute,
          student,
          photoSrc: photoBuffers[idx],
          exam,
          scheduleRows,
          groupedDateRows,
          shiftLabels,
          isDoubleShift,
          examTypeLabel,
          classTeacher,
          instructions: exam.instructions,
        });
      });

      addPageFooters(doc, { schoolName, session: exam.session || '-' });
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
};

module.exports = {
  compileDateSheetPdf,
  compileBulkAdmitCardsPdf,
  resolveExamTypeLabel,
  normalizeScheduleWithShifts,
};
