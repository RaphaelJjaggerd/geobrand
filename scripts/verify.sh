#!/usr/bin/env bash
# Project verification: typecheck, test, lint. The only file in the loop
# that changes per stack. Rules:
#   - exit non-zero on any failure
#   - write full output to Logs/, print only errors and a one-line summary
#   - fail fast if a tool is missing or the app is not scaffolded yet
#
# Stack: pnpm, TypeScript, React + TanStack Start, Vitest. The app's
# package.json must define the scripts "typecheck", "test" and "lint".
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p Logs

command -v pnpm >/dev/null 2>&1 || { echo "verify: FAILED: pnpm not found on PATH"; exit 1; }
[ -f package.json ] || { echo "verify: FAILED: no package.json; the app is not scaffolded yet"; exit 1; }
[ -d node_modules ] || pnpm install --frozen-lockfile > Logs/install.log 2>&1 \
  || { echo "install: FAILED"; tail -20 Logs/install.log; exit 1; }

run() {
  local name=$1; shift
  if "$@" > "Logs/$name.log" 2>&1; then
    echo "$name: ok"
  else
    echo "$name: FAILED"; grep -iE 'error|fail|✗|×' "Logs/$name.log" | head -40; exit 1
  fi
}

# Integration tests need the Compose Postgres; say so at once if it is down.
node scripts/check-postgres.ts > Logs/postgres.log 2>&1   || { echo "postgres: FAILED: start Docker Compose first"; tail -5 Logs/postgres.log; exit 1; }
echo "postgres: ok"

run typecheck pnpm run typecheck
run test      pnpm run test
run lint      pnpm run lint
run routes    node scripts/check-route-cases.ts
run secrets   node scripts/check-secrets.ts
run screens   node scripts/check-screens.ts
run closing-log node scripts/check-closing-log.ts
echo "verify: all passed"
