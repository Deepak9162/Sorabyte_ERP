import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock3, CreditCard, Download, Loader2, Receipt, RefreshCw, ShieldCheck } from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';

const money = (value) => {
  if (!Number.isSafeInteger(value) || value < 0) return '—';
  const paiseValue = BigInt(value);
  const whole = Number(paiseValue / 100n);
  const fraction = String(paiseValue % 100n).padStart(2, '0');
  return '₹' + new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(whole) + '.' + fraction;
};
const amountToPaise = (value) => {
  const match = String(value ?? '').trim().match(/^(0|[1-9]\d*)(?:\.(\d{1,2}))?$/);
  if (!match) return 0;
  const whole = BigInt(match[1]);
  const fraction = BigInt((match[2] || '').padEnd(2, '0') || '0');
  const total = whole * 100n + fraction;
  return total > 0n && total <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(total) : 0;
};

const V2FeePaymentWorkspace = ({ student, selectedClassId = '', selectedSessionId = '', selectedSessionName = '', onClassificationChange, onLedgerDataChange, onOpenRelief }) => {
  const { addToast } = useToast();
  const studentId = student?._id || student?.id;
  const [sessionId, setSessionId] = useState('');
  const [classification, setClassification] = useState(null);
  const [status, setStatus] = useState(null);
  const [ledgerData, setLedgerData] = useState(null);
  const [history, setHistory] = useState([]);
  const [activityFeed, setActivityFeed] = useState({ items: [], total: 0, limit: 50, offset: 0, hasMore: false });
  const [statementFilter, setStatementFilter] = useState('ALL');
  const [activityTab, setActivityTab] = useState('ALL');
  const [selectedKeys, setSelectedKeys] = useState([]);
  const [itemView, setItemView] = useState('MONTHLY');
  const [transportAssignments, setTransportAssignments] = useState([]);
  const [transportFeeHeads, setTransportFeeHeads] = useState([]);
  const [transportEditorOpen, setTransportEditorOpen] = useState(false);
  const [transportEnabled, setTransportEnabled] = useState(true);
  const [transportAmount, setTransportAmount] = useState('');
  const [transportEffectiveFrom, setTransportEffectiveFrom] = useState('');
  const [transportFeeHeadId, setTransportFeeHeadId] = useState('');
  const [transportReason, setTransportReason] = useState('');
  const [transportSaving, setTransportSaving] = useState(false);
  const [customFeeHeads, setCustomFeeHeads] = useState([]);
  const [customFeeEditorOpen, setCustomFeeEditorOpen] = useState(false);
  const [customFeeHeadId, setCustomFeeHeadId] = useState('');
  const [customFeeAmount, setCustomFeeAmount] = useState('');
  const [customFeeDescription, setCustomFeeDescription] = useState('');
  const [customFeePeriod, setCustomFeePeriod] = useState('');
  const [customFeeDueDate, setCustomFeeDueDate] = useState('');
  const [customFeePreview, setCustomFeePreview] = useState(null);
  const [customFeeIdempotencyKey, setCustomFeeIdempotencyKey] = useState('');
  const [customFeeSaving, setCustomFeeSaving] = useState(false);
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [transactionReference, setTransactionReference] = useState('');
  const [bankReference, setBankReference] = useState('');
  const [notes, setNotes] = useState('');
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [lastReceipt, setLastReceipt] = useState(null);
  const [reversalTarget, setReversalTarget] = useState(null);
  const [reversalAmount, setReversalAmount] = useState('');
  const [reversalReason, setReversalReason] = useState('');
  const [reversalPreview, setReversalPreview] = useState(null);
  const [reversalPreviewLoading, setReversalPreviewLoading] = useState(false);
  const [reversalSubmitting, setReversalSubmitting] = useState(false);
  const reversalIdempotencyKeyRef = useRef(null);
  const idempotencyKeyRef = useRef(null);
  const submissionLockRef = useRef(false);
  const loadSequenceRef = useRef(0);

  const loadLedger = useCallback(async (nextSessionId = sessionId) => {
    if (!studentId || !nextSessionId) return;
    const requestId = ++loadSequenceRef.current;
    setLoading(true);
    setError('');
    setLedgerData(null);
    try {
      const [ledgerResponse, historyResponse, transportResponse, feeHeadResponse, activityResponse] = await Promise.all([
        api.get('/fees/v2/ledger/' + encodeURIComponent(studentId) + '/' + encodeURIComponent(nextSessionId)),
        api.get('/fees/v2/history/' + encodeURIComponent(studentId) + '/' + encodeURIComponent(nextSessionId)),
        api.get('/finance-setup/transport', { params: { studentId, academicSession: nextSessionId } }),
        api.get('/finance-setup/fee-heads'),
        api.get('/fees/v2/activity/' + encodeURIComponent(studentId) + '/' + encodeURIComponent(nextSessionId), { params: { limit: 100, offset: 0 } }),
      ]);
      if (requestId !== loadSequenceRef.current) return;
      const data = ledgerResponse.data?.data;
      setLedgerData(data || null);
      onLedgerDataChange?.(data || null);
      setHistory(historyResponse.data?.data || []);
      setActivityFeed(activityResponse.data?.data || { items: [], total: 0, limit: 100, offset: 0, hasMore: false });
      setTransportAssignments(Array.isArray(transportResponse.data?.data) ? transportResponse.data.data : []);
      setTransportFeeHeads(Array.isArray(feeHeadResponse.data?.data) ? feeHeadResponse.data.data.filter((head) => head.category === 'TRANSPORT' && head.isActive) : []);
      setCustomFeeHeads(Array.isArray(feeHeadResponse.data?.data) ? feeHeadResponse.data.data.filter((head) => ['CUSTOM', 'OTHER'].includes(head.category) && head.isActive) : []);
      setSelectedKeys((data?.ledger?.feeItems || []).filter((item) => !item.snapshot?.transport && !item.transportFeeAssignment && ['DUE', 'PARTIAL', 'UNPAID'].includes(item.billingStatus) && Number.isSafeInteger(item.outstandingAmountPaise) && item.outstandingAmountPaise > 0).map((item) => item.itemKey));
      setPreview(null);
      setAmount('');
      idempotencyKeyRef.current = null;
    } catch (requestError) {
      if (requestId !== loadSequenceRef.current) return;
      setLedgerData(null);
      setHistory([]);
      setError(requestError.response?.data?.message || 'Unable to load V2 student ledger');
    } finally {
      if (requestId === loadSequenceRef.current) setLoading(false);
    }
  }, [studentId, sessionId, onLedgerDataChange]);

  useEffect(() => {
    let cancelled = false;
    const initialize = async () => {
      loadSequenceRef.current += 1;
      setLoading(true);
      setLedgerData(null);
      onLedgerDataChange?.(null);
      setHistory([]);
      setActivityFeed({ items: [], total: 0, limit: 50, offset: 0, hasMore: false });
      setLastReceipt(null);
      setSessionId(selectedSessionId || '');
      setClassification(null);
      onClassificationChange?.(null);
      setStatus(null);
      setError('');
      setSelectedKeys([]);
      setPreview(null);
      idempotencyKeyRef.current = null;
      if (!studentId || !selectedSessionId) {
        setError('Select an academic session before opening the student ledger.');
        setLoading(false);
        return;
      }
      try {
        const classificationResponse = await api.get('/fees/v2/ledger-classification/' + encodeURIComponent(studentId) + '/' + encodeURIComponent(selectedSessionId));
        if (cancelled) return;
        const resolved = classificationResponse.data?.data;
        setClassification(resolved || null);
        onClassificationChange?.(resolved || null);
        if (resolved?.ledgerVersion !== 'V2_PAISE') {
          setError(resolved?.ledgerVersion === 'LEGACY_RUPEES'
            ? 'Legacy rupee ledger detected. V2 payment APIs are not used for this student.'
            : 'Financial ledger is mixed, invalid, or not registered. V2 operations are blocked.');
          setLoading(false);
          return;
        }
        const statusResponse = await api.get('/fees/v2/status');
        if (cancelled) return;
        setStatus(statusResponse.data?.data || null);
      } catch (requestError) {
        if (!cancelled) {
          const message = requestError.response?.data?.message || 'Unable to classify the student financial ledger';
          // A failed HTTP/API request is not evidence of mixed financial records.
          // Keep it separate so the UI never labels an unknown state as corruption.
          const unavailable = {
            ledgerVersion: 'CLASSIFICATION_UNAVAILABLE',
            reason: requestError.response?.data?.code || requestError.code || 'CLASSIFICATION_REQUEST_FAILED',
            httpStatus: requestError.response?.status || null,
          };
          setClassification(unavailable);
          onClassificationChange?.(unavailable);
          setLedgerData(null);
          setError(message);
          setLoading(false);
        }
      }
    };
    initialize();
    return () => { cancelled = true; };
  }, [studentId, selectedSessionId, onClassificationChange, onLedgerDataChange]);

  useEffect(() => {
    if (classification?.ledgerVersion === 'V2_PAISE' && studentId && sessionId) loadLedger(sessionId);
  }, [classification, studentId, sessionId, loadLedger]);

  const items = useMemo(() => ledgerData?.ledger?.feeItems || [], [ledgerData]);
  const selectedItems = useMemo(() => items.filter((item) => selectedKeys.includes(item.itemKey) && ['DUE', 'PARTIAL', 'UNPAID'].includes(item.billingStatus) && Number.isSafeInteger(item.outstandingAmountPaise) && item.outstandingAmountPaise > 0), [items, selectedKeys]);
  const monthGrid = useMemo(() => {
    const startValue = ledgerData?.academicSession?.startDate;
    const endValue = ledgerData?.academicSession?.endDate;
    if (!startValue || !endValue) return { months: [], otherItems: items };
    const start = new Date(startValue);
    const end = new Date(endValue);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return { months: [], otherItems: items };
    const buckets = new Map();
    const cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
    const last = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1));
    let count = 0;
    while (cursor <= last && count < 12) {
      const key = cursor.getUTCFullYear() + '-' + String(cursor.getUTCMonth() + 1).padStart(2, '0');
      buckets.set(key, { key, label: new Intl.DateTimeFormat('en-IN', { month: 'short', timeZone: 'UTC' }).format(cursor).toUpperCase(), items: [] });
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
      count += 1;
    }
    const otherItems = [];
    for (const item of items) {
      const coverage = Array.isArray(item.snapshot?.coverageMonths) ? item.snapshot.coverageMonths : [];
      const periodStart = coverage[0] || item.billingMonth;
      const match = String(periodStart || '').match(/^(\d{4})-(\d{2})$/);
      const bucket = match ? buckets.get(match[1] + '-' + match[2]) : null;
      if (bucket) bucket.items.push(item);
      else otherItems.push(item);
    }
    const months = [...buckets.values()].map((bucket) => {
      const statuses = bucket.items.map((item) => item.billingStatus);
      let status = 'NOT_BILLED';
      if (statuses.length) {
        if (statuses.every((value) => ['PAID'].includes(value))) status = 'PAID';
        else if (statuses.every((value) => ['WAIVED', 'EXEMPTED'].includes(value))) status = 'WAIVED';
        else if (statuses.includes('PARTIAL')) status = 'PARTIAL';
        else if (statuses.some((value) => ['DUE', 'UNPAID'].includes(value))) status = 'DUE';
        else status = 'UPCOMING';
      }
      return { ...bucket, status };
    });
    return { months, otherItems };
  }, [ledgerData, items]);
  const previousDueItems = useMemo(() => items.filter((item) =>
    ['DUE', 'PARTIAL', 'UNPAID'].includes(item.billingStatus) &&
    Number.isSafeInteger(item.outstandingAmountPaise) && item.outstandingAmountPaise > 0 &&
    item.dueDate && new Date(item.dueDate).getTime() < Date.now()
  ), [items]);
  const activeTransportAssignment = transportAssignments.find((row) => row.status === 'ACTIVE') || null;
  const transportFeeItems = useMemo(() => items.filter((item) => item.snapshot?.transport || item.transportFeeAssignment), [items]);
  const eligibleTransportItems = useMemo(() => transportFeeItems.filter((item) => ['DUE', 'PARTIAL', 'UNPAID'].includes(item.billingStatus) && Number.isSafeInteger(item.outstandingAmountPaise) && item.outstandingAmountPaise > 0), [transportFeeItems]);
  const transportIncluded = eligibleTransportItems.length > 0 && eligibleTransportItems.every((item) => selectedKeys.includes(item.itemKey));
  const toggleTransportItems = (checked) => {
    const transportKeys = eligibleTransportItems.map((item) => item.itemKey);
    setSelectedKeys((current) => checked
      ? [...new Set([...current, ...transportKeys])]
      : current.filter((key) => !transportKeys.includes(key)));
    setPreview(null);
    idempotencyKeyRef.current = null;
  };
  const transportOutstandingPaise = transportFeeItems.reduce((sum, item) => sum + BigInt(item.outstandingAmountPaise || 0), 0n);

  const statementItems = useMemo(() => items.filter((item) => {
    if (statementFilter === 'ALL') return true;
    if (statementFilter === 'WAIVED') return item.billingStatus === 'WAIVED' || item.billingStatus === 'EXEMPTED';
    return item.billingStatus === statementFilter;
  }), [items, statementFilter]);
  const reversedByItem = useMemo(() => {
    const totals = new Map();
    for (const transaction of history) {
      for (const allocation of transaction.allocations || []) {
        if (allocation.status !== 'REVERSED') continue;
        const key = String(allocation.feeItemKey || '');
        totals.set(key, (totals.get(key) || 0) + Number(allocation.allocatedAmountPaise || 0));
      }
    }
    return totals;
  }, [history]);
  const activityRows = useMemo(() => {
    const rows = Array.isArray(activityFeed.items) ? activityFeed.items : [];
    if (activityTab === 'PAYMENTS') return rows.filter((row) => ['PAYMENT', 'PAYMENT_REVERSAL'].includes(row.eventType));
    if (activityTab === 'WAIVED') return rows.filter((row) => ['WAIVER_CONCESSION', 'SETTLEMENT_WRITE_OFF'].includes(row.eventType));
    return rows;
  }, [activityFeed, activityTab]);
  const selectedOutstandingBigInt = selectedItems.reduce((sum, item) => sum + BigInt(item.outstandingAmountPaise || 0), 0n);
  const selectedOutstanding = selectedOutstandingBigInt <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(selectedOutstandingBigInt) : Number.NaN;
  const amountPaise = amountToPaise(amount);
  const canCollect = Boolean(status?.canAcceptPayments && ledgerData?.academicSession?.feeCollectionEnabled && selectedItems.length && amountPaise > 0 && !submitting);

  const exportV2AllocationsCsv = async () => {
    try {
      const response = await api.get('/fees/v2/reports/allocations', {
        params: { academicSessionId: sessionId, studentId, limit: 500 },
      });
      const report = response.data?.data || {};
      const rows = Array.isArray(report.allocations) ? report.allocations : [];
      const columns = [
        ['Report generated (Asia/Kolkata)', new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })],
        ['Scope', 'V2_PAISE · selected student · selected academic session'],
        ['Academic session ID', sessionId],
        [],
        ['Receipt', 'Payment date', 'Method', 'Student', 'Admission number', 'Class', 'Fee head', 'Original period', 'Allocated INR', 'Reversed INR', 'Net allocated INR'],
        ...rows.map((row) => [row.receiptNumber, row.paymentDate ? new Date(row.paymentDate).toLocaleDateString('en-IN') : '', row.paymentMethod, row.studentName, row.admissionNumber, row.className, row.feeHead, row.period, row.amount, row.reversedAmount, row.netAllocatedAmount]),
      ];
      const safeCell = (value) => {
        let text = String(value ?? '');
        if (/^[\s]*[=+@-]/.test(text)) text = "'" + text;
        return '"' + text.replace(/"/g, '""') + '"';
      };
      const csv = columns.map((row) => row.map(safeCell).join(',')).join('\r\n');
      const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'v2_fee_allocations_' + sessionId + '_' + studentId + '.csv';
      document.body.appendChild(link); link.click(); link.remove(); window.URL.revokeObjectURL(url);
      addToast(rows.length ? 'V2 allocation CSV exported' : 'No V2 allocation rows in this session for this student', 'success');
    } catch (requestError) {
      addToast(requestError.response?.data?.message || 'V2 allocation export failed', 'error');
    }
  };

  const downloadReceiptPdf = async (receiptNumber) => {
    if (!receiptNumber) return;
    try {
      const response = await api.get('/fees/v2/receipt/' + encodeURIComponent(receiptNumber) + '/pdf', { responseType: 'blob' });
      const blob = new Blob([response.data], { type: 'application/pdf' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'v2_receipt_' + String(receiptNumber).replace(/[^A-Za-z0-9._-]/g, '_') + '.pdf';
      document.body.appendChild(link); link.click(); link.remove(); window.URL.revokeObjectURL(url);
      addToast('V2 receipt PDF downloaded', 'success');
    } catch (requestError) {
      addToast(requestError.response?.data?.message || 'V2 receipt PDF could not be downloaded', 'error');
    }
  };

  const openReversalRequest = (transaction) => {
    setReversalTarget(transaction);
    setReversalAmount((Number(transaction.amountPaise || 0) / 100).toFixed(2));
    setReversalReason('');
    setReversalPreview(null);
    reversalIdempotencyKeyRef.current = null;
  };

  const previewReversalRequest = async () => {
    const amountValue = amountToPaise(reversalAmount);
    if (!reversalTarget?._id || !amountValue) {
      addToast('Enter a valid reversal amount.', 'error');
      return;
    }
    setReversalPreviewLoading(true);
    try {
      const response = await api.post('/fees/v2/reversals/preview', {
        originalTransactionId: reversalTarget._id,
        amountPaise: amountValue,
      });
      setReversalPreview(response.data?.data || null);
      reversalIdempotencyKeyRef.current = null;
    } catch (requestError) {
      setReversalPreview(null);
      addToast(requestError.response?.data?.message || 'Reversal preview failed', 'error');
    } finally {
      setReversalPreviewLoading(false);
    }
  };

  const submitReversalRequest = async () => {
    const amountValue = amountToPaise(reversalAmount);
    if (!status?.canAcceptPayments || !reversalTarget?._id || !reversalPreview || amountValue !== reversalPreview.amountPaise || reversalReason.trim().length < 8 || reversalSubmitting) return;
    if (!reversalIdempotencyKeyRef.current) reversalIdempotencyKeyRef.current = 'V2-REV-' + window.crypto.randomUUID();
    setReversalSubmitting(true);
    try {
      const response = await api.post('/fees/v2/reversals', {
        originalTransactionId: reversalTarget._id,
        amountPaise: amountValue,
        reason: reversalReason.trim(),
        idempotencyKey: reversalIdempotencyKeyRef.current,
      });
      const reversal = response.data?.data;
      addToast('Reversal request recorded: ' + (reversal?.status || 'REQUESTED'), 'success');
      setReversalTarget(null);
      setReversalPreview(null);
      await loadLedger(sessionId);
    } catch (requestError) {
      addToast(requestError.response?.data?.message || 'Reversal request was not confirmed', 'error');
    } finally {
      setReversalSubmitting(false);
    }
  };

  const toggleItem = (itemKey) => {
    setSelectedKeys((current) => current.includes(itemKey) ? current.filter((key) => key !== itemKey) : [...current, itemKey]);
    setPreview(null);
    idempotencyKeyRef.current = null;
  };

  const renderFeeItem = (item) => {
    const outstanding = Number(item.outstandingAmountPaise || 0);
    const eligible = ['DUE', 'PARTIAL', 'UNPAID'].includes(item.billingStatus) && Number.isSafeInteger(outstanding) && outstanding > 0;
    const checked = selectedKeys.includes(item.itemKey) && eligible;
    return <div key={item.itemKey} className="space-y-1">
      <label className={'flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ' + (checked ? 'border-indigo-300 bg-indigo-50/60' : 'border-zinc-200 bg-white') + (eligible ? '' : ' opacity-60')}>
        <input type="checkbox" className="mt-1 accent-indigo-600" checked={checked} disabled={!eligible} onChange={() => toggleItem(item.itemKey)} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center justify-between gap-2"><b className="text-xs text-zinc-800">{item.snapshot?.customFeeDescription || item.snapshot?.feeHeadName || item.snapshot?.name || 'Fee item'} · {item.billingMonth}</b><b className="text-xs text-zinc-900">{money(outstanding)}</b></span>
          <span className="mt-1 block text-[10px] text-zinc-500">Original {money(item.amountPaise)} · Paid {money(item.paidAmountPaise)} · Waived {money(item.waivedAmountPaise)} · {item.billingStatus}</span>
          {item.dueDate && <span className="mt-1 block text-[10px] text-zinc-400">Due {new Date(item.dueDate).toLocaleDateString('en-IN')}</span>}
        </span>
      </label>
      {item.snapshot?.customFee && <div className="flex justify-end"><button type="button" disabled={!status?.financialWritesEnabled || item.paidAmountPaise > 0 || item.waivedAmountPaise > 0 || item.discountPaise > 0} onClick={() => cancelCustomFee(item)} className="rounded-md border border-rose-200 px-2 py-1 text-[9px] font-bold text-rose-700 disabled:opacity-40">Cancel unpaid custom fee</button></div>}
    </div>;
  };

  const openTransportEditor = () => {
    const active = activeTransportAssignment;
    const fallbackHead = transportFeeHeads[0]?._id || '';
    setTransportFeeHeadId(String(active?.feeHead?._id || active?.feeHead || fallbackHead));
    setTransportEnabled(active ? Boolean(active.isEnabled) : true);
    const amountValue = Number(active?.amountPaise || 0);
    setTransportAmount(amountValue ? String(Math.floor(amountValue / 100)) + '.' + String(amountValue % 100).padStart(2, '0') : '');
    const sessionStart = String(ledgerData?.academicSession?.startDate || '').slice(0, 10);
    const sessionEnd = String(ledgerData?.academicSession?.endDate || '').slice(0, 10);
    const today = new Date().toISOString().slice(0, 10);
    let earliest = today < sessionStart ? sessionStart : today;
    if (active?.effectiveFrom) {
      const nextDay = new Date(active.effectiveFrom);
      nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      const nextDayValue = nextDay.toISOString().slice(0, 10);
      if (earliest < nextDayValue) earliest = nextDayValue;
    }
    if (sessionEnd && earliest > sessionEnd) earliest = sessionEnd;
    setTransportEffectiveFrom(earliest);
    setTransportReason('');
    setTransportEditorOpen(true);
  };

  const saveTransportAmendment = async () => {
    if (!selectedClassId || !transportFeeHeadId || !transportEffectiveFrom || transportReason.trim().length < 8) {
      addToast('Select a transport fee head, effective date and reason (at least 8 characters).', 'error');
      return;
    }
    if (transportEnabled && student?.transportMode !== 'School Bus') {
      addToast('This student is not assigned to School Bus transport.', 'error');
      return;
    }
    const amountPaise = transportEnabled ? amountToPaise(transportAmount) : Number(activeTransportAssignment?.amountPaise || 0);
    if (transportEnabled && !amountPaise) {
      addToast('Enter a valid positive transport amount.', 'error');
      return;
    }
    setTransportSaving(true);
    try {
      await api.post('/finance-setup/transport', {
        studentId, academicSession: sessionId, classId: selectedClassId, feeHead: transportFeeHeadId,
        amountPaise, isEnabled: transportEnabled, effectiveFrom: transportEffectiveFrom, reason: transportReason.trim(),
      });
      addToast('A new effective-dated transport assignment version was saved. Existing billed periods were preserved.', 'success');
      setTransportEditorOpen(false);
      await loadLedger(sessionId);
    } catch (requestError) {
      addToast(requestError.response?.data?.message || 'Transport assignment amendment failed', 'error');
    } finally {
      setTransportSaving(false);
    }
  };

  const openCustomFeeEditor = () => {
    const sessionStart = String(ledgerData?.academicSession?.startDate || '').slice(0, 10);
    const sessionEnd = String(ledgerData?.academicSession?.endDate || '').slice(0, 10);
    const today = new Date().toISOString().slice(0, 10);
    const dueDate = today < sessionStart ? sessionStart : (sessionEnd && today > sessionEnd ? sessionEnd : today);
    setCustomFeeHeadId(customFeeHeads[0]?._id || '');
    setCustomFeeAmount('');
    setCustomFeeDescription('');
    setCustomFeeDueDate(dueDate);
    setCustomFeePeriod(dueDate.slice(0, 7));
    setCustomFeePreview(null);
    setCustomFeeIdempotencyKey(window.crypto?.randomUUID?.() || 'CF-' + Date.now().toString(36) + Math.random().toString(36).slice(2));
    setCustomFeeEditorOpen(true);
  };

  const customFeeBody = () => ({
    studentId, academicSessionId: sessionId, feeHeadId: customFeeHeadId,
    amountPaise: amountToPaise(customFeeAmount), description: customFeeDescription.trim(),
    billingPeriod: customFeePeriod, dueDate: customFeeDueDate, idempotencyKey: customFeeIdempotencyKey,
  });

  const previewCustomFee = async () => {
    try {
      const response = await api.post('/fees/v2/custom-fees/preview', customFeeBody());
      setCustomFeePreview(response.data?.data || null);
    } catch (requestError) {
      setCustomFeePreview(null);
      addToast(requestError.response?.data?.message || 'Custom fee preview failed', 'error');
    }
  };

  const createCustomFee = async () => {
    if (!customFeePreview || !status?.financialWritesEnabled) return;
    setCustomFeeSaving(true);
    try {
      const response = await api.post('/fees/v2/custom-fees', customFeeBody());
      const result = response.data?.data;
      if (!result?.item?.itemKey) throw new Error('The backend did not confirm the custom fee item');
      addToast(result.alreadyCreated ? 'This custom fee request was already recorded.' : 'Custom fee added to the V2 ledger.', 'success');
      setCustomFeeEditorOpen(false);
      await loadLedger(sessionId);
    } catch (requestError) {
      addToast(requestError.response?.data?.message || requestError.message || 'Custom fee creation failed', 'error');
    } finally {
      setCustomFeeSaving(false);
    }
  };

  const cancelCustomFee = async (item) => {
    if (!status?.financialWritesEnabled || item.paidAmountPaise || item.waivedAmountPaise || item.discountPaise) return;
    const reason = window.prompt('Enter the reason for cancelling this unpaid custom fee (minimum 8 characters):');
    if (!reason || reason.trim().length < 8) return;
    try {
      await api.post('/fees/v2/custom-fees/' + encodeURIComponent(studentId) + '/' + encodeURIComponent(sessionId) + '/' + encodeURIComponent(item.itemKey) + '/cancel', { reason: reason.trim() });
      addToast('Unpaid custom fee cancelled and audited.', 'success');
      await loadLedger(sessionId);
    } catch (requestError) {
      addToast(requestError.response?.data?.message || 'Custom fee cancellation failed', 'error');
    }
  };

  const loadMoreActivity = async () => {
    if (!activityFeed.hasMore) return;
    try {
      const nextOffset = activityFeed.offset + activityFeed.limit;
      const response = await api.get('/fees/v2/activity/' + encodeURIComponent(studentId) + '/' + encodeURIComponent(sessionId), { params: { limit: activityFeed.limit, offset: nextOffset } });
      const next = response.data?.data || {};
      setActivityFeed((current) => ({
        ...next,
        items: [...current.items, ...(next.items || []).filter((row) => !current.items.some((existing) => existing.id === row.id))],
      }));
    } catch (requestError) {
      addToast(requestError.response?.data?.message || 'More activity could not be loaded', 'error');
    }
  };

  const getPreview = async () => {
    if (!amountPaise || !selectedItems.length) {
      addToast('Select fee items and enter a valid payment amount', 'error');
      return;
    }
    setPreviewLoading(true);
    setError('');
    try {
      const response = await api.post('/fees/v2/preview', {
        studentId, academicSessionId: sessionId, amountPaise,
        paymentMethod, feeItemKeys: selectedItems.map((item) => item.itemKey),
      });
      setPreview(response.data?.data || null);
      idempotencyKeyRef.current = null;
    } catch (requestError) {
      setPreview(null);
      setError(requestError.response?.data?.message || 'Payment preview could not be generated');
    } finally {
      setPreviewLoading(false);
    }
  };

  const submitPayment = async () => {
    if (submissionLockRef.current) return;
    if (!canCollect || !preview) {
      addToast('Generate and review the payment preview first', 'error');
      return;
    }
    if (!window.confirm('Confirm this V2 payment of ' + money(amountPaise) + '? The server will revalidate every outstanding fee item.')) return;
    submissionLockRef.current = true;
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = 'V2PAY-' + (window.crypto?.randomUUID?.() || (Date.now().toString(36) + Math.random().toString(36).slice(2)));
    }
    setSubmitting(true);
    setError('');
    try {
      const response = await api.post('/fees/v2/collect', {
        studentId, academicSessionId: sessionId, amountPaise,
        paymentMethod, feeItemKeys: selectedItems.map((item) => item.itemKey),
        idempotencyKey: idempotencyKeyRef.current,
        transactionReference, bankReference, notes,
      });
      const result = response.data?.data;
      const transaction = result?.transaction;
      if (!transaction?._id) throw new Error('The server did not confirm this payment');
      if (transaction.status === 'Pending') {
        addToast('Online payment is pending gateway confirmation; no fee balance was marked paid.', 'warning');
        setLastReceipt({ pending: true, transaction });
      } else {
        addToast('V2 payment recorded successfully', 'success');
        setLastReceipt({ pending: false, transaction });
      }
      idempotencyKeyRef.current = null;
      setPreview(null);
      await loadLedger(sessionId);
      window.dispatchEvent(new CustomEvent('fee-payment-completed', { detail: transaction }));
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message || 'Payment could not be confirmed');
      // Keep the same idempotency key so a safe retry cannot create a second payment.
    } finally {
      submissionLockRef.current = false;
      setSubmitting(false);
    }
  };

  // V2-only controls must never render for legacy, unregistered or blocked ledgers.
  if (!studentId || (classification && classification.ledgerVersion !== 'V2_PAISE')) return null;

  return (
    <section data-testid="fee-collection-v2-payment-column" className="lg:col-span-7 rounded-2xl border border-indigo-200 bg-white p-4 shadow-sm sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-indigo-700"><ShieldCheck size={18}/><span className="text-xs font-black uppercase tracking-wider">V2 Paise-Based Payment Workspace</span></div>
          <h3 className="mt-1 text-lg font-black text-zinc-900">Dynamic fee collection</h3>
          <p className="mt-1 text-xs text-zinc-500">V2 fee items and payment allocations are kept separate from legacy rupee-based monthly fees.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenRelief && <button type="button" onClick={onOpenRelief} className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">Waive Fee</button>}
          <button type="button" onClick={openCustomFeeEditor} disabled={!customFeeHeads.length} title={!status?.financialWritesEnabled ? 'Preview is available; creation is disabled by the V2 financial-write safety flag' : ''} className="inline-flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-700 disabled:opacity-40">+ Add Custom Fee</button>
          <button type="button" onClick={exportV2AllocationsCsv} disabled={loading || !sessionId} className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-bold text-zinc-600 disabled:opacity-50"><Download size={14}/> Export V2 CSV</button>
          <a href="/fees/v2-reversals" className="inline-flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800">Receipt correction / reversal</a>
          <button type="button" onClick={() => loadLedger(sessionId)} disabled={loading || !sessionId} className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-bold text-zinc-600 disabled:opacity-50"><RefreshCw size={14}/> Refresh</button>
        </div>
      </div>

      {error && <div role="alert" className="flex gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700"><AlertCircle size={16} className="shrink-0"/>{error}</div>}
      {sessionId && <p className="text-xs font-semibold text-zinc-500">Selected workspace session: {selectedSessionName || sessionId}</p>}
      {loading ? <div className="flex items-center gap-2 py-8 text-sm text-zinc-500"><Loader2 size={18} className="animate-spin"/> Classifying ledger / loading V2 ledger...</div> : classification?.ledgerVersion !== 'V2_PAISE' ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          {classification?.ledgerVersion === 'LEGACY_RUPEES'
            ? 'Legacy rupee ledger detected. This student continues through the existing legacy fee workflow; no V2 payment or relief API is called.'
            : 'Ledger classification is mixed, invalid, or unavailable. Financial actions are blocked until the authoritative ledger identity is resolved.'}
        </div>
      ) : !ledgerData ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">No V2 ledger data is available for this selected session.</div>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <div className="grid min-w-[230px] flex-1 grid-cols-2 gap-2">
              <div className="rounded-xl bg-zinc-50 p-3"><span className="text-[10px] font-bold uppercase text-zinc-500">Total fee</span><p className="mt-1 text-sm font-black">{money(ledgerData.ledger.totalFeePaise)}</p></div>
              <div className="rounded-xl bg-zinc-50 p-3"><span className="text-[10px] font-bold uppercase text-zinc-500">Outstanding</span><p className="mt-1 text-sm font-black text-orange-600">{money(ledgerData.ledger.outstandingPaise)}</p></div>
            </div>
          </div>

          <section className="rounded-xl border border-zinc-200 bg-white p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><h4 className="text-xs font-black text-zinc-800">Transport Summary</h4><p className="text-[10px] text-zinc-500">{activeTransportAssignment?.isEnabled ? 'Assigned · ' + money(activeTransportAssignment.amountPaise) + ' per month' : 'No active transport assignment'} · Outstanding billed transport: {transportOutstandingPaise <= BigInt(Number.MAX_SAFE_INTEGER) ? money(Number(transportOutstandingPaise)) : '—'}</p></div>
              <button type="button" onClick={openTransportEditor} disabled={!selectedClassId || !transportFeeHeads.length || student?.transportMode !== 'School Bus'} className="rounded-lg border border-zinc-200 px-3 py-2 text-[10px] font-black text-zinc-700 disabled:opacity-40">Edit Transport Fee</button>
            </div>
            {eligibleTransportItems.length > 0 && <label className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[10px] font-bold text-slate-700"><input type="checkbox" checked={transportIncluded} onChange={(event) => toggleTransportItems(event.target.checked)} /> Include eligible transport dues in this payment ({eligibleTransportItems.length} items)</label>}
            {transportFeeItems.length > 0 && <div className="flex flex-wrap gap-1">{transportFeeItems.map((item) => <span key={item.itemKey} className="rounded-md bg-slate-50 px-2 py-1 text-[9px] text-slate-600">{item.billingMonth}: {item.billingStatus} · {money(item.outstandingAmountPaise)}</span>)}</div>}
            {student?.transportMode !== 'School Bus' && <p className="text-[10px] text-amber-700">Transport assignment editing is unavailable because this student is not assigned to School Bus transport.</p>}
          </section>
          {transportEditorOpen && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4" role="presentation">
            <section role="dialog" aria-modal="true" aria-labelledby="v2-transport-title" className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl space-y-3">
              <div className="flex items-center justify-between"><h3 id="v2-transport-title" className="text-sm font-black text-slate-900">Amend Transport Assignment</h3><button type="button" onClick={() => setTransportEditorOpen(false)} className="rounded-lg border px-2 py-1 text-xs">Close</button></div>
              <p className="text-[10px] text-slate-500">A new immutable assignment version is created from the effective date. Previously billed fee items remain unchanged.</p>
              <label className="block text-xs font-bold text-slate-600">Transport fee head<select value={transportFeeHeadId} onChange={(event) => setTransportFeeHeadId(event.target.value)} className="mt-1 w-full rounded-lg border p-2.5">{transportFeeHeads.map((head) => <option key={head._id} value={head._id}>{head.name} · {head.code}</option>)}</select></label>
              <label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={transportEnabled} onChange={(event) => setTransportEnabled(event.target.checked)} /> Transport enabled</label>
              <label className="block text-xs font-bold text-slate-600">New monthly amount (₹)<input type="number" min="0.01" step="0.01" value={transportAmount} disabled={!transportEnabled} onChange={(event) => setTransportAmount(event.target.value)} className="mt-1 w-full rounded-lg border p-2.5" /></label>
              <label className="block text-xs font-bold text-slate-600">Effective from<input type="date" value={transportEffectiveFrom} onChange={(event) => setTransportEffectiveFrom(event.target.value)} className="mt-1 w-full rounded-lg border p-2.5" /></label>
              <label className="block text-xs font-bold text-slate-600">Reason (required)<textarea rows="2" value={transportReason} onChange={(event) => setTransportReason(event.target.value)} className="mt-1 w-full rounded-lg border p-2.5" placeholder="Explain why the transport rate changes..." /></label>
              <div className="flex justify-end gap-2"><button type="button" onClick={() => setTransportEditorOpen(false)} className="rounded-lg border px-3 py-2 text-xs font-bold">Cancel</button><button type="button" disabled={transportSaving || transportReason.trim().length < 8 || (transportEnabled && !amountToPaise(transportAmount))} onClick={saveTransportAmendment} className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-black text-white disabled:opacity-40">{transportSaving ? 'Saving...' : 'Save version'}</button></div>
            </section>
          </div>}
          {customFeeEditorOpen && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4" role="presentation">
            <section role="dialog" aria-modal="true" aria-labelledby="v2-custom-fee-title" className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl space-y-3">
              <div className="flex items-center justify-between"><h3 id="v2-custom-fee-title" className="text-sm font-black text-slate-900">Add Custom V2 Fee</h3><button type="button" onClick={() => setCustomFeeEditorOpen(false)} className="rounded-lg border px-2 py-1 text-xs">Close</button></div>
              <p className="text-[10px] text-slate-500">Uses an existing institute-scoped CUSTOM/OTHER fee head and appends an audited paise-based item to the verified V2 ledger. No legacy fee endpoint is used.</p>
              <label className="block text-xs font-bold text-slate-600">Fee head<select value={customFeeHeadId} onChange={(event) => { setCustomFeeHeadId(event.target.value); setCustomFeePreview(null); }} className="mt-1 w-full rounded-lg border p-2.5">{customFeeHeads.map((head) => <option key={head._id} value={head._id}>{head.name} · {head.code}</option>)}</select></label>
              <label className="block text-xs font-bold text-slate-600">Description<input value={customFeeDescription} maxLength={240} onChange={(event) => { setCustomFeeDescription(event.target.value); setCustomFeePreview(null); }} className="mt-1 w-full rounded-lg border p-2.5" /></label>
              <label className="block text-xs font-bold text-slate-600">Amount (₹)<input type="number" min="0.01" step="0.01" value={customFeeAmount} onChange={(event) => { setCustomFeeAmount(event.target.value); setCustomFeePreview(null); }} className="mt-1 w-full rounded-lg border p-2.5" /></label>
              <div className="grid grid-cols-2 gap-2"><label className="block text-xs font-bold text-slate-600">Billing period<input type="month" value={customFeePeriod} onChange={(event) => { setCustomFeePeriod(event.target.value); setCustomFeePreview(null); }} className="mt-1 w-full rounded-lg border p-2.5" /></label><label className="block text-xs font-bold text-slate-600">Due date<input type="date" value={customFeeDueDate} onChange={(event) => { setCustomFeeDueDate(event.target.value); setCustomFeePeriod(event.target.value.slice(0, 7)); setCustomFeePreview(null); }} className="mt-1 w-full rounded-lg border p-2.5" /></label></div>
              {customFeePreview && <div className="rounded-xl bg-indigo-50 p-3 text-xs text-indigo-900"><b>Preview confirmed by backend</b><p>{customFeePreview.feeHead.name} · {customFeePreview.billingPeriod} · {money(customFeePreview.amountPaise)}</p>{customFeePreview.alreadyCreated && <p>This idempotency key already identifies an existing item.</p>}</div>}
              {!status?.financialWritesEnabled && <p className="text-[10px] font-semibold text-amber-700">V2 financial writes are disabled. Preview is available; create/cancel actions remain locked.</p>}
              <div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={() => setCustomFeeEditorOpen(false)} className="rounded-lg border px-3 py-2 text-xs font-bold">Cancel</button><button type="button" onClick={previewCustomFee} disabled={!customFeeHeadId || !amountToPaise(customFeeAmount) || customFeeDescription.trim().length < 3 || !customFeePeriod || !customFeeDueDate} className="rounded-lg border border-indigo-200 px-3 py-2 text-xs font-bold text-indigo-700 disabled:opacity-40">Preview</button><button type="button" onClick={createCustomFee} disabled={!customFeePreview || !status?.financialWritesEnabled || customFeeSaving || customFeePreview.alreadyCreated} className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-black text-white disabled:opacity-40">{customFeeSaving ? 'Saving...' : 'Create fee'}</button></div>
            </section>
          </div>}
          {reversalTarget && <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/55 p-4" role="presentation">
            <section role="dialog" aria-modal="true" aria-labelledby="v2-reversal-request-title" className="w-full max-w-xl rounded-2xl bg-white p-5 shadow-2xl space-y-3">
              <div className="flex items-center justify-between gap-2"><h3 id="v2-reversal-request-title" className="text-sm font-black text-slate-900">Request Payment Reversal</h3><button type="button" onClick={() => setReversalTarget(null)} className="rounded-lg border px-2 py-1 text-xs">Close</button></div>
              <p className="text-xs text-slate-600">Original receipt: <b>{reversalTarget.receiptNumber || reversalTarget.transactionId}</b> · {money(reversalTarget.amountPaise)} · {reversalTarget.paymentMode}</p>
              <label className="block text-xs font-bold text-slate-600">Reversal amount (₹)<input type="number" min="0.01" step="0.01" value={reversalAmount} onChange={(event) => { setReversalAmount(event.target.value); setReversalPreview(null); reversalIdempotencyKeyRef.current = null; }} className="mt-1 w-full rounded-lg border p-2.5" /></label>
              <label className="block text-xs font-bold text-slate-600">Reason (required)<textarea rows="3" maxLength={500} value={reversalReason} onChange={(event) => setReversalReason(event.target.value)} className="mt-1 w-full rounded-lg border p-2.5" placeholder="Explain why this payment reversal is requested..." /></label>
              <button type="button" onClick={previewReversalRequest} disabled={reversalPreviewLoading || !amountToPaise(reversalAmount)} className="rounded-lg border border-indigo-200 px-3 py-2 text-xs font-bold text-indigo-700 disabled:opacity-40">{reversalPreviewLoading ? 'Checking allocation...' : 'Preview reversal'}</button>
              {reversalPreview && <div className="space-y-2 rounded-xl bg-indigo-50 p-3 text-xs text-indigo-900"><div className="flex justify-between font-black"><span>Reversal impact</span><span>{money(reversalPreview.amountPaise)}</span></div>{(reversalPreview.allocationImpact || []).map((impact) => <div key={impact.feeItemKey} className="flex justify-between gap-2"><span>{impact.feeHead} · {impact.period}</span><b>{money(impact.reversalAmountPaise)}</b></div>)}<p>Remaining reversible: {money(reversalPreview.remainingReversiblePaise)}</p></div>}
              {!status?.canAcceptPayments && <p className="text-[10px] font-semibold text-amber-700">Reversal requests are locked while V2 payment writes are disabled. Preview remains read-only.</p>}
              <div className="flex justify-end gap-2"><button type="button" onClick={() => setReversalTarget(null)} className="rounded-lg border px-3 py-2 text-xs font-bold">Cancel</button><button type="button" onClick={submitReversalRequest} disabled={!status?.canAcceptPayments || !reversalPreview || reversalReason.trim().length < 8 || reversalSubmitting} className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-black text-white disabled:opacity-40">{reversalSubmitting ? 'Submitting...' : 'Submit reversal request'}</button></div>
            </section>
          </div>}
          {!ledgerData.academicSession.feeCollectionEnabled && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-800">V2 collection is not enabled for this academic session. Preview is available; payment submission is blocked.</div>}
          {status && !status.canAcceptPayments && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-800"><b>Payment safety lock:</b> {status.reason || 'Required transaction infrastructure is not ready.'} No V2 payment can be recorded.</div>}

          <div className="grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
            <div className="space-y-2">
              <div className="flex items-center justify-between"><h4 className="text-sm font-black text-zinc-800">Select fee items / back dues</h4><span className="text-[11px] font-bold text-zinc-500">{selectedItems.length} selected</span></div>
              <div className="flex flex-wrap gap-1">
                {[['MONTHLY', 'April–March'], ['BACK_DUE', 'Previous Back Dues'], ['ALL', 'All Items']].map(([key, label]) => <button key={key} type="button" onClick={() => setItemView(key)} className={'rounded-lg border px-2.5 py-1.5 text-[9px] font-black ' + (itemView === key ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-zinc-200 bg-white text-zinc-600')}>{label}</button>)}
              </div>
              <div className="max-h-[430px] space-y-3 overflow-y-auto pr-1">
                {itemView === 'MONTHLY' && <>
                  <div className="grid grid-cols-2 gap-2">
                    {monthGrid.months.map((month) => <section key={month.key} className="min-w-0 rounded-xl border border-zinc-200 bg-white p-2.5">
                      <div className="mb-2 flex items-center justify-between gap-1"><b className="text-[10px] font-black text-zinc-700">{month.label}</b><span className="rounded-md bg-zinc-100 px-1.5 py-0.5 text-[8px] font-black">{month.status}</span></div>
                      {month.items.length ? <div className="space-y-1.5">{month.items.map(renderFeeItem)}</div> : <p className="py-2 text-center text-[9px] font-semibold text-zinc-400">NOT_BILLED</p>}
                    </section>)}
                  </div>
                  {monthGrid.otherItems.length > 0 && <section className="rounded-xl border border-zinc-200 p-2.5"><h5 className="mb-2 text-[10px] font-black text-zinc-600">Other periods / Installments</h5><div className="space-y-1.5">{monthGrid.otherItems.map(renderFeeItem)}</div></section>}
                </>}
                {itemView === 'BACK_DUE' && (previousDueItems.length ? <div className="space-y-2">{previousDueItems.map(renderFeeItem)}</div> : <p className="rounded-xl border border-dashed p-5 text-center text-xs text-zinc-500">No previous unpaid billing periods were found.</p>)}
                {itemView === 'ALL' && (items.length ? <div className="space-y-2">{items.map(renderFeeItem)}</div> : <p className="rounded-xl border border-dashed p-5 text-center text-xs text-zinc-500">No V2 billing items are available.</p>)}
              </div>
            </div>

            <div className="space-y-4 rounded-xl border border-zinc-200 p-4">
              <h4 className="text-sm font-black text-zinc-800">Payment details</h4>
              <label className="block text-xs font-bold text-zinc-600">Amount (₹)
                <input type="number" min="0.01" step="0.01" value={amount} onChange={(event) => { setAmount(event.target.value); setPreview(null); idempotencyKeyRef.current = null; }} className="mt-1.5 w-full rounded-xl border border-zinc-200 px-3 py-2.5 text-sm" placeholder="0.00"/>
              </label>
              <p className="text-[11px] text-zinc-500">Selected outstanding: <b>{money(selectedOutstanding)}</b></p>
              <label className="block text-xs font-bold text-zinc-600">Payment method
                <select value={paymentMethod} onChange={(event) => { setPaymentMethod(event.target.value); setPreview(null); idempotencyKeyRef.current = null; }} className="mt-1.5 w-full rounded-xl border border-zinc-200 px-3 py-2.5 text-sm">
                  <option value="CASH">Cash</option><option value="UPI">UPI</option><option value="CARD">Card</option><option value="BANK_TRANSFER">Bank transfer</option><option value="ONLINE">Online (pending gateway confirmation)</option>
                </select>
              </label>
              {paymentMethod !== 'CASH' && <label className="block text-xs font-bold text-zinc-600">Transaction reference (optional)
                <input value={transactionReference} onChange={(event) => { setTransactionReference(event.target.value); idempotencyKeyRef.current = null; }} maxLength={120} className="mt-1.5 w-full rounded-xl border border-zinc-200 px-3 py-2.5 text-sm"/>
              </label>}
              {paymentMethod === 'BANK_TRANSFER' && <label className="block text-xs font-bold text-zinc-600">Bank reference (optional)
                <input value={bankReference} onChange={(event) => { setBankReference(event.target.value); idempotencyKeyRef.current = null; }} maxLength={120} className="mt-1.5 w-full rounded-xl border border-zinc-200 px-3 py-2.5 text-sm"/>
              </label>}
              <label className="block text-xs font-bold text-zinc-600">Notes
                <textarea value={notes} onChange={(event) => { setNotes(event.target.value); idempotencyKeyRef.current = null; }} maxLength={1000} rows={2} className="mt-1.5 w-full rounded-xl border border-zinc-200 px-3 py-2.5 text-sm"/>
              </label>
              <button type="button" onClick={getPreview} disabled={previewLoading || !selectedItems.length || !amountPaise} className="flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 px-4 py-3 text-xs font-black text-indigo-700 disabled:opacity-40">{previewLoading ? <Loader2 size={15} className="animate-spin"/> : <CreditCard size={15}/>} Preview allocation</button>
              {preview && <div className="space-y-2 rounded-xl bg-indigo-50 p-3">
                <div className="flex justify-between text-xs font-black text-indigo-900"><span>Proposed payment</span><span>{money(preview.amountPaise)}</span></div>
                {preview.selectedItems.map((item) => {
                  const finalStatus = item.remainingAfterPaymentPaise === 0 ? (item.waivedAmountPaise > 0 ? 'WAIVED' : 'PAID') : (item.proposedAllocationPaise > 0 ? 'PARTIAL' : 'DUE');
                  return <div key={item.itemKey} className="rounded-lg border border-indigo-100 bg-white/70 p-2.5 text-[10px] text-indigo-900">
                    <div className="flex flex-wrap justify-between gap-2"><b>{item.snapshot?.feeHeadName || item.billingMonth} · {item.billingMonth}</b><b>{finalStatus}</b></div>
                    <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 text-indigo-700 sm:grid-cols-4">
                      <span>Original: {money(item.originalAmountPaise)}</span>
                      <span>Previously paid: {money(item.previouslyPaidPaise)}</span>
                      <span>Current allocation: {money(item.proposedAllocationPaise)}</span>
                      <span>Remaining: {money(item.remainingAfterPaymentPaise)}</span>
                    </div>
                  </div>;
                })}
                <div className="flex justify-between border-t border-indigo-200 pt-2 text-xs font-black text-indigo-900"><span>Remaining selected balance</span><span>{money(preview.remainingSelectedBalancePaise)}</span></div>
                {preview.onlineRequiresGatewayConfirmation && <p className="text-[10px] font-bold text-amber-700">Online method creates a pending record only. No gateway success is assumed and no fee balance is settled.</p>}
              </div>}
              <button type="button" onClick={submitPayment} disabled={!canCollect || !preview} className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-xs font-black text-white disabled:cursor-not-allowed disabled:opacity-40">
                {submitting ? <Loader2 size={15} className="animate-spin"/> : <CheckCircle2 size={15}/>} {submitting ? 'Processing securely...' : 'Confirm V2 payment'}
              </button>
              {!status?.canAcceptPayments && <p className="text-[10px] text-zinc-500">Collection remains disabled until the feature flag, MongoDB transactions and required unique indexes are verified.</p>}
            </div>
          </div>

          {lastReceipt && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            <div className="flex items-center gap-2 font-black"><Receipt size={17}/>{lastReceipt.pending ? 'Online payment pending' : 'Payment receipt identity saved'}</div>
            <p className="mt-1 text-xs">Reference: {lastReceipt.transaction.receiptNumber || lastReceipt.transaction.transactionId}</p>
            <p className="text-xs">Amount: {money(lastReceipt.transaction.amountPaise)} · Status: {lastReceipt.transaction.status}</p>
            {!lastReceipt.pending && lastReceipt.transaction.receiptNumber && <button type="button" onClick={() => downloadReceiptPdf(lastReceipt.transaction.receiptNumber)} className="mt-3 inline-flex items-center gap-2 rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-black text-emerald-800"><Download size={14}/> Download V2 receipt PDF</button>}
          </div>}

          <div className="border-t border-zinc-100 pt-4">
            <div className="mb-3 flex items-center gap-2"><Clock3 size={16} className="text-zinc-500"/><h4 className="text-sm font-black text-zinc-800">V2 payment history</h4></div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[650px] text-left text-xs">
                <thead><tr className="border-b text-[10px] uppercase text-zinc-500"><th className="py-2">Date</th><th>Receipt / reference</th><th>Method</th><th>Collector</th><th>Status</th><th>Allocation</th><th className="text-right">Amount</th></tr></thead>
                <tbody>{history.map((transaction) => <tr key={transaction._id} className="border-b border-zinc-100"><td className="py-2.5">{transaction.paymentDate ? new Date(transaction.paymentDate).toLocaleDateString('en-IN') : '—'}</td><td className="font-bold">{transaction.receiptNumber || transaction.transactionId}{transaction.status === 'Paid' && transaction.receiptNumber && <button type="button" onClick={() => downloadReceiptPdf(transaction.receiptNumber)} className="mt-1 flex items-center gap-1 text-[10px] font-bold text-indigo-700"><Download size={11}/> PDF</button>}{transaction.status === 'Paid' && <button type="button" onClick={() => openReversalRequest(transaction)} title={!status?.canAcceptPayments ? 'Preview only; V2 reversal writes are disabled by the current safety policy' : 'Request audited reversal'} className="mt-1 block text-[10px] font-bold text-rose-700 disabled:opacity-40">Request reversal</button>}</td><td>{transaction.paymentMode}</td><td>{transaction.collector?.name || transaction.collector?.fullName || transaction.collector?.email || '—'}</td><td>{transaction.status}</td><td><details><summary className="cursor-pointer font-bold text-indigo-700">View ({transaction.allocations?.length || 0})</summary><div className="min-w-40 space-y-1 py-2">{(transaction.allocations || []).map((allocation) => <div key={allocation._id} className="flex justify-between gap-3 text-[10px]"><span>{allocation.billingMonth} · {allocation.feeItemKey} {allocation.status === 'REVERSED' ? '(reversal)' : ''}</span><b>{money(allocation.allocatedAmountPaise)}</b></div>)}</div></details></td><td className="text-right font-black">{money(transaction.amountPaise)}</td></tr>)}
                  {!history.length && <tr><td colSpan="7" className="py-5 text-center text-zinc-500">No V2 payment transactions found.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

          <section className="border-t border-zinc-100 pt-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><h4 className="text-sm font-black text-zinc-800">Statement Breakdown</h4><p className="text-[10px] text-zinc-500">Authoritative V2 fee-item balances in integer paise, displayed as INR.</p></div>
              <div className="flex flex-wrap gap-1">
                {['ALL', 'DUE', 'UPCOMING', 'PAID', 'WAIVED', 'PARTIAL'].map((filter) => <button key={filter} type="button" onClick={() => setStatementFilter(filter)} className={`rounded-lg border px-2.5 py-1.5 text-[9px] font-black ${statementFilter === filter ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-zinc-200 bg-white text-zinc-600'}`}>{filter}</button>)}
              </div>
            </div>
            <div className="max-h-[340px] overflow-auto rounded-xl border border-zinc-200">
              <table className="w-full min-w-[760px] text-left text-[11px]">
                <thead className="sticky top-0 bg-zinc-50 text-[9px] uppercase text-zinc-500"><tr><th className="p-2.5">Period / Fee head</th><th className="p-2.5 text-right">Billed</th><th className="p-2.5 text-right">Paid</th><th className="p-2.5 text-right">Waived</th><th className="p-2.5 text-right">Reversed</th><th className="p-2.5 text-right">Outstanding</th><th className="p-2.5">Status</th></tr></thead>
                <tbody>{statementItems.map((item) => <tr key={item.itemKey} className="border-t border-zinc-100">
                  <td className="p-2.5"><b>{item.snapshot?.feeHeadName || item.feeHead?.name || 'Fee item'}</b><span className="block text-[10px] text-zinc-500">{item.billingMonth}</span></td>
                  <td className="p-2.5 text-right">{money(item.amountPaise)}</td>
                  <td className="p-2.5 text-right">{money(item.paidAmountPaise)}</td>
                  <td className="p-2.5 text-right">{money(item.waivedAmountPaise)}</td>
                  <td className="p-2.5 text-right">{money(reversedByItem.get(item.itemKey) || 0)}</td>
                  <td className="p-2.5 text-right font-black">{money(item.outstandingAmountPaise)}</td>
                  <td className="p-2.5"><span className="rounded-md bg-zinc-100 px-2 py-1 text-[9px] font-black">{item.billingStatus}</span></td>
                </tr>)}
                {!statementItems.length && <tr><td colSpan="7" className="p-5 text-center text-zinc-500">No fee items match this status.</td></tr>}</tbody>
              </table>
            </div>
          </section>

          <section className="border-t border-zinc-100 pt-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><h4 className="text-sm font-black text-zinc-800">Fee Activity & Adjustments</h4><p className="text-[10px] text-zinc-500">Payments, approved concessions, settlements and their audit trail.</p></div>
              <div className="flex flex-wrap gap-1">
                {['PAYMENTS', 'WAIVED', 'ALL'].map((tab) => <button key={tab} type="button" onClick={() => setActivityTab(tab)} className={`rounded-lg border px-2.5 py-1.5 text-[9px] font-black ${activityTab === tab ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-zinc-200 bg-white text-zinc-600'}`}>{tab === 'WAIVED' ? 'Waived Fees' : tab === 'ALL' ? 'All Activity' : 'Payments'}</button>)}
              </div>
            </div>
            <div className="overflow-x-auto rounded-xl border border-zinc-200">
              <table className="w-full min-w-[900px] text-left text-[11px]">
                <thead className="bg-zinc-50 text-[9px] uppercase text-zinc-500"><tr><th className="p-2.5">Recorded</th><th className="p-2.5">Fee period / head</th><th className="p-2.5">Activity</th><th className="p-2.5">Reference</th><th className="p-2.5">Status</th><th className="p-2.5">Actor</th><th className="p-2.5">Reason</th><th className="p-2.5 text-right">Amount</th></tr></thead>
                <tbody>{activityRows.map((row) => <tr key={row.id} className="border-t border-zinc-100 align-top">
                  <td className="p-2.5 whitespace-nowrap">{row.occurredAt ? new Date(row.occurredAt).toLocaleDateString('en-IN') : '—'}</td><td className="p-2.5">{[...(row.feePeriods || []), ...(row.feeHeads || [])].join(' · ') || '—'}</td><td className="p-2.5 font-bold">{String(row.eventType || '').replaceAll('_', ' ')}</td><td className="p-2.5">{String(row.reference || '—').slice(0, 32)}</td><td className="p-2.5">{row.eventStatus || '—'}</td><td className="p-2.5">{row.actor || '—'}</td><td className="p-2.5 max-w-[180px] whitespace-normal">{row.reason || '—'}</td><td className="p-2.5 text-right font-black">{money(row.amountPaise || 0)}</td>
                </tr>)}
                {!activityRows.length && <tr><td colSpan="8" className="p-5 text-center text-zinc-500">No activity records found for this student/session.</td></tr>}</tbody>
              </table>
            </div>
            {activityFeed.hasMore && <div className="flex justify-center"><button type="button" onClick={loadMoreActivity} className="rounded-lg border border-zinc-200 px-3 py-2 text-[10px] font-bold text-zinc-600">Load more activity</button></div>}
          </section>
        </>
      )}
    </section>
  );
};

export default V2FeePaymentWorkspace;
