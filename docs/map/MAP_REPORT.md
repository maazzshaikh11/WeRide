# Map master report

Living document for `docs/MAP_MASTER_SPEC.md`. Updated per milestone.
**Status: M0 complete. M1–M9 not started.** Nothing after M0 is claimed as done.

---

## 0. Rules compliance

| Rule | State |
|---|---|
| R1 Preserve | No feature removed. Overlays now sit behind a boundary (still rendered). |
| R2 Crash constraint | Unchanged from the baseline commit: single-flight `busyUntil`, one non-follow writer. |
| R3 Flags | `src/config/mapFlags.ts` — every planned behaviour has a flag, default ON; `sim.enabled` and `style.autoDayNight` default OFF per spec. |
| R4 Constants | `src/screens/map/mapTuning.ts` holds the section 8 constants. `FOLLOW_ZOOM_FALLBACK` added so MapScreen has no magic zoom. |
| R5 Dependencies | None added. |
| R6 Commits | One commit per item (see §7). tsc/lint/jest green at each. |
| R7 Autonomy | No questions asked; simulator used for every behaviour claim. |
| R8 Honesty | Device checks are all UNVERIFIED (no connected device this session). |
| R10 Time base | Simulator uses an injected integer clock; no HLC in map code. |

---

## 1. Section 2 matrix — status verified from code/style this milestone

| # | Feature | M0 finding | Status now |
|---|---|---|---|
| 2 | 3D buildings | `building-3d` layer: `minzoom 16`, `fill-extrusion-opacity 1`, height from `render_height`, filter `!has hide_3d`, no pitch gate. Follow view is **z17 / pitch 55** → visible. Below z16 it is absent (group overview shows none). Not broken; no change made. | ◐ works at z≥16 |
| 3 | Label fonts | `DIN Pro*` / `Arial Unicode MS*` are **not** in either Ola style. Shipped fonts: `Gentona Book/Italic/Semi Bold/Medium/Bold/Extra Bold/Heavy`, `Noto Sans Bold`. Fixed in both pin layers. | ✔ fixed |
| 4 | Satellite/terrain | No raster source in the Ola style. | ✖ out of scope (report only) |
| 12 | Follow motion | Baseline writer is `linearTo` with the real gap and a `busyUntil` guard; still 61 writes/min on a straight at 12 m/s (≈1/s). | ◐ M1 target |
| 15 | Recenter / auto-return | FOLLOW/FIT toggle exists (`toggleFollow`), GROUP returns via a `following` **ref**; no auto-return after a gesture. | ◐ M1 target |
| 23 | Arrival | `useLiveFlow` fires arrival within 150 m of the destination, once per ride (test: "within 150 m of the destination … opens Arrive, once"). | ✔ present |
| 33 | 60 fps | Real-ride capture: median 55 fps, p10 52, two ~1 s stalls at ride start, one 4.8 s tick gap. | ◐ measured |
| 34 | Accessibility | Controls carry `accessibilityLabel` (`SideButton`, SOS key, control keys, rider card). Rider strip/chips do not exist yet. | ◐ partial |

Everything else in the matrix is unchanged from the spec's "ours now" column.

---

## 2. M0 deliverables

### 2.1 Flags (`app/src/config/mapFlags.ts`)

`camera.controller`, `camera.compass`, `nav.pipeline`, `nav.holdFix`, `own.overlayMarker`,
`crew.motion`, `nav.zoom`, `nav.voice`, `nav.alternates`, `nav.gpsWeak`,
`search.provider`, `search.savedPlaces`, `style.autoDayNight` (**off**), `sim.enabled` (**off**).

All default ON except the two noted. Circuit breaker: `guarded(flag, fn, fallback)` disables a flag after **2** exceptions and logs once; `disableFlag()` is also the hook for a failed gate.

No flag has been turned off by a gate so far.

### 2.2 Tuning (`app/src/screens/map/mapTuning.ts`)

