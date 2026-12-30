# WeRide research fact sheet

Source of truth for the research paper. Compiled 2026-12-30 from the code at commit `6f41608` (2026-12-10), the project documents, and tests re-run on a clean copy.

**How facts are marked**

| Mark | Meaning |
|---|---|
| **LIVE** | Runs in the app or server path that a rider uses |
| **BUILT** | Implemented and tested, but not in the live path |
| **[R]** | Result reproduced on 2026-12-30 while preparing this sheet |
| **[D]** | Result taken from a dated project document, not re-run |

When a project document and the code disagree, this sheet follows the code. Section 14 lists the disagreements.

## 1. Read this first

WeRide is a working group-ride safety app with a broad, well-tested implementation. Its evidence is mostly simulation and unit tests, with very little field data. Seven points decide what the paper can claim:

1. **A\* is not the live router.** The live server ranks road routes from Ola Maps by nearby hazards. A\* with hazard penalties runs only on small synthetic graphs.
2. **The EKF is not more accurate than raw GPS in our own moving test without IMU data.** RMS error is 25.88 m against 12.19 m. Its clear win is parked drift: 0 m against 644 m of false movement.
3. **The ETA model beats our heuristic on Chicago taxi trips, but not on Mumbai spot checks.** Against Ola's duration on six Mumbai routes, mean error is 12.1 min for the model and 5.8 min for the heuristic.
4. **FedProx did not beat FedAvg in our experiment.** Final error was 1.9% higher at μ = 0.01 and 17.6% higher at μ = 0.1.
5. **Federated learning cannot start on a fresh server.** Clients wait for global weights, and the server creates them only after a first client update. This needs a fix before any FL deployment claim.
6. **The privacy noise has no (ε, δ) guarantee.** Say "clipping and Gaussian noise", not "differentially private".
7. **There is no user study, no multi-rider field trial and no real crash data.**

## 2. Identity

| Item | Value |
|---|---|
| Name and tagline | WeRide, "Everyone home" |
| Type | Mobile app and backend for group motorcycle rides |
| Region | India (phone sign-in defaults to +91, emergency dial 112, Ola Maps) |
| Main platform | Android: minSdk 21, target and compile SDK 34, version 1.0, package `com.weride` |
| iOS | Project exists; template bundle ID, no push entitlement, not verified on a device |
| Repository history | 50 commits visible in this clone, 2026-11-07 to 2026-12-10 |
| Size | About 52,000 lines of source and 47,000 lines of test code (TypeScript, JavaScript, Kotlin, Go, Python, Firestore rules) |

**Team structure** (from the project spec)

| Role | Area |
|---|---|
| Person A | Live tracking and anti-spoofing |
| Person B | Hazards and SOS |
| Person C | Routing, ETA, groups, UI lead |
| Person D | Federated learning and voice |

The method was contract-first: seven JSON schemas were frozen early, and each person built against mocks. The plan covered seven weeks.

## 3. Problem and research gaps

| Gap in existing practice | WeRide's response |
|---|---|
| Phone GPS drifts and can be faked | EKF fusion, innovation-based spoof check, mock-provider check |
| SOS fails when the network drops | Local-first SOS with CRDT merge, HLC ordering, and SMS fallback |
| Hazard reports are unfiltered and duplicated | Per-type DBSCAN clustering, time-decayed score, crew confirmation |
| Route choice ignores crowd-reported hazards | Hazard-aware ranking of alternative routes |
| Generic ETAs are inaccurate | LightGBM ETA with a heuristic fallback |
| Central collection exposes trajectories | On-device training that uploads only clipped, noised weight changes |
| Riders cannot use a phone screen safely | Group voice, spoken directions, one-tap signals, glove mode |

These gaps are the project's own framing. The paper still needs citations for each one.

## 4. Objectives, techniques and real status

