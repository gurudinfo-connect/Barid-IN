import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../lib/auth';
import { parse } from '../lib/http';
import { licensingEnabled, snapshot, publicPlans, createOrder, verifyPayment, activateKey, refreshSubscription } from '../lib/subscription';

/**
 * Subscription and payments. The browser talks only to this API; this API talks to the Barid-IN licence server,
 * which owns the Razorpay keys. Payment actions are for administrators only.
 */
const router = Router();

const orderSchema = z.object({
  planId: z.string().min(1).max(20),
  name: z.string().min(2).max(80),
  email: z.string().email().max(254),
  organization: z.string().max(120).optional().default(''),
});
const verifySchema = z.object({
  razorpay_order_id: z.string().min(1).max(100),
  razorpay_payment_id: z.string().min(1).max(100),
  razorpay_signature: z.string().min(1).max(200),
});
const activateSchema = z.object({ licenseKey: z.string().min(8).max(40) });

router.get('/state', requireAuth, async (req, res) => {
  const plans = await publicPlans().catch(() => ({ plans: [], paymentMethods: [], paymentsEnabled: false, trialDays: 30, periodDays: 30, currency: 'INR' }));
  res.json({
    ...snapshot(),
    licensing: licensingEnabled(),
    isAdmin: req.user!.role === 'admin',
    currency: plans.currency, trialDays: plans.trialDays, periodDays: plans.periodDays,
    paymentsEnabled: Boolean(plans.paymentsEnabled), paymentMethods: plans.paymentMethods || [], plans: plans.plans || [],
  });
});

router.post('/order', requireAuth, requireRole('admin'), async (req, res) => {
  const b = parse(orderSchema, req.body);
  res.json({ ok: true, ...(await createOrder(b)) });
});

router.post('/verify', requireAuth, requireRole('admin'), async (req, res) => {
  const b = parse(verifySchema, req.body);
  res.json({ ok: true, ...(await verifyPayment(b)) });
});

router.post('/activate', requireAuth, requireRole('admin'), async (req, res) => {
  const b = parse(activateSchema, req.body);
  res.json({ ok: true, ...(await activateKey(b.licenseKey)) });
});

router.post('/refresh', requireAuth, requireRole('admin'), async (_req, res) => {
  res.json({ ok: true, ...(await refreshSubscription()) });
});

export default router;
