/**
 * Ride invitations — the leader invites a rider by name, and the rider has to
 * approve the invitation before they are in the ride.
 *
 * The invitation lives in its own collection (not in the ride), because the
 * invitee is not a member of the ride yet and must still be able to see it.
 * Its id is "<rideId>_<invitee uid>", which is also how the Firestore rules
 * find it when the invitee joins the ride after approving.
 */
import firestore from '@react-native-firebase/firestore';
import { P } from '../models/paths';
import { warn } from '../utils/log';

export type RideRequestState = 'pending' | 'approved' | 'declined';

export interface RideRequest {
  id: string;
  ride_id: string;
  invitee: string;
  from_uid: string;
  from_name: string;
  ride_name: string;
  state: RideRequestState;
  created_ms: number;
}

export interface RideInvitee {
  uid: string;
  name: string;
}

const db = () => firestore();

/** Sends the invitations for a ride that was just created. */
export async function sendRideRequests(
  rideId: string,
  invitees: readonly RideInvitee[],
  fromUid: string,
  fromName: string,
  rideName: string,
): Promise<void> {
  if (!invitees.length) return;
  const batch = db().batch();
  const now = Date.now();
  for (const i of invitees) {
    batch.set(db().collection(P.rideRequests).doc(P.rideRequest(rideId, i.uid)), {
      ride_id: rideId,
      invitee: i.uid,
      from_uid: fromUid,
      from_name: fromName,
      ride_name: rideName,
      state: 'pending',
      created_ms: now,
    });
  }
  await batch.commit();
}

/** The invitations this rider has to answer. */
export function subscribeMyRequests(
  uid: string,
  onData: (requests: RideRequest[]) => void,
  onError?: (e: unknown) => void,
): () => void {
  return db()
    .collection(P.rideRequests)
    .where('invitee', '==', uid)
    .onSnapshot(
      (snap: any) =>
        onData(
          snap.docs.map((d: any) => ({
            id: d.id,
            ride_id: d.data()?.ride_id,
            invitee: d.data()?.invitee,
            from_uid: d.data()?.from_uid,
            from_name: d.data()?.from_name,
            ride_name: d.data()?.ride_name,
            state: d.data()?.state,
            created_ms: d.data()?.created_ms,
          })),
        ),
      (e: unknown) => onError?.(e),
    );
}

/**
 * Answers an invitation. Accepting also joins the ride — the rules only allow
 * that for an invitation the rider approved themselves. The invitation is
 * deleted only once the rider is in the ride, and goes back to pending when the
 * join failed, so the card returns instead of vanishing.
 */
export async function respondToRequest(req: RideRequest, accept: boolean): Promise<void> {
  const ref = db().collection(P.rideRequests).doc(req.id);
  if (!accept) {
    await ref.update({ state: 'declined' });
    return;
  }
  let approved = false;
  try {
    await ref.update({ state: 'approved' });
    approved = true;
    await db().doc(P.ride(req.ride_id)).update({ member_ids: firestore.FieldValue.arrayUnion(req.invitee) });
    // Done — the invite has no job left, and a deleted doc cannot be replayed to re-join a ride.
    await ref.delete();
  } catch (e) {
    // Approved but not joined: pending brings the card back so the rider can retry.
    if (approved) await ref.update({ state: 'pending' }).catch((f) => warn('invite revert failed; the card stays hidden:', f));
    throw e;
  }
}
