# Algorithm Comparison — Measured Results

**Project:** WeRide
**Purpose:** side-by-side comparison of the algorithms used in each objective, with numbers produced by running the shipped code.
**Date of measurement:** 1 November 2026

> **Scope note.** No algorithm was modified to produce this report. Every number below comes from executing code already in the repository. Two measurement harnesses were added (test files only, no production code changed):
> `modules/tracking/test/ekfVsRaw.test.ts`, `modules/fl-voice/test/fedproxVsFedavg.test.ts`, plus the existing `modules/routing-eta/server/benchmark_astar.js` and `training/real_eta_metrics.json`.

---

## Summary

| # | Objective | Algorithms compared | Headline result |
|---|---|---|---|
| 1 | Tracking / anti-spoofing | EKF-fused position **vs** raw GPS | Parked: raw GPS wandered **644 m in 60 s**; EKF held **0 m**. Moving: raw **12.19 m** RMS, EKF **25.68 m** RMS (harness without IMU) |
| 2 | Routing / ETA | LightGBM **vs** distance-speed heuristic | MAE **4.72 min vs 8.11 min** (−42 %), R² 0.74 vs 0.48 on 53,814 real trips |
| 3 | Routing | A\* only | **No second algorithm exists** in the serving path. A\* latency: **0.006–0.007 ms** average, p99 0.101 ms |
| 4 | Federated learning | FedProx (µ>0) **vs** FedAvg (µ=0) | Both converge monotonically. Final MSE **0.00710 vs 0.00697** (+1.9 % for FedProx at µ=0.01) |

Two of the four objectives have a genuine two-algorithm comparison (1 and 2). Objective 3 has a single algorithm and is reported as a performance benchmark. Objective 4's comparison was run for this report.

---

## 1. EKF fusion vs raw GPS (Objective 1 — tracking & anti-spoofing)

### Method

Both modes are the real `TrackingService` (`modules/tracking/src/trackingService.ts`), driven by an identical, identical-seed GPS stream:

- **Raw mode** (`rawGps: true`) — the published position is the hardware fix, the pre-EKF behaviour.
- **Fused mode** (`rawGps: false`) — the shipped default: EKF predict/update + stillness (ZUPT) handling.

Two scenarios, 5 seeded runs each, mean reported:

- **Moving:** rider travels 600 m north at 5 m/s for 120 s; every fix has ±15 m uniform noise (1 Hz).
- **Parked:** rider is stationary for 60 s; every fix has ±30 m noise (1 Hz, poor indoor accuracy).

Error is measured against the true position at the moment of publication (time-aligned, not index-aligned).

### Results — moving rider

| Metric | Raw GPS | EKF fused |
|---|---|---|
| RMS error | **12.19 m** | 25.68 m |
| Mean error | **11.28 m** | 22.54 m |
| 95th percentile error | **19.14 m** | 43.30 m |
| Max error | **22.79 m** | 50.66 m |
| Track shake (deviation from true 5 m step) | 5.58 m | **5.00 m** |

### Results — parked rider

| Metric | Raw GPS | EKF fused |
|---|---|---|
| Points published (60 s) | 600 | 600 |
| Total distance reported while stationary | **644.42 m** | **0 m** |
| RMS error | 25.88 m | **0 m** |
| Max offset from true position | 35.72 m | **0 m** |

### Field evidence (real ride logs)

- 9 hours parked → the app logged a **467 m** "path" with **106 m** jumps between consecutive points, netting 5 m of real movement.
- Another parked ride logged **6.34 km** travelled while netting **1.1 m**.

### Interpretation — stated honestly

- **The filter's clear win is stationarity**, which was the app's real defect: raw GPS invents hundreds of metres of movement, the fused path publishes a frozen position.
- **While moving, this harness measures the EKF as *less* accurate than raw GPS.** The harness supplies no IMU samples (`popImuSample` returns `null`), so the EKF runs its degraded path: it dead-reckons on a lagging speed state, and the resulting position lag exceeds the noise it removes. On a real device the sensor stream supplies 10 Hz accelerometer/gyroscope data, which the on-device filter fuses; that case was **not** measured here and should not be claimed as a win.
- The honest conclusion for the report: *the EKF earns its place through stillness handling and spoof rejection; its moving-position accuracy in the no-IMU case was worse than raw GPS and needs on-device validation.*

