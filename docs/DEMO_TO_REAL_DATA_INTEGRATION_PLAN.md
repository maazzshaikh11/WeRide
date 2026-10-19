# Demo → Real-Data Integration Plan

**Date:** 2026-10-08 · **Audited against:** `demo.html` (repo root, committed, the approved "Signage"
prototype) and the older untracked `WeRide_DEMO (1).html` for comparison.

## Purpose

`demo.html` is a UI/UX reference only. Every fictional runtime value in it (rider names, counts,
ETAs, distances, history, alerts, family members, voice participants, codes) is **not a source of
truth**. This document maps every dynamic demo element to the real WeRide source that must feed the
React Native app, states the current integration status from code audit, and classifies each value.

**Audit conclusion up to the date of this file:** the mapping below was **implemented in prior
commits** (see `docs/DEMO_PARITY_SPEC.md`, commit `287306e` and earlier). The in-flight working-tree
changes (remaining-route ETA/km, all-day plan times, roll-call entry, road toast alignment) finish
the last UX gaps. The residual items are the honest-stub features (VOX media, FL training, family
live links) that stay stubbed **by declared design** — they are never faked.

## 1. Classification legend

1. **REAL + WORKING** — a real backend/service exists and the UI consumes it.
2. **REAL + PARTIALLY WIRED** — exists; wiring gaps or honesty guards remain.
3. **REAL SERVICE EXISTS, UI NOT WIRED** — none remain; all real services are wired as of audit.
4. **HARD UI BEHAVIOUR** — a visual rule (animation, layout), not data.
5. **MOCK / HARDCODED IN PRODUCTION UI** — none found (audited 2026-10-08; see
   `DEMO_DATA_REMOVAL_AUDIT.md`).
6. **DEFERRED (honest)** — no backend by design; UI shows an explicit unavailable state, never fake
   data (VOX audio media, FL training, family live-link backend).
7. **NOT IMPLEMENTED** — demo element deliberately not shipped (demo-only shortcuts, fictional
   chips).
8. **BLOCKED** — needs manual credentials/ops (Mapbox token empty ⇒ manual entry; Firestore rules
   deploy; server sidecars).

## 2. Master mapping — Home / Garage (Ride tab)

| Demo Element | Demo Data (fictional) | Real Source | Existing Implementation | Current Status | Required Change |
|---|---|---|---|---|---|
| Hero ride card | "Sunrise Ghat Run", "Bandra Fort → Lonavala", 84 km | Crew's rides: Firestore `groups/*` + `route_stats` | `screens/garage/RideHomeScreen.tsx`, `RideHero.tsx`, `ridesStore` | REAL + WORKING | none |
| "N riders" | "5 riders · 6 of 6 confirmed" | rides' RSVP docs + membership | `utils/crews`/`rideHero` counters | REAL + WORKING | none |
| Rider avatars | Arjun/Meera/Zoya/Dev/Ishan/Kabir initials | `users/{uid}` public profiles + initials | `AvatarStack`, `CrewAvatars`, `profileStore` | REAL + WORKING | none |
| "Together km" | "4,210 km together" | `users/{uid}.stats` (computed by ride logs) | `rideHero` stats | REAL + WORKING | none |
| Upcoming rides | "Mulshi Lake Loop" | real crew `groups` with `status=planned` | `RideHomeScreen` "Also coming up" | REAL + WORKING | none (`RideInfoSheet` open-roll-call path added in WIP) |
| Weather card | "21° · clear until noon" | Open-Meteo (`utils/weather.ts`, no key), 15-min cache | `WeatherCard` | REAL + WORKING | none |
| New-ride plan flow | route options "Fastest/Smoothest/Scenic" | routing server `/route` + `buildOptions` | `PlanRouteScreen`, `planDraftStore` | REAL + WORKING | none |
| Roll-out time | 5:00–10:00 AM range | full day 15-min slots, `nextSlotMin` snap | `utils/planWhen.ts` | REAL + WORKING (WIP: full day) | none |

