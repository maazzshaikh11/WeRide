# Map progress — the only file to read at the start of a turn

Rules: read this file + the spec section for the next unchecked item only.
Do the next item, commit, tick it, append 3 lines to `MAP_REPORT.md`, continue.
Never start an item that cannot be finished and committed this turn — split it first.

Spec: `docs/MAP_MASTER_SPEC.md`. Report: `docs/map/MAP_REPORT.md`.

## Done

- [x] baseline: debug capture + one camera writer (`29c27f6`)
- [x] M0.1 flags, tuning, error boundary, breaker (`442968e`)
- [x] M0.2 pin label fonts (`7fe30b0`)
- [x] M0.3 camera logger header (in `29c27f6`, verified)
- [x] M0.4 3D buildings verified (report only)
- [x] M0.5 simulator + baseline (`6da76c0`)
- [x] M0.6 matrix + report (`def0cfb`)
- [x] STEP 0 real EKF + hold in the simulator (`31e6a2a`)
- [x] M1.1 cameraController module, flag OFF (`4caaaee`)

## M1 — camera controller (stop after M1.6, await device smoke test)

- [x] **M1.2a** Passthrough migration: every write through the controller, identical
      stops/durations, flag ON. Files: `MapScreen.tsx`, `useRouteFit.ts`,
      `camera/cameraController.ts`. Gate: G1 (no overlapping writes), existing tests.
- [x] **M1.2b** Test: GROUP during an in-flight follow write runs after `busyUntil`,
      never dropped (user outranks follow; follow latest-wins). Files:
      `__tests__/cameraController.test.ts`. Gate: G1.
- [x] **M1.3** Follow behaviour: linearTo + clamped gap + lower-third padding, zero
      padding elsewhere, dead-band cleared on every mode change, no prediction.
      Files: `MapScreen.tsx`, `cameraController.ts`. Gate: G2, G3 (+G1).
- [x] **M1.4** Compass button, explicit gesture props, 8 s auto-return, GROUP timer via
      ref, `group-end` / `follow-resume` events. Files: `MapScreen.tsx`,
      `LiveChrome.tsx` (if needed). Gate: G2, G3.
- [x] **M1.5** Intro gating by ref (effect-order safe, all exit paths, unmount guard,
      tap to skip). Files: `MapScreen.tsx`. Gate: G1.
- [x] **M1.6** In-app Dev Ride Simulator behind `ENABLE_MAP_SIM` + `MapMetricsOverlay`.
      Files: `src/config/simFlag.ts`, `sim/useDevRideSim.ts`,
      `sim/MapMetricsOverlay.tsx`, `MapScreen.tsx`, `.env` docs. Gate: none (QA tool).

## M2 — pipeline + tracking fix

- [x] **M2.1** `navPipeline`: snap window, heading hysteresis, route bearing, circular
      low-pass + rate limit, prediction gates. Files: `nav/navPipeline.ts`,
      `__tests__/navPipeline.test.ts`. Gate: G3, G4, G8.
- [x] **M2.2** `motionTrack` predictive linear chase + tests. Files:
      `nav/motionTrack.ts`, `__tests__/motionTrack.test.ts`. Gate: G4, G9.
- [ ] **M2.3** Hold-release fix behind `nav.holdFix` (verify defect first, inflated-R
      pseudo-update, release easing). Files: `trackingService.ts`, `mapFlags.ts`.
      Gate: G7, no new spoof_flag.
- [ ] **M2.4** Arrival + dead-reckoning pure hooks. Files: `nav/deadReckon.ts`,
      `nav/arrival.ts`, tests. Gate: G5 (hooks only).
- [ ] **M2.5** Addendum: re-baseline G5/G8/G9 with the real pipeline; S1/S3/S7 must
      pass with **and** without IMU; report no-IMU write rate + 57 m jump cause;
      heading fallback chain (GPS course ≥1.5 m/s → route bearing → hold last).
      Files: `sim/*`, `__tests__/mapSimReal.test.ts`. Gate: G4, G5, G7, G8, G9.

## M3 — own marker (do NOT start before the M1 device smoke test)

- [ ] **M3.1** Own avatar via `riderMarkerLook` + "you" ring; solo shows one.
      Files: `overlays/OwnMarker.tsx`, `MapScreen.tsx`. Gate: G9.
