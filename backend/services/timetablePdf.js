const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');

// ── Sorabyte ERP Navy-Indigo Print Palette (Always White Background) ──
const COLORS = {
  navy: '#1B1F45',
  indigo: '#5159C9',
  lavender: '#E9EAFE',
  lavenderDark: '#D5D9FC',
  surface: '#F5F6FC',
  emptyCell: '#FAFBFD',
  white: '#FFFFFF',
  border: '#C9D0E8',
  borderLight: '#DDE2F2',
  textPrimary: '#1B1F45',
  textSecondary: '#4A5378',
  textMuted: '#757FA3',
  badgeTheoryBg: '#EEF0FE',
  badgeTheoryText: '#3A43A8',
  badgeTheoryBorder: '#CFD4FA',
  badgeLabBg: '#E6F4F1',
  badgeLabText: '#145E51',
  badgeLabBorder: '#B4DDD5',
  badgeProjectBg: '#F4ECFE',
  badgeProjectText: '#6A32A8',
  badgeProjectBorder: '#D9C2F6',
  badgeExtraBg: '#FFF4E5',
  badgeExtraText: '#9A5812',
  badgeExtraBorder: '#F0CFA0',
};

const FULL_DAY_ORDER = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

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

const normalizeTimeRange = (slot) => {
  const s = (slot?.startTime || '').trim();
  const e = (slot?.endTime || '').trim();
  if (!s && !e) return '';
  if (s && e) return `${s} – ${e}`;
  return s || e;
};

const compactTimeRange = (rangeStr) =>
  String(rangeStr || '')
    .replace(/:00/g, ':00')
    .replace(/\s*AM\s*–\s*(\d)/gi, ' AM – $1')
    .replace(/\s*PM\s*–\s*(\d)/gi, ' PM – $1')
    .trim();

const ordinal = (n) => {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1: return `${n}st`;
    case 2: return `${n}nd`;
    case 3: return `${n}rd`;
    default: return `${n}th`;
  }
};

const isBreakSlot = (slot) => String(slot?.type || '').toLowerCase() === 'break';

const isExtraSlot = (slot) => {
  const type = String(slot?.type || '').toLowerCase();
  const label = String(slot?.label || '').toLowerCase();
  return type === 'extra' || label.includes('extra class') || label === 'extra';
};

const getSubjectLabel = (slot) => {
  if (!slot) return '';
  if (isBreakSlot(slot)) return slot.label || 'Break';
  if (slot.subject && typeof slot.subject === 'object') {
    const name = slot.subject.name || '';
    const code = slot.subject.code ? ` (${slot.subject.code})` : '';
    return `${name}${code}`.trim() || slot.label || 'Subject';
  }
  if (typeof slot.subject === 'string' && slot.subject.trim()) return slot.subject.trim();
  return slot.label || slot.type || 'Subject';
};

const getTeacherLabel = (slot) => {
  if (!slot || isBreakSlot(slot)) return '';
  if (slot.teacher && typeof slot.teacher === 'object') {
    if (slot.teacher.firstName || slot.teacher.lastName) {
      return `${slot.teacher.firstName || ''} ${slot.teacher.lastName || ''}`.trim();
    }
    return slot.teacher.name || '';
  }
  return typeof slot.teacher === 'string' ? slot.teacher.trim() : '';
};

const getDisplayType = (slot) => {
  if (!slot) return '';
  if (isBreakSlot(slot)) return 'BREAK';
  if (isExtraSlot(slot)) return 'EXTRA';
  const raw = String(slot.type || 'Theory').trim().toUpperCase();
  if (raw === 'LAB') return 'PRACTICAL';
  if (raw === 'PROJECT') return 'ACTIVITY';
  return raw;
};

const getBadgePalette = (displayType) => {
  if (displayType === 'PRACTICAL') {
    return { bg: COLORS.badgeLabBg, text: COLORS.badgeLabText, border: COLORS.badgeLabBorder };
  }
  if (displayType === 'ACTIVITY') {
    return { bg: COLORS.badgeProjectBg, text: COLORS.badgeProjectText, border: COLORS.badgeProjectBorder };
  }
  if (displayType === 'EXTRA') {
    return { bg: COLORS.badgeExtraBg, text: COLORS.badgeExtraText, border: COLORS.badgeExtraBorder };
  }
  return { bg: COLORS.badgeTheoryBg, text: COLORS.badgeTheoryText, border: COLORS.badgeTheoryBorder };
};

