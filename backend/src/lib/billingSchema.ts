import { query } from '../db/pool';

/**
 * Makes sure the billing tables exist and have every column the billing code uses.
 * Safe to run any number of times. Runs once per server start (the result is cached) and is retried
 * if it fails, so a missing migration can no longer turn every billing request into a 500.
 */
const STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS subscriptions (
     company_id UUID PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
     status TEXT NOT NULL DEFAULT 'trial',
     plan TEXT,
     billing_cycle TEXT,
     trial_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     trial_ends_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     current_period_end TIMESTAMPTZ,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  // Repair a subscriptions table that exists but is missing columns (e.g. created by a different version).
  `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'trial'`,
  `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS plan TEXT`,
  `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS billing_cycle TEXT`,
  `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS trial_started_at TIMESTAMPTZ NOT NULL DEFAULT now()`,
  `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ NOT NULL DEFAULT now()`,
  `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS current_period_end TIMESTAMPTZ`,
  `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now()`,
  `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`,

  `CREATE TABLE IF NOT EXISTS billing_payments (
     id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
     company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
     plan TEXT NOT NULL,
     cycle TEXT NOT NULL,
     amount_paise BIGINT NOT NULL,
     currency TEXT NOT NULL DEFAULT 'INR',
     status TEXT NOT NULL DEFAULT 'created',
     method TEXT,
     razorpay_order_id TEXT NOT NULL UNIQUE,
     razorpay_payment_id TEXT UNIQUE,
     created_by UUID REFERENCES users(id) ON DELETE SET NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     paid_at TIMESTAMPTZ
   )`,
  `ALTER TABLE billing_payments ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'created'`,
  `ALTER TABLE billing_payments ADD COLUMN IF NOT EXISTS method TEXT`,
  `ALTER TABLE billing_payments ADD COLUMN IF NOT EXISTS razorpay_payment_id TEXT`,
  `ALTER TABLE billing_payments ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ`,
  `CREATE INDEX IF NOT EXISTS idx_billing_payments_company ON billing_payments(company_id, created_at DESC)`,

  `CREATE TABLE IF NOT EXISTS billing_reminders (
     company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
     kind TEXT NOT NULL,
     period_key TEXT NOT NULL,
     sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (company_id, kind, period_key)
   )`,
];

let ready: Promise<void> | null = null;

export function ensureBillingSchema(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      for (const sql of STATEMENTS) await query(sql);
      console.log('Billing schema ready');
    })().catch(err => {
      ready = null;                       // allow a retry on the next request
      console.error('Billing schema setup failed:', err?.message || err);
      throw err;
    });
  }
  return ready;
}
