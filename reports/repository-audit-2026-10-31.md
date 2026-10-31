# WeRide — repository audit (2026-10-31)

**What this repo does:** a motorcycle-group rideshare app. A React Native (Android-first) client shows a live map, the rider's EKF-filtered position, hazards reported by the crew, SOS alerts, turn-by-turn guidance and voice chat; a Node/Socket.io backend (Cloud Run, `modules/routing-eta/server`) does routing (Ola Maps), hazard clustering (DBSCAN), SOS delivery, federated-learning aggregation and WebRTC signalling; Firestore stores rides, positions, hazards, SOS and profiles; a Cloud Function pushes SOS notifications; four npm packages are the split owners (`tracking` = EKF + anti-spoof, `hazard-sos` = DBSCAN + CRDT, `routing-eta` = A* + client, `fl-voice` = FedProx + VOX).

**Load assumed:** small. One rider per phone, a crew of roughly 5–15 per ride, a handful of concurrent rides; the backend sees tens of live sockets, not thousands; the FL loop trains on-device every round; Firestore holds a few million position writes per ride-day at worst. The code is written for one rider per device and one backend process — no clustering, no queue, no horizontal scale in the app tier. Everything below is judged against that load, not against a large-scale deployment.

---

## Must fix

1. **Hazard-triggered route recalculation is silently dropped** — `app/src/screens/map/overlays/RouteOverlay.tsx:277`, `modules/routing-eta/src/client/routingClient.ts:61`
   - **What this is:** when a hazard cluster appears on the route, the client asks for a new route. The client enforces a 30 s request budget (`minRecalcIntervalMs ?? 30_000`) and this call does not pass `force: true`, so it is swallowed if any recalculation happened in the last 30 s.
   - **Problem:** the rider is told "hazard ahead, ease off" by the plate, but the route never bends around it. The code comment at `routingClient.ts:93` says the opposite of what the code does ("a new hazard must be routed around now"), so this is a bug, not a decision.
   - **Fix:** add `force: true` to the hazard-triggered `scheduleRecalculation` call (one word). The other three call sites are origin/destination changes and may keep the budget.
   - **If we skip it:** the headline safety feature (avoid a hazard) silently does nothing whenever the rider's route was touched in the last 30 s — exactly when a hazard appears mid-ride.

2. **No app attestation: no Play Integrity, no App Check, no signature check** — `app/index.js:1-13`, `app/android/app/src/main/AndroidManifest.xml`
   - **What this is:** nothing verifies at startup that the binary is the one you shipped, or that the caller is the real app.
   - **Problem:** a repackaged APK with a stolen Firebase config, or a modified client, is accepted silently. The app is also the only thing standing between an attacker and the Firestore rules.
   - **Fix:** add Firebase App Check (Play Integrity) — it is the cheapest option, one dependency and one `ensureInitialized()` call — and fail closed on the backend when the token is missing.
   - **If we skip it:** the rules are the only defence, and a modified client can query them with any stolen credential.

3. **No crash reporting: no Crashlytics, no Sentry, no Bugsnag** — `app/package.json:14-44`
   - **What this is:** there is no crash SDK in dependencies, in Gradle, or in app init.
   - **Problem:** you learn about production crashes from users, not from a dashboard. We spent this session finding three device-only crashes (MapLibre `GeoJsonSource` null-url, MapLibre `mapStyle` rejection, the Transistor license kill) that no automated check would have caught.
   - **Fix:** add `@react-native-firebase/crashlytics` (or Sentry) and one `logError` call in the error boundary you already need for #4.
   - **If we skip it:** every crash is discovered by a rider telling you, which is exactly how the current one was found.

