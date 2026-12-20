import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, ClipboardList, FileClock, History, Loader2, RefreshCw, ShieldCheck, Wallet } from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';

const money = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format((Number(value) || 0) / 100);
const toPaise = (value) => {
  const text = String(value ?? '').trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return 0;
  const [rupees, fraction = ''] = text.split('.');
  const amount = (Number(rupees) * 100) + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(amount) && amount > 0 ? amount : 0;
};
const errorMessage = (error, fallback) => error.response?.data?.message || fallback;

const V2FeeReliefWorkspace = ({ student }) => {
  const { addToast } = useToast();
  const [sessions, setSessions] = useState([]);
  const [feeHeads, setFeeHeads] = useState([]);
  const [students, setStudents] = useState([]);
  const [sessionId, setSessionId] = useState('');
  const [studentId, setStudentId] = useState(student?._id || student?.id || '');
  const [studentSearch, setStudentSearch] = useState('');
  const [ledgerItems, setLedgerItems] = useState([]);
  const [status, setStatus] = useState(null);
  const [disallowSelfApproval, setDisallowSelfApproval] = useState(true);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [tab, setTab] = useState('request');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [scopeType, setScopeType] = useState('FEE_HEAD');
  const [feeHeadId, setFeeHeadId] = useState('');
  const [billingMonth, setBillingMonth] = useState('');
  const [feeItemKeys, setFeeItemKeys] = useState([]);
  const [waiverType, setWaiverType] = useState('FULL');
  const [percentage, setPercentage] = useState('50');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState(null);
  const [requests, setRequests] = useState([]);
  const [settlements, setSettlements] = useState([]);
  const [adjustments, setAdjustments] = useState([]);
  const [report, setReport] = useState(null);
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [rejectReason, setRejectReason] = useState('');
  const [settlementAmount, setSettlementAmount] = useState('');
  const [settlementType, setSettlementType] = useState('WRITE_OFF');
  const [settlementReason, setSettlementReason] = useState('');
  const [settlementReference, setSettlementReference] = useState('');

  const availableMonths = useMemo(() => [...new Set(ledgerItems.map((item) => item.billingMonth).filter(Boolean))], [ledgerItems]);
  const filteredStudents = useMemo(() => {
    const term = studentSearch.trim().toLowerCase();
    if (!term) return students.slice(0, 100);
    return students.filter((row) => [row.fullName, row.admissionNumber, row.rollNumber, row.className].join(' ').toLowerCase().includes(term)).slice(0, 100);
  }, [students, studentSearch]);

  const loadLedger = useCallback(async (nextStudentId = studentId, nextSessionId = sessionId) => {
    if (!nextStudentId || !nextSessionId) { setLedgerItems([]); return; }
    try {
      const response = await api.get('/fees/v2/ledger/' + encodeURIComponent(nextStudentId) + '/' + encodeURIComponent(nextSessionId));
      const items = response.data?.data?.ledger?.feeItems || [];
      setLedgerItems(items);
      setFeeItemKeys(items.filter((item) => Number(item.outstandingAmountPaise) > 0).map((item) => item.itemKey));
      setPreview(null);
    } catch (requestError) {
      setLedgerItems([]);
      setError(errorMessage(requestError, 'Selected student has no ready V2 fee ledger for this session.'));
    }
  }, [studentId, sessionId]);

  const loadLists = useCallback(async () => {
    if (!sessionId) return;
    const params = { academicSessionId: sessionId };
    const waiverParams = filterStatus === 'ALL' ? params : { ...params, status: filterStatus };
    const results = await Promise.allSettled([
      api.get('/fees/v2/relief/waivers', { params: waiverParams }),
      api.get('/fees/v2/relief/settlements', { params }),
      api.get('/fees/v2/relief/adjustments', { params }),
      api.get('/fees/v2/relief/reports', { params }),
    ]);
    if (results[0].status === 'fulfilled') setRequests(results[0].value.data?.data || []);
    if (results[1].status === 'fulfilled') setSettlements(results[1].value.data?.data || []);
    if (results[2].status === 'fulfilled') setAdjustments(results[2].value.data?.data || []);
    if (results[3].status === 'fulfilled') setReport(results[3].value.data?.data || null);
  }, [sessionId, filterStatus]);

  useEffect(() => {
    let cancelled = false;
    const initialize = async () => {
      setLoading(true);
      try {
        const results = await Promise.all([
          api.get('/fees/v2/relief/status'),
          api.get('/finance-setup/sessions'),
          api.get('/finance-setup/fee-heads'),
          api.get('/students?limit=2000'),
        ]);
        if (cancelled) return;
        setStatus(results[0].data?.data || null);
        const sessionRows = results[1].data?.data || [];
        setSessions(sessionRows);
        setFeeHeads((results[2].data?.data || []).filter((head) => head.isActive !== false));
        const studentData = results[3].data?.data;
        setStudents(Array.isArray(studentData?.students) ? studentData.students : (Array.isArray(studentData) ? studentData : []));
        const active = sessionRows.find((row) => row.isActive || row.status === 'ACTIVE') || sessionRows[0];
        if (active?._id) setSessionId(String(active._id));
      } catch (requestError) {
        if (!cancelled) setError(errorMessage(requestError, 'Unable to load Fee Relief workspace.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    initialize();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const current = student?._id || student?.id;
    if (current) setStudentId(String(current));
  }, [student?._id, student?.id]);

  useEffect(() => { if (studentId && sessionId) loadLedger(studentId, sessionId); }, [studentId, sessionId, loadLedger]);
  useEffect(() => {
    const selected = sessions.find((row) => String(row._id) === String(sessionId));
    setDisallowSelfApproval(selected?.concessionApprovalPolicy?.disallowSelfApproval !== false);
  }, [sessions, sessionId]);
  useEffect(() => { loadLists(); }, [loadLists]);

  const selectedItems = useMemo(() => {
    let rows = ledgerItems;
    if (scopeType === 'FEE_HEAD') rows = rows.filter((item) => String(item.feeHead) === String(feeHeadId));
    if (scopeType === 'FEE_ITEMS') rows = rows.filter((item) => feeItemKeys.includes(item.itemKey));
    if (billingMonth) rows = rows.filter((item) => String(item.billingMonth) === String(billingMonth));
    return rows;
  }, [ledgerItems, scopeType, feeHeadId, feeItemKeys, billingMonth]);

  const buildBody = () => {
    if (!studentId || !sessionId) throw new Error('Select a student and academic session.');
    if (scopeType === 'FEE_HEAD' && !feeHeadId) throw new Error('Select a fee head.');
    if (scopeType === 'FEE_ITEMS' && !selectedItems.length) throw new Error('Select at least one fee item.');
    const body = { studentId, academicSessionId: sessionId, scopeType, reason: reason.trim() };
    if (scopeType === 'FEE_HEAD') body.feeHeadId = feeHeadId;
    if (scopeType === 'FEE_ITEMS') body.feeItemKeys = selectedItems.map((item) => item.itemKey);
    if (billingMonth) body.billingMonth = billingMonth;
    body.waiverType = waiverType;
    if (waiverType === 'PERCENTAGE') body.percentage = Number(percentage);
    if (waiverType === 'FIXED') body.amountPaise = toPaise(amount);
    return body;
  };

  const previewWaiver = async () => {
    setBusy(true); setError('');
    try {
      const response = await api.post('/fees/v2/relief/waivers/preview', buildBody());
      setPreview(response.data?.data || null);
    } catch (requestError) {
      setPreview(null); setError(errorMessage(requestError, 'Unable to preview concession.'));
    } finally { setBusy(false); }
  };

  const saveWaiverDraft = async () => {
    setBusy(true); setError('');
    try {
      const body = buildBody();
      if (body.reason.length < 8) throw new Error('Enter a meaningful reason (at least 8 characters).');
      body.draft = true;
      body.requestIdempotencyKey = 'WVR-DRAFT-' + (window.crypto?.randomUUID ? window.crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(36).slice(2));
      await api.post('/fees/v2/relief/waivers', body);
      addToast('Waiver draft saved.', 'success');
      setPreview(null); await loadLists(); setTab('queue');
    } catch (requestError) {
      const message = errorMessage(requestError, requestError.message || 'Unable to save waiver draft.');
      setError(message); addToast(message, 'error');
    } finally { setBusy(false); }
  };

  const submitWaiver = async () => {
    if (!window.confirm('Submit this waiver request for approval? The fee ledger will change only after an authorized approval.')) return;
    setBusy(true); setError('');
    try {
      const body = buildBody();
      if (body.reason.length < 8) throw new Error('Enter a meaningful reason (at least 8 characters).');
      const key = window.crypto?.randomUUID ? window.crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(36).slice(2);
      body.requestIdempotencyKey = 'WVR-' + key;
      await api.post('/fees/v2/relief/waivers', body);
      addToast('Waiver request submitted for approval.', 'success');
      setReason(''); setPreview(null); await Promise.all([loadLists(), loadLedger()]);
      setTab('queue');
    } catch (requestError) {
      const message = errorMessage(requestError, requestError.message || 'Unable to submit waiver request.');
      setError(message); addToast(message, 'error');
    } finally { setBusy(false); }
  };

  const runAction = async (url, body, success) => {
    if (!window.confirm('Confirm: ' + success)) return;
    setBusy(true);
    try {
      await api.post(url, body || {});
      addToast(success, 'success');
      await Promise.all([loadLists(), loadLedger()]);
    } catch (requestError) {
      const message = errorMessage(requestError, 'The requested action could not be completed.');
      setError(message); addToast(message, 'error');
    } finally { setBusy(false); }
  };

  const submitSettlement = async (draft = false) => {
    if (!window.confirm(draft ? 'Save this settlement as a draft?' : 'Submit this settlement request for approval? The fee ledger changes only after approval.')) return;
    setBusy(true); setError('');
    try {
      if (!studentId || !sessionId) throw new Error('Select a student and academic session.');
      if (settlementReason.trim().length < 8) throw new Error('Enter a meaningful settlement reason (at least 8 characters).');
      const amountPaise = toPaise(settlementAmount);
      if (!amountPaise) throw new Error('Enter a valid settlement amount in rupees.');
      const body = {
        studentId, academicSessionId: sessionId, scopeType,
        ...(scopeType === 'FEE_HEAD' ? { feeHeadId } : {}),
        ...(scopeType === 'FEE_ITEMS' ? { feeItemKeys: selectedItems.map((item) => item.itemKey) } : {}),
        ...(billingMonth ? { billingMonth } : {}),
        amountPaise, reason: settlementReason.trim(), settlementReference: settlementReference.trim(),
        requestIdempotencyKey: 'SET-' + (window.crypto?.randomUUID ? window.crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(36).slice(2)),
        adjustmentType: settlementType,
        ...(draft ? { draft: true } : {}),
      };
      await api.post('/fees/v2/relief/settlements', body);
      addToast(draft ? 'Settlement draft saved.' : 'Settlement request submitted for approval.', 'success');
      setSettlementAmount(''); setSettlementReason(''); setSettlementReference('');
      await loadLists(); setTab('settlements');
    } catch (requestError) {
      const message = errorMessage(requestError, requestError.message || 'Unable to submit settlement.');
      setError(message); addToast(message, 'error');
    } finally { setBusy(false); }
  };

  const saveApprovalPolicy = async () => {
    if (!sessionId) return;
    setSavingPolicy(true);
    try {
      await api.patch('/finance-setup/sessions/' + encodeURIComponent(sessionId), { concessionApprovalPolicy: { disallowSelfApproval } });
      setSessions((rows) => rows.map((row) => String(row._id) === String(sessionId) ? { ...row, concessionApprovalPolicy: { ...(row.concessionApprovalPolicy || {}), disallowSelfApproval } } : row));
      addToast('Concession approval policy saved.', 'success');
    } catch (requestError) { addToast(errorMessage(requestError, 'Unable to save approval policy.'), 'error'); }
    finally { setSavingPolicy(false); }
  };

  const loadStudentHistory = async () => {
    if (!studentId) { addToast('Select a student first.', 'error'); return; }
    setBusy(true);
    try {
      const response = await api.get('/fees/v2/relief/students/' + encodeURIComponent(studentId) + '/history', { params: { academicSessionId: sessionId } });
      setRequests(response.data?.data?.waivers || []);
      setSettlements(response.data?.data?.settlements || []);
    } catch (requestError) { addToast(errorMessage(requestError, 'Unable to load student history.'), 'error'); }
    finally { setBusy(false); }
  };

  const tabs = [
    ['request', 'New Waiver', ShieldCheck], ['queue', 'Approval Queue', ClipboardList],
    ['history', 'Student Relief', History], ['settlements', 'Settlements', Wallet],
    ['adjustments', 'Adjustment History', FileClock], ['reports', 'Reports', CheckCircle2],
  ];

  if (loading) return <div className="lg:col-span-12 rounded-2xl border bg-white p-6 flex items-center gap-3 text-sm text-slate-500"><Loader2 className="animate-spin" size={18} /> Loading Waiver & Settlement Management...</div>;
  if (!status?.canWrite) return null;

  return (
    <section className="lg:col-span-12 rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <header className="p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div><h3 className="font-black text-slate-900 flex items-center gap-2"><ShieldCheck className="text-emerald-600" size={19} /> Waiver, Concession & Settlement</h3><p className="text-xs text-slate-500 mt-1">V2 paise ledger relief. Legacy rupee records stay separate.</p></div>
        <div className="flex items-center gap-2 text-xs">
          <label className="flex items-center gap-2 text-[11px] text-slate-600"><input type="checkbox" checked={disallowSelfApproval} onChange={(event) => setDisallowSelfApproval(event.target.checked)} /> Different approver required</label>
          <button disabled={savingPolicy || !sessionId} onClick={saveApprovalPolicy} className="rounded-lg border px-2 py-1.5 text-[11px] font-bold disabled:opacity-50">{savingPolicy ? 'Saving...' : 'Save policy'}</button>
          {status?.canWrite ? <span className="rounded-full px-3 py-1 bg-emerald-50 text-emerald-700 font-bold">Transactions available</span> : <span className="rounded-full px-3 py-1 bg-amber-50 text-amber-700 font-bold">Financial writes blocked</span>}
          <button onClick={() => Promise.all([loadLists(), loadLedger()])} className="p-2 rounded-lg border hover:bg-slate-50" title="Refresh"><RefreshCw size={15} /></button>
        </div>
      </header>
      {!status?.canWrite && <div className="mx-5 mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 flex gap-2 text-xs text-amber-800"><AlertCircle size={16} className="shrink-0" /><span>{status?.reason || 'MongoDB replica set or sharded-cluster transactions are required. No sequential-write fallback is allowed.'}</span></div>}
      {error && <div role="alert" className="mx-5 mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{error}</div>}
      <nav className="px-5 pt-4 flex flex-wrap gap-2 border-b border-slate-100">
        {tabs.map(([key, label]) => <button key={key} onClick={() => { setTab(key); setError(''); }} className={'inline-flex items-center gap-2 px-3 py-2 rounded-t-lg text-xs font-bold border-b-2 ' + (tab === key ? 'border-emerald-600 text-emerald-700 bg-emerald-50' : 'border-transparent text-slate-500 hover:text-slate-800')}>{label}</button>)}
      </nav>

      <div className="p-5 space-y-4">
        {(tab === 'request' || tab === 'settlements' || tab === 'history') && <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="text-xs font-bold text-slate-600">Academic session<select value={sessionId} onChange={(event) => setSessionId(event.target.value)} className="mt-1 w-full rounded-lg border p-2.5 text-sm bg-white"><option value="">Select session</option>{sessions.map((row) => <option key={row._id} value={row._id}>{row.sessionName}</option>)}</select></label>
          <label className="text-xs font-bold text-slate-600">Search student<input value={studentSearch} onChange={(event) => setStudentSearch(event.target.value)} placeholder="Name, admission no., roll no. or class" className="mt-1 w-full rounded-lg border p-2.5 text-sm" /><select value={studentId} onChange={(event) => setStudentId(event.target.value)} className="mt-1 w-full rounded-lg border p-2.5 text-sm bg-white"><option value="">Select student</option>{filteredStudents.map((row) => <option key={row._id} value={row._id}>{row.fullName} · {row.admissionNumber || row.rollNumber || ''} · {row.className || ''}</option>)}</select></label>
          <label className="text-xs font-bold text-slate-600">Concession scope<select value={scopeType} onChange={(event) => { setScopeType(event.target.value); setPreview(null); }} className="mt-1 w-full rounded-lg border p-2.5 text-sm bg-white"><option value="FEE_HEAD">Selected fee head</option><option value="FEE_ITEMS">Selected billing items</option><option value="SESSION_WIDE">Session-wide (all fee heads for this student)</option></select></label>
          {scopeType === 'FEE_HEAD' && <label className="text-xs font-bold text-slate-600">Fee head (database driven)<select value={feeHeadId} onChange={(event) => { setFeeHeadId(event.target.value); setPreview(null); }} className="mt-1 w-full rounded-lg border p-2.5 text-sm bg-white"><option value="">Select fee head</option>{feeHeads.map((head) => <option key={head._id} value={head._id}>{head.name} · {head.category}</option>)}</select></label>}
          <label className="text-xs font-bold text-slate-600">Billing month / installment<select value={billingMonth} onChange={(event) => { setBillingMonth(event.target.value); setPreview(null); }} className="mt-1 w-full rounded-lg border p-2.5 text-sm bg-white"><option value="">All eligible periods</option>{availableMonths.map((month) => <option key={month} value={month}>{month}</option>)}</select></label>
          {scopeType === 'FEE_ITEMS' && <div className="md:col-span-3 rounded-xl border p-3"><p className="text-xs font-bold text-slate-600 mb-2">Select fee items</p><div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-44 overflow-y-auto">{ledgerItems.map((item) => <label key={item.itemKey} className="flex items-center gap-2 text-xs p-2 rounded-lg bg-slate-50"><input type="checkbox" checked={feeItemKeys.includes(item.itemKey)} onChange={(event) => setFeeItemKeys((prev) => event.target.checked ? [...prev, item.itemKey] : prev.filter((key) => key !== item.itemKey))} /><span className="min-w-0 flex-1 truncate">{feeHeads.find((head) => String(head._id) === String(item.feeHead))?.name || item.itemKey} · {item.billingMonth}</span><b>{money(item.outstandingAmountPaise)}</b></label>)}</div></div>}
        </div>}

        {tab === 'request' && <>
          <div className="grid md:grid-cols-3 gap-3">
            <label className="text-xs font-bold text-slate-600">Waiver type<select value={waiverType} onChange={(event) => { setWaiverType(event.target.value); setPreview(null); }} className="mt-1 w-full rounded-lg border p-2.5 text-sm bg-white"><option value="FULL">Full waiver (100%)</option><option value="PERCENTAGE">Partial percentage</option><option value="FIXED">Fixed amount concession</option></select></label>
            {waiverType === 'PERCENTAGE' && <label className="text-xs font-bold text-slate-600">Percentage<input type="number" min="0.01" max="100" step="0.01" value={percentage} onChange={(event) => { setPercentage(event.target.value); setPreview(null); }} className="mt-1 w-full rounded-lg border p-2.5 text-sm" /></label>}
            {waiverType === 'FIXED' && <label className="text-xs font-bold text-slate-600">Concession amount (₹)<input type="number" min="0.01" step="0.01" value={amount} onChange={(event) => { setAmount(event.target.value); setPreview(null); }} className="mt-1 w-full rounded-lg border p-2.5 text-sm" /></label>}
            <label className="text-xs font-bold text-slate-600 md:col-span-3">Mandatory reason<textarea rows="2" value={reason} onChange={(event) => { setReason(event.target.value); setPreview(null); }} placeholder="Explain why this student requires fee relief..." className="mt-1 w-full rounded-lg border p-2.5 text-sm" /></label>
          </div>
          <div className="flex flex-wrap gap-2"><button disabled={busy || !status?.canWrite} onClick={previewWaiver} className="px-4 py-2 rounded-lg border text-xs font-bold disabled:opacity-50">Preview balance</button><button disabled={busy || !status?.canWrite} onClick={saveWaiverDraft} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-bold disabled:opacity-50">Save Draft</button><button disabled={busy || !preview || !status?.canWrite} onClick={submitWaiver} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold disabled:opacity-50">{busy ? 'Submitting...' : 'Submit waiver request'}</button></div>
          {preview && <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 grid grid-cols-2 md:grid-cols-4 gap-3 text-xs"><div><span className="text-slate-500">Eligible outstanding</span><b className="block text-slate-900 text-base mt-1">{money(preview.eligibleOutstandingPaise)}</b></div><div><span className="text-slate-500">Requested concession</span><b className="block text-emerald-700 text-base mt-1">{money(preview.requestedAmountPaise)}</b></div><div><span className="text-slate-500">Remaining payable</span><b className="block text-slate-900 text-base mt-1">{money(preview.remainingPayablePaise)}</b></div><div><span className="text-slate-500">Selected fee items</span><b className="block text-slate-900 text-base mt-1">{preview.feeItems?.length || 0}</b></div></div>}
        </>}

        {tab === 'queue' && <>
          <div className="flex flex-wrap justify-between gap-2 items-center"><h4 className="text-sm font-black text-slate-800">Waiver approval queue</h4><select value={filterStatus} onChange={(event) => setFilterStatus(event.target.value)} className="rounded-lg border p-2 text-xs"><option value="ALL">All statuses</option>{['DRAFT','PENDING','APPLIED','REJECTED','CANCELLED'].map((value) => <option key={value} value={value}>{value}</option>)}</select></div>
          <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-xs"><thead className="bg-slate-50 text-slate-500"><tr><th className="p-3 text-left">Student / session</th><th className="p-3 text-left">Fee head</th><th className="p-3 text-right">Requested</th><th className="p-3 text-left">Status</th><th className="p-3 text-left">Reason</th><th className="p-3 text-left">Action</th></tr></thead><tbody>{requests.map((row) => <tr key={row._id} className="border-t border-slate-100"><td className="p-3"><b>{row.studentId?.fullName || 'Student'}</b><span className="block text-slate-500">{row.academicYear}</span></td><td className="p-3">{row.feeHead?.name || row.scopeType || 'Fee relief'}</td><td className="p-3 text-right font-bold">{money(row.requestedAmountPaise)}</td><td className="p-3"><span className="rounded-full bg-slate-100 px-2 py-1 font-bold">{row.approvalStatus}</span></td><td className="p-3 max-w-[220px] truncate" title={row.reason}>{row.reason}</td><td className="p-3"><div className="flex flex-wrap gap-1">{row.approvalStatus === 'DRAFT' && <button disabled={busy || !status?.canWrite} onClick={() => runAction('/fees/v2/relief/waivers/' + row._id + '/submit', {}, 'Waiver draft submitted.')} className="px-2 py-1 rounded border font-bold">Submit</button>}{row.approvalStatus === 'PENDING' && <><button disabled={busy || !status?.canWrite} onClick={() => runAction('/fees/v2/relief/waivers/' + row._id + '/approve', {}, 'Waiver approved and applied.')} className="px-2 py-1 rounded bg-emerald-600 text-white font-bold disabled:opacity-50">Approve</button><button disabled={busy || !status?.canWrite || rejectReason.trim().length < 8} onClick={() => runAction('/fees/v2/relief/waivers/' + row._id + '/reject', { reason: rejectReason }, 'Waiver request rejected.')} className="px-2 py-1 rounded bg-rose-50 text-rose-700 font-bold disabled:opacity-50">Reject</button></>}{['DRAFT','PENDING'].includes(row.approvalStatus) && <button disabled={busy || !status?.canWrite} onClick={() => runAction('/fees/v2/relief/waivers/' + row._id + '/cancel', {}, 'Waiver request cancelled.')} className="px-2 py-1 rounded border">Cancel</button>}</div></td></tr>)}</tbody></table></div>
          <label className="block text-xs text-slate-500">Rejection reason (required)<input value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} className="mt-1 w-full md:max-w-lg rounded-lg border p-2" placeholder="Enter rejection reason" /></label>
        </>}

        {tab === 'history' && <>
          <h4 className="text-sm font-black text-slate-800">Student Fee Relief History</h4>
          <div className="flex gap-2 items-center"><select value={studentId} onChange={(event) => setStudentId(event.target.value)} className="rounded-lg border p-2 text-xs flex-1"><option value="">Select student</option>{students.map((row) => <option key={row._id} value={row._id}>{row.fullName} · {row.admissionNumber || row.rollNumber || ''}</option>)}</select><button disabled={busy} onClick={loadStudentHistory} className="px-3 py-2 rounded-lg border text-xs font-bold">Load history</button></div>
          <div className="grid md:grid-cols-2 gap-3"><div className="rounded-xl border p-3"><b className="text-xs">Waiver history</b>{requests.filter((row) => String(row.studentId?._id || row.studentId) === String(studentId)).map((row) => <p key={row._id} className="border-t mt-2 pt-2 text-xs">{row.approvalStatus} · {money(row.waivedAmountPaise || row.requestedAmountPaise)} · {row.reason}</p>)}</div><div className="rounded-xl border p-3"><b className="text-xs">Settlement history</b>{settlements.filter((row) => String(row.student?._id || row.student) === String(studentId)).map((row) => <p key={row._id} className="border-t mt-2 pt-2 text-xs">{row.status} · {money(row.approvedAmountPaise || row.amountPaise)} · {row.settlementReference}</p>)}</div></div>
        </>}

        {tab === 'settlements' && <>
          <h4 className="text-sm font-black text-slate-800">Create settlement / approved adjustment</h4>
          <div className="grid md:grid-cols-4 gap-3"><label className="text-xs font-bold text-slate-600">Adjustment type<select value={settlementType} onChange={(event) => setSettlementType(event.target.value)} className="mt-1 w-full rounded-lg border p-2.5 bg-white"><option value="WRITE_OFF">Write-off</option><option value="WAIVER">Waiver adjustment</option><option value="DISCOUNT">Discount correction</option><option value="CORRECTION">Correction</option><option value="ROUNDING">Rounding</option><option value="OTHER">Other</option></select></label><label className="text-xs font-bold text-slate-600">Settlement amount (₹)<input type="number" min="0.01" step="0.01" value={settlementAmount} onChange={(event) => setSettlementAmount(event.target.value)} className="mt-1 w-full rounded-lg border p-2.5" /></label><label className="text-xs font-bold text-slate-600">Settlement reference<input value={settlementReference} onChange={(event) => setSettlementReference(event.target.value)} className="mt-1 w-full rounded-lg border p-2.5" placeholder="Auto-generated if blank" /></label><label className="text-xs font-bold text-slate-600">Settlement reason<input value={settlementReason} onChange={(event) => setSettlementReason(event.target.value)} className="mt-1 w-full rounded-lg border p-2.5" placeholder="Mandatory reason" /></label></div>
          <div className="flex flex-wrap gap-2"><button disabled={busy || !status?.canWrite} onClick={() => submitSettlement(true)} className="px-4 py-2 rounded-lg border text-xs font-bold disabled:opacity-50">Save settlement draft</button><button disabled={busy || !status?.canWrite} onClick={() => submitSettlement(false)} className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-bold disabled:opacity-50">Submit settlement request</button></div>
          <label className="block text-xs text-slate-500">Rejection reason for settlement (required)<input value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} className="mt-1 w-full md:max-w-lg rounded-lg border p-2" placeholder="Enter rejection reason" /></label>
          <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-xs"><thead className="bg-slate-50"><tr><th className="p-3 text-left">Student</th><th className="p-3 text-left">Reference</th><th className="p-3 text-right">Amount</th><th className="p-3 text-left">Status</th><th className="p-3 text-left">Actions</th></tr></thead><tbody>{settlements.map((row) => <tr key={row._id} className="border-t"><td className="p-3">{row.student?.fullName || 'Student'}</td><td className="p-3">{row.settlementReference || '—'}</td><td className="p-3 text-right">{money(row.approvedAmountPaise || row.amountPaise)}</td><td className="p-3">{row.status}</td><td className="p-3"><div className="flex gap-1 flex-wrap">{row.status === 'DRAFT' && <button disabled={busy || !status?.canWrite} onClick={() => runAction('/fees/v2/relief/settlements/' + row._id + '/submit', {}, 'Settlement draft submitted.')} className="px-2 py-1 rounded border">Submit</button>}{row.status === 'PENDING' && <><button disabled={busy || !status?.canWrite} onClick={() => runAction('/fees/v2/relief/settlements/' + row._id + '/approve', {}, 'Settlement approved and applied.')} className="px-2 py-1 rounded bg-emerald-600 text-white">Approve</button><button disabled={busy || !status?.canWrite || rejectReason.trim().length < 8} onClick={() => runAction('/fees/v2/relief/settlements/' + row._id + '/reject', { reason: rejectReason }, 'Settlement request rejected.')} className="px-2 py-1 rounded bg-rose-50 text-rose-700">Reject</button></>}{['DRAFT','PENDING'].includes(row.status) && <button disabled={busy || !status?.canWrite} onClick={() => runAction('/fees/v2/relief/settlements/' + row._id + '/cancel', {}, 'Settlement cancelled.')} className="px-2 py-1 rounded border">Cancel</button>}</div></td></tr>)}</tbody></table></div>
        </>}

        {tab === 'adjustments' && <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-xs"><thead className="bg-slate-50"><tr><th className="p-3 text-left">Date</th><th className="p-3 text-left">Action</th><th className="p-3 text-left">Student</th><th className="p-3 text-left">Balance change</th><th className="p-3 text-left">Reason</th><th className="p-3 text-left">Related record</th><th className="p-3 text-left">Initiated / approved by</th></tr></thead><tbody>{adjustments.map((row) => <tr key={row._id} className="border-t"><td className="p-3">{new Date(row.occurredAt).toLocaleString('en-IN')}</td><td className="p-3 font-bold">{row.action}</td><td className="p-3">{row.student?.fullName || '—'}</td><td className="p-3">{Array.isArray(row.updatedValues?.items) ? row.updatedValues.items.map((item) => <div key={item.feeItemKey} className="whitespace-nowrap">{item.feeItemKey}: {money(item.previous?.outstandingAmountPaise)} → {money(item.updated?.outstandingAmountPaise)} <span className="text-emerald-700">(-{money(item.adjustmentPaise)})</span></div>) : (row.updatedValues?.requestedAmountPaise ? money(row.updatedValues.requestedAmountPaise) : '—')}</td><td className="p-3">{row.reason}</td><td className="p-3">{String(row.metadata?.waiverId || row.metadata?.settlementId || '—').slice(-8)}</td><td className="p-3">{row.user?.name || row.user?.fullName || '—'}</td></tr>)}</tbody></table></div>}

        {tab === 'reports' && report && <div className="space-y-4"><div className="grid grid-cols-2 md:grid-cols-5 gap-3">{[['Approved waivers', money(report.totalWaiverPaise)], ['Pending waivers', money(report.pendingApprovalPaise)], ['Pending settlements', money(report.pendingSettlementPaise)], ['Settlements applied', money(report.appliedSettlementPaise)], ['Rejected requests', report.rejectedRequests]].map(([label, value]) => <div key={label} className="rounded-xl bg-slate-50 border p-3"><span className="text-[11px] text-slate-500">{label}</span><b className="block text-base mt-1">{value}</b></div>)}</div><div className="grid md:grid-cols-2 gap-4"><div className="rounded-xl border p-3"><b className="text-xs">Class-wise waiver</b>{report.byClass?.map((row) => <p key={row.className} className="flex justify-between text-xs border-t mt-2 pt-2"><span>{row.className}</span><b>{money(row.amountPaise)}</b></p>)}</div><div className="rounded-xl border p-3"><b className="text-xs">Fee-head-wise waiver</b>{report.byFeeHead?.map((row) => <p key={row.feeHead} className="flex justify-between text-xs border-t mt-2 pt-2"><span>{row.feeHead}</span><b>{money(row.amountPaise)}</b></p>)}</div></div><div className="rounded-xl border p-3"><b className="text-xs">Session-wise relief</b>{report.sessionWise?.map((row) => <p key={String(row.academicSessionId)} className="flex justify-between text-xs border-t mt-2 pt-2"><span>{row.academicSession || row.academicSessionId}</span><span>Waiver {money(row.waiverPaise)} · Settlement {money(row.settlementPaise)}</span></p>)}</div></div>}
        {tab === 'reports' && !report && <p className="text-xs text-slate-500">No report data available for this session.</p>}
      </div>
    </section>
  );
};

export default V2FeeReliefWorkspace;
