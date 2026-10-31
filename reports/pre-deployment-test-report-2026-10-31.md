# WeRide — Pre-Deployment Test Report (2026-10-31)

Environment: macOS host, Node v20.20.0. **No Android device lab** — device-level tests are 🔶 BLOCKED with the missing dependency stated. Everything else was executed against the repo packages (lint → typecheck → test per package) plus static security audits and a local server load/pen run.

Per-package hygiene (executed first, exact commands):
| Package | lint | typecheck | test |
|---|---|---|---|
| app | — (not run standalone) | — | — (not run standalone) |
| modules/tracking | PASS 0 err | PASS | **167/167** (incl. 2 scratch harnesses) |
| modules/hazard-sos | PASS 0 err | **FAIL — 34 errors, ALL from `app/src/*` inherited via `@app/*` alias** | **140/141** (1 stale FCM-payload test) |
| modules/routing-eta | PASS 0 err | PASS | **52/56** (4 test-vs-30s-budget drift) |
| modules/routing-eta/server | — | — | **279/280** (1 load-flake, passes solo) |
| modules/fl-voice | PASS 0 err | PASS | **223/223** |

## Matrix verdicts (40 tests)

### ✅ PASS (15)
- **A-01** EKF stability 40/80/120/140 km/h: max consecutive jumps **12.6 / 25.3 / 37.9 / 44.2 m** vs 50 m budget (`test/ekf.speedStability.scratch.test.ts`). Margin linear in speed; re-run harness after any Q/Doppler change.
- **A-02** 60 s dropout: DR drift **0.03 m**, snap-back **0.03 m**; `reacquire()` path proven with real 300 m drift (`rideRecovery.test.ts`). Deterministic harness caveat: real-IMU-noise DR error unquantified.
- **B-01** 5 reports @ ~11 m → **exactly 1 cluster** (`test/qa_b01_scratch.test.ts`).
- **B-03** CRDT race: OR-Set tag-union keeps both deltas; commutativity/idempotence/two-replica tests pass.
- **B-04** SOS persisted to MMKV *before* any network attempt; restart/cold-start re-read tests pass. Caveat: hazard reports are network-first (small loss window); proves mocked-MMKV, not a literal power cycle.
- **C-04** Debounce = clear+re-arm (storm → last request), 30 s request budget, server token bucket 30/min → 429 + Retry-After, stale cached hazard routes deliberately bypassed. Two currently-red tests are stale drift, tested mechanism passes.
- **D-01** FL upload payload = exactly `client_id, round_id, masked_weights_delta, local_loss, sample_count` — runtime validator + server whitelist + frozen contract. Zero coords/PII. (Observed: `client_id` linkable across rounds; `local_loss` is a data-fidelity leak vector.)
- **D-05** VOX fallbacks: join 5 s, disconnected-rescue 15 s, watchdog 5 s, cooldown 10 s, honest `'error'` state; TURN 503 when feature off. Gap: join-*timeout* branch untested.
- **E-01** Mapbox `pk` token absent from all committed artifacts (`.env` gitignored, placeholders only in `.env.example`, strings.xml clean, sk download token in `~/.gradle/gradle.properties`). Decompile-level scan **not executable** (no release APK on this box). Side-finding: `GOOGLE_MAPS_API_KEY` + TURN credentials in `app/.env` **are inlined into the JS bundle** by the same build-time mechanism.
- **E-10** minify+shrink+R8 ON, real proguard rules, Hermes ON, release build refuses w/o release signing.
- **E-11** arm64-v8a included (RN 0.73 default ABI list), universal APK.
- **E-12** No pinning (documented decision) but NSC = cleartext-off + system-anchors-only → user CA MITM proxies (Charles/Burp default) are rejected by the platform. Runtime proxy test still pending on device.
- **F-02** Load smoke N=200: **200/200 connects**, join acks p50 5 ms / p95 8 ms, room-echo RTT p95 28 ms, fanout 1990/200·5 arrivals = exactly expected, **0 drops**, RSS +416 KB, server alive. Caveats: loopback + dev-auth (prod JWT verify adds ms/handshake).
- **F-03** Pen: unauth → 401 on every route; `$gt`/`$ne` object injection → 400; script-string payloads → 400; no-token/garbage sockets rejected; forged `rider_id` rejected w/ zero delivery; `lat:999` dropped; rate limiters engage (authFail 20/min IP → 429, per-uid 30/min → 429), join bucket enforced.
- **F-04** No tokens/JWT in any socket/VOX/WebRTC payload (client & server greps + emit-site audit); auth only in handshake/header; server re-attests identity server-side.

