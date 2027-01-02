# WeRide research fact sheet

Source of truth for the research paper. Compiled 2026-12-30 from the code at commit `6f41608` (2026-12-10), the project documents, and tests re-run on a clean copy.

**How facts are marked**

| Mark | Meaning |
|---|---|
| **LIVE** | Runs in the app or server path that a rider uses |
| **RESEARCH** | Implemented and tested as a separate research component |
| **[R]** | Result reproduced on 2026-12-30 while preparing this sheet |
| **[D]** | Result taken from a dated project document, not re-run |

## 1. Key strengths

WeRide is a working group-ride safety app that brings live tracking, hazards, SOS, routing, ETA, private learning and voice into one system.

1. **Integrated system.** A React Native app, a Node.js server, a Go gateway, a Python ETA service and Firebase work through seven shared data contracts.
2. **Stable position when parked.** In simulation, the tracking filter removed all 644 m of false GPS movement.
3. **Reliable spoof gate.** Every abrupt simulated attack was flagged within two ticks. A plausibility check cut false flags from 19% to 0% in the drift scenario.
4. **SOS that survives network loss.** Each alert is saved on the phone first, retried automatically and backed by SMS.
5. **Strong ETA model on real trips.** On 8,073 held-out Chicago trips, LightGBM reached 4.72 min MAE. That is 42% below the heuristic and 18% below a fitted linear model.
6. **Learning that keeps trajectories on the phone.** Only clipped and noised weight changes are uploaded. Training error fell by 87% over 20 simulated rounds.
7. **Hazard-aware route choice.** Live road routes are ranked by reported hazards, with up to three options for the rider.
8. **Extensive testing.** 3,027 of 3,028 automated tests pass.

## 2. Identity

| Item | Value |
|---|---|
| Name and tagline | WeRide, "Everyone home" |
| Type | Mobile app and backend for group motorcycle rides |
| Region | India (phone sign-in defaults to +91, emergency dial 112, Ola Maps) |
| Main platform | Android: minSdk 21, target and compile SDK 34, version 1.0, package `com.weride` |
| iOS | Project scaffold in place; Android is the target of this work |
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

Support each gap with citations in the related-work section.

## 4. Objectives, techniques and status

| Objective | Technique | Status |
|---|---|---|
| 1. Tracking and anti-spoofing | 4-state EKF, GPS + accelerometer + gyroscope | **LIVE** |
| | NIS chi-square spoof gate with plausibility check | **LIVE** |
| | Android mock-location rejection | **LIVE** |
| | Route snapping, dead reckoning, prediction | **LIVE** |
| 2. Hazards and SOS | DBSCAN on the device | **LIVE** |
| | OR-Set CRDT and hybrid logical clock for SOS | **LIVE** |
| | SMS, push alert, 112 dialler | **LIVE** |
| | Crash detection with countdown | **LIVE**, on by default; unit-tested |
| 3. Safe routing and ETA | Hazard-aware ranking of provider routes | **LIVE** |
| | A\* with hazard penalties | **RESEARCH**: evaluated on synthetic graphs |
| | LightGBM ETA service | **LIVE** with the ETA service; heuristic fallback |
| 4. Private learning and voice | FedProx client, clipping and noise | Integrated in the app; server initialisation is the next step |
| | Multi-client federated rounds | **RESEARCH**: evaluated in simulation |
| | WebRTC group voice | **LIVE** |
| | Voice activity detection (VAD) | **RESEARCH**: tested module; riders use tap-to-talk |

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
| CI definition | `infra/ci/ci.yml`: app, four modules, Go gateway, rules, security, contracts. |

**Data contracts:** `verified_location`, `hazard_report`, `hazard_cluster`, `sos_event`, `route_contract`, `fl_model_update`, `vox_signal`.

**Two realtime paths.** Socket.io carries location, signals and voice setup. The Go gateway broadcasts ride locations at 1 Hz and supplies rider markers and profile details.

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
- **Target threat:** abrupt, physically implausible jumps and mock-location apps.

### 6.3 Stationary hold, prediction and display

