CLOSEOUT RUN. This is the last feature run. It supersedes earlier ordering. No questions.

PREFLIGHT: list running opencode processes (report them, do not kill any you did not
start). git status must be clean. Run ./gradlew --stop in app/android before building.

Rewrite docs/map/PROGRESS.md so the ONLY open items are B3.2, B3.3, B4, B6, B7, B8.
B2 stays done. B5 becomes "[~] shipped OFF; audible check pending". Everything else is
backlog: do not touch it.

B3.2 Rider strip (spec M6.2): collapsible; avatars sorted by along-route position,
  leader first; gap to self by along-route distance (straight-line fallback off route);
  SOS riders pinned first and red; overflow chip beyond 8; hidden on solo rides; tap
  focuses the rider. Flag crew.strip ON if its tests pass.
B3.3 RIDER_FOCUS: tap a chip, avatar or strip entry -> easeTo, then follow that rider
  through the camera controller; any gesture or the FOLLOW button returns control; 8 s
  auto-return. Tests: no overlapping camera writes (G1); GROUP, SOS and intro still work.
B4 Alternates: draw grey below the main route with casing, label chips (Fastest / Safest
  / Alternative with ETA), tap to preview LOCALLY. The group route and the reroute/off-
  route logic stay untouched. Flag nav.alternates ON if its tests pass.
B6 Accessibility labels on new controls: compass, FOLLOW/FIT, GROUP, off-screen chips,
  rider strip, Diagnostics entry, voice toggle.
B7 Final QA: full suites once (app, tracking, routing-eta; list pre-existing failures
  separately), tsc, lint, scenarios S1-S15 and G-A..G-G. Write the final flag table
  (ON/OFF with reason) and the final Google-feature matrix status into
  docs/map/MAP_REPORT.md. Known limits list: no live traffic, satellite or offline
  (Ola does not provide them); search/saved places/auto day-night in backlog; voice
  audible check pending.
B8 Release builds: (a) QA build with ENABLE_MAP_SIM=true -> dist/WeRide-qa.apk;
  (b) clean build with ENABLE_MAP_SIM removed and MAP_DEBUG_LOG=false ->
  dist/WeRide-clean.apk. Restore app/.env afterwards. Report size and sha256 for each,
  and confirm the simulator code is absent from the clean build. Tag release-candidate-1.
  Write docs/map/RELEASE_NOTES.md: what changed, flags, known limits, device checklist.

RULES: one commit per item, green (tsc, lint, touched suites), 3 report lines per commit.
If an item is blocked, mark it [~] with the reason and move on. Add no scope. Stop after B8.
