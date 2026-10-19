# Free / near-free alternatives to Mapbox (and Google) Directions + Geocoding for a Node.js ride-tracking backend (India-first, current as of Oct 2026)

Context from the repo (this replaces/parallels `modules/routing-eta/server/mapbox_directions.js` and the geocoder):
- The server already has a provider abstraction: `server/providers/index.js` registers `mapbox` and `ola` route providers **and** geocoders (`ola_geocoder.js` exists); `ROUTING_PROVIDER=ola` selects Ola (`server/providers/config.js`, comment at `server/astar.js:354`). The Ola adapter is annotated "verified live against api.olamaps.io with a working key" (`server/providers/ola_route_provider.js:4`).
- `mapbox_geocoder.js` does **not exist** — geocoding already goes through the provider layer (`ola_geocoder.js`), so only directions are truly Mapbox-bound.
- The server dir already has `docker-compose.yml` (`modules/routing-eta/docker-compose.yml`), so self-hosted engines fit existing tooling.

## 1. Hosted free routing (directions/ETA) APIs — what's actually free

### Takeaway
Free hosted directions exist in three tiers: (a) key-based free quotas good enough for a prototype — Ola (100K/month/API in India), TomTom (2,500/day), HERE (~5–30K/month, numbers conflict), OpenRouteService (~2K/day) and Stadia Maps (200K credits/month, **non-commercial only**); (b) keyless public demo servers (OSRM, Nominatim, Photon) that explicitly forbid production use; (c) self-hosted, which is unlimited and cheap. GraphHopper's free tier (500 credits/day) is non-commercial-only and too small for production.

### Cited Findings

