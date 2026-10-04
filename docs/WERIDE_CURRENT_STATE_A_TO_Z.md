# WeRide — Current State A-to-Z

**Document type:** 100% current-state technical documentation (not a plan, not a wishlist).
**Audience:** the team member integrating the UI demo (`WeRide_DEMO (1).html`) into the real WeRide React Native application.
**Repository snapshot:** branch `main`, HEAD `613dcd6`, plus uncommitted working-tree changes in `app/src/screens/map/overlays/SosOverlay.tsx`, `modules/hazard-sos/src/services/hazardService.ts`, `modules/hazard-sos/test/hazardSos.test.ts`, `modules/routing-eta/server/index.js`, `modules/routing-eta/server/package.json`, `docs/IMPLEMENTATION/PHASE6_E2E.md`.
**Date of inspection:** current working tree (all test suites re-executed during this inspection — see §20).

## How to read the status labels

Every feature claim in this document carries one of these labels. They are used strictly.

| Label | Meaning |
|---|---|
| **IMPLEMENTED + CONNECTED** | Real functionality exists and is wired into the running application / a real backend. |
| **IMPLEMENTED BUT PARTIALLY CONNECTED** | Code exists and is real, but some wiring, integration, or runtime evidence is missing. |
| **UI ONLY / MOCK** | Visual or demo implementation exists; it does not represent real backend behaviour. |
| **BACKEND/SERVICE ONLY** | Backend/service logic exists but the mobile UI does not currently expose it. |
| **DEFERRED** | Intentionally not being implemented now. Not a bug. |
| **BLOCKED** | Intended functionality cannot work because of a concrete, named blocker. |
| **NOT VERIFIED** | Code exists but there is insufficient runtime/E2E evidence to claim it works. |

Rules used throughout:
- "Code exists" is never upgraded to "feature works".
- "Unit tests pass" is never upgraded to "runtime functionality verified".
- Where old docs disagree with current code, the **current code wins** and the discrepancy is called out.

---

# 1. WeRide — Current State A-to-Z

## 1.1 Project identity

| Field | Value |
|---|---|
| Name | **WeRide** |
| Repo root | `/Users/maaz/WeRide` |
| App display name | `weride` (`app/app.json`) |
| Android application id | see `app/android/app/build.gradle` (Firebase-linked) |
| Package names | `weride-app`, `weride-tracking`, `weride-hazard-sos`, `weride-routing-eta`, `weride-fl-voice`, `weride-server` |
| Monorepo style | **No workspace root.** Six independent npm packages, each installed/tested separately. |
| Branch model | `main` + per-person feature branches; contract changes require all-4 review |
| CI | `infra/ci/ci.yml`, 6 jobs, Node 20 |

## 1.2 What the project is (one paragraph)

WeRide is a React Native (TypeScript) mobile application for group motorcycle/vehicle rides. It lets a group join a "ride", see every rider's live position on a Mapbox map, filter those positions through an on-device Extended Kalman Filter with GPS-spoof detection, report and cluster road hazards (potholes, oil spills, accidents, debris) across the group, broadcast an SOS that survives going offline, and compute a hazard-aware route with a machine-learning ETA that automatically recalculates when new hazards appear near the active route. A single Node.js backend process serves the routing API, a Socket.io live-location fan-out, an FL aggregation proxy, and WebRTC VOX signaling; a Python Flask sidecar serves LightGBM ETA inference. Privacy-preserving federated learning and hands-free group voice are the fourth ownership area and are **partially or wholly deferred** (see §5.4 and §17).

## 1.3 Core problem it solves

Group riding fails in three concrete ways, and these are the three problems the codebase actually addresses:

1. **You cannot trust a rider's dot.** A phone lying in a pocket, a tunnel, or GPS spoofing produces a marker that is wrong and sometimes malicious. → Person A: EKF-fused, NIS-scored, spoof-flagged `verified_location`.
2. **The road ahead is dangerous and nobody told you.** Hazards are local, short-lived, and shared knowledge. → Person B: crowd reports → DBSCAN clusters → `hazard_cluster` → live alerts and a reroute trigger.
3. **You lose the group when you lose signal — exactly when it matters.** SOS and hazard reports must not be lost offline. → Person B: MMKV-backed CRDT (OR-Set) queue + Hybrid Logical Clock + reconnect sync + FCM push via Cloud Function.

Routing + ETA (Person C) ties hazard knowledge to a concrete action: reroute away from the hazard, with an ETA that accounts for it.

## 1.4 Major capabilities and their honest current status

| Capability | Current status |
|---|---|
| EKF + attitude-aware IMU fusion + NIS spoof detection | **IMPLEMENTED + CONNECTED** (114/114 unit tests; runtime NIS on a device is **NOT VERIFIED**) |
| `verified_location` publishing (socket live + Firestore persisted) | **IMPLEMENTED + CONNECTED** |
| Live rider markers with verified/flagged/stale colouring | **IMPLEMENTED + CONNECTED** (rendered on emulator per `PHASE6_E2E.md`) |
| Peer-to-peer live location fan-out through Node Socket.io | **IMPLEMENTED + CONNECTED** (server socket behaviour verified live: 7/7 checks) |
| Hazard report → DBSCAN cluster → `hazards/` → map markers → Alerts tab | **IMPLEMENTED + CONNECTED**, with one known on-device failure (§16) |
| Offline hazard queue + reconnect sync | **IMPLEMENTED + CONNECTED** (unit/integration tested; on-device reconnect UI **NOT VERIFIED**) |
| SOS: 2-second hold → OR-Set → Firestore → FCM multicast | **IMPLEMENTED + CONNECTED** (FCM actual push delivery **NOT VERIFIED**) |
| Safety-aware route + automatic reroute on hazard | **IMPLEMENTED + CONNECTED** (verified on-device: 17.3 km / 33 min rendered) |
| LightGBM ETA sidecar | **IMPLEMENTED + CONNECTED** (sidecar `POST /predict 200` observed in `PHASE6_E2E.md`) |
| ETA heuristic fallback | **IMPLEMENTED + CONNECTED** (degraded mode verified live) |
| Voice UI, mic permission, VOX signaling relay | **UI + permission IMPLEMENTED + CONNECTED**; **real WebRTC audio transport DEFERRED** |
| Federated learning | **BACKEND/SERVICE ONLY in stub form** — client payload shape real, training/aggregation stubbed. Effectively **DEFERRED**. |
| Family tracking (loved ones watching your ride) | **UI ONLY / MOCK** — member list is hardcoded |
| Ride history | **UI ONLY** — no backend exists; only the active ride |
| Music widget | **UI ONLY / MOCK** — labelled placeholder, no Spotify |
| Quick group signals (`Wait for me` / `Pull over` / …) | **UI + client emit only** — server has **no** `signal:send` handler, so nothing is delivered |
| Notifications beyond SOS FCM | **NOT IMPLEMENTED** (hazard push not implemented) |
| Background tracking in production | **IMPLEMENTED (code path exists)**, but **not fully verified** and Android `ACCESS_BACKGROUND_LOCATION` deliberately not declared (§18) |

## 1.5 Current technology stack (verified by reading package.json / imports)

React Native 0.73.11 + React 18.2 · TypeScript 5.4 (strict) · Zustand 4.5 · `react-native-mmkv` 2.12 · `@rnmapbox/maps` 10.1.45 · `@react-navigation/native` v6 + stack + bottom-tabs · Firebase (`app`, `auth`, `firestore`, `messaging` v19) · `socket.io-client` 4.7 · Node.js 18+ ESM + Express 4 + Socket.io 4 (server) · Python 3 + Flask + LightGBM + pandas (ETA sidecar) · `react-native-webrtc` 118 (VOX, transport deferred) · Jest/ts-jest (TS packages), `node --test` (server) · GitHub Actions.

**Not used anywhere in the repo (verified):** Redis, PostgreSQL, MongoDB, SQLite as a datastore, FastAPI, XGBoost, ONNX, TensorFlow Lite, Docker Compose for anything other than the routing server + ETA sidecar pair.

## 1.6 Scope

**In scope today:** live tracking with anti-spoofing; hazard reporting/clustering/alerting; offline-resilient SOS; hazard-aware routing with ETA and automatic reroute; group/ride management (create/join/select); the six-tab mobile UI built to the demo's visual language.

**Explicitly out of scope / deferred:** real VOX/WebRTC audio transport; real federated-learning training and aggregation; OSM road-graph A* ("Option B"); on-device ETA inference (ONNX); real-time traffic; alternative-route suggestions; Spotify/Apple Music integration; family-contact-backed loved-ones tracking; persisted ride history; hazard push notifications.

---

# 2. Project Architecture

## 2.1 Actual architecture (generated from the repository, not from the spec)

```
┌────────────────────── MOBILE APP — React Native 0.73 / TypeScript ──────────────────────┐
│  app/src                                                                                 │
│                                                                                          │
│  Navigation: RootStack (Login → Groups → MainApp) → MainTabNavigator                    │
│                     HOME(map) │ STOPS │ VOICE │ FAMILY │ ALERTS │ HISTORY                │
│                                                                                          │
│  ┌──────────── Person A — modules/tracking ────────────┐                                │
│  │ SensorStream ─► AttitudeEstimator ─► Ekf ─► LocationPublisher                        │
│  │ (geo+IMU)      (quaternion)         (4-state)   │                                    │
│  │                                    + SpoofDetector│                                    │
│  └───────────────────────────────────────────────────┼────────────────────────────────┘
│                                                      │ verified_location (socket + Firestore)
│  ┌──────────── Person B — modules/hazard-sos ─────────┼────────────────────────────────┐
│  │ HLC ─► hazardService (submit → groups/../reports)  │                                │
│  │       ─► DBSCAN ─► triggerClustering ─► hazards/  │                                │
│  │ localQueue (MMKV) ─► syncWorker (NetInfo) ─► Firestore                             │
│  │ orSet (OR-Set+tombstone) ─► sosService ─► sos_events/ ─► Cloud Function ─► FCM     │
│  └───────────────────────────────────────────────────┼────────────────────────────────┘
│                                                      │ hazard_cluster (Firestore listener)
│  ┌──────────── Person C — modules/routing-eta ───────┼────────────────────────────────┐
│  │ client: RoutingClient (debounce 500ms, 100m gate) │                                 │
│  │         useRouteStore (Zustand) ─► RouteOverlay ─► POST /route                     │
│  │         GroupService (groups/ CRUD)                                                │
│  └──────────────────────────────────────────────────┼─────────────────────────────────┘
│                                                     ▼
│  ┌──────────── Person D — modules/fl-voice ────────────────────────────────────────────┐
│  │ VoxClient (getUserMedia + /vox signaling join/voice_active) — transport DEFERRED     │
│  │ micPermission (Android/iOS) · Vad (RMS state machine) · DpMasking · FlRoundLogger    │
│  │ FlClient — shape real, training STUB                                               │
│  └─────────────────────────────────────────────────────────────────────────────────────┘
│                                                                                          │
│  Stores: appStore · ridersStore · ridePlanStore · stopsStore · toastStore (+ routeStore) │
│  Services: socketService (getLocationSocket/getVoxSocket) · firebaseService · localStorage│
│  Theme: app/src/theme/theme.ts (owned by Person C — do not edit casually)                 │
└──────────────────────────────────────────────────────────────────────────────────────────┘
        │ Socket.io (default ns)             │ Socket.io (/vox ns)
        │ join-group / location:update      │ join / sdp / ice / voice_active
        │ signal:send (UNHANDLED by server) │
        ▼                                   ▼
┌─────────────────── SINGLE NODE PROCESS — modules/routing-eta/server ────────────────────┐
│  Express 4 + Socket.io 4, PORT env (default 3000)                                       │
│    POST /route           → Mapbox Directions v5 → hazard avoidance ranking → safety       │
│                            score → LightGBM ETA (via sidecar) → contract validation      │
│                            → recalculated_at_hlc                                          │
│    POST /fl/submit       → STUB (echo)                                                   │
│    GET  /fl/global       → STUB (empty weights)                                          │
│    io default ns         → join-group / leave-group / location:update room fan-out       │
│    io /vox ns            → sdp / ice / voice_active relay                                │
│  NOT used in the /route request path: astar.js + road_graph.js (A*) — tests/demo/bench   │
└──────────────────────────────────────────────────────────────────────────────────────────┘
        │ fetch (2s timeout, AbortController)             │ HTTPS
        ▼                                                  ▼
┌──────────────────────┐                     ┌──────────────────────────────────┐
│ PYTHON FLASK SIDECAR │                     │ MAPBOX                           │
│ modules/routing-eta/ │                     │ api.mapbox.com/directions/v5     │
│ server/training/     │                     │ (server: secret token)           │
│ sidecar.py           │                     │ + map tiles (app: public token)  │
│ POST /predict        │                     └──────────────────────────────────┘
│ GET  /health         │
│ PORT (default 5000)  │
│ loads eta_model.txt  │
│ (LightGBM, 145 KB)   │
└──────────────────────┘
        ▲
┌───────────────────────┴───────────────────────────────────────────────────────────────────┐
│ FIREBASE (project: aifashionrecommendation-c5e15 — see .firebaserc)                        │
│   Auth  → firebaseAuth (email/password)                                                   │
│   Firestore: users/ · groups/{gid} · groups/{gid}/locations/{rid} · groups/{gid}/reports/│
│              hazards/ · sos_events/  (routes/ and fl_rounds/ are rules-defined but unused)│
│   FCM    → users/{uid}.fcm_token written by app; consumed by Cloud Function               │
│   Cloud Function onSosCreate → sendMulticast to all group members except the sender        │
│   Security rules: infra/firebase/firestore.rules (all writes auth-gated, no deletes)      │
└───────────────────────────────────────────────────────────────────────────────────────┘
```

## 2.2 Component-by-component

### Mobile app shell — `app/`
- **Responsibility:** navigation, screens, shared design system, Zustand stores, socket/Firebase/MMKV service wrappers, Mapbox map surface with overlays.
- **Technology:** React Native 0.73, TypeScript, React Navigation, Zustand, MMKV, Socket.io-client, Firebase SDK.
- **Inputs:** Firebase Auth session, Firestore snapshots, socket events, MMKV queues, REST `POST /route`.
- **Outputs:** UI; `join-group`/`location:update`/`signal:send` socket emits; Firestore reads/writes.
- **Integration status:** **IMPLEMENTED + CONNECTED.** Boots (`App.tsx` → `initStorage()` → `initFirebase()` → `SyncBootstrap` → `RootStack`). Launch and all six tabs were observed on an emulator per `docs/IMPLEMENTATION/PHASE6_E2E.md` (2026-09-27).

### Person A — Tracking & anti-spoofing — `modules/tracking/`
- **Responsibility:** fuse GPS + accelerometer + gyroscope into one smoothed position; score each GPS innovation with NIS; flag spoofing; publish `verified_location`.
- **Technology:** pure TypeScript; native deps resolved from `app/node_modules` via `@ts-ignore` + jest `moduleNameMapper`.
- **Inputs:** `Geolocation.watchPosition` or `react-native-background-geolocation`; `accelerometer`/`gyroscope` observables.
- **Outputs:** `location:update` socket emit; throttled `groups/{groupId}/locations/{riderId}` Firestore write; HLC timestamps.
- **Integration status:** **IMPLEMENTED + CONNECTED** — `MapScreen` constructs `Ekf + SensorStream + LocationPublisher + TrackingService` and starts it. On-device NIS triggering is **NOT VERIFIED**.

### Person B — Hazards & SOS — `modules/hazard-sos/`
- **Responsibility:** accept hazard reports, cluster them (DBSCAN), publish `hazard_cluster`; persist and sync offline operations; provide CRDT-backed SOS.
- **Technology:** pure TypeScript + Firebase SDK + NetInfo + MMKV + `uuid`.
- **Inputs:** user hazard reports with verified coordinates; NetInfo connectivity; Firestore snapshots.
- **Outputs:** `groups/{gid}/reports/{rid}`, `hazards/{cluster_id}`, `sos_events/{sos_id}`; `startSyncWorker` callbacks.
- **Integration status:** **IMPLEMENTED + CONNECTED** — `AlertsScreen`, `HazardOverlay`, `SosOverlay`, `SosModal`, `SosFab`, and `App.tsx` (`SyncBootstrap`) all consume it.

### Person C — Routing & ETA — `modules/routing-eta/` (client + server)
- **Responsibility (client):** own the route state, debounce recalculation, request routes, render the route line and pins, deep-link to Google Maps, and own group/ride CRUD + the shared theme.
- **Responsibility (server):** the only Node backend — routing API, ETA inference orchestration, socket fan-out, FL proxy, VOX signaling.
- **Technology:** TypeScript (client) + Node ESM/Express/Socket.io (server) + Python/Flask/LightGBM (sidecar).
- **Inputs:** `routeStore.currentLocation`, `ridePlanStore.destination`, live `hazard_cluster` list.
- **Outputs:** `routeStore.route` (frozen `route_contract`), GeoJSON route line, socket rooms.
- **Integration status:** **IMPLEMENTED + CONNECTED.** Full mobile → Node → Mapbox → LightGBM → UI loop verified on device (evidence in `PHASE6_E2E.md` §A).

### Person D — FL / VOX — `modules/fl-voice/`
- **Responsibility:** privacy-preserving on-device model-update shape, FL round bookkeeping, VOX signaling client, mic permission, VAD state machine.
- **Technology:** `react-native-webrtc`, `socket.io-client`, MMKV.
- **Inputs:** mic stream, `/vox` socket events.
- **Outputs:** `voice_active` signaling events, `fl_model_update`-shaped payloads, MMKV round log.
- **Integration status:** **PARTIALLY CONNECTED.** `VoiceScreen` requests mic permission, starts `VoxClient`, joins the `/vox` room, broadcasts `voice_active`, and consumes incoming `voice_active` for the speaking ring. **Audio transport is DEFERRED** (`_onRemoteSdp`, `_onRemoteIce`, `_onVoiceActive` are empty TODOs; `_createPeer` is never called).

### ETA sidecar — `modules/routing-eta/server/training/`
- **Responsibility:** load the LightGBM booster and return an ETA for a 6-feature vector.
- **Technology:** Flask + LightGBM + pandas.
- **Endpoints:** `POST /predict`, `GET /health`. Default port 5000 (`PORT` env).
- **Integration status:** **IMPLEMENTED + CONNECTED** (200 observed on device). **BLOCKED under Docker Compose** — see §18.

### Firebase — `infra/firebase/`
- **Responsibility:** Auth, Firestore persistence, FCM token storage, SOS FCM trigger, security rules.
- **Integration status:** **IMPLEMENTED + CONNECTED.** Cloud Function code exists. **FCM delivery itself is NOT VERIFIED**; **rules deployment status is not verified** from the repository.

---

# 3. Technology Stack

| Layer | Technology | Actual Usage | Status |
|---|---|---|---|
| Mobile framework | React Native 0.73.11 | `app/` — full app shell, 8 screens, 28 components | In use |
| Language | TypeScript 5.4, `strict: true` | app + all 4 TS modules | In use |
| Server language | Node.js, ESM (`"type": "module"`) | `modules/routing-eta/server/` | In use |
| State management | Zustand 4.5 | `appStore`, `ridersStore`, `ridePlanStore`, `stopsStore`, `toastStore`, `routeStore` | In use |
| Local storage | `react-native-mmkv` 2.12 | EKF state, HLC state, OR-Set, offline queue, FL round log | In use |
| Maps SDK | `@rnmapbox/maps` 10.1.45 | Map surface, rider/hazard/SOS layers, route line, camera follow, user location | In use |
| Navigation | `@react-navigation/native` v6 + native-stack + bottom-tabs | RootStack + 6 tabs | In use |
| Backend HTTP | Express 4.18 | `POST /route`, `/fl/*` | In use |
| Realtime transport | Socket.io 4 (server) + socket.io-client 4.7 | location fan-out (`join-group`, `location:update`), `/vox` signaling | In use |
| Firebase Auth | `@react-native-firebase/auth` 19 | `LoginScreen` email/password only | In use (email/password only) |
| Firestore | `@react-native-firebase/firestore` 19 | groups, locations, reports, hazards, sos_events, users | In use |
| Push | `@react-native-firebase/messaging` 19 + Cloud Function | `fcm_token` write; `onSosCreate` multicast | In use, delivery NOT VERIFIED |
| Cloud Functions | `firebase-functions` 5 | one export: `onSosCreate` | In use |
| Geocoding | Mapbox Geocoding v5 | `app/src/utils/geocode.ts` (Create Ride modal search) | In use |
| Road routing (server) | Mapbox Directions v5 | `server/mapbox_directions.js`, 8s timeout, `alternatives=true` | In use, requires server secret token |
| Route algorithm (server, in request path) | Mapbox candidate ranking + `safety_score.js` | hazard-count-ascending candidate selection | In use |
| A* pathfinding | Custom, `server/astar.js` + `road_graph.js` | **NOT in the `/route` request path.** Used by tests, `demo.js`, benchmarks | Partially connected (see §5.3) |
| ETA inference | LightGBM via Flask sidecar | `sidecar.py`, `eta_model.txt` (real booster, 145 KB) | In use |
| ETA fallback | Heuristic in `server/eta_model.js` | always used if sidecar times out/errors/invalid | In use |
| Pathfinding algorithm (client) | Haversine for distance gating; density-reachability DBSCAN for hazards | `dbscan.ts`, `geoUtils.ts` | In use |
| Federated learning | Custom DP masking + FedProx-shaped client | `dpMasking.ts` real; `flClient.ts` training stubbed | Stub |
| WebRTC | `react-native-webrtc` 118 | `voxClient.ts` — `getUserMedia` runs; peer transport does not | DEFERRED |
| Sensors | `react-native-sensors` 7.3 | `accelerometer`, `gyroscope`, `setUpdateIntervalForType(100ms)` | In use |
| Geolocation | `react-native-geolocation-service` + `react-native-background-geolocation` 4.16 | `SensorStream` foreground/background paths | In use (background unverified) |
| Connectivity | `@react-native-community/netinfo` | `syncWorker.isOnline()`, offline→online transition | In use (declared in hazard-sos; also a declared app dep) |
| Clipboard | `@react-native-clipboard/clipboard` | Family tracking link copy | In use |
| Testing (TS) | Jest 29 + ts-jest, `testEnvironment: node` | app 136, tracking 114, hazard-sos 134, routing client 34, fl-voice 6 | In use |
| Testing (server) | `node --test` | 56 tests | In use |
| CI | GitHub Actions (`infra/ci/ci.yml`), Node 20, 6 jobs | lint → typecheck → test per package + contracts JSON validation | In use |
| Docker | 1 Dockerfile for the Node server, 1 for the sidecar, `docker-compose.yml` | routing-server:3000 + eta-sidecar:5000 | Present, **has a model-mount path bug** (§18) |
| Redis | — | **Not present anywhere** | Not used |
| PostgreSQL / SQL | — | **Not present anywhere** | Not used |
| FastAPI / Flask beyond sidecar | Flask only (sidecar) | — | — |
| XGBoost / scikit-learn | scikit-learn used only in the offline GeoLife training script, and **not listed in `requirements.txt`** | offline training only | Marginal |
| TensorFlow Lite / ONNX | — | **Not present** despite doc mentions | Not used |

---

# 4. Repository Structure

```
/Users/maaz/WeRide
├── app/                     React Native 0.73 app shell (person-agnostic; UI lead = app owner)
│   ├── index.js             entry: getRandomValues polyfill + AppRegistry
│   ├── src/
│   │   ├── App.tsx          SafeAreaProvider + NavigationContainer + SyncBootstrap
│   │   ├── navigation/      RootStack.tsx, MainTabNavigator.tsx (6 tabs)
│   │   ├── screens/         Login, GroupList, Stops, Voice, Family, Alerts, History, map/
│   │   │   └── map/         MapScreen.tsx + overlays/{Rider,Hazard,Sos,Route,FlStatus}
│   │   ├── components/      28 presentational components (RoutePanel, CreateRideModal, …)
│   │   ├── store/           appStore, ridersStore, ridePlanStore, stopsStore, toastStore
│   │   ├── services/        socketService, firebaseService, localStorage
│   │   ├── models/          TS mappers for the 4 mobile-facing contracts
│   │   ├── theme/           theme.ts (Person C owned — do not edit casually)
│   │   ├── utils/           geoUtils (haversine), geocode (Mapbox Geocoding v5)
│   │   ├── hooks/           useSocketStatus (unused), useToast
│   ├── __tests__/           9 Jest suites, 136 tests
│   ├── android/ ios/        native projects
│   ├── .env.example         MAPBOX_TOKEN / SOCKET_URL / ROUTING_URL (names only)
│   └── assets/fonts/        7 bundled TTFs (Bebas Neue, Inter ×4, Space Mono ×2)
├── modules/
│   ├── tracking/            Person A — ekf, spoofDetector, attitude, sensorStream,
│   │                        locationPublisher, trackingService, ekfStore, hlcStore, permissions
│   ├── hazard-sos/          Person B — hlc, dbscan, crdt/{orSet,localQueue,syncWorker},
│   │                        services/{hazardService,sosService,mocks}, ui/{sheet,button}
│   ├── routing-eta/         Person C (client) — client/{routingClient,routeStore,routeLine,deepLink},
│   │                        group/groupService
│   │   └── server/          Person C (backend) — index.js, astar.js, safety_score.js,
│   │       ├──              hazard_penalty.js, geo.js, road_graph.js, mapbox_directions.js,
│   │       │                eta_model.js, fl_proxy.js, vox_signaling.js, demo.js, benchmarks
│   │       ├── test/        6 node:test suites, 56 tests
│   │       ├── training/    Python sidecar + training scripts + eta_model.txt + datasets
│   │       ├── Dockerfile
│   │       └── ../docker-compose.yml
│   └── fl-voice/            Person D — fl/{flClient,dpMasking,flRoundLogger},
│                            vox/{voxClient,vad,micPermission,PttButton}, ui/*
├── contracts/               7 frozen JSON schemas + README (no solo edits)
├── infra/
│   ├── ci/ci.yml            6-job GitHub Actions pipeline
│   └── firebase/            firestore.rules, functions/index.js, firebase.json, README, .firebaserc
├── docs/
│   ├── WERIDE_CURRENT_STATE_A_TO_Z.md   ← this document
│   ├── UIUX_MASTER_DESIGN_SPEC.md       visual spec derived from the demo
│   ├── MASTER_IMPLEMENTATION_PLAN.md    phased remediation plan
│   ├── MASTER_IMPLEMENTATION_FINAL_REPORT.md
│   ├── FULL_APP_AUDIT.md                audit dated 2026-09-15
│   ├── SETUP_CREDENTIALS.md             manual credential steps
│   ├── Development/                     spec + 4 per-person plans
│   ├── IMPLEMENTATION/                  PHASE1..PHASE6 logs (PHASE6_E2E.md is the runtime evidence)
│   ├── P1Planning/                      phase0..phase8 task lists + person1_PhaseWisePlan
│   ├── Person_B_Docs/phase_wise_plan.md
│   └── meeting_notes/README.md          (template only)
├── WeRide_Project_Spec.md   frozen source-of-truth specification (§1–§13)
├── AGENTS.md / CLAUDE.md    repo conventions for AI/dev agents
├── REFACTOR_PLAN.md
└── WeRide_DEMO (1).html     1,277-line single-file UI prototype (visual reference)
```

