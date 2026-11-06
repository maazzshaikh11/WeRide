# Map progress — the only file to read at the start of a turn

Rules: read this file + the spec section for the next unchecked item only.
Do the next item, commit, tick it, append 3 lines to `MAP_REPORT.md`, continue.
Never start an item that cannot be finished and committed this turn — split it first.

Spec: `docs/MAP_MASTER_SPEC.md`. Report: `docs/map/MAP_REPORT.md`.
Device gates: M1 items 1–5 are **UNVERIFIED-BY-TOOL, NOT blocking** (field fixes already came from them).

## Done

- [x] baseline: debug capture + one camera writer (`29c27f6`)
- [x] M0.1 flags, tuning, error boundary, breaker (`442968e`)
- [x] M0.2 pin label fonts (`7fe30b0`)
- [x] M0.3 camera logger header (`29c27f6`)
- [x] M0.4 3D buildings verified (report only)
- [x] M0.5 simulator + baseline (`6da76c0`)
- [x] M0.6 matrix + report (`def0cfb`)
- [x] STEP 0 real EKF + hold in the simulator (`31e6a2a`)
- [x] M1.1 cameraController module (`4caaaee`)
- [x] M1.2a passthrough migration (`dc2862f`)
- [x] M1.2b deferred GROUP test (`5d87bd0`)
- [x] M1.3 follow behaviour (`40705d6`)
- [x] M1.4 compass/gestures/auto-return (`1880fd4`)
- [x] M1.5 intro gating + tap-to-skip (`a4be9d7`)
- [x] M1.6 in-app simulator + metrics (`b7de92a`)
- [x] M2.1 nav pipeline (`86287b4`)
- [x] M2.2 motionTrack (`ac2e886`)
- [x] M2.3 hold fix, first pass (`4f1bda5`)
- [x] M2.4 arrival + dead-reckoning hooks (`ce99229`)
- [x] field fixes: GROUP auto-return, logger persist, puck height (`8691836`, `65e0e66`, `28578f6`)
- [x] M2.5 heading chain + real IMU/no-IMU baseline (`41c91c9`)
- [x] M2.5-G7 bounded publish step; G7 fails → `tracking.holdFix` OFF (`d6d49d1`)
- [x] M2.6a GPS accuracy stack report (`34b368e`)
- [x] s4 `MAP_DEBUG_LOG` default false (`cd2d322`)
- [x] changes pass: flags OFF, `tracking.holdFix` naming, along-track metrics, APK path (`4fa4041`)
- [x] M2.6d S11/S12/S13 baseline (`9ff8f61`)
- [x] M2.6b-1 real integration step (`885eb60`)

## A — spoof true-positive regression

- [x] **A** True-positive attacks (teleport, 120 m/s, frozen replay, 5 s jumps) flagged ≤2 ticks; quiet scenarios clean; mock-location flag plumbed; S11-S13 lateral+along p95 after b941ccb.

## M2 — new order

- [x] **M2.6d** Scenarios S11 (AR(1) drift + 3×6 s multipath bursts), S12 (25 m bends at 8 m/s), S13 (0→15 m/s in 4 s); baseline numbers FIRST. Gate: cross-track p95 ≤2.5 m with snapping, along ≤ speed×0.3 s + 1 m, corner cut ≤3 m.
- [x] **M2.6b-1** Replace the hard-coded `dt = 1.0 s` with real dt from fix timestamps (0.2–2.0 s clamp), used by `predict`. Re-run S1–S13 before/after.
- [x] **M2.6b-2** Input cleaning (accuracy >35 m not first, stale/dup/out-of-order, speed spikes) + predict-to-publish-time each tick.
- [x] **M2.6c** Vehicle model: speed-dependent Q, Doppler speed/course above 2 m/s, ZUPT only when still. Gate: NIS trips ≤2% in S1–S3 both IMU modes, no false spoof in S3/S4/S7, **G7 passes** → flip `tracking.holdFix` ON.
- [ ] **M3.0** Wire `navPipeline` + `motionTrack` into the follow camera target AND the own marker (one commit). Flip `nav.pipeline` ON only if the pipeline gates pass.

## SAFETY NETS

- [x] **s1** Safe Mode (hidden persisted switch, all new flags OFF, M1 camera behaviour).
- [ ] **s2** Diagnostics screen (last 50 errors, breakers, flags, counters, Copy < 8 KB).
- [x] **s3** Breaker: 3 exceptions in 60 s → flag OFF for the session + diagnostics line.

## M3 — own marker (rest)

- [ ] **M3.1** Own avatar via `riderMarkerLook` + "you" ring.
- [ ] **M3.2** Heading chevron (overlay `headingFast - cameraHeading`; layer `- mapBearing`).
- [ ] **M3.3** Overlay mode + anchor calibration + crossfade + auto fallback.
- [ ] **M3.4** Accuracy halo.
- [ ] **M3.5** Remove old puck layers; wire or delete `LiveAvatar`.

## M4 — crew layer

- [ ] **M4.1** One ShapeSource painted at `CREW_RENDER_HZ` while moving.
- [ ] **M4.2** Upright avatar + map-aligned arrow, bearing hold <1.5 m/s.
- [ ] **M4.3** Z-order own > SOS > speaking > others.
- [ ] **M4.4** Declutter by zoom.
- [ ] **M4.5** Preserve looks; stale 10 s, dim 30 s.
- [ ] **M4.6** Resilience: 300 ms ease, 150 m snap, coast, route extrapolation.
- [ ] **M4.7** Avatar images once per rider.
- [ ] **M4.8** AppState pause/resume.

## M7 — reliability (front of the tail)

- [ ] **M7.1** Foreground service (dependency check first).
- [ ] **M7.2** GPS loss wiring (dead-reckon, GPS weak, freeze, ease back).

## M2 — accuracy extras (after M7)

- [ ] **M2.6e** `nav.freeSnap` (batched Snap-To-Road, offset decay, backoff, server proxy).
- [ ] **M2.6f** Alignment report (provider, polyline precision, vertex-to-road distance).
- [ ] **M2.6g** Diagnostics additions (mode, permission, battery, provider, accuracy p50/p95, spoof rate, snap offset).

## M5/M6/M8/M9 — the rest

- [ ] **M5.1** Speed zoom + maneuver boost.  - [ ] **M5.2** Step-based ETA.
- [ ] **M5.3** Off-route scaling.  - [ ] **M5.4** Arrival HUD.
- [ ] **M6.1** Off-screen chips.  - [ ] **M6.2** Rider strip.  - [ ] **M6.3** RIDER_FOCUS.  - [ ] **M6.4** GROUP includes all.
- [ ] **M7.3** Recover button.  - [ ] **M7.4** Offline/traffic report.  - [ ] **M7.5** Auto day/night.
- [ ] **M8.1** Ola autocomplete behind flag.  - [ ] **M8.2** Saved places/recents/pin.
- [ ] **M5.5** Alternates.  - [ ] **M5.6** Voice (dep check).  - [ ] **M5.7** Lane/speed-limit report.
- [ ] **M9.1** Full re-run vs baseline.  - [ ] **M9.2** A11y labels.  - [ ] **M9.3** Final report + flag table.
