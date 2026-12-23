import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, fmtDate, getUser } from '../api';
import { ErrorBox, Field, Ic, PageHead, Skeleton, useToast } from '../ui';

declare global { interface Window { Razorpay?: any } }

const inr = (n: number) => '₹' + Number(n).toLocaleString('en-IN');

/** Razorpay Checkout is loaded only when someone presses Pay. */
function loadCheckout(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('The payment window could not load. Check your internet connection and try again.'));
    document.head.appendChild(s);
  });
}

export default function Subscription() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['billing-state'], queryFn: () => api('/billing/state'), staleTime: 30_000 });
  const me = getUser();
  const [sel, setSel] = useState('');
  const [form, setForm] = useState({ name: '', email: '', organization: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<any>(null);
  const [done, setDone] = useState<any>(null);
  const [key, setKey] = useState('');

  useEffect(() => { if (me) setForm(f => ({ name: f.name || me.name || '', email: f.email || me.email || '', organization: f.organization })); }, [me?.email]);

  const s: any = q.data || {};
  const plans: any[] = s.plans || [];
  const chosen = plans.find(p => p.id === sel) || plans.find(p => p.highlight) || plans[0];
  const isAdmin = Boolean(s.isAdmin);
  const refreshAll = () => { qc.invalidateQueries({ queryKey: ['billing-state'] }); qc.invalidateQueries({ queryKey: ['plan'] }); };

  const status = (): string => {
    if (q.isLoading) return 'Checking your subscription…';
    if (s.state === 'trial') return `Free trial: ${s.daysLeft} day${s.daysLeft === 1 ? '' : 's'} left, ends ${fmtDate(s.expiresAt)}.`;
    if (s.state === 'licensed') return `${s.planName || 'Subscription'} plan: active until ${fmtDate(s.expiresAt)} (${s.daysLeft} days left).`;
    if (s.state === 'expired') return 'Your trial or plan has ended. Choose a plan below to continue.';
    return 'Your subscription is being checked.';
  };

  const pay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chosen) return;
    setErr(null); setBusy(true);
    try {
      const o = await api('/billing/order', { method: 'POST', body: { planId: chosen.id, ...form } });
      await loadCheckout();
      const rz = new window.Razorpay({
        key: o.keyId, amount: o.amount, currency: o.currency, name: 'Barid-IN', description: o.description, order_id: o.orderId,
        prefill: { name: form.name, email: form.email }, theme: { color: '#1f5fe0' },
        method: { upi: true, card: true, netbanking: true, wallet: true, emi: false, paylater: false },
        handler: async (resp: any) => {
          try {
            const v = await api('/billing/verify', { method: 'POST', body: {
              razorpay_order_id: resp.razorpay_order_id, razorpay_payment_id: resp.razorpay_payment_id, razorpay_signature: resp.razorpay_signature } });
            setDone(v); refreshAll(); toast('Payment received. Your plan is active.', 'success');
          } catch (x) { setErr(x); }
          finally { setBusy(false); }
        },
        modal: { ondismiss: () => setBusy(false) },
      });
      rz.on('payment.failed', (r: any) => { setErr(new Error('Payment failed: ' + (r?.error?.description || 'please try another method.'))); setBusy(false); });
      rz.open();
    } catch (x) { setErr(x); setBusy(false); }
  };

  const activate = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    try {
      await api('/billing/activate', { method: 'POST', body: { licenseKey: key.trim() } });
      setKey(''); refreshAll(); toast('Licence key activated', 'success');
    } catch (x) { setErr(x); }
  };

  const refresh = async () => {
    setErr(null);
    try { await api('/billing/refresh', { method: 'POST' }); refreshAll(); } catch (x) { setErr(x); }
  };

  return (
    <>
      <PageHead crumbs={[{ label: 'Subscription & payments' }]} title="Subscription & payments" sub="Your free trial, your plan and how to pay" />
      <ErrorBox error={err} />

      <section className="card" aria-live="polite">
        {q.isLoading ? <Skeleton rows={2} /> : <>
          <h3 style={{ marginTop: 0 }}>Your subscription</h3>
          <p>{status()}</p>
          {s.hasLicenceKey && <p className="muted">A licence key is saved on this server.</p>}
          {isAdmin && <button className="btn" type="button" onClick={refresh}>Check status now</button>}
        </>}
      </section>

      {done && (
        <section className="card" role="status">
          <h3 style={{ marginTop: 0 }}>Payment received. Thank you.</h3>
          <p>Your {done.planName} plan is active until {fmtDate(done.expiresAt)}.</p>
          <p>Licence key: <strong>{done.licenseKey}</strong></p>
          <p className="muted">{done.emailed ? 'We have also emailed this key to the buyer.' : 'Please write this key down. It is saved on this server.'}</p>
        </section>
      )}

      {!isAdmin && (
        <section className="card"><p>Only an administrator can change the subscription. Ask your administrator to choose a plan.</p></section>
      )}

      {isAdmin && !s.licensing && (
        <section className="card"><p>Online payments are not connected to this server yet. Ask the Barid-IN team to set the licence server address.</p></section>
      )}

      {isAdmin && s.licensing && (
        <>
          <section className="card">
            <h3 style={{ marginTop: 0 }}>Choose a plan</h3>
            <div className="tabs" role="tablist" aria-label="Plans">
              {plans.map(p => (
                <button key={p.id} role="tab" aria-selected={chosen?.id === p.id} className={`tab ${chosen?.id === p.id ? 'on' : ''}`} onClick={() => setSel(p.id)}>{p.name}</button>
              ))}
            </div>
            {chosen && (
              <div>
                <h3>{chosen.name}</h3>
                <p className="muted">{chosen.tagline}</p>
                <p><strong>{chosen.priceInr ? inr(chosen.priceInr) : 'Price to be announced'}</strong> {chosen.priceInr ? `for ${s.periodDays} days` : ''}</p>
                <ul>{(chosen.features || []).map((f: string) => <li key={f}>{f}</li>)}</ul>
              </div>
            )}
          </section>

          <section className="card">
            <h3 style={{ marginTop: 0 }}>How you can pay</h3>
            <ul>{(s.paymentMethods || []).map((m: any) => <li key={m.label}><strong>{m.label}</strong>{m.note ? ` · ${m.note}` : ''}</li>)}</ul>
            <p className="muted">Payments are processed securely by Razorpay. Barid-IN never stores your card or bank details.</p>
          </section>

          {chosen?.buyable && s.paymentsEnabled ? (
            <form className="card form" onSubmit={pay} noValidate>
              <h3 style={{ marginTop: 0 }}>Pay for {chosen.name}</h3>
              <div className="form two">
                <Field label="Full name" req><input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} autoComplete="name" maxLength={80} required /></Field>
                <Field label="Email (the licence key is sent here)" req><input type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} autoComplete="email" maxLength={254} required /></Field>
              </div>
              <Field label="Organisation"><input value={form.organization} onChange={e => setForm({ ...form, organization: e.target.value })} maxLength={120} /></Field>
              <div><button className="btn primary" disabled={busy}>{busy ? 'Opening payment…' : <>Pay {inr(chosen.priceInr)} <Ic n="arrow" /></>}</button></div>
            </form>
          ) : (
            <section className="card"><p>{chosen?.priceInr ? 'Online payment is being set up. Please contact us to buy this plan.' : 'This plan is not on sale yet. Please contact us.'}</p></section>
          )}

          <section className="card form">
            <h3 style={{ marginTop: 0 }}>Already bought a licence key?</h3>
            <form onSubmit={activate} className="form">
              <Field label="Licence key" hint="Looks like BIN-XXXX-XXXX-XXXX-XXXX"><input value={key} onChange={e => setKey(e.target.value)} placeholder="BIN-XXXX-XXXX-XXXX-XXXX" maxLength={40} /></Field>
              <div><button className="btn" disabled={!key.trim()}>Activate key</button></div>
            </form>
          </section>
        </>
      )}
    </>
  );
}
