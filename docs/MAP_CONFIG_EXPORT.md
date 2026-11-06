# Map configuration, camera and marker logic — export for external review

Extracted from `app/` (React Native 0.73, TypeScript). Read-only summary; every snippet is verbatim from the
cited file:line. Scope: map provider, camera/position updates, animation/smoothing, marker/compass handling.
Unrelated UI and business logic deliberately omitted.

---

## 1. Map provider & initialization

**SDK:** `@maplibre/maplibre-react-native` `^10.4.2` (`app/package.json:15`) — MapLibre, **not** Mapbox/Google.
Tiles and style come from **Ola Maps (Krutrim)** vector styles.

> Stale comments at `app/src/screens/map/MapScreen.tsx:2` and
> `app/src/screens/map/overlays/RiderMarkerOverlay.tsx:32` still say `@rnmapbox/maps`; the installed runtime is
> MapLibre.

No `setAccessToken` call exists in `app/src` — auth rides inside the style JSON (`app/src/services/olaStyle.ts`):

```ts
// app/src/services/olaStyle.ts:92
export async function loadOlaStyle(styleName: string, apiKey: string) {
  const url = `${OLA_BASE}/${styleName}/style.json?api_key=${apiKey}`;  // api.olamaps.io/tiles/vector/v1/styles
  const style = injectApiKeyIntoStyle(await res.json(), apiKey);        // key into every URL
  await resolveVectorSources(style, apiKey);                            // inline TileJSON tiles (RN style mapper can't build `url` sources)
  return style;
}
```

Main map component and its defaults (`app/src/screens/map/MapScreen.tsx:793`):

```tsx
const FOLLOW_ZOOM = 17;    // locked close-up (spec: 17-18)
const FOLLOW_PITCH = 55;   // tilted, on-route perspective (MapLibre max 60)

<MapLibreGL.MapView
  style={styles.map}
  mapStyle={olaStyle ?? undefined}          // dark/light Ola style, loaded per theme
  onDidFinishLoadingMap={() => { setMapReady(true); }}
  onRegionDidChange={(e) => {
    // A gesture by the rider takes the camera off follow: keep the view they chose.
    const p = e?.properties as { isUserInteraction?: boolean; animated?: boolean } | undefined;
    if (p?.isUserInteraction && !p?.animated) { markFitted(); setFollowPref(false); }
  }}
>
  {/* Native follow is OFF — two drivers fight and the puck swims. */}
  <MapLibreGL.Camera
    ref={cameraRef}
    defaultSettings={lastValidLocation ? {
      centerCoordinate: [lastValidLocation.lng, lastValidLocation.lat],
      zoomLevel: FOLLOW_ZOOM,
      pitch: FOLLOW_PITCH,
    } : undefined}
  />
```

**Gesture settings:** none are passed — all MapLibre defaults apply (zoom / scroll / rotate / pitch enabled).
No `zoomEnabled`, `scrollEnabled`, `rotateEnabled` or `pitchEnabled` prop exists anywhere in the repo.

**Readiness gate:** `mapReady` is set from the style promise (`MapScreen.tsx:164-196`), not from
`onDidFinishLoadingMap`, because MapLibre RN does not fire that event when `mapStyle` is passed as an object.
A failed style load retries twice, 4 s apart, and surfaces a visible "map tiles unavailable" message.

**Other "maps" in the app are not tile maps:** `app/src/ui/MapSketch.tsx` draws routes as local SVG (used by
`app/src/screens/garage/parts/TicketMap.tsx`, Recap / Log / Plan / Meetup screens) — offline, no API key.

---

## 2. Camera & position updates

**Source of truth:** the EKF-verified fix in the route store (`useRouteStore(s => s.lastValidLocation)`), started
by `startRideTracking` (`app/src/services/rideTracking.ts`). Nothing polls GPS in the camera path — the camera is a
pure function of store state.

### 2.1 Follow mode — dead-banded camera on the filtered fix

`app/src/screens/map/MapScreen.tsx:428`:

```ts
// Follow the rider with OUR filtered fix, and only when something actually changed:
// a parked bike must not nudge the camera (raw GPS jitters ~3 m/s at rest, which at
// zoom 17 looks exactly like the navigator swimming). One setCamera per real move.
const lastCam = useRef<{ lat: number; lng: number; h: number } | null>(null);
useEffect(() => {
  if (!mapReady || !following || groupView) return;
  const loc = lastValidLocation;
  if (!loc) return;
  const prev = lastCam.current;
  const h = loc.heading_deg ?? 0;
  const movedM = prev
    ? Math.hypot((loc.lat - prev.lat) * 111320, (loc.lng - prev.lng) * 111320 * 0.94)
    : Infinity;
  const turnedDeg = prev ? Math.abs(((h - prev.h + 540) % 360) - 180) : Infinity;
  if (movedM < 0.8 && turnedDeg < 2) return; // dead-band: at rest, do not touch the camera
  lastCam.current = { lat: loc.lat, lng: loc.lng, h };
  cameraRef.current?.setCamera({
    centerCoordinate: [loc.lng, loc.lat],
    zoomLevel: FOLLOW_ZOOM,
    pitch: FOLLOW_PITCH,
    heading: h,
    animationDuration: 900,
    animationMode: 'easeTo',
  });
}, [mapReady, following, groupView, lastValidLocation]);
```

### 2.2 Route framing — once per plan/route signature

`app/src/screens/map/useRouteFit.ts:45`:

```ts
const fit = useCallback((animated = true): boolean => {
  const camera = cameraRef.current;
  const plan = planFitCenter(latest.current.points);
  if (!camera || !plan) return false;
  const pad = latest.current.padding;
  // One primitive only: centre + zoom (never camera.fitBounds).
  camera.setCamera({
    centerCoordinate: plan.center,
    zoomLevel: plan.zoom,
    pitch: 0, heading: 0,     // overview is flat and north-up, like Google
    padding: { paddingTop: pad[0], paddingRight: pad[1], paddingBottom: pad[2], paddingLeft: pad[3] },
    animationDuration: animated ? animationMs : 0,   // animationMs = 700
    animationMode: animated ? 'easeTo' : 'moveTo',
  });
  return true;
}, [cameraRef, animationMs]);
```

Fit math — `app/src/utils/mapFit.ts:49`:

```ts
export function planFitCenter(points: LatLng[]): { center: LngLat; zoom: number } | null {
  // bbox over usable coords only
  if (spanM < MIN_FIT_SPAN_M) {                      // MIN_FIT_SPAN_M = 150
    return { center: [midLng, midLat], zoom: POINT_FIT_ZOOM };   // POINT_FIT_ZOOM = 16
  }
  const spanDeg = Math.max(spanM / M_PER_DEG_LAT, 0.0005);
  const zoom = Math.max(2, Math.min(16, Math.log2(360 / spanDeg) - 0.35));
  return { center: [midLng, midLat], zoom };
}
```

Unusable coordinates (NaN, out of range, and `(0,0)` "null island") are dropped (`isUsableCoord`, `mapFit.ts:34`);
padding keeps the route clear of the HUD (`fitPadding`, `mapFit.ts:85`).

### 2.3 One-shot re-frames

| Trigger | Location | Behaviour |
|---|---|---|
| No route yet | `MapScreen.tsx:394` | centre on rider, zoom 17, 600 ms |
| GROUP button | `MapScreen.tsx:570` | fit every rider, flat/north-up, 600 ms, then back to follow after 7 s |
| Incoming SOS | `MapScreen.tsx:671` | fit rider → SOS once per SOS id, 600 ms |
| Rider gesture | `MapScreen.tsx:799` | `markFitted()` + `setFollowPref(false)` — camera stays where the rider put it |

---

## 3. Animation & smoothing logic

Camera motion is entirely MapLibre's `setCamera` with `animationMode: 'easeTo' | 'flyTo' | 'moveTo'`. No custom
easing function and no `requestAnimationFrame` for the camera.

### 3.1 Cinematic intro (once per ride-screen open)

`app/src/screens/map/MapScreen.tsx:461`:

```ts
introDone.current = true;
setFollowPref(false); // the cinematic intro owns the camera
(async () => {
  const cam = cameraRef.current;
  if (!cam) { setFollowPref(true); return; }
  // 1 · hold behind your arrow
  const start = locRef.current;
  if (start) {
    cam.setCamera({ centerCoordinate: [start.lng, start.lat], zoomLevel: 17, pitch: FOLLOW_PITCH,
      animationDuration: 900, animationMode: 'easeTo' });
  }
  await intro_wait(1300);
  // 2 · takeoff: lift to the whole route
  cam.setCamera({ centerCoordinate: plan.center, zoomLevel: plan.zoom, pitch: 0, heading: 0,
    animationDuration: 1900, animationMode: 'flyTo' });
  await intro_wait(2500);
  // 3 · swoop back behind your arrow
  const loc = locRef.current;
  if (loc) {
    cam.setCamera({ centerCoordinate: [loc.lng, loc.lat], zoomLevel: FOLLOW_ZOOM,
      pitch: FOLLOW_PITCH, heading: loc.heading_deg ?? 0,
      animationDuration: 1900, animationMode: 'flyTo' });
  }
  await intro_wait(2500);
  setFollowPref(true); // native follow takes over
})();
```

