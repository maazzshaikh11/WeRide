# Routing & Geocoding Providers (Ola in production, Mapbox kept as a switch)

The routing server can obtain road routes and geocoding from more than one
vendor behind a small interface. **Production runs Ola Maps**
(`ROUTING_PROVIDER=ola` on the deployed Cloud Run service); Mapbox stays in the
code as a one-env-var switch, but the service has **no `MAPBOX_ACCESS_TOKEN`**, so
the Mapbox provider is dormant and nothing calls it.

The team's rule: **two data providers only** — Ola Maps for the roads, Google
Places for every place search (on the app). The app's Mapbox token only renders
the map; no Mapbox data API is called any more.

> Scope: this is an incremental server-side integration. It does **not** migrate
> the React Native map renderer (`@rnmapbox/maps` is untouched) and does **not**
> add or claim offline-map support. Turn-by-turn and geometry are normalised into
> the existing internal shapes; the `POST /route` response contract is unchanged.

## Providers

| Capability | Mapbox (default) | Ola Maps (opt-in) |
|---|---|---|
| Route geometry, distance, road duration, turn steps | Directions API `/directions/v5/mapbox/driving` | Directions API `POST /routing/v1/directions` |
| Forward geocoding | Geocoding API `/geocoding/v5/mapbox.places/{q}.json` | Places API `GET /places/v1/geocode` |
| Reverse geocoding | Geocoding API `/geocoding/v5/mapbox.places/{lng},{lat}.json` | Places API `GET /places/v1/reverse-geocode` |
| Auth (server-side) | `MAPBOX_ACCESS_TOKEN` | `OLA_MAPS_API_KEY` |
| Coverage | Global | India |

"Road duration" for a route is the provider's own value. For Ola the adapter
prefers `duration_in_traffic` (traffic-aware) when Ola returns it and otherwise
uses `duration`. **Verified live (Oct 2026):** the Directions API returned no
`duration_in_traffic` for `traffic_metadata=true` (a `travel_advisory` string is
returned instead), so Ola's duration is currently the ordinary route duration.
Nothing is fabricated; a missing Ola distance is measured from the returned
geometry rather than invented.

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `ROUTING_PROVIDER` | `mapbox` (production sets `ola`) | Primary road-routing + geocoding provider: `mapbox` or `ola`. Any other value falls back to `mapbox`. |
| `ROUTING_AB_TEST` | `false` | When `true`, also query the *other* provider for the same origin/destination and attach diagnostics. |
| `MAPBOX_ACCESS_TOKEN` | – | Mapbox token — **only needed to switch the server back to Mapbox**; the deployed service does not set it. |
| `OLA_MAPS_API_KEY` | – | Ola Maps API key. Set in production. Never logged, never committed. |
| `OLA_MAPS_BASE_URL` | `https://api.olamaps.io` | Override for tests / a proxy. |
| `ETA_PRIORITY` | `model` | **Separate concern.** Chooses ETA between the ML model and the road duration; unrelated to which routing provider is used. |

Missing credentials degrade the same way they always have: a straight-line route
with real hazard scoring and ETA (never an error). Boot logs a warning.

## A/B comparison (opt-in, diagnostic only)

Set `ROUTING_AB_TEST=true` and configure both providers. For each route request
the server queries both providers for the **same origin and destination** and
adds an additive `routing_ab` field to the response:

```jsonc
{
  "route_id": "…", "path_points": [[18.52,73.85], …], "distance_km": 9.1,
  "eta_minutes": 20, "eta_source": "model", "safety_score": 1.0,
  "recalculated_at_hlc": "…",
  "routing_ab": {
    "enabled": true,
    "primary": "mapbox",
    "providers": {
      "mapbox": { "provider": "mapbox", "ok": true, "distance_km": 9.1, "duration_min": 15, "geometry_points": 42, "turn_count": 6, "alternatives": 2 },
      "ola":    { "provider": "ola",    "ok": true, "distance_km": 9.0, "duration_min": 18, "geometry_points": 39, "turn_count": 7, "alternatives": 3 }
    }
  }
}
```

Guarantees:

- The returned route and ETA always come from the configured **primary**
  provider; A/B can never silently change them.
- Durations are reported side by side, **never averaged or combined**.
- The alternate provider comparison is best-effort: a failure/timeout is reported
  (`ok:false`, `error: "request_failed" | "timeout" | "no_routes" | "unavailable"`)
  and never affects the primary result.
- `routing_ab` is absent unless A/B is enabled, so there is no UI impact.

## Verify

```bash
cd modules/routing-eta/server
npm test                                   # all tests, no credentials/network needed
node --test test/route_providers.test.js   # provider + A/B tests only
```

### Optional live Pune-route comparison (real endpoints)

With a real `MAPBOX_ACCESS_TOKEN` (and, for a true A/B, `OLA_MAPS_API_KEY`), from
`modules/routing-eta/server`:

```bash
ROUTING_PROVIDER=mapbox ROUTING_AB_TEST=true node index.js
curl -s localhost:3000/route -H 'content-type: application/json' \
  -d '{"group_id":"g","origin":{"lat":18.5204,"lng":73.8567},"destination":{"lat":18.5793,"lng":73.9089},"avoid_hazard_types":[]}' \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.distance_km, j.eta_source);console.dir(j.routing_ab,{depth:5})})'
```

Swap `ROUTING_PROVIDER=ola` to make Ola primary. Live numbers depend on real
traffic; the automated tests never assert live travel times.
