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

    // Fetch FCM tokens for each member
    const tokens = [];
    for (const uid of memberIds) {
      if (uid === sos.rider_id) continue; // don't notify the sender
      const userDoc = await admin.firestore().doc(`users/${uid}/private/settings`).get();
      const token = userDoc.data()?.fcm_token;
      if (token) tokens.push(token);
    }

    const uniqueTokens = [...new Set(tokens)];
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
      // Emergency alerts must not wait for Doze batching.
      android: { priority: 'high' },
      tokens: uniqueTokens,
    };

    // sendEachForMulticast replaces sendMulticast (removed in firebase-admin 13).
    await admin.messaging().sendEachForMulticast(message);
  });
