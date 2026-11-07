# Map progress — the only file to read at the start of a turn

Plan: `docs/map/FINISH_PLAN.md` (authoritative ordering and stop rules).
Spec: `docs/MAP_MASTER_SPEC.md` · History: `docs/map/MAP_REPORT.md`.

Rules: do the next unchecked item, commit green, tick it here, 3 lines in the report.
"Good enough" = the gate passes or is within 20 %; otherwise the flag stays OFF and the
item is recorded as failed. No new scenarios, sweeps or gate redefinitions.

A `[x]` means implemented **and** its stated gate passed.

## PHASE A — visible results

- [x] **A1** C4 minimal in navPipeline: radius `clamp(2.5×acc, 10, 35)`, 35° heading above
      3 m/s, 8 s dead-reckon then release, 3-fix re-snap. Defaults, no sweep.
      Gates: S6 100 % (noise-free) / 90 % noisy, S11 100 % ≤ 2.5 m, S15 0 captures.
- [x] **A2** navState adapter; camera + own marker behind `nav.pipeline`; **flipped ON**
      (S6/S11/S15 pass, G1–G3 pass, liveFlow 35/35).
- [x] **A3** Own marker, layer mode only: `riderMarkerLook` avatar, heading chevron,
      accuracy halo, "you" ring; delete the old puck layers; solo shows only this.
- [x] **A4** Crew layer: one ShapeSource ≤30 Hz via MotionTrack (per rider), upright avatar
      + separate heading arrow, z-order own > speaking > others (GL) + SOS native on top;
      states preserved, first sample no slide-in, snap on reconnect. `crew.motion` ON.
- [x] **A5** Foreground service for active rides (dependency check first; record and skip
      if it fails) so GPS and the 1 Hz tick survive screen-off.
- [x] **A6** `gpsWeak` chip + dead-reckoning wiring (`nav.gpsWeak`).
- [x] **A7** Speed-adaptive zoom (`nav.zoom`) from the existing `ZOOM_TABLE`.
- [x] **A8** QA APK + flag table + device checklist. APK built (80.3 MB, 2 dex, 14:41); installation/device UNVERIFIED.

## PHASE B — after A8

- [x] **B1** ETA from remaining step durations; speed-scaled off-route threshold; arrival HUD.
- [~] **B2** (blocked: needs one live Ola /snap response — captured 2026-11-07 15:0x in `docs/map/snap-probe.json`; parser verified against it; `nav.freeSnap` still OFF per instruction)
- [x] **B3.1** off-screen crew chips (2 Hz bounds poll, bearing edge chips, tap → RIDER_FOCUS + auto-return).
- [ ] **B3.2** collapsible rider strip (route-sorted, SOS pinned, overflow > 8, hidden solo).
- [ ] **B3.3** `RIDER_FOCUS` gesture/FOLLOW return checks.
- [ ] **B4** Alternates drawn and previewable (local preview only).
- [~] **B5** voice guidance via our own Kotlin TextToSpeech (no new dependency): module + scheduler + settings entry done; `nav.voice` OFF until an audible device check — UNVERIFIED.

## DEFERRED — do not touch

Search / saved places · auto day/night · offline/traffic/satellite · accessibility labels ·
`tracking.predictPublish` · any further tuning sweep.

## Device checklist (spec §11) — UNVERIFIED

1 open/intro/skip · 2 glide + lower third · 3 overlay↔layer · 4 pack of 5 · 5 GROUP → 8 s ·
6 screen off 2 min · 7 off-screen chips/strip.
