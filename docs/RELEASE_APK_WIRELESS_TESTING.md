# Standalone Release APK + Wireless Two-Phone Testing

How to build, install, and run the WeRide **release** APK on two physical phones with NO USB
and NO Metro. The APK embeds the production JS bundle and talks to the Node backend over Wi-Fi.

> Status legend: **VERIFIED** · **PARTIAL** (partly proven, caveat listed) · **NOT TESTED** · **BLOCKED**

---

## 1. Build command

React Native 0.73 / AGP 8.x requires a Java 17 to drive Gradle. The installed default JVM
(JDK 21) breaks AGP's internal `jlink` transform on `core-for-system-modules.jar`
(`JdkImageTransform … jlink … ModuleTarget`), so set `JAVA_HOME` explicitly:

```bash
cd app/android
JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home ./gradlew assembleRelease --console=plain
```

**VERIFIED** — this exact command completed `BUILD SUCCESSFUL in ~4m42s` (746 tasks, offline-reuse OK).

## 2. APK location & identity

- Path: **`app/android/app/build/outputs/apk/release/app-release.apk`**
- Size: **≈ 84 MB** (universal APK, 4 ABIs + background-geolocation + Mapbox)
- Package / application ID: **`com.weride`** — **VERIFIED** via `aapt dump badging`
- Version: `versionCode 1`, `versionName 1.0`, minSdk 21, targetSdk 34
- Hermes JS bundle packaged: `assets/index.android.bundle` (3.0 MB) — **VERIFIED**

## 3. Signing status

A brand-new upload/release key was created for this build (none existed before):

- Keystore: **`~/keystores/weride-upload.jks`** (alias `weride-upload`, RSA 2048, PKCS12, 10 years)
  — stored OUTSIDE the repo.
- Password: in `~/keystores/weride-upload.pw` (mode 600) and `~/keystores/weride-release-credentials.txt`
  (mode 600, one file to back up). **Back these up now — losing them means future release builds
  cannot be signed.**
- `app/android/keystore.properties` (git-ignored) wires the build to the keystore.
- APK signature verified with `apksigner verify`: cert **`CN=WeRide Upload`**, SHA-256
  `1712433c692e407fec74448becbaa0b8c8d2d129cebe7e9aa522ed2456a760e7`. Not the debug key —
  **VERIFIED**.

All signing secrets live only in `~/keystores/` and `app/android/keystore.properties`,
both outside / ignored by git. Nothing secret was committed.

## 4. Metro independence

**VERIFIED.** The release build bundles JS at compile time (`react` gradle plugin) and the APK
loads it from `assets/index.android.bundle`:

- The packaged bundle contains **0 references to port 8081** and the app never requests a
  dev-server bundle.
- `assembleRelease` ran with no Metro, and the built APK was installed + launched on a
  headless Android emulator with Metro untouched: the JS engine logged `Running "weride"` and
  the onboarding UI rendered normally. No Metro, no dev-server URL at runtime.

## 5. Backend URLs baked into the APK

Consumed via `react-native-dotenv` (`@env` → `app/src/services/endpoints.ts`) and **inlined
into the JS bundle at build time** (verified: the bundle contains the URL string).

- `SOCKET_URL = http://10.140.129.253:3000`
- `ROUTING_URL = http://10.140.129.253:3000`
- Source: `app/.env` (git-ignored). `10.140.129.253` is the Mac's current address on the
  **Wi-Fi network the Mac and both phones share** (`10.140.129.0/24`, gateway `10.140.129.245`).
- Because values are baked at build time, **the APK must be rebuilt whenever the Mac's IP
  changes**. To rebuild for a new IP:
  1. Edit `app/.env` → `SOCKET_URL` / `ROUTING_URL`.
  2. Edit `app/android/app/src/main/res/xml/network_security_config.xml` → the
     `10.140.129.253` entry under the cleartext `domain-config`.
  3. Re-run the build command (§1).
- The dev fallbacks (`10.0.2.2`/`localhost`) are NOT used because both env vars are set.

## 6. Network policy (cleartext) — scoped exception

The release app normally enforces **HTTPS-only** (`base-config cleartextTrafficPermitted=false`,
system trust anchors only). For this demo a **single-host exception** was added:

```xml
<domain-config cleartextTrafficPermitted="true">
  <domain includeSubdomains="false">10.140.129.253</domain>
</domain-config>
```

Compiled into the APK (confirmed via AAPT: `9G`-style obfuscated xml contains the host) —
**VERIFIED**. Cleartext is allowed to this one backend host only; all other traffic stays
HTTPS-only. Replace this with a TLS URL + remove the block once the backend is HTTPS.

## 7. Required services & ports

| Service | Host:Port | Notes |
|---|---|---|
| Node backend (routing + Socket.IO + FL proxy + VOX) | `0.0.0.0:3000` | Started below; must stay running |
| Python ETA sidecar | `127.0.0.1:5001` (Mac-internal) | Not exposed to phones; routing falls back to a heuristic if it's down |
| Firebase Auth + Firestore | remote (google-services.json) | No local emulator needed in the APK |
| Mapbox tiles/geocoding | remote over HTTPS | Public token inlined from `app/.env` |

