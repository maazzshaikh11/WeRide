# Audit Findings Fix — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace every demo stub found in the 2026-10-24 audit ("WeRide Code Review: Demo Logic & Shortcuts Report") with honest, working behavior: real FL training, fail-loud route degrade in production, validated Mapbox token, pluggable background-geolocation license, minted TURN credentials, and a delivery-confirmed SOS SMS path.

**Architecture:** All fixes are in-repo changes to the packages each finding lives in (modules/fl-voice, modules/routing-eta[+server], modules/tracking, modules/hazard-sos, app). The FL fix reuses the already-real `FedProxTrainer`/`LinearModel`/`FlDataStore`/`DeltaGenerator`/`DpMasking` instead of writing new learning code. The route fix is a request-time guard around the existing provider/degrade branch. TURN minting is a new tiny REST handler on the existing authenticated server; the client swaps static env creds for a fetch of short-lived HMAC coturn credentials. Contracts are NOT changed (no new frozen fields; degrade guard answers 503).

**Tech Stack:** TypeScript (ts-jest per package), ESM Node server (node --test), Kotlin (Android native, manual verification only), react-native-dotenv `@env`.

**Spec:** the audit report in this conversation (title above). User-approved scope decisions:
1. **FL = honest training only** — `trainLocal` calls the real FedProx trainer with real samples; no data-collection wiring, no scheduler, UI stays honest (status line stays null until a round is logged).
2. **Route degrade = fail loud in production** — 503 when the provider is unavailable in prod; degraded straight-line only in dev or with an explicit opt-out env.
3. **TURN = minted creds now** — server-side HMAC coturn credentials, static secret removed from the APK.

## Global Constraints

- Multi-package repo, no workspace root: every touched package gets its own `npm install` and the full **lint → typecheck → test** order (AGENTS.md), run inside that package directory.
- `modules/routing-eta/server` is ESM (`"type": "module"`), tested with `node --test`, no Jest.
- Do not edit `contracts/` and do not add new fields to frozen response schemas — the degrade fix returns an error status instead.
- No new runtime dependencies: HMAC via `node:crypto`; DP noise already in `DpMasking`.
- Cross-package imports use `@app/*`, `@tracking/*`, `@hazard/*`, `@flvoice/*` aliases — never relative `../../`.
- TS modules use `console.warn/error` for diagnostics (eslint `no-console: warn`); additions follow that.
- `app/.env` and `google-services.json` stay gitignored (already ignored; nothing new gets committed).
- Kotlin changes are verified by `npm run lint/typecheck/test` only on the JS side; native build needs a device build (`cd app/android && ./gradlew assembleDebug`) — run once at the end, don't gate on it in CI steps.

## Review Focus

- **Consent flips mid-round:** a rider turning "Improve ETAs" off between fetch and submit must not upload. Pin: it('skips submit when consent turned off', app/__tests__/flGating.test.tsx) — existing test, must keep passing.
- **Provider error (not just missing creds) in production:** `.getMapboxToken` unset *or* a thrown transport error must both end in 503, never a straight-line route. Pin: two handleRoute cases in `server/test/route_providers.test.js` (provider-returns-null, provider-throws under NODE_ENV=production).
- **Sample/weight dimension mismatch:** model size comes from the server's global payload; a stale sample buffer of the wrong featureCount must throw with the exact FlDataStore/Trainer message rather than submit garbage. Pin: it('throws on featureCount mismatch', modules/fl-voice/test/flVoice.test.ts).
- **TURN endpoint unreachable/unconfigured:** the voice channel must still join with STUN only (no crash, one warn), never fail the join. Pin: it('returns undefined when /vox/turn fails', app/__tests__/turnService.test.ts).
- **SMS receiver never fires (OEM quirk):** the send must time out to `unknown` and unregister its receiver (no leak, no stuck promise). Pin: it('maps timeout to unknown outcome', app/__tests__/sosSms.test.ts) — JS side mapping; native timeout behavior is verified on device.

