import { query } from '../db/pool';
import { describeSubscription, ensureSubscription } from './billing';
import { planCatalog } from './plans';
import { notify, staffIds } from './notify';

/**
 * Owner reminders (in-app bell + e-mail when SMTP is configured) for every company:
 *   trial / plan ending in 7, 3 and 1 day(s)  ->  once each
 *   after it has expired                        ->  on the day, then every 7 days until paid
 * Each reminder is claimed with an INSERT ... ON CONFLICT DO NOTHING, so running often (or on several instances) never double-sends.
 */
export async function runBillingReminders(now: Date = new Date()) {
  const companies = await query<any>(`SELECT id FROM companies`); let sent = 0;
  for (const c of companies) {
    const d = describeSubscription(await ensureSubscription(c.id), now); if (!d.endsAt) continue;
    const day = d.endsAt.toISOString().slice(0, 10); const left = d.daysLeft!;
    const what = d.wasPaid ? `${planCatalog().find(p => p.id === d.plan)?.name || ''} plan`.trim() : 'free trial';
    let kind: string, period: string, title: string, msg: string;
    if (d.state === 'expired') {
      const overdue = Math.floor((now.getTime() - d.endsAt.getTime()) / 86_400_000);
      kind = 'expired'; period = `${day}:w${Math.floor(overdue / 7)}`;
      title = `Your ${what} has ended`; msg = `Access is paused until a plan is paid for. Open Payments, choose Basic, Mid or Advanced and pay by UPI, card or net banking.`;
    } else if (left <= 7) {
      kind = left <= 1 ? 'd1' : left <= 3 ? 'd3' : 'd7'; period = day;
      title = `Your ${what} ends in ${left} day${left === 1 ? '' : 's'}`; msg = `It ends on ${day}. Open Payments to ${d.wasPaid ? 'renew' : 'choose a plan'} so nothing is interrupted.`;
    } else continue;
    const claimed = await query(`INSERT INTO billing_reminders (company_id, kind, period_key) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING 1`, [c.id, kind, period]);
    if (!claimed.length) continue;
    for (const id of await staffIds(c.id, ['admin'])) { await notify(c.id, id, 'billing', title, msg, 'billing'); sent++; }
  }
  return sent;
}