4. **Safety-relevant errors are swallowed** — `app/src/screens/map/MapScreen.tsx:317,331`, `app/src/services/rideForegroundService.ts:29,38`, `app/android/.../RideServiceModule.kt:100-113`
   - **What this is:** `setPresence(...).catch(() => undefined)`, `startVoice(...).catch(() => undefined)`, and empty `catch { }` blocks around the foreground-service start/stop.
   - **Problem:** presence and voice can fail and the UI still says "LIVE" and "unmuted"; the ride service can fail to start and the rider is never told, so the crew sees "no signal" with no explanation.
   - **Fix:** log the error and surface one toast; keep the degraded behaviour, drop the silence.
   - **If we skip it:** the app lies about its own state — the "LIVE" pill and the crew's "no signal" are the same silence.

5. **SOS is not prioritised in the offline queue** — `modules/hazard-sos/src/services/sosService.ts:148-158`, `modules/hazard-sos/src/crdt/syncWorker.ts:366`
   - **What this is:** queued operations have no priority field (`localQueue.ts:26-32`); the sync worker flushes hazard reports first and SOS events after.
   - **Problem:** on a flaky connection an SOS can sit behind a backlog of hazard reports. The SOS is the one thing that must go first.
   - **Fix:** add a `priority` field to `QueuedOperation` and sort the flush queue with SOS first — a handful of lines in `syncWorker.ts`.
   - **If we skip it:** in the exact situation SOS matters (no signal), the alert is the last thing to leave the phone.

6. **Anti-spoofing never reads the mock-location flag** — `modules/tracking/src/ekf.ts`, `modules/tracking/src/sensorStream.ts`
   - **What this is:** `isFromMockProvider` appears nowhere in `modules/tracking/src`. The NIS/consensus gates catch wild injections but not a plausible mock stream.
   - **Problem:** a mock-location app that emits a smooth, plausible track passes every heuristic we have.
   - **Fix:** read `fix.isFromMockProvider` in the EKF update path and flag the fix (the Android `GeolocationResponse` already carries it).
   - **If we skip it:** the only defence against a faked position is "it looked weird", which is exactly what a good faker avoids.