### Notes on directories

- **`app/src/theme/theme.ts`** — the single design-token source. Owned by Person C. 45+ call sites. Editing it changes every screen at once.
- **`app/src/store/ridersStore.ts`** — the canonical live-rider state (a `Map<riderId, RiderEntry>` plus socket subscription). Any rider-marker UI must read this store, not re-listen to the socket.
- **`modules/*/test/__mocks__/`** — each TS module carries its own copies of firebase/mmkv/sensors/geo/webrtc/socket mocks. They are duplicated intentionally.
- **`modules/hazard-sos/src/crdt/*.backup`** — dead Dart-ported class files superseded by the functional Phase-4 versions. Leftover artifacts; safe to ignore.
- **`app/.index.js.swo`** — stray Vim swap file. Ignore.
- **`modules/routing-eta/server/training/.venv/`** — committed local virtualenv. Not part of the build.

---

# 5. Four-Person Responsibility Breakdown

## 5.1 Person A — Tracking & Anti-Spoofing (`modules/tracking/`)

### Responsibilities
Produce one trustworthy position per rider per second, on device, and publish it under the frozen `verified_location` contract.

### Implemented files and what they do

| File | Lines | Role |
|---|---|---|
| `src/ekf.ts` | 554 | 4-state EKF `[lat_deg, lng_deg, speed_mps, heading_deg]` |
| `src/spoofDetector.ts` | 62 | Standalone NIS hysteresis state machine |
| `src/attitude.ts` | 222 | Quaternion complementary filter + forward-acceleration projection |
| `src/sensorStream.ts` | 246 | GPS + 100 ms IMU sampling wrapper, foreground/background |
| `src/locationPublisher.ts` | 160 | Dual transport: live socket + throttled Firestore |
| `src/trackingService.ts` | 146 | Orchestrator: 1 Hz tick, predict → update → publish |
| `src/ekfStore.ts` | 67 | EKF state persistence in MMKV (`tracking:ekf_state`) |
| `src/hlcStore.ts` | 68 | HLC persistence **sharing Person B's clock** (`hlc` / `hlc_state`) |
| `src/permissions.ts` | 43 | `requestLocationPermission()` (Android PermissionsAndroid / iOS `always`) |
| `src/mockLocationProducer.ts` | 242 | Deterministic polyline walker + one-shot spoof injection |
| `src/demo.ts` | 117 | Deterministic 100-tick demo, spoof at tick 50 |

### EKF state, prediction, update
- **State:** `[lat_deg, lng_deg, speed_mps, heading_deg]`.
- **Predict:** constant-velocity / accel model. Jacobian includes correct deg↔rad factors. `P = F P Fᵀ + Q`.
- **Update:** full 2×2 `S = H P Hᵀ + R` (not a scalar approximation), **Joseph-form** covariance update, `_ensurePValid()` symmetrises and throws on non-finite.
- **Degenerate handling:** `mat2x2Invert` with `relEps = 1e-12`, λI regularisation, returns `null` → update rejected and `lastUpdateRejected` set.

### GPS / IMU
- GPS: `Geolocation.watchPosition` (foreground) or `react-native-background-geolocation` (background). IMU: `accelerometer` + `gyroscope` at `setUpdateIntervalForType(100)` (ms → 10 Hz). O(1) accel averaging.
- `AttitudeEstimator` maintains a device→world quaternion (gyro integration + quasi-static accel tilt correction, `TILT_GAIN = 0.03`, `STATIC_TOLERANCE = 1.2`), removes gravity in the device frame, rotates linear accel into world, and projects it onto GPS course-over-ground. Accel clamped to ±5 m/s².
- Course-over-ground bearing requires ≥3 m displacement; sensor data goes stale after 10 s.

### NIS and spoof detection
- `NIS = νᵀ S⁻¹ ν`, `NIS_DOF = 2`, threshold `NIS_THRESHOLD_CHISQ_95 = 5.99` (χ²(2), 95th percentile).
- When NIS exceeds the threshold the **GPS update is skipped entirely** and the prediction is held (dead-reckoning takes over).
- `SpoofDetector` adds hysteresis: 3 consecutive above-threshold to flag, 5 consecutive below to recover.

### verified_location + location publisher
- Payload is the frozen contract exactly: `rider_id`, `group_id`, `timestamp_hlc`, `lat`, `lng`, `speed_mps`, `heading_deg`, `spoof_flag`, `nis_score`, `accuracy_m`.
- Live path: `socket.emit('location:update', payload)`; a latest-only pending buffer is flushed on `connect`.
- Persisted path: `groups/{groupId}/locations/{riderId}` written at most every 5000 ms; failure is logged and the throttle guard is lifted so it retries. Non-finite lat/lng is dropped.
- Late-join support: `fetchLastKnown(riderId)` and `fetchGroupLastKnown(groupId)` — `fetchGroupLastKnown` **is called** by `MapScreen` to seed riders on join.

### Rider marker integration (in `app/`)
- `ridersStore.upsertRider()` validates via `isValidLocation` (from `screens/map/overlays/riderMarkerState.ts`), derives `markerState` via `getMarkerState(spoof_flag, timestamp_hlc, now)`, and stores `{location, receivedAt, markerState}`.
- Marker precedence: `spoof_flag` → `RED`; unparseable HLC → `GREY`; age > 10,000 ms → `GREY`; else `GREEN`. Missing rider → `GREY`.
- Colours: `GREEN #22C55E`, `RED #FF3B3B`, `GREY #9AA0A6`.
- `RiderMarkerOverlay` sweeps `refreshStaleStates()` every 1000 ms, emits a GeoJSON `FeatureCollection`, and renders a `CircleLayer` (radius 16, colour `['get','markerColor']`) plus a `SymbolLayer` of 2-letter initials. Tap → `RiderInfoCard` (speed km/h, heading + 8-point compass, accuracy, `StatusBadge`; NIS shown only in `__DEV__`).

### Tests
10 suites / **114 tests passing** (re-run during this inspection). Includes analytical-vs-finite-difference Jacobian comparison, χ²(2) NIS sampling, Joseph-form covariance, near-singular `S` rejection, attitude convergence at 30° tilt, sensor aggregation, publisher buffering/throttling, cold-start EKF restore, and a Phase-0–4 regression suite.

### Known limitations (verified in code/README)
- `R` does not scale longitude variance by `cos(lat)`. `Q`/`R` are provisional, not field-tuned.
- No magnetometer → heading is relative to GPS course-over-ground, not absolute.
- `packages/tracking/package.json` declares **no `dependencies`**; all native deps resolve from `app/node_modules` via `@ts-ignore` + jest `moduleNameMapper`. This works but is fragile.
- `trackingService.ts` header still carries a background-execution TODO even though `SensorStream` has the `useBackground` path.
- `loadEkfState` exists but no module-internal consumer calls it — the wiring lives in the app shell.
- Phase-8 CPU/battery profiling is a documented manual procedure, not an automated harness.

### Current integration state
**IMPLEMENTED + CONNECTED** (wiring), **NOT VERIFIED** (on-device spoof triggering, background tracking, cold-start EKF restore on device).

---

## 5.2 Person B — Hazard Reporting & SOS (`modules/hazard-sos/`)

### Responsibilities
Turn raw rider reports into live, shared hazard clusters; keep hazard reports and SOS events durable through loss of connectivity; notify the group.

### Hazard reporting
- `submitHazardReport(type, lat, lng, riderId, groupId, hlc)` writes to **`groups/{groupId}/reports/{report_id}`** when online and **falls back to the MMKV queue on any write failure**, returning `{report, queued}` so the UI can tell the user.
- `AlertsScreen` uses this and then calls `triggerClustering(groupId)`.

### Hazard types
Exactly five, per the frozen contract: `pothole`, `oil_spill`, `accident`, `debris`, `other`.
`AlertsScreen` exposes four chips: Pothole → `pothole`; Animal, Checkpoint, Rain → **all three collapse to `other`** (a known information loss, §16).

### DBSCAN
`dbscan(reports, eps = 30 m, minSamples = 2)`, per-`hazard_type` range query, full density-reachability expansion, provisional-noise reassignment, non-mutating, noise emitted as singleton clusters. Helpers: `calculateCentroid`, `calculateBoundingBox` (4 corners), `calculateHazardScore(count, latestTime) = min(1, count/5) · e^(−ageHours/24)` clamped to [0,1], safe on future-dated input.

### HLC (Hybrid Logical Clock)
- Canonical format `physical:counter` with `HLC_SEPARATOR = ':'`; `parse()` also accepts the legacy dash form.
- `now()` advances/resets the counter and persists; `receive()` implements Kulkarni merge rules; `compare()`, `toState/fromState`; injectable `NowFn`.
- Storage id/key `hlc` / `hlc_state` — **shared with Person A** (single causal clock per device).
- MMKV is required lazily so native storage can initialise after module load.

### Persistence + offline queue + sync
- `localQueue` — MMKV id `offline_queue`, keys `hazard_queue` / `sos_queue`. Synchronous writes (zero data loss), FIFO, `QueuedOperation {id, type, data, created_at_hlc, retry_count}`. **No retry cap, deliberately, to preserve zero data loss.**
- `syncWorker` — NetInfo-driven:
  - `syncHazardReports(groupId)` → `groups/{gid}/reports/{report_id}`
  - `syncSosEvents(groupId)` → `sos_events/{sos_id}`; **never deletes** (tombstone semantics preserved); keeps a resolve queued until its create exists and belongs to the same group
  - `mergeSosOnSync(groupId)` — local OR-Set ∪ remote docs, honouring remote tags, then batch-pushing local-only entries with their tags
  - `startSyncWorker(groupId, cb)` — fires **only on offline→online transitions**, guarded against concurrent runs, returns an unsubscribe function.

### OR-Set / tombstone behaviour (actually present)
- `createORSet` → `{adds: Map<tag, TaggedElement>, tombstones: Set<tag>}`.
- Tag = `${sos_id}:${rider_id}:${hlc.now()}`. MMKV id `sos_orset_{groupId}`, key `or_set`.
- `orSetAdd` rejects only when an **active** tag exists for that `sos_id`; `orSetAddWithTag` is idempotent per exact tag and preserves Firestore tag identity; `orSetRemove` tombstones the observed tags; `orSetMerge` unions adds ∪ tombstones; `orSetGetActive` dedupes by `sos_id` and strips tags.

### SOS
- `triggerSos(riderId, groupId, lat, lng)`: **`orSetLoad → orSetAdd → orSetSave` happens BEFORE any network call** (durability first), then a Firestore write if online, else a `sos_event` queue entry. Returns the `sos_id`.
- `resolveSos(sosId, groupId)`: tombstone + persist first, then update or enqueue `sos_resolve`.
- `subscribeToSosEvents(groupId)`: initial local merge, then `onSnapshot` on `group_id ==`; remote tags honoured; a remote `resolved` becomes a local tombstone; the callback emits `orSetGetActive`.

### Firestore paths
| Path | Written by |
|---|---|
| `groups/{groupId}/reports/{report_id}` | `hazardService.submitHazardReport`, `syncWorker.syncHazardReports` |
| `hazards/{cluster_id}` | `hazardService.triggerClustering`, `mockHazardService` |
| `sos_events/{sos_id}` | `sosService`, `syncWorker`, `mockSosService` |

Fields on `sos_events` docs: `sos_id, rider_id, group_id, lat, lng, created_at_hlc, tag, resolved, resolved_at_hlc`.

**Encoding note:** Firestore rejects nested arrays, so `polygon_points` is written as `[{lat, lng}, …]` via `encodePolygonPoints` and decoded back to `[lat, lng]` pairs via `decodePolygonPoints` on read. **This is an uncommitted working-tree change** (`hazardService.ts` + its tests). It preserves the frozen contract shape at the domain/render boundary.

### UI integration
- `HazardOverlayMapLayer` — polygon `FillLayer` coloured by type (resolved → 0.15 opacity), centroid `SymbolLayer` scaled by `hazard_score`, plus RN `MarkerView` circles sized `24 + hazard_score·16` with a report-count label capped at `9+`.
- `HazardOverlayInfoCard` — report count, score %, status, "Resolve Hazard" (active only), "Dismiss".
- `SosOverlayMapLayer` + `SosOverlayInfoCards` — per-SOS pulsing red `MarkerView`, info card with lat/lng to 5 dp, tap → Google Maps directions URL, "Cancel SOS" only when `sos.isSender && !sos.resolved`.
- `AlertsScreen` — 4 chips, live cards from `subscribeToHazardClusters`, `N ACTIVE` pill, new-cluster pop animation, `X km ahead · Y min ago` meta derived from the HLC physical component.
- Orphaned components: `HazardReportButton`, `HazardReportSheet`, `SosButton` (in `modules/hazard-sos/src/ui/`) are exported and unit-tested but **not imported by any screen**. `AlertsScreen` chips and `SosFab`/`SosModal` are what the app actually uses.
- Cloud Function `onSosCreate` (`infra/firebase/functions/index.js`) — on `sos_events/{sosId}` create, reads `groups/{gid}.member_ids`, reads `users/{uid}.fcm_token` for each member (skipping the sender), and `sendMulticast`. **Verified as code only — actual FCM delivery is NOT VERIFIED.**

### Tests
5 suites / **134 tests passing** (re-run during this inspection), including offline zero-data-loss end-to-end, offline cold-start with a persistent MMKV mock, FCM payload shape, two-replica CRDT convergence, tag preservation, resolve-before-create, cross-group resolve retention, and performance budgets (DBSCAN(100) < 500 ms, HLC < 1 ms, OR-Set merge(100) < 100 ms).

### Known limitations / current state
- **IMPLEMENTED + CONNECTED** (report → cluster → map → alerts → routing).
- Stale clusters with no remaining reports are left `active` by design ("resolve manually").
- DBSCAN `eps`/`minSamples` are not field-derived.
- `hazardService.ts` still has an unimplemented location-fallback TODO block in `HazardReportSheet`.
- Native Firestore/MMKV are only exercised through mocks in unit tests; real behaviour was observed on-device per `PHASE6_E2E.md` but is not reproducible from the test suite.
- `src/crdt/*.backup` files are dead and should not be referenced.

---

## 5.3 Person C — Routing & ETA (`modules/routing-eta/`)

### Architecture (two packages)
```
modules/routing-eta/            client TypeScript (ts-jest)
  src/client/routingClient.ts   POST /route, 500ms debounce, 100m origin-move gate
  src/client/routeStore.ts      useRouteStore (Zustand)
  src/client/routeLine.ts       [lat,lng] pairs → GeoJSON LineString ([lng,lat])
  src/client/deepLink.ts        googleMapsDeepLink()
  src/group/groupService.ts     Firestore groups/ CRUD + ride_plan read
modules/routing-eta/server/     Node ESM backend (node --test)
  index.js                      Express + Socket.io wiring
  astar.js                      validate → Mapbox → hazard ranking → safety → ETA → HLC → validate response
  safety_score.js               calculateSafetyScore / …ForPoints / countHazardsNearPoints / safetyTier
  hazard_penalty.js             calculateHazardPenalty / applyHazardPenaltiesToGraph
  geo.js                        haversineMeters, densifySegment (single source of truth)
  road_graph.js                 createGraph/addNode/addEdge/createTestGrid/pathToCoordinates/…
  mapbox_directions.js          Mapbox Directions v5 client, 8s timeout
  eta_model.js                  extractEtaFeatures, predictEta (+ heuristic fallback)
  fl_proxy.js                   STUB /fl/submit, /fl/global
  vox_signaling.js              /vox SDP/ICE/voice_active relay
  demo.js, benchmark_*.js       deterministic demos + perf harnesses
modules/routing-eta/server/training/   Python Flask sidecar + LightGBM training pipeline
```

### Mapbox
- Server: `GET https://api.mapbox.com/directions/v5/mapbox/driving/{lng,lat};{lng,lat}` with `alternatives=true`, `geometries=geojson`, `steps=true`, `overview=full`; **8 s** `AbortController` timeout; coords converted `[lng,lat] → {lat,lng}`; `turnCount` = steps of type `turn|roundabout|rotary`.
- Token: `MAPBOX_ACCESS_TOKEN` loaded via `dotenv` from `server/.env`. **The `import 'dotenv/config'` line in `server/index.js` and the `dotenv` dependency are uncommitted working-tree changes.**
- **Without a token the server degrades by design** to a 2-point straight-line path, with the segment densified at 50 m so hazard exposure and ETA features remain real. The warning `MAPBOX_ACCESS_TOKEN unset — degraded straight-line routing` is logged.
- Client Mapbox: `MAPBOX_TOKEN` via `@env` (different variable name from the server — a documented inconsistency).

### "Safety routing" — what actually runs
This is important for honesty: **the hazard-weighted A\* is NOT in the `/route` request path.**
- `POST /route` = **Option A**: Mapbox Directions returns alternatives → the server ranks candidates by `countHazardsNearPoints` **ascending** (tie-break shortest distance) → picks the least hazard-conflicting candidate.
- Safety score is computed from real exposure along the chosen dense geometry: `calculateSafetyScoreForPoints(scoringPoints, hazardsToAvoid, DEFAULT_HAZARD_RADIUS_M)`.
- Hazards are honoured **only** when `hazard_type ∈ avoid_hazard_types` — the avoid list is authoritative; an empty list means "avoid nothing" (this is what the RoutePanel toggle flips between `[]` and all five types).
- `astar.js`'s A\* with `applyHazardPenaltiesToGraph` (severity weights accident 5.0 > oil_spill 4.0 > debris 3.0 > pothole 2.0 > other 1.0; proximity factor `1 - distanceM / radiusM` with `radiusM` defaulting to `DEFAULT_HAZARD_RADIUS_M = 100`; penalties computed from each edge's midpoint; cumulative edge penalties) is fully implemented and unit-tested but **exercised only by tests, `demo.js`, and benchmarks** — the server holds no road graph in production (`road_graph.js` has no OSM/Mapbox data source).
  *Radius note:* `DEFAULT_HAZARD_RADIUS_M = 100` is the production default in both `safety_score.js` and `hazard_penalty.js`. `demo.js` overrides it with `HAZARD_RADIUS_M: 500` "large enough to affect all edges near B" — which is where the "500 m" figure in `README.md` comes from. **Do not assume 500 m in production logic.**
- **Status of "safety-aware routing":** IMPLEMENTED + CONNECTED as hazard-aware alternative selection + safety scoring. The A\* variant is **BACKEND/SERVICE ONLY / partially connected**.

### Route response (frozen `route_contract.json`)
```
route_id, path_points [[lat,lng]…], distance_km, eta_minutes, safety_score [0,1], recalculated_at_hlc
```
`validateRouteResponse(response)` runs **before** every send, so a malformed response is impossible to emit.

### ETA
- Features (exact order, shared with training + model header): `distance_km, turn_count, hour_of_day, day_of_week, hazard_count, avg_speed_limit`.
- `avg_speed_limit` is **hardcoded 40** in `astar.js` — Mapbox provides no speed limit. Documented fallback, not real data.
- `hour_of_day` = server-local `getHours()`; `day_of_week` = `getDay()` (0 = Sunday) whereas the GeoLife training script uses `weekday()` (1 = Monday) — a **label/feature skew** worth noting.
- Sidecar call: `POST {ETA_SIDECAR_URL}/predict`, default `http://127.0.0.1:5000`, **2 s timeout** via `AbortController`.
- Sidecar validation & fallback triggers: non-200, non-numeric/non-finite/`<= 0`, or `eta > 120` when `distance_km < 100`.
- Fallback heuristic: `(distance_km / avg_speed_limit) × 60 + 1.0 × turns + 0.5 × hazards`, ×1.1 during hours `[8,9,10,17,18,19]`, floored at 0.5 min.
- `GET {sidecar}/health` → `{"status":"ok"}` (used by the Compose healthcheck; the Node server never calls it).

### ML sidecar
- Flask app at `server/training/sidecar.py`. Loads the LightGBM booster from `MODEL_PATH` (default `<dir>/eta_model.txt`), binds `0.0.0.0`, `PORT` default 5000.
- `POST /predict` returns `{"eta": minutes}`; refuses with `500 {"error":"Model not loaded"}` if the booster is missing; bounds-checks `0 < eta < 1000`; `400` on bad JSON/input.
- `eta_model.txt` is a **real 145 KB LightGBM booster**. Training inputs present in-repo: `generate_synthetic_data.py` + `train_eta.py` (500 synthetic rows) and `train_geolife_routes.py` / `train_geolife_eta.py` / `process_geolife_sample.py` (172 real GeoLife driving trips, 70/15/15 split). **The provenance of the committed model file is not recorded in-repo** — NOT VERIFIED.
- `requirements.txt`: `flask>=3.0`, `lightgbm>=4.0`, `pandas>=2.0`. **`scikit-learn` is used by `train_geolife_eta.py` but is not in `requirements.txt`** — training-only gap.
- `collect_directions.py` uses `GOOGLE_MAPS_API_KEY` (training-only labeler; unrelated to runtime).

### Client recalculation flow
`RouteOverlay` (a child of `MapboxGL.MapView`) holds one `RoutingClient` in a ref.
- **Location effect:** consumes `location:update`, **rejects payloads with `spoof_flag` true or `accuracy_m > 50`**, sets `currentLocation` / `lastValidLocation`. First valid fix → `scheduleRecalculation()`; later fixes → `scheduleOriginRecalcIfMoved(…, 100m, activeHazards)` to suppress GPS-jitter storms.
- **Hazard effect:** `subscribeToHazardClusters` → `setActiveClusters` + `scheduleRecalculation()` (only when origin + destination both exist).
- **Debounce:** 500 ms, batching multiple hazards into one request.
- **Route line:** GeoJSON LineString from `route.path_points`, orange `#FF5C00` width 4 opacity 0.8, memoised on `recalculated_at_hlc`. Plus `PointAnnotation` pins for plan start 🟢, stops, destination 🏁.

### Destination flow
`CreateRideModal` (273 lines) is the real destination entry point: tappable start 📍 / destination 🏁 / add-stop ➕ fields, 400 ms-debounced `geocodeSearch` (min 3 chars, Mapbox Geocoding v5, limit 5), a results `FlatList`, randomly-assigned stop icons from a fixed icon set, reorderable (↑/↓) and removable stops, "Create Ride" enabled only once a destination exists. It calls `GroupService.createGroup(\`Ride to ${dest}\`, {start, destination, stops})` which writes the `ride_plan` sub-document. `MapScreen` then loads it via `GroupService.getRidePlan(groupId)` into `ridePlanStore` and `stopsStore.syncFromPlan()`.

**The old hardcoded NYC `MOCK_DESTINATION` documented in `FULL_APP_AUDIT.md` §5 no longer exists.** The audit is stale on this point.

### Route visualization + deep link
- `RoutePanel` — collapsed (208 px): "N riders · Convoy synced", meta `"{origin} → {dest} · started N min ago"`, `AvatarStack`, three `StatBox`es (km left / min eta / next stop), `MusicPlayer`. Expanded (380 px): safety bar via `safetyScoreColor`, avoid-hazards toggle, "Open in Google Maps", turn-by-turn placeholder.
- `googleMapsDeepLink(origin, dest)` builds the Google Maps URL. Used by the nav FAB in `MapScreen` and by `SosOverlay` info cards.
- `routeControls.ts` is a module-level singleton registry (`registerToggleAvoidHazards` / `getToggleAvoidHazards`) that exists solely because `RoutePanel` renders outside `MapView` where `RouteOverlay` lives. Known minor leak: not unregistered on unmount.

