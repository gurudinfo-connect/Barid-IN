#!/bin/sh
set -eu

# Hosted and Docker startup must NEVER generate seed or demo records.
# Migrations add/alter schema but do not run src/db/seed.ts.
# RUN_SEED is intentionally ignored for backward compatibility with older
# Render environments which may still define RUN_SEED=true.
if [ "${RUN_SEED:-false}" = "true" ]; then
  echo "WARNING: RUN_SEED=true was supplied but automatic seeding is disabled. Set RUN_SEED=false or remove it in Render."
fi
if [ "${SEED_DEMO:-false}" = "true" ]; then
  echo "WARNING: SEED_DEMO=true was supplied but demo seeding is disabled on startup."
fi
node dist/db/migrate.js
exec node dist/index.js
