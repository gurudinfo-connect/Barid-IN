import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.RAZORPAY_KEY_ID = 'rzp_test_x'; process.env.RAZORPAY_KEY_SECRET = 'secret123'; process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec';
import { describeSubscription, SubRow } from '../src/lib/billing';
import { planCatalog, priceFor } from '../src/lib/plans';
import { hasTier } from '../src/lib/entitlements';
import { verifyCheckoutSignature, verifyWebhookSignature } from '../src/lib/razorpay';

const DAY = 86_400_000; const now = new Date('2026-12-23T10:00:00Z');
const row = (o: Partial<SubRow>): SubRow => ({ company_id: 'c', status: 'trial', plan: null, billing_cycle: null, trial_started_at: now, trial_ends_at: new Date(+now + 30 * DAY), current_period_end: null, ...o });

test('trial: running, then expired (never stored, always derived)', () => {
  const a = describeSubscription(row({}), now); assert.equal(a.state, 'trial'); assert.equal(a.daysLeft, 30); assert.equal(a.effectivePlan, 'basic');
  const b = describeSubscription(row({ trial_ends_at: new Date(+now - 1000) }), now); assert.equal(b.state, 'expired'); assert.equal(b.effectivePlan, null); assert.equal(b.wasPaid, false);
});
test('paid plan: active until current_period_end, then expired; the paid plan drives feature locks', () => {
  const a = describeSubscription(row({ status: 'active', plan: 'mid', billing_cycle: 'monthly', current_period_end: new Date(+now + 5 * DAY) }), now);
  assert.equal(a.state, 'active'); assert.equal(a.effectivePlan, 'mid'); assert.equal(a.daysLeft, 5);
  const b = describeSubscription(row({ status: 'active', plan: 'mid', current_period_end: new Date(+now - DAY) }), now); assert.equal(b.state, 'expired'); assert.equal(b.wasPaid, true);
});
test('prices: three plans, yearly defaults to 12x monthly, env overrides in rupees', () => {
  assert.deepEqual(planCatalog().map(p => p.id), ['basic', 'mid', 'advanced']);
  assert.equal(priceFor('mid', 'yearly'), priceFor('mid', 'monthly') * 12);
  process.env.PRICE_MID_MONTHLY = '1500'; assert.equal(priceFor('mid', 'monthly'), 150000); delete process.env.PRICE_MID_MONTHLY;
});
test('checkout signature: only the HMAC of order|payment with the key secret is accepted', () => {
  const good = crypto.createHmac('sha256', 'secret123').update('order_1|pay_1').digest('hex');
  assert.equal(verifyCheckoutSignature('order_1', 'pay_1', good), true);
  assert.equal(verifyCheckoutSignature('order_1', 'pay_2', good), false);
  assert.equal(verifyCheckoutSignature('order_1', 'pay_1', 'x'.repeat(64)), false);
  assert.equal(verifyCheckoutSignature('order_1', 'pay_1', ''), false);
});
test('webhook signature: HMAC of the raw body with the webhook secret', () => {
  const body = Buffer.from('{"event":"payment.captured"}'); const good = crypto.createHmac('sha256', 'whsec').update(body).digest('hex');
  assert.equal(verifyWebhookSignature(body, good), true); assert.equal(verifyWebhookSignature(Buffer.from('{"event":"x"}'), good), false);
});

test('server-side feature tiers do not permit basic users to access paid features', () => {
  assert.equal(hasTier('basic', 'mid'), false);
  assert.equal(hasTier('mid', 'advanced'), false);
  assert.equal(hasTier('advanced', 'mid'), true);
  assert.equal(hasTier(null, 'basic'), false);
});
