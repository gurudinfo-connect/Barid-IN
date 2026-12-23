/**
 * Plans, prices and trial settings - the single source of truth (the frontend reads them from GET /billing/plans).
 *
 * !! The default prices below are PLACEHOLDERS. Set the real ones without touching code, in the backend environment:
 *    PRICE_BASIC_MONTHLY=999  PRICE_MID_MONTHLY=2499  PRICE_ADVANCED_MONTHLY=4999      (rupees)
 *    PRICE_BASIC_YEARLY=...   (optional; defaults to 12 x monthly)
 * Which features each plan unlocks is set in frontend/src/subscription.ts (FEATURES).
 */
export type PlanId = 'basic' | 'mid' | 'advanced';
export type Cycle = 'monthly' | 'yearly';
export const PLAN_IDS: PlanId[] = ['basic', 'mid', 'advanced'];
export const CYCLES: Cycle[] = ['monthly', 'yearly'];
export const CURRENCY = 'INR';
export const PERIOD_DAYS: Record<Cycle, number> = { monthly: 30, yearly: 365 };

const DEFAULT_MONTHLY_RUPEES: Record<PlanId, number> = { basic: 999, mid: 2499, advanced: 4999 };   // PLACEHOLDER prices
const rupeesToPaise = (v: string | undefined, fallback: number) => { const n = Number(v); return v !== undefined && v !== '' && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : fallback; };

export const TRIAL_DAYS = () => { const n = parseInt(process.env.TRIAL_DAYS || '30', 10); return Number.isFinite(n) && n > 0 ? n : 30; };
/** Features available during the free trial. Default 'basic' so the locks show during the trial. Set TRIAL_PLAN=advanced to give trial users everything. */
export const TRIAL_PLAN = (): PlanId => (PLAN_IDS.includes(process.env.TRIAL_PLAN as PlanId) ? (process.env.TRIAL_PLAN as PlanId) : 'basic');

export function planCatalog() {
  const meta: Record<PlanId, { name: string; tagline: string }> = {
    basic: { name: 'Basic', tagline: 'Core helpdesk for small teams' },
    mid: { name: 'Mid', tagline: 'Adds calls and favorites for growing teams' },
    advanced: { name: 'Advanced', tagline: 'Everything, including bulk mailing' },
  };
  return PLAN_IDS.map(id => {
    const monthly = rupeesToPaise(process.env[`PRICE_${id.toUpperCase()}_MONTHLY`], DEFAULT_MONTHLY_RUPEES[id] * 100);
    const yearly = rupeesToPaise(process.env[`PRICE_${id.toUpperCase()}_YEARLY`], monthly * 12);
    return { id, ...meta[id], price: { monthly, yearly } as Record<Cycle, number> };
  });
}
export const priceFor = (plan: PlanId, cycle: Cycle) => planCatalog().find(p => p.id === plan)!.price[cycle];