---

### Task 1: FL client trains for real (`modules/fl-voice` + test updates in `app`)

**Files:**
- Modify: `modules/fl-voice/src/fl/flClient.ts` (trainLocal L164–173, runRound L302–307, FlClientParams L19–33)
- Modify: `modules/fl-voice/test/flVoice.test.ts` (add a describe for the new API)
- Modify: `modules/fl-voice/test/flClientAuth.test.ts` (recalc what runRound does with no samples)
- Modify: `app/__tests__/flGating.test.tsx` (L37–66 expectations) and `app/src/services/flService.ts` (pass-through `store` param)

**Interfaces:**
- Consumes: `FedProxTrainer.train(model, globalWeights, samples): TrainingResult {weights, localLoss, sampleCount}` (`src/fl/fedprox.ts`); `LinearModel({featureCount}).setWeights(Float32Array)` (`src/fl/linearModel.ts`); `DeltaGenerator.computeDelta(local, global): Float32Array` (`src/fl/delta.ts`); `FlDataStore.getBatch(count): FlSample[] / size(): number` (`src/fl/flDataStore.ts`); `DpMasking.apply(delta)` and `DpMasking.encode` (already real, unchanged).
- Produces: `export interface TrainLocalResult { delta: Float32Array; localLoss: number; sampleCount: number }`; `trainLocal(epochs: number): Promise<TrainLocalResult | null>` — `null` when `!enabled` **or** the local store is empty (and then `runRound` must not submit); `FlClientParams` gains optional `store?: { getBatch: () => FlSample[] }` (default: an adapter creating `FlDataStore` internally); `createFlClient` gains an optional `store` pass-through for tests.

Semantics pinned by the spec (audit + answers):
- delta = `DeltaGenerator.compute(trainedWeights, globalWeights)`, then `masking.apply` **once** (the masked delta goes into `TrainLocalResult.delta`; `submit()` keeps encoding only — do not re-apply noise).
- Model sized by the server payload: `featureCount = globalWeights.length - 1` (last weight is the bias); a mismatch with stored sample features propagates the trainer's throw (fail loud).
- `runRound`: fetch global → train → **skip** (warn once, no submit, round not advanced) when `null`.

- [ ] **Step 1: Write the failing tests** in `modules/fl-voice/test/flVoice.test.ts` (new `describe('FlClient.trainLocal trains for real', …)`, reuse the existing fetch/MMKV mock style at the top of that file; AGENTS.md testMatch puts all module tests under `test/`):

```ts
const store12 = { getBatch: () => FlDataStore.generateSynthetic(12, 42, 2) };
const store0  = { getBatch: () => [] };
it('trains on real samples and reports real numbers', async () => {
  const c = new FlClient({ clientId: 'c', serverUrl: 'http://s', isEnabled: () => true, store: store12 });
  const r = await c.trainLocal(2);
  expect(r).not.toBeNull();
  expect(r!.sampleCount).toBe(12);
  expect(Number.isFinite(r!.localLoss)).toBe(true);
  expect(r!.delta.length).toBe(3);                       // 2 features + bias (global [0.1,0.2,0.3])
  expect(r!.delta.some((v) => Math.abs(v) > 1e-3)).toBe(true); // real gradient, not zeros
  const l2 = Math.sqrt(r!.delta.reduce((s, v) => s + v * v, 0)); // inline: no L2 helper exists in the package
  expect(l2).toBeLessThanOrEqual(1.5); // clipped to maxNorm 1.0 ± noise
});
it('skips the round when the store is empty', async () => {
  const c = new FlClient({ clientId: 'c', serverUrl: 'http://s', isEnabled: () => true, store: store0 });
  expect(await c.trainLocal(2)).toBeNull();
  await c.runRound();
  // only GET /fl/global happened — no submit, no fabricated loss
});
it('throws on featureCount mismatch', async () => {
  const bad = { getBatch: () => FlDataStore.generateSynthetic(4, 42, 7) };
  await expect(new FlClient({ clientId: 'c', serverUrl: 'http://s', isEnabled: () => true, store: bad }).trainLocal(1))
    .rejects.toThrow(/feature count|Weight count|mismatch/i);
});
```
Run: `cd modules/fl-voice && npx jest test/flVoice.test.ts -t 'trains for real'`
Expected: FAIL (trainLocal returns zeros / length, runRound still submits)