### Tests
- Client: 7 suites / **34 tests passing** (re-run during this inspection) — routing client debounce and 100 m gate, route store, route line, deep link, group service, reroute-on-hazard timing, benchmark pipeline (observed ~0.003 ms average per client-pipeline operation).
- Server: **56 tests passing** (re-run during this inspection) across A\*, phase-3 hazard/safety, route endpoint (400 and 200 paths), response contract validation, ETA model + fallback, and socket location fan-out.
- `demo.js` — 5-stage deterministic diamond-graph hazard-reroute demo with a hard path-change assertion (exit 1 if the route does not change).

### Known limitations
- A\* is not in the request path (see above).
- `avg_speed_limit = 40` is hardcoded; `turn_count`/`hazard_count` are noted in-code as "Phase 4 MVP placeholders" in `eta_model.js` (in practice `turn_count` is real from Mapbox `steps`, and `hazard_count` is real from `countHazardsNearPoints` — the code comment is stale).
- `active_hazards` in the request body is an **extension outside the frozen contract**; the server tolerates and filters it rather than rejecting it.
- `docker-compose.yml` mounts `./server/training/models:/app/models` and sets `MODEL_PATH=/app/models/eta_model.txt`, but the model actually lives at `./server/training/eta_model.txt` and `models/` does not exist → the sidecar container fails with `FileNotFoundError` under Compose as configured.
- Server has **no auth, no rate limiting, `cors()` wide open**, and no group-membership check on `join-group`.
- No HTTP `/health` endpoint.
- `getRidePlan` reads `data?.ride_plan` which is not part of the frozen Firestore schema in the spec (§7 lists only `name, created_by, member_ids, created_at, active_ride_id`). This is an additive, client-written extension.

### Current state
**IMPLEMENTED + CONNECTED**, with the A\* caveat above. Verified on-device end-to-end (17.3 km / 33 min rendered, sidecar 200, no fallback warnings).

---

## 5.4 Person D — FL / VOX (`modules/fl-voice/`)

### What exists

| File | Lines | Status |
|---|---|---|
| `src/vox/voxClient.ts` | 100 | **Half-implemented** |
| `src/vox/vad.ts` | 69 | **Real logic, unwired** |
| `src/vox/micPermission.ts` | 56 | **Real Android path** |
| `src/vox/PttButton.tsx` | 40 | Real UI, not imported by the app |
| `src/fl/dpMasking.ts` | 63 | **Real and tested** |
| `src/fl/flClient.ts` | 79 | Shape real, **training stubbed** |
| `src/fl/flRoundLogger.ts` | 34 | **Real MMKV round log** |
| `src/ui/VoxIndicator.tsx` | 40 | UI only, unwired |
| `src/ui/FlStatusIndicator.tsx` | 32 | UI only, unwired |
| `src/ui/MusicWidget.tsx` | 14 | Empty `<View/>` stub (explicitly cut) |

### Microphone permission
`micPermission.ts` requests `RECORD_AUDIO` via `PermissionsAndroid` on Android and attempts `RTCAudioSession.requestRecordPermission` on iOS. `RECORD_AUDIO`, `POST_NOTIFICATIONS`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`, `WAKE_LOCK`, `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION` are declared in `AndroidManifest.xml`; `NSMicrophoneUsageDescription` and `NSMotionUsageDescription` are in `Info.plist`. `VoiceScreen` requests permission **before** constructing `VoxClient` (because `getUserMedia` needs it), shows a `micDenied` banner on refusal, and keeps the app usable. **The iOS branch returns `true` unconditionally** when the optional method is absent — so an iOS denial is not actually detected.

### VOX — what actually works today
- `VoxClient.start()` really calls `mediaDevices.getUserMedia({audio:{echoCancellation, noiseSuppression, autoGainControl}, video:false})`, really emits `join` on the `/vox` namespace, and really registers `sdp`/`ice`/`voice_active` listeners.
- `setVoiceActive(active)` really broadcasts (edge-triggered). `VoiceScreen` calls it on unmute/hold.
- `VoiceScreen` subscribes to `voice_active`, tolerates both `{rider_id, active}` and boolean payloads, and drives the `VoiceAvatar` speaking ring. The participant grid is `ridersStore` keys (self forced first, capped at `MAX_PEERS = 8`), with the leader crown on index 0 and a 3-column layout.
- The signalling relay server-side (`vox_signaling.js`) really joins the room, relays `sdp`/`ice` by `targetId`, and broadcasts `voice_active` as `{riderId: socket.id, active}`.

### What is deferred (explicitly, and this is not a bug)
- **Real WebRTC audio transport is DEFERRED.** `_onRemoteSdp`, `_onRemoteIce`, `_onVoiceActive` are empty TODO bodies; `_createPeer()` is written but **never called**, so no `RTCPeerConnection` is ever constructed. No media is ever received.
- Peer discovery is missing: `sdp`/`ice` require a `targetId` that nothing supplies.
- TURN is not configured (STUN only) — NAT traversal untested.
- `Vad` (RMS threshold 0.02, hold 100 ms, release 300 ms, `highPassHz: 85` stored but the filter is a TODO) is **not connected to any audio source**.
- The wire shape drifts from `contracts/vox_signal.json`: the contract is `{group_id, rider_id, sdp_offer, ice_candidates, voice_active}`; the actual relay is `{targetId, sdp}` / `{fromId, candidate}` / `{riderId, active}`.

### Federated learning — effectively deferred
- `DpMasking` is genuinely real: global L2 clip (`maxNorm` 1.0) then additive Gaussian noise (`noiseStd` 0.01, Box–Muller), base64 codec over `Float32Array.buffer`. Tested.
- `FlClient.fetchGlobal()` hits `/fl/global` (which returns `weights: []`) and allocates a zero-length array — the real decode line is commented out.
- `FlClient.trainLocal()` returns a zero-filled delta masked with noise — `// TODO: TFLite training loop with FedProx proximal term`.
- `runRound()` submits with hardcoded `local_loss: 0.0`, `sample_count: 0`.
- Server `fl_proxy.js`: `POST /fl/submit` → `{"status":"received","round_id":…}`; `GET /fl/global` → `{"global_weights_version":0,"weights":[]}`. Both `// TODO: implement`.
- FedProx proximal term: never computed. FedOpt/server aggregation: not implemented. Secure aggregation: not implemented. No TensorFlow Lite dependency exists anywhere.
- The MMKV `fl_data` box is created by `localStorage.ts` but is never read or written.
- `FlStatusOverlay` in the app reads `FlRoundLogger(getFlData()).latestRound()` inside a try/catch and shows "Your ride data stays on your device" by default — an honest, purely informational string.

**Net:** the FL payload *shape* matches `contracts/fl_model_update.json` exactly, but no learning occurs. **DEFERRED.**

### Tests
1 suite / **6 tests passing** (re-run during this inspection) covering only `DpMasking` and `Vad`. The module's firebase/mmkv/socket/webrtc/geo mocks are empty `{}` objects. **VOX and FL client are effectively untested.**

### Current state summary
| Sub-area | Status |
|---|---|
| Voice UI + mic permission + `/vox` join + `voice_active` signaling + speaking ring | **IMPLEMENTED + CONNECTED** (rendered on device per Phase 6) |
| Real WebRTC audio transport | **DEFERRED** |
| VAD auto-voice | **DEFERRED** (`Vad` exists, unwired) |
| FL client payload + DP masking + round log | **IMPLEMENTED** (shape), **not connected** to any real training |
| FL aggregation server | **DEFERRED** (stubs) |
| FL status indicator | **UI only / informational** |

---

# 6. End-to-End Data Flow

Only flows actually supported by code are listed.

## 6.1 Live tracking flow (Person A, CONNECTED)
```
Device GPS (Geolocation / background-geolocation)
  + accelerometer + gyroscope @ 100 ms
      │
      ▼
SensorStream  ──► AttitudeEstimator (quaternion, gravity removal, world projection)
      │                      │
      │                accelForward, headingRate
      │                      ▼
      │            Ekf.predict(dt, accel, yawRate)      [1 Hz tick in TrackingService]
      │                      │
GPS fix ─────────────────► Ekf.update(lat, lng)
                             │  innovation ν, S = HPHᵀ+R
                             │  NIS = νᵀS⁻¹ν ; if NIS > 5.99 → skip update + SpoofDetector
                             ▼
                     spoof_flag, nis_score, accuracy_m
                             │
                    TrackingService: hlc.now() → persistHlc → persistEkf
                             ▼
                    LocationPublisher.publish(VerifiedLocationPayload)
                       ├─ socket.emit('location:update')  ──live──▶ Node server
                       │        join-group → room `group:{gid}`
                       │        server validates + rebroadcasts to room (no sender echo)
                       │                              ▼
                       │                   ridersStore.upsertRider → markerState
                       │                              ▼
                       │                   RiderMarkerOverlay (CircleLayer + initials)
                       │                              ▼
                       │                   RiderInfoCard on tap
                       └─ Firestore set groups/{gid}/locations/{rider}  [throttled 5 s]
                                (late joiner seeding via fetchGroupLastKnown → seedRiders)
```

## 6.2 Route + ETA flow (Person C, CONNECTED)
```
ridePlanStore.destination  (loaded from groups/{gid}.ride_plan via GroupService.getRidePlan)
  +
routeStore.currentLocation (set from the socket stream, spoofed or accuracy>50 rejected)
  +
routeStore.activeClusters   (from subscribeToHazardClusters)
  +
routeStore.avoidHazardTypes ([] or all five)
      │
      ▼
RoutingClient.scheduleRecalculation()  ── 500 ms debounce ──┐
RoutingClient.scheduleOriginRecalcIfMoved(…, 100 m gate) ──┤
                                                            ▼
                                          POST {ROUTING_URL}/route
                                                            │
Node: validate → fetchMapboxRoutes (8 s) ── no token/down ──▶ degraded straight line
                                                            ▼
                       rank candidates by countHazardsNearPoints ASC, then distance ASC
                                                            ▼
                       calculateSafetyScoreForPoints(dense geometry)
                       extractEtaFeatures → predictEta
                            ├─ POST {ETA_SIDECAR_URL}/predict (2 s)  → Flask → LightGBM → eta
                            └─ on timeout/error/invalid             → heuristic fallback
                       generateHlcTimestamp → validateRouteResponse
                                                            ▼
                       routeStore.route  (frozen route_contract)
                          ├─ RouteOverlay route line (memoised on recalculated_at_hlc)
                          ├─ RoutePanel km left / min eta / safety bar
                          ├─ StopsScreen distances
                          ├─ HistoryScreen active-ride card
                          └─ nav FAB → googleMapsDeepLink()
```

## 6.3 Hazard report → alert → reroute flow (Person B + C, CONNECTED with one known failure)
```
AlertsScreen chip tap (pothole | other | other | other)
      │  location = routeStore.currentLocation ?? riders[userId].location
      ▼
submitHazardReport(type, lat, lng, riderId, groupId, hlc)
      ├─ online  → Firestore set groups/{gid}/reports/{report_id}   → {queued:false}
      └─ failure → MMKV hazard_queue enqueue                        → {queued:true}
      ▼
triggerClustering(groupId)
      ├─ subscribeToHazardReports → read all reports for the group
      ├─ clusterByType(reports, eps=30, minSamples=2)
      ├─ match existing active clusters within 50 m (update in place, keep created_at_hlc)
      └─ batch write hazards/{cluster_id} (polygon_points encoded as {lat,lng} for Firestore)
      ▼
subscribeToHazardClusters(groupId)  ─┬─▶ HazardOverlay (fill + centroid + MarkerView + info card)
                                     └─▶ RouteOverlay → scheduleRecalculation()  (§6.2)
                                     └─▶ AlertsScreen cards ("X km ahead · Y min ago")
```
Offline path: `App.tsx SyncBootstrap` → `syncHazardReports(groupId)` on cold start, plus `startSyncWorker(groupId)` firing on offline→online transitions.

## 6.4 SOS flow (Person B, CONNECTED)
```
SosFab (2 s hold) → SosModal confirm → triggerSos(riderId, groupId, lat, lng)
      │
      ├─ 1. orSetLoad → orSetAdd (tag = sos_id:rider_id:hlc) → orSetSave   [DURABLE FIRST]
      ├─ 2a. online  → Firestore set sos_events/{sos_id} (resolved:false)
      └─ 2b. offline → MMKV sos_queue enqueue {type:'sos_event'}
      ▼
Cloud Function onSosCreate (sos_events/{sosId} onCreate)
      ├─ read groups/{gid}.member_ids
      ├─ read users/{uid}.fcm_token for each member (skip sender)
      └─ messaging().sendMulticast({ notification, data:{group_id,sos_id} })
      ▼
subscribeToSosEvents(groupId) → orSetGetActive → SosOverlayMapLayer (pulsing red pin)
                                   → SosOverlayInfoCards ("Cancel SOS" for sender)
resolveSos(sosId, groupId) → tombstone + persist → Firestore update OR queue {type:'sos_resolve'}
```
`syncWorker.syncSosEvents` replays queued creates and resolves on reconnect. **Deletes are never issued** — resolution is a tombstone + `resolved:true` update, which is what preserves CRDT semantics.

## 6.5 Voice flow (Person D — UI/signaling only, transport DEFERRED)
```
VoiceScreen mount
      ├─ requestMicPermission()            (Android real; iOS effectively always-true)
      ├─ new VoxClient({groupId, riderId, socket: getVoxSocket()}).start()
      │     ├─ mediaDevices.getUserMedia(audio)        ← real mic capture, no peer consumption
      │     ├─ emit('join', groupId)                   → /vox room (unprefixed groupId)
      │     └─ socket.on('sdp'|'ice'|'voice_active')   ← sdp/ice handlers are empty TODOs
      └─ subscribe voice_active → speakingId → VoiceAvatar ring

User unmute / hold → setVoiceActive(true) → emit('voice_active', true)
                     → server broadcasts {riderId: socket.id, active} to room
```
**No audio ever reaches a peer.** Everything after `getUserMedia` is DEFERRED.

## 6.6 Group/ride flow (Person C, CONNECTED)
```
LoginScreen → firebaseAuth.signInWithEmailAndPassword → setUserId(uid) → saveFcmToken(uid)
            → navigation.replace('Groups')
GroupListScreen → GroupService.myGroups(cb)  [Firestore array-contains uid, live snapshot]
      ├─ tap row → setGroupId(id) → navigate('MainApp', {groupId})
      └─ FAB '+' → CreateRideModal → GroupService.createGroup(name, plan) → navigate('MainApp')
Join code → GroupService.joinGroup(code) → arrayUnion(uid) → list refreshes via the subscription
MapScreen mount with groupId
      ├─ TrackingService.start(true → fallback false)
      ├─ ridersStore.subscribe(groupId)  [join-group + location:update + connect/disconnect]
      ├─ publisher.fetchGroupLastKnown(groupId) → seedRiders
      ├─ GroupService.getGroup(groupId) → rideName (header)
      └─ GroupService.getRidePlan(groupId) → ridePlanStore → stopsStore.syncFromPlan()
```

## 6.7 Quick signals flow (NOT CONNECTED end-to-end)
```
SignalMenu tap → getLocationSocket().emit('signal:send', {group_id, rider_id, label})
      ▼
   ???  — the Node server has NO 'signal:send' handler.
```
The event is emitted and dropped server-side. A toast always fires locally; no other rider ever sees it. `socketService.sendSignal()` exists but is unused (`SignalMenu` emits inline).

---

# 7. Contracts / Data Models

All 7 contracts live in `contracts/`. `contracts/README.md`: **no solo edits; a PR reviewed by all four is required.** CI validates every file parses as JSON.

| Contract | Producer | Consumer | Important Fields | Current Status |
|---|---|---|---|---|
| `verified_location.json` | A (`locationPublisher`) | B, C, D (all consume); Node server validates | `rider_id`(uuid), `group_id`(uuid), `timestamp_hlc`("HLC colon"), `lat`, `lng`, `speed_mps`, `heading_deg`, `spoof_flag`(bool, set when NIS>thresh), `nis_score`, `accuracy_m` — 10 required | **FROZEN + IN USE.** Transport: socket `location:update` (live) + `groups/{groupId}/locations/{riderId}` (persisted, throttled). All 10 fields emitted; validated server-side and client-side by `isValidLocation`. |
| `hazard_cluster.json` | B (`triggerClustering`) | C (routing weights), map overlays, AlertsScreen | `cluster_id`, `group_id`, `hazard_type` (5-value enum), `centroid_lat`, `centroid_lng`, `polygon_points` (bbox/hull pairs), `report_count` (int ≥1), `hazard_score` (0–1), `created_at_hlc`, `status` (`active`\|`resolved`) — 10 required | **FROZEN + IN USE.** Persistence caveat: Firestore cannot store nested arrays, so `polygon_points` is written as `[{lat,lng}]` and decoded on read (uncommitted working-tree change). |
| `hazard_report.json` | B (raw per-rider input) | B (DBSCAN input); not in spec §6 | `report_id`, `rider_id`, `group_id`, `hazard_type`, `lat`, `lng`, `timestamp_hlc` (HLC of the verified location), `reported_at_hlc` — 8 required | **IN USE** at `groups/{gid}/reports/{report_id}`. **Not listed in the frozen spec §6** — an additive, real contract. |
| `sos_event.json` | B (`sosService`) | Cloud Function, `SosOverlay`, syncWorker | `sos_id`, `rider_id`, `group_id`, `lat`, `lng`, `created_at_hlc`, `resolved`, `resolved_at_hlc` (string\|null) — 8 required | **FROZEN + IN USE** at `sos_events/{sos_id}`. Plus an extra `tag` field for CRDT identity. Resolved events are tombstoned, never deleted. |
| `route_contract.json` | C (`POST /route`) | C client, app UI, contract-validation tests | Request: `group_id`, `origin{lat,lng}`, `destination{lat,lng}`, `avoid_hazard_types[]` (4 required). Response: `route_id`, `path_points[[lat,lng]]`, `distance_km`, `eta_minutes`, `safety_score` (0–1), `recalculated_at_hlc` (6 required) | **FROZEN + IN USE + VALIDATED.** `validateRouteResponse` runs before every send. Zero modifications across all phases. Extension tolerated: request `active_hazards[]` (non-frozen). |
| `fl_model_update.json` | D (`FlClient.submit`) | Aggregation server (stub) | `client_id`(uuid), `round_id`(int ≥0), `masked_weights_delta`(base64 of clipped + DP-noised delta), `local_loss`, `sample_count` — 5 required | **SHAPE ONLY / NOT CONNECTED.** `FlClient` builds this exact payload; the server stub just echoes `round_id`. No aggregation. |
| `vox_signal.json` | D (`VoxClient`) | `/vox` signalling namespace | Required: `group_id`, `rider_id`, `voice_active`(bool). Optional: `sdp_offer` (string\|null), `ice_candidates[]` | **PARTIALLY CONNECTED + DRIFT.** `voice_active` is really broadcast, but with a different wire shape (`{riderId, active}`), and `sdp`/`ice` use `{targetId, …}` / `{fromId, …}`. Real audio is DEFERRED. |

### Mobile-side TS mappers (`app/src/models/`)
`verifiedLocation.ts`, `hazardCluster.ts`, `sosEvent.ts`, `routeResponse.ts` — each an `FromJson`/`ToJson` pair. `routeResponse.ts` documents `active_hazards` in-code as an extension outside the frozen contract.

### Firestore schema as actually used (vs spec §7)

| Collection | Spec §7 | Actually used? |
|---|---|---|
| `users/{userId}` | name, email, avatar_url, unit_pref, created_at | **Only `fcm_token`** is written (`firebaseService.saveFcmToken`). No profile write. |
| `groups/{groupId}` | name, created_by, member_ids, created_at, active_ride_id | Yes + **`ride_plan`** (additive: `start`, `destination`, `stops[]`) |
| `groups/{gid}/locations/{rid}` | verified_location fields | Yes |
| `groups/{gid}/reports/{rid}` | **not in spec §7** | Yes — this is the real hazard-report path |
| `hazards/{cluster_id}` | hazard_cluster fields | Yes |
| `sos_events/{sos_id}` | sos_event fields | Yes (+ `tag`) |
| `routes/{route_id}` | route_response fields | **Rules exist (server-write-only) but NO code writes or reads it.** |
| `rides/{ride_id}` | group_id, start_time, end_time, summary_stats | **No code at all. This is why HISTORY has no history.** |
| `fl_rounds/{round_id}` | global_weights_version, participant_count, completed_at | **Rules exist (server-write-only) but NO code writes it.** |

---

# 8. Backend / Services

## 8.1 Node routing/real-time server

| Field | Value |
|---|---|
| Location | `modules/routing-eta/server/` |
| Entry | `index.js` |
| Package | `weride-server`, `"type": "module"` |
| Port | `PORT` env, default **3000** |
| Runtime deps | `express@^4.18`, `cors@^2.8.5`, `socket.io@^4.7`, `uuid@^9`, `dotenv@^18` *(dotenv is an uncommitted working-tree change)* |
| Dev deps | `socket.io-client@^4.8` |
| Run | `npm run dev` (`node --watch`) or `node index.js` |
| Tests | `npm test` → `node --test test/` → **56/56 passing** |
| Server bind guard | listener only starts when `NODE_ENV !== 'test'` |

### HTTP endpoints

**`POST /route`** — REAL.

Request (validated):
| Field | Type | Required |
|---|---|---|
| `group_id` | string | yes |
| `origin` | `{lat: number, lng: number}` | yes |
| `destination` | `{lat: number, lng: number}` | yes |
| `avoid_hazard_types` | `string[]` (must be an array; `[]` = avoid nothing) | yes |
| `active_hazards` | `[{centroid_lat: number, centroid_lng: number, hazard_type: string, hazard_score?: number}]` | no (extension) |

Malformed `active_hazards` entries are filtered out, not rejected. Hazards influence routing/scoring **only** if `hazard_type ∈ avoid_hazard_types`.

Response (200) — exactly the frozen contract: `route_id` (uuidv4), `path_points` (`[[lat,lng]…]`), `distance_km`, `eta_minutes`, `safety_score` (0–1), `recalculated_at_hlc` (`"ms:counter"`).

Error responses: `400 {"error":"group_id is required (string)"}` / `"origin must have lat, lng (numbers)"` / `"destination must have lat, lng (numbers)"` / `"avoid_hazard_types must be an array"`; `500 {"error": e.message}`.

**`POST /fl/submit`** — **STUB.** Returns `200 {"status":"received","round_id": <echo>}`. `// TODO: implement`. No validation, no persistence, no auth.

**`GET /fl/global`** — **STUB.** Returns `200 {"global_weights_version":0,"weights":[]}`. `// TODO: implement`.

**There is no other HTTP route.** No `/health`, no auth middleware, no rate limiting, no request logging. `cors()` is open to all origins. `express.json({limit:'10mb'})`.

### Socket.IO — default namespace (location fan-out)
| Event | Direction | Payload | Behaviour |
|---|---|---|---|
| `join-group` | C→S | `string` groupId or `{groupId}` | joins room `group:{groupId}`; **no auth check** |
| `leave-group` | C→S | same | leaves the room |
| `location:update` | C→S | requires string non-empty `rider_id`, `group_id`, `timestamp_hlc`; finite numeric `lat`, `lng`. Extra fields pass through | invalid → silently dropped; valid → `socket.to('group:'+group_id).emit(...)` (no sender echo) |
| `signal:send` | C→S | `{group_id, rider_id, label}` | **NO HANDLER — dropped** |

Live-verified (7/7) per `PHASE6_E2E.md`: two clients connect, fanout to a room member, no sender echo, malformed payloads dropped, cross-group isolation, `leave-group` stops delivery.

### Socket.IO — `/vox` namespace
| Event | Payload | Behaviour |
|---|---|---|
| `join` | `groupId` | joins room `groupId` (**unprefixed**, inconsistent with the default namespace) and stores it in `socket.data.groupId` |
| `sdp` | `{targetId, sdp}` | `socket.to(targetId).emit('sdp', {fromId, sdp})` |
| `ice` | `{targetId, candidate}` | `socket.to(targetId).emit('ice', {fromId, candidate})` |
| `voice_active` | `boolean` | `socket.to(groupId).emit('voice_active', {riderId: socket.id, active})` |
| `disconnect` | — | console log only |

Pure pass-through relay. No state machine, no peer discovery, no negotiation.

### Fallback behaviour (all verified in code)
| Failure | Behaviour |
|---|---|
| `MAPBOX_ACCESS_TOKEN` unset | Degraded straight-line route (2 endpoints, haversine distance), segment densified at 50 m so hazard exposure and ETA features stay real. Warning logged. |
| Mapbox request fails / times out (8 s) | Same degraded mode; warning logged. |
| ETA sidecar unreachable / 2 s timeout / invalid response | Heuristic fallback ETA. `eta_minutes` is **never missing** from a route response. |
| Malformed route request | 400 with a specific error string; server stays up. |
| Socket payload malformed | Silently dropped, never forwarded. |

### Configuration (names only — never values)
`PORT`, `MAPBOX_ACCESS_TOKEN`, `ETA_SIDECAR_URL`. Loaded from `server/.env` via `dotenv` (gitignored). `server/.env.example` exists as an uncommitted working-tree file.

## 8.2 Python ETA sidecar

