# WeRide — Setup Credentials (manual steps)

These values are never invented, never committed, and never shared outside the
team. Every step below must be completed by a human before the app runs
end-to-end on a device.

## App (`app/.env`)

| Variable | Where it comes from | Notes |
|---|---|---|
| `MAPBOX_TOKEN` (`app/.env`) | Mapbox account → Tokens | **Rendering only.** The app draws the map with `@rnmapbox/maps`, which needs a Mapbox token; no Mapbox *data* API is called any more (no Geocoding, no Static Images, no Directions). A public token is fine in the client; never use a secret token. |
| `GOOGLE_MAPS_API_KEY` (`app/.env`) | Google Cloud console → Credentials (project `aifashionrecommendation-c5e15`) | **The place-search source** (Google-Maps-quality India place names). The keyless OSM sources (Photon / Nominatim / Overpass) are the fallback when Google is unreachable or over quota. Must be restricted — see below. |
| `ROUTING_URL` | Base URL of the routing server (the app appends `/route`) | e.g. `https://<host>` — do NOT include `/route`. Unset: Android emulator → `http://10.0.2.2:3000`, iOS simulator → `http://localhost:3000`. Physical devices need your machine's LAN address. |
| `SOCKET_URL` | Same server (Socket.io) | Same host rules as above. |
| `ETA_SIDECAR_URL` | ETA model sidecar | If unset, the app falls back to server-side ETA. |

## Routing server — provider selection (`modules/routing-eta/server/.env`)

The routing server gets road routes/geocoding from a provider. **Production runs
Ola Maps** (`ROUTING_PROVIDER=ola` on the deployed service); the Mapbox provider
is kept as a switch but is not configured in production. See
`docs/ROUTING_PROVIDERS.md` for the full guide.

| Variable | Default | Meaning |
|---|---|---|
| `ROUTING_PROVIDER` | `mapbox` (production sets `ola`) | `mapbox` or `ola`. |
| `ROUTING_AB_TEST` | `false` | `true` attaches opt-in A/B diagnostics (both providers, same origin/destination). |
| `MAPBOX_ACCESS_TOKEN` | – | Mapbox token — only needed to switch the server back to Mapbox. |
| `OLA_MAPS_API_KEY` | – | Ola Maps API key from Krutrim Cloud (server-side only; never logged). |
| `OLA_MAPS_BASE_URL` | `https://api.olamaps.io` | Override for a proxy/tests. |

Missing credentials degrade to a straight-line route (never an error), exactly
as an absent Mapbox token always has.


## Firebase

1. Create (or reuse) the Firebase project in the Firebase console.
2. Add an Android app (package name from `app/android/app/build.gradle`) and an
   iOS app (bundle id from Xcode); download `google-services.json` /
   `GoogleService-Info.plist` into the platform folders.
3. Run `firebase login` and `firebase use --add` inside `infra/firebase/` —
   this creates `.firebaserc`, which is **deliberately uncommitted**.
4. Deploy rules: `firebase deploy --only firestore:rules`.
5. Enable Email/Password (or your chosen provider) in Authentication.

### Phone sign-in (OTP SMS) + SOS push — project-side, already set up (2026-10-18, `aifashionrecommendation-c5e15`)

- **Phone** provider is enabled; SHA-1/SHA-256 of **both** signing keys are registered. If SMS never arrives:
  check Authentication → Sign-in method → Phone, and run
  `firebase apps:android:sha:list 1:877925169855:android:b25d68770712cf1c22640a` — the release keystore
  (`~/keystores/weride-upload.jks`) and debug keystore hashes must both be listed; missing hashes show as
  `auth/invalid-app-credential` (the app logs the raw Firebase code).
- **SMS sending and Cloud Functions are Blaze-only.** The project runs on Google Cloud trial credits
  (~$300 / 90 days); if the trial ends without upgrading the billing account, the project drops to Spark and
  OTP + SOS push stop working. Play Integrity API is enabled for silent app verification.
