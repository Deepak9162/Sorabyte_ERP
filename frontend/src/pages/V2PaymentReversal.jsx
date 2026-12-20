import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock3, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';

const money = (paise) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format((Number(paise) || 0) / 100);
const toPaise = (value) => {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value || ''));
  if (!match) return 0;
  try {
    const result = BigInt(match[1]) * 100n + BigInt(((match[2] || '') + '00').slice(0, 2));
    return result <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(result) : 0;
  } catch { return 0; }
};

export default function V2PaymentReversal() {
  const { addToast } = useToast();
  const [reference, setReference] = useState('');
  const [payment, setPayment] = useState(null);
  const [requests, setRequests] = useState([]);
  const [paymentHistory, setPaymentHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const reversalRequestRef = useRef(null);
  const actionLockRef = useRef(false);

  const loadRequests = useCallback(async () => {
    try {
      const response = await api.get('/fees/v2/reversals');
      setRequests(response.data?.data || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to load V2 reversal history');
    }
  }, []);

  useEffect(() => { loadRequests(); }, [loadRequests]);

  const processedOrApproved = useMemo(() => {
    const total = requests
      .filter((item) => ['APPROVED', 'PROCESSED'].includes(item.status) && String(item.originalTransaction?._id) === String(payment?.transaction?._id))
      .reduce((sum, item) => sum + BigInt(item.amountPaise || 0), 0n);
    return total <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(total) : Number.MAX_SAFE_INTEGER;
  }, [requests, payment]);
  const reversiblePaise = Math.max(0, Number(payment?.transaction?.amountPaise || 0) - processedOrApproved);

  const searchPayment = async (event) => {
    event.preventDefault();
    if (!reference.trim()) return;
    setLoading(true); setError(''); setPayment(null); setPaymentHistory([]); setPreview(null); setAmount(''); setReason(''); reversalRequestRef.current = null;
    try {
      const response = await api.get('/fees/v2/payment/' + encodeURIComponent(reference.trim()));
      const result = response.data?.data;
      if (!result?.transaction || result.transaction.status !== 'Paid') throw new Error('Only successful V2 payments can be reversed');
      setPayment(result);
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'V2 payment was not found');
    } finally { setLoading(false); }
  };

  const loadPaymentHistory = async () => {
    const studentId = payment?.transaction?.student?._id || payment?.transaction?.student;
    const academicSessionId = payment?.transaction?.academicSession;
    if (!studentId || !academicSessionId) {
      setError('Payment record does not include the student/session references needed for history.');
      return;
    }
    setHistoryLoading(true); setError('');
    try {
      const response = await api.get('/fees/v2/history/' + encodeURIComponent(studentId) + '/' + encodeURIComponent(academicSessionId));
      setPaymentHistory(response.data?.data || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Student V2 payment history could not be loaded');
    } finally { setHistoryLoading(false); }
  };

  const previewReversal = async () => {
    const amountPaise = toPaise(amount);
    if (!payment || amountPaise <= 0 || amountPaise > reversiblePaise) {
      setError('Enter a valid amount within the reversible balance before previewing.');
      return;
    }
    setPreviewLoading(true); setError('');
    try {
      const response = await api.post('/fees/v2/reversals/preview', {
        originalTransactionId: payment.transaction._id,
        amountPaise,
      });
      setPreview(response.data?.data || null);
    } catch (err) {
      setPreview(null);
      setError(err.response?.data?.message || 'Reversal allocation preview failed');
    } finally { setPreviewLoading(false); }
  };

  const submitRequest = async () => {
    const amountPaise = toPaise(amount);
    if (!payment || amountPaise <= 0 || amountPaise > reversiblePaise || reason.trim().length < 8 || preview?.requestedReversalPaise !== amountPaise || preview?.allocationImpactTotalPaise !== amountPaise) {
      setError('Enter a valid amount within the reversible balance and a reason of at least 8 characters.');
      return;
    }
    if (!window.confirm('Submit reversal request for ' + money(amountPaise) + '? This does not change the ledger until approval.')) return;
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    const fingerprint = [payment.transaction._id, amountPaise, reason.trim()].join(':');
    if (reversalRequestRef.current?.fingerprint !== fingerprint) {
      const key = 'V2REV-' + (window.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2));
      reversalRequestRef.current = { fingerprint, key };
    }
    setSubmitting(true); setError('');
    try {
      await api.post('/fees/v2/reversals', { originalTransactionId: payment.transaction._id, amountPaise, reason: reason.trim(), idempotencyKey: reversalRequestRef.current.key });
      reversalRequestRef.current = null;
      addToast('V2 reversal request submitted for approval', 'success');
      setAmount(''); setReason('');
      await loadRequests();
    } catch (err) {
      setError(err.response?.data?.message || 'Reversal request could not be submitted');
    } finally { actionLockRef.current = false; setSubmitting(false); }
  };

  const reject = async (id) => {
    const decisionReason = window.prompt('Enter the reason for rejecting this reversal (minimum 8 characters):');
    if (!decisionReason || decisionReason.trim().length < 8) return;
    if (!window.confirm('Reject this reversal request? The payment ledger will remain unchanged.')) return;
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    setSubmitting(true); setError('');
    try {
      await api.post('/fees/v2/reversals/' + encodeURIComponent(id) + '/reject', { decisionReason: decisionReason.trim() });
      addToast('V2 reversal request rejected', 'success');
      await loadRequests();
    } catch (err) {
      setError(err.response?.data?.message || 'Reversal rejection failed');
    } finally { actionLockRef.current = false; setSubmitting(false); }
  };

  const approve = async (id) => {
    if (!window.confirm('Approve and process this reversal? The V2 ledger balance will be updated atomically.')) return;
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    setSubmitting(true); setError('');
    try {
      await api.post('/fees/v2/reversals/' + encodeURIComponent(id) + '/approve');
      addToast('V2 reversal processed successfully', 'success');
      await loadRequests();
      if (payment) await searchPayment({ preventDefault() {} });
    } catch (err) {
      setError(err.response?.data?.message || 'Reversal approval failed');
    } finally { actionLockRef.current = false; setSubmitting(false); }
  };

  const pending = requests.filter((item) => item.status === 'REQUESTED');
  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-xs font-black uppercase tracking-[0.18em] text-indigo-600">Finance controls</p><h1 className="mt-1 text-2xl font-black text-slate-900">V2 Payment Reversals</h1><p className="mt-1 text-sm text-slate-500">Search successful V2 payments, request reversals and review pending approvals.</p></div>
        <button onClick={loadRequests} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold"><RefreshCw size={15}/> Refresh</button>
      </header>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <form onSubmit={searchPayment} className="flex flex-col gap-3 sm:flex-row">
          <label className="flex-1"><span className="mb-1 block text-xs font-bold text-slate-600">Receipt number / payment reference</span><input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="SCH-2026-0001 or V2-..." className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-indigo-500" /></label>
          <button disabled={loading || !reference.trim()} className="mt-auto inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50"><Search size={16}/>{loading ? 'Searching…' : 'Find payment'}</button>
        </form>
        {error && <p role="alert" className="mt-3 flex items-center gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-700"><AlertCircle size={16}/>{error}</p>}
        {payment && <div className="mt-5 grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="rounded-xl bg-slate-50 p-4">
            <h2 className="font-black text-slate-900">{payment.transaction.receiptNumber || payment.transaction.transactionId}</h2>
            <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <div><span className="block text-xs text-slate-500">Student</span><b>{payment.transaction.receiptSnapshot?.student?.name || payment.transaction.student?.fullName || '—'}</b></div>
              <div><span className="block text-xs text-slate-500">Payment date</span><b>{payment.transaction.paymentDate ? new Date(payment.transaction.paymentDate).toLocaleDateString('en-IN') : '—'}</b></div>
              <div><span className="block text-xs text-slate-500">Method / status</span><b>{payment.transaction.paymentMode} · {payment.transaction.status}</b></div>
              <div><span className="block text-xs text-slate-500">Original amount</span><b>{money(payment.transaction.amountPaise)}</b></div>
              <div><span className="block text-xs text-slate-500">Already approved / processed</span><b>{money(processedOrApproved)}</b></div>
              <div><span className="block text-xs text-slate-500">Reversible amount</span><b className="text-emerald-700">{money(reversiblePaise)}</b></div>
            </div>
            <button type="button" onClick={loadPaymentHistory} disabled={historyLoading} className="mt-4 rounded-lg border border-indigo-200 px-3 py-2 text-xs font-bold text-indigo-700 disabled:opacity-50">{historyLoading ? 'Loading history…' : 'View student payment history'}</button>
            {paymentHistory.length > 0 && <div className="mt-3 rounded-xl border border-slate-200 p-3"><p className="mb-2 text-xs font-black uppercase text-slate-500">V2 payment history</p>{paymentHistory.map((row) => <div key={row._id} className="flex flex-wrap justify-between gap-2 border-b border-slate-100 py-2 text-xs"><span>{row.receiptNumber || row.transactionId} · {row.status}</span><b>{money(row.amountPaise)}</b></div>)}</div>}
            <div className="mt-4 border-t border-slate-200 pt-3"><p className="mb-2 text-xs font-black uppercase text-slate-500">Original fee allocations</p>{(payment.allocations || []).map((item) => <div key={item._id} className="flex justify-between gap-3 border-b border-slate-200 py-2 text-xs"><span>{item.billingMonth} · {item.feeItemKey}</span><b>{money(item.allocatedAmountPaise)}</b></div>)}</div>
          </div>
          <div className="rounded-xl border border-slate-200 p-4">
            <h3 className="font-black text-slate-900">Request reversal</h3>
            <label className="mt-3 block text-xs font-bold text-slate-600">Amount (INR)<input inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setPreview(null); }} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" placeholder="0.00"/></label>
            <label className="mt-3 block text-xs font-bold text-slate-600">Mandatory reason<textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={4} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" placeholder="Explain why this payment needs reversal"/></label>
            <button type="button" onClick={previewReversal} disabled={previewLoading || submitting || reversiblePaise <= 0 || toPaise(amount) <= 0} className="mt-3 w-full rounded-xl border border-indigo-200 px-4 py-2.5 text-sm font-black text-indigo-700 disabled:opacity-40">{previewLoading ? 'Calculating allocation impact…' : 'Preview reversal impact'}</button>
            {preview && <div className="mt-3 rounded-xl bg-indigo-50 p-3"><p className="text-xs font-black text-indigo-900">Verified allocation impact · {money(preview.allocationImpactTotalPaise)}</p>{preview.allocationImpact.map((item) => <div key={item.feeItemKey} className="flex justify-between gap-3 border-b border-indigo-100 py-2 text-xs"><span>{item.feeHead} · {item.period}</span><b>{money(item.reversalAmountPaise)}</b></div>)}</div>}
            <button onClick={submitRequest} disabled={submitting || reversiblePaise <= 0 || toPaise(amount) <= 0 || reason.trim().length < 8 || preview?.requestedReversalPaise !== toPaise(amount)} className="mt-3 w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-black text-white disabled:opacity-40">{submitting ? 'Submitting…' : 'Submit reversal request'}</button>
            <p className="mt-2 text-[11px] text-slate-500">The ledger is changed only after an authorized admin approves the request.</p>
          </div>
        </div>}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between"><div><h2 className="font-black text-slate-900">Approval queue</h2><p className="text-xs text-slate-500">{pending.length} pending request(s)</p></div><ShieldCheck className="text-indigo-600" size={22}/></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-xs"><thead><tr className="border-b text-[10px] uppercase text-slate-500"><th className="py-2">Payment / student</th><th>Requested by</th><th>Amount</th><th>Reason</th><th>Status</th><th>Action</th></tr></thead><tbody>
          {requests.map((item) => <tr key={item._id} className="border-b border-slate-100"><td className="py-3"><b>{item.originalTransaction?.receiptNumber || item.originalTransaction?.transactionId || '—'}</b><span className="block text-slate-500">{item.student?.fullName || '—'}</span></td><td>{item.requestedBy?.name || item.requestedBy?.fullName || item.requestedBy?.email || '—'}</td><td className="font-black">{money(item.amountPaise)}</td><td className="max-w-xs">{item.reason}</td><td><span className="rounded-full bg-slate-100 px-2 py-1 font-bold">{item.status}</span></td><td>{item.status === 'REQUESTED' ? <div className="flex gap-2"><button onClick={() => approve(item._id)} disabled={submitting} className="rounded-lg bg-emerald-600 px-3 py-2 font-bold text-white disabled:opacity-50">Approve</button><button onClick={() => reject(item._id)} disabled={submitting} className="rounded-lg border border-rose-200 px-3 py-2 font-bold text-rose-700 disabled:opacity-50">Reject</button></div> : <span className="text-slate-400">{item.status === 'PROCESSED' ? <CheckCircle2 size={16}/> : <Clock3 size={16}/>}</span>}</td></tr>)}
          {!requests.length && <tr><td colSpan="6" className="py-8 text-center text-slate-500">No V2 reversal requests found.</td></tr>}
        </tbody></table></div>
      </section>
    </div>
  );
}