const pickMostCommon = (values) => {
  const counts = new Map();
  values.filter(Boolean).forEach((v) => counts.set(v, (counts.get(v) || 0) + 1));
  let best = '';
  let bestCount = 0;
  counts.forEach((c, v) => {
    if (c > bestCount) {
      best = v;
      bestCount = c;
    }
  });
  return best;
};

/**
 * Transforms weeklySchedule into a unified matrix model with smart Break merging.
 */
function buildMatrixModel(weeklySchedule = [], workingDays = []) {
  const scheduleByDay = new Map();
  (weeklySchedule || []).forEach((d) => {
    if (!d || !d.day) return;
    const sortedSlots = [...(d.slots || [])].sort((a, b) => {
      const ma = parseTimeToMinutes(a?.startTime);
      const mb = parseTimeToMinutes(b?.startTime);
      if (ma === null && mb === null) return 0;
      if (ma === null) return 1;
      if (mb === null) return -1;
      return ma - mb;
    });
    scheduleByDay.set(d.day, sortedSlots);
  });

  // Determine which weekday rows to render (include Saturday ONLY if configured or has slots)
  const configuredSet = new Set(Array.isArray(workingDays) && workingDays.length > 0 ? workingDays : []);
  const orderedDays = FULL_DAY_ORDER.filter((day) => {
    const slots = scheduleByDay.get(day) || [];
    if (day === 'Sunday') return slots.length > 0;
    if (day === 'Saturday') return configuredSet.has('Saturday') || slots.length > 0;
    if (configuredSet.size > 0) return configuredSet.has(day) || slots.length > 0;
    return true; // Mon–Fri default
  });

  const rows = orderedDays.map((day) => {
    const slots = scheduleByDay.get(day) || [];
    const regularSlots = [];
    const extraSlots = [];
    slots.forEach((s) => {
      if (isExtraSlot(s)) extraSlots.push(s);
      else regularSlots.push(s);
    });
    return { day, slots, regularSlots, extraSlots };
  });

  const activeRows = rows.filter((r) => r.regularSlots.length > 0);
  const hasExtraColumn = rows.some((r) => r.extraSlots.length > 0);

  // Detect whether ALL active days share a single common Break at the exact same slot index & timing
  let commonBreak = null;
  if (activeRows.length > 0) {
    const breakInfos = activeRows.map((r) => {
      const indices = [];
      r.regularSlots.forEach((s, idx) => {
        if (isBreakSlot(s)) indices.push({ idx, range: normalizeTimeRange(s), label: s.label || 'BREAK' });
      });
      return indices;
    });

    const allHaveExactlyOneBreak = breakInfos.every((arr) => arr.length === 1);
    if (allHaveExactlyOneBreak) {
      const first = breakInfos[0][0];
      const samePosAndTime = breakInfos.every(
        (arr) => arr[0].idx === first.idx && arr[0].range === first.range
      );
      if (samePosAndTime) {
        commonBreak = {
          index: first.idx,
          range: first.range,
          label: first.label || 'BREAK',
        };
      }
    }
  }

  // Build dynamic column definitions
  const columns = [];
  if (commonBreak) {
    const beforeCount = commonBreak.index;
    const afterMax = Math.max(
      0,
      ...activeRows.map((r) => Math.max(0, r.regularSlots.length - commonBreak.index - 1))
    );

    let periodCounter = 0;
    for (let i = 0; i < beforeCount; i++) {
      periodCounter += 1;
      const times = activeRows.map((r) => normalizeTimeRange(r.regularSlots[i])).filter(Boolean);
      columns.push({
        kind: 'period',
        label: `${ordinal(periodCounter)} Period`,
        time: pickMostCommon(times),
        slotIndex: i,
      });
    }

    columns.push({
      kind: 'break',
      merged: true,
      label: 'BREAK',
      time: commonBreak.range,
      slotIndex: commonBreak.index,
    });

    for (let j = 0; j < afterMax; j++) {
      periodCounter += 1;
      const actualIdx = commonBreak.index + 1 + j;
      const times = activeRows.map((r) => normalizeTimeRange(r.regularSlots[actualIdx])).filter(Boolean);
      columns.push({
        kind: 'period',
        label: `${ordinal(periodCounter)} Period`,
        time: pickMostCommon(times),
        slotIndex: actualIdx,
      });
    }
  } else {
    // Mixed / no break / multiple different breaks -> chronological column alignment without incorrect merge
    const maxLen = Math.max(1, ...activeRows.map((r) => r.regularSlots.length));
    let nonBreakNum = 0;
    for (let i = 0; i < maxLen; i++) {
      const colSlots = activeRows.map((r) => r.regularSlots[i]).filter(Boolean);
      const allBreak = colSlots.length > 0 && colSlots.every((s) => isBreakSlot(s));
      const times = colSlots.map((s) => normalizeTimeRange(s)).filter(Boolean);
      const nonBreakTimes = colSlots.filter((s) => !isBreakSlot(s)).map((s) => normalizeTimeRange(s)).filter(Boolean);
      const uniqueNonBreakTimes = new Set(nonBreakTimes);
      if (allBreak) {
        columns.push({
          kind: 'break',
          merged: false,
          label: 'BREAK',
          time: pickMostCommon(times),
          slotIndex: i,
        });
      } else {
        nonBreakNum += 1;
        columns.push({
          kind: 'period',
          label: `${ordinal(nonBreakNum)} Period`,
          time: uniqueNonBreakTimes.size === 1 ? [...uniqueNonBreakTimes][0] : uniqueNonBreakTimes.size > 1 ? 'Variable' : pickMostCommon(times),
          slotIndex: i,
        });
      }
    }
  }

  if (hasExtraColumn) {
    const extraTimes = rows.flatMap((r) => r.extraSlots.map((s) => normalizeTimeRange(s))).filter(Boolean);
    columns.push({
      kind: 'extra',
      label: 'EXTRA CLASS',
      time: pickMostCommon(extraTimes),
    });
  }

  return {
    rows,
    columns,
    hasMergedBreak: Boolean(commonBreak),
    hasExtraColumn,
  };
}