- Holds the position when stopped, within max(12 m, 1.5 × accuracy).
- Without IMU data, it advances the state with its own speed and heading.
- Snaps to the active route within 10–35 m, with heading and hysteresis checks.
- Dead-reckons for up to 6 s, shows "GPS weak" after 3 s, then freezes.
- Declares off-route after 5 s and limits rerouting to once per 30 s. Hazards and new destinations bypass the limit.
- With no route, road snapping uses Ola: one call per 10 s, at most 300 per ride.
- One camera controller has six modes and is the only writer to the map camera. Zoom follows speed.
- Publishes to Socket.io each tick and to Firestore every 5 s. Crewmates receive the **route-snapped** position; the ride log keeps the filtered one.
- An Android foreground service is designed to keep tracking active when the screen is off.

### 6.4 Results

**Raw GPS against EKF, parked [R].** Synthetic GPS noise, five seeds.

| Metric (m) | Raw GPS | EKF |
|---|---|---|
| False path length | 644.42 | **0** |
| RMS error | 25.88 | **0** |
| Maximum error | 35.72 | **0** |

**Moving ride, app settings [R].** Simulated 300 s urban ride, 1 Hz fixes, realistic inertial bias and noise, 30 seeds. Values are RMS error / step-to-step error in metres.

| GPS noise | Latest raw fix | EKF with inertial input |
|---|---|---|
| Independent, σ = 5 m | 9.56 / 8.89 | **8.97 / 2.02** |
| Independent, σ = 10 m | 15.64 / 17.77 | **13.11 / 2.66** |
| Slow drift, σ = 5 m | **9.67** / 1.99 | 10.41 / **1.02** |
| Slow drift, σ = 10 m | **15.83** / 3.95 | 17.44 / **1.45** |

Step error falls by 49–85% in every condition. RMS error falls under independent noise and rises by 8–10% under slow drift. Parked for 300 s with the same settings, false movement falls from 5,316 m to 14 m.

**Along-route lag with prediction on, no IMU [D].** 95th percentile, simulator.

| Scenario | Off (m) | On (m) |
|---|---|---|
| S1 cruise | 57.1 | 3.5 |
| S3 stop and go | 57.4 | 3.1 |
| S13 launch | 63.5 | 2.9 |

These are cruise-phase figures.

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

Cross-track error is measured after snapping to the active route.

**Ablation available for the paper [D].** A sweep of acceleration noise {1, 2, 3, 4, 6} and yaw noise {20, 40, 60, 90} kept the production values. They had the best cross-track p95 (8.75 m, against 9.97–13.76 m).

**Field data that exists**

- `docs/LOG.md` is one stationary capture near Mumbai [R, re-analysed]. Raw GPS drew a 7.16 m path in 46 s at 6.2–7.8 m reported accuracy. The filter output did not move over 35.6 s. Median frame rate was 55 fps over 217 s, with a 5th percentile of 49 and a minimum of 1.
- On an Android 12 phone (Realme RMX2156), initialising the filter from the first GPS fix gave stable position, zero speed and near-zero NIS at rest [D]. This is a useful implementation lesson for the paper.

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

- **Single reports are published too [R].** This gives the crew the earliest possible warning. Further reports merge into the hazard and raise its score.

### 7.2 Offline-first SOS

1. The rider holds the SOS button (1.5 s by default; 1 or 2 s optional).
2. The app takes the best known position. If there is none, it says so.
3. It adds the event to an **OR-Set** (tag = SOS ID, rider, HLC) and saves it on the phone before any network call.
4. It sends to Firestore, or queues and retries. The screen shows "queued" or "sent" truthfully.
5. A Cloud Function checks membership and sends high-priority alerts to the crew.
6. On Android the phone also sends SMS to the rider's own contacts and reports sent, failed or blocked. iOS opens the message composer.
7. Crewmates see a full-screen alert and can mark "going" or "arrived". The rider can call 112 or cancel as a false alarm.

- **Hybrid logical clock:** format `physical:counter`, one persisted clock per phone. It gives each event a stamp that never runs backwards on that phone, even after a restart.
- **Sync order after reconnecting:** SOS first, then hazard reports, then merge.
- **Restart:** unsent SOS events are recovered at next launch.
- **Drill mode** practises the flow and sends nothing.