---

## 2. LightGBM vs heuristic ETA (Objective 2 — routing & ETA)

Two ETA algorithms already ship in `modules/routing-eta/server/eta_model.js`:

1. **LightGBM model** — served by the Python sidecar (`training/sidecar.py`, model `training/eta_model.txt`).
2. **Heuristic** — `fallbackEta()`: `(distance_km / avg_speed_limit) × 60 + 1.0 × turns + 0.5 × hazards`, ×1.1 in peak hours (8–10, 17–19).

The server computes **both** on every `/route` call and returns `eta_minutes`, `eta_source`, `ml_eta_minutes` and `road_duration_min`.

### Accuracy on real trip data

Source: `modules/routing-eta/server/training/real_eta_metrics.json` — Chicago taxi trips (`chicago_taxi_94nw-re7c`), **53,814 real routes**, held-out test split.

| Metric | LightGBM | Heuristic | Distance-only |
|---|---|---|---|
| MAE (min) | **4.72** | 8.11 | 8.17 |
| RMSE (min) | **7.93** | 11.11 | 11.16 |
| R² | **0.74** | 0.48 | 0.48 |
| Median APE | **18.6 %** | 51.6 % | 52.4 % |

MAE improvement: **−42 %** vs the heuristic. Reproduced by `training/train_real_eta.py`; written up in `training/LightGBM-Training.md` §16.

**Caveat:** this is the training region (Chicago), not Mumbai. The model has never seen Indian traffic.

### Live, same route, both algorithms (Mumbai)

Captured from a local run of the shipped server (`ROUTING_PROVIDER=ola`, sidecar on `:5001`). Ground truth = Ola's own road duration.

| Route | km | turns | LightGBM (min) | Heuristic (min) | Ola road (min) | ML err | Heur err |
|---|---|---|---|---|---|---|---|
| Andheri → Bandra | 7.10 | 4 | 17.00 | 14.6 | 27.95 | −39 % | −48 % |
| BKC → Powai | 10.51 | 22 | 21.11 | 37.8 | 34.80 | −39 % | +9 % |
| Dadar → Colaba | 13.94 | 22 | 25.81 | 42.9 | 41.28 | −37 % | +4 % |
| Malad → Goregaon | 3.27 | 7 | 12.58 | 11.9 | 11.98 | +5 % | −1 % |
| Thane → Mulund | 11.38 | 20 | 21.29 | 37.1 | 25.60 | −17 % | +45 % |
| Borivali → Andheri | 16.33 | 26 | 28.36 | 50.5 | 55.72 | −49 % | −9 % |

**Honest reading:** on Mumbai the Chicago-trained model systematically under-predicts, while the distance+turn heuristic happens to land closer. This is a real finding, not a bug: it quantifies the need for regional training data — precisely the motivation for the federated-learning objective.

### Live API output (single call)

```json
{"eta_minutes":17,"eta_source":"model","ml_eta_minutes":17,"road_duration_min":27.95,"distance_km":7.1}
```

That single response contains both algorithms' answers for the same route.

---

## 3. Routing — A\* (single algorithm; performance only)

**There is no second routing algorithm in the serving path**, so no algorithm comparison can be reported here. The live `/route` handler ranks routing-provider candidates; A\* (`server/astar.js`) runs on synthetic graphs and is used by the tests and benchmarks, not by production traffic. The provider A/B switch (`ROUTING_AB_TEST`) compared Mapbox vs Ola **providers** and is dormant (no Mapbox credentials).

The measurable result is A\* latency (`node benchmark_astar.js 50`, 50 runs per case):

| Case | Average | P95 | P99 | Max |
|---|---|---|---|---|
| Diamond graph (9 nodes, route 0→8) | 0.006 ms | 0.017 ms | 0.101 ms | 0.101 ms |
| 3×3 grid | 0.007 ms | 0.010 ms | 0.011 ms | 0.011 ms |

All runs well under the 1000 ms SLA.

**If a routing comparison is required**, in increasing cost:

1. **A\* vs the degraded straight-line fallback** (`astar.js:330-350`) — both routes already exist in code; compares path quality on the same origin–destination.
2. **Ola provider vs Mapbox provider** — the A/B harness exists (`ROUTING_AB_TEST=true`); requires a Mapbox token, which the project no longer has.
3. **Grid A\* vs A\* with hazard penalties** (`applyHazardPenaltiesToGraph`) — both exist; measures the cost of safety-aware routing (extra distance vs hazard exposure).

