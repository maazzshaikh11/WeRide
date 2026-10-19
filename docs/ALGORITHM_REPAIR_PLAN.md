# WeRide — Algorithm Repair Plan (Phase Two)

**Companion to:** `docs/ALGORITHM_IMPLEMENTATION_AUDIT.md` (2026-10-10, HEAD `287306e` + working tree).
**Principle:** smallest safe fix per phase; no algorithm swapped for a "better" one without evidence; no fabrication of results; every phase ends with lint → typecheck → test in the touched packages and an honest record.

Order rationale: safety-critical behavior first (Objective 1 is the demo headline and is currently bypassed), then misleading outputs (ETA), then data-quality/sync risks, then privacy honesty, then dead-code cleanup. Objective 5b (voice) stays documented-as-deferred unless explicitly re-scoped, because finishing real WebRTC audio + a validated noise filter is an architecture task, not a repair.

---

## P1 — Restore the sensor-fusion / anti-spoofing production path (Objective 1)

**Root cause:** explicit bypass switch and placeholder metadata on the wire.
**Evidence:** `app/src/screens/map/MapScreen.tsx:102,201,222` (`USE_RAW_GPS = true`; EKF starts at `{0,0}`); `modules/tracking/src/trackingService.ts:162-188` (raw mode skips predict, publishes `spoofFlag:false, nisScore:0`); `contracts/verified_location.json` says `spoof_flag` should reflect NIS threshold.
**Expected behavior:** app publishes the fused EKF estimate; `spoof_flag`/`nis_score`/`accuracy_m` come from the EKF/spoof detector; spoofed fixes are rejected from state while remaining visible as flagged; degraded modes (no fix, permission denied) are explicit.
**Changes:**
1. `MapScreen.tsx`: set `USE_RAW_GPS = false`; construct EKF from `loadEkfState()` (fallback to initial params when absent/corrupt).
2. `trackingService.ts`: keep raw mode only as an explicit degraded fallback (auto-enter when no fix for N ticks), and in raw mode publish **real** values (`spoofFlag:false` only when it is genuinely "no anomaly computed" — label the publish path with a degraded reason so the UI does not show trusted data).
3. Fix iOS accelerometer units in `sensorStream.ts`/`attitude.ts` (convert g → m/s² on iOS, mirroring `CrashWatcher.tsx:18-19`).
4. Rider marker: ensure flagged state + NIS display read from published fields (already wired downstream; verify).
**Files:** `app/src/screens/map/MapScreen.tsx`, `modules/tracking/src/{trackingService,sensorStream,attitude,ekfStore}.ts`.
**Dependencies:** none external; behavior change is on-device only.
**Risks:** fused estimate could show a slightly different own-position than the hardware dot (borrowed pace smoothing); raw-fallback threshold needs tuning; iOS unit conversion affects crash watcher if shared helper — keep changes local to tracking and reuse one converter.
**Tests required:** trackingService fused-path test (predict runs, real NIS/spoof published); raw-fallback entry/exit; ekfStore restore honored in service construction; sensorStream iOS unit conversion; MapScreen wiring test with `@tracking/*` partially unmocked (integration-style: assert service constructed with `rawGps:false` and state-load consulted).
**Acceptance criteria:** published `verified_location` in fused mode contains computed NIS/spoof values (no literals); jacobi/spoof tests still green; new tests green; app typecheck/lint clean.
**Rollback:** single-commit revert; `USE_RAW_GPS` remains a documented dev switch.

### P1 status — IMPLEMENTED, unit/integration VERIFIED (2026-10-10)

**Status: COMPLETE at code + unit/integration level. Physical-device behavior remains unverified (no device available) — see limitations.**

What changed:

