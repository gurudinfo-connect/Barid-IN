# Barid-IN Render TypeScript build correction — 23 December 2026

## Verified diagnosis from the uploaded Render deployment log

Deployment 749c94ed95f9269615903be83bf7ffa45c27922c failed at `npm run build` -> `tsc -p .`.
TypeScript could not find declaration packages for `pg`, `bcryptjs`, `morgan`, `jsonwebtoken`, and `nodemailer` (TS7016). Two follow-on TS7006 implicit-`any` errors were also reported.

These `@types/*` packages are already declared in `backend/package.json` and present in `backend/package-lock.json`, but are devDependencies. If the Render environment sets `NODE_ENV=production`, plain `npm ci` omits devDependencies by default. In that case TypeScript cannot find the declaration files. The log alone cannot prove which variable or npm config caused the omission, but it is the most probable explanation.

## Code change

Added `backend/.npmrc` with `include=dev`. This makes `npm ci` install the TypeScript build dependencies even when `NODE_ENV=production`. The Docker build stage also copies this file.

## Render configuration for existing native Node service

- **Root Directory**: `backend`
- **Build Command**: `npm ci --include=dev && npm run build`
- **Pre-Deploy Command** (if enabled): `node dist/db/migrate.js`
- **Start Command**: `npm start`
- **Environment**: `RUN_SEED=false`; `SEED_DEMO=false`.
- Do not add `npm run seed` to build/predeploy/start scripts.
- Keep existing `DATABASE_URL` unchanged. Back up the database before schema migrations.

The command includes dev packages explicitly as a safeguard regardless of `.npmrc` or environment settings. No data-cleanup SQL is bundled or executed.

## Upload files

If you already deployed the previously supplied NoSeed ZIP, upload just `backend/.npmrc` and this guide, and optionally update `backend/Dockerfile`. If your GitHub repository diverged, do not overwrite its source files with the full ZIP. Commit and push these targeted changes.

## Local verification commands (run in your cloned project)

```
cd backend
npm ci --include=dev
npm run build
npm run test:startup
```

## Caveats

The TypeScript build could not be verified within this environment because npm could not download its packages. This fix addresses the missing @types packages reported in the supplied log, but a fresh deployment may reveal other errors. The npm audit report of 8 vulnerabilities (2 moderate, 6 high) is a separate security follow-up, not the cause of this compile failure. Use `npm audit` to inspect exact advisories before upgrading dependencies.