### ❌ FAIL (14)
- **A-03** Spoof gates exist (NIS 5.99 latch → EKF ignores fix entirely, track-consensus, foresight: 2 km spoof leaves published position unmoved w/ `spoof_flag:true`) **but `isFromMockProvider` is read nowhere** — the matrix's mock-location scenario has no dedicated detection; plausible mock streams can evade heuristics. Device injection test additionally blocked.
- **A-05** Restore layers exist (recorder/EKF/HLC from MMKV by ride id) **but the ride id/`groupId` is not persisted** — no auto-resume of an in-progress ride after process death; user must re-enter the ride.
- **B-02** Offline SOS → MMKV → reconnect-sync works (restart + cold-start tests), **but no priority mechanism exists** (grep `priority` → 0 hits; SOS flushes *after* hazard reports in `syncWorker.ts:366`).
- **B-06** offline→online transition lock + doc-id idempotency exist, **but `queueEnqueue` does not dedupe by op id**; toggling connectivity twice with ops queued is untested (device dual-SIM part blocked).
- **C-01** **Hazard-triggered recalcs are scheduled without `force: true`** (`app/src/screens/map/overlays/RouteOverlay.tsx:274`), so a hazard appearing within 30 s of the last recalculation is silently dropped by the request budget (`routingClient.ts:93` doc contradicts the code) → up to 30 s delay vs the ≤10 s pass condition. Server avoidance itself proven (diamond reroute test, ≤1 s enforced). Fix: one word.
- **C-02** Real LightGBM model shipped (841 KB `training/eta_model.txt`, Flask sidecar, 2 s abort, degrades to heuristic) **but CI never executes the real model and no ±15% tolerance/accuracy test exists anywhere** — ETA correctness unverified; only fallback exercised in tests.
- **C-03** Boundary guards incomplete: unreachable goal + cycles fine (scratch probe), but **ghost goal id / edge-to-missing-node crash with `TypeError`** instead of returning null (`astar.js:63-66`; sibling `hazard_penalty.js` *does* guard).
- **D-03** **No ε parameter exists** (grep `epsilon` → 0): DP is heuristic clip C=1.0 + σ=0.01 (test-pinned), no accounting; privacy spec itself defines no numeric bound.
- **D-04** Static numbers fail the bar: noise norm ≈ **2.4% of delta norm** (SNR 41–100× per coordinate); no inversion-defense analysis anywhere; stale-sample reuse lets noise averaging ~√N over rounds. Attack sim requires an ML bench (unavailable).
- **D-06** No codec handling at all — no allowlist/munge/fallback; SDP relayed verbatim (platform-default Opus).
- **E-02** **Play Integrity / App Check / attestation: not implemented anywhere**.
- **E-04** Silent catches on safety paths: ride-service start/stop swallow, JS `rideForegroundService` empty catch, presence & SOS-trigger `.catch(() => undefined)` at `MapScreen.tsx:277/792`, RouteOverlay log-only. Audio/SMS/hazard/end-ride DO surface correctly.
- **E-09** MMKV write failures are swallowed silently (`rideRecorder.ts:342` best-effort, `pendingLogs.ts:41` no catch at all) — **no low-storage user warning path**.
- **G-01** **No crash SDK at all** (no Crashlytics/Sentry in deps, gradle plugin, or init) — release crashes invisible.

### 🔶 BLOCKED (11) — dependent on hardware/store access
- **A-04** (device revocation) static: degrade + PermsSheet re-prompt at ride start; **no mid-ride permission re-check listener**. Needs Android device.
- **B-05** (mid-transfer cut) design is atomic by construction (deterministic doc IDs + batch commit, retry-forever queue) but needs real-Firestore/network-lab validation; no transaction/idem keys.
- **D-02** 30-min road test w/ tower handoffs + VAD false-trigger; static VAD design matches spec (noise gate + hold time + high-pass/spectral). Needs a motorcycle + road.
- **E-03** Mapbox token URL/package restriction — **needs the Mapbox dashboard** (unverified critical).
- **E-05/E-06** Doze/FGS/FCM soak — FGS (location type + START_STICKY) implemented; **FCM `onMessage`/channel handling absent** (arrivals ride a Firestore listener instead). Needs device.
- **E-07/E-08** cold start & 1 h ANR soak — need minimum-spec device/emulator.
- **F-01** 3 h token-expiry ride — Firebase SDK auto-refresh is platform default; needs auth-emulator device run.
- **G-02/G-03** Accessibility scanner + Play Console assets — need device/console.

## Deployment readiness summary
- Total: **40** — ✅ 15 / ❌ 14 / 🔶 11
- **Critical failures (must resolve):** C-01 force-bypass bug · E-02 Play Integrity absent · E-04 silent catches on safety paths · G-01 crash telemetry absent · A-03 mock-provider detection gap · B-02 SOS priority missing · C-02 ETA accuracy unverifiable · **D-02 + E-03 remain unexecuted criticals**.
- **Accepted risks (mitigation/plan):** A-05 auto-resume gap, B-05/B-06 redundancy layers, C-03 guard fix, D-03/D-04 DP budget+margin, D-06 codec, E-09 MMKV warnings, E-05..E-08/F-01 pending device validations, F-02 prod-JWT cost caveat, E-12 pinning pre-decided, hygiene: 5 red stale/failing tests + hazard-sos CI typecheck contamination (`@app/*` pulls app/src errors) + `.env` secrets (Google key, TURN creds) inlined in bundle.
- **Verdict: 🔴 NOT READY** — 7 critical-family failures/unverifiable controls + 2 unexecuted criticals; hardware blockers cannot be resolved from this machine.

Test artifacts added (passing, kept as regression tests): `modules/tracking/test/ekf.speedStability.scratch.test.ts`, `modules/tracking/test/ekf.dropout.scratch.test.ts`, `modules/hazard-sos/test/qa_b01_scratch.test.ts`, `modules/routing-eta/server/test/_qa_scratch_boundary.test.js`. No production code changed (`git status` shows only these + pre-existing app/ work from another session).
