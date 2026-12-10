/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories */
/**
 * Live ride screen, end to end over the REAL stores: the small distance label
 * pinned to the right of the rider's own avatar is computed from real verified
 * fixes, updates as either side moves, and is absent when there is nobody to
 * measure against. The old crew ahead/behind panel is gone.
 */
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  SafeAreaInsetsContext: require('react').createContext(null),
}));
jest.mock('@tracking/ekf', () => ({ Ekf: jest.fn().mockImplementation(() => ({})) }));
jest.mock('@tracking/sensorStream', () => ({ SensorStream: jest.fn().mockImplementation(() => ({})) }));
jest.mock('@tracking/locationPublisher', () => ({
  LocationPublisher: jest.fn().mockImplementation(() => ({ fetchGroupLastKnown: jest.fn().mockResolvedValue([]) })),
}));
jest.mock('@tracking/trackingService', () => ({
  TrackingService: jest.fn().mockImplementation(() => ({ start: jest.fn().mockResolvedValue(true), stop: jest.fn().mockResolvedValue(undefined) })),
}));
jest.mock('@tracking/hlcStore', () => ({ loadHlc: jest.fn().mockReturnValue({ now: jest.fn().mockReturnValue('0:0') }) }));
jest.mock('@tracking/ekfStore', () => ({ loadEkfState: jest.fn().mockReturnValue(null), persistEkf: jest.fn() }));
const mockSocket = { on: jest.fn(), off: jest.fn(), emit: jest.fn(), connected: true };
jest.mock('@app/services/socketService', () => ({ getLocationSocket: () => mockSocket }));
jest.mock('../src/services/socketService', () => ({ getLocationSocket: () => mockSocket }));
jest.mock('@maplibre/maplibre-react-native', () => {
  const m = {
    setAccessToken: jest.fn(), MapView: 'MapView', Camera: 'Camera', ShapeSource: 'ShapeSource', CircleLayer: 'CircleLayer',
    LineLayer: 'LineLayer', SymbolLayer: 'SymbolLayer', UserLocation: 'UserLocation', MarkerView: 'MarkerView',
    UserTrackingMode: { Follow: 'normal', FollowWithHeading: 'compass', FollowWithCourse: 'course' },
    StyleURL: { Dark: 'dark', Light: 'light' },
  };
  return { __esModule: true, default: m, ...m };
});
jest.mock('../src/screens/map/overlays/RiderMarkerOverlay', () => ({ __esModule: true, default: () => null, RiderInfoCard: () => null }));
jest.mock('../src/screens/map/overlays/HazardOverlay', () => ({ __esModule: true, HazardOverlayMapLayer: () => null, HazardOverlayInfoCard: () => null }));
jest.mock('../src/screens/map/overlays/SosOverlay', () => ({ __esModule: true, SosOverlayMapLayer: () => null, SosOverlayInfoCards: () => null }));
jest.mock('../src/screens/map/overlays/RouteOverlay', () => ({ __esModule: true, default: () => null }));
jest.mock('../src/screens/map/overlays/FlStatusOverlay', () => ({ __esModule: true, default: () => null }));
jest.mock('../src/services/sosFlowService', () => ({ triggerSosFlow: jest.fn().mockResolvedValue(undefined), noteAnyFix: jest.fn() }));
jest.mock('@flvoice/vox/micPermission', () => ({
  checkMicrophonePermission: jest.fn().mockResolvedValue(false),
  requestMicrophonePermission: jest.fn().mockResolvedValue(false),
}));
jest.mock('@routing/client/deepLink', () => ({ googleMapsDeepLink: jest.fn(() => 'https://maps.google.com') }));
jest.mock('@routing/group/groupService', () => ({
  GroupService: jest.fn().mockImplementation(() => ({
    getRidePlan: jest.fn().mockResolvedValue(null),
    getGroup: jest.fn().mockResolvedValue(null),
  })),
}));
jest.mock('@hazard/services/sosService', () => ({ resolveSos: jest.fn() }));
jest.mock('@hazard/services/hazardService', () => ({
  resolveHazard: jest.fn(), submitHazardReport: jest.fn(), triggerClustering: jest.fn(), subscribeToHazardClusters: jest.fn(() => jest.fn()),
}));

import React from 'react';
import { StyleSheet } from 'react-native';
import { act, create, ReactTestRenderer } from 'react-test-renderer';

import MapScreen from '../src/screens/map/MapScreen';
import { useAppStore } from '../src/store/appStore';
import { useRidersStore } from '../src/store/ridersStore';
import { useRidesStore } from '../src/store/ridesStore';
import { useRouteStore } from '@routing/client/routeStore';
import { ThemeContext, buildTheme } from '../src/theme/ThemeProvider';
import { THEMES } from '../src/theme/palettes';
import { verifiedLocationFromJson } from '../src/models/verifiedLocation';