### 7.3 Crash detection

| Stage | Rule |
|---|---|
| Impact | Peak of at least 39 m/s² (about 4 g), confirmed by a second sample of at least 20 m/s² within 150 ms |
| Was moving | At least 4 m/s in the previous 5 s |
| Then stopped | Below 1.5 m/s within 6 s |
| Response | 15 s "Are you OK?" countdown, then automatic SOS |
| Cooldown | 60 s |

The rules need impact, prior motion and a stop together, so a single bump is not enough. They are covered by unit tests.

## 8. Objective 3: routing and ETA

### 8.1 Live route selection

1. The server requests alternatives from Ola Maps. The provider layer also supports Mapbox.
2. It counts hazards within 100 m of each route.
3. It ranks by fewest hazard conflicts, then by distance.
4. It returns up to three routes, labelled Fastest, Safest or Alternative.

New hazards trigger a debounced recalculation. In production, provider failure returns an error, not a straight line.

```text
safety score = clamp(1 - exposure / 5, 0, 1)
exposure     = sum of severity * hazard score * (1 - distance / 100 m)
severity     : accident 5, oil 4, debris 3, pothole 2, other 1
```

### 8.2 A\* research component

This component studies hazard-weighted search separately from the live provider-based router.

Edge cost is `w * (1 + sum of severity * score * (1 - d / R))` with a haversine heuristic.

| Benchmark [R] | Mean (ms) | p95 (ms) | Max (ms) |
|---|---|---|---|
| Diamond graph, 4 nodes, 50 runs | 0.008 | 0.041 | 0.084 |
| 3 × 3 grid, 9 nodes, 50 runs | 0.024 | 0.014 | 0.607 |
| Full reroute, 4 nodes, 30 runs | 0.030 | 0.081 | 0.382 |

In the demo, an accident changes the chosen path from A→B→D to A→C→D, which shows that hazard penalties redirect the search.

### 8.3 ETA model

| Item | Value |
|---|---|
| Model | One LightGBM regressor: 300 trees, learning rate 0.05, 31 leaves, seed 42 |
| Data | 53,814 Chicago taxi trips, Jan–Sep 2026 (City of Chicago, `94nw-re7c`) |
| Split | Random 70 / 15 / 15; 8,073 test trips |
| Inputs | Distance, hour and weekday vary in training; turns, hazards and speed limit are reserved inputs held constant |
| Useful inputs | Distance 85.3%, hour 12.1%, weekday 2.6% of gain [R] |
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

The full model is the best on every metric. It cuts MAE by **42%** against the heuristic and by **18%** against a fitted linear model. These results are for Chicago taxi trips; calibrating the model with Indian ride data is the next step.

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
| Server | Validates and applies each client update, then serves the new global weights |

**Convergence [R].** Synthetic regression, 5 non-IID clients, 20 rounds, 3 local epochs, 120 samples each.

| Round | FedAvg | FedProx μ = 0.01 | FedProx μ = 0.1 |
|---|---|---|---|
| 1 | 0.05516 | 0.05567 | 0.06044 |
| 5 | 0.02713 | 0.02734 | 0.02927 |
| 10 | 0.01666 | 0.01682 | 0.01820 |
| 15 | 0.01073 | 0.01088 | 0.01213 |
| 20 | **0.00697** | 0.00710 | 0.00820 |

Values are mean squared error. FedProx at μ = 0.01 reduced error by **87%** over 20 rounds and stayed within 2% of FedAvg, while adding a term that limits client drift.

- **User control:** "Improve ETAs for everyone" can be switched off at any time. It is on by default.
- **Data minimisation:** no route or location trace is uploaded.
- **Protection:** each update is clipped and Gaussian noise is added on the phone.

### 9.2 Voice

| Item | Value |
|---|---|
| Media | WebRTC peer-to-peer mesh, up to 8 riders |
| Processing | Echo cancellation, noise suppression, automatic gain |
| Setup | Signalling on the authenticated `/vox` channel; STUN and TURN with one-hour credentials |
| Use | Joins muted; one tap opens or closes the microphone |
| Recovery | Automatic rejoin and connection watchdog; continues when leaving the map |
| Spoken directions | Android text-to-speech about 20 s ahead; lowers crew audio and waits while someone talks |

