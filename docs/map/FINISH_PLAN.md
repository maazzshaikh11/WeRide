# FINISH PLAN — the only ordering that applies

This replaces every earlier ordering and stop rule.

## Rules

- No new simulator scenarios, sweeps or gate redefinitions. Use the existing gates and
  defaults. **"Good enough" = the gate passes or is within 20 %; otherwise the flag stays
  OFF, record it, move on.**
- Each item is small enough to commit in one run. Split it if not.
- Commit green (tsc, lint, touched suites), tick `PROGRESS.md`, 3 lines in `MAP_REPORT.md`,
  next item.
- Never claim a device check that was not run: mark it **UNVERIFIED**.

## PHASE A — visible results (in order)

- **A1** C4 minimal in `navPipeline`: association radius `clamp(2.5 × accuracy, 10, 35)`,
  35° heading compatibility above 3 m/s, 8 s dead-reckon on deviation then a 600 ms
  release, re-snap after 3 consecutive fixes. Defaults only, no sweep. *(Status: done in
  code + S6/S11/S15 tests; keep as the baseline for A2.)*
- **A2** `navState` adapter; wire the follow camera AND the own marker behind
  `nav.pipeline`; flip it ON when S6, S11 (active route) and G1–G3 pass.
- **A3** Own marker, **layer mode only** (skip overlay mode): avatar via `riderMarkerLook`,
  heading chevron, accuracy halo, "you" ring; delete the old puck layers; a solo ride
  shows only this.
- **A4** Crew layer: one ShapeSource at ≤30 Hz driven by `motionTrack`, upright avatar +
  separate heading arrow, z-order own > SOS > speaking > others, every existing state
  preserved, first sample no slide-in, snap on reconnect.
- **A5** Foreground service for active rides (dependency check first; if it fails, record
  and skip) so GPS and the 1 Hz tick survive screen-off.
- **A6** `gpsWeak` chip + dead-reckoning wiring (`nav.gpsWeak`).
- **A7** Speed-adaptive zoom (`nav.zoom`) from the existing `ZOOM_TABLE`.
- **A8** QA APK command, flag table, device checklist. Then continue to Phase B.

## PHASE B — after A8

- **B1** ETA from remaining step durations; off-route threshold scaled by speed; arrival HUD.
- **B2** Ola `freeSnap` for off-route riding (server proxy, batched, 429 backoff).
- **B3** Off-screen rider indicators; rider strip; `RIDER_FOCUS`.
- **B4** Alternates drawn and previewable (local preview only).
- **B5** Voice guidance (dependency check; skip if it fails).

## DEFERRED — do not touch

Search / saved places, auto day/night, offline/traffic/satellite, accessibility labels,
`tracking.predictPublish`, any further tuning sweep.

## When to ride

Install the APK after A8. Judge three things: does the puck stay on the line through
turns and slow stretches; is the heading arrow stable and the pack smooth; does tracking
keep running with the screen off. If something looks wrong: Diagnostics → Copy → send
the text.
