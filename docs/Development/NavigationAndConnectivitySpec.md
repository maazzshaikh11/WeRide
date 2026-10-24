# Navigation & Connectivity Spec (post-ride-test glitches, 2026-10-24)

> **For agentic workers:** this is the SPEC. The plan that implements it is written after the owner approves this
> document. Read `docs/Development/RideLifecyclePlan.md` and `docs/Development/ReviewFixesPlan.md` for the earlier work.

**Intent:** the live ride must behave like a real navigation app — it re-routes when the rider leaves the road, tells
the truth about the next turn, keeps talking to the crew, keeps running with the screen off, and never nags the rider
with "disconnected" popups.

**Why now:** a live test on the owner's Android phone (2026-10-23) produced six concrete failures.

**Load:** 1–8 riders per ride, one phone each, one Cloud Run relay, one Firestore project.

---

## Ground truth (what the code actually does today)

### Map providers — who does what (audited 2026-10-24)

| Provider | Where it runs | What it is used for | Live? |
|---|---|---|---|
| **Ola Maps** | **Routing server only** (`modules/routing-eta/server/providers/ola_route_provider.js`, `ola_geocoder.js`). Key `OLA_MAPS_API_KEY` + `ROUTING_PROVIDER=ola` on Cloud Run | Road **routing** (geometry, distance, duration, turn steps) and server-side geocoding. Directions v1: `POST https://api.olamaps.io/routing/v1/directions?alternatives=true&steps=true&traffic_metadata=true` | **Yes — the live Cloud Run service runs `ROUTING_PROVIDER=ola`** (verified: `weride-backend`, asia-south1) |
| **Mapbox** | **App** (`MAPBOX_TOKEN` in `app/.env`) | The **map you look at** (`MapboxGL.setAccessToken`, `MapScreen.tsx:97`) and the ticket map — **rendering only**. All Mapbox *data* APIs (Geocoding, Static Images, Directions) were removed on 2026-10-24; a guard test now fails if the app ever calls `api.mapbox.com`. The server's Mapbox provider (`providers/mapbox_route_provider.js`) stays as a switch but the live service has **no `MAPBOX_ACCESS_TOKEN`**, so Mapbox routing is not configured in production | Map rendering only (yes) · data APIs (no) |
| **Google** | **App only** (`GOOGLE_MAPS_API_KEY`, Android package + cert restricted) | **Every place search** — `places.googleapis.com/v1/places:searchText` (start point, destination, stops) — plus **reverse geocode** `maps.googleapis.com/maps/api/geocode/json` | Yes |
| OSM (Overpass / Photon / Nominatim) | App | Last-resort place search when Google and Mapbox come back empty | Yes |
| Google Maps **links** | App | "Open in Google Maps" for the meetup point and the route — a deep link, **not** the SDK, no API call | Yes |
| TURN (coturn) | VM | WebRTC relay for crew voice — not a map provider | Yes |