| Objective | Technique | Status |
|---|---|---|
| 1. Tracking and anti-spoofing | 4-state EKF, GPS + accelerometer + gyroscope | **LIVE** |
| | NIS chi-square spoof gate with plausibility check | **LIVE** |
| | Android mock-location rejection | **LIVE** |
| | Route snapping, dead reckoning, prediction | **LIVE** |
| 2. Hazards and SOS | DBSCAN on the device | **LIVE** |
| | OR-Set CRDT and hybrid logical clock for SOS | **LIVE**; remote-clock merge (`receive`) is not called |
| | SMS, push alert, 112 dialler | **LIVE**; delivery not verified on devices here |
| | Crash detection with countdown | **LIVE**, on by default; unit-tested only |
| 3. Safe routing and ETA | Hazard-aware ranking of provider routes | **LIVE** |
| | A\* with hazard penalties | **BUILT**: synthetic graphs only |
| | LightGBM ETA service | **LIVE** when the service is deployed; otherwise heuristic |
| 4. Private learning and voice | FedProx client, clipping and noise | Wired into the app; blocked by the cold-start problem |
| | Multi-client federated rounds | **BUILT**: not called by the production server |
| | WebRTC group voice | **LIVE** |
| | Voice activity detection (VAD) | **BUILT**: tap-to-talk is what riders use |

## 5. System architecture

```text
React Native app (Android; iOS scaffold)
  |-- tracking     sensors -> EKF -> spoof check -> publish
  |-- hazard-sos   report -> DBSCAN; SOS -> OR-Set -> queue -> sync
  |-- routing-eta  route client, crew service
  |-- fl-voice     WebRTC voice, on-device training
        |                    |                       |
   HTTPS / Socket.io     WebSocket              Firebase SDK
        |                    |                       |
  Node.js server        Go gateway         Auth, Firestore, FCM
  routes, ETA, voice    1 Hz ride          security rules,
  signalling, FL        broadcast          SOS Cloud Function
        |
  Ola Maps API   and   Python LightGBM service
```

| Layer | Technology |
|---|---|
| App | React Native 0.73.11, React 18.2, TypeScript, Zustand, MMKV, Hermes |
| Map | MapLibre 10.4 with Ola Maps vector styles |
| Device | react-native-sensors, geolocation service, WebRTC 118, vision-camera (QR), Keychain/Keystore |
| Own Android modules | Audio routing, ride foreground service, SMS, text-to-speech (Kotlin) |
| API server | Node.js, Express, Socket.io |
| Realtime gateway | Go, gorilla/websocket |
| ETA service | Python, Flask, LightGBM |
| Cloud | Firebase Auth, Firestore, Cloud Messaging, one Cloud Function (`asia-south1`) |
| External data | Ola Maps (routes, search, tiles, road snap), Open-Meteo (weather), Overpass (places along the route) |
| CI definition | `infra/ci/ci.yml`: app, four modules, Go gateway, rules, security, contracts. It is not in `.github/workflows`, so GitHub does not run it. |

**Data contracts:** `verified_location`, `hazard_report`, `hazard_cluster`, `sos_event`, `route_contract`, `fl_model_update`, `vox_signal`.

**Two realtime paths exist.** Socket.io carries location, signals and voice setup. The Go gateway also broadcasts ride locations at 1 Hz, and the app uses it for rider markers and profile details. Describe both, or decide which one the paper covers.

## 6. Objective 1: tracking and anti-spoofing

### 6.1 Filter

State: latitude (°), longitude (°), speed (m/s), heading (°). Input: forward acceleration *a* and yaw rate *ω*.

```text
lat'     = lat + v_avg * dt * cos(heading) / 111320
lng'     = lng + v_avg * dt * sin(heading) / (111320 * cos(lat))
speed'   = speed + a * dt
heading' = heading + omega * dt
v_avg    = (speed + speed') / 2

P'   = F P F^T + Q(dt)
y    = z_gps - H x
S    = H P' H^T + R
K    = P' H^T S^-1
P    = (I - K H) P' (I - K H)^T + K R K^T      (Joseph form)
NIS  = y^T S^-1 y
```

| Parameter | Value |
|---|---|
| Process noise (1 s) | Position (1 m)², speed 0.01, heading (2°)² |
| Q scaling | By *dt*; speed and heading terms also by min(3, 1 + v/15) |
| Measurement noise | From reported GPS accuracy, limited to 3–1000 m |
| Outlier handling | One-off NIS above 5.99 inflates S by up to 8× |
| GPS speed update | Separate 1-D update, σ = 0.5 m/s, gain at least 0.5 |
| Tick | 1 Hz, with real *dt* limited to 0.2–2 s |
| Sensors | Accelerometer and gyroscope 10 Hz; GPS requested every 1 s |
| Orientation | Quaternion complementary filter, tilt gain 0.03 |