/**
 * Splits columns cleanly across pages if there are too many periods for 1 A4 Landscape sheet.
 */
function paginateColumns(columns, maxColsPerPage = 10) {
  if (columns.length <= maxColsPerPage) return [columns];
  const chunks = [];
  for (let i = 0; i < columns.length; i += maxColsPerPage) {
    chunks.push(columns.slice(i, i + maxColsPerPage));
  }
  return chunks;
}

/**
 * Draws centered, auto-shrinking subject + optional teacher + subtle type badge inside a cell.
 */
function drawTimetableCell(doc, x, y, w, h, slot, isBreakCol = false) {
  if (!slot) {
    doc.rect(x, y, w, h).fill(COLORS.emptyCell);
    doc
      .fillColor(COLORS.textMuted)
      .font('Helvetica')
      .fontSize(7.5)
      .text('—', x, y + h / 2 - 4, { width: w, align: 'center', lineBreak: false });
    return;
  }

  const breakSlot = isBreakSlot(slot) || isBreakCol;
  if (breakSlot) {
    doc.rect(x, y, w, h).fill(COLORS.lavender);
    const label = (slot.label || 'BREAK').toUpperCase();
    const range = normalizeTimeRange(slot);
    doc
      .fillColor(COLORS.navy)
      .font('Helvetica-Bold')
      .fontSize(w < 54 ? 6.5 : 7.5)
      .text(label, x + 3, y + h / 2 - (range ? 9 : 4), { width: w - 6, align: 'center' });
    if (range) {
      doc
        .fillColor(COLORS.textSecondary)
        .font('Helvetica')
        .fontSize(5.8)
        .text(compactTimeRange(range), x + 2, y + h / 2 + 2, { width: w - 4, align: 'center' });
    }
    return;
  }

  const displayType = getDisplayType(slot);
  const badge = getBadgePalette(displayType);
  const subjectText = getSubjectLabel(slot).toUpperCase();
  const teacherText = getTeacherLabel(slot);
  const padX = 4;
  const innerW = Math.max(20, w - padX * 2);

  // Clean white cell fill (extra / practical gets ultra-subtle tint)
  const cellBg =
    displayType === 'EXTRA'
      ? '#FFFBF4'
      : displayType === 'PRACTICAL'
      ? '#F7FCFB'
      : COLORS.white;
  doc.rect(x, y, w, h).fill(cellBg);

  // Top subtle accent bar for non-theory cells
  if (displayType === 'PRACTICAL' || displayType === 'ACTIVITY' || displayType === 'EXTRA') {
    doc.rect(x, y, w, 2.2).fill(badge.text);
  }

  // Choose optimal subject font size so long names never overflow
  doc.font('Helvetica-Bold');
  let subjSize = w < 62 ? 6.6 : 7.8;
  while (subjSize > 5.2 && doc.heightOfString(subjectText, { width: innerW, lineGap: 0.3 }) > h * 0.42) {
    subjSize -= 0.4;
    doc.fontSize(subjSize);
  }
  doc.fontSize(subjSize);
  const subjHeight = doc.heightOfString(subjectText, { width: innerW, align: 'center', lineGap: 0.3 });

  // Measure optional teacher & badge
  const teacherSize = Math.min(6.2, Math.max(5.0, subjSize - 1.3));
  doc.font('Helvetica').fontSize(teacherSize);
  const teacherHeight = teacherText ? Math.min(9.5, doc.heightOfString(teacherText, { width: innerW })) : 0;

  const showBadge = h >= 36 && Boolean(displayType);
  const badgeH = showBadge ? 9 : 0;
  const gap1 = teacherText ? 1.5 : 0;
  const gap2 = showBadge ? 2 : 0;
  const totalContentH = subjHeight + gap1 + teacherHeight + gap2 + badgeH;

  let curY = y + Math.max(3, (h - totalContentH) / 2);

  // Subject Name
  doc
    .fillColor(COLORS.textPrimary)
    .font('Helvetica-Bold')
    .fontSize(subjSize)
    .text(subjectText, x + padX, curY, {
      width: innerW,
      align: 'center',
      lineGap: 0.3,
      ellipsis: true,
    });
  curY += subjHeight + gap1;

  // Teacher Name (secondary)
  if (teacherText) {
    doc
      .fillColor(COLORS.textSecondary)
      .font('Helvetica')
      .fontSize(teacherSize)
      .text(teacherText, x + padX, curY, {
        width: innerW,
        align: 'center',
        lineBreak: false,
        ellipsis: true,
      });
    curY += teacherHeight + gap2;
  }

  // Subtle Type Badge
  if (showBadge) {
    doc.font('Helvetica-Bold').fontSize(5.0);
    const pillW = Math.min(innerW - 2, Math.max(28, doc.widthOfString(displayType) + 10));
    const pillX = x + (w - pillW) / 2;
    doc
      .roundedRect(pillX, curY, pillW, badgeH, 3)
      .fillAndStroke(badge.bg, badge.border);
    doc
      .fillColor(badge.text)
      .text(displayType, pillX, curY + 2.4, {
        width: pillW,
        align: 'center',
        lineBreak: false,
      });
  }
}