- `app/src/screens/map/MapScreen.tsx`: `USE_RAW_GPS = false` (EKF path is the default); EKF now resumes from `loadEkfState()` inside a try/catch (safe cold-start on missing/corrupt/stale state); `SensorStream` receives `accelUnitScale(Platform.OS)`.
- `modules/tracking/src/trackingService.ts`: raw mode no longer publishes placeholder anti-spoof metadata — `spoofFlag`/`nisScore` always come from the EKF update; added `imuDegraded` (true after 5 consecutive ticks with no IMU sample) without fabricating a zero measurement.
- `modules/tracking/src/sensorStream.ts` + new `accelUnits.ts`: platform accelerometer scale applied before the attitude filter/accumulators. Units verified from library native source (`react-native-sensors@7.3.6`: iOS `CMMotionManager` → g; Android `SensorEvent.values` → m/s²), not assumed.
- `modules/tracking/src/ekfStore.ts` (+ optional `savedAtMs` on `EkfState`): `loadEkfState()` now rejects non-finite scalars, malformed `P` (not 16 finite values), out-of-range coordinates, the `(0,0)` no-fix sentinel, and states older than `EKF_STATE_MAX_AGE_MS` (5 min); it never throws.
- Tests: replaced the test that asserted hardcoded `spoofFlag:false/nisScore:0`; added real-metadata, fusion-degradation, EKF-restore-validation (corrupt/stale/sentinel), and iOS/Android unit tests; app MapScreen test now asserts `rawGps:false` and a finite accel scale.

Verification actually run:

- `modules/tracking` — `npx jest`: **131/131 tests, 11 suites pass**. `npm run lint`: 0 errors (31 pre-existing `no-console` warnings). `npm run typecheck`: clean.
- `app` — `npx jest mapScreen|liveScreen|liveFlow|ownLocationPublisher`: **all pass**. Full `npx jest`: **1700/1701 pass**; the single failure is `security.test.ts` on `app/android/.../network_security_config.xml`, a **pre-existing uncommitted user change** (a `domain-config cleartextTrafficPermitted="true"` LAN-test exception) unrelated to P1 and left untouched. `npm run typecheck`: clean; `npm run lint`: 0 errors (14 pre-existing warnings).
- `git diff --check`: clean. Secret scan of the P1 diff: no secrets (one pre-existing test placeholder `'pk.x'`).

P1 acceptance criteria — all met (code/unit level):

1. Production path uses the EKF when prerequisites exist — YES (`rawGps:false`; app test asserts it). Residual: on-device run not observed.
2. Published NIS/spoof come from real pipeline results — YES (both fused and raw modes now read the EKF; tests assert).
3. Persisted state restored or safely rejected — YES (validation + try/catch; tests).
4. Missing/stale sensor data handled without fabrication — YES (null IMU → no predict; `imuDegraded`; tests).
5. Platform units verified and correct — YES at source level (library native code) + applied + tested. Residual: device confirmation pending.
6. Tests no longer bless the raw-GPS bypass — YES (placeholder assertion removed).
7. Unrelated behavior preserved — YES (tracking + app suites green except the pre-existing unrelated failure).

Limitations / human-review items:

- **Physical iOS/Android device verification is still missing**: whether the EKF actually converges smoothly on real GPS/IMU, whether the iOS g→m/s² conversion is correct at runtime (confirmed from library source only), background-tracking behavior, and permission dialogs are all unverified on hardware.
- The iOS conversion is single-sourced in `accelUnits.ts`, but `app/src/overlays/CrashWatcher.tsx:18` still has its own inline `accelScale()`; they agree (both `9.80665`/`9.81`) but are duplicated. Left untouched to keep P1 scoped; flag for P8 cleanup.
- `USE_RAW_GPS` remains as an explicit debug switch; it now still reports real anti-spoof metadata.

### P1 device verification (Android, Realme RMX2156, Android 12) — 2026-10-10

A real device was connected and the debug build was exercised through Metro (`adb reverse tcp:8081`) with the fused path active (`raw=false`).

**Second defect found and fixed on-device.** With `USE_RAW_GPS=false`, the live fused output was garbage:

```
P1VERIFY ... spd=1608.99 hdg=-924.9 nis=5336414.752 spoof=false acc=194.8 raw=false
P1VERIFY ... spd=1267.93 hdg=-999.4 nis=130640.869 spoof=false acc=166.5 raw=false
```

Root cause: the EKF was **constructed at the `(0,0)` sentinel**, so the first real fix (~19°, 72° — thousands of km away) was a colossal innovation; the state/covariance diverged (speed ≈ 1.6 km/s, unwrapped heading, NIS ≈ 5×10⁶) and the spoof detector never armed. Unit tests missed this because the mocked `TrackingService` never used a real EKF and the real-EKF tests never started at `(0,0)` with a far-away first fix.

Fix: added `Ekf.initialize(lat, lng, heading?)` (positions the filter, resets covariance/NIS/detector, normalises heading) and `TrackingService` now calls it on the **first** fix (via `ekfInitialized`), applying later fixes as updates; `MapScreen` passes `ekfInitialized = restored != null`.

**Post-fix device output (same phone, live map):**

```
P1VERIFY lat=19.152728 lng=72.834452 spd=0.00 hdg=319.8 nis=0.000 spoof=false acc=95.7 raw=false
P1VERIFY lat=19.152729 lng=72.834452 spd=0.00 hdg=325.0 nis=0.000 spoof=false acc=130.1 raw=false
```

Stable position at the rider's real coordinates, speed 0 while stationary, heading normalised/converging, NIS ≈ 0, spoof false, IMU flowing (`imuDegraded=false`). The map rendered with the EKF path and did not crash. The temporary verification logging was removed afterward.

Also confirmed on device: the **"OFFLINE / network request failed"** banner is environmental, **not** a P1 or app regression. The device reaches the locally-started backend (server log: `[auth] rejected POST /route: invalid token`) but the dev server rejects the app's real Firebase ID token because no Firebase Admin credentials are configured locally. Connectivity is fine; routing is unauthenticated in this setup.

Remaining device gap: the **iOS** g→m/s² path still cannot be exercised (no iPhone here) — source-verified only. Smoothness/accuracy of the fused estimate during real motion (walking/riding) was not measured; only stationary + the divergence bug were observed.



## P2 — ETA honesty + sidecar reachability (Objective 3)

**Root cause:** port mismatch (`ETA_SIDECAR_URL`:5001 vs sidecar:5000), no auto-start, Mapbox `durationS` discarded, model synthetic.
**Changes:**
1. Align ports (make 5000 default both sides; correct `server/.env` guidance; docker-compose already maps 5000 — verify).
2. `astar.js`: use Mapbox `durationS` as the primary ETA when present (divide by 60), falling back to model, then heuristic; mark response with an `eta_source` hint internally (log only; contract unchanged).
3. Keep heuristic clearly labeled as fallback in logs and docs; README/status updated to say "single LightGBM; no ensemble".
4. Add a test harness that starts the sidecar (`python training/sidecar.py` if available) and asserts `/predict` path; otherwise assert fallback deterministically.
**Files:** `modules/routing-eta/server/{eta_model.js,astar.js,.env}`, `server/test/*`, docs.
**Acceptance:** live `/route` with sidecar up returns model ETA (log line proves source); with sidecar down returns heuristic (existing behavior); response contract unchanged.
**Risks:** sidecar availability in CI — tests must skip gracefully when Python/LightGBM absent.

### P2 status — IMPLEMENTED, unit/integration/live-local VERIFIED (2026-10-10)

**Status: COMPLETE.** One acceptance sub-item — a model trained on **real** data — remains out of scope (the shipped model is synthetic) and is documented, not hidden. P2 was not marked complete by fabricating anything.

Confirmed root cause (evidence):