**Search fallback chain (app):** Google Places → Overpass POIs along the route → OSM (Photon + Nominatim).
**No Google Maps SDK is in the app** — rendering is Mapbox, roads are Ola, place names are Google. Any new work must respect
that split (and Ola's 100k calls/month free quota — every re-route is one Ola call).

---

## Workstream 0 — Two data providers only (DONE, 2026-10-24)

**Rule from the owner:** only **Ola Maps** (roads) and **Google Places** (all searches). Mapbox's free data tier is not
worth a third key.

**What was removed from the app:**
- Mapbox Geocoding (forward + reverse) — `app/src/utils/geocode.ts`: the chain is now **Google Places → Overpass (POIs
  along a route) → OSM (Photon + Nominatim)**; reverse geocode is **Google → Nominatim**.
- The Mapbox **static-image** thumbnail on the ride ticket — the ticket now draws the **on-device sketch**
  (`MapSketch`) that was already its base layer; `app/src/utils/staticMap.ts` is deleted.
- The "Place search isn't available in this build" / hidden-stops branches that existed only because a Mapbox token
  gated the search UI (`geocodingAvailable()` is gone — search always works: Google, or the keyless OSM fallback).

**What stayed:** the Mapbox **token** in the app, because `@rnmapbox/maps` needs it to *draw* the map. It is now a
rendering credential only — no Mapbox data API is called. A guard test
(`app/__tests__/geocode.test.ts`, "only two data providers") fails if any request ever goes to `api.mapbox.com`.

**Server:** unchanged — production already runs `ROUTING_PROVIDER=ola`; the Mapbox route provider stays in the code as a
one-env-var switch but has no token and is never called.

**Kept on the server:** the provider abstraction (Mapbox + Ola) — it is one env var away and costs nothing, but the
deployment uses Ola only.

### Ride behaviour

| Area | Today | Where |
|---|---|---|
| Route | Fetched once at plan time; the server asks Ola for `alternatives=true` and scores them (hazards first, then distance), but the client keeps ONE route and never asks again during the ride | `server/providers/ola_route_provider.js:239-253`, `server/astar.js:302-380`, `app/src/screens/garage/PlanRouteScreen.tsx:105` |
| Turn banner | Icon from a **text field**: Ola's maneuver string (`"turn-right"`) is parsed to `{type, modifier}` server-side, then the client re-parses that string; the step is chosen by projecting the rider onto the path | `app/src/screens/map/live/TurnGuide.tsx:18-27`, `app/src/utils/routeProgress.ts:87-114`, `server/providers/ola_route_provider.js:85-95,159-179` |
| Voice | VoxClient re-joins the room on socket `reconnect`; the ride bridge re-asserts the join on status change | `modules/fl-voice/src/vox/voxClient.ts:303-322,479-480`, `app/src/navigation/RideLifecycleBridge.tsx` |
| Background | `react-native-background-geolocation` IS installed and used by the sensor stream; there is **no** foreground service of our own, no `transistorsoft.config.js` (trial mode), and the socket/publisher only live as long as the app process | `modules/tracking/src/sensorStream.ts:121-145`, `app/android/app/src/main/AndroidManifest.xml` (permissions only, no `<service>`) |
| Connectivity | socket.io with `transports: ['websocket']` only, default backoff; a socket drop longer than **4 s** flips `connected=false` → the "Connection lost" banner pops; the app re-joins the group on every reconnect | `app/src/services/socketService.ts:28-46`, `app/src/store/ridersStore.ts:53-60,195-197`, `app/src/components/NetworkBanner.tsx:58-59` |
| Own marker | The app draws its **own avatar** on the map on top of Mapbox's native puck | `app/src/screens/map/overlays/RiderMarkerOverlay.tsx:65,128` |

**On "mirror Google Maps":** this app renders with **Mapbox** (`@rnmapbox/maps` 10.1.45) — the Google Maps SDK is not
in the project (Google is only a place-search link). Nothing to reverse-engineer, and Google's implementation is not
ours to copy. What we can do is match its *behaviour* with the stack already here: Mapbox Directions (already used,
already returns alternatives + real maneuvers), our own turn-by-turn, a heading puck, a camera that follows, and
re-routing on deviation. The one shortcut that would give the whole Google-style nav UI is
`@mapbox/mapbox-navigation-react-native` — a new native dependency (and its own UI), which the project's rules forbid.

---

## Goals

1. Off the planned road → the app re-routes to the next-best route and highlights it; other alternatives are offered.
2. The turn banner always shows the correct direction for the next maneuver.
3. Crew voice does not drop mid-ride; when it does, it recovers by itself.
4. The ride keeps running with the app backgrounded / screen off; the crew never sees a bogus "disconnected".
5. No "rider disconnected" / "joined the ride" popups during normal riding.
6. The map moves as smoothly as a navigation app, and the rider is drawn as a heading arrow (navigator), not an avatar.

## Non-goals

- No new npm/native dependency (no Mapbox Navigation SDK, no Google Maps SDK).
- No server rewrite; the routing server already scores alternatives.
- No new screens beyond what a rider needs; the alternatives live in the existing route sheet.

## Global constraints

- Mapbox rendering stays; Google stays a place-search link only.
- No API key or TURN secret printed anywhere (logs, toasts, commits).
- Firestore rules stay additive; no rule may deny a path the honest app uses.
- Additive-only telemetry: no rider location in logs.
- Tests: pure logic → jest (`app`, `modules/tracking`); server → `node --test`; every task ends lint → typecheck → test.
- No commits/pushes from the agent (owner's order); the owner builds and tests on the phones.

---

## Workstream 1 — Off-route detection and re-routing

**Problem:** the route is fetched once, at plan time. If the rider takes a different road, the app keeps drawing the
old line, the turn guide keeps pointing at turns that no longer apply, and the ETA is wrong.

**Fix (client + server, no new deps):**
1. **Detect deviation** — new pure helper `deviationFromPath(path, pos) → metres` in `app/src/utils/routeProgress.ts`
   (the projection helpers already exist there). Off-route = > 30 m from the path for ≥ 5 s (sustained, so GPS jitter
   and a wrong lane do not trigger it).
2. **Re-route** — on sustained deviation, call the existing `POST /route` with `origin` = the live position,
   `destination` = the ride's saved destination, plus the live hazard types (the endpoint already supports both).
   The server already returns the best route **and** `alternatives` — the client only has to ask.
3. **Throttle + cache (quota)** — every re-route is an **Ola Directions call** (100k/month free tier, shared by the
   whole crew), so: the client asks at most once per 30 s and only while off-route, and the server caches a
   `/route` answer for ~60 s per (origin, destination) so a re-routing rider (and a re-joining phone) cannot burn the
   quota. The server's route rate-limit stays as the backstop.
4. **Swap + highlight** — the new route replaces the drawn line, is highlighted for ~10 s (distinct colour/weight,
   "Route updated" toast with the time saved), and the turn guide immediately uses the NEW `turn_steps` (they come
   from the same response, so path and steps can never disagree).
5. **Alternatives on demand** — the other routes from the response are offered in the existing route sheet
   (`app/src/components/RouteDetailsContent.tsx`): "Faster route · 3 min less"; tapping one switches the line.

**Server:** `/route` already takes `{group_id, origin, destination, avoid_hazard_types, active_hazards}` and scores
alternatives. Needed: make sure the response carries the alternatives' own `turn_steps` (today only the best route's
steps are kept) and that a re-route from a mid-ride position returns a route that starts at that position.

**Tests:** jest for the deviation helper (threshold, sustained-time, jitter, tunnel-gap); node --test for the server
returning alternatives with steps; a client test that an off-route position triggers exactly one re-route and swaps
the steps.

## Workstream 2 — The turn banner tells the wrong direction

**Problem:** the banner showed "turn left" with a left arrow where the rider had to turn right.

**Two root causes, both fixed:**
- **The direction is read through two text hops.** Ola sends a maneuver string (`"turn-right"`, `"keep-left"`,
  `"roundabout-right"`); the server parses it into `{type, modifier}` (`ola_route_provider.js:85-95`) and the client
  re-parses that string into an arrow (`TurnGuide.tsx:18-27`). Two text hops through a lossy vocabulary is exactly how
  "turn right" becomes a left arrow. Google Maps decides the arrow **geometrically** — so do we: compute the turn
  angle from the **drawn polyline** (bearing of the segment arriving at the maneuver point vs the segment leaving it,
  sampled ±20 m along the path) and pick the icon from the signed angle: |angle| < 20° straight, 20–60° slight,
  > 60° sharp, ~180° u-turn, sign = left/right. This is **provider-agnostic** (works for Ola today, Mapbox if the
  team ever flips `ROUTING_PROVIDER`), needs **no server change and no extra API quota**, and cannot disagree with the
  line on screen because it is computed from that same line. The instruction text stays as it is.
- **The chosen step can be the wrong one.** `nextTurn()` picks the step by projecting the rider onto the path; on a
  route with parallel roads, a doubled-back stretch, or while off-route, the projection lands on the wrong branch and
  the banner shows an old maneuver. Fix: pick the step by **sequence** (the first maneuver after the last one passed)
  and drop the current step when its geometry contradicts the rider's heading by more than ~100°; a step whose
  geometry does not belong to the drawn path is never shown (path and steps always come from the same response).
  Also: the drawn route's fallback to the plan-time `turn_steps` (`RouteOverlay.tsx:159-160`) is removed — steps and
  path must be one pair.

**Tests:** jest for the angle → icon mapping (0°, ±30°, ±90°, 180°, junk input) and for the sequence picker
(a right turn after a left turn, off-route, no steps).

## Workstream 3 — Crew voice drops

**Problem:** the voice channel disconnected a few times during the ride.

**Fix:** instrument first (log vox session state + socket events with ids only, no audio data), then:
- the vox socket's `disconnect` → keep the mic, mark the channel "reconnecting", and re-join on `connect`
  (socket.io fires `reconnect`; the client already listens — the gap is that peer connections are torn down and
  rebuilt without an ICE restart, which is where audio actually dies);
- on a peer connection reaching `failed`, call `restartIce()` and re-negotiate instead of waiting for the peer to
  give up;
- a watchdog: peers exist but no media for N seconds → rebuild the peer connection;
- the ride bridge re-asserts the join (already implemented) — keep.

**Verification:** the owner toggles Wi-Fi/mobile data mid-ride and confirms the call survives; server `[vox]` logs show
join/rejoin pairs without a gap in the mic.

## Workstream 4 — The ride must run in the background

**Problem:** with the app closed/backgrounded the rider stops publishing, so the crew sees them as gone.

**Fix:**
- Keep the **foreground service** alive for the whole ride: a persistent notification ("Ride in progress — 3.2 km to
  go") while tracking, so Android does not kill the process and the rider's location keeps flowing.
- The tracker already runs through `react-native-background-geolocation`; wire it so the **publisher and the socket**
  also survive backgrounding (the location headless task re-opens the socket, re-joins the group and re-publishes).
  The presence doc must keep its heartbeat so the rider is never marked away.
- The crew's "is this rider here?" must be based on **location staleness**, not on the phone's socket state: a rider
  whose last fix is 10 s old is "here" even if their socket is asleep.
- Note for the owner: `react-native-background-geolocation` currently runs in **trial mode** (no
  `transistorsoft.config.js`). A production licence is an owner action; the code must not fake it.

**Tests:** jest for the staleness policy ("a rider with a 10 s old fix is present"); on-device check by the owner
(screen off, 10 minutes, the crew still sees movement).

## Workstream 5 — Connectivity strength, no popup spam

**Problem:** "rider disconnected" and "group joined the ride" popups kept appearing during the ride.

**Fix:**
- **Socket tuning** (`socketService.ts`): `transports: ['websocket', 'polling']` (a polling fallback survives some
  mobile handovers), `reconnectionDelay: 1000`, `reconnectionDelayMax: 8000`, `randomizationFactor: 0.5` — fast, jittered
  retries instead of the default long backoff.
- **Banner policy** (`ridersStore.ts` + `NetworkBanner.tsx`): the 4 s grace becomes ~15 s, and the "Connection lost"
  banner only appears when the drop is real (no location for > 20 s) — a handover is not an outage. Recovery is silent
  (no "Back online" plate for a blip).
- **Re-join without noise**: the client re-joins the group on every reconnect (correct); the *notification* for it is
  the thing to silence. The exact wording the owner saw ("group joined ride") is **to be confirmed** — no such string
  exists in the app source, so it may be the "Back online" plate or a server-side notice; the owner will send the
  screenshot/text and the fix targets that string.
- **Presence**: the rider's own presence doc refreshes on a timer, so the crew's roster never flips to "away" while
  they are riding.

**Tests:** jest for the banner policy (drop of 3 s → no banner; 30 s silence → banner; recovery after a blip → silent);
a socket test for the re-join (one `join-group` per reconnect).

## Workstream 6 — Smooth map, navigator instead of avatar

**Problem:** the map lags during the ride, and the rider is drawn as a round avatar instead of a navigation arrow.

**Fix:**
- **Navigator marker:** stop drawing our own avatar for the rider themselves — Mapbox's native puck (already enabled
  by `followUserMode: FollowWithHeading`) is the navigator: it rotates with the heading and never lags. Other riders
  keep their avatars. If the native puck proves unreliable on the test phone, the fallback is one custom heading-arrow
  image in the marker layer, rotated by bearing — still not an avatar.
- **Smoothness:** the map's React tree currently re-renders on every location tick and rebuilds the marker GeoJSON on
  every riders-store change. Fix: (a) throttle the marker source updates to ~4 Hz and only when the rider set or their
  positions actually changed; (b) memoise the route overlay and keep its existing "recompute only when the route
  changes" behaviour; (c) keep the camera on the native puck (no per-tick camera calls from JS).
- **Route line**: when the route is re-routed (WS1) the line swaps without a full map reload.

**Tests:** jest for the throttle policy (no source update below the rate; no update when nothing changed); on-device
judgement by the owner (does it feel like Google Maps?).

---

## Workstream 7 — Crew avatars must not jump (owner, ride test 2026-10-24)

**Symptom:** when the group ride starts, the other riders' avatars *fluctuate* — they move around and only settle on
the route afterwards.

**Root cause (traced, not guessed):** `useRidersStore.upsertRider` (`app/src/store/ridersStore.ts:75-97`) overwrites a
rider's entry with **any** incoming payload — there is no "newer wins" rule, even though every payload carries an HLC
(`timestamp_hlc`, format `physical_ms:counter`). Two sources feed the store:
- the live socket (`location:update`), and
- the **Firestore seed** of last-known positions on map mount (`MapScreen.tsx:280-286`,
  `MeetupScreen.tsx:91`) — a promise that resolves at an arbitrary moment, holding fixes from *before* the ride began.

When the seed lands **after** a live update, the avatar jumps **back** to the old spot, then forward again on the next
live fix: exactly "move around, then come on our route". A replayed socket packet after a reconnect does the same.

**Fix (one place, root cause):** in `upsertRider`, ignore a payload whose HLC is **older** than the one already held
for that rider (compare `physical`, then `counter`; an unparsable HLC never wins over a parsable one). The seed path
then only fills riders that are missing or newer — no special-casing, and the marker can never travel back in time.
Comparison helper goes next to the existing parser (`extractHlcPhysical`, `riderMarkerState.ts:58`).

**Tests:** "an older location does not move the marker back" · "a seed older than the live position is ignored" ·
"a newer location still wins" · "an unparsable HLC does not block an update".

**Also (WS6):** the marker source is rebuilt on every store change — with the ordering fixed, the remaining work is to
throttle the source updates (~4 Hz) so the map stops stuttering.

---

## Decisions needed from the owner

| # | Question | Answer |
|---|---|---|
| D1 | Off-route: switch automatically or ask first? | **Automatic** (approved): recalculate → new line highlighted → "Route updated" toast; the other alternatives one tap away in the route sheet |
| D2 | A permanent "Ride in progress" notification during the ride? | **Yes, permanent** (approved) — Android needs the foreground service; it is what keeps the rider visible with the screen off |
| D3 | Replace the rider's own avatar with the heading puck? | **Yes** (approved, done): Mapbox's puck is the navigator; other riders keep their avatars |
| D4 | The "group ride started" popup | **Keep it** (approved): show it when a ride really starts — but never on a socket reconnect, and the "rider disconnected" spam around it goes (WS5) |
| D5 | Order of work | **Approved**: WS4+WS5 (background & connectivity) → WS2 (turn banner) → WS1 (re-routing) → WS6 (smoothness & navigator) → WS3 (voice hardening). WS7 (marker accuracy) rides with WS6, and its ordering guard lands with WS5 (same store) |
| D6 | "Mirror Google Maps" — build on Mapbox (no new dependency) or add the Mapbox Navigation SDK? | **Current recommendation: build on Mapbox, no new dependency** — see the note below |
| D7 | The app still holds a Mapbox token (the renderer needs it). Drop it too? | **Keep it, rendering only** (no Mapbox data API is called; a guard test enforces it). Dropping it = replacing the map engine — a separate project |

**D6 in full (the current recommendation):** the app renders with `@rnmapbox/maps` v10.15 — Mapbox's *renderer*, not
Google's. The Mapbox **Navigation SDK** (`@mapbox/mapbox-navigation-react-native`) would give a Google-style nav UI
(blue line, puck, camera, voice prompts) but it is a **new native dependency** with its own licence and binary size, it
**replaces** the app's own map/route UI (the theme, the overlays, the crew avatars, the SOS overlays all live in it),
and it does not give us re-routing on deviation by itself. Everything the ride needs from it we can build on what is
already here: Ola already returns alternatives + real maneuvers, the camera already follows with heading, and WS1/WS2/WS6
add re-routing, geometric turn arrows and the puck. **Recommendation: stay on the current renderer, no new dependency.**
If the owner wants the SDK's nav UI specifically, that is a separate, larger project (and a second look at the map
design) — not part of this work.

## Risks

- Re-routing while riding can fight the rider if the deviation detector is too eager → the 30 m / 5 s rule plus the
  30 s request throttle, and a re-route never fires twice for the same deviation.
- Background tracking on Android is the most fragile part of this spec (OEM kill behaviour) → it needs a real device
  test, not just a unit test.
- The turn-angle change alters the *shape* of the banner's arrows (geometric instead of textual) — the copy stays the
  same, the icons get sharper.