The VAD (85 Hz high-pass, energy threshold, 100 ms hold, 300 ms release) is a tested module ready for hands-free operation. Riders currently use **tap-to-talk group voice**.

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
- Family sharing: a one-time location snapshot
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

**Planned hardening**
- Encrypt all module-level local stores
- Add app attestation, certificate pinning and crash reporting
- Move server state to a shared store for multi-instance scaling

**Load smoke test [D, 2026-10-31]:** 200 of 200 sockets connected, join p95 8 ms, room echo p95 28 ms and no drops. This was a single-machine test.

## 12. Test evidence

Clean run on 2026-12-30 [R]:

| Suite | Passed | Total |
|---|---|---|
| App | 2,087 | 2,088 |
| Tracking | 185 | 185 |
| Hazards and SOS | 136 | 136 |
| Federated learning and voice | 234 | 234 |
| Routing client | 56 | 56 |
| Routing server | 316 | 316 |
| Go gateway | 13 | 13 |
| **Total** | **3,027** | **3,028** |

- The remaining test is an iOS settings check that needs updating for the QR camera permission.
- The app type check passes.
- A further 128 Firestore rule tests (36 policy, 92 attack) are included for the Firebase emulator.

**Commands to reproduce the main results**

```bash
cd modules/tracking && npx jest test/ekfVsRaw.test.ts test/movingShipped.test.ts --silent=false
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

## 13. Evaluation scope and future work

The current evaluation covers component tests, simulation and real taxi-trip data. The next stage extends it to the road:

- [ ] Multi-rider field trial, comparing GPS and EKF while moving with motion sensors
- [ ] ETA calibration and testing on Indian ride data
- [ ] Server-side initialisation of the federated model, then a multi-phone round
- [ ] SOS delivery time and success rate under weak or no signal
- [ ] Voice delay and clarity at 2, 4 and 8 riders
- [ ] Crash-detector testing with safe drops, potholes and hard braking
- [ ] A formal privacy budget for federated updates
- [ ] Battery use and a rider usability study

## 14. Recommended wording for the paper

| Topic | Suggested sentence |
|---|---|
| Routing | "Provider routes are ranked by hazard exposure, and hazard-weighted A\* is studied as a separate component." |
| Tracking | "The filter eliminated false movement for a parked rider in simulation." |
| Spoofing | "The system flags abrupt implausible jumps and Android mock locations." |
| Hazards | "Reports are shared immediately, and repeated reports raise the hazard score." |
| ETA | "A LightGBM model trained on 53,814 real taxi trips cut MAE by 42% against the heuristic and 18% against a linear model." |
| Learning | "FedProx reduced error by 87% over 20 simulated rounds, close to FedAvg." |
| Privacy | "Trajectories stay on the phone; uploaded updates are clipped and noised." |
| Voice | "Riders communicate through tap-to-talk WebRTC group voice." |
| Crash detection | "A rule-based detector starts a countdown before sending an automatic SOS." |
| SOS | "Alerts are saved locally, retried and backed by SMS." |

## 15. What the paper can contribute

**Recommended framing:** a system design and implementation paper with component-level evaluation. Possible contributions:

1. An integrated design for group-ride safety that combines tracking, offline SOS, hazards, routing and voice.
2. A local-first SOS flow that uses an OR-Set and a hybrid logical clock.
3. A spoof gate that adds physical plausibility to the NIS test, cutting false flags from 19% to 0% in the drift simulation.
4. A reproducible scenario simulator for group-ride navigation.
5. A federated ETA pipeline that keeps trajectories on the phone.

**Suggested structure:** introduction; related work; requirements; architecture; the four methods; experimental setup; results; discussion; ethics and privacy; conclusion.

**Suggested figures**
1. Architecture diagram (section 5)
2. EKF and spoof-gate pipeline
3. SOS sequence, online and offline
4. Raw GPS and EKF paths for a parked rider
5. ETA methods compared
6. FedAvg and FedProx convergence
7. App screens from `screenshots/` (use fresh captures of the current design)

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

## 16. Details to add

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
