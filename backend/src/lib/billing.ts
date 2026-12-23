import { query, withTransaction } from '../db/pool';
import { PERIOD_DAYS, PlanId, Cycle, TRIAL_DAYS, TRIAL_PLAN } from './plans';

export interface SubRow { company_id: string; status: 'trial' | 'active'; plan: PlanId | null; billing_cycle: Cycle | null; trial_started_at: Date; trial_ends_at: Date; current_period_end: Date | null; }
export type SubState = 'trial' | 'active' | 'expired';

/** Every company has exactly one subscription row; it is created lazily so a fresh install starts its trial on first use. */
export async function ensureSubscription(companyId: string): Promise<SubRow> {
  await query(`INSERT INTO subscriptions (company_id, trial_started_at, trial_ends_at) VALUES ($1, now(), now() + make_interval(days => $2)) ON CONFLICT (company_id) DO NOTHING`, [companyId, TRIAL_DAYS()]);
  return (await query<SubRow>(`SELECT * FROM subscriptions WHERE company_id=$1`, [companyId]))[0];
}

/** Pure: derive what the app should do right now. 'expired' is computed, never stored. */
export function describeSubscription(s: SubRow, now: Date = new Date()) {
  const end = s.status === 'active' ? s.current_period_end : s.trial_ends_at;
  const running = !!end && end.getTime() > now.getTime();
  const state: SubState = running ? s.status : 'expired';
  const msPerDay = 86_400_000;
  return {
    state,
    plan: s.plan,                                                   // the plan that was paid for (null while on trial)
    effectivePlan: state === 'trial' ? TRIAL_PLAN() : state === 'active' ? s.plan : null,   // what feature-locking should use
    billingCycle: s.billing_cycle,
    endsAt: end,
    daysLeft: end ? Math.ceil((end.getTime() - now.getTime()) / msPerDay) : null,   // <= 0 once expired
    trialStartedAt: s.trial_started_at,
    wasPaid: s.status === 'active',
  };
}

/**
 * Marks one created payment as paid and extends / switches the subscription. Idempotent: the checkout callback and the
 * webhook may both arrive, and only the first one changes anything. Returns true if THIS call activated it.
 */
export async function activatePayment(paymentRowId: string, razorpayPaymentId: string, method: string | null): Promise<boolean> {
  return withTransaction(async c => {
    const p = (await c.query(`UPDATE billing_payments SET status='paid', razorpay_payment_id=$2, method=$3, paid_at=now() WHERE id=$1 AND status <> 'paid' RETURNING *`, [paymentRowId, razorpayPaymentId, method])).rows[0];
    if (!p) return false;
    await c.query(`INSERT INTO subscriptions (company_id, trial_started_at, trial_ends_at) VALUES ($1, now(), now()) ON CONFLICT (company_id) DO NOTHING`, [p.company_id]);
    const sub = (await c.query(`SELECT * FROM subscriptions WHERE company_id=$1 FOR UPDATE`, [p.company_id])).rows[0];
    // Renewing the same running plan extends it; first payment, upgrade, downgrade or a lapsed plan starts the period now.
    const extend = sub.status === 'active' && sub.plan === p.plan && sub.current_period_end && new Date(sub.current_period_end) > new Date();
    await c.query(`UPDATE subscriptions SET status='active', plan=$2, billing_cycle=$3, current_period_end = ${extend ? 'current_period_end' : 'now()'} + make_interval(days => $4), updated_at=now() WHERE company_id=$1`,
      [p.company_id, p.plan, p.cycle, PERIOD_DAYS[p.cycle as Cycle]]);
    return true;
  });
}