- **Port mismatch is real, and 5000 is unusable on macOS.** `ControlCenter` (AirPlay Receiver) owns TCP `:5000` (`lsof -iTCP:5000`), while `server/.env` pointed the Node server at `:5001` and both `eta_model.js` and `sidecar.py` defaulted to `:5000`. Result: the server never reached the sidecar → every ETA was the heuristic.
- **Mapbox `durationS` was discarded.** `mapbox_directions.js` parsed `r.duration`, but `handleRoute` only ever called the ETA model, so the real road time never reached the response.
- **Test-isolation regression (from P1's real-device setup):** the Firebase credentials added to `server/.env` were loaded by the boot-level `startup.test.js` (which spawns `node index.js` with a minimal env), so 3 "refuses to start" attack tests failed. Fixed with an explicit `WERIDE_NO_DOTENV=1` bypass used by those tests.

Files changed and why:

- `server/eta_model.js` — new `predictEtaWithSource(features) → { eta, source: 'model'|'heuristic' }`; `predictEta` kept as a number-returning wrapper; default sidecar URL unified to `http://127.0.0.1:5001`; response validation (finite, >0, ≤120 min for <100 km) preserved and now always reports the correct source.
- `server/astar.js` — new `resolveEta(mapboxDurationMin, etaResult)`: **Mapbox road duration is the canonical `eta_minutes`; the model is the fallback when Mapbox is absent; the heuristic is last.** Sources are never combined/averaged. Adds additive response fields `eta_source`, `road_duration_min` (Mapbox), `ml_eta_minutes` (model) — the frozen 6-field contract is unchanged (`validateRouteResponse` ignores extras, as it already did for `alternatives`/`turn_steps`). Alternatives carry their own `durationS`/`eta_source`.
- `server/training/sidecar.py` — dev default port `5000 → 5001` (with the macOS rationale documented); still overridable via `PORT`.
- `server/index.js` — `loadLocalEnv()` now skips when `WERIDE_NO_DOTENV=1` (so boot tests control the environment).
- `server/test/startup.test.js` — pass `WERIDE_NO_DOTENV=1` in the spawned env.
- `server/test/eta_sidecar.test.js` (new) — genuine integration: a real local HTTP server speaks `/predict`; asserts model round-trip, feature pass-through, and every fallback path (malformed/non-finite/out-of-range/500/refused); and `handleRoute` provenance (Mapbox duration preserved & not replaced; degraded→model; degraded+down→heuristic; missing Mapbox duration stays honest).
- `app/src/models/routeResponse.ts` — additive, optional `eta_source` / `road_duration_min` / `ml_eta_minutes` on the response and alternatives, parsed from JSON so the client can distinguish the three sources.

Configuration / startup (one consistent contract, dev port 5001 both sides):

```
# one-time (already done here): python3.12 -m venv training/.venv && .venv/bin/pip install -r training/requirements.txt
cd modules/routing-eta/server
training/.venv/bin/python training/sidecar.py     # ETA sidecar  -> 127.0.0.1:5001
node index.js                                     # Node server  -> :3000 (reads ETA_SIDECAR_URL from .env)
```
Both sides honour overrides: `ETA_SIDECAR_URL` (Node) and `PORT` (sidecar).

Genuine model inference — VERIFIED (live local service):

- `GET /health` → `{status: ok}`; sidecar log `✓ Model loaded` from `eta_model.txt` (LightGBM 4.7.0).
- `POST :5001/predict {distance_km:10,turn_count:5,...}` → `{"eta":21.43}` (real booster output).
- `POST :3000/route` (Pune→Lonavala, live): `eta_minutes=99.18, eta_source='mapbox', road_duration_min=99.18, ml_eta_minutes=89.27` — the model genuinely ran and its value is kept separate from the Mapbox road duration.

How Mapbox duration is handled now: parsed (`durationS`) → minutes at the boundary (`durationS/60`) → chosen as `eta_minutes` with `eta_source='mapbox'`, exposed as `road_duration_min`. It is never replaced by the synthetic model and never silently discarded.

How fallback is identified: `eta_source` is always present (`'mapbox' | 'model' | 'heuristic'`); `ml_eta_minutes` appears only on a genuine model hit; the server log line ends with `eta_source=<...>`; every failure warns explicitly (`ETA sidecar error/timeout/…, using fallback heuristic`). Model output is never reported as successful when it was a fallback.

Tests / checks actually run:

- `modules/routing-eta/server` → `npm test`: **173/173 pass** (19→20 suites; +8 new; the 3 startup regressions fixed). `node --check` clean on the changed JS.
- `modules/routing-eta` (client) → `npx jest`: **56/56 pass**; `npm run typecheck`: clean.
- `app` → `npx jest` (full): **1700/1701** (the single failure is the pre-existing `security.test.ts` Android-XML issue, unrelated); targeted route suites 81/81; `npm run typecheck`: clean; `npm run lint`: 0 errors.
- `git diff --check`: clean. Secret scan of the P2 diff: none.

Remaining limitations:

- **The shipped model is still trained on synthetic data** whose targets are the same formula as the heuristic (`generate_synthetic_data.py:compute_synthetic_eta`). So its ETAs approximate the heuristic; it is **not** an accuracy improvement over real road time and there is **still no ensemble** (single `LGBMRegressor`). Real data must not be claimed.
- Mapbox duration requires a valid token and network; in degraded (no-token) mode the ETA is the model/heuristic and `road_duration_min` is absent — never fabricated.
- CI does not run Python/LightGBM; the integration test uses a local HTTP stand-in so it stays deterministic without Python. The real sidecar was verified manually here.
- Latency: the model is attempted on every route; when the sidecar is down this costs the 2 s timeout (pre-existing). With the sidecar up it is negligible.

P2 acceptance criteria — status:

1. Sidecar configuration/startup verified & consistent — **MET** (5001 both sides; live-verified).
2. Genuine model inference verified — **MET** (live `/predict` + live `/route` with `ml_eta_minutes`); blocker for a *real-data* model documented.
3. Mapbox road duration preserved & handled correctly — **MET**.
4. Model prediction and heuristic fallback distinguishable — **MET** (`eta_source`, `ml_eta_minutes`, logs).
5. Sidecar/model failure handled safely & observably — **MET** (never throws; source='heuristic'; warnings).
6. Tests/checks with recorded results — **MET** (above).
7. Existing routing safety behavior & unrelated functionality preserved — **MET** (safety scoring, contract validation, alternatives/hazards unchanged; suites green).

### P2 follow-up — real-data retrain + model-first ETA (owner request, 2026-10-10)

Owner asked to train the model on **real** data so it is genuinely useful and is not simply overridden by Mapbox.

**Dataset — real observed travel times.** Downloaded from the City of Chicago open-data portal (Socrata, no key): *Taxi Trips (2024–)*, resource `94nw-re7c`. `build_chicago_eta_dataset.py` self-downloads 9 months (Jan–Sep 2026, `$order=trip_id` for spread) and keeps rows with **real metered `trip_seconds`** and **`trip_miles`** → 54,000 rows spanning 273 days, all 24 hours, all 7 weekdays. Features are the model's exact 6-field contract; `eta_minutes = trip_seconds/60`, `distance_km = trip_miles×1.609`, `hour_of_day`/`day_of_week` from the timestamp (day_of_week uses the JS `getDay()` convention to match inference). `turn_count`, `hazard_count`, `avg_speed_limit` have **no real source in this dataset** and are constants (the model cannot split on a constant, so it ignores them) — documented, not faked.

**Honest evaluation** (`train_real_eta.py`, 70/15/15, LightGBM 300 trees; see `real_eta_metrics.json`). On the held-out test set (8,073 real trips):

| source | RMSE (min) | MAE (min) | R² | median abs % err |
|---|---|---|---|---|
| **model (real data)** | **7.93** | **4.72** | **0.74** | **18.6%** |
| heuristic (server fallback) | 11.11 | 8.11 | 0.48 | 51.6% |
| distance-only baseline | 11.16 | 8.17 | 0.48 | 52.4% |

The real-data model is ~42% better on MAE and lifts R² from 0.48→0.74 **versus the heuristic, in-distribution**. It is a single LightGBM (still no ensemble).

**Model-first ETA (owner request).** `resolveEta(..., priority)` now honours `ETA_PRIORITY` (default `'model'`): the model drives `eta_minutes`; Mapbox's road duration is **still preserved** as `road_duration_min` and the model value as `ml_eta_minutes`, so nothing is hidden. With `ETA_PRIORITY=mapbox` the previous Mapbox-canonical behavior returns (and Mapbox is still the fallback whenever the model is unavailable). Live-verified: `POST /route` → `eta_minutes=53.28, eta_source='model', road_duration_min=99.18, ml_eta_minutes=53.28`.

**Limits (must not be overstated).** Evaluation is **in-distribution on Chicago data, not the app's region (India)**; the model extrapolates city speeds and can under-predict on long/highway routes, where Mapbox's live traffic may be more accurate — hence the `ETA_PRIORITY=mapbox` switch. The model is not an ensemble and no cross-region accuracy is claimed.

**Files:** `training/{build_chicago_eta_dataset.py,train_real_eta.py}` (new), `training/requirements.txt` (+scikit-learn), `training/real_routes_df.csv` (real training set), `training/eta_model.txt` (retrained; previous model kept as `eta_model_synthetic_backup.txt`), `training/real_eta_metrics.json`, `server/astar.js` (`resolveEta` priority + `ETA_PRIORITY`), `server/test/eta_sidecar.test.js` (priority tests).

**Tests:** `modules/routing-eta/server` → `npm test`: **175/175 pass**. Live: sidecar loaded the new `eta_model.txt` (`✓ Model loaded`), `/predict` and `/route` verified.


## P3 — Hazard clustering robustness (Objective 5a / Objective 2-hazards)

**Root cause:** client-side read-modify-write with no transaction; clustering only fires on manual events.
**Changes:**
1. Wrap cluster match/create in a Firestore transaction keyed by an approximate-geo `cluster_key` (grid id) so concurrent reporters converge on one cluster doc instead of duplicating.
2. Call `triggerClustering` from the `SyncBootstrap` cold-start flush after `syncHazardReports` (offline-queued reports get clustered on reconnect) — one-line hardening, low risk.
3. Keep DBSCAN algorithm and params unchanged (30 m/2); document the noise→singleton policy.
**Files:** `modules/hazard-sos/src/services/hazardService.ts`, `app/src/App.tsx`, tests.
**Acceptance:** concurrent clustering simulation (two clients, same mock) produces one cluster; offline-cold-start test now includes clustering; DBSCAN tests unchanged and green.

## P4 — RouteOverlay hazard-recalc destination bug (Objective 3 client)

**Root cause:** `latestRef.current.destination` stores plan-draft destination, not the live ride destination.
**Change:** store `liveDestination ?? destination` in `latestRef` and use it in the hazard callback (same guard).
**Files:** `app/src/screens/map/overlays/RouteOverlay.tsx`; test with a destination that differs between plan-draft and ride.
**Acceptance:** hazard-triggered recalc always targets the live ride destination; existing reroute tests green.

## P5 — SOS sync semantics hardening (Objective 2)

**Changes:**
1. `syncSosEvents`/`mergeSosOnSync` create path: use a conditional create (do not overwrite `resolved:false` over an existing doc; if doc exists with `resolved:true`, also pull the tombstone locally — converge, not clobber).
2. Wire `hlc.receive()` on remote `created_at_hlc` during merge so clocks actually converge (cheap, testable).
3. Keep tag reconstruction + FIFO order; add a test for "resolve lands on server before a retried create".
**Files:** `modules/hazard-sos/src/crdt/{syncWorker,../hlc/hlc}.ts`; tests.
**Acceptance:** new concurrency tests green; existing 141 green; offline cold-start still zero-loss.

## P6 — Voice/VAD: make the data path real for the parts already claimed, and label the rest

**Root cause:** VAD never fed; peer audio stubs; filter TODO.
**Scope decision (honest baseline):** implement VAD plumbing **within the local device only** (tap the local mic stream frames → `Vad.processFrame` → `voice_active` broadcast via existing `/vox` relay + UI indicator) as an independently verifiable milestone, and implement the one-pole high-pass filter (small, well-defined). Peer-to-peer audio transport (SDP answer/ICE/track playback) is a larger architecture task — remains explicitly DEFERRED in docs/UI unless separately re-scoped; UI copy already says "peer audio relay is TODO" and stays honest.
**Files:** `modules/fl-voice/src/vox/{vad,voxClient}.ts`, `app/src/hooks/useVoiceChannel.ts` (indicator only), tests with synthetic frames including wind-like low-frequency noise to exercise the filter.
**Acceptance:** frame-driven test proves VAD triggers/releases with hold/release timings; filter attenuates <85 Hz by design; `voice_active` reaches the server relay in unit test; UI shows the speaking state locally. No claim of peer audio anywhere.

## P7 — Federated learning: honest minimal-round OR explicit deferral (Objective 4)

**Decision required from the team before code (per §8 of the brief: architecture-level change):**
- **Option A (minimal real round):** define a tiny, meaningful on-device task that needs no ML framework — e.g., a 10-parameter linear ETA-correction model trained by a few SGD steps on locally buffered (speed,distance,hour) features in `fl_data` (which must first GET a collector wired from actual ride telemetry), then real server-side FedAvg aggregation (weighted mean of submitted deltas by sample_count) in `fl_proxy.js` plus round persistence. DP masking stays as-is. This makes the end-to-end claim true with a defensible, small scope.
- **Option B (defer honestly):** keep stub, but fix production honesty: stop copying "Learns from your rides" copy into a working-voice on the Privacy screen, keep the consent gate (already real), and state the deferral in the final report.
Recommendation: **A**, because the research gap is privacy (no raw telemetry leaves the device) and a small real round proves exactly that; total work is a few files + tests. Neither option invents accuracy claims or an "ensemble".
**Acceptance (A):** a scripted 3-client simulation (node test) does fetch→train→submit→aggregate→global-round-trip with converging global weights local_loss/sample_count are real numbers; a privacy check test asserts the wire payload contains only `fl_model_update` fields.

## P8 — Dead code, documentation, and repo hygiene

Remove/retire (with git history as the archive): `.backup` files, legacy DBSCAN variants (`HazardReportLegacy/dbscanByType/legacy hazardScore`), unused module UI (`VoxIndicator`, `PttButton`, `FlStatusIndicator`), mock services from public exports, `app/.index.js.swo`. Fix stale docs listed in audit §12 (routing README D-16, tracking README attitude section, hazard PHASE_4_COMPLETE claims). Update README status lines to match audit verdicts. Delete stray `.swo`.
**Acceptance:** no module dead-code exports remain; CI lint/typecheck/test green in all packages; docs quoted in the report match code.

---

## Sequencing and verification loop (per phase)

1. State defect + evidence (from audit).
2. Implement smallest fix.
3. Add/adjust meaningful tests (never weaken assertions; never assert placeholder values as success).
4. Run package loop: `npm run lint && npm run typecheck && npm test` in each touched package (`modules/tracking`, `modules/hazard-sos`, `modules/routing-eta{,/server}`, `modules/fl-voice`, `app` as touched).
5. `git diff --check` + secret scan (no tokens/keys in diffs; `.env` stays gitignored).
6. Record actual results (including failures) in a short phase log appended to the final verification report.
7. Stop-and-report points: after P1, after P4, after P7 (team decision), and at the end.

**Known blockers (documented, not "fixed"):** physical-device verification (GPS/IMU/background/battery), Mapbox-token road routing in CI, real-credentials Firestore/FCM runtime, real-traffic ETA dataset, physical multi-device CRDT soak. These remain explicitly labeled in the final status table.