- Fixed-code **test numbers** (Sign-in method → Phone → phone numbers for testing) sign in without sending an
  SMS and work on any plan — useful as a demo fallback.
- **SOS push**: `infra/firebase/functions/index.js` (`onSosCreate`) is deployed on `sos_events/{sosId}` create in
  **asia-south1** (must match the Firestore database region, or the trigger fails). Redeploy:
  `cd infra/firebase && firebase deploy --only functions`. Each device saves
  `users/{uid}/private/settings.fcm_token` on sign-in (accept the notification permission); the function pushes to
  every crew member's token except the sender's.

### Google place search (the search source, `app/.env`)

Every place search (start point, destination, stops) goes to **Google Places**
first — the names riders see in the Google Maps app — and falls back to the
keyless OSM sources (Photon / Nominatim / Overpass) when Google is unreachable
or out of quota. No Mapbox data API is used.

1. Console → project `aifashionrecommendation-c5e15` → **APIs & Services** → enable **Places API (New)** and **Geocoding API**.
2. **Credentials** → create an API key, then restrict it:
   - Application restrictions → **Android apps** → package `com.weride` with both signing SHA-1s
     (release `06:71:C0:DD:07:3F:99:94:42:8C:99:85:58:24:B9:A4:39:FC:CB:A5`, debug
     `88:58:08:A4:7B:62:8D:18:FD:8E:7C:89:79:AE:C0:81:F6:3E:79:D6` — same hashes as the Firebase list; the console takes them *with* colons).
   - API restrictions → only **Places API (New)** + **Geocoding API**.
3. Put the key in `app/.env` as `GOOGLE_MAPS_API_KEY=…` and rebuild (the value is inlined at build time; in dev, restart Metro).
   The app sends the Android identity headers itself (`app/src/utils/geocode.ts`).

If the key is missing or blocked, the device log shows the reason:
`[geocode] google search failed: HTTP 403: <Google's message>` and search continues on the OSM fallback.
Maps Platform is covered by the same $300 trial credit; free monthly caps (map loads are free, 10k+ search/geocode
calls) dwarf demo usage.

## Fonts (already bundled — nothing to do)

The 7 font files ship in the repo (`app/assets/fonts/`, Android assets,
iOS Fonts + `UIAppFonts`). A fresh `react-native-asset` run is only needed if
fonts are added/renamed later.

## Permissions (requested at runtime on device)

Location (foreground + background for tracking), microphone (Voice tab).
Denying either degrades gracefully — tracking and voice show explicit empty
states rather than crashing.

## Android release signing (never committed)

Release builds are no longer signed with the debug key and fail without credentials. Copy
`app/android/keystore.properties.example` to `app/android/keystore.properties` (git-ignored), or set the Gradle
properties / environment variables `WERIDE_RELEASE_STORE_FILE`, `WERIDE_RELEASE_STORE_PASSWORD`,
`WERIDE_RELEASE_KEY_ALIAS`, `WERIDE_RELEASE_KEY_PASSWORD`. The Mapbox download token is the Gradle property
`MAPBOX_DOWNLOADS_TOKEN` (`~/.gradle/gradle.properties` or CI secret). See `docs/SECURITY.md`.

## Background geolocation license (Transistorsoft, release only)

`react-native-background-geolocation` is commercially licensed by Transistorsoft. **Debug builds run
unlicensed; release builds do not** — without a key the SDK refuses to start in a release APK/AAB.

Buy a key (one per app id) and put it where Gradle can read it at build time, never in git:

- environment variable `BGEO_LICENSE_KEY=...` for one build / CI, or
- the user-level `~/.gradle/gradle.properties` `BGEO_LICENSE_KEY=...` (outside the repo, so it cannot be committed).

`app/android/app/build.gradle` turns it into the manifest placeholder consumed by
`AndroidManifest.xml` (`com.transistorsoft.locationmanager.license`), so no per-build edit of the manifest is
needed. Missing/empty key → empty placeholder → debug works, release fails with the SDK's own license error.
