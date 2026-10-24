# Review-Fixes Implementation Plan (review of the uncommitted ride work, 2026-10-23)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the 8 review findings on the uncommitted ride work: invite-accept failure handling, removed-rider notification, the outlier-streak freeze, the EKF's half-seeded correlations, the swallowed invite-send failure, and the two comment-level cleanups — plus the owner's add-on: when a non-leader ends the ride for themselves, every remaining phone is told `"X has left the ride"`.

**Architecture:** All fixes are app-side TS plus two additive Firestore-rules blocks; `modules/routing-eta/server/` is untouched. Rules edits stay inside `ride_requests` (collective source of truth, deployed once at the end). The tracking fixes are pure functions in `modules/tracking` behind existing seams (`FixConsensus.push`, `Ekf._seedCorrelations`).

**Tech Stack:** React Native/TS, ts-normalized stores, ts-jest (app) and ts-jest (tracking), Firestore rules + node emulator tests (run in CI — the emulator jar cannot be fetched locally).

**Spec:** the ponytail review findings of this session (summarized per task below; the review itself lives in this conversation, finding numbering kept).

## Global Constraints

- **No commits, no pushes, no resets** (owner's standing order): every task ends at the package gates instead of a commit.
- No new dependencies or frameworks. No server (`modules/routing-eta/server/`) changes.
- Firestore rules changes are additive; the one exception (Task 7) *tightens* a rule and must not be deployed before the two other crew members re-review it.
- Never print API keys or the TURN secret.
- Gate order per touched package: `npm run lint && npm run typecheck && npm test` (CI enforces this order).
- App tests: 1767 currently pass, 1 pre-existing `security.test.ts` cleartext failure stays failing; do not let anything else break.
- No ride creation, no device driving: the owner tests live on their phones.
- Firebase CLI config: keys in `app/.env` / `infra/firebase/` — read-only, never echoed.

## Review Focus

Five field inputs no task should leave untested (each has its test in the owning task):

1. Accept tapped at weak/no signal, then the app is backgrounded → the invite card must still be visible and retryable (Task 1).
2. A rider removed by the lead while their map is open → that phone must leave the road on its own and stop the mic/GPS (Task 2).
3. A crewmate ends their own ride → every remaining phone, including the lead, is told once (`"X has left the ride"`), never for the leaver's own phone and never on a listener replay (Task 2b).
4. Stationary rider, GPS position snap > 60 m, no 10 s gap → position must recover in seconds, no crew RED flag (Task 3).
5. East–west ride on a device that reports no Doppler speed → speed must converge from the track (Task 4).
6. Invite batch lost after the ride was created → the creator must see a warning toast (Task 5).

---

### Task 1: Accept-invite failure handling (review finding 1)

**Files:**
- Modify: `app/src/services/rideRequestService.ts:89-94` (`respondToRequest`)
- Modify: `infra/firebase/firestore.rules:94-98` (`ride_requests` update/delete)
- Test: `app/__tests__/rideRequestService.test.ts` (new)
- Test: `infra/firebase/rules-test/rules.test.js` (extend)

**Interfaces:**
- Consumes: `P.rideRequests`, `P.rideRequest(rideId, uid)`, `P.ride(id)` from `app/src/models/paths.ts`; `warn` from `app/src/utils/log`.
- Produces: `respondToRequest(req: RideRequest, accept: boolean): Promise<void>` — signature unchanged; new behavior contract below for later tasks/readers.

- [ ] **Step 1: Write the failing service test (`app/__tests__/rideRequestService.test.ts`)**

Follow the file's established inline `jest.mock` pattern (same shape as `app/__tests__/rideFlowServices.test.ts:2-24`, extend the factory with `delete`):

```ts
const mockUpdate = jest.fn().mockResolvedValue(undefined);
const mockDelete = jest.fn().mockResolvedValue(undefined);
jest.mock('@react-native-firebase/firestore', () => {
  const firestore: any = jest.fn(() => ({
    collection: jest.fn(() => ({ doc: jest.fn(() => ({ update: mockUpdate, delete: mockDelete })) })),
    doc: jest.fn(() => ({ update: mockUpdate, delete: mockDelete })),
  }));
  firestore.FieldValue = { arrayUnion: jest.fn((...a: unknown[]) => ({ union: a })) };
  return { __esModule: true, default: firestore };
});
import { respondToRequest, RideRequest } from '../src/services/rideRequestService';

const REQ: RideRequest = { id: 'r1_me', ride_id: 'r1', invitee: 'me', from_uid: 'lead', from_name: 'Lead', ride_name: 'R', state: 'pending', created_ms: 0 };
```

Three tests:
- `decline only flips the state`: `await respondToRequest(REQ, false)` → `update` called once with `{ state: 'declined' }`, `delete` never called.
- `accept approves, joins, then deletes the request`: → `update` calls are `[ { state: 'approved' }, { member_ids: { union: ['me'] } } ]`, then `delete` called once.
- `a failed join reverts the request to pending so the card returns`: approve resolves, join rejects → `respondToRequest` rejects, `update` last called with `{ state: 'pending' }`, `delete` never called.

- [ ] **Step 2: Run it to see it fail**

Run: `cd app && npx jest rideRequestService -v`
Expected: FAIL ("accept approves, joins, then deletes" has no delete; "failed join" does not revert).

- [ ] **Step 3: Rewrite `respondToRequest` in `app/src/services/rideRequestService.ts`**

```ts
export async function respondToRequest(req: RideRequest, accept: boolean): Promise<void> {
  try {
    if (!accept) {
      await db().collection(P.rideRequests).doc(req.id).update({ state: 'declined' });
      return;
    }
    await db().collection(P.rideRequests).doc(req.id).update({ state: 'approved' });
    await db().doc(P.ride(req.ride_id)).update({ member_ids: firestore.FieldValue.arrayUnion(req.invitee) });
    // Done — the invite no longer has a job, and a deleted doc cannot be replayed to re-join a ride.
    await db().collection(P.rideRequests).doc(req.id).delete();
  } catch (e) {
    if (accept) {
      // Approved but not joined: the revert makes the card reappear so the rider can retry.
      // Revert failure (e.g. still offline) leaves the dead state — the card stays gone; acceptable, logged.
      await db().collection(P.rideRequests).doc(req.id).update({ state: 'pending' }).catch((f) => warn('invite revert failed; the card stays hidden:', f));
    }
    throw e;
  }
}
```

One boolean nuance: plain approaches lose information after the approve write; if an implementer prefers, capture `let approved = false` before the approve write and only revert when it is true (avoids a pointless pending→pending write when the approve itself failed). Both are acceptable; pick one and keep the code 3 lines shorter.

- [ ] **Step 4: Rules — allow the revert and the delete (`infra/firebase/firestore.rules:94-98`)**

```diff
       allow update: if signedIn()
         && resource.data.invitee == me()
         && changed().hasOnly(['state'])
-        && request.resource.data.state in ['approved', 'declined'];
+        && request.resource.data.state in ['pending', 'approved', 'declined'];
-      allow delete: if false;
+      allow delete: if signedIn()
+        && (resource.data.invitee == me() || resource.data.from_uid == me());
```

- [ ] **Step 5: Extend `infra/firebase/rules-test/rules.test.js`** (same harness style as the existing `ride request` test at :168), following the file's `assertSucceeds/assertFails` pattern:
- the invitee may set state back to `'pending'` (succeeds);
- the invitee may delete their own request after approving (succeeds);
- a signed-in third rider may not delete someone else's request (fails).

Local run is impossible (no emulator jar — network-blocked); CI executes them. Syntax can be sanity-checked only by the deploy step (Task 8).

- [ ] **Step 6: Run the app gates**

Run: `cd app && npm run lint && npm run typecheck && npx jest rideRequestService -v`
Expected: 0 lint errors, typecheck clean, 3 new tests pass.

---

### Task 2: Tell a removed rider their phone is out of the ride (review finding 2)

**Files:**
- Modify: `app/src/screens/road/parts/useRideRoom.ts:30-37` (wire the already-supported `onError` third argument)
- Modify: `app/src/navigation/rideLifecycle.ts` (add `leaveRoadToGarage` next to `leaveRoadToRecap`, :67-75)
- Test: `app/__tests__/rideMembershipLost.test.tsx` (new)

**Interfaces:**
- Consumes: `subscribeRide/subscribeRollCall/subscribePresence(rideId, on, onError?)` — all three already accept `onError` (`app/src/services/rideService.ts:262,315,318`); `leaveRoadToRecap` pattern (`rideLifecycle.ts:67`).
- Produces: `export function membershipLost(e: unknown): boolean` and `export function leaveRoadToGarage(): void` in their respective files.

- [ ] **Step 1: Write the failing test (`app/__tests__/rideMembershipLost.test.tsx`)**

Mock the three subscribers to capture their error slots (module mock as in the pattern file above), then mount a probe that calls `useRideRoom('g1', 'me')` via `create` from `react-test-renderer`:

```ts
const deliver: ((e: unknown) => void)[] = [];
jest.mock('../src/services/rideService', () => ({
  subscribeRide: (_: string, _on: unknown, onError?: (e: unknown) => void) => { deliver[0] = onError!; return () => undefined; },
  subscribeRollCall: (_: string, _on: unknown, onError?: (e: unknown) => void) => { deliver[1] = onError!; return () => undefined; },
  subscribePresence: (_: string, _on: unknown, onError?: (e: unknown) => void) => { deliver[2] = onError!; return () => undefined; },
}));
```

Tests:
- `membershipLost` unit cases directly (no mount): `{ code: 'firestore/permission-denied' }` → true; message containing `permission-denied` → true; a network error (`{ code: 'unavailable' }`) → false.
- `a permission-denied snapshot moves the phone out of the ride`: mount, `act(() => deliver[0]({ code: 'firestore/permission-denied' }))` → `useAppStore.getState().groupId` is `null` and `useToastStore.getState().toasts` contains the phrase `no longer in this ride`; a second `deliver[0]` call does not push a second toast (one-shot guard).

- [ ] **Step 2: Run it to see it fail**

Run: `cd app && npx jest rideMembershipLost -v`
Expected: FAIL (no `membershipLost` export; no wiring — groupId stays set).

- [ ] **Step 3: Implement in `app/src/screens/road/parts/useRideRoom.ts`**

- Export helper (top of file, before the hook):

```ts
/** A Firestore error that says this phone may no longer read the ride: the rider was removed by the lead. */
export function membershipLost(e: unknown): boolean {
  const err = e as { code?: string; message?: string } | null;
  return String(err?.code ?? err?.message ?? '').includes('permission-denied');
}
```

- In the subscribe effect add a one-shot guard and pass the handler as the third argument to all three subscriptions (the effect body otherwise unchanged):

```ts
const lost = useRef(false);
const deny = (e: unknown): void => {
  if (lost.current || !membershipLost(e)) return;
  lost.current = true;
  useToastStore.getState().push('You are no longer in this ride', 'warn');
  leaveRoadToGarage();
};
```

New imports: `useRef` from react, `useToastStore` from `../../../store/toastStore`, `leaveRoadToGarage` from `../../../navigation/rideLifecycle`.

- [ ] **Step 4: Implement `leaveRoadToGarage` in `app/src/navigation/rideLifecycle.ts`** (mirror `leaveRoadToRecap`, minus the Recap route — the ride is no longer readable):

```ts
/** Kicked/unsubscribed phone lands on the Garage: session cleared, no Recap (the ride is no longer readable). */
export function leaveRoadToGarage(): void {
  if (navigationRef.isReady()) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the generic overload is awkward to satisfy here
    (navigationRef as any).reset({ index: 0, routes: [{ name: 'GarageTabs' }] });
  }
  useAppStore.getState().setGroupId(null);
  resetRideSession();
  resetRideFlow();
}
```

This keeps the guard chain intact: `resetRideSession` stops tracking and the voice (the bridge reacts to `groupId === null`), verified live earlier for the normal leave path.

- [ ] **Step 5: Run the tests/app gates**

Run: `cd app && npm run lint && npm run typecheck && npm test`
Expected: the two new tests pass and the suite stays at 1767 passing + the single pre-existing `security.test.ts` fail.

---

### Task 2b: Tell the crew when a rider ends their own ride (owner add-on; pairs with Task 2)

**Files:**
- Modify: `app/src/navigation/rideLifecycle.ts` (add the pure `leftMember` beside `decideLifecycle`)
- Modify: `app/src/navigation/RideLifecycleBridge.tsx:55-112` (add a members-diff effect alongside the status-diff effect)
- Test: `app/__tests__/rideLifecycle.test.tsx` (extend — it already covers the bridge and `decideLifecycle`)

**Design calls (mine, rejectable):**
- Removal and self-leave are indistinguishable at the listener level (Firestore records no remover) — one neutral copy covers both: `"X has left the ride"`. When the lead removes someone, the lead already knows; the rest still hear the same words.
- Toast variant `info`, once per person per ride, only for the phone's active ride (`groupId`), never for the leaver's own phone, never on the first observation (a listener replay must stay silent).
- Riders JOINING are not announced (not asked).

**Interfaces:**
- Consumes: `useRidesStore` rides already flowing into the bridge (`rides` in the effect deps at `RideLifecycleBridge.tsx:109`), `useProfileStore.byId[uid]?.name` (pattern: `members.ts:52`), `leftMember`.
- Produces: `export function leftMember(prev: readonly string[] | undefined, next: readonly string[] | undefined, me: string | null): string | null` — the uid that vanished (exactly one, not me), else `null`.

- [ ] **Step 1: Write the failing tests (`app/__tests__/rideLifecycle.test.tsx`)** in the file's harness (the unit cases need no mount):

```ts
describe('leftMember', () => {
  test('the one uid that vanished is returned', () => {
    expect(leftMember(['a', 'b'], ['b'], 'b')).toBe('a');
  });
  test('not when the active rider is the one who left (no self-toast), not when several or none left', () => {
    expect(leftMember(['a', 'b'], ['b'], 'a')).toBeNull(); // I left — my own phone stays quiet
    expect(leftMember(['a', 'b', 'c'], ['c'], 'c')).toBeNull(); // two gone: ambiguous, skip
    expect(leftMember(['a'], ['a'], 'a')).toBeNull();
    expect(leftMember(undefined, ['a'], 'a')).toBeNull(); // first observation replay
  });
});

describe('bridge announces a crewmate leaving (owner add-on)', () => {
  // follow the file's existing bridge-mount harness: mount the bridge with a rides payload,
  // then deliver the same ride with one member removed and expect a single toast
  // `${name} has left the ride` (variant 'info'), where name comes from useProfileStore.byId
  it('one crewmate gone → one info toast with their profile name', async () => { /* ... */ });
  it('my own leave toasts nothing on my phone', async () => { /* ... */ });
  it('a listener replay (same members twice) toasts nothing', async () => { /* ... */ });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `cd app && npx jest rideLifecycle -v`
Expected: FAIL (`leftMember` does not exist; no member-diff toast).

- [ ] **Step 3: Implement `leftMember` in `rideLifecycle.ts`** (pure, beside `decideLifecycle`):

```ts
/** The uid that vanished from the ride's member list (exactly one, and not me), else null. Names resolve in the caller. */
export function leftMember(
  prev: readonly string[] | undefined,
  next: readonly string[] | undefined,
  me: string | null,
): string | null {
  if (!prev || !next) return null;
  const gone = prev.filter((u) => !next.includes(u));
  if (gone.length !== 1 || gone[0] === me) return null;
  return gone[0];
}
```

- [ ] **Step 4: Wire the toast in `RideLifecycleBridge.tsx`** (new effect next to the status-diff effect at :56-109):

```ts
  // A crewmate ending THEIR ride (or the lead removing them) shrinks member_ids: tell the remaining crew.
  const prevMembers = useRef<Record<string, readonly string[]>>({});
  useEffect(() => {
    for (const ride of rides) {
      const prev = prevMembers.current[ride.id];
      prevMembers.current[ride.id] = ride.member_ids;
      if (ride.id !== groupId || !prev) continue;
      const left = leftMember(prev, ride.member_ids, uid);
      if (!left) continue;
      const name = useProfileStore.getState().byId[left]?.name ?? 'A rider';
      useToastStore.getState().push(`${name} has left the ride`, 'info');
    }
  }, [rides, groupId, uid]);
```

New imports: `leftMember` from './rideLifecycle'; `useRef` (already imported for `memory`). The leaving phone is covered by the `gone[0] === me` guard; the removed-rider phone's own move-off-map stays Task 2's job.

- [ ] **Step 5: Run the app gates**

Run: `cd app && npm run lint && npm run typecheck && npm test`
Expected: new unit + bridge tests pass; suite stays at 1767 passing + the single pre-existing `security.test.ts` fail.

---

### Task 3: Trust-regeneration for an outlier streak (review finding 3)

**Files:**
- Modify: `modules/tracking/src/fixConsensus.ts:111-141` (`push`)
- Test: `modules/tracking/test/fixConsensus.test.ts` (extend)

**Interfaces:**
- Consumes: the existing verdict contract 'accept' | 'outlier' | 'unusable' (`trackingService.ts:204-210` treats 'outlier' as "touch nothing").
- Produces: `export const OUTLIER_RESET_COUNT` (value 4). No change for `TrackingService` — an accept after a reset just flows through the normal path.

- [ ] **Step 1: Write the failing tests (`modules/tracking/test/fixConsensus.test.ts`)**

Same harness as the file (metres↔degrees via `north(m)`):

```ts
test('a stationary GPS snap self-heals: 4 outliers reset the track and the next fix is trusted', () => {
  const c = new FixConsensus();
  c.push(19.0, 72.0, 8); c.push(north(2), 72.0, 8); c.push(north(4), 72.0, 8); // parked, quiet
  const snappedLat = north(120);
  for (let i = 0; i < 3; i++) expect(c.push(snappedLat, 72.0, 8)).toBe('outlier');
  // The 4th consecutive outlier is the evidence that the track itself is stale — trust it.
  expect(c.push(snappedLat, 72.0, 8)).toBe('accept');
  // The track now follows the rider: the very next quiet fix is accepted too.
  expect(c.push(north(121), 72.0, 8)).toBe('accept');
});
test('two isolated outliers do NOT reset the track (the spoof shield keeps working)', () => {
  const c = new FixConsensus();
  c.push(19.0, 72.0, 8); c.push(north(2), 72.0, 8); c.push(north(4), 72.0, 8);
  expect(c.push(north(120), 72.0, 8)).toBe('outlier');
  expect(c.push(north(4.0001), 72.0, 8)).toBe('accept'); // back in the fold, streak cleared
  expect(c.push(north(120), 72.0, 8)).toBe('outlier');   // the lone-guest case is still caught
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `cd modules/tracking && npx jest fixConsensus -v`
Expected: the first test FAILs (the 4th outlier is returned as 'outlier').

- [ ] **Step 3: Implement in `fixConsensus.ts`**

Add constants + a streak counter (near `OUTLIER_SIGMA`):

```ts
/** Consecutive outliers are evidence the track itself went stale (a parked rider whose GPS snap does not come with a
 *  10 s gap): at this count the track is reset and the newest fix becomes the new truth. 4 fixes ≈ 4 s at 1 Hz, well
 *  under TRACK_STALE_MS — the position freeze and the published spoof flag are bounded by this instead. */
export const OUTLIER_RESET_COUNT = 4;
```

In `push()`, guard the outlier branch (before the early `return 'outlier'`) and clear the streak on accept:

```ts
    if (this._track.length >= 2 && latest) {
      const tolerance = this._tolerance(accuracy);
      if (distanceMeters(latest, { lat, lng }) > tolerance) {
        this._streak += 1;
        if (this._streak >= OUTLIER_RESET_COUNT) {
          this._track = [{ lat, lng, accuracyM: accuracy, atMs: Date.now() }];
          this._streak = 0;
          return 'accept';
        }
        return 'outlier';
      }
    }
    this._streak = 0;
```

`private _streak = 0;` beside `_track`. Note for readers (one comment line): a persistent adversarial spoofer wins under any trust-regeneration (it also wins via the 10 s tunnel gap) — the crew's eyes are the backstop; this only bounds the freeze.

- [ ] **Step 4: Run the tracking gates**

Run: `cd modules/tracking && npm run lint && npm run typecheck && npm test`
Expected: all pass (159 existing + the 2 new).

---

### Task 4: Seed all four position↔motion correlations (review finding 6)

**Files:**
- Modify: `modules/tracking/src/ekf.ts:317-326` (`_seedCorrelations`)
- Test: `modules/tracking/test/ekf.test.ts:111-143` (extend the `ride` harness describe)

**Interfaces:**
- Consumes: nothing new. Produces: nothing new (internal covariance numbers; the public behavior contract is covered by the new test).

- [ ] **Step 1: Write the failing test (extend `ekf.test.ts`)**

Mirror the existing `ride()` helper (:113-120) but moving east and without speed aiding:

```ts
test('even riding east, without speed aiding, the track corrects the speed', () => {
  const ekf = new Ekf({ lat: 19.0, lng: 72.0 });
  ekf.initialize(19.0, 72.0, 90);
  let lng = ekf.lng;
  for (let t = 0; t < 60; t++) {
    lng += 8 / Ekf.METERS_PER_DEGREE_LAT;
    ekf.update(ekf.lat, lng, 10); // no speed aiding anywhere
  }
  expect(ekf.speed).toBeGreaterThan(0.5);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `cd modules/tracking && npx jest ekf -v`
Expected: FAIL (speed stays ≈ 0 without Doppler aid on an eastbound track).

- [ ] **Step 3: Implement in `_seedCorrelations`** (append after the existing two pairs):

```ts
    this.P[0 * 4 + 3] = posHeading;
    this.P[3 * 4 + 0] = posHeading;
    this.P[1 * 4 + 2] = posSpeed;
    this.P[2 * 4 + 1] = posSpeed;
```

ρ = 0.5 for all four pairs keeps every 2×2 block positive-semidefinite; `updateSpeed`'s `(1-K)` row/col scaling (`ekf.ts:539-540`) already scales the whole speed row/column, so nothing else changes.

- [ ] **Step 4: Run the tracking gates**

Run: `cd modules/tracking && npm run lint && npm run typecheck && npm test`
Expected: all pass.

---

### Task 5: Surface lost invitation sends (review finding 5)

**Files:**
- Modify: `app/src/screens/garage/PlanWhenScreen.tsx:117-118`
- Test: `app/__tests__/planFlow.test.tsx` (extend the PlanWhen describe at :413)

**Interfaces:**
- Consumes: `useToastStore.push(message, variant)` (`app/src/store/toastStore.ts`).
- Produces: no new exports.

- [ ] **Step 1: Write the failing test (extend `planFlow.test.tsx`'s PlanWhen describe)**

If the file already mocks `../src/services/rideRequestService`, extend that factory with a probe; otherwise add one in the file's hoisted style: `sendRideRequests: mockSend({ ...a: [] ... } => mockSend(...))`. Test:

```ts
it('a failed invite send warns the creator instead of disappearing', async () => {
  mockSend.mockRejectedValueOnce(new Error('offline'));
  await mount(PlanWhenScreen);
  // press the create/go button as the PlanWhen tests do
  await act(async () => t.root.findByProps({ testID: 'btn-go' }).props.onPress());
  expect(useToastStore.getState().toasts.some((x) => x.message.includes('not invited'))).toBe(true);
});
```

Use the same press target (`testID`) the existing PlanWhen uses for its create/continue button — reuse whatever the neighboring tests at :435-454 use; Room-creation per owner order is NOT to be exercised further (owner tests live; do not drive the real Firestore in tests).

- [ ] **Step 2: Run it to see it fail**

Run: `cd app && npx jest planFlow -v -t "not invited"`
Expected: FAIL (no toast; the flow silently warns to console only).

- [ ] **Step 3: Implement in `PlanWhenScreen.tsx:117-118`**

```diff
-        await sendRideRequests(rideId, draft.addedMembers, uid ?? '', me?.name ?? 'A rider', rideName)
-          .catch((e: unknown) => warn('[PlanWhen] could not send the ride requests:', e));
+        await sendRideRequests(rideId, draft.addedMembers, uid ?? '', me?.name ?? 'A rider', rideName)
+          .catch(() => useToastStore.getState().push('Some riders were not invited — add them again', 'warn'));
```

(The ride itself stays created — the toast tells the creator how to recover; keep the rest of the flow untouched.)

- [ ] **Step 4: Run the app gates**

Run: `cd app && npm run lint && npm run typecheck && npx jest planFlow -v`
Expected: the new test passes and the PlanWhen suite holds.

---

### Task 6: Comment cleanups in the voice hook (review findings 7, 8)

**Files:**
- Modify: `app/src/hooks/useVoiceChannel.ts:23` and `:170`

**Interfaces:** none (comments only).

- [ ] **Step 1: Delete the stale PTT doc comment** at `:170` (`/** Hold = true, release = false. Returns false (and does nothing) when the channel is not live. */`) — the correct comment for the tap-to-mute function is the one below it.

- [ ] **Step 2: Add the shortcut comment** above the TURN env read in `turnIceConfig`:

```ts
// shortcut: the static coturn credential ships inside the APK bundle (babel-inlined @env) and can be reused by anyone
// who has a build — fine for the closed demo crew; upgrade: mint short-lived HMAC credentials from the backend
// (coturn use-auth-secret) when the app leaves the demo crew.
```

- [ ] **Step 3: Run the app gates**

Run: `cd app && npm run lint && npm run typecheck` (no behavior change; no test needed)

---

### Task 7: [GATED] Only ride members may mint an invitation (review finding 4)

**Gate:** This *tightens* the create rule — per the rules convention it needs the two other crew members' OK before deploy. Do NOT deploy without it; the tests can be written and CI-checked first.

**Files:**
- Modify: `infra/firebase/firestore.rules:89-93` (`ride_requests` create)
- Test: `infra/firebase/rules-test/attack.test.js` (extend)

**Interfaces:** consumes `groupPath(id)` (already defined in the file).

- [ ] **Step 1: Write the failing rules tests (extend `attack.test.js`)** in the file's assert style:
- creating a `ride_requests/{rideId}_{uid}` doc addressed to another uid for a ride where the creator is NOT a member → fails;
- same for a ride id that does not exist → fails;
- (the happy path — a member creating one — is already covered by `rules.test.js:168`).

- [ ] **Step 2: Implement** (two clauses added to `allow create`):

```diff
       allow create: if signedIn()
         && request.resource.data.from_uid == me()
         && request.resource.data.state == 'pending'
         && request.resource.data.keys().hasOnly(['ride_id', 'invitee', 'from_uid', 'from_name', 'ride_name', 'state', 'created_ms'])
+        && exists(groupPath(request.resource.data.ride_id))
+        && me() in get(groupPath(request.resource.data.ride_id)).data.member_ids
         && request.resource.data.invitee != me();
```

`sendRideRequests` runs only after `createRide` resolves, so the honest path is already on the ride — no app change.

- [ ] **Step 3: CI-verify**: these tests run when CI next picks up the push. Note in the PR/description that the rules need crew review.

---

### Task 8: Final gates + one rules deploy

- [ ] **Step 1: App gates**: `cd app && npm run lint && npm run typecheck && npm test` — full green except the pre-existing `security.test.ts` cleartext item.
- [ ] **Step 2: Tracking gates**: `cd modules/tracking && npm run lint && npm run typecheck && npm test` — full green.
- [ ] **Step 3: Deploy rules once** (only Task 1's additive block unless the crew has approved Task 7):

```bash
cd infra/firebase && firebase deploy --only firestore:rules
```

Expected: `✔ released rules` (the same live-deployed flow as earlier today). The invite/accept round trip is then testable live by the owner on both phones.

- [ ] **Step 4: Report** the gate results and the deployed rules revision to the owner; note that a fresh APK build will be needed for the phone-side items (Tasks 2, 4, 5, 6 change JS) — ask before rebuilding (build trap: clean `app/android/app/build/generated/assets/createBundleReleaseJsAndAssets` and the metro cache first).