const ORIGIN = { lat: 18.52, lng: 73.85 };
const north = (m: number) => ({ lat: ORIGIN.lat + m / 111195, lng: ORIGIN.lng });
const hlcNow = () => `${Date.now()}:0`;

function fix(id: string, at: { lat: number; lng: number }, speedMps = 10) {
  return verifiedLocationFromJson({
    rider_id: id, group_id: 'g1', timestamp_hlc: hlcNow(), lat: at.lat, lng: at.lng,
    speed_mps: speedMps, heading_deg: 0, spoof_flag: false, nis_score: 1, accuracy_m: 5,
  });
}
const setOwn = (at: { lat: number; lng: number }, speedMps = 10) =>
  act(() => useRouteStore.getState().setLastValidLocation(fix('me', at, speedMps)));
const setRider = (id: string, at: { lat: number; lng: number }) =>
  act(() => useRidersStore.getState().upsertRider({ ...fix(id, at), spoof_flag: false }));

const mounted: ReactTestRenderer[] = [];
function mount(palette = THEMES.demo.dark, roadScheme?: 'light' | 'dark') {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <ThemeContext.Provider value={buildTheme('demo', palette, roadScheme)}>
        <MapScreen navigation={{ goBack: jest.fn(), navigate: jest.fn() }} />
      </ThemeContext.Provider>,
    );
  });
  mounted.push(tree);
  return tree;
}
/** The own marker is a map layer (A3): read its ShapeSource geometry. */
const ownMarker = (t: ReactTestRenderer) => {
  const src = t.root.findAll((n) => n.props.id === 'own-avatar-source')[0];
  return (src?.props.shape as { features?: Array<{ geometry?: { coordinates?: number[] } }> } | undefined)?.features?.[0]?.geometry
    ?.coordinates ?? null;
};
/** The rider strip entry for a rider, and its gap text (B3.2 replaced the old avatar label). */
const stripEntry = (t: ReactTestRenderer, id: string) => t.root.findAll((n) => n.props.testID === `rider-strip-${id}`)[0];
const stripGap = (t: ReactTestRenderer, id: string) => {
  const e = stripEntry(t, id);
  if (!e) return null;
  const texts = e
    .findAll((n) => typeof n.type === 'string' && n.props.children != null)
    .map((n) => [n.props.children].flat().join(''));
  return texts.find((x) => /^\d+(\.\d)? (m|km)$/.test(x)) ?? null;
};
const plate = (t: ReactTestRenderer) =>
  t.root.findAll((n) => n.props.testID === 'status-plate' && typeof n.type === 'string')[0];

