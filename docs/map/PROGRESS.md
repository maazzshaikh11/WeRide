# Map progress — closeout

Plan: `docs/map/CLOSEOUT.md` (authoritative for this run). Spec: `docs/MAP_MASTER_SPEC.md`.
History: `docs/map/MAP_REPORT.md`.

This is the last feature run. The ONLY open items are the six below. Everything else is
backlog and must not be touched.

## Open

- [ ] **B3.2** Rider strip (M6.2): collapsible; avatars sorted by along-route, leader first;
      gap to self by along-route (straight-line fallback off route); SOS pinned first and
      red; overflow chip beyond 8; hidden on solo; tap focuses. Flag `crew.strip`.
- [ ] **B3.3** `RIDER_FOCUS`: tap chip/avatar/strip -> easeTo, then follow that rider
      through the controller; any gesture or FOLLOW returns control; 8 s auto-return.
      Tests: G1 no overlapping writes; GROUP/SOS/intro still work.
- [ ] **B4** Alternates: grey below the main route with casing, label chips
      (Fastest/Safest/Alternative + ETA), tap previews LOCALLY. Group route and reroute
      untouched. Flag `nav.alternates`.
- [ ] **B6** Accessibility labels: compass, FOLLOW/FIT, GROUP, off-screen chips, rider
      strip, Diagnostics entry, voice toggle.
- [ ] **B7** Final QA: full suites (app, tracking, routing-eta; pre-existing failures
      listed separately), tsc, lint, S1–S15 + G-A…G-G. Final flag table + Google-feature
      matrix + known limits in `MAP_REPORT.md`.
- [ ] **B8** `dist/WeRide-qa.apk` (ENABLE_MAP_SIM=true) and `dist/WeRide-clean.apk`
      (sim removed, MAP_DEBUG_LOG=false); sizes + sha256; simulator absent from clean;
      tag `release-candidate-1`; `docs/map/RELEASE_NOTES.md`.

## Done

- [x] **A1–A8** camera/own marker/crew/foreground service/gpsWeak/zoom/QA build.
- [x] **B1** step ETA, speed-scaled off-route, arrival plate.
- [x] **B2** Ola freeSnap ON with 10 s/300-per-ride client caps and 400/h server quota.
- [x] **B3.1** off-screen crew chips (2 Hz bounds, tap to focus).
- [~] **B5** voice guidance shipped OFF (own Kotlin TTS + scheduler + settings toggle);
      audible check pending a device run.

## Backlog — do not touch

Search / saved places, auto day/night, offline packs, traffic, satellite, any further
sweep, M3 overlay mode, M5 lane/speed-limit data.

## Device checklist — UNVERIFIED

1 intro/skip · 2 glide + lower third · 3 own marker (halo/ring/chevron) · 4 pack of 5 +
chip focus · 5 GROUP -> 8 s · 6 screen off 2 min · 7 gps weak plate · 8 arrival plate ·
9 voice (optional) · 10 freeSnap diagnostics.
