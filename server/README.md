# WeRide realtime gateway (Go)

WebSocket location gateway. One room per ride, one `GroupLocationUpdate` per second.
Every connection is authenticated with a Firebase ID token before the upgrade.

## Run

```bash
cd server
go mod download
go build -o weride-server .
FIREBASE_PROJECT_ID=<your-firebase-project-id> ./weride-server -addr :8080
```

`FIREBASE_PROJECT_ID` (or `GCLOUD_PROJECT`) is **required**: it is the audience the
ID token is verified against. Tokens minted for another project are rejected.

## Protocol

`ws://host/ws?ride_id=<rideId>&user_id=<userId>&token=<firebase-id-token>`

```jsonc
// client -> server (LocationPing), max 1 accepted per user per second
{"ride_id":"r1","user_id":"u1","lat":12.9716,"lng":77.5946,"bearing":90}

// server -> peers (GroupLocationUpdate), 1 Hz, excludes the sender
{"ride_id":"r1","timestamp":"2026-10-26T10:00:00Z","riders":[{"user_id":"u1","lat":12.9716,"lng":77.5946,"bearing":90,"updated_at":"2026-10-26T10:00:00Z"}]}
```

`GET /healthz` → `{"rooms":1,"clients":4}` (unauthenticated, no rider data)

## Authentication

`requireAuth` runs before the WebSocket upgrade:

1. `ride_id` / `user_id` must be present → otherwise `400`.
2. `token` must be present → otherwise `401`.
3. The token is verified against Google's cached public keys (RS256, JWKS from
   `https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com`):
   signature, `exp`, `iss == https://securetoken.google.com/<project>`, `aud == <project>`.
   A failure → `401`.
4. **Context binding**: the token's `sub` must equal `user_id`, otherwise `401`
   (rider A cannot ride as rider B with B's valid token).
5. The verified claims are attached to the request context
   (`r.WithContext(ctx)`) and the connection is keyed by the token's `sub` — the
   query string is only a claim, the token is the proof.

The JWK set is cached in memory (refreshed hourly and on Google's key rotation),
so a rider's connection never waits on an outbound HTTP request.

## Notes

- Writes are coalesced per client (latest payload wins) — a slow client never blocks a room.
- The client must refresh its ID token before it expires (the app refreshes it
  every 45 min); an expired token only shows up on the next reconnect.
- Tests: `go test ./... -race` (the suite runs a local JWKS server and mints its
  own tokens — no Firebase project needed).