### 6.2 Input checks and spoof detection

- Drops fixes worse than 35 m accuracy or older than 30 s. After 5 s without GPS it accepts weaker fixes with doubled R.
- A five-fix consensus check rejects isolated jumps.
- **Spoof flag:** NIS above 5.99 (χ², 2 degrees of freedom, 95%) on three consecutive fixes, **and** an innovation above max(30 m, 3v + 30 m). Five normal fixes clear it.
- Flagged GPS is not fused. Android mock-provider fixes are never fused and are flagged at once.
- **Known limit:** a slow spoof that stays under the plausibility threshold is not detected by design.

### 6.3 Stationary hold, prediction and display

- Holds the position when stopped, within max(12 m, 1.5 × accuracy).
- Without IMU data, it advances the state with its own speed and heading.
- Snaps to the active route within 10–35 m, with heading and hysteresis checks.
- Dead-reckons for up to 6 s, shows "GPS weak" after 3 s, then freezes.
- Declares off-route after 5 s and limits rerouting to once per 30 s. Hazards and new destinations bypass the limit.
- With no route, road snapping uses Ola: one call per 10 s, at most 300 per ride.
- One camera controller has six modes and is the only writer to the map camera. Zoom follows speed.
- Publishes to Socket.io each tick and to Firestore every 5 s. Crewmates receive the **route-snapped** position; the ride log keeps the filtered one.
- An Android foreground service keeps tracking active when the screen is off. This has not been verified on a device.

### 6.4 Results

**EKF against raw GPS, moving [R].** Synthetic 5 m/s track, uniform noise, five seeds, 1,210 samples, no IMU.

| Metric (m) | Raw GPS | EKF |
|---|---|---|
| RMS error | **12.19** | 25.88 |
| Mean error | **11.28** | 22.61 |
| 95th percentile | **19.14** | 44.32 |
| Maximum | **22.79** | 54.54 |
| Shake | 5.58 | **5.02** |

**Parked [R].** Same method with stronger noise.

| Metric (m) | Raw GPS | EKF |
|---|---|---|
| False path length | 644.42 | **0** |
| RMS error | 25.88 | **0** |
| Maximum error | 35.72 | **0** |

**Along-route lag with prediction on, no IMU [D].** 95th percentile, simulator.

| Scenario | Off (m) | On (m) |
|---|---|---|
| S1 cruise | 57.1 | 3.5 |
| S3 stop and go | 57.4 | 3.1 |
| S13 launch | 63.5 | 2.9 |

These are cruise-phase figures. Warm-up and stopping are worse: 7.8–12.3 m and 9.4 m.

**Other simulator results [D]**

| Test | Before | After |
|---|---|---|
| False spoof flags, S11 drift, no IMU | 19% of fixes | 0% |
| Spoof detection: 200 m teleport, 120 m/s motion, frozen replay, repeated 60 m jumps | – | All flagged within 2 ticks |
| Quiet scenarios wrongly flagged (16 runs) | – | 0 |
| Heading noise change, bends, 95th percentile lateral, biased IMU | 9.07 m | 6.03 m (GPS only: 6.44 m) |
| Displayed cross-track error, S11 drift, 95th percentile | 30.7 m | 0 m (maximum 5.9 m) |
| Stop overshoot | – | 0.0 m |
| Parallel road 20 m away not captured | 11 of 12 s captured | Not captured: 100% noise-free, 90% with noise |

Cross-track error of 0 m only proves that the dot is drawn on the route line. It does not prove the correct road was chosen.

**Ablation available for the paper [D].** A sweep of acceleration noise {1, 2, 3, 4, 6} and yaw noise {20, 40, 60, 90} kept the production values. They had the best cross-track p95 (8.75 m, against 9.97–13.76 m). No setting met the target of at most 2% NIS trips (range 2.9–4.8%).

**Field data that exists**

