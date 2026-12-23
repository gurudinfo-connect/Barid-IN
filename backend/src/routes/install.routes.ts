import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { z } from 'zod';
import { withTransaction } from '../db/pool';
import { TRIAL_DAYS } from '../lib/plans';
import { ensureBillingSchema } from '../lib/billingSchema';

/** Self-service signup used by the Windows setup: a new, separate company with a random first password. */
const router = Router();
const schema = z.object({ company: z.string().trim().min(2).max(120), name: z.string().trim().min(2).max(100), email: z.string().trim().email().max(254) });
const hits = new Map<string, { n: number; reset: number }>();

router.post('/register', async (req, res) => {
  if (process.env.INSTALL_SIGNUP !== 'true') return res.status(503).json({ error: 'New account signup is switched off' });
  const p = schema.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'Enter your company, your name and a valid email' });
  const now = Date.now(); const h = hits.get(req.ip || '');
  if (!h || now > h.reset) hits.set(req.ip || '', { n: 1, reset: now + 3_600_000 });
  else if (++h.n > 5) return res.status(429).json({ error: 'Too many signups from this network. Try again in an hour.' });

  const { company, name } = p.data; const email = p.data.email.toLowerCase();
  const password = `Bi7-${crypto.randomBytes(9).toString('base64url')}`;
  const hash = await bcrypt.hash(password, 10);
  try {
    await ensureBillingSchema();
    const created = await withTransaction(async c => {
      if ((await c.query('SELECT 1 FROM users WHERE lower(email)=$1', [email])).rowCount) return false;
      const cid = (await c.query('INSERT INTO companies (name, legal_name, email) VALUES ($1,$1,$2) RETURNING id', [company, email])).rows[0].id;
      const roles: [string, string[]][] = [['admin', ['*']], ['hr', ['tickets.manage.hr', 'people.view', 'requests.decide', 'projects.view', 'reports.view']], ['employee', ['tickets.create', 'tickets.view.own', 'tasks.own', 'projects.view.own']]];
      for (const [r, perms] of roles) await c.query('INSERT INTO roles (name, permissions) VALUES ($1,$2) ON CONFLICT (name) DO NOTHING', [r, JSON.stringify(perms)]);
      for (const d of ['IT', 'HR', 'Operations', 'Finance']) await c.query('INSERT INTO departments (company_id, name) VALUES ($1,$2) ON CONFLICT DO NOTHING', [cid, d]);
      const uid = (await c.query(`INSERT INTO users (name, email, password_hash, designation, department_id, must_change_password) VALUES ($1,$2,$3,'System Administrator',(SELECT id FROM departments WHERE company_id=$4 AND name='IT'),true) RETURNING id`, [name, email, hash, cid])).rows[0].id;
      await c.query(`INSERT INTO company_users (company_id, user_id, role_id) VALUES ($1,$2,(SELECT id FROM roles WHERE name='admin'))`, [cid, uid]);
      for (const cat of ['IT Support', 'Software and Applications', 'Hardware', 'Network and Internet', 'HR and Employee Services', 'General Inquiry']) await c.query('INSERT INTO ticket_categories (company_id, name, hr_visible) VALUES ($1,$2,$3)', [cid, cat, cat.startsWith('HR') || cat.startsWith('General')]);
      for (const [n, pr, first, resolve] of [['Critical', 'critical', 30, 240], ['High', 'high', 60, 480], ['Medium', 'medium', 240, 1440], ['Low', 'low', 480, 4320]]) await c.query('INSERT INTO sla_policies (company_id, name, priority, first_response_minutes, resolution_minutes) VALUES ($1,$2,$3,$4,$5)', [cid, n, pr, first, resolve]);
      const conv = (await c.query(`INSERT INTO conversations (company_id, type, name, direct_key, created_by) VALUES ($1,'channel','general',$2,$3) RETURNING id`, [cid, `channel:general:${cid}`, uid])).rows[0].id;
      await c.query('INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1,$2)', [conv, uid]);
      await c.query('INSERT INTO subscriptions (company_id, trial_started_at, trial_ends_at) VALUES ($1, now(), now() + make_interval(days => $2))', [cid, TRIAL_DAYS()]);
      return true;
    });
    if (!created) return res.status(409).json({ error: 'This email already has an account. Sign in with it instead.' });
  } catch (e: any) {
    if (e?.code === '23505') return res.status(409).json({ error: 'This email or company is already registered' });
    throw e;
  }
  res.status(201).json({ email, password });
});
export default router;
