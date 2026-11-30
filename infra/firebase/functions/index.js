// Cloud Function: SOS FCM push trigger.
// On sos_events/{sosId} create → send FCM push to all group members.
// Deploy: firebase deploy --only functions
//

const functions = require('firebase-functions');
const admin = require('firebase-admin');
admin.initializeApp();

// Function must live in the Firestore database's region (asia-south1): Firestore triggers can't cross regions.
exports.onSosCreate = functions
  .region('asia-south1')
  .firestore.document('sos_events/{sosId}')
  .onCreate(async (snap, context) => {
    const sos = snap.data();
    const groupId = sos.group_id;

    // Fetch group members
    const groupDoc = await admin.firestore().doc(`groups/${groupId}`).get();
    const memberIds = groupDoc.data()?.member_ids || [];
    // Don't trust the event's claims: the sender must belong to the group they're alerting.
    if (!groupDoc.exists || !memberIds.includes(sos.rider_id)) return;

    // Fetch FCM tokens for each member (token → owner, so a dead token can be pruned)
    const tokenOwner = new Map();
    for (const uid of memberIds) {
      if (uid === sos.rider_id) continue; // don't notify the sender
      const userDoc = await admin.firestore().doc(`users/${uid}/private/settings`).get();
      const token = userDoc.data()?.fcm_token;
      if (token && !tokenOwner.has(token)) tokenOwner.set(token, uid);
    }

    const uniqueTokens = [...tokenOwner.keys()];
    if (uniqueTokens.length === 0) return;

    // Who is in trouble: the rider's public profile name, if they set one.
    const riderDoc = await admin.firestore().doc(`users/${sos.rider_id}`).get();
    const riderName = String(riderDoc.data()?.name || '').trim();

    // The (0,0) placeholder means the sender had no GPS fix yet.
    const lat = Number(sos.lat);
    const lng = Number(sos.lng);
    const hasFix = Number.isFinite(lat) && Number.isFinite(lng)
      && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);

    // Send FCM multicast
    const message = {
      notification: {
        title: `SOS · ${riderName || 'A rider'} needs help`,
        body: hasFix
          ? `Live location: https://maps.google.com/?q=${lat},${lng}`
          : 'Location pending — open WeRide to see them on the map.',
      },
      data: { group_id: groupId, sos_id: context.params.sosId },
      // Emergency alerts must not wait for Doze batching. `private` keeps the
      // coordinates off the lock screen.
      android: { priority: 'high', notification: { visibility: 'private' } },
    };

    // sendEachForMulticast replaces sendMulticast (removed in firebase-admin 13).
    // It caps at 500 tokens and its result used to be ignored, so one big group
    // failed the whole alert and dead tokens were never cleaned up.
    const CHUNK = 500;
    for (let i = 0; i < uniqueTokens.length; i += CHUNK) {
      const batch = uniqueTokens.slice(i, i + CHUNK);
      const result = await admin.messaging().sendEachForMulticast({ ...message, tokens: batch });
      const stale = [];
      result.responses.forEach((r, j) => {
        const code = (r.error && r.error.code) || '';
        if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') {
          stale.push(batch[j]);
        }
      });
      await Promise.all(stale.map((token) => {
        const uid = tokenOwner.get(token);
        return uid
          ? admin.firestore().doc(`users/${uid}/private/settings`)
              .set({ fcm_token: admin.firestore.FieldValue.delete() }, { merge: true })
          : Promise.resolve();
      }));
    }
  });