/**
 * Generates the official A4 Landscape Weekly Timetable Matrix PDF.
 */
function renderTimetableMatrixPDF(timetable, options = {}, outStream) {
  const {
    settings = {},
    workingDays = [],
    preparedBy = 'Academic Coordinator',
    logoPath = path.join(__dirname, '../assets/schoollogo.png'),
  } = options;

  const PAGE_W = 841.89;
  const PAGE_H = 595.28;
  const MARGIN_X = 28;
  const CONTENT_W = PAGE_W - MARGIN_X * 2; // 785.89

  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margin: 0,
    bufferPages: true,
    info: {
      Title: `Weekly Timetable - ${timetable?.class?.name || 'Class'}`,
      Author: settings?.schoolName || 'Sorabyte Public School',
      Subject: 'Official Weekly Academic Timetable',
    },
  });

  if (outStream) {
    doc.pipe(outStream);
  }

  const schoolName = (settings?.schoolName || 'Sorabyte Public School').toUpperCase();
  const address = settings?.address || 'Your School Campus, City, State';
  const phone = settings?.phone || '';
  const email = settings?.email || '';
  const principalName = settings?.principalName || '';

  const classObj = timetable?.class && typeof timetable.class === 'object' ? timetable.class : {};
  const className = classObj?.name || (typeof timetable?.class === 'string' ? timetable.class : 'N/A');
  const sectionLabel = classObj?.section ? ` · Sec ${classObj.section}` : '';
  const classTeacherName =
    classObj?.teacher && typeof classObj.teacher === 'object'
      ? `${classObj.teacher.firstName || ''} ${classObj.teacher.lastName || ''}`.trim()
      : '';
  const sessionLabel = timetable?.academicYear || new Date().getFullYear().toString();
  const termLabel = timetable?.semester || 'Annual Term';
  const generatedDate = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const hasLogo = logoPath && fs.existsSync(logoPath);

  const drawPageChrome = () => {
    // Always pure white print-safe background
    doc.rect(0, 0, PAGE_W, PAGE_H).fill(COLORS.white);

    // Top Navy-Indigo Split Accent Bar
    doc.rect(MARGIN_X, 16, CONTENT_W * 0.72, 4).fill(COLORS.navy);
    doc.rect(MARGIN_X + CONTENT_W * 0.72, 16, CONTENT_W * 0.28, 4).fill(COLORS.indigo);

    // School Logo (left)
    if (hasLogo) {
      doc.save();
      doc.circle(MARGIN_X + 24, 52, 22).clip();
      doc.image(logoPath, MARGIN_X + 2, 30, { width: 44, height: 44 });
      doc.restore();
      doc.circle(MARGIN_X + 24, 52, 22).strokeColor(COLORS.border).lineWidth(0.8).stroke();
    }

    // Centered School Title Block
    doc
      .fillColor(COLORS.navy)
      .font('Helvetica-Bold')
      .fontSize(17.5)
      .text(schoolName, MARGIN_X, 30, { width: CONTENT_W, align: 'center', lineBreak: false });

    doc
      .fillColor(COLORS.indigo)
      .font('Helvetica-Oblique')
      .fontSize(8.5)
      .text('Quality Education for a Brighter Future', MARGIN_X, 51, {
        width: CONTENT_W,
        align: 'center',
        lineBreak: false,
      });

    doc
      .fillColor(COLORS.textSecondary)
      .font('Helvetica')
      .fontSize(7.6)
      .text([phone, email, address].filter(Boolean).join('   |   '), MARGIN_X, 64, {
        width: CONTENT_W,
        align: 'center',
        lineBreak: false,
      });

    // Document Title Banner
    doc.roundedRect(MARGIN_X, 82, CONTENT_W, 25, 6).fill(COLORS.navy);
    doc
      .fillColor(COLORS.white)
      .font('Helvetica-Bold')
      .fontSize(10.5)
      .text('OFFICIAL WEEKLY ACADEMIC TIMETABLE', MARGIN_X, 89.5, {
        width: CONTENT_W,
        align: 'center',
        lineBreak: false,
      });

    // Metadata Strip
    const metaY = 113;
    const metaH = 25;
    doc.roundedRect(MARGIN_X, metaY, CONTENT_W, metaH, 5).fillAndStroke(COLORS.surface, COLORS.borderLight);

    const metaItems = [
      { label: 'CLASS & SECTION', value: `${className}${sectionLabel}` },
      { label: 'ACADEMIC SESSION', value: sessionLabel },
      { label: 'ACADEMIC TERM', value: termLabel },
      { label: 'CLASS TEACHER', value: classTeacherName || '—' },
      { label: 'GENERATED DATE', value: generatedDate },
    ];
    const metaW = CONTENT_W / metaItems.length;
    metaItems.forEach((item, idx) => {
      const mx = MARGIN_X + idx * metaW;
      if (idx > 0) {
        doc
          .moveTo(mx, metaY + 5)
          .lineTo(mx, metaY + metaH - 5)
          .strokeColor(COLORS.border)
          .lineWidth(0.6)
          .stroke();
      }
      doc
        .fillColor(COLORS.textMuted)
        .font('Helvetica-Bold')
        .fontSize(5.8)
        .text(item.label, mx + 8, metaY + 4.5, { width: metaW - 16, lineBreak: false });
      doc
        .fillColor(COLORS.textPrimary)
        .font('Helvetica-Bold')
        .fontSize(8.1)
        .text(item.value, mx + 8, metaY + 12.5, {
          width: metaW - 16,
          lineBreak: false,
          ellipsis: true,
        });
    });
  };

  const matrix = buildMatrixModel(timetable?.weeklySchedule || [], workingDays);
  const columnChunks = paginateColumns(matrix.columns, 10);

  columnChunks.forEach((cols, chunkIdx) => {
    if (chunkIdx > 0) doc.addPage();
    drawPageChrome();

    const tableX = MARGIN_X;
    const tableY = 148;
    const tableW = CONTENT_W;
    const headerH = 40;
    const dayColW = 78;

    const availRowsH = 336;
    const rowCount = Math.max(1, matrix.rows.length);
    const rowH = Math.min(58, Math.max(40, availRowsH / rowCount));
    const tableH = headerH + rowH * rowCount;

    // Compute dynamic column widths
    const remainingW = tableW - dayColW;
    const mergedBreakCount = cols.filter((c) => c.kind === 'break' && c.merged).length;
    const mergedBreakW = 30;
    const nonMergedCols = cols.filter((c) => !(c.kind === 'break' && c.merged));
    const flexColW =
      nonMergedCols.length > 0
        ? (remainingW - mergedBreakCount * mergedBreakW) / nonMergedCols.length
        : remainingW;

    const colLayouts = [];
    let cursorX = tableX + dayColW;
    cols.forEach((col) => {
      const w = col.kind === 'break' && col.merged ? mergedBreakW : flexColW;
      colLayouts.push({ col, x: cursorX, w });
      cursorX += w;
    });

    // ── Outer rounded container background + clipping ──
    doc.save();
    doc.roundedRect(tableX, tableY, tableW, tableH, 8).clip();

    // Header Row Background
    doc.rect(tableX, tableY, tableW, headerH).fill(COLORS.navy);

    // DAYS header cell
    doc
      .fillColor(COLORS.white)
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .text('DAYS', tableX, tableY + 15.5, { width: dayColW, align: 'center', lineBreak: false });

    // Column Header Cells
    colLayouts.forEach(({ col, x, w }) => {
      // Divider between headers (PDFKit opacity API instead of CSS rgba)
      doc
        .save()
        .moveTo(x, tableY)
        .lineTo(x, tableY + headerH)
        .strokeColor(COLORS.white)
        .strokeOpacity(0.18)
        .lineWidth(0.7)
        .stroke()
        .restore();

      if (col.kind === 'break' && col.merged) {
        doc.rect(x, tableY, w, headerH).fill(COLORS.indigo);
        doc
          .fillColor(COLORS.white)
          .font('Helvetica-Bold')
          .fontSize(6.2)
          .text('BRK', x, tableY + 16, { width: w, align: 'center', lineBreak: false });
      } else if (col.kind === 'extra') {
        doc.rect(x, tableY, w, headerH).fill('#2B3166');
        doc
          .fillColor(COLORS.white)
          .font('Helvetica-Bold')
          .fontSize(w < 68 ? 6.6 : 7.4)
          .text(col.label, x + 2, tableY + (col.time ? 10 : 16), {
            width: w - 4,
            align: 'center',
          });
        if (col.time) {
          doc
            .fillColor(COLORS.lavender)
            .font('Helvetica')
            .fontSize(5.7)
            .text(compactTimeRange(col.time), x + 2, tableY + 24, {
              width: w - 4,
              align: 'center',
              lineBreak: false,
            });
        }
      } else {
        doc
          .fillColor(COLORS.white)
          .font('Helvetica-Bold')
          .fontSize(w < 66 ? 6.8 : 7.8)
          .text(col.label, x + 2, tableY + (col.time ? 10 : 16), {
            width: w - 4,
            align: 'center',
            lineBreak: false,
          });
        if (col.time) {
          doc
            .fillColor(COLORS.lavender)
            .font('Helvetica')
            .fontSize(5.8)
            .text(col.time, x + 2, tableY + 23.5, {
              width: w - 4,
              align: 'center',
              lineBreak: false,
            });
        }
      }
    });

    // ── Weekday Rows ──
    matrix.rows.forEach((row, rIdx) => {
      const ry = tableY + headerH + rIdx * rowH;

      // Day Header Cell (Deep Navy column)
      doc.rect(tableX, ry, dayColW, rowH).fill(rIdx % 2 === 0 ? COLORS.navy : '#232856');
      doc
        .fillColor(COLORS.white)
        .font('Helvetica-Bold')
        .fontSize(8.8)
        .text(row.day.toUpperCase(), tableX + 4, ry + rowH / 2 - 4.5, {
          width: dayColW - 8,
          align: 'center',
          lineBreak: false,
        });

      // Row divider on day header
      if (rIdx > 0) {
        doc
          .save()
          .moveTo(tableX, ry)
          .lineTo(tableX + dayColW, ry)
          .strokeColor(COLORS.white)
          .strokeOpacity(0.18)
          .lineWidth(0.7)
          .stroke()
          .restore();
      }

      // If this day has NO classes scheduled at all (handle merged break cleanly by splitting around it)
      if (row.slots.length === 0) {
        const mergedBreakEntry = colLayouts.find((c) => c.col.kind === 'break' && c.col.merged);
        if (mergedBreakEntry) {
          const leftW = mergedBreakEntry.x - (tableX + dayColW);
          if (leftW > 0) {
            doc.rect(tableX + dayColW, ry, leftW, rowH).fill(COLORS.emptyCell);
            doc
              .fillColor(COLORS.textMuted)
              .font('Helvetica-Oblique')
              .fontSize(7.5)
              .text('No classes scheduled', tableX + dayColW, ry + rowH / 2 - 4, {
                width: leftW,
                align: 'center',
                lineBreak: false,
              });
          }
          const rightX = mergedBreakEntry.x + mergedBreakEntry.w;
          const rightW = tableX + tableW - rightX;
          if (rightW > 0) {
            doc.rect(rightX, ry, rightW, rowH).fill(COLORS.emptyCell);
          }
        } else {
          doc.rect(tableX + dayColW, ry, remainingW, rowH).fill(COLORS.emptyCell);
          doc
            .fillColor(COLORS.textMuted)
            .font('Helvetica-Oblique')
            .fontSize(8)
            .text('No classes scheduled', tableX + dayColW, ry + rowH / 2 - 4, {
              width: remainingW,
              align: 'center',
              lineBreak: false,
            });
        }
        return;
      }

      // Render cells for this weekday
      colLayouts.forEach(({ col, x, w }) => {
        if (col.kind === 'break' && col.merged) {
          // Drawn as one unified merged column right after the row loop!
          return;
        }
        if (col.kind === 'extra') {
          const extraSlot = row.extraSlots[0] || null;
          drawTimetableCell(doc, x, ry, w, rowH, extraSlot, false);
        } else {
          const slot = row.regularSlots[col.slotIndex] || null;
          drawTimetableCell(doc, x, ry, w, rowH, slot, col.kind === 'break');
        }
      });
    });

    // ── Grid Lines (skip crossing inside merged BREAK column!) ──
    const gridTop = tableY + headerH;
    const gridBottom = tableY + tableH;

    // Horizontal inner grid lines per row
    for (let rIdx = 1; rIdx < rowCount; rIdx++) {
      const ly = gridTop + rIdx * rowH;
      const mergedBreak = colLayouts.find((c) => c.col.kind === 'break' && c.col.merged);
      if (mergedBreak) {
        doc
          .moveTo(tableX + dayColW, ly)
          .lineTo(mergedBreak.x, ly)
          .strokeColor(COLORS.border)
          .lineWidth(0.6)
          .stroke();
        doc
          .moveTo(mergedBreak.x + mergedBreak.w, ly)
          .lineTo(tableX + tableW, ly)
          .strokeColor(COLORS.border)
          .lineWidth(0.6)
          .stroke();
      } else {
        doc
          .moveTo(tableX + dayColW, ly)
          .lineTo(tableX + tableW, ly)
          .strokeColor(COLORS.border)
          .lineWidth(0.6)
          .stroke();
      }
    }

    // Vertical inner grid lines (skip drawing across empty "No classes scheduled" rows!)
    colLayouts.forEach(({ x }) => {
      matrix.rows.forEach((row, rIdx) => {
        if (row.slots.length === 0) return;
        const ry = gridTop + rIdx * rowH;
        doc
          .moveTo(x, ry)
          .lineTo(x, ry + rowH)
          .strokeColor(COLORS.border)
          .lineWidth(0.6)
          .stroke();
      });
    });

    // ── Draw Continuous Vertically Merged BREAK Column(s) ──
    colLayouts.forEach(({ col, x, w }) => {
      if (!(col.kind === 'break' && col.merged)) return;
      const bodyH = tableH - headerH;
      doc.rect(x, gridTop, w, bodyH).fill(COLORS.lavender);

      // Left & right accent borders
      doc
        .moveTo(x, gridTop)
        .lineTo(x, gridBottom)
        .strokeColor(COLORS.indigo)
        .lineWidth(0.8)
        .stroke();
      doc
        .moveTo(x + w, gridTop)
        .lineTo(x + w, gridBottom)
        .strokeColor(COLORS.indigo)
        .lineWidth(0.8)
        .stroke();

      // Rotated vertical BREAK label centered across all weekday rows
      const cx = x + w / 2;
      const cy = gridTop + bodyH / 2;
      doc.save();
      doc.translate(cx, cy);
      doc.rotate(-90);
      const breakText = col.time ? `BREAK   •   ${col.time}` : 'B  R  E  A  K';
      doc
        .fillColor(COLORS.navy)
        .font('Helvetica-Bold')
        .fontSize(col.time ? 8.2 : 10)
        .text(breakText, -bodyH / 2 + 8, -4.5, {
          width: bodyH - 16,
          align: 'center',
          lineBreak: false,
        });
      doc.restore();
    });

    doc.restore(); // End rounded clip

    // Crisp outer rounded frame
    doc
      .roundedRect(tableX, tableY, tableW, tableH, 8)
      .strokeColor(COLORS.navy)
      .lineWidth(1.2)
      .stroke();

    // ── Legend Strip ──
    const legendY = tableY + tableH + 10;
    const legendItems = [
      { label: 'THEORY', bg: COLORS.badgeTheoryBg, border: COLORS.badgeTheoryBorder, text: COLORS.badgeTheoryText },
      { label: 'PRACTICAL', bg: COLORS.badgeLabBg, border: COLORS.badgeLabBorder, text: COLORS.badgeLabText },
      { label: 'ACTIVITY', bg: COLORS.badgeProjectBg, border: COLORS.badgeProjectBorder, text: COLORS.badgeProjectText },
      { label: 'BREAK', bg: COLORS.lavender, border: COLORS.indigo, text: COLORS.navy },
    ];
    if (matrix.hasExtraColumn) {
      legendItems.push({
        label: 'EXTRA CLASS',
        bg: COLORS.badgeExtraBg,
        border: COLORS.badgeExtraBorder,
        text: COLORS.badgeExtraText,
      });
    }

    let lx = MARGIN_X;
    legendItems.forEach((item) => {
      doc.roundedRect(lx, legendY, 12, 8.5, 2).fillAndStroke(item.bg, item.border);
      doc
        .fillColor(COLORS.textSecondary)
        .font('Helvetica-Bold')
        .fontSize(6.5)
        .text(item.label, lx + 16, legendY + 1.2, { lineBreak: false });
      lx += doc.widthOfString(item.label) + 32;
    });

    // Subtle right note when break timings vary
    if (!matrix.hasMergedBreak && matrix.rows.some((r) => r.regularSlots.some((s) => isBreakSlot(s)))) {
      doc
        .fillColor(COLORS.textMuted)
        .font('Helvetica-Oblique')
        .fontSize(6.5)
        .text('Note: Break timings differ by day and are displayed per cell.', MARGIN_X, legendY + 1, {
          width: CONTENT_W,
          align: 'right',
          lineBreak: false,
        });
    }

    // ── Signature Row ──
    const sigY = PAGE_H - 64;
    const sigSlots = [
      { role: 'Prepared By', name: preparedBy },
      { role: 'Class Teacher', name: classTeacherName || '' },
      { role: 'Principal', name: principalName || '' },
    ];
    const sigSpan = 165;
    const sigPositions = [
      MARGIN_X + 20,
      MARGIN_X + (CONTENT_W - sigSpan) / 2,
      MARGIN_X + CONTENT_W - sigSpan - 20,
    ];
    sigSlots.forEach((sig, i) => {
      const sx = sigPositions[i];
      doc
        .moveTo(sx, sigY + 16)
        .lineTo(sx + sigSpan, sigY + 16)
        .strokeColor(COLORS.border)
        .lineWidth(0.8)
        .stroke();
      doc
        .fillColor(COLORS.navy)
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .text(sig.role.toUpperCase(), sx, sigY + 20, { width: sigSpan, align: 'center', lineBreak: false });
      if (sig.name) {
        doc
          .fillColor(COLORS.textMuted)
          .font('Helvetica')
          .fontSize(6.8)
          .text(sig.name, sx, sigY + 29, { width: sigSpan, align: 'center', lineBreak: false });
      }
    });
  });

  // ── Page Numbering & Bottom Footer Strip across ALL buffered pages ──
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const fy = PAGE_H - 24;
    doc
      .moveTo(MARGIN_X, fy - 4)
      .lineTo(MARGIN_X + CONTENT_W, fy - 4)
      .strokeColor(COLORS.borderLight)
      .lineWidth(0.6)
      .stroke();
    doc
      .fillColor(COLORS.textMuted)
      .font('Helvetica')
      .fontSize(6.6)
      .text(`${settings?.schoolName || 'Sorabyte Public School'}  •  Session ${sessionLabel}`, MARGIN_X, fy, {
        width: CONTENT_W * 0.45,
        align: 'left',
        lineBreak: false,
      });
    doc.text('Official computer-generated weekly timetable', MARGIN_X + CONTENT_W * 0.25, fy, {
      width: CONTENT_W * 0.5,
      align: 'center',
      lineBreak: false,
    });
    doc.text(`Page ${i + 1} of ${range.count}`, MARGIN_X + CONTENT_W * 0.75, fy, {
      width: CONTENT_W * 0.25,
      align: 'right',
      lineBreak: false,
    });
  }

  doc.end();
  return doc;
}

module.exports = {
  renderTimetableMatrixPDF,
  buildMatrixModel,
  parseTimeToMinutes,
};
