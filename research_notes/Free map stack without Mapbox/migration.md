# Free map stack without Mapbox — migration-effort & optimization notes (RN 0.73, @rnmapbox/maps → MapLibre)

Context: WeRide app is React Native 0.73 TypeScript, currently pinned to `@rnmapbox/maps@10.1.45` (old architecture). Grep of the codebase shows the map screen (`app/src/screens/map/`) uses: `MapboxGL.setAccessToken`, `MapView` with `styleURL={StyleURL.Dark|Light}`, `Camera` (`followUserMode=FollowWithHeading`, ref-based camera ops in `useRouteFit.ts`), `UserLocation` (`showsUserHeadingIndicator`), `MarkerView`, `ShapeSource` (`shape=` prop) + `LineLayer`/`CircleLayer`/`SymbolLayer`/`FillLayer` in RouteOverlay, HazardOverlay, SosOverlay, RiderMarkerOverlay. Jest mocks of `@rnmapbox/maps` exist in `jest.setup.js`, 5 test files, and `scripts/screenshots/stubs/mapbox.js`; Android proguard keeps `com.rnmapbox.rnmbx.**`.

## Migration guides & API differences (@rnmapbox/maps → MapLibre RN): what's drop-in vs rewritten

### Takeaway
For RN 0.73 the correct target is `@maplibre/maplibre-react-native` **v10.x** (the old-architecture line), where the migration is nearly drop-in: swap the package name, delete `setAccessToken`, and change the import style. All the heavily-rewritten API renames live in v11, which requires RN ≥ 0.80 + new architecture and is therefore **not usable** on RN 0.73 — but that also means the rewrite is deferred until a future RN upgrade.

