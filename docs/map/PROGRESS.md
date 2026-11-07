# Map progress — closeout

Plan: `docs/map/CLOSEOUT.md` (authoritative for this run). Spec: `docs/MAP_MASTER_SPEC.md`.
History: `docs/map/MAP_REPORT.md`.

This is the last feature run. The ONLY open items are the six below. Everything else is
backlog and must not be touched.

## Open

- [x] **B3.2** rider strip (`crew.strip` ON): collapsible, leader-first, SOS pinned red,
      along-route gap with off-route fallback, overflow +N, hidden solo, tap focuses.
- [x] **B3.3** `RIDER_FOCUS`: chip/strip/avatar -> easeTo then follows that rider; gesture,
      FOLLOW, GROUP, SOS and the 8 s auto-return return control; G1 overlap test added.
- [x] **B4** alternates grey + casing below the main line, label chips, tap previews
      locally; route store/group route/reroute untouched (`nav.alternates` ON).
- [x] **B6** accessibility labels + roles/states on compass, FOLLOW/FIT, GROUP, chips,
      strip, Diagnostics entry, voice toggle, Safe Mode and per-flag switches.
- [x] **B7** final QA: app 1988/19 (4 pre-existing suites), tracking 182/182, routing server
      293/293, client 52/56 (4 pre-existing); tsc+lint clean; flag table, feature matrix and
      known limits in MAP_REPORT. Found + fixed `nav.gpsWeak` still OFF despite A6.
- [x] **B8** `dist/WeRide-qa.apk` + `dist/WeRide-clean.apk` built from `b5f7aee`, sizes + sha256
      recorded, tag `release-candidate-1`, `RELEASE_NOTES.md`. Sim module is bundled in both
      (disabled at build time, not byte-absent).

## Done

- [x] **A1–A8** camera/own marker/crew/foreground service/gpsWeak/zoom/QA build.
- [x] **B1** step ETA, speed-scaled off-route, arrival plate.
- [x] **B2** Ola freeSnap ON with 10 s/300-per-ride client caps and 400/h server quota.
- [x] **B3.1** off-screen crew chips (2 Hz bounds, tap to focus).
- [~] **B5** voice guidance shipped OFF (own Kotlin TTS + scheduler + settings toggle);
      audible check pending a device run.

## Feature batch (independent of the camera/tracking)

- [x] **F1** auto day/night map style: on-device sunrise/sunset, Settings Auto/Light/Dark/App theme (default app theme).
- [x] **F2** saved places (Home/Work/favourites) + recents (cap 10) in Plan→Where; long-press the map drops a pin and opens Route.
- [x] **F3** map search/reverse via the server's Ola geocoder (`/geo/search`, `/geo/reverse`); Google kept, not called.
- [x] **F5 (bug)** stale second "me": own rider filtered from crew seeds/echoes (`withoutOwnRider` + payload id check).
- [x] **F4** `dist/WeRide-clean-2.apk` built from `e75cb60`, sha256 recorded; the riding APK is untouched.
- [x] **F6** current location asks the OS with refinement (best of 3, ≤20 m) before the EKF fallback.
- [x] **F7** a pan no longer auto-re-follows; only the FOLLOW button restores it.
- [x] **F8** the published position is route-snapped, so the crew sees the same dot the rider sees.
- [x] **F9** `routeKey` samples interior points, so a reroute resets the snap (own dot stays on the line).
- [x] **F10** rider-strip distance/chevron/overflow use the theme ink (readable in light mode).
- [x] **F11** Display switches actually toggle (stateful, one list); map style applies immediately.
- [x] **F12** crew avatars interpolate between snapped fixes (no heading extrapolation off the line).
- [x] **F13** search request built without RN's broken `URLSearchParams.set` (it threw, so search fell back to OSM).
- [x] **F14** place names (not postal addresses) on From/destination/results; duplicated map header (ride name + LIVE) removed.
- [x] **F15** back button removed from the map; navigation starts at the top safe area (system back exits).
- [x] **F16** stale meetups never become the hero (Kamothe Run deleted server-side); log paged 5/page; nav voice ducks the crew call.
- [x] **F17** map sketch: route on a map-style ground with a destination pin (grid removed) in the hero and log cards.
- [x] **F18** U-turn maneuver shows a U-turn arrow (provider spells `uturn`; instruction text is checked).
- [x] **F19** real Ola Static Maps thumbnails via the server proxy (key server-side, sketch fallback).
- [x] **F20** route drawn by us over a label-free Ola bounds image (brand line, start/end dots, aspect-true fit).
- [x] **F22** satellite thumbnails from Ola raster mosaic tiles (z14 native) with our route overlay.
- [x] **F24** rides without saved geometry draw the real Ola road route (fetched once, session-cached), not a straight line.
- [x] **F25** post-rejoin recovery: /snap authed, VOX rebuilds on stale socket ids (peer-gone + roster prune).

## Backlog — do not touch

Search / saved places, auto day/night, offline packs, traffic, satellite, any further
sweep, M3 overlay mode, M5 lane/speed-limit data.

## Device checklist — UNVERIFIED

1 intro/skip · 2 glide + lower third · 3 own marker (halo/ring/chevron) · 4 pack of 5 +
chip focus · 5 GROUP -> 8 s · 6 screen off 2 min · 7 gps weak plate · 8 arrival plate ·
9 voice (optional) · 10 freeSnap diagnostics.
