import { getUser } from './api';
import { useToast } from './ui';

/**
 * FRONTEND-ONLY feature locking by subscription plan.
 * Nothing here talks to the backend: locked features are simply not reachable from the UI.
 *
 * To change what is locked, edit FEATURES below (set `min` to the lowest plan that may use it;
 * use 'basic' to unlock a feature for everybody).
 * To change which plan this installation is on, set VITE_SUBSCRIPTION_PLAN in the frontend .env
 * (basic | premium) and rebuild. If the logged-in user object ever carries a `plan` field, that wins.
 */
export type Plan = 'basic' | 'premium';
const ORDER: Plan[] = ['basic', 'premium'];

export type FeatureKey = 'calls' | 'bulk_mailing' | 'email_management' | 'starred_tickets' | 'watched_tickets';
export const FEATURES: Record<FeatureKey, { label: string; min: Plan }> = {
  calls: { label: 'Audio & video calls', min: 'premium' },
  bulk_mailing: { label: 'Bulk mailing', min: 'premium' },
  email_management: { label: 'Email management', min: 'premium' },
  starred_tickets: { label: 'Starred tickets', min: 'premium' },
  watched_tickets: { label: 'Tickets I am watching', min: 'premium' },
};

export const LOCK_MESSAGE = 'Sorry, subscribe to a higher plan to access this feature.';

export function currentPlan(): Plan {
  const p = String(getUser()?.plan || (import.meta as any).env?.VITE_SUBSCRIPTION_PLAN || 'basic').toLowerCase();
  return (ORDER as string[]).includes(p) ? (p as Plan) : 'basic';
}
export const isLocked = (f: FeatureKey) => ORDER.indexOf(currentPlan()) < ORDER.indexOf(FEATURES[f].min);

/** Returns a guard: `if (guard('calls')) return;` → shows the upgrade notification and returns true when the feature is locked. */
export function useFeatureGuard() {
  const toast = useToast();
  return (f: FeatureKey): boolean => { if (!isLocked(f)) return false; toast(LOCK_MESSAGE, 'error'); return true; };
}