| Field | Value |
|---|---|
| Location | `modules/routing-eta/server/training/sidecar.py` |
| Port | `PORT`, default **5000**; binds `0.0.0.0` |
| Deps | `flask>=3.0`, `lightgbm>=4.0`, `pandas>=2.0` |
| Model | `eta_model.txt` (145 KB, real LightGBM regression booster), path from `MODEL_PATH` env |
| Endpoints | `POST /predict`, `GET /health` |
| `POST /predict` request | `{distance_km, turn_count, hour_of_day, day_of_week, hazard_count, avg_speed_limit}` (strict order) |
| `POST /predict` response | `{"eta": <minutes>}`; bounds `0 < eta < 1000` |
| `GET /health` response | `{"status":"ok"}` |
| Errors | `500 {"error":"Model not loaded"}` if the booster failed to load; `500` on out-of-bounds eta; `400` on bad JSON/input |
| Runtime status | **IMPLEMENTED + CONNECTED** — `POST /predict 200` observed on device with no Node-side fallback warnings |
| Docker | `server/training/Dockerfile` exists; compose healthcheck hits `/health` |

## 8.3 Firebase Cloud Function

| Field | Value |
|---|---|
| Location | `infra/firebase/functions/index.js` |
| Package | `weride-functions` |
| Deps | `firebase-admin@^12`, `firebase-functions@^5` |
| Exports | `onSosCreate` — `firestore.document('sos_events/{sosId}').onCreate` |
| Logic | read `groups/{gid}.member_ids` → per member read `users/{uid}.fcm_token` (skip sender) → dedupe → `messaging().sendMulticast({notification:{title:'SOS Alert', body:'A rider in your group triggered SOS: <lat>, <lng>'}, data:{group_id, sos_id}, tokens})` |
| Deploy | `firebase deploy --only functions` |
| Runtime status | **Code exists and is wired. Actual push delivery is NOT VERIFIED.** Deploy status is not recorded in-repo. |
| Note | `infra/firebase/README.md` still says "TODO: implement in functions/index.js" — **stale; the function is implemented.** |

## 8.4 Docker

| Field | Value |
|---|---|
| `modules/routing-eta/server/Dockerfile` | Node routing server image |
| `modules/routing-eta/server/training/Dockerfile` | Python sidecar image |
| `modules/routing-eta/docker-compose.yml` | services `routing-server` (3000:3000) + `eta-sidecar` (5000:5000), `ETA_SIDECAR_URL=http://eta-sidecar:5000`, `MAPBOX_ACCESS_TOKEN` passthrough, model volume `./server/training/models:/app/models`, healthcheck on `/health` |
| **Bug** | The mounted host directory `server/training/models/` **does not exist** (the model is at `server/training/eta_model.txt`), and `MODEL_PATH=/app/models/eta_model.txt` points into it. **Under Compose as configured the sidecar would fail with `FileNotFoundError`.** |
| No root Dockerfile | Correct — no monorepo-level containerisation exists |

## 8.5 Development-only behaviour (explicitly not production features)
- `server/demo.js`, `benchmark_astar.js`, `benchmark_demo.js`, `benchmark_rerouting.js` — deterministic demo/perf harnesses, not part of the server runtime path.
- `modules/tracking/src/demo.ts` and `mockLocationProducer.ts` — demo/test GPS producers. **Not used by the app**; the `demo-group` fallback was removed.
- `modules/hazard-sos/src/services/mockHazardService.ts`, `mockSosService.ts` — Phase-1 mocks, not used by the app.
- `node_modules` mocks in `test/__mocks__/` — test-only.

---

# 9. Firebase / Firestore

## 9.1 Project integration (no secrets)
- Firebase project id visible in `infra/firebase/.firebaserc`: `aifashionrecommendation-c5e15`.
- Android config `google-services.json` is **gitignored** and its presence in the working tree is not something this document asserts. iOS `GoogleService-Info.plist` is gitignored and per `FULL_APP_AUDIT.md` was **never created**, so **iOS Firebase is BLOCKED**.
- `app/src/services/firebaseService.ts` creates module-level singletons `firebaseAuth()`, `firebaseFirestore()`, `firebaseMessaging()` at import time — **these throw at import without the platform config files**, which is expected and documented in `AGENTS.md`.
- `app/android/local.properties` is present but gitignored — it is a local SDK path file, not a credential.

## 9.2 Authentication
- **Only** `signInWithEmailAndPassword` in `LoginScreen`. Email/password only.
- **No signup, no Google OAuth, no password reset, no sign-out, no session auto-restore.** `PHASE6_E2E.md` explicitly lists "Login after every process death" as a known limitation.
- On success: `setUserId(uid)` then a **fire-and-forget** `saveFcmToken(uid)` (errors logged, non-blocking), then `navigation.replace('Groups')`.

## 9.3 Firestore collections/subcollections actually used

| Path | Read | Write | Owner |
|---|---|---|---|
| `users/{uid}` | — | `set({fcm_token}, {merge:true})` | app `firebaseService` |
| `users/{uid}` | Cloud Function (admin SDK) | — | `functions/index.js` |
| `groups/{gid}` | `myGroups` array-contains snapshot; `getGroup`; `getRidePlan` | `createGroup` set; `joinGroup` arrayUnion update | Person C `groupService` |
| `groups/{gid}/locations/{rid}` | `fetchGroupLastKnown` (admin-free client get) | throttled set | Person A |
| `groups/{gid}/reports/{rid}` | `triggerClustering`, `subscribeToHazardReports` | `submitHazardReport`, `syncHazardReports` | Person B |
| `hazards/{cluster_id}` | `subscribeToHazardClusters` (`group_id ==` AND `status == 'active'`) | batch set via `triggerClustering`; `status:'resolved'` on resolve | Person B |
| `sos_events/{sos_id}` | `subscribeToSosEvents` (`group_id ==`) | `triggerSos`, `resolveSos`, `syncSosEvents`, Cloud Function trigger | Person B |

## 9.4 Security rules (`infra/firebase/firestore.rules`) — full posture
| Match | Read | Write |
|---|---|---|
| `users/{userId}` | any authenticated | `request.auth.uid == userId` |
| `groups/{groupId}` | any authenticated | create: authed AND new `member_ids` contains self. update: joining (`hasAll` old members AND `hasAny` self) OR already a member |
| `groups/{gid}/locations/{rid}` | any authenticated | **self only** |
| `groups/{gid}/reports/{rid}` | group members only | create: member AND `rider_id == auth.uid` AND `group_id == path groupId` (no cross-group). update: member. **delete: false** |
| `hazards/{clusterId}` | any authenticated | create/update: authed AND `group_id is string`. **delete: false** |
| `sos_events/{sosId}` | any authenticated | create: `rider_id == auth.uid` AND `resolved == false`. update: `resolved != null`. **delete: false** |
| `routes/{routeId}` | any authenticated | **write: false (server-only)** |
| `fl_rounds/{roundId}` | any authenticated | **write: false (server-only)** |
| `hazard_reports/{reportId}` (legacy) | any authenticated | create: any authenticated |

Current posture: **no deletes anywhere; all writes auth-gated; cross-group hazard-report writes explicitly blocked; own-location-only writes enforced.** This is a sound ruleset. Deploy with `firebase deploy --only firestore:rules` from `infra/firebase/`.

## 9.5 What is verified vs not

**Verified:**
- Every collection path used by code is matched by a rule (audited path-by-path in `FULL_APP_AUDIT.md` H1 and re-checked here).
- Rules were the subject of a real Firestore permission-denied failure and were rewritten to fix it (H1).
- `firebase.json` emulator config: firestore 8080, auth 9099, UI enabled.

**NOT VERIFIED:**
- **Whether these rules are actually deployed to the live project.** `FULL_APP_AUDIT.md` records that `firebase login` was unavailable, so deployment was a manual step and its completion is not recorded anywhere in the repo. If rules are not deployed, hazard/SOS writes fail with `firestore/permission-denied` (this was the exact earlier failure).
- Rule enforcement through the emulator (emulator not run in the current environment).
- FCM push delivery.

## 9.6 Emulator
```bash
cd infra/firebase && firebase emulators:start --only firestore,auth
```
Available but not part of any recorded verification run.

---

# 10. Mobile Application

## 10.1 Actual navigation flow (verified from `RootStack.tsx` + `MainTabNavigator.tsx`)

```
app/index.js
  └─ App.tsx
       ├─ initStorage()   → 3 MMKV instances (sos_queue, hazard_queue, fl_data)
       ├─ initFirebase()  → FCM permission + onTokenRefresh → saveFcmToken
       ├─ SyncBootstrap  → if groupId: cold-start CRDT sync
       │                    (syncHazardReports → syncSosEvents → mergeSosOnSync)
       │                    then startSyncWorker(groupId) for offline→online
       └─ RootStack
            ├─ Login        (initialRouteName, header hidden)
            │     └─ signIn OK → navigation.replace('Groups')
            ├─ Groups       (header hidden)
            │     ├─ tap group row  → setGroupId(id) → navigate('MainApp', {groupId})
            │     ├─ FAB '+'       → CreateRideModal → onCreated(id) → navigate('MainApp')
            │     └─ join code     → GroupService.joinGroup (stays; list refreshes live)
            └─ MainApp { groupId }
                  └─ MainTabNavigator  (header hidden on all tabs)
                       ├─ 1 HOME    🏠  → screens/map/MapScreen
                       ├─ 2 STOPS   📍  → StopsScreen
                       ├─ 3 VOICE   🎙️  → VoiceScreen
                       ├─ 4 FAMILY  👪  → FamilyScreen
                       ├─ 5 ALERTS  ⚠️  → AlertsScreen
                       └─ 6 HISTORY 🏆  → HistoryScreen
```

Tab bar: background `#0d0d0dee`, height `56 + insets.bottom`, `paddingBottom: insets.bottom/2`, active tint `WeRideColors.primary` (`#FF5C00`), inactive `textSub`. Custom `tabBarIcon` translates up 2 px when focused; `tabBarLabel` is Space Mono 9 px / 700.

**Gaps:** no back navigation out of `MainApp`, no deep-link config in `RootStack`, no group-switch or leave-group UI, no sign-out. Every tab reads `groupId` from `appStore`, not from the route params.

## 10.2 Screen-by-screen

| Screen | Exists? | Real Data? | Backend Connected? | Main Features | Current State |
|---|---|---|---|---|---|
| `LoginScreen` (146 L) | Yes | Real (Firebase Auth) | Yes — `firebaseAuth` | email + password, error text, `ActivityIndicator`, WE/RIDE lockup | **IMPLEMENTED + CONNECTED.** Sign-in only (3 successful logins recorded on device). No signup/reset/signout. |
| `GroupListScreen` (190 L) | Yes | Real (Firestore) | Yes — `GroupService.myGroups` live snapshot | "MY RIDES" list with member counts, join-code row, empty state, `+` FAB | **IMPLEMENTED + CONNECTED.** Join + create + select all present. |
| `CreateRideModal` (273 L) | Yes | Real (Mapbox Geocoding) | Yes — `geocodeSearch`, `GroupService.createGroup` | start/destination/stop pickers, 400 ms debounce, ≥3 chars, results list, reorder/remove stops, writes `ride_plan` | **IMPLEMENTED + CONNECTED** (static). Typing flow on device recorded as **NOT OBSERVABLE** in `PHASE6_E2E.md` §B. |
| `MapScreen` (494 L) | Yes | Real | Yes — all four persons | Mapbox dark style, camera follow + `UserLocation`, TrackingService lifecycle, riders subscribe + seed, ride name header, ride plan load, `LivePill`, network banner, fuel banner, FAB column (nav/signal/SOS), `SignalMenu`, `SosModal`, `SosFab`, `ToastContainer`, `FlStatusOverlay`, overlays, `BottomSheet` + `RoutePanel`, hazard/SOS/rider info cards, Google Maps deep link | **IMPLEMENTED + CONNECTED**; rendered on emulator and physical device per Phase 6. |
| `RiderMarkerOverlay` + `RiderInfoCard` | Yes | Real | Yes — `ridersStore` ← socket | 1 Hz stale sweep, CircleLayer + initials, tap to select, speed/heading/accuracy/status, NIS in `__DEV__` only | **IMPLEMENTED + CONNECTED**; render observed on device. |
| `HazardOverlayMapLayer` + `HazardOverlayInfoCard` | Yes | Real | Yes — `subscribeToHazardClusters` | polygon fill by type, centroid symbol, MarkerView circles `24 + score·16`, report count, resolve/dismiss | **PARTIALLY CONNECTED.** `SymbolLayer` references `iconImage:'hazard-marker'` which is **never registered** with the map style → those symbols do not draw (MarkerViews do). `HazardOverlayInfoCard` destructures `onResolve` as `_onResolve` and calls `resolveHazard` directly, so MapScreen's toast-wrapped callback is dead code. |
| `SosOverlayMapLayer` + `SosOverlayInfoCards` | Yes | Real | Yes — `subscribeToSosEvents` | infinite pulse loop (reusing Animation values), red 32 px marker, lat/lng card, tap → Maps URL, "Cancel SOS" for sender | **PARTIALLY CONNECTED.** `resolvedEvents` is hardcoded `[]`, so the resolved rendering path, the 5-minute auto-hide, and the "Resolved" copy are **unreachable**. `MapScreen` renders these inside a `ScrollView`; the uncommitted `SosOverlay.tsx` change removes absolute positioning because an absolutely-positioned card landed in a zero-height strip and made Cancel unreachable. |
| `RouteOverlay` | Yes | Real | Yes — `RoutingClient` → `POST /route` | socket location intake with spoof/accuracy rejection, hazard subscription, 500 ms debounce, 100 m gate, GeoJSON line, start/stop/destination pins, avoid-hazards registry | **IMPLEMENTED + CONNECTED.** Verified on device. |
| `RoutePanel` (231 L) | Yes | Real | Yes — `routeStore`, `ridersStore`, `appStore`, `ridePlanStore`, `stopsStore` | collapsed 208 px: rider count, meta, avatar stack, 3 stat boxes, music player; expanded 380 px: safety bar, avoid-hazards toggle, "Open in Google Maps", turn-by-turn placeholder | **IMPLEMENTED + CONNECTED.** "17.3 km left" / "33 min eta" observed on device. |
| `StopsScreen` (100 L) | Yes | Mostly real | Partially | "02 — Route / Planned Stops", progress bar, `StopNode` timeline, real haversine distance from current location, tap-current → done | **IMPLEMENTED + CONNECTED**, with caveats: the progress bar fraction is `doneCount / stops.length`; `planVersion = stops.length + (destination ? 1 : 0)` misses edits that preserve the count (reorder/rename); a fallback `reset()` seeds a single `Destination` 🏁 stop. |
| `VoiceScreen` (210 L) | Yes | Real riders, real signaling | Yes — `VoxClient` + `/vox` | mic permission before `getUserMedia`, denied banner, 3-col avatar grid capped at 8, leader crown, `VoiceToolbar` (mute/leave), `VoxZone` 5 states, `N IN CALL` / `CONNECTING` / `OFFLINE` pill | **UI + permission + signaling CONNECTED; audio DEFERRED.** Speaking ring is driven by real `voice_active` signaling, not by audio. |
| `FamilyScreen` (137 L) | Yes | **MOCK** | No | "05 — Peace of mind", `FamilyToggle` (persisted only in Zustand), copy tracking link (`https://weride.app/track/${groupId}`), 3 hardcoded member cards | **UI ONLY / MOCK.** Members are hardcoded with a `TODO: source from the user's contacts`. The tracking link points at a domain with no backend behind it. |
| `AlertsScreen` (154 L) | Yes | Real | Yes — `submitHazardReport`, `triggerClustering`, `subscribeToHazardClusters` | "Live · shared by group / Road Alerts", `N ACTIVE` pill, 4 report chips, hazard cards with `X km ahead · Y min ago` from HLC, new-cluster pop | **PARTIALLY CONNECTED.** 3 of 4 chips map to `'other'`. Chip submit has a **silent early-return** (`if (!groupId || !userId) return;`) recorded as NOT OBSERVED on emulator (`PHASE6_E2E.md` §B, suspect `AlertsScreen.tsx:81`). |
| `HistoryScreen` (92 L) | Yes | Active ride only | Partially | "04 — Logbook", 3 stat boxes (`TOTAL KM` and `CITIES` are literal `"—"`), active-ride card or empty state | **UI ONLY.** No `rides/` collection exists in code. `HistoryCard` share button calls `Share.share` and shows "Card ready ✓" for 1800 ms. |
| `FlStatusOverlay` | Yes | Real (MMKV) | No (informational) | "Your ride data stays on your device" default; `FL round {id} done · {n} clients` if a round log exists | **UI ONLY / INFORMATIONAL.** Wrapped in try/catch. |

## 10.3 Stores (all Zustand)

| Store | Shape | Notes |
|---|---|---|
| `useAppStore` | `userId`, `groupId`, `rideStartedAt`, `familySharingEnabled`, `socketConnected`, `currentTab` | `socketConnected` and `currentTab` are **declared but never written** — live state lives in `ridersStore.connected`, tab state in React Navigation |
| `useRidersStore` | `riders: Map<riderId, {location, receivedAt, markerState}>`, `connected`, `subscribed`, `groupId`, `selectedRiderId` | **The canonical rider location state.** `subscribe()` emits `join-group`, wires `location:update`/`connect`/`disconnect`, re-joins on reconnect, and filters by `group_id` client-side as defence-in-depth. |
| `useRidePlanStore` | `start`, `destination`, `stops[]` (`{id,label,lat,lng,icon}`) | Write-only from `CreateRideModal`; read by `MapScreen`, `RoutePanel` |
| `useStopsStore` | `stops[]` with `status: done\|current\|upcoming` | `syncFromPlan()` derives from `ridePlanStore` and appends the final destination stop |
| `useToastStore` | `toasts[]` with `success\|error\|warn` | 2600 ms auto-dismiss |
| `useRouteStore` (module-owned) | `route`, `avoidHazardTypes`, `isLoading`, `currentLocation`, `lastValidLocation`, `activeClusters` | Lives in `modules/routing-eta/src/client/routeStore.ts`, consumed by 4 screens + 2 overlays |

## 10.4 Services
| Service | Real behaviour |
|---|---|
| `socketService` | `getLocationSocket()` lazy singleton on `SOCKET_URL \|\| 'http://10.0.2.2:3000'`, `transports:['websocket']`, `autoConnect:false` + explicit `connect()`. `getVoxSocket()` on `${URL}/vox`. `sendSignal()` **exported but unused**; `disconnectSockets()` **exported but never called**. Doc comment says the default is `localhost:3000` — **stale; the code uses `10.0.2.2:3000`.** |
| `firebaseService` | `firebaseAuth()`, `firebaseFirestore()`, `firebaseMessaging()` singletons. `initFirebase()` → `requestPermission()` + `onTokenRefresh` → `saveFcmToken`. `saveFcmToken(uid, token?)` → merge-write `users/{uid}.fcm_token`, no-ops without a token. |
| `localStorage` | `initStorage()` creates 3 MMKV instances: `sos_queue`, `hazard_queue`, `fl_data`. Getters throw if called before `initStorage()`. |
| `hooks/useSocketStatus` | Returns `'connected'\|'reconnecting'\|'offline'`. **Never imported by any screen** (MapScreen uses `ridersStore.connected`). Dead code. |

## 10.5 Components (28) and what is real vs placeholder
**Real & connected:** `BottomSheet` (PanResponder, collapsed 208 / expanded 380, velocity > 0.6 or midpoint), `CreateRideModal`, `SosModal`, `SosFab` (2000 ms hold, Animated ring, disabled while active), `Fab`, `SignalMenu` (`SIGNAL_OPTIONS` = ⏳ Wait for me / 🛑 Pull over / ✅ All good / ⛽ Need fuel; 180 ms animation; always toasts), `Toast`/`ToastContainer` (spring entry, 2600 ms), `LivePill` (live/green/gold/grey, manual 1200 ms dot pulse — hand-rolled because the RN jest mock is incomplete), `NetworkBanner` (lost = gold sticky; recovered = green auto-dismiss 2500 ms + ✕), `NavHint`, `RoutePanel`, `ScreenHeader`, `StopNode` (status pill text always present — a11y), `Progressbar`, `StatBox`, `AvatarStack` (22 px, −7 px overlap, `+N` overflow), `AlertCard` (`isNew` pop), `HazardChip`, `StatusBadge` (label text always present), `FamilyToggle` (`accessibilityRole="switch"`), `VoiceAvatar`, `VoiceToolbar`, `VoxZone` (5 states), `HistoryCard` (`Share.share`).

**Placeholder / mock / dead:**
- `MusicPlayer` — hardcoded "Kesariya — Arijit Singh" / "Spotify · connected". **No Spotify integration** (stated in-file). Prev/next are no-ops; play/pause toggles local state. Duck state shows "🔉 Volume lowered — {reason}" driven by the real `sosActive` flag.
- `FuelBanner` — gold, 400 ms slide, dismissible. Shown only when `route.distance_km > 50`, and names the first non-`done` stop — but `useStopsStore.getState()` is read **during render**, so it is not reactive to stop changes.
- `FamilyMemberCard` — hardcoded members.
- `NavFab` — **dead code, imported nowhere.**

---

# 11. UI Demo → Real Application Mapping

The demo (`WeRide_DEMO (1).html`) is a 1,277-line single-file prototype: a 360×740 phone shell with a 6-tab bottom bar and 6 screens (`screen-map`, `screen-stops`, `screen-voice`, `screen-history`, `screen-family`, `screen-alerts`). **It is a visual reference only — it has no backend, no contracts, and no real data.** `docs/IMPLEMENTATION/PHASE4_UIUX.md` states the goal as "we have to create exactly same as this only", and 7 fonts + all P1 deltas were implemented to match it. Most demo-specific behaviours (animated riders along an SVG path, random speaker rotation, auto-hiding banners, simulated signal loss) are **animations in the prototype** and have no backend equivalent.

## 11.1 HOME / MAP

| Demo UI | Intended Function | Actual Existing Component | Existing Data/Service | Integration Needed | Status |
|---|---|---|---|---|---|
| Header "Ride Overview / Lonavala Loop" + LIVE pill | Ride name + live connectivity | `MapScreen` header + `LivePill` | `GroupService.getGroup(groupId).name`; `ridersStore.connected` | None — already connected. Falls back to `groupId.slice(0,8)` | **CONNECTED** (render observed on device) |
| SVG map with orange route path | Route polyline | `RouteOverlay` → GeoJSON LineString on Mapbox | `routeStore.route.path_points`, `recalculated_at_hlc` | None — already connected | **CONNECTED** (road route verified on device) |
| White start dot / orange end dot | Start / destination pins | `RouteOverlay` `PointAnnotation`s (🟢 / stop icons / 🏁) | `ridePlanStore` | None | **CONNECTED** |
| `#stopMarkers` (26 px pins ☕⛽🍽️🏁) | Stop markers on the map | `RouteOverlay` `PointAnnotation`s | `ridePlanStore.stops` | **Mapbox images not registered** — pins render as default annotations; emoji icons are the stop `icon` strings from `CreateRideModal` | **PARTIALLY CONNECTED** |
| `#riderLayer` (8 animated riders with distinct colours) | Live rider markers | `RiderMarkerOverlay` CircleLayer + SymbolLayer initials | `ridersStore.riders` ← socket `location:update` | **No per-rider stable colour.** The app colours riders by *state* (GREEN/RED/GREY) as the spec requires; `WeRideColors.riderColor(index)` exists (6 colours, with hardcoded person-name comments) but is only used by `AvatarStack`. Demo's per-name colours vs app's per-state colours is a **deliberate design divergence**, not a gap. | **CONNECTED, DIFFERENT SEMANTICS** |
| Rider movement animation along the path | Smooth marker motion | Real GPS-derived positions at 1 Hz | socket stream | None | **CONNECTED** (real motion, no tweening) |
| `rider-popup`: speed, "km from leader", status `Leading the convoy` / `On pace` / `Falling behind` | Tap-a-rider detail card | `RiderInfoCard` | rider `speed_mps` (→ km/h), `heading_deg` (+8-point compass), `accuracy_m`, `markerState` via `StatusBadge`, `nis_score` (`__DEV__` only) | **Distance-from-leader and the 3 convoy statuses have NO backend.** Leader = `ridersStore` member index 0 in `VoiceScreen` only; there is no leader election or leader-position concept in tracking. Do not fake this — either derive it client-side from `ridersStore` (documented as derived, not authoritative) or omit. | **PARTIAL — statuses have no data source** |
| Crown 👑 on the leader | Leader designation | `VoiceAvatar` crown (index 0) | array index, **not a real role** | Same as above | **PARTIAL — index-based, not semantic** |
| Live/stale status (green / grey + 📡 + "last synced Ns") | Marker staleness | `getMarkerState` GREEN/RED/GREY, 1 Hz stale sweep, `RiderInfoCard` `StatusBadge` | HLC timestamp + `receivedAt` | None — **genuinely implemented and connected.** | **CONNECTED** |
| Network banner ("Maaz lost connection. Still tracked from last known location." + auto-recovery) | Lost/recovered connectivity banner | `NetworkBanner` + MapScreen transition logic (`prevConnectedRef`) | `ridersStore.connected` | None — real socket connect/disconnect transitions | **CONNECTED** |
| Fuel banner ("Next pump 62 km — Khandala") | Fuel-stop reminder | `FuelBanner` | `route.distance_km > 50` + first non-`done` stop from `stopsStore` | Reads `useStopsStore.getState()` during render → **not reactive**. Re-trigger on stop changes if you want it to stay accurate. | **PARTIAL — non-reactive source** |
| 🧭 FAB → real Google Maps turn-by-turn | Navigation handoff | `Fab` + `MapScreen.openGoogleMaps()` | `routeStore.lastValidLocation` → last `path_points` entry → `googleMapsDeepLink` | None — **real deep link.** Toasts "No route destination yet" when no route | **CONNECTED** |
| 💬 FAB → signal menu (4 options → toast + speech bubble 2.4 s) | Quick group signals | `SignalMenu` with the same 4 labels | emits `signal:send` | **The server has no `signal:send` handler.** Nothing is delivered to peers. The demo's "speech bubble on the sender marker" has no receiver-side implementation. | **UI ONLY — emit-only, no delivery** |
| SOS FAB (red) → modal "Send SOS to group? … all 8 riders" | SOS with confirmation | `SosFab` (2 s hold) + `SosModal` | `triggerSos` → OR-Set → Firestore → Cloud Function → FCM | Modal copy says "all 8 riders" — derive the real count from `ridersStore`/`groups.member_ids`. "Speed and last known point" are **not** in `sos_event`. | **CONNECTED** (FCM delivery NOT VERIFIED) |
| SOS pulse + music duck + toasts | Post-SOS feedback | `SosOverlayMapLayer` infinite pulse; `RoutePanel` `duckReason = "SOS active"` → `MusicPlayer` duck state; toasts | `routeStore`/local `sosActive` state | None | **CONNECTED** |
| `nav-hint` bar | Guidance text | `NavHint` | static | None | **CONNECTED** |
| Bottom sheet top row "8 riders · Convoy synced" + avatar stack | Convoy summary | `RoutePanel` collapsed | `ridersStore.riders.size`, `AvatarStack` | None | **CONNECTED** |
| "Pune → Lonavala · started 38 min ago" | Route meta | `RoutePanel` meta | `ridePlanStore` labels + `appStore.rideStartedAt` | None — `rideStartedAt` is set when a group is selected, not when the ride actually began | **CONNECTED (approximate)** |
| Stat row: `14.2 km left` / `22 min eta` / `☕ Chai Pt next stop` | Route stats | `RoutePanel` 3 `StatBox`es | `route.distance_km`, `route.eta_minutes`, `stopsStore` current stop | None — **real values verified on device** | **CONNECTED** |
| Music bar (Kesariya, ⏮⏸⏭, duck) | Music widget | `MusicPlayer` inside the collapsed sheet | none | **Hardcoded track. No Spotify/Apple Music.** Prev/next are no-ops. Keep it labelled as a placeholder. | **UI ONLY / MOCK** |
| Toast system (red/green, 2600 ms) | Feedback | `Toast` + `ToastContainer` (`top={90}`, zIndex 60) | `toastStore.push(message, variant)` | None | **CONNECTED** |
| `signal-menu` inline panel | Quick signals | `SignalMenu` | see above | Delivery is missing | **UI ONLY** |

