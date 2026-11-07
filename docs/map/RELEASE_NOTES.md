# WeRide — release candidate 1 (map closeout)

This is the build to ride. Two artifacts, same source commit, different build flags.

| artifact | purpose | build flags |
|---|---|---|
| `dist/WeRide-qa.apk` | desk testing | `ENABLE_MAP_SIM=true` (5-rider simulator + metrics bar) |
| `dist/WeRide-clean.apk` | real riding | simulator off, `MAP_DEBUG_LOG=false` |

## What changed

- **Navigation camera on the shared state.** One `NavState` drives the follow camera and the own marker: windowed route snap, heading chain, motion-track chase. The controller remains the only camera writer (single-flight, dead-band).
- **Own marker rebuilt (layer mode):** look-table avatar, white "you" ring, accuracy halo in real metres (zoom/latitude aware), map-relative heading chevron.
- **Crew layer:** one ShapeSource painted at ≤30 Hz from a per-rider motion track, upright avatars with a separate heading arrow, z-order own > SOS > speaking > others.
- **Rider strip + off-screen chips:** leader-first by along-route position, SOS pinned red, gap to you, overflow beyond 8, hidden when solo; chips on the map edge point at far riders. Tap follows that rider and returns to you after 8 s or on any gesture.
- **ETA from the server's step durations** (prorated inside the current step), speed-scaled off-route threshold, green "Arriving" plate inside 200 m.
- **Alternates** drawn grey below the main line with `Fastest / Safest / Alternative · N min` labels; tapping one highlights it locally — the group route and reroute logic are untouched.
- **Free-riding snap (Ola SnapToRoad via the server):** capped at one call per 10 s and 300 per ride, 30 s backoff after a failure, server quota 400/hour per user; the corrected offset is held flat for 15 s.
- **Tracking reliability:** real elapsed dt, input cleaning with a 5 s rescue (the puck never freezes on a rejection streak), physical-plausibility spoof gate, trapezoidal prediction, Doppler-speed publishing, bounded published steps while parked.
- **GPS weak** plate + 1 Hz dead-reckon while weak (freezes at 6 s).
- **Foreground service** now declares its Android 14 service type and runs from meetup through live, so tracking survives screen-off.
- **Diagnostics** (long-press the compass, or Me → Diagnostics): effective flags with QA switches, breaker log, last 50 errors, last-ride summary, free-snap counters, Copy under 8 KB, mock-location notice.
- **Voice guidance (OFF by default):** our own Kotlin TextToSpeech engine with music ducking; announcements ~20 s ahead (150–600 m), repeat at 50 m, deferred while crew push-to-talk is active. Enable in Display → Voice guidance. **Audible behaviour is unverified.**

## Flags

ON: `camera.controller`, `camera.compass`, `nav.pipeline`, `tracking.holdFix`, `tracking.predictPublish`, `tracking.realDt`, `tracking.cleanInput`, `tracking.vehicleModel`, `tracking.spoofGate`, `tracking.headingQ4`, `crew.motion`, `crew.chips`, `crew.strip`, `nav.zoom`, `nav.alternates`, `nav.gpsWeak`, `nav.freeSnap`.

OFF: `nav.voice` (audible check pending), `own.overlayMarker` (layer mode only this release), `search.provider`, `search.savedPlaces`, `style.autoDayNight`, `sim.enabled`.

Safe Mode (Diagnostics) turns every post-M1 flag off and keeps the M1 camera behaviour.

## Known limits

- No live traffic, satellite imagery or offline packs — the provider does not offer them.
- Search, saved places and auto day/night are backlog.
- Voice guidance is built but OFF until someone listens to it on a phone.
- A rider's reroute changes only their own line; the group's shared route is not rewritten.
- Free-snap is capped (one call per 10 s, 300 per ride) and does nothing on-route.
- Overlay (screen-fixed) own marker is not in this release; the marker is a map layer.

## Device checklist

1. Cold start: intro, tap-to-skip, follow engages after it.
2. Puck stays on the line through turns and slow stretches; arrow steady at traffic lights.
3. Own marker: halo, ring and chevron readable; chevron points along travel.
4. Crew: 5 avatars smooth, arrows settle, nobody turns RED unfairly; chips and strip appear for far riders; tapping one focuses and returns.
5. GROUP frames everyone and returns to follow in ~8 s.
6. Screen off for 2 minutes on an active ride: tracking and the notification survive.
7. Airplane mode 5 s: "GPS weak" plate, puck dead-reckons up to 6 s then freezes; recovery closes the gap.
8. ETA looks sensible; "Arriving" appears within 200 m.
9. Optional: Display → Voice guidance, listen, check ducking and mute.
10. Free riding off-route: puck holds the road; Diagnostics shows free-snap calls rising ~6/min.

If anything is wrong: Diagnostics → Copy, send the text plus a screenshot.

## Artifacts

Built from commit `b5f7aee` (the tree with all suites green), `ENABLE_MAP_SIM` set for the
QA build and removed for the clean one, `MAP_DEBUG_LOG=false` in both.

| file | size (bytes) | sha256 |
|---|---|---|
| `dist/WeRide-qa.apk` | 80 333 275 | `c45e2f085ccc0bcc822d33bad27db440965c0e3af96fc3f0be57b4e118a77840` |
| `dist/WeRide-clean.apk` | 80 333 286 | `e6033bb7b2b592b98ff4c5c415cda7d92d10ed41bb1f31f6447110f350ba25e3` |

`app/.env` was restored to its development state (`ENABLE_MAP_SIM=true`) after the builds;
re-running the build script regenerates both artifacts.

**Simulator in the clean build:** the module text is **present** in both bundles — Metro
does not tree-shake a statically imported module. The clean build disables it at build time
(`MAP_SIM_BUILD` requires `ENABLE_MAP_SIM=true`, which the clean `.env` does not set), so it
never mounts and no simulator code runs. It is **not byte-absent**; a truly stripped build
needs a separate Gradle flavor that excludes the module — not done here.

Tag: `release-candidate-1`.

## Second clean build (F1–F3 + the stale-dot fix)

Built from `e75cb60` with `ENABLE_MAP_SIM` removed and `MAP_DEBUG_LOG=false`; `app/.env`
restored afterwards. **`WeRide-clean.apk` is unchanged** — this is an additional artifact.

| file | size (bytes) | sha256 |
|---|---|---|
| `dist/WeRide-clean-2.apk` | 80 339 554 | `755484e9c68400b79aa9006520fe846ec2e062c8d95da6be717529c63e26de23` |

What changed since `WeRide-clean.apk`:

- **Auto day/night map style** (device-local sunrise/sunset) with a Settings choice:
  Auto / Light / Dark / App theme, default App theme.
- **Saved places and recents**: Home/Work, favourites, last 10 destinations in Plan → Where;
  long-press the map drops a pin and opens the Route step for it.
- **Search through the server's Ola geocoder** (`/geo/search`, `/geo/reverse`); Google stays
  in the code but is not called for map results.
- **One "me" on the map**: the crew seed/echo of your own rider is dropped, so the stale
  second own marker is gone.
- Voice guidance is ON (it was already built; it now speaks).

Same device checklist as above. Expect the second "me" to be gone; if a stale dot still
appears, Diagnostics → Copy plus a screenshot is the fastest way to identify which layer
painted it.
