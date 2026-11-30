# Audit fix plan (from the 2026-11-08 pre-deploy audit)

Order: every phase ships on its own. A phase is done when its tests run and nothing
it touched is red. Nothing here is speculative — each item maps to a finding in the
audit.

## Status (2026-11-08)

Gate results after every change below: server 306/306, app 2056/2056,
hazard-sos 135/135, `go test ./...` ok, app lint + typecheck clean,
`scripts/security-check.sh` passes.

| Phase | State |
|---|---|
| 1.1 Go gateway membership | **done** |
| 1.2 FL poison guards | **done** |
| 1.3 Hazard cluster clamps | **done** (remaining hole marked `shortcut:` in the rules) |
| 1.4 Request guards (`/snap`, `/route`, `/geo/*`) | **done** |
| 1.5 `hero-<rideId>` 403 | **done** |
| 1.6 Saved turn steps | **done** |
| 1.7 Key hygiene | **done as far as the provider allows** — Google/OWM/TURN keys no longer ship; Ola is the only key in the bundle and Ola offers no key restriction. The only way to remove it is proxying tiles (declined: it slows the map). |
| 2 Deploy artifacts | **done** — `server/Dockerfile`, `.dockerignore` for both images, `docs/DEPLOY.md`; TURN variables documented. App Check and real TURN values remain console steps. |
| 2 Join codes | **done** — 8 chars for new codes (32^8 ≈ 1.1e12), 6-char codes still accepted. |
| 3.1 Contract validation | **done** — finite numbers, coordinate ranges, ≥2 path points; 10 tests on the real validator. |
| 3.2 Cache cap | **done** |
| 3.3 Route HLC monotonic | **done** — one generator for normal and cached responses, never steps backwards. |
| 3.4 CI-red tests | **done** |
| 3.5 Half-wired features | **done** — FL runtime wired (opt-in, ride start→end), `join-group` ack surfaced, dead UI removed. See "deliberately left" below. |
| 4 CI gates | **done** |
| 5 Cleanup | **done** — 11 dead files deleted, ~960 net lines removed. |

Rules suite (emulator, `firebase emulators:exec --only firestore`): **149/149**.
Running it exposed three failures that pre-dated this work and are now fixed:
`!me() in member_ids` was negating the uid string (the invitation join flow always
failed), a ride's creator could delete the whole ride, and a creator could leave
its own ride.

Deliberately left (would change behaviour): the duplicate `location:update`
emit is kept because the server already throttles it to 1/s and removing a live
path risks losing positions; `subscribeToHazardReports` stays unwired because
remote hazards already arrive through the cluster subscription and a second
writer would fight over the same cluster docs.

## Phase 1 — release blockers that are pure code

| # | Fix | Where | Done when |
|---|---|---|---|
| 1.1 | Go gateway checks ride membership before the upgrade | `server/main.go` | a non-member dial gets 403; member still streams |
| 1.2 | FL submission rejects NaN/Inf, oversized deltas, missing body | `modules/routing-eta/server/fl_proxy.js` | poisoning test passes |
| 1.3 | Hazard cluster writes clamped + immutable identity fields | `infra/firebase/firestore.rules` | rules test: score > 1 and moved cluster_id rejected |
| 1.4 | `/snap` cannot hang, `/route` and `/geo/search` reject junk input | `server/app.js`, `server/astar.js` | curl with no body → 400, not 500 |
| 1.5 | `hero-<rideId>` route requests no longer 403 | `security/http.js` + `useRoadPath.ts` | hero card gets road geometry |
| 1.6 | Saved routes keep turn duration / maneuver type | `app/src/services/rideService.ts` | reload keeps `driveTime` |
| 1.7 | Dead TURN vars out of the app env; client map key separated from server key | `app/.env`, `app/env.d.ts`, `MapScreen.tsx` | no shared secret in the bundle |

## Phase 2 — release blockers that need a console / ops step (code prepared, human runs it)

- Rotate the Ola key, TURN secret and Firebase Admin key. Create a package-restricted
  client map key.
- Enable Firebase App Check (cheapest gate on "any authenticated user" findings).
- Move `infra/firebase/migrations/backfill-credentials.json` to `~/.config/weride/`.
- Deploy artifacts: one Dockerfile per backend service, credentials from the platform
  service account (never a `/Users/...` path).
- Join codes: decide 8+ chars vs. a Cloud Function with attempt limiting (needs a
  migration for live codes).

## Phase 3 — should fix, code

- Route contract: reject NaN/Infinity/empty `path_points`.
- `ROUTE_CACHE`: bounded size + prepend the live origin on a hit.
- Route cache HLC monotonic.
- Wire or delete the half-wired integrations (hero gateway pings, `join-group` ack,
  duplicate `location:update`, FL client).
- Fix the 6 stale tests that keep CI red.

## Phase 4 — CI gates

- `security-check.sh`, Firestore rules suite, `go test ./...`, Cloud Functions check.
- Move the Firestore emulator off port 8080 (collides with the Go gateway).

## Phase 5 — cleanup

- Delete ~945 lines of dead UI/demo/backup code, unused flags, unused exports.
- Redact PII from logs; private cache-control on route-derived images;
  `crypto.getRandomValues` for DP noise.
- Latent math: `??` instead of `||` for scores/weights, endpoint-aware hazard proximity.
