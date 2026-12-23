import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, fmtDate, label } from '../api';
import { Empty, ErrorBox, Ic, PageHead, Skeleton, useToast } from '../ui';
import { inr, loadRazorpay, useBilling } from '../billing';
import { FEATURES, PLAN_NAME, PLAN_ORDER, Plan, planIncludes } from '../subscription';

type Cycle = 'monthly' | 'yearly';
/** "Preferred method" only pre-selects a tab inside Razorpay's checkout; every enabled method stays available there. */
const METHODS = [
  { key: 'upi', label: 'UPI', sub: 'Google Pay, PhonePe, Paytm, BHIM', prefill: 'upi' },
  { key: 'credit', label: 'Credit card', sub: 'Visa, Mastercard, RuPay, Amex', prefill: 'card' },
  { key: 'debit', label: 'Debit card', sub: 'Visa, Mastercard, RuPay', prefill: 'card' },
  { key: 'netbanking', label: 'Net banking', sub: 'All major Indian banks', prefill: 'netbanking' },
  { key: 'apple', label: 'Apple Pay', sub: 'Appears at checkout on eligible Apple devices', prefill: undefined },
] as const;
const METHOD_LABEL: Record<string, string> = { upi: 'UPI', card: 'Card', netbanking: 'Net banking', wallet: 'Wallet', emi: 'EMI', paylater: 'Pay later' };
const BASE_FEATURES = ['Tickets, incidents & service requests', 'Projects, tasks & visual boards', 'Knowledge base & employee centre', 'Text chat, channels & meetings'];