- `docs/LOG.md` is one stationary capture near Mumbai [R, re-analysed]. Raw GPS drew a 7.16 m path in 46 s at 6.2–7.8 m reported accuracy. The filter output did not move over 35.6 s. Median frame rate was 55 fps over 217 s, with a 5th percentile of 49 and a minimum of 1.
- A parked phone logged 467 m over nine hours, with jumps up to 106 m [D]. Another logged 6.34 km while its net movement was 1.1 m [D]. Both came before the stationary fixes.
- On an Android 12 phone (Realme RMX2156), the first fused build diverged: speed near 1,600 m/s and NIS near 5 × 10⁶ [D]. The filter had started at (0, 0). Initialising from the first fix solved it. This is a useful lesson for the paper.

## 7. Objective 2: hazards and SOS

### 7.1 Hazard detection

| Item | Value |
|---|---|
| Types | Pothole, oil spill, accident, debris, other |
| Clustering | DBSCAN per type, haversine distance, ε = 30 m, minimum 2 reports |
| Where | On the reporting phone; O(n²) |
| Score | min(1, reports / 5) × exp(−age in hours / 24) |
| Merge | Updates an existing hazard of the same type within 50 m |
| Rider alert | Hazard ahead within 500 m on the route |
| Confirmation | After passing: "Still there" adds a report; "Gone" from two riders resolves it |

- **Single reports are published too [R].** DBSCAN noise points become one-report hazards. This favours early warning over filtering. The app text still says crews are warned after a second report, which is wrong.
- Two phones clustering at once can create duplicate hazards, because the update is not transactional.

### 7.2 Offline-first SOS

1. The rider holds the SOS button (1.5 s by default; 1 or 2 s optional).
2. The app takes the best known position. If there is none, it says so.
3. It adds the event to an **OR-Set** (tag = SOS ID, rider, HLC) and saves it on the phone before any network call.
4. It sends to Firestore, or queues and retries. The screen shows "queued" or "sent" truthfully.
5. A Cloud Function checks membership and sends high-priority alerts to the crew.
6. On Android the phone also sends SMS to the rider's own contacts and reports sent, failed or blocked. iOS opens the message composer.
7. Crewmates see a full-screen alert and can mark "going" or "arrived". The rider can call 112 or cancel as a false alarm.

- **Hybrid logical clock:** format `physical:counter`, one persisted clock per phone. It orders events when phone clocks differ.
- **Sync order after reconnecting:** SOS first, then hazard reports, then merge.
- **Restart:** unsent SOS events are recovered at next launch.
- **Drill mode** practises the flow and sends nothing.
- **Limits:** no in-app handler for foreground or background push messages was found. The clock's remote-merge step is not used in production.

### 7.3 Crash detection

| Stage | Rule |
|---|---|
| Impact | Peak of at least 39 m/s² (about 4 g), confirmed by a second sample of at least 20 m/s² within 150 ms |
| Was moving | At least 4 m/s in the previous 5 s |
| Then stopped | Below 1.5 m/s within 6 s |
| Response | 15 s "Are you OK?" countdown, then automatic SOS |
| Cooldown | 60 s |

No accuracy, false-alarm or missed-crash rate exists.

## 8. Objective 3: routing and ETA

### 8.1 Live route selection

1. The server requests alternatives from Ola Maps. Mapbox support remains but is dormant.
2. It counts hazards within 100 m of each route.
3. It ranks by fewest hazard conflicts, then by distance.
4. It returns up to three routes, labelled Fastest, Safest or Alternative.

New hazards trigger a debounced recalculation. In production, provider failure returns an error, not a straight line.

```text
safety score = clamp(1 - exposure / 5, 0, 1)
exposure     = sum of severity * hazard score * (1 - distance / 100 m)
severity     : accident 5, oil 4, debris 3, pothole 2, other 1
```

### 8.2 A\* research component (not live)

Edge cost is `w * (1 + sum of severity * score * (1 - d / R))` with a haversine heuristic.

| Benchmark [R] | Mean (ms) | p95 (ms) | Max (ms) |
|---|---|---|---|
| Diamond graph, 4 nodes, 50 runs | 0.008 | 0.041 | 0.084 |
| 3 × 3 grid, 9 nodes, 50 runs | 0.024 | 0.014 | 0.607 |
| Full reroute, 4 nodes, 30 runs | 0.030 | 0.081 | 0.382 |

The grid mean is above its p95 because of one slow run. These graphs are far too small to support a claim about city-scale routing. In the demo, an accident changes A→B→D to A→C→D. The printed 10.78 "km" is the **penalised cost**, not a real distance.

