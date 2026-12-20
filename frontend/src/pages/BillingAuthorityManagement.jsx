import React, { useEffect, useState } from 'react';
import { ShieldCheck, RefreshCw, Search, History, AlertTriangle, CheckCircle2 } from 'lucide-react';
import api from '../services/api';

const panel = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm';
const field = 'w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100';

export default function BillingAuthorityManagement() {
  const [rows, setRows] = useState([]);
  const [identityId, setIdentityId] = useState('');
  const [studentId, setStudentId] = useState('');
  const [academicSessionId, setAcademicSessionId] = useState('');
  const [operation, setOperation] = useState('ASSIGN_PRIMARY');
  const [effectiveAt, setEffectiveAt] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const [eligibility, setEligibility] = useState(null);
  const [preview, setPreview] = useState(null);
  const [legacyPreview, setLegacyPreview] = useState(null);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setBusy(true); setError('');
    try { const r = await api.get('/finance/billing-authority/overview'); setRows(r.data?.data || []); }
    catch (e) { setError(e.response?.data?.message || 'Unable to load billing authorities.'); }
    finally { setBusy(false); }
  };
  useEffect(() => { load(); }, []);

  const assess = async () => {
    setBusy(true); setError(''); setEligibility(null); setPreview(null);
    try {
      const r = await api.post('/finance/billing-authority/eligibility/preview', { studentId, academicSessionId });
      setEligibility(r.data?.data);
    } catch (e) { setError(e.response?.data?.message || 'Eligibility assessment failed.'); }
    finally { setBusy(false); }
  };
  const getHistory = async (id) => {
    setIdentityId(id); setHistory([]);
    try { const r = await api.get('/finance/billing-authority/history', { params: { identityId: id } }); setHistory(r.data?.data || []); }
    catch (e) { setError(e.response?.data?.message || 'Unable to load authority history.'); }
  };
  const previewChange = async () => {
    setBusy(true); setError(''); setPreview(null);
    try {
      const r = await api.post('/finance/billing-authority/transition/preview', { identityId, operation, effectiveAt, reason });
      setPreview(r.data?.data);
    } catch (e) { setError(e.response?.data?.message || 'Transition preview failed.'); }
    finally { setBusy(false); }
  };
  const previewLegacyRegistration = async () => {
    setBusy(true); setError(''); setLegacyPreview(null);
    try {
      const r = await api.post('/finance/billing-authority/legacy/register/preview', { studentId, academicSessionId, effectiveAt, reason });
      setLegacyPreview(r.data?.data);
    } catch (e) { setError(e.response?.data?.message || 'Legacy authority registration preview failed.'); }
    finally { setBusy(false); }
  };
  const commitLegacyRegistration = async () => {
    if (!legacyPreview?.allowed || !legacyPreview?.writeReadiness?.ready || !window.confirm('Register this existing legacy ledger as the ACTIVE LEGACY PRIMARY authority? No financial balance will be changed.')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const r = await api.post('/finance/billing-authority/legacy/register', { studentId, academicSessionId, effectiveAt, reason, requestId: legacyPreview.requestId });
      const identity = r.data?.data;
      setIdentityId(identity?._id || '');
      setNotice('Legacy PRIMARY authority registered without changing the legacy ledger.');
      setLegacyPreview(null); setReason(''); await load();
      if (identity?._id) await getHistory(identity._id);
    } catch (e) { setError(e.response?.data?.message || 'Legacy authority registration was rejected.'); }
    finally { setBusy(false); }
  };

  const commitChange = async () => {
    if (!preview?.allowed || !window.confirm('Confirm this billing authority transition? This is an audited financial control change.')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api.post('/finance/billing-authority/transition', { identityId, operation, effectiveAt, reason, requestId: preview.requestId });
      setNotice('Billing authority transition recorded.'); setPreview(null); setReason(''); await load(); await getHistory(identityId);
    } catch (e) { setError(e.response?.data?.message || 'Authority transition was rejected.'); }
    finally { setBusy(false); }
  };

  return <div className="mx-auto max-w-6xl space-y-5 p-4 md:p-6">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><div className="flex items-center gap-2 text-indigo-700"><ShieldCheck size={22}/><span className="text-xs font-bold uppercase tracking-wider">Finance Controls</span></div><h1 className="mt-1 text-2xl font-black text-slate-900">Billing Authority Management</h1><p className="mt-1 text-sm text-slate-500">Controlled authority lifecycle and read-only cutover eligibility.</p></div>
      <button onClick={load} disabled={busy} className="inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-bold"><RefreshCw size={16}/> Refresh</button>
    </header>
    {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
    {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</div>}
    <section className={panel}>
      <h2 className="font-bold text-slate-900">Billing authority overview</h2>
      <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Student</th><th className="p-3">Session</th><th className="p-3">Version</th><th className="p-3">Authority</th><th className="p-3">Lifecycle</th><th className="p-3">History</th></tr></thead><tbody>{rows.map(row => <tr key={row._id} className="border-t"><td className="p-3 font-semibold">{row.student?.fullName || String(row.student)}</td><td className="p-3">{row.academicSession?.sessionName || '—'}</td><td className="p-3">{row.ledgerVersion}</td><td className="p-3">{row.billingAuthority}</td><td className="p-3">{row.lifecycleStatus}</td><td className="p-3"><button onClick={() => getHistory(row._id)} className="inline-flex items-center gap-1 text-indigo-700"><History size={15}/> View</button></td></tr>)}</tbody></table>{!rows.length && <p className="p-4 text-sm text-slate-500">No registered billing identities found.</p>}</div>
    </section>
    <section className={panel}>
      <h2 className="font-bold text-slate-900">Student/session eligibility preview</h2>
      <p className="mt-1 text-xs text-slate-500">Read-only assessment. No balance conversion or historical record changes are performed.</p>
      <div className="mt-3 grid gap-3 md:grid-cols-2"><input className={field} placeholder="Student ID" value={studentId} onChange={e=>setStudentId(e.target.value)}/><input className={field} placeholder="Academic Session ID" value={academicSessionId} onChange={e=>setAcademicSessionId(e.target.value)}/></div>
      <button onClick={assess} disabled={busy || !studentId || !academicSessionId} className="mt-3 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40"><Search size={16}/> Assess eligibility</button>
      {eligibility && <div className="mt-4 rounded-xl border p-3"><div className="flex items-center gap-2 font-bold"><span>{eligibility.classification}</span>{eligibility.eligible ? <CheckCircle2 className="text-emerald-600"/> : <AlertTriangle className="text-amber-600"/>}</div><p className="mt-1 text-xs text-slate-500">Legacy ledgers: {eligibility.summary?.legacyLedgerCount ?? 0} · Transactions: {eligibility.summary?.legacyTransactionCount ?? 0} · Waivers: {eligibility.summary?.waiverCount ?? 0} · Settlements: {eligibility.summary?.settlementCount ?? 0}</p>{eligibility.reasons?.map((r,i)=><p key={i} className="mt-2 text-sm text-rose-700">{r.code}: {r.message}</p>)}</div>}
    </section>
    <section className={panel}>
      <h2 className="font-bold text-slate-900">Explicit authority transition</h2>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <input className={field} placeholder="FinancialLedgerIdentity ID" value={identityId} onChange={e=>setIdentityId(e.target.value)}/>
        <select className={field} value={operation} onChange={e=>setOperation(e.target.value)}><option value="ASSIGN_PRIMARY">Assign V2 PRIMARY</option><option value="RETIRE_AUTHORITY">Retire current PRIMARY</option><option value="SET_READ_ONLY">Mark READ_ONLY</option><option value="CLOSE">Close identity</option></select>
        <input className={field} type="date" value={effectiveAt} onChange={e=>setEffectiveAt(e.target.value)}/>
        <input className={field} placeholder="Mandatory reason" value={reason} onChange={e=>setReason(e.target.value)}/>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button onClick={previewLegacyRegistration} disabled={busy || !studentId || !academicSessionId || !reason || !effectiveAt} className="rounded-xl border px-4 py-2.5 text-sm font-bold">Preview legacy PRIMARY registration</button>
        <button onClick={commitLegacyRegistration} disabled={busy || !legacyPreview?.allowed || !legacyPreview?.writeReadiness?.ready} className="rounded-xl border border-indigo-300 px-4 py-2.5 text-sm font-bold text-indigo-700 disabled:opacity-40">Confirm legacy registration</button>
        <button onClick={previewChange} disabled={busy || !identityId || !reason || !effectiveAt} className="rounded-xl border px-4 py-2.5 text-sm font-bold">Preview transition</button>
        <button onClick={commitChange} disabled={busy || !preview?.allowed || !preview?.writeReadiness?.ready} className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40">Confirm audited transition</button>
      </div>
      {legacyPreview && <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs"><p className="font-bold">{legacyPreview.allowed ? 'Legacy authority registration eligible' : 'Legacy authority registration blocked'}</p>{legacyPreview.blockedReason && <p className="mt-1 text-rose-700">{legacyPreview.blockedReason}</p>}{legacyPreview.writeReadiness?.blockers?.map((b,i)=><p key={i} className="mt-1 text-rose-700">{b.code}: {b.message}</p>)}{legacyPreview.assessment?.reasons?.map((r,i)=><p key={i} className="mt-1 text-rose-700">{r.code}: {r.message}</p>)}</div>}
      {preview && <div className="mt-3 space-y-2 rounded-xl bg-slate-50 p-3 text-xs"><p className="font-bold">{preview.writeReadiness?.ready ? 'Write infrastructure ready' : 'Transition writes blocked until infrastructure is ready'}</p>{preview.writeReadiness?.blockers?.map((b,i)=><p key={i} className="text-rose-700">{b.code}: {b.message}</p>)}<pre className="overflow-auto">{JSON.stringify({allowed:preview.allowed,previous:preview.previous,next:preview.next,reasons:preview.reasons},null,2)}</pre></div>}
    </section>
    {history.length > 0 && <section className={panel}><h2 className="font-bold">Authority history</h2><div className="mt-3 space-y-2">{history.map(event=><div key={event._id} className="rounded-xl border p-3 text-sm"><b>{event.eventType}</b> · {new Date(event.effectiveAt).toLocaleString()}<p className="text-slate-600">{event.previousAuthority}/{event.previousLifecycle} → {event.newAuthority}/{event.newLifecycle}</p><p className="text-slate-500">Reason: {event.reason}</p></div>)}</div></section>}
    <p className="text-xs text-slate-500">V2 payment, relief and financial-write feature flags remain disabled. This page does not enable fee collection.</p>
  </div>;
}
