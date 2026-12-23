# Barid-IN – Email Management and 404 Upgrade

## 1. Project analysis and scope

The supplied archive is one repository (`Hawmess_ticketing_tool`), with one React 18/Vite/TypeScript frontend, one Express 4/TypeScript backend and one PostgreSQL database. Its three role-specific portals (`/admin`, `/hr`, `/employee`) share the same route tree, ticket workflows and data. There is no independent second frontend/backend in the supplied ZIP. The upgrade is shared by all three portals; apply it separately to each deployed instance if you operate two installations. A different second repository must be supplied to update it separately.

Existing authentication uses JWTs with user identity, current role, permissions and active state re-read from PostgreSQL; `company_users` associates users and company. Existing ticket visibility in `lib/access.ts` remains authoritative. Ticket records include the requester, assignee, team, department, SLA deadlines and assignment acceptance; employee requests use `send_to` and approval/rejection states. Existing team leads are in `teams.lead_id`; there was no department-head field, so migration 028 adds an optional one. Existing notification preferences remain respected. The application had Nodemailer and direct best-effort SMTP for in-app notifications; ticket/request email now uses a durable outbox. Other legacy SMTP features (task/meeting reminders, watch email and Configuration test email) remain in their existing service.

## 2. Backup and prerequisites

- Node.js 20 or newer, npm, PostgreSQL 16+ (or existing compatible PostgreSQL installation), database backup, and a working SMTP account. Keep your existing database and upload storage paths. Use an isolated staging copy first.
- Save your existing backend `.env` / hosting environment variables and a database backup (`pg_dump --format=custom --file=barid_backup.dump <database_name>`; use the appropriate host/port/user and secure password mechanism). Back up the existing frontend/backend source and the storage directory. Do not delete the PostgreSQL volume, drop tables, reset credentials, or run demo seed on production.
- This ZIP deliberately omits original `.env` credentials, Git history and `node_modules`. Existing dependencies (including Nodemailer, Multer and Zod) are reused; no new dependency installation beyond the existing lockfiles is required. A hardcoded fallback DB password in the input source was removed: configure `DATABASE_URL` explicitly.

## 3. Install locally (Windows PowerShell)

Extract the ZIP and open PowerShell in the project root. Copy your original environment configuration, or configure from the examples. Never use placeholder credentials in production.

```powershell
cd backend
Copy-Item .env.example .env # only if .env does not already exist
npm ci
# Edit .env with your real database URL and existing JWT_SECRET before migrating.
npm run migrate
npm run build
npm run dev
```

Use a second PowerShell window in the project root:

```powershell
cd frontend
Copy-Item .env.example .env # only if .env does not already exist
npm ci
npm run build
npm run dev
```

Open `http://localhost:3100`. Vite proxies `/api` to port 4000. On a new EMPTY development database only, after migrations, use `ALLOW_MANUAL_SEED=true SEED_DEMO=false npm run seed` in the backend only on a disposable local development database. Do not seed an existing production database; the existing seed resets role permissions. Use the existing login credentials after upgrading an existing database.

## 4. SMTP setup (example: Gmail or Google Workspace)

In **backend/.env**, or your backend hosting service's secret settings, set:

```dotenv
DATABASE_URL=postgresql://YOUR_USER:YOUR_PASSWORD@YOUR_HOST:5433/YOUR_DATABASE
JWT_SECRET=YOUR_EXISTING_RANDOM_SECRET
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your-account@gmail.com
SMTP_PASSWORD=YOUR_GOOGLE_APP_PASSWORD
EMAIL_FROM=Barid-IN <your-account@gmail.com>
APP_PUBLIC_URL=http://localhost:3100
CORS_ORIGINS=http://localhost:3100,http://localhost:5173
MAIL_INTERVAL_MS=3000
```

