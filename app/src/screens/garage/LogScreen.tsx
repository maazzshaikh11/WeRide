/**
 * Log tab (demo `log`): the season so far from the rider's own ride logs: big km total, rides and hours, the
 * last-8-weeks bar chart, and a card per ride (sketch of the recorded track, name, date ∙ distance ∙ time, together %).
 */
import React, { useState,  useEffect, useMemo } from 'react';
import { Text, View } from 'react-native';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps } from '@react-navigation/native';
import type { StackScreenProps } from '@react-navigation/stack';
import type { RideLog } from '../../models/domain';
import type { GarageTabParamList, RootStackParamList } from '../../navigation/types';
import { useRideLogsStore } from '../../store/rideLogsStore';
import { usePrefsStore } from '../../store/prefsStore';
import { useSessionStore } from '../../store/sessionStore';
import { useStyles, useTheme } from '../../theme/ThemeProvider';
import { Button, Card, FadeIn, Icon, PressableScale, Screen, Skeleton, pointsFromFlat } from '../../ui';
import { MapSketch } from '../../ui/MapSketch';
import { usePlanDraftStore } from '../../store/planDraftStore';
import { getLocalMMKV } from '../../services/secureStorage';
import { formatHours, formatRideDate, hasTogetherData, logTotals, seasonLabel } from '../../utils/logStats';
import { distanceUnit, formatDistance, formatDuration, toUnitDistance } from '../../utils/units';

type Props = CompositeScreenProps<BottomTabScreenProps<GarageTabParamList, 'Log'>, StackScreenProps<RootStackParamList>>;

const hiddenKey = (uid: string) => `hidden-ride-ids:${uid}`;
function readHidden(uid: string | null): string[] {
  if (!uid) return [];
  try {
    const raw = getLocalMMKV('ride_log_display').getString(hiddenKey(uid));
    const value: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
  } catch { return []; }
}

