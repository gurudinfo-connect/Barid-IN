/**
 * Run only by an authenticated service operator on the backend host, not via a public website request.
 * Provisions a unique company / admin / 30-day subscription in the EXISTING hosted PostgreSQL database.
 * Never distribute a shared default password in a public Windows installer.
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { pool, withTransaction } from './pool';
import { TRIAL_DAYS } from '../lib/plans';
import { ensureBillingSchema } from '../lib/billingSchema';

const company = (process.env.COMPANY_NAME || '').trim();
const fullName = (process.env.OWNER_NAME || '').trim();
const email = (process.env.OWNER_EMAIL || '').toLowerCase().trim();
const output = (process.env.PROVISION_OUTPUT || '').trim();
const pass = crypto.randomBytes(24).toString('base64url');

async function main() {
  if (company.length < 2 || company.length > 120 || fullName.length < 2 || fullName.length > 100 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !output) {
    throw new Error('Set COMPANY_NAME, OWNER_NAME, OWNER_EMAIL and PROVISION_OUTPUT (private absolute .txt path).');
  }
  if (!path.isAbsolute(output)) throw new Error('PROVISION_OUTPUT must be an absolute path outside the public website and repository.');
  if (fs.existsSync(output)) throw new Error('Credentials file already exists. Choose a new private path.');
  await ensureBillingSchema();
  const passwordHash = await bcrypt.hash(pass, 12);
  const id = await withTransaction(async c => {
    const exists = await c.query('SELECT id FROM users WHERE lower(email)=$1', [email]);
    if (exists.rows.length) throw new Error('Email already exists. No new organisation was created.');
    const role = (await c.query('SELECT id FROM roles WHERE name=$1', ['admin'])).rows[0];
    if (!role) throw new Error('Admin role missing: run existing migrations/initial role seed first.');
    const co = (await c.query('INSERT INTO companies(name,legal_name,email) VALUES($1,$1,$2) RETURNING id', [company,email])).rows[0];
    const user = (await c.query('INSERT INTO users(name,email,password_hash) VALUES ($1,$2,$3) RETURNING id', [fullName,email,passwordHash])).rows[0];
    await c.query('INSERT INTO company_users(company_id,user_id,role_id) VALUES ($1,$2,$3)', [co.id,user.id,role.id]);
    await c.query('INSERT INTO subscriptions(company_id,trial_started_at,trial_ends_at) VALUES ($1,now(),now()+make_interval(days => $2))', [co.id,TRIAL_DAYS()]);
    return co.id as string;
  });
  const note = `Barid-IN — Private company setup (KEEP SECRET)\n\nCompany: ${company}\nEmail: ${email}\nTemporary password: ${pass}\n\nWeb + Windows desktop login:\nhttps://barid-in-frontend.onrender.com/login\n\nChange the password immediately after first login.\nDo not put this file in public downloads, GitHub or email attachments.\nStore it only in a secure private channel and delete this copy after delivery.\nCompany ID: ${id}\n`;
  // Exclusive creation; owners must not be able to overwrite someone else's credential note.
  fs.writeFileSync(output, note, { flag: 'wx', mode: 0o600 });
  console.log('Company provisioned:', id, 'Private credentials written to:', output);
  console.log('IMPORTANT: deliver privately, require a password change, then securely delete the note.');
}

main().catch(err => { console.error('Provisioning error:', err?.message || err); process.exitCode = 1; })
  .finally(() => pool.end());
