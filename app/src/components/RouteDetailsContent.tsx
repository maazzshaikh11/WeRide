/**
 * RouteDetailsContent — the route-details body: ETA / distance / next stop,
 * who is live, the safety score, the avoid-hazards switch, the turn list and
 * the Google Maps hand-off. Shared by the modal RouteSheet and the map's
 * draggable bottom sheet (Google-Maps style), so the two never drift.
 * With no route it shows a real empty state (waiting for a fix / no
 * destination) instead of placeholder numbers.
 * Data: useRouteStore() (Person C), useRidersStore() (Person A).
 */
import React from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { safetyScoreColor } from '@app/theme/theme';
import { useRouteStore } from '@routing/client/routeStore';
import { useRidersStore } from '@app/store/ridersStore';
import { useAppStore } from '@app/store/appStore';
import { useRidePlanStore } from '@app/store/ridePlanStore';
import { useStopsStore } from '@app/store/stopsStore';
import { useStyles, useTheme } from '../theme/ThemeProvider';
import { Button, Icon, Skeleton, Toggle } from '../ui';
import AvatarStack from './AvatarStack';
import { EMPTY_STATE_COPY, routePanelMode } from './routePanelState';
import { turnIcon } from '../screens/map/live/TurnGuide';
import { isStraightLineEstimate, routeProgress } from '../utils/routeProgress';

export interface RouteDetailsContentProps {
  avoidHazards?: boolean;
  onToggleAvoidHazards?: () => void;
  onOpenInGoogleMaps?: () => void;
  /** Shown when the rider can end the ride from here (the map's draggable sheet). */
  onEndRide?: () => void;
}

