import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, RefreshCw, Wallet, Users, Receipt, AlertCircle } from 'lucide-react';
import api from '../services/api';

const money = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(Number(value || 0));
const tabs = [
  { id: 'summary', label: 'Collection Summary' },
  { id: 'monthly', label: 'Monthly Collection' },
  { id: 'outstanding', label: 'Outstanding' },
  { id: 'allocations', label: 'Payment Allocations' },
];

export default function V2FinancialReports() {
  const [activeTab, setActiveTab] = useState('summary');
  const [sessions, setSessions] = useState([]);
  const [filters, setFilters] = useState({ academicSessionId: '', from: '', to: '', className: '', studentId: '' });
  const [appliedFilters, setAppliedFilters] = useState({ academicSessionId: '', from: '', to: '', className: '', studentId: '' });
  const [data, setData] = useState({ summary: null, monthly: [], outstanding: null, allocations: null });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/finance-setup/sessions').then((response) => setSessions(response.data?.data || [])).catch(() => setSessions([]));
  }, []);

  const loadReports = useCallback(async () => {
    setLoading(true); setError('');
    const params = Object.fromEntries(Object.entries(appliedFilters).filter(([, value]) => value));
    try {
      const [summary, monthly, outstanding, allocations] = await Promise.all([
        api.get('/fees/v2/reports/collection-summary', { params }),
        api.get('/fees/v2/reports/monthly-collection', { params }),
        api.get('/fees/v2/reports/outstanding', { params }),
        api.get('/fees/v2/reports/allocations', { params }),
      ]);
      setData({
        summary: summary.data?.data || null,
        monthly: monthly.data?.data || [],
        outstanding: outstanding.data?.data || null,
        allocations: allocations.data?.data || null,
      });
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'V2 financial reports could not be generated');
    } finally { setLoading(false); }
  }, [appliedFilters]);

  useEffect(() => { loadReports(); }, [loadReports]);

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 md:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-[0.18em] text-indigo-600">Paise-native reporting</p><h1 className="mt-1 text-2xl font-black text-slate-900">V2 Financial Reports</h1><p className="mt-1 text-sm text-slate-500">V2 collections, reversals, outstanding and fee-item allocations. Legacy rupee records are excluded.</p></div><button onClick={loadReports} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold disabled:opacity-50"><RefreshCw size={15}/>{loading ? 'Refreshing…' : 'Refresh'}</button></header>

      <section className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 md:grid-cols-5">
        <label className="text-xs font-bold text-slate-600 md:col-span-2">Academic session<select value={filters.academicSessionId} onChange={(e) => setFilters((v) => ({ ...v, academicSessionId: e.target.value }))} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"><option value="">All sessions</option>{sessions.map((item) => <option key={item._id} value={item._id}>{item.sessionName}</option>)}</select></label>
        <label className="text-xs font-bold text-slate-600">From date<input type="date" value={filters.from} onChange={(e) => setFilters((v) => ({ ...v, from: e.target.value }))} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"/></label>
        <label className="text-xs font-bold text-slate-600">To date<input type="date" value={filters.to} onChange={(e) => setFilters((v) => ({ ...v, to: e.target.value }))} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"/></label>
        <label className="text-xs font-bold text-slate-600">Class<input value={filters.className} onChange={(e) => setFilters((v) => ({ ...v, className: e.target.value }))} placeholder="e.g. LKG" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"/></label>
        <label className="text-xs font-bold text-slate-600 md:col-span-2">Student ID (optional)<input value={filters.studentId} onChange={(e) => setFilters((v) => ({ ...v, studentId: e.target.value }))} placeholder="MongoDB student ID" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"/></label>
        <div className="flex items-end"><button onClick={() => setAppliedFilters({ ...filters })} disabled={loading} className="w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-black text-white disabled:opacity-50">Apply filters</button></div>
      </section>

      {error && <p role="alert" className="flex items-center gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-700"><AlertCircle size={16}/>{error}</p>}
      <nav className="flex flex-wrap gap-2">{tabs.map((tab) => <button key={tab.id} onClick={() => setActiveTab(tab.id)} className={`rounded-xl px-4 py-2 text-xs font-black ${activeTab === tab.id ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600'}`}>{tab.label}</button>)}</nav>

      {activeTab === 'summary' && data.summary && <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[
          ['Gross collection', data.summary.grossCollection],
          ['Reversed amount', data.summary.reversedAmount],
          ['Net collection', data.summary.netCollection],
          ['Successful payments', data.summary.successfulPaymentCount],
        ].map(([label, value]) => <div key={label} className="rounded-2xl border border-slate-200 bg-white p-4">{label === 'Gross collection' ? <Wallet size={18} className="text-indigo-600"/> : label === 'Reversed amount' ? <RefreshCw size={18} className="text-indigo-600"/> : label === 'Net collection' ? <BarChart3 size={18} className="text-indigo-600"/> : <Receipt size={18} className="text-indigo-600"/>}<p className="mt-3 text-xs font-bold text-slate-500">{label}</p><p className="mt-1 text-xl font-black text-slate-900">{label === 'Successful payments' ? value : money(value)}</p></div>)}</div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4"><h2 className="mb-3 font-black">Collection by payment method</h2><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{data.summary.byPaymentMethod.map((row) => <div key={row.method} className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">{row.method}</p><b>{money(row.amount)}</b></div>)}{!data.summary.byPaymentMethod.length && <p className="text-sm text-slate-500">No successful V2 collections for these filters.</p>}</div><p className="mt-3 text-xs text-slate-500">Pending: {data.summary.pendingPaymentCount} · Failed: {data.summary.failedPaymentCount}</p></div>
      </>}

      {activeTab === 'monthly' && <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white p-4"><h2 className="mb-3 font-black">Month-wise collection</h2><table className="w-full min-w-[650px] text-left text-sm"><thead><tr className="border-b text-xs text-slate-500"><th className="py-2">Month</th><th>Gross</th><th>Reversal</th><th>Net</th><th>Payments</th></tr></thead><tbody>{data.monthly.map((row) => <tr key={row.month} className="border-b border-slate-100"><td className="py-3 font-bold">{row.month}</td><td>{money(row.grossCollection)}</td><td>{money(row.reversalAmount)}</td><td className="font-black">{money(row.netCollection)}</td><td>{row.paymentCount}</td></tr>)}{!data.monthly.length && <tr><td colSpan="5" className="py-8 text-center text-slate-500">No monthly collection records found.</td></tr>}</tbody></table></div>}

      {activeTab === 'outstanding' && data.outstanding && <div className="space-y-3"><div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs font-bold text-slate-500">Total V2 outstanding</p><p className="mt-1 text-2xl font-black">{money(data.outstanding.totalOutstanding)}</p><p className="mt-1 text-xs text-slate-500">{data.outstanding.studentCount} student(s) · {data.outstanding.dateRangeNote}</p></div><div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white p-4"><h2 className="mb-3 font-black">Student-wise outstanding</h2><table className="w-full min-w-[650px] text-left text-sm"><thead><tr className="border-b text-xs text-slate-500"><th className="py-2">Student</th><th>Admission No.</th><th>Class</th><th>Session</th><th className="text-right">Outstanding</th></tr></thead><tbody>{data.outstanding.students.map((row) => <tr key={row.studentId} className="border-b border-slate-100"><td className="py-3 font-bold">{row.studentName}</td><td>{row.admissionNumber}</td><td>{row.className} {row.section}</td><td>{row.academicSession}</td><td className="text-right font-black">{money(row.outstanding)}</td></tr>)}{!data.outstanding.students.length && <tr><td colSpan="5" className="py-8 text-center text-slate-500">No outstanding V2 balances.</td></tr>}</tbody></table></div><div className="rounded-2xl border border-slate-200 bg-white p-4"><h3 className="mb-2 font-black">Fee-head-wise outstanding</h3>{data.outstanding.byFeeHead.map((row) => <div key={row.feeHead} className="flex justify-between border-b py-2 text-sm"><span>{row.feeHead}</span><b>{money(row.outstanding)}</b></div>)}</div></div>}

      {activeTab === 'allocations' && data.allocations && <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white p-4"><h2 className="mb-1 font-black">Payment allocation register</h2><p className="mb-3 text-xs text-slate-500">{data.allocations.allocationCount} allocations · Gross {money(data.allocations.allocatedAmount)} · Reversed {money(data.allocations.reversedAmount)} · Net {money(data.allocations.netAllocatedAmount)} · Unallocated {money(data.allocations.unallocatedAmount)}</p><table className="w-full min-w-[980px] text-left text-xs"><thead><tr className="border-b text-[10px] uppercase text-slate-500"><th className="py-2">Date</th><th>Receipt</th><th>Student</th><th>Class</th><th>Fee head</th><th>Period</th><th>Method</th><th className="text-right">Gross</th><th className="text-right">Reversed</th><th className="text-right">Net</th></tr></thead><tbody>{data.allocations.allocations.map((row, index) => <tr key={row.receiptNumber + '-' + index} className="border-b border-slate-100"><td className="py-3">{row.paymentDate ? new Date(row.paymentDate).toLocaleDateString('en-IN') : '—'}</td><td className="font-bold">{row.receiptNumber}</td><td>{row.studentName}</td><td>{row.className}</td><td>{row.feeHead}</td><td>{row.period}</td><td>{row.paymentMethod}</td><td className="text-right font-black">{money(row.amount)}</td><td className="text-right">{money(row.reversedAmount)}</td><td className="text-right font-black">{money(row.netAllocatedAmount)}</td></tr>)}{!data.allocations.allocations.length && <tr><td colSpan="10" className="py-8 text-center text-slate-500">No V2 payment allocations found.</td></tr>}</tbody></table></div>}
      {loading && <p className="text-center text-xs font-bold text-slate-500">Refreshing V2 report data…</p>}
      {!loading && !error && !data.summary && <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500"><Users className="mx-auto mb-2" size={22}/>No V2 financial report data available.</div>}
    </div>
  );
}