## 11.2 STOPS

| Demo UI | Intended Function | Actual Existing Component | Existing Data/Service | Integration Needed | Status |
|---|---|---|---|---|---|
| Eyebrow `02—Route`, title "Planned Stops" | Header | `ScreenHeader` | — | None | **CONNECTED** |
| `progress-track` 30% | Trip progress | `Progressbar` = `doneCount / stops.length` | `stopsStore` | None — this is **stop completion**, not distance progress | **CONNECTED** |
| Timeline nodes (30 px: done ✓ green, current orange glow, upcoming grey) + 2 px line | Stop timeline | `StopNode` ×N | `stopsStore.stops[].status` | None | **CONNECTED** |
| Tags `✓Reached` / `Up next` / `Upcoming` | Status text | `StopNode` status pill (text always present, a11y) | `stopsStore` | None | **CONNECTED** |
| Tap current node → marks done + toast | Advance stops | `StopsScreen` tap handler → `markCurrentDone()` + toast | `stopsStore` | None | **CONNECTED** |
| Demo hardcoded stops (Chai Khopoli 12 km, Fuel Khandala 19 km, Lunch Dhaba 27 km, Finish 34 km) | Demo content | Real stops come from the ride plan | `ridePlanStore.stops` (geocoded, real coordinates) | Stops are created in `CreateRideModal` and stored in `groups/{gid}.ride_plan`. The demo's 4 fixed stops have no equivalent. | **N/A — real data replaces demo data** |

## 11.3 VOICE

| Demo UI | Intended Function | Actual Existing Component | Existing Data/Service | Integration Needed | Status |
|---|---|---|---|---|---|
| Eyebrow `03—Intercom`, title "Group Voice" | Header | `ScreenHeader` | — | None | **CONNECTED** |
| `8 IN CALL` green pill | Call state | `LivePill` — green `N IN CALL` / gold `CONNECTING` / grey `OFFLINE` | `ridersStore` keys (capped at 8), `VoxClient.start()` success/failure | None | **CONNECTED** (signaling only) |
| 3-column grid of 54 px avatars with pulsing ring, leader crown | Who is speaking | `VoiceAvatar` ×N in a 3-col grid; ring pulse loop (scale 1→1.28, opacity 0.9→0, 1000 ms) | `ridersStore` participants; `speakingId` from real `voice_active` socket events | **Ring is driven by remote signaling, not by local audio.** Participants come from the rider store, so it reflects riders present in the location stream, not confirmed voice peers. | **CONNECTED (signaling)** |
| `🎙️` VOX core 56 px + label `CHANNEL OPEN · AUTO-VOICE` / `YOU ARE SPEAKING…` / `MUTED` | VOX state | `VoxZone` (5 `VoxState`s: disconnected, connecting, muted, speaking, idle) | derived from connection + `speakingId === userId` | The "auto-voice" claim implies VAD. `Vad` exists but **is not connected to any audio source** — `VoiceScreen` broadcasts on mute-toggle/hold gestures only. **Either wire `Vad` to `VoxClient`'s stream or change the copy so it does not claim auto-voice.** | **PARTIAL — label overstates behaviour** |
| Random speaker rotation every 2.6 s | Simulated activity | — | — | Prototype animation with no data source. Do not replicate. | **DEMO-ONLY — do not implement** |
| Toolbar 🔊 / 📵 (mute, leave) | Mute + leave | `VoiceToolbar` | `VoxClient.setVoiceActive` / `VoxClient.stop()` | None | **CONNECTED** |
| "8 riders" participant cap | Mesh cap | `MAX_PEERS = 8`; `VoiceScreen` caps the grid | `ridersStore` | `_createPeer()` (which enforces the cap) is never called, so the cap is currently enforced only in the UI grid | **PARTIAL** |

## 11.4 FAMILY

| Demo UI | Intended Function | Actual Existing Component | Existing Data/Service | Integration Needed | Status |
|---|---|---|---|---|---|
| Eyebrow `05—Peace of mind`, `SHARING` green pill | Sharing state | `ScreenHeader` + `LivePill` | `appStore.familySharingEnabled` | None | **CONNECTED (Zustand only)** |
| Toggle card 42×24 switch + dynamic copy | Enable/disable sharing | `FamilyToggle` (animated, a11y `switch`) | `appStore.setFamilySharingEnabled` | **Local state only — nothing is written to Firestore and nothing reaches a family member.** Persisting it would need a new field on `users/{uid}` (allowed by the rules: `write: request.auth.uid == userId`). | **UI ONLY** |
| `🔗 Live tracking link` + "Works even if they don't have WeRide" + Copy link → "Copied ✓" | Shareable public tracking link | `FamilyScreen` copy row + `@react-native-clipboard/clipboard` | `https://weride.app/track/${groupId ?? 'unknown'}` | **There is no backend behind this URL, no public route, and no deep-link config in `RootStack`.** Opening it will not work. Either build the public view + deep link, or clearly label the link as inactive. | **UI ONLY / MOCK** |
| "Watching this ride" member cards (Mom, Dad, Hritika) with `Notified` / `Watching live` | Loved-ones view of your ride | `FamilyMemberCard` ×3 | **Hardcoded demo data** (`TODO: source from the user's contacts`) | Requires (a) a contacts source and (b) a mechanism to share `verified_location` with non-members. The current socket fan-out is room-based on `group_id`; Firestore rules only allow reads by authenticated users in `groups/{gid}/reports`, and `locations` is readable by any authenticated user but written only by the rider. **A real family view is new functionality — out of integration scope.** | **UI ONLY / MOCK** |

## 11.5 ALERTS

| Demo UI | Intended Function | Actual Existing Component | Existing Data/Service | Integration Needed | Status |
|---|---|---|---|---|---|
| Eyebrow `Live · shared by group`, title "Road Alerts" | Header | `ScreenHeader` | — | None | **CONNECTED** |
| `3 ACTIVE` red pill | Active hazard count | `LivePill` with `${activeCount} ACTIVE` | `subscribeToHazardClusters` filtered to `status==='active'` | None | **CONNECTED** |
| 4 chips 🕳️ Pothole / 🐄 Animal / 👮 Checkpoint / 🌧️ Rain | Report a hazard | `HazardChip` ×4 | `submitHazardReport` → `groups/{gid}/reports` → `triggerClustering` → `hazards/` | **3 of 4 chips map to `'other'`** because the contract has only 5 types. Adding `animal`/`rain` would be a **contract change requiring all-4 review**. Until then, keep the honest 5 types. | **PARTIALLY CONNECTED** |
| Alert cards (type + who + `3.2 km · 2 min ago`) | Group hazard feed | `AlertCard` | `hazard_cluster` fields + haversine distance + HLC-derived time-ago | **"by Piyush" (reporter identity) is not available** — `hazard_cluster` has no reporter field, and `hazard_report` is never joined. Show the cluster instead, or do not show a name. | **PARTIAL — reporter identity has no data source** |
| Tap chip → prepend "by You just now" + toast | Immediate feedback | `AlertsScreen.submitReport` + toast | `{queued}` distinguishes "Hazard reported" from "Hazard queued — will sync when online" | **There is a silent early-return** when `!groupId || !userId` — recorded as NOT OBSERVED on emulator. Add a visible fallback rather than a bare `return`. | **PARTIALLY CONNECTED** |

## 11.6 HISTORY

| Demo UI | Intended Function | Actual Existing Component | Existing Data/Service | Integration Needed | Status |
|---|---|---|---|---|---|
| Eyebrow `04—Logbook`, title "Ride History" | Header | `ScreenHeader` | — | None | **CONNECTED** |
| Stats `1,240 km / 18 rides / 9 cities` | Lifetime aggregates | `HistoryScreen` 3 boxes | **`TOTAL KM` and `CITIES` are literal `"—"`**; `RIDES` is `1` or `0` from `route != null` | **No `rides/` collection exists in code.** The spec §7 lists it; rules do not cover it. Aggregate stats are **new functionality — out of integration scope.** Keep the em-dashes; they are honest. | **UI ONLY — no backend** |
| Active ride card (name, "In progress · today", orange path, `14.2 km / 22 min`) | Current ride | `HistoryCard` (`active`) | `groupId.slice(0,8)`, `route.distance_km`, `route.eta_minutes`, `riders.size` | Use `GroupService.getGroup` name if available instead of the ID prefix | **PARTIALLY CONNECTED** (name only) |
| Past ride cards + grey path + `Share ride card 📤` | Historical rides | `HistoryCard` (generic) | none | **No data source.** `Share.share` works but shares fabricated content. Keep the share button wired to real content only, or hide it. | **UI ONLY / MOCK** |
| Orange vs grey route line in the card | Active vs past visual | `HistoryCard` CSS-path placeholder | none | If real history is ever added, this should be a real thumbnail of `path_points`. | **UI ONLY** |

## 11.7 Cross-cutting demo elements

| Demo UI | Intended Function | Actual Existing Component | Existing Data/Service | Integration Needed | Status |
|---|---|---|---|---|---|
| 6-tab bar with emoji icons + labels, active = orange + raised 2 px | Bottom navigation | `MainTabNavigator` `tabBarIcon`/`tabBarLabel` | React Navigation state | None — **already matches the demo** | **CONNECTED** |
| Dark phone shell + notch + status bar | Device chrome | Native RN shell | OS | Not applicable — prototype chrome | **N/A** |
| "Your ride data stays on your device" privacy line | FL transparency | `FlStatusOverlay` | `FlRoundLogger.getFlData()` | Purely informational; keep the copy as-is. **Do not claim an active FL round unless `latestRound()` returns one.** | **CONNECTED (informational)** |
| Mapbox road network, stop pins, rider bubbles | Live map | `MapScreen` + `@rnmapbox/maps` | real | The demo uses an SVG. The app uses real Mapbox tiles, which requires `MAPBOX_TOKEN` configured in `app/.env`. | **CONNECTED (config-gated)** |

---

# 12. UI Design System From Demo

**Two things must be kept separate here:** the *visual design reference* (this section, extracted from `WeRide_DEMO (1).html`) and the *actual implemented behaviour* (`app/src/theme/theme.ts`, which already implements these tokens).

## 12.1 Verified from the demo

The demo imports exactly three families from Google Fonts (line 8):
`Bebas Neue`, `Inter` (300/400/500/600/700), `Space Mono` (400/700).
**All three claims in the brief are confirmed.** The three fonts are bundled in the repo (7 TTFs, since Inter is instanced into 4 weights) and registered on both platforms via `react-native.config.js`, Android assets, and iOS `UIAppFonts`.

## 12.2 `:root` tokens in the demo

| Token | Hex | Role |
|---|---|---|
| `--orange` | `#FF5C00` | Primary accent: active tab, route line, badges, SOS-adjacent highlights |
| `--orange-dim` | `#ff5c0022` | Orange at ~8% opacity — badge backgrounds, tinted buttons |
| `--dark` | `#0A0A0A` | Page background |
| `--dark2` | `#111111` | Screen / card inner background |
| `--dark3` | `#1A1A1A` | Card, stat-box, button fill |
| `--muted` | `#333333` | Sheet handle, muted borders |
| `--border` | `#2A2A2A` | All card borders, dividers, input borders |
| `--text` | `#F0F0F0` | Primary body text |
| `--text-sub` | `#888888` | Secondary text |
| `--white` | `#FFFFFF` | Speech bubbles, ride names, avatar borders |
| `--green` | `#22C55E` | Live pills, "safe", done stops, VOX ring active |
| `--green-dim` | `#22c55e18` | Green at ~10% opacity |
| `--red` | `#FF3B3B` | SOS button, SOS modal, stale / SOS pulse |
| `--red-dim` | `#ff3b3b1f` | Red at ~12% opacity |
| `--blue` | `#3B82F6` | Navigation FAB, "watching" status |
| `--gold` | `#FBBF24` | Fuel banner, weak resilience |
| `--pink` | `#EC4899` | Rider colour |
| `--purple` | `#A855F7` | Rider colour |
| `--teal` | `#14B8A6` | Rider colour |

`app/src/theme/theme.ts` reproduces every one of these **exactly**, plus semantic aliases (`riderVerified/riderFlagged/riderStale`, `hazardPothole/OilSpill/Accident/Debris/Other/Resolved`, `safetyGood/Caution/Poor`, `voxActive/voxIdle`, `background`, `surface`, `error`, `onPrimary`). Legacy green (`#1B4332`, `#2D6A4F`, `#40916C`) was removed per the design spec. **The theme file is already the source of truth — do not hardcode hexes in new UI.**

## 12.3 Typography in the demo

| Role | Family | Size | Weight |
|---|---|---|---|
| Page-level display | Bebas Neue | 38 px | 400 |
| Screen title `.scr-title` | Bebas Neue | 24 px | — |
| Modal heading | Bebas Neue | 22 px | — |
| History stat `.hv` | Bebas Neue | 22 px | — |
| Stat box `.sv` | Bebas Neue | 19 px | — |
| Next-stop stat (exception) | Inter | 12 px | 700 |
| Body | Inter | 13 px | 400 |
| Modal button | Inter | 12.5 px | 700 |
| Caption / banner | Inter | 10 px | 400 |
| Tab label / hint | Inter | 9 px | 400 |
| `.scr-eyebrow` | Space Mono | 9 px | 400, letter-spacing 0.1em, uppercase |
| Pill / badge | Space Mono | 10 px | 700 |
| Avatar initials | Space Mono | 8 px | 700 |
| Micro badge | Space Mono | 7.5 px | 700 |

`theme.ts` `WeRideFonts` uses **PostScript names** (`BebasNeue-Regular`, `Inter-Regular/Medium/SemiBold/Bold`, `SpaceMono-Regular/Bold`) because that is the only string form that resolves on both iOS (`UIAppFonts`) and Android (asset filename). Add weight tokens rather than renaming.

Also present: `WeRideSpacing` (xs 4 → xxxl 36) and `WeRideRadius` (sm 6, md 8, lg 10, xl 12, xxl 14, xxxl 18, pill 99).

## 12.4 Component patterns in the demo (all already implemented in `app/src/components/`)

| Pattern | Demo spec | App implementation |
|---|---|---|
| Tab bar | `#0d0d0dee` bg, 1 px `#2A2A2A` border, active `#FF5C00` translateY(−2px), Space Mono 9 px | `MainTabNavigator` — matches |
| LIVE pill | Green with pulsing dot | `LivePill` variants live/green/gold/grey, 1200 ms looping dot (hand-rolled) |
| Toast | Red/green, 2600 ms | `Toast`/`ToastContainer` — matches |
| Modal | 18 px radius, 22 px heading | `SosModal`, `CreateRideModal` |
| Alert card | 12 px radius | `AlertCard` — matches |
| Stop node | 30 px, glow on current | `StopNode` — matches |
| Voice avatar | 54 px with ring pulse | `VoiceAvatar` — matches |
| Music bar | 12 px radius | `MusicPlayer` — matches |
| Family card / history card | 14 px radius | `FamilyMemberCard`, `HistoryCard` — matches |
| Share button | orange-dim | `HistoryCard` share — matches |
| Switch | 42×24 | `FamilyToggle` — matches |
| FAB | 46 px | `Fab` — matches |
| Rider markers | Coloured circles | `RiderMarkerOverlay` — colours by **state**, not by person (deliberate divergence) |
| Map overlays | route path + dashed white overlay + stop pins | `RouteOverlay` LineString + `PointAnnotation`s; **no dashed white overlay** |
| Hazard markers | Type-coloured | `HazardOverlay` — matches; centroid `SymbolLayer` icon not registered |

## 12.5 Visual design reference vs actual implemented behaviour

| Aspect | Demo (visual reference) | App (actual behaviour) |
|---|---|---|
| Theme | Dark + orange | **Same** — implemented |
| Fonts | Bebas Neue / Inter / Space Mono | **Same** — implemented and bundled |
| 6 tabs | HOME STOPS VOICE FAMILY ALERTS HISTORY | **Same** — implemented in that order |
| Riders | 8 named riders with fixed colours | **Real riders from `ridersStore`**, coloured by state; count varies |
| Auto-voice | Random speaker every 2.6 s | **No auto-voice.** Signaling-driven ring only; VAD unwired |
| Connection loss | Auto-triggered at 14 s, tap LIVE to replay | **Real** socket transitions; the scripted auto-trigger/replay is prototype-only |
| Fuel banner | Auto-shows at 900 ms | **Rule-based** on `distance_km > 50` |
| Route stats | `14.2 km / 22 min` | **Real** values from `route_response` (e.g. 17.3 km / 33 min observed) |
| Music | "Spotify · connected" | **Labelled placeholder** — no Spotify |
| Family | 3 named watchers, live | **Hardcoded demo data** |
| History | 1,240 km / 18 / 9 and past rides | **`—` / 1 / `—` and only the active ride** |
| Hazards | "by Piyush", "by You just now" | **No reporter identity available** |
| SOS | Pulse + duck + toasts | **Implemented** (pulse + duck + toast) |

---

# 13. Screen-by-Screen Integration Requirements

Purpose: connect the UI to the **existing** system. **Do not create new backend functionality to satisfy the UI.**

## 13.1 HOME / Map
| Question | Answer |
|---|---|
| Existing data | `ridersStore.riders` (peers), `routeStore.route/currentLocation/lastValidLocation/activeClusters`, `appStore.groupId/rideStartedAt`, `GroupService.getGroup().name`, `stopsStore`, `toastStore` |
| Existing store/service | `ridersStore`, `routeStore`, `ridePlanStore`, `stopsStore`, `toastStore`; `socketService.getLocationSocket()` |
| API/socket | socket `join-group` + `location:update`; REST `POST {ROUTING_URL}/route` |
| State to display | rider count (`ridersStore.riders.size`), connectivity (`ridersStore.connected`), route line (`route.path_points`), distance/ETA (`route.distance_km`, `route.eta_minutes`), safety (`route.safety_score`), next stop (`stopsStore` current), SOS active (`MapScreen` local `sosActive`) |
| Actions that trigger real functionality | nav FAB → `googleMapsDeepLink`; signal chip → emits `signal:send` (**no server receiver**); SOS 2 s hold → `SosModal` → `triggerSos`; avoid-hazards toggle → `registerToggleAvoidHazards` → recalculation; rider tap → `selectRider`; hazard resolve → `resolveHazard`; SOS cancel → `resolveSos` |
| Currently unavailable | signal delivery, hazard "reporter" identity, real fuel-stop detection, real music, a leader/convoy-status concept, the dashed white route overlay |
| Should remain mocked | music track/artist; anything implying a rider is "Leading the convoy" — unless you derive it explicitly from `ridersStore` and label it as derived |

## 13.2 STOPS
| Question | Answer |
|---|---|
| Existing data | `stopsStore.stops` (`done`/`current`/`upcoming`, `lat`/`lng`/`icon`), `ridePlanStore`, `routeStore.currentLocation` |
| Existing store/service | `useStopsStore`, `useRidePlanStore`; `haversineMeters` from `app/src/utils/geoUtils` |
| API/socket | none — local state; `syncFromPlan()` re-derives from the Firestore ride plan |
| State to display | stop list with status, per-stop distance from current location, progress fraction |
| Actions | tap current stop → `markCurrentDone()` + toast |
| Currently unavailable | persisted stop completion (in-memory only — `stopsStore` is not written anywhere), distance-based progress |
| Should remain mocked | nothing; all data is real except persistence |

## 13.3 VOICE
| Question | Answer |
|---|---|
| Existing data | `ridersStore` keys (participants), `speakingId` (from `voice_active`), `VoxClient` connection state |
| Existing store/service | `VoxClient`, `requestMicPermission`, `getVoxSocket()`, `useRidersStore` |
| API/socket | `/vox` namespace: `join`, `voice_active` (and `sdp`/`ice` relays, unused) |
| State to display | participant grid (cap 8), who is speaking, connection status |
| Actions | mute/unmute → `setVoiceActive`; leave → `VoxClient.stop()` |
| Currently unavailable | **real audio (DEFERRED)**, peer discovery, TURN, VAD-driven auto-voice, roster from the `/vox` room (the grid is built from the location store, not from signaling membership) |
| Should remain mocked | **nothing** — but the "CHANNEL OPEN · AUTO-VOICE" copy must be corrected or `Vad` must be wired, otherwise the UI overstates what happens |

## 13.4 FAMILY
| Question | Answer |
|---|---|
| Existing data | `appStore.familySharingEnabled` **only** |
| Existing store/service | `useAppStore`, `@react-native-clipboard/clipboard` |
| API/socket | none |
| State to display | sharing on/off |
| Actions | toggle switch; copy link to clipboard |
| Currently unavailable | family member list, live watching status, a working public tracking URL, deep-link handling for `weride.app/track/...`, any persistence of the toggle |
| Should remain mocked | **the entire member list and the link**. These are the two clearly-labelled placeholders. Do not present them as live |

## 13.5 ALERTS
| Question | Answer |
|---|---|
| Existing data | `subscribeToHazardClusters(groupId)` → `hazard_cluster[]` with `centroid_lat/lng`, `hazard_type`, `report_count`, `hazard_score`, `created_at_hlc`, `status` |
| Existing store/service | `hazardService` (`submitHazardReport`, `triggerClustering`, `resolveHazard`, `subscribeToHazardClusters`), `toastStore` |
| API/socket | Firestore only (offline queue handles the offline case) |
| State to display | active count, per-cluster cards with distance (`haversineMeters` from current location) and time-ago (parse the HLC physical component) |
| Actions | chip tap → `submitHazardReport` + `triggerClustering`; card resolve → `resolveHazard` |
| Currently unavailable | hazard types beyond the 5 in the contract; reporter identity; hazard push notifications |
| Should remain mocked | nothing. **Do not fabricate "by <name>"** — `hazard_cluster` has no reporter field |

## 13.6 HISTORY
| Question | Answer |
|---|---|
| Existing data | `routeStore.route`, `ridersStore.riders.size`, `appStore.groupId` — that is all |
| Existing store/service | `useRouteStore`, `useRidersStore` |
| API/socket | none |
| State to display | active ride only |
| Actions | `Share.share` for the card |
| Currently unavailable | the `rides/` collection, lifetime aggregates, past rides |
| Should remain mocked | **aggregate stats and past-ride cards.** The em-dashes are deliberate and documented in-file. Keep them |

## 13.7 Group list / Create ride / Login
| Question | Answer |
|---|---|
| Existing data | Firebase Auth user; `GroupService.myGroups` snapshot; `ride_plan` from `groups/{gid}` |
| Existing store/service | `useAppStore` (`userId`, `groupId`, `rideStartedAt`), `firebaseAuth` |
| API/socket | Firestore only |
| State to display | group name + member count; ride plan start/destination/stops |
| Actions | sign in; create group (with geocoded plan); join by code; select group |
| Currently unavailable | signup, sign-out, session auto-restore, invite link sharing, group leave/switch |
| Should remain mocked | nothing |