export default function Billing() {
  const toast = useToast(); const qc = useQueryClient();
  const st = useBilling(); const s = st.data;
  const plans = useQuery({ queryKey: ['billing-plans'], queryFn: () => api('/billing/plans') });
  const hist = useQuery({ queryKey: ['billing-history'], queryFn: () => api('/billing/payments') });
  const [plan, setPlan] = useState<Plan>('mid'); const [cycle, setCycle] = useState<Cycle>('monthly'); const [method, setMethod] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const catalog: any[] = plans.data?.plans || []; const sel = catalog.find(p => p.id === plan); const price: number | undefined = sel?.price?.[cycle];
  const renewing = s?.state === 'active' && s.plan === plan;
  const refresh = () => { qc.invalidateQueries({ queryKey: ['billing-status'] }); qc.invalidateQueries({ queryKey: ['billing-history'] }); };

  async function pay() {
    setBusy(true);
    try {
      await loadRazorpay();
      const o = await api('/billing/checkout', { method: 'POST', body: { plan, cycle } });
      const prefill = METHODS.find(m => m.key === method)?.prefill;
      const rzp = new (window as any).Razorpay({
        key: o.keyId, order_id: o.orderId, amount: o.amount, currency: o.currency, name: o.name, description: o.description,
        prefill: { ...o.prefill, ...(prefill ? { method: prefill } : {}) }, theme: { color: '#0b57c4' },
        modal: { ondismiss: () => setBusy(false) },
        handler: async (r: any) => {
          try { await api('/billing/verify', { method: 'POST', body: { razorpay_order_id: r.razorpay_order_id, razorpay_payment_id: r.razorpay_payment_id, razorpay_signature: r.razorpay_signature } }); toast('Payment successful - your plan is now active.', 'success'); }
          catch (e: any) { toast('We could not confirm the payment yet. If money was debited, the plan activates automatically within a few minutes. ' + (e?.message || ''), 'error'); }
          finally { setBusy(false); refresh(); }
        },
      });
      rzp.on('payment.failed', (r: any) => { toast(r?.error?.description || 'Payment failed. You can try again.', 'error'); setBusy(false); });
      rzp.open();
    } catch (e: any) { toast(e.message || 'Could not start the payment', 'error'); setBusy(false); }
  }

  const status = !s ? (st.error ? <ErrorBox error={st.error} /> : <Skeleton rows={2} />) : s.state === 'trial'
    ? <><b>Free trial</b> - {s.daysLeft} day{s.daysLeft === 1 ? '' : 's'} left <span className="sub">(ends {fmtDate(s.endsAt)})</span></>
    : s.state === 'active'
      ? <><b>{PLAN_NAME[s.plan!]} plan</b> · {label(s.billingCycle)} - {s.daysLeft} day{s.daysLeft === 1 ? '' : 's'} left <span className="sub">(ends {fmtDate(s.endsAt)})</span></>
      : <span style={{ color: 'var(--red)' }}><b>{s.wasPaid ? 'Your plan has ended' : 'Your free trial has ended'}</b> on {fmtDate(s.endsAt)}. Pay below to continue.</span>;

  return <>
    <PageHead crumbs={[{ label: 'Payments' }]} title="Payments" sub="Choose a plan, pay securely and see your payment history" />
    <section className="card bill-status"><Ic n="card" /><div>{status}</div></section>

    <section className="card bill-plan">
      <div className="bill-toggles">
        <div className="seg" role="tablist" aria-label="Plan">{PLAN_ORDER.map(p => <button key={p} role="tab" aria-selected={plan === p} onClick={() => setPlan(p)}>{PLAN_NAME[p]}</button>)}</div>
        <div className="seg" role="tablist" aria-label="Billing period">{(['monthly', 'yearly'] as Cycle[]).map(c => <button key={c} role="tab" aria-selected={cycle === c} onClick={() => setCycle(c)}>{label(c)}</button>)}</div>
      </div>
      {plans.isLoading ? <Skeleton rows={4} /> : <div className="bill-grid">
        <div>
          <h2>{sel?.name} <span className="sub" style={{ fontSize: 14, fontWeight: 500 }}>- {sel?.tagline}</span></h2>
          <div className="price">{price != null ? inr(price) : '-'}<small> / {cycle === 'monthly' ? 'month' : 'year'}</small></div>
          <ul className="feat">
            {BASE_FEATURES.map(f => <li key={f}><Ic n="check" />{f}</li>)}
            {(Object.keys(FEATURES) as (keyof typeof FEATURES)[]).map(k => { const on = planIncludes(plan, k); return <li key={k} className={on ? '' : 'off'}><Ic n={on ? 'check' : 'lock'} />{FEATURES[k].label}{!on && <span className="sub"> - {PLAN_NAME[FEATURES[k].min]} and above</span>}</li>; })}
          </ul>
        </div>
        <div>
          <h3 style={{ fontSize: 15, marginBottom: 8 }}>Pay with</h3>
          <div className="pm-grid">{METHODS.map(m => <button key={m.key} type="button" className="pm" aria-pressed={method === m.key} onClick={() => setMethod(method === m.key ? null : m.key)}><b>{m.label}</b><small>{m.sub}</small></button>)}</div>
          <p className="sub" style={{ margin: '10px 0 14px' }}>Payments are processed by Razorpay. You can still switch method inside the secure payment window.</p>
          {plans.data && !plans.data.gatewayConfigured && <div className="err" role="alert" style={{ marginBottom: 12 }}>Online payments are not set up yet. Add the Razorpay keys on the server to enable the Pay button.</div>}
          <button className="btn primary" style={{ width: '100%', justifyContent: 'center', padding: 12 }} disabled={busy || !price || !plans.data?.gatewayConfigured} onClick={pay}><Ic n="lock" />{busy ? 'Opening secure payment…' : `${renewing ? 'Renew' : 'Pay'} ${price != null ? inr(price) : ''}`}</button>
        </div>
      </div>}
    </section>

    <section className="card" style={{ padding: 0, marginTop: 16 }}>
      <h3 style={{ padding: '14px 18px 0' }}>Payment history</h3>
      {hist.isLoading ? <div style={{ padding: 18 }}><Skeleton rows={3} /></div> : hist.error ? <div style={{ padding: 18 }}><ErrorBox error={hist.error} /></div> : !hist.data?.data.length ? <Empty icon="card" title="No payments yet">Your payments will be listed here.</Empty> :
        <div style={{ overflowX: 'auto' }}><table className="tbl"><thead><tr><th>Date</th><th>Plan</th><th>Period</th><th>Amount</th><th>Method</th><th>Payment ID</th></tr></thead><tbody>
          {hist.data.data.map((h: any) => <tr key={h.id}><td>{fmtDate(h.paid_at)}</td><td>{PLAN_NAME[h.plan as Plan]}</td><td>{label(h.cycle)}</td><td>{inr(Number(h.amount_paise))}</td><td>{METHOD_LABEL[h.method] || label(h.method) || '-'}</td><td><code>{h.razorpay_payment_id}</code></td></tr>)}</tbody></table></div>}
    </section>
  </>;
}
