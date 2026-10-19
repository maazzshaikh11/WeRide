# Free/Open-Source Map Rendering for React Native (Replacing @rnmapbox/maps)

Research date: Oct 2026. Context: RN 0.73 TypeScript app (WeRide ride/motorcycle app), currently on `@rnmapbox/maps`, must drop Mapbox entirely, wants zero/near-zero cost, weak-connectivity tolerance. All facts current as of search date; provider limits change — re-verify pricing pages before committing.

---

## Q1. MapLibre Native for React Native: packages, state, API compatibility with @rnmapbox/maps

### Takeaway
The official `@maplibre/maplibre-react-native` (MapLibre org, MIT, actively released through v11.5.0 Oct 2026) is the direct replacement — it is literally a fork of rnmapbox. **But v11 requires React Native ≥ 0.80 + new architecture only**, and v11 renamed key components (MapView→Map, ShapeSource→GeoJSONSource). The v10.x line (last stable v10.4.2, ~mid-2026) still has the old rnmapbox-style API and old-architecture support and is the realistic drop-in for an RN 0.73 app. Community forks exist but are marginal.

### Cited Findings
- MapLibre RN was created in Feb 2023 as a fork of rnmapbox, coordinated by a MapLibre governing board member and Stadia Maps; "Aside from some name changes, the new SDK is drop-in compatible." — [MapLibre announcement, Feb 2023](https://maplibre.org/news/2023-02-08-maplibre-react-native-announcement)
- v9.0.0 changelog: "Completed fork from RNMapbox, removed support for the proprietary Mapbox SDK… Mapbox-specific names have been renamed to MapLibre." — [maplibre-react-native CHANGELOG](https://github.com/maplibre/maplibre-react-native/blob/main/CHANGELOG.md)
- **v11 breaking changes**: "first release to only support the new architecture"; "APIs were also improved and are based upon MapLibre GL JS"; requirements: "React Native ≥ 0.80.0 (lower versions might work)", "From v11 onwards only the new architecture is supported", Android API ≥ 23. — [Getting Started](https://maplibre.org/maplibre-react-native/docs/setup/getting-started/), [CHANGELOG](https://github.com/maplibre/maplibre-react-native/blob/main/CHANGELOG.md)
- v11 renames per migration guide: `MapView`→`Map` (aligns with GL JS), `ShapeSource`→`GeoJSONSource` (url/shape props unified into `data`), `Annotation`→`LayerAnnotation`, `Light` component→`light` prop, `UserLocation renderMode="native"`→`NativeUserLocation`; OfflineManager packs identified by `id` instead of `name`; Android default switched GLSurfaceView (fallback `androidView="texture"`). — [Migrating to v11](https://maplibre.org/maplibre-react-native/docs/setup/migrations/v11/)
- v11 aligned "MapView and Camera APIs with GL JS" — i.e. even v11 is **not** a byte-for-byte rnmapbox API clone; camera prop names follow MapLibre GL JS conventions. — [CHANGELOG](https://github.com/maplibre/maplibre-react-native/blob/main/CHANGELOG.md)
- Current stable v11.x wraps MapLibre Native Android 13.6.1 / iOS 6.31.0; actively released (v11.5.0 on 2026-10-04, v11.4.1 on 2026-10-01, feature-state API added). — [Getting Started](https://maplibre.org/maplibre-react-native/docs/setup/getting-started/), [CHANGELOG](https://github.com/maplibre/maplibre-react-native/blob/main/CHANGELOG.md)
- A **v10 line exists and received stable releases**: npm shows "Latest version: 10.4.2, last published: 4 months ago" alongside 11.3.6 — [npm @maplibre/maplibre-react-native versions](https://www.npmjs.com/package/@maplibre/maplibre-react-native?activeTab=versions). The v10 line predates the new-arch-only requirement (v10 alphas were developed on RN 0.72: "Update react to 18.2.0 and react-native to 0.72.1" — [CHANGELOG](https://github.com/maplibre/maplibre-react-native/blob/main/CHANGELOG.md)).
- MapLibre RN v10/v9 kept the rnmapbox component set: MapView, Light, PointAnnotation, MarkerView, Callout, Camera, UserLocation, Images, VectorSource, ShapeSource, RasterSource, BackgroundLayer, CircleLayer, FillLayer, FillExtrusionLayer, LineLayer, RasterLayer, SymbolLayer, HeatmapLayer, OfflineManager, SnapshotManager, CustomHttpHeaders, Logger — [PearFarmer/maplibre_react-native README](https://github.com/PearFarmer/maplibre_react-native) (a v10-era mirror of the docs).
- No access-token step in MapLibre RN: setup is `<Map mapStyle="https://demotiles.maplibre.org/style.json" />`; there is no `setAccessToken` equivalent (MapLibre Native needs none). Dev uses MapLibre demo tiles; docs say "For production use, please provide your own style/tiles or use a provider like Stadia Maps or MapTiler." — [Getting Started](https://maplibre.org/maplibre-react-native/docs/setup/getting-started/)
- npm adoption: `@maplibre/maplibre-react-native` ~50k–110k weekly downloads across snapshots (11.3.2: 50,267/wk; 11.3.6: 110,765/wk) vs `@rnmapbox/maps` 222,121/wk. Both actively published (maplibre 11.3.8 "published 15h ago" on npm.io snapshot). — [npm](https://www.npmjs.com/package/@maplibre/maplibre-react-native), [npm @rnmapbox/maps](https://www.npmjs.com/package/@rnmapbox/maps)
- **@rnmapbox/maps itself no longer offers a Maplibre backend**: the old 10.0.0-beta README listed three implementations (`mapbox` v10, `maplibre`, legacy `mapbox-gl`), but current 10.3.x says only "We support Mapbox Maps SDK v11" and requires "React Native (0.79+)" — so staying on rnmapbox cannot drop Mapbox, and rnmapbox stable also no longer targets RN 0.73. — [npm @rnmapbox/maps 10.0.0-beta.28](https://www.npmjs.com/package/@rnmapbox/maps/v/10.0.0-beta.28), [npm @rnmapbox/maps](https://www.npmjs.com/package/@rnmapbox/maps)
- Community forks: `react-native-maplibre-gl` could not be verified via search (see Gaps). Found instead: [PearFarmer/maplibre_react-native](https://github.com/PearFarmer/maplibre_react-native) (Nov 2024 fork of MapLibre RN keeping the old MapView API; 0 stars → no community traction) and [dane-madsen/expo-maplibre](https://github.com/dane-madsen/expo-maplibre) (Expo fork). Neither is a viable long-term base.
- Stadia Maps (a MapLibre RN sponsor) publishes an official "Quickstart: MapLibre React Native" integration guide, indicating commercial ecosystem support for this stack. — [Stadia Maps docs sidebar](https://docs.stadiamaps.com/limits/)

### Inferences
- For **RN 0.73 + old architecture** (this project), the pragmatic path is `@maplibre/maplibre-react-native@10.x`: same component names as rnmapbox (MapView, ShapeSource, CircleLayer, LineLayer, Camera/fitBounds), just import from the new package; delete `Mapbox.setAccessToken(...)` and swap `StyleURL`/style strings to a free style URL (see Q2). The exact RN range supported by 10.4.2 is not stated in the sources — verify in its docs/CI matrix before installing.
- If the team is willing to upgrade RN to ≥0.80 and enable new architecture, v11 is the future-proof target, but budget for renames (MapView→Map, ShapeSource→GeoJSONSource, camera API realignment) touching every screen.
- API mapping rnmapbox→MapLibre RN v10 is mechanical: `Mapbox.MapView`→`MapView`, `Mapbox.Camera`/`fitBounds`→`Camera` (same `fitBounds` method in both, inherited from the shared rnmapbox lineage), `StyleURL` prop→`styleURL`, layers identical. `setAccessToken` simply disappears.
- jest: rnmapbox's `@rnmapbox/maps/setup-jest` mock will need a MapLibre RN equivalent or a hand-rolled mock (WeRide mocks RN maps in `app/jest.setup.js` per repo AGENTS.md).

### Gaps
- Could not confirm whether npm's `react-native-maplibre-gl` package (community fork mentioned in the assignment) exists/is maintained — searches only surfaced the official MapLibre RN package and the PearFarmer/Expo forks. Treat "community fork" as a dead end unless someone checks npm directly.
- Exact React Native version support matrix of MapLibre RN v10.4.x not found; "lower versions might work" is all the docs say for v11.
- No 2024–2026 blog post directly comparing rnmapbox vs MapLibre RN migration effort was surfaced; the primary sources (fork announcement + migration guide) were used instead.

---

## Q2. Free style/tile options: what's keyless, what's limited, what breaks

### Takeaway
For a **commercial** ride app, the field narrows fast: MapTiler Free, Stadia Free, Protomaps demo API and OSM US tiles are all **non-commercial-only**. Truly keyless + commercial-OK options are essentially **OpenFreeMap** (no keys, no quota, explicit ToS allowing moderate offline downloads) and self-hosting (Planetiler + TileServer GL / PMTiles). OSM's own tile.openstreetmap.org is allowed for mobile apps but **explicitly forbids offline prefetch** and has no SLA. Paid-but-cheap exits: Stadia Starter $20/mo, MapTiler Flex $25/mo, Thunderforest $125/mo.

### Cited Findings

**OpenFreeMap — keyless, no quota, commercial-OK (best fit)**
- Public instance is "completely free: there are no limits on the number of map views or requests. There's no registration, no user database, no API keys, and no cookies." Donation-funded (two Hetzner machines, not behind a CDN). — [Simon Willison link blog, Sep 2024](https://simonwillison.net/2024/Sep/28/openfreemap), [OpenFreeMap](https://openfreemap.org/)
- Styles (OpenMapTiles schema): `https://tiles.openfreemap.org/styles/liberty`, `/positron`, `/bright`; planet tiles at `https://tiles.openfreemap.org/planet/latest`. — [OpenFreeMap via leafmap docs](https://leafmap.org/maplibre/openfreemap), [hysenlabs project summary](https://hysenlabs.com/projects/hyperknot-openfreemap)
- ToS **explicitly permits offline downloads** in apps: each download ≤ **3,000 tiles or 50 MB**, ≤ **4 parallel requests**, unique User-Agent identifying the app; larger requires contacting them. No non-commercial clause in the ToS. — [OpenFreeMap ToS](https://openfreemap.org/tos/)
- Scope limits: no search/geocoding, routing, static images, raster/satellite tiles, or elevation — tiles + styles only; you pair it with your own routing (WeRide has its own server). — [hysenlabs summary of README](https://hysenlabs.com/projects/hyperknot-openfreemap)
- Architecture: no tile server process at all — 300M hard-linked ~450-byte files on Btrfs images served by nginx; weekly planetiler builds (OpenMapTiles profile). — [hysenlabs](https://hysenlabs.com/projects/hyperknot-openfreemap), [Planetiler README](https://github.com/onthegomap/planetiler)
- LFMaps (lfmaps.fr) is a third-party mirror "powered by OpenFreeMap" claiming no quotas — adds no guarantees beyond OpenFreeMap itself. — [LFMaps](https://lfmaps.fr/en/)

**OpenStreetMap Foundation servers (tile.openstreetmap.org) — keyless but restrictive for apps**
- Must: correct HTTPS URL, visible OSM attribution, valid identifying User-Agent, cache per HTTP headers (or ≥7 days), no no-cache headers. Should: not hard-code the tile URL (allow switching without app update), publish contact email, HTTP/2+. Native apps "usually do not have a referer, this is ok." — [OSMF Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/)
- Must NOT: bulk download/scrape, **prefetch features**, i.e. "Download city/country for offline use" or "Save area for later" are prohibited; policy explicitly says "If you require offline maps, use self-hosted tiles or a provider that explicitly allows offline/prefetching." — [OSMF Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/)
- Availability best-effort, no SLA; access may be blocked without notice if usage degrades service. — [OSMF Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/)
- OSMF also runs vector.openstreetmap.org (Shortbread-format vector tiles) with its own separate policy (valid UA, 7-day caching, no no-cache). — [OSMF Vector Tile Usage Policy](https://operations.osmfoundation.org/policies/vector/)

**Stadia Maps — free tier non-commercial only**
- Free: 200,000 credits/month, 1 vector tile = 1 credit, standard raster = 1 credit/tile, satellite = 4 credits/tile, static maps = 20 credits/req; "No additional usage" (hard stop); **commercial use not allowed** (free tier is "for development, evaluation, and non-commercial use"; ToS: "Our free tier may only be used for non-commercial or evaluation purposes"). — [Stadia pricing](https://stadiamaps.com/pricing/), [Stadia Service Limits](https://docs.stadiamaps.com/limits/), [Stadia ToS](https://stadiamaps.com/terms-of-service)
- Paid entry: Starter $20/mo = 1M credits, +3¢/1000 overage, commercial allowed. Standard $80/mo (7.5M credits, + satellite). — [Stadia pricing](https://stadiamaps.com/pricing/)
- Mobile auth: "For mobile, backend, and non-local web development, you'll need either domain auth or an API key" — so an API key is required in an RN app. Has official MapLibre RN quickstart. — [Stadia raster docs](https://docs.stadiamaps.com/raster/), [Stadia docs sidebar](https://docs.stadiamaps.com/limits/)

**MapTiler Cloud — free tier non-commercial, suspends on overage**
- Free: 1 API key, 5 custom styles, 5 GB storage, **5,000 sessions/month, 100,000 API requests/month**; vector tile = 1 request, rendered 512px raster = 4 requests, static map image = 15 requests; "Suitable for testing, PoC, prototyping, personal, or non-commercial use"; overage behavior on Free: **"Service suspended for remainder of month."** — [MapTiler pricing](https://www.maptiler.com/cloud/pricing/), [rate-limit transcription](https://github.com/api-evangelist/maptiler/blob/main/rate-limits/maptiler-rate-limits.yml)
- Flex $25/mo: 25k sessions + 500k requests, overage $2/1k sessions + $0.10/1k requests. Unlimited $295/mo: 300k sessions + 5M requests. — [MapTiler pricing](https://www.maptiler.com/cloud/pricing/)
- Self-host "On-Prem Free" server: non-commercial, **max 100 MAU**, watermarked rasterization; On-prem Standard $2,500/yr. Tile scraping/bulk download prohibited. — [MapTiler on-prem pricing](https://www.maptiler.com/data/pricing/), [MapTiler terms](https://www.maptiler.com/terms/server-data/)

**Thunderforest — key-required free tier, activity-themed styles**
- Hobby Project: **150,000 tile requests/month free**, global coverage, no payment required; vector-tile and static-map API requests count as **10** map-tile requests each. Paid: Solo $125/mo (1.5M), Small Business $255/mo (15M, first tier with bulk downloads). API key required. — [Thunderforest pricing](https://www.thunderforest.com/pricing/), [quota article](https://www.thunderforest.com/articles/using-your-quota)
- A third-party terms transcription claims: "CC-BY-SA 4.0, caching proxies and redistribution not permitted, **in-browser and on-device caching for offline use is allowed**, bulk downloading requires Small Business+, honest Referer/User-Agent" — moderate confidence (aggregator, not primary). — [apio.sh Thunderforest profile](https://apio.sh/apis/thunderforest)

**Protomaps — free self-hosted files; hosted API free for non-commercial**
- "The planet for free" — planet.pmtiles (~120 GB, z0–15) built from OSM + Natural Earth, downloadable; regional extracts via `pmtiles extract` CLI; daily builds at maps.protomaps.com/builds. Generated by Planetiler "in 2-3 hours on a modest computer". — [Protomaps downloads](https://docs.protomaps.com/basemaps/downloads), [protomaps/basemaps](https://github.com/protomaps/basemaps)
- Hosted API: "sign up for an API key and use a demo API with a soft limit of **1,000,000 tile requests per month**. **Commercial use of this API requires becoming a GitHub Sponsor.**" — [Protomaps about](https://protomaps.com/about)
- Licensing: code BSD-3, style visual design CC0, tilesets ODbL Produced Works — "Web maps and native apps that use this Produced Work must visibly attribute © OpenStreetMap"; forks/resellers must not use the Protomaps name. — [protomaps/basemaps LICENSE](https://github.com/protomaps/basemaps/blob/main/LICENSE.md), [basemaps README](https://github.com/protomaps/basemaps)
- PMTiles = single static archive served via HTTP range requests; "If you know how to use S3, you know how to publish earth-scale, interactive maps." — [protomaps.com](https://protomaps.com/)

**OpenStreetMap US tiles** — keyless-ish (Origin-based tiers) but **non-commercial only**: "Any revenue-generating use requires written permission"; Starter tier has limited daily requests; auto-suspension on excess. Attribution: "Tiles by OSM US © OpenStreetMap © OpenMapTiles". — [tiles.openstreetmap.us usage policy](https://tiles.openstreetmap.us/usage-policy/)

**Other raster options** — openmaps.fr (OpenTopoMap/OpenHikingMap): free for non-commercial, firm limit 500k tiles/month. — [openmaps.fr policy](https://openmaps.fr/tile-usage-policy.html)

**Self-hosting stack (all FOSS, zero license cost)**
- **Planetiler**: builds planet-scale MBTiles/PMTiles vector tiles "in a few hours on a single machine without any external tools or database"; output served by TileServer GL, Martin, or pmtiles. — [Planetiler README](https://raw.githubusercontent.com/onthegomap/planetiler/main/README.md)
- **TileServer GL** (MIT-ish open source, MapTiler-maintained): serves vector tiles + GL styles + server-side rasterization via MapLibre Native; "designed to serve vector tiles and provide rasterization… It is a raw rendering tool and it does not contain any caching." Node 20+/Docker. `tileserver-gl-light` is the no-rasterization variant. — [maptiler/tileserver-gl](https://github.com/maptiler/tileserver-gl), [TileServer GL vs MapTiler Server](https://docs.maptiler.com/guides/self-hosting/map-server/maptiler-server-and-tileserver-gl-compared)
- OpenMapTiles schema itself is "BSD + CC-BY… you are still obliged to follow the original ODbL license and attribute OpenStreetMap data properly as well as attribute the OpenMapTiles project itself." — [openmaptiles.org generate docs](https://openmaptiles.org/docs/generate/generate-openmaptiles/)
- OpenFreeMap publishes its whole production setup (Btrfs + nginx, no DB) as a template for self-hosting. — [hysenlabs](https://hysenlabs.com/projects/hyperknot-openfreemap)
- The assignment mentioned tiles.osm.jp — no source surfaced for it; note as gap.

### Inferences
- Decision matrix for WeRide (commercial ride app): **OpenFreeMap is the only zero-cost, keyless, no-quota, commercial-permitted hosted option found.** Everything else is either non-commercial-only (Stadia Free, MapTiler Free, Protomaps demo API, OSM US, openmaps.fr), quota-capped (Thunderforest 150k/mo, where vector requests count 10×), or paid.
- Rough traffic sanity check: a ride app panning a map can fetch tens of tiles per minute per active user; 100k–200k free monthly credits (Stadia/MapTiler) is exhausted by even a handful of daily active users without aggressive caching — these free tiers are dev/POC-scale, not production-scale. OpenFreeMap's donation-funded no-quota model is the outlier, but it has no SLA (two Hetzner boxes) — keep the style URL swappable (the OSMF policy recommendation of "switch without a software update" is good engineering anyway, and AGENTS.md already notes the routing-eta server as a natural place for a caching proxy later).
- Middle path if OpenFreeMap reliability scares anyone: a $20/mo Stadia Starter or $25/mo MapTiler Flex gives commercial rights + overage billing instead of hard stops.
- Protomaps PMTiles self-hosted on cheap object storage ("pennies") is the cheapest scale-your-own path, but native MapLibre RN needs the pmtiles protocol/asset handling verified — not confirmed in sources (see Gaps).

### Gaps
- No primary-source confirmation of tiles.osm.jp terms (didn't surface in search).
- OpenFreeMap's donation-run capacity/uptime history and abuse-throttling behavior not documented publicly; no rate limit is stated but neither is any guarantee.
- Thunderforest's commercial-use policy on the free Hobby tier is ambiguous in primary sources (pricing page doesn't say "non-commercial only"; a third-party doc says commercial use carries "an additional monthly fee" historically). Verify with Thunderforest directly if considering it.

---

## Q3. OSM licensing (ODbL) + tile policy obligations for a mobile app; when "free" breaks

### Takeaway
ODbL obligations are light for an app: visible attribution ("© OpenStreetMap contributors") on the map, and share-alike only triggers if you redistribute a **derivative database** — displaying tiles in-app does not make your app ODbL-licensed. The tile *usage policy* is the operational constraint: cache ≥7 days, identify your app, never bulk-download, and never build "download area for offline" features against tile.openstreetmap.org. When traffic grows, free breaks as: OSMF blocks you without notice (no SLA), commercial-hosted free tiers hard-stop or suspend, and commercial self-hosting becomes a bandwidth bill.

### Cited Findings
- ODbL obligations: "the credit should appear in the corner of the map, as commonly seen with map APIs/libraries"; if you produce a Derivative Database you must share it under ODbL — but "The license does not force you to distribute or make any data available." App code is not affected. — [OSM Wiki Legal FAQ](https://wiki.openstreetmap.org/wiki/Legal_FAQ)
- Attribution wording: "Map data © OpenStreetMap contributors" (the word "contributors" may be omitted if space is limited); if using OpenMapTiles schema tiles, also "© OpenMapTiles"; OSM US requires "Tiles by OSM US © OpenStreetMap © OpenMapTiles". — [Legal FAQ](https://wiki.openstreetmap.org/wiki/Legal_FAQ), [OSM US policy](https://tiles.openstreetmap.us/usage-policy/)
- Protomaps restates it: "Web maps and native apps that use this Produced Work must visibly attribute © OpenStreetMap - for example, in the corner of the map display." — [protomaps/basemaps README](https://github.com/protomaps/basemaps)
- Mobile-app specifics on tile.openstreetmap.org: valid app-identifying User-Agent required ("Using a library's default User-Agent is NOT recommended as they may be blocked"), native apps don't need Referer, must cache locally per HTTP expiry (min 7 days), must not send no-cache headers, must use HTTPS, and must not offer prefetch/offline-download features. Hard-coding the tile URL is discouraged; a "Report a map issue" link and contact email are recommended. — [OSMF Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/)
- "We may block access, without notice, if your usage degrades the service"; "Availability is best-effort: there is no SLA or guarantee." — [OSMF Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/)
- Real-world enforcement exists: OSM community threads about apps being "General Block[ed]" for not following the tile usage policy. — [OSM community forum thread](https://community.openstreetmap.org/t/general-block-app-is-not-following-the-tile-usage-policy-of-openstreetmap-volunteer-run-servers/147545)
- Commercial-use boundaries of "free" tiers: Stadia Free "may only be used for non-commercial or evaluation purposes" ([ToS](https://stadiamaps.com/terms-of-service)); MapTiler Free is for "personal, or non-commercial use" ([pricing](https://www.maptiler.com/cloud/pricing/)); Protomaps demo API "Noncommercial use is free; for commercial use, become a GitHub Sponsor" ([protomaps.com/about](https://protomaps.com/about)); OSM US: "non-commercial use. Any revenue-generating use requires written permission" ([policy](https://tiles.openstreetmap.us/usage-policy/)).
- Data-update cadence matters for a routing app: OpenFreeMap rebuilds planet tiles weekly ([Planetiler README](https://github.com/onthegomap/planetiler) lists OpenFreeMap as using planetiler weekly); Protomaps offers daily builds ([downloads](https://docs.protomaps.com/basemaps/downloads)); OSM data itself is "updated within a few hours of edits" at Thunderforest ([apio.sh](https://apio.sh/apis/thunderforest)).

### Inferences
- Compliance checklist for the app: (1) visible "© OpenStreetMap contributors" (plus "© OpenMapTiles" if using OpenMapTiles-schema tiles) in a map corner; (2) custom User-Agent identifying the app (MapLibre Native sets a library UA by default — override via the RN library's CustomHttpHeaders/transformRequest); (3) respect HTTP cache headers or cache tiles ≥7 days (MapLibre's default HTTP cache does this); (4) keep tile/style URLs configurable server-side; (5) any offline area-download feature must target OpenFreeMap (explicitly allowed ≤3k tiles/50MB per download), self-hosted tiles, or Thunderforest — never osm.org servers.
- A ride app implies monetization → budget for the paid tier of a provider or the OpenFreeMap/self-host route from day one; do not build the product on any non-commercial free tier.
- When "free" breaks, in order: OSMF → IP-block you (no notice, no appeal SLA); hosted free tiers → hard-stop/suspend mid-month; self-host → your egress bill grows linearly with DAUs (vector tiles keep this cheap — 10s of KB per view at typical zooms).

### Gaps
- No published quantitative guidance found on typical OSMF blocking thresholds (requests/day per IP or app). Anecdotal only.

---

## Q4. Offline maps / caching in the open-source stack (road use, weak connectivity)

### Takeaway
MapLibre Native (and hence MapLibre RN) has first-class **offline packs** — the same OfflineManager API rnmapbox already exposes (WeRide can port its offline code almost verbatim): download a bbox+zoom range+style URL into a local database, automatic offline use when network drops. This is provider-agnostic: it works against OpenFreeMap (which explicitly allows ≤3,000-tile/50MB app downloads) or your own tiles, and is expressly forbidden only against osm.org's public tiles. Additionally, PMTiles/MBTiles let you bundle regional maps into the app binary or download them yourself.

### Cited Findings
- MapLibre RN OfflineManager: "singleton that manages offline packs… offline resources are stored in a database"; `createPack({ mapStyle, minZoom, maxZoom, bounds, metadata }, progressListener, errorListener)` → `Promise<OfflinePack>`; also `invalidatePack(id)` ("checks that the tiles… match those from the server… more efficient than deleting"), `deletePack(id)`, `getPacks()`, `getPack(id)`, `setProgressEventThrottle`, `addListener`. — [MapLibre RN OfflineManager docs](https://maplibre.org/maplibre-react-native/docs/modules/offline-manager/), [source md](https://github.com/maplibre/maplibre-react-native/blob/main/docs/content/modules/offline-manager.md)
- rnmapbox's OfflineManager has the same shape (`name`-keyed packs, `styleURL`, `bounds: [[neLng,neLat],[swLng,swLat]]`, `setTileCountLimit`) — so migration is mostly prop/name-level. — [rnmapbox offlineManager docs](https://rnmapbox.github.io/docs/components/offlineManager)
- v11 changed pack identity from `name` to `id` in status/error callbacks. — [Migrating to v11](https://maplibre.org/maplibre-react-native/docs/setup/migrations/v11/)
- MapLibre Compose (sibling library) documents the same design and shows an OpenFreeMap offline example (`styleUrl = "https://tiles.openfreemap.org/styles/liberty"`), plus `Shape`-based packs that download a region covering a GeoJSON geometry instead of a bbox; "Once a pack is downloaded, the map uses its resources automatically when the device has no network. No map configuration is required." — [MapLibre Compose offline docs](https://maplibre.org/maplibre-compose/offline)
- Provider rules for offline: OSMF public tiles — offline/prefetch "rely on prefetch/bulk downloading and are therefore prohibited… use self-hosted tiles or a provider that explicitly allows offline/prefetching" ([policy](https://operations.osmfoundation.org/policies/tiles/)); OpenFreeMap — allowed ≤3,000 tiles or 50 MB per download, ≤4 parallel requests, unique UA ([ToS](https://openfreemap.org/tos/)); Thunderforest — on-device caching for offline allowed, bulk download needs paid tier (third-party transcription, moderate confidence — [apio.sh](https://apio.sh/apis/thunderforest)).
- PMTiles route: one static archive (planet ≈120 GB z0–15; regional cutouts via `pmtiles extract --maxzoom`; "each additional zoom level roughly doubles the size") servable from object storage via HTTP range requests, or usable offline as a single file. — [Protomaps downloads](https://docs.protomaps.com/basemaps/downloads), [protomaps.com](https://protomaps.com/)
- MapTiler's free **desktop** engine can produce MBTiles offline archives (free tier: 100 Mpx, 1k vector features; paid for real use) — useful for generating city extracts without writing a pipeline. — [MapTiler Engine pricing](https://www.maptiler.com/engine/pricing)

### Inferences
- Best offline design for a motorcycle/ride app on this stack: (a) runtime OfflineManager packs per service city (bbox + zoom cap, e.g. 10–16, against OpenFreeMap style) — same code shape as rnmapbox today; (b) optionally pre-bundle a coarse (low-zoom) national basemap as a PMTiles/MBTiles asset in the APK/IPA for zero-network boot; (c) keep hazard/FL data (WeRide's own modules) separate from map tiles so OSM cache rules don't entangle app data.
- Offline pack size control: vector tiles are tiny (OpenFreeMap files avg ~450 bytes pre-gzip); a city at z≤14 will sit comfortably under OpenFreeMap's 3,000-tile/50MB-per-download guideline, which is likely why the ToS numbers look mobile-shaped.
- Bundling PMTiles natively in MapLibre RN requires serving the local file over a localhost/asset scheme or registering the pmtiles protocol — plausible but **not verified** for the native (non-GL-JS) renderer.

### Gaps
- No source found confirming MapLibre **Native** (RN/Android/iOS) support for PMTiles or direct MBTiles style/tile sources out of the box; JS MapLibre GL has a pmtiles plugin, native parity unconfirmed.
- No published numbers on MapLibre RN offline pack download throughput or storage overhead.

---

## Q5. Licensing history (Mapbox fork) and what MapLibre's license permits

### Takeaway
MapLibre Native is the December-2020 fork of Mapbox GL Native made just before Mapbox relicensed to a proprietary model; it is **BSD 2-Clause**, and the RN wrapper is **MIT** — no tokens, no royalties, no user caps, no "powered by" clauses. rnmapbox/@rnmapbox/maps is MIT JS glue but links the **proprietary Mapbox native SDK**, which is what forces the Mapbox account/token — dropping Mapbox means swapping the native SDK, i.e. swapping the JS package.

### Cited Findings
- "This project originated as a fork of Mapbox GL Native, before their switch to a non-OSS license in December 2020." "MapLibre Native is licensed under the BSD 2-Clause License." — [maplibre/maplibre-native README](https://github.com/maplibre/maplibre-native/blob/main/README.md)
- MapLibre RN is MIT-licensed, published with GitHub Actions provenance. — [npm](https://www.npmjs.com/package/@maplibre/maplibre-react-native), [npm.io health page](https://npm.io/package/%40maplibre/maplibre-react-native)
- The v9 fork release "removed support for the proprietary Mapbox SDK". — [CHANGELOG](https://github.com/maplibre/maplibre-react-native/blob/main/CHANGELOG.md)
- @rnmapbox/maps JS code is MIT, but it "support[s] Mapbox Maps SDK v11" and requires a Mapbox access token — the proprietary component is the native SDK it wraps. — [npm @rnmapbox/maps](https://www.npmjs.com/package/@rnmapbox/maps), [GettingStarted.md](https://github.com/rnmapbox/maps/blob/main/docs/GettingStarted.md)
- OpenFreeMap, Protomaps (BSD-3 code / CC0 design / ODbL tiles), OpenMapTiles schema (BSD+CC-BY), Planetiler, TileServer GL all permit commercial use of the software itself; only the *tile service policies* and ODbL attribution bind you. — [protomaps/basemaps LICENSE](https://github.com/protomaps/basemaps/blob/main/LICENSE.md), [openmaptiles](https://openmaptiles.org/docs/generate/generate-openmaptiles/)

### Inferences
- No license landmines: BSD-2 native + MIT JS + ODbL attribution is compatible with a closed-source commercial ride app, provided "© OpenStreetMap (+ © OpenMapTiles)" attribution stays visible and you don't redistribute a derivative OSM database (offline tile caches on user devices are generally treated as fine-grained caching, but this was not explicitly confirmed by a source — see Gaps).
- The 2020 Mapbox relicense is exactly why rnmapbox now hard-requires a Mapbox token: the JS repo survives on MIT, but its native dependency doesn't. This is the structural reason "keep rnmapbox, change tiles" is not a real Mapbox exit.

### Gaps
- No authoritative legal source found on whether user-device offline OSM tile caches constitute a "Derivative Database" under ODbL (community consensus leans no, but that's unverified opinion).

---

## Q6. Performance/optimization: raster vs vector on mobile, caching, preloading

### Takeaway
Vector tiles are the right default for this stack (tiny payloads, GPU rendering, client-side restyling, offline-friendly); raster tiles cost less CPU at render time but more bandwidth and are only worth it as a TileServer GL fallback or very-low-end fallback. The levers that matter on the road: disk+memory tile cache (MapLibre's default honors 7-day HTTP caching, which also satisfies OSMF policy), capped tile zooms, offline packs for known routes/cities, and throttled annotation updates.

### Cited Findings
- MapLibre Native renders "fast… thanks to GPU-accelerated vector tile rendering". — [maplibre-native README](https://github.com/maplibre/maplibre-native/blob/main/README.md)
- Vector tiles "have a higher degree of interactivity and also decrease bandwidth to your server" vs raster; TileServer GL exists to rasterize server-side as a fallback using the same GL styles, so vector+raster share one style/tile pipeline. — [TileServer GL announcement](https://www.maptiler.com/news/2016/08/tileserver-gl-maps-with-gl-json-styles-from-your-server), [repo](https://github.com/maptiler/tileserver-gl)
- Tile-size math: OpenFreeMap files average ~450 bytes (vector, on-disk before transport compression) — 300M files on two machines — versus raster PNGs typically tens of KB each; this is the bandwidth case for vector on cellular. — [hysenlabs](https://hysenlabs.com/projects/hyperknot-openfreemap)
- Cache rules that double as compliance: OSMF requires caching tile downloads "locally according to HTTP Expiry Header, alternatively a minimum of 7 days" and forbids no-cache headers — MapLibre Native's standard HTTP cache implements exactly this when policies are set sanely. — [OSMF Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/)
- Framerate/perf controls in the wrappers: MapLibre RN exposes `setMaxAnimationFps` (Android UserLocation FPS extraction too) and OfflineManager progress throttling (default 500ms) — throttling bridge events matters for battery during downloads. — [CHANGELOG](https://github.com/maplibre/maplibre-react-native/blob/main/CHANGELOG.md), [OfflineManager docs](https://maplibre.org/maplibre-react-native/docs/modules/offline-manager/)
- Android rendering-surface choice affects overlays: MapLibre RN v11 defaults Android to GLSurfaceView (TextureView via `androidView="texture"`) — relevant if WeRide composes the map with blur/animated views. — [Migrating to v11](https://maplibre.org/maplibre-react-native/docs/setup/migrations/v11/)

### Inferences
- Battery/CPU: both tile types are composited by the same GPU engine in MapLibre Native; the practical differences are network radio wakeups (raster ≈ 4–10× more bytes → more radio-on time, the dominant battery cost on mobile) and vector's per-frame CPU cost for label placement/filtering (GPU-offloaded; negligible on modern phones, worst on low-end Androids with huge zoom ranges). Treat this as engineering judgment — no RN-specific benchmark source was found.
- Optimization checklist for WeRide: cap offline/live tile zoom (e.g. maxRasterZoom/maxNativeZoom style caps), keep one style URL configurable server-side, use CircleLayer/LineLayer data-driven properties instead of per-frame GeoJSON churn for the vehicle marker, use Feature State (now exposed in MapLibre RN v11.5.0) for highlight updates rather than re-setting source data, prewarm the nearest city's offline pack on Wi-Fi, and set `setProgressEventThrottle` generously during bulk downloads.
- For weak-connectivity road use, offline packs (Q4) dominate every online caching trick; the online cache then only handles overflow areas.

### Gaps
- No source found with measured battery/CPU benchmarks (raster vs vector, MapLibre RN vs rnmapbox) on React Native specifically; the wrappers share the same native renderer so differences vs rnmapbox should be nil, but this is inference.

---

## Bottom-line recommendation (synthesis for the report writer)

1. **Library**: `@maplibre/maplibre-react-native@10.x` is the lowest-risk drop-in for RN 0.73/old-arch (same MapView/ShapeSource/CircleLayer/LineLayer/Camera/fitBounds surface, delete `setAccessToken`); plan a later jump to v11 when RN ≥ 0.80 + new arch lands (renames: Map, GeoJSONSource, GL-JS-aligned Camera). rnmapbox itself is not an exit path — current versions require Mapbox SDK v11 + RN 0.79+.
2. **Tiles/styles**: OpenFreeMap (`/styles/liberty|positron|bright`) — keyless, unlimited, commercial-permitted, explicitly offline-friendly up to 3k tiles/50MB per download; keep the URL swappable. Fallback paid options: Stadia Starter $20/mo or MapTiler Flex $25/mo (both commercial + overage billing). Avoid building on any non-commercial free tier. Self-host escape hatch: Planetiler → MBTiles/PMTiles → TileServer GL/Martin, or Protomaps PMTiles on object storage.
3. **Compliance**: visible "© OpenStreetMap contributors (+ © OpenMapTiles)", app-identifying User-Agent, ≥7-day HTTP caching, no prefetch against osm.org servers, server-side-switchable style URL.
4. **Offline**: port existing rnmapbox offlineManager code to MapLibre RN's OfflineManager (per-city bbox packs against OpenFreeMap), optionally bundle a low-zoom PMTiles/MBTiles regional map.
