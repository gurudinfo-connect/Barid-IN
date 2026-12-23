import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, fmtDate, getToken } from './api';
import { Ic } from './ui';
import { PLAN_NAME, Plan, setServerPlan } from './subscription';

export interface BillingStatus {
  state: 'trial' | 'active' | 'expired'; plan: Plan | null; effectivePlan: Plan | null; billingCycle: 'monthly' | 'yearly' | null;
  endsAt: string | null; daysLeft: number | null; wasPaid: boolean; canManage: boolean; gatewayConfigured: boolean;
}
export const inr = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;

/** Subscription state from the server. Also tells the feature-lock layer which plan is active. */
export function useBilling() {
  const q = useQuery<BillingStatus>({ queryKey: ['billing-status'], queryFn: () => api('/billing/status'), enabled: !!getToken(), staleTime: 60_000, refetchInterval: 5 * 60_000, retry: false });
  useEffect(() => { if (q.data) setServerPlan(q.data.state === 'expired' ? null : q.data.effectivePlan); }, [q.data]);
  return q;
}

/** Slim bar under the top menu for Admin / HR: trial countdown, or "plan ends soon". */
export function BillingBanner({ s, base }: { s?: BillingStatus; base: string }) {
  if (!s || !s.canManage || s.state === 'expired' || s.daysLeft == null) return null;
  const left = s.daysLeft, soon = left <= 7;
  if (s.state === 'active' && !soon) return null;
  return <div className={`bill-banner ${soon ? 'warn' : ''}`} role="status"><Ic n="clock" />
    <span>{s.state === 'trial' ? <>Free trial: <b>{days(left)} left</b> (ends {fmtDate(s.endsAt)}).</> : <>Your <b>{PLAN_NAME[s.plan!]}</b> plan ends in <b>{days(left)}</b> ({fmtDate(s.endsAt)}).</>}</span>
    <span className="sp" /><Link className="btn sm primary" to={`${base}/billing`}>{s.state === 'trial' ? 'Choose a plan' : 'Renew now'}</Link></div>;
}

/** Replaces the page content once the trial / plan has ended and nothing has been paid. */
export function Paywall({ s, base }: { s: BillingStatus; base: string }) {
  const what = s.wasPaid ? 'subscription' : 'free trial';
  return <section className="card paywall" role="alert"><div className="pw-ic"><Ic n="lock" /></div><h2>Your {what} has ended</h2>
    {s.canManage
      ? <><p className="sub">Choose a plan and pay to keep using Barid-IN. Nothing has been deleted - everything is here the moment the payment is done.</p><Link className="btn primary" to={`${base}/billing`}><Ic n="card" />Choose a plan &amp; pay</Link></>
      : <p className="sub">Your organization&apos;s {what} has ended. Please ask your administrator or HR to renew the plan.</p>}</section>;
}

let rzpScript: Promise<void> | null = null;
/** Loads Razorpay's hosted checkout (it shows UPI, cards, net banking and, where enabled on the account, Apple Pay). */
export function loadRazorpay(): Promise<void> {
  if ((window as any).Razorpay) return Promise.resolve();
  if (!rzpScript) rzpScript = new Promise<void>((res, rej) => {
    const s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.async = true; s.onload = () => res();
    s.onerror = () => { rzpScript = null; rej(new Error('Could not load the secure payment window. Check your internet connection or ad blocker and try again.')); };
    document.head.appendChild(s);
  });
  return rzpScript;
}