---

# 14. Current Functional Status Matrix

`Code Exists` = source file present. `UI Exists` = rendered by the app. `Backend Exists` = a real service path. `Runtime Verified` = **only** where there is explicit runtime evidence (a test run I performed, or a documented on-device/server check). Unit tests alone are **not** counted as runtime verification of the full feature.

| Feature | Owner | Code Exists | UI Exists | Backend Exists | Runtime Verified | Status | Notes |
|---|---|---|---|---|---|---|---|
| Login (email/password) | app | Y | Y | Y (Firebase Auth) | **Y** — 3 logins recorded on device (`PHASE6_E2E.md`); login screen confirmed in a UIAutomator dump | **IMPLEMENTED + CONNECTED** | No signup, no sign-out, no session auto-restore |
| Group / ride list | C | Y | Y | Y (`groups/` snapshot) | **Y** — "MY RIDES ×5 rides" observed on device | **IMPLEMENTED + CONNECTED** | — |
| Create group + ride plan | C | Y | Y | Y (`groups/{gid}` set with `ride_plan`) | **Partial** — the ride plan was created and loaded on device; the modal typing flow was recorded **NOT OBSERVABLE** | **IMPLEMENTED + CONNECTED** | Geocoding via Mapbox v5 |
| Join group by code | C | Y | Y | Y (arrayUnion update) | **Partial** — Firestore REST reads confirmed 5 rides for the user | **IMPLEMENTED + CONNECTED** | Rules restrict update to join-or-member |
| Live tracking (own position) | A | Y | Y (map camera + user dot) | Y (socket + Firestore) | **Y** — `location:update` stream delivered and accepted (`PHASE6_E2E.md` §A) | **IMPLEMENTED + CONNECTED** | — |
| EKF filtering | A | Y | Indirect (smoothed markers) | N/A (on-device) | **Partial** — 114/114 unit tests during this inspection; on-device filter quality NOT VERIFIED | **IMPLEMENTED + CONNECTED** | — |
| Anti-spoofing / NIS | A | Y | Y (red marker, NIS in `__DEV__` card) | N/A (on-device) | **Partial** — unit tested including χ²(2) sampling; **on-device spoof injection NOT OBSERVED** | **IMPLEMENTED BUT PARTIALLY CONNECTED** | Flag → red marker is wired; triggering it on a real device is unverified |
| Own-location persistence | A | Y | Indirect | Y (`groups/{gid}/locations/{rid}`) | **Partial** — `fetchGroupLastKnown` seeding exercised in tests; on-device late-join seeding NOT OBSERVED | **IMPLEMENTED + CONNECTED** | Throttled 5 s |
| Rider markers | A | Y | Y (CircleLayer + initials) | Y (socket room fan-out) | **Y** — riders 0 → 1 with marker observed on device; server fan-out 7/7 live | **IMPLEMENTED + CONNECTED** | Colours by state, not by person |
| Peer tracking (other riders) | A | Y | Y | Y | **Y** — live socket fan-out verified; on-device peer marker observed | **IMPLEMENTED + CONNECTED** | `join-group` has no auth check |
| Stale location handling | A | Y | Y (GREY marker, `StatusBadge`) | Y (HLC timestamps) | **Partial** — 1 Hz sweep + `getMarkerState` unit tested; 11 s-old → GREY has a rendering test | **IMPLEMENTED + CONNECTED** | Threshold 10,000 ms |
| Hazard reporting | B | Y | Y (4 chips) | Y (`groups/{gid}/reports`) | **Partial** — submit+persist+offline+sync passed on a physical device earlier; **NOT OBSERVED on emulator** (silent early return) | **IMPLEMENTED BUT PARTIALLY CONNECTED** | 3 of 4 chips map to `'other'` |
| Hazard clustering (DBSCAN) | B | Y | Indirect (cluster markers) | Y (`hazards/{cluster_id}`) | **Partial** — 134/134 unit tests including offline E2E; on-device cluster appearance NOT OBSERVED in this cycle | **IMPLEMENTED + CONNECTED** | Client-side clustering by design |
| Hazard persistence | B | Y | Y (map + Alerts) | Y (Firestore) | **Partial** — Firestore REST showed the collection; rules-deployment status unverified | **IMPLEMENTED + CONNECTED** | `polygon_points` encoding workaround in working tree |
| Offline queue | B | Y | Y (toast "will sync when online") | N/A (MMKV) | **Y** — offline zero-data-loss E2E test + offline cold-start test pass | **IMPLEMENTED + CONNECTED** | Synchronous writes, no retry cap (deliberate) |
| Hazard sync on reconnect | B | Y | Indirect (via `SyncBootstrap`) | Y (`startSyncWorker`) | **Partial** — worker transition semantics unit tested; on-device reconnect UI **NOT VERIFIED** (Phase 6 lists it as device-blocked) | **IMPLEMENTED + CONNECTED** | NetInfo-driven, offline→online only |
| SOS trigger | B | Y | Y (2 s hold FAB + modal) | Y (OR-Set → Firestore) | **Y** — SOS button tap-safe verified on emulator; full send/resolve passed on a physical device earlier | **IMPLEMENTED + CONNECTED** | Durability before network |
| SOS resolve / cancel | B | Y | Y ("Cancel SOS", sender only) | Y (tombstone + update) | **Partial** — passed on a physical device earlier | **IMPLEMENTED + CONNECTED** | Never deletes |
| SOS resolved-state UI | B | Y | Y (code present) | N/A | **N** — `resolvedEvents` hardcoded `[]`; the 5-minute auto-hide and "Resolved" copy are **unreachable** | **PARTIALLY CONNECTED (dead path)** | Fixing this needs the OR-Set to expose removed members |
| SOS FCM push | B | Y | N/A | Y (`onSosCreate` Cloud Function) | **N** — code exists; **actual push delivery NOT VERIFIED**; deploy status unrecorded | **IMPLEMENTED, NOT VERIFIED** | Sender excluded from recipients |
| Routing (`POST /route`) | C | Y | Y (route line) | Y (Express) | **Y** — HTTP 200 with a contract-valid response (live, degraded) and 200 on device (road route, 858 pts) | **IMPLEMENTED + CONNECTED** | — |
| Mapbox road route | C | Y | Y (real polyline) | Y (`mapbox_directions.js`) | **Y** — road-based route used on device; no fallback warnings in the Node log | **IMPLEMENTED + CONNECTED** | Requires `MAPBOX_ACCESS_TOKEN` (server secret) |
| Safety-aware route selection | C | Y | Y (safety bar, avoid toggle) | Y (candidate ranking + `safety_score.js`) | **Partial** — hazard ranking logic unit tested (server 56/56); hazard-triggered reroute demonstrated in `demo.js` (in-memory graph), **not on device** | **IMPLEMENTED + CONNECTED (as alternative ranking)** | The A\* variant is **not** in the request path |
| A\* pathfinding | C | Y | N/A (N/A) | Y (`astar.js`, `road_graph.js`) | **Y** — unit tested + `demo.js` exit 0 | **BACKEND/SERVICE ONLY** | Tests/demo/benchmarks only; no road-graph data source in production |
| Dynamic reroute on hazard | C | Y | Y (line + ETA update) | Y | **Partial** — `reroute_on_hazard` client test and demo pass; **on-device hazard-triggered reroute NOT OBSERVED** (hazard submit on emulator failed, §16) | **IMPLEMENTED BUT PARTIALLY CONNECTED** | Debounce 500 ms + 100 m origin gate |
| ETA (LightGBM) | C | Y | Y ("33 min eta") | Y (sidecar + `predictEta`) | **Y** — sidecar logged `POST /predict 200` with no fallback warnings; 33 min rendered on device | **IMPLEMENTED + CONNECTED** | — |
| ETA heuristic fallback | C | Y | Y (eta always present) | Y | **Y** — live server run without a token produced a valid `eta_minutes` | **IMPLEMENTED + CONNECTED** | Never returns a missing ETA |
| ETA sidecar under Docker | C | Y | N/A | Y | **N** — mount path `server/training/models` does not exist | **BLOCKED (config bug)** | Compose would `FileNotFoundError`; direct run works |
| Stops (planned + progress) | C | Y | Y | Y (via ride plan in Firestore) | **Partial** — tab renders with real stops observed; completion is in-memory only | **IMPLEMENTED + CONNECTED** | `planVersion` heuristic misses reorder/rename |
| Voice UI | D | Y | Y (grid, ring, toolbar, VOX zone) | N/A | **Y** — VOICE tab rendered with empty states observed on device | **IMPLEMENTED + CONNECTED (UI)** | — |
| Microphone permission | D | Y | Y (denied banner) | Y (Android manifest + runtime request) | **Y** — permission revoke → process kill → ONE_TIME re-grant recovery observed via `dumpsys` | **IMPLEMENTED + CONNECTED** | iOS path returns true unconditionally |
| VOX signaling (`join`, `voice_active`) | D | Y | Y (speaking ring) | Y (`vox_signaling.js`) | **Partial** — signaling shape is real; **no audio ever received** | **IMPLEMENTED BUT PARTIALLY CONNECTED** | Wire shape drifts from `vox_signal.json` |
| Real VOX / WebRTC audio | D | Y (partial shell) | N/A | Y (relay only) | **N** — `_onRemoteSdp`/`_onRemoteIce`/`_onVoiceActive` are empty; `_createPeer()` never called | **DEFERRED** | Explicitly deferred. **Not a bug.** |
| VAD auto-voice | D | Y | N/A (label claims it) | N/A | **N** — `Vad` is unwired | **DEFERRED** | UI copy overstates behaviour |
| Federated learning client payload | D | Y | N/A | N/A (server stubs) | **N** — no training, server echoes only | **DEFERRED (shape implemented)** | DP masking is real and tested |
| FL aggregation server | D | Y (stub) | N/A | N/A | **N** | **DEFERRED** | `// TODO: implement` on both endpoints |
| FL status indicator | D | Y | Y (informational) | N/A | N/A | **UI ONLY** | Honest copy; keep it |
| Family tracking (loved ones) | app | Y (UI) | Y | **N** — no backend, no public route, no deep link | **N** — member list is hardcoded | **UI ONLY / MOCK** | TODO in code for a contacts source |
| Alerts feed | B + app | Y | Y | Y | **Partial** — the tab renders; cards derive from real clusters | **IMPLEMENTED BUT PARTIALLY CONNECTED** | No reporter identity available |
| History | app | Y (UI) | Y | **N** — no `rides/` collection in code | **N** | **UI ONLY** | Active ride only; `—` placeholders deliberate |
| Quick group signals | app | Y (UI + emit) | Y | **N** — no server handler | **N** | **UI ONLY** | Nothing is delivered to peers |
| Navigation deep link (Google Maps) | C | Y | Y (nav FAB, SOS card tap) | N/A (external app) | **Y** — real URL construction; unit tested; the demo's "try it" is an external app | **IMPLEMENTED + CONNECTED** | Turn-by-turn is handed off, not built |
| Music | D | Y (UI) | Y | **N** — no Spotify/MusicKit | **N** | **UI ONLY / MOCK** | Explicitly cut in the spec as P2 |
| Notifications (non-SOS) | B | N | N | N | N/A | **NOT IMPLEMENTED** | No hazard-alert push exists |
| Background tracking | A | Y (code path) | N/A (no UI) | Y (background-geolocation) | **N** — `PHASE6_E2E.md` records background permission handling only for foreground | **IMPLEMENTED, NOT VERIFIED** | Android `ACCESS_BACKGROUND_LOCATION` deliberately not declared |
| Mapbox tiles on device | app | Y | Y | N/A (external) | **Y** — map rendered on emulator | **IMPLEMENTED + CONNECTED (config-gated)** | Requires `MAPBOX_TOKEN` in `app/.env` |
| iOS build | app | Y (project exists) | — | — | **N** — `GoogleService-Info.plist` never created | **BLOCKED (config)** | Android is the verified platform |

---

# 15. What Is Fully Working Right Now

Only items with concrete evidence are listed. Every "working" claim below has either a test run performed during this inspection or a documented live/on-device check.

### 15.1 Verified by test suites re-run during this inspection
| # | Item | Evidence |
|---|---|---|
| 1 | **Person A tracking module** — EKF math, Joseph-form covariance, NIS/χ²(2) behaviour, attitude filter, sensor aggregation, publisher buffering/throttling, EKF+HLC persistence, mock producer, demo | `modules/tracking`: 10 suites, **114/114 passing** |
| 2 | **Person B hazard/SOS module** — DBSCAN, HLC, OR-Set CRDT, local queue, sync worker, Firestore services, offline zero-data-loss E2E, offline cold-start, performance budgets | `modules/hazard-sos`: 5 suites, **134/134 passing** |
| 3 | **Person C routing client** — routing client debounce + 100 m gate, route store, GeoJSON line, deep link, group service, reroute-on-hazard, benchmark pipeline | `modules/routing-eta`: 7 suites, **34/34 passing** |
| 4 | **Person C routing server** — A\*, hazard penalties, safety scoring, `POST /route` 400/200 paths, response contract validation, ETA + fallback, socket location fan-out | `modules/routing-eta/server`: **56/56 passing** (`node --test`) |
| 5 | **Mobile app** — screens, `ridersStore` validation + marker-state logic, theme tokens, RoutePanel, ETA panel updates, MapScreen TrackingService lifecycle, tab smoke tests | `app`: 9 suites, **136/136 passing** |
| 6 | **Person D** — DP masking (L2 clip + Gaussian noise + base64), VAD state machine | `modules/fl-voice`: 1 suite, **6/6 passing** |
| 7 | **Contracts are valid JSON** | 7 files under `contracts/`; CI validates with a `python json.load` loop |

### 15.2 Verified by live server / socket runs (documented in `PHASE6_E2E.md`)
| # | Item | Evidence |
|---|---|---|
| 8 | `POST /route` input validation returns 400 and the server survives | Live run, `PORT=3101` |
| 9 | `POST /route` degraded straight-line mode returns a contract-valid response (all 6 fields, colon HLC with an advancing counter) | Live run without a Mapbox token |
| 10 | Socket.io location fan-out: connect, `join-group` delivery, no sender echo, malformed payloads dropped, cross-group isolation, `leave-group` stops delivery | **7/7 live checks** |
| 11 | Metro compiles the full Android JS bundle with every module alias resolving | HTTP 200, 9,190,097 bytes |

### 15.3 Verified on a device (documented in `PHASE6_E2E.md`, 2026-09-27)
| # | Item | Evidence |
|---|---|---|
| 12 | Android build + install + launch with no crash over a 40+ minute lifecycle including reboots and kills | `BUILD SUCCESSFUL`; 0 FATAL in logcat |
| 13 | Login → "MY RIDES ×5 rides" | 3 logins across sessions |
| 14 | Enter ride → Mapbox map renders, camera follow, user dot | Screenshots |
| 15 | Live tracking loop: `location:update` → riders 0 → "1 rider · Convoy synced" + marker | Screenshots |
| 16 | **Full mobile → Node → Mapbox → LightGBM → app loop** | Route via Mapbox road routing; sidecar `POST /predict 200` with zero fallback warnings; UI rendered **"17.3 km left"** and **"33 min eta"** — values from the live chain, not curl |
| 17 | All six tabs reachable, including empty states | Screenshots |
| 18 | Network lost / recovered banners driven by real socket transitions | "Rider … active again / lost connection" |
| 19 | Permission revoke → process kill → `ONE_TIME` re-grant → recovery | `dumpsys` permission states |
| 20 | SOS button renders and is tap-safe (a single tap does not trigger) | Screenshot; full send/resolve passed on a physical device earlier |
| 21 | Hazard report UI renders with a correct empty state ("No alerts yet") + chips | Screenshot |
| 22 | Road routing on the server (Pune → Lonavala, 858 points) | Server log + on-device distance |

### 15.4 Fully working design system
| # | Item | Evidence |
|---|---|---|
| 23 | The three demo font families are bundled and registered on both platforms (7 TTFs, PostScript names) | `app/assets/fonts`, Android assets, iOS `UIAppFonts`; `PHASE4_UIUX.md` P0 fix |
| 24 | Theme tokens match the demo's `:root` palette exactly, with no hardcoded hexes in screens | `app/src/theme/theme.ts` + `app/__tests__/theme.test.ts` (boundary tests at 0.4 / 0.7) |
| 25 | The 6-tab bar matches the demo (order, emoji icons, Space Mono 9 px labels, orange active + 2 px lift) | `MainTabNavigator` vs demo `.tab-bar` |

---

# 16. What Is Partially Working

Implementation is real; integration or verification is incomplete. This is the highest-value list for you as the UI integrator, because most of these are **UI-side fixes, not backend work**.

| # | Feature | What is missing / incomplete | Owner of the fix |
|---|---|---|---|
| 1 | **Hazard chip submit on device** | `AlertsScreen.submitReport` begins with `if (!groupId \|\| !userId) return;` — a **silent no-op**. Observed on emulator: 3 chip taps, no toast, collection empty. Recorded in `PHASE6_E2E.md` §B as suspect line 81, flagged for Phase-7 investigation, guards **not** weakened. | app UI — add a visible fallback toast instead of a bare return |
| 2 | **SOS resolved-state rendering** | `SosOverlay.tsx` hardcodes `const resolvedEvents: SOSElement[] = []`, so the resolved card, the "Resolved — will disappear in 5 min" copy, and the 5-minute auto-hide are **unreachable**. The OR-Set only exposes active members. | Person B API + app UI — needs removed-member exposure from `orSet` |
| 3 | **SOS info-card layout** | The uncommitted `SosOverlay.tsx` change removes absolute positioning from `infoCard` because the parent `ScrollView` sized to content and an absolute card landed in a zero-height strip, making "Cancel SOS" unreachable. | app UI — the working-tree fix is uncommitted |
| 4 | **Hazard centroid symbols** | `HazardOverlay`'s `SymbolLayer` sets `iconImage: 'hazard-marker'`, but no such image is registered with the Mapbox style. Those symbols never draw; only the RN `MarkerView` circles are visible. | app UI — register the image or drop the layer |
| 5 | **Hazard resolve callback is dead** | `HazardOverlayInfoCard` destructures `onResolve` as `_onResolve` and calls `resolveHazard` directly, so MapScreen's toast-wrapped callback never fires. | app UI — wire the prop through |
| 6 | **Alert "reporter identity"** | The demo shows "by Piyush" / "by You just now". `hazard_cluster` has **no reporter field**, and `hazard_report` is never joined to its cluster. There is no data source. | Nobody — **do not fabricate** |
| 7 | **Alerts hazard-type coverage** | 3 of 4 chips (Animal, Checkpoint, Rain) all submit `'other'` because the contract has exactly 5 types. | Contract change required (all-4 review) — out of UI scope |
| 8 | **Fuel banner is non-reactive** | `MapScreen` calls `useStopsStore.getState()` during render (inside an IIFE) rather than subscribing, so the banner does not update when stops change. | app UI — subscribe properly |
| 9 | **Stops `planVersion` heuristic** | `planVersion = stops.length + (destination ? 1 : 0)` misses edits that preserve the count — reordering and renaming stops do not trigger `syncFromPlan()`. | app UI |
| 10 | **Stop completion is in-memory only** | `stopsStore.markCurrentDone()` mutates Zustand only; nothing is written to Firestore, so progress is lost on app restart. | New backend work — **out of integration scope** |
| 11 | **`signal:send` has no server handler** | The socket emits it; the Node server ignores it entirely. The demo's speech bubble has no receiver. | Person A/C server — **out of UI scope**; label it honestly instead |
| 12 | **VOX "AUTO-VOICE" copy** | `VoxZone` says "Mic activates automatically when you speak". `Vad` exists but is not connected to any audio source, so nothing is auto-detected. | app UI — either wire `Vad` or correct the copy |
| 13 | **VOX participant roster source** | The grid is built from `ridersStore` keys, not from `/vox` room membership, so it shows riders with location data rather than confirmed voice peers. | Person D — out of scope |
| 14 | **VOX peer cap enforcement** | `MAX_PEERS = 8` is enforced in `_createPeer()`, which is never called; the cap only exists in the UI grid. | Person D — DEFERRED |
| 15 | **Rider "convoy status"** | `Leading the convoy` / `On pace` / `Falling behind` have **no data source** — there is no leader election or leader position in tracking. Leader crowns are array-index based. | Nobody — **do not fabricate** |
| 16 | **Anti-spoof on device** | The spoof guard exists (`RouteOverlay` rejects `spoof_flag` payloads; red markers; NIS in the `__DEV__` card) but **on-device spoof injection was NOT OBSERVED**. | Verification, not code |
| 17 | **Destination picker typing flow** | Route generation worked from a saved ride plan, but the `CreateRideModal` typing flow was **NOT OBSERVABLE** on device. | Verification, not code |
| 18 | **On-device hazard-triggered reroute** | The reroute logic is unit-tested and demonstrated in `demo.js`, but a hazard was never successfully submitted on the emulator, so the on-device reroute was not observed. | Downstream of item #1 |
| 19 | **`social` deep links** | `RootStack` has no `linking` config, so `weride.app/track/...` from the Family screen cannot resolve to any screen. | app UI — new feature |
| 20 | **History ride name** | `HistoryScreen` uses `groupId.slice(0,8)` instead of the group name that `GroupService.getGroup()` now provides. | app UI — one-line wiring |
| 21 | **`socketService` doc comment** | Says the default base URL is `localhost:3000`; the code uses `10.0.2.2:3000`. Stale comment. | app — comment only |
| 22 | **Dead code** | `NavFab` (never imported), `useSocketStatus` (never imported), `sendSignal` and `disconnectSockets` (never called), `appStore.socketConnected` and `appStore.currentTab` (never written), `modules/hazard-sos/src/crdt/*.backup`, `app/.index.js.swo`. | app UI — safe to remove |
| 23 | **`HazardReportButton` / `HazardReportSheet` / `SosButton`** | Exported from `hazard-sos/src/ui/`, unit-tested, but **not imported by any screen**. `AlertsScreen` chips and `SosFab`/`SosModal` are what the app uses. | Nobody — leave alone or delete, do not wire both |
| 24 | **`infra/firebase/README.md`** | Says "TODO: implement in `functions/index.js`" — the function **is** implemented. Stale doc. | infra — doc only |

---

# 17. What Is Deferred

Deferred work is **intentionally** out of scope. None of the following is a bug, and none of it should be implemented as part of UI integration.

| # | Deferred item | Where it is recorded | What exists today |
|---|---|---|---|
| 1 | **Real VOX / WebRTC audio transport** | `MASTER_IMPLEMENTATION_PLAN.md` global rule 11 ("VOX peer-to-peer is DEFERRED"); `MASTER_IMPLEMENTATION_FINAL_REPORT.md` §11; `voxClient.ts` TODOs | Voice UI, mic permission, `/vox` join + `voice_active` signaling, the speaking ring, the mute/leave toolbar, `Vad` logic, `PttButton`, `MAX_PEERS`. **No audio is ever received by a peer.** |
| 2 | **VAD auto-voice** | Same | `Vad` (RMS 0.02, hold 100 ms, release 300 ms) exists but is unwired; the `highPassHz: 85` filter is a TODO. |
| 3 | **Peer discovery for VOX** | `vox_signaling.js` design | `sdp`/`ice` require a `targetId` that nothing supplies. |
| 4 | **TURN servers** | `voxClient.ts` `_createPeer` | STUN only (`stun:stun.l.google.com:19302`). |
| 5 | **Federated learning training and aggregation** | `MASTER_IMPLEMENTATION_PLAN.md` global rule 12; `MASTER_IMPLEMENTATION_FINAL_REPORT.md` §11; `flClient.ts` TODO | `DpMasking` real + tested, `FlClient` payload shape matches the frozen contract, `FlRoundLogger` real, `FlStatusOverlay` informational, `/fl/*` stubs. **No learning occurs.** No TensorFlow Lite dependency exists. |
| 6 | **Option B routing (true safety-weighted A\* on a raw OSM graph)** | `MASTER_IMPLEMENTATION_PLAN.md` scope table | Option A is live: Mapbox alternatives ranked by hazard conflicts + `safety_score`. A\* exists and is fully unit-tested but has no production graph source. |
| 7 | **On-device ETA inference (ONNX export)** | `README.md` "Not Yet Implemented" | Server-side REST call to the LightGBM sidecar, with a heuristic fallback. |
| 8 | **Music integration (Spotify / Apple MusicKit)** | Spec §2 (lowest priority, "cut if time-constrained"); `MASTER_IMPLEMENTATION_PLAN.md` | `MusicPlayer` is a labelled placeholder inside the collapsed route sheet. `MusicWidget` in `fl-voice` is an empty `<View/>`. |
| 9 | **Real-time traffic integration, alternative-route suggestions, contraction hierarchies** | `README.md` "Not Yet Implemented" | Nothing. |
| 10 | **Family-circle data source (contacts)** | `FamilyScreen.tsx` `TODO`; spec §4.1 P1 | Hardcoded members. Sharing a ride with a non-member requires new read paths and a public tracking view. |
| 11 | **Persisted ride history / lifetime aggregates** | Spec §7 lists `rides/`; no code implements it | Active ride only; `TOTAL KM` and `CITIES` are literal em-dashes. |
| 12 | **Hazard push notifications** | Not in spec §4.1 as a P0 | Only SOS triggers an FCM multicast. |
| 13 | **Signup / Google OAuth / sign-out / session restore** | Spec §4.1 mentions email + Google OAuth2 | Email/password sign-in only. |
| 14 | **CPU / battery profiling harness (Phase 8)** | `docs/P1Planning/phase8_tasks.md` | Documented as a manual profiler procedure. `performance.test.ts` gives wall-clock budgets only. |
| 15 | **iOS as a verified platform** | `FULL_APP_AUDIT.md` §6.3 | `GoogleService-Info.plist` was never created, so iOS Firebase fails at init. Android is the verified platform. |