export default function RouteDetailsContent({ avoidHazards = false, onToggleAvoidHazards, onOpenInGoogleMaps, onEndRide }: RouteDetailsContentProps) {
  const { colors, type } = useTheme();
  const s = useStyles(({ colors: c }) => ({
    stats: { flexDirection: 'row', marginTop: 4 },
    stat: { flex: 1 },
    divider: { width: 1.5, alignSelf: 'stretch', backgroundColor: c.line, marginRight: 16 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16 },
    track: { height: 8, borderRadius: 4, backgroundColor: c.card2, overflow: 'hidden', borderWidth: 1, borderColor: c.line },
    toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 20, padding: 16, borderRadius: 22, backgroundColor: c.card, borderWidth: 1.5, borderColor: c.line },
  }));
  const route = useRouteStore((st) => st.route);
  const isLoading = useRouteStore((st) => st.isLoading);
  const lastValidLocation = useRouteStore((st) => st.lastValidLocation);
  const riders = useRidersStore((st) => st.riders);
  const rideStartedAt = useAppStore((st) => st.rideStartedAt);
  const planStart = useRidePlanStore((st) => st.start);
  const planDestination = useRidePlanStore((st) => st.destination);
  const stops = useStopsStore((st) => st.stops);

  const riderNames = Array.from(riders.keys());
  // Riders actually reporting (not stale/grey) plus this device. Seeded
  // last-known positions of offline members must not inflate the count.
  const liveRiders = Array.from(riders.values()).filter((r) => r.markerState !== 'GREY').length + 1;
  // Left-to-ride from the live position along the actual path — never the
  // planned totals (those do not shrink as the rider moves).
  const progress = route
    ? routeProgress(
        route.path_points,
        lastValidLocation ? { lat: lastValidLocation.lat, lng: lastValidLocation.lng } : null,
        route.eta_minutes,
      )
    : null;
  const eta = progress?.remainingMin != null ? Math.round(progress.remainingMin) : null;
  const distance = progress ? progress.remainingKm.toFixed(1) : null;
  const safety = route?.safety_score ?? null;
  // The server's degraded straight-line fallback (exactly [origin, destination])
  // is real endpoint math but not a road route: mark it as an estimate so it is
  // never read as surveyed kilometres.
  const estimated = isStraightLineEstimate(route?.path_points);

  const mode = routePanelMode({
    hasRoute: route != null,
    isLoading,
    hasFix: lastValidLocation != null,
    hasDestination: planDestination != null,
  });

  // Meta: "Pune → Lonavala ∙ started 38 min ago" (spec §3.3.8), only real parts.
  const shortLabel = (label?: string | null) => label?.split(',')[0] ?? null;
  const originLabel = shortLabel(planStart?.label);
  const destLabel = shortLabel(planDestination?.label);
  const routeLabel = originLabel && destLabel ? `${originLabel} → ${destLabel}` : destLabel ? `→ ${destLabel}` : null;
  const startedAgo = rideStartedAt != null ? `started ${Math.max(1, Math.round((Date.now() - rideStartedAt) / 60000))} min ago` : null;
  const metaText = [routeLabel, startedAgo].filter(Boolean).join(' ∙ ');

  const currentStop = stops.find((x) => x.status === 'current') ?? stops.find((x) => x.status === 'upcoming');
  const empty = mode === 'ready' || mode === 'loading' ? null : EMPTY_STATE_COPY[mode];
  const recalculating = mode === 'loading';
  const showStats = mode === 'ready' || recalculating;
  const placeholderStats = recalculating && route == null;

  return (
    <>
      {recalculating ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <ActivityIndicator color={colors.pri} size="small" />
          <Text style={[type.sm, { color: colors.ink }]} numberOfLines={1}>Recalculating route…</Text>
        </View>
      ) : (
        <Text style={type.label} numberOfLines={1}>{(metaText || 'ROUTE').toUpperCase()}</Text>
      )}

      {showStats ? (
        <>
          <View style={[s.stats, { marginTop: 14 }]}>
            <View style={s.stat}>
              {placeholderStats ? <Skeleton width={64} height={28} /> : (
                <Text style={[type.statValue, { fontSize: 34, lineHeight: 40 }, recalculating && { opacity: 0.55 }]} testID="route-eta">{eta != null ? `${estimated ? '~' : ''}${eta}` : ''}</Text>
              )}
              <Text style={[type.statKey, { marginTop: 6 }]}>MIN LEFT</Text>
            </View>
            <View style={s.divider} />
            <View style={s.stat}>
              {placeholderStats ? <Skeleton width={64} height={28} /> : (
                <Text style={[type.statValue, { fontSize: 34, lineHeight: 40 }, recalculating && { opacity: 0.55 }]} testID="route-km">{distance != null ? `${estimated ? '~' : ''}${distance}` : ''}</Text>
              )}
              <Text style={[type.statKey, { marginTop: 6 }]}>KM LEFT</Text>
            </View>
          </View>
          {estimated && !placeholderStats ? (
            <Text style={[type.sm, { color: colors.ink2, marginTop: 8 }]} testID="route-estimate-note">
              Straight-line estimate — road routing unavailable for this stretch.
            </Text>
          ) : null}
          {currentStop ? (
            <View style={s.row}>
              <Text style={type.statKey}>NEXT STOP</Text>
              <Text style={[type.bodyStrong, { flex: 1 }]} numberOfLines={1}>{`${currentStop.icon} ${currentStop.name}`}</Text>
            </View>
          ) : null}
        </>
      ) : empty ? (
        <View style={{ minHeight: 44, justifyContent: 'center', marginTop: 12 }}>
          <Text style={type.h3}>{empty.title}</Text>
          <Text style={[type.sm, { marginTop: 4 }]}>{empty.detail}</Text>
        </View>
      ) : null}

      <View style={s.row}>
        <AvatarStack names={riderNames} max={4} />
        <Text style={type.smStrong}>{liveRiders} rider{liveRiders !== 1 ? 's' : ''} live</Text>
      </View>

      <View style={{ marginTop: 24 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
          <Text style={type.label}>SAFETY SCORE</Text>
          <Text style={type.smStrong}>{safety != null ? `${Math.round(safety * 100)}%` : 'Not rated'}</Text>
        </View>
        <View style={s.track}>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: safety != null ? safetyScoreColor(safety) : colors.line2, width: `${Math.max(0, Math.min(1, safety ?? 0)) * 100}%` }} />
        </View>
      </View>

      <View style={s.toggleRow}>
        <Icon name="haz" size={22} color={avoidHazards ? colors.ok : colors.ink3} />
        <View style={{ flex: 1 }}>
          <Text style={type.listTitle}>{avoidHazards ? 'Avoiding hazards' : 'Hazards ignored'}</Text>
          <Text style={[type.listSub, { marginTop: 3 }]}>Route around confirmed hazards when it can</Text>
        </View>
        <Toggle
          value={avoidHazards}
          onChange={() => onToggleAvoidHazards?.()}
          accessibilityLabel={avoidHazards ? 'Avoiding hazards: on. Tap to disable' : 'Avoiding hazards: off. Tap to enable'}
        />
      </View>

      {route?.turn_steps && route.turn_steps.length > 0 ? (
        <View style={{ marginTop: 24 }} testID="route-turns">
          <Text style={type.label}>TURNS</Text>
          <View style={{ marginTop: 6 }}>
            {route.turn_steps.map((st, i) => (
              <View key={`${i}-${st.lat}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7 }}>
                <Icon name={turnIcon(st)} size={18} color={colors.pri} />
                <Text style={[type.body, { flex: 1 }]} numberOfLines={2}>{st.instruction}</Text>
                <Text style={[type.tab, { color: colors.ink3 }]}>{st.distance >= 1000 ? `${(st.distance / 1000).toFixed(1)} km` : `${Math.round(st.distance)} m`}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      <Button
        label="Open in Google Maps"
        accessibilityLabel="Open route in Google Maps"
        haptic="tap"
        variant="primary"
        onPress={onOpenInGoogleMaps}
        style={{ marginTop: 16 }}
      />
      <Text style={[type.sm, { textAlign: 'center', marginTop: 16 }]} testID="route-guide-note">
        In-app turn-by-turn guides this route. Open in Google Maps for voice step-by-step directions.
      </Text>

      {onEndRide ? (
        <Button
          label="End ride"
          accessibilityLabel="End ride"
          haptic="tap"
          variant="soft"
          onPress={onEndRide}
          style={{ marginTop: 16 }}
          testID="btn-end-ride"
        />
      ) : null}
    </>
  );
}
