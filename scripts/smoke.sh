#!/usr/bin/env bash
# Runtime checks (PRD section 5): create and migrate the smoke database, then
# run Playwright, whose webServer builds and starts the app.
set -euo pipefail
cd "$(dirname "$0")/.."

export DATABASE_URL="${SMOKE_DATABASE_URL:-postgres://geobrand:geobrand@127.0.0.1:5433/geobrand_smoke}"

node scripts/smoke-database.ts
node src/shared/db/migrate-cli.ts
node scripts/seed.ts
args=()
# a card id such as 2.6 or 2B.G is not a Playwright filter: ignore it
for a in "$@"; do
  [[ "$a" =~ ^[0-9]+[A-Z]?\.[0-9A-Za-z]+$ ]] || args+=("$a")
done
pnpm exec playwright test ${args[@]+"${args[@]}"}
