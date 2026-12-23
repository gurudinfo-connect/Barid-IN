# Barid-IN Cloud Desktop — shared online tool / safe company provisioning

## Domains

- Public website & download: https://barid-in-website.onrender.com/install
- LIVE frontend/login: https://barid-in-frontend.onrender.com/login
- The hosted frontend proxies `/api/v1/*` to the hosted backend. The backend connects to the EXISTING production Postgres via `DATABASE_URL`.
- The Windows installer is a desktop browser-app shortcut to the live frontend. **Do not download the old locally bundled frontend or an old standalone database.** No duplicate DB is installed. Online changes are reflected in desktop on next load.

## 1. Deploy backend/frontend FIRST

1. Back up production database. Keep all existing data; only apply additive migrations. Use the same Render database URL as your existing live application. No new database is needed.
2. In Render backend environment: set `DATABASE_URL`, a strong `JWT_SECRET`, `TRIAL_DAYS=30`, `TRIAL_PLAN=basic` (or advanced for full-feature trial), `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `PRICE_*` as approved, optional SMTP variables. Never publish secrets in client code.
3. Deploy backend migrations using `npm ci && npm run build && npm run migrate` and start with `npm start` on a backend service; do **not** seed again over a populated production database. Set `RUN_SEED=false` and `SEED_DEMO=false` on production deployments. The Docker entrypoint now ignores RUN_SEED even if it is accidentally left true; production seed commands refuse to execute. See `NO_AUTO_SEED_RENDER.md`.
4. Deploy the React frontend built from THIS source, and confirm `VITE_API_URL` is absent if proxying `/api/v1` on the same host, otherwise point it at the real backend `/api/v1` and allow origin in CORS. If frontend and backend are separate Render services, an nginx `proxy_pass http://backend:4000` only works inside Docker Compose, not between independent Render instances. Configure the proxy for your actual hosted backend or use the absolute `VITE_API_URL` during the build.
5. Verify `/api/v1/health` on the backend and `/api/v1/billing/plans` on the frontend, then sign in to confirm Payments and tier locks in the browser **before** distributing any setup.

## 2. Provision a new organisation (one unique login per customer)

**DO NOT distribute `admin@barid-in.com / Admin@123`, any shared password, or credentials for the existing company's records.** The existing admin can create users for their own company inside the application.

Only a trusted operator with backend shell/DB access can provision a NEW company. It uses the same hosted database, in isolated `company_id` rows:

```bash
cd backend
# Set these 4 environment variables in a private operator shell, not in Git or website downloads.
COMPANY_NAME='Example Company' OWNER_NAME='Company Owner' OWNER_EMAIL='owner@example.com' \
PROVISION_OUTPUT='/tmp/company-owner-first-login.txt' npm run provision:company
```

This creates the company, admin role assignment and company-specific 30-day trial and outputs a random temporary password to the private file. Deliver credentials privately, require immediate password change, then securely delete the file. The public installer instead creates `FIRST-LOGIN.txt` explaining where to request those credentials. The installer **cannot securely create a working customer admin without a trusted provisioning flow**.

## 3. Publish the Windows installer on the website

The website repo builds `public/downloads/Barid-IN-Setup.exe` from `installer/main_windows.go` using `GOOS=windows GOARCH=amd64`. It is a native lightweight Windows GUI installer; creates a desktop/Start menu browser-app shortcut to the hosted LIVE frontend, and opens Notepad with first-login instructions. The setup opens the live tool in the default browser; the shortcut uses Edge/Chrome app mode when installed. It doesn't include credentials, Razorpay keys or database connection strings.

In the website repo (maintainers only; Go 1.22+):

```bash
cd installer
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags='-H=windowsgui -s -w' -o ../public/downloads/Barid-IN-Setup.exe .
```

Regenerate `release.json` SHA-256 after rebuilding. The website serves `/install`, the download URL and a first-login guide. Uninstall using Windows Installed apps > Barid-IN Cloud Desktop.

## Verification checklist

- Sign in to the same account from browser and Windows desktop; compare ticket counts, user name, and subscription dates.
- Test Basic locks: bulk-mail, email-management and calls/favorites are blocked; Mid enables calls/favorites; Advanced enables mail. Verify API returns `403` for unauthorized features (not merely a React lock).
- Trial expiration must return `402` for business APIs; Billing remains open for payment.
- Test Razorpay in test mode, then verify server-side capture + webhook and plan change.
- Check website download returns a native x64 `.exe`; Windows 10/11 installer, shortcut, Notepad, start menu, uninstall all work. **Windows runtime was not exercised in the Linux build environment.**
- Check new customer cannot see another company's tickets. Run cross-tenant security tests before public self-service signup.
- Ensure code signing before wide public release to avoid Windows SmartScreen warnings. The current generated EXE is unsigned.
