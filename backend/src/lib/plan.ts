/**
 * Subscription plan gating. The plan is set by whoever runs the server (SUBSCRIPTION_PLAN), never from the app UI.
 * Anything other than "premium" — including unset — is the basic plan, so features stay locked by default.
 */
export type Plan = 'basic' | 'premium';
export type Feature = 'calls' | 'bulk_mail';   // bulk_mail covers Bulk Mailing and Email Management
export const UPGRADE_MESSAGE = 'Sorry, subscribe to a higher plan to access this feature.';

import { licensingEnabled, premiumUnlocked, snapshot } from './subscription';

export const currentPlan = (): Plan => {
  if (licensingEnabled()) return premiumUnlocked() ? 'premium' : 'basic';   // licence server decides
  return process.env.SUBSCRIPTION_PLAN?.trim().toLowerCase() === 'premium' ? 'premium' : 'basic';
};
/** The purchased plan id (basic | mid | advanced), or 'trial'. */
export const planLabel = () => { const s = snapshot(); return s.state === 'licensed' ? (s.plan || 'basic') : s.state === 'trial' ? 'trial' : currentPlan(); };
export const features = (): Record<Feature, boolean> => { const premium = currentPlan() === 'premium'; return { calls: premium, bulk_mail: premium }; };
export const hasFeature = (f: Feature) => features()[f];
