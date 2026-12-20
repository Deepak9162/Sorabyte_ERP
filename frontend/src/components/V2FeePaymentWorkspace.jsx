import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock3, CreditCard, Download, Loader2, Receipt, RefreshCw, ShieldCheck } from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';

const money = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format((Number(value) || 0) / 100);
const amountToPaise = (value) => {
  if (value === '' || value == null) return 0;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0 || Math.round(parsed * 100) !== parsed * 100) return 0;
  return Math.round(parsed * 100);
};

const V2FeePaymentWorkspace = ({ student }) => {
  const { addToast } = useToast();
  const studentId = student?._id || student?.id;
  const [sessions, setSessions] = useState([]);
  const [sessionId, setSessionId] = useState('');
  const [status, setStatus] = useState(null);
  const [ledgerData, setLedgerData] = useState(null);
  const [history, setHistory] = useState([]);
  const [selectedKeys, setSelectedKeys] = useState([]);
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
  const idempotencyKeyRef = useRef(null);
  const submissionLockRef = useRef(false);

  const loadLedger = useCallback(async (nextSessionId = sessionId) => {
    if (!studentId || !nextSessionId) return;
    setLoading(true);
    setError('');
    try {
      const [ledgerResponse, historyResponse] = await Promise.all([
        api.get('/fees/v2/ledger/' + encodeURIComponent(studentId) + '/' + encodeURIComponent(nextSessionId)),
        api.get('/fees/v2/history/' + encodeURIComponent(studentId) + '/' + encodeURIComponent(nextSessionId)),
      ]);
      const data = ledgerResponse.data?.data;
      setLedgerData(data || null);
      setHistory(historyResponse.data?.data || []);
      setSelectedKeys((data?.ledger?.feeItems || []).filter((item) => Number(item.outstandingAmountPaise) > 0).map((item) => item.itemKey));
      setPreview(null);
      setAmount('');
      idempotencyKeyRef.current = null;
    } catch (requestError) {
      const message = requestError.response?.data?.message || 'Unable to load V2 student ledger';
      setLedgerData(null);
      setHistory([]);
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [studentId, sessionId]);

  useEffect(() => {
    let cancelled = false;
    const initialize = async () => {
      if (!studentId) return;
      setLoading(true);
      setLedgerData(null);
      setHistory([]);
      setLastReceipt(null);
      setSessionId('');
      setError('');
      idempotencyKeyRef.current = null;
      try {
        const [statusResponse, sessionResponse] = await Promise.all([
          api.get('/fees/v2/status'),
          api.get('/finance-setup/sessions'),
        ]);
        if (cancelled) return;
        setStatus(statusResponse.data?.data || null);
        const list = sessionResponse.data?.data || [];
        setSessions(list);
        const chosen = list.find((item) => item.isActive || item.status === 'ACTIVE') || list.find((item) => item.feeCollectionEnabled) || list[0];
        if (chosen?._id) setSessionId(String(chosen._id));
        else {
          setLedgerData(null);
          setError('No academic session is configured for this student.');
          setLoading(false);
        }
      } catch (requestError) {
        if (!cancelled) {
          setLedgerData(null);
          setError(requestError.response?.data?.message || 'Unable to check V2 payment readiness');
          setLoading(false);
        }
      }
    };
    initialize();
    return () => { cancelled = true; };
  }, [studentId]);

  useEffect(() => {
    if (studentId && sessionId) loadLedger(sessionId);
  }, [studentId, sessionId, loadLedger]);

  const items = useMemo(() => ledgerData?.ledger?.feeItems || [], [ledgerData]);
  const selectedItems = useMemo(() => items.filter((item) => selectedKeys.includes(item.itemKey) && Number(item.outstandingAmountPaise) > 0), [items, selectedKeys]);
  const selectedOutstanding = selectedItems.reduce((sum, item) => sum + Number(item.outstandingAmountPaise || 0), 0);
  const amountPaise = amountToPaise(amount);
  const canCollect = Boolean(status?.canAcceptPayments && ledgerData?.academicSession?.feeCollectionEnabled && selectedItems.length && amountPaise > 0 && !submitting);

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

  const toggleItem = (itemKey) => {
    setSelectedKeys((current) => current.includes(itemKey) ? current.filter((key) => key !== itemKey) : [...current, itemKey]);
    setPreview(null);
    idempotencyKeyRef.current = null;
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

  if (!studentId || !status?.canAcceptPayments) return null;

  return (
    <section className="lg:col-span-12 rounded-2xl border border-indigo-200 bg-white p-4 shadow-sm sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-indigo-700"><ShieldCheck size={18}/><span className="text-xs font-black uppercase tracking-wider">V2 Paise-Based Payment Workspace</span></div>
          <h3 className="mt-1 text-lg font-black text-zinc-900">Dynamic fee collection</h3>
          <p className="mt-1 text-xs text-zinc-500">V2 fee items and payment allocations are kept separate from legacy rupee-based monthly fees.</p>
        </div>
        <button type="button" onClick={() => loadLedger(sessionId)} disabled={loading || !sessionId} className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-bold text-zinc-600 disabled:opacity-50"><RefreshCw size={14}/> Refresh</button>
      </div>

      {error && <div role="alert" className="flex gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700"><AlertCircle size={16} className="shrink-0"/>{error}</div>}
      {sessions.length > 0 && <label className="block max-w-sm text-xs font-bold text-zinc-600">Academic session
        <select value={sessionId} onChange={(event) => setSessionId(event.target.value)} className="mt-1.5 w-full rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-sm">
          {sessions.map((item) => <option key={item._id} value={item._id}>{item.sessionName}{item.feeCollectionEnabled ? ' · Collection enabled' : ''}</option>)}
        </select>
      </label>}
      {loading ? <div className="flex items-center gap-2 py-8 text-sm text-zinc-500"><Loader2 size={18} className="animate-spin"/> Loading V2 ledger...</div> : !ledgerData ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          This student does not currently have a verified V2 paise-based ledger for the selected session. Legacy fee collection remains separate and unchanged.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <div className="grid min-w-[230px] flex-1 grid-cols-2 gap-2">
              <div className="rounded-xl bg-zinc-50 p-3"><span className="text-[10px] font-bold uppercase text-zinc-500">Total fee</span><p className="mt-1 text-sm font-black">{money(ledgerData.ledger.totalFeePaise)}</p></div>
              <div className="rounded-xl bg-zinc-50 p-3"><span className="text-[10px] font-bold uppercase text-zinc-500">Outstanding</span><p className="mt-1 text-sm font-black text-orange-600">{money(ledgerData.ledger.outstandingPaise)}</p></div>
            </div>
          </div>

          {!ledgerData.academicSession.feeCollectionEnabled && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-800">V2 collection is not enabled for this academic session. Preview is available; payment submission is blocked.</div>}
          {status && !status.canAcceptPayments && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-800"><b>Payment safety lock:</b> {status.reason || 'Required transaction infrastructure is not ready.'} No V2 payment can be recorded.</div>}

          <div className="grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
            <div className="space-y-2">
              <div className="flex items-center justify-between"><h4 className="text-sm font-black text-zinc-800">Select fee items / back dues</h4><span className="text-[11px] font-bold text-zinc-500">{selectedItems.length} selected</span></div>
              <div className="max-h-[390px] space-y-2 overflow-y-auto pr-1">
                {items.map((item) => {
                  const outstanding = Number(item.outstandingAmountPaise || 0);
                  const checked = selectedKeys.includes(item.itemKey) && outstanding > 0;
                  return <label key={item.itemKey} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${checked ? 'border-indigo-300 bg-indigo-50/60' : 'border-zinc-200 bg-white'} ${outstanding <= 0 ? 'opacity-60' : ''}`}>
                    <input type="checkbox" className="mt-1 accent-indigo-600" checked={checked} disabled={outstanding <= 0} onChange={() => toggleItem(item.itemKey)}/>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center justify-between gap-2"><b className="text-xs text-zinc-800">{item.snapshot?.feeHeadName || item.snapshot?.name || 'Fee item'} · {item.billingMonth}</b><b className="text-xs text-zinc-900">{money(outstanding)}</b></span>
                      <span className="mt-1 block text-[10px] text-zinc-500">Original {money(item.amountPaise)} · Paid {money(item.paidAmountPaise)} · Waived {money(item.waivedAmountPaise)} · {item.billingStatus}</span>
                      {item.dueDate && <span className="mt-1 block text-[10px] text-zinc-400">Due {new Date(item.dueDate).toLocaleDateString('en-IN')}</span>}
                    </span>
                  </label>;
                })}
                {!items.length && <p className="rounded-xl border border-dashed p-5 text-center text-xs text-zinc-500">No V2 billing items are available.</p>}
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
                {preview.selectedItems.map((item) => <div key={item.itemKey} className="flex justify-between gap-2 text-[11px] text-indigo-800"><span>{item.snapshot?.feeHeadName || item.billingMonth} · {item.billingMonth}</span><b>{money(item.proposedAllocationPaise)}</b></div>)}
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
                <tbody>{history.map((transaction) => <tr key={transaction._id} className="border-b border-zinc-100"><td className="py-2.5">{transaction.paymentDate ? new Date(transaction.paymentDate).toLocaleDateString('en-IN') : '—'}</td><td className="font-bold">{transaction.receiptNumber || transaction.transactionId}{transaction.status === 'Paid' && transaction.receiptNumber && <button type="button" onClick={() => downloadReceiptPdf(transaction.receiptNumber)} className="mt-1 flex items-center gap-1 text-[10px] font-bold text-indigo-700"><Download size={11}/> PDF</button>}</td><td>{transaction.paymentMode}</td><td>{transaction.collector?.name || transaction.collector?.fullName || transaction.collector?.email || '—'}</td><td>{transaction.status}</td><td><details><summary className="cursor-pointer font-bold text-indigo-700">View ({transaction.allocations?.length || 0})</summary><div className="min-w-40 space-y-1 py-2">{(transaction.allocations || []).map((allocation) => <div key={allocation._id} className="flex justify-between gap-3 text-[10px]"><span>{allocation.billingMonth} · {allocation.feeItemKey} {allocation.status === 'REVERSED' ? '(reversal)' : ''}</span><b>{money(allocation.allocatedAmountPaise)}</b></div>)}</div></details></td><td className="text-right font-black">{money(transaction.amountPaise)}</td></tr>)}
                  {!history.length && <tr><td colSpan="7" className="py-5 text-center text-zinc-500">No V2 payment transactions found.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </section>
  );
};

export default V2FeePaymentWorkspace;
