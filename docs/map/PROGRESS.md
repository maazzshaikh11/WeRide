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

## M2 — finish

- [x] **M2.5** Re-baseline G5/G8/G9 with the real pipeline (IMU + no-IMU) for S1/S3/S7;
      heading fallback chain GPS course ≥1.5 m/s → route bearing → hold last; explain
      the no-IMU write rate and the 57 m jumps. Files: `nav/navPipeline.ts`,
      `__tests__/mapSimReal.test.ts`, report. Gate: G4, G5, G7, G8, G9 (numbers).
- [ ] **M2.5-G7** Per-tick trace in S3 (raw, EKF, published, hold, still reason,
      consensus, spoof) for IMU and no-IMU; classify the 33.1 m jump
      (ease-not-applied / still latency / upstream re-seed) and fix it behind
      `tracking.holdFix`. Gate: G7 both IMU modes, no new spoof in S3/S4/S7.
      Flag stays OFF until G7 passes. Files: `trackingService.ts`, `mapFlags.ts`.
- [ ] **M2.6a** GPS accuracy stack — read-and-report: watchPosition options/provider,
      dt source (fix timestamp vs arrival), what `_onTick` publishes, R/Q values,
      NIS at normal maneuvers. Gate: none (report).
- [ ] **M2.6b** `tracking.cleanInput`: reject accuracy >35 m (not first fix), stale/
      duplicate/out-of-order, speed spikes; dt from fix timestamps; predict to publish
      time. Files: `trackingService.ts`, `sensorStream.ts`. Gate: G4, G7.
- [ ] **M2.6c** `tracking.vehicleModel`: speed-dependent Q, Doppler speed/course above
      2 m/s, ZUPT only when still, no false spoof. Files: `ekf.ts`, `trackingService.ts`.
      Gate: G3, G7.
- [ ] **M2.6d** Scenarios S11 (AR(1) drift + multipath bursts), S12 (25 m bends),
      S13 (0→15 in 4 s); before/after cross-track p50/p95, along-track lag, corner
      cutting. Gate: along ≤ speed×0.3 s + 1 m; cut ≤ 3 m; cross-track p95 ≤ 2.5 m.
- [ ] **M2.6e** `nav.freeSnap`: batched Ola Snap-To-Road (≤20 fixes / ~5 s, moving
      >3 m/s, no route or off-route), sideways offset with decay, 429/network backoff,
      never per fix, never crew, server proxy. Simulator stub. Gate: own numbers.
- [ ] **M2.6f** Alignment report: route provider, polyline precision, mean/max distance
      between route vertices and nearest rendered road feature.
- [ ] **M2.6g** Diagnostics: location mode, precise/approx, battery saver, provider,
      fix interval + accuracy p50/p95 (5 min), spoof rate, snap offset.

## SAFETY NETS (before M3)

- [ ] **s1** Safe Mode: hidden persisted switch that turns every NEW flag OFF and
      restores M1 camera behaviour. Files: `mapFlags.ts`, `MapScreen.tsx`, settings.
- [ ] **s2** Diagnostics screen: last 50 map errors, tripped breakers, flag states,
      version, camera/overlap/fps counters, Copy button (plain text < 8 KB).
- [ ] **s3** Breaker: 3 exceptions from one feature within 60 s → flag OFF for the
      session, M1 behaviour, one diagnostics line.
- [ ] **s4** `MAP_DEBUG_LOG` default false (keep the code).

## M3 — own marker

- [ ] **M3.1** Own avatar via `riderMarkerLook` + "you" ring; solo shows one.
- [ ] **M3.2** Heading chevron (overlay: `headingFast - cameraHeading`; layer: `- mapBearing`).
- [ ] **M3.3** Overlay mode + runtime anchor calibration, crossfade, auto fallback.
- [ ] **M3.4** Accuracy halo (metres→pixels, zoom only).
- [ ] **M3.5** Remove old puck layers; wire or delete `LiveAvatar`.

## M4 — crew layer

- [ ] **M4.1** One ShapeSource, motion-track painted at `CREW_RENDER_HZ` while moving.
- [ ] **M4.2** Upright avatar + map-aligned arrow, bearing hold < 1.5 m/s.
- [ ] **M4.3** Z-order own > SOS > speaking > others (verify direction).
- [ ] **M4.4** Declutter: zoom-scaled icons, initials/names by zoom.
- [ ] **M4.5** Preserve every look; stale 10 s, dim 30 s.
- [ ] **M4.6** Resilience: first sample, 300 ms ease, 150 m snap, coast, route extrapolation.
- [ ] **M4.7** Avatar images once per rider, released on leave.
- [ ] **M4.8** AppState pause/resume, snap on resume.

## M5 — navigation parity

- [ ] **M5.1** Speed-adaptive zoom + maneuver boost.
- [ ] **M5.2** ETA from remaining steps, fallback + "estimate".
- [ ] **M5.3** Off-route `max(30, 2×acc, 2.5×speed)` / 5 s + re-snap + 10 s floor.
- [ ] **M5.4** Arrival event + HUD state.
- [ ] **M5.5** Alternates grey + chips + local preview.
- [ ] **M5.6** Voice guidance (dep check) + PTT ducking + mute.
- [ ] **M5.7** Lane guidance/speed limits: report only.

## M6 — group UX

- [ ] **M6.1** Off-screen edge chips (2 Hz bounds poll).
- [ ] **M6.2** Rider strip (sorted, SOS first, overflow).
- [ ] **M6.3** `RIDER_FOCUS` through the controller.
- [ ] **M6.4** GROUP includes own + all riders (keep).

## M7 — reliability

- [ ] **M7.1** Foreground service for active rides.
- [ ] **M7.2** GPS loss: 2 s dead-reckon, 3 s "GPS weak", freeze, ease back.
- [ ] **M7.3** Tile/style failure recover button.
- [ ] **M7.4** Offline/traffic feasibility report.
- [ ] **M7.5** Auto day/night flag (default off).

## M8 — search and places

- [ ] **M8.1** Ola autocomplete behind `search.provider`, Google kept.
- [ ] **M8.2** Saved places, recents, long-press pin.

## M9 — final QA

- [ ] **M9.1** Re-run all scenarios vs the M0/STEP-0 baseline.
- [ ] **M9.2** Accessibility labels on new controls/chips.
- [ ] **M9.3** Final `MAP_REPORT.md` + flag table + SKIPPED list.