- [ ] **Step 2: Implement** in `flClient.ts` per the Interfaces/Semantics blocks (imports: `FedProxTrainer`, `LinearModel`, `DeltaGenerator`, `FlSample` are all already exported from this package). Remove both `TODO` comments (file header L12 and L170).
- [ ] **Step 3: Run the package suite**: `cd modules/fl-voice && npm run lint && npm run typecheck && npm test` — fix the retargeted expectations in `test/flClientAuth.test.ts` (with the default empty store, `runRound()` now performs only `GET /fl/global`; keep the auth-header assertions on that call). Expected: all PASS.
- [ ] **Step 4: Update the app-side tests** in `app/__tests__/flGating.test.tsx`: disabled path → `expect((await c.trainLocal(1))).toBeNull()` (L43); the `createFlClient` learn-on test (L53–66) → inject a 2-sample stub store via the new `store` param and assert exactly `['http://s/fl/global', 'http://s/fl/submit']`; learn-off → no calls. `app/src/services/flService.ts`: `createFlClient(params: Omit<FlClientParams, 'isEnabled'> & { store?: ... })` passes `store` through.
- [ ] **Step 5: Run app suite**: `cd app && npm run lint && npm run typecheck && npm test`
- [ ] **Step 6: Commit** `git add modules/fl-voice app/__tests__/flGating.test.tsx app/src/services/flService.ts && git commit -m "fix(fl): trainLocal runs FedProx on real samples; runRound skips when there is nothing to train on"`

### Task 2: `/route` refuses straight-line degrade in production (`routing-eta/server`)

**Files:**
- Modify: `modules/routing-eta/server/astar.js` (degraded branch L396–417)
- Modify: `modules/routing-eta/server/test/route_providers.test.js` (add cases, following its existing provider mock pattern)

**Interfaces:**
- Produces: `export function refuseDegradedRouting(env: NodeJS.ProcessEnv): boolean` → `env.NODE_ENV === 'production' && env.ALLOW_DEGRADED_ROUTE !== '1'`. `handleRoute` calls it inside the degraded `else` branch **before** building the response.

- [ ] **Step 1: Write the failing tests** (route_providers.test.js, reusing its existing provider-override mechanism):

```js
// NODE_ENV=production, provider unavailable  -> 503 { error: 'routing provider unavailable' }
// NODE_ENV=production, ALLOW_DEGRADED_ROUTE=1 -> 200, straight-line response (today's behavior, opt-out)
// NODE_ENV=development, provider unavailable  -> 200, straight-line response
it('refuses to serve a straight-line route in production (and honours ALLOW_DEGRADED_ROUTE)', …)
```
Run: `cd modules/routing-eta/server && node --test test/route_providers.test.js` — Expected: new cases FAIL.
- [ ] **Step 2: Implement** `refuseDegradedRouting` + the early `return res.status(503).json({ error: 'routing provider unavailable' })` in the degraded branch, after the existing `console.warn`.
- [ ] **Step 3: Run server tests**: `cd modules/routing-eta/server && npm test` — Expected: PASS (startup/security suites untouched).
- [ ] **Step 4: Commit** `git add modules/routing-eta/server/astar.js modules/routing-eta/server/test/route_providers.test.js && git commit -m "fix(route): 503 instead of silent straight-line degradation when NODE_ENV=production"`

### Task 3: Validate the Mapbox token before the map mounts (`app`)