### 8.3 ETA model

| Item | Value |
|---|---|
| Model | One LightGBM regressor: 300 trees, learning rate 0.05, 31 leaves, seed 42 |
| Data | 53,814 Chicago taxi trips, Jan–Sep 2026 (City of Chicago, `94nw-re7c`) |
| Split | Random 70 / 15 / 15; 8,073 test trips |
| Inputs | Distance, turns, hour, weekday, hazards, speed limit |
| Useful inputs | Distance 85.3%, hour 12.1%, weekday 2.6% of gain [R]; the other three are constant in the data |
| Fallback | (distance / speed × 60 + turns + 0.5 × hazards) × 1.1 at peak hours |

**Test results [R].** The heuristic, fixed-speed and full LightGBM rows match the committed metrics exactly. The two linear models and the distance-only LightGBM were run for this sheet, on the same split.

| Method | MAE (min) | RMSE (min) | R² | Median error |
|---|---|---|---|---|
| Heuristic fallback | 8.106 | 11.110 | 0.485 | 51.6% |
| Fixed-speed distance | 8.173 | 11.158 | 0.480 | 52.4% |
| Linear: distance | 6.003 | 9.569 | 0.618 | 26.3% |
| Linear: distance, hour, weekday | 5.767 | 8.987 | 0.663 | 25.3% |
| LightGBM: distance only | 5.663 | 9.322 | 0.637 | 22.7% |
| **LightGBM: full (deployed)** | **4.719** | **7.930** | **0.738** | **18.6%** |

The model cuts MAE by 42% against the heuristic, but by **18% against a fitted linear model**. Report both. The second is the fairer comparison.

**Mumbai spot check [D].** Ola's predicted duration is the reference, not measured travel time.

| Route | km | Model | Heuristic | Ola |
|---|---|---|---|---|
| Andheri–Bandra | 7.10 | 17.00 | 14.6 | 27.95 |
| BKC–Powai | 10.51 | 21.11 | 37.8 | 34.80 |
| Dadar–Colaba | 13.94 | 25.81 | 42.9 | 41.28 |
| Malad–Goregaon | 3.27 | 12.58 | 11.9 | 11.98 |
| Thane–Mulund | 11.38 | 21.29 | 37.1 | 25.60 |
| Borivali–Andheri | 16.33 | 28.36 | 50.5 | 55.72 |
| **Mean absolute difference** | | **12.1** | **5.8** | |

The model underestimates five of six routes. It learned Chicago taxi speeds, so this is a domain-shift result. By default the app still shows the model's ETA first (`ETA_PRIORITY=model`).

## 9. Objective 4: federated learning and voice

### 9.1 Federated learning

| Item | Value |
|---|---|
| Model | Linear, 5 features plus bias, for ETA |
| Features | ETA, distance, speed, heading error, NIS (all scaled) |
| Labels | Self-supervised from the ride's own route and position |
| Local training | FedProx: μ = 0.01, learning rate 0.01, batch 32, 3 epochs, up to 256 samples |
| Objective | Local loss + (μ / 2) × ‖w − w_global‖² |
| Protection | L2 clip at 1.0, then Gaussian noise with σ = 0.01 |
| Upload | Five fields only; no trajectory |
| When | Sampled every 2 s in a ride; one round after a ride with at least 8 samples |
| Server | Applies each client update on its own; state is in memory and lost on restart |

**FedProx against FedAvg [R].** Synthetic regression, 5 non-IID clients, 20 rounds, 3 local epochs, 120 samples each.

| Round | FedAvg | FedProx μ = 0.01 | FedProx μ = 0.1 |
|---|---|---|---|
| 1 | 0.05516 | 0.05567 | 0.06044 |
| 5 | 0.02713 | 0.02734 | 0.02927 |
| 10 | 0.01666 | 0.01682 | 0.01820 |
| 15 | 0.01073 | 0.01088 | 0.01213 |
| 20 | **0.00697** | 0.00710 | 0.00820 |

Values are mean squared error. With 10 and 20 local epochs, FedProx (μ = 0.01) was still 2.1% and 4.6% worse. A convex linear problem with five always-available clients does not show FedProx's intended advantage.

**Limits to state**

