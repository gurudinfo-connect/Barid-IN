import type { RequestHandler } from 'express';
import { describeSubscription, ensureSubscription } from './billing';
import { ensureBillingSchema } from './billingSchema';
import { PlanId } from './plans';

const ORDER: PlanId[] = ['basic', 'mid', 'advanced'];
export function hasTier(actual: PlanId | null, required: PlanId) {
  return actual !== null && ORDER.indexOf(actual) >= ORDER.indexOf(required);
}
/** Subscription is stored per organisation in hosted PostgreSQL. An install cannot restart its clock. */
export async function companyTier(companyId: string) {
  await ensureBillingSchema();
  return describeSubscription(await ensureSubscription(companyId));
}
/** Use AFTER requireAuth. Frontend locks are explanatory, not a security boundary. */
export function requireTier(required: PlanId): RequestHandler {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
    companyTier(req.user.company_id).then(s => {
      if (s.state === 'expired') return res.status(402).json({ error: 'Your trial or subscription has expired. Renew to continue.' });
      if (!hasTier(s.effectivePlan, required)) return res.status(403).json({ error: `Upgrade to the ${required} plan to use this feature.` });
      next();
    }).catch(next);
  };
}
