# Person C — Routing / Safety-Score Audit

**Date:** 2026-11-01
**Scope:** `modules/routing-eta/server` (A*, hazard penalty, safety score, deterministic A→B→D demo)
**Question:** exact `safety_score` of the original **A→B→D** path *after* hazard injection, *before* rerouting.

---

## Result

> **Verified value: `0.00`**

Both LaTeX placeholders should be replaced with the same value `0.00`.

| Location | Text |
|---|---|
| Abstract (PDF p. 6) | "the safety score of the previous path fell from 1.00 to **0.00**" |
| Section 7.2 – Case Study (PDF p. 44) | "the B-path safety score falls from 1.00 to **0.00**" |

Exact returned float is `0` (clamped); the unclamped raw score is `-0.896789205402083`.

---

## 1. Execution command

```bash
cd modules/routing-eta/server
node demo.js
```

## 2. Relevant terminal output (Stage 3 / Stage 5)

```
→ New route calculated: A → C → D
  Cost (with penalties): 10.780 km
→ Route comparison:
  Original path: A → B → D
  New path:      A → C → D
  Changed: YES ✓
  New Distance: 10.78 km (was 3.00 km)
  New ETA: 16.2 min (was 4.5 min)
  New Safety Score: 0.00 (was 1.00)
```

The demo **never prints** the safety score of the original B-path after hazard
injection — its `0.00` is the *rerouted* A→C→D path. The requested value was
therefore computed directly with the same production function and the demo's own
graph/hazard config (no source files modified):

```bash
cd modules/routing-eta/server
node --input-type=module -e "
import { astar } from './astar.js';
import { applyHazardPenaltiesToGraph } from './hazard_penalty.js';
import { calculateSafetyScore } from './safety_score.js';
const W={accident:5.0,oil_spill:4.0,debris:3.0,pothole:2.0,other:1.0}, R=500;
/* diamond graph, identical to demo.js createDiamondGraph() */
/* hazard: accident, hazard_score 0.8, at node B (0.001, 0.001) */
applyHazardPenaltiesToGraph(g,[hazard],R,W);
console.log(calculateSafetyScore(initial.path, g, [hazard], R, W));
"
```

Output:

```
initial path: A->B->D
rerouted path: A->C->D cost 10.780449
safety(original A->B->D, hazard, R=500): 0
safety(rerouted A->C->D, hazard, R=500): 0
raw unclamped original: -0.896789205402083
```

## 3. Calculation

Formula (`safety_score.js`):

```
score = clamp(1 - Σ(severity × hazard_score × (1 - d/R)) / maxExposure, 0, 1)
maxExposure = 5.0
```

Hazard: `accident` (severity 5.0), `hazard_score` 0.8, at node B (0.001, 0.001), R = 500 m.

| Node on B-path | Distance to hazard | Proximity `1 - d/R` | Exposure `5.0 × 0.8 × prox` |
|---|---|---|---|
| A | 157.25 m | 0.6855 | 2.74197 |
| B | 0.00 m | 1.0000 | 4.00000 |
| D | 157.25 m | 0.6855 | 2.74197 |

- Total exposure = **9.48395**
- Raw score = `1 - 9.48395 / 5.0` = `1 - 1.89679` = **−0.89679**
- Clamped to `[0, 1]` → **0** → formatted **0.00**

## 4. Audit findings

- **Tests:** `npm test` in `modules/routing-eta/server` → `# tests 284 / # pass 284 / # fail 0`.
- **Report claim is technically true but misleading at R = 500 m:** all four nodes
  (A, B, C, D) are within 500 m of the hazard. C is 222 m away; A/D are 157 m.
  So the "safe" rerouted path also scores **0.00**. At this radius rerouting
  reduces travel cost, not the safety score. Any implication that rerouting
  improved safety is not supported by the code at 500 m.
- **Saturation:** `DEFAULT_MAX_EXPOSURE = 5.0` while accident severity is also 5.0,
  so a single `hazard_score` 0.8 accident contributes 4.0 on its own; neighboring
  nodes push the total far past the clamp. Any radius ≥ ~222 m saturates to 0.00
  for this graph.
- **Sensitivity:** at the module default radius (100 m), A/D fall outside the
  radius and only B contributes → `1 - 4.0/5.0` = **0.20**.
- **Demo unit bug:** edge weights are `1.5` (written as km) but `astar.js`
  documents and uses **meters**. `pathDistance` sums penalized weights, so
  "New Distance: 10.78 km" is a cost, not a real distance. Does not affect the
  safety score.
- **Scoring granularity:** the demo scores via node-sampled `calculateSafetyScore`;
  the live `/route` path uses `calculateSafetyScoreForPoints` on densified points.
  Same formula, different sampling.
- **Penalty granularity:** `calculateHazardPenalty` tests only the edge midpoint,
  so an edge crossing a hazard near its endpoints can be missed.

## 5. Caveats

- `0.00` is a clamped value (raw −0.89679), not a computed zero.
- Both paths score `0.00` at 500 m; wording about rerouting "improving safety"
  should be reviewed against this.
- Only the server package was executed; app-side lint/typecheck and the client
  TS suite were not run (no code was changed).
