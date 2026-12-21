# geobrand

Read this first. `docs/PRD.md` is the spec, `docs/TASKS.md` is the state,
`GLOSSARY.md` holds the terms, `docs/STANDARDS.md` is read at review only,
`docs/REFERENCES.md` lists existing code to reuse, port or study (vet reports
in `docs/references/`).

Tier: full
<!-- jam | full. jam skips PRD review rounds, /review, gates and the scout. -->

## Working method (potato-eng)

One task per session. `/task` picks the first `todo` card, reads only the
PRD sections the card lists, does that task, runs `scripts/verify.sh`,
commits, stops. `/review` on the checker model follows. Two returns wake
`/advise` on the advisor model. Phase gates run the retro. Scripts:
`scripts/run-tasks.sh` (the loop), `scripts/prd-review.sh` (plan review).
Models: `scripts/models.env`.

## Rules

- Read the PRD by section, never whole.
- Prefer Grep and targeted Read; a `scout` agent for anything over five
  files.
- Build only the card. Stub later work behind an interface and log it.
- A card with `Ref:` follows that reference's mode. `reuse` means copy the
  vetted code and change only what is wrong; never rewrite it for taste.
- A locked PRD decision is never worked around. Set the card `blocked`
  and say why.
- Mechanical rules are checks in `verify.sh`; judgement calls are lines in
  `docs/STANDARDS.md`. Do not add rules here.
- Every closed card logs: built, open decisions taken, stubs, wishes, and one line per new test saying how it was seen failing.

## Navigation

<!-- One line per thing agents keep searching for. Added by gates and /audit. -->

- Server and request entry points: `src/server.ts`, `src/start.ts`.
- Geo engine: `src/shared/geo/engine/`; geo view: `src/shared/geo/view/`.
- Admin: `src/features/admin/` (each server function in `functions.ts` calls one action; actions in `*.server.ts`; input schemas in `inputs.ts`); routes in `src/routes/admin/_panel/`.
- Accounts: `src/features/account/`; signing in from a test: `tests/setup/auth-app.ts` (integration), `e2e/sign-in-by-link.ts` and `e2e/sign-in-as-owner.ts`.
- Plus, practice, archive: `src/features/billing/` (Plus page, `isPlus`); `src/features/play/` (brands and places practice share `startRound`, `countedPlay` and the `dailyUsage` row; `MapShell.tsx` is the play screens' map); `src/features/archive/`.
- Rooms: the app side is `src/features/rooms/` (`Lobby.tsx` holds `useRoom`, the browser's connection); the live service is `rooms/` (`service.ts`, `game.ts`, `lobby.ts`); the messages between them are `src/core/rooms-wire.ts`.
- Contests: player side `src/features/contests/` (page, board, `ranking.server.ts`, `winners.server.ts`); admin side `src/features/admin/contests.server.ts`; capital time zones `src/core/country-zones.ts`.
- Background jobs and their schedules: `src/jobs.ts`; nightly stats: `src/features/stats/`.
- Edge, country and storage: `src/shared/platform/` (`cloudflare.ts` with `pnpm cloudflare:setup`, `ip-country.ts` which trusts `CF-IPCountry` only with the edge secret, `storage.ts` for disk and R2); go-live: `src/features/admin/golive.server.ts`; production R2 proof: `scripts/prove-r2-production.ts`.
- UI kit and app shell: `src/shared/ui/` (gallery at `/dev/ui`); runtime tests: `e2e/`.

## Commands

- Verify: `scripts/verify.sh`
- Runtime checks (build and Playwright): `bash scripts/smoke.sh` (Playwright filters pass through, e.g. `e2e/today.spec.ts` or `-g "text"`; a card id is ignored)
- Screenshots at phone and web (not committed): `bash scripts/smoke.sh e2e/screens.spec.ts` saves them to `Logs/screens/<phone|web>-<screen>.png`; open the ones a card touches.
- Local Postgres (needed by verify and dev): `docker compose up -d --wait`
- Local R2 stand-in (needed by verify's `storage-r2.int.test.ts` and `e2e/logos-r2.spec.ts`): `docker compose --profile r2 up -d --wait`
- Loop: `scripts/run-tasks.sh`
- Plan: `/prd` (grills into `docs/BRIEF.md` first), then `scripts/prd-review.sh`
- Package manager: pnpm, run from the repo root. `package.json` defines
  `typecheck`, `test`, `lint`; verify runs those three.
- Prototype to click through: open `docs/reference/made-in-prototype/index.html`.

## Gotchas

<!-- Conventions no config confesses. One line each. -->

- Validate with zod at every server function boundary.
- Money is held in the smallest currency unit.
- Dates cross boundaries as ISO strings.
- `smoke.sh` turns the preview off before Playwright; a spec about what a visitor sees during the preview calls `setPreview(request, true)` (`e2e/set-preview.ts`) and turns it off in a `finally`.
