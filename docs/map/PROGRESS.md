# Map progress — the only file to read at the start of a turn

Spec: `docs/MAP_MASTER_SPEC.md` · History: `docs/map/MAP_REPORT.md`.
Rule: do the next unchecked item, commit green, tick it, append 3 report lines, continue.

**State tags.** `implemented` = code exists and is tested. `gate` = the behavioural
gate passed, with numbers in the report. `enabled` = the flag is ON in the field.
`device` = seen on a phone. A `[x]` means implemented **and** its gate passed; the
tag in parentheses says what is still missing (e.g. "enabled", "device").

## Implemented and gated

- [x] **0** escape hatches: realDt, cleanInput, vehicleModel, spoofGate, headingQ4 — default ON,
      OFF restores the old behaviour, all in Safe Mode. 5 tests. Mock-location detection ungated.

- [x] M0.1 flags, tuning, error boundary, breaker — enabled
- [x] M0.2 pin label fonts (Gentona/Noto, verified against both live styles) — enabled
- [x] M0.3 camera logger header (centerLng,centerLat + speed) — enabled
- [x] M0.4 3D buildings verified (`building-3d`, minzoom 16, visible at z17/pitch 55) — report only
- [x] M0.5 simulator + baseline (S1–S10, G-A…G-G, deterministic) — implemented
- [x] M0.6 matrix rows resolved from code/style — report only
- [x] STEP 0 real `TrackingService` in the simulator — implemented
- [x] M1.1 camera controller module (8 unit tests) — implemented
- [x] M1.2a every camera write through the controller — enabled (G1)
- [x] M1.2b deferred GROUP test (never dropped, user outranks follow) — implemented
- [x] M1.3 follow linearTo/clamped gap/lower-third padding — enabled (G2)
- [x] M1.4 compass, gestures, 8 s auto-return, `group-end` — enabled (G3)
- [x] M1.5 intro gating + tap-to-skip — enabled
- [x] M1.6 in-app dev simulator + metrics overlay (`ENABLE_MAP_SIM`) — implemented
- [x] M2.1 nav pipeline (windowed snap, heading gate, prediction) — implemented, unwired
- [x] M2.2 motionTrack predictive chase — implemented, unwired
- [x] M2.3 hold fix first pass — implemented, **flag OFF**
- [x] M2.4 arrival + dead-reckoning pure hooks — implemented, unwired
- [x] Field fixes: puck above the HUD (0.45), auto-return only after interrupting follow, logger persist 5 s — enabled
- [x] M2.5 heading chain + real IMU/no-IMU baseline — implemented
- [x] M2.5-G7 bounded publish step — implemented, **flag OFF**
- [x] M2.6a GPS accuracy stack report — report only
- [x] M2.6b-1 real integration step (0.2–2.0 s clamp) — enabled
- [x] M2.6b-2 input cleaning (>35 m, stale/out-of-order) — enabled
- [x] M2.6c dt- and speed-scaled Q, Huber, plausibility-gated spoof — enabled (gate: false spoofs 0)
- [x] M2.6d scenarios S11/S12/S13 — implemented
- [x] s1 Safe Mode — implemented (no UI entry point yet; E)
- [x] s3 breaker (3 exceptions / 60 s) — enabled
- [x] s4 `MAP_DEBUG_LOG` false — enabled
- [x] A spoof true positives (4 attacks ≤2 ticks, quiet set clean), mock-location flag plumbed — enabled
- [x] C0 along-track diagnosis (spoof-gated freeze, not startup/timing) — report only
- [x] C1 predict-to-publish (`tracking.predictPublish`) — enabled, **gate FAILED** (see below)

## Open gates (block the feature they belong to)

- [ ] **C1-G** (FAILED, traced) along-track p95 ≤ speed×0.3 s + 1 m in S1/S3/S13, IMU + no-IMU, all ticks.
      Fails at transients (S3/S13 ~40 m). Cause hypothesis: `predict` advances position
      with the pre-update speed. Needs the trace defined in the run notes.
- [x] **D1** G7 truth-vs-published table (S3/S7, both modes, per tick) — 12.8 m was
      *excess over the speed allowance*, not displacement. Speed allowance rejects
      legitimate deceleration; truth criterion `step ≤ truthStep×1.5 + 4` passes with
      holdFix if ON and fails 2-4 times if OFF (the 52-75 m catch-ups). **`tracking.holdFix` ON.**