describe('live ride screen', () => {
  beforeEach(() => {
    useAppStore.setState({ userId: 'me', groupId: 'g1' });
    useRouteStore.setState({ route: null, lastValidLocation: null, currentLocation: null, isLoading: false });
    useRidersStore.setState({ riders: new Map(), connected: true });
    useRidesStore.setState({ rides: [] });
  });
  afterEach(() => {
    mounted.splice(0).forEach((t) => act(() => t.unmount()));
  });

  it('no own fix: no marker, no strip', () => {
    const t = mount();
    expect(ownMarker(t)).toBeNull();
    expect(t.root.findAll((n) => n.props.testID === 'rider-strip')).toHaveLength(0);
  });

  it('own fix but nobody else live: the marker shows and there is no strip', () => {
    setOwn(ORIGIN);
    const t = mount();
    expect(ownMarker(t)).toEqual([ORIGIN.lng, ORIGIN.lat]);
    expect(t.root.findAll((n) => n.props.testID === 'rider-strip')).toHaveLength(0);
  });

  it('the strip shows each rider\'s gap and updates it live', () => {
    setOwn(ORIGIN);
    setRider('a', north(300));
    setRider('b', north(900));
    const t = mount();
    expect(stripGap(t, 'a')).toBe('300 m');

    // the rider moves 200 m towards them -> gap follows, without a remount
    setOwn(north(200));
    expect(stripGap(t, 'a')).toBe('100 m');

    // a closer rider appears
    setRider('c', north(240));
    expect(stripGap(t, 'c')).toBe('40 m');

    // beyond a kilometre it switches to km
    setOwn(north(-2000));
    expect(stripGap(t, 'a')).toMatch(/^2\.\d km$/);
  });

  it('the marker sits on the own fix and the strip lists the other rider', () => {
    setOwn(north(50));
    setRider('a', north(250));
    const t = mount();
    expect(ownMarker(t)).toEqual([ORIGIN.lng, north(50).lat]);
    expect(stripGap(t, 'a')).toBe('200 m');
  });

  it('keeps every ride member in the strip when pins overlap or a fix has not arrived', () => {
    const memberIds = ['me', ...Array.from({ length: 10 }, (_, i) => `rider-${i}`)];
    useRidesStore.setState({ rides: [{ id: 'g1', member_ids: memberIds }] as any });
    setOwn(ORIGIN);
    setRider('rider-0', ORIGIN);
    setRider('rider-1', ORIGIN);
    act(() => useRidersStore.getState().upsertRider({ ...fix('old-ride-rider', ORIGIN), group_id: 'previous' }));
    const t = mount();
    expect(stripGap(t, 'rider-0')).toBe('0 m');
    expect(stripGap(t, 'rider-1')).toBe('0 m');
    expect(stripEntry(t, 'rider-9').props.accessibilityLabel).toContain('Waiting');
    expect(stripEntry(t, 'old-ride-rider')).toBeUndefined();
  });

  it('ignores stale and unverified riders in the strip', () => {
    setOwn(ORIGIN);
    act(() => useRidersStore.getState().upsertRider({ ...fix('stale', north(20)), timestamp_hlc: `${Date.now() - 60000}:0` }));
    act(() => useRidersStore.getState().upsertRider({ ...fix('spoof', north(30)), spoof_flag: true }));
    setRider('real', north(500));
    const t = mount();
    expect(stripGap(t, 'real')).toBe('500 m');
    expect(stripEntry(t, 'stale')).toBeUndefined();
    expect(stripEntry(t, 'spoof')).toBeUndefined();
  });

  it('the strip gap text is small and never says ahead/behind', () => {
    setOwn(ORIGIN);
    setRider('a', north(100));
    const t = mount();
    const entry = stripEntry(t, 'a');
    const gapText = entry.findAll((n) => typeof n.type === 'string' && n.props.children === '100 m')[0];
    expect(StyleSheet.flatten(gapText.props.style).fontSize).toBeLessThanOrEqual(11);
    expect(t.root.findAll((x) => /ahead|behind/i.test(String(x.props.accessibilityLabel ?? '')))).toHaveLength(0);
  });

  it('status plate follows real state: solo, together, gap', () => {
    setOwn(ORIGIN);
    const t = mount();
    expect(plate(t).props.accessibilityLabel).toMatch(/^RIDING SOLO|^Riding solo/i);
    setRider('a', north(200));
    expect(plate(t).props.accessibilityLabel).toMatch(/all together/i);
    setRider('b', north(2000));
    expect(plate(t).props.accessibilityLabel).toMatch(/gap/i);
  });

  it('speed, ETA and distance show real values or dashes — never invented', () => {
    const t = mount();
    const text = (id: string) => [t.root.findAll((n) => n.props.testID === id && typeof n.type === 'string')[0].props.children].flat().join('');
    expect(text('speed-value')).toBe('--');
    expect(text('eta-value')).toBe('--:--');
    setOwn(ORIGIN, 12.5); // 45 km/h
    expect(text('speed-value')).toBe('45');
    act(() => useRouteStore.setState({ route: { route_id: 'r', path_points: [[18.5, 73.8], [18.6, 73.9]], distance_km: 84.2, eta_minutes: 125, safety_score: 0.9, recalculated_at_hlc: '0:0' } as any }));
    setOwn({ lat: 18.5, lng: 73.8 }, 12.5); // at the route start: the ~15.3 km path remains, not the 84.2 total
    expect(text('eta-value')).toMatch(/^(1[0-2]|0?[1-9]):\d\d (AM|PM)$/);
    expect(text('remaining-value')).toContain('15');
  });

  it('colours come from the theme: road palette background in every theme', () => {
    for (const p of [THEMES.demo.light, THEMES.demo.dark, THEMES.ember.light, THEMES.ember.dark]) {
      const t = mount(p);
      const root = t.root.findAll((n) => typeof n.type === 'string' && n.props.style && StyleSheet.flatten(n.props.style).flex === 1 && StyleSheet.flatten(n.props.style).backgroundColor)[0];
      expect(StyleSheet.flatten(root.props.style).backgroundColor).toBe(p.road.bg);
      act(() => t.unmount());
      mounted.pop();
    }
  });

  it('the Road palette follows the Road theme, not the garage scheme', () => {
    // Garage light + Road night, and garage dark + Road day, for both themes.
    const cases = [
      ['demo', 'light', 'dark'], ['demo', 'dark', 'light'], ['ember', 'light', 'dark'], ['ember', 'dark', 'light'],
    ] as const;
    for (const [id, garage, road] of cases) {
      let tree!: ReactTestRenderer;
      act(() => {
        tree = create(
          <ThemeContext.Provider value={buildTheme(id, THEMES[id][garage], road)}>
            <MapScreen navigation={{ goBack: jest.fn(), navigate: jest.fn() }} />
          </ThemeContext.Provider>,
        );
      });
      const root = tree.root.findAll((n) => typeof n.type === 'string' && n.props.style && StyleSheet.flatten(n.props.style).flex === 1 && StyleSheet.flatten(n.props.style).backgroundColor)[0];
      expect(StyleSheet.flatten(root.props.style).backgroundColor).toBe(THEMES[id][road].road.bg);
      act(() => tree.unmount());
    }
  });
});