7. **The map camera had three owners and three different primitives** — `app/src/screens/map/MapScreen.tsx` (Camera props, follow effect), `app/src/screens/map/useRouteFit.ts:48-66`
   - **What this is:** the camera was driven by `defaultSettings`, by an imperative `setCamera` effect, and by `camera.fitBounds` — each on a different code path. The route-fit path (`fitBounds`) had never run in a build that worked.
   - **Problem:** the app crashed the moment the new start-of-ride flow began using the fit path: `Text strings must be rendered within a <Text> component` inside the MapLibre map view, on every ride screen open. Bisecting (removing the overlays, then the avatar) left the crash in place; the one path that had never executed in a working build was the fit.
   - **Fix:** one primitive only — `setCamera` with centre+zoom, computed by `planFitCenter` (`app/src/utils/mapFit.ts`); `fitBounds` is no longer called anywhere. The start-of-ride sequence is now an explicit fly-over along the route points, then the follow camera takes over.
   - **If we skip it:** any future camera change can reintroduce a crash that only shows on a device, because nothing in CI runs the real map library (see #18).

## Should fix

8. **Secrets are baked into the JS bundle** — `app/.env:4-7` (`GOOGLE_MAPS_API_KEY`, `TURN_USER`, `TURN_SECRET`)
   - **What this is:** `react-native-dotenv` inlines every value in `app/.env` into `assets/index.android.bundle`. The TURN secret is a credential that authorises relay traffic.
   - **Problem:** anyone who unzips the APK can read them. (The Mapbox token is gone; these are the remaining ones.)
   - **Fix:** keep the TURN credential server-side — the backend already mints TURN credentials (`vox_turn.js`) — and proxy Google Places through the backend, or restrict the key by package name + API.
   - **If we skip it:** a published APK hands out a live relay credential.

9. **The ride's route only exists in memory** — `app/src/store/routeStore.ts` (route is not persisted; `rideRecorder.ts` persists the *recording*, not the route)
   - **What this is:** after an app restart the route store is empty, so the map shows no polyline until the client recalculates.
   - **Problem:** the rider reopens the app mid-ride and the route is gone (the client must refetch it, and the refetch can be dropped by the 30 s budget of #1).
   - **Fix:** write the last route into the ride document (the server already has a `routes` collection) and read it back on open.
   - **If we skip it:** every app restart loses the map's main feature until the network cooperates.

10. **CI is red in three places** — `modules/hazard-sos` typecheck (34 errors inherited from `app/src/*` through the `@app/*` alias), `modules/routing-eta/test/routingClient.test.ts` (4 tests assume no request budget), `modules/routing-eta/server/test/startup.test.js:51` (kills the child at 4 s, which the parallel suite starves)
    - **What this is:** the per-package gates (`lint → typecheck → test`) fail on code that is not broken.
    - **Problem:** red CI teaches people to ignore CI, and the real failures (#1, #4) hide in the noise.
    - **Fix:** narrow the `@app/*` alias in `modules/hazard-sos/tsconfig.json` to the folders it actually needs (theme, store), make the four routing tests pass `force: true`/use a fresh client, and give `startup.test.js` a 10 s kill budget.
    - **If we skip it:** every change ships on a broken signal.

11. **A test depends on the wall clock** — `app/__tests__/crewScreens.test.tsx:148` expects a "RIDE TOMORROW" pill and gets "RIDE TODAY" depending on the hour
    - **What this is:** the fixture's next-ride date is derived from the real clock.
    - **Problem:** the suite fails in the evening and passes in the morning — it is a false alarm generator.
    - **Fix:** freeze the clock in the test (or compute the expectation from the same clock the app uses).
    - **If we skip it:** someone will chase a "broken" pill that is just a time-of-day artifact.

12. **Differential privacy has no ε budget, and the noise is thin** — `modules/fl-voice/src/fl/dpMasking.ts:18-19`
    - **What this is:** clipping at C = 1.0 and Gaussian noise at σ = 0.01; no ε, no accounting, no sensitivity derivation.
    - **Problem:** noise is ≈2.4% of the delta norm (per-coordinate SNR ≈41–100×). An observer can average ~√N rounds down the noise (the same samples are reused every round — `flDataStore.ts:47-49`), so per-rider feature distributions are recoverable in aggregate.
    - **Fix:** pick an ε budget, derive σ from the sensitivity and the batch size, and retire samples per round.
    - **If we skip it:** the privacy claim in the docs is not backed by math; the FL payload itself is clean (only weight deltas leave the device).

13. **Weather does two provider calls and one key is dead** — `app/src/utils/weather.ts:97+`
    - **What this is:** `fetchWeather` tries OpenWeatherMap (key from `app/.env`) and falls back to Open-Meteo.
    - **Problem:** the OpenWeatherMap key currently returns HTTP 401 ("Invalid API key"), so every load wastes a request and logs an error. The card still works (Open-Meteo), which is why it looked fine.
    - **Fix:** activate the key (OpenWeatherMap needs 10 min–2 h for new keys) or drop the provider until it is valid.
    - **If we skip it:** one wasted round trip per weather refresh and noise in the logs.

14. **Production errors are logged with `console.error`** — `app/src/services/socketService.ts:46-58` (added during this debugging), `app/src/screens/map/MapScreen.tsx` style log
    - **What this is:** socket connect/disconnect/error go to `console.error` in release builds.
    - **Problem:** release logs mix app errors with system noise, and there is no crash pipeline (#3) to collect them.
    - **Fix:** keep them for now (they earned their place during the debugging) but route them to the crash SDK once #3 exists.
    - **If we skip it:** minor.

## Nice to have

15. **Mapbox leftovers** — `app/.env.example:5`, `app/scripts/screenshots/stubs/mapbox.js`, `modules/hazard-sos/test/__mocks__/mapboxMock.js` (+ its mapping in `modules/hazard-sos/jest.config.js`), plus the Mapbox sections in `docs/`
    - **What this is:** the Mapbox SDK is gone from the app, but the sample token, the screenshot stub, the hazard module's Mapbox mock and a lot of documentation still refer to it.
    - **Problem:** someone will follow the docs and try to configure Mapbox again.
    - **Fix:** delete the stub and the mock, drop the sample token, and replace the Mapbox paragraphs with the Ola ones.
    - **If we skip it:** confusion, not breakage.

16. **Dead code** — `app/src/utils/mapFit.ts:46` (`planFit`, now unused after the camera rework), `app/src/screens/map/OlaNavMap.tsx` (written, never wired into a screen), the untracked top-level Go `server/` and `*.log` files at the repo root
    - **What this is:** code that nothing calls.
    - **Problem:** two camera implementations (the live map's and `OlaNavMap`'s) will drift apart; the Go service looks like a second backend.
    - **Fix:** delete `planFit` and `OlaNavMap.tsx` (the live map now does everything it did), and decide whether the Go service is alive — if not, delete it.
    - **If we skip it:** future readers maintain two cameras.

17. **Two weather parsers and two providers in one file** — `app/src/utils/weather.ts` (`parseWeather` + `parseOwmWeather`)
    - **What this is:** Open-Meteo and OpenWeatherMap have different shapes, so there are two parsers and two URLs.
    - **Problem:** the file grows a third variant with the next provider.
    - **Fix:** keep one provider until the second is actually used (see #13).
    - **If we skip it:** mild duplication.

18. **CI never runs the real map library** — `app/jest.setup.js` (the `@maplibre/maplibre-react-native` mock)
    - **What this is:** every app test renders a mocked map. The mock is a set of host-component strings, so it cannot reproduce anything native.
    - **Problem:** all three device-only crashes of this session (GeoJsonSource null-url, the mapStyle rejection, and the camera fit) passed 100% of the unit tests. The crash in #7 was found only by running on your phone.
    - **Fix:** add a smoke test that mounts the real MapLibre components under the RN test renderer (native calls stubbed) — it will not catch native bugs, but it will catch "this component cannot be rendered with these props", and it keeps the props honest.
    - **If we skip it:** every map change carries device-only risk.

---

**Verdict:** Not ready to ship. The map itself is now correct on-device (Ola tiles, immersive follow camera, live turn guidance, green destination marker), but two of the Must-fix items are safety-relevant and silent: the hazard reroute that never fires (#1) and the SOS that is not prioritised (#5). Three more (attestation, crash reporting, swallowed errors) mean you would not learn about the next failure until a rider tells you. The good news: the data layer is genuinely tight — Firestore rules are per-field allowlists with `routes`/`fl_rounds` server-write-only, the FL upload carries only weight deltas, and the backend refuses unauthenticated and malformed traffic.

**Lean:** -120 lines and -1 dependency possible. Deleting `planFit`, `OlaNavMap.tsx`, the Mapbox mock/stub and the dead sample token removes roughly 120 lines; dropping the second weather provider removes ~40 more lines and one failure mode; `@react-native-firebase/crashlytics` would add one dependency back, so the net is -1 only if you take Crashlytics. Nothing else in the tree is worth deleting — the module split (tracking/hazard-sos/routing-eta/fl-voice) is justified by the ownership rules in `AGENTS.md`.

**Not checked:** iOS (no iOS build or device in this environment); the Cloud Function in `infra/firebase/functions` (only its manifest entry was reviewed); the Python ETA training pipeline under `modules/routing-eta/server/training` (the LightGBM model file was inspected, the training code was not); the Firebase emulator rule tests under `infra/firebase/rules-test` (the rules were read, the suite was not run); `modules/fl-voice`'s VOX/WebRTC runtime behaviour on a real peer connection; the Go `server/` service (untracked, unknown ownership); and the whole app tier under a realistic multi-ride load (I only ever drove one ride on one device).