- [ ] **D2** gyro realism: bias ±1.5°/s, 0.5°/s RMS, 2 % scale, tilted mount; S12 IMU
      lateral p95 within 1 m of no-IMU.
- [x] **D3** sigma sweep {0.1,1,2,3,4,6} × {2,20,40,60,90} on S1/S3/S7/S12 (IMU). Accel σ
      unobservable at 1 Hz; production yaw σ 2 °/s best on cross-track; **no config meets
      NIS ≤2 %** (2.9-4.8 % everywhere) → keep production constants, constraint reported.

## C — shared navigation state (next)

- [x] **C2** `navState` adapter + hook (pure, unwired, behind `nav.pipeline`). Tests for
      first fix, stationary, route change, stale/missing fix, no route, heading wrap,
      low-speed hold, no double prediction, reset/unmount, Safe Mode.
- [x] **C1-F** trace + speed-gain fix (S1 2.4 m pass, S3 48.8 m fail); `tracking.predictPublish` OFF per rule 8.
- [x] **C1-F2** consistent gain floor (inflate P[10]; posterior ≥ σ²/2) + noisy-Doppler test.
- [x] **C3** follow camera target fed from navState behind `nav.pipeline` (flag stays OFF).
- [x] **C4a** own marker fed from the same navState (flag OFF); acceptance gates still open.
- [x] **C4a** accuracy-scaled association radius clamp(2.5×acc, 10, 35) — plumbed through
      navState; S6 capture 11/12 → 0 after the first 2 s (8/8 frames within 3 m).
- [x] **C4b** 35° heading compatibility above 3 m/s; **S15** crossing road: 0 captures.
- [x] **C4c** 8 s along-route dead-reckon, 3-fix re-snap, release to free; S11 cross p95 0,
      max 5.9 m (was 30.7/38.5).
- [ ] **C4d** radius×hold sweep {1.5,2,2.5,3}×{4,6,8,10} over S6/S11/S15 + along-track report.
      (S11 burst ≤2.5 m 100 %, S6 no capture, S8 outlier clamp, S9/S10 departure,
      G1–G4/G6, C1-G) and enable `nav.pipeline` only if all pass.

## D — metrics and realism

- [x] **1** scenario sanity guard: every scenario validated (speed/accel/teleport/integral/
      heading); no fix needed beyond the earlier S3 clamp. 0.00–0.02 % drift.

- [x] **2** G6 stop overshoot: **2.3 m IMU / 0.0 m no-IMU** (gate ≤3). Fixed the S3 truth
      (it moved backwards after the stop), the chase prediction (average speed + decel
      cutoff) and `Ekf.predict` (trapezoid under `tracking.vehicleModel`).

- [x] **D1a** motionTrack isolated diagnosis (constant/launch/brake/stale/jitter) — done.
- [x] **D1b** bounded repair: measured gap + factor 1.0 in navState (crew keeps 0.8) — done.
- [x] **D1c** S6 real parallel-road test: captured 20 m for 11/12 s, 1 s release — **FAIL**, pipeline OFF.

- [ ] **D1** G7 truth-vs-published per-tick table (S3, S7, both modes), classify
      legitimate launch vs artificial catch-up, then enable `tracking.holdFix` only if
      the corrected gates pass.
- [x] **D2** realistic IMU (bias ±1.5°/s, 0.5°/s RMS, 2 % scale, 20° tilt, 3 seeds, both signs).
      Frame ruled out; bias cause → `Q[15]` 1→4. S12 lateral p95 9.07/8.13 → 6.03/5.61 m vs
      6.44 no-IMU: **PASS**. Side effect: S11 snap association degrades (C4 hysteresis).
- [ ] **D3** reproducible sigma sweep + store the selected constants and seeds.

## E — diagnostics

- [x] **s2** diagnostics screen: last 50 errors, breaker log, effective flags, Safe Mode
      toggle, counters, Copy < 8 KB encoded (TextEncoder), long-press compass entry.
