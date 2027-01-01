import React, { useState, useEffect, useMemo } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import {
  BookOpen,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  XCircle,
  ShieldCheck,
  Calendar as CalendarIcon,
  CheckSquare,
  Square,
  Eye,
  FileText,
  Paperclip,
  Check,
  RefreshCw,
  Copy,
  FileDown,
  Sparkles,
  Trash2,
  ArrowUpRight,
  TrendingUp,
  Layers,
  Share2,
} from 'lucide-react';
import Button from '../../components/ui/Button';
import EmptyState from '../../components/ui/EmptyState';
import DeepPillSelect from '../../components/ui/DeepPillSelect';
import '../../components/ui/deepPillControls.css';
import DatePicker from '../../components/ui/DatePicker';
import ConfirmModal from '../../components/ui/ConfirmModal';
import ConsolidatedHomeworkCard from '../../components/homework/ConsolidatedHomeworkCard';
import ApprovalHistoryModal from '../../components/homework/ApprovalHistoryModal';
import HomeworkFilterChips from '../../components/homework/HomeworkFilterChips';
import HomeworkFilterBottomSheet from '../../components/homework/HomeworkFilterBottomSheet';
import HomeworkFAB from '../../components/homework/HomeworkFAB';
import ClassGroupedHomeworkCard from '../../components/homework/ClassGroupedHomeworkCard';
import { useToast } from '../../context/ToastContext';
import homeworkApi from '../../services/homeworkApi';
import api from '../../services/api';
import { cn } from '../../utils/cn';
import { STALE_TIMES, queryKeys } from '../../lib/queryKeys';
import { invalidateHomeworkQueries } from '../../lib/queryClient';
import { useUrlTab } from '../../hooks/useUrlState';