- **Cold start [R]:** a new server returns empty weights. The app then skips training and submits nothing, so version 1 never appears from app clients alone.
- **Consent:** "Improve ETAs for everyone" is **on by default**, although code comments call it opt-in. Say "can be turned off", or change the default first.
- **Privacy:** no ε or δ is computed, there is no secure aggregation, and each update carries a client ID. Noise is about 2.4% of the update size [D].
- The federated model is separate from LightGBM. It does not change the ETA riders see.

### 9.2 Voice

| Item | Value |
|---|---|
| Media | WebRTC peer-to-peer mesh, up to 8 riders |
| Processing | Echo cancellation, noise suppression, automatic gain |
| Setup | Signalling on the authenticated `/vox` channel; STUN and TURN with one-hour credentials |
| Use | Joins muted; one tap opens or closes the microphone |
| Recovery | Automatic rejoin and connection watchdog; continues when leaving the map |
| Spoken directions | Android text-to-speech about 20 s ahead; lowers crew audio and waits while someone talks |

The VAD (85 Hz high-pass, energy threshold, 100 ms hold, 300 ms release) is tested but not connected to live audio. Call the feature **tap-to-talk group voice**, not voice-activated. There are no latency, packet-loss or helmet-noise measurements.

## 10. Complete feature inventory

**Joining and setup**
- Phone OTP or email sign-in, unique rider name, bike, and riding style (Relaxed, Steady, Spirited)
- Guided permissions, emergency contact and SOS drill
- Start or join a crew by code or QR; the code can be shared

**Crews and planning**
- Persistent crews with lead and sweep roles, mute and leave
- Three-step plan: where, route, when; with stops, pace and invited riders
- Place search, long-press pins, saved places and recents
- Invitations to approve or decline; RSVP of going, maybe or no
- Weather for the ride, route summary and upcoming rides
- Solo rides

**Meetup**
- Roll call with ready checks and distance to meetup (within 150 m)
- Navigation to the meetup; lead can remove a no-show
- Shared 3-2-1 roll-out countdown

**Live ride**
- Live rider markers: normal, stale after 10 s, spoof-flagged, SOS
- Rider strip, off-screen rider pointers, group view and focus on one rider
- Status plate: SOS, hazards, signals, stops, lost riders, gaps, weak GPS and arrival
- "Together" within 600 m; gap alerts beyond it
- Quick signals: Wait up, Wait for me, Pull over, All good, Need fuel
- Hazard reporting and confirmation
- Turn guidance, spoken directions, alternatives, rerouting and Google Maps hand-off
- Stops with break timer and riding, stopped, fuel or ready status
- Group voice, compass, offline banner
- Arrival flow; the lead ends the ride for everyone, others end only their own

**After the ride**
- Encrypted ride recording: distance, time, average and top speed, time together, longest gap
- Recap with replay, timeline, cohesion ring, route rating and share text
- Season totals, eight-week chart and map thumbnails
- Offline logs saved later

**Safety and settings**
- SOS, SMS, crash detection, 112 and responder status
- Family sharing: a one-time location snapshot, **not** live tracking
- Light, dark and automatic themes; automatic day and night map
- Glove mode, km or miles, reduced motion, screen-reader labels
- Voice, privacy and permission settings
- Diagnostics, Safe Mode, and automatic shut-off for features that fail three times in 60 s

## 11. Data, interfaces and security

**Firestore collections:** `users` (with private settings and ride logs), `usernames`, `crews`, `join_codes`, `ride_requests`, `groups` (RSVP, roll call, presence, locations, reports), `hazards`, `sos_events` (responders), `routes`, `fl_rounds`.

**Server endpoints**

| Purpose | Endpoint or event |
|---|---|
| Routing | `POST /route`, `POST /snap` |
| Search | `GET /geo/search`, `GET /geo/reverse` |
| Map images | `GET /staticmap`, `GET /satellite/:z/:x/:y` |
| Learning | `POST /fl/submit`, `GET /fl/global` |
| Voice | `GET /vox/turn`, Socket.io `/vox` |
| Realtime | `join-group`, `leave-group`, `location:update`, `signal:send`, `signal:received` |
| Go gateway | `/ws`, `/healthz` |

