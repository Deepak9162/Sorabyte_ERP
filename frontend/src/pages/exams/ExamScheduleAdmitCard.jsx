import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useUrlTab } from '../../hooks/useUrlState';
import {
  Calendar,
  CheckCircle2,
  Download,
  Printer,
  FileText,
  Save,
  Send,
  RefreshCw,
  Filter,
  UserCheck,
  Edit3,
} from 'lucide-react';
import api from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import schoolLogo from '../../assets/schoollogo.png';
import DeepPillSelect from '../../components/ui/DeepPillSelect';
import '../../components/ui/deepPillControls.css';
import './examDocuments.css';

const EXAM_TYPE_LABELS = {
  MONTHLY: 'MONTHLY EXAMINATION',
  HALF_YEARLY: 'HALF YEARLY EXAMINATION',
  ANNUAL: 'ANNUAL EXAMINATION',
};

const SHIFT_OPTIONS = [
  { value: '', label: 'Single / Auto' },
  { value: '1st Shift', label: '1st Shift' },
  { value: '2nd Shift', label: '2nd Shift' },
  { value: '3rd Shift', label: '3rd Shift' },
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

const computeDuration = (item) => {
  if (item?.duration && String(item.duration).trim()) return String(item.duration).trim();
  const s = parseTimeToMinutes(item?.startTime);
  const e = parseTimeToMinutes(item?.endTime);
  if (s === null || e === null || e <= s) return '—';
  const diff = e - s;
  const hrs = Math.floor(diff / 60);
  const mins = diff % 60;
  if (hrs > 0 && mins > 0) return `${hrs} hr${hrs > 1 ? 's' : ''} ${mins} min`;
  if (hrs > 0) return `${hrs} hr${hrs > 1 ? 's' : ''}`;
  return `${mins} min`;
};

const formatDocDate = (val) => {
  if (!val) return { date: '—', day: '—' };
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return { date: '—', day: '—' };
  return {
    date: dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
    day: dt.toLocaleDateString('en-IN', { weekday: 'long' }),
  };
};

const resolvePhotoUrl = (student) => {
  const raw = String(student?.studentPhoto || student?.photoUrl || '').trim();
  if (!raw) return '';
  if (raw.startsWith('http://') || raw.startsWith('https://') || raw.startsWith('data:')) {
    return raw;
  }
  const base = String(import.meta.env.VITE_API_URL || '/api').replace(/\/api\/?$/, '');
  return `${base}${raw.startsWith('/') ? '' : '/'}${raw}`;
};

const ExamScheduleAdmitCard = () => {
  const { user } = useAuth();
  const { addToast } = useToast();

  const [activeTab, setActiveTab] = useUrlTab('tab', 'editor', ['editor', 'datesheet', 'admitcard']); // editor | datesheet | admitcard
  const [options, setOptions] = useState(null);
  const [selectedSession, setSelectedSession] = useState('2026-2027');
  const [selectedExamType, setSelectedExamType] = useState('ANNUAL');
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedSection, setSelectedSection] = useState('A');
  const [selectedExamId, setSelectedExamId] = useState('');

  const [scheduleData, setScheduleData] = useState(null);
  const [scheduleItems, setScheduleItems] = useState([]);
  const [instructions, setInstructions] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

  // Student selector for live individual Admit Card preview & download
  const [classStudents, setClassStudents] = useState([]);
  const [selectedStudentId, setSelectedStudentId] = useState('');

  const fetchOptions = useCallback(async () => {
    try {
      const res = await api.get('/exams/options');
      if (res.data && res.data.data) {
        const optData = res.data.data;
        setOptions(optData);
        if (optData.classes && optData.classes.length > 0) {
          setSelectedClassId(optData.classes[0]._id);
        }
      }
    } catch (err) {
      console.error('Failed to load filter options:', err);
    }
  }, []);

  useEffect(() => {
    fetchOptions();
  }, [fetchOptions]);

  useEffect(() => {
    if (options && options.exams && options.exams.length > 0 && selectedClassId) {
      const matchingExams = options.exams.filter(
        (e) =>
          e.examType === selectedExamType &&
          e.session === selectedSession &&
          ((e.class && e.class._id === selectedClassId) || e.class === selectedClassId)
      );
      setSelectedExamId(matchingExams.length > 0 ? matchingExams[0]._id : '');
    } else {
      setSelectedExamId('');
    }
  }, [options, selectedSession, selectedExamType, selectedClassId]);

  const fetchClassStudents = useCallback(async () => {
    if (!selectedClassId) {
      setClassStudents([]);
      setSelectedStudentId('');
      return;
    }
    try {
      const res = await api.get('/students', {
        params: {
          classId: selectedClassId,
          section: selectedSection || undefined,
          isActive: 'true',
          limit: 100,
        },
      });
      const list =
        res.data?.data?.students ||
        res.data?.students ||
        (Array.isArray(res.data?.data) ? res.data.data : []);
      setClassStudents(list);
      setSelectedStudentId((prev) =>
        list.some((s) => s._id === prev) ? prev : list[0]?._id || ''
      );
    } catch {
      setClassStudents([]);
      setSelectedStudentId('');
    }
  }, [selectedClassId, selectedSection]);

  useEffect(() => {
    fetchClassStudents();
  }, [fetchClassStudents]);

  const fetchSchedule = useCallback(async () => {
    if (!selectedExamId) return;
    try {
      setLoading(true);
      const [schRes, exDetailRes] = await Promise.all([
        api.get(`/exams/${selectedExamId}/schedule`).catch(() => null),
        api.get(`/exams/${selectedExamId}`).catch(() => null),
      ]);

      const scheduleObj = schRes?.data?.data || null;
      const examObj = exDetailRes?.data?.data || null;

      if (scheduleObj) {
        setScheduleData(scheduleObj);
        setInstructions(
          scheduleObj.instructions ||
            '1. Report 30 minutes before exam commencement.\n2. Carry your official printed Admit Card to the examination hall.\n3. Mobile phones and electronic gadgets are strictly prohibited.'
        );

        const configuredSubs = examObj?.subjectsConfig || [];
        const existingScheduleMap = {};
        (scheduleObj.schedule || []).forEach((s) => {
          const sId = s.subject?._id || s.subject;
          if (sId) existingScheduleMap[sId.toString()] = s;
        });

        const items = configuredSubs.map((sc) => {
          const sObj = sc.subject;
          const sId = sObj?._id || sObj;
          const found = existingScheduleMap[sId.toString()];

          let formattedDate = '';
          if (found && found.examDate) {
            const dt = new Date(found.examDate);
            if (!Number.isNaN(dt.getTime())) {
              formattedDate = dt.toISOString().split('T')[0];
            }
          }

          return {
            subjectId: sId,
            subjectName: sObj?.name || 'Subject',
            subjectType: sObj?.type || 'Theoretical',
            examDate: formattedDate,
            shift: found?.shift || '',
            startTime: found?.startTime || '09:00 AM',
            endTime: found?.endTime || '12:00 PM',
            duration: found?.duration || '',
            reportingTime: found?.reportingTime || '08:30 AM',
            room: found?.room || '',
          };
        });

        setScheduleItems(items);
      }
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to load exam schedule', 'error');
    } finally {
      setLoading(false);
    }
  }, [selectedExamId, addToast]);

  useEffect(() => {
    if (selectedExamId) {
      fetchSchedule();
    } else {
      setScheduleData(null);
      setScheduleItems([]);
    }
  }, [selectedExamId, fetchSchedule]);

  const handleSaveSchedule = async () => {
    if (!selectedExamId) return;
    try {
      setSaving(true);
      const payload = {
        schedule: scheduleItems
          .filter((item) => item.examDate)
          .map((item) => ({
            subjectId: item.subjectId,
            examDate: item.examDate,
            shift: item.shift || '',
            startTime: item.startTime,
            endTime: item.endTime,
            duration: item.duration || '',
            reportingTime: item.reportingTime,
            room: item.room,
          })),
        instructions,
      };
      const res = await api.post(`/exams/${selectedExamId}/schedule`, payload);
      if (res.data && res.data.data) {
        addToast('Exam date sheet schedule saved successfully!', 'success');
        fetchSchedule();
      }
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to save exam schedule', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handlePublishSchedule = async () => {
    if (!selectedExamId) return;
    try {
      setSaving(true);
      const res = await api.post(`/exams/${selectedExamId}/schedule/publish`);
      if (res.data && res.data.data) {
        addToast('Exam date sheet published successfully!', 'success');
        fetchSchedule();
      }
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to publish exam date sheet', 'error');
    } finally {
      setSaving(false);
    }
  };

  const triggerBlobDownload = (blobData, fileName) => {
    const blob = new Blob([blobData], { type: 'application/pdf' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  };

  const readBlobErrorMessage = async (err, fallback) => {
    try {
      const data = err?.response?.data;
      if (data instanceof Blob) {
        const text = await data.text();
        const json = JSON.parse(text);
        if (json?.message) return json.message;
      }
      if (data?.message) return data.message;
    } catch {
      // Ignore parse failure and fall back to default message
    }
    return fallback;
  };

  const handleDownloadDateSheetPdf = async () => {
    if (!selectedExamId) return;
    try {
      setIsDownloadingPdf(true);
      addToast('Generating Date Sheet PDF...', 'info');
      const res = await api.get(`/exams/${selectedExamId}/date-sheet/pdf`, {
        responseType: 'blob',
      });
      triggerBlobDownload(res.data, `DateSheet_${selectedExamType}_${selectedSession}.pdf`);
      addToast('Date Sheet downloaded successfully!', 'success');
    } catch (err) {
      const msg = await readBlobErrorMessage(err, 'Failed to download Date Sheet PDF');
      addToast(msg, 'error');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handleDownloadAdmitCardsPdf = async (singleStudentId = '') => {
    if (!selectedExamId || !selectedClassId) return;
    try {
      setIsDownloadingPdf(true);
      addToast(
        singleStudentId ? 'Generating Admit Card PDF...' : 'Generating Bulk Admit Cards PDF...',
        'info'
      );
      const res = await api.get(`/exams/${selectedExamId}/admit-cards/pdf`, {
        params: {
          classId: selectedClassId,
          section: !singleStudentId && selectedSection && selectedSection !== 'All' ? selectedSection : undefined,
          studentId: singleStudentId || undefined,
        },
        responseType: 'blob',
      });
      triggerBlobDownload(
        res.data,
        singleStudentId
          ? `AdmitCard_${selectedExamType}.pdf`
          : `AdmitCards_${selectedExamType}_Bulk.pdf`
      );
      addToast('Admit Card PDF downloaded successfully!', 'success');
    } catch (err) {
      const msg = await readBlobErrorMessage(err, 'Failed to download Admit Card PDF');
      addToast(msg, 'error');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const availableExams = (options?.exams || []).filter(
    (e) =>
      e.examType === selectedExamType &&
      e.session === selectedSession &&
      ((e.class && e.class._id === selectedClassId) || e.class === selectedClassId)
  );

  // Dynamic shift detection mirroring backend admitCardPdfCompiler.js
  const previewSchedule = useMemo(() => {
    const valid = scheduleItems
      .filter((it) => it.examDate)
      .sort((a, b) => {
        const da = new Date(a.examDate).getTime() || 0;
        const db = new Date(b.examDate).getTime() || 0;
        if (da !== db) return da - db;
        return (parseTimeToMinutes(a.startTime) ?? 0) - (parseTimeToMinutes(b.startTime) ?? 0);
      });

    const explicitShifts = Array.from(new Set(valid.map((i) => String(i.shift || '').trim()).filter(Boolean)));
    let isDoubleShift = explicitShifts.length >= 2;
    if (!isDoubleShift && explicitShifts.length === 0) {
      const dateSlots = new Map();
      valid.forEach((it) => {
        const key = `${it.startTime}|${it.endTime}`;
        if (!dateSlots.has(it.examDate)) dateSlots.set(it.examDate, new Set());
        dateSlots.get(it.examDate).add(key);
      });
      for (const s of dateSlots.values()) {
        if (s.size >= 2) {
          isDoubleShift = true;
          break;
        }
      }
    }

    const globalSlots = Array.from(new Set(valid.map((i) => `${i.startTime}|${i.endTime}`))).sort(
      (a, b) => (parseTimeToMinutes(a.split('|')[0]) ?? 0) - (parseTimeToMinutes(b.split('|')[0]) ?? 0)
    );

    const rows = valid.map((it) => {
      const { date, day } = formatDocDate(it.examDate);
      const slotIdx = Math.max(0, globalSlots.indexOf(`${it.startTime}|${it.endTime}`));
      const autoShift = slotIdx === 0 ? '1st Shift' : slotIdx === 1 ? '2nd Shift' : `${slotIdx + 1}th Shift`;
      const shiftLabel = String(it.shift || '').trim() || (isDoubleShift ? autoShift : '1st Shift');
      const sTime = String(it.startTime || '').trim();
      const eTime = String(it.endTime || '').trim();
      return {
        ...it,
        date,
        day,
        shiftLabel,
        durationLabel: computeDuration(it),
        timing: sTime && eTime ? `${sTime} – ${eTime}` : sTime || eTime || '—',
      };
    });

    // Determine ordered shift column labels (supports 2+ shifts dynamically)
    const shiftSet = new Set();
    if (isDoubleShift) {
      rows.forEach((r) => {
        if (r.shiftLabel) shiftSet.add(r.shiftLabel);
      });
    }
    const shiftLabels = Array.from(shiftSet).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true })
    );
    if (isDoubleShift && shiftLabels.length < 2) {
      if (!shiftLabels.includes('1st Shift')) shiftLabels.unshift('1st Shift');
      if (!shiftLabels.includes('2nd Shift')) shiftLabels.push('2nd Shift');
    }

    // Group strictly by dateKey so each date appears EXACTLY once (never drops any record)
    const groupMap = new Map();
    if (isDoubleShift) {
      rows.forEach((row) => {
        if (!groupMap.has(row.examDate)) {
          const buckets = {};
          shiftLabels.forEach((lbl) => { buckets[lbl] = []; });
          groupMap.set(row.examDate, {
            dateKey: row.examDate,
            date: row.date,
            day: row.day,
            shifts: buckets,
          });
        }
        const g = groupMap.get(row.examDate);
        const key = shiftLabels.includes(row.shiftLabel) ? row.shiftLabel : shiftLabels[0];
        if (!g.shifts[key]) g.shifts[key] = [];
        g.shifts[key].push(row);
      });
    }

    const groupedDateRows = Array.from(groupMap.values()).sort((a, b) =>
      a.dateKey.localeCompare(b.dateKey)
    );

    return { isDoubleShift, shiftLabels, rows, groupedDateRows };
  }, [scheduleItems]);

  const institute = scheduleData?.institute || {};
  const schoolName = String(institute.schoolName || 'Sorabyte Public School').toUpperCase();
  const schoolAddress = institute.address || 'School Campus, City, State';
  const contactLine = [
    institute.phone ? `Phone: ${institute.phone}` : '',
    institute.email ? `Email: ${institute.email}` : '',
    institute.website || '',
  ]
    .filter(Boolean)
    .join('  |  ') || 'Official Examination Document';

  const rawType = String(scheduleData?.examType || selectedExamType || '').toUpperCase();
  const examTypeLabel =
    scheduleData?.examTypeLabel ||
    EXAM_TYPE_LABELS[rawType] ||
    (rawType ? `${rawType.replace(/_/g, ' ')} EXAMINATION` : 'EXAMINATION');
  const termLabel = scheduleData?.term || scheduleData?.name || examTypeLabel;

  const selectedClassObj = (options?.classes || []).find((c) => c._id === selectedClassId);
  const classLabel = selectedClassObj
    ? `${selectedClassObj.name}${selectedSection && !new RegExp(`[-\\s]${selectedSection}$`, 'i').test(selectedClassObj.name || '') ? ` - ${selectedSection}` : ''}`
    : '—';

  const generatedDate = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const activeStudent = classStudents.find((s) => s._id === selectedStudentId) || classStudents[0] || null;
  const studentPhotoUrl = resolvePhotoUrl(activeStudent);
  const isAdmin = user?.role === 'admin';

  const updateRow = (idx, field, val) => {
    setScheduleItems((prev) => prev.map((row, i) => (i === idx ? { ...row, [field]: val } : row)));
  };

  return (
    <div className="space-y-4 sm:space-y-6 pb-12">
      {/* Header Banner */}
      <div className="print:hidden flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white p-4 sm:p-6 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 bg-indigo-50 text-indigo-600 rounded-xl shrink-0">
              <Calendar className="w-5 h-5" />
            </span>
            <h1 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
              Exam Date Sheet &amp; Admit Cards
            </h1>
          </div>
          <p className="text-xs font-bold text-slate-500 mt-1 leading-relaxed">
            Configure schedules, support single or double shift, preview print-ready A4 documents, and export PDFs
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownloadDateSheetPdf}
            disabled={!selectedExamId || previewSchedule.rows.length === 0 || isDownloadingPdf}
            className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-800 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all"
          >
            <Download className="w-4 h-4 text-indigo-600 shrink-0" />
            <span className="truncate">Date Sheet PDF</span>
          </button>

          <button
            type="button"
            onClick={() => handleDownloadAdmitCardsPdf('')}
            disabled={!selectedExamId || previewSchedule.rows.length === 0 || isDownloadingPdf}
            className="px-3.5 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-all shadow-xs"
          >
            <Printer className="w-4 h-4 text-indigo-300 shrink-0" />
            <span className="truncate">Bulk Admit Cards</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="print:hidden bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-3 sm:space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
          <Filter className="w-4 h-4 text-indigo-600 shrink-0" />
          <span className="text-xs font-black uppercase text-slate-800 tracking-wider">
            Select Examination Scope
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2.5 sm:gap-3">
          <div>
            <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Academic Session</label>
            <DeepPillSelect
              value={selectedSession}
              onChange={setSelectedSession}
              ariaLabel="Academic Session"
              className="w-full"
              options={(options?.sessions || ['2026-2027', '2025-2026']).map((s) => ({ value: s, label: s }))}
            />
          </div>

          <div>
            <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Exam Type</label>
            <DeepPillSelect
              value={selectedExamType}
              onChange={setSelectedExamType}
              ariaLabel="Exam Type"
              className="w-full"
              options={[
                { value: 'MONTHLY', label: 'Monthly Exam' },
                { value: 'HALF_YEARLY', label: 'Half-Yearly Exam' },
                { value: 'ANNUAL', label: 'Annual Exam' },
              ]}
            />
          </div>

          <div>
            <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Class</label>
            <DeepPillSelect
              value={selectedClassId}
              onChange={setSelectedClassId}
              placeholder="Select Class"
              ariaLabel="Class"
              className="w-full"
              options={(options?.classes || []).map((c) => ({
                value: c._id,
                label: c.section && !new RegExp(`[-\\s]${c.section}$`, 'i').test(c.name || '')
                  ? `${c.name} (${c.section})`
                  : c.name,
              }))}
            />
          </div>

          <div>
            <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Section</label>
            <DeepPillSelect
              value={selectedSection}
              onChange={setSelectedSection}
              ariaLabel="Section"
              className="w-full"
              options={['A', 'B', 'C', 'D'].map((sec) => ({ value: sec, label: `Section ${sec}` }))}
            />
          </div>

          <div className="sm:col-span-2 md:col-span-1">
            <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Target Exam</label>
            <DeepPillSelect
              value={selectedExamId}
              onChange={setSelectedExamId}
              placeholder="No Exam Found"
              emptyText="No exam found"
              align="right"
              ariaLabel="Target Exam"
              className="w-full"
              options={availableExams.map((ex) => ({ value: ex._id, label: ex.name }))}
            />
          </div>
        </div>
      </div>

      {loading ? (
        <div className="p-12 text-center bg-white rounded-2xl border border-slate-200 space-y-3">
          <RefreshCw className="w-8 h-8 animate-spin text-indigo-600 mx-auto" />
          <p className="text-xs font-extrabold text-slate-600">Loading subject-wise exam schedule...</p>
        </div>
      ) : !selectedExamId ? (
        <div className="p-12 text-center bg-white rounded-2xl border border-slate-200 space-y-2">
          <Calendar className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="text-sm font-black text-slate-700">No Examination Selected</h3>
          <p className="text-xs text-slate-400">Select an exam to manage its date sheet and admit cards.</p>
        </div>
      ) : (
        <div className="space-y-4 sm:space-y-5">
          {/* Workspace Tabs */}
          <div className="print:hidden flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="lfes-exdoc-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'editor'}
                className={`lfes-exdoc-tab ${activeTab === 'editor' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('editor')}
              >
                <Edit3 size={14} /> Schedule Editor
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'datesheet'}
                className={`lfes-exdoc-tab ${activeTab === 'datesheet' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('datesheet')}
              >
                <FileText size={14} /> Date Sheet Preview
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'admitcard'}
                className={`lfes-exdoc-tab ${activeTab === 'admitcard' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('admitcard')}
              >
                <UserCheck size={14} /> Admit Card Preview
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                {previewSchedule.isDoubleShift ? 'Double Shift Layout' : 'Single Shift Layout'}
              </span>
              <span
                className={`px-3 py-1 rounded-full text-[11px] font-black uppercase ${
                  scheduleData?.scheduleStatus === 'Published'
                    ? 'bg-emerald-500 text-white'
                    : 'bg-amber-500 text-white'
                }`}
              >
                {scheduleData?.scheduleStatus || 'Draft'}
              </span>
            </div>
          </div>

          {activeTab === 'editor' && (
            <div className="space-y-4">
              {isAdmin && (
                <div className="bg-white p-4 rounded-2xl border border-slate-200/80 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-600">
                    {scheduleData?.scheduleStatus === 'Published' && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    )}
                    <span>
                      {scheduleData?.scheduleStatus === 'Published'
                        ? 'Published & visible to teachers and students.'
                        : 'Draft mode — save and publish when ready.'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={handleSaveSchedule}
                      disabled={saving}
                      className="px-4 py-2.5 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Save className="w-4 h-4 text-indigo-300 shrink-0" /> Save Schedule
                    </button>
                    <button
                      type="button"
                      onClick={handlePublishSchedule}
                      disabled={saving || scheduleData?.scheduleStatus === 'Published'}
                      className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-40 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Send className="w-4 h-4 shrink-0" /> Publish
                    </button>
                  </div>
                </div>
              )}

              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden p-4 sm:p-5 space-y-4">
                <h3 className="text-xs font-black uppercase text-slate-800 tracking-wider">
                  Subject-Wise Schedule ({examTypeLabel})
                </h3>

                {scheduleItems.length === 0 ? (
                  <p className="text-xs text-slate-400 py-6 text-center">
                    No configured subjects found. Configure subjects in Exam Setup first.
                  </p>
                ) : (
                  <>
                    {/* Mobile Cards */}
                    <div className="block md:hidden space-y-3">
                      {scheduleItems.map((item, idx) => (
                        <div key={item.subjectId} className="p-3.5 bg-slate-50 rounded-xl border border-slate-200/80 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="text-xs font-black text-slate-900">{item.subjectName}</h4>
                            <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[10px] font-extrabold text-slate-600 uppercase">
                              {item.subjectType}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[9.5px] font-extrabold uppercase text-slate-400 mb-0.5">Exam Date *</label>
                              <input
                                type="date"
                                value={item.examDate}
                                disabled={!isAdmin}
                                onChange={(e) => updateRow(idx, 'examDate', e.target.value)}
                                className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-800"
                              />
                            </div>
                            <div>
                              <label className="block text-[9.5px] font-extrabold uppercase text-slate-400 mb-0.5">Shift</label>
                              <DeepPillSelect
                                value={item.shift}
                                disabled={!isAdmin}
                                onChange={(val) => updateRow(idx, 'shift', val)}
                                ariaLabel="Exam Shift"
                                className="w-full"
                                options={SHIFT_OPTIONS}
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-2">
                            <div>
                              <label className="block text-[9px] font-extrabold uppercase text-slate-400 mb-0.5">Start</label>
                              <input
                                type="text"
                                value={item.startTime}
                                disabled={!isAdmin}
                                onChange={(e) => updateRow(idx, 'startTime', e.target.value)}
                                className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-800 text-center"
                              />
                            </div>
                            <div>
                              <label className="block text-[9px] font-extrabold uppercase text-slate-400 mb-0.5">End</label>
                              <input
                                type="text"
                                value={item.endTime}
                                disabled={!isAdmin}
                                onChange={(e) => updateRow(idx, 'endTime', e.target.value)}
                                className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-800 text-center"
                              />
                            </div>
                            <div>
                              <label className="block text-[9px] font-extrabold uppercase text-slate-400 mb-0.5">Duration</label>
                              <input
                                type="text"
                                value={item.duration}
                                disabled={!isAdmin}
                                placeholder={computeDuration(item)}
                                onChange={(e) => updateRow(idx, 'duration', e.target.value)}
                                className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-800 text-center"
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Desktop Table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-indigo-50 text-slate-900 border-y border-slate-200 font-extrabold uppercase text-[10px]">
                            <th className="py-2.5 px-3">Subject</th>
                            <th className="py-2.5 px-3">Exam Date *</th>
                            <th className="py-2.5 px-3">Shift</th>
                            <th className="py-2.5 px-3">Start Time</th>
                            <th className="py-2.5 px-3">End Time</th>
                            <th className="py-2.5 px-3">Duration</th>
                            <th className="py-2.5 px-3">Reporting</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {scheduleItems.map((item, idx) => (
                            <tr key={item.subjectId} className="hover:bg-slate-50/80">
                              <td className="py-3 px-3">
                                <div className="font-black text-slate-900">{item.subjectName}</div>
                                <div className="text-[10px] text-slate-400 font-semibold">{item.subjectType}</div>
                              </td>
                              <td className="py-3 px-3">
                                <input
                                  type="date"
                                  value={item.examDate}
                                  disabled={!isAdmin}
                                  onChange={(e) => updateRow(idx, 'examDate', e.target.value)}
                                  className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-800"
                                />
                              </td>
                              <td className="py-3 px-3 min-w-[140px]">
                                <DeepPillSelect
                                  size="sm"
                                  portal
                                  value={item.shift}
                                  disabled={!isAdmin}
                                  onChange={(val) => updateRow(idx, 'shift', val)}
                                  ariaLabel={`Shift for ${item.subjectName}`}
                                  className="w-full"
                                  options={SHIFT_OPTIONS}
                                />
                              </td>
                              <td className="py-3 px-3">
                                <input
                                  type="text"
                                  value={item.startTime}
                                  disabled={!isAdmin}
                                  onChange={(e) => updateRow(idx, 'startTime', e.target.value)}
                                  className="w-24 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-800"
                                />
                              </td>
                              <td className="py-3 px-3">
                                <input
                                  type="text"
                                  value={item.endTime}
                                  disabled={!isAdmin}
                                  onChange={(e) => updateRow(idx, 'endTime', e.target.value)}
                                  className="w-24 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-800"
                                />
                              </td>
                              <td className="py-3 px-3">
                                <input
                                  type="text"
                                  value={item.duration}
                                  disabled={!isAdmin}
                                  placeholder={computeDuration(item)}
                                  onChange={(e) => updateRow(idx, 'duration', e.target.value)}
                                  className="w-24 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-800"
                                />
                              </td>
                              <td className="py-3 px-3">
                                <input
                                  type="text"
                                  value={item.reportingTime}
                                  disabled={!isAdmin}
                                  onChange={(e) => updateRow(idx, 'reportingTime', e.target.value)}
                                  className="w-24 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-800"
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>

              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
                <h3 className="text-xs font-black uppercase text-slate-800 tracking-wider">
                  Examination Instructions
                </h3>
                <textarea
                  rows={3}
                  value={instructions}
                  disabled={!isAdmin}
                  onChange={(e) => setInstructions(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs font-bold text-slate-800"
                />
              </div>
            </div>
          )}

          {activeTab === 'datesheet' && (
            <div className="space-y-3">
              <div className="print:hidden flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl text-xs font-bold text-slate-800 flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer size={14} /> Print A4
                </button>
                <button
                  type="button"
                  disabled={isDownloadingPdf || previewSchedule.rows.length === 0}
                  onClick={handleDownloadDateSheetPdf}
                  className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-xl text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <Download size={14} /> Download PDF
                </button>
              </div>

              <div className="lfes-exdoc-stage">
                <div className="lfes-exdoc-sheet">
                  <div className="lfes-exdoc-topbar">
                    <div className="lfes-exdoc-topbar-navy" />
                    <div className="lfes-exdoc-topbar-indigo" />
                  </div>

                  <div className="lfes-exdoc-school-hdr">
                    <img src={schoolLogo} alt={schoolName} className="lfes-exdoc-logo" />
                    <div className="lfes-exdoc-school-text">
                      <h1 className="lfes-exdoc-school-name">{schoolName}</h1>
                      <p className="lfes-exdoc-school-addr">{schoolAddress}</p>
                      <p className="lfes-exdoc-school-contact">{contactLine}</p>
                    </div>
                  </div>

                  <div className="lfes-exdoc-title-strip">
                    <h2>EXAMINATION DATE SHEET</h2>
                    <p>{examTypeLabel}</p>
                  </div>

                  <div className="lfes-exdoc-meta-grid">
                    <div className="lfes-exdoc-meta-cell">
                      <span>Class &amp; Section</span>
                      <strong>{classLabel}</strong>
                    </div>
                    <div className="lfes-exdoc-meta-cell">
                      <span>Academic Session</span>
                      <strong>{scheduleData?.session || selectedSession}</strong>
                    </div>
                    <div className="lfes-exdoc-meta-cell">
                      <span>Examination Type</span>
                      <strong>{examTypeLabel}</strong>
                    </div>
                    <div className="lfes-exdoc-meta-cell">
                      <span>Examination Term</span>
                      <strong>{termLabel}</strong>
                    </div>
                    <div className="lfes-exdoc-meta-cell">
                      <span>Generated Date</span>
                      <strong>{generatedDate}</strong>
                    </div>
                  </div>

                  <div className="lfes-exdoc-table-wrap">
                    <table className="lfes-exdoc-table">
                      <thead>
                        {previewSchedule.isDoubleShift ? (
                          <tr>
                            <th style={{ textAlign: 'center', width: 48 }}>S. No.</th>
                            <th style={{ textAlign: 'center', width: 100 }}>Exam Date</th>
                            <th style={{ textAlign: 'center', width: 92 }}>Day</th>
                            {previewSchedule.shiftLabels.map((lbl) => (
                              <th key={lbl} style={{ textAlign: 'left' }}>{lbl}</th>
                            ))}
                          </tr>
                        ) : (
                          <tr>
                            <th style={{ textAlign: 'center', width: 48 }}>S. No.</th>
                            <th style={{ textAlign: 'center' }}>Exam Date</th>
                            <th style={{ textAlign: 'center' }}>Day</th>
                            <th style={{ textAlign: 'left' }}>Subject</th>
                            <th style={{ textAlign: 'center' }}>Start Time</th>
                            <th style={{ textAlign: 'center' }}>End Time</th>
                            <th style={{ textAlign: 'center' }}>Duration</th>
                          </tr>
                        )}
                      </thead>
                      <tbody>
                        {previewSchedule.rows.length === 0 ? (
                          <tr>
                            <td colSpan={7} style={{ textAlign: 'center', padding: 20, color: '#6b7496' }}>
                              No exam dates configured yet. Add dates in Schedule Editor tab.
                            </td>
                          </tr>
                        ) : previewSchedule.isDoubleShift ? (
                          previewSchedule.groupedDateRows.map((group, idx) => (
                            <tr key={group.dateKey}>
                              <td style={{ textAlign: 'center', fontWeight: 600 }}>{idx + 1}</td>
                              <td style={{ textAlign: 'center', whiteSpace: 'nowrap', fontWeight: 700 }}>{group.date}</td>
                              <td style={{ textAlign: 'center' }}>{group.day}</td>
                              {previewSchedule.shiftLabels.map((lbl) => {
                                const items = group.shifts[lbl] || [];
                                return (
                                  <td key={lbl} className="lfes-exdoc-shift-cell">
                                    {items.length === 0 ? (
                                      <div className="lfes-exdoc-shift-empty">—</div>
                                    ) : (
                                      items.map((it, sIdx) => (
                                        <div key={`${it.subjectId}-${sIdx}`} className="lfes-exdoc-shift-item">
                                          <div className="lfes-exdoc-shift-subject">{it.subjectName}</div>
                                          <div className="lfes-exdoc-shift-time">
                                            {it.timing}
                                            {it.durationLabel && it.durationLabel !== '—' ? `  •  ${it.durationLabel}` : ''}
                                          </div>
                                        </div>
                                      ))
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          ))
                        ) : (
                          previewSchedule.rows.map((row, idx) => (
                            <tr key={`${row.subjectId}-${idx}`}>
                              <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                              <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>{row.date}</td>
                              <td style={{ textAlign: 'center' }}>{row.day}</td>
                              <td style={{ fontWeight: 700 }}>{row.subjectName}</td>
                              <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>{row.startTime}</td>
                              <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>{row.endTime}</td>
                              <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>{row.durationLabel}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div className="lfes-exdoc-instructions">
                    <h4>Important Examination Instructions</h4>
                    <p>{instructions}</p>
                  </div>

                  <div className="lfes-exdoc-sigs">
                    <div>
                      <div className="lfes-exdoc-sig-line">Class Teacher</div>
                      {scheduleData?.classTeacher && (
                        <div className="lfes-exdoc-sig-sub">{scheduleData.classTeacher}</div>
                      )}
                    </div>
                    <div>
                      <div className="lfes-exdoc-sig-line">Examination In-charge</div>
                    </div>
                    <div>
                      <div className="lfes-exdoc-sig-line">Principal</div>
                      {institute.principalName && (
                        <div className="lfes-exdoc-sig-sub">{institute.principalName}</div>
                      )}
                    </div>
                  </div>

                  <div className="lfes-exdoc-footer">
                    <span>{schoolName} • Session {scheduleData?.session || selectedSession}</span>
                    <span>Official Examination Date Sheet</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'admitcard' && (
            <div className="space-y-3">
              <div className="print:hidden bg-white p-3.5 rounded-2xl border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex-1 min-w-0 sm:max-w-xs">
                  <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                    Preview Student Admit Card
                  </label>
                  <DeepPillSelect
                    searchable
                    searchPlaceholder="Search student name or roll..."
                    value={selectedStudentId}
                    onChange={setSelectedStudentId}
                    placeholder="Select Student"
                    ariaLabel="Select Student"
                    className="w-full"
                    options={classStudents.map((s) => ({
                      value: s._id,
                      label: `${s.rollNumber ? `Roll ${s.rollNumber} — ` : ''}${s.fullName}`,
                    }))}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl text-xs font-bold text-slate-800 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer size={14} /> Print
                  </button>
                  <button
                    type="button"
                    disabled={!activeStudent || isDownloadingPdf}
                    onClick={() => handleDownloadAdmitCardsPdf(activeStudent?._id)}
                    className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 rounded-xl text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download size={14} /> This Admit Card PDF
                  </button>
                  <button
                    type="button"
                    disabled={previewSchedule.rows.length === 0 || isDownloadingPdf}
                    onClick={() => handleDownloadAdmitCardsPdf('')}
                    className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-xl text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download size={14} /> Bulk All PDF
                  </button>
                </div>
              </div>

              <div className="lfes-exdoc-stage">
                <div className="lfes-exdoc-sheet">
                  <div className="lfes-exdoc-topbar">
                    <div className="lfes-exdoc-topbar-navy" />
                    <div className="lfes-exdoc-topbar-indigo" />
                  </div>

                  <div className="lfes-exdoc-school-hdr">
                    <img src={schoolLogo} alt={schoolName} className="lfes-exdoc-logo" />
                    <div className="lfes-exdoc-school-text">
                      <h1 className="lfes-exdoc-school-name">{schoolName}</h1>
                      <p className="lfes-exdoc-school-addr">{schoolAddress}</p>
                      <p className="lfes-exdoc-school-contact">{contactLine}</p>
                    </div>
                  </div>

                  <div className="lfes-exdoc-title-strip">
                    <h2>ADMIT CARD</h2>
                    <p>{examTypeLabel}  •  SESSION {scheduleData?.session || selectedSession}</p>
                  </div>

                  <div className="lfes-exdoc-student-wrap">
                    <div className="lfes-exdoc-student-grid">
                      <div className="lfes-exdoc-student-cell">
                        <span>Student Name</span>
                        <strong>{activeStudent?.fullName || '—'}</strong>
                      </div>
                      <div className="lfes-exdoc-student-cell">
                        <span>Roll Number</span>
                        <strong>{activeStudent?.rollNumber || '—'}</strong>
                      </div>
                      <div className="lfes-exdoc-student-cell">
                        <span>Father&apos;s Name</span>
                        <strong>{activeStudent?.fatherName || '—'}</strong>
                      </div>
                      <div className="lfes-exdoc-student-cell">
                        <span>Admission Number</span>
                        <strong>{activeStudent?.admissionNumber || activeStudent?.studentId || '—'}</strong>
                      </div>
                      <div className="lfes-exdoc-student-cell">
                        <span>Class &amp; Section</span>
                        <strong>{classLabel}</strong>
                      </div>
                      <div className="lfes-exdoc-student-cell">
                        <span>Academic Session</span>
                        <strong>{scheduleData?.session || selectedSession}</strong>
                      </div>
                      <div className="lfes-exdoc-student-cell">
                        <span>Examination Type</span>
                        <strong>{examTypeLabel}</strong>
                      </div>
                      <div className="lfes-exdoc-student-cell">
                        <span>Examination Term</span>
                        <strong>{termLabel}</strong>
                      </div>
                    </div>

                    <div className="lfes-exdoc-photo-box">
                      {studentPhotoUrl ? (
                        <img src={studentPhotoUrl} alt={activeStudent?.fullName || 'Student'} />
                      ) : (
                        <span>STUDENT<br />PHOTOGRAPH</span>
                      )}
                    </div>
                  </div>

                  <h3 className="lfes-exdoc-section-label">Examination Schedule</h3>
                  <div className="lfes-exdoc-table-wrap">
                    <table className="lfes-exdoc-table">
                      <thead>
                        {previewSchedule.isDoubleShift ? (
                          <tr>
                            <th style={{ textAlign: 'center', width: 48 }}>S. No.</th>
                            <th style={{ textAlign: 'center', width: 100 }}>Exam Date</th>
                            <th style={{ textAlign: 'center', width: 92 }}>Day</th>
                            {previewSchedule.shiftLabels.map((lbl) => (
                              <th key={lbl} style={{ textAlign: 'left' }}>{lbl}</th>
                            ))}
                          </tr>
                        ) : (
                          <tr>
                            <th style={{ textAlign: 'center', width: 48 }}>S. No.</th>
                            <th style={{ textAlign: 'left' }}>Subject</th>
                            <th style={{ textAlign: 'center' }}>Exam Date</th>
                            <th style={{ textAlign: 'center' }}>Day</th>
                            <th style={{ textAlign: 'center' }}>Exam Timing</th>
                          </tr>
                        )}
                      </thead>
                      <tbody>
                        {previewSchedule.rows.length === 0 ? (
                          <tr>
                            <td colSpan={6} style={{ textAlign: 'center', padding: 20, color: '#6b7496' }}>
                              No examination schedule entries configured.
                            </td>
                          </tr>
                        ) : previewSchedule.isDoubleShift ? (
                          previewSchedule.groupedDateRows.map((group, idx) => (
                            <tr key={group.dateKey}>
                              <td style={{ textAlign: 'center', fontWeight: 600 }}>{idx + 1}</td>
                              <td style={{ textAlign: 'center', whiteSpace: 'nowrap', fontWeight: 700 }}>{group.date}</td>
                              <td style={{ textAlign: 'center' }}>{group.day}</td>
                              {previewSchedule.shiftLabels.map((lbl) => {
                                const items = group.shifts[lbl] || [];
                                return (
                                  <td key={lbl} className="lfes-exdoc-shift-cell">
                                    {items.length === 0 ? (
                                      <div className="lfes-exdoc-shift-empty">—</div>
                                    ) : (
                                      items.map((it, sIdx) => (
                                        <div key={`${it.subjectId}-${sIdx}`} className="lfes-exdoc-shift-item">
                                          <div className="lfes-exdoc-shift-subject">{it.subjectName}</div>
                                          <div className="lfes-exdoc-shift-time">
                                            {it.timing}
                                            {it.durationLabel && it.durationLabel !== '—' ? `  •  ${it.durationLabel}` : ''}
                                          </div>
                                        </div>
                                      ))
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          ))
                        ) : (
                          previewSchedule.rows.map((row, idx) => (
                            <tr key={`${row.subjectId}-${idx}`}>
                              <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                              <td style={{ fontWeight: 700 }}>{row.subjectName}</td>
                              <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>{row.date}</td>
                              <td style={{ textAlign: 'center' }}>{row.day}</td>
                              <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>{row.timing}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div className="lfes-exdoc-instructions">
                    <h4>Important Examination Instructions</h4>
                    <p>{instructions}</p>
                  </div>

                  <div className="lfes-exdoc-sigs">
                    <div>
                      <div className="lfes-exdoc-sig-line">Class Teacher</div>
                      {scheduleData?.classTeacher && (
                        <div className="lfes-exdoc-sig-sub">{scheduleData.classTeacher}</div>
                      )}
                    </div>
                    <div>
                      <div className="lfes-exdoc-sig-line">Examination In-charge</div>
                    </div>
                    <div>
                      <div className="lfes-exdoc-sig-line">Principal</div>
                      {institute.principalName && (
                        <div className="lfes-exdoc-sig-sub">{institute.principalName}</div>
                      )}
                    </div>
                  </div>

                  <div className="lfes-exdoc-footer">
                    <span>Generated Date: {generatedDate}</span>
                    <span>Official Computer-Generated Admit Card</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default ExamScheduleAdmitCard;
