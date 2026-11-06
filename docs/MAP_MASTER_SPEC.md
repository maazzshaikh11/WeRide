# MAP MASTER SPEC: Group-Ride Navigation

**Audience:** OpenCode (coding agent).
**Owner goal:** the live ride map must feel like Google Maps navigation (smooth, accurate, stable) for solo and group rides, without losing any existing feature.
This file supersedes every earlier map instruction. Read all of it before editing code.

---

## 0. Rules (non-negotiable)

- **R1 Preserve.** Everything in section 3 keeps working. Before editing a file, list the features it carries. A regression is a failed task.
- **R2 Crash constraint (commit 0814b8b).** Never issue an animated `setCamera` while another camera animation can still be in flight (MapLibre RN crashes with "Text strings must be rendered within a <Text>"). No per-frame `setCamera`. All camera writes go through the controller in section 4.
- **R3 Flags.** Every behaviour change ships behind a flag in `src/config/mapFlags.ts`, default ON. If a gate fails twice, set that flag OFF, record it in the report, and continue with the next item.
- **R4 Constants.** Every tunable number lives in `src/screens/map/mapTuning.ts` (defaults in section 8). No magic numbers elsewhere.
- **R5 Dependencies.** Add none, except those allowed in section 9 after passing the compatibility check (RN 0.73, old architecture, Hermes, maintained). If a check fails, skip that sub-item and report.
- **R6 Commits.** One commit per numbered item. `tsc --noEmit`, lint and jest must be green at every commit. Never leave the tree broken.
- **R7 Autonomy.** Do not ask the owner for logs or confirmations. Where data is missing, use the defaults in section 8, prove behaviour with the simulator (section 7), and record assumptions. Stop and ask only for: a missing credential or asset; a dependency that fails the check and has no fallback; a change that would delete a feature.
- **R8 Honesty.** Never claim a device check passed unless you ran it. End each milestone with VERIFIED / UNVERIFIED / RISKS in `docs/map/MAP_REPORT.md`.
- **R9 Platform.** Android first. If `ios/` exists, keep TypeScript compiling and note iOS as untested.
- **R10 Time base.** Use a monotonic clock (`performance.now()`) for animation and scheduling. Use client receive time for network samples. Never use HLC for interpolation.

---

## 1. Product context

