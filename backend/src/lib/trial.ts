import { RequestHandler } from 'express';
import { query } from '../db/pool';
import { accessAllowed, licensingEnabled } from './subscription';

/** Routes that must stay open so people can sign in and choose a plan after the trial ends. */
const OPEN = ['/api/v1/health', '/api/v1/auth/', '/api/v1/billing/', '/api/v1/plan'];
const PAYMENT_MSG = 'Your Barid-IN free trial has ended. An administrator needs to choose a plan to continue.';

/** Time-limited trial. TRIAL_DAYS unset or 0 means no limit. The start date is stored in the database. */
export const trialGate: RequestHandler = async (req, res, next) => {
  if (licensingEnabled()) {
    if (OPEN.some(p => req.path === p || req.path.startsWith(p)) || accessAllowed()) return next();
    return res.status(402).json({ success: false, statusCode: 402, code: 'payment_required', message: PAYMENT_MSG, error: PAYMENT_MSG });
  }
  const days = Number(process.env.TRIAL_DAYS || 0);
  if (!days || req.path === '/api/v1/health') return next();
  await query('CREATE TABLE IF NOT EXISTS app_trial (id int PRIMARY KEY, started_at timestamptz NOT NULL DEFAULT now())');
  await query('INSERT INTO app_trial (id) VALUES (1) ON CONFLICT DO NOTHING');
  const [row] = await query<{ expired: boolean }>("SELECT now() > started_at + $1 * interval '1 day' AS expired FROM app_trial WHERE id = 1", [days]);
  if (!row.expired) return next();
  res.status(402).json({ success: false, statusCode: 402, code: 'payment_required', message: PAYMENT_MSG, error: PAYMENT_MSG });
};
