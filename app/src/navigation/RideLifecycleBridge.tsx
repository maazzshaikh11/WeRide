/**
 * RideLifecycleBridge — follows the ride the rider is in, from the root (mounted once in App.tsx):
 *  - it turns `live` (the lead rolled out) and the rider is not already on Live / Stop / Arrive -> the roll-out countdown
 *    overlay, which then opens Live;
 *  - it turns `finished` while the rider is on a Road screen -> their own recording is finished and saved, then the Recap.
 * Also retries ride logs that could not be saved at the end of a ride. Decisions are pure (`rideLifecycle.ts`).
 */
import { useEffect, useRef } from 'react';
import { useAppStore } from '../store/appStore';
import { useCrewsStore } from '../store/crewsStore';
import { useOverlayStore } from '../store/overlayStore';
import { useProfileStore } from '../store/profileStore';
import { useRidesStore } from '../store/ridesStore';
import { isUpcoming } from '../utils/rideHero';
import { useRidersStore } from '../store/ridersStore';
import { useCrewNoticeStore } from '../store/crewNoticeStore';
import { useToastStore } from '../store/toastStore';
import { resetRideSession } from '../store/rideSession';
import { finishOwnRide, isEndingOwnRide } from '../services/rideFlow';
import { startVoice, stopVoice, useVoiceStore } from '../hooks/useVoiceChannel';
import { flushPending } from '../services/pendingLogs';
import { startRideService, stopRideService } from '../services/rideForegroundService';
import { startRideTracking, stopRideTracking } from '../services/rideTracking';
import { startEtaCollection, stopEtaCollectionAndTrain } from '../services/flRuntime';
import { leadDisplayName, leadUid } from '../screens/road/parts/members';
import { warn } from '../utils/log';
import { navigationRef } from './navigationRef';
import { StatusMemory, decideLifecycle, leaveRoadToRecap, leftMember } from './rideLifecycle';

export default function RideLifecycleBridge() {
  const rides = useRidesStore((s) => s.rides);
  const uid = useAppStore((s) => s.userId);
  const groupId = useAppStore((s) => s.groupId);
  const memory = useRef<StatusMemory>({});

  // Logs that could not be saved when a ride ended: try again whenever the rider is signed in (app launch).
  useEffect(() => {
    if (uid) flushPending(uid).catch((e) => warn('[Bridge] pending log retry failed:', e));
  }, [uid]);

  // The ride service follows the RIDE: it runs while this phone is on an active
  // ride (meetup or live) so the position and 1 Hz tick keep flowing with the screen
  // off, and stops as soon as the ride is over or the rider leaves. Matches tracking.
  const activeRideId =
    rides.find((r) => r.id === groupId && (r.status === 'live' || (r.status === 'meetup' && isUpcoming(r, Date.now()))))?.id ?? null;
  useEffect(() => {
    if (activeRideId) startRideService();
    else stopRideService();
  }, [activeRideId]);

  // The tracking belongs to the RIDE too: the rider's position must keep flowing
  // whether they are on the map, on the Garage or on another screen — when the map
  // owned it, leaving the map stopped the publishing and the crew saw "no signal".
  const trackedRideId = rides.find(
    (r) => r.id === groupId && (r.status === 'live' || (r.status === 'meetup' && isUpcoming(r, Date.now()))),
  )?.id ?? null;
  useEffect(() => {
    if (trackedRideId && uid) {
      void startRideTracking({ groupId: trackedRideId, uid });
      startEtaCollection();
      return;
    }
    stopRideTracking();
    // Ride over: one FL round on what this ride collected (opt-in only).
    stopEtaCollectionAndTrain(uid);
  }, [trackedRideId, uid]);

  // The crew voice belongs to the RIDE, not to a screen: it must keep running
  // when the rider leaves the map (and in the background) until they leave the
  // ride or the ride ends. The map screen's back button must not cut it.
  const voiceRide = rides.find((r) => r.id === groupId) ?? null;
  const voiceActive = !!uid && !!groupId && !!voiceRide && (voiceRide.status === 'meetup' || voiceRide.status === 'live');
  const voiceStatus = useVoiceStore((s) => s.status);
  const voiceKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const key = groupId && uid ? `${groupId}:${uid}` : null;
    if (!voiceActive || !key || !groupId || !uid) {
      voiceKeyRef.current = null;
      void stopVoice();
      return;
    }
    // Already on this ride's channel (or joining): nothing to do. The status is
    // a dependency so a channel that dropped is joined again.
    if (voiceKeyRef.current === key && (voiceStatus === 'live' || voiceStatus === 'connecting')) return;
    voiceKeyRef.current = key;
    startVoice(groupId, uid).catch(() => undefined);
  }, [voiceActive, groupId, uid, voiceStatus]);

  useEffect(() => {
    if (!uid) return;
    const ready = navigationRef.isReady();
    const current = ready ? navigationRef.getCurrentRoute() : undefined;
    const params = current?.params as { groupId?: string } | undefined;
    const { action, memory: next } = decideLifecycle({
      rides,
      uid,
      groupId,
      routeName: current?.name ?? null,
      routeGroupId: params?.groupId ?? null,
      memory: memory.current,
      endingOwn: isEndingOwnRide,
      rolloutShowing: useOverlayStore.getState().current?.kind === 'rollout',
    });
    memory.current = next;
    if (!action) return;
    const ride = rides.find((r) => r.id === action.rideId);
    if (!ride) return;

    if (action.type === 'rollout') {
      if (useAppStore.getState().groupId !== ride.id) {
        resetRideSession();
        useAppStore.getState().setGroupId(ride.id);
      }
      const crew = useCrewsStore.getState().crews.find((c) => c.id === ride.crew_id) ?? null;
      const lead = leadUid(ride, crew);
      const show = () =>
        useOverlayStore.getState().show({
          kind: 'rollout',
          groupId: ride.id,
          leadName: leadDisplayName(lead, useProfileStore.getState().byId, uid) ?? undefined,
        });
      if (lead && !useProfileStore.getState().byId[lead]) {
        // a beat to learn the lead's name, never longer: the countdown must not wait on the network
        Promise.race([useProfileStore.getState().ensure([lead]), new Promise((r) => setTimeout(r, 600))]).then(show, show);
      } else {
        show();
      }
    } else {
      // Someone else ended the ride: tell the crew, finish and save OUR recording too,
      // then show the recap.
      const crew = useCrewsStore.getState().crews.find((c) => c.id === ride.crew_id) ?? null;
      const lead = leadUid(ride, crew);
      const leadName = leadDisplayName(lead, useProfileStore.getState().byId, uid);
      useToastStore.getState().push(
        leadName ? `${leadName} ended the ride` : 'The ride has ended',
        'warn',
      );
      finishOwnRide(uid, ride.id, ride.member_ids.length)
        .catch((e) => warn('[Bridge] could not finish own recording:', e))
        .then(() => leaveRoadToRecap(ride.id));
    }
  }, [rides, uid, groupId]);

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
      // Gone means gone: drop their last fix so no stale "No signal" marker or plate lingers.
      useRidersStore.getState().removeRider(left);
      // Announce it like a crew signal (the status plate), not a side toast.
      useCrewNoticeStore.getState().show(name, 'left the ride');
    }
  }, [rides, groupId, uid]);

  return null;
}