None of these were run for this report.

---

## 4. FedProx vs FedAvg (Objective 4 — federated learning)

### Method

Uses the shipped `FedProxTrainer` and `LinearModel` unchanged. Server-side aggregation is the weighted-mean-by-sample-count rule from `modules/routing-eta/server/fedopt.js:84-95` (FedAvg / FedOpt-MVP), reproduced in five lines inside the harness because the server package is ESM outside this tsconfig.

- **Clients:** 5, non-IID — each client only observes one band of feature 0, so local optima conflict.
- **Model:** linear regression, 5 features + bias (6 parameters).
- **Local training:** 3 epochs, learning rate 0.1, batch 8, 120 samples/client.
- **Rounds:** 20. Global learning rate 1.0.
- **Metric:** MSE of the global model on a 600-sample uniform held-out set.

### Round-by-round MSE

| Round | FedAvg (µ=0) | FedProx (µ=0.01) | FedProx (µ=0.1) |
|---|---|---|---|
| 1 | 0.05516 | 0.05567 | 0.06044 |
| 5 | 0.02713 | 0.02734 | 0.02927 |
| 10 | 0.01666 | 0.01682 | 0.01820 |
| 15 | 0.01073 | 0.01088 | 0.01213 |
| 20 | **0.00697** | 0.00710 | 0.00820 |

Final MSE: FedProx µ=0.01 is **+1.9 %** worse than FedAvg; µ=0.1 is **+17.6 %** worse.

### Stress regime (many local epochs, few samples — the setting FedProx is designed for)

| Setting | Final MSE FedAvg | Final MSE FedProx (µ=0.01) |
|---|---|---|
| 10 local epochs, 40 samples/client | 0.00625 | 0.00638 (+2.1 %) |
| 20 local epochs, 25 samples/client | 0.00431 | 0.00451 (+4.6 %) |

### Interpretation — stated honestly

- **Both algorithms converge monotonically in every regime tested; FedAvg did not diverge in any of them.** The project documentation claims "FedProx converges where FedAvg diverges"; that claim is **not** reproduced by this measurement on a convex linear model with this non-IID split. It should be softened in the report.
- FedProx trades a small amount of final accuracy (1.9 %–4.6 % at µ=0.01) for **bounded client drift**: the existing test `flVoice.test.ts:550-573` verifies that a high µ keeps local weights close to the global model (`totalDistance < 100`), and `:577` verifies µ=0 behaves as plain SGD. That property matters for bursty, unequal client data and for straggler tolerance — not for final accuracy on a convex model.
- The defensible claim: *FedProx bounds client drift and remains stable under non-IID data, at a measurable accuracy cost of about 2 % on this model.*

---

## Reproduce

```bash
# 1. EKF vs raw GPS (prints EKF_VS_RAW and EKF_VS_RAW_PARKED tables)
cd modules/tracking && npx jest test/ekfVsRaw.test.ts --silent=false

# 2. FedProx vs FedAvg (prints FEDPROX_VS_FEDAVG and FEDPROX_STRESS tables)
cd modules/fl-voice && npx jest test/fedproxVsFedavg.test.ts --silent=false

# 3. A* latency
cd modules/routing-eta/server && node benchmark_astar.js 50

# 4. ETA accuracy on real trip data
cd modules/routing-eta/server/training && ./training/.venv/bin/python train_real_eta.py
cat modules/routing-eta/server/training/real_eta_metrics.json
```

---

## Limitations (state these if asked)

1. **EKF moving case has no IMU input.** The harness feeds GPS only; on a real phone the accelerometer/gyroscope stream is fused and was not measured. The parked result is robust; the moving result is a degraded-mode measurement.
2. **ETA accuracy numbers are from Chicago taxi data**, not the app's region. The live Mumbai table shows the model under-predicts there, which is reported rather than hidden.
3. **No labelled regional trip times exist**, so a Mumbai accuracy figure cannot be computed without collecting real rides.
4. **FedProx comparison uses synthetic non-IID data** and a convex linear model; no divergence was observed for either algorithm, so the "FedAvg diverges" claim is not supported.
5. **Routing has no second algorithm** in the serving path; only latency is reported.
