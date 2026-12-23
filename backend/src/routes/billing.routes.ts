import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { requireAuth, requireRole, logAudit } from '../lib/auth';
import { bad, notFound, parse } from '../lib/http';
import { query } from '../db/pool';
import { activatePayment, describeSubscription, ensureSubscription } from '../lib/billing';
import { CURRENCY, Cycle, PLAN_IDS, planCatalog, priceFor, TRIAL_DAYS, TRIAL_PLAN } from '../lib/plans';
import { capturePayment, createOrder, fetchPayment, gatewayConfigured, publicKeyId, verifyCheckoutSignature, verifyWebhookSignature } from '../lib/razorpay';
import { notify, staffIds } from '../lib/notify';
import { ensureBillingSchema } from '../lib/billingSchema';

const router = Router();
/** Create / repair the billing tables before any billing request (safe to repeat). */
router.use((_req, _res, next) => { ensureBillingSchema().then(() => next(), next); });
const staff = requireRole('admin', 'hr');   // payments are managed by Admin and HR only
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** Public marketing info (plan names + prices + trial length) - safe to show on the login page. */
router.get('/plans', (_req, res) => res.json({ currency: CURRENCY, plans: planCatalog(), trialDays: TRIAL_DAYS(), trialPlan: TRIAL_PLAN(), gatewayConfigured: gatewayConfigured() }));

/** Everyone signed in can read the subscription state (the app needs it for the trial banner, the paywall and the feature locks). */
router.get('/status', requireAuth, async (req, res) => {
  const u = req.user!; const d = describeSubscription(await ensureSubscription(u.company_id));
  res.json({ ...d, canManage: u.role === 'admin' || u.role === 'hr', gatewayConfigured: gatewayConfigured() });
});

router.get('/payments', requireAuth, staff, async (req, res) => res.json({ data: await query(
  `SELECT id, plan, cycle, amount_paise, currency, method, razorpay_payment_id, created_at, paid_at FROM billing_payments WHERE company_id=$1 AND status='paid' ORDER BY paid_at DESC LIMIT 100`, [req.user!.company_id]) }));

/** Step 1 - create a Razorpay order. The amount ALWAYS comes from the server-side price list, never from the browser. */
router.post('/checkout', requireAuth, staff, async (req, res) => {
  const u = req.user!; const d = parse(z.object({ plan: z.enum(['basic', 'mid', 'advanced']), cycle: z.enum(['monthly', 'yearly']) }), req.body);
  const amount = priceFor(d.plan, d.cycle); if (!(amount >= 100)) throw bad('This plan has no price set yet.');
  const order = await createOrder(amount, CURRENCY, 'bi_' + crypto.randomBytes(8).toString('hex'), { company_id: u.company_id, plan: d.plan, cycle: d.cycle });
  await query(`INSERT INTO billing_payments (company_id, plan, cycle, amount_paise, currency, razorpay_order_id, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [u.company_id, d.plan, d.cycle, amount, CURRENCY, order.id, u.id]);
  res.json({ keyId: publicKeyId(), orderId: order.id, amount, currency: CURRENCY, plan: d.plan, cycle: d.cycle, name: 'Barid-IN', description: `${planCatalog().find(p => p.id === d.plan)!.name} plan - ${d.cycle}`, prefill: { name: u.name, email: u.email } });
});

/** Confirm with Razorpay that this payment really belongs to this order, for this amount, and is captured. */
async function confirmedPayment(row: any, p: any) {
  if (p.order_id !== row.razorpay_order_id || Number(p.amount) !== Number(row.amount_paise) || p.currency !== row.currency) throw bad('Payment details do not match the order');
  if (p.status === 'authorized') p = await capturePayment(p.id, Number(row.amount_paise), row.currency);
  if (p.status !== 'captured') throw bad(`Payment is not completed (status: ${p.status})`);
  return p;
}
async function afterPaid(row: any, userId: string | null, method: string | null) {
  const plan = planCatalog().find(p => p.id === row.plan)!;
  await logAudit({ company_id: row.company_id, user_id: userId, action: 'pay', entity_type: 'subscription', description: `Paid ${plan.name} (${row.cycle}) ${rupees(Number(row.amount_paise))}${method ? ` via ${method}` : ''}`, module: 'billing' }).catch(e => console.error('billing audit failed', e?.message));
  for (const id of await staffIds(row.company_id, ['admin'])) await notify(row.company_id, id, 'billing', 'Payment received', `${plan.name} plan (${row.cycle}) - ${rupees(Number(row.amount_paise))}. Thank you!`, 'billing').catch(() => {});
}

/** Step 2 - the browser reports the payment. We check the signature AND ask Razorpay, so a forged call cannot unlock a plan. */
router.post('/verify', requireAuth, staff, async (req, res) => {
  const u = req.user!; const d = parse(z.object({ razorpay_order_id: z.string().min(5).max(100), razorpay_payment_id: z.string().min(5).max(100), razorpay_signature: z.string().min(10).max(200) }), req.body);
  const row = (await query<any>(`SELECT * FROM billing_payments WHERE razorpay_order_id=$1 AND company_id=$2`, [d.razorpay_order_id, u.company_id]))[0];
  if (!row) throw notFound('Unknown payment order');
  if (row.status === 'paid') return res.json({ ok: true, already: true });
  if (!verifyCheckoutSignature(d.razorpay_order_id, d.razorpay_payment_id, d.razorpay_signature)) throw bad('Payment signature could not be verified');
  const p = await confirmedPayment(row, await fetchPayment(d.razorpay_payment_id));
  if (await activatePayment(row.id, p.id, p.method || null)) await afterPaid(row, u.id, p.method || null);
  res.json({ ok: true });
});

/** Safety net: Razorpay calls this even if the customer closes the tab right after paying. Signed with RAZORPAY_WEBHOOK_SECRET over the raw body. */
router.post('/webhook', async (req: any, res) => {
  const raw: Buffer | undefined = req.rawBody;
  if (!raw || !verifyWebhookSignature(raw, String(req.headers['x-razorpay-signature'] || ''))) return res.status(400).json({ error: 'Invalid signature' });
  const ev = req.body, p = ev?.payload?.payment?.entity;
  if ((ev?.event === 'payment.captured' || ev?.event === 'order.paid') && p?.order_id && p?.id) {
    const row = (await query<any>(`SELECT * FROM billing_payments WHERE razorpay_order_id=$1`, [p.order_id]))[0];
    if (row && row.status !== 'paid') {
      try { const ok = await confirmedPayment(row, p); if (await activatePayment(row.id, ok.id, ok.method || null)) await afterPaid(row, null, ok.method || null); }
      catch (e: any) { console.error('billing webhook rejected', row.id, e?.message); }
    }
  }
  res.json({ ok: true });   // always 200 for a correctly signed call so Razorpay does not keep retrying
});

export default router;
