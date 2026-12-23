/**
 * Trial and licence state. The Barid-IN licence server (the website's /api endpoints) is the single source of
 * truth for trials, payments and licence keys. This module keeps a cached copy in app_license, so the app keeps
 * working for a while if the licence server cannot be reached.
 *
 * Set LICENCE_SERVER_URL to turn this on. Without it the app uses the old TRIAL_DAYS / SUBSCRIPTION_PLAN settings.
 *
 * Rules:
 *  - A check never upgrades access when it fails. If the server is unreachable, the last known state is kept
 *    and the local expiry date is still enforced.
 *  - A state we have never confirmed ('unknown', e.g. a brand-new install that is offline) keeps working.
 *    Paid features stay on the trial level until the first successful check.
 */
import crypto from 'node:crypto';
import { query } from '../db/pool';
import { HttpError } from './http';

export type SubState = 'unknown' | 'new' | 'trial' | 'licensed' | 'expired';
export interface Snapshot {
  state: SubState; plan: string | null; planName: string | null;
  expiresAt: string | null; daysLeft: number; checkedAt: string | null; hasLicenceKey: boolean;
}

const DAY = 86_400_000;
const EMPTY: Snapshot = { state: 'unknown', plan: null, planName: null, expiresAt: null, daysLeft: 0, checkedAt: null, hasLicenceKey: false };
let cache: Snapshot = { ...EMPTY };
let timer: NodeJS.Timeout | null = null;

export const licenceServer = () => (process.env.LICENCE_SERVER_URL || '').trim().replace(/\/+$/, '');
export const licensingEnabled = () => licenceServer() !== '';

/** Current state with the local expiry date applied (so a trial ends on time even if the server is offline). */
export function snapshot(): Snapshot {
  const s = { ...cache };
  if (s.expiresAt) {
    const left = new Date(s.expiresAt).getTime() - Date.now();
    s.daysLeft = Math.max(0, Math.ceil(left / DAY));
    if ((s.state === 'trial' || s.state === 'licensed') && left <= 0) { s.state = 'expired'; s.daysLeft = 0; }
  }
  return s;
}

/** Paid features follow the plan. Trial gives everything; unconfirmed state gives trial level. */
export function premiumUnlocked(): boolean {
  const s = snapshot();
  if (s.state === 'trial' || s.state === 'unknown' || s.state === 'new') return true;
  if (s.state === 'licensed') return s.plan === 'mid' || s.plan === 'advanced';
  return false;
}

/** Whether the app may be used at all. Only an expired trial or licence blocks it. */
export const accessAllowed = (): boolean => snapshot().state !== 'expired';

// ---------- installation id and cached row ----------
async function loadRow() {
  await query('INSERT INTO app_license (id, instance_id) VALUES (1, $1) ON CONFLICT (id) DO NOTHING', [crypto.randomUUID()]);
  const [r] = await query<any>('SELECT instance_id, licence_key, state, plan, plan_name, expires_at, checked_at FROM app_license WHERE id = 1');
  return r;
}
function toCache(r: any) {
  cache = {
    state: (r.state as SubState) || 'unknown', plan: r.plan || null, planName: r.plan_name || null,
    expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : null,
    daysLeft: 0, checkedAt: r.checked_at ? new Date(r.checked_at).toISOString() : null, hasLicenceKey: Boolean(r.licence_key),
  };
}

// ---------- calls to the licence server ----------
async function post(path: string, body: unknown): Promise<any> {
  let r: Response;
  try {
    r = await fetch(licenceServer() + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  } catch { throw new HttpError(502, 'The payment service is not reachable right now. Please try again shortly.'); }
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) {
    const msg = typeof j.error === 'string' ? j.error : 'The payment service could not complete this request.';
    throw new HttpError(r.status >= 400 && r.status < 500 ? r.status : 502, msg);
  }
  return j;
}
async function get(path: string): Promise<any> {
  let r: Response;
  try { r = await fetch(licenceServer() + path, { signal: AbortSignal.timeout(15_000) }); }
  catch { throw new HttpError(502, 'The payment service is not reachable right now. Please try again shortly.'); }
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new HttpError(502, 'The payment service could not load the plans.');
  return j;
}

// ---------- state refresh ----------
/** Ask the licence server for the current state and store it. Safe to call often. */
export async function refreshSubscription(): Promise<Snapshot> {
  if (!licensingEnabled()) return snapshot();
  const row = await loadRow();
  try {
    // First contact starts the 30-day trial for this installation. Later calls return the same trial.
    let next: any = await post('/api/trial/start', { machineId: row.instance_id });
    if (row.licence_key) {
      const acc = await post('/api/access/status', { machineId: row.instance_id, licenseKey: row.licence_key });
      if (acc.state === 'licensed') next = acc;   // a confirmed paid licence takes priority; an expired licence leaves the trial in place
    }
    await query(
      'UPDATE app_license SET state=$1, plan=$2, plan_name=$3, expires_at=$4, checked_at=now() WHERE id=1',
      [next.state, next.plan ?? null, next.planName ?? (next.state === 'trial' ? 'Free trial' : null), next.expiresAt ?? null],
    );
  } catch (e: any) {
    console.warn('[subscription] check failed, keeping last known state:', e?.message || e);
  }
  toCache(await loadRow());
  return snapshot();
}

export function startSubscriptionChecks(everyMinutes = 60) {
  if (!licensingEnabled() || timer) return;
  refreshSubscription().catch(() => {});
  timer = setInterval(() => refreshSubscription().catch(() => {}), everyMinutes * 60_000);
  timer.unref();
}

/** Load the cached state from the database before the first request (called once at startup). */
export async function loadSubscriptionCache() {
  if (!licensingEnabled()) return;
  toCache(await loadRow());
}

// ---------- billing actions (proxied from the admin screen) ----------
let plansCache: { at: number; data: any } | null = null;
export async function publicPlans() {
  if (!licensingEnabled()) return { plans: [], paymentMethods: [], paymentsEnabled: false, trialDays: 30, periodDays: 30, currency: 'INR' };
  if (plansCache && Date.now() - plansCache.at < 10 * 60_000) return plansCache.data;
  const data = await get('/api/plans');
  plansCache = { at: Date.now(), data };
  return data;
}

export async function createOrder(input: { planId: string; name: string; email: string; organization: string }) {
  const row = await loadRow();
  return post('/api/pay/order', { ...input, machineId: row.instance_id });
}

export async function verifyPayment(input: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) {
  const j = await post('/api/pay/verify', input);
  await query('UPDATE app_license SET licence_key=$1 WHERE id=1', [j.licenseKey]);
  await refreshSubscription();
  return { ...j, state: snapshot().state, planName: snapshot().planName, expiresAt: snapshot().expiresAt };
}

export async function activateKey(key: string) {
  const row = await loadRow();
  const k = key.trim().toUpperCase();
  const j = await post('/api/access/status', { machineId: row.instance_id, licenseKey: k });
  if (j.state === 'expired') throw new HttpError(400, 'This licence key has expired. Please renew your plan.');
  if (j.state !== 'licensed') throw new HttpError(400, 'That licence key was not recognised. Check it and try again.');
  await query('UPDATE app_license SET licence_key=$1 WHERE id=1', [k]);
  await refreshSubscription();
  return snapshot();
}

/** Reset for tests. */
export const _resetForTests = () => { cache = { ...EMPTY }; plansCache = null; };