---

# 18. Known Limitations / Technical Debt

All items below were verified in the current source, not copied from older reports.

### 18.1 Correctness / functional debt
1. **`signal:send` is a dead event.** The client emits it; `server/index.js` registers no handler. Nothing is delivered.
2. **`SosOverlay` resolved path is dead code** — `resolvedEvents` is always `[]`.
3. **`HazardOverlayInfoCard` ignores its `onResolve` prop** (destructured as `_onResolve`).
4. **`HazardOverlay` `SymbolLayer` references an unregistered icon** (`hazard-marker`).
5. **`AlertsScreen` silent early return** on chip submit when `groupId` or `userId` is missing.
6. **Fuel banner reads `useStopsStore.getState()` during render** — non-reactive.
7. **`vox_signaling.json` contract drift** — the wire shapes are `{targetId,sdp}` / `{fromId,candidate}` / `{riderId,active}` while the contract specifies `{group_id, rider_id, sdp_offer, ice_candidates, voice_active}`.
8. **`modules/hazard-sos` and `modules/fl-voice` declare different major versions of the same packages than `app`** (e.g. `react-native-mmkv` 4.3.2 vs 2.12.0, `uuid` 14 vs 9, Firebase 26 vs 19). The module mocks absorb this in tests, but it is a real version-skew hazard.
9. **`modules/tracking/package.json` declares no `dependencies` at all.** All native deps resolve from `app/node_modules` through `@ts-ignore` and jest `moduleNameMapper`.
10. **iOS mic permission returns `true` unconditionally** when `RTCAudioSession.requestRecordPermission` is absent.
11. **Stale hazard clusters** with no remaining reports are left `active` by design.

### 18.2 Hardcoded / placeholder data
| Placeholder | Location |
|---|---|
| `avg_speed_limit = 40` | `server/astar.js` — Mapbox provides no speed limit |
| Hazard reports on the login screen ride ("Demo group") | **Removed** — previously a hardcoded fallback |
| Destination | **No longer hardcoded.** The old NYC `MOCK_DESTINATION` documented in `FULL_APP_AUDIT.md` §5 and §10-6 has been replaced by the real `CreateRideModal` + `ride_plan` flow. **That audit section is stale.** |
| Music track/artist | `MusicPlayer` — "Kesariya — Arijit Singh", "Spotify · connected" |
| Family members | `FamilyScreen` — Mom, Dad, Hritika with fixed colours/status/meta |
| History aggregates | `HistoryScreen` — `TOTAL KM` and `CITIES` are literal `"—"` |
| Rider colour palette comments | `theme.ts` `riderColor(index)` — hardcoded person names in comments |
| Stop icons | `CreateRideModal` — **randomly** assigned from a fixed icon set |
| SOS modal copy "all 8 riders" | `SosModal` — should use the real member count |
| Voice grid order | `VoiceScreen` — self forced first, leader crown by array index (no leader concept) |

### 18.3 Security posture (accurate, not alarmist)
- **Server:** no authentication on any HTTP route or socket event; `cors()` open to all origins; `join-group` accepts any group id from any client; no rate limiting; no request logging; no `/health`. **Development/MVP posture, not production.**
- **Client:** Mapbox uses a public token by design (`MAPBOX_TOKEN`); the server uses a secret token (`MAPBOX_ACCESS_TOKEN`) loaded from a gitignored `.env`.
- **Firestore rules:** sound — all writes auth-gated, own-location-only writes, cross-group report writes blocked, no deletes, `routes/` and `fl_rounds/` server-write-only.
- **BUT:** whether the rules are actually **deployed** to the live project is **NOT VERIFIED** — `FULL_APP_AUDIT.md` records that `firebase login` was unavailable, and no completion record exists in the repo. If they are not deployed, hazard and SOS writes will fail with `firestore/permission-denied` (the exact earlier failure).

### 18.4 Configuration / deployment debt
1. **Docker Compose model mount is broken.** `docker-compose.yml` mounts `./server/training/models:/app/models` and sets `MODEL_PATH=/app/models/eta_model.txt`, but the model is at `./server/training/eta_model.txt` and `models/` does not exist. The sidecar container would `FileNotFoundError`. **Running `sidecar.py` directly works.**
2. **`.env` files are gitignored, so nothing is documented in-repo except `.env.example`.** `app/.env.example` (3 names) and `server/.env.example` (3 names) exist; the server one is an uncommitted working-tree file.
3. **`app/.env.d.ts` and `app/env.d.ts` both declare the `@env` module** — redundant, and the older one declares only `MAPBOX_TOKEN`.
4. **Physical-device networking requires manual `.env` edits** to the LAN IP; `10.0.2.2` only works on the Android emulator. `adb reverse tcp:8081 tcp:8081` is also needed for Metro.
5. **`docs/SETUP_CREDENTIALS.md` names the app variable `MAPBOX_ACCESS_TOKEN`, but the code uses `MAPBOX_TOKEN`** — a documented inconsistency (`PHASE6_E2E.md` §C item 7).
6. **The ETA `day_of_week` feature skew:** the server uses `getDay()` (0 = Sunday), the GeoLife training script uses `weekday()` (1 = Monday).
7. **`scikit-learn` is used by `train_geolife_eta.py` but is not in `requirements.txt`.**
8. **The committed `eta_model.txt`'s training provenance is not recorded** — synthetic vs GeoLife is unknown from the repo.
9. **CI workflow is not in `.github/workflows/`** — `infra/README.md` says to copy `infra/ci/ci.yml` there. Whether it is active is **NOT VERIFIED** from the repository.
10. **Leftover artifacts:** `app/.index.js.swo` (Vim swap), `modules/hazard-sos/test/*.txt` test-output logs, `modules/hazard-sos/src/crdt/*.backup` dead code, `modules/routing-eta/server/training/.venv/` committed virtualenv, `app/android/.gradle/` and `app/ios/Pods/` untracked local build output.
11. **`infra/firebase/README.md` claims the Cloud Function is a TODO** — stale.
12. **Uncommitted working tree** contains real fixes: `SosOverlay.tsx` layout, `hazardService.ts` polygon encode/decode + its test, `server/index.js` `dotenv/config` + the `dotenv` dependency. These are load-bearing for the current behaviour.

### 18.5 Testing debt
- `app/__tests__/group_list_create_join.test.tsx` — despite the name, **all 9 assertions are `expect(root.children).toBeDefined()`**; no create/join interaction is exercised.
- `app/__tests__/eta_panel_updates.test.tsx` — 8 re-render tests that mostly assert `root` is defined rather than specific text.
- No tests for `LoginScreen`, `RootStack`/`MainTabNavigator`, `CreateRideModal`, `SosModal`/`SosFab`, `SignalMenu`, the Family clipboard link, Voice mute/leave, or `App.tsx`'s `SyncBootstrap`.
- `modules/fl-voice` has only 6 tests (DP masking + VAD). VOX and FL client are effectively untested, and 5 of its mocks are empty `{}` objects.
- No integration or E2E test suite that runs the app; all E2E evidence is manual and documented in prose.

### 18.6 Physical-device and background limitations
- **Background tracking** requires Android `ACCESS_BACKGROUND_LOCATION`, which is **deliberately not declared** (`FULL_APP_AUDIT.md` H6). The code path in `SensorStream` exists; production background behaviour is unverified.
- **Foreground-service permissions** (`FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`, `WAKE_LOCK`) are declared, but background execution was never end-to-end verified.
- **`react-native-sensors` `NativeEventEmitter` removeListeners warnings at startup** — library-side on RN 0.73, dev-warning only.
- **On-device hazard submit is the single biggest verification gap** and it currently blocks observing on-device reroute.

---

# 19. Environment / Running the Project

## 19.1 Prerequisites
| Requirement | Value |
|---|---|
| Node.js | 18+ (CI uses **Node 20**). The server is ESM (`"type": "module"`). |
| Package manager | npm. **No root `package.json`, no workspace tool.** Each package installs separately. |
| Android | Android SDK + JDK 17, `ANDROID_HOME`/`app/android/local.properties`. Verified target: emulator Pixel_7 and a physical Realme. |
| iOS | macOS + Xcode + CocoaPods. **`GoogleService-Info.plist` is missing, so iOS Firebase will fail.** |
| Python (sidecar only) | 3.x + `pip install -r modules/routing-eta/server/training/requirements.txt` |
| Firebase CLI | Needed for `emulators:start` and `deploy --only firestore:rules`. |

## 19.2 Install and run
```bash
# 1) App
cd app && npm install
npm run start          # Metro (default :8081)
npm run android        # or: npm run ios

# 2) Node backend  (must be running for routing + sockets)
cd modules/routing-eta/server && npm install
npm run dev            # node --watch, PORT env, default 3000
# or: PORT=3101 node index.js

# 3) ETA sidecar  (optional — the server falls back to a heuristic without it)
cd modules/routing-eta/server/training
pip install -r requirements.txt
PORT=5000 python3 sidecar.py

# 4) Optional: everything in Docker
cd modules/routing-eta && docker compose up
# ⚠ the sidecar will fail: model mount path is wrong (see §18.4 item 1)

# 5) Firebase emulators (optional, avoids live-project quota)
cd infra/firebase && firebase emulators:start --only firestore,auth
#    firestore :8080   auth :9099   UI enabled

# 6) Cloud Function (SOS FCM)
cd infra/firebase/functions && npm install
cd .. && firebase deploy --only functions
```

## 19.3 Required order for any TS package (CI enforces it)
```bash
cd <package> && npm install
npm run lint && npm run typecheck && npm test
```

## 19.4 Ports
| Service | Port | Source |
|---|---|---|
| Node routing/real-time server | `3000` | `PORT` env, default in `server/index.js` |
| Python ETA sidecar | `5000` | `PORT` env, default in `sidecar.py` (Node default `ETA_SIDECAR_URL` is `http://127.0.0.1:5000`) |
| Metro bundler | `8081` | RN default |
| Firebase emulator (firestore / auth) | `8080` / `9099` | `infra/firebase/firebase.json` |
| Mapbox Directions | `443` (HTTPS) | external |
| Google Maps (deep link handoff) | — | external app, no in-app port |
| STUN (VOX, unused today) | `19302` | `stun:stun.l.google.com:19302` |

## 19.5 Networking from the device
| Environment | `SOCKET_URL` / `ROUTING_URL` | Notes |
|---|---|---|
| **Android emulator** | `http://10.0.2.2:3000` | This is the code default and works out of the box. |
| **iOS simulator** | `http://localhost:3000` | Set explicitly in `.env`. |
| **Physical device (Android/iOS)** | `http://<your-LAN-IP>:3000` | Manual step. The phone and the Mac must be on the same network and the server must listen on all interfaces. |
| **Metro on a physical device** | — | `adb reverse tcp:8081 tcp:8081`, or set `RCT_METRO_PORT`/dev-server host in the app. |

## 19.6 Environment variable NAMES ONLY — never values
**App (`app/.env`, loaded via `react-native-dotenv` through the `@env` module):**
| Name | Purpose | Example shape |
|---|---|---|
| `MAPBOX_TOKEN` | **Public** Mapbox token for map tiles + geocoding. Must have Maps SDK + Geocoding scopes. | `pk.<configured-public-token>` |
| `SOCKET_URL` | Node server base URL for Socket.io | `http://10.0.2.2:3000` |
| `ROUTING_URL` | Node server base URL for `POST /route` | `http://10.0.2.2:3000` |

**Node server (`modules/routing-eta/server/.env`, loaded via `dotenv`):**
| Name | Purpose | Example shape |
|---|---|---|
| `PORT` | HTTP + Socket.io port | `3000` |
| `MAPBOX_ACCESS_TOKEN` | **Secret** Mapbox token for the Directions API. Unset → degraded straight-line routing (by design). | `sk.<configured-secret-token>` |
| `ETA_SIDECAR_URL` | Sidecar base URL. Unset → heuristic fallback. | `http://127.0.0.1:5000` |

**Python sidecar:**
| Name | Purpose |
|---|---|
| `PORT` | Sidecar port (default 5000) |
| `MODEL_PATH` | Path to the LightGBM booster (default `<dir>/eta_model.txt`) |

**Offline training scripts only (not runtime):** `GOOGLE_MAPS_API_KEY` in `collect_directions.py`.

> **Note:** `ETA_SIDECAR_URL` appears in `docs/SETUP_CREDENTIALS.md` as an *app* variable. That is **wrong** — the app never reads it; only the Node server does. `app/.env` has exactly three keys.

## 19.7 Firebase requirements
1. A Firebase project (`.firebaserc` in `infra/firebase/` points at `aifashionrecommendation-c5e15`).
2. `google-services.json` in `app/android/app/` — **gitignored**. Without it, `firebaseApp()` throws at import and the app will not start.
3. `GoogleService-Info.plist` in `app/ios/` — **gitignored and never created**. iOS is blocked on this.
4. `firebase login && firebase use --add` in `infra/firebase/`.
5. `firebase deploy --only firestore:rules` — **must be done or hazard/SOS writes fail.**
6. `firebase deploy --only functions` for the SOS FCM trigger.
7. Email/password provider enabled in Firebase Auth.
8. `firebase-adminsdk-*.json` for the Cloud Functions runtime — **never commit it**.

## 19.8 Mapbox requirements
- One **public** token (`pk.…`) for the app: Maps SDK + Geocoding scopes → `MAPBOX_TOKEN` in `app/.env`.
- One **secret** token (`sk.…`) for the server: Directions scope → `MAPBOX_ACCESS_TOKEN` in `server/.env`.
- Never use a secret token in the client. Never commit either.
- Without the server token the app still works; routes degrade to straight lines and the server logs a warning.

---

# 20. Testing Status

## 20.1 Results re-run during this inspection (all from the current working tree)
| Package | Command | Result |
|---|---|---|
| `app` | `npm test` | **9 suites / 136 tests — 136 passed, 0 failed** |
| `modules/tracking` | `npm test` | **10 suites / 114 tests — 114 passed, 0 failed** |
| `modules/hazard-sos` | `npm test` | **5 suites / 134 tests — 134 passed, 0 failed** |
| `modules/routing-eta` | `npm test` | **7 suites / 34 tests — 34 passed, 0 failed** |
| `modules/routing-eta/server` | `npm test` (`node --test test/`) | **56 tests — 56 passed, 0 failed** |
| `modules/fl-voice` | `npm test` | **1 suite / 6 tests — 6 passed, 0 failed** |
| **Total** | | **480 tests, 0 failures** |

Lint and typecheck were **not** re-run in this inspection. The last recorded figures (`MASTER_IMPLEMENTATION_FINAL_REPORT.md` §7 and `FULL_APP_AUDIT.md` §7) are 0 lint errors and 0 type errors across all packages. Treat them as **stale but consistent** with the code I read; re-run `npm run lint && npm run typecheck` yourself before claiming them.

**Discrepancy note:** `README.md` claims "App 41/46 passing" with 5 pre-existing `RoutePanel` failures, and "Server 48/48", "Client 32/32". The current reality is **136/136 app**, **56/56 server**, **34/34 client**. **The README is outdated** (it predates the Phase 1–6 work).

## 20.2 What kind of testing exists

### Unit tests (real, extensive)
- **Tracking:** Jacobian vs finite difference, χ²(2) NIS sampling, Joseph form, degenerate-matrix rejection, attitude convergence, sensor aggregation, publisher buffering/throttling, persistence round-trips.
- **Hazard/SOS:** DBSCAN boundary/noise/type-separation/non-mutation, HLC ordering + merge rules + offline causality, OR-Set convergence/commutativity/idempotency/tombstones, local queue FIFO/persistence, service-level online/offline/queued branches, contract shape conformance, wall-clock performance budgets.
- **Routing client:** debounce, 100 m origin gate, store transitions, GeoJSON conversion, deep-link URLs, group service CRUD, reroute timing.
- **Routing server:** A\* optimality/admissibility, hazard penalties and severity weighting, safety-score formula/boundaries/tiers, ETA feature extraction and fallback, `POST /route` 400/200, response contract validation, socket fan-out.
- **FL/VOX:** DP masking; VAD thresholds and hold/release timing.
- **App:** `ridersStore` (17 `isValidLocation` cases, 16 `extractHlcPhysical` cases, marker-state precedence and the 10,000 ms boundary, store actions), theme token boundaries, geo utils, RoutePanel states, MapScreen TrackingService lifecycle, tab smoke tests.

### Integration tests (exist, in-repo)
- `modules/hazard-sos/test/phase7_e2e.test.ts` — offline zero-data-loss end-to-end: trigger SOS + hazard offline → both queued → reconnect → both drained; offline cold-start via persistent MMKV mock; FCM payload validation.
- `modules/hazard-sos/test/hazardSos.test.ts` Phase-4 correctness block — tag preservation, local-active + remote-resolved, concurrent tags, repeated-sync idempotency, resolve-before-create, reconnect transitions, two-replica convergence, batch-failure queue preservation.
- `modules/routing-eta/server/test/location_fanout.test.js` — real Socket.io clients against the real server.
- `modules/routing-eta/test/reroute_on_hazard.test.ts` — client reroute timing.
- `modules/hazard-sos/test/phase6-ui-test-final.tsx` — `react-test-renderer` component tests of `HazardReportSheet`, `SosButton` (short press does not trigger; 2 s hold triggers once), `HazardOverlayMapLayer`, `SosOverlayMapLayer`.

### Server tests
56 `node --test` tests across 6 files. **These are the most direct evidence that `/route` behaves**, but they exercise the Express app in-process, not over a real network.

### E2E tests
**There is no automated E2E suite.** All E2E evidence is manual and recorded in prose in `docs/IMPLEMENTATION/PHASE6_E2E.md`. There is no Detox, Maestro, Appium, or Playwright driver configured anywhere.

### Manual verification
Extensive, and documented well — but **it is a historical log, not reproducible from the repository**:
- Server boot, `POST /route` 400/200, contract conformance, socket fan-out (7/7), Metro bundle compile — 2026-09-26.
- Full on-device run on emulator-5554 + a physical Realme — 2026-09-27, including the complete mobile → Node → Mapbox → LightGBM → app loop.

## 20.3 What the tests do **not** prove
> **480 passing unit/integration tests do not prove the application works on a device.** They prove the modules' logic is correct under mocked native dependencies and a mocked Firestore. They do not prove native Firestore, native MMKV, Mapbox tile rendering, background location, FCM delivery, or WebRTC behaviour.

---

# 21. E2E Verified Flows

Only flows with an explicit recorded outcome are listed. `PASS` = observed working. `PARTIAL` = the chain works but part of it was not observed. `NOT VERIFIED` = no runtime evidence exists.

## 21.1 Server-side flows (verified live, no device needed)

**Flow: `POST /route` validation → contract-valid response (degraded)**
Status: **PASS**
Evidence: live run on `:3101`. `{}` → HTTP 400, server stays up. A valid Pune → Lonavala shape → HTTP 200 with all 6 contract fields (`route_id`, `path_points`, `distance_km: 54.14`, `eta_minutes`, `safety_score`, `recalculated_at_hlc: "1790432054347:1"`). The designed degradation `MAPBOX_ACCESS_TOKEN unset — degraded straight-line routing` was logged and the ETA heuristic fallback used. The colon HLC counter advanced `:0` → `:1` across requests.

**Flow: Socket.io location fan-out**
Status: **PASS (7/7)**
Evidence: two real `socket.io-client` connections. Connect, `join-group` delivery, no echo to sender, malformed payloads (bad lat type, missing `rider_id`) dropped so the receiver got 0, cross-group isolation (`g1` vs `g2`), `leave-group` stops delivery.

**Flow: Metro Android bundle compile**
Status: **PASS**
Evidence: `GET /index.bundle?platform=android` → HTTP 200, 9,190,097 bytes, containing all fonts, `location:update`, `join-group`, and the tab navigator. Proves every `@tracking/*`, `@hazard/*`, `@routing/*` alias resolves under Metro's own transform, independent of jest's module mapping.

## 21.2 On-device flows (verified on emulator-5554 + a physical Realme, 2026-09-27)

**Flow: Login → Rides → Ride → Main Map**
Status: **PASS**
Evidence: 3 logins across sessions, each showing "MY RIDES ×5 rides". Group selection navigates into the tab shell.

**Flow: Ride entry → Mapbox map render → self + peer markers**
Status: **PASS**
Evidence: screenshots. Mapbox dark style renders; camera follow and the user dot work.

**Flow: Live tracking → socket stream → rider marker**
Status: **PASS**
Evidence: verified `location:update` delivered into the ride's socket room (`spoof_flag=false`, accuracy 5 m); riders went 0 → 1 with "1 rider · Convoy synced" and a marker.

**Flow: Tracking → Routing (Mapbox) → ETA (LightGBM) → UI render**
Status: **PASS** ← the marquee flow
Evidence: the app issued `POST /route` via `RoutingClient` → `RouteOverlay` first-valid-location path → `handleRoute` → `fetchMapboxRoutes` → `predictEta` → sidecar `/predict`. The sidecar logged `POST /predict 200` with **zero** `using fallback` warnings in the Node log. The UI rendered **"17.3 km left"** and **"33 min eta"** — values produced by the live chain, not curl.
*Documented failure analysis (kept honest):* the first attempt targeted 5 stale group ids discovered via Firestore REST; no `/route` fired until the correct room received verified locations.

**Flow: Six tabs reachable**
Status: **PASS**
Evidence: screenshots of all six tabs including empty states.

**Flow: Permission revoke → process kill → `ONE_TIME` re-grant → recovery**
Status: **PASS**
Evidence: `dumpsys` permission states.

**Flow: SOS button renders and is tap-safe**
Status: **PASS**
Evidence: screenshot. Full send/resolve had passed earlier on a physical device.

**Flow: Network banner (lost / recovered)**
Status: **PASS**
Evidence: "Rider … active again / lost connection" observed.

**Flow: Hazard report UI renders with an empty state**
Status: **PASS (render only)**
Evidence: "No alerts yet" + chips visible.

## 21.3 Flows explicitly NOT verified

**Flow: Hazard submit on emulator → cluster → on-device reroute**
Status: **NOT VERIFIED**
Evidence: 3 chip taps produced no toast and `hazard_reports` was empty for the group (Firestore REST). Suspected silent early return at `AlertsScreen.tsx:81`. Guards were not weakened. Submit + persist + offline + sync had passed earlier on a physical device.
→ **This is why on-device hazard-triggered reroute has no evidence.**

**Flow: On-device destination selection via the Create Ride modal**
Status: **NOT OBSERVABLE**
Evidence: the route fired from the saved ride-plan destination (`MapScreen.tsx:146-161`); the modal typing flow was never exercised on a device.

**Flow: Anti-spoof / NIS on device**
Status: **NOT VERIFIED**
Evidence: unit-tested only; the spoof guard is verified by code (`RouteOverlay.tsx:91` rejects `spoof_flag` payloads).

**Flow: Family link → public tracking page**
Status: **NOT VERIFIED / non-existent**
Evidence: no public route exists and `RootStack` has no linking config.

**Flow: Quick signal → other rider sees it**
Status: **NOT VERIFIED / non-functional**
Evidence: no server handler for `signal:send`.

**Flow: Voice → another rider hears you**
Status: **NOT VERIFIED — DEFERRED by design**
Evidence: `_onRemoteSdp` / `_onRemoteIce` / `_onVoiceActive` are empty; `_createPeer()` is never called.

**Flow: iOS build and run**
Status: **BLOCKED**
Evidence: `GoogleService-Info.plist` never created.

## 21.4 Known dev-only issues recorded during the on-device run
1. `SosOverlayMapLayer` called `setState` during render → "Cannot update a component ('MapScreen')" warning. Dev-only, no crash. (The uncommitted `SosOverlay.tsx` change touches this area.)
2. `new NativeEventEmitter()` without `addListener`/`removeListeners` warnings from `App` — library-side, dev-only.
3. Persistent "Cannot connect to Metro" dev toast (HMR channel), even though the bundle served fine over `10.0.2.2:8081`.
4. The OFFLINE badge could disagree with the data plane (badge source vs socket state), with VOX connect/disconnect churn in the Node log.
5. No auth session auto-restore — Login is required after every process death; the ride context does auto-restore to the last ride after login.

---

# 22. UI Developer / Integrator Guide

**This section is written for Keval (or anyone integrating the demo UI into the real app).**

## 22.1 How to think about this project

WeRide is **not** a prototype with a UI on top. There are four real domain implementations (tracking/EKF, hazards/SOS/CRDT, routing/ETA, FL/VOX), one real Node backend, one real Python ML sidecar, a real Firestore schema with real security rules, and a real Socket.io protocol. The UI is the **thinnest and least complete layer**. Almost everything you see in the demo already has a real counterpart somewhere in this repository.

Your job is therefore **not** "build the UI". It is **"make the existing screens look and behave like the demo, using the data that already exists"** — and where the demo shows something that has no real data source, be honest rather than inventing one.

## 22.2 The twelve rules

