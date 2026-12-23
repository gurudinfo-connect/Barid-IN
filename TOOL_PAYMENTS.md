# Subscription and payments in the Barid-IN ticketing tool

The tool shows its trial, plans and payment methods on **Business applications → Subscription & payments**, and in the **All** menu (administrators only).

## How it works

- The **Barid-IN website is the licence server.** It owns the Razorpay keys, starts the 30-day trial and issues licence keys. The tool never sees the Razorpay secret.
- The tool calls the licence server from its backend (`/api/v1/billing/*`). The browser only talks to the tool.
- Each installation has a random id stored in the database (`app_license`). Trials and licences are tied to that id.
- When a trial or plan ends, the tool blocks its business features with HTTP 402. Sign-in, the billing screen and `/api/v1/plan` stay open, so an administrator can pay.
- If the licence server is unreachable, the tool keeps the last known state. It never upgrades access during an outage. The local expiry date is still enforced.
- Basic gives the standard features. Mid and Advanced unlock calls and bulk mail. A trial unlocks everything.

## Setup

1. Deploy the website (see `PAYMENTS.md` in the website project) and set its Razorpay keys there.
2. In this tool's `.env`, set the website's public address:
   ```
   LICENCE_SERVER_URL=https://YOUR-WEBSITE-ADDRESS
   ```
3. Restart the backend. `TRIAL_DAYS` is ignored once `LICENCE_SERVER_URL` is set.
4. Run the new migration. The backend runs `029_subscription.sql` on start, so nothing else is needed.

Without `LICENCE_SERVER_URL` the tool behaves as before (`TRIAL_DAYS` and `SUBSCRIPTION_PLAN`).

## Testing

```
cd app/backend
DATABASE_URL=... npm run test:subscription     # 9 tests with a mock licence server
```

## Known limits

- A customer can get a new trial by installing on a new machine (new installation id). Tying trials to a verified account would stop this.
- Six WebRTC call tests in `npm test` failed before this change and still do. I did not investigate them, and they are not related to billing.
