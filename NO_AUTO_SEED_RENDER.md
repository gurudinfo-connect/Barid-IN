# Barid-IN — permanent fix for demo records appearing on Render (Dec 23, 2026)

## Diagnosis from your uploaded tool source

- `backend/docker-entrypoint.sh` previously called `node dist/db/seed.js` whenever `RUN_SEED=true`.
- Your screenshot shows `RUN_SEED=true` and `SEED_DEMO=false`. The former WAS instructing the deployed Docker app to run seed on every startup.
- `SEED_DEMO=false` stopped the demo function from generating *new* fictional tickets, if the environment was honored. It did NOT stop base configuration, role changes, default admin/company, categories, and starter KB records from being seeded.
- Existing demo records remain in persistent PostgreSQL until safely reviewed and deleted, even after both variables are false. The screenshot with nine tickets is consistent with pre-existing content; a code-only patch cannot prove their origin.

## Code changes in this release

1. Docker startup always does migrations then starts the API; it never automatically seeds.
2. `src/db/seed.ts` refuses to run on Render or NODE_ENV=production, including if a stale build/start command runs it. On a local disposable development database only, it requires explicit `ALLOW_MANUAL_SEED=true`.
3. `docker-compose.yml` no longer forwards seed flags to the backend and the example env defaults both to false.
4. Migration `030_core_roles_no_seed.sql` inserts ONLY missing role definitions; it does not create customers, staff, tickets, tasks or projects. Existing role permissions are preserved.
5. `npm run test:startup` tests that a Docker entrypoint exposed to RUN_SEED=true/SEED_DEMO=true still does not run seed.

## Render dashboard changes REQUIRED

1. Open the BARID-IN **backend** service (not the marketing website or frontend service). Go to **Environment**.
2. Change `RUN_SEED` to `false`; ensure `SEED_DEMO=false`. If either variable exists in a linked Environment Group, verify the effective service-specific value.
3. Inspect **Settings > Build & Deploy** and any pre-deploy/one-time initial commands. Remove every `seed`, `npm run seed`, `node dist/db/seed.js`, `ts-node src/db/seed.ts`, and `RUN_SEED=true` invocation.
4. For a native Node service whose **Root Directory is `backend`**:
   - Build Command: `npm ci && npm run build`
   - Pre-Deploy Command (if available): `npm run migrate`
   - Start Command: `npm start`
   - If pre-deploy is not available, Build Command `npm ci && npm run build && npm run migrate` may work when DATABASE_URL is reachable at build time, but schema upgrades are better separated from build.
5. For a **Docker runtime** set Root Directory to repository root, Dockerfile path `backend/Dockerfile` and Docker Context Directory `backend`, or adapt paths to your actual Render layout. Dockerfile defaults to the safe `docker-entrypoint.sh` which migrates and starts. Do not add seeding to Docker Command or startup overrides.
6. Keep the exact existing `DATABASE_URL` so existing company data is preserved. Back up PostgreSQL first. Commit/upload the updated **backend** source and select **Manual Deploy > Deploy latest commit**. Changing variables alone cannot update old deployed code.
7. Check Render logs: it should show `Migrations complete.` followed by `Barid-IN API listening`. There should be no `Seeding Barid-IN` or `Creating demo people...`. If those appear, the deployed service is still using another startup/seed path or old code.

## Read-only queries to check whether your 9 tickets are existing demo content

Execute on your PostgreSQL instance **after taking a backup**, as an operator with database access (not in public frontend code):

```sql
SELECT c.id AS company_id, c.name,
       (SELECT count(*) FROM users u JOIN company_users cu ON cu.user_id=u.id WHERE cu.company_id=c.id) AS users,
       (SELECT count(*) FROM tickets t WHERE t.company_id=c.id) AS tickets,
       (SELECT count(*) FROM projects p WHERE p.company_id=c.id) AS projects
FROM companies c ORDER BY c.created_at;

SELECT t.id, t.company_id, t.subject, t.created_at
FROM tickets t
WHERE t.subject IN (
 'Cannot connect to office VPN',
 'Laptop battery drains in an hour',
 'Payroll shows wrong tax deduction for October',
 'Need access to the shared finance folder',
 'Install Figma on my workstation',
 'Desk lamp not working on floor 3',
 'Payroll migration kickoff — need test environment',
 'Question about leave carry-over policy')
ORDER BY t.created_at;
```

These subjects match examples found in the original `src/db/seed.ts`. They are indicators only, NOT reliable proof: someone may have created a real ticket with the same subject. Do not delete them automatically. Review account ownership, ticket dependencies, attachments, audit history, and any live employee use; archive/backup first. After confirming exact IDs are disposable, remove only approved demo records with an admin-supervised, transaction-wrapped cleanup plan. Never wipe the whole database or remove `schema_migrations`.

## New customer login without demo content

On a new empty database, run migrations. A trusted operator then privately provisions a company and owner with the existing `provision:company` script; this generates a random temporary password privately and a 30-day trial. The public Windows installer MUST NOT contain shared default credentials. Browser, desktop and website login use the same hosted backend.
