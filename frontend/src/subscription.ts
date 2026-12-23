import { useSyncExternalStore } from 'react';
import { getUser } from './api';
import { useToast } from './ui';

/**
 * Feature locking by subscription plan (FRONTEND ONLY - nothing here changes what the backend allows).
 *
 *  - The plan comes from the server (GET /billing/status): during the 30-day free trial that is TRIAL_PLAN on the backend
 *    (default "advanced" = everything unlocked); after payment it is the plan that was paid for.
 *  - Edit FEATURES to change which plan unlocks what ('basic' = available to everybody).
 *  - If the server cannot be reached (older backend), it falls back to VITE_SUBSCRIPTION_PLAN, then to 'basic'.
 */
export type Plan = 'basic' | 'mid' | 'advanced';
export const PLAN_ORDER: Plan[] = ['basic', 'mid', 'advanced'];
export const PLAN_NAME: Record<Plan, string> = { basic: 'Basic', mid: 'Mid', advanced: 'Advanced' };

export type FeatureKey = 'calls' | 'bulk_mailing' | 'email_management' | 'starred_tickets' | 'watched_tickets';
export const FEATURES: Record<FeatureKey, { label: string; min: Plan }> = {
  calls: { label: 'Audio & video calls', min: 'mid' },
  starred_tickets: { label: 'Starred tickets', min: 'mid' },
  watched_tickets: { label: 'Tickets I am watching', min: 'mid' },
  bulk_mailing: { label: 'Bulk mailing', min: 'advanced' },
  email_management: { label: 'Email management', min: 'advanced' },
};

export const LOCK_MESSAGE = 'Sorry, subscribe to a higher plan to access this feature.';

// ---- plan state, shared by the whole app (set by useBilling() once the server has answered) ----
let serverPlan: Plan | null | undefined;      // undefined = not loaded yet · null = trial/plan expired (nothing unlocked)
let version = 0; const listeners = new Set<() => void>();
export function setServerPlan(p: Plan | null) { if (p !== serverPlan) { serverPlan = p; version++; listeners.forEach(l => l()); } }
/** Call once in any component that renders differently when locked, so it re-renders when the plan arrives or changes. */
export const usePlanVersion = () => useSyncExternalStore(cb => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => version);

const asPlan = (v: any): Plan | null => { const p = String(v || '').toLowerCase(); const m = p === 'premium' ? 'advanced' : p; return (PLAN_ORDER as string[]).includes(m) ? (m as Plan) : null; };
export function currentPlan(): Plan {
  if (serverPlan) return serverPlan;
  if (serverPlan === null) return 'basic';
  return asPlan(getUser()?.plan) || asPlan((import.meta as any).env?.VITE_SUBSCRIPTION_PLAN) || 'basic';
}
export const planIncludes = (plan: Plan, f: FeatureKey) => PLAN_ORDER.indexOf(plan) >= PLAN_ORDER.indexOf(FEATURES[f].min);
export const isLocked = (f: FeatureKey) => !planIncludes(currentPlan(), f);

/** Returns a guard: `if (guard('calls')) return;` shows the upgrade notification and returns true when the feature is locked. */
export function useFeatureGuard() {
  const toast = useToast();
  return (f: FeatureKey): boolean => { if (!isLocked(f)) return false; toast(LOCK_MESSAGE, 'error'); return true; };
}