## 3. Live ride / map (`MapScreen` + `map/live/*`, `map/overlays/*`)

| Demo Element | Demo Data | Real Source | Implementation | Status | Required Change |
|---|---|---|---|---|---|
| Rider markers | animated demo SVG path positions | `verified_location` socket stream + EKF (tracking module), `ridersStore` | `RiderMarkerOverlay`, `riderMarkerState` (RED/GREY states from spoof/HLC staleness) | REAL + WORKING ("Nothing is simulated" — `liveGeometry.ts:4`) | none |
| Rider count | "8 riders · Convoy synced" | members with fresh fixes + this device | `liveRide.ts` | REAL + WORKING | none |
| My position | demo fake | device GPS → `TrackingService`, `ownLocationPublisher`, user puck | `MapScreen` camera | REAL + WORKING | none |
| Route line + recalc | fictional route | Mapbox Directions via `modules/routing-eta/server`; recalc on >100 m move / hazard change | `routeStore`, `RouteOverlay.scheduleRecalculation` | REAL + WORKING | WIP adds remaining km/min from live projection (`utils/routeProgress.ts`) |
| ETA / distance | "22 min", "14.2 km" | route response, scaled by remaining share | `RouteSheet`, live HUD | REAL + WORKING (WIP) | none |
| ETA clock | demo literals | `clockAfter(remainingMin)` | MapScreen | REAL + WORKING (WIP) | none |
| Safety score | "91" | server-computed `safety_score` (`server/safety_score.js`) | `RouteSheet`, hero/KVs | REAL + WORKING | none |
| Hazard markers/clusters | "Pothole cluster near Khopoli (3 reports)" | Fabric `groups/{id}/reports` → DBSCAN cluster → `hazards/*`; confirm/gone votes | `HazardOverlay`, `HazardSheet`, `hazardConfirmService` | REAL + WORKING | none |
| FABs (SOS, signal, navigate) | demo buttons | `SosFab` (real `sosFlowService`), `SignalSheet` (socket `signal:send/received`, offline ⇒ honest "not sent"), nav FAB opens Google Maps deep link to the next real stop | REAL + WORKING | none |
| Music widget | "Kesariya — Arijit Singh / Spotify connected" | none — no music backend in spec | — | NOT IMPLEMENTED (deliberate) | none (must never be faked) |
| Network banner / stale rider | "Kabir · NO SIGNAL · last seen Ns ago" | real socket state + HLC staleness | `NetworkBanner`, `nextNetworkBanner`, rider NO-SIGNAL chips | REAL + WORKING | none |
| {DIAG} NIS debug row | EKF NIS debug numbers | real NIS subscription | `RiderMarkerOverlay:252` | REAL, `__DEV__`-only | none |

## 4. Road screens (Meetup / Stop / Arrive)

| Demo Element | Demo Data | Real Source | Implementation | Status | Required Change |
|---|---|---|---|---|---|
| Roll call | "Meera confirmed · Dev 2 min" | `groups/{id}/roll_call`, RSVP, presence, meetup-distance derivation | `MeetupScreen`, `rollCall.ts` | REAL + WORKING | none |
| Google Maps deep links | fictional stops | real `google-maps-links` for matched coordinates | `leg.ts`, `googleMapsDeepLink` | REAL + WORKING | none |
| Scheduled stops | "Chai Point 12 km / Fuel 19 km" | plan stops from ride plan (or honest single destination) | `stopsStore.syncFromPlan`, `StopScreen` | REAL + WORKING | none |
| Arrival / end | "Arrived · Lonavala" | real distance < threshold + lead `finishOwnRide` | `ArriveScreen`, `rideFlow` | REAL + WORKING | none |
| Ride recorder | (implicit) | 1 Hz own fixes + events | `rideRecorder` | REAL + WORKING | none |

