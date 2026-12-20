#!/usr/bin/env bash
# Runtime checks (PRD section 5): create and migrate the smoke database, then
# run Playwright, whose webServer builds and starts the app.
set -euo pipefail
cd "$(dirname "$0")/.."

export DATABASE_URL="${SMOKE_DATABASE_URL:-postgres://geobrand:geobrand@127.0.0.1:5433/geobrand_smoke}"

node scripts/smoke-database.ts
node src/shared/db/migrate-cli.ts
node scripts/seed.ts
# guests play in the specs, so the preview, on by default, is turned off
node scripts/smoke-preview-off.ts
# the bucket of the local R2 stand-in, for e2e/logos-r2.spec.ts (quiet when it is not running)
node --env-file=r2-stand-in.env scripts/local-bucket.ts
# the `iphone` project runs in WebKit; this does nothing when it is already installed
pnpm exec playwright install webkit
args=()
# a card id such as 2.6 or 2B.G is not a Playwright filter: ignore it
for a in "$@"; do
  [[ "$a" =~ ^[0-9]+[A-Z]?\.[0-9A-Za-z]+$ ]] || args+=("$a")
done
pnpm exec playwright test ${args[@]+"${args[@]}"}
