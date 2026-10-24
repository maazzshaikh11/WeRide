# Navigation & Connectivity Implementation Plan (spec: docs/Development/NavigationAndConnectivitySpec.md)

> **For agentic workers:** execute task by task, TDD each one. No commits/pushes (owner's order) — every task ends
> at its package gate instead. The owner builds and tests on the phones.

**Goal:** the live ride behaves like a navigation app — re-routes when the rider leaves the road, shows the correct
turn, keeps talking to the crew, keeps running with the screen off, never nags with "disconnected", and draws the crew
accurately and smoothly.

**Architecture:** client-first. The routing server already returns scored alternatives (Ola) — the client asks again
when the rider goes off-route, throttled and cached. Turn arrows are computed geometrically from the drawn polyline
(provider-agnostic, no server change). Connectivity is fixed in the socket client + the riders store policy. Background
work uses the already-installed background-geolocation provider plus a foreground service.

**Tech Stack:** React Native 0.73 + TS, Mapbox Maps v10 (renderer only), Ola Directions (server), Google Places (app),
socket.io, react-native-webrtc, ts-jest (app + modules), node --test (server).

**Spec:** `docs/Development/NavigationAndConnectivitySpec.md` — binding. Decisions D1–D7 are recorded there.

## Global Constraints

- No new npm or native dependency (no Mapbox Navigation SDK, no Google Maps SDK).
- Mapbox is **rendering only**; no `api.mapbox.com` data call may come back (guard test exists).
- Ola is the only road provider in production; every re-route spends Ola quota (100k/month) → throttle + server cache.
- No API key or TURN secret in logs, toasts, tests or commits.
- Firestore rules stay additive.
- Gate order per touched package: lint → typecheck → test. App baseline: 1776 pass + 1 pre-existing `security.test.ts` fail.
- No commits, no pushes, no branches; no ride creation; the owner tests on the phones.
- Nothing may report a rider as gone while their location is fresh (WS4/WS5).

## Review Focus

1. A rider who goes off-route for 2 s (a wrong turn at a junction) must NOT trigger a re-route.
2. A crew member whose phone is backgrounded for 10 minutes must still be visible and must not be announced as gone.
3. A socket blip of 3 s must produce no banner and no toast; a 30 s silence must produce one clear banner.
4. A crew avatar must never move backwards in time (an old fix arriving late).
5. The turn arrow must match the geometry of the drawn route, not a text field.

---

### Task 1: Crew avatars never travel back in time (WS7)

**Files:**
- Modify: `app/src/screens/map/overlays/riderMarkerState.ts` (add `compareHlc` next to `extractHlcPhysical`, :58)
- Modify: `app/src/store/ridersStore.ts` (`upsertRider`, :75-97)
- Test: `app/__tests__/ridersStore.test.ts`

**Interfaces:**
- Produces: `export function compareHlc(a: string, b: string): number` — `-1` a older, `0` equal/unknown, `1` a newer.
- Consumes: `timestamp_hlc` (`physical_ms:counter`) on every `VerifiedLocation`.

- [ ] **Step 1: Failing test** (`app/__tests__/ridersStore.test.ts`): upsert a newer location, then an older one →
  the store keeps the newer lat/lng; the same through `seedRiders`; a newer payload still wins; an unparsable HLC
  does not block an update.
- [ ] **Step 2: Run it** — `cd app && npx jest ridersStore --verbose` → the "older position wins" case FAILS.
- [ ] **Step 3: Implement** `compareHlc` (parse `physical:counter`; unparsable → `0` = unknown order) and the guard in
  `upsertRider`: if the stored entry for that rider has a strictly newer HLC, return without touching the store.
- [ ] **Step 4: Run** focused test + `npm run lint` + `npm run typecheck` → green.
- [ ] **Step 5: Full app suite** → 1776 + new tests pass, only the pre-existing failure remains.

### Task 2: Connectivity — no more "disconnected" spam (WS5)

**Files:**
- Modify: `app/src/services/socketService.ts` (reconnection tuning + polling fallback)
- Modify: `app/src/store/ridersStore.ts` (`CONNECTION_GRACE_MS` 4 s → 15 s; the banner needs the location too)
- Modify: `app/src/components/NetworkBanner.tsx` (silent recovery)
- Test: `app/__tests__/ridersStore.test.ts`, `app/__tests__/liveControls.test.tsx`

**Interfaces:**
- Consumes: the store's `connected` flag and the last fix per rider.

- [ ] **Step 1: Failing tests** — (a) a 3 s socket drop keeps `connected === true` (no banner); (b) a 30 s silence
  flips it; (c) a recovery after a blip shows no "Back online" plate.
- [ ] **Step 2: Run** → the 3 s case FAILS today (grace is 4 s).
- [ ] **Step 3: Implement** — `CONNECTION_GRACE_MS = 15_000`; socket.io options `transports: ['websocket','polling']`,
  `reconnectionDelay: 1000`, `reconnectionDelayMax: 8000`, `randomizationFactor: 0.5`; the banner shows "Connection lost"
  only when the last fix is also stale (> 20 s) and the "recovered" state auto-dismisses without a plate.
- [ ] **Step 4/5:** focused tests, gates, full suite.

### Task 3: The ride-started notice appears once (WS5/D4)

**Files:** `app/src/navigation/RideLifecycleBridge.tsx`, `app/src/store/rideSession.ts` (or the rides store), tests.

- [ ] **Step 1: Failing test** — a ride that becomes `live` shows "Your crew started the ride" once; a socket reconnect
  shows nothing; a second snapshot of the same ride shows nothing.
- [ ] **Step 2: Run** → FAILS.
- [ ] **Step 3: Implement** — the bridge already detects the `live` transition (its `decideLifecycle` memory); push the
  toast there, guarded by the same "first sight" rule the rollout uses.
- [ ] **Step 4/5:** focused tests, gates, full suite.

### Task 4: The ride keeps running with the screen off (WS4)

**Files:** `modules/tracking/src/sensorStream.ts`, `app/src/screens/map/MapScreen.tsx`, the app's presence writer,
`app/android/.../AndroidManifest.xml` (only if a service must be declared), tests.

- [ ] **Step 1: Failing test** — the presence policy: a rider with a 10 s old fix is "here"; a rider with no fix for
  90 s is "gone" (pure helper, unit-tested).
- [ ] **Step 2: Run** → FAILS (the policy does not exist).
- [ ] **Step 3: Implement** — (a) the background provider keeps the tracker alive and the socket reconnects + re-joins
  the group when the app returns; (b) the "Ride in progress" foreground-service notification for the whole ride
  (Android requires it; D2 approved); (c) the crew's "is this rider here" is decided by **location staleness**, not by
  the phone's socket state; (d) the presence doc heartbeats while riding.
- [ ] **Step 4/5:** focused tests, gates, full suite.

### Task 5: The turn banner tells the truth (WS2)

**Files:** `app/src/utils/routeProgress.ts` (geometry), `app/src/screens/map/live/TurnGuide.tsx` (icon from the angle),
`app/src/screens/map/overlays/RouteOverlay.tsx` (drop the plan-time `turn_steps` fallback, :159-160), tests.

- [ ] **Step 1: Failing tests** — the turn-angle → icon mapping (0°, ±30°, ±90°, 180°, junk) and the sequence picker
  (a right turn after a left turn, off-route, no steps, steps from another route).
- [ ] **Step 2: Run** → FAILS.
- [ ] **Step 3: Implement** — `turnAngleAt(path, maneuverPoint)` (bearing in vs out, ±20 m along the path) →
  `straight / slight / sharp / u-turn` + left/right; the step is chosen by sequence (first maneuver after the last one
  passed) and dropped when its direction contradicts the rider's heading by > 100°; the icon comes from the angle, not
  from Ola's maneuver string.
- [ ] **Step 4/5:** focused tests, gates, full suite.

### Task 6: Off-route → re-route (WS1)

**Files:** `app/src/utils/routeProgress.ts` (deviation helper), the live flow (watcher), the routing client,
`modules/routing-eta/server/astar.js` (alternatives with their own steps) + a 60 s cache, tests.

- [ ] **Step 1: Failing tests** — the deviation helper (threshold, sustained time, jitter, tunnel gap) and the
  client flow: one re-route per deviation, the new steps replace the old, the alternatives reach the route sheet.
- [ ] **Step 2: Run** → FAILS.
- [ ] **Step 3: Implement** — > 30 m off the path for ≥ 5 s → `POST /route` (origin = live position, destination =
  the ride's destination) → swap the line, highlight it, toast the time saved; throttle to one call per 30 s; the
  server caches a `/route` answer ~60 s per (origin, destination) and returns each alternative's own `turn_steps`.
- [ ] **Step 4/5:** focused tests, `node --test` for the server, gates, full suite.

### Task 7: Smooth map, heading puck (WS6/D3)

**Files:** `app/src/screens/map/overlays/RiderMarkerOverlay.tsx` (no own avatar; throttled source updates),
`app/src/screens/map/MapScreen.tsx`, tests.

- [ ] **Step 1: Failing test** — the throttle policy: no source update below the rate; none when nothing changed; the
  own rider is not drawn as an avatar.
- [ ] **Step 2: Run** → FAILS.
- [ ] **Step 3: Implement** — drop the own avatar (Mapbox's native puck with heading is the navigator), throttle the
  marker source to ~4 Hz and skip the update when no rider moved, memoise the route overlay.
- [ ] **Step 4/5:** focused tests, gates, full suite.

### Task 8: Crew voice that survives the ride (WS3)

**Files:** `modules/fl-voice/src/vox/voxClient.ts`, `app/src/hooks/useVoiceChannel.ts`, tests.

- [ ] **Step 1: Failing tests** — on a peer connection reaching `failed`, an ICE restart is issued; a peer with no media
  for N s is rebuilt; the mic is not released on a signalling blip.
- [ ] **Step 2: Run** → FAILS.
- [ ] **Step 3: Implement** — instrument (session state + socket events, ids only), `restartIce()` + re-negotiate on a
  failed peer, rebuild peers that stay silent, keep the channel joined across reconnects.
- [ ] **Step 4/5:** focused tests, gates (`modules/fl-voice` + app), full suite.

### Task 9: Ship check

- [ ] App gates: lint → typecheck → `npm test` (1776 + new tests, only the pre-existing failure).
- [ ] Tracking + fl-voice gates; server `node --test`.
- [ ] Report to the owner: what changed, what needs a fresh APK (all of it — JS only), what to test on the phones
  (background, network toggle, off-route, wrong turn, crew avatar stability, voice drop).