## 5. Crews / Log / Me / sheets

| Demo Element | Demo Data | Real Source | Implementation | Status | Required Change |
|---|---|---|---|---|---|
| Crew list/detail | "Sunday Slow Rollers (14 riders)" | `crews/*`, `subscribeMyCrews` | `CrewsScreen`/`CrewScreen` | REAL + WORKING | none |
| Join with code | `GHOST7` / `TUES42` | real 6-char crew/ride codes in Firestore `join_codes` | `JoinScreen`, `joinCodes.ts` | REAL + WORKING | `K4N9TZ`/"autofill 482913"/`+919876543210` demo accents **not shipped** (correct) |
| History (Log tab) | 4 demo rides + weekly bars + "1,286 km" | `users/{uid}/ride_logs` + `logStats` real computation | `LogScreen`, `RecapScreen` | REAL + WORKING | none |
| Recap/share card/rate | demo recap values | real log for THE ride | `RecapScreen`, `ShareCardSheet` | REAL + WORKING | none |
| Privacy/permissions/SOS settings | fictional toggles | real `PermissionsAndroid`, FCM, prefs in `users/{uid}/private/settings` | `MeScreen`, `PermissionsSheets` | REAL + WORKING | none |
| Family watchers | "Mom / Priya (sister)" | **no family backend exists** | `FamilySheet` honest copy + one-time OS share of last fix | DEFERRED, honest (declared) | none (never fake a watcher list) |
| Voice "8 IN CALL" | fictional participants | VOX room join is real (`voxClient` + `/vox` socket); **peer media is stub** TODO | `useVoiceChannel`, `VoicePrefsSheet` | REAL (signaling/PTT) + VOICE MEDIA DEFERRED, honest UI | none (Rule 11: do not implement deferred transport now) |
| FL status | — | `/fl/*` proxy + consent prefs real; `trainLocal` returns zero delta (no TFLite) | `flService`, `FlStatusOverlay` honest default | DEFERRED, honest | none |

## 6. Global systems

| Area | Demo Data | Real Source | Status | Change |
|---|---|---|---|---|
| Auth | "Use demo number", "Autofill 482913" | Firebase phone/SMS OTP + real email routes (`authService`) | REAL + WORKING; demo accents not shipped | none |
| Toasts | ~200 fictional messages | real results of every action (validations, offline, drill, SOS) | REAL + WORKING (WIP: 3-cap, two-line subtitle, road-end alignment) | none |
| Confirmations | fictional modals | real `Sheet` overlays before destructive/irreversible actions | REAL + WORKING | none |
| Offline rules | fabrication | honest "queued/not sent/offline" variants everywhere (signals, SOS queue, log queue) | REAL + WORKING | none |
| Empty states | populated demo data | proper empty/copy states (no rides / no alerts / no history) | REAL + WORKING | none |
| Themes | "Signage/Demo", "Ember" palettes | real palette objects; **the word "Demo" is a user-visible theme label** | labelled, fine, but renamed in WIP pass to "Signage" (Phase 6) | cosmetic |

## 7. Known external/operational blockers (unchanged from the last audits)

- `app/.env` `MAPBOX_TOKEN` empty ⇒ style 401 / geocoding off — **manual credential entry**.
- Firestore rule deployment: repo rules are fixed and tested, but deployment requires a logged-in
  Firebase CLI account.
- VOX peer-connection management and FL model training remain explicit TODOs in their owner
  modules (design decision, not a UI bug).

## 8. What demo data a reviewer may still see at runtime

Only values originating from real Firebase documents — which in this checkout can include the
**teamDSY seeded demo account** (`infra/firebase/seed/`, commit `dceff01`, Meera/Zoya/Dev/Ishan/Kabir
"seed-" profiles). Those are real Firestore documents owned by the team for the tomorrow demo, not
hardcoded arrays: the app displays whatever profiles exist in the project it points at. The seed
script itself prints a warning and must not be run against production.
