> **Email and 404 upgrade:** see [INSTALL_MAIL_AND_404.md](INSTALL_MAIL_AND_404.md) for migration, configuration, deployment and validation.

# Barid-IN — Employee Helpdesk & Ticketing

*All your tickets, in one place.* Barid-IN is a role-based helpdesk for **Admin**, **HR** and **Employees**: tickets with SLA tracking, tasks, projects, leave/requests, reports, an audit trail and built-in chat. It was converted from the previous accounting app — invoices, quotations, customers, vendors, payments, credit notes and CRM leads are **removed** (code, routes and UI).

Stack (unchanged): React 18 + Vite + TypeScript · Express + TypeScript · PostgreSQL · JWT auth.

## Quick start (Docker)
```bash
cp .env.example .env        # edit JWT_SECRET, POSTGRES_PASSWORD, ADMIN_* (placeholders only in the example)
docker compose up --build   # http://localhost:3100
```
**Hosted/production deployments never auto-seed.** `RUN_SEED=true` is ignored by the Docker entrypoint; `SEED_DEMO` is ignored at startup. Set both to `false` on Render and remove any `npm run seed` from build, pre-deploy and start commands. Migrations bootstrap roles without inserting any users or tickets. For a new company, run the private `provision:company` operator command after migrations.

For a disposable **local development** DB only, you may explicitly run `ALLOW_MANUAL_SEED=true SEED_DEMO=false npm run seed` from `backend/` (never against existing customer data or Render). See `NO_AUTO_SEED_RENDER.md`.

## Payments & free trial
Each newly provisioned organisation gets a **30-day free trial** (feature access follows the server-side `TRIAL_PLAN`, which defaults to Basic). Afterwards the app is paused until **Admin or HR** pays for a plan under **Menu → Payments**: **Basic**, **Mid** or **Advanced**, billed monthly or yearly. The admin gets reminders (bell + e-mail when SMTP is set) 7, 3 and 1 day before the end, then on expiry and weekly until paid. Payments are taken by **Razorpay** (UPI, credit and debit cards, net banking; Apple Pay where enabled, see below).

1. Create a Razorpay account, then **Account & Settings → API keys** and generate a key pair. Start with the *test* keys.
2. Set on the backend: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (see `.env`). Keep them out of git.
3. Razorpay Dashboard → **Webhooks → Add**: URL `https://<your-backend>/api/v1/billing/webhook`, a secret of your choice (= `RAZORPAY_WEBHOOK_SECRET`), events `payment.captured` and `order.paid`. The webhook activates a plan even if the buyer closes the tab right after paying.
4. Prices: the defaults are placeholders. Set `PRICE_BASIC_MONTHLY`, `PRICE_MID_MONTHLY`, `PRICE_ADVANCED_MONTHLY` (rupees; yearly defaults to 12x, override with `PRICE_*_YEARLY`). No rebuild is needed, only a restart.
5. What each plan unlocks is `FEATURES` in `frontend/src/subscription.ts` (Mid: calls + Favorites; Advanced: + bulk mailing and email management).
6. **Apple Pay** is not code: Razorpay offers it only for international payments and only after you enable it in the Dashboard (Account & Settings → International payments → Apple Pay), including its domain-verification step. It then appears automatically in the payment window on eligible Apple devices.

Payments are one-time per period (no auto-debit), so the owner renews before the end date. The trial / plan state is stored in the `subscriptions` table; payments in `billing_payments`.

## Local development
```bash
# 1. database (the compose Postgres: db/user barid_in_tickets, localhost:5433)
docker compose up -d postgres
# 2. API
cd backend && cp .env.example .env && npm install
npm run migrate
# On a disposable local DB ONLY: ALLOW_MANUAL_SEED=true SEED_DEMO=false npm run seed
npm run dev                  # http://localhost:4000/api/v1/health
# 3. web app
cd ../frontend && npm install && npm run dev     # http://localhost:3100 (proxies /api to :4000)
```

## Navigation
Top row: **Dashboard · Incidents ▾ · Favorites ▾ · Workspace**. Everything else (All tickets, People, Projects, Reports, To-do, Configuration, Activity log, Profile, Sign out) is in the ☰ menu on the right.
- **Incidents** — tickets of type *incident*: report one, all / open / unassigned / assigned to me / in progress / pending / escalated / SLA breached / resolved / closed (employees see their own).
- **Favorites** — *Starred tickets* (click ☆ on any ticket), *Tickets I am watching*, plus your 5 latest starred tickets for quick access.
- **Workspace** — every ticket you are involved in (raised, assigned, escalated to you, watching, commented / acted on) with tabs and a "My role" column. Staff can add someone as a read-only *watcher* from the ticket page; watchers are notified of public replies and status changes.

### Demo accounts (DEVELOPMENT ONLY; never enable demo accounts on production)

