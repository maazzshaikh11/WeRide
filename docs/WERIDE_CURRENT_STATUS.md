# WeRide — Current Implementation Status

**Date:** 2026-10-08
**Branch:** `main` (HEAD `287306e`), plus uncommitted working-tree changes (48 files, see §14)
**Author of this document:** generated from direct repository inspection on 2026-10-08.
Test counts below were re-run on this date unless marked "reported" (taken from a
dated repository document).

> **How to read this document.** This describes what has ACTUALLY been implemented
> and verified in the repository — not what was planned, not what the demo HTML
> pretends exists. Every major claim cites the file or run that backs it. Status
> labels used: **IMPLEMENTED + VERIFIED** · **IMPLEMENTED + PARTIALLY VERIFIED** ·
> **IMPLEMENTED BUT NOT RUNTIME VERIFIED** · **PARTIALLY IMPLEMENTED** · **UI ONLY** ·
> **MOCK / HARDCODED** · **DEFERRED** · **BLOCKED** · **NOT IMPLEMENTED**.
> `demo.html` (repo root, 231 KB) is a **design reference only**; its hardcoded
> values are not application data.

---

## Table of contents

1. [Executive summary](#1-executive-summary)
2. [Architecture (as built)](#2-architecture-as-built)
3. [Live Tracking & Anti-Spoofing (Person A)](#3-live-tracking--anti-spoofing-person-a)
4. [Hazard Detection / Hazard Reporting (Person B)](#4-hazard-detection--hazard-reporting-person-b)
5. [SOS (Person B)](#5-sos-person-b)
6. [Routing & ETA (Person C)](#6-routing--eta-person-c)
7. [UI / UX (as built — garage model, not the old six-tab app)](#7-ui--ux-as-built)
8. [Voice / VOX + Federated Learning (Person D)](#8-voice--vox--federated-learning-person-d)
9. [Firebase / Backend](#9-firebase--backend)
10. [Android / runtime setup](#10-android--runtime-setup)
11. [Testing (verified 2026-10-08)](#11-testing-verified-2026-10-08)
12. [End-to-end flows actually tested](#12-end-to-end-flows-actually-tested)
13. [Current limitations / known issues](#13-current-limitations--known-issues)
14. [Feature status table](#14-feature-status-table)
15. [Development history (evidence-based)](#15-development-history-evidence-based)
16. [Team contributions](#16-team-contributions)
17. [Uncertainties / things that could not be verified](#17-uncertainties--things-that-could-not-be-verified)

---

## 1. Executive summary

**What has WeRide achieved so far?**

WeRide is a group motorcycle/vehicle ride app (React Native 0.73 + TypeScript,
Zustand, Mapbox, Node.js backend, Firebase). The repository is a multi-package
monorepo-without-workspace: `app/` plus four feature modules plus a Node server
plus Firebase infra, glued by frozen JSON contracts in `contracts/`.

Genuinely built and unit-tested:

- **Live tracking pipeline** — 4-state EKF (GPS + IMU fusion), NIS-based
  spoof detector, HLC timestamps, socket + Firestore publishing. 114/114 tests
  pass (re-run 2026-10-08).
- **Hazard reporting + clustering** — Firestore-backed reports, client-side
  DBSCAN (`eps=30`, `minSamples=2`), hazard score, HLC ordering. 141/141 tests
  pass (re-run 2026-10-08).
- **Offline-resilient SOS** — tombstone OR-Set CRDT, MMKV offline queue, sync
  worker, FCM Cloud Function source. Covered by the same 141/141 suite.
- **Routing server** — Express `POST /route` with Mapbox Directions
  (Option A) when a token is configured, degraded straight-line routing
  otherwise, per-request contract self-validation, hazard-aware candidate
  ranking, safety score, ETA via Python LightGBM sidecar with heuristic
  fallback. 163/163 `node --test` checks pass; client 56/56 jest (both re-run
  2026-10-08). **Live-verified on 2026-10-08**: boot, 401-without-token,
  400-on-empty, 200 degraded response with all contract fields.
- **App shell** — onboarding → garage (Ride/Crews/Log/Me) → road
  (Meetup/Live/Stop/Arrive) navigation, dark/orange theme, Mapbox overlays,
  Firebase phone/email auth, ID-token-authenticated sockets, encrypted
  storage, responsive layout system, security hardening. **1690/1690 tests
  across 103 suites pass** (re-run 2026-10-08); lint 0 errors; typecheck
  clean. A repo-owned **demo-fiction gate** (`app/scripts/scan-demo-data.sh`,
  wired into CI) scans `app/src` for hardcoded demo values and is **clean**.
- **Contracts** — 7 JSON schemas, all valid JSON (verified 2026-10-08).

Honest limitations (see §13 for the full list):

- **VOX/WebRTC peer voice is DEFERRED**: signaling client, mic permission,
  PTT UI exist; `_onRemoteSdp/_onRemoteIce/_onVoiceActive` are TODO stubs —
  no peer audio flows.
- **Federated learning is DEFERRED**: DP masking, round logger, consent gating
  exist; `trainLocal()` is a documented TODO returning a zero vector.
- **Mapbox road routing NOT runtime-verified**: no token in repo; server's
  degraded straight-line mode is what was actually exercised. The fallback
  route is **not** real road routing.
- **Nothing has run on a physical device or emulator in this environment.**
  The Sept E2E log records server/socket/Metro verification; on-device render,
  GPS, sensors, and background tracking are unverified. Firestore rules are
  statically reviewed only (deploy is manual).
- **One active breakage in the working tree**: `npm run typecheck` in
  `modules/hazard-sos` currently fails on `app/src/store/prefsStore.ts` and
  `app/src/theme/themeStore.ts` (zustand typing errors via the `@app/*`
  alias); the app's own typecheck is clean. CI runs this per-package
  typecheck, so this needs fixing before merge.

---

## 2. Architecture (as built)

Only components that actually exist in the repo are shown. Redis is **not**
used anywhere. RealtimeDB is **not** used (Firestore + Socket.IO only).

```mermaid
flowchart TD
    subgraph phones[User phones - Android configured, iOS scaffolded]
        APP[React Native 0.73 app<br/>app/src/App.tsx]
    end
    subgraph modules[Feature modules - pure TS, ts-jest]
        TRK[tracking<br/>EKF + spoof + publisher]
        HAZ[hazard-sos<br/>DBSCAN + OR-Set + HLC + queues]
        RTE[routing-eta client<br/>routingClient + routeStore + groupService]
        FLV[fl-voice<br/>FedProx stub + DP + VOX signaling]
    end
    subgraph node[Node server - modules/routing-eta/server ESM]
        API[Express POST /route<br/>Bearer ID-token auth]
        MBC[Mapbox Directions<br/>alternatives=true]
        DEG[Degraded straight-line<br/>+ densify 50m]
        SCORE[Hazard ranking + safety score + ETA]
        FLP[FL proxy /fl/* - stub]
        VOXSIG[Socket.IO /vox signaling]
        LOC[Socket.IO location fanout<br/>join-group / location:update]
    end
    subgraph py[Python ETA sidecar - modules/routing-eta/server/training]
        SC[Flask POST /predict<br/>LightGBM eta_model.txt 145KB]
    end
    subgraph fb[Firebase]
        AUTH[Auth - phone OTP + email]
        FS[Firestore - crews/groups/reports/hazards/sos_events/routes]
        FCM[Functions onSosCreate<br/>FCM multicast]
    end
    MAPBOX[Mapbox SDK + Directions + Geocoding<br/>token required, not in repo]

    APP --> TRK & HAZ & RTE & FLV
    TRK -->|location:update| LOC
    TRK -->|groups/locations| FS
    HAZ -->|reports/hazards/sos_events| FS
    RTE -->|POST /route| API
    FLV -->|join/sdp/ice| VOXSIG
    APP --> AUTH
    API --> MBC & DEG
    MBC & DEG --> SCORE
    SCORE -->|fetch 2s timeout| SC
    SCORE -->|fallback heuristic| SCORE
    FCM --> FS
    APP --> MAPBOX
    API --> MAPBOX
```

**Data flow (verified paths):**

- Location: `SensorStream GPS fix → Ekf.update` + `1 Hz tick: popImuSample →
  Ekf.predict → HLC.now → persist (MMKV) → LocationPublisher.publish →
  socket `location:update` (live) + Firestore `groups/{gid}/locations/{rid}`
  (5 s throttle)`. Sources: `modules/tracking/src/trackingService.ts:99-134`,
  `locationPublisher.ts:111-159`.
- Hazards: `submitHazardReport → Firestore groups/{gid}/reports/{rid}` (or
  MMKV queue offline) → `triggerClustering` (read → `clusterByType(30,2)` →
  match active clusters within 50 m → batch write `hazards/`) → map layers →
  routing reroute trigger. Source: `modules/hazard-sos/src/services/hazardService.ts`.
- SOS: `triggerSos → OR-Set add → orSetSave → network write/queue`;
  `resolveSos → tombstone → save → update/queue`. Source:
  `modules/hazard-sos/src/services/sosService.ts`. FCM fan-out in
  `infra/firebase/functions/index.js:10-45`.
- Routing: `routingClient POST /route (500 ms debounce) → handleRoute:
  Mapbox candidates (if token) else degraded line → countHazardsNearPoints
  ranking → safety score → predictEta (sidecar, 2 s timeout, heuristic
  fallback) → validateRouteResponse → JSON`. Sources:
  `modules/routing-eta/server/astar.js`, `eta_model.js:80-134`,
  `src/client/routingClient.ts`.

**Cross-package imports** use `@app/*`, `@contracts/*`, `@tracking/*`,
`@hazard/*`, `@routing/*`, `@flvoice/*` aliases (each package's
`tsconfig.json` + `jest.config.js`); relative `../../` cross-package imports
are not used. Per `AGENTS.md` there is **no workspace root** — each package
installs/tests independently, mirrored by per-package CI jobs in
`infra/ci/ci.yml`.

---

## 3. Live Tracking & Anti-Spoofing (Person A)

**Status: IMPLEMENTED + VERIFIED (unit level). On-device GPS/IMU behavior NOT runtime-verified.**

Location: `modules/tracking/` (`weride-tracking@0.1.0`), `src/` 12 files,
`test/` 10 suites. `README.md` documents the filter math.

- **EKF** (`src/ekf.ts`, `class Ekf`): 4-state filter
  `[lat_deg, lng_deg, speed_mps, heading_deg]`. Motion:
  `lat += speed·dt·cos(h)/111320`,
  `lng += speed·dt·sin(h)/(111320·cos(lat))`, `speed += accel·dt`,
  `heading += rate·dt`. Jacobian `F` in `_computeJacobianF` with π/180
  corrections; covariance predict `P = FPFᵀ + Q`; Joseph-form update
  `P = (I−KH)P(I−KH)ᵀ + KRKᵀ`; symmetrization + non-finite guard
  (`_ensurePValid`). Init `P = [2e-7, 2e-7, 25, 32400]` (≈50 m GPS, 5 m/s,
  180°), `Q = [8e-12, 8e-12, 0.01, 1.0]`, `R = [8.1e-9, 8.1e-9]` (≈10 m σ).
- **GPS + IMU fusion**: `SensorStream` (`src/sensorStream.ts`) — foreground
  `Geolocation.watchPosition` (high accuracy, 1 s) vs
  `react-native-background-geolocation` branch (`desiredAccuracy: HIGH`,
  `distanceFilter: 0`, 1 s) selected by `TrackingService.start(useBackground)`.
  10 Hz accel/gyro (`setUpdateIntervalForType(...,100)`), O(1) accumulators,
  `AttitudeEstimator` quaternion complementary filter (`TILT_GAIN = 0.03`,
  `src/attitude.ts`), `popImuSample()` returns `{accelForward, headingRate}`
  or `null` (constant-velocity predict, never fabricated). Course-over-ground
  bearing needs ≥3 m displacement (`BEARING_MIN_DISPLACEMENT_M`) and ≤10 s
  staleness.
- **Prediction/update flow**: `_onTick` (default 1 Hz) skips until the first
  GPS fix (`_hasInitialFix` guard); then predict → `HLC.now()` →
  `persistHlc` + `persistEkf` → `publisher.publish()`
  (`src/trackingService.ts:99-134`). Concurrent-start guard, idempotent,
  cleanup-on-failure.
- **NIS + spoof detection**: GPS observes lat/lng only
  (`H = [1 0 0 0; 0 1 0 0]`), full 2×2 `S = HPHᵀ + R`,
  `NIS = innovationᵀS⁻¹innovation`, threshold **5.99 = χ²(2) 95th percentile**.
  Near-singular `S` handled by scale-relative eps + `S + λI` retry, else the
  update is rejected without touching `nisScore` (`ekf.ts:158-197, 426-431`).
  `SpoofDetector` (`src/spoofDetector.ts`): flag after **3** consecutive NIS
  above threshold, clear after **5** below. Flagged GPS is rejected (NIS
  returned, state untouched); the tick still publishes with `spoof_flag`
  set — spoofed fixes never corrupt the track.
- **verified_location pipeline**: publisher maps to snake_case
  `{rider_id, group_id, timestamp_hlc, lat, lng, speed_mps, heading_deg,
  spoof_flag, nis_score, accuracy_m}` (exactly the 10 frozen contract
  fields); live `socket.emit('location:update')` when connected else
  latest-only pending buffer; Firestore `groups/{group}/locations/{rider}.set()`
  throttled to 5 s, retry by clearing last-write on failure; `fetchLastKnown`
  / `fetchGroupLastKnown` for late joiners (`src/locationPublisher.ts`).
- **Rider markers / peer tracking**: app-side `RiderMarkerOverlay` renders
  peers from `ridersStore` (socket-fed); stale/lost-peer expiry and
  real-initials map markers were added in the Oct-6 parity work
  (commit `05a0cde`). Peer expiry timings were not independently verified
  beyond the store tests.
- **HLC**: single shared persistent clock (`HLC_STORAGE_ID/KEY` from
  `@hazard/hlc/hlc`), canonical `physical:counter` colon format, MMKV-backed
  with in-memory fallback (`src/hlcStore.ts`; clock itself in
  `modules/hazard-sos/src/hlc/hlc.ts`).
- **Background tracking**: branching exists and is unit-tested
  (`sensorStream.test.ts`: "uses background geolocation when configured", BG
  cleanup). **Not observed on a device**; background location permission is
  declared on Android but iOS always-on permission notes a TODO
  (`sensorStream.ts` header). `FULL_APP_AUDIT.md` notes background location
  was intentionally omitted from an earlier manifest pass while
  `docs/SECURITY.md` S-18 now lists it as declared — the manifest was
  reworked in the Oct-6 security pass; merged-manifest inspection on a real
  build is still open (S-17/S-18).
- **Tests**: 10 suites, **114/114 pass** (re-run 2026-10-08; console output
  shows handled permission-denial logs from negative-path tests, not
  failures): attitude 14, demo 26, ekf.phase1 12, ekf 8, ekfStore 7,
  hlcStore 6, locationPublisher 10, mockLocationProducer 5, sensorStream 14,
  trackingService 12.
- **Known limitations**: IMU attitude is a tilt-only complementary filter —
  no magnetometer fusion, no gyro bias estimation; `forwardAccel` clamps to
  ±5 m/s²; `avg_speed_limit = 40` placeholder lives in the server ETA path
  (not the filter); `worldYawRate` high-pass is axis-projection only. EKF
  process/measurement noises (`Q`/`R`) are provisional per the module README,
  never tuned against logged device data.

---

## 4. Hazard Detection / Hazard Reporting (Person B)

**Status: IMPLEMENTED + VERIFIED (unit/integration-test level). Real-device
and Firestore-connected runtime behavior NOT observed in this environment.**

Location: `modules/hazard-sos/` (`weride-hazard-sos@0.1.0`), `src/` 14 files.

- **Hazard reporting** (`src/services/hazardService.ts`, 360 lines):
  `submitHazardReport(type, lat, lng, rider, group, locHlc)` writes online to
  Firestore or enqueues to MMKV offline, returning `{report, queued}` so the
  UI distinguishes "sent" vs "queued". Hazard types: `pothole, oil_spill,
  accident, debris, other`.
- **Firestore persistence**: raw reports → `groups/{gid}/reports/{rid}`;
  clustered output → `hazards/{cluster_id}` with `encodePolygonPoints
  {lat,lng}` workaround; `resolveHazard(clusterId)` flips status, never
  deletes. Rules coverage is static-only (see §9).
- **HLC**: persistent Hybrid Logical Clock (`src/hlc/hlc.ts`, 174 lines) —
  `fresh()` restores `{physical, counter}` from MMKV id `hlc`/key
  `hlc_state`; `now()` advances/bumps; `receive()` Kulkarni max-merge;
  canonical `physical:counter` (legacy `-` accepted). One shared device
  clock used by tracking too.
- **OR-Set / tombstone logic**: implemented for SOS (`src/crdt/orSet.ts`,
  269 lines) — fresh tags `sosId:riderId:hlc.now()`, remove tombstones only
  observed tags, merge = union of adds + union of tombstones
  (commutative/idempotent/convergent), persisted per
  `sos_orset_{groupId}`. Hazard clusters do **not** use an OR-Set; they use
  status-flag resolves.
- **DBSCAN / clustering** (`src/dbscan/dbscan.ts`, 300 lines, pure, no
  RN/Firestore): `haversineDistance`, `dbscan(reports, eps=30, minSamples=2)`,
  `clusterByType` (partition by type first), density-reachable boundary
  reassignment, noise → singleton clusters, non-mutating; `calculateCentroid`
  (mean), `calculateBoundingBox` (4-corner box), `calculateHazardScore =
  min(1, count/5)·exp(−age_hours/24)` clamped [0,1]. `triggerClustering`
  matches existing active clusters by 50 m centroid + same type. **Client-side
  clustering is the authority; a server-side port was explicitly deferred**
  (Phase 2 decision).
- **Offline queue + sync** (`src/crdt/localQueue.ts` 200 lines,
  `src/crdt/syncWorker.ts` 394 lines): synchronous MMKV FIFO
  `HAZARD_QUEUE`/`SOS_QUEUE` (never drops on failure, corrupt JSON → `[]`);
  `syncHazardReports` / `syncSosEvents` / `mergeSosOnSync` (group-scoped with
  legacy no-`group_id` fallback; missing-doc resolves stay queued);
  `startSyncWorker` fires on offline→online only with a single-flight guard.
  App mounts `SyncBootstrap` at root (`app/src/App.tsx`) and saves the FCM
  token (`users/{uid}/private/settings {fcm_token}`).
- **Hazard marker/overlay + alerts**: `HazardOverlay` renders clusters inside
  the MapView; `HazardReportSheet` (5-type picker, requires group/rider +
  current location, spoof-flag confirm, distinct queued-vs-sent messages) and
  `HazardReportButton` FAB are mounted (Phase 2 fix). Reroute-on-hazard
  trigger is unit-tested (`reroute_on_hazard.test.ts`).
- **Tests**: 6 files, **141/141 pass** (re-run 2026-10-08): main
  `hazardSos.test.ts` (122 `it`/`test` blocks: contract compliance, HLC,
  DBSCAN, OR-Set, queue, syncWorker, services), performance (100-report
  DBSCAN <500 ms, 10k HLC <1 ms/ts, 100-elem merge <100 ms), phase7 (5),
  phase7_e2e incl. dead-zone zero-loss + offline cold-start (3),
  storageOpener (3), plus `phase6-ui-test-final.tsx` (Sheet render/cancel,
  SOS 2 s-hold-once semantics, overlay resolved rendering). `PHASE_4_COMPLETE.md`
  in this folder is a **stale snapshot** (says 84 tests, "max 3 retries/drop");
  current code retains queued ops indefinitely — trust the code, not that file.
- **Runtime verification status**: exercised through unit/integration tests
  with mocked Firestore/NetInfo/MMkv; **not observed** against a real
  Firestore, on an emulator, or on a device. FCM trigger function source
  exists but deployment was never verified here (see §9). Distinguish
  clearly: code implemented + test-verified; physically tested — no;
  emulator tested — no (Sept audit used emulator-5554 for install/login
  render only, and that predates the Oct UI rewrite).

---

## 5. SOS (Person B)

**Status: IMPLEMENTED + PARTIALLY VERIFIED (tests only). End-to-end
send→persist→resolve against Firestore NOT runtime-observed.**

- **SOS flow**: `triggerSos / triggerSosWithStatus` → OR-Set add →
  `orSetSave` (persist first — SOS must never fail to persist) → network
  write or queue, returning `{sosId, queued}`.
  (`modules/hazard-sos/src/services/sosService.ts`, 333 lines.)
- **SOS UI**: `SosButton.tsx` (198 lines) — **2-second press-and-hold**
  (`onPressIn/Out`, timer + progress animation, unmount cleanup, fires once,
  single tap is a no-op); sender-only Cancel when `showResolve + sosId`;
  sent / saved-offline / drill / auto states, incoming alert, crash
  countdown, 112 call, and a real crash detector exist in the current app
  (commit `831d755`; `CrashWatcher.tsx`, `crashDetector` + tests
  `crashDetector.test.ts`, `crashWatcher.test.tsx`). Crash-detection
  thresholds are unit-tested, **not validated against real crash/braking
  data**.
- **Firestore/backend flow**: writes to `sos_events/{sos_id}` (group-scoped;
  legacy docs without `group_id` handled on read); `onSosCreate` Cloud
  Function verifies `groups/{groupId}.member_ids includes rider_id`, collects
  member FCM tokens (sender skipped, deduped), sends multicast
  (`infra/firebase/functions/index.js:10-45`).
- **Offline behavior**: SOS events and resolves queue in MMKV and sync on
  reconnect (`mergeSosOnSync`); resolve-before-create and two-replica merge
  are test-covered.
- **Resolve/cancel**: `resolveSos` tombstones observed tags → saves → updates
  Firestore or queues with `group_id`; only active (non-tombstoned) events
  reach subscribers (`subscribeToSosEvents`: initial get + merge + snapshot
  merge → active-only callback).
- **OR-Set/tombstone handling**: as §4 — union-union merge, idempotent
  re-add, tag preservation across sync, encrypted-storage opener with
  plaintext fallback that never throws (S-06 fix).
- **Testing**: covered by the 141/141 hazard-sos suite (OR-Set convergent
  merge/tombstone/idempotent-add/commutativity/persistence; sync durability,
  idempotent sync, group filtering, batch failure) plus app-level SOS UI
  tests. **Not performed**: real Firestore round-trip, FCM delivery to a
  device, drill on hardware.

---

## 6. Routing & ETA (Person C)

**Status: IMPLEMENTED + PARTIALLY VERIFIED. Degraded routing + validation +
auth verified live on 2026-10-08. Mapbox road routing and LightGBM ETA
NOT runtime-verified (no token, no sidecar in this environment).**

Two packages: client TS (`modules/routing-eta/`, `src/` 6 files) and server
ESM JS (`modules/routing-eta/server/`, the only Node backend; also hosts
`/fl/*` proxy and `/vox` signaling).

- **Route request**: `routingClient.ts` — `POST /route`, 500 ms debounce,
  distance-based recalculation guard; `routeStore.ts` (zustand);
  `routeLine.ts` converts `path_points [lat,lng]` → GeoJSON `[lng,lat]` for
  Mapbox; `deepLink.ts`; `group/groupService.ts` (group fetch for UI
  header). Client tests: 8 suites, **56/56 pass** (re-run 2026-10-08).
- **Route server** (`server/app.js` wiring → `handleRoute` in
  `server/astar.js`, Bearer ID-token auth added in the Oct-6 security pass):
  **live-verified 2026-10-08** with `ALLOW_INSECURE_DEV_AUTH=1` (dev-only
  flag): no bearer → **401**; bearer + `{}` → **400**; bearer + valid
  Pune→Lonavala-shape request → **200** with `route_id, path_points,
  distance_km (50.49), eta_minutes (75.7), safety_score, recalculated_at_hlc
  (colon HLC), alternatives[]`. Server log shows the designed degradation
  (see below). Request validation rejects non-array `avoid_hazard_types`.
- **Mapbox road routing** (`server/mapbox_directions.js:17,36-85`):
  `fetchMapboxRoutes()` → Directions v5 `driving` with `alternatives=true,
  geometries=geojson, steps=true`, parsing `distanceM, durationS, points,
  turnCount`. **Requires `MAPBOX_ACCESS_TOKEN`; no token exists in this
  environment, so this path has never executed here** — verified by code
  path only. (Note: `modules/routing-eta/README.md:572` decision D-16 says
  "Google Maps (not Mapbox)" but the code is Mapbox-only — README is stale
  on this point.)
- **Fallback / degraded routing**: when no token (or fetch throws),
  `astar.js:330-350` serves a densified (50 m) straight line with real
  scoring. **This is what the live 200 above was — it is NOT real road
  routing** and must never be presented as such.
- **A\*** (`server/astar.js:41-72`, `MinHeap`, haversine heuristic;
  `road_graph.js` grid helpers): real, unit-tested (`astar.test.js`,
  `phase3.test.js`), exercised via `demo.js`/`benchmark_astar.js` on
  synthetic graphs. **Not the live serving path**: `handleRoute` ranks
  Mapbox candidates by `countHazardsNearPoints`, it does not run A* on live
  traffic; `applyHazardPenaltiesToGraph` is likewise test/demo-only. True
  safety-weighted A* on a raw OSM graph (Option B) is **DEFERRED**.
- **Hazard penalties** (`server/hazard_penalty.js`): severity
  accident 5 > oil_spill 4 > debris 3 > pothole 2 > other 1,
  `penalty = Σ(severity·score·(1−d/R))`, `R = 100 m`,
  `weight *= (1+penalty)`. Implemented + unit-tested; live path uses the
  lighter conflict-count ranking instead (see above).
- **Safety score** (`server/safety_score.js`): `1 − exposure/maxExposure`
  (`maxExposure = 5.0`), tiers safe ≥0.7 / warning ≥0.4 / danger;
  `calculateSafetyScoreForPoints` runs on the live path (`astar.js:354-358`)
  over the Mapbox polyline or the densified fallback line.
- **ETA**: `extractEtaFeatures()` order `[distance_km, turn_count, hour, day,
  hazard_count, speed]` (`server/eta_model.js:25-49`); live values for
  distance/turns(Mapbox steps)/hazards are now real, `avg_speed_limit = 40`
  remains a hardcoded fallback (`astar.js:361`).
- **LightGBM model**: `training/train_eta.py` (`LGBMRegressor(n=100, lr=0.1,
  leaves=31)`), `eta_model.txt` (145 KB) present, trained on 500 synthetic
  rows (seed 42; reported RMSE 4.07 min / MAE 3.04 min — from
  `LightGBM-Training.md`/README, **not re-measured here**). Real-data path
  scaffolding exists (`collect_directions.py`, `process_geolife_sample.py`,
  `train_geolife_eta.py`, `geolife_routes_df.csv`) but no production model
  has been trained on real data.
- **Python sidecar** (`training/sidecar.py`): Flask `GET /health → {status:
  ok}`, `POST /predict → {eta}`, `MODEL_PATH`/sibling model load, `PORT`
  env (default 5000), `requirements.txt` (`flask, lightgbm, pandas`),
  `training/Dockerfile` (`python:3.11-slim`, `EXPOSE 5000`). **Not running
  in this environment** — during the 2026-10-08 live check the server logged
  "Sidecar returned 403, using fallback", i.e. the fallback path is what
  demonstrably works.
- **Node → Python**: `predictEta()` (`eta_model.js:80-134`) fetches
  `ETA_SIDECAR_URL || http://127.0.0.1:5000/predict` with 2 s
  `AbortController`, validates finite > 0, rejects >120 min if <100 km;
  any failure → `fallbackEta()` = `(distance/speed·60 + turns·1.0 +
  hazards·0.5)·1.1 if peak [8,9,10,17,18,19]` (`eta_model.js:57-70`).
  `/route` never fails for ETA reasons by design.
- **Route response**: self-validated against frozen
  `contracts/route_contract.json` on every request (`validateRouteResponse`);
  includes `alternatives[]` (each with own ETA via `predictEta`).
- **Route rendering**: `RouteOverlay` (Mapbox `ShapeSource/Line/SymbolLayer`
  inside `MapView`), `useRouteFit` camera fit, `rideGeometry.ts`,
  `routeProgress.ts` — unit-tested; **on-map render needs a device**.
- **Current verification**: server `node --test`: **163/163 pass, 19
  suites** (re-run 2026-10-08; earlier docs reported 48/48 → 56/56 as the
  suite grew with auth/security tests). Client 56/56. Live smoke 2026-10-08
  as above. `server/Dockerfile` (`node:20-slim`) + `docker-compose.yml`
  (eta-sidecar:5000 + routing-server:3000) exist; compose was not run here.

---

## 7. UI / UX (as built)

**Status: IMPLEMENTED BUT NOT RUNTIME VERIFIED (no device render in this
environment). Real-data integration: mostly done; demo-fiction gate clean.**

> **Structural note — read this before the old tab names.** Commit `f8b6931`
> (2026-10-06) **retired the old six-tab app (Home / Stops / Voice / Family /
> Alerts / History, Rides list, Create-ride modal, old login, SOS modal, old
> Settings)**. The current app model is: **onboarding → garage tabs
> (Ride / Crews / Log / Me) → road (Meetup / Live / Stop / Arrive)**.
> `src/navigation/RootNavigator.tsx:38-81` (~30 screens,
> `initialRouteName="Boot"`), `GarageTabs.tsx` (4 tabs + `GarageTabBar`),
> `rideLifecycle.ts` (`planned → meetup → live → finished`).
> Any Black Book text describing HOME/STOPS/VOICE/FAMILY/ALERTS/HISTORY tabs
> as the current app is **out of date**.

- **Login / onboarding** (`screens/onboarding/`: Boot, Splash, Promise,
  AuthPhone, AuthOtp, AuthEmail, Profile, Perms, Contact, Drill, CrewStart):
  Firebase phone+OTP and email auth (`authService.ts`), session restore via
  `onAuthStateChanged` (`SessionBootstrap.tsx`), permission screens
  (location/notifications/microphone via `permissionsService.ts`).
- **Groups / rides**: Crews list + detail, invite with code + QR
  (generate-only; no scanner), join-by-code (`crewService.ts`,
  `joinCodes.test.ts`), 3-step plan flow (PlanWhere/PlanRoute/PlanWhen/
  PlanDone), ride pass hero, weather, route intel, crew pulse, RSVP/roll
  call, ride recorder + recap + share card + rate-the-route
  (`screens/garage/`, `screens/road/`).
- **Map** (`screens/map/MapScreen.tsx` + `overlays/RouteOverlay,
  HazardOverlay, SosOverlay, RiderMarkerOverlay, FlStatusOverlay` +
  `live/`): Mapbox `MapView` (Dark/Light style URL), `Camera`,
  `UserLocation`, `MarkerView`; `setAccessToken(MAPBOX_TOKEN)`; all layers
  inside `MapView` (integration-trace verified). Geocoding v5
  (`utils/geocode.ts`), static maps (`utils/staticMap.ts`).
- **Bottom navigation**: new 4-tab garage bar (`GarageTabs.tsx`); old
  bottom-nav six-tab bar is gone (retired commit above).
- **SOS**: `SosButton` (2 s hold) + Sos/SOS overlays + drill + crash
  countdown + 112 call (see §5).
- **Overlays / cards / toasts**: sheets (`HazardSheet`, `RouteSheet`,
  `SignalSheet`, `RideInfoSheet`), root toast host (`8620587`), overlay +
  toast stores; `ToastContainer`, `Skeleton`, `Plate`, `Controls`, `Layout`,
  `TextField` in `src/ui/`.
- **Dark/orange theme + typography**: `theme.ts` (`dark #0A0A0A, primary
  #FF5C00, text #F0F0F0`, rider/hazard/safety/vox tokens); fonts bundled +
  registered both platforms (7 TTFs: Bebas/Inter×4/SpaceMono×2, PostScript
  names, `UIAppFonts` + pbxproj + `react-native.config.js` — Phase 4 P0
  fix); `WeRideFonts` Overpass + Mono; `palettes.ts`, `roadTheme.ts`,
  `responsive.ts`, `typography.ts`.
- **Responsive/mobile**: `docs/RESPONSIVE.md` (190 lines) + `useResponsive()`
  (`computeResponsive` unit-tested) + screenshots harness
  (`app/scripts/screenshots/`, `devices.json`: 12-device matrix iPhone SE→
  iPad landscape, font scales 1.0–2.0) rendering every real screen/sheet/
  overlay in headless Chrome via react-native-web and comparing with the
  demo (commit `8b61d08`; HEAD commit `287306e` records measured results).
  **A browser engine is not a device** — device-only verification remains
  open by the document's own statement.
- **Visual vs real-data split**:
  - A. Visual/design: implemented across onboarding/garage/road/map; Metro
    full Android bundle compiled in Sept (9.19 MB, all screens present).
  - B. Real-data integration: screens carry "with REAL data" posture
    (`Meetup/Stop/ArriveScreen`, privacy toggle "really gates" FL,
    `flService.ts` "Never invented", empty states instead of placeholders);
    **demo-fiction gate `app/scripts/scan-demo-data.sh` (CI-enforced) is
    clean as of 2026-10-08** — no `Arjun|Meera|Zoya|…`, crew names, codes,
    `8 IN CALL`, `Kesariya`, Spotify strings in `app/src` production code.
    Allowed homes for demo-flavoured values: `app/__tests__` fixtures,
    `app/scripts/screenshots`, `infra/firebase/seed` (incl. seed login
    `teamdsy@weride.app` — test account only, see S-13).
  - Remaining mock/local pieces (from code comments + docs): family circle
    still demo data (TODO: contacts source); music mini-player is a labeled
    placeholder (no fake Spotify); HISTORY "—" stats intentionally untouched
    (spec-directed); `(0,0)` no-fix guard in `sosFormat.ts`; input
    `placeholder*` hints (explicitly allow-listed in the scan script).

---

## 8. Voice / VOX + Federated Learning (Person D)

**Status: signaling/permission/UI PARTIALLY IMPLEMENTED; peer voice DEFERRED;
FL training DEFERRED. Do not present VOX calling or FL improvement as working.**

Location: `modules/fl-voice/` (`weride-fl-voice@0.1.0`), `src/fl/` +
`src/vox/` + `src/ui/`, 2 test suites (**10/10 pass**, re-run 2026-10-08;
lint 0 errors, typecheck clean).

- **What exists (VOX)**: `voxClient.ts` — `MAX_PEERS = 8`,
  `RTCPeerConnection({iceServers: [stun:stun.l.google.com:19302]})`,
  `getUserMedia({audio: {echoCancellation, noiseSuppression,
  autoGainControl}, video: false})`, `socket.emit('join')`, listeners for
  `sdp/ice/voice_active`; `vad.ts` (threshold 0.02, hold 100 ms, release
  300 ms, highPass 85 Hz; RMS energy; actual high-pass filter TODO);
  `PttButton.tsx` hold-to-talk fallback; `useVoiceChannel.ts`
  (`status: off|connecting|live|denied`, "peer audio relay still TODO");
  server-side `/vox` relay + `signal_relay.test.js`.
- **Microphone permission**: `micPermission.ts` (Android `RECORD_AUDIO`;
  iOS `RTCAudioSession.requestRecordPermission()`); app-layer
  `permissionsService.ts` (Android bg-location + `POST_NOTIFICATIONS(33+)`;
  iOS mic via `getUserMedia({audio:true})` probe + session cache).
- **UI**: VOX 3-col grid (Phase 4 P2 fix), `VoxIndicator`, PTT button,
  `FlStatusIndicator` (renders `null`/honest empty state via `flStatusLine()`
  "Never invented"), `MusicWidget` (labeled placeholder).
- **Deferred**: `_onRemoteSdp/_onRemoteIce/_onVoiceActive` are **TODO stubs**
  — no actual peer audio flows; voice is foreground-only (no
  `FOREGROUND_SERVICE_MICROPHONE`, S-19); VAD high-pass filter unimplemented.
- **Federated learning**: `flClient.ts` (`mu = 0.01`, consent gate defaulting
  to `() => false`, `getIdToken` Bearer on `/fl/*`); `dpMasking.ts`
  (L2-clip `maxNorm = 1.0` + Box-Muller Gaussian `noiseStd = 0.01`,
  base64 codec for `fl_model_update`); `flRoundLogger.ts` (MMKV
  `round_{id}`); app `flService.ts` privacy-gated. **`trainLocal()` is an
  explicit TODO returning a zero `Float32Array(10)`** — no on-device
  training (no TFLite). Server `fl_proxy.js` is a stub. Voice screen is
  honestly degraded per the final report.

---

## 9. Firebase / Backend

- **Firebase project integration**: `@react-native-firebase/{app, auth,
  firestore, messaging}@19` in app; `firebaseAuth/Firestore/Messaging`
  singletons + `initFirebase()` (permission + token refresh →
  `users/{uid}/private/settings {fcm_token}`) in `firebaseService.ts`;
  `idToken.ts` supplies Bearer tokens (`authedFetch`) for the Node server
  and `/fl/*`. **No Firebase project config is committed**
  (gitignored; `google-services.json` / `GoogleService-Info.plist` /
  service-account JSON absent by policy, S-11/S-12). Emulator-first local
  dev: `firebase emulators:start --only firestore,auth`
  (`firestore:8080, auth:9099` per `firebase.json`).
- **Authentication**: phone OTP + email (`authService.ts`); ID-token Bearer
  on server REST + sockets (server refuses to boot in production without a
  verifier; dev-only `ALLOW_INSECURE_DEV_AUTH=1`, verified working
  2026-10-08). Server deps have open advisories (S-21: `proxy-addr`,
  `engine.io`) — `npm audit fix` pending with the server workstream.
- **Firestore**: collections used — `crews/groups` (members-only),
  `join_codes` (get-only + `join_proof`), `users/{uid}` (+`private/*`,
  `ride_logs/*` owner-only), `groups/{id}/{rsvp, roll_call, presence,
  locations, reports}`, `hazards` (+ self-only `gone_votes`),
  `sos_events` (member-create-as-self, sender-only resolve, `responders`
  self-docs), `routes`/`fl_rounds` server-write-only, `hazard_reports`
  closed. Full rule model in `docs/security/firestore.md` + 392-line
  `firestore.rules`.
- **Security rules deployment status**: **NOT verified** — rules are
  reviewed statically + covered by `rules-test/`; `firebase deploy --only
  firestore:rules` is manual and was never run in this environment
  (BLOCKED BY CONFIGURATION since Phase 6). Firestore rule *enforcement*
  is therefore untested.
- **Socket.IO**: location namespace (`join-group`/`leave-group`/
  `location:update`, per-group rooms, no-echo-to-sender, malformed-drop,
  cross-group isolation — 7/7 live checks Sept; re-verified at contract
  level by current server tests) + `/vox` signaling relay; authed sockets
  with refresh on `unauthorized` (`socketService.ts`); `signal:send` on the
  location socket.
- **Node server**: as §6 (Express, `node:20-slim` Dockerfile, compose file;
  request logging added uncommitted in `astar.js`; port via `PORT`, default
  3000). FCM function `onSosCreate` source present, undeployed here (S-22
  notes `sendMulticast` deprecation, N+1 reads, exact-coords-in-notification
  privacy note — all open with the Firestore workstream).
- **Mapbox integration**: app SDK `@rnmapbox/maps@10.1.45` + Directions +
  Geocoding v5 + Static Images; token from `app/.env`. **No token in repo**
  (Sept: 13-byte empty `.env` → 401; S-23: public `pk.` in bundle expected,
  `sk.` download token via Gradle property only). Note a naming mismatch:
  `docs/SETUP_CREDENTIALS.md` says `MAPBOX_ACCESS_TOKEN`, code reads
  `MAPBOX_TOKEN` (S-23) — follow the code. Map tiles + road routing are
  BLOCKED BY CONFIGURATION.

---

## 10. Android / runtime setup

- **Android project**: `app/android/` (Gradle, `MainActivity`, manifests,
  `network_security_config.xml`, backup rules, ProGuard rules, release
  signing config). RN 0.73, Java/Kotlin via Gradle; SDK/NDK are
  machine-local (not in repo).
- **Release signing**: fixed in Oct-6 security pass (S-01) — release uses
  untracked `android/keystore.properties` / `WERIDE_RELEASE_*` props/env;
  any `:app:*Release*` task **fails with a message** if missing
  (`keystore.properties.example` committed). Debug keystore no longer signs
  releases.
- **Permissions** (S-18, post-security-pass manifest): INTERNET,
  FINE/COARSE/BACKGROUND location, RECORD_AUDIO, POST_NOTIFICATIONS,
  FOREGROUND_SERVICE(+_LOCATION), WAKE_LOCK, VIBRATE,
  HIGH_SAMPLING_RATE_SENSORS. Library-merged extras (activity recognition,
  boot-completed, exact alarms, vendor perms) are documented but not yet
  pruned (open, needs merged-manifest inspection after a real build).
- **Sensors**: `react-native-sensors` (accel/gyro 10 Hz) + geolocation-service
  + background-geolocation; `setUpdateIntervalForType` crash + µs/ms unit
  bug fixed (Sept audit C2); sensors `NativeEventEmitter` warnings were open
  as low-priority.
- **Background geolocation**: branching implemented + unit-tested (see §3);
  never observed on hardware; iOS background modes now honestly limited to
  `location` + `remote-notification` (S-14 fix).
- **Mapbox native**: version pinned; download token via Gradle property
  (never in repo); tile render needs the public token (absent).
- **Logging**: Sept fatal `logback ClassCastException` fixed
  (build.gradle + jitpack); per-request server log line added (uncommitted);
  PII-safe logging enforced by regression test (S-09).
- **Metro**: full Android bundle compiled Sept (HTTP 200, 9.19 MB, all
  screens/aliases resolve). Metro running requires `npm install` in `app/`.
- **Emulator**: evaluated infeasible in the Sept container (no
  adb/SDK/Java/KVM) — BLOCKED BY DEVICE, unchanged in this environment.
- **Physical device testing**: none performed here. Environment rules that
  still apply: Android emulator backend = `10.0.2.2` (code default,
  `endpoints.ts:18-20`); iOS simulator = `localhost`; **physical devices
  require `ROUTING_URL`/`SOCKET_URL` set to the dev machine's LAN IP in
  `app/.env`**; USB is for build/debug (`adb`) and is not required by a
  release APK. Release builds additionally fail closed on cleartext
  (network security config + ATS) if URLs are unset (S-24).
- **Dev vs release**: dev tolerates `ALLOW_INSECURE_DEV_AUTH=1` server flag
  + debug network config for `10.0.2.2`; release requires real Firebase
  project + ID-token verifier, HTTPS URLs, signing key, Maps token with
  restricted scopes.

---

## 11. Testing (verified 2026-10-08)

All suites re-ran green on 2026-10-08 in this environment (working tree with
uncommitted changes). Lint/typecheck per package in the same run except where
noted.

| Package | Tests (2026-10-08) | Lint | Typecheck | Runner |
|---|---|---|---|---|
| `app` | **1690/1690** (103 suites) | 0 errors, 14 warnings | clean | ts-jest, `__tests__/` only |
| `modules/tracking` | **114/114** (10 suites) | 0 errors, 31 warnings | clean | ts-jest, `test/**/*.test.ts` |
| `modules/hazard-sos` | **141/141** (6 files) | 0 errors, 14 warnings | **FAILS** — errors in `app/src/store/prefsStore.ts`, `app/src/theme/themeStore.ts` (zustand typing via `@app/*` alias); app's own typecheck is clean | ts-jest |
| `modules/routing-eta` client | **56/56** (8 suites) | 0 errors, 3 warnings | clean | ts-jest |
| `modules/routing-eta` server | **163/163** (19 suites) | n/a (plain JS) | n/a | `node --test` |
| `modules/fl-voice` | **10/10** (2 suites) | 0 errors, 8 warnings | clean | ts-jest |
| `contracts` | 7/7 schemas valid JSON | n/a | n/a | `python json.tool`-style CI loop |
| **Total (jest + node:test)** | **2174 pass, 0 fail** | — | — | — |

Notes and deltas vs the Sept report (473/473 at that time):

- Counts grew because the app was massively expanded in Oct (onboarding,
  garage, road, responsive, security: 136 → 1690 app tests; server 56 →
  163 with auth/security suites; hazard-sos 133 → 141; routing client 34 →
  56; fl-voice 6 → 10). Growth is from new suites, not weakened tests —
  but no independent audit of test *quality* was performed for this
  document; counts are runner-reported.
- `no-console: warn` is the shared ESLint base, so warnings are
  overwhelmingly `console` statements; **0 errors** everywhere lint runs.
- Required order per `AGENTS.md`/CI is **lint → typecheck → test** per
  package; the hazard-sos typecheck failure breaks that order for that
  package in the current tree (regression vs the Sept "clean" report —
  flag for the Black Book as a known issue, not as passing).
- **Regression**: no single "480/480" figure exists in the repo; do not use
  one. Use the table above.
- **Android build / runtime / physical-device / emulator / E2E**: nothing
  re-run here (no SDK/device); see §12 for what was actually exercised and
  when. `docs/security/server.md` + `security-check.sh` + `npm audit`
  triage cover dependency/secret hygiene (S-12: no real secret ever
  committed across tree + 91 revisions).

---

## 12. End-to-end flows actually tested

Only flows with runtime (not just unit-test) evidence are listed, with the
evidence and its date.

1. **Routing E2E (degraded) — LIVE 2026-10-08 (this doc)**:
   server boot (dev-auth flag) → `POST /route` without bearer → 401 →
   bearer + `{}` → 400 → bearer + valid shape → 200 degraded straight-line
   (`distance_km ≈ 50.49`, colon HLC, `alternatives[]`, ETA heuristic
   fallback after sidecar 403) → contract fields present. **Proves**: auth
   gate, validation, degraded pipeline, contract conformance, ETA fallback.
   **Does not prove**: Mapbox road routing, LightGBM prediction.
2. **Socket fanout — LIVE Sept 2026 (Phase 6 log), contract-level since**:
   2 clients → `join-group` → `location:update` fanout intact → no echo →
   malformed dropped → cross-group isolation → `leave-group` stops delivery
   (7/7). Current server tests keep these behaviors covered.
3. **Metro bundle — Sept 2026**: full Android JS bundle HTTP 200 (9.19 MB),
   all Phase 4/5 strings present, all `@*` aliases resolve under Metro's
   own transform. Predates the Oct UI rewrite — a re-run needs Metro + a
   checkout of this tree (not done for this doc).
4. **Auth/session → group flows — unit-test level only** (`authService`,
   `crewService`, `joinCodes`, `SessionBootstrap`, id-token auth suites):
   phone/email sign-in, session restore, crew create/join, join-code crypto
   — mocked Firebase, never against a real project.
5. **Hazard Report → Firestore → Other Rider — NOT runtime-verified**:
   unit/integration-tested with mocks (submit → cluster → subscribe →
   overlay data); no live Firestore round-trip observed.
6. **SOS Send → Persist → Resolve — NOT runtime-verified end-to-end**:
   service/CRDT/queue/sync logic test-covered (incl. offline cold-start,
   resolve-before-create); no live Firestore + FCM delivery observed.
7. **Login → Join Ride → Map → Permission → Live Tracking → Socket →
   Peer → Routing → ETA → UI update — NOT verified as a chain** anywhere;
   each link is unit-tested or (server/socket) live-tested in isolation.
   Claiming this chain works would be fabrication.

---

## 13. Current limitations / known issues

1. **VOX/WebRTC peer voice deferred** — signaling + permissions + PTT UI
   exist; `_onRemoteSdp/_onRemoteIce/_onVoiceActive` are TODO; no peer audio.
2. **Federated learning deferred** — `trainLocal()` returns a zero vector;
   server `/fl/*` is a stub/proxy; only DP masking, round logging, and
   consent gating are real.
3. **Mapbox road routing unverified** — no token; only the degraded
   straight-line fallback has ever executed. Never call it road routing.
4. **LightGBM ETA unverified in situ** — model file + sidecar source exist;
   live requests fall back to the heuristic. No production model trained on
   real data (synthetic 500-row model only).
5. **No device/emulator execution** — map render, GPS fixes, IMU streams,
   background tracking, permission prompts, sheet layouts, crash detection
   thresholds: all unobserved on hardware.
6. **Firestore rules undeployed/unenforced** — static review + `rules-test/`
   only; `firebase deploy` manual; seed test account (`teamdsy@weride.app`)
   password hardcoded (S-13).
7. **Demo-data remnants (explicit)**: family circle = demo data (TODO:
   contacts); music widget = labeled placeholder; HISTORY "—" stats
   intentional; test/seed/screenshot fixtures legitimately contain fiction.
   Production `app/src` is gate-clean (verified 2026-10-08).
8. **Auth/session**: session restore is implemented (`onAuthStateChanged`)
   but only mock-tested; phone-auth abuse controls (App Check, SMS quotas)
   are open items (S-26).
9. **UI warnings**: lint shows 0 errors but dozens of `no-console` warnings;
   sensor `NativeEventEmitter` warnings were open low-priority; iOS
   `NSAllowsLocalNetworking` release concern (S-15) and template Xcode
   project state (bundle id, entitlements, FCM on iOS — S-16) are open.
10. **EKF/IMU model limits**: tilt-only attitude (no magnetometer, no bias
    estimation), ±5 m/s² clamp, provisional Q/R, hardcoded 40 km/h ETA
    speed — none tuned on device logs.
11. **Working-tree breakage**: `modules/hazard-sos` typecheck fails on app
    store/theme files (see §11); 48 files uncommitted on top of `287306e`
    (UI polish, typography, plan utils, CI gate, server log line); a deleted
    `weride-e2e-demo (2).html` is also uncommitted. Merge needs typecheck
    fix + review of the diff.
12. **Server advisories**: `proxy-addr`/`engine.io` (S-21) unfixed; join-code
    `Math.random` in three non-app generators (S-08); tracking EKF store
    plaintext (S-07, low); FCM function review items (S-22).
13. **Stale docs in repo**: `modules/routing-eta/README.md` D-16
    (Google-vs-Mapbox), `PHASE_4_COMPLETE.md` (84 tests, drop-after-retries),
    Sept test counts (473/473) — all superseded by current code/runs; the
    Black Book must not quote them as current.

---

## 14. Feature status table

Evidence-backed only. "Runtime" = executed outside jest/node:test (live
server, bundle, device) or explicitly marked test-only.

| Feature | Implementation | Runtime verified | Current status | Notes |
|---|---|---|---|---|
| Login (phone OTP + email) | Yes | Test-only (mocked Firebase) | IMPLEMENTED BUT NOT RUNTIME VERIFIED | `authService.ts`; no Firebase project in env |
| Session restore | Yes | Test-only | IMPLEMENTED BUT NOT RUNTIME VERIFIED | `SessionBootstrap` |
| Live tracking pipeline | Yes | Test-only | IMPLEMENTED + PARTIALLY VERIFIED | 114/114; no on-device GPS/IMU |
| Anti-spoofing (NIS + N=3/M=5) | Yes | Test-only | IMPLEMENTED + PARTIALLY VERIFIED | χ²(2) 5.99; teleport/recovery tests |
| Background tracking | Branching only | No | PARTIALLY IMPLEMENTED | Unit-tested branch; never on hardware |
| Peer riders / markers / stale expiry | Yes | Test-only | IMPLEMENTED BUT NOT RUNTIME VERIFIED | Real-initials markers Oct-6 |
| Hazard reporting | Yes | Test-only | IMPLEMENTED + PARTIALLY VERIFIED | `{report,queued}`; 141/141 suite |
| DBSCAN clustering | Yes | Test-only | IMPLEMENTED + PARTIALLY VERIFIED | eps=30, minSamples=2, client authority |
| Offline queue + sync | Yes | Test-only (incl. cold-start) | IMPLEMENTED + PARTIALLY VERIFIED | Never drops; group-scoped merge |
| SOS send/resolve/offline | Yes | Test-only | IMPLEMENTED + PARTIALLY VERIFIED | OR-Set tombstones; FCM src only |
| Crash detection | Yes | Test-only | PARTIALLY IMPLEMENTED | Thresholds not validated on real data |
| Routing (degraded) | Yes | **Yes 2026-10-08** | IMPLEMENTED + VERIFIED (degraded mode) | 200 + contract fields, live |
| Routing (Mapbox road) | Yes | No (no token) | IMPLEMENTED BUT NOT RUNTIME VERIFIED | Code path only |
| Safety-weighted A* (OSM) | Unit-only | No | DEFERRED | A* real but not live path |
| Safety score / hazard ranking | Yes | Partial (live on fallback line) | IMPLEMENTED + PARTIALLY VERIFIED | Tiers 0.7/0.4 |
| ETA heuristic fallback | Yes | **Yes 2026-10-08** | IMPLEMENTED + VERIFIED | Observed after sidecar 403 |
| ETA LightGBM sidecar | Model + code | No (sidecar not running) | IMPLEMENTED BUT NOT RUNTIME VERIFIED | Synthetic-data model only |
| Route rendering / overlays | Yes | No (no device) | IMPLEMENTED BUT NOT RUNTIME VERIFIED | Metro bundle compiled (Sept) |
| App UI (garage model) | Yes | No (no device) | IMPLEMENTED BUT NOT RUNTIME VERIFIED | 1690/1690; screenshots in browser only |
| Old six-tab UI | Removed | n/a | NOT IMPLEMENTED (retired) | Commit `f8b6931`; do not document as current |
| Voice/WebRTC peer calls | Stubs | No | DEFERRED | TODO handlers; foreground-only |
| Federated learning | Stub + DP/gating | No | DEFERRED | Zero-vector trainer |
| Firebase Auth/Firestore wiring | Yes | No (no project) | IMPLEMENTED BUT NOT RUNTIME VERIFIED | Rules static-only, undeployed |
| FCM SOS push | Function source | No | PARTIALLY IMPLEMENTED | Undeployed; review items open |
| ID-token server auth | Yes | **Yes 2026-10-08** | IMPLEMENTED + VERIFIED | 401/400/200 observed |
| Android manifest/perms/signing | Yes | No (no build here) | IMPLEMENTED BUT NOT RUNTIME VERIFIED | Release signing enforced in config |
| Responsive system | Yes | Browser-harness only | IMPLEMENTED + PARTIALLY VERIFIED | 12-device matrix, not a device |
| Demo-fiction gate | Yes | **Yes 2026-10-08** | IMPLEMENTED + VERIFIED | `scan-demo-data.sh` clean, CI-wired |

---

## 15. Development history (evidence-based)

- **Spec & layout**: `WeRide_Project_Spec.md` (+ mirrored copy
  `docs/Development/WeRide_Project_Spec.md`) froze stack (RN TS, Zustand,
  `@rnmapbox/maps`-only, MMKV, Node, Firestore/Auth/FCM, WebRTC ≤8, Socket.io
  `/vox`) and the 4-person split; `contracts/` froze 6 wire contracts
  (+1 internal `hazard_report.json`); `contracts/README.md` requires all-4
  review for changes. Per-person plans: `docs/Development/Person_{A,B,C,D}_*.md`;
  early phase tasks: `docs/P1Planning/`; Person-B phase plan:
  `docs/Person_B_Docs/`.
- **Person A (tracking)**: EKF + `SpoofDetector` + `SensorStream` +
  `TrackingService` + `LocationPublisher` + HLC/attitude/mock producer;
  `docs/IMPLEMENTATION/PHASE1_PERSON_A.md` (2026-09-26): shared colon HLC,
  exact-contract publisher, socket rooms, `demo-group` removal; 114/114.
- **Person B (hazard/SOS)**: HLC + DBSCAN + OR-Set + queues + syncWorker +
  services + UI sheets/buttons; `PHASE2_PERSON_B.md` (2026-09-26): queued-vs-sent,
  HLC parse fix, rules fix for `groups/reports`, mounted report UI +
  `SyncBootstrap`; 133/133 at the time (141 now).
- **Person C (routing/ETA)**: Option A locked (Mapbox + hazard
  post-processing); km-vs-meters A* fix, `geo.js`/`mapbox_directions.js`,
  Option-A `handleRoute`, ETA env URL, Dockerfiles; `PHASE3_PERSON_C.md`
  (2026-09-26); LightGBM training docs + 145 KB model.
- **UI/UX (Phase 4)**: P0 fonts (7 TTFs, both platforms) + 11 P1 + 6 P2
  demo deltas; 3 tests rewritten to the fixed behavior (documented);
  `PHASE4_UIUX.md`. Then **Oct-6 rewrite wave** (git log): crews/invite/QR,
  ride planning, road screens + lifecycle, log/recap/recorder, me/profile/
  privacy, SOS/crash, shell toasts, **retire old six-tab app**, screenshots
  harness, parity polish (real rider initials, masked numbers), **security
  pass** (ID-token auth, hardened rules+server, encrypted storage, release
  signing, responsive polish), **responsive device-matrix** with measured
  results. App tests grew 136 → 1690 in this period.
- **Integration (Phase 5)**: 5 flows statically traced, contracts match, no
  new seam bugs; `PHASE5_INTEGRATION.md`.
- **E2E (Phase 6, 2026-09-26)**: server 9/9 + socket 7/7 + Metro PASS;
  device/config BLOCKED recorded in `PHASE6_E2E.md`; totals 473/473 then.
- **Security & responsive (Oct-6)**: `docs/SECURITY.md` (S-01…S-26 with
  fixed/mitigated/open), `docs/security/server.md`,
  `docs/security/firestore.md`, `scripts/security-check.sh`,
  `docs/RESPONSIVE.md`, `scan-demo-data.sh` + CI gate, seed for `teamdsy`
  account (`dceff01`), `docs/SETUP_CREDENTIALS.md` for the missing
  Firebase/Mapbox/URL config.
- **Current (2026-10-08)**: HEAD `287306e`; 48 uncommitted files (UI polish,
  CI gate addition, server log line, deleted stale e2e HTML); test totals
  re-verified at 2174 pass / 0 fail with the one hazard-sos typecheck
  regression noted.

---

## 16. Team contributions

- **Person A — Live Tracking & Anti-Spoofing**: owns `modules/tracking/`
  (EKF, attitude, sensor stream, tracking service, publisher, spoof
  detector, mock producer, demo). State verified: complete + 114/114
  passing; device behavior outstanding. (`docs/Development/Person_A_Tracking_AntiSpoofing.md`)
- **Person B — Hazard Detection / SOS**: owns `modules/hazard-sos/` (HLC,
  DBSCAN, OR-Set, queues, sync worker, hazard/SOS services, report sheet,
  SOS button) + FCM function co-ownership. State verified: complete +
  141/141 passing; client-side clustering authoritative by decision;
  Firestore/FCM runtime outstanding. (`docs/Development/Person_B_Hazard_SOS.md`)
- **Person C — Routing / ETA**: owns `modules/routing-eta/` client +
  `server/` (route API, Mapbox layer, degraded fallback, A*/penalty/score
  libs, ETA model + sidecar + training scripts, FL proxy stub, VOX
  signaling) + Docker. State verified: degraded path + auth live-verified
  2026-10-08; Mapbox/LightGBM paths code-complete but unrunnable here;
  OSM A* deferred. (`docs/Development/Person_C_Routing_ETA.md`)
- **Person D — Voice / Federated Learning**: owns `modules/fl-voice/`
  (VOX signaling client, VAD, PTT, mic permission, FedProx client, DP
  masking, round logger, indicators). State verified: **peer voice and FL
  training are deferred** — 10/10 tests cover DP/VAD/auth/gating only; do
  not credit completed calls or on-device learning.
  (`docs/Development/Person_D_FL_VOX.md`)

---

## 17. Uncertainties / things that could not be verified

1. Whether the full 1690-test app suite passes on a clean checkout — it was
   run in a working tree with 48 uncommitted files; `node_modules` were
   pre-installed (install freshness not checked).
2. The root cause of the `modules/hazard-sos` typecheck failure (zustand
   `create` signature mismatch surfacing only through that package's
   `tsconfig` type resolution). Symptom is certain; mechanism was not
   root-caused — inspect `tsc --traceResolution` before claiming a fix.
3. Whether the Sept-observed Metro bundle / emulator install-login results
   still hold after the Oct UI rewrite — predates it; needs re-running.
4. Whether Firestore rules as written enforce the intended policy — needs
   `firebase emulators:start` + `rules-test/` run, not done here.
5. Whether `eta_model.txt` metrics (RMSE 4.07 / MAE 3.04) reproduce — taken
   from repo docs, training was not re-run.
6. Physical-device behavior of any kind (GPS accuracy, IMU rates, battery,
   background kills, permission dialogs, Mapbox render, FCM delivery).
7. The exact historical authorship of each Oct-6 commit beyond the
   one-line messages (no per-author verification attempted).

---

*End of status document. No secrets, tokens, keys, or credentials are
contained in this file. Factual corrections welcome — cite the file or run.*