**Hard constraint** (`MapScreen.tsx:408`): repeated animated `setCamera` calls re-stop the native camera
mid-animation and MapLibre RN crashes with `"Text strings must be rendered within a <Text> component"`.
Hence the "one imperative call, then let the platform take over" design.

### 3.2 Crew marker smoothing — rAF LERP painted without React renders

`app/src/hooks/useGroupRideSocket.ts:150`:

```ts
const step = useCallback(() => {
  const now = Date.now();
  const dt = Math.max(1, now - lastFrameAtRef.current);
  lastFrameAtRef.current = now;
  const k = Math.min(1, dt / Math.max(1, lerpMsRef.current));   // lerpMs default 600

  let moving = false;
  trackedRef.current.forEach((r) => {
    const dLat = r.targetLat - r.lat;
    const dLng = r.targetLng - r.lng;
    if (Math.abs(dLat) < ARRIVED_EPS && Math.abs(dLng) < ARRIVED_EPS) {
      r.lat = r.targetLat; r.lng = r.targetLng; return;
    }
    r.lat += dLat * k;
    r.lng += dLng * k;
    moving = true;
  });

  pushShape();
  frameRef.current = moving ? requestAnimationFrame(step) : null;
}, [pushShape]);

const pushShape = useCallback(() => {
  const source = mapSourceRef.current as ShapeSourceLike | null;
  if (!source || typeof source.setNativeProps !== 'function') return;
  const features = Array.from(trackedRef.current.entries()).map(([id, r]) => ({
    type: 'Feature', id,
    geometry: { type: 'Point', coordinates: [r.lng, r.lat] },
    properties: { rider_id: id, bearing: r.bearing, ...(enrichRef.current?.(id, r.rider) ?? {}) },
  }));
  source.setNativeProps({ shape: { type: 'FeatureCollection', features } });
}, [mapSourceRef]);
```

Notes for reviewers:

- This is a fixed-fraction exponential ease (`k = dt / 600`), not a lerp that arrives in exactly 600 ms — it is
  frame-rate compensated but asymptotic (`ARRIVED_EPS = 1e-6` degrees).
- Incoming data is 1 Hz per rider from the realtime gateway; a rider seen for the first time starts at its true
  position (no slide-in).
- The `ShapeSource` keeps a **stable empty** `shape` prop and is repainted via `setNativeProps`, so React never
  re-applies geometry (prevents the "marker jumps back" bug). A `ShapeSource` with neither `shape` nor `url`
  crashes MapLibre RN, hence the constant empty collection.

---

## 4. Marker & compass handling

### 4.1 Own marker — non-rotating puck; the camera carries the heading

`app/src/screens/map/MapScreen.tsx:827`:

```tsx
{lastValidLocation ? (
  <MapLibreGL.ShapeSource id="own-avatar-source" shape={ownAvatarPoint as any}>
    <MapLibreGL.CircleLayer id="own-avatar-halo"
      style={{ circleRadius: 18, circleColor: 'rgba(255,255,255,0.5)', circlePitchAlignment: 'map' }} />
    <MapLibreGL.CircleLayer id="own-avatar-ring"
      style={{ circleRadius: 12.5, circleColor: road.bg, circlePitchAlignment: 'map' }} />
    <MapLibreGL.CircleLayer id="own-avatar-core"
      style={{ circleRadius: 8.5, circleColor: road.pri, circlePitchAlignment: 'map' }} />
  </MapLibreGL.ShapeSource>
) : null}
```

`ownAvatarPoint` is a single-feature `FeatureCollection` rebuilt only when `lat`/`lng` change
(`MapScreen.tsx:414`), so the GL source is not re-parsed on every fix.

### 4.2 Heading arrow component — present but currently unwired

`app/src/screens/map/live/LiveAvatar.tsx` is **not imported anywhere** (grep: only its own definition). It holds
the only explicit compass/rotation logic in the app:

```tsx
// LiveAvatar.tsx:24 — "The arrow points up at 0°, so the rotation is the heading itself."
export function headingRotation(headingDeg: number | null | undefined): number {
  if (headingDeg == null || !Number.isFinite(headingDeg)) return 0;
  return ((headingDeg % 360) + 360) % 360;
}

<View style={{ transform: [{ rotate: `${rotation}deg` }] }}>
  <Svg width={LIVE_AVATAR_SIZE - 4} height={LIVE_AVATAR_SIZE - 4} viewBox="0 0 36 36">
    <Path d="M18 3 L31 31 L18 24 L5 31 Z" fill={road.pri} stroke={road.ink} strokeWidth={2} strokeLinejoin="round" />
  </Svg>
</View>
```

### 4.3 Crew markers — bearing is computed but not used for rotation

`app/src/screens/map/overlays/RiderMarkerOverlay.tsx`:

```ts
// enrich() — RiderMarkerOverlay.tsx:188
// Heading: the verified fix when we have one, else the gateway sample.
const heading = entry?.location.heading_deg ?? rider.bearing;
return { ..., ...(Number.isFinite(heading) ? { heading_deg: heading } : {}) };
```

```tsx
// RiderMarkerOverlay.tsx:384
<MapLibreGL.SymbolLayer id="rider-avatars" style={{
  iconImage: ['get', 'avatar_icon_id'],
  iconAllowOverlap: true, iconSize: 1,
  textField: ['get', 'initials'], textSize: 11,
  textColor: ['get', 'initialsColor'], textAllowOverlap: true,
}} />
```

No `iconRotate` / `iconRotationAlignment` exists anywhere in the repo. Crew circle colours are state-driven, not
heading-driven: `riderMarkerLook({ state, avatar, sos, far, speaking }, colors)` in
`app/src/screens/map/overlays/riderMarkerState.ts` yields `markerColor` / `ringColor` / `initialsColor`
(GREEN / GREY stale / RED spoofed, SOS, gap-away, speaking). Bearing is only rendered as text in the rider info
card (`formatHeading`, `RiderMarkerOverlay.tsx:84`).

---

## Findings for the reviewer

1. **No marker rotation anywhere on the live map.** Crew bearing is transmitted, LERPed and stored per feature,
   but no layer consumes it; the own marker is a static puck. The camera rotates (follow `heading`), so
   "direction of travel" is conveyed by the map, not by a compass arrow.
2. **`LiveAvatar` (the navigator arrow) is dead code** — implemented and styled, never mounted.
3. **Gesture configuration is implicit.** All MapLibre defaults; the only gesture handling is
   `onRegionDidChange` → leave follow mode.
4. **Camera writes are coarse by design** (dead-band 0.8 m / 2°, 900 ms `easeTo`, one call per real move). Any
   proposal involving continuous per-frame `setCamera` conflicts with the documented native crash at
   `MapScreen.tsx:408`.
5. **Auth is style-level, not SDK-level.** `setAccessToken` is unused; the Ola `api_key` is injected into every URL
   inside the fetched style JSON because MapLibre RN has no `transformRequest` hook
   (maplibre-react-native#415).
6. **Two smoothing models coexist:** MapLibre's own `easeTo`/`flyTo` for the camera, and a hand-rolled rAF
   exponential LERP for crew markers (600 ms, `setNativeProps`).

## Files referenced

| File | Role |
|---|---|
| `app/src/screens/map/MapScreen.tsx` | MapView, Camera, follow/fit/intro camera logic, own puck |
| `app/src/screens/map/useRouteFit.ts` | one-shot route framing |
| `app/src/utils/mapFit.ts` | pure fit math (centre + zoom, padding, coord validation) |
| `app/src/services/olaStyle.ts` | Ola vector style fetch + api_key injection |
| `app/src/hooks/useGroupRideSocket.ts` | gateway socket, rAF LERP, imperative source painting |
| `app/src/screens/map/overlays/RiderMarkerOverlay.tsx` | crew markers, enrich, uplink of own fix |
| `app/src/screens/map/overlays/riderMarkerState.ts` | marker colour/look by state |
| `app/src/screens/map/live/LiveAvatar.tsx` | heading arrow + `headingRotation` (unused) |
| `app/src/ui/MapSketch.tsx` | offline SVG route sketches (non-tile "maps") |

Tests covering this logic: `app/__tests__/useRouteFit.test.tsx`, `app/__tests__/mapScreen.test.tsx`,
`app/__tests__/riderMarker.test.tsx`, `app/__tests__/liveFlow.test.tsx`.