### Cited Findings
- MapLibre RN is an official fork of rnmapbox coordinated by MapLibre/Stadia Maps; at fork time "aside from some name changes, the new SDK is drop-in compatible" — [MapLibre announcement, 2023-02-08](https://maplibre.org/news/2023-02-08-maplibre-react-native-announcement)
- v10 migration consists of exactly three changes: (1) remove `setAccessToken(null)`, (2) namespace import `import MapLibreGL from '@rnmapbox/maps'` → named imports `import { MapView } from '@maplibre/maplibre-react-native'` (namespace import still allowed), (3) camelCase module exports deprecated in favor of PascalCase (`LocationManager`, `OfflineManager`, `SnapshotManager`) — [Migrating to v10](https://maplibre.org/maplibre-react-native/docs/setup/migrations/v10/)
- v11 is "the first release to only support the new architecture"; requirements: React Native ≥ 0.80.0, new arch only, Android API ≥ 23 — [Migrating to v11](https://maplibre.org/maplibre-react-native/docs/setup/migrations/v11/); [Getting Started](https://maplibre.org/maplibre-react-native/docs/setup/getting-started/)
- v11 breaking renames (relevant only after a future RN upgrade): `MapView`→`Map`; `ShapeSource`→`GeoJSONSource` with `url`/`shape` unified into `data`; `LineLayer`/`CircleLayer`/`SymbolLayer`/`FillLayer` etc. consolidated into one `<Layer type="line|circle|symbol|fill">` with style-spec `paint`/`layout` props (kebab-case); Camera: `centerCoordinate`→`center`, `zoomLevel`→`zoom`, `heading`→`bearing`, `animationMode="flyTo"`→`easing="fly"`, `defaultSettings`→`initialViewState`, `followUserLocation`/`followUserMode`→`trackUserLocation`; `PointAnnotation`→`ViewAnnotation`, `Annotation`→`LayerAnnotation`, `coordinate(s)`→`lngLat`; `MarkerView`-era events now arrive as `NativeSyntheticEvent` with payload in `nativeEvent`; OfflineManager packs identified by auto-generated `id` instead of `name`; `SnapshotManager`→`StaticMapManager`; `setAccessToken`/`getAccessToken` removed entirely; `StyleURL.Default` constant removed ("provide your own map styles"); `localizeLabels` and `regionWillChange/DidDebounceTime` props removed; Android switches default from TextureView to GLSurfaceView — [Migrating to v11](https://maplibre.org/maplibre-react-native/docs/setup/migrations/v11/)
- Staying on Mapbox is not a free fallback: `@rnmapbox/maps` 10.3.0 dropped the old architecture ("Old React Native Architecture is no longer supported as of @rnmapbox/maps 10.3.0 … use 10.2.x"), and the MapLibre backend option was removed from @rnmapbox — [rnmapbox-maps.podspec](https://github.com/rnmapbox/maps/blob/main/rnmapbox-maps.podspec)
- WeRide's actual API surface (grep): setAccessToken, MapView+StyleURL constants, Camera follow modes, UserLocation, MarkerView, ShapeSource(`shape=`)+Line/Circle/Symbol/FillLayer, Camera ref methods in `useRouteFit.ts` — every one of these component names exists unchanged in MapLibre RN v10 (`app/src/screens/map/*`)

### Inferences
- Concrete WeRide v10 migration = mechanical: change dep to `@maplibre/maplibre-react-native@^10.4`, swap import symbol (`MapboxGL` → `MapLibreRN` from the new package), delete `MapboxGL.setAccessToken(...)` (line 93 of MapScreen.tsx), replace `StyleURL.Dark/Light` constants with own style JSON URLs (a MapLibre-native provider style, e.g. MapTiler/Stadia/OpenFreeMap style.json — must be a *MapLibre style spec* URL, `mapbox://` styles won't load), update the two iOS/Android build configs (remove Mapbox token download setup from podspec/gradle, add `$MLRN.post_install(installer)` to ios/Podfile), update jest mocks + screenshots stub + proguard rule (`com.rnmapbox.rnmbx` → the MapLibre package has different native package names). Effort: ~1 day of code + build verification, not a rewrite.
- Dark/light theming (scheme-based `StyleURL` switch) maps cleanly to MapLibre by pointing `styleURL` at two different style JSONs — this actually *improves* flexibility since any Maputnik-editable style works.
- The cluster/`shape=` API, callouts, offline packs, and annotations all still exist in v10 under the rnmapbox names; only v11 renames them.

### Gaps
- Could not verify from primary sources whether v10.x still receives bugfix backports beyond 10.4.2 (Dec 2025) or whether it is effectively frozen; the active release train (11.3–11.5, Oct 2026) is v11-only. Plan v10 as "stable but not where new features land."
- v10-era peer support for RN 0.73 specifically is not stated in current docs (docs now advertise RN ≥ 0.80 for v11); historical issue #436 shows the pre-10 line broke on RN 0.73 bridgeless, fixed by the 10.x rewrite — expect to validate v10.4.x on 0.73 empirically.

## Package maturity: which MapLibre RN package in 2025–2026, RN 0.73 compat, install issues

### Takeaway
There is one clearly maintained choice: the official `@maplibre/maplibre-react-native` under the MapLibre org (very active, ~110k weekly downloads, releases weeks apart, backed by AWS/Meta/Microsoft sponsorship). Older community wrappers (`react-native-maplibre-gl`, etc.) are superseded and should not be used. For RN 0.73 pin the v10.x line; install friction is modest and documented.

### Cited Findings
- `@maplibre/maplibre-react-native` latest v11.5.0 released 2026-10-04 (adds feature state API); v11.4.1/11.4.0 upgraded native SDKs (Android MapLibre Native 13.6.1, iOS 6.31.0); v11.3.10 (Sep 2026) fixed RN ≥ 0.87 compat — continuous releases — [GitHub Releases](https://github.com/maplibre/maplibre-react-native/releases)
- ~110,765 weekly downloads, published with provenance, TypeScript types built in, health "actively maintained" — [npm @maplibre/maplibre-react-native](https://www.npmjs.com/package/@maplibre/maplibre-react-native)
- A v10.x line is still published in parallel (10.4.2, Dec 2025) — [npm versions](https://www.npmjs.com/package/@maplibre/maplibre-react-native?activeTab=versions)
- Project is a MapLibre-org project (governed community; advisory council sponsors AWS, Meta, Microsoft) — [MapLibre sponsorship deck 2026-09](https://maplibre.org/sponsors/Slide-Deck-MapLibre-Sponsorship-Program.pdf); [MapLibre org](https://github.com/maplibre)
- iOS install requires adding `$MLRN.post_install(installer)` inside the Podfile `post_install` block; a mis-structured Podfile yields `undefined method post_install for nil` (answered workaround in thread) — [Expo setup docs](https://maplibre.org/maplibre-react-native/docs/setup/expo/); [Discussion #565](https://github.com/maplibre/maplibre-react-native/discussions/565)
- Not usable in Expo Go (not in Expo SDK; needs config plugin + dev build) — [Expo setup docs](https://maplibre.org/maplibre-react-native/docs/setup/expo/)
- Historical footgun: 9.x failed on RN 0.73+ bridgeless with "Native part of Mapbox React Native libraries were not registered properly" (fork-heritage error string); fixed by the 10.x line built on current native SDKs — [Issue #436](https://github.com/maplibre/maplibre-react-native/issues/436)

### Inferences
- `react-native-maplibre-gl` and similar third-party wrappers predate the official org-backed package and are effectively abandoned; the MapLibre org absorbing the rnmapbox fork (2023) was explicitly done to end dual-maintenance of community wrappers — no search result surfaced any *actively released* competing RN package in 2025–2026, so `@maplibre/maplibre-react-native` is the default answer.
- WeRide build changes: remove any Mapbox secret-token download plumbing (`RNMapboxMapsDownloadToken` etc. — @rnmapbox needs a Mapbox secret token to fetch SDK binaries; MapLibre fetches public Maven/iOS artifacts, no account needed), add the `$MLRN.post_install` Podfile line, keep `minSdkVersion`/API ≥ 23.

### Gaps
- No direct measurement of CI/pod-install behavior of v10.4.x specifically on RN 0.73 found; recommend a spike branch before committing.
- react-native-maplibre-gl's current npm state was not directly fetched; "unmaintained" is an inference from the org package's dominance and release cadence, not a cited deprecation notice.

## Alternative: react-native-maps with free OSM raster tiles (PROVIDER_DEFAULT + UrlTile)

### Takeaway
react-native-maps + UrlTile is the lowest-risk install but the biggest feature downgrade: raster-only (no vector styles), no clustering/data-driven styling, weaker dark-mode story, and blurrier tiles on high-DPI screens. For WeRide's map screen (hazard clusters, data-driven rider layers, dark mode, GPS-frequency updates) it loses most of what Mapbox/MapLibre give; it's best suited to simple "show a map with a pin" screens.

### Cited Findings
- Usage: `<MapView provider={PROVIDER_DEFAULT} mapType={MAP_TYPES.NONE}><UrlTile urlTemplate="https://tile.openstreetmap.org/{z}/{x}/{y}.png" maximumZ={19} shouldReplaceMapContent /></MapView>`; on Android `mapType='none'` is required so Google tiles don't render under the overlay; `LocalTile` supports offline XYZ tiles from device storage — [react-native-maps README](https://github.com/react-native-maps/react-native-maps); [tiles.md](https://github.com/react-native-maps/react-native-maps/blob/master/docs/tiles.md)
- UrlTile has opt-in disk caching (`tileCachePath`, `tileCacheMaxAge`, stale-while-refresh, `offlineMode`) but "there is no cache size management in React Native Maps, rather developer needs to implement in JS side" — [tiles.md](https://github.com/react-native-maps/react-native-maps/blob/master/docs/tiles.md)
- Vector `.pbf` tiles via UrlTile don't work in practice — "Is UrlTile/WMSTile still the preferred way to load vector data? Just about everything I do I'm unable to view the tiles" — [Discussion #4285](https://github.com/react-native-maps/react-native-maps/discussions/4285)
- Dark mode with UrlTile is an unresolved long-standing issue — [Issue #3722](https://github.com/react-native-maps/react-native-maps/issues/3722)
- OSM public tiles are 256×256 only → blurry on retina unless you switch to a 512px provider (e.g. RRZE/osmhd) and set `tileSize={512}` — [Issue #3388](https://github.com/react-native-maps/react-native-maps/issues/3388)
- Maturity: 1.2M+ weekly downloads, v1.29.0; older versions noted "doesn't support the new arch yet due to issues with inserting subviews" — [npm react-native-maps](https://www.npmjs.com/package/react-native-maps)
- Forks exist for more tile freedom (`react-native-maps-osmdroid`: "working with some limitations like no map styles"), confirming the raster-overlay approach caps styling — [npm react-native-maps-osmdroid](https://www.npmjs.com/package/react-native-maps-osmdroid)

### Inferences
- Compared with WeRide's current stack, react-native-maps would replace: ShapeSource clustering → manual JS clustering + N native `Marker` views (heavy at rider counts); LineLayer/CircleLayer data-driven styling → Polyline/Polygon props (no data-driven expressions); StyleURL dark/light → two raster tile URL sets (double cache, no smooth theming); offline packs → hand-rolled tile-cache dir. Net: more code, worse performance, worse visuals. MapLibre keeps the GL-native rendering model WeRide already has, so it is the smaller change overall despite the package swap.

### Gaps
- Whether current react-native-maps 1.29 fully supports RN new arch was not verified (irrelevant for RN 0.73 old arch, but relevant to future-proofing; MapLibre v11 exists precisely for new-arch apps).

## Free static-map alternatives (for a small static-map helper)

### Takeaway
There is no free Mapbox Static Images drop-in, but the space is well covered: self-hosted OSM static-map servers (Go/Python, Docker, Google-Static-Maps-style API), commercial free tiers (Stadia Maps: 20 credits/request within 200k free monthly credits; MapTiler static API), or generate images on-device with MapLibre RN's own snapshot module. OpenFreeMap's free tiles explicitly do *not* cover static images.

### Cited Findings
- `Luzifer/staticmap` (Go, Apache-2.0, Docker `quay.io/luzifer/staticmap`): `/map.png?center=lat,lon&zoom=&size=WxH&markers=color:blue|lat,lon`, API intentionally inspired by Google Static Maps API, filesystem tile cache, overlay support via POST — [GitHub](https://github.com/Luzifer/staticmap)
- Python `staticmap` library for generating map images with lines/markers — [PyPI](https://pypi.org/project/staticmap/); newer Bun-based `staticmap-osm-generator` (WebP output, disk+memory cache, Docker; self-described proof-of-concept) — [GitHub](https://github.com/alvarosdev/staticmap-osm-generator)
- Curated list of options (mostly open-source, hostable yourself) — [OSM Wiki: Static map images](https://wiki.openstreetmap.org/wiki/Static_map_images)
- Stadia Maps: Static Maps cost 20 credits/request; Free plan = 200,000 credits/month (non-commercial), Starter $20/mo = 1M credits (commercial, includes cacheable-staticMaps at 2,000 credits/request) — [Stadia pricing](https://stadiamaps.com/pricing/)
- MapTiler: static map image counts as 15 requests against quota; Free tier $0 (testing/non-commercial), Flex $30/mo — [MapTiler Cloud pricing](https://www.maptiler.com/cloud/pricing/)
- OpenFreeMap explicitly does *not* offer "static image generation" (nor search/routing/elevation) — [OpenFreeMap FAQ](https://openfreemap.org/)
- MapLibre RN ships an on-device snapshot module (`snapshotManager` in v10 → `StaticMapManager.createImage({center, zoom, mapStyle, width, height, output:'file'})` in v11) — [Migrating to v11](https://maplibre.org/maplibre-react-native/docs/setup/migrations/v11/)

### Inferences
- Cheapest robust path for WeRide: since the app already bundles a MapLibre map, on-device `SnapshotManager` covers "static image of a route/area" with zero server; if server-rendered images are needed (e.g. share cards), deploy `Luzifer/staticmap` next to the existing routing-eta Node server, pointing it at the same vector/raster provider, and cache generated PNGs — full control, no per-request fees.
- Caveat when self-hosting: the generator fetches upstream tiles, so the *upstream* provider's policy (e.g. OSM 7-day caching, no bulk) still applies; cache aggressively.

### Gaps
- Did not benchmark image quality of Go `staticmap` vs Stadia/MapTiler static APIs (Go tool composes 256px raster tiles; commercial providers offer styled vector-rendered statics with retina 2x).

## Optimizing a free OSM/MapLibre stack in production (caching, overfetch, GeoJSON throttling, offline)

### Takeaway
The performance playbook is mature: cache tiles on disk (MapLibre's native offline/tile cache does this and OSM policy actually *mandates* it), serve style/tiles from a provider or your own host so styles can be bundled/CDN-cached, keep rider positions in a separate small GeoJSON source updated at ≤1–2 Hz via throttled imperative updates (rAF + last-write-wins), and use OfflineManager packs to pre-cache route corridors. Vector tiles beat raster on bandwidth, restyle-ability (dark mode) and smoothness; battery is GPU-bound and generally better than raster refetch.

### Cited Findings
- OSM public tile policy *requires* local caching per HTTP headers or ≥7 days, valid identifying User-Agent, visible attribution, and forbids no-cache headers; also forbids bulk download/prefetch and offline use — [OSMF Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/)
- MapLibre GL JS official large-GeoJSON guide: cluster points; set source `maxZoom` ≈ 12 (vs default 22) "a good balance between precision and speed"; set layer `minZoom` > 0 to stop tiling at useless zooms; disable symbol overlap checks ("allow overlap … can significantly reduce" cost); load GeoJSON from URL rather than inline to cut memory — [Optimising MapLibre Performance](https://www.maplibre.org/maplibre-gl-js/docs/guides/large-data)
- GeoJSON setData cost is dominated by JSON serialization on the main thread; a production team hitting 5 updates/sec fixed it by "throttled the updates to the GeoJSON source using requestAnimationFrame … cached the changes in memory" until the UI thread could apply them; maintainer advice for tracking apps: sub-second update rates are unnecessary — "In most typically tracking apps for vehicles, 15 seconds is usually the highest frequency used" — [maplibre-gl-js Issue #106](https://github.com/maplibre/maplibre-gl-js/issues/106)
- Incremental diff updates (`updateData`, requires unique feature IDs) exist for sources with many features, but recent regresses were reported (~7.5x slower full-set diffs in 5.20 vs 5.19), and the perf work (skip regenerating unchanged tiles) targets partial updates — treat diffs as an optimization to validate, not a silver bullet — [GeoJSONSourceDiff API](https://maplibre.org/maplibre-gl-js/docs/API/classes/GeoJSONSource/); [Issue #7336](https://github.com/maplibre/maplibre-gl-js/issues/7336); [Issue #4364](https://github.com/maplibre/maplibre-gl-js/issues/4364)
- Splitting static vs dynamic data into separate sources is standard practice (Mapbox's own troubleshooting guide; a MapLibre user with 2,278 shapes moved from one-source-per-shape to ~5 FeatureCollection sources and got smooth pan/zoom, still slow full updates) — [Mapbox: Working with large GeoJSON](https://docs.mapbox.com/help/troubleshooting/working-with-large-geojson-data); [Issue #4364](https://github.com/maplibre/maplibre-gl-js/issues/4364)
- Offline pre-download is supported natively: `OfflineManager.createPack({mapStyle, bounds, minZoom, maxZoom}, progress, error)` (v10 equivalent uses `styleURL` + `name`) — but OSM public tiles explicitly prohibit it ("If you require offline maps, use self-hosted tiles or a provider that explicitly allows offline/prefetching") — [Migrating to v11](https://maplibre.org/maplibre-react-native/docs/setup/migrations/v11/); [OSMF Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/)
- react-native-maps side: caching exists but "no cache size management … developer needs to implement in JS" — [tiles.md](https://github.com/react-native-maps/react-native-maps/blob/master/docs/tiles.md)
- Vector-vs-raster sizing: MapTiler counts "a single map view usually generates 4 requests if vector tiles are used, or 10-16 requests for raster tiles with 256px size" — [MapTiler Cloud pricing](https://www.maptiler.com/cloud/pricing/)

### Inferences (applied to WeRide's map screen)
- One GeoJSON source per overlay (route, riders, hazards, SOS) — matches current ShapeSource split — is the right architecture; keep the route+pin source mostly static, and put the high-frequency rider positions in their own source so only it re-tiles.
- Rider positions at GPS frequency (often 1 Hz+ bursts): throttle source updates to ~1 Hz (or rAF-coalesced last-write-wins), and animate on-device between updates (CircleLayer won't lag); debounce hazard cluster rebuilds (DBSCAN output changes rarely relative to sensor rate).
- Bundle the base style JSON in the app (or fetch once via your provider with a 7-day+ cache) and use provider tile URLs directly: fewer round trips, dark/light = swapping style JSON, no `mapbox://` dependency.
- Android GLSurfaceView (native default) is fine for a single full-screen map; if WeRide ever needs the map inside a scrolling view/overlapping views, `androidView="texture"` exists (v11) — v10 uses TextureView era behavior inherited from rnmapbox.
- OSM public tiles are acceptable for development only; production (especially with offline pre-caching of ride regions) requires a provider that permits it.

### Gaps
- No RN-specific benchmark (JSI bridge cost of `setData` per frame on Hermes in the native wrapper) found; the numbers above are from GL JS/web and native SDK threads. Treat 1–2 Hz as the safe starting envelope and measure on-device.

## Real-world examples: apps on MapLibre/free OSM tiles at scale, and lessons

### Takeaway
Large-scale free/open map deployments exist in two shapes: (a) apps that never touch a public tile server because they ship OSM vector data on-device (Organic Maps, OsmAnd — fully offline, monetized via subscriptions), and (b) donation-funded public vector tile infra (OpenFreeMap) explicitly created because commercial hosting bills can be catastrophic. The recurring lesson: for production traffic, own your tile supply (self-host or paid host); public OSM tiles are a dev convenience, and offline features require data you control.

### Cited Findings
- OpenFreeMap: free public vector-tile instance, "no limits on the number of map views or requests. There's no registration, no user database, no API keys"; founder motivation: "you might end up with a $10,000 bill in a single day, as Hoodmaps did"; infra = nginx serving Btrfs images of ~300M hard-linked tile files, tiles built with Planetiler in ~5 hours; explicitly excludes static images/search/routing — [OpenFreeMap](https://openfreemap.org/); [openfreemap-api README](https://github.com/althetinkerer/openfreemap-api)
- OsmAnd: open-source (GPL-3.0) offline-first OSM navigation; monetizes with subscriptions (Maps+ €9.99/yr, Pro €14.99/yr) for unlimited offline map downloads + updates — [OsmAnd pricing](https://www.osmand.net/pricing); [osmand.net](https://osmand.net/)
- Organic Maps and OsmAnd are the flagship offline OSM apps listed by the OSM ecosystem — [UseOSM](https://www.useosm.org/en)
- OSMF has a long history of blocking apps that overload public tiles (throttling, block images, "blocking the applications that are causing us the most trouble … mobile applications that are causing overuse by a group") — [OpenStreetMap Blog: bulk download](https://blog.openstreetmap.org/tag/bulk-download)
- MapLibre governance/industry backing: advisory council sponsors AWS, Meta, Microsoft — [MapLibre newsletter Feb 2024](https://maplibre.org/news/2024-02-29-maplibre-newsletter-february-2024)

### Inferences
- Snap Map (Snapchat, reported 250M+ MAU at launch) is widely cited in community threads as a MapLibre GL Native flagship user and Snap is a known MapLibre contributor/sponsor — consistent with MapLibre's "battle-tested … exceptional performance across all platforms" positioning — [MapLibre Native page](https://maplibre.org/projects/native/). Takeaway regardless of exact attribution: MapLibre Native is explicitly positioned and adopted for consumer-scale mobile maps.
- Lesson for WeRide: the OSM-app model (ship data offline, subscriptions) fits a ride-hailing app's "download the city before the ride" UX; the OpenFreeMap model (self-host static tile files, no tile server) is the cheap way to add online tiles at scale.

### Gaps
- Could not retrieve a primary-source citation (Snap engineering blog / MapLibre case study) tying Snap Map to MapLibre in this session; treat the Snap claim as unverified. Organic Maps/OsmAnd renderer internals (both use their own native OSM renderers, not MapLibre RN) are from prior knowledge, not fetched sources.

## Cost picture at scale: when free OSM tiles become a violation, and what teams do next

### Takeaway
`tile.openstreetmap.org` is fine for development and tiny non-commercial experiments, but any production mobile app with real users — and *any* offline/prefetch feature — is outside its policy and can be blocked without notice (no SLA). The standard progression is: OpenFreeMap (free, no limits, no SLA, donation-funded) or OSM US for non-commercial → MapTiler Flex (~$30/mo + $2.50/1k sessions) or Stadia Starter ($20/mo, 1M credits, commercial-legal) for commercial launches → self-host (Planetiler/MBTiles behind nginx, or Protomaps PMTiles) once volume justifies it.

### Cited Findings
- OSMF policy: must cache ≥7 days, identify your app via User-Agent, attribute; must NOT bulk download/scrape, prefetch, or offer offline use ("Download city/country for offline use … are therefore prohibited"); "We may block access, without notice, if your usage degrades the service"; recommends not hard-coding the tile URL and using an alternative OSM-derived service or self-hosting — [OSMF Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/); vector-tile counterpart: [Vector Tile Usage Policy](https://operations.osmfoundation.org/policies/vector/)
- OSM US tiles: non-commercial only without written permission; tiered (Development/Starter/Partner) with automatic suspension on excess — [OSM US Usage Policy](https://tiles.openstreetmap.us/usage-policy/)
- OpenFreeMap: zero limits, zero keys, free — the leading no-cost production option; no SLA, donation-supported — [OpenFreeMap](https://openfreemap.org/)
- Stadia Maps: Free 200k credits/mo (non-commercial); Starter $20/mo 1M credits + 3¢/1k overage (commercial allowed; vector tile = 1 credit, static map = 20 credits) — [Stadia pricing](https://stadiamaps.com/pricing/); worked comparison: at 100k map loads/month ≈ Stadia $80 vs Mapbox $255 — [What does a free map API cost](https://stadiamaps.com/learn/what-does-a-free-map-api-cost)
- MapTiler: Free $0 (testing/prototyping/non-commercial, 5GB storage); Flex $30/mo with 25k sessions, $2.50/1k sessions overage; a map view ≈ 4 vector requests or 10–16 raster requests — [MapTiler Cloud pricing](https://www.maptiler.com/cloud/pricing/); on-prem server license $2,500/yr — [MapTiler data pricing](https://www.maptiler.com/data/pricing/)
- Self-hosting stack used by OpenFreeMap: Planetiler (tile generation), MBTiles/Btrfs file images, nginx — no dynamic tile server needed — [openfreemap-api README](https://github.com/althetinkerer/openfreemap-api)
- Protomaps (single-file PMTiles, self-hosted) listed as a self-hosting tile provider — [Stadia: MapTiler alternatives](https://stadiamaps.com/switch-to-stadia/from-maptiler)

### Inferences
- For WeRide: ship with a configurable tile/style URL (OSMF recommends this too — it's their "must" list), default to OpenFreeMap or MapTiler free during development, and treat "offline ride pre-caching" as a paid-tier feature (MapTiler/Stadia explicitly permit prefetch/offline; OSMF explicitly does not). Rough production budget: $0–20/mo at early-stage commercial scale on Stadia Starter/MapTiler Flex; self-hosting only pays off beyond ~millions of tile requests/month given ops burden.
- The tile-URL indirection costs nothing now and is the escape hatch for every scenario above (policy block, price change, outage).

### Gaps
- No published per-app traffic numbers for typical ride-hailing map screens to anchor a volume estimate; sessions-vs-tiles accounting differs by provider (MapTiler sessions vs Stadia credits), so exact monthly cost needs WeRide's own tile-count telemetry.