1. **Preserve existing business logic.** The EKF, spoof detector, DBSCAN, OR-Set, HLC, sync worker, hazard penalties, safety scoring, ETA extraction and fallback are real, tested algorithms. Do not rewrite them for UI convenience.
2. **Never replace a working service with mock data.** If a screen can read from `ridersStore`, `routeStore`, `ridePlanStore`, `stopsStore`, `toastStore`, or a `hazard-sos` service, it must.
3. **Do not rewrite tracking or the EKF.** `modules/tracking/` is Person A's protected area. UI work consumes it.
4. **Do not rewrite routing or ETA for the UI.** `routingClient`, `routeStore`, `handleRoute`, `predictEta`, and `sidecar.py` are Person C's. The route line, the stats, and the safety bar read from `routeStore`.
5. **Connect screens to the existing stores and services**, not to new local state. `useRidersStore` for riders, `useRouteStore` for the route, `useRidePlanStore`/`useStopsStore` for stops, `useToastStore` for feedback, `useAppStore` for identity.
6. **Reuse the existing contracts.** Import the mappers in `app/src/models/`. If you need a new field, that is a **contract change** requiring all four owners' review — not a UI decision.
7. **Keep deferred features deferred.** Do not implement WebRTC audio transport, VAD wiring, FL training, OSM A\*, or on-device ETA. Do not add "temporary" versions of them either.
8. **Never expose secrets.** `MAPBOX_TOKEN` is public by design; `MAPBOX_ACCESS_TOKEN`, Firebase service-account JSON, and anything in a `.env` must never reach the UI, a log, or a commit.
9. **Do not make Firestore public.** Rules stay auth-gated with no deletes. If you need a new read path, add a rule **with review**, not a wildcard.
10. **Never claim demo behaviour is real unless it is connected.** If the demo shows a rider's name on a hazard card and `hazard_cluster` has no reporter field, do not render a name.
11. **Do not break existing tests.** `app` has 136 tests; several encode exact copy and token values. Run `npm test` before and after. If a test encodes a bug you are fixing, correct it and document it (the project has precedent — see `PHASE4_UIUX.md`).
12. **Keep the UI layer separate from domain logic.** Screens and components read stores and call services. They do not compute DBSCAN, HLC, A\*, or ETA features. If you find yourself writing business logic in a component, it belongs in a module.

## 22.3 Screen-by-screen mapping (what to connect, in order)

| Order | Screen | Read from | Call | Wire actions to | Honest gaps to keep |
|---|---|---|---|---|---|
| 1 | **Login** | Firebase Auth | `firebaseAuth.signInWithEmailAndPassword` | `setUserId`, `saveFcmToken`, `navigation.replace('Groups')` | No signup/signout |
| 2 | **Group list** | `GroupService.myGroups` snapshot | Firestore | `setGroupId` + navigate; `joinGroup`; `CreateRideModal` | Join error handling via `Alert` already present |
| 3 | **Create Ride modal** | `geocodeSearch` results | `GroupService.createGroup(name, plan)` | `setGroupId`, success toast, `onCreated(groupId)` | Verify the typing flow on a device |
| 4 | **HOME map** | `ridersStore`, `routeStore`, `ridePlanStore`, `stopsStore`, `toastStore`, `GroupService.getGroup` | socket `join-group`/`location:update`; `POST /route`; nav FAB → `googleMapsDeepLink`; SOS → `triggerSos` | `selectRider`, `resolveHazard`, `resolveSos`, `registerToggleAvoidHazards` | Signals undelivered; no reporter names; no convoy status; music is a placeholder |
| 5 | **Rider popup** | rider entry `{location, receivedAt, markerState}` | none | `selectRider` / dismiss | Distance-from-leader and the 3 convoy statuses have **no data source** |
| 6 | **Banners** | `ridersStore.connected`; `route.distance_km`; `stopsStore` | none | `dismiss` | Make the fuel banner subscribe to `stopsStore` instead of `getState()` |
| 7 | **Route sheet** | `routeStore`, `ridersStore`, `appStore.rideStartedAt`, `ridePlanStore`, `stopsStore` | via `routeControls` | avoid-hazards toggle → recalculation; Google Maps button | Turn-by-turn is a placeholder (intentional) |
| 8 | **STOPS** | `stopsStore`, `ridePlanStore`, `routeStore.currentLocation`, `haversineMeters` | none | `markCurrentDone()` + toast | Progress is in-memory only |
| 9 | **VOICE** | `ridersStore` keys; `speakingId` | `requestMicPermission`; `VoxClient.start`; `/vox` join + `voice_active` | `setVoiceActive`, `VoxClient.stop` | **Audio is deferred.** Correct the "AUTO-VOICE" copy or wire `Vad`. |
| 10 | **FAMILY** | `appStore.familySharingEnabled` | clipboard | `setFamilySharingEnabled` | **Entirely a placeholder** — members and link are mock. Keep them visibly labelled. |
| 11 | **ALERTS** | `subscribeToHazardClusters`, haversine, HLC time-ago | Firestore | `submitHazardReport` + `triggerClustering`; `resolveHazard` | **Fix the silent early return** (add a toast). No reporter names. 3 chips are `'other'`. |
| 12 | **HISTORY** | `routeStore.route`, `ridersStore.riders.size` | none | `Share.share` | **No backend.** Keep the em-dashes; use the group name instead of the ID prefix. |

## 22.4 A practical "connect the UI" checklist
- [ ] Every screen reads from a store or service — no screen-local copies of domain state.
- [ ] No new hex colours. Everything comes from `WeRideColors`.
- [ ] No hardcoded font family strings. Use `WeRideFonts`.
- [ ] No rider names, hazard reporter names, history entries, music metadata, or family members that aren't already in a store.
- [ ] Any "no data" surface shows `—` or an explicit empty state, not a plausible-looking value.
- [ ] Every user action either triggers real functionality or shows a toast explaining why it can't.
- [ ] `npm run lint && npm run typecheck && npm test` all pass in `app/`.
- [ ] No secret ever reaches a component, a log line, or a commit.
- [ ] Nothing in `modules/*/src`, `contracts/`, or `infra/firebase/firestore.rules` was modified.

---

# 23. Safe UI Integration Boundaries

## 23.1 SAFE TO MODIFY
| Area | Why it is safe |
|---|---|
| Screen layout, styles, spacing, alignment | Pure presentation |
| `app/src/components/**` — every one of the 28 components | Presentation only; they already read from stores |
| `app/src/navigation/MainTabNavigator.tsx` presentation (tab bar styling, icon rendering) | Navigation structure is already correct; presentation is free |
| `StyleSheet.create` blocks, inline styles, `theme.ts` **token values** (as long as the token names stay the same and 136 tests still pass) | Visual-only |
| Visual overlays: route line width/opacity/colour, marker sizes, pin styles, pulse timings, banner animations | Cosmetic |
| Loading states, empty states, error states, skeleton rendering | New UI surface, no business logic |
| Animations and transitions | Cosmetic |
| Copy and labels — **provided the claim stays true** | E.g. changing "all 8 riders" to the real member count is an improvement |
| Toast messages, button labels, a11y labels, `accessibilityRole`/`accessibilityState` | Presentation |
| Adding tests for uncovered screens (Login, RootStack, CreateRideModal, SosModal, SignalMenu, SyncBootstrap) | Pure test coverage |
| Removing genuinely dead code (`NavFab`, `useSocketStatus`, `sendSignal`, `disconnectSockets`, `appStore.socketConnected`, `appStore.currentTab`) | Nothing imports them |
| Fixing the identified UI bugs: AlertsScreen silent return, HazardOverlay unregistered icon, dead `onResolve`, non-reactive fuel banner, `planVersion` heuristic, HistoryScreen ride name | All presentation/wiring, no domain change |

## 23.2 PROTECTED — do not rewrite, do not "improve"
| Area | File(s) | Why |
|---|---|---|
| **EKF** | `modules/tracking/src/ekf.ts` | Joseph-form covariance, admissible heuristic, degenerate-`S` rejection. Heavily validated against finite differences. |
| **Spoof detection** | `modules/tracking/src/ekf.ts`, `spoofDetector.ts` | NIS/χ²(2) + hysteresis. Changing the threshold or DoF silently invalidates the tuning. |
| **Attitude / IMU fusion** | `modules/tracking/src/attitude.ts`, `sensorStream.ts` | Quaternion complementary filter, gravity removal, course-over-ground projection. |
| **Location publishing** | `modules/tracking/src/locationPublisher.ts` | The dual socket + throttled Firestore transport and the latest-only buffer. |
| **HLC** | `modules/hazard-sos/src/hlc/hlc.ts`, `tracking/src/hlcStore.ts` | Causal ordering; **one shared clock** across Person A and Person B. Changing the format breaks the strict `/^(\d+):(\d+)$/` parser in `riderMarkerState.ts` and the server. |
| **OR-Set CRDT** | `modules/hazard-sos/src/crdt/orSet.ts` | Tag identity, tombstones, idempotent merge. Corruption here loses SOS events. |
| **Offline queue + sync worker** | `crdt/localQueue.ts`, `crdt/syncWorker.ts` | Zero-data-loss is a deliberate design property (no retry cap). |
| **Hazard services** | `services/hazardService.ts`, `sosService.ts` | Durability-before-network ordering in `triggerSos`; the `polygon_points` encode/decode boundary. |
| **DBSCAN** | `dbscan/dbscan.ts` | eps/minSamples and the noise-reassignment semantics. |
| **Routing client** | `routing-eta/src/client/routingClient.ts` | 500 ms debounce + 100 m origin gate — removing the gate causes recalculation storms. |
| **Routing algorithm & server** | `server/astar.js`, `hazard_penalty.js`, `safety_score.js`, `road_graph.js`, `geo.js` | Penalty weights, safety formula, hazard radius, and the densify-then-score approach. |
| **ETA** | `server/eta_model.js`, `training/sidecar.py`, `eta_model.txt` | Feature order must match the model header **and** the training scripts. The fallback heuristic guarantees uptime. |
| **Mapbox client** | `server/mapbox_directions.js` | 8 s timeout, alternatives, turn counting. |
| **Socket protocol** | `server/index.js`, `app/src/services/socketService.ts`, `store/ridersStore.ts` | Room naming (`group:{gid}`), payload validation, no-echo semantics, reconnect re-join. |
| **Contracts** | `contracts/*.json` | **Frozen. No solo edits. All four owners must review.** |
| **Firestore rules** | `infra/firebase/firestore.rules` | Security boundary. No deletes, own-location-only, cross-group report writes blocked. |
| **Authentication** | `app/src/services/firebaseService.ts`, `LoginScreen.tsx`, `rules` (`users/`) | Identity is the basis of every write rule. |
| **Cloud Function** | `infra/firebase/functions/index.js` | SOS fan-out. |
| **VOX/FL core** | `modules/fl-voice/src/vox/voxClient.ts`, `fl/flClient.ts` | Person D's; the TODOs are **deliberate deferrals**, not bugs to fix. |

## 23.3 Treat with care (understand before touching)
- `app/src/theme/theme.ts` — Person C owns it; 45+ call sites; `app/__tests__/theme.test.ts` asserts exact values and the 0.4/0.7 boundaries.
- `app/src/store/ridersStore.ts` — the single source of live rider truth. The best fix for any rider-marker issue is almost certainly here, not in the overlay.
- `routeControls.ts` — a module-level singleton registry that exists for a structural reason (RoutePanel renders outside MapView). Not registered/unregistered on unmount.
- `app/src/screens/map/overlays/*` — these must remain **children of `MapboxGL.MapView`**. Overlays mounted outside the MapView were an earlier, real bug (`MASTER_IMPLEMENTATION_PLAN.md` B-P0-2).
- `modules/hazard-sos/src/ui/*` — orphaned but tested. Either adopt them deliberately or leave them; do not wire them alongside `AlertsScreen` chips and `SosFab` without deciding which is canonical.
- Test mocks in `*/test/__mocks__/` — duplicated per module on purpose. If a native API surface changes, update the matching copies everywhere.

---

# 24. Single Source of Truth Summary

## Current product
WeRide today is a **working React Native group-ride app** with a dark, orange-accented six-tab UI (HOME map, STOPS, VOICE, FAMILY, ALERTS, HISTORY) built to match the supplied demo's visual language. It has one Firebase-backed identity and group model, real on-device sensor fusion with spoof detection, real crowd-sourced hazard clustering, real offline-durable SOS, and real hazard-aware routing with a LightGBM ETA that reroutes automatically. The mobile → Node → Mapbox → LightGBM → UI loop has been demonstrated working on a device. Voice and federated learning are real **shapes** (UI, permission, signaling, payload format) with their heavy parts intentionally deferred.

## Four owners
- **Person A — Tracking & Anti-Spoofing** (`modules/tracking/`): 4-state EKF, attitude-aware IMU fusion, NIS/χ²(2) spoof detection with hysteresis, `verified_location` publishing over socket + throttled Firestore, EKF/HLC persistence. 114 tests passing.
- **Person B — Hazards & SOS** (`modules/hazard-sos/`): DBSCAN clustering, shared HLC, OR-Set CRDT with tombstones, zero-loss MMKV offline queue, NetInfo reconnect sync, Firestore hazard/SOS services, SOS FCM Cloud Function. 134 tests passing.
- **Person C — Routing & ETA** (`modules/routing-eta/`): the only Node backend (`/route`, socket fan-out, FL proxy, `/vox` relay), Mapbox Directions + hazard-aware alternative ranking + safety scoring, a Flask/LightGBM ETA sidecar with a heuristic fallback, the routing client with debounce and a 100 m origin gate, group/ride CRUD, deep links, and the shared theme. 34 client + 56 server tests passing.
- **Person D — FL / VOX** (`modules/fl-voice/`): mic permission, VOX signaling client, VAD logic, DP masking, FL round logging and the FL status indicator. Real audio transport and FL training are **deferred**. 6 tests passing.

## Currently working (with evidence)
1. Login (email/password) → rides list → ride → map — observed on device.
2. Own-location tracking: GPS + IMU → EKF → `verified_location` → socket → accepted into the rider store.
3. Live peer location fan-out through Node Socket.io with room isolation, payload validation and no sender echo — 7/7 live checks.
4. Rider markers with GREEN/RED/GREY verified/flagged/stale semantics, tap-to-inspect cards, and a 1 Hz staleness sweep.
5. Group create (with a geocoded ride plan) / join by code / select — all Firestore-backed.
6. Hazard report → offline queue or Firestore → DBSCAN cluster → `hazards/` → map markers + Alerts cards, including a documented offline zero-data-loss path.
7. SOS with a 2-second hold guard, durability before network, Firestore persistence, tombstone resolve, and a Cloud Function FCM fan-out (delivery unverified).
8. Hazard-aware routing: Mapbox road routes, hazard-conflict ranking, safety score, contract validation before every response, and an ETA that always returns a value.
9. The LightGBM ETA sidecar in the loop — `POST /predict 200` with zero fallback warnings, rendering "17.3 km left" and "33 min eta" on device.
10. Automatic reroute triggers (client logic tested; the on-device trigger is blocked by the hazard-submit bug).
11. Voice UI + mic permission + `/vox` join + `voice_active` signaling + speaking ring.
12. The full design system: 3 bundled font families, exact demo tokens, and a matching 6-tab bar.
13. All six test suites green: **480 tests, 0 failures**.

## Partially integrated
1. Hazard chip submit on device — silent early return; blocks on-device hazard and reroute verification.
2. SOS resolved-state UI — the OR-Set exposes only active members, so the resolved card and 5-minute auto-hide are unreachable.
3. Hazard centroid symbol layer — icon never registered with the Mapbox style.
4. Hazard resolve callback — the `onResolve` prop is destructured as unused and the service is called directly.
5. Fuel banner — reads store state during render, so it is not reactive.
6. Stops `planVersion` heuristic and in-memory-only stop completion.
7. VOX "AUTO-VOICE" copy — the VAD is not wired, so the label overstates behaviour.
8. VOX roster — built from the location store, not from signaling room membership.
9. Quick signals — emitted by the client, **no server handler**.
10. Hazard "reporter" identity, rider "convoy status" (leader / on pace / falling behind), and leader crowns — **no data source exists** for any of them.
11. On-device anti-spoof triggering, the destination-picker typing flow, and on-device reroute — all unverified.
12. `appStore.socketConnected` / `currentTab`, `NavFab`, `useSocketStatus`, `sendSignal`, `disconnectSockets` — declared or exported but never used.

## Deferred (intentionally — not bugs)
Real VOX/WebRTC audio transport · VAD auto-voice · VOX peer discovery and TURN · federated-learning training and aggregation (FedProx/FedOpt/secure aggregation) · Option B OSM-graph A\* routing · on-device ETA via ONNX · Spotify/Apple Music integration · real-time traffic · alternative-route suggestions · family-circle contacts source · persisted ride history and lifetime aggregates · hazard push notifications · signup / Google OAuth / sign-out / session restore · automated CPU/battery profiling · iOS as a verified platform.

## UI integration target
Make the six existing screens look and behave like the demo **using the stores, services, contracts, and backend that already exist**:
- riders ← `useRidersStore` (socket-fed, state-coloured)
- route / ETA / safety ← `useRouteStore` (from `POST /route`)
- stops ← `useStopsStore` + `useRidePlanStore` (from `groups/{gid}.ride_plan`)
- hazards ← `subscribeToHazardClusters`; reports ← `submitHazardReport` + `triggerClustering`
- SOS ← `triggerSos` / `resolveSos`
- groups ← `GroupService`; identity ← Firebase Auth
- voice participants ← `useRidersStore`; speaking ← `/vox` `voice_active`; audio stays deferred
- family and history stay **clearly-labelled placeholders** — there is no backend for either
- signals stay emit-only — there is no server receiver
- never render a name, total, or history entry that no store contains

Fix the six identified UI bugs, delete the dead code, keep the tokens, run `npm run lint && npm run typecheck && npm test` in `app/`, and do not touch `modules/*/src`, `contracts/`, or `infra/firebase/firestore.rules`.

## Critical rule
**The UI should adapt to the existing working architecture rather than replacing business logic with demo/mock behaviour.**

If the demo shows something the system cannot honestly produce, the correct outcome is an honest empty state, an em-dash, or a labelled placeholder — not a plausible-looking fabricated value.

---

## Appendix A — Inspection log

**Areas inspected (read, not just listed):**
`app/` (index.js, App.tsx, all 8 screens, all 6 `screens/map/overlays/` files, all 28 components, 5 stores, 3 services, 2 hooks, 4 models, theme.ts, 4 utils, 2 navigation files, 9 test suites, package.json, jest.config.js, jest.setup.js, jest.polyfills.js, .env.example, .env.d.ts, tsconfig.json)
· `modules/tracking/src` (all 11 files) + `test/` (10 suites + mocks)
· `modules/hazard-sos/src` (all files incl. `crdt/`, `services/`, `ui/`, `hlc/`, `dbscan/`) + `test/` (5 suites + mocks)
· `modules/routing-eta/src` (client + group) + `server/` (all 12 JS modules, 6 test files, demo.js, benchmarks, Dockerfile, docker-compose.yml) + `server/training/` (sidecar.py, training scripts, requirements, model header)
· `modules/fl-voice/src` (all files) + test
· `contracts/` (all 7 JSON files + README)
· `infra/firebase/` (firestore.rules, functions/index.js, firebase.json, README, .firebaserc) · `infra/ci/ci.yml` · `infra/README.md`
· `docs/` (FULL_APP_AUDIT, MASTER_IMPLEMENTATION_PLAN, MASTER_IMPLEMENTATION_FINAL_REPORT, UIUX_MASTER_DESIGN_SPEC, SETUP_CREDENTIALS, IMPLEMENTATION/PHASE1–PHASE6, P1Planning/phase0–phase8 + person1 plan, Person_B_Docs)
· `WeRide_Project_Spec.md`, `README.md`, `AGENTS.md`, `WeRide_DEMO (1).html` (structure, `:root` tokens, all 6 screens, tab bar)
· git log, branch list, working-tree diff

**Test suites executed during this inspection:** app (136), tracking (114), hazard-sos (134), routing client (34), routing server (56), fl-voice (6) — **480 passing, 0 failing**.

**Not verified from the available evidence:**
- Whether `firestore.rules` are deployed to the live project.
- Actual FCM push delivery.
- Whether `infra/ci/ci.yml` is active in `.github/workflows/`.
- Whether the committed `eta_model.txt` came from the synthetic or the GeoLife training run.
- On-device anti-spoof triggering, on-device hazard submit → reroute, the destination-picker typing flow, on-device offline reconnect sync, and the SOS resolved-state path.
- Real WebRTC audio, VAD wiring, and FL training (all deferred by design).
- Lint and typecheck results (not re-run; last recorded 0 errors).
- The public tracking URL behind the Family screen's copy link.

**Contradictions between old documentation and current code (current code wins):**
| Old claim | Source | Current reality |
|---|---|---|
| "App 41/46 passing, 5 pre-existing `RoutePanel` failures" | `README.md` | **136/136 passing** |
| "Server 48/48", "Client 32/32" | `README.md` | **56/56 server, 34/34 client** |
| "Phases 1–7 Complete (verified end-to-end)" | `README.md` | Partly true; Phase 6 was **BLOCKED** on 2026-09-26 and only partially verified on 2026-09-27 |
| "Real `hazard_cluster` Firestore listener integrated; automatic reroute within 100 m of route" | `README.md` | True for the listener and the reroute *logic*; the on-device reroute was never observed |
| "Route origin automatically starts from the rider's current **verified** position" | `README.md` | `RouteOverlay` uses `location:update` and rejects `spoof_flag`/`accuracy > 50` — close, but it is the socket stream, not directly the EKF object |
| "Rider marker color: green (verified) or red (flagged/stale)" | `README.md` | Three states: GREEN / **RED (spoof)** / **GREY (stale)** |
| `MOCK_DESTINATION` (NYC) — "no destination input flow exists" | `FULL_APP_AUDIT.md` §5, §10-6 | **Obsolete.** `CreateRideModal` + `ride_plan` + `GroupService.getRidePlan` provide a real flow |
| "HazardReportButton/SosButton orphaned; `SosButton` not imported" | `FULL_APP_AUDIT.md` §5 | Still true, and now also true of `HazardReportSheet`. `AlertsScreen` chips + `SosFab`/`SosModal` are canonical |
| `ridersStore.subscribe()` "zero call sites" | `MASTER_IMPLEMENTATION_PLAN.md` A-P0-1 | **Resolved** — `MapScreen` subscribes and unsubscribes |
| "Server has no location handler at all" | `MASTER_IMPLEMENTATION_PLAN.md` A-P0-2 | **Resolved** — `index.js` validates and fans out to `group:{gid}` |
| "HLC dash vs colon mismatch" | `MASTER_IMPLEMENTATION_PLAN.md` B-P0-1 | **Resolved** — colon is canonical everywhere; A and B share one MMKV clock |
| "Hazard/SOS layers outside MapView" | `MASTER_IMPLEMENTATION_PLAN.md` B-P0-2 | **Resolved** — all overlays are `MapView` children |
| "FCM token never saved" | `MASTER_IMPLEMENTATION_PLAN.md` B-P0-5 | **Resolved** — `firebaseService.saveFcmToken` on login + `onTokenRefresh` |
| "Cold-start sync missing" | `MASTER_IMPLEMENTATION_PLAN.md` B-P1 | **Resolved** — `App.tsx` `SyncBootstrap` |
| "Forward accel is `\|a\|−g` placeholder" | `MASTER_IMPLEMENTATION_PLAN.md` A-P1-5 | **Resolved** — `attitude.ts` quaternion filter; the tracking README's "Known limitations" note about this is stale |
| "Hardcoded `localhost:3000` defaults" | `FULL_APP_AUDIT.md` H4 | **Resolved** — `10.0.2.2:3000`, env-overridable. But `socketService.ts`'s doc comment still says `localhost` |
| "Cloud Function TODO: implement" | `infra/firebase/README.md` | **Implemented**; the README is stale |
| App env var named `MAPBOX_ACCESS_TOKEN` | `docs/SETUP_CREDENTIALS.md` | The code uses **`MAPBOX_TOKEN`**. Documented inconsistency, unresolved |
| `ETA_SIDECAR_URL` as an **app** env var | `docs/SETUP_CREDENTIALS.md` | It is a **server** env var. `app/.env` has exactly three keys |
| Hazard radius "100 m" (D-05) | `README.md` decisions table | Matches the server constant `DEFAULT_HAZARD_RADIUS_M = 100` in `safety_score.js` and `hazard_penalty.js`. **But three other radii exist and are undocumented in the README:** DBSCAN `eps = 30 m`, the cluster-merge match distance of 50 m in `triggerClustering`, and the demo's `HAZARD_RADIUS_M: 500` override (which is the source of the README's separate "500 m radius" claim). |
| A\* is the production routing algorithm | `README.md` "A* Pathfinding" | A\* is **not in the `/route` request path**. Live routing is Mapbox alternatives ranked by hazard conflicts |
| "Real turn-by-turn turn_count feature (not implemented)" | `README.md` "Not Yet Implemented" | `turn_count` **is** real, derived from Mapbox `steps`. The code comment calling it a "Phase 4 MVP placeholder" is the stale part |
| "Real hazard_count feature from Firestore spatial queries (not implemented)" | `README.md` | `hazard_count` **is** real, from `countHazardsNearPoints` over the client's active clusters |
| ETA sidecar runs on 5000 | spec/README | `sidecar.py` default 5000; the developer's `.env` used `5001`. **Both work** — the URL is configurable |