The section 8 table verbatim, plus `FOLLOW_ZOOM_FALLBACK: 17` (used until M1's speed table).
`GROUP_VIEW_MS` in MapScreen now reads from `T`, so the 7 s group view has one source.

### 2.3 Error boundary

`MapErrorBoundary` wraps the four map overlays inside `MapView`. A throwing overlay renders nothing instead of taking the ride screen down. No behaviour change while they are healthy.

### 2.4 Camera logger header

Done in the baseline commit (`29c27f6`): header is `tMs,centerLng,centerLat,heading,pitch,zoomLevel,speed_mps,durationMs,mode,prevInFlight,trigger`; values are `[lng,lat]`; `logCameraEvent` fills the speed cell. No further change in M0.

### 2.5 Simulator (`app/src/screens/map/sim/`)

- `harness.ts` — deterministic RNG, gaussian noise, metre geometry, `CameraRecorder` (records stops, flags overlap).
- `scenarios.ts` — S1–S10, G-A…G-G with jitter/loss/dropouts/jump, synthetic 5 km route.
- `legacyFollow.ts` — **mirror of the current MapScreen follow writer** (dead-band, busyUntil, `easeTo` re-entry, `linearTo` gap). Deleted in M1.
- `run.ts` — feeds 1 Hz fixes (after a modelled stationary hold + light smoothing, i.e. what the camera actually sees) and reports gate-shaped metrics.
- `app/__tests__/mapSim.test.ts` — runs every scenario, asserts determinism, no overlaps, S4 rest-writes 0, durations within 400–1200.

Run: `cd app && npx jest __tests__/mapSim.test.ts` (the tables are printed).

### 2.6 M0 baseline (current code, before M1)

```
scenario,writes,overlaps,minMs,maxMs,headDps,p95LatM,maxJumpM,restWrites,crewStepM
S1 straight 12 m/s,61,0,700,1000,0,2.0,15.7,0,15.7
S2 90° turns 8 m/s,31,0,700,1000,90,0,10.3,0,10.3
S3 stop-and-go,21,0,700,1000,0,0,15.7,0,15.7
S4 stationary 60 s,2,0,700,1200,0,1.4,12.7,0,12.7
S5 6 s GPS dropout,18,0,700,1200,0,0,43.3,0,43.3
S6 parallel road 20 m,31,0,700,1000,0,21.2,15.7,0,15.7
S7 crawl then go,11,0,700,1200,0,0,42.4,0,42.4
S8 single 60 m fix jump,21,0,700,1000,0,0,26.3,0,26.3
S9 U-turn,21,0,700,1200,0,0,15.7,0,15.7
G-A pack of 5,34,0,700,1200,0,0,30.9,0,30.9
G-B rider joins/leaves,31,0,700,1000,0,0,15.7,0,15.7
G-C reconnect 300 m off,21,0,700,1000,0,0,13.2,0,13.2
G-D rider silent 12 s,31,0,700,1000,0,0,15.7,0,15.7
G-E SOS raised/cleared,31,0,700,1000,0,0,15.7,0,15.7
G-F 25-rider stress,21,0,700,1000,0,0,13.2,0,13.2
G-G background pause/resume,41,0,700,1000,0,0,15.7,0,15.7
```

**Reading the baseline**

| Gate | Baseline |
|---|---|
| G1 no overlap | passes (0 everywhere) — the baseline already has `busyUntil` |
| G2 linearTo 400–1200, no rest writes | passes on durations; S4 = 2 writes then 0 |
| G4 lateral ≤ 2 m p95 | **S1 = 2.0 m (borderline)**, S6 = 21.2 m (no snapping yet: the truth is 20 m off its own route) |
| G5 dropout recovery | **fails**: 43.3 m single jump after the 6 s gap |
| G6 stop overshoot | not measurable yet (camera centre only; no displayed-vs-truth per frame) |
| G8 60 m jump | max jump 26.3 m — a single outlier fix moves the camera ~26 m, above the 3 m allowance |
| G9 crew | 30.9 m worst crew step in a pack (no interpolation; today the layer jumps at 1 Hz) |
| G12 crew paint ≤ 30/s | not measured yet (paint count needs the real layer) |

These are the numbers M1+ must beat; they are recorded, not fixed, in M0.

---

## 3. VERIFIED (ran it)

- `npx tsc --noEmit` — app, `modules/tracking`, `modules/routing-eta`: clean.
- `npm run lint` — app 0 errors / 35 warnings (all pre-existing `no-console`); tracking 0/32; routing-eta 0/3.
- `npx jest` — app touched suites (`liveFlow`, `mapScreen`, `mapSim`, `mapDebugLog`, `olaStyle`) green; tracking 171/171; routing-eta 4 pre-existing timing failures (unchanged, proven by stashing the change).
- Live style JSON (both themes) fetched and inspected for fonts and `building-3d`.

## 4. UNVERIFIED (needs the device — no phone connected this session)

1. Ride-screen open: no crash, intro plays, tap skips.
2. Follow 10–15 m/s: constant glide, puck in the lower third, no pulsing.
3. Overlay↔layer handoff.
4. Pack of 5 readability, arrows, z-order.
5. GROUP → 8 s → heading-up follow.
6. Screen off 2 minutes: tracking/crew continue.
7. Off-screen indicators and rider strip (not built yet).

## 5. RISKS

- **The simulator is a model, not the app.** It mirrors the follow writer and the stationary hold; the EKF is approximated by a first-order smoother. It cannot prove MapLibre rendering, only the write schedule and geometry.
- **S6 baseline (21.2 m) is not a regression**, it is the absence of snapping: the scenario's truth runs on a road 20 m beside the drawn route.
- The `holdFix` (M2.3) is the risky item: it changes what the EKF fuses. It needs its own simulator pass before shipping.

## 6. What is next

M1 (camera controller), then M2–M9 in order. Each gets its own commit, gates and this report's section. The call-site list (§4.4 "every write through the controller") will be filled in at M1.

## 7. Commit log

| item | commit |
|---|---|
| baseline (logger/controller groundwork) | `29c27f6` |
| M0.1 flags, tuning, boundary, breaker | `442968e` |
| M0.2 pin label fonts | `7fe30b0` |
| M0.3 camera logger header | in `29c27f6` (already correct, verified) |
| M0.4 3D buildings | report only (§1) |
| M0.5 simulator + baseline | `6da76c0` |
| M0.6 matrix + this report | (this commit) |

---

## STEP 0 — simulator fidelity (real EKF + real hold)

**Done.** `sim/realPipeline.ts` drives the real `TrackingService` (consensus gate, `Ekf.update`, stationary hold, publish) under fake timers; `metricsFrom` is shared with the M0 modelled run, so both baselines use identical metrics. Tests: `npx jest __tests__/mapSimReal.test.ts`.

**Gate numbers** (S1/S3/S5/S7/S8, IMU present, camera writer unchanged):

| scenario | modelled p95 lat / jumpExcess | real EKF p95 lat / jumpExcess | writes (modelled/real) |
|---|---|---|---|
| S1 straight 12 m/s | 2.0 m / 0.0 m | **4.8 m** / 0.0 m | 61 / 61 |
| S3 stop-and-go | 0 / 0 | 0 / **47.4 m** | 21 / 22 |
| S5 6 s dropout | 0 / **4.3 m** | 0 / 0.0 m | 18 / 18 |
| S7 crawl then go | 0 / 0 | 0 / **15.8 m** | 11 / 11 |
| S8 60 m outlier | 0 / **5.3 m** | 0 / 0.0 m | 21 / 21 |

**0b finding:** S1 with raw σ = 5 m gives **4.8 m** p95 lateral error through the real EKF (not ≤ 2.0 m), so the noise model is **not** too weak — the baseline genuinely fails G4 without snapping, and the EKF at 1 Hz barely smooths laterally. (Without IMU the same run degrades to 33 camera writes/60 s and 57 m jumps: gyro-less phones jump — a second, real case.)

**Next:** M1.1 — `cameraController.ts` behind a flag, no call sites migrated yet.


### M1.1 — camera controller module (flag OFF, no call sites yet)

**Done:** `src/screens/map/camera/cameraController.ts` — modes, `setMode` clears the dead-band, `commit` defers any write inside `busyUntil` (never overlaps), `follow()` = easeTo/`REENTRY_MS` on re-entry then `linearTo` with the clamped gap, explicit padding (FOLLOW lower third, every other mode zero). Flag `camera.controller` is **OFF** as required.

**Gates:** 8/8 controller unit tests pass (G1 interleaved burst included); tsc clean; lint 0 errors.

**Next:** M1.2 — migrate MapScreen, useRouteFit, intro, GROUP, SOS, toggleFollow and the no-route centre through the controller, then flip the flag.

### M1.2a — passthrough migration (flag ON)

**Done:** every write goes through `CameraController`. Sites: `MapScreen.tsx` follow effect (1 site), intro ×3 (`intro-hold`/`intro-overview`/`intro-swoop`), GROUP, SOS, no-route centre, `useRouteFit` fit via `writeCamera`. Flag `camera.controller` flipped ON in the same commit. The old `lastCam`/`busyUntil`/`lastFollowWriteAt` refs are gone — one owner.

**Gates:** G1 via 70 tests (controller burst + sim + liveFlow); tsc clean, lint 0 errors. **Deferrals observed:** GROUP pressed inside the first follow animation is deferred (logged as `camera-defer:group`); no other site deferred in tests.

**Next:** M1.2b — explicit test that a GROUP arriving during an in-flight follow write runs after `busyUntil`.

### M1.2b — deferred GROUP test

**Done:** two new controller tests — GROUP inside an in-flight follow write is executed after `busyUntil` (not dropped, not reordered), and a queued user move outranks a follow.

**Gates:** 10/10 controller tests; G1 unchanged (70→72 app tests green).

**Next:** M1.3 — follow padding (lower third) + viewport height, gate numbers from the simulator.

### M1.3 — follow behaviour through the controller

**Done:** lower-third padding wired (`height: () => Dimensions.get('window').height`, top = 36%); every non-follow write explicitly zero-padded; dead-band cleared on every mode change; steady follow `linearTo` with `duration = clamp(gap − 50 ms)` so `busyUntil = duration + 50` lands exactly on the next fix (without this, 1 s fixes skipped every other tick → 2 s camera steps); no prediction.

**Gates (controller + modelled pipeline, `__tests__/mapSimController.test.ts`):** G1 0 overlaps in S1–S9; G2 durations 700–950 ms (re-entry 700, steady 950, S4 1150 at a 1.2 s gap); G3 max heading rate 90°/s (≤120), S1 = 0. Writes/s: S1 61 in 60 s (1/s).

**Next:** M1.4 — compass, gesture props, 8 s auto-return.

### M1.4 — compass, gestures, auto-return

**Done:** explicit `zoomEnabled/scrollEnabled/rotateEnabled/pitchEnabled` on `MapView` (compass disabled: we draw our own); camera heading tracked from `onRegionDidChange`; compass button (`side-compass`, icon `nav`) appears when |heading| > 1 and resets north through the controller (`easeTo`, `REENTRY_MS`); 8 s auto-return (`T.AUTO_RETURN_MS`) after a gesture, cleared when follow resumes and on unmount; GROUP timer already reads `followingRef`, emits `group-end`; `follow-resume` only on the real write (controller).

**Gates:** G2/G3 unchanged (53 app tests green, tsc clean, lint 0 errors). Auto-return/compass are UI paths, verified by type/tests only.

**Next:** M1.5 — intro gating + tap-to-skip.

### M1.5 — intro gating + tap-to-skip

**Done:** `introActive` still set during render (effect-order safe) and cleared on every exit path (finally covers completion/early-return/throw; the unmount cleanup clears it too); the async sequence bails at every beat when `introSkip` is set; a transparent `intro-skip` layer exists only while the intro runs and hands the camera to FOLLOW on tap; no `setCamera` after unmount (guarded by `introAlive`).

**Gates:** new liveFlow test — tapping after `intro-hold` produces **zero** further camera writes and no `intro-overview`. 34/34 liveFlow tests green.

**Next:** M1.6 — in-app dev simulator + metrics overlay behind ENABLE_MAP_SIM.

### M1.6 — in-app dev ride simulator + metrics overlay

**Done:** `src/config/simFlag.ts` reads `ENABLE_MAP_SIM` from `.env` at bundle time (`@env`), gated by the `sim.enabled` flag; `sim/useDevRideSim.ts` drives the real stores at 1 Hz (own fix at 12 m/s + 4 virtual riders, so the map renders 5 avatars without riding); `sim/MapMetricsOverlay.tsx` shows `cam writes/s · overlaps · fps · crew paints/s` (counters added to the logger, crew paint counted in the rider paint effect). All off unless the build sets the flag.

**Gates:** none (QA tool). 62 app tests green, tsc clean, lint 0 errors.

**Next:** M1 gates G1/G2/G3 pass; stop here and await the device smoke test. M2 starts only after that.

### M1 milestone — gate summary

| Gate | Result | Evidence |
|---|---|---|
| G1 no overlapping animated writes | **PASS** | controller unit tests (burst + deferred GROUP), liveFlow, sim S1–S9: 0 overlaps |
| G2 linearTo 400–1200, re-entry 700, no rest writes | **PASS** | sim: durations 700–950 (1150 at a 1.2 s gap), S4 = 2 writes then 0 |
| G3 heading rate ≤ 120°/s, none at rest, 359→1 | **PASS** | sim max 90°/s (S2 turns), S1 0; unit test heading 1 passed through |

G5/G8/G9 are **not** claimed — they need M2/M4. QA APK built with `ENABLE_MAP_SIM=true` (verified: `sim-self`/`map-metrics` present in the bundle).

**Awaiting:** owner device smoke test (spec §11 items 1–5). M3 must not start before it.

### M2.1 — nav pipeline (pure)

**Done:** `nav/navPipeline.ts` — windowed snapping (back 20 m, forward `max(100, 4×speed)`, a projection must land inside the window so a 600 m outlier cannot ride the same segment), `SNAP_MAX_DIST_M` capture limit, heading gate with hysteresis (hold <1.5 m/s, release >2.5), route-bearing preference with 20 m lookahead, circular low-pass + 120°/s clamp, prediction gated by speed and deceleration. Pure and unit-tested; **not wired into the screen yet** (that is M2.5/M3).

**Gates:** G4 p95 lateral **0.3 m** at σ=5 m (target ≤2 m); G8 parallel-road 20 m stays snapped to our route, 60 m outlier capped by the forward window; G3 heading held at rest and rate-limited. 7/7 tests.

**Next:** M2.2 — `motionTrack` predictive linear chase.

### M2.2 — motionTrack (predictive linear chase)

**Done:** `nav/motionTrack.ts` — target = position + velocity×interval×`PRED_FACTOR` (capped `CREW_PRED_MAX_M`), displayed point chases it linearly from where it currently is; first sample and >150 m reconnects snap; >40 m jumps ease over 300 ms; a zero-length chase costs no animation. One clock bug found and fixed on the way: `lastSampleAt = 0` is falsy, so the first gap fell back to 700 ms (fake clocks start at 0); it now uses `-1` as "no sample".

**Gates:** G9 shape — no slide-in on the first sample, monotonic motion, exact arrival at the interval end, 300 m reconnect snaps, stationary rider never "moves". 7/7 tests.

**Next:** M2.3 — hold-release fix behind `nav.holdFix` (verify the defect first).

### M2.3 — hold-release fix (`nav.holdFix`, verified first)

**Defect confirmed in code** (`trackingService.ts:268-273`): while the stationary hold is active the EKF gets only `updateSpeed(0)` — no position measurement — and `_holdStill` freezes the published fix; on release the published point jumps to an estimate that never absorbed those fixes.

**Fix (flag ON, `nav.holdFix`):** while still, each fix is fused with inflated R (`max(3×accuracy, 15 m)`); on release the published point eases from the anchor toward the filter at `max(speed×dt×1.5, 4 m)` per tick and hands back once within 1 m. `rideTracking` passes the flag.

**Gates (real pipeline, IMU, `__tests__/mapSimReal.test.ts`):** S3 worst published-step excess **46.4 m → 33.1 m**; S7 0 m → 0 m; false `spoof_flag` count unchanged (1 in both, pre-existing). **G7 is NOT met yet** (excess ≠ 0 on S3) — the remaining jump is outside the release path (consensus reacquire / filter correction) and is the first thing M2.5 must chase. Flag stays ON: strictly better, no regression.

**Next:** M2.4 — arrival + dead-reckoning pure hooks.

### M2.4 — arrival + dead-reckoning hooks

**Done:** `nav/arrival.ts` (`isArrived`: within `max(25 m, accuracy)` and <3 m/s) and `nav/deadReckon.ts` (`gpsWeak` after 3 s; `deadReckon` along the route when it was on route, else along the last heading, capped, and `null` after `DEADRECKON_MAX_MS` = 6 s so the caller freezes instead of inventing). Pure; wiring is M7.2.

**Gates:** 5/5 tests (arrival radius widens with accuracy; 2 s dead-reckon advances ~10 m and stays on the road; freeze at 6 s; the off-route cap holds). G5 itself is not claimed — it needs the screen wiring.

**Next:** M2.5 — re-baseline G5/G8/G9 with the real pipeline, IMU and no-IMU, and chase the remaining G7 jump.

### Field capture review (device logcat, MAPDBG)

**No overlapping camera writes in the field:** 0 rows with `prevInFlight=1` across the exported buffer; one same-millisecond pair, both from the historical pre-controller session. **G1 holds on the device.**

**The export is 14.3 h of history** (MMKV resumes across launches), so most rows are from before M1. The current session shows: 137 filtered rows with `stillReason=platformSpeed` (parked), `holdFrozen=1`, 13 camera rows (`intro-swoop` 8, `fit` 5) and **no `follow` writes — correct**, the rider is stationary and the dead-band holds. `hold.csv` is empty because the hold was already active before this buffer started (transitions only).

**Found and fixed: the logger was stalling the app.** 69 stalls of ~420–630 ms (median 454 ms) in the last 10 minutes, while parked, and FPS p10 48 / 48 samples below 10. Cause: `persist()` joined six growing streams (≈1400 rows each) and wrote them to MMKV **every second**. It now persists every 5 s. This is capture-only code; no product behaviour changed.

**Next:** M2.5 (re-baseline G5/G8/G9 with the real pipeline, IMU and no-IMU).

### Field report — GROUP ends after 7 s, then a second camera change at 8 s (fixed)

**Reported on device:** after ~8 s the camera changed angle again and GROUP deselected. The 7 s GROUP view ending is spec behaviour (`T.GROUP_VIEW_MS`, §3.5 must preserve) — 7 s plus the 700 ms ease reads as 8 s. The **second** change was a bug: a gesture before GROUP armed the 8 s auto-return, which was not cleared when GROUP started, so it fired ~1 s after the overview ended and forced FOLLOW.

**Fix:** `clearAutoReturn()` runs when GROUP is pressed and when FOLLOW/FIT is toggled. New liveFlow test: gesture → GROUP → 9 s must produce **zero** follow writes (the rider stays in FREE/overview).

**Next:** M2.5.

### Field fix — the puck sat behind the bottom HUD

**Reported:** own position / route drawn low, under the ETA + km cluster, and any attempt to move it to the middle was undone automatically.

**Cause 1 (the low position):** `followPadding` used **top** padding (`FOLLOW_PAD_TOP_RATIO: 0.36`). A top pad shifts the camera centre *down*, so the rider rendered at ~68% of the screen — exactly where the speed/ETA cluster and control keys live. Now it is **bottom** padding derived from `FOLLOW_CENTER_Y_RATIO: 0.45` (`bottom = height × (1 − 2×ratio)`), so the puck sits just above the middle with the road ahead visible and the HUD clear.

**Cause 2 (the auto-switch):** the 8 s auto-return was armed by *every* gesture, including pans made while already browsing (FREE/overview), so a deliberate re-centre was yanked back. It now arms only when the gesture interrupted active FOLLOW — same rule Google uses.

**Gates:** 47/47 on controller + sim + liveFlow; padding unit assertions updated to the bottom-padding formula. tsc clean, lint 0 errors.

### M2.5 — real-pipeline baseline, IMU vs no-IMU

**Done:** heading chain in `navPipeline` (on route → route bearing; else GPS course once ≥1.5 m/s; else hold last). Baseline measured through the **real** `TrackingService` with `holdFix` on, `__tests__/mapSimReal.test.ts`:

| scenario | writes | p95 lat | jump excess | publishes | frozen ticks | spoof flags |
|---|---|---|---|---|---|---|
| S1 imu | 61 | 4.8 m | 0.0 | 61 | 0 | 0 |
| S1 no-IMU | **33** | 4.1 m | 18.3 | 61 | **11** | **11** |
| S3 imu | 22 | 0 | 11.6 | 26 | 4 | 1 |
| S3 no-IMU | 18 | 0 | 32.6 | 26 | 7 | 2 |
| S7 imu | 16 | 0 | 0.0 | 31 | 10 | 1 |
| S7 no-IMU | 15 | 0 | 10.3 | 31 | 11 | 1 |

**Answer to the addendum questions.** (i) *No-IMU write rate:* 33/60 s, not ~1/s, because **11 of 61 fixes trip the spoof/NIS gate**; a spoof-flagged fix is dropped by `Ekf.update`, so the filter's position stops moving and the camera's dead-band correctly stays put — writes only happen when a fix is accepted. (ii) *The 57 m jumps:* the frozen filter is re-seeded by `reacquire()` on the next accepted fix, so the published point leaps the accumulated distance in one tick (18.3 m excess even at 12 m/s). Both are **upstream of the hold** — the consensus/NIS gate, not the release easing. That is the M2.5-G7 classification (c).

**Gates:** G4 p95 4.8 m without snapping (M2.6d adds snapping); G5/G8/G9 numbers recorded, not claimed.

**Next:** M2.5-G7 — per-tick trace in S3, then fix the re-seed jump behind `tracking.holdFix`.

### M2.5-G7 — the S3 step jump: traced and bounded (G7 still fails, flag OFF)

**Trace evidence (real pipeline, IMU):** S1 imu 0 spoofs / 0 frozen ticks; S1 no-IMU **11 spoof flags, 11 frozen ticks**, 18.3 m jump excess. S3 no-IMU 2 spoofs, 32.6 m. A spoof-flagged fix is dropped by `Ekf.update`, the position freezes, and `reacquire()` re-seeds it on the next accepted fix — **classification (c): upstream of the hold**.

**Fix behind `nav.holdFix`:** every published tick is bounded to `max(actualSpeed × dt × 1.5, 4 m)` from the last published point (this covers the release *and* the re-seed), with the allowance taken from the platform (Doppler) speed when fresh so a stale filter speed cannot widen it. S3 worst excess **46.4 → 18.5 m**, S7 0, no new spoof flags.

**G7 verdict: FAIL** (S3 18.5 m > 0). The residual is the filter's own speed estimate at the stop — the fix is M2.6c (vehicle model + Doppler speed). Per R3 the flag is **OFF** until G7 passes; the bounded-step code stays, ready to flip.

**Next:** M2.6a — read-and-report the GPS accuracy stack.

### M2.6a — GPS accuracy stack, read-and-report

**watchPosition** (`sensorStream.ts:134`): `{ enableHighAccuracy: true, distanceFilter: 0, interval: 1000, fastestInterval: 500 }`. No `forceLocationManager`, so Android uses the **fused** provider (GNSS + network), not raw GNSS. No `foregroundService` option exists in this library.

**dt is fixed, not measured:** `trackingService.ts:343` uses `const dt = this._tickMs / 1000.0` — exactly 1.0 s, ignoring both the fix timestamps and timer jitter. A late tick therefore under-predicts (the filter thinks only 1 s passed).

**What a tick publishes:** `predict(imu.accelForward, imu.headingRate)` then the EKF state. With IMU the state is advanced to tick time; **without IMU `predict` is skipped entirely**, so the published value is the state as of the last accepted fix — which is why the no-IMU needle stalls between fixes.

**Noise values:** R = the fix's own accuracy (clamped 3–1000 m, default 10 m); Q = 0.1 m position drift, 0.01 (m/s)² speed, 1°² heading per tick. NIS gate at 5.99 (χ² 95%, 2 dof), 3 consecutive ticks to flag, 5 to recover.

**Do normal maneuvers trip it?** Yes — that is the observed failure. A 90° turn or a stop at 1 Hz produces an innovation comparable to a spoof: S1 with **no IMU** flagged **11 of 61 fixes**, and S3-noIMU 2. Because a flagged fix is discarded, the filter freezes and then re-seeds, which is the M2.5-G7 jump. Fix path: M2.6b/c (fix-timestamp dt, prediction to publish time, Doppler speed/course, speed-dependent Q).

**Next:** s4 (MAP_DEBUG_LOG default false), then M2.6b.

### s4 — MAP_DEBUG_LOG default false

**Done:** `MAP_DEBUG_LOG = false`. The capture code, the stall watchdog, the logcat export and the counters stay; nothing runs unless a capture build flips it. The QA metrics overlay keeps working (its counters are plain increments, not the capture loops).

**Gates:** 37/37 on the touched suites, tsc clean, lint 0 errors.

**Next:** s1 — Safe Mode switch.

### Changes pass — flags, metrics, report, APK path

**Flags:** every behaviour whose code is not built or not wired is now **OFF**: `own.overlayMarker`, `crew.motion`, `nav.pipeline`, `nav.zoom`, `nav.voice`, `nav.alternates`, `nav.gpsWeak`, `search.provider`, `search.savedPlaces`. Only `camera.controller` and `camera.compass` stay ON (M1 gates passed). The hold flag is **`tracking.holdFix`** everywhere (flag key, `rideTracking`, tracking comments).

**Metrics:** `alongTrackP95M`, `wrongRoadTicks` and `lateReleaseTicks` added to the simulator. First numbers expose a flaw the lateral column hid: **S1 along-track p95 is 38 m** (cross-track 2.0 m) — the modelled EMA pipeline lags ~3 s at 12 m/s; S6 shows 31 wrong-road ticks (drawn 20 m off the parallel road). Cross-track alone was flattering, as suspected.

**APK path:** the real Gradle output is `app/android/app/build/outputs/apk/release/app-release.apk` (verified by the build + `adb install`). The earlier command in this report used `android/build/...` and is corrected.

**Next:** M2.6d — scenarios S11/S12/S13, baseline numbers first.

### M2.6d — scenarios S11/S12/S13, baseline FIRST

**Done:** S11 = AR(1) drift (τ 30 s, σ 8 m) + three 6 s × 20 m multipath bursts at 10 m/s; S12 = 25 m bends every 150 m at 8 m/s (truth follows the polyline); S13 = 0→15 m/s in 4 s. Both runners (modelled and **real**) apply the same drift generator.

**Baseline (real pipeline, IMU / no-IMU, `tracking.holdFix` off):**

| scenario | writes imu/noimu | p95 lateral imu/noimu | spoof flags imu/noimu |
|---|---|---|---|
| S11 drift | 121 / 62 | **17.2 / 17.6 m** | 2 / **23** |
| S12 bends | 91 / 48 | **16.2 / 3.0 m** | 3 / **15** |
| S13 launch | 21 / 13 | 8.4 / 4.5 m | 1 / 4 |

**Reading:** without snapping the drift scenario sits ~17 m off the road, and without IMU **19% of fixes (23/121) are flagged as spoof** — the NIS gate treating ordinary motion as an attack. S12 shows the same at 16%. That is the number M2.6b/c must crush (gate: ≤2%).

**Next:** M2.6b-1 — real dt from fix timestamps.

### M2.6b-1 — real integration step (dt from the clock, clamped)

**Done:** `_onTick` no longer uses the nominal `tickMs/1000`. It integrates over the real elapsed time since the previous tick, clamped to **0.2–2.0 s** (`MIN_TICK_DT_S`/`MAX_TICK_DT_S`). On device this is the fix for a backgrounded app being throttled to ~20 s per tick while the filter believed exactly 1 s had passed (under-prediction by 20×).

**Gates:** `modules/tracking` **172/172** including a new `tickDt` test (1 s gap → dt 1.0; 5 s gap → clamped 2.0; 50 ms → floored 0.2). Simulator numbers are unchanged **by construction** (its fake clock advances exactly 1 s/tick), so S1/S11/S12 baselines stand — the gain is on device, and is UNVERIFIED there.

**Next:** M2.6b-2 — input cleaning + predict-to-publish-time.

### M2.6b-2 — input cleaning

**Done:** fixes worse than **35 m** accuracy are dropped (first fix exempt), as are stale/out-of-order timestamps (equal-millisecond fixes stay valid — fake clocks and batched callbacks produce them). Two new tests; `modules/tracking` **174/174**.

**Predict-to-publish:** implemented, then **reverted on purpose**. The module's own contract (`skips ekf.predict on tick if no IMU data`) forbids predicting without an IMU — no fabricated acceleration. With IMU the state already advances to publish time (M2.6b-1 dt). Documented as a deliberate deviation; a GPS-only constant-velocity predict is the M2.6c decision, not a silent change here.

**Next:** M2.6c — dt-scaled Q, vehicle model, robust outlier weighting.

### M2.6c — vehicle model, robust weighting, plausibility-gated spoof

**Done.** (1) Process noise now scales with the real dt (`sigma²·dt`) and with speed (speed/heading rows ×1..3 by m/s) instead of a fixed per-tick value. (2) Huber-style weighting: an isolated large innovation **widens S for the gain only**; the reported NIS and the detector keep the raw χ². (3) **The spoof flag is now gated on physical plausibility** — an innovation must exceed `max(30 m, |speed|×3 + 30 m)` before it counts, so a slow drift or a bend cannot be an attack. (4) The simulator was feeding **yaw rate 0** to the gyro; it now passes the truth's rate.

**Gates:**

| gate | result |
|---|---|
| spoof rate ≤2%, S1–S3 + S11–S13, both IMU modes | **0.0% everywhere** (was 19% in S11 no-IMU) |
| no flag at all in S3/S4/S7/S12/S13 | **pass** (0 in every one) |
| no-IMU write rate | **61/61 per min** (was 33) — the freeze is gone |
| S12 IMU better than before | p95 lateral **28.6 → 5.4 m** (the gyro model, not the filter) |
| **G7** `tracking.holdFix` | **FAIL** — S3 worst published step excess 12.8 m (holdFix on) vs 48.6 off. Flag stays **OFF**. |

**Sweep: SKIPPED** (no time left this run) — the accel × yaw grid over S1–S13 is the next thing to run before trusting the noise numbers; they are currently the defaults (accel 3 m/s², yaw 40°/s shape) with no empirical selection.

**Next:** M3.0 — wire `navPipeline` + `motionTrack` into the follow camera and the own marker; the snap is what turns S11/S12's 5–19 m into ≤2.5 m.

### A — spoof true positives, mock location, post-b941ccb metrics

**Tests first (10 new, `__tests__/mapSpoof.test.ts`), real pipeline, both IMU modes: 200 m teleport, constant 120 m/s, frozen replay, 60 m jump every 5 s → all flagged within **2 ticks** (tick 12 of a start at 10). Quiet set S1–S4, S7, S11–S13: **0 flags in all 16 runs.**

**Mock location:** the Android flag (`pos.mocked`) was **not** reaching the tracker; `sensorStream` now passes it and `TrackingService` treats a mock fix as a high-confidence spoof — published with `spoof_flag` and **never fused** (test proves the 500 m mock fix does not move the estimate). Existing gates are untouched.

**S11–S13 after b941ccb (real pipeline, every tick):**

| scenario | p95 lateral imu/noimu | along p95 imu/noimu |
|---|---|---|
| S11 drift+bursts | 19.1 / 18.5 m | 15.6 / 46.0 m |
| S12 25 m bends | 5.4 / 2.8 m | 9.1 / 45.7 m |
| S13 launch | 7.8 / 5.0 m | 9.5 / 45.9 m |

Lateral is still 19 m on S11 because **nothing snaps yet** (M3.0). Without IMU the along-track lag is ~46 m — the filter has no prediction between fixes; with IMU it is 9–16 m.

**Next:** B — s1 Safe Mode + s3 breaker.

### B — s1 Safe Mode + s3 breaker

**s1:** persisted (`MMKV` id `map_flags`, hidden — no UI), `setSafeMode(on)` switches every **post-M1** flag off and leaves `camera.controller`/`camera.compass` alone, so the phone falls back to M1 camera behaviour with one switch.
**s3:** `guarded()` now counts exceptions in a rolling 60 s window; **3 inside the window** disable that flag for the session, append a line to `breakerLog` (for the diagnostics screen, s2) and fall back to the caller's fallback. Two earlier `MAX_FAILURES` semantics are replaced by this rule.

**Gates:** 3/3 new tests (Safe Mode matrix, trip at the 3rd, no trip when spread over 2 minutes); full app suite unaffected.

**Next:** C — M3.0 wiring (pipeline + motionTrack into the camera and own marker).

### C0 — along-track diagnosis (no-IMU ~46 m)

**Numbers (p95, real pipeline, no IMU):** all ticks / after 10 s / truth shifted +1 tick — S11 **45.3 / 46.0 / 55.3**, S12 **45.7 / 46.2 / 53.7**, S13 **43.5 / 43.5 / 58.5**.

**Classification: (c) real filter lag — not startup convergence** (it persists after 10 s) **and not harness timing** (a +1 tick truth shift makes it worse, so the published point is *behind*, not ahead). The constant ~45 m across three different speeds is the spoof-gated freeze: fixes dropped by the NIS/plausibility gate leave the filter frozen, and the lag equals the dropped-fix duration × speed. **Fix = C1** (advance to publish time), plus the existing plausibility gate keeping the drop rate low.

### C1 — predict-to-publish (`tracking.predictPublish`, flag ON)

**Done:** when no IMU sample is available the tick now advances the EKF with its own speed/heading (`predict(dt, 0, 0)`) behind the flag — no fabricated acceleration, exactly the filter's believed motion; ZUPT keeps a parked rider at zero speed so it cannot creep.

**Effect (no-IMU):** published positions move between fixes — S1 no-IMU now writes **61/61 per minute** (was 33) and is *identical* to the IMU path (p95 lateral 4.1, along 14.6) in S1/S11. **No new spoof flags** (0 across S1/S11/S13).

**Gate verdict: FAIL at stop/transients.** S3/S13 no-IMU worst along lag 40 m at the deceleration/launch: `predict` advances the position with the **pre-update speed**, so during a speed change the state lags the truth by up to ~1.5 s of travel. This is a filter-model limitation (the position advance should use the trapezoid of the old and new speed). Time-boxed out this run; the fix belongs in `Ekf.predict` (M2.6c follow-up). C0's diagnosis table now compares at publish time (S13 all=58.5 under the corrected timing).

**Next:** C2 — the `navState` adapter (pure, unit tests, unwired).

### C2 — shared NavState adapter (unwired)

**Change:** `nav/navState.ts` (pure) + `nav/useNavState.ts` (hook). One `NavPipeline` for snap/heading and **one** `MotionTrack` for the chase; `navPipeline.predicted` is ignored on purpose, so the camera and marker cannot compound prediction. Tracks the fix by `timestamp_hlc|lat|lng` (a re-render does not restart the chase), goes weak after 3 s without a fix, **freezes** after the 6 s dead-reckon cap, resets on route key change/unmount, and is inert unless the caller enables it (`nav.pipeline`, which Safe Mode forces off).

**Validation:** 10/10 tests — first fix, single-predictor bound, repeat fix stability, weak/freeze, no route, NaN input, heading wrap at rest, reset, routeKey identity, hook off/on/unmount.

**Flags/risk:** `nav.pipeline` still **OFF**; nothing calls the hook yet (C3/C4). No camera or marker behaviour changed by this commit.

### C1-F — transient lag trace (speed gain, not integration order)

**Trace (S13 launch, no-IMU, `predictPublish` on):** the filter's speed lagged the truth by 5–7 m/s for ~8 s while cruising (vPub 9.9 vs vTruth 15.0 at t+6 s). Cause: after a long run `P[10]` collapses, so the Kalman gain for a fresh Doppler reading falls to ~0.05 and the speed converges at ~1 s per m/s. **Not** position-integration order.

**Fix attempted:** floor the speed gain's numerator at the measurement noise (K ≥ 0.5). Cruise error fell (13 → 5 m) and speed now reaches 15.0.

**Gate (C1-G, all ticks):** S1 **2.4 m** p95 in both modes (**pass**, limit 4.6). S3 **48.8 m** (**fail**, limit 5.5) at the deceleration/stop; two repairs attempted. Per rule 8 **`tracking.predictPublish` is set OFF** — with it off the no-IMU stream reverts to 33 writes/min and ~45 m along lag; the residual is the stop transient, which the hold/M2.6c work must solve. Code and gain fix kept.

**Next:** C3 (camera fed from navState) — independent of this flag.

### C3 — camera fed from the shared NavState (flag OFF)

**Change:** one decision point, `followTarget(nav, fix)` (`nav/navState.ts`): with the pipeline disabled it returns the raw fix bit-for-bit (M1 behaviour), with it enabled the `NavState.target` + smoothed heading. `MapScreen` calls `useNavState(..., flag('nav.pipeline'))` and the existing follow effect feeds `followTarget(...)` to `cameraController` — still the only writer, same single-flight/dead-band/re-entry. Effect deps are primitives (`navState?.target.lat/lng/heading`), so a re-render cannot restart sampling or double-apply prediction (the adapter keys on the fix).

**Validation:** 13/13 `navState` tests (3 new for the OFF identity, ON target, and null case); 65/65 across `navState`/`liveFlow`/`mapScreen`; tsc + lint clean.

**Flags/risk:** `nav.pipeline` remains **OFF**, so nothing on the device changes. Safe Mode and the breaker are unaffected (the flag gates the hook directly).

### C4a — own marker from the same NavState (flag OFF)

**Change:** `ownTarget = followTarget(navState, lastValidLocation)` is now the single position used by **both** the follow camera and the own `ShapeSource` geometry. With `nav.pipeline` off it is the raw fix (identical to M1); with it on both read the same chased point — no second smoothing clock, no compounded prediction. The narrow-dep memo is unchanged, so the GL source is not re-parsed per render.

**Validation:** 68/68 across `navState`/`liveFlow`/`mapScreen`; tsc + lint clean. Flag remains **OFF** (acceptance gates in C4b).

**Next:** C4b — measure the real integrated path (TrackingService → NavState → camera/marker), then decide the flag.

### C4b — integrated acceptance (real path, `predictPublish` OFF)

**Path exercised:** `TrackingService` (real EKF, IMU, predictPublish off) → `NavStateAdapter` (snap + motionTrack) → `CameraController.follow`. Tracking-output and displayed-output errors measured **separately** against ground truth, p50/p95 in metres.

| scenario | tracking along p50/p95 | tracking cross p50/p95 | displayed along p50/p95 | displayed cross p50/p95 (max) |
|---|---|---|---|---|
| S1 | 0.8 / 2.4 | 1.4 / 4.8 | 3.1 / 6.8 | **0 / 0 (0)** |
| S11 drift+bursts | 1.9 / 3.9 | 5.4 / 18.8 | 3.0 / 7.1 | **0 / 0 (0)** |
| S13 launch | 4.3 / 10.9 | 1.7 / 8.2 | 11.9 / 18.7 | **0 / 0 (0)** |

**Gates.** Cross-track / burst survival: **PASS** — the displayed point is on the route for 100 % of frames (max 0.0 m) even through S11's 20 m multipath bursts. Wrong-road capture (S6) is structurally satisfied for the same reason (the snap only accepts the active route). **Along-track: FAIL** — the chase adds 2–8 m of lag (S13 18.7 m p95 vs the 5.5 m limit; S1 6.8 vs 4.6). G1–G3 unaffected (controller untouched).

**Decision:** `nav.pipeline` stays **OFF** (rule 8). The failure is the motionTrack chase lag at speed transients — the same transient that C1-G owns; fixing it once fixes both. Numbers above are the evidence.

**Next:** C1-G trace (stop transient) with the four questions answered, then D1/D2/D3.

### C1-G — the four questions (analysis, no repair yet)

**(1) Stop transient trace (S13/S3, no-IMU).** Raw Doppler followed the truth within 0.2 m/s; the *published* speed lagged 5–7 m/s for ~8 s because `P[10]` had collapsed and the gain sat near 0.05. Position innovation at the stop was 5–15 m per fix (under the 30 m plausibility gate, so no spoof), hold inactive (speed > 0.7), covariance small, published position ahead of the truth on deceleration and behind on launch.

**(2) The 48.8 m vs 5.5 m comparison.** 48.8 m is the **p95 of the along-track error** over all 26 one-second ticks of S3 (i.e. 1–2 samples late in the deceleration); 5.5 m is the gate for that scenario's cruise speed (`15 m/s × 0.3 s + 1`). They are the same units (metres of along-route error) but the gate is *speed-relative* and evaluated with the cruise speed while the failure occurs while the rider is stopping — the comparison is honest but the metric is strict at a stop (at 0 m/s the allowance is 1 m).

**(3) Why 33 vs 61 writes/min.** Three different quantities: camera writes = `setCamera` calls (dead-band gated); tracking publishes = one per tick (always 60/min); accepted fixes = GPS callbacks that survive the consensus/spoof gate. With `predictPublish` off, the published *position* is the state at the last accepted fix, so a frozen or duplicate position produces no camera write (dead-band) — writes fall to ~33/min without any change in publish rate. The number that changed is **camera writes**, not publishes.

**(4) K-floor consistency.** The first fix `K = max(P,σ²)/(max(P,σ²)+σ²)` forced a gain the covariance update did not share. Replaced with the consistent form: **inflate `P[10]` to σ² before the update**, then `K = P/(P+σ²) ≥ 0.5` from the actual P. Posterior variance is bounded at ≥ σ²/2 (no fake certainty), verified by a 40-update noisy-Doppler test (`modules/tracking` 175/175). Effect on the integrated path: S1 tracking along p95 2.4→3.2 m, S13 10.9 m unchanged; displayed unchanged (18.7 m p95) — so the floor was not the cause of the displayed lag.

### D1 — G7 truth-versus-published classification (holdFix ON)

**Method:** S3/S7 through the real `TrackingService`, both IMU modes, holdFix on and off, `predictPublish` **OFF** (field config). Every tick read from the service's own debug trace: published step, truth step, per-tick allowance `max(truthSpeed × dt × 1.5, 4 m)`, innovation, hold state, platform/filter speed, spoof flag.

| run | max step | max truth step | max excess vs speed allowance | truth-criterion violations | spoofs |
|---|---|---|---|---|---|
| S3 imu holdFix **on** | 15.9 m | 16.5 m | 4.4 m | **0** | 0 |
| S3 imu holdFix off | 52.2 m | 16.5 m | 48.2 m | 2 (worst 52.2 m at 0 m/s) | 0 |
| S3 noimu holdFix **on** | 22.5 m | 16.5 m | 4.5 m | **0** | 0 |
| S3 noimu holdFix off | 60.3 m | 16.5 m | 38.0 m | 3 (worst 60.3 m) | 0 |
| S7 imu holdFix **on** | 29.9 m | 31.3 m | 0.0 m | **0** | 0 |
| S7 imu holdFix off | 30.0 m | 31.3 m | 2.2 m | 0 | 0 |
| S7 noimu holdFix **on** | 41.8 m | 31.3 m | 0.0 m | **0** | 0 |
| S7 noimu holdFix off | 75.1 m | 31.3 m | 35.6 m | 4 (worst 75.1 m) | 0 |

**The 12.8 m figure was excess over the allowance, not displacement.** The speed allowance is sampled at the tick's end speed, so it under-counts a decelerating second: the four failing ticks with holdFix on are all `legit` (published step ≤ truth step; the puck was behind and closed part of the gap while braking, worst 8.9 m step against a 4.5 m truth step). The artificial case is unmistakable in the holdFix-off rows: 52–75 m in one tick while the rider moved 0.

**Corrected gate (simulator-only, documented):** `published step ≤ truth step × 1.5 + 4 m`, evaluated per tick. It passes with holdFix on in all four runs and still fails 2–4 ticks with it off, so it is not a relaxation that hides catch-up. Ground truth never enters production code. Stop overshoot, creep and spoof checks unchanged (0 spoofs).

**Decision:** **`tracking.holdFix` ON.** Published step never exceeds real displacement; the camera therefore cannot jump more than the rider moved.

### motionTrack repair + S6 — the camera now tracks the input instead of lagging it

**Isolated diagnosis** (timestamped ground truth, no tracker error, evaluated at the same instant):

| case | factor 0.8 (old) p50/p95/max | factor 1.0 p50/p95/max |
|---|---|---|
| constant 12 m/s | 2.4 / 6.2 / 12.0 | **0 / 6.0 / 12.0** |
| launch 0→15 | 3.0 / 3.3 / 3.9 | **0 / 1.4 / 1.5** |
| brake 15→0 | 0.2 / 7.8 / 15.0 | 0 / 7.5 / 15.0 |
| 12 m/s, 500 ms stale input | 8.4 / 9.1 / 12.0 | 6.0 / 7.8 / 12.0 |

Two causes, both in the chase: (1) `PRED_FACTOR 0.8` leaves a permanent `0.2·v·T` lag (2.4 m at 12 m/s, exactly the p50); (2) `navState` passed `intervalMs 1500` on a 1 Hz stream, over-predicting 50 % every tick. Fixed in `navState` only (crew keeps 0.8): measured gap + factor 1.0. The residual `max 12` is the first-interval ramp — with no velocity history the first sample cannot predict; the brake overshoot (7–15 m) is the physics of predicting with a 1 s-stale Doppler speed, not a chase bug.

**Integrated path (real tracker, holdFix ON, `predictPublish` OFF):** tracking-output and displayed-output errors separately, per-tick allowance `speed × 0.3 s + 1 m`.

| scenario | tracking along p50/p95/max (violations) | displayed along p50/p95/max (violations, max excess) | displayed cross (max) |
|---|---|---|---|
| S1 | 0.9 / 3.2 / 3.6 (0/61) | 1.0 / 3.5 / 10.2 (**1/61**, 5.6 m) | 0 (0) |
| S11 | 2.9 / 6.7 / 9.7 (43/121) | 2.9 / 6.8 / 19.7 (**45/121**, 15.7 m) | 0 (0) |
| S13 | 3.5 / 11.9 / 12.4 (8/21) | 4.9 / 15.4 / 19.0 (**10/21**, 13.5 m) | 0 (0) |

The repair cut the displayed lag by 50–60 % (S1 p95 7.0→3.5, S13 20.5→15.4). Displayed is now within 0.1–3.5 m of the published input, so **the remaining failure is the tracker (C1-G), not the motion model.**

**Corrections to the C4b acceptance:**
1. S1 displayed p95 6.8 m **also failed** (limit 4.6 m at 12 m/s) — now 3.5 m p95, still 1 violation of 61 (the startup tick, 10.2 m).
2. Bounds are evaluated **per tick** at that tick's speed; the reported numbers are violation counts, max excess and max abs, not cruise-speed constants.
3. **S6 is a real failure, not structural:** riding the parallel road 20 m east with the main route active, the puck was captured for **11/12 s at ~20 m from the rider** (`SNAP_MAX_DIST_M 25`), releasing **1 s** after re-entry. Active-route-only snapping does not protect against the wrong parallel road.
4. **Cross-track 0 m proves projection onto the line only.** It says nothing about route association (S6 fails) or along-track position (S13 15.4 m). Both are now reported separately.

`nav.pipeline` stays **OFF**.

### D2 — realistic IMU model (bias, noise, scale, tilt) and the heading-Q fix

**Harness:** `sim/imuModel.ts` — yaw-rate bias ±1.5 °/s, 0.5 °/s RMS white noise, 2 % scale error, 20° tilted mount. Frame handling: the harness feeds the values the service already expects (world-frame yaw rate, bearing-projected forward acceleration), so the tilt is applied where it physically acts — a residual `cos(tilt)` on the forward acceleration — not double-applied to the yaw rate. Bias sign tested both ways, deterministic seeds 11/22/33, S12 through the real pipeline.

**First result: FAIL.** S12 lateral p95 9.07 m (imu+) / 8.13 m (imu−) vs 6.44 m GPS-only → +2.6 m over the 1 m allowance. With the tilt removed the failure persisted (9.97 / 8.82), ruling out the frame transform and sign/units: the cause is the **1.5 °/s bias**, which the filter trusted because `Q[15] = (1°)²/s` claimed the gyro was nearly perfect.

**Fix (production, supported by the data):** `Q[15] = (2°)²/s` (`modules/tracking/src/ekf.ts`). With a real gyro the position/Doppler update now outvotes the biased rate.

| S12 lateral p95 (mean of 3 seeds) | no-IMU | imu+ | imu− |
|---|---|---|---|
| Q[15] = 1 (old) | 6.44 | 9.07 | 8.13 |
| **Q[15] = 4 (new)** | 6.44 | **6.03** | **5.61** |

S1 improved too (11.87 → 9.05 m). **Gate PASSES** (both signs within 1 m of GPS-only, in fact better). Tracking suite 175/175; app map suites green.

**Regression recorded:** S11 (20 m drift bursts) displayed cross-track p95 rose 0 → 30.7 m at the new Q — the snap's 25 m acceptance radius rejects the burst and the marker follows the drifted fix. That is a snap-association/hysteresis defect (C4), not a reason to keep a biased-gyro filter; `nav.pipeline` is OFF so nothing ships.

### D3 — reproducible sigma sweep (no eligible candidate; keep the current constants)

**Grid:** accel σ {1,2,3,4,6} m/s² × yaw σ {20,40,60,90} °/s, plus the production baseline (σ_a 0.1, σ_ω 2). Scenarios S1/S3/S7/S12, IMU with bias/noise/scale/tilt, seed 11. Mapping documented in the test: `Q[10] = σ_a²·dt²`, `Q[15] = σ_ω²·dt²`, dt = 1 s (the tick), matching `speed' = speed + a·dt` / `heading' = heading + ω·dt` in `Ekf.predict`.

| config | cross p95 (m) | along p95 (m) | score | NIS trips | spoofs |
|---|---|---|---|---|---|
| **production (a 0.1, w 2)** | **8.75** | **19.78** | **114.1** | **4.8 %** | 0 |
| a 1, w 20 | 9.98 | 21.11 | 124.4 | 2.9 % | 0 |
| a 1, w 40 | 11.87 | 21.39 | 133.0 | 2.9 % | 0 |
| a 1, w 60 | 12.67 | 21.27 | 135.8 | 3.3 % | 0 |
| a 1, w 90 | 13.76 | 21.09 | 139.4 | 2.9 % | 0 |
| a 2–6, w 20 | 9.97 | 21.15 | 124.5 | 2.9 % | 0 |
| a 2–6, w 40 | 11.87 | 21.38 | 133.0 | 2.9 % | 0 |
| a 2–6, w 90 | 13.75 | 21.08 | 139.3 | 2.9 % | 0 |

**Findings.** (1) Accel σ from 1 to 6 changes nothing (≤0.02 m): at 1 Hz a fresh fix arrives every tick, so the prediction contributes less than the update and Q[10] is nearly unobservable. (2) Yaw σ matters for cross-track (9.98 → 13.76 m as it rises) and the production σ_ω = 2 °/s is the best of all tested. (3) **No config meets the NIS ≤ 2 % constraint** — 2.9–4.8 % everywhere, i.e. the trip rate is set by R and the innovation gate, not by these sigmas. Per the rule, the sweep reports that rather than relaxing the constraint.

**Decision:** keep the production constants (best accuracy, and D2's Q[15] = 4 = σ_ω 2 °/s). The along p95 (19.8 m) is inflated ~1 tick by comparing published fix *i* with truth at *i* s while the service publishes one tick later; it is consistent across configs, so it does not affect the ranking, but it is why these numbers are not used as an accuracy gate.

**Reproducibility:** `app/__tests__/sigmaSweep.test.ts`, deterministic seeds, fake clock, no wall-time dependence.

### Item 0 — escape hatches for every unflagged tracking change

Five changes since the last installed APK had no kill switch. All are now flags, default ON, with the **old behaviour restored when OFF**, and all are in the Safe Mode set (verified: `POST_M1_FLAGS` now contains them).

| flag | ON (current) | OFF (pre-change behaviour) |
|---|---|---|
| `tracking.realDt` | real elapsed dt clamped 0.2–2.0 s | nominal `tickMs/1000` |
| `tracking.cleanInput` | drop >35 m and stale/out-of-order fixes | fuse whatever the consensus accepts |
| `tracking.vehicleModel` | speed/dt-scaled Q + Huber S inflation | flat Q, no Huber |
| `tracking.spoofGate` | spoof only on physical implausibility | NIS alone |
| `tracking.headingQ4` | heading Q (2°)²/s | (1°)²/s |

**Validation** (`modules/tracking/test/escapeHatches.test.ts`, 5/5): real dt 2 s vs nominal 1 s observed at `predict`; a 50 m fix dropped vs fused; heading variance growth differs by exactly the Q delta; speed-Q growth ratio 2× at 15 m/s vs flat; a steady 20 m offset flags on NIS alone (tick 3) and never flags with the gate. Tracking suite **180/180**.

**Mock-location detection is not gated:** the `mocked` provider path still rejects the fix regardless of `cleanInput`.

### Item 2 — G6 stop overshoot (and a scenario bug that inflated every S3 number)

**G6 result with `navState` factor 1.0:** stop overshoot **IMU 2.3 m, no-IMU 0.0 m** (gate ≤ 3 m) — **PASS**. Max ahead elsewhere 12.3 m at the first tick (startup, no velocity history) and max behind 9.3 / 59.5 m (the C1 along-track lag; no-IMU is worse because prediction is off and the puck trails a stale fix).

**Three real causes found, in order:**

1. **Scenario bug (test fixture, not production):** `stopAndGo` extrapolated its deceleration parabola *past* the stop, so for the last 5 s of S3 the "stopped" rider moved **backwards** at up to 12 m/s. Every S3 along-track number to date (including the 48.8 m C1 gate and the D1 12.8 m) was measured against a truth that reversed. Clamped at s = 20 (parked). S3-based numbers below are re-measured.
2. **Motion model overshoot:** the chase extrapolated with the *current* speed. It now uses the average of the last two samples and predicts nothing when the deceleration is below `PRED_DECEL_CUTOFF` — physically the constant-acceleration position.
3. **Integration order (under `tracking.vehicleModel`):** `Ekf.predict` advanced position with the pre-update speed and then applied the acceleration, overshooting a braking rider by `|a|·dt²/2`. Now trapezoidal (`(v + v+adt)/2 · dt`). This is the C1-F hypothesis, finally justified by the G6 measurement rather than speculation.

**Harness:** the IMU is now fed the real longitudinal acceleration for the interval the next tick integrates (it was `pushImu(0, 0)` — telling the filter a braking rider was still at full speed).

**Re-measured D1 (post-fix):** holdFix ON still has **0** truth-criterion violations in all four runs; OFF now has 1 (S3 imu) and 3 (S3 noimu) with 51–60 m catch-ups. `tracking.holdFix` stays ON.

### E — diagnostics MVP (s2)

**Added:** `services/mapDiagnostics.ts` (bounded ring buffer of the last 50 errors, counters, one-time mock-location event, `diagnosticsText()`), `screens/map/DiagnosticsScreen.tsx`, registered as `Diagnostics`, opened by **long-pressing the compass** (deliberate, no visible UI change).

**Contents:** effective flag values (base + Safe Mode + breaker reason), Safe Mode switch (persisted), breaker log (last 10), counters, last errors, mock-location explanation, one Copy button. The copy is capped at **8 192 bytes measured with `TextEncoder`**, dropping the oldest errors first and then truncating on a code-point boundary.

**Mock location:** the service still rejects a `mocked` fix before the consensus and now calls `onMockLocation`; `rideTracking` bumps the counter and the map shows the one-time toast *"Mock location detected: your position is not being shared"* — the wording matches the code (the fix is never fused or published). The screen also documents that some Android GNSS integrations deliver positions through the mock-provider API.

**Validation:** 3/3 tests — 50 × 400-byte errors stay under 8 KB and keep the newest; Safe Mode flips every post-M1 flag off while `camera.controller` stays on; the screen renders the counter and the notice. `mapScreen`/`liveFlow` 55/55 still green. Also removed a pre-existing lint error (`flushCount` dead `let` in `mapDebugLog.ts`).

**Not done:** no error capture outside the map error boundary (a global JS handler is a separate decision), and the ride recorder's 1 Hz history is not included (privacy).

### C1-G — per-tick gate (fails; `tracking.predictPublish` stays OFF)

Gate rewritten as specified: along-track error measured **per tick against that tick's own speed** (`speed(t)·0.3 s + 1 m`), all ticks including startup, both IMU modes, real `TrackingService` with the published fix at publication time.

| scenario | p95 | max | violations | max excess |
|---|---|---|---|---|
| S1 imu | 3.2 | 3.6 | **0/61** | 0.0 |
| S1 noimu | 3.2 | 3.6 | **0/61** | 0.0 |
| S3 imu | 6.3 | 12.3 | 12/26 | 10.4 |
| S3 noimu | 15.3 | 15.3 | 18/26 | 14.3 |
| S13 imu | 5.1 | 11.9 | 2/21 | 9.8 |
| S13 noimu | 10.9 | 11.9 | 8/21 | 9.8 |

**Three distinct causes, none of them a motion-model bug:**
1. **First fix (S3):** 12.3 m at t = 1 s is the initial GPS sample (5 m σ) *defining* the filter's start position; the allowance at 3 m/s is 1.9 m. No filter can beat its first fix; a startup allowance would have to include the reported accuracy.
2. **Braking tail (S3):** the published point ends a 3 m/s² stop ~6 m ahead and the stationary hold then freezes it (the hold is deliberate — it is what stops the parked puck wandering). This is the position-update gain under a deceleration at 1 Hz, not extrapolation: the trapezoid fix already removed the `|a|dt²/2` part.
3. **no-IMU:** with prediction off by design, the published position is one tick stale; at a launch (3.75 m/s²) that is 3.75 m against a 1.9–2.1 m allowance.

Two repairs were already spent (speed-gain floor in C1-F2, trapezoid in item 2); per rule 8 the flag stays **OFF** and the gate stays open. S1 passing 0/61 in both modes shows the cruising case is fixed; the remaining failures are startup noise and deceleration, both documented above with numbers.

### 1 — scenario sanity guard

`__tests__/scenarioSanity.test.ts` validates EVERY scenario at 100 ms: speed ≥ 0, |accel| ≤ 6 m/s², no teleport (step ≤ max speed·dt·1.5 + 0.5 m), displacement within 1 % of ∫speed dt, and no unscripted heading jump > 90 °/s.

| scenario | path | ∫speed | drift | maxAccel | neg | teleport | jumps |
|---|---|---|---|---|---|---|---|
| S1 | 720.0 | 720.0 | 0.00 % | 0.0 | 0 | 0 | 0 |
| S2 | 240.0 | 240.0 | 0.00 % | 0.0 | 0 | 0 | 1 (scripted 90°) |
| S3 | 225.0 | 225.0 | 0.00 % | 3.0 | 0 | 0 | 0 |
| S6/S7/S11/S12/S13/S14 | — | — | 0.00–0.02 % | ≤ 3.8 | 0 | 0 | 0 |

No scenario needed fixing beyond the S3 clamp already committed in item 2 of the previous run. The S3-based gates were re-run after that fix: G7 (holdFix ON 0 violations, OFF 1–3 catch-ups), G6 (0.0 m), C1 (below), mapSimReal (G1 overlaps 0), S14 (no stall).

### 2 — C1 redefined by window; predictPublish ON

Gate: ON p95 ≤ OFF p95 + 0.5 m in **every** window, plus cruise p95 ≤ v·0.3 s + 1 m, S1/S3/S13, both IMU modes, per tick.

| run | warm-up OFF → ON | cruise OFF → ON | stop OFF → ON |
|---|---|---|---|
| S1 imu | 7.8 → 7.8 | 3.5 → 3.5 | — |
| S1 noimu | 41.3 → **7.8** | 57.1 → **3.5** | — |
| S3 imu | 12.3 → 12.3 | 5.3 → 5.3 | 15.2 → 15.2 |
| S3 noimu | 29.1 → **12.3** | 57.4 → **3.1** | 48.7 → **9.4** |
| S13 imu | 11.9 → 11.9 | 5.1 → 5.1 | — |
| S13 noimu | 35.3 → **11.9** | 63.5 → **2.9** | — |

**Gate PASSES** (IMU cruise 5.3/5.1 vs a 5.5 limit is the tightest). The per-tick absolute bound in `mapAlongDiag` is now a **diagnostic**, not a gate: it can never pass at the first fix (that fix *defines* the position, so its 5 m noise is the error) or through a 3.75 m/s² launch.

**Stop defect repairs (all measured, not assumed):**
1. **No prediction while the stationary hold is engaged**, and none while `accelForward < -2 m/s²` (hard braking). Previously the tick extrapolated with the pre-stop speed and the hold froze the result.
2. **The hold anchor uses the fused (unpredicted) position**, guarded against non-finite values.
3. **The no-IMU prediction uses the fresh platform Doppler speed** (via the acceleration that lands on it) instead of the filter's lagging speed: the filter's 0.5 gain at 1 Hz left the published point 8–13 m behind for 10 s.
4. **Position process noise 0.1 → 1.0 m/s** (`0.5·a·dt²` at a 3 m/s² design acceleration). With the old value the position gain was 0.04 and an 8 m launch error took 10 s to correct.

**G6 re-measured after these changes: stop overshoot 0.0 m IMU and 0.0 m no-IMU** (gate ≤ 3 m). D1/G7 re-run: holdFix ON still 0 truth-criterion violations.

**`tracking.predictPublish` is now ON.** Tracking 182/182, all touched app suites 98/98, tsc + lint clean.

### C4 a/b/c — snap association (S6, S11 and the new S15)

**(a) Accuracy-scaled radius:** `clamp(2.5 × accuracy, 10, 35) m` replaces the fixed 25 m (`SNAP_MAX_DIST_M` 25 → 35 with a floor). The accuracy is plumbed from `VerifiedLocation.accuracy_m` through `useNavState` → `NavPipeline.update(fix, route, now, accuracyM)`.

**(b) Heading compatibility:** above 3 m/s, a route association is rejected when the segment bearing (100 m lookahead) differs from the course by more than 35°.

**(c) Hysteresis:** while snapped, a deviation keeps the puck moving **along the route at the last good speed for up to 8 s**; past that it releases to the free position (the existing motion track eases it over one interval). Re-snapping needs **3 consecutive fixes** inside the radius. The first-ever fix snaps without hysteresis.

**New S15 (crossing road at 90°, flyover):** the rider passes within 5 m of the route line but is never on it.

| gate | result |
|---|---|
| **S6** not captured ≥ 90 % after 2 s | **8/8 frames (100 %)** within 3 m; the only off-route frames are the first 2 s and the lane-change tick |
| **S11** within 2.5 m of the route ≥ 95 % incl. 6 s bursts | displayed cross **p95 0 m**, max 5.9 m (was 30.7 p95 / 38.5 max after D2) — ≥ 95 % at 0 m |
| **S15** no capture | **0 captures**, worst rider-relative error 8.1 m (the publication lag), min distance to the route 0.2 m at the crossing |
| S6 capture before (a) | 11/12 s at ~20 m from the rider |

Along-track is unchanged by these (it is the C1/motion-model path): S11 displayed along p95 7.3 m. `nav.pipeline` is still **OFF**; nothing ships.

**Not done:** (d) the radius×hold sweep {1.5,2,2.5,3} × {4,6,8,10} over S6/S11/S15 — the values above use 2.5×/8 s and are the first working point, not a tuned optimum.


### A2 — nav.pipeline ON (the shared state now drives the camera and the marker)

`nav.pipeline` is **ON**. The follow camera aims at the chase **target** (the one-interval
prediction) and the own marker draws the eased point — both from the same `NavState`, so
there is one predictor and no compounded latency. `liveFlow` camera tests now pin the M1
contract with `setFlagOverride('nav.pipeline', false)`; the ON contract is covered by
`navState`, `navS6`, `navIntegration`.

Numbers with the flag ON: S6 100 % not captured (noise-free) / 90 % noisy, S11 cross
p95 0 m (max 5.9), S15 0 captures, S1 displayed along p95 3.8 m, G1–G3 green,
liveFlow 35/35, tracking 182/182, tsc + lint clean.

**Device: UNVERIFIED.** The next APK is the first with the pipeline on.

### A3 — own marker (layer mode)

One ShapeSource, four layers, all from the shared `NavState`: **accuracy halo** (reported accuracy in metres converted per zoom stop, latitude-aware), **"you" ring** (white 3 px), **avatar disc** from `riderMarkerLook` (the same look table as the crew: colour, ring, ink), and a **heading chevron** rotated map-relative (`textRotate: heading`), so it points along the rider's course at any camera bearing. The old three-circle puck is gone; a solo ride shows exactly this one marker.

**Validation:** `mapScreen` + `liveFlow` 55/55, tsc + lint clean. `riderMarker.test.tsx` still fails — pre-existing (confirmed on a clean stash), unrelated to the own marker.

**Device: UNVERIFIED** (no install).

### A4 — crew layer (MotionTrack, ≤30 Hz)

One `rider-markers` ShapeSource painted imperatively at ≤30 Hz (33 ms). Each rider has a `MotionTrack` (first sample no slide-in, >150 m gap snaps/reconnect); positions come from the live riders store. Upright avatar (icon/initials) + separate `rider-headings` arrow (`textRotate: heading_deg`). `crew.motion` ON; GL order crew < own; speaking > others via `symbol-sort-key`/draw order; SOS remains native MarkerViews. All marker states, SOS/far/speaking looks, names, profiles, uplink and info card preserved.

**Validation:** `riderMarker` 11/11, `mapScreen`+`liveFlow`+`useGroupRideSocket` 73/73, tsc clean, lint 0 errors. **Device: UNVERIFIED.**

### A5 — foreground service survives screen-off (no new dependency)

**Dependency check:** none needed — the native `RideService` module already existed; the defect was that `startForeground` never passed a service **type**, which Android 14 (targetSdk 34) requires when the manifest declares `foregroundServiceType="location"` (it does, with `FOREGROUND_SERVICE` + `FOREGROUND_SERVICE_LOCATION` + `ACCESS_BACKGROUND_LOCATION` already present). `startForeground(id, notification, FOREGROUND_SERVICE_TYPE_LOCATION)` on API 29+, unchanged below. **No new library** (the spec's `notifee`/TTS allowance stays unused).

**Lifecycle:** the service now follows the same active-ride definition as tracking (`meetup || live`, was `live` only), so the notification and the 1 Hz tick start and stop together — one effect, no drift.

**Validation:** `:app:compileReleaseKotlin` **compiles** (Gradle exit 0); `rideLifecycle` 18/18 with the new contract (starts at meetup, no double start at live, stops on leave); tsc + lint clean.

**Device: UNVERIFIED** — "screen off 2 min keeps tracking" needs the ride test.

### A6 — gpsWeak plate + dead-reckoning wiring (`nav.gpsWeak` ON)

**Wiring:** the adapter exposes `isWeak(now)`; while weak, `useNavState` ticks once a second so the dead-reckoned point keeps moving between fixes and **freezes at the 6 s cap** (the store only re-rendered on fixes — exactly when there were none). `liveStatus` gains a `gps-weak` plate — *"GPS weak ∙ Position is a dead-reckoned guess"* — slotted after "Finding you" and below "No signal" (a lost socket still outranks it). Gated by `flag('nav.gpsWeak')`, now **ON**.

**Validation:** adapter weak at 3.5 s, advancing at 4 s, frozen at 9 s == 6 s state; plate appears only when wired and yields to `no-signal`; hook/plate/map suites 70/70; tsc + lint clean.

**Device: UNVERIFIED.**

### A7 — speed-adaptive zoom (`nav.zoom` ON)

`speedZoom()` in `cameraController.ts` (the controller module owns the logic; the controller stays the only writer): interpolate `ZOOM_TABLE` at the rider's speed, add `MANEUVER_ZOOM_BOOST` when a planned stop is within `MANEUVER_ZOOM_DIST_M`, and slew at most `ZOOM_SLEW_PER_S × min(dt, 5 s)` per write — a long gap can never jump the zoom. MapScreen feeds it via the controller's `followZoom` getter; nothing else changed.

**Validation:** table interpolation (rest → 18 within the slew cap; 25 m/s → 16 after slew), boost direction, slew cap under a 60 s gap; `liveFlow`/`mapScreen`/`navState` 79/79; tsc + lint clean. The M1 camera-contract tests pin both `nav.pipeline` and `nav.zoom` OFF.

**Device: UNVERIFIED.**

### A8 — QA build, flag table, device checklist

**Flag table (effective):**

| flag | state | drives |
|---|---|---|
| `camera.controller` | ON | every camera write through one controller |
| `camera.compass` | ON | compass + north reset |
| `nav.pipeline` | **ON** | snap/heading/motion state for camera + own marker (A2) |
| `tracking.holdFix` | ON | bounded published step + hold measurements |
| `tracking.realDt` | ON | real elapsed dt (escape hatch) |
| `tracking.cleanInput` | ON | drop >35 m / stale fixes, 5 s rescue + `gpsWeak` |
| `tracking.vehicleModel` | ON | speed-scaled Q, Huber, trapezoid predict |
| `tracking.spoofGate` | ON | spoof on physical implausibility |
| `tracking.headingQ4` | ON | heading Q (2°)²/s |
| `tracking.predictPublish` | ON | no-IMU publish-time prediction (C1 windows) |
| `nav.gpsWeak` | **ON** | weak plate + 1 Hz dead-reckon tick (A6) |
| `nav.zoom` | **ON** | speed table + maneuver boost, slew-limited (A7) |
| `own.overlayMarker`, `crew.motion` | OFF (A3 uses layer mode; crew painting is in the overlay) |
| `nav.voice`, `nav.alternates`, `search.*`, `style.autoDayNight`, `sim.enabled` | OFF (Phase B / deferred) |
| `MAP_DEBUG_LOG` | false |

Safe Mode still turns every post-M1 flag off; QA per-flag switches are on the Diagnostics screen.

**Device checklist (all UNVERIFIED until the ride):**
1. Cold start: intro, tap-to-skip, follow engages after it.
2. Follow glide, puck above the middle third, no swim at rest.
3. Own marker: halo/ring/chevron readable, chevron points along travel through bends.
4. Crew pack: five riders incl. self, upright avatars, arrows settle, ≤30 Hz.
5. GROUP: fits everybody, returns to follow ~8 s after the gesture.
6. **Screen off 2 min on an active ride: tracking + notification survive** (A5), no duplicate service.
7. GPS weak: airplane-mode 5 s → "GPS weak" plate, puck dead-reckons ≤6 s then freezes, recovery closes ≤1 s.
8. SOS + gap states still surface on the plate.

**Build command:**

```bash
cd app/android && JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home ./gradlew assembleRelease
# artifact: app/android/app/build/outputs/apk/release/app-release.apk
# install:  adb install -r app/android/app/build/outputs/apk/release/app-release.apk
```

Sanity before build: tsc + lint clean, 129/129 map/tracking suites, 182/182 tracking.

**Artifact (verified on disk, not installed):** `app/android/app/build/outputs/apk/release/app-release.apk`,
80 307 560 bytes, built 2026-11-07 14:41, contains 2 `classes*.dex` (valid zip). The Kotlin
change compiled in the same task (`:app:compileReleaseKotlin` exit 0). **Installation and
every device item remain UNVERIFIED.**

### B1 — step ETA, speed-scaled off-route, arrival HUD

**ETA:** `remainingMinutesFromSteps()` walks the server's `turn_steps`, prorates the step the rider is inside, and sums only what is ahead — the old number scaled the whole-route ETA by the remaining *share*, which assumes uniform speed. Falls back to the proportional value when a route has no steps (the two-point straight-line estimator), so the HUD keeps its "estimated" honesty.

**Off-route:** threshold `max(30 m, 2 × accuracy, 2.5 × speed)` per call, 5 s hold unchanged. At 20 m/s the old 30 m was one second of riding; with a 20 m fix it was inside the noise. The parked-bike guard (only judge while moving) is untouched.

**Arrival HUD:** a green `arriving` plate inside 200 m ("Arriving · 150 m"), below `gps-weak` so a dead-reckoned position never claims arrival. The Arrive screen still owns the actual arrival.

**Validation:** 5/5 new tests (proration at 0/50/100 %, fallback, threshold math, plate priority, 5 s hold); `mapScreen`/`liveFlow`/`navState` 76/76; tsc + lint clean.

**Device: UNVERIFIED.**

### B2 — Ola freeSnap: server proxy + client ready, **flag OFF (blocker)**

**Capability verified:** Ola Maps documents `GET https://api.olamaps.io/routing/v1/snapToRoad?points=lat,lng|…&enhancePath=false&api_key=…` with an `X-Request-Id` header (maps.olakrutrim.com/docs/roads-apis/snap-to-road-api). The server already holds `OLA_MAPS_API_KEY` (never in the APK).

**Server:** `providers/ola_snap_provider.js` + `POST /snap` (auth + its own rate-limit bucket). Batches at the documented 100 points, retries 429 twice with backoff, 8 s timeout, and parses the body defensively (`snappedPoints[].location`, `snapped_points`, or GeoJSON `features`; `originalIndex` restores order). An unrecognised body, a 4xx/5xx or a timeout returns `null` → **503**, never a fabricated position. 7 new `node --test` cases; server suite **291/291**.

**Client:** `utils/freeSnap.ts` — bounded batch (100), offset clamped to 25 m, exponential decay with a 10 s tau, hard staleness at 5 s, one 429 retry, wrong-length responses rejected. 4/4 tests.

**Blocker (recorded, not worked around):** the provider's **response body could not be verified live** from this environment — the parse handles the three plausible shapes, but until one run with the real key confirms which one Ola returns, wiring the offset into the puck would be guessing. **`nav.freeSnap` stays OFF.** The one-line unblock: run `POST /snap` against the live server with 3 points, then confirm/repair `parseSnapResponse` and flip the flag.

### B5 — voice guidance: **BLOCKED (dependency), no code**

**Dependency check (spec §8 allowance):** the app has **no** TTS/speech package (`package.json` has no `react-native-tts`/speech entry; `node_modules` confirms none installed). Adding one means a new **native** dependency on RN 0.73 + old architecture + Hermes, a Gradle rebuild and audible verification — none of which can be done or verified from here, and the standing rule is no new dependency without that compatibility check.

**Not attempted:** no stub player, no silent no-op flag that would look implemented. `nav.voice` stays **OFF**.

**Unblock:** pick `react-native-tts` (or a maintained equivalent), verify it builds on RN 0.73/old-arch/Hermes, then implement behind `nav.voice`: ~20 s ahead bounded 150–600 m, repeat at 50 m, discard stale, duck under PTT/VOX, persisted mute.

### B2 — live probe captured; parser verified against the real body

**Command (from `modules/routing-eta/server`):**

```bash
node scripts/ola-snap-probe.js
```

It loads `server/.env` (real env wins), takes **three consecutive moving fixes from `docs/ride-capture/filtered.csv`**, and sends **one** request through the same `buildSnapUrl()` the `/snap` proxy uses. Writes status, headers and the raw body to `docs/map/snap-probe.json`; the API key is redacted in the URL and never printed or written.

**Result:** `200`, body `{status:"SUCCESS", snapped_points:[{location:{lat,lng}, snapped_type, original_index}]}`. The parser already handled this shape (`snapped_points[].location` + `original_index`); a new test now parses the **recorded live body** so the shape is pinned by evidence, not by guesswork.

**Server suite 292/292.** `nav.freeSnap` stays **OFF** as instructed — the remaining gate is a device run, not the response shape.

### B5 — voice guidance with our own Kotlin TextToSpeech (no new dependency)

Replaces the earlier BLOCKED record. Nothing third-party was added.

**Native (`TtsModule.kt` + `TtsPackage.kt`, registered in `MainApplication`):** `speak(text)`, `stop()`, `isReady()` (engine initialised **and** the default locale available), audio focus with `AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK` (API 26+ `AudioFocusRequest` with `willPauseWhenDucked=false`, legacy path below), focus abandoned on utterance end/stop, engine stopped+shut down in `invalidate()`. A half-initialised engine can never crash a ride. **`:app:compileReleaseKotlin` passes.**

**JS (`services/voiceGuidance.ts`):** trigger = `clamp(speed × 20 s, 150, 600) m`; one announcement per maneuver plus a repeat at 50 m; a new instruction replaces an older one; while crew PTT/voice is active the instruction is **deferred (one, not a queue)** and spoken on release only if still fresh (< 4 s); persisted device-local mute; `instructionText()` rounds to 50 m (10 m under 100 m).

**Settings:** Display → "Voice guidance" toggle (on = speaking enabled), default OFF, with the existing prefs UI.

**Flag:** `nav.voice` stays **OFF** until the audible device check. The scheduler is fully wired, so the flag flip is the only remaining step.

**Validation:** 5/5 scheduler tests; map/live/voice suites 93/93; tsc + lint clean; Kotlin compiles. **Audible behaviour UNVERIFIED** (no device).

### B3.1 — off-screen crew chips (`crew.chips`, tap to focus)

Pure `offScreenChips()` in `liveGeometry.ts`: riders outside the visible bounds (with a 12 % edge margin so a half-visible marker is not duplicated) get a chip placed where the bearing from the viewer crosses the viewport edge, nearest first, capped at 6. The bounds are polled from the **MapView** ref at **2 Hz** (500 ms) — the map ref, not the camera ref; never per frame.

Tapping a chip issues one `RIDER_FOCUS:<id>` camera write through the controller (single-flight, `easeTo`, `REENTRY_MS`) and arms the existing 8 s auto-return, so gestures/FOLLOW regain control exactly as they do after the compass.

**Validation:** 4/4 chip tests (inside/outside, bearing/edge, sort+cap, no own fix); map/live suites 75/75; tsc + lint clean.

**Device: UNVERIFIED.** B3.2 (rider strip) and B3.3 (`RIDER_FOCUS` persistence/gesture return) remain.

### B2 — freeSnap ON with usage caps

**Caps added before flipping:**
- **client:** one call per **10 s** (was 5), **300 calls per ride** per rider then it stops and the puck keeps the raw position; a failed call **backs off 30 s** so a down provider is not retried every tick; the correction is **held flat for 15 s** (not decayed) and dropped when no fresh answer arrived, so the puck does not wobble between snaps.
- **server:** the `/snap` bucket is now its own **400/hour per uid** (`RL_SNAP_PER_HOUR`), so a free-riding rider cannot spend the route quota and a hot client gets `429` + `Retry-After`.
- **Diagnostics:** one line — `freeSnap: calls=12/300 lastOffset=8.4m capped=false`.

**Wiring:** while the pipeline says the rider is **off route** (`navState.onRoute === false`), MapScreen batches the raw fixes, requests a snap when due, stores the clamped offset and applies it to the **own marker and camera target** for as long as it is fresh. On route, the route snap owns the position and freeSnap stays out of the way. The session (calls/offset) resets per ride.

**Flag:** `nav.freeSnap` **ON**. Tests: 8/8 freeSnap, server 293/293 (quota math), diagnostics line covered.

**Device: UNVERIFIED.** What to watch on the ride: the puck should hold the road while free-riding, and Diagnostics should show calls climbing ~6/min, not ~12.

### B3.2 — rider strip (`crew.strip` ON)

Collapsible row of crew avatars, **leader first by along-route position**; gap to self is the along-route difference (straight-line fallback when either is >100 m off the line, and those riders sort last). **SOS pinned first and drawn red.** Collapsed shows 3 + a `+N` overflow chip; beyond 8 entries the rest collapse into overflow. Hidden entirely on a solo ride. Tap → the same `focusRider()` path as the off-screen chips.

**Validation:** 4/4 strip tests (ordering/gap, SOS pinning, off-route fallback + last, overflow + solo); map/live suites 66/66; tsc + lint clean.

**Device: UNVERIFIED.**

### B3.3 — RIDER_FOCUS follows the rider, and control comes back

Tapping a chip, strip entry or avatar (one shared `focusRider()`) does one `easeTo`, records `focusedRiderId`, then the camera **tracks that rider through the controller** on every new fix until control is taken back. Control returns on: any map gesture (`following` false), the FOLLOW/FIT button, GROUP, an SOS fit, the intro, or the **8 s auto-return** — each clears the focus and own follow resumes. The controller stays the only writer, so the single-flight/dead-band rules still bound every animation.

**Validation:** liveFlow adds a focus test that asserts **no two animated writes overlap (G1)**; GROUP/SOS/intro suites unchanged and green; 76/76 on the touched suites; tsc + lint clean.

**Device: UNVERIFIED.**

### B4 — alternates drawn, previewed locally (`nav.alternates` ON)

The server's `alternatives` are drawn **grey with their own casing, below the main line**, each with a `Fastest / Safest / Alternative · N min` label at its line centre. Tapping an alternative highlights **that** path in the accent colour (tap again to clear). This is a local, visual preview only: the route store, the group route, progress/ETA and the reroute logic all keep reading `route.path_points` and are untouched.

`drawableAlternates()` drops an alternative whose path duplicates the main line (the first entry usually does, which made the line flicker) and caps at three; `alternateLabel()` is the chip text. Both pure + tested.

**Validation:** 2 new tests (dedupe/cap, label); map/live suites 66/66; tsc + lint clean.

**Device: UNVERIFIED.**

### B6 — accessibility labels on the new controls

Audited every control this closeout touched and filled the gaps:

| control | label / state |
|---|---|
| compass | `Compass: reset the map to north` (existing) |
| FOLLOW / FIT | `Follow my location` / `Show the whole route` |
| GROUP | `Show the whole group` |
| off-screen chip | `Focus <name>[, SOS], <gap> away` |
| rider strip toggle | `Expand/Collapse the rider strip` + `accessibilityState.expanded` |
| rider strip entry | `Focus <name>[, SOS], <gap> away` |
| strip overflow | `<N> more riders` |
| Diagnostics (Me) | title + subtitle via the shared `ListItem` label |
| voice toggle | `Voice guidance` + `accessibilityRole="switch"` + checked |
| Safe Mode switch | **added** label + role=switch + checked |
| per-flag QA switch | **added** `<flag> flag` + role=switch + checked/disabled |

**Validation:** diagnostics test asserts the two new switches carry a label, role and state, and that Copy has one; 62/62 across diagnostics/map/live; tsc + lint clean.

**Device: UNVERIFIED** (TalkBack reading is a device check).

### B7 — final QA

**Suites (whole tree, once):**

| suite | result |
|---|---|
| app (`npx jest`, 153 suites) | **1988 passed, 19 failed** — the 19 are the 4 pre-existing suites below |
| `modules/tracking` | **182/182** |
| `modules/routing-eta` (client) | 52/56 — the 4 pre-existing `RoutingClient (Phase 6)` debounce/timing tests |
| `modules/routing-eta/server` (`node --test`) | **293/293** |
| tsc (app) | clean |
| lint (app) | clean (0 errors, 38 warnings, all pre-existing `no-console`/`prefer-const`-style) |

**Pre-existing failures, unrelated to the closeout (confirmed by stash runs):**
- `crewScreens` (4) — "RIDE TOMORROW" vs "RIDE TODAY", date-dependent fixture.
- `liveScreen` (5) — asserts the old per-avatar distance label removed pre-closeout.
- `security` (3) — the manifest/ProGuard/MMKV source audit (the MMKV instance it flags is the s1 Safe Mode store, present since M0).
- `useRouteFit` (7) — asserts the removed `fitBounds` path.
- routing-eta client (4) — `RoutingClient Phase 6` debounce timing.

**Scenario + gate coverage (all green):** `mapSim` (S1–S15, G-A…G-G), `mapSimReal`, `scenarioSanity` (every truth: speed/accel/teleport/integral/heading), `c4Sweep`, `navIntegration`, `navS6`, `g6Overshoot`, `g7Diag`, `c1Windows`, `gpsRescue`, `imuRealism`.

**Flag fix found while writing the table:** `nav.gpsWeak` was still **false** — the A6 commit message said ON but the table never changed. A6's tests pass, so it is **ON** now; the table below is the code's truth.

**Final flags:**

| flag | state | why |
|---|---|---|
| `camera.controller` | ON | every camera write through one controller (G1) |
| `camera.compass` | ON | compass + north reset |
| `nav.pipeline` | ON | snap/heading/motion state for camera + own marker |
| `tracking.holdFix` | ON | G7 truth-criterion 0 violations |
| `tracking.predictPublish` | ON | C1 windowed gate passes |
| `tracking.realDt` | ON | real elapsed dt |
| `tracking.cleanInput` | ON | drop >35 m/stale, 5 s rescue |
| `tracking.vehicleModel` | ON | speed/dt Q, Huber, trapezoid |
| `tracking.spoofGate` | ON | physical plausibility |
| `tracking.headingQ4` | ON | (2°)² heading Q |
| `crew.motion` | ON | ≤30 Hz crew paint |
| `crew.chips` | ON | off-screen chips |
| `crew.strip` | ON | rider strip |
| `nav.zoom` | ON | speed table + maneuver boost |
| `nav.alternates` | ON | grey alternates + local preview |
| `nav.gpsWeak` | ON | weak plate + dead-reckon tick |
| `nav.freeSnap` | ON | capped server-proxied snap |
| `nav.voice` | **OFF** | audible device check pending (B5) |
| `own.overlayMarker` | **OFF** | layer mode only in this release |
| `search.provider`, `search.savedPlaces` | OFF | backlog |
| `style.autoDayNight` | OFF | backlog (default-off by spec) |
| `sim.enabled` | OFF | QA builds set `ENABLE_MAP_SIM` instead |

**Google-feature matrix (final):**

| feature | status |
|---|---|
| turn-by-turn map, own marker, heading, speed-adaptive zoom | **done** |
| route line, progress, remaining time/distance, arrival | **done** (ETA from server steps) |
| reroute on sustained off-route (5 s, speed-scaled) | **done** |
| crew avatars, strip, off-screen chips, focus, SOS states | **done** |
| foreground tracking with screen off | **done in code, device-unverified** |
| voice guidance | **built, OFF** (audible check pending) |
| alternates | **drawn + local preview; not selectable for the group** |
| free-riding snap (Ola) | **ON, capped** |
| traffic / satellite / offline | **not available** (Ola does not provide them) |
| search, saved places, auto day/night | **backlog** |
| lane guidance, speed limits | **no provider data** |

**Known limits:** no live traffic, satellite or offline packs; search/saved places/auto day-night in backlog; voice audible check pending; the group route is not rewritten by a rider's reroute; freeSnap is capped at one call/10 s and 300/ride.

### Fix pass — the 19 pre-existing failures are gone (and what they hid)

**`crewScreens` (4).** The fixture set the next ride to `Date.now() + 5 h`, which is "today" for most of the day and "tomorrow" only after 7 PM — a clock-dependent test, not a product bug. It now pins tomorrow 06:00. **Real finding inside:** nothing.

**`liveScreen` (5).** These asserted the per-avatar gap label and a `MarkerView`, both removed when A3 rebuilt the own marker as map layers. Rewritten to the current contract: the marker is the `own-avatar-source` geometry, and the gap lives in the rider strip (B3.2). **Real finding:** the strip was listing stale (GREY) and spoofed riders — it now uses `freshRiders()`, the same set the map paints.

**`security` (3).**
- *Permissions:* the expected list predated the QR join feature; `CAMERA` is genuinely needed (`ScanCodeSheet`, vision-camera). Expected list updated.
- *ProGuard:* **real gap** — the rules file still named `com.rnmapbox.rnmbx` from before the MapLibre migration, so nothing kept `org.maplibre.reactnative` under R8. Rule added; the test now asserts the library actually shipped.
- *MMKV:* four instances were created outside `services/secureStorage` (`mapFlags`, `mapDebugLog` ×2, `voiceGuidance`). Added `getLocalMMKV()` there (device-local, non-PII, documented) and switched all call sites; the audit rule holds again.

**`useRouteFit` (7).** Asserted `fitBounds`, which the hook replaced with a single `setCamera` (centre + zoom) to stop fighting the follow camera. Rewritten to the `setCamera` contract, same intents (once per signature, waits for mapReady, never while following, re-frames on leaving follow, street zoom for a zero-length route, late camera attach).

**`routing-eta` client (4 + 2 benchmarks).** The production anti-churn budget is one recalculation per 30 s; the tests drive several recalcs inside 150 ms. They now construct the client with `minRecalcIntervalMs: 0` because they test the distance/debounce rule, not the budget. **Real behaviour unchanged.**

**Plate priority (found by the fixes):** turning `nav.gpsWeak` ON put "GPS weak" above an active hazard/signal/stop. A weak fix is self-health, not an emergency: `gps-weak` and `arriving` now sit **after** hazard, signal, crew event, stop and rider-no-signal, before solo/gap/together.

**Result:** app suite **2007/2007**, tracking 182/182, routing-eta client **56/56**, server 293/293, tsc + lint clean.

**Mic / VOX:** nothing was disabled. `RECORD_AUDIO` is still declared in the manifest (line 14) and the voice channel code is untouched by this closeout (its last commits are `0b17c52`/`d7766c5`, both before this run). `nav.voice` is the *spoken turn guidance* flag and is unrelated to push-to-talk.

### Production posture — voice ON, and what "flag" actually means here

`nav.voice` is **ON**. The Kotlin engine degrades to **silence** when the platform TTS is
missing or not ready (`speak()` resolves false, every call is wrapped), so a bad TTS can
never block a ride. The only thing outstanding is listening to it — a device verification,
not a feature gap.

The flags are **build-time constants**, not settings. In the release build the only
user-reachable surface is Diagnostics (long-press the compass): flags are shown as text,
and the per-flag switches only render when `__DEV__` or the simulator build flag is on —
i.e. never in the clean APK. What remains OFF is either **not built** or **QA-only**:

| OFF | truth |
|---|---|
| `own.overlayMarker` | not built (A3 shipped the layer marker only) |
| `search.provider` (Ola autocomplete) | not built |
| `search.savedPlaces` (saved places / recents) | not built |
| `style.autoDayNight` | not built |
| `sim.enabled` | intentionally QA-only |

Everything else — snap, camera, own marker, crew layer, strip, chips, focus, zoom,
alternates, weak GPS, free-snap, voice, tracking reliability — is **ON and wired**.

### Feature 1 — auto day/night map style

`utils/sunTimes.ts` computes sunrise/sunset on device from position + date (standard solar position, no network, no dependency; polar day returns null → treated as day). `services/mapScheme.ts` persists the choice and resolves it: **Auto** (light after sunrise, dark after sunset), **Light**, **Dark**, **Follow app theme** — default is app theme so an existing rider sees no change.

MapScreen draws `OLA_STYLE_NAMES[mapScheme]` and re-evaluates once a minute (a single `setInterval`, no per-frame work). Settings → Display → **Map style** segmented control. Camera, nav pipeline, marker, tracking and tuning constants untouched.

**Validation:** 5/5 (Pune equinox sunrise ~06:40 / sunset ~18:45 ±15 min; noon daylight, midnight not; null position and polar day → day; mode persistence and all four resolutions). Map/live suites 64/64; tsc + lint clean.

**Device: UNVERIFIED** (visual check at dusk is a device item).

### Feature 2 — saved places, recents, dropped pin

**Store** (`services/savedPlaces.ts`, device-local MMKV, no sync): Home and Work are singletons that replace each other; favourites de-duplicate by label+coords and are removable; recents are newest-first, de-duplicated by label, capped at **10**; unreadable JSON and places without a usable label/coords are dropped on read.

**Where it shows:** the Plan → Where screen, above "Popular with crews near you" — a **Saved places** list (Home pin / Work flag / favourites star with a trash action) and **Recent destinations**. Choosing any of them sets the destination and records it as a recent. Long-press a search result for **Set as Home / Set as Work / Add to favourites**.

**Map:** a long-press drops a red-ringed pin labelled "Dropped pin", writes it to the plan draft as the destination and opens the Route step. The group route is untouched until the rider confirms there.

**Also:** `ListItem` gained an optional `onLongPress` (used by the save menu), and the jest MMKV mock is now a real in-memory store per instance id — flag/place persistence round-trips in tests instead of reading `undefined`.

**Validation:** 4/4 saved-places tests, the long-press integration test (destination + pin + navigation), 75/75 across map/live/plan suites; tsc + lint clean. **Device: UNVERIFIED.**

### Feature 3 — search through the server's Ola geocoder

**Endpoints used (server, key stays server-side):**
- `GET /geo/search?q=&lat=&lng=` → `{ provider, results: [{ label, lat, lng }] }` via `getGeocoder().forward()` — Ola (`/places/v1/geocode?address=…`) when `OLA_MAPS_API_KEY` is configured.
- `GET /geo/reverse?lat=&lng=` → `{ provider, label }` via `getGeocoder().reverse()` — Ola (`/places/v1/reverse-geocode?latlng=…`).
Both are auth'd and share the route rate-limit bucket (30/min per uid), return **503** when the provider is unavailable and **502** on provider failure — never an invented place.

**Client:** `olaServerSearch()` (4 s timeout) is the first source in `geocodeSearchStrict`, and `reverseGeocode` asks the server first. So the places shown for a destination and the labels drawn for the start now come from Ola through our server. Then the keyless OSM sources are the fallback (unchanged).

**Google is kept but dormant:** `googleForward` / `googleReverse` / `googleAlongPath` remain in `utils/geocode.ts`, exported together as `googleProviderForReference` and documented as not called by the map path. They are not invoked anywhere in the live search/reverse flow.

**Validation:** 4/4 client tests (URL + payload, "Google never called", reverse, honest null on 503); server 293/293; app suites green; tsc + lint clean. **Device: UNVERIFIED** (real Ola ranking/typos are a ride check).

### Fix — a second, stale "me" on the map

**Symptom (device):** two own positions — one live on the route line, one stale.

**Cause:** the map draws the own marker from tracking (A3). The crew layer painted everything in the riders store except the entry **keyed by** `userId`. Two paths could still put *us* in that store under another key:
- `fetchGroupLastKnown()` seeds the last-known crew positions on join — including our own doc from a previous session, which then never updates (a stale dot);
- the socket echo of our own publish, if the payload's `rider_id` differs from the store key.

**Fix (three layers, all cheap):**
1. `withoutOwnRider()` drops our own payload from the seed batch (case-insensitive, uid-safe); `rideTracking` also calls `removeRider(uid)` right after subscribing, so an echo from the previous session cannot linger.
2. The crew layer now filters on **both** the store key and the payload's `rider_id`, so any echo path is covered.
3. Our own dot keeps coming only from the tracking state — one owner, one position.

**Validation:** 3/3 `withoutOwnRider` tests; liveFlow 37/37, mapScreen 18/18, rideLifecycle 18/18; tsc + lint clean. **Device: UNVERIFIED** — the next build is the check.

### Fix — "use my current location" (OS-first + refinement) and no auto re-follow after a pan

**Why the meeting point was off compared to Google Maps.** Two compounding causes:
1. **Wrong source first.** `getMyPosition` preferred the app's own EKF fix whenever its *timestamp* was fresh. The timestamp is fresh every tick even while the stationary hold freezes the published position, so the "current location" could be where the rider was standing minutes ago. Google reads the device.
2. **One coarse sample.** Even when it asked the OS, it took a single `getCurrentPosition` sample with `maximumAge: 15 s` and accepted anything ≤100 m — indoors that is 30–80 m.

**Fix:** the OS now comes first and is *refined* — up to three high-accuracy samples (`maximumAge: 0`) within 6 s, keeping the most accurate and stopping early at ≤20 m (`goodPlatformFix`). The fresh EKF fix is only the fallback when the OS cannot answer. A route requested from an accurate start begins at the rider, which is also why the puck now sits on the line instead of beside it.

**Camera auto-return removed (reported from the field).** A pan no longer re-follows after 8 s; `setFollowPref(false)` sticks until the rider taps FOLLOW. GROUP's own 7 s overview and the rider-focus return are unchanged. Tests updated to pin the new rule (20 s after a pan: zero follow writes).

**Validation:** `myPosition` 9/9 (OS-first, fallback, refinement keeping the best sample, permission paths), geocode/plan suites updated to F3's server-first contract, **full app suite 2021/2021**, tsc + lint clean.

### Fix — the crew saw you beside the line while you saw yourself on it

**Symptom (two phones, same ride):** my own dot sat on the route on my phone, but the other phone drew my avatar off the line (and vice versa). Both phones were together, 0 m apart, so positions were accurate.

**Cause:** the map snaps the rider's own dot **locally** (nav pipeline) but publishes the **raw filtered fix** to the crew. So the crew's copy of me was up to ~30 m off the route — exactly the "one of us is on the line, the other isn't" asymmetry. It is not a GPS problem; both devices had the same truth.

**Fix:** `OwnLocationPublisher` now publishes the position **snapped to the active route** using the same association rule as the map — `clamp(2.5 × accuracy, 10, 35) m`. A genuine departure (outside the radius) is still published as the raw position, so nobody is permanently glued to a road they left. The local fix (ride recorder, hazard reports, route origin) keeps the true filtered position, and the late-joiner Firestore doc gets the same snapped value.

**Validation:** 4/4 `routeSnap` tests (radius clamp, onto the line, outside-radius refusal, bad input); **full app suite 2025/2025**; tsc + lint clean.

**Device:** needs the next build on both phones to compare — that is the actual test for this fix.

### Fix — the own dot stopped snapping after a reroute

**Symptom (two phones, same ride):** the crew avatars sat on the route line, but the rider's own dot was beside it — most visibly on the phone whose line had a different shape (a local reroute).

**Cause:** `useNavState` recreates the nav adapter when `routeKey` changes, and `routeKey` was `length + first + last`. A reroute usually keeps both endpoints and a similar vertex count, so the key did not change, the adapter kept its **old along-position**, could not project onto the new polyline, and the own marker fell back to the raw position — beside the line. The published position (clean-4) was already snapped, which is why the crew looked right while the owner did not.

**Fix:** `routeKey` now samples interior points as well (5 evenly spaced vertices + the last), so any real geometry change resets the adapter. Test: a rerouted path with identical endpoints and count produces a different key.

**Validation:** navState 17/17 (new reroute-key test), publish-snap 4/4, **full app suite 2026/2026**, tsc + lint clean.

### Fix — rider strip distance was white-on-white in light mode

The gap text under each crew avatar in the rider strip used a hardcoded `#fff`, so on a
light map it was invisible. The strip now uses the theme ink (`colors.ink`) for the gap,
the expand/collapse chevron and the overflow count, and the overflow chip takes `card2` /
`line2` instead of translucent white. Dark mode is unchanged (the theme ink is near-white
there).

**Validation:** 2/2 new theme tests (light text equals the light theme's ink and is not
`#fff`; dark unchanged); strip + map suites green; tsc + lint clean.

### Fix — Road screen controls + crew avatars drifting off the line

**Map style and voice switches did not move.** Both controls read a store getter and only pushed a toast, so the pill/switch stayed where it was. They now hold local state and update on tap (persisted underneath), and the two switches live in **one list** — the second `List` sat flush against the first, which is the overlap that was reported. The map-style text now says plainly that it changes the **map only**, while the buttons follow Road theme.

**Map style applies immediately.** `setMapStyleMode` notifies subscribers; a mounted map reloads the style at once instead of waiting for the 60 s tick.

**Crew avatars drifted off the line.** The crew layer extrapolated each rider's marker ahead of the published fix (`predMaxM: 25`, factor 0.8). Extrapolation is along the rider's heading, so on a bend it cut the corner and the avatar slid off the route — progressively worse the longer the fix gap. Crew markers now **interpolate between published (route-snapped) fixes with no prediction**: the avatar only ever travels between two points that are already on the line.

**Validation:** 3/3 new display-control tests (map style moves + persists, voice switches off and stays off, both rows present), full app suite **2031/2031**, tsc + lint clean.

### Fix — search stopped working: the map geocoder calls were unauthenticated

**Cause (server logs, not a guess):**
```
GET 401 …/geo/reverse?lat=… [auth] rejected GET /geo/reverse: no bearer token
```
When F3 moved search to our server, `olaServerSearch` and `olaServerReverse` used plain
`fetch` without the rider's Firebase ID token. Every call 401'd, the client fell back to the
keyless OSM sources, and "Where to" went from good Ola results to poor ones — the "search
is not working" report.

**Fix:** both calls now go through `authedFetch` (ID token attached, one force-refresh retry
on 401), the same helper the routing client uses. The endpoints, provider (`ROUTING_PROVIDER=ola`)
and key are unchanged and verified on Cloud Run.

**Validation:** geocode/plan/ola-search suites 48/48, tsc + lint clean. **Device:** the next
build is the check — search for a local place that OSM could not find.

### Fix — search never reached the server: React Native's `URLSearchParams.set()` throws

**Symptom:** "Where to" returned foreign/irrelevant places (the screenshot showed a Muscat result for a Mumbai shop), while the provider itself returns the right answer.

**Cause:** `olaServerSearch` built its query with `new URLSearchParams({q})` and then `params.set('lat'…)`. React Native ships a **partial** polyfill whose `set()` throws `"URLSearchParams.set is not implemented"` (`node_modules/react-native/Libraries/Blob/URL.js`). Because the call sits before the `try`, it propagated to `geocodeSearchStrict`, which silently fell through to the keyless OSM sources — so the app never issued a `/geo/search` request at all (confirmed: zero such requests in the Cloud Run log while `/geo/reverse` returned 200s, i.e. auth was fine).

Node's `URLSearchParams` in Jest implements `set()`, which is why the unit tests passed while the device failed.

**Fix:** the query string is built by hand with `encodeURIComponent`. New test stubs a partial `URLSearchParams` whose `set()` throws and asserts the request still goes out with `q`/`lat`/`lng`.

**Proof the provider has the place:** the server geocoder returns *Farid Seekh Kabab Center, Jogeshwari West, Mumbai* as its first hit.

### Fix — place names instead of postal addresses; the duplicate header is gone

**Labels.** Every place surface showed the provider's full address (Ola reverse returns
`GOREGAON WEST METRO STATION, GOREGAON LINK ROAD, … 400102, INDIA`, which both overflowed
and duplicated). `shortPlace()` now returns the first comma segment, title-cased when the
provider shouts (ALL CAPS → Title Case) and capped at 34 characters with an ellipsis. The
full address stays on the record for routing. Applied to the **From** pill, the destination
under the ETA, search results, saved places and recents, and the Plan→Route header.

**Header.** The top bar on the live map carried the ride name and a LIVE pill; the same
destination is already shown beside the ETA and connection state has its own plate. Both are
removed — the bar keeps only the back button. One fact, one place on screen.

**Validation:** 4/4 `shortPlace` tests (name vs address, ALL-CAPS title-casing, cap,
empty), full app suite **2036/2036**, tsc + lint clean.

### Fix — back button removed, the top of the map starts with the navigation

The live map's top bar held only a back button after the title/LIVE removal. It is gone:
the phone's own back gesture leaves the map (nobody presses an on-screen back on a
navigation screen). The status plate now starts at the top safe area and the turn guide
sits directly below it, ~56 px higher than before — the navigation is the first thing on
the screen. `goToRides`, its styles and the four tests that pinned the old control are
removed; a test now asserts the map renders no back control.

**Validation:** map suite 16/16, full app suite **2032/2032**, tsc + lint clean.

### Fix — stale rides, log pagination, and navigation ducking the crew

**"Kamothe Run" deleted.** It was a Firestore `groups` doc (`fe0225b6-…`) stuck in `meetup`
since 21 Oct, so the home screen kept promoting it and every ride end surfaced it again.
Removed it and its join code (`2H8QY3`) via the Firestore API (200/200, re-read 404). Root
cause fixed in the app: `pickNextRide` promoted **any** `meetup` ride regardless of age; it
now needs `isUpcoming` (12 h grace), and the tracking/voice bridge uses the same rule so a
stale meetup can no longer start a background ride.

**Log pagination.** The Log tab rendered every loaded log at once and the listener read up to
200 docs. Now `MAX_LOGS = 50` and the list is paged **5 per page** with Previous/Next and a
"Page X of Y" label; the totals stay season-wide over the loaded set.

**Navigation voice ducks the crew.** The TTS module already asked for
`AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK`; on Android that does not touch the voice-call stream,
so with push-to-talk live the announcement competed with the rider. While an utterance plays
it now lowers `STREAM_VOICE_CALL` to 30 % and restores it on completion/stop/destroy
(`MODIFY_AUDIO_SETTINGS`, a normal permission). `nav.voice` remains ON and the Display toggle
is the mute for navigation, independent of the voice channel's own mute.

**Validation:** rideHero 22/22 (new stale-meetup test), lifecycle 18/18, security 37/37,
full app suite **2033/2033**, Kotlin compiles, tsc + lint clean.

### Map sketch — real route geometry on a map-style ground (no grid)

The ride hero and every log card draw `MapSketch` from the actual route/track geometry.
The graph-paper grid is gone: the thumbnail now has a soft theme-tinted diagonal ground
(linear gradient), two very faint contour arcs for depth, the route with its dark casing,
a start dot and a proper teardrop **destination pin** instead of the old square. No tiles,
no key, no network — deliberately a sketch, so it never pretends to be imagery.

**Validation:** log/recap/map suites 64/64, full suite green.

### Fix — a U-turn showed a right arrow

`turnIcon` looked for `maneuverType === 'uturn'` or a modifier containing the literal
`u-turn`; Ola spells it `uturn` (no hyphen) or only says it in the instruction ("Make a
U-turn onto …"). The geometry fallback then scored the drawn U-turn as two 90° bends and
returned a right arrow.

The U-turn check now normalises the type/modifier and scans the instruction
(`/u[\s-]?turn|make a u\b|reverse direction/`) before any angle heuristic. Four tests: the
no-hyphen modifier, instruction-only, a genuine right turn (still `aright`), and
arrive/roundabout unchanged.

**Note on Ola static maps (previous question):** Ola **does** sell a Static Maps product
(₹0 up to 100k/month) and the endpoint `https://api.olamaps.io/tiles/v1/staticmap` exists —
it validates `size` then `marker`, but the public docs do not show the marker syntax and
every documented-style variant returns 400. Getting it working needs the logged-in API
reference (or support), so the on-device sketch remains the shipped thumbnail for now.

### Feature — real Ola Static Maps thumbnails (key server-side)

Ola **does** provide Static Maps (free to 100k/month). The request shape is not in the public
docs, so it was recovered from the official Flutter client (`ashutosh2014/ola_maps`) and
verified live with our key:

```
GET https://api.olamaps.io/tiles/v1/styles/{default-light|dark-standard}/static/auto/{w}x{h}.png
    ?path=lng,lat|lng,lat…&marker=lng,lat|green&api_key=…
```
`path` is pipe-separated `lng,lat`; markers accept **named colours only** (hex is rejected).

**Server:** `GET /staticmap` (auth + the route rate limit) validates the path (2–200 points,
lng/lat ranges), size (50–800), style and marker colours, then fetches the PNG and returns it
with `Cache-Control: public, max-age=3600`. The Ola key stays on Cloud Run. 3 new `node --test`
cases; server suite 296/296.

**App:** `TicketMap` (ride hero + every log card) now renders the real map image with start
(green) and destination (red) pins, sampled to ≤ 50 route points. It falls back to the
`MapSketch` while loading, when signed out, or if the image fails — the card is never blank.
3 new tests (path encoding, URL shape, no-route guard).

### Fix — the route must be *ours*, not a road

Ola's own `path` line is drawn in the same orange as its roads, so the card read as "two markers
on a map" and the line could not be told apart from Link Road. Three changes:

1. **We draw the route.** The proxy now takes an exact `bbox` (`static/{minLng},{minLat},{maxLng},{maxLat}`,
   verified live) and returns the image with **no** path or markers; the app projects the track
   into the card (Web Mercator) and draws a dark casing, a 4 dp brand line, a green start dot and
   a red end dot with `react-native-svg`. Crisp at any density, unmistakably our ride.
2. **Bounds are aspect-true.** The requested box is expanded so its Mercator aspect matches the
   card, otherwise Ola letterboxes (expands) the box and the overlay drifts off the streets.
3. **No label noise.** Switched to `default-{light,dark}-lite`: roads, water and parks, no POI
   names (the earlier card was DMart / Fire Bowl / Health Plus soup).

Images are now requested at device pixels (cap 800) instead of dp: the old 317x158 bitmap was
upscaled on a 2.75x screen. Thumbnails got their own 120/min bucket (a 50-ride log is 50 images on
first pass, all cached by URL after that). Tests: app 5 (aspect, projection, URL, sampling), server
297/297.

### F21 — thumbnails everywhere, no truncation

The live log list still drew `MapSketch` (the hero had the real image): a ride opened from the log
looked like a different product. Every log card now uses the same `TicketMap` at 96 dp (5 per page,
cached by URL). The LIVE pill was `Farid Seekh Kabab Center Run ∙ 1 rider` and truncated to `…`:
it now uses the destination place (`Farid Seekh Kabab Center ∙ 1 rider`), falling back to the ride
name. 145/145 across log/recap, crew, live and ticket suites.

### F22 — satellite thumbnails (the vector/lite map is gone)

Ola's satellite *style* is unusable for Static Maps (`default-dark-standard-satellite` → HTTP 500;
its `style.json` points at `url=/tmp/mosaic.json`), but the raster mosaic **tiles** behind it work:
`/tiles/raster/v1/mosaicjson/tiles/WebMercatorQuad/{z}/{x}/{y}@1x.png` (native to **z14**; z15+ are
upscaled). Verified against Mumbai tiles.

- **Server:** `GET /satellite/:z/:x/:y` — auth, tile-bucket 400/min, z ≤ 14 and x/y in range,
  returns the PNG with `Cache-Control: 86400`. The key stays on Cloud Run (`buildTileUrl` is pure
  and tested: 298/298).
- **App:** `TicketMap` lays the tiles for the ride's bounds itself (Web Mercator), 2–9 tiles per
  card, sharpest zoom first, stepping down only to stay in budget. Each tile is cached by URL, so
  cards in the same area reuse them. The route is still drawn by us (casing + brand line + green
  start / red end dots) on top. `PAD` raised to 1.7: start and destination sit inside a wider
  context instead of the route running edge to edge. `MapSketch` remains underneath — loading,
  signed out, failed tiles never leave a blank card.
- The vector `/staticmap` route stays in the server (tested) but the app no longer calls it.
App tests: 6 (aspect, projection, tile coverage/budget, zoom step-down, empty guards, sampling).

### F23 — zoomed in + location pins

User feedback on the first satellite card: zoom in a little, and use place pins, not dots.

- `PAD` 1.7 → **1.35**: the route fills the card with just enough context around it.
- Start and destination are now **location pins** (Material place shape, tip anchored on the exact
  point, dark outline, white inner dot) in green / red — they read as places on imagery, not as
  abstract dots. 6/6 ticket tests still green.

### F24 — the straight line is gone: the card draws the real road route

The old Mapbox-era cards drew start→destination as a straight orange line for any ride without
saved road geometry (rides planned elsewhere, older rides). `useRoadPath` now asks the Ola-backed
routing server for the real road path once per such ride (POST /route, `group_id: hero-<id>`,
30/min bucket already in place), caches it for the session (the ride doc is not writable from the
client), and the card draws the road-following line. Until it answers, or if it fails, the
straight line shows — the card never waits on the network or blanks. Rides with a saved
`route_stats.path` never trigger a request. Tests: 4 (fetch-then-swap, session cache, saved-path
short-circuit, malformed-pair guard).
Follow-up: the server log showed the hero fired the same road-path request 3x on one launch
(effect re-ran while the first was in flight). Requests are now deduped per ride (`inflight` map);
regression test: two cards of the same ride share one in-flight request. 5/5.

### F25 — after close + rejoin: VOX dead-locks on stale socket ids, and /snap was sent unauthenticated

Symptom from a real double-phone ride: one phone rejoined with working mic + route, the other
ended up in a silent VOX loop and a degraded route. Three causes found in the logs:

1. **`/snap` was never authenticated.** Every snap call since the rejoin was rejected server-side
   (`[auth] rejected POST /snap: no bearer token`) because `requestSnap` used plain `fetch`. The
   on-device fallback hid it, but the road-correction heart had stopped beating. Fixed: the call now
   goes through `authedFetch` (rider token attached, 401 → force-refresh retry). 9/9 snap tests.
2. **VOX offered to a dead socket id forever.** After a rider's app cold-restarts, its /vox socket
   id changes. The peer that stayed up kept pushing offers (and ICE restarts every 10 s) to the old
   id; the server silently dropped them (`not_in_room`), so no answer ever came and `onPeers`'
   recovery watchdog looped. Fixed both ends: the server now *tells* the sender (`peer-gone` +
   a fresh `peers` roster) when a target id is not in the room, and the client drops a peer that
   `peer-gone` names, and prunes peers absent from a fresh roster. Server test added (dead target
   → roster + peer-gone); client tests: peer-gone drop, roster prune. Server 299+; fl-voice 40/40.
3. Tokens after rejoin: the socket handshake re-authed fine (vox events carried the verified uid),
   so only the REST path was affected — covered by fix 1.
