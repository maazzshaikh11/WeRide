/**
 * PlanStop — add a stop to the ride being planned (Plan step 3). The same place
 * search as the meeting point / destination: type anything ("fuel stop", "cafe",
 * a viewpoint) and pick the matching place; it is added to the plan's stops.
 */
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, TextInput, View } from 'react-native';
import type { StackScreenProps } from '@react-navigation/stack';
import type { RootStackParamList } from '../../navigation/types';
import { usePlanDraftStore } from '../../store/planDraftStore';
import { useStyles, useTheme } from '../../theme/ThemeProvider';
import { Icon, List, ListItem, PressableScale, Screen, SectionLabel } from '../../ui';
import { GeoResult, geocodeSearchStrict, geocodingAvailable } from '../../utils/geocode';
import { pairsToPoints } from '../../utils/routeGeo';
import StepHeader from './parts/StepHeader';

type Props = StackScreenProps<RootStackParamList, 'PlanStop'>;
type Search = { status: 'idle' | 'loading' | 'done' | 'error'; query: string };

const DEBOUNCE_MS = 400;

export default function PlanStopScreen({ navigation }: Props) {
  const { colors, type } = useTheme();
  const styles = useStyles(({ colors: c, type: t }) => ({
    searchWrap: { marginTop: 12, justifyContent: 'center' },
    searchIcon: { position: 'absolute', left: 18, zIndex: 1 },
    field: { height: 60, backgroundColor: c.card, borderWidth: 1.5, borderColor: c.line2, borderRadius: 18, paddingLeft: 52, paddingRight: 18, ...t.input },
    err: { ...t.sm, color: c.bad, flex: 1 },
    retry: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
    retryText: { ...t.smStrong, textDecorationLine: 'underline' },
  }));
  const addStop = usePlanDraftStore((s) => s.addStop);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeoResult[]>([]);
  const [search, setSearch] = useState<Search>({ status: 'idle', query: '' });
  const [retry, setRetry] = useState(0);
  const inputRef = useRef<TextInput>(null);
  const canSearch = geocodingAvailable();

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Debounced search — mirrors the meeting point / destination search.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 3 || !canSearch) {
      setResults([]);
      setSearch({ status: 'idle', query: q });
      return undefined;
    }
    setSearch({ status: 'loading', query: q });
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        // Bias to the ride's destination (else its meeting point) so nearby matches rank first.
        // A route exists by this step, so the search runs along it and only returns places
        // between the two ends, ordered from the start ("fuel station" or "Bharat petrol pump").
        const draft = usePlanDraftStore.getState();
        const near = draft.destination ?? draft.start;
        const path = draft.route ? pairsToPoints(draft.route.path_points) : undefined;
        const r = await geocodeSearchStrict(q, 6, {
          proximity: near ? { lat: near.lat, lng: near.lng } : undefined,
          path,
        });
        if (cancelled) return;
        setResults(r);
        setSearch({ status: 'done', query: q });
      } catch {
        if (cancelled) return;
        setResults([]);
        setSearch({ status: 'error', query: q });
      }
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, retry, canSearch]);

  const choose = (r: GeoResult) => {
    addStop({ id: `plan-stop-${r.lat.toFixed(5)}-${r.lng.toFixed(5)}`, label: r.label, lat: r.lat, lng: r.lng, icon: '📍' });
    navigation.goBack();
  };

  const searching = query.trim().length >= 3;

  return (
    <Screen testID="screen-PlanStop">
      <StepHeader step={3} title="Add a stop" onBack={() => navigation.goBack()} />

      <SectionLabel>Where to stop</SectionLabel>
      <View style={styles.searchWrap}>
        <View style={styles.searchIcon} pointerEvents="none">
          <Icon name="search" size={22} color={colors.ink3} />
        </View>
        <TextInput
          ref={inputRef}
          value={query}
          onChangeText={setQuery}
          placeholder="Search any place — fuel stop, chai, a viewpoint"
          placeholderTextColor={colors.ink3}
          style={styles.field}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          accessibilityLabel="Search for a stop"
          testID="stop-search"
        />
      </View>

      {!canSearch && searching ? (
        <Text style={type.sm} accessibilityLiveRegion="polite">Place search isn’t available in this build.</Text>
      ) : null}

      {searching && canSearch ? (
        <>
          <SectionLabel>Results</SectionLabel>
          {search.status === 'loading' ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }} accessibilityLiveRegion="polite" testID="stop-search-loading">
              <ActivityIndicator color={colors.ink2} />
              <Text style={type.sm}>Searching…</Text>
            </View>
          ) : null}
          {search.status === 'error' ? (
            <View style={{ flexDirection: 'row', alignItems: 'center' }} accessibilityLiveRegion="polite" testID="stop-search-error">
              <Text style={styles.err}>Search is unavailable. Check your connection.</Text>
              <PressableScale onPress={() => setRetry((n) => n + 1)} haptic="tap" accessibilityRole="button" accessibilityLabel="Retry search" style={styles.retry}>
                <Text style={styles.retryText}>Retry</Text>
              </PressableScale>
            </View>
          ) : null}
          {search.status === 'done' && results.length === 0 ? (
            <Text style={type.sm} accessibilityLiveRegion="polite" testID="stop-search-empty">{`No places found for “${search.query}”.`}</Text>
          ) : null}
          {results.length > 0 ? (
            <List>
              {results.map((r, i) => {
                const [head, ...rest] = r.label.split(',');
                return (
                  <ListItem
                    key={`${r.lat},${r.lng},${i}`}
                    first={i === 0}
                    icon="pin"
                    title={head}
                    subtitle={rest.join(',').trim() || undefined}
                    onPress={() => choose(r)}
                    accessibilityLabel={`Add ${r.label}`}
                    testID={`stop-result-${i}`}
                  />
                );
              })}
            </List>
          ) : null}
        </>
      ) : (
        <Text style={[type.sm, { marginTop: 12 }]} testID="stop-hint">Search for a place to add it as a stop on your ride.</Text>
      )}
    </Screen>
  );
}