**Files:**
- Create: `app/src/services/mapboxConfig.ts`
- Modify: `app/src/screens/map/MapScreen.tsx` (L31 import + L97 init)
- Modify: `app/src/screens/garage/parts/TicketMap.tsx` (default token arg)
- Test: `app/__tests__/mapboxConfig.test.ts`

**Interfaces:**
- Produces: `export function validateMapboxToken(token: string | undefined | null): boolean` — exactly `/^pk\.[A-Za-z0-9_.-]{20,}$/` (Mapbox public-token shape, which has a second dot before the signature; empty/undefined/false are false).

- [ ] **Step 1: Write the failing test**:
```ts
it('accepts the two-dot public token shape and rejects empty/missing/malformed', () => {
  expect(validateMapboxToken('pk.synthetic_mapbox_public_format_checks.ProductPLKSAZG2xqQvoYWLa')).toBe(true);
  expect(validateMapboxToken(undefined)).toBe(false);
  expect(validateMapboxToken('')).toBe(false);
  expect(validateMapboxToken('sk.private-shaped-token-xxxxxxxxxxxx')).toBe(false);
  expect(validateMapboxToken('pk.abc')).toBe(false);
});
```
Run: `cd app && npx jest mapboxConfig` — Expected: FAIL (module missing).
- [ ] **Step 2: Implement** `mapboxConfig.ts` (one function, one regex — nothing else).
- [ ] **Step 3: Wire it**: `MapScreen.tsx` —
```ts
const tokenOk = validateMapboxToken(MAPBOX_TOKEN);
MapboxGL.setAccessToken(tokenOk ? MAPBOX_TOKEN : '');
if (!tokenOk) console.warn('[map] MAPBOX_TOKEN missing or malformed — tiles/turn-guidance will not render');
```
`TicketMap.tsx` — `token = validateMapboxToken(MAPBOX_TOKEN) ? MAPBOX_TOKEN : null` so the sketch fallback is used when the token is broken (it already degrades on `null`).
- [ ] **Step 4: Run** `cd app && npm run lint && npm run typecheck && npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `git add app/src/services/mapboxConfig.ts app/src/screens/map/MapScreen.tsx app/src/screens/garage/parts/TicketMap.tsx app/__tests__/mapboxConfig.test.ts && git commit -m "fix(map): never hand Mapbox an unvalidated token"`

### Task 4: Background-geolocation license via Android manifest + single env-typing module (`app`)

**Discovery (pre-dispatch, verified at HEAD):** `react-native-background-geolocation` 4.16.0 has NO JS/TS license config field and no `register()` API — the license is a build-time AndroidManifest meta-data entry (`com.transistorsoft.locationmanager.license`); DEBUG builds work without it, RELEASE builds fail without it. So the fix is manifest + gradle plumbing, and `modules/tracking` is NOT touched here (a JS `licenseKey` option would be dead code — do not add one).

**Files:**
- Modify: `app/android/app/src/main/AndroidManifest.xml` (add the SDK's license meta-data under `<application>`)
- Modify: `app/android/app/build.gradle` (inject the value via manifest placeholder, sourced from env/gradle property, never committed)
- Delete: `app/.env.d.ts` (its content merges into `app/env.d.ts`; both currently re-declare `@env` — keep the one at `app/env.d.ts`)
- Modify: `app/env.d.ts` (merge to this single source; keep only MAPBOX_TOKEN, SOCKET_URL, ROUTING_URL, GOOGLE_MAPS_API_KEY — do NOT add BGEO_LICENSE_KEY here, it is a gradle build-time value, not a JS `@env` value; drop TURN_* in Task 6's step — coordinate there)
- Modify: `docs/SETUP_CREDENTIALS.md` (document `BGEO_LICENSE_KEY` for release builds)

**Interfaces:**
- Manifest: `<meta-data android:name="com.transistorsoft.locationmanager.license" android:value="${BGEO_LICENSE_KEY}" />` inside `<application>`.
- `app/android/app/build.gradle` (defaultConfig): `manifestPlaceholders += [BGEO_LICENSE_KEY: (System.getenv("BGEO_LICENSE_KEY") ?: project.findProperty("BGEO_LICENSE_KEY") ?: "") as String]`.
- Empty value keeps DEBUG behavior (SDK works debug unlicensed); RELEASE without a real key is the honest failure the SDK already raises, and docs now tell the owner where the key goes.

- [ ] **Step 1: Manifest + gradle** per Interfaces. Match the surrounding manifest/gradle style exactly (indentation, where the existing deeplink meta-data sits).
- [ ] **Step 2: Env typing merge**: delete `app/.env.d.ts`, move its still-relevant consts into `app/env.d.ts` (dedupe against `app/env.d.ts`'s existing entries). Run `cd app && npm run typecheck` (nothing imports `.env.d.ts` — grep first to confirm).
- [ ] **Step 3: Docs** in `docs/SETUP_CREDENTIALS.md`: one section — what the key is, where it goes (env at gradle build time or gradle.properties, not committed), and the DEBUG-free/RELEASE-paid behavior.
- [ ] **Step 4: Verify**: `cd app && npm run lint && npm run typecheck && npm test` (no TS behavior change expected — it must stay green); manifest validity is checked by the Task 9 device build (`./gradlew assembleDebug`), not here.
- [ ] **Step 5: Commit** `git add app/.env.d.ts app/env.d.ts app/android docs/SETUP_CREDENTIALS.md && git commit -m "build(android): bg-geo license via manifest placeholder; single @env typing module"`

### Task 5: Minted TURN credentials, server side (`routing-eta/server`)

**Files:**
- Create: `modules/routing-eta/server/vox_turn.js`
- Modify: `modules/routing-eta/server/app.js` (route registration ~L77), `server/security/config.js` (limits.turn)
- Test: `modules/routing-eta/server/test/vox_turn.test.js`

**Interfaces:**
- Produces (server): `mintTurnCredentials(secret: string, ttlSeconds = 3600, now = Date.now()): { username: string; credential: string }` — coturn `use-auth-secret` scheme: `username = String(Math.floor(now/1000) + ttlSeconds)`; `credential = crypto.createHmac('sha1', secret).update(username).digest('base64')`.
- `voxTurnHandler(req, res)`: env gate `TURN_AUTH_SECRET` + `TURN_URLS` → `503 { error: 'turn not configured' }`; otherwise `200 { urls: TURN_URLS.split(','), username, credential, ttl: 3600 }` (client adds the `?transport=tcp` variant as today).
- REST route: `app.get('/vox/turn', auth, turnLimit, voxTurnHandler)` with `turnLimit = rateLimitByUid(new KeyedLimiter(config.limits.turn))`; `config.limits.turn = { capacity: num(env.RL_TURN_PER_MIN, 20), refillPerSec: num(env.RL_TURN_PER_MIN, 20) / 60 }`.

- [ ] **Step 1: Write the failing tests** (`vox_turn.test.js`, `node:assert` style like the other suites):
```js
// mint: deterministic for a fixed `now`, credential === HMAC-SHA1(secret, username) base64, username = expires epoch seconds
// handler: TURN_URLS/TURN_AUTH_SECRET set -> 200 {urls:['turn:x:3478'], username, credential, ttl:3600}
// handler: unset -> 503 { error: 'turn not configured' }  (also: NODE_ENV=production must never leak a fake config)
```
Run: `cd modules/routing-eta/server && node --test test/vox_turn.test.js` — FAIL.
- [ ] **Step 2: Implement** `vox_turn.js` + the app.js/config.js wiring exactly as in Interfaces (use `express`-agnostic plain handler — mirror `fl_proxy.handleFlGlobal`'s shape).
- [ ] **Step 3: Run server tests**: `cd modules/routing-eta/server && npm test` — PASS.
- [ ] **Step 4: Commit** `git add modules/routing-eta/server && git commit -m "feat(vox): /vox/turn mints short-lived HMAC coturn credentials"`

### Task 6: TURN client fetch, static creds removed from the APK (`app`)

**Files:**
- Create: `app/src/services/turnService.ts`
- Modify: `app/src/hooks/useVoiceChannel.ts` (delete `TURN_*` import + `turnIceConfig`, call the service in `startVoice` before constructing Vox)
- Delete: `app/__tests__/turnIce.test.ts`; Create: `app/__tests__/turnService.test.ts`
- Modify: `app/env.d.ts` (drop TURN_URL/TURN_USER/TURN_SECRET — DoD of Task 4's consolidation)

**Interfaces:**
- Consumes: `GET /vox/turn` from Task 5 (base URls = `SOCKET_BASE_URL` from `../services/endpoints.ts`), `authedFetch` from `../services/idToken`, `VoxIceConfig` from `@flvoice/vox/voxClient`.
- Produces: `export async function fetchTurnIce(baseUrl: string): Promise<VoxIceConfig | undefined>` — `undefined` on any non-ok/network failure or when the response lacks username/credential (log one `console.warn`, join continues STUN-only). Module-level cache keyed by server TTL: `expiryMs = Number(username)*1000`; refetch when now ≥ expiryMs − 60_000. Response `{urls:[…]}` feeds `turnServers: [{ urls: [...u, `${u}?transport=tcp`], username, credential }]` (same shape `buildIceServers` consumes today).

- [ ] **Step 1: Write the failing test** (`turnService.test.ts`, mock `global.fetch` like turnIce.test.ts):
```ts
it('builds ice config with the tcp variant and caches until expiry', …)   // two fetches, one call
it('returns undefined on 503 / bad payload and keeps STUN-only', …)
```
Run: `cd app && npx jest turnService` — FAIL.
- [ ] **Step 2: Implement** `turnService.ts`; change `startVoice` to `const ice = await fetchTurnIce(SOCKET_BASE_URL);` inside the already-async start flow (after the mic grant, before `new Vox({... ice ...})`); delete `turnIceConfig` and the `@env` TURN import; delete `turnIce.test.ts`.
- [ ] **Step 3: Run** `cd app && npm run lint && npm run typecheck && npm test` (loudspeaker/voice-channel suites must still pass).
- [ ] **Step 4: Commit** `git commit -m "fix(voice): fetch minted TURN creds at join; static secret out of the bundle"`

### Task 7: SOS SMS reports what actually happened (Kotlin + JS + overlay)

**Files:**
- Modify: `app/android/app/src/main/java/com/weride/SmsModule.kt` (send flow)
- Modify: `app/src/services/sosSms.ts` (SmsStatus gains `'unknown'`; use the native result), `app/src/overlays/SosSentOverlay.tsx` (contactRow mapping L226–231)
- Test: `app/__tests__/sosSms.test.ts` (extend existing mocks)

**Interfaces:**
- Native promise now resolves `{ status: 'sent' } | { status: 'unknown', code?: number }`, rejects otherwise (permissions/exceptions as today). Mechanism: a PendingIntent broadcast (`Intent(ACTION)` + `PendingIntent.FLAG_IMMUTABLE`), a dynamically registered `BroadcastReceiver` resolving once on `RESULT_OK` (→ `sent`) / any other resultCode (→ `unknown`), a 15 s handler timeout → `unknown`, and an unconditional receiver teardown (`AtomicBoolean done`; unregister in both paths). Multipart branch: send per-part sentIntents; resolve `sent` only after all parts OK, else `unknown`. (The SOS body is one GSM part, so multipart is the rare path.)
- JS: `SmsStatus = 'sent' | 'failed' | 'blocked' | 'unsupported' | 'unknown'`; `sendSosSms` resolves `sent`/`unknown` from the native result and keeps `failed` on rejection.
- Overlay mapping addition between the `sent` and `blocked` rows: `status === 'unknown'` → `{ kind: 'done', title: `Sent to ${c.name}`, sub: 'Sent from this phone — delivery not confirmed', extra: c.number }` (matches the doc header "sent means the OS accepted the text", now actually enforced).

- [ ] **Step 1: Write the failing tests** in `sosSms.test.ts` (its existing NativeModules.Sms mock): resolve `{ status: 'sent' }` → outcome `sent`; resolve `{ status: 'unknown' }` → outcome `unknown`; reject → `failed`. Run `cd app && npx jest sosSms` — FAIL.
- [ ] **Step 2: Implement** the JS mapping + Kotlin flow + the overlay row.
- [ ] **Step 3: Verify** `cd app && npm run lint && npm run typecheck && npm test`; native compile once: `cd app/android && ./gradlew assembleDebug` (device verification stays manual — note in the PR description).
- [ ] **Step 4: Commit** `git commit -m "fix(sos): SMS outcome reflects the carrier sent-receipt, not fire-and-forget"`

### Task 8: Retire dead mock producers from module public exports (`tracking`, `hazard-sos`)

**Files:**
- Modify: `modules/tracking/src/index.ts` (delete line 9 `export { MockLocationProducer, MockSensorSource } …`)
- Modify: `modules/hazard-sos/src/index.ts` (delete lines 3–4 `export * from './services/mockHazardService'` / `mockSosService`)
- Modify: `modules/hazard-sos/src/services/mockHazardService.ts` — delete `writeMockHazardCluster` (L69–80) and `startMockHazardEmission` (L89–99); keep the pure generators the tests import directly. Add the one-line header note "test fixture — not exported, never writes to Firestore".
- Keep: `modules/tracking/src/demo.ts` + `mockLocationProducer.ts` (used by tests and the phase-5 console harness; no longer reachable via package root).

- [ ] **Step 1: Confirm nothing imports the root-path exports**: `grep -rn "@tracking'" app/src modules/*/src` and `grep -rn "from '@hazard'" app/src modules/*/src` — expected: specific subpaths only (`@hazard/services/...`, `@tracking/trackingService`…); fix any stragglers found.
- [ ] **Step 2: Make the edits.**
- [ ] **Step 3: Run both suites**: `cd modules/tracking && npm run lint && npm run typecheck && npm test`; `cd modules/hazard-sos && npm run lint && npm run typecheck && npm test` — Expected: PASS (tests import via relative paths).
- [ ] **Step 4: Commit** `git commit -m "chore: stop re-exporting mock producers; drop the fake-hazard Firestore writer"`

### Task 9: Whole-repo verification

- [ ] `cd app && npm install && npm run lint && npm run typecheck && npm test`
- [ ] `cd modules/{tracking,hazard-sos,routing-eta,fl-voice} && npm install && npm run lint && npm run typecheck && npm test` (each package separately)
- [ ] `cd modules/routing-eta/server && npm install && npm test`
- [ ] `cd app/android && ./gradlew assembleDebug` (SmsModule compile check)
- [ ] Commit any straggler fixes the runs surface.

## Deliberately out of scope (stays as-is, recorded decisions)

- `server/astar.js` `astar()`/`road_graph.js`/`hazard_penalty.js` remain dev/benchmark/test tooling — routing in production is provider-based by design; the degrade fix (Task 2) removes the silent path the audit flagged. No A* integration.
- `eta_model.js`: `avg_speed_limit` stays a documented 40 km/h placeholder (providers don't supply speed limits); the labeled heuristic fallback stays as resilience.
- `syncWorker.ts` `_syncCallCount` instrumentation stays (used by 5+ existing tests; zero runtime effect).
- FL data collection (`EtaDataCollector`) and round scheduling stay unwired; `flStatusLine()` stays null-when-nothing-logged (honest). These are the next feature, not a fix.
- The `helm:` server-side TURN secret itself is ops config (`TURN_AUTH_SECRET`, `TURN_URLS` in `server/.env` — already gitignored by `.env` loading).