**Security controls**
- Firebase ID tokens on every API and socket; rider ID must match the token
- Membership checks that deny on failure; members-only Firestore rules with field checks
- Eight-character random join codes from a 31-symbol alphabet
- Rate limits by user, socket and address; body-size limits and input validation
- HTTPS-only network policy, Android backup off, and server keys kept off the phone
- Encrypted local storage (AES-128, key in Keystore or Keychain)

**Remaining risks**
- EKF state and FL samples sit in unencrypted local stores; the encrypted store can fall back to plain
- Crew members can alter shared hazard clusters
- No app attestation, certificate pinning or crash reporting
- Server rooms, rate limits and FL state live in one process
- An app restart does not restore the active ride directly

**Load smoke test [D, 2026-10-31]:** 200 of 200 sockets connected, join p95 8 ms, room echo p95 28 ms and no drops. This ran on one machine without real network conditions.

## 12. Test evidence

Clean run on 2026-12-30 [R]:

| Suite | Passed | Total |
|---|---|---|
| App | 2,087 | 2,088 |
| Tracking | 183 | 183 |
| Hazards and SOS | 136 | 136 |
| Federated learning and voice | 233 | 233 |
| Routing client | 56 | 56 |
| Routing server | 316 | 316 |
| Go gateway | 13 | 13 |
| **Total** | **3,024** | **3,025** |

- The one failure is an iOS settings test. It expects no camera permission text, but the app now has it.
- The voice and routing client suites need the app's dependencies installed first.
- The app type check passes.
- **Not run here:** 128 Firestore rule tests (36 policy, 92 attack), which need the Firebase emulator; and any phone build.
- Passing tests show that code meets its checks. They are not evidence of accuracy or safety on the road.

**Commands to reproduce the main results**

```bash
cd modules/tracking && npx jest test/ekfVsRaw.test.ts --silent=false
```

```bash
cd modules/fl-voice && npx jest test/fedproxVsFedavg.test.ts --silent=false
```

```bash
cd modules/routing-eta/server/training && python train_real_eta.py
```

```bash
cd modules/routing-eta/server && node benchmark_astar.js 50 && node benchmark_rerouting.js 30
```

The training command overwrites `eta_model.txt` and `real_eta_metrics.json`. Run it on a copy.

## 13. Threats to validity

| Type | Threat |
|---|---|
| Internal | Simulated GPS noise is simple; the comparison test has no IMU input |
| Internal | Many tuning gates and scenarios were written by the same team that tuned the system |
| External | ETA training data are Chicago taxis, not Indian motorcycles |
| External | Field data cover one phone, mostly stationary |
| Construct | Ola's duration is another prediction, not true travel time |
| Construct | "Safest" means fewer reported hazards, not proven lower crash risk |
| Conclusion | The Mumbai check has six routes; federated tests have five synthetic clients |
| Ethical | Location, voice and emergency data need consent and a retention policy |

## 14. Claims to avoid

| Do not write | Write instead |
|---|---|
| "A\* finds the live route" | "Provider routes are ranked by hazard exposure; A\* was evaluated separately" |
| "EKF improves accuracy" | "EKF removed false movement when parked; moving accuracy without IMU was worse than raw GPS" |
| "Detects GPS spoofing" without limits | "Flags abrupt implausible jumps and Android mock locations" |
| "Two reports are needed before a warning" | "Single reports are published; more reports raise the score" |
| "Ensemble ETA model" | "A single LightGBM model" |
| "ETA validated for India" | "Trained and tested on Chicago; six-route Mumbai comparison only" |
| "FedProx outperforms FedAvg" | "FedProx was slightly worse in our synthetic test" |
| "Differentially private" | "Clipped and noised updates, without a formal guarantee" |
| "Opt-in learning" | "Learning can be turned off; it is on by default" |
| "Voice-activated communication" | "Tap-to-talk WebRTC voice" |
| "Crash detection accuracy of …" | "Rule-based detector, unit-tested only" |
| "Guaranteed SOS delivery" | "SOS is saved locally, retried, and backed by SMS" |

**Outdated project documents**

- The README names the older Mapbox stack, calls A\* the router, and marks voice and learning as deferred.
- RMSE 4.07 and MAE 3.04 belong to the **old synthetic ETA model**. Do not use them.
- `WERIDE_CURRENT_STATUS.md` (2026-10-08) and `ALGORITHM_IMPLEMENTATION_AUDIT.md` (2026-10-10) predate the working voice and learning code.
- Early along-track results in `MAP_REPORT.md` used a faulty S3 scenario. Use only the later, re-measured values.