**OSRM public demo (`router.project-osrm.org` / `routing.openstreetmap.de`)**
- Official API usage policy: "Excessive use is not allowed. If your requests are impacting the service stability, we will block you"; must display ODbL + OSRM attribution; valid User-Agent required; "Access to the Demo Server shall be withdrawn at any time and without giving a reason"; "We don't give any quality guarantees. The Demo Sever is supplied on best effort basis." — [OSRM Api-usage-policy (GitHub wiki)](https://github.com/Project-OSRM/osrm-backend/wiki/Api-usage-policy)
- The policy now redirects to FOSSGIS-run conditions for the current demo server: https://routing.openstreetmap.de/about.html and German terms at fossgis.de — [same wiki page](https://github.com/Project-OSRM/osrm-backend/wiki/Api-usage-policy)
- Community moderator on an app polling every 3–5 s per user: "It's usage policy does forbid heavy usage. An app, where every single user calls the service every 3-5 seconds, falls under very heavy usage." — [OSM community forum, Jun 2024](https://community.openstreetmap.org/t/osrm-route-api-rate-limit/114082)
- Library defaults warn loudly: "You are using OSRM's demo server. Please note that it is NOT SUITABLE FOR PRODUCTION USE." — [GIS StackExchange](https://gis.stackexchange.com/questions/374397/how-can-i-change-osrm-server-with-leaflet-routing-machine)
- OSRM itself is BSD-2 licensed open source (relevant to self-hosting) — [project-osrm.org](https://project-osrm.org/)

**GraphHopper cloud free plan**
- Free plan: €0/month, **500 credits/day**, max 5 locations/request, no credit card required — [GraphHopper pricing](https://www.graphhopper.com/pricing/)
- Footnote 2 on that page: "The Free Plan is for **non-commercial use only**. It has a limited credit count per minute, a limited set of vehicle profiles and cannot use the flexible mode"; "The Free Plan does not include any guarantees."
- Paid floor: Basic €69/month = 5,000 credits/day, max 1 req/s, 100 credits/min — [same page](https://www.graphhopper.com/pricing/)
- White-label (no GraphHopper attribution) only on paid plans; free requires attribution — [GraphHopper pricing footnote 6](https://www.graphhopper.com/pricing/); attribution docs: [graphhopper.com/attribution](https://www.graphhopper.com/attribution/)
- Geocoding on GraphHopper's cloud costs 0.3–0.9 credits/request depending on underlying provider — [pricing page estimator](https://www.graphhopper.com/pricing/)

**OpenRouteService (HeiGIT)**
- **URL migration in 2026**: `api.openrouteservice.org` deprecated Apr 28, 2026; quota on old URL cut to 10% Aug 27, 2026; full shutdown Nov 2–6, 2026. New base: `api.heigit.org/openrouteservice/v2/directions` (geocoding → `api.heigit.org/pelias/v1`). Existing API keys already work on the new URLs. — [ORS announcement](https://ask.openrouteservice.org/t/deprecating-api-openrouteservice-org-in-favour-of-api-heigit-org/7912)
- Plans: "Standard — Free to use for everyone. Restrictions apply for some endpoints"; exact per-endpoint quotas live behind the account dashboard — [HeiGIT plans](https://account.heigit.org/info/plans)
- Free directions quota ≈ **2,000 requests/day** — [apio.sh ORS profile, Jun 2026](https://apio.sh/apis/openrouteservice) (secondary source; official dashboard requires login — see Gaps)
- Homepage advertises "up to 500 Isochrones per day for free" — [openrouteservice.org](https://openrouteservice.org/)
- ToS enforcement: exceeding daily quota or requests/second triggers 429/403 — [HeiGIT ToS](https://account.heigit.org/info/tos); there were also spurious "Quota exceeded" 403 outages in Sep 2026 — [ORS forum thread](https://ask.openrouteservice.org/t/quota-exceeded-on-directions-while-dashboard-shows-full-quota-standard-key/8068)
- Requires a free API key (HeiGIT account).

**HERE**
- Recent (2026) third-party trackers say the free tier is **30,000 free transactions/month across most APIs, no credit card**; Geocoding & Search 30K/month, Routing only **5,000 transactions/month** free — [pricingapis.com (official pricing tracker, updated Mar 4 2026)](https://pricingapis.com/maps/here-maps); [Placematic HERE pricing 2026](https://placematic.com/here-location-services/here-pricing/)
- Older sources claim 250,000 free transactions/month — [Reddit 2022](https://www.reddit.com/r/webdev/comments/94qs1d/here_maps_launches_new_generous_freemium_plan/); [StackOverflow](https://stackoverflow.com/questions/61797351/here-location-services-api-freemium-plan-question) — **conflict: HERE clearly cut the free tier over time; trust the 2026 numbers (30K/month, routing 5K/month).**

**TomTom**
- Free tier: **2,500 transactions/day** across routing, search/geocoding, traffic and maps; no credit card needed — [TomTom newsroom press release](https://www.tomtom.com/newsroom/press-releases/general/20046/tomtom-offers-developers-free-and-easy-access-to-their-online-apis); [Volpis TomTom pricing 2026](https://volpis.com/blog/tomtom-maps-vs-google-maps-for-app-development/) (2,500 free non-tile requests/day, 50,000 free tile requests/day); [geoawesome overview](https://geoawesome.com/all-need-know-tomtom-maps-api/)
- Official pricing page confirms "Free monthly requests per API, no credit card needed" — [docs.tomtom.com/pricing](https://docs.tomtom.com/pricing/)
- Note: "Pricing changed effective July 1, 2026" per [Placematic HERE vs TomTom comparison](https://placematic.com/compare/here-vs-tomtom/) — re-verify current quotas at signup.

**Stadia Maps (hosted Valhalla + OSM stack)**
- Free plan: **200,000 credits/month, no credit card**, covering tiles, geocoding and routing — [Stadiamaps "What Does a Free Map API Actually Cost"](https://stadiamaps.com/learn/what-does-a-free-map-api-cost/); [Stadia switch page](https://stadiamaps.com/switch-to-stadia/)
- **But**: "The free plan is for non-commercial use only. Commercial use requires a paid subscription (starting at $20/month)" — [Stadia routing product page](https://stadiamaps.com/products/routing-navigation/). A ride-hailing app is commercial, so Stadia free = not viable beyond prototyping.
- Traffic-influenced routing entered public preview (2026) — [Ian Wagner (Stadia) LinkedIn](https://www.linkedin.com/posts/iwagner_standard-routing-stadia-maps-documentation-activity-7450091214789349376-fqG4) — i.e., traffic-aware OSM routing is emerging but paid/commercial terms apply.

**Simple Routing (hosted OSRM-compatible + hosted Valhalla)**
- OSRM-demo alternative: "100 requests a day, free, no credit card required", same OSRM API + key — [simplerouting.io](https://www.simplerouting.io/osrm-demo-server-alternative/)
- Hosted Valhalla page claims a "generous free tier, no credit card" — [simplerouting.io/hosted-valhalla](https://www.simplerouting.io/hosted-valhalla/) — vague; treat as tiny/uncertain. Note: Simple Routing is a vendor blog promoting itself (evaluate accordingly).

**Google (for reference)**
- Google's free usage is a monthly per-SKU credit and sources conflict on size: official pricing page says APIs "provide up to 100,000 calls at no cost per SKU per month" — [mapsplatform.google.com/pricing](https://mapsplatform.google.com/pricing/) — vs "Google recently (May 2025) changed its free tier to include 10,000 free Geocoding API calls per month" — [storelocatorwidgets summary of the May-2025 free-tier change](https://www.storelocatorwidgets.com/blogpost/20499/New_Google_Maps_API_free_credit_system_from_March_1st_2025). Google also requires a billing account with credit card (implied by all pricing docs; billing requirement not independently re-verified — see Gaps). Either way Google is the most expensive path per request ($5/1k geocoding historically).

**"Mapzania"**: search returned **zero results** — no service by that name exists; almost certainly a confusion with **Mapzen**, the original (2016–2018) free Valhalla host, which shut down in 2018 (Mapzen sunset is common knowledge; the only Mapzen-era page found is the [Mapzen "Introducing Valhalla" blog](https://mapzen.com/blog/introducing-valhalla)). Transitland (successor to Mapzen data services) publishes [Valhalla routing docs](https://www.transit.land/documentation/routing-platform/valhalla/) but no free-quota terms were found — see Gaps.

### Inferences
- For a commercial India ride app, the practical hosted-free shortlist is **Ola (already integrated) > TomTom (2,500/day, traffic included) > OpenRouteService (≈2K/day, OSM)**; GraphHopper/Stadia/OSRM-demo are all non-commercial or explicitly non-production, so they can't be the production backbone.
- OSRM/ORS/Stadia responses are GeoJSON `[lng, lat]` like Mapbox v5, so a drop-in adapter for `fetchMapboxRoutes()` is small (distance/duration/geometry/steps all present in OSRM's `/route/v1` and ORS `/v2/directions`).

### Gaps
- Exact ORS free quota (2,000 directions/day) only from a secondary source (apio.sh); official numbers are behind a login at [account.heigit.org](https://account.heigit.org/info/plans), which did not render for me.
- Mapbox's own current free tier was not re-researched (goal is replacing it).
- Baidu/Amap: skipped — irrelevant for an India-first app (no source checked; not claiming anything about them).
- GraphHopper free-tier exact credits-per-route conversion not verified (support article exists but wasn't fetched).

## 2. Ola Maps (already an adapter in this repo) — free quota, key, India coverage

### Takeaway
Ola Maps is the strongest "free hosted" fit for this team: **100,000 free API calls per API per month** (no card needed within free tier), India-resident data, key-based auth, and the repo already has working route + geocoder adapters for `api.olamaps.io`.

### Cited Findings
- Ola pricing page: "Included every month: Start building with 100,000 API calls on us… 100K free calls per API", "No credit balance needed within the free tier" — [maps.olakrutrim.com/pricing](https://maps.olakrutrim.com/pricing)
- Pricing changed: "New pricing begins 1 September 2026" — prepaid credit model; past the free tier: Directions ₹0.199/request (tier 2, 100K–5M), Directions Basic ₹0.099, Geocoding & Reverse Geocoding ₹0.099, Distance Matrix ₹0.199/pair, Text Search ₹0.638, Static Maps ₹0.040 — [same page](https://maps.olakrutrim.com/pricing) (an "old pricing" page exists at `/pricing/old` for pre-Sep-2026 terms).
- Endpoints & India focus: "Our comprehensive suite of APIs includes Routing, Roads, Places, Geocode, Geofencing, Elevation, and Tiles APIs"; auth = "API key or OAuth" — [Ola Maps API reference](https://maps.olakrutrim.com/apidocs), [Scalar API reference](https://maps.olakrutrim.com/krutrim/apidocs)
- India data residency: "Made in India / Data stays in India", SOC 2 / ISO 27001 — [pricing page footer](https://maps.olakrutrim.com/pricing)
- Earlier free-tier claims (pre-2026): "Ola is offering developers a free tier for all mapping and location-based APIs, including autocomplete, reverse geocoding" — [LinkedIn post](https://www.linkedin.com/posts/sudeep_srivastava_google-maps-cuts-prices-by-70-for-developers-activity-7220036347594489856-dD8rLet) (weak source, undated — prefer the official pricing page).
- Repo evidence: `OLA_MAPS_API_KEY` env var (`server/providers/config.js:14`), base URL `https://api.olamaps.io` (`config.js:9`), directions endpoint `POST /routing/v1/directions`, geocode `POST/GET /places/v1/geocode`, reverse `places/v1/reverse-geocode` (`server/test/route_providers.test.js:102-104`), and a live-verified comment (`ola_route_provider.js:4`).

### Inferences
- 100K free calls/month/API ≈ 3,300/day per endpoint (directions, geocode, reverse-geocode each counted separately) — comfortably covers an MVP; beyond that Ola is cheap (₹0.05–0.20/request), so this is a "near-free" rather than hard-cap option.
- Traffic caveat: the repo's own adapter notes `legs[].duration_in_traffic: NOT returned by traffic_metadata=true here` (`ola_route_provider.js:14`), and it prefers `duration_in_traffic` but falls back to `duration` (`ola_route_provider.js:142,153`). So Ola's ETA may be free-flow despite the `traffic_metadata` flag — verify with live data before promising traffic-aware ETA.

### Gaps
- Ola's rate limit (requests/second) and fair-use policy details: the Fair Usage Policy PDF ([fair-usage-policy-2026.pdf](https://maps.olakrutrim.com/legal-docs/fair-usage-policy-2026.pdf)) was not fetched.
- Whether Ola Maps coverage is India-only or global was not explicitly documented in fetched pages (product is India-focused by marketing; no global-coverage claim found).
- Whether the 100K free tier requires a registered card: page says no credit balance needed *within* free tier; card-on-file behavior pre-Sep-2026 was auto-debit ([FAQ 4](https://maps.olakrutrim.com/pricing)).

## 3. Self-hosted open-source routing: OSRM vs Valhalla vs GraphHopper vs BRouter

### Takeaway
Self-hosting is the only truly unlimited free option and it runs fine in Docker (this repo already has `modules/routing-eta/docker-compose.yml`); for a country-sized extract like India you need roughly **8–16 GB RAM to build, ~6 GB+ RAM / tens of GB disk to serve**, on a VPS costing **≈ €5–10/month**, i.e. ~$6–12/month at today's prices. OSRM is simplest and fastest for car routing; Valhalla adds multimodal/time-dependent features at higher build cost; GraphHopper self-host is easy (Docker) but its *routing* extras (traffic, flexible models) are commercial in the enterprise edition; BRouter not researched.

### Cited Findings
- OSRM official Docker image exists ("The Open Source Routing Machine in a box… High performance routing engine written in C++14… Docker Images") — [Docker Hub osrm/osrm-backend](https://hub.docker.com/r/osrm/osrm-backend/)
- Building OSRM data for India: "To generate OSRM data for India, docker runs consumes almost 7 GB of RAM on the server" — [Logistimo engineering blog (Medium)](https://medium.com/logistimo-engineering-blog/osrm-data-generation-and-deployment-2f5a66269342)
- Larger extracts scale up sharply: European-wide OSRM prep "will need more than the already available 32 GB of RAM" — [rcarto build log](https://rcarto.github.io/posts/build_osrm_server/); Indonesia extract needs "16+ GB at least" — [osrm-backend issue #5659](https://github.com/Project-OSRM/osrm-backend/issues/5659)
- Valhalla via Docker is a documented 3-step flow (download extract → put in `custom_files` → run `valhalla` image on port 8002) — [blog.rtwilson.com](https://blog.rtwilson.com/simple-self-hosted-openstreetmap-routing-using-valhalla-and-docker/); also [CRAN valh vignette](https://cran.r-project.org/web/packages/valh/vignettes/install-valhalla.html)
- Valhalla sizing floor: "The default 24GB disk / 6144MB RAM only covers the build. Routing tiles need several times the [disk]" — [community-scripts Valhalla page](https://community-scripts.org/scripts/valhalla?from=home); full-planet builds need far more ([valhalla issue #4855](https://github.com/valhalla/valhalla/issues/4855))
- OSRM is BSD-2 licensed ([project-osrm.org](https://project-osrm.org/)); Valhalla is open source ([github.com/valhalla/valhalla](https://github.com/valhalla/valhalla)); GraphHopper's core engine is open source ([graphhopper.com/open-source](https://www.graphhopper.com/open-source/)) — enterprise-only features are not (traffic/flexible mode are gated in the cloud product, [pricing](https://www.graphhopper.com/pricing/)).
- VPS cost: Hetzner Cloud "starting from €5" ([hetzner.com/cloud](https://www.hetzner.com/cloud/)), after a price adjustment effective 15 June 2026 ([Hetzner docs](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/)); CX22 small instance quoted at €3.79–5.49/month depending on source/date ([vpsbenchmarks](https://www.vpsbenchmarks.com/hosters/hetzner/plans/cx22), [costgoat](https://costgoat.com/pricing/hetzner), [r/BuyFromEU](https://www.reddit.com/r/BuyFromEU/comments/1rg3ttp/hetzner_just_raised_their_cloud_server_prices/)) — plan **€5–10/month** for a 2-vCPU/4–8 GB box, €15–25/month for 16 GB (needed to *build* India with OSRM/Valhalla; you can build once on a big box and shrink).
- A production user's account: "Switching to self-hosted OSRM meant those calls became free regardless of volume" — [r/selfhosted thread](https://www.reddit.com/r/selfhosted/comments/1sbg0xg/replaced_google_maps_with_osrm_on_a_production/)
- Docker fits this project: `modules/routing-eta/docker-compose.yml` exists in-repo.

### Inferences
- Recommended path: build **OSRM (car profile)** for India on a temporary 16 GB machine (~7 GB RAM for the docker build per the Logistimo blog), keep only the served artifacts (packed graph, a few GB) on a persistent €5 VPS; add a monthly re-build job for OSM updates (GraphHopper cloud offers weekly OSM updates but self-host means you own update cadence — no source for update-frequency guidance; see Gaps).
- OSRM returns free-flow durations (profile speeds) — see §5 — so the project's own ML ETA model (`eta_model.js`) stays the primary ETA source; the self-hosted engine supplies geometry + distance.
- Valhalla is the better pick only if you later want time-dependent costing/multimodal; for this app's car routing + hazard post-processing (`astar.js` already post-processes routes), OSRM's simpler, faster engine is enough.

### Gaps
- No source found for the exact india-latest.osm.pbf size or OSRM/Valhalla served-tile disk footprint for India (only RAM figures above); BRouter not researched at all (assignment asked but no sources were gathered — BRouter is Java-based and oriented to cycle touring; treat as unverified/out of scope).
- Recommended OSM data update frequency for self-hosted engines: not sourced.

## 4. Geocoding / reverse geocoding: Nominatim, Photon, Pelias, Ola, others

### Takeaway
For a ride app's address search + ride check-in reverse-geocoding: **never call `nominatim.openstreetmap.org` directly from the app** — policy allows max **1 req/s total per application**, requires app-identifying UA/Referer + ODbL attribution, explicitly wants a proxy with caching, and forbids autocomplete and "periodic requests from apps". Safe options: Ola's free 100K/month geocode/reverse (already integrated), self-hosted Photon or Nominatim behind your own proxy, or key-based free quotas (TomTom 2,500/day, ORS/Pelias ~part of its daily quota, HERE 30K/month).

### Cited Findings
**Nominatim public service (nominatim.openstreetmap.org)**
- Requirements verbatim: "No heavy uses (an absolute maximum of 1 request per second)"; "Provide a valid HTTP Referer or User-Agent identifying the application (stock User-Agents as set by http libraries will not do)"; "Clearly display attribution"; "Data is provided under the ODbL license which requires to share alike" — [OSMF Nominatim Usage Policy](https://operations.osmfoundation.org/policies/nominatim/)
- On mobile apps specifically: "Apps must make sure that they can switch the service at our request at any time (in particular, switching should be possible without requiring a software update). If at all possible, set up a proxy and also enable caching of requests. Note: periodic requests from apps are considered bulk geocoding and as such are strongly discouraged." — [same policy](https://operations.osmfoundation.org/policies/nominatim/)
- Forbidden outright: "Auto-complete search… you must not implement such a service on the client side using the API"; "Systematic queries"; "Reselling of geocoding results — Applications and services whose primary function is related to geocoding must run their own service. This includes… package/vehicle tracking applications and API resellers" — [same policy](https://operations.osmfoundation.org/policies/nominatim/)
- Apps get blocked in practice when UA/Referer is missing — ["Nominatim api blocked on mobile"](https://community.openstreetmap.org/t/nominatim-api-blocked-on-mobile/134784); [Nominatim issue #3790 "Access blocked per device"](https://github.com/osm-search/Nominatim/issues/3790)
- Policy can change without notice: "Commercial applications should keep that in mind when relying on this API for serving paying customers." — [same policy](https://operations.osmfoundation.org/policies/nominatim/)

**Photon (komoot)**
- Public API `photon.komoot.io`, no key; README: "You are welcome to use the API for your project as long as the number of requests stay in a reasonable limit. Extensive usage will be throttled or completely [blocked]" — [github.com/komoot/photon](https://github.com/komoot/photon)
- Effective throttle of komoot's public API defaults to **1 request/second** — [CRAN `valh` package docs (photon_throttle)](https://cran.r-project.org/web/packages/valh/refman/photon.html)
- Photon is open source, OSM-based, search-as-you-type oriented — [OSM wiki Photon](https://wiki.openstreetmap.org/wiki/Photon); it is also the engine behind GraphHopper's geocoding ([GraphHopper open-source page](https://www.graphhopper.com/open-source/)).

**Pelias / ORS geocoding**
- OpenRouteService's geocoding endpoint is Pelias and moves to `api.heigit.org/pelias/v1` in the 2026 migration, under the same free HeiGIT key/quota — [ORS deprecation announcement](https://ask.openrouteservice.org/t/deprecating-api-openrouteservice-org-in-favour-of-api-heigit-org/7912)
- Pelias is self-hostable open source; "Open-Source Geocoding with Pelias Instead of Google Maps" discussions confirm the self-host path exists — [r/gis thread](https://www.reddit.com/r/gis/comments/1mxw1d6/opensource_geocoding_with_pelias_instead_of/) (community source; Pelias disk requirements not quantified — see Gaps)

**Ola**
- Geocoding + Reverse Geocoding: 100K free requests/month each, then ₹0.099/request — [Ola pricing](https://maps.olakrutrim.com/pricing); endpoints `places/v1/geocode` / `places/v1/reverse-geocode` already mocked and normalized in this repo (`server/test/route_providers.test.js:103-104`, `server/providers/ola_geocoder.js`).

**Others**
- GraphHopper geocoding on the free plan: available within the 500 credits/day (0.3–0.9 credits per request), non-commercial only — [GraphHopper pricing](https://www.graphhopper.com/pricing/)
- TomTom geocoding/search: within the 2,500 free transactions/day — [TomTom press release](https://www.tomtom.com/newsroom/press-releases/general/20046/tomtom-offers-developers-free-and-easy-access-to-their-online-apis)
- HERE Geocoding & Search: 30,000 free transactions/month (2026 figure) — [Placematic](https://placematic.com/here-location-services/here-pricing/); older claim 250K/month — [distancematrix.ai](https://distancematrix.ai/blog/here-geocoding-api-review) (conflict; trust 2026 number)
- A community comparison of free geocoding APIs exists for 2026 — [scrap.io roundup](https://scrap.io/free-geocoding-api-comparison-2026) (aggregator; use only as a pointer).

### Inferences
- Architecture that satisfies both policy and scale: app → **your backend → geocoder**. For Nominatim/Photon that means self-hosting (or at minimum proxying with caching + 1 rps throttling + app User-Agent), which the "set up a proxy" clause anticipates; the repo's provider layer already gives one choke point (`providers/index.js`).
- Ride check-in reverse geocoding (GPS → address label) is user-triggered, low-volume, and caching-friendly: Ola's free 100K/month likely covers it alone; Nominatim public as a fallback only through a throttled server-side proxy, never client-side.

### Gaps
- Photon's exact written terms of use/limits page (beyond the GitHub README line) not fetched; komoot's policy link is inside their repo.
- Pelias self-hosted disk/RAM figures not sourced (known to be heavy on disk — unverified).
- Google/Mapbox geocoder free quotas: not researched (they're the incumbent being replaced).

## 5. ETA quality: what free routing can and cannot give you

### Takeaway
All free OSM-based engines (OSRM, Valhalla, ORS, GraphHopper, self-hosted) return **free-flow durations** (speed limits/profile defaults), **not live-traffic ETA**; live traffic on free tiers is only realistically available from **TomTom (2,500/day incl. traffic APIs)** and **HERE (traffic in their routing, ~5K routing tx/month free)** — the standard pattern is: free engine for geometry/distance + the project's own ML ETA model for time, optionally corrected by a traffic provider.

### Cited Findings
- Valhalla documents that it computes speeds from "speed limits in the OpenStreetMap source data, defaults for a [profile]…" — i.e., static inputs — [Valhalla Docs: Speed information](https://valhalla.github.io/valhalla/concepts/speeds/)
- OSRM has no live traffic: users must inject traffic as "a single speed/weight snapshot" and it "doesn't really support multiple day-of-week/time-of-day traffic profiles" — [osrm-backend issue #5835](https://github.com/Project-OSRM/osrm-backend/issues/5835); "Can I use travel time models in OSRM?" — [StackOverflow](https://stackoverflow.com/questions/36478821/can-i-use-travel-time-models-in-osrm)
- Consequence: Valhalla times diverge noticeably from Google: "significant and consistent discrepancy between travel time estimates from Valhalla… and Google Maps" — [OSM community thread](https://community.openstreetmap.org/t/estimated-time-significantly-different-in-valhalla-and-google-maps/143459)
- Traffic-aware free options: TomTom's free 2,500/day includes its Traffic APIs — [TomTom traffic product page](https://www.tomtom.com/products/traffic-apis/) + [press release](https://www.tomtom.com/newsroom/press-releases/general/20046/tomtom-offers-developers-free-and-easy-access-to-their-online-apis); Stadia Maps has traffic-influenced routing only in public preview (and its free plan is non-commercial) — [Stadia LinkedIn](https://www.linkedin.com/posts/iwagner_standard-routing-stadia-maps-documentation-activity-7450091214789349376-fqG4), [Stadia routing page](https://stadiamaps.com/products/routing-navigation/)
- Ola: adapter requests `traffic_metadata=true` but the repo records that `duration_in_traffic` is **not** actually returned; the code falls back to plain `duration` — `modules/routing-eta/server/providers/ola_route_provider.js:14,142,153,246` (local evidence; Ola docs not re-confirmed).
- This project already ships its own ETA model (`server/eta_model.js`) plus provider ETA — so the free-stack impact is limited to *distance/geometry quality*, not ETA: the ML model can calibrate free-flow durations against observed trip times (inference).

### Inferences
- Recommended ETA stack: OSRM/Ola route → `distanceM` + free-flow `durationS` → ML ETA model applies learned time-of-day/speed corrections → optionally blend TomTom's free traffic flow (2,500/day) for the busiest corridors only (quota math: 2,500/day ≈ one traffic call per active ride, so it's viable only if rationed).
- For "ride ETA to rider" display, Google Maps deep links already in the app can serve as a human-visible cross-check without API cost (deep links are free; no source needed for the deep-link claim beyond repo usage — not verified here).

### Gaps
- No benchmarked (2024–2026) comparison of OSRM vs Valhalla vs Ola ETA error vs Google/Mapbox for India was found; the closest is the qualitative Valhalla-vs-Google discrepancy thread cited above.
- Ola traffic metadata behavior: needs live verification (docs page not fetched).

## 6. Licensing, attribution, rate limits, and what breaks at scale

### Takeaway
Anything OSM-derived requires **visible "© OpenStreetMap contributors, ODbL" attribution** (and OSRM/Nominatim additionally ask you to credit the engine); ODbL share-alike bites only if you redistribute a *derivative database*, not route results (Produced Work) — attribution alone suffices. Scale-wise, everything keyless public (OSRM demo, Nominatim, Photon) collapses first (1 rps or "block you"), then small free quotas (GraphHopper 500/day, TomTom 2,500/day, ORS 2K/day); only Ola's 100K/month-per-API, Stadia's 200K credits (non-commercial), or self-hosting survive real growth.

### Cited Findings
- OSM attribution: "You must include attribution to OpenStreetMap and either the text of the ODbL or a link to it as part of the database, derivative database, or [produced work]" — [OSMF Licence/Attribution Guidelines](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines)
- ODbL structure: "Attribution and Share-alike license for Data/Databases… Share alike: Any Derivative Database You Publicly Use must be only under the terms of Share Alike" — [Open Data Commons ODbL 1.0](https://choosealicense.com/licenses/odbl-1.0/); "Share alike is triggered only if results are aggregated into something containing the whole or a substantial part of the OSM database. Attribution is required [otherwise]" — [LastWagon legal page](https://lastwagon.app/legal/openstreetmap) (community interpretation, consistent with OSMF FAQ: [osmfoundation.org Licence and Legal FAQ](https://osmfoundation.org/wiki/Licence/Licence_and_Legal_FAQ))
- Nominatim policy makes attribution + ODbL + share-alike explicit conditions of use — [OSMF Nominatim policy](https://operations.osmfoundation.org/policies/nominatim/)
- OSRM demo policy: "Clearly display appropriate data license attribution (ODbL) and the source of your routes (OSRM)" — [OSRM Api-usage-policy](https://github.com/Project-OSRM/osrm-backend/wiki/Api-usage-policy)
- GraphHopper free plan requires attribution (white-label is paid-only; 20% "attribution discount" exists on paid plans) — [GraphHopper pricing footnotes 1 & 6](https://www.graphhopper.com/pricing/)
- Hosted OSM engines carry their own attribution duties regardless of which engine you call — same OSMF guidelines.
- Rate limits summarized (all cited above): Nominatim 1 rps absolute max per app; Photon ~1 rps throttle; OSRM demo "excessive use → block", no guarantees; GraphHopper free 500 credits/day + per-minute cap; ORS 429/403 over quota; TomTom 2,500 tx/day; HERE 30K tx/month (routing 5K); Ola 100K/month/API then prepaid credits; Stadia 200K credits/month (non-commercial).
- What breaks at scale (inference from the above): at ~100 rides/day × a handful of API calls each, GraphHopper/ORS/TomTom free caps hit within weeks; public Nominatim/Photon/OSRM-demo will throttle or ban you; Ola's cap is the most generous hosted one but becomes metered (₹0.05–0.20/req) rather than free.

### Inferences
- Compliance checklist for this app: "© OpenStreetMap contributors" + ODbL link in app About/Legal screen; Ola attribution per Ola terms (their pricing page doesn't state an attribution requirement — check terms PDF); keep geocoding server-side with caching; never ship Nominatim/OSRM-demo endpoints in the mobile binary.

### Gaps
- Whether Ola Maps requires/attempts attribution or has data-license restrictions: terms PDF ([terms-conditions-2026.pdf](https://maps.olakrutrim.com/legal-docs/terms-conditions-2026.pdf)) not fetched.
- No legal opinion obtained; the "Produced Work vs Derivative Database" line for route results is the standard community reading, not a court-tested one.

## 7. Practical "what should a small team do" (hosted-free vs self-hosted, quotas in one table)

### Takeaway
Phase 1 (now): **make Ola the primary provider for both directions and geocoding** — the adapter already exists and it has the best free quota for India (100K/month/API, key required, no card); keep TomTom (2,500/day, traffic) as free secondary/ETA cross-check. Phase 2 (when Ola quota or cost bites, or for OSM-neutrality): **self-host OSRM + Photon/Nominatim in the existing docker-compose on a €5–10/month VPS** — unlimited, no key, only attribution obligations.

### Cited Findings — quota/price table (all Oct 2026)

| Provider | Free routing quota | Free geocoding quota | Card needed | API key | Traffic ETA | Commercial use OK? | Source |
|---|---|---|---|---|---|---|---|
| **Ola Maps** (already integrated) | 100K req/mo | 100K req/mo (fwd + reverse) | No (within free tier) | Yes (`OLA_MAPS_API_KEY`) | flag exists, `duration_in_traffic` not returned per repo code | Yes | [pricing](https://maps.olakrutrim.com/pricing), repo `ola_route_provider.js` |
| **TomTom** | 2,500 tx/day (routing) | 2,500 tx/day (shared) | No | Yes | Yes (traffic APIs in free tier) | Yes | [press release](https://www.tomtom.com/newsroom/press-releases/general/20046/tomtom-offers-developers-free-and-easy-access-to-their-online-apis), [pricing](https://docs.tomtom.com/pricing/) |
| **HERE** | ~5,000 tx/mo (routing; 30K/mo total) | 30,000 tx/mo | No | Yes | Yes | Yes | [pricingapis](https://pricingapis.com/maps/here-maps), [Placematic](https://placematic.com/here-location-services/here-pricing/) (older sources say 250K/mo — conflict) |
| **OpenRouteService (api.heigit.org)** | ~2,000 req/day (secondary source) | Pelias geocoding under same quota | No | Yes | No (OSM free-flow) | Yes ("free for everyone", restrictions) | [ORS migration post](https://ask.openrouteservice.org/t/deprecating-api-openrouteservice-org-in-favour-of-api-heigit-org/7912), [apio.sh](https://apio.sh/apis/openrouteservice) |
| **GraphHopper cloud** | 500 credits/day | within same 500/day (0.3–0.9 cr/req) | **No** | Yes | No | **No — non-commercial only** | [pricing](https://www.graphhopper.com/pricing/) |
| **Stadia Maps (hosted Valhalla/OSM)** | 200K credits/mo | included | No | Yes | preview only | **No — free is non-commercial; paid from $20/mo** | [cost article](https://stadiamaps.com/learn/what-does-a-free-map-api-cost/), [routing page](https://stadiamaps.com/products/routing-navigation/) |
| **OSRM demo (routing.openstreetmap.de / router.project-osrm.org)** | unofficial — "excessive use → blocked", no guarantees | — | No | No (UA/Referer only) | No | Explicitly withdrawable; not for production | [OSRM usage policy](https://github.com/Project-OSRM/osrm-backend/wiki/Api-usage-policy) |
| **Nominatim public** | — | 1 req/s hard max per app, proxy+caching expected | No | No (UA/Referer) | — | Discouraged for commercial/periodic use | [OSMF policy](https://operations.osmfoundation.org/policies/nominatim/) |
| **Photon public (komoot)** | — | ~1 req/s throttle, "reasonable" use | No | No | — | Unclear | [GitHub README](https://github.com/komoot/photon), [CRAN docs](https://cran.r-project.org/web/packages/valh/refman/photon.html) |
| **Self-hosted OSRM/Valhalla/Photon/Nominatim** | unlimited | unlimited | No | No | No (free-flow; Valhalla/Osrm static speeds) | Yes (BSD-2 / OSM data + ODbL attribution) | [OSRM Docker](https://hub.docker.com/r/osrm/osrm-backend/), [India 7GB RAM build](https://medium.com/logistimo-engineering-blog/osrm-data-generation-and-deployment-2f5a66269342), [Hetzner €5+](https://www.hetzner.com/cloud/) |
| **Google / Mapbox (incumbents)** | per-SKU monthly credits, conflicting figures (10K–100K), billing card required | same | **Yes** | Yes | Yes | Yes | [Google pricing](https://mapsplatform.google.com/pricing/), [storelocatorwidgets](https://www.storelocatorwidgets.com/blogpost/20499/New_Google_Maps_API_free_credit_system_from_March_1st_2025) |

Concrete monthly cost scenarios:
- **Phase 1 (≤ few thousand rides/mo): ₹0** — Ola free tier covers directions + both geocoders; fallback keys: TomTom/ORS also ₹0.
- **Phase 2 (growth, want no-quota risk): ≈ €5–10/month** — small Hetzner (or equivalent) VPS running OSRM (+ Photon or Nominatim) in Docker next to the existing `routing-eta` compose file; one-time India build needs ~7 GB RAM (build on a bigger ephemeral box if needed) — [Logistimo blog](https://medium.com/logistimo-engineering-blog/osrm-data-generation-and-deployment-2f5a66269342), [Hetzner pricing](https://www.hetzner.com/cloud/) + [June 2026 price adjustment](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/)
- **Hybrid ceiling**: Ola beyond 100K/mo is ₹0.05–0.199/request → 500K extra directions ≈ ₹25–100/month — [Ola pricing](https://maps.olakrutrim.com/pricing) — so even "paid Ola" is near-free; self-hosting is about quota-risk/lock-in, not raw cost.

### Inferences (recommended decision)
1. **Do not use** OSRM demo, Nominatim-direct-from-app, GraphHopper-free, or Stadia-free in production — each violates its own terms for this use (commercial, volume, or both).
2. **Primary hosted**: Ola (already wired, best India quota, key = `OLA_MAPS_API_KEY`, `ROUTING_PROVIDER=ola`).
3. **Secondary/traffic ETA**: TomTom free key (2,500/day) for traffic-aware spot checks; keep the in-house ML ETA as the main estimator.
4. **Geocoding**: Ola geocode/reverse as primary; self-hosted Photon or Nominatim (server-side, cached, 1 rps) as the OSM fallback — mirrors the existing provider registry pattern (`providers/index.js`).
5. **Migrate off hosted when**: Ola quota becomes a recurring overage *or* you need OSM data neutrality → dockerized OSRM + Photon on a €5–10 VPS (compose file already exists in `modules/routing-eta/`).

### Gaps
- ORS exact free quota and all dashboard-gated numbers (login required).
- BRouter: not researched.
- Mappls/MapmyIndia free tier: searches surfaced only marketing pages ([about.mappls.com/api](https://about.mappls.com/api/)) and no concrete free-quota numbers — no reliable source found; assume sales-contact/quote-based until checked directly.
- VPS prices move fast (Hetzner raised prices up to 3.1× in June 2026 per [northflank](https://northflank.com/blog/hetzner-cloud-server-price-increases)) — recheck at purchase.
- India-specific OSM extract size and self-hosted serve-time disk footprint: not sourced.
