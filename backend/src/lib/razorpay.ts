import crypto from 'node:crypto';
import { HttpError } from './http';

/** Minimal Razorpay REST client (no SDK needed). Keys are read at call time so changing the environment needs only a restart. */
const keyId = () => process.env.RAZORPAY_KEY_ID || '';
const keySecret = () => process.env.RAZORPAY_KEY_SECRET || '';
const base = () => process.env.RAZORPAY_API_BASE || 'https://api.razorpay.com/v1';   // overridable so tests can point at a mock
export const gatewayConfigured = () => !!(keyId() && keySecret());
export const publicKeyId = () => keyId();

async function rzp(path: string, method: 'GET' | 'POST', body?: any): Promise<any> {
  if (!gatewayConfigured()) throw new HttpError(503, 'Online payments are not configured yet. Ask the administrator to set the Razorpay keys.');
  let res: Response;
  try {
    res = await fetch(base() + path, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(`${keyId()}:${keySecret()}`).toString('base64') }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15_000) });
  } catch { throw new HttpError(502, 'Could not reach the payment gateway. Please try again.'); }
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) { console.error('razorpay error', res.status, JSON.stringify(data?.error || data)); throw new HttpError(502, `Payment gateway error: ${data?.error?.description || res.status}`); }
  return data;
}
export const createOrder = (amountPaise: number, currency: string, receipt: string, notes: Record<string, string>) => rzp('/orders', 'POST', { amount: amountPaise, currency, receipt, notes });
export const fetchPayment = (id: string) => rzp(`/payments/${encodeURIComponent(id)}`, 'GET');
export const capturePayment = (id: string, amountPaise: number, currency: string) => rzp(`/payments/${encodeURIComponent(id)}/capture`, 'POST', { amount: amountPaise, currency });

const safeEqual = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
/** Checkout success signature: HMAC-SHA256(order_id + "|" + payment_id) with the key secret. */
export const verifyCheckoutSignature = (orderId: string, paymentId: string, signature: string) =>
  !!keySecret() && !!signature && safeEqual(crypto.createHmac('sha256', keySecret()).update(`${orderId}|${paymentId}`).digest('hex'), signature);
/** Webhook signature: HMAC-SHA256(raw request body) with the webhook secret. */
export const verifyWebhookSignature = (raw: Buffer, signature: string) => {
  const s = process.env.RAZORPAY_WEBHOOK_SECRET || '';
  return !!s && !!signature && safeEqual(crypto.createHmac('sha256', s).update(raw).digest('hex'), signature);
};