- [ ] **M3.2** Heading chevron (overlay: `headingFast - cameraHeading`; layer:
      `headingFast - mapBearing`). Files: `overlays/OwnMarker.tsx`. Gate: G3.
- [ ] **M3.3** Overlay mode + runtime anchor calibration, crossfade, auto fallback.
      Files: `overlays/OwnMarker.tsx`, `MapScreen.tsx`. Gate: G9.
- [ ] **M3.4** Accuracy halo (metres→pixels, zoom only). Files: same. Gate: G4.
- [ ] **M3.5** Remove old puck layers; decide `LiveAvatar` wire-or-delete. Files:
      `MapScreen.tsx`, `live/LiveAvatar.tsx`. Gate: G13.

## M4 — crew layer

- [ ] **M4.1** One ShapeSource, motion-track painted at `CREW_RENDER_HZ` while moving.
      Files: `overlays/RiderMarkerOverlay.tsx`. Gate: G9, G12.
- [ ] **M4.2** Upright avatar + map-aligned arrow, bearing hold below 1.5 m/s.
      Gate: G3, G9.
- [ ] **M4.3** Z-order own > SOS > speaking > others (verify direction). Gate: G11.
- [ ] **M4.4** Declutter: zoom-scaled icons, initials/names by zoom. Gate: G9.
- [ ] **M4.5** Preserve every look; stale 10 s, dim 30 s. Gate: G11.
- [ ] **M4.6** Resilience: first sample, 300 ms ease, 150 m snap, coast, route
      extrapolation within 25 m. Gate: G9, G10.
- [ ] **M4.7** Avatar images once per rider, release on leave. Gate: G10.
- [ ] **M4.8** AppState pause/resume, snap on resume. Gate: G10.

## M5 — navigation parity

- [ ] **M5.1** Speed-adaptive zoom + maneuver boost. Gate: G2.
- [ ] **M5.2** ETA from remaining steps, fallback + "estimate". Gate: none (unit).
- [ ] **M5.3** Off-route `max(30, 2×acc, 2.5×speed)` / 5 s + re-snap counter + 10 s
      floor. Gate: G8.
- [ ] **M5.4** Arrival event + HUD state. Gate: none (unit).
- [ ] **M5.5** Alternates drawn grey + chips + local preview (group route untouched).
      Gate: none.
- [ ] **M5.6** Voice guidance (dependency check first) + PTT ducking + mute. Gate: none.
- [ ] **M5.7** Lane guidance/speed limits: report only. Gate: none.

## M6 — group UX

- [ ] **M6.1** Off-screen edge chips (2 Hz bounds poll). Gate: G9.
- [ ] **M6.2** Rider strip (sorted, SOS first, overflow). Gate: G9.
- [ ] **M6.3** `RIDER_FOCUS` mode through the controller. Gate: G1.
- [ ] **M6.4** GROUP includes own + all riders (keep). Gate: G2.

## M7 — reliability

- [ ] **M7.1** Foreground service for active rides (audit done in the report).
- [ ] **M7.2** GPS loss: 2 s dead-reckon, 3 s "GPS weak", freeze, ease back. Gate: G5.
- [ ] **M7.3** Tile/style failure recover button. Gate: none.
- [ ] **M7.4** Offline/traffic feasibility report. Gate: none.
- [ ] **M7.5** Auto day/night flag (default off). Gate: none.

## M8 — search and places

- [ ] **M8.1** Ola autocomplete behind `search.provider`, Google kept. Gate: none.
- [ ] **M8.2** Saved places, recents, long-press pin. Gate: none.

## M9 — final QA

- [ ] **M9.1** Re-run all scenarios vs the M0/STEP-0 baseline. Gate: all.
- [ ] **M9.2** Accessibility labels on new controls/chips. Gate: none.
- [ ] **M9.3** Final `MAP_REPORT.md`. Gate: none.

## Device gates (need the owner)

1. open/intro/tap-skip · 2. follow glide + lower third · 3. overlay↔layer · 4. pack of 5 ·
5. GROUP → 8 s → follow · 6. screen off 2 min · 7. off-screen chips + strip.