- This is a **group riding platform**. The rider set is *own + others*. A group of N shows **N avatars** (5 members including the user = 5 avatars). A solo ride shows exactly **1** (the user's own). The same code path serves both; nothing may assume a group.
- Own position: EKF-verified fix, 1 Hz tick (`useRouteStore.lastValidLocation`). Others: socket snapshot ~1 Hz per rider (`useRidersStore`), Firestore backup every 5 s.
- Riders are motorcyclists: speeds 0 to about 35 m/s. Packs ride tight (2 to 15 m apart), so **avatar overlap is the normal case** and must be designed for. Relative position between riders matters more than absolute accuracy.
- Stack (from audits): React Native 0.73, Hermes, old architecture, `@maplibre/maplibre-react-native` 10.4.2, Ola Maps vector styles (API key injected into the style JSON), routing via the Node server (Ola Directions, Mapbox second provider), EKF tracking in `modules/tracking`.

---

## 2. Google Maps feature inventory vs our app

Status: ✔ have · ◐ partial · ✖ missing · ? verify in M0. Priority: P0 must, P1 should, P2 could.

| # | Google Maps feature | Ours now | Target | Milestone | Pri |
|---|---|---|---|---|---|
| 1 | Vector map, light/dark themes | ✔ Ola light/dark per theme | Keep; optional auto day/night | M7 | P2 |
| 2 | 3D buildings | ◐ `building-3d` layer exists; ? visible at pitch | Verify visible from z15 with pitch | M0 | P1 |
| 3 | Labels and POIs | ◐ route labels request fonts the style does not ship (DIN Pro, Arial Unicode) | Use Gentona or Noto Sans Bold | M0 | **P0** |
| 4 | Satellite / terrain | ✖ no raster source in Ola style | Out of scope; report only | M0 | n/a |
| 5 | Live traffic layer and traffic ETA | ✖ provider returns none | Out of scope; leave a provider hook | M5 | n/a |
| 6 | Compass button, north-up toggle | ✖ | Compass appears when heading ≠ 0; tap resets north | M1 | P1 |
| 7 | Puck with accuracy ring | ◐ plain circle layers | Own avatar + ring + accuracy halo | M3 | **P0** |
| 8 | Heading arrow / cone | ✖ `LiveAvatar` is dead code | Heading chevron on own and crew markers | M3, M4 | **P0** |
| 9 | Smooth glide between fixes | ✖ puck jumps at 1 Hz, camera eases 900 ms | One motion engine drives puck, camera and crew | M2, M3 | **P0** |
| 10 | Snap to road | ✖ raw EKF fix drawn | Snap to active route polyline; no API-based road snapping unless Ola offers it | M2 | **P0** |
| 11 | GPS-weak state, tunnel dead-reckoning | ✖ | Dead-reckon along route up to 6 s, "GPS weak" chip | M7 | P1 |
| 12 | Follow, heading-up, tilt | ◐ `easeTo` 900 ms pulses every second | `linearTo` with real tick gap, single-flight | M1 | **P0** |
| 13 | Puck in lower third (see road ahead) | ✖ centered | Camera padding offset | M1 | **P0** |
| 14 | Speed-adaptive zoom, maneuver zoom | ✖ fixed 17 / 55 | Zoom table by speed; boost near maneuvers | M1, M5 | P1 |
| 15 | Recenter, auto-return after pan | ◐ FOLLOW toggle; return after GROUP is buggy | Controller state machine with 8 s auto-return | M1 | **P0** |
| 16 | Route overview | ✔ | Keep | n/a | n/a |
| 17 | Route casing, progress trimming | ✔ | Keep | n/a | n/a |
| 18 | Alternate routes, selectable | ◐ parsed, never drawn | Draw grey, tap to preview | M5 | P1 |
| 19 | Turn banner, branch-aware next turn | ✔ | Keep | n/a | n/a |
| 20 | Voice guidance | ✖ | TTS announcements, ducked under crew PTT | M5 | P1 |
| 21 | ETA | ◐ proportional scaling | Sum remaining step durations | M5 | P1 |
| 22 | Off-route and reroute | ✔ 30 m / 5 s, 4 triggers | Speed-scaled threshold; keep all triggers | M5 | P1 |
| 23 | Arrival detection | ? | Arrival event and HUD state | M5 | P1 |
| 24 | Lane guidance, speed limits | ✖ | Only if Ola steps carry the data; report | M5 | P2 |
| 25 | Search autocomplete | ◐ debounced search; Google Places shown on an Ola map | Ola autocomplete behind a flag; keep Google path | M8 | P1 |
| 26 | Along-route POI search | ✔ Overpass | Keep | n/a | n/a |
| 27 | Reverse geocode ✔; saved places, recents, long-press pin, place details ✖ | | Local saved places and long-press drop pin | M8 | P2 |
| 28 | **People avatars on map (location sharing)** | ✔ crew markers with state colours | Keep every state; add heading arrows, z-order, declutter | M4 | **P0** |
| 29 | Off-screen person indicators | ✖ | Edge chips with distance and direction | M6 | P1 |
| 30 | Person list, focus on a person | ◐ info card only | Rider strip, tap to focus, follow a rider | M6 | P1 |
| 31 | Offline maps | ✖ | Feasibility spike and report only | M7 | P2 |
| 32 | Background navigation | ✖ GPS starved when app backgrounded | Foreground service for active rides | M7 | **P0** |
| 33 | 60 fps, no stalls | ◐ JS fps median 55; two ~4 s stalls | Budgets in section 6 | all | **P0** |
| 34 | Accessibility (TalkBack labels, haptics) | ? | Labels on controls and rider chips | M9 | P2 |

---

## 3. Must preserve (regression list)

1. Ola style load with API-key injection, two retries 4 s apart, visible "map tiles unavailable" message, per-theme style.
2. The `ShapeSource` stable-empty `shape` plus `setNativeProps` painting pattern (prevents "marker jumps back" and the crash from a source with neither `shape` nor `url`).
3. EKF verified fix as the single position source; spoof detection (NIS); stationary hold ("a parked bike must not nudge the camera"); follow dead-band at rest.
4. Cinematic intro (keep, make it safe and tap-to-skip).
5. GROUP button and group view (7 s then back to follow), SOS auto-fit once per SOS id, FOLLOW/FIT toggle, "No riders to show yet" toast.
6. Route casing and line, progress trimming, off-route watcher (30 m / 5 s is the floor), the four reroute triggers and their budget (debounce 500 ms, minimum 30 s), hazard avoidance, group membership on routing.
7. `TurnGuide` banner and branch-aware `nextTurn`; ETA HUD "estimate" flag for degraded routes.
8. Rider marker states from `riderMarkerLook`: GREEN, GREY stale, RED spoofed, SOS, gap-away, speaking; initials; rider info card with heading text.
9. 1 Hz socket plus 5 s Firestore publishing, PTT/VOX voice channel, ride recorder, offline `MapSketch` SVG screens.
10. All existing tests (`useRouteFit`, `mapScreen`, `riderMarker`, `liveFlow`, and others) keep passing.

---

## 4. Target architecture

### 4.1 Modules

```
src/screens/map/nav/navPipeline.ts       pure: snap-to-route, heading, speed state, prediction
src/screens/map/nav/motionTrack.ts       pure: predictive linear chase, used by own AND crew
src/screens/map/camera/cameraController.ts  state machine + single-flight scheduler (only camera writer)
src/screens/map/overlays/OwnMarker.tsx   screen-fixed overlay (follow) + map layer (free)
src/screens/map/overlays/RiderLayer.tsx  crew layer (refactor of RiderMarkerOverlay; keep look/state API)
src/screens/map/overlays/OffscreenIndicators.tsx, RiderStrip.tsx
src/screens/map/sim/                     simulator and scenarios (section 7)
src/config/mapFlags.ts, src/screens/map/mapTuning.ts
```

### 4.2 Data flow

```
EKF fix (1 Hz) -> navPipeline (snap, heading, speed, gpsWeak)
   -> motionTrack(own) -> target position for the next dt
        -> cameraController (FOLLOW write: linearTo, duration = real tick gap)
        -> OwnMarker (screen-fixed in settled FOLLOW; map-anchored otherwise)
Socket riders (1 Hz each) -> motionTrack per rider -> 30 Hz setNativeProps -> RiderLayer
```

### 4.3 Design decisions

- **D1. One motion model for everyone.** `motionTrack` does a *predictive linear chase*: on each sample it computes a target = position + velocity × expected interval (capped), and moves the displayed position at constant velocity to that target over the interval, always starting from the currently displayed position (no jumps). Own marker, camera and crew all use it, so **relative positions between riders stay consistent** (a delayed-interpolation design would show others about 1 s behind, roughly 11 m at 10 m/s, which is wrong for a group ride).
- **D2. Camera glides at constant speed.** FOLLOW uses `linearTo`, duration equal to the real gap between ticks (clamped), target = predicted next position. `easeTo` accelerates and decelerates every second, which is the pulsing.
- **D3. Own marker is screen-fixed while following.** In settled FOLLOW the own avatar is a React Native overlay at the camera's anchor point, so puck and camera cannot desync. In every other mode it is a map-anchored layer driven by the same motion track. Anchor pixel is calibrated at runtime with `mapRef.getPointInView(cameraCenter)` after each settle (do not assume padding maths); if calibration fails, fall back to layer mode automatically.
- **D4. Single camera writer.** Only `cameraController` calls `setCamera`. It owns modes, the single-flight guard, the dead-band reference and the idle timers.
- **D5. Snap to the route, not to guesses.** Search a window around the last along-route distance (not the whole polyline) so parallel roads do not capture the puck; along-route distance is monotonic except for small backtracks at low speed.
- **D6. Heading is derived, gated and rate-limited.** Raw GPS heading is junk at low speed (observed: `0` in 78% of stationary fixes). Hold below a speed threshold, prefer route bearing when on route, smooth with a circular low-pass and a maximum rotation rate.
- **D7. Crew rendering scales to a pack.** One `ShapeSource`, painted at up to 30 Hz only while something moves, with z-order, zoom-scaled icons and an upright avatar (viewport-aligned) plus a separate map-aligned heading arrow.
- **D8. Failures degrade, never crash.** Error boundary around overlays; a runtime circuit breaker disables a feature flag after repeated exceptions and falls back to simple follow.

### 4.4 Camera controller

Modes: `INTRO`, `FOLLOW`, `FREE`, `OVERVIEW`, `GROUP_FIT`, `SOS_FOCUS`, `RIDER_FOCUS(id)`.

Transitions:
- User gesture (`isUserInteraction && !animated`) in FOLLOW or RIDER_FOCUS -> `FREE`, start the idle timer (`AUTO_RETURN_MS`); further gestures restart it; on expiry -> `FOLLOW` via re-entry.
- FOLLOW/FIT button toggles `FOLLOW` and `OVERVIEW` exactly as today.
- GROUP -> `GROUP_FIT` for `GROUP_VIEW_MS`, then back to the previous mode (re-entry). If the user gestured meanwhile, go to `FREE`.
- Incoming SOS -> `SOS_FOCUS` once per SOS id (existing behaviour), then `FREE` with the auto-return timer.
- `INTRO` runs once per ride-screen open; tap cancels; ends in `FOLLOW`.

Scheduler:
- `commit(stop, {mode, animationMode, duration})` sets `busyUntil = now + duration + 50`.
- A write arriving before `busyUntil` is held as *pending* (latest wins; user-initiated modes outrank FOLLOW) and runs at `busyUntil`.
- **Every mode change clears `lastCam`** so the next FOLLOW tick always writes (this is the "stuck after GROUP" fix; the dead-band must never survive another camera writer).
- Every write passes explicit `padding` (FOLLOW: top = `FOLLOW_PAD_TOP_RATIO` × height; all others: zero), because camera padding persists.
- First FOLLOW write after a mode change is a re-entry: `easeTo`, `REENTRY_MS`. Then `linearTo` with `dt = clamp(now - lastFollowWrite, FOLLOW_DT_MIN_MS, FOLLOW_DT_MAX_MS)`.
- The intro owns the camera synchronously: use a ref set *before* the follow effect can run (effects run in declaration order within a commit), cleared on every exit path (success, early return, exception, unmount); no `setCamera` after unmount.
- All writes go through `debugSetCamera` so logging keeps working. Log `follow-resume` only on the actual write; log `group-end` for the timer event.

---

## 5. Milestones

Execute in order. After each, run the gates in section 6 for that milestone and update the report.

### M0. Safety net and quick wins
1. Create `mapFlags.ts`, `mapTuning.ts`, error boundary around map overlays, runtime circuit breaker.
2. Fix route label fonts in `RouteOverlay.tsx` (`DIN Pro ...` -> `Gentona Bold` / `Noto Sans Bold`). Confirm the glyph names against the live style JSON.
3. Fix the camera logger header (`centerLng,centerLat`, values are `[lng,lat]`) and fill the unused speed placeholder in `logCameraEvent`.
4. Verify 3D building visibility (min zoom, opacity, pitch) and report; adjust only if clearly broken.
5. Build the simulator and scenario suite (section 7) before changing behaviour, run it against the *current* code, and store the baseline numbers in the report.
6. Update the section 2 matrix `?` rows from the code and record the result in the report.

### M1. Camera controller
1. Implement `cameraController` (section 4.4) and route **every** camera call through it (intro, follow, GROUP, SOS, fit in `useRouteFit`, no-route centre, toggleFollow). List every call site (file:line) in the report.
2. Follow writes: `linearTo`, real-gap duration, lower-third padding, dead-band thresholds unchanged.
3. Compass button (shown when |heading| > 1; one controller write resets north), explicit gesture props on `MapView`, auto-return timer.
4. Intro safety (ref gating, all exit paths, unmount guard, tap to skip). Keep the three intro steps and their timings.
5. Replace the GROUP timer's stale `following` closure with a ref.

### M2. Navigation pipeline and tracking fix
1. `navPipeline`: route snap (section 8 parameters), heading hold with hysteresis, route-bearing preference, circular low-pass with rate limit, prediction with speed and deceleration gates.
2. `motionTrack` (D1) with unit tests.
3. **Hold-release fix (flag `tracking.holdFix`, high risk).** The audit states that while the stationary hold is active `ekf.update()` is not called (only `updateSpeed(0)`), and the stillness test uses a window of about 2 × accuracy, so the filter can lag behind a rider who has started moving and then jump on release (a 56 m single-tick jump was observed). First *verify this by reading the code*. If confirmed:
   - keep feeding position measurements to the EKF while held (zero-velocity pseudo-update, inflated R), and freeze only the *published* position;
   - on release, ease the published position from the anchor to the EKF estimate, limited per tick to `max(speed × dt × 1.5, 4 m)`;
   - spoof/NIS behaviour must not regress: add a simulator scenario proving no new false `spoof_flag`.
   If not confirmed, document what you found and skip.
4. Arrival and dead-reckoning hooks exposed as pure functions (used in M5 and M7).

### M3. Own marker
1. Own avatar uses the same icon pipeline and `riderMarkerLook` as crew, plus a "you" ring. Solo shows only this.
2. Heading chevron: rotation = `headingFast - cameraHeading` in overlay mode, `headingFast - mapBearing` in layer mode.
3. Overlay mode (settled FOLLOW) with runtime anchor calibration; layer mode otherwise, with a short crossfade on switch; automatic fallback to layer mode if calibration fails.
4. Accuracy halo in layer mode (metres to pixels using the current zoom and latitude; update on zoom change only).
5. Remove the old own-puck circle layers; either wire `LiveAvatar` into this component or delete it, and say which.

### M4. Crew layer (the group)
1. Refactor to one `ShapeSource` for all other riders, painted by the motion tracks at `CREW_RENDER_HZ`, only while at least one rider moves; stable empty `shape` retained.
2. Upright avatar (`iconPitchAlignment: 'viewport'`), separate map-aligned arrow layer under it (`iconRotationAlignment: 'map'`, `iconRotate` from smoothed bearing, bearing held below `CREW_BEARING_HOLD_MPS`).
3. Z-order: own on top, then SOS, then speaking, then others (use `symbolSortKey` and `symbolZOrder`; **verify by test or render which direction draws on top** and set accordingly).
4. Declutter: zoom-scaled icon size (smaller at high zoom so a tight pack overlaps by at most ~30%), initials only at high zoom, names from `CREW_LABEL_MIN_ZOOM`.
5. Preserve every look from section 3.8. Stale riders grey after 10 s (existing), dim after 30 s, removed per existing rules.
6. Resilience: first sample renders at true position; jumps over `CREW_SNAP_M` ease over 300 ms; over 150 m snap (reconnect); late or lost packets coast for at most `CREW_COAST_MS` then hold. When a rider is within 25 m of the active route, extrapolate along the route polyline instead of along the bearing.
7. Avatar images registered once per rider and on avatar change, released when a rider leaves.
8. `AppState`: pause loops when inactive; on resume snap crew to the latest snapshot (no long glide).

### M5. Navigation parity
1. Speed-adaptive zoom (table in section 8, slew-limited) and maneuver zoom boost near the next turn.
2. ETA from the sum of remaining step durations (prorate the current step); keep proportional fallback and the "estimate" flag.
3. Off-route threshold `max(30, 2 × accuracy, 2.5 × speed)` held 5 s; re-snap after `SNAP_REENTER_COUNT` consecutive good fixes; off-route reroutes may bypass the 30 s minimum but keep a 10 s floor. Other three triggers untouched.
4. Arrival: within `max(25, accuracy)` of the destination and speed < 3 m/s -> arrival event and HUD state.
5. Alternates: draw grey below the main route with the existing casing style, label chips (Fastest / Safest / Alternative with ETA), tap to preview. **Check whether route choice is group-wide on the server; implement a local per-rider preview only, and do not change the group route unless an existing API supports it.** Report the finding.
6. Voice guidance (dependency check, section 9): announce about 20 s ahead (min 150 m, max 600 m) and again at 50 m; queue and drop stale instructions; duck or defer while crew PTT is active; mute toggle persisted.
7. Lane guidance and speed limits: report whether Ola steps carry them; implement only if present.

### M6. Group UX
1. Off-screen indicators: edge chips for riders outside the visible bounds (poll `getVisibleBounds` at most 2 Hz; direction from bearing relative to camera heading; show distance); tap focuses the rider.
2. Rider strip (collapsible): avatars sorted by along-route position, gap to self from along-route distance (fall back to straight-line off route), SOS riders pinned first and red, overflow chip beyond 8. Hidden on solo rides.
3. `RIDER_FOCUS` mode: tap a rider chip or avatar -> `easeTo`, then follow that rider through the same scheduler; any gesture or FOLLOW returns control.
4. Keep the GROUP button behaviour; group fit includes own and every rider.

### M7. Reliability and platform
1. **Background tracking audit and fix.** Report manifest permissions, whether `watchPosition` has any foreground-service support (react-native-geolocation-service does not provide one), and what keeps JS alive. Implement an Android foreground service (type location) with an ongoing notification for the duration of an active ride, so GPS callbacks, the 1 Hz tick, IMU and socket keepalive survive screen-off. Observed problem: backgrounded, GPS callbacks dropped to about one per 20 s.
2. GPS loss: after 2 s without a fix while moving, dead-reckon along the route (`DEADRECKON_MAX_MS`), show "GPS weak" after 3 s, freeze after the limit, ease back on recovery.
3. Tile and style failure: keep retries and message; add a recover button; never leave a blank map without a message.
4. Feasibility report only: offline packs with an injected style object (does `OfflineManager` need a style URL?), corridor prefetch cost for a 20 km route, Ola traffic availability.
5. Optional auto day/night style switch (flag, default off).

### M8. Search and places
1. Ola autocomplete via the existing server geocoder behind `search.provider`; keep the Google path as is. **Do not remove Google; the owner will review the provider terms for showing Google Places on a non-Google map.**
2. Local saved places and recents, long-press to drop a pin and route to it (P2).

### M9. Final QA
1. Re-run every simulator scenario, record results against the M0 baseline.
2. Accessibility labels on new controls and rider chips (P2).
3. Write `docs/map/MAP_REPORT.md`: updated matrix, flags and final state, tuning constants, simulator instructions, VERIFIED / UNVERIFIED / RISKS, call-site list.

---

## 6. Acceptance gates (checked by the simulator unless marked DEVICE)

| Gate | Requirement |
|---|---|
| G1 | Zero overlapping animated camera writes in every scenario. |
| G2 | FOLLOW writes are `linearTo`, duration within 400 to 1200 ms, except re-entry (`easeTo`, 700 ms). No write at rest after settling (dead-band). |
| G3 | Camera heading rate ≤ 120°/s; zero heading change while speed < 1.5 m/s; no spin across 359 -> 1. |
| G4 | On-route, GPS noise σ = 5 m: displayed lateral error ≤ 2 m (95th percentile); along-route distance never decreases by more than 15 m; no displayed jump larger than `speed × dt × 1.5 + 3 m` between frames. |
| G5 | 6 s GPS dropout: motion continues along the route then freezes; on recovery the displayed position closes the gap within 1 s without a jump over 5 m. |
| G6 | Stop-and-go (0 -> 15 m/s -> 0): overshoot at the stop ≤ 3 m. |
| G7 | Hold release (crawl then go): published displacement per tick ≤ `max(speed × dt × 1.5, 4 m)`; no new false `spoof_flag`. |
| G8 | Parallel road 20 m away does not capture the puck; a 60 m single-fix jump does not move the camera more than the clamp allows. |
| G9 | Group of 5 incl. self (1 Hz ±300 ms jitter, 5% loss): exactly 5 avatars (1 on solo); no per-frame displacement over `maxSpeed × frameDt × 1.5`; no backward motion over 1 m; steady-state error vs ground truth ≤ `speed × 0.5 s + 2 m`; first sample shows no slide-in. |
| G10 | Join/leave reflected within one tick; images registered once per rider; reconnect with riders 300 m off snaps without a visible glide. |
| G11 | Z-order: own above SOS above others. Stale and SOS states render as before. |
| G12 | `setNativeProps` for crew ≤ 30/s and 0/s when nobody moves. CPU time per crew frame < 4 ms for 25 riders (bench). |
| G13 | tsc, lint, all pre-existing tests and new tests green. |
| DEVICE | Visual smoothness, overlay-versus-layer handoff, foreground service with screen off. List these as UNVERIFIED unless run. |

---

## 7. Simulator and test harness

Build in M0, keep permanently.

**Fake camera and clock.** A fake `CameraRef` records every `setCamera` (time, mode, duration, padding) and flags overlap; a controllable monotonic clock drives scenarios deterministically.

**Single-rider scenarios**
- S1 straight at 12 m/s with σ = 5 m noise.
- S2 90° turns at 8 m/s.
- S3 stop-and-go 0 -> 15 -> 0.
- S4 stationary 60 s with drift (camera writes after settle must be 0).
- S5 6 s GPS dropout.
- S6 parallel road 20 m offset.
- S7 crawl at 0.5 m/s then accelerate (hold release).
- S8 single 60 m fix jump.
- S9 U-turn.
- S10 leave route, reroute, re-snap.

**Group scenarios**
- G-A 5 riders in a pack (2 to 15 m spacing) at 12 m/s with jitter and 5% loss.
- G-B rider joins and leaves.
- G-C reconnect snapshot with riders displaced 300 m.
- G-D rider silent for 12 s (stale).
- G-E SOS raised and cleared.
- G-F 25-rider stress bench.
- G-G background pause and resume.

**In-app Dev Ride Simulator (QA build flag `ENABLE_MAP_SIM`, off in production).** Plays the scenarios through the real stores, simulating own movement along the active route plus four virtual riders, with a `MapMetricsOverlay` showing camera writes/s, overlap count, JS fps, crew paint rate and displayed-vs-truth error. This allows full-app testing at a desk or on an emulator without riding.

---

## 8. Tuning constants (defaults; one file, easy to adjust)

```ts
export const T = {
  // camera
  FOLLOW_PITCH: 55, FOLLOW_PAD_TOP_RATIO: 0.36,
  FOLLOW_DT_MIN_MS: 400, FOLLOW_DT_MAX_MS: 1200,
  REENTRY_MS: 700, REENTRY_SETTLE_MS: 850,
  DEADBAND_M: 0.8, DEADBAND_DEG: 2,
  AUTO_RETURN_MS: 8000, GROUP_VIEW_MS: 7000,          // keep existing group value
  ZOOM_TABLE: [[0, 18], [2, 17.5], [8, 17], [16, 16.5], [25, 16]], // m/s -> zoom, linear
  ZOOM_SLEW_PER_S: 0.15, MANEUVER_ZOOM_BOOST: 0.6, MANEUVER_ZOOM_DIST_M: 120,
  // heading
  HEADING_HOLD_IN_MPS: 1.5, HEADING_HOLD_OUT_MPS: 2.5,
  HEADING_TAU_CAM_S: 0.6, HEADING_TAU_ARROW_S: 0.25,
  HEADING_MAX_RATE_DPS: 120, HEADING_DEADBAND_DEG: 1.5,
  ROUTE_BEARING_LOOKAHEAD_M: 20,
  // snap and off-route
  SNAP_MAX_DIST_M: 25, SNAP_BACK_WINDOW_M: 20,
  SNAP_FWD_MIN_M: 100, SNAP_FWD_SPEED_S: 4,
  SNAP_REENTER_COUNT: 3, SNAP_REENTER_DIST_M: 20,
  OFFROUTE_HOLD_MS: 5000,
  // prediction (own)
  PRED_MIN_SPEED_MPS: 2, PRED_FACTOR: 0.8, PRED_MAX_M: 15, PRED_DECEL_CUTOFF: -2,
  // crew
  CREW_RENDER_HZ: 30, CREW_DT_MIN_MS: 700, CREW_DT_MAX_MS: 1500,
  CREW_PRED_MAX_M: 25, CREW_COAST_MS: 1000,
  CREW_STALE_MS: 10000, CREW_DIM_MS: 30000,
  CREW_SNAP_M: 40, CREW_RECONNECT_SNAP_M: 150, CREW_BEARING_HOLD_MPS: 1.5,
  CREW_LABEL_MIN_ZOOM: 15,
  // reliability
  DEADRECKON_MAX_MS: 6000, GPS_WEAK_AFTER_MS: 3000,
};
```

Notes: with prediction, `speed × dt × PRED_FACTOR` is added to the target and set to 0 when speed is below the minimum or deceleration exceeds the cutoff, which prevents overshoot at stops. Defaults are conservative; the simulator gates are the judge, and the owner can adjust constants without touching logic.

---

## 9. Dependencies policy

Allowed only after a documented compatibility check (RN 0.73, old architecture, Hermes, actively maintained, no config-plugin surprises):
- Text-to-speech for M5 (candidate: `react-native-tts`).
- Android foreground service for M7 (candidates: Notifee foreground service, `react-native-background-actions`; check current maintenance status first).

If none passes, implement the rest of the milestone, skip that sub-item, and report. Nothing else is added.

---

## 10. Deliverables

1. Code per milestone, one commit per numbered item.
2. `docs/map/MAP_REPORT.md`: updated section 2 matrix, flag states, final tuning constants, every `setCamera` call site routed through the controller, gate results (numbers, not claims), simulator run instructions.
3. VERIFIED (what you ran), UNVERIFIED (what needs a device), RISKS, and anything skipped with the reason.

## 11. Device checks that need human eyes

1. Ride-screen open: no crash, intro plays, tap skips it.
2. Follow at 10 to 15 m/s: constant-speed glide, puck steady in the lower third, no pulsing.
3. Overlay-to-layer handoff when panning and when pressing FOLLOW.
4. Pack of 5 in tight formation: readable, own avatar on top, arrows follow each rider's direction.
5. GROUP then wait 8 s: returns to heading-up zoomed follow.
6. Screen off for 2 minutes during a ride: tracking and crew updates continue.
7. Off-screen indicators and rider strip with a rider more than 500 m away.