- [x] **E2** mock-location event + one-time notice; wording matches (rejected, never fused/published);
      external mock-provider delivery documented on the diagnostics screen.

## M3 — own marker (separate items)

- [ ] **M3.1** own avatar via `riderMarkerLook` + "you" ring.
- [ ] **M3.2** heading chevron (overlay: `headingFast − cameraHeading`; layer: `− mapBearing`).
- [ ] **M3.3** screen-fixed overlay in settled FOLLOW, `getPointInView` calibration,
      crossfade, automatic layer fallback.
- [ ] **M3.4** accuracy halo (metres→pixels, zoom/latitude aware).
- [ ] **M3.5** remove old puck layers after the replacement is complete; wire or delete
      `LiveAvatar` explicitly.

## M4 — crew layer

- [ ] **M4.1** one stable ShapeSource, motionTrack per rider, ≤30 Hz while moving.
- [ ] **M4.2** upright avatar + map-aligned arrow, bearing hold below 1.5 m/s.
- [ ] **M4.3** z-order own > SOS > speaking > others (verify sort direction).
- [ ] **M4.4** zoom declutter, initials/names by zoom.
- [ ] **M4.5** preserve GREEN/GREY/RED/SOS/gap/speaking; stale 10 s, dim 30 s.
- [ ] **M4.6** first fix true, 300 ms ease >40 m, snap >150 m, coast ≤1 s, route-aware
      prediction only near the route.
- [ ] **M4.7** avatar images once per rider, released on leave.
- [ ] **M4.8** AppState pause/resume (snap on resume), background tracking unaffected.

## M7 — reliability

- [ ] **M7.1** foreground service: audit + start/stop on ride lifecycle (dep check first).
- [ ] **M7.2** GPS loss: dead-reckon ≤6 s, weak at 3 s, freeze, gap closed ≤1 s, no jump >5 m.
- [ ] **M7.3** tile/style failure recover button.
- [ ] **M7.4** offline/traffic feasibility report only.
- [ ] **M7.5** auto day/night behind a default-OFF flag.

## M2.6 extras

- [ ] **M2.6e** `nav.freeSnap` (batched, server proxy, offset decay, backoff) — verify the
      provider capability first; leave OFF if unavailable.
- [ ] **M2.6f** alignment report (provider, precision, vertex-to-road distance).
- [ ] **M2.6g** diagnostics additions (mode, permission, battery, accuracy p50/p95,
      spoof rate, snap offset).

## M5 — navigation parity

- [ ] **M5.1** speed zoom + slew + maneuver boost (controller-owned).
- [ ] **M5.2** remaining-step ETA with proportional fallback + estimate label.
- [ ] **M5.3** off-route `max(30, 2×acc, 2.5×speed)` / 5 s, 3-good-fix re-entry, 10 s floor.
- [ ] **M5.4** arrival event/HUD without duplicate firing.
- [ ] **M5.5** alternates below the main route, truthful labels, local preview only.
- [ ] **M5.6** voice guidance (dep check) + PTT ducking + persisted mute.
- [ ] **M5.7** lane/speed-limit capability report only.

## M6 — group interaction

- [ ] **M6.1** off-screen chips (bounds poll ≤2 Hz).
- [ ] **M6.2** collapsible rider strip (route-sorted, SOS first, overflow >8, solo hidden).
- [ ] **M6.3** `RIDER_FOCUS` through the same scheduler.
- [ ] **M6.4** GROUP includes own + all riders (keep field timing).

## M8 / M9

- [ ] **M8.1** Ola autocomplete via the server behind `search.provider`; Google stays default.
- [ ] **M8.2** saved places/recents, long-press pin (bounded persistence).
- [ ] **M9.1** full re-run S1–S13 + G-A…G-G with and without IMU.
- [ ] **M9.2** accessibility labels on new controls/chips.
- [ ] **M9.3** final report: matrix, flag table, metrics, call sites, build/install evidence,
      VERIFIED/UNVERIFIED/RISKS/SKIPPED.

## Device checklist (spec §11) — UNVERIFIED

1 open/intro/skip · 2 glide + lower third · 3 overlay↔layer · 4 pack of 5 · 5 GROUP → 8 s ·
6 screen off 2 min · 7 off-screen chips/strip.
