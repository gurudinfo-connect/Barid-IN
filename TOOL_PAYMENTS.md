# Subscription and payments: current implementation

**Important correction to the old installer notes:** The public website at https://barid-in-website.onrender.com is a MARKETING / DOWNLOAD website, not a subscription licence API. There is no `/api/trial/start` endpoint or `LICENCE_SERVER_URL` integration in this version.

The actual payment and 30-day trial system lives in the **Barid-IN tool backend** (Express + PostgreSQL), with tenant-scoped `subscriptions` and `billing_payments` tables (`backend/migrations/029_billing.sql`). The frontend is at https://barid-in-frontend.onrender.com/login; it calls the tool backend's `/api/v1/billing/plans`, `/status`, `/checkout`, `/verify` and `/webhook` endpoints.

- Trials are per company in the EXISTING hosted database, not per downloaded EXE or machine.
- Plan feature restrictions are Basic, Mid and Advanced. The server enforces expiration and mail, calls and favorites access. Admin/HR manage payments via **Menu → Payments**.
- Razorpay secret and webhook secret must stay ONLY on the tool BACKEND environment. Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` there; never put them in desktop installer, public site or frontend.
- `TRIAL_DAYS=30` defaults to 30 days. `TRIAL_PLAN=basic` shows locks during trial (matching the screenshots). Set `TRIAL_PLAN=advanced` only if you explicitly want a full-featured free trial.
- Amounts in `backend/src/lib/plans.ts` are temporary examples; configure `PRICE_BASIC_MONTHLY`, `PRICE_MID_MONTHLY`, `PRICE_ADVANCED_MONTHLY` and optional `PRICE_*_YEARLY` for real prices.
- Payment method support (UPI, cards, netbanking and possibly Apple Pay) depends on the gateway account and buyer eligibility, not the installer.
- The Windows desktop EXE is a thin launcher to the LIVE frontend; the browser and desktop see the SAME hosted database and account subscription. Never seed or clone production databases just to install a client.

See `CLOUD_DESKTOP_AND_PROVISIONING.md` for Render setup, secure customer-specific credentials and verification.
