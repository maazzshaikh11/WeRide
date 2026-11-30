# Deploying WeRide

Two services, one Firebase project. Credentials come from the platform's service
account (Cloud Run, etc.) — never from a file baked into an image.

## Images

| Service | Dockerfile | Port |
|---|---|---|
| Routing/ETA + sockets (`modules/routing-eta/server`) | `modules/routing-eta/server/Dockerfile` | 3000 |
| ETA sidecar (optional) | `modules/routing-eta/server/training/Dockerfile` | 8080 |
| Go realtime gateway (`server`) | `server/Dockerfile` | 8080 |

```bash
docker build -t weride-api modules/routing-eta/server
docker build -t weride-gateway ./server
```

`.dockerignore` keeps `.env`, `node_modules`, tests and `training/` out of the
images. The API image is `NODE_ENV=production` and **refuses to start without a
Firebase verifier** — give it either `GOOGLE_APPLICATION_CREDENTIALS` (a mounted
secret, not a repo file) or `FIREBASE_USE_ADC=1` on a platform with an attached
service account, plus `FIREBASE_PROJECT_ID`.

## Required environment

API (`modules/routing-eta/server`):

- `FIREBASE_PROJECT_ID`, and `FIREBASE_USE_ADC=1` (or a mounted credentials file)
- `ROUTING_PROVIDER=ola`, `OLA_MAPS_API_KEY`
- `ALLOWED_ORIGINS` (comma-separated; leave empty only for native-only deploys)
- `ETA_SIDECAR_URL` when the sidecar is deployed
- `TURN_AUTH_SECRET`, `TURN_URLS` — without them group voice answers 503
- `TRUST_PROXY=1` **only** behind a proxy that overwrites `X-Forwarded-For`

Gateway (`server`):

- `FIREBASE_PROJECT_ID` (it also verifies ride membership through Firestore)

App (`app/.env`): see `docs/SETUP_CREDENTIALS.md`.

## Local stack

```bash
docker compose -f modules/routing-eta/docker-compose.yml up --build
```

## Android build

Use **JDK 17** (`/opt/homebrew/opt/openjdk@17` here). AGP 8.1 / Gradle 8.3's
`JdkImageTransform` fails under JDK 21+ with a `jlink` error:

```bash
cd app/android
./gradlew assembleDebug -Dorg.gradle.java.home=/opt/homebrew/opt/openjdk@17
```

## Before shipping a build

1. `cd app && npm run lint && npm run typecheck && npm test`
2. `bash scripts/security-check.sh` (secrets, TLS posture, unsafe APIs)
3. `cd modules/routing-eta/server && npm test` and `cd server && go test ./...`
4. Confirm the release bundle carries no server keys:
   `npx react-native bundle --platform android --dev false --entry-file index.js --bundle-output /tmp/b.js`
   then grep it for `DLVxT6Eu`, `AIzaSy`, `PRIVATE KEY` (all must be 0).
