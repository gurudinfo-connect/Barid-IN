/**
 * Subscription tests. They use a mock licence server (the website's API) and the real database.
 *   DATABASE_URL=postgres://... npm run test:subscription
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { query, pool } from '../src/db/pool';

// ---- mock licence server ----
type Mock = { mode: 'ok' | 'down'; trialExpiresAt: number; licences: Record<string, { plan: string; expiresAt: number }>; orders: number; calls: string[] };
const mock: Mock = { mode: 'ok', trialExpiresAt: Date.now() + 30 * 86_400_000, licences: {}, orders: 0, calls: [] };
const iso = (ms: number) => new Date(ms).toISOString();
let mockBase = '';
const server = http.createServer((req, res) => {
  let b = ''; req.on('data', c => (b += c)); req.on('end', () => {
    mock.calls.push(req.url || '');
    if (mock.mode === 'down') { req.socket.destroy(); return; }
    const body = b ? JSON.parse(b) : {};
    const send = (code: number, obj: any) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.url === '/api/trial/start') return send(200, { ok: true, state: Date.now() > mock.trialExpiresAt ? 'expired' : 'trial', expiresAt: iso(mock.trialExpiresAt), daysLeft: 30, trialDays: 30 });
    if (req.url === '/api/access/status') {
      const lic = mock.licences[String(body.licenseKey || '').toUpperCase()];
      if (lic) return send(200, { ok: true, state: lic.expiresAt > Date.now() ? 'licensed' : 'expired', plan: lic.plan, planName: lic.plan, expiresAt: iso(lic.expiresAt) });
      return send(200, { ok: true, state: 'new', invalidKey: true });
    }
    if (req.url === '/api/plans') return send(200, { currency: 'INR', trialDays: 30, periodDays: 30, paymentsEnabled: true, paymentMethods: [{ label: 'UPI', note: '' }], plans: [{ id: 'basic', name: 'Basic', priceInr: 999 }, { id: 'mid', name: 'Mid', priceInr: 2999 }] });
    if (req.url === '/api/pay/order') { mock.orders++; if (body.planId === 'gold') return send(400, { error: 'Please choose a plan.' }); return send(200, { ok: true, orderId: 'order_t', keyId: 'rzp_test', amount: 99900, currency: 'INR', planName: 'Basic' }); }
    if (req.url === '/api/pay/verify') {
      const key = 'BIN-TEST-AAAA-BBBB-CCCC';
      mock.licences[key] = { plan: 'mid', expiresAt: Date.now() + 30 * 86_400_000 };
      return send(200, { ok: true, licenseKey: key, state: 'licensed', plan: 'mid', planName: 'Mid', expiresAt: iso(mock.licences[key].expiresAt), emailed: true });
    }
    send(404, { error: 'not found' });
  });
});

let plansUrl = '';
before(async () => {
  await new Promise<void>(r => server.listen(0, () => r()));
  mockBase = 'http://127.0.0.1:' + (server.address() as any).port;
  process.env.LICENCE_SERVER_URL = mockBase;
  const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '029_subscription.sql'), 'utf8');
  await query(sql);
  await query('DELETE FROM app_license');
});
after(async () => { server.close(); await pool.end(); });

const sub = () => require('../src/lib/subscription');

test('first contact starts a 30-day trial and unlocks everything', async () => {
  const s = sub();
  const snap = await s.refreshSubscription();
  assert.equal(snap.state, 'trial');
  assert.ok(snap.daysLeft >= 29 && snap.daysLeft <= 30);
  assert.equal(s.accessAllowed(), true);
  assert.equal(s.premiumUnlocked(), true);
  assert.equal(snap.hasLicenceKey, false);
});

test('an unreachable licence server never upgrades or blocks a known state', async () => {
  const s = sub();
  mock.mode = 'down';
  const snap = await s.refreshSubscription();
  mock.mode = 'ok';
  assert.equal(snap.state, 'trial', 'trial is kept while offline');
  assert.equal(s.accessAllowed(), true);
});

test('the trial ends on the local date even when the server cannot be reached', async () => {
  const s = sub();
  mock.trialExpiresAt = Date.now() - 1000;          // server says the trial is over
  mock.mode = 'down';
  await query("UPDATE app_license SET expires_at = now() - interval '1 minute', state='trial' WHERE id=1");
  await s.refreshSubscription();
  mock.mode = 'ok';
  assert.equal(s.snapshot().state, 'expired');
  assert.equal(s.accessAllowed(), false);
  assert.equal(s.premiumUnlocked(), false);
});

test('trial gate blocks business routes with 402 but keeps sign-in and billing open', async () => {
  const { trialGate } = require('../src/lib/trial');
  const run = async (p: string) => {
    let status = 0, body: any = null, passed = false;
    const res: any = { status(c: number) { status = c; return res; }, json(b: any) { body = b; return res; } };
    await trialGate({ path: p } as any, res, (() => { passed = true; }) as any);
    return { passed, status, body };
  };
  const blocked = await run('/api/v1/tickets');
  assert.equal(blocked.status, 402);
  assert.equal(blocked.body.code, 'payment_required');
  assert.equal((await run('/api/v1/auth/login')).passed, true);
  assert.equal((await run('/api/v1/billing/state')).passed, true);
  assert.equal((await run('/api/v1/plan')).passed, true);
});

test('buying a plan issues a licence key, applies the plan and keeps it after a restart', async () => {
  const s = sub();
  const order = await s.createOrder({ planId: 'mid', name: 'Asha Rao', email: 'asha@example.com', organization: 'Acme' });
  assert.equal(order.orderId, 'order_t');
  const v = await s.verifyPayment({ razorpay_order_id: 'order_t', razorpay_payment_id: 'pay_1', razorpay_signature: 'sig' });
  assert.equal(v.licenseKey, 'BIN-TEST-AAAA-BBBB-CCCC');
  const snap = s.snapshot();
  assert.equal(snap.state, 'licensed');
  assert.equal(snap.plan, 'mid');
  assert.equal(s.accessAllowed(), true);
  assert.equal(s.premiumUnlocked(), true);
  // simulate a restart: state comes back from the database and the licence is rechecked
  s._resetForTests();
  await s.loadSubscriptionCache();
  await s.refreshSubscription();
  assert.equal(s.snapshot().state, 'licensed');
  assert.equal(s.snapshot().hasLicenceKey, true);
});

test('a Basic plan does not unlock premium features', async () => {
  const s = sub();
  mock.licences['BIN-BASIC-AAAA-BBBB-CCCC'] = { plan: 'basic', expiresAt: Date.now() + 86_400_000 };
  await query('UPDATE app_license SET licence_key=$1 WHERE id=1', ['BIN-BASIC-AAAA-BBBB-CCCC']);
  await s.refreshSubscription();
  assert.equal(s.snapshot().plan, 'basic');
  assert.equal(s.premiumUnlocked(), false);
});

test('activating an unknown key is refused; a valid key is accepted', async () => {
  const s = sub();
  await assert.rejects(() => s.activateKey('BIN-NOPE-NOPE-NOPE-NOPE'), (e: any) => e.status === 400 && /not recognised/.test(e.message));
  mock.licences['BIN-VALID-KEY-0001-XXXX'] = { plan: 'advanced', expiresAt: Date.now() + 86_400_000 };
  const snap = await s.activateKey('bin-valid-key-0001-xxxx');
  assert.equal(snap.state, 'licensed');
  assert.equal(snap.plan, 'advanced');
});

test('licence server errors reach the user with their message', async () => {
  const s = sub();
  await assert.rejects(() => s.createOrder({ planId: 'gold', name: 'Test User', email: 'x@example.com', organization: '' }), (e: any) => e.status === 400 && e.message === 'Please choose a plan.');
});

test('expired licence keeps the trial in place rather than blocking early', async () => {
  const s = sub();
  mock.licences['BIN-OLD-KEY-0001-XXXX'] = { plan: 'mid', expiresAt: Date.now() - 1000 };
  await query("UPDATE app_license SET licence_key='BIN-OLD-KEY-0001-XXXX', state='licensed' WHERE id=1");
  mock.trialExpiresAt = Date.now() + 10 * 86_400_000;   // trial still runs for 10 more days
  await s.refreshSubscription();
  assert.equal(s.snapshot().state, 'trial');
  assert.equal(s.accessAllowed(), true);
});
