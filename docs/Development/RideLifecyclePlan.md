# Ride lifecycle + crew features — phased plan

Six features requested after the first live-ride test. Ordered so each phase
leaves the app working and is independently verifiable.

## The requests

| # | Request | Where it lands | Phase |
|---|---------|----------------|-------|
| 1 | A "ready" gate blocks the whole ride when one rider is not ready. The **leader** needs a way to remove that rider so the ride can start. | ride/session store, group service, map sheet | 1 |
| 2 | **End ride** button inside the draggable ride sheet, with an "Are you sure?" alert. Leader → ends it for the **whole crew**. A regular rider → ends it for **that rider only**. Then the existing summary/recap. | map sheet, ride store, group service, Firestore | 1 |
| 3 | The mic dies after a rider leaves and rejoins the **same** ride. | voice hook, VOX signaling | 2 |
| 4 | The voice must keep working when the user is **not on the map screen** (background), and the map screen's back button must not disconnect it. | voice hook lifetime, navigation | 2 |
| 5 | When creating a ride: an **Add member** option → a name search → the leader adds a member → it arrives as a **request** the member must **approve**. | create-ride flow, ride_requests + rules | 3 + 4 |
| 6 | Display names must be **unique**: signing up as an existing name must be rejected with "this name is already taken". | onboarding, usernames collection + rules | 3 |

## Phases (dependency order)

### Phase 1 — Ride start / end lifecycle  ✅
- `removeRideMember()` in `rideService` + the `leadRemovedMember()` rule clause
  (the live rules only allowed self-removal before) — deployed.
- Meetup screen: the lead sees the riders who never turned up and can take one
  out (with a confirm step).
- Map sheet: an "End ride" button → a confirm sheet.
  `endRideForEveryone()` (lead) marks the ride finished so every phone is told;
  `endRideForSelf()` (a rider) saves the log and leaves the ride — the crew
  keeps riding. The Arrive screen's hold-to-end follows the same rule.
- The crew is told "X ended the ride" by `RideLifecycleBridge`.

### Phase 2 — Voice lifecycle  ✅
- The voice is owned by the **ride** (`RideLifecycleBridge`), not by the map
  screen: the back button no longer cuts the mic, it keeps running off-map and
  in the background, and stops only when the rider leaves the ride or it ends.
- `startVoice`/`stopVoice` are serialised (a generation guard + waiting for a
  pending stop) so a leave + rejoin cannot leave a zombie client holding the mic.

### Phase 3 — Unique display names  ✅
- `usernames/{key}` claims (one per name, held by its owner) + the rules.
- `claimUsername()` / `releaseUsername()` / `findByUsername()` in `userService`;
  `saveProfile()` claims the name first and frees the old one on a rename.
- The Profile screen says "That name is already taken. Try another one."
- The existing accounts were seeded (the live data had three "Maaz" accounts —
  the claim plus a grandfather rule keeps the old ones working).

### Phase 4 — Add member by name (request → approval)  ✅
- "Add a rider by name" in the Plan flow → an exact-name lookup (names are
  unique) → the rider is added to the plan draft.
- After the ride is created the invitations are sent (`ride_requests`).
- The invited rider gets a "Ride requests" card on the Ride tab: Accept joins
  the ride (the rules only allow that with an approved request), Decline does not.

## Rules for the whole batch
- No new frameworks or dependencies; reuse the existing stores, services, socket events and theme.
- One phase at a time, each ending green: lint → typecheck → test, then a rebuild and a device check.
- Firestore rules are the source of truth for who may write what — a rule change needs all four members' review (`contracts/README.md` covers the JSON contracts; rules live in `infra/firebase/firestore.rules`).

## Still to verify on a device
- The rules unit tests need the Firestore emulator (its jar cannot be downloaded
  in this environment) — they run in CI.
- Two phones, one ride: the leader removes a blocker, the end-ride sheet, the
  invite → accept flow, and the voice surviving a leave + rejoin.