`SEED_DEMO=true` creates fictional accounts with development passwords only when the **manual development-only** seed is explicitly enabled on a disposable local database. Production seeding is now blocked. Use the private `provision:company` operator script for real new companies. Do not include passwords in public setup files.

## Tests & checks
```bash
cd backend && npm run typecheck
API_URL=http://localhost:4000/api/v1 npm test        # 15 integration tests against a running API + seeded DB
cd ../frontend && npm run build                       # typecheck + production build
```
The suite covers authentication, role permissions, privacy of tickets/internal notes/attachments, the full ticket lifecycle and history, SLA calculation, assignment + notifications, search/filter/sort/pagination/bulk, tasks, projects, leave approval rules, chat access, reports/CSV, audit log and the removal of accounting endpoints.

## Assigning to employees: accept → update → reassign
- Staff can assign a ticket to **any active user, including employees** (on creation, from the ticket page, or in bulk). The ticket keeps the same reference ID (`BI-T16ID24`) for its whole life.
- An employee sees tickets assigned to them (**Assigned to me**, **To accept**). Until they click **Accept ticket** they cannot start work; they can also **Decline** with a reason, which returns the ticket to the queue.
- After accepting, the employee uses **Update progress**: a note, a % complete and optionally a status move (Start work / Pending / Resolve). Every step lands in the ticket's **Updates** tab.
- Admin side: notification + dashboard "Employee responses", list tabs **Awaiting acceptance / Accepted / Declined**, an acceptance badge on every ticket, and the Updates tab.
- **Reassign** to another colleague from the same page — admins/HR any time, and the assigned employee once they have accepted (a reason is required, the admins are told): same ticket ID, the new assignee has to accept, the previous assignee is notified and loses access, and the full trail stays in *Assignments* / *Updates*. Admin / HR assignees need no acceptance.
- Needs migration `021_ticket_acceptance.sql` (`npm run migrate`; applied automatically by the Docker entrypoint).

## Roles
| | Admin | HR | Employee |
|---|---|---|---|
| Tickets | all | HR-visible categories, tickets assigned to them/their teams, their own | their own only |
| Internal notes | ✔ | ✔ | never visible |
| Assign / escalate | ✔ | ✔ (escalate to admin) | – |
| People | manage users, roles, departments | directory (read) | – |
| Projects | create/edit/delete | read all | those they belong to |
| Configuration | ✔ | – | – |
| Activity log | everything | ticket/request/task/project activity | – |
| Requests & leave | approve any (not own) | approve employees' (not own, not admin/HR) | submit/cancel own |

All checks run on the server; the UI only chooses which screens to show.

## Ticket lifecycle
`New → Open → Assigned → In Progress → Pending → Resolved → Closed` (+ reopen, cancel). Transitions are validated in `tickets.routes.ts`; every change stores who/when/from/to. Requesters can cancel (before work starts), confirm-close or reopen a resolved ticket. Resolving needs resolution details. An information request moves a ticket to *Pending*; the requester's reply resumes it.

**SLA**: policies (Configuration → SLA policies) define first-response and resolution minutes per priority, optionally per category. Deadlines are stored on the ticket at creation (and recalculated on priority/category change); “overdue / breached / time remaining” are computed from real timestamps — nothing is fabricated. If no policy applies, the UI says so.

**Assignment rules**: each category can name a default person (→ *Assigned*) or team (→ *Open*); otherwise the ticket lands in the unassigned queue as *New* (safe fallback).

## Email
In-app notifications always work. Email is optional: set `SMTP_*` in the server environment (see `backend/.env.example`). Delivery results are logged in `email_log` and shown in Configuration → Email; failures never break a request. Credentials never reach the browser.

## Attachments
Stored on disk under `STORAGE_DIR` with random names, served only through `GET /tickets/attachments/:id` after a permission check (internal-note files are staff-only). Max 5 files × 10 MB; executables/scripts/HTML/SVG are refused. In Docker the folder is a named volume.

## Database
Migrations `016_helpdesk.sql` and `017_unique_category_names.sql` are **additive**. The old accounting tables (invoices, quotations, customers …) are **kept untouched** so no data is lost; nothing in the app reads them. If you are sure you no longer need them, drop them manually after taking a backup. Legacy roles (sales_person, accountant, manager, viewer) are treated as *employee*.

## Chat
Direct messages (any two people), the company `#general` channel, and group chats (created by HR/admin). Messages are stored in PostgreSQL and delivered by short polling (3 s open conversation, 5–8 s unread badge) — no extra infrastructure required.

## Known limitations
- SLA clocks use calendar time (no business-hours calendar, no pause while *Pending*).
- Saved filters and drag-and-drop on the board are not implemented (use filters / the ticket page).
- Notification toggles in Configuration are stored but every event type is always generated; per-user in-app/email preferences are enforced.
- “Clients” (external requesters) from the sketch are not included — requesters are employees.
- Rate limiting is in-memory (single instance).
- Chat is polling-based, not WebSocket push; no file sharing in chat.