/** 1286 -> "1,286" (no Intl dependency). */
export function groupThousands(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function RideCard({ log, units, index, onPress }: { log: RideLog; units: 'km' | 'mi'; index: number; onPress: () => void }) {
  const { colors, type } = useTheme();
  const s = useStyles(({ colors: c }) => ({
    card: { borderTopWidth: 1, borderColor: c.line, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
    body: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  }));
  const points = useMemo(() => pointsFromFlat(log.track), [log.track]);
  const together = hasTogetherData(log);
  const pct = Math.round(log.together_pct);
  const date = formatRideDate(log.started_ms);
  const meta = [date, formatDistance(log.km, units), formatDuration(log.duration_s)].filter(Boolean).join(' ∙ ');
  return (
    <FadeIn index={index}>
      <PressableScale
        onPress={onPress}
        scaleTo={0.985}
        style={s.card}
        accessibilityRole="button"
        accessibilityLabel={`${log.name}. ${meta}. ${together ? `${pct} percent together` : 'No group data'}`}
        accessibilityHint="Opens the ride recap"
        testID={`log-card-${log.ride_id}`}
      >
        <MapSketch points={points} height={52} pad={10} backgroundColor={colors.scheme === 'light' ? '#e5ded2' : colors.line2} style={{ width: 62, borderRadius: 14 }} />
        <View style={s.body}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={type.h3} numberOfLines={2}>{log.name}</Text>
            <Text style={[type.sm, { marginTop: 8 }]} numberOfLines={1}>{meta}</Text>
          </View>
          <View style={{ alignItems: 'flex-end', marginLeft: 12 }}>
            <View style={{ width: 38, height: 38, borderRadius: 19, borderWidth: 4, borderColor: together ? colors.ok : colors.line2, alignItems: 'center', justifyContent: 'center' }}><Text style={[type.smStrong, { fontSize: 10 }]}>{together ? `${pct}` : '—'}</Text></View>
          </View>
        </View>
      </PressableScale>
    </FadeIn>
  );
}

function LogSkeleton() {
  return (
    <View testID="log-loading" accessibilityLabel="Loading your rides" accessibilityLiveRegion="polite">
      <Card style={{ marginTop: 24 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Skeleton width={150} height={46} />
            <Skeleton width={110} height={11} style={{ marginTop: 10 }} />
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Skeleton width={80} height={22} />
            <Skeleton width={100} height={13} style={{ marginTop: 8 }} />
          </View>
        </View>
        <Skeleton height={74} radius={8} style={{ marginTop: 24, marginBottom: 22 }} />
      </Card>
      <View style={{ gap: 12, marginTop: 28 }}>
        {[0, 1].map((i) => (
          <Card key={i} pad={false} style={{ overflow: 'hidden' }}>
            <Skeleton height={96} radius={0} />
            <View style={{ padding: 16 }}>
              <Skeleton width="55%" height={18} />
              <Skeleton width="70%" height={13} style={{ marginTop: 10 }} />
            </View>
          </Card>
        ))}
      </View>
    </View>
  );
}

export default function LogScreen({ navigation }: Props) {
  const { colors, type } = useTheme();
  const uid = useSessionStore((s) => s.uid);
  const units = usePrefsStore((s) => s.prefs.units);
  const logs = useRideLogsStore((s) => s.logs);
  const loaded = useRideLogsStore((s) => s.loaded);
  const error = useRideLogsStore((s) => s.error);
  const watch = useRideLogsStore((s) => s.watch);
  // 5 per page: a winter of rides must not render (or read) as one wall.
  const PAGE_SIZE = 5;
  const [page, setPage] = useState(0);
  const [range, setRange] = useState<'season' | 'month' | 'all'>('all');
  const [hiddenIds, setHiddenIds] = useState<string[]>(() => readHidden(uid));

  useEffect(() => (uid ? watch(uid) : undefined), [uid, watch]);
  useEffect(() => { setHiddenIds(readHidden(uid)); setPage(0); }, [uid]);

  const totals = useMemo(() => logTotals(logs), [logs]);
  const heatmap = useMemo(() => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const monday = new Date(today); monday.setDate(today.getDate() - ((today.getDay() + 6) % 7) - 49);
    return Array.from({ length: 56 }, (_, i) => {
      const day = new Date(monday); day.setDate(monday.getDate() + i);
      const end = new Date(day); end.setDate(day.getDate() + 1);
      return logs.filter((log) => log.started_ms >= day.getTime() && log.started_ms < end.getTime()).length;
    });
  }, [logs]);
  const label = useMemo(() => seasonLabel(logs), [logs]);
  const visibleLogs = useMemo(() => logs.filter((log) => !hiddenIds.includes(log.ride_id)), [logs, hiddenIds]);
  const filteredLogs = useMemo(() => {
    const now = new Date();
    const start = range === 'month' ? new Date(now.getFullYear(), now.getMonth(), 1).getTime() : range === 'season' ? new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1).getTime() : 0;
    return visibleLogs.filter((log) => log.started_ms >= start);
  }, [visibleLogs, range]);
  const longest = useMemo(() => logs.reduce<RideLog | null>((best, log) => !best || log.km > best.km ? log : best, null), [logs]);
  const bestWeek = useMemo(() => {
    const counts = Array.from({ length: 8 }, (_, week) => heatmap.slice(week * 7, week * 7 + 7).reduce((sum, count) => sum + count, 0));
    const count = Math.max(...counts);
    return count > 0 ? { week: counts.indexOf(count) + 1, count } : null;
  }, [heatmap]);
  const pageCount = Math.max(1, Math.ceil(filteredLogs.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageLogs = useMemo(() => filteredLogs.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE), [filteredLogs, safePage]);
  const updateHidden = (ids: string[]) => {
    if (!uid) return;
    try {
      getLocalMMKV('ride_log_display').set(hiddenKey(uid), JSON.stringify(ids));
      setHiddenIds(ids);
      setPage(0);
    } catch { /* Keep the list unchanged if the preference cannot be saved. */ }
  };

  return (
    <Screen tabs testID="screen-Log">
      <Text style={type.label} testID="log-season">{label}</Text>
      <Text style={[type.h1, { marginTop: 8 }]} accessibilityRole="header">Your log</Text>

      {!loaded && uid ? (
        <LogSkeleton />
      ) : (
        <>
          {/* Nothing logged yet says so with the plan entry point, not a wall of zeros. */}
          {totals.rides === 0 ? null : (
          <View style={{ marginTop: 24 }} testID="log-totals">
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {[{ value: groupThousands(toUnitDistance(totals.km, units)), label: `${distanceUnit(units)} TOTAL`.toUpperCase() }, { value: String(totals.rides), label: 'RIDES' }, { value: `${formatHours(totals.hours)}h`, label: 'ON ROAD' }].map((item, i) => (
                <View key={item.label} style={{ flex: 1, minWidth: 0, minHeight: 94, padding: 12, borderRadius: 20, backgroundColor: i === 0 ? colors.ink : colors.card, justifyContent: 'space-between' }}>
                  <Text style={[type.h2, { color: i === 0 ? colors.bg : colors.ink }]} numberOfLines={1} adjustsFontSizeToFit>{item.value}</Text>
                  <Text style={[type.label, { color: i === 0 ? colors.bg : colors.ink2 }]}>{item.label}</Text>
                </View>
              ))}
            </View>
            <Text style={[type.label, { marginTop: 20, marginBottom: 8 }]}>LAST 8 WEEKS</Text>
            <View style={{ gap: 4 }} accessibilityLabel="Ride activity for the last eight calendar weeks">
              {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, row) => (
                <View key={row} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text style={[type.label, { width: 16 }]}>{day}</Text>
                  {Array.from({ length: 8 }, (_, col) => {
                    const count = heatmap[col * 7 + row];
                    const fill = count >= 3 ? '#ff4d00' : count === 2 ? '#ff793e' : count === 1 ? '#ffa679' : colors.scheme === 'light' ? '#e4ded1' : colors.line2;
                    return <View key={col} style={{ flex: 1, height: 16, borderRadius: 5, backgroundColor: fill }} />;
                  })}
                </View>
              ))}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}><Text style={type.sm}>W1</Text><View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }} accessible accessibilityLabel="Ride activity: grey is no rides, darker orange is more rides"><Text style={type.sm}>Less</Text>{[colors.scheme === 'light' ? '#e4ded1' : colors.line2, '#ffa679', '#ff793e', '#ff4d00'].map((color) => <View key={color} style={{ width: 12, height: 12, borderRadius: 4, backgroundColor: color }} />)}<Text style={type.sm}>More</Text></View><Text style={type.sm}>W8</Text></View>
          </View>
          )}

          {longest ? <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
            <View style={{ flex: 1, minWidth: 0, padding: 12, borderRadius: 14, backgroundColor: colors.card }}><Text style={type.label}>LONGEST RIDE</Text><Text style={[type.smStrong, { marginTop: 4 }]}>{`${formatDistance(longest.km, units)} ∙ ${formatDuration(longest.duration_s)}`}</Text></View>
            <View style={{ flex: 1, minWidth: 0, padding: 12, borderRadius: 14, backgroundColor: colors.card }} testID="log-best-week"><Text style={type.label}>BEST WEEK</Text><Text style={[type.smStrong, { marginTop: 4 }]}>{bestWeek ? `W${bestWeek.week} ∙ ${bestWeek.count} ${bestWeek.count === 1 ? 'ride' : 'rides'}` : 'No rides in 8 weeks'}</Text></View>
          </View> : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 28, marginBottom: 12 }}>
            <Text style={[type.label, { flexShrink: 1 }]} accessibilityRole="header">{`RIDES ∙ ${filteredLogs.length}`}</Text>
            <View testID="log-range-control" style={{ flexDirection: 'row', borderRadius: 22, backgroundColor: colors.scheme === 'light' ? '#e5ded2' : colors.card2, padding: 3 }}>
              {(['season', 'month', 'all'] as const).map((value) => <PressableScale key={value} onPress={() => { setRange(value); setPage(0); }} accessibilityRole="button" accessibilityLabel={`${value} rides`} accessibilityState={{ selected: range === value }} style={{ paddingVertical: 8, paddingHorizontal: 10, borderRadius: 18, backgroundColor: range === value ? colors.ink : 'transparent' }}><Text style={[type.smStrong, { color: range === value ? colors.bg : colors.ink }]}>{value[0].toUpperCase() + value.slice(1)}</Text></PressableScale>)}
            </View>
          </View>
          {logs.length > 0 ? (
            <>
            {hiddenIds.length === 0 ? (
              <Button label="Hide first five rides" variant="ghost" size="sm" style={{ alignSelf: 'flex-end', marginBottom: 8 }} onPress={() => updateHidden(logs.slice(0, 5).map((log) => log.ride_id))} testID="log-hide-first-five" />
            ) : null}
            <View style={{ gap: 12 }}>
              {pageLogs.map((l, i) => (
                <RideCard
                  key={l.ride_id}
                  log={l}
                  units={units}
                  index={safePage * PAGE_SIZE + i}
                  onPress={() => navigation.navigate('Recap', { rideId: l.ride_id })}
                />
              ))}
            </View>
            {pageCount > 1 ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16 }} testID="log-pager">
                <Button
                  label="Previous"
                  variant="ghost"
                  size="sm"
                  disabled={safePage === 0}
                  onPress={() => setPage((p) => Math.max(0, Math.min(p, pageCount - 1) - 1))}
                  testID="log-prev"
                />
                <Text style={type.sm} accessibilityLiveRegion="polite" testID="log-page-label">{`Page ${safePage + 1} of ${pageCount}`}</Text>
                <Button
                  label="Next"
                  variant="ghost"
                  size="sm"
                  disabled={safePage >= pageCount - 1}
                  onPress={() => setPage((p) => Math.min(pageCount - 1, Math.max(p, 0) + 1))}
                  testID="log-next"
                />
              </View>
            ) : null}
            </>
          ) : error ? (
            <Card testID="log-error">
              <Text style={type.h3} accessibilityLiveRegion="polite">Can't load your rides</Text>
              <Text style={[type.sm, { marginTop: 6 }]}>Check your connection. Your rides will appear here once you're back online.</Text>
            </Card>
          ) : (
            <Card testID="log-empty" style={{ alignItems: 'flex-start', paddingVertical: 24 }}>
              <View style={{ width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card2 }}>
                <Icon name="log" size={24} color={colors.ink} />
              </View>
              <Text style={[type.h3, { marginTop: 16 }]}>No rides logged yet — your first ride will show up here</Text>
              <Button
                label="Plan a ride"
                variant="soft"
                size="sm"
                leading={<Icon name="plus" size={16} color={colors.ink} />}
                onPress={() => {
                  usePlanDraftStore.getState().reset();
                  navigation.navigate('PlanWhere');
                }}
                style={{ alignSelf: 'flex-start', marginTop: 16 }}
                testID="log-plan-a-ride"
              />
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}