Use your actual database URL and existing JWT secret, not the illustrative values. For Gmail, enable 2-Step Verification, create an App Password (https://myaccount.google.com/apppasswords), and use it as `SMTP_PASSWORD`; app passwords are unavailable for some managed accounts. Use the authenticated account as the From address unless a verified alias is permitted. For a production SMTP relay, use its supplied host, port, credentials and verified From identity; port 587 requires STARTTLS and port 465 uses TLS. Do not expose SMTP secrets to Vite or Git. For a custom domain configure the provider's SPF/DKIM/DMARC as directed by that provider. Choose a provider with appropriate sending quotas; Gmail is an example, not a recommended high-volume relay. Restart backend after editing variables. Log in as Admin and open Configuration → Email to send the existing SMTP test message; check inbox and spam. New ticket emails link to `APP_PUBLIC_URL/<role>/tickets/<UUID>`; set the exact public frontend URL before processing production emails. If missing or invalid, no clickable button is included. Signed-out recipients sign in first and then return to a valid same-role deep link.

## 5. Docker / separately hosted deployments

For Docker, preserve your original root `.env`, existing database volume and uploads. Set `APP_PUBLIC_URL`, SMTP variables, `CORS_ORIGINS`, `DATABASE_URL` (if external), `RUN_SEED=false`, `SEED_DEMO=false`, and the existing JWT secret. Then run `docker compose up -d --build` from the root. The existing backend entrypoint applies migrations. Never run `docker compose down -v` on production data. Use `docker compose logs -f backend` to inspect startup and migration messages.

For independently hosted frontend/backend (such as the existing Render deployment), set `VITE_API_URL=https://YOUR-API-HOST/api/v1` at FRONTEND BUILD TIME, then rebuild. The default is now `/api/v1` for same-origin reverse proxy / Vite, rather than the old hardcoded Render backend. Set backend `APP_PUBLIC_URL=https://YOUR-FRONTEND-HOST` and `CORS_ORIGINS=https://YOUR-FRONTEND-HOST`, preserve database URL and JWT secret, run migrations as a release step before starting the API, and build/start normally (`npm ci`, `npm run build`, `npm start`). Configure the static host to rewrite frontend paths to `index.html` (not `/api`), preserving direct navigation and refresh. Nginx in the existing Docker frontend already does this. Run the backend as an always-on service for the queue and deadline timer; a sleeping/serverless-only API is unsuitable without an external worker. For each separate installation, repeat using its own database, environment and frontend URL.

## 6. Use the new modules

Sign in as Admin. Open **Menu → Bulk Mailing** or **Menu → Email Management**. Admins have access by default. Other roles need an explicit `mail.send` permission. The existing application has global roles, not individual permission records; granting a role permission grants all users with that role in every company. Do not grant a broad role unless that is intended. Example SQL for authorized operators (optional):

```sql
UPDATE roles SET permissions = permissions || '["mail.send"]'::jsonb
WHERE name = 'hr' AND NOT permissions ? 'mail.send';
-- Revoke:
UPDATE roles SET permissions = permissions - 'mail.send' WHERE name = 'hr';
```

The backend rechecks permission on every API call. The menu refreshes the capability query; reload after a grant/revocation. Permitted non-admin senders can view and retry their own campaigns only, not other senders' campaigns or ticket notification history. Select individual users, filtered department/team/role groups, or all active users in the same company. Each recipient can be classified as To, CC or BCC. Emails are deliberately sent individually for privacy; recipient addresses are not visible to other recipients (not conventional shared To/CC header lists). Subject and body are required. Formatting supports bold and italic plus line breaks with preview; arbitrary raw HTML is escaped. Attach at most three validated PDF, PNG, JPEG or plain UTF-8 text files, each at most 5 MB. File checks use extension, MIME type and basic signature checks; add antivirus scanning if your policy requires it. Preview, then confirm. Pending is not sent: the dashboard refreshes periodically and shows SMTP acceptance, failed/pending status, attempts, campaign count, automatic email count and recent recipient activity. Use Retry for a failed job. SMTP acceptance does not establish final inbox delivery or bounce status.

In Email Management, Admin can configure a department head from active department members. Existing team lead configuration still applies. When a recipient lacks current ticket access, only a generic workflow alert is sent without ticket details or link; previous assignees no longer authorized receive generic reassignment notice. Users with disabled ticket email preferences do not receive automated workflow mail. Internal comments remain in-app only. Automated employee requests include submission, approval, rejection and cancellation; ticket approval/rejection is represented by its existing accepted/declined assignment workflow, not a new state machine. Ticket state/priority/assignment/escalation and public reply events are captured by database triggers, including writes through existing endpoints. SLA reminder windows are 24 hours for first response and resolution deadlines, once per deadline and phase. Existing ticket records are not modified or retroactively mailed except active tickets currently approaching or past their deadlines.

## 7. Database and implementation map

Migration `backend/migrations/028_mail_queue.sql` adds `mail_templates`, `mail_campaigns`, `mail_attachments`, `mail_events`, `mail_jobs`, `mail_attempts`, optional department head, indexes and ticket/comment/request capture triggers. No existing rows are deleted. Existing `email_log` is preserved and Configuration → Email shows both old logs and recent queue entries. New dashboard shows new queue records only. Queue event expansion and campaign inserts are transactional; unique event/user and campaign/user keys, campaign request-key idempotency and case-insensitive address deduplication reduce duplicates. A PostgreSQL session advisory lock coordinates workers, with one SMTP job per interval; automatic retries use backoff (up to five attempts), expired claims recover after a crash. SMTP cannot guarantee exactly-once delivery if the worker crashes after SMTP acceptance but before recording success. Stable Message-ID aids tracing but recipient servers may still deliver duplicates. Trigger capture errors are caught to preserve ticket operations and reported as PostgreSQL warnings; monitor these logs. Attachments and email content are persisted in PostgreSQL; apply retention/access controls and backups appropriate to your organization's policy.

Main new/changed files:
- `backend/src/lib/mailQueue.ts`, `mailFormat.ts`, `email.ts`, `notify.ts`: recipient resolution, secure formatting, SMTP, worker, retry, existing notifications.
- `backend/src/routes/mail.routes.ts`: capability, directory, templates, campaign, dashboard, manual retry, department head.
- `backend/src/index.ts` and routes: worker startup, CORS, HTTP 404 JSON and route-specific authentication. Existing authentication/permissions still apply to matched API endpoints.
- `frontend/src/pages/Mail.tsx`, `NotFound.tsx`, `App.tsx`, `Shell.tsx`, `styles.css`: role-aware navigation and screens, 404 catch-all, responsive design.
- `frontend/src/pages/Login.tsx`: validated same-role return URL after sign-in.
- `backend/tests/mail.test.ts`, `mailFormat.test.ts`: integration and unit tests.

API endpoints (prefix `/api/v1/mail`): GET `/capability`, `/recipients`, `/templates`, `/dashboard`, `/departments` (admin); POST `/campaigns` (multipart `payload` JSON plus `files`), `/jobs/:id/retry`; PATCH `/departments/:id/head` (admin). Unknown API endpoints return HTTP 404 with `success: false`, `statusCode: 404`, `message: "404 - page not found ERROR"`, and legacy `error` for UI compatibility. Known protected endpoints still return 401/403 as appropriate. Dynamic resource paths can retain resource-specific errors. The frontend uses one branded wildcard error page; unknown paths within authenticated role portals show the page rather than silently navigating to the dashboard. Valid homepage/login redirects remain. Known role portal routes require login, even if the nested route is invalid. Nginx/Vite preserve valid refreshes. A static SPA fallback normally returns HTTP 200 for the HTML shell; the displayed client-side 404 is distinct from the real API 404.

## 8. Validation (staging only)

Actual validation here: all TypeScript/TSX source files passed syntax transpilation, and the standalone safe-formatting unit test passed. Full dependency install was blocked by missing npm cache/network access. PostgreSQL server and real SMTP test credentials were unavailable. The migrations, full typecheck/build, browser layout, and live delivery have NOT been verified here. Before deploying, run the following using an isolated migrated/seeded database and controlled test SMTP inbox:

```powershell
cd backend
npm ci
npm run typecheck
npm run build
npm test
npm run test:mail
cd ../frontend
npm ci
npm run build
```

Use `API_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` for the staging integration suite. Tests create users/tickets/campaigns, so never point at production. The mail test checks HTTP 404, unauthorized access, campaign queueing/deduplication, invalid recipients and ticket event queueing. The original helpdesk tests exercise assignment, status, priority, request and privacy workflows. The following additional live checks must be performed on every deployment:

| Scenario | Expected result |
|---|---|
| Create ticket with valid requester and assignee | One job per intended recipient for creation; appropriate subject and authorized deep link; inbox receipt after SMTP configured |
| Assign/reassign; accept/decline | Current assignee and creator notified; former assignee gets safe notice; unassigned admin fallback |
| Status/priority/resolved/closed/reopened | Appropriate email jobs without duplicate rows for same event |
| Reply, internal note | Public reply alert; internal content never emailed |
| Escalate; first-response / resolution deadline | Relevant admin, team lead/head, assignee and creator alerts; no repeated job for same deadline phase |
| Employee request submission / approval / rejection | Correct request recipient and creator notifications |
| Bulk send individual, department, team, role, all | One job per unique authorized recipient, correct counts, private address handling |
| CC, BCC, preview, attachment | Correct individual mail classification, no recipient exposure, expected file; reject unsupported/oversized files |
| Missing SMTP then restore | Pending jobs retained and sent when configuration available |
| Wrong SMTP credentials then restore | Attempts logged, backoff, failed after five; authorized manual retry returns job to pending |
| Non-permitted user and cross-company recipient | 403 or 400; no queue insert |
| Invalid URLs, unknown endpoint | Exact 404 UI / JSON; valid routes and refresh continue functioning |
| Mobile and desktop, light and dark | No clipped controls, usable preview, scrollable activity table, Dashboard and Back actions work |

Do not certify production readiness before these tests and your security review pass. If an issue arises, stop the updated backend, restore previous source/configuration and leave additive tables intact or restore a staging/production backup according to your recovery plan. Do not drop new tables while the worker or triggers are active.
