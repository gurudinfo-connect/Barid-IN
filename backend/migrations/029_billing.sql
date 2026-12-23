-- Subscription + payments. Additive: existing data is untouched.
-- One row per company. status is 'trial' until the first successful payment, then 'active'.
-- "expired" is never stored - it is derived from trial_ends_at / current_period_end so it can never be out of date.
CREATE TABLE IF NOT EXISTS subscriptions (
  company_id UUID PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'trial' CHECK (status IN ('trial','active')),
  plan TEXT CHECK (plan IN ('basic','mid','advanced')),
  billing_cycle TEXT CHECK (billing_cycle IN ('monthly','yearly')),
  trial_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  trial_ends_at TIMESTAMPTZ NOT NULL,
  current_period_end TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Companies that already exist when this migration runs get their 30-day trial starting now.
INSERT INTO subscriptions (company_id, trial_started_at, trial_ends_at)
  SELECT id, now(), now() + interval '30 days' FROM companies ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS billing_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  plan TEXT NOT NULL CHECK (plan IN ('basic','mid','advanced')),
  cycle TEXT NOT NULL CHECK (cycle IN ('monthly','yearly')),
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created','paid','failed')),
  method TEXT,                                   -- upi / card / netbanking / wallet ... as reported by the gateway
  razorpay_order_id TEXT NOT NULL UNIQUE,
  razorpay_payment_id TEXT UNIQUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_billing_payments_company ON billing_payments(company_id, created_at DESC);

-- Dedupe for owner reminders: one row per (company, reminder kind, period) so the hourly job never double-sends.
CREATE TABLE IF NOT EXISTS billing_reminders (
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  period_key TEXT NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, kind, period_key)
);