const AdminHomework = () => {
  const { addToast } = useToast();

  const [activeTab, setActiveTab] = useUrlTab('tab', 'submissions', ['submissions', 'consolidated']); // 'submissions' | 'consolidated'

  // Filter Chips state for Submissions
  const [activeFilter, setActiveFilter] = useState('today'); // 'today' | 'yesterday' | 'last7days' | 'all' | 'custom'
  const [customDate, setCustomDate] = useState('');

  // Mobile Bottom Sheet Filter State
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);

  // Consolidated View State
  const [consClassId, setConsClassId] = useState('');
  const [consSection, setConsSection] = useState('');
  const [consDate, setConsDate] = useState(new Date().toISOString().split('T')[0]);

  // Submissions Workspace State
  const [currentPage, setCurrentPage] = useState(1);

  // Submissions Filters
  const [filterClass, setFilterClass] = useState('');
  const [filterTeacher, setFilterTeacher] = useState('');
  const [filterSubject, setFilterSubject] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [search, setSearch] = useState('');

  // Selection & Bulk Actions
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkActioning, setBulkActioning] = useState(false);

  // Audit History Modal
  const [selectedHistoryHomework, setSelectedHistoryHomework] = useState(null);

  // Reject Modal
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectHomeworkId, setRejectHomeworkId] = useState(null);
  const [rejectRemarks, setRejectRemarks] = useState('');

  // Manual Delete Confirmation Modal
  const [deleteConfirmId, setDeleteConfirmId] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // ── TanStack Query: Reuse shared master caches + cache homework views ──
  const classesQuery = useQuery({
    queryKey: queryKeys.classes.list(),
    staleTime: STALE_TIMES.MASTER,
    queryFn: async ({ signal }) => {
      const res = await api.get('/admin/classes', { signal });
      return res.data.success ? res.data.data || [] : [];
    },
  });

  const teachersQuery = useQuery({
    queryKey: queryKeys.teachers.list(),
    staleTime: STALE_TIMES.LIST,
    queryFn: async ({ signal }) => {
      const res = await api.get('/teachers', { signal });
      if (!res.data.success) return [];
      return res.data.data.teachers || res.data.data || [];
    },
  });

  const subjectsQuery = useQuery({
    queryKey: queryKeys.subjects.list(),
    staleTime: STALE_TIMES.MASTER,
    queryFn: async ({ signal }) => {
      const res = await api.get('/admin/academic/subjects', { signal });
      return res.data.success ? res.data.data || [] : [];
    },
  });

  const classes = useMemo(() => classesQuery.data || [], [classesQuery.data]);
  const teachers = teachersQuery.data || [];
  const subjects = subjectsQuery.data || [];

  useEffect(() => {
    if (classes.length > 0 && !consClassId) {
      setConsClassId(classes[0]._id);
      setConsSection(classes[0].section || '');
    }
  }, [classes, consClassId]);

  const summaryQuery = useQuery({
    queryKey: queryKeys.homework.summary(),
    staleTime: STALE_TIMES.ANALYTICS,
    queryFn: async () => {
      const res = await homeworkApi.getDashboardSummary();
      return res.success
        ? res.data
        : {
            pendingIncharge: 0,
            pendingAdmin: 0,
            totalPending: 0,
            approvedToday: 0,
            rejected: 0,
            total: 0,
          };
    },
  });

  const stats = summaryQuery.data || {
    pendingIncharge: 0,
    pendingAdmin: 0,
    totalPending: 0,
    approvedToday: 0,
    rejected: 0,
    total: 0,
  };

  const consolidatedParams = useMemo(
    () => ({ classId: consClassId, section: consSection, date: consDate }),
    [consClassId, consSection, consDate],
  );

  const consolidatedQuery = useQuery({
    queryKey: queryKeys.homework.consolidated(consolidatedParams),
    staleTime: STALE_TIMES.ANALYTICS,
    enabled: activeTab === 'consolidated' && Boolean(consClassId),
    queryFn: async () => {
      const res = await homeworkApi.getConsolidatedHomework(consolidatedParams);
      return res.success ? res.data : null;
    },
  });

  const consolidatedData = consolidatedQuery.data || null;
  const loadingCons =
    activeTab === 'consolidated' &&
    Boolean(consClassId) &&
    consolidatedQuery.isPending;

  const submissionDateRange = useMemo(() => {
    if (activeFilter === 'today') {
      const t = new Date().toISOString().split('T')[0];
      return { start: t, end: t };
    }
    if (activeFilter === 'yesterday') {
      const y = new Date(Date.now() - 86400000).toISOString().split('T')[0];
      return { start: y, end: y };
    }
    if (activeFilter === 'last7days') {
      return {
        start: new Date(Date.now() - 7 * 86400000).toISOString().split('T')[0],
        end: new Date().toISOString().split('T')[0],
      };
    }
    if (activeFilter === 'custom' && customDate) {
      return { start: customDate, end: customDate };
    }
    return { start: '', end: '' };
  }, [activeFilter, customDate]);

  const submissionParams = useMemo(
    () => ({
      page: currentPage,
      limit: 50,
      classId: filterClass,
      teacherId: filterTeacher,
      subjectId: filterSubject,
      status: filterStatus,
      startDate: submissionDateRange.start,
      endDate: submissionDateRange.end,
      search,
    }),
    [
      currentPage,
      filterClass,
      filterTeacher,
      filterSubject,
      filterStatus,
      submissionDateRange,
      search,
    ],
  );

  const submissionsQuery = useQuery({
    queryKey: queryKeys.homework.list(submissionParams),
    staleTime: STALE_TIMES.ANALYTICS,
    placeholderData: keepPreviousData,
    enabled: activeTab === 'submissions',
    queryFn: async () => {
      const res = await homeworkApi.getAllAdminHomework(submissionParams);
      if (!res.success) {
        return { homeworks: [], pagination: { page: 1, totalPages: 1 } };
      }
      return {
        homeworks: res.data.homeworks || [],
        pagination: res.data.pagination || { page: 1, totalPages: 1 },
      };
    },
  });

  const homeworks = useMemo(
    () => submissionsQuery.data?.homeworks || [],
    [submissionsQuery.data],
  );
  const pagination = submissionsQuery.data?.pagination || {
    page: currentPage,
    totalPages: 1,
  };
  const loadingSubmissions =
    activeTab === 'submissions' && submissionsQuery.isPending;

  useEffect(() => {
    setSelectedIds([]);
  }, [submissionParams]);

  const fetchConsolidatedHomework = () => consolidatedQuery.refetch();
  const fetchAdminSubmissions = () => invalidateHomeworkQueries();

  const handleConfirmDelete = async () => {
    if (!deleteConfirmId) return;
    setIsDeleting(true);
    try {
      await homeworkApi.deleteHomework(deleteConfirmId);
      addToast('Homework record deleted permanently', 'success');
      setDeleteConfirmId(null);
      void invalidateHomeworkQueries();
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to delete homework', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  const todayCount = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    return homeworks.filter((hw) => {
      if (!hw || !hw.homeworkDate) return false;
      const dStr = new Date(hw.homeworkDate).toISOString().split('T')[0];
      return dStr === todayStr;
    }).length;
  }, [homeworks]);

  // Group Submissions By Class & Date (One Card Per Class!)
  const classGroupedHomeworks = useMemo(() => {
    if (!homeworks || homeworks.length === 0) return [];
    const map = new Map();

    homeworks.forEach((hw) => {
      const dateStr = hw.homeworkDate
        ? new Date(hw.homeworkDate).toISOString().split('T')[0]
        : '';
      const key = `${hw.className || 'Class'}_${hw.section || ''}_${dateStr}`;

      if (!map.has(key)) {
        map.set(key, {
          key,
          className: hw.className,
          section: hw.section,
          homeworkDate: hw.homeworkDate,
          submissionDate: hw.submissionDate,
          homeworks: [],
        });
      }
      map.get(key).homeworks.push(hw);
    });

    return Array.from(map.values());
  }, [homeworks]);

  const activeFilterCount = [filterClass, filterSubject, filterTeacher, filterStatus].filter(Boolean).length;

  return (
    <div className="space-y-5 pb-24">
      {/* Rounded Segmented Control Tabs */}

      {/* Rounded Segmented Control Tabs */}
      <div className="pt-1 pb-1">
        <div className="p-1 rounded-full lfes-dp-track flex items-center justify-between max-w-md mx-auto sm:mx-0 gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('submissions')}
            className={`flex-1 py-2 px-3 rounded-full text-xs font-extrabold transition-all duration-200 cursor-pointer flex items-center justify-center gap-2 ${
              activeTab === 'submissions'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>All Submissions</span>
            {stats.pendingAdmin > 0 && (
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  activeTab === 'submissions'
                    ? 'bg-white/25 text-white'
                    : 'bg-indigo-100 text-indigo-700'
                }`}
              >
                {stats.pendingAdmin}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('consolidated')}
            className={`flex-1 py-2 px-3 rounded-full text-xs font-extrabold transition-all duration-200 cursor-pointer flex items-center justify-center gap-2 ${
              activeTab === 'consolidated'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>Class Export</span>
          </button>
        </div>
      </div>

      {/* MODE 1: SUBMISSIONS WORKSPACE */}
      {activeTab === 'submissions' && (
        <div className="space-y-4">
          {/* Mobile Search Bar, Horizontal Date Chips & Bottom Sheet Filter Trigger */}
          <HomeworkFilterChips
            activeFilter={activeFilter}
            onFilterChange={setActiveFilter}
            selectedDate={customDate}
            onDateChange={setCustomDate}
            searchQuery={search}
            onSearchChange={setSearch}
            todayCount={todayCount}
            onOpenBottomSheetFilter={() => setIsFilterSheetOpen(true)}
            activeFilterCount={activeFilterCount}
          />

          {/* Desktop Filters (Deep Inset Pill Dropdowns) */}
          <div className="hidden md:grid bg-white rounded-[20px] p-4 border border-slate-200/90 shadow-2xs md:grid-cols-4 gap-3">
            <DeepPillSelect
              prefix="Class"
              value={filterClass}
              isFiltered={Boolean(filterClass)}
              ariaLabel="Filter by class"
              className="w-full"
              onChange={(val) => setFilterClass(val)}
              options={[
                { value: '', label: 'All Classes' },
                ...classes.map((c) => ({
                  value: c._id,
                  label: String(c.name || '').replace(/^class\s+/i, '').trim(),
                })),
              ]}
            />

            <DeepPillSelect
              prefix="Subject"
              value={filterSubject}
              isFiltered={Boolean(filterSubject)}
              ariaLabel="Filter by subject"
              className="w-full"
              onChange={(val) => setFilterSubject(val)}
              options={[
                { value: '', label: 'All Subjects' },
                ...subjects.map((s) => ({ value: s._id, label: s.name })),
              ]}
            />

            <DeepPillSelect
              prefix="Teacher"
              value={filterTeacher}
              isFiltered={Boolean(filterTeacher)}
              ariaLabel="Filter by teacher"
              className="w-full"
              onChange={(val) => setFilterTeacher(val)}
              options={[
                { value: '', label: 'All Teachers' },
                ...teachers.map((t) => ({
                  value: t._id,
                  label: `${t.firstName} ${t.lastName}`,
                })),
              ]}
            />

            <DeepPillSelect
              prefix="Status"
              value={filterStatus}
              isFiltered={Boolean(filterStatus)}
              align="right"
              ariaLabel="Filter by status"
              className="w-full"
              onChange={(val) => setFilterStatus(val)}
              options={[
                { value: '', label: 'All Statuses' },
                { value: 'Approved', label: 'Approved' },
                { value: 'Pending Admin', label: 'Pending Admin' },
                { value: 'Pending Incharge', label: 'Pending Incharge' },
                { value: 'Rejected', label: 'Rejected' },
              ]}
            />
          </div>

          {/* Today's Submissions Header Banner */}
          {activeFilter === 'today' && (
            <div className="flex items-center justify-between bg-emerald-50/70 border border-emerald-200/80 p-3.5 rounded-[20px]">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping" />
                <h2 className="text-xs sm:text-sm font-black text-emerald-900 flex items-center gap-1.5">
                  📘 Today's Submissions Overview
                </h2>
              </div>
              <span className="text-[11px] font-extrabold text-emerald-700 bg-white px-2.5 py-1 rounded-xl border border-emerald-200 shadow-2xs">
                {classGroupedHomeworks.length} Classes
              </span>
            </div>
          )}

          {/* Grouped Homework Cards (1 Card Per Class) */}
          {loadingSubmissions ? (
            <div className="bg-white rounded-[20px] p-12 text-center border border-slate-200 shadow-2xs">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-orange-500 mx-auto" />
              <p className="text-xs font-bold text-slate-400 mt-3 uppercase tracking-wider">
                Loading submissions...
              </p>
            </div>
          ) : classGroupedHomeworks.length === 0 ? (
            <EmptyState
              title={
                activeFilter === 'today'
                  ? 'No homework assigned today.'
                  : 'No Homework Records Found'
              }
              description="No homework records match your current date filter or search parameters."
            />
          ) : (
            <div className="space-y-3.5">
              {classGroupedHomeworks.map((group) => (
                <ClassGroupedHomeworkCard
                  key={group.key}
                  group={group}
                  onViewHistory={(h) => setSelectedHistoryHomework(h)}
                  onDelete={(id) => setDeleteConfirmId(id)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* MODE 2: CONSOLIDATED EXPORTER VIEW */}
      {activeTab === 'consolidated' && (
        <div className="space-y-4">
          {/* Class & Date Filter Bar */}
          <div className="bg-white rounded-[20px] p-4 border border-slate-200/90 shadow-2xs flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
              <div className="w-full sm:w-56">
                <span className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1 ml-1">
                  Select Class
                </span>
                <DeepPillSelect
                  prefix="Class"
                  value={consClassId}
                  ariaLabel="Select class"
                  className="w-full"
                  options={classes.map((c) => ({
                    value: c._id,
                    label: String(c.name || '').replace(/^class\s+/i, '').trim(),
                  }))}
                  onChange={(val) => {
                    setConsClassId(val);
                    const selected = classes.find((c) => c._id === val);
                    if (selected) setConsSection(selected.section || '');
                  }}
                />
              </div>

              <div className="w-full sm:w-44">
                <DatePicker
                  label="Select Homework Date"
                  value={consDate}
                  onChange={(val) => val && setConsDate(val)}
                  size="sm"
                />
              </div>
            </div>

            <Button
              variant="secondary"
              size="md"
              onClick={fetchConsolidatedHomework}
              className="w-full sm:w-auto justify-center font-extrabold rounded-2xl bg-orange-50 hover:bg-orange-100/80 text-orange-600 border border-orange-200/80 hover:border-orange-300 transition-all shadow-2xs cursor-pointer py-2.5 active:scale-95 flex items-center gap-2"
            >
              <RefreshCw className={cn("w-4 h-4 text-orange-600", loadingCons && "animate-spin")} />
              <span>Refresh Summary</span>
            </Button>
          </div>

          {/* Consolidated Output Component */}
          <ConsolidatedHomeworkCard
            consolidatedData={consolidatedData}
            loading={loadingCons}
          />
        </div>
      )}

      {/* Mobile Bottom Sheet Filter Drawer */}
      <HomeworkFilterBottomSheet
        isOpen={isFilterSheetOpen}
        onClose={() => setIsFilterSheetOpen(false)}
        classes={classes}
        subjects={subjects}
        teachers={teachers}
        filterClass={filterClass}
        setFilterClass={setFilterClass}
        filterSubject={filterSubject}
        setFilterSubject={setFilterSubject}
        filterTeacher={filterTeacher}
        setFilterTeacher={setFilterTeacher}
        filterStatus={filterStatus}
        setFilterStatus={setFilterStatus}
        onResetFilters={() => {
          setFilterClass('');
          setFilterSubject('');
          setFilterTeacher('');
          setFilterStatus('');
        }}
        onApplyFilters={() => {
          fetchAdminSubmissions();
        }}
      />

      {/* Audit History Modal */}
      {selectedHistoryHomework && (
        <ApprovalHistoryModal
          isOpen={!!selectedHistoryHomework}
          onClose={() => setSelectedHistoryHomework(null)}
          homework={selectedHistoryHomework}
        />
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={!!deleteConfirmId}
        onClose={() => setDeleteConfirmId(null)}
        onConfirm={handleConfirmDelete}
        title="Delete Homework?"
        message="Are you sure you want to delete this homework record? This action cannot be undone."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        variant="danger"
        loading={isDeleting}
      />
    </div>
  );
};

export default AdminHomework;