## 15. What the paper can contribute

**Safest framing:** a system design and implementation paper with an honest component-level evaluation. Possible contributions:

1. An integrated design for group-ride safety that combines tracking, offline SOS, hazards, routing and voice.
2. A local-first SOS flow that uses an OR-Set and a hybrid logical clock.
3. A spoof gate that adds physical plausibility to the NIS test, cutting false flags from 19% to 0% in the drift simulation.
4. A reproducible scenario simulator for group-ride navigation.
5. Negative results: ETA domain shift, FedProx on a convex task, and EKF without inertial input.

Check novelty against published work before claiming "first" or "novel".

**Suggested structure:** introduction; related work; requirements; architecture; the four methods; experimental setup; results; discussion and limits; ethics and privacy; conclusion.

**Suggested figures**
1. Architecture diagram (section 5)
2. EKF and spoof-gate pipeline
3. SOS sequence, online and offline
4. Raw GPS and EKF errors, moving and parked
5. ETA methods compared, plus the Mumbai check
6. FedAvg and FedProx convergence
7. App screens from `screenshots/` (retake them; many predate the current design)

**Starting references** (complete and check the citation details)

| Topic | Work |
|---|---|
| EKF | Kalman (1960); Bar-Shalom, Li and Kirubarajan (2001) |
| DBSCAN | Ester et al. (1996) |
| CRDT | Shapiro et al. (2011) |
| Hybrid logical clock | Kulkarni et al. (2014) |
| A\* | Hart, Nilsson and Raphael (1968) |
| LightGBM | Ke et al. (2017) |
| FedAvg | McMahan et al., [arXiv:1602.05629](https://arxiv.org/abs/1602.05629) |
| FedProx | Li et al., [arXiv:1812.06127](https://arxiv.org/abs/1812.06127) |
| FedOpt | Reddi et al., [arXiv:2003.00295](https://arxiv.org/abs/2003.00295) |
| DP training | Abadi et al., [arXiv:1607.00133](https://arxiv.org/abs/1607.00133) |

## 16. Work to do before submission

**Highest value first**

- [ ] Record real rides with at least 3 phones, with a better reference track, and compare raw GPS, EKF without IMU and EKF with IMU
- [ ] Collect actual Mumbai trip times; retrain or calibrate the ETA model and test on held-out days
- [ ] Fix the federated cold start and run a full multi-phone round
- [ ] Test SOS in airplane mode, weak signal and app restart; report delivery time and success rate
- [ ] Measure voice delay, loss and clarity at 2, 4 and 8 riders
- [ ] Test spoofing with abrupt, slow-drift and replay attacks; report detection and false-alarm rates
- [ ] Compare hazard ranking with the provider's default route on real roads
- [ ] Collect safe drop, pothole and hard-braking data for crash false alarms
- [ ] Measure battery, data use and screen-off tracking
- [ ] Run a usability study, such as SUS, with ethics approval if required

**Details only the team can supply**

- [ ] Author names, order, affiliations and contributions
- [ ] Guide or supervisor, funding and acknowledgements
- [ ] Target venue, page limit and citation style
- [ ] Which scope to emphasise: the full system or one objective
- [ ] Consent and privacy approval for any rider data
- [ ] Whether code and data can be released

## 17. Where to find the evidence

| Topic | Location |
|---|---|
| EKF and spoofing | `modules/tracking/src/ekf.ts`, `spoofDetector.ts`, `trackingService.ts` |
| Hazards and SOS | `modules/hazard-sos/src/` |
| Crash detection and SOS screens | `app/src/overlays/` |
| Routing, scoring and A\* | `modules/routing-eta/server/` |
| ETA training and data | `modules/routing-eta/server/training/` |
| Federated learning and voice | `modules/fl-voice/src/` |
| FL server | `modules/routing-eta/server/fl_proxy.js` |
| Go gateway | `server/main.go` |
| Firestore rules and tests | `infra/firebase/` |
| Navigation experiments | `docs/map/MAP_REPORT.md` |
| Device capture | `docs/LOG.md` |
| Security review | `docs/SECURITY.md` |