Start the backend for the demo (explicit `PORT=3000` overrides the server `.env`):

```bash
cd modules/routing-eta/server
FIREBASE_PROJECT_ID=aifashionrecommendation-c5e15 \
GOOGLE_APPLICATION_CREDENTIALS="$HOME/Downloads/aifashionrecommendation-c5e15-firebase-adminsdk-fbsvc-f6dd82e325.json" \
PORT=3000 node index.js
```

Server confirmed serving on `:3000` ("WeRide server on :3000") and reachable over TCP from an
Android emulator at `10.140.129.253:3000` — **PARTIAL** (single-hop/emulator path proven; see §10).

macOS firewall is currently **disabled**, so port 3000 is reachable on the LAN. Keep the demo
on your trusted network; no public exposure was configured.

## 8. Firebase & Mapbox configuration status

- **Firebase** — `app/android/app/google-services.json` present (git-ignored), google-services
  plugin applied. Merged release manifest contains the Firebase messaging services
  (FCM `ReactNativeFirebase*Service`, receivers, channel id) — **VERIFIED**. App boots with no
  Firebase-related JS errors. Firestore rules were NOT touched.
- **Mapbox** — public token from `app/.env` is inlined at bundle time; `MapboxGL.setAccessToken`
  call confirmed in the bundle; Mapbox native libs are packaged. `MAPBOX_DOWNLOADS_TOKEN` is in
  `~/.gradle/gradle.properties` (used only for building). — **VERIFIED in-build**.

## 9. Install the APK on two phones (no USB)

Both phones must be on the same Wi-Fi network as the Mac (`10.140.129.0/24`, gateway
`10.140.129.245`). Steps per phone:

1. **Quick reachability check FIRST** — with the backend from §7 running, open the phone's
   browser to `http://10.140.129.253:3000/`. You should see `{"error":"not found"}`. If the
   browser can't load it, the phones cannot reach the Mac and the app won't either — fix the
   network before installing.
2. **Remove the old dev build first** (it is debug-signed; Android will refuse the upgrade with
   `INSTALL_FAILED_UPDATE_INCOMPATIBLE`). Settings → Apps → WeRide → Uninstall. Local on-device
   data is erased; ride data lives in Firestore so it survives signing in again.
3. Transfer the APK wirelessly. Easiest on the trusted LAN — from the Mac:
   ```bash
   cd app/android/app/build/outputs/apk/release
   python3 -m http.server 8000
   ```
   then open `http://10.140.129.253:8000/app-release.apk` in each phone's browser and download.
   (Google Drive/other file-share also works.)
4. Tap the downloaded APK → if Android prompts "Install unknown apps?", allow it for the app
   you downloaded with (Chrome/Files/Drive).
5. Install and launch WeRide. It starts **without Metro**.
6. Log in with **two different accounts** (one per phone) and join the same crew / ride.

## 10. Two-phone test checklist

- [ ] Mac + both phones on the same Wi-Fi; backend from §7 running; on each phone a browser
      loads `http://10.140.129.253:3000/` → `{"error":"not found"}`.
- [ ] Phone A creates/joins a ride; phone B joins the same ride/crew code.
- [ ] **Live tracking** — both phones' home/ride views show the crew plates; positions and
      "STARTED … AGO" updates appear roughly simultaneously.
- [ ] **Hazard reporting** — Phone A reports a pothole ⇒ it becomes a hazard marker for B
      (and vice-versa) before the location is reached.
- [ ] **SOS** — raise SOS on A ⇒ the SOS state/page appears on B (per the crew model);
      **drill** works offline-style.
- [ ] **Routing & ETA** — plan a route on A; B sees the same real route (Mapbox) + ETA;
      live turn banner appears after the first recalc.
- [ ] Group voice (VOX) if desired — also shipped, but voice was NOT exercised in this build.

## Verified vs not

- **VERIFIED**: release build succeeds on JDK 17; APK exists (84 MB) at the documented path;
  application id `com.weride`; signed with the new `WeRide Upload` key (not debug); production
  Hermes bundle packaged; zero `8081` references; launches standalone on an emulator with no
  Metro and renders onboarding; backend `:3000` reachable over TCP from an Android runtime at
  the baked URL; Firebase components + Mapbox wiring present.
- **PARTIAL**: reachability of the baked IP is proven for the emulator path only (an Android
  runtime reached `10.140.129.253:3000` and got a real HTTP response). The two physical phones
  were present on the Wi-Fi but could not be exercised from this terminal (no adb link), so the
  final device check is your browser test in §9-1.
- **NOT TESTED**: two physical phones running the app together; FCM push across devices;
  VOX/voice; battery/live GPS accuracy on device with this specific APK.
- **BLOCKED**: none at build/install time. The last open item is confirming both phones reach
  `10.140.129.253:3000` from their own browsers.

## Key caveats

- **IP is baked-in**: `10.140.129.253` lives in both `app/.env` and the network-security config.
  If the Mac's address on the Wi-Fi changes (DHCP), **rebuild** (§5). Do not assume automatic IP
  handling — there is none.
- The Mac must stay on this Wi-Fi with the backend running for the whole demo.
- First install on a phone that already has the debug app **requires uninstalling it** (§9-2).