/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories */
/**
 * RouteOverlay — Live never shows another ride's (or no) route:
 * - seeds routeStore from the ride's saved route when nothing is loaded;
 * - recalcs against the RIDE's destination, not the plan draft's;
 * - never recalcs from a garbage fix (> 300 m error radius);
 * - drops the previous group's route on group change.
 * (RouteOverlay is mocked out in the screen-level suites, so it is covered here.)
 */
jest.mock('@maplibre/maplibre-react-native', () => {
  const m = { ShapeSource: 'ShapeSource', LineLayer: 'LineLayer', CircleLayer: 'CircleLayer', SymbolLayer: 'SymbolLayer' };
  return { __esModule: true, default: m, ...m };
});
const mockClient = { scheduleRecalculation: jest.fn(), scheduleOriginRecalcIfMoved: jest.fn() };
jest.mock('@routing/client/routingClient', () => ({ RoutingClient: jest.fn().mockImplementation(() => mockClient) }));
jest.mock('@hazard/services/hazardService', () => ({ subscribeToHazardClusters: jest.fn(() => jest.fn()) }));
jest.mock('../src/services/rideService', () => ({ subscribeMyRides: jest.fn(() => jest.fn()), routeStatsOf: jest.fn() }));

import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import RouteOverlay from '../src/screens/map/overlays/RouteOverlay';
import { useRouteStore } from '@routing/client/routeStore';
import { useRidePlanStore } from '../src/store/ridePlanStore';
import { useRidesStore } from '../src/store/ridesStore';
import { routeStatsOf } from '../src/services/rideService';
import { ThemeContext, buildTheme } from '../src/theme/ThemeProvider';
import { THEMES } from '../src/theme/palettes';

const mockedStatsOf = routeStatsOf as jest.Mock;
const SAVED = {
  distance_km: 29.7,
  eta_minutes: 52,
  safety_score: 1,
  path: [{ lat: 19.15, lng: 72.83 }, { lat: 19.26, lng: 72.96 }],
};
const RIDE_DEST = { label: 'Kasarvadavali', lat: 19.26, lng: 72.96 };
const DRAFT_DEST = { label: 'Lonavala', lat: 18.76, lng: 73.55 };
const rideDoc = (over: Record<string, unknown> = {}) => ({
  id: 'g1', name: 'Run', status: 'live', crew_id: null,
  ride_plan: { start: null, stops: [], destination: RIDE_DEST },
  member_ids: ['me'], start_time_ms: 1000, ...over,
});
const fix = (lat: number, lng: number, accuracy = 5) => ({
  rider_id: 'me', group_id: 'g1', timestamp_hlc: '0:0', lat, lng,
  speed_mps: 10, heading_deg: 0, spoof_flag: false, nis_score: 1, accuracy_m: accuracy,
});

const mounted: ReactTestRenderer[] = [];
function mount(groupId = 'g1') {
  let t!: ReactTestRenderer;
  act(() => {
    t = create(
      <ThemeContext.Provider value={buildTheme('demo', THEMES.demo.dark)}>
        <RouteOverlay groupId={groupId} />
      </ThemeContext.Provider>,
    );
  });
  mounted.push(t);
  return t;
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockedStatsOf.mockReturnValue(null);
  useRouteStore.setState({ route: null, lastValidLocation: null, currentLocation: null, isLoading: false, activeClusters: [], avoidHazardTypes: [] });
  useRidesStore.setState({ rides: [], loaded: true });
  useRidePlanStore.setState({ start: null, stops: [], destination: null });
});
afterEach(() => {
  mounted.splice(0).forEach((t) => act(() => t.unmount()));
  jest.useRealTimers();
});

describe('RouteOverlay live route', () => {
  it('seeds the store from the saved ride route when nothing is loaded', () => {
    mockedStatsOf.mockReturnValue(SAVED);
    useRidesStore.setState({ rides: [rideDoc() as never], loaded: true });
    mount();
    const r = useRouteStore.getState().route;
    expect(r?.route_id).toBe('g1#saved');
    expect(r?.distance_km).toBe(29.7);
    expect(r?.path_points).toEqual([[19.15, 72.83], [19.26, 72.96]]);
  });

  it('recalcs against the ride destination, not the plan draft', () => {
    useRidesStore.setState({ rides: [rideDoc() as never], loaded: true });
    useRidePlanStore.setState({ destination: DRAFT_DEST as never });
    act(() => useRouteStore.getState().setLastValidLocation(fix(19.15, 72.83) as never));
    mount();
    act(() => { jest.advanceTimersByTime(600); });
    expect(mockClient.scheduleRecalculation).toHaveBeenCalledWith(
      expect.objectContaining({ destination: expect.objectContaining({ lat: 19.26, lng: 72.96 }) }),
      { force: true }, // a new destination must not wait for the request budget
    );
    const dests = mockClient.scheduleRecalculation.mock.calls.map((c) => (c[0] as { destination: { label: string } }).destination);
    expect(dests.some((d) => d.label === 'Lonavala')).toBe(false);
  });

  it('keeps the shared saved route on join instead of replacing it with a local route', () => {
    mockedStatsOf.mockReturnValue(SAVED);
    useRidesStore.setState({ rides: [rideDoc() as never], loaded: true });
    act(() => useRouteStore.getState().setLastValidLocation(fix(19.15, 72.83) as never));
    mount();
    expect(useRouteStore.getState().route?.route_id).toBe('g1#saved');
    act(() => { useRouteStore.setState({ lastValidLocation: { ...fix(19.15, 72.83), timestamp_hlc: '1000:0' } as never }); });
    act(() => { jest.advanceTimersByTime(6000); });
    act(() => { useRouteStore.setState({ lastValidLocation: { ...fix(19.15, 72.83), timestamp_hlc: '7000:0' } as never }); });
    expect(mockClient.scheduleRecalculation).not.toHaveBeenCalled();
    expect(mockClient.scheduleOriginRecalcIfMoved).not.toHaveBeenCalled();
  });

  it('recalculates if the destination changes after joining a saved route', () => {
    mockedStatsOf.mockReturnValue(SAVED);
    useRidesStore.setState({ rides: [rideDoc() as never], loaded: true });
    act(() => useRouteStore.getState().setLastValidLocation(fix(19.15, 72.83) as never));
    mount();
    act(() => {
      useRidesStore.setState({ rides: [rideDoc({ ride_plan: { start: null, stops: [], destination: DRAFT_DEST } }) as never] });
    });
    expect(mockClient.scheduleRecalculation).toHaveBeenCalledWith(
      expect.objectContaining({ destination: expect.objectContaining({ lat: DRAFT_DEST.lat, lng: DRAFT_DEST.lng }) }),
      { force: true },
    );
  });

  it('never recalcs from a garbage fix (accuracy > 300 m)', () => {
    mockedStatsOf.mockReturnValue(SAVED);
    useRidesStore.setState({ rides: [rideDoc() as never], loaded: true });
    act(() => useRouteStore.getState().setLastValidLocation(fix(19.15, 72.83, 5000) as never));
    mount();
    act(() => { jest.advanceTimersByTime(600); });
    expect(mockClient.scheduleRecalculation).not.toHaveBeenCalled();
    expect(mockClient.scheduleOriginRecalcIfMoved).not.toHaveBeenCalled();
    // The saved route stays instead of being poisoned.
    expect(useRouteStore.getState().route?.route_id).toBe('g1#saved');
  });

  it('re-routes when the rider LEAVES the road (sustained), not on every fix', () => {
    // A drawn road along the equator; the rider is ~1 km north of it.
    const road = [[0, 0], [0, 0.01]] as number[][];
    const drawnRoute = {
      route_id: 'r1', path_points: road, distance_km: 1, eta_minutes: 5,
      safety_score: 1, recalculated_at_hlc: '1:0',
    };
    useRouteStore.setState({ lastValidLocation: fix(0.01, 0.005) as never });
    useRidesStore.setState({ rides: [rideDoc() as never], loaded: true });
    mount();
    const afterMount = mockClient.scheduleRecalculation.mock.calls.length;

    // The route arrives (the overlay drops the old one while the destination changed).
    act(() => { useRouteStore.setState({ route: drawnRoute as never }); });

    // The first off-road fix only starts the streak — nothing is requested yet.
    act(() => { useRouteStore.setState({ lastValidLocation: fix(0.0101, 0.005) as never }); });
    expect(mockClient.scheduleRecalculation.mock.calls.length).toBe(afterMount);

    // Still off the road five seconds later → re-route.
    act(() => { jest.advanceTimersByTime(6000); });
    act(() => { useRouteStore.setState({ lastValidLocation: fix(0.0102, 0.005) as never }); });
    expect(mockClient.scheduleRecalculation.mock.calls.length).toBe(afterMount + 1);

    // And it re-routes from where the rider IS, not from the old origin.
    const req = mockClient.scheduleRecalculation.mock.calls[afterMount][0] as { origin: { lat: number } };
    expect(req.origin.lat).toBeCloseTo(0.0102, 5);
  });

  it('a rider still on the road does not trigger a re-route', () => {
    const road = [[0, 0], [0, 0.01]] as number[][];
    const drawnRoute = {
      route_id: 'r1', path_points: road, distance_km: 1, eta_minutes: 5,
      safety_score: 1, recalculated_at_hlc: '1:0',
    };
    useRouteStore.setState({ lastValidLocation: fix(0, 0.005) as never });
    useRidesStore.setState({ rides: [rideDoc() as never], loaded: true });
    mount();
    const afterMount = mockClient.scheduleRecalculation.mock.calls.length;
    act(() => { useRouteStore.setState({ route: drawnRoute as never }); });
    act(() => { jest.advanceTimersByTime(9000); });
    act(() => { useRouteStore.setState({ lastValidLocation: fix(0, 0.0051) as never }); });
    expect(mockClient.scheduleRecalculation.mock.calls.length).toBe(afterMount);
  });

  it('keeps the full route visible for riders behind the viewer', () => {
    const road = [[19, 72], [19, 72.01], [19, 72.02]];
    useRouteStore.setState({ lastValidLocation: fix(19, 72.005) as never });
    useRidesStore.setState({ rides: [rideDoc() as never], loaded: true });
    const t = mount();
    act(() => { useRouteStore.setState({ route: {
      route_id: 'r', path_points: road, distance_km: 2, eta_minutes: 5,
      safety_score: 1, recalculated_at_hlc: '1:0',
    } as never }); });
    const source = t.root.findByProps({ id: 'routeSource' });
    const coordinates = source.props.shape.geometry.coordinates as number[][];
    expect(coordinates[0][0]).toBeCloseTo(72, 4);
    expect(coordinates[0][1]).toBeCloseTo(19, 6);
    expect(coordinates[1]).toEqual([72.01, 19]);
  });

  it('re-routes after a sustained detour at walking speed', () => {
    const drawnRoute = {
      route_id: 'r1', path_points: [[0, 0], [0, 0.01]], distance_km: 1, eta_minutes: 5,
      safety_score: 1, recalculated_at_hlc: '1:0',
    };
    useRouteStore.setState({ lastValidLocation: fix(0, 0.005) as never });
    useRidesStore.setState({ rides: [rideDoc() as never], loaded: true });
    mount();
    const initialCalls = mockClient.scheduleRecalculation.mock.calls.length;
    act(() => { useRouteStore.setState({ route: drawnRoute as never }); });
    const walkingFix = { ...fix(0.0005, 0.005), speed_mps: 1.0 };
    act(() => { useRouteStore.setState({ lastValidLocation: walkingFix as never }); });
    expect(mockClient.scheduleRecalculation).toHaveBeenCalledTimes(initialCalls);
    act(() => { jest.advanceTimersByTime(6000); });
    act(() => { useRouteStore.setState({ lastValidLocation: { ...walkingFix, timestamp_hlc: '6000:0' } as never }); });
    expect(mockClient.scheduleRecalculation).toHaveBeenCalledTimes(initialCalls + 1);
  });

  it('does not reroute a stationary rider solely because the fix is off-route', () => {
    const drawnRoute = {
      route_id: 'r1', path_points: [[0, 0], [0, 0.01]], distance_km: 1, eta_minutes: 5,
      safety_score: 1, recalculated_at_hlc: '1:0',
    };
    useRouteStore.setState({ lastValidLocation: fix(0, 0.005) as never });
    useRidesStore.setState({ rides: [rideDoc() as never], loaded: true });
    mount();
    const initialCalls = mockClient.scheduleRecalculation.mock.calls.length;
    act(() => { useRouteStore.setState({ route: drawnRoute as never }); });
    act(() => { useRouteStore.setState({ lastValidLocation: { ...fix(0.0005, 0.005), speed_mps: 0 } as never }); });
    act(() => { jest.advanceTimersByTime(6000); });
    act(() => { useRouteStore.setState({ lastValidLocation: { ...fix(0.0005, 0.005), speed_mps: 0, timestamp_hlc: '6000:0' } as never }); });
    expect(mockClient.scheduleRecalculation).toHaveBeenCalledTimes(initialCalls);
  });

  it('drops the previous group route on group change', () => {
    mockedStatsOf.mockReturnValue(SAVED);
    useRidesStore.setState({ rides: [rideDoc() as never], loaded: true });
    const t = mount('g1');
    expect(useRouteStore.getState().route?.route_id).toBe('g1#saved');
    // Same screen, switched ride (no remount): the old line must go.
    mockedStatsOf.mockReturnValue(null);
    act(() => {
      useRidesStore.setState({ rides: [rideDoc({ id: 'g2' }) as never], loaded: true });
    });
    act(() => {
      t.update(
        <ThemeContext.Provider value={buildTheme('demo', THEMES.demo.dark)}>
          <RouteOverlay groupId="g2" />
        </ThemeContext.Provider>,
      );
    });
    expect(useRouteStore.getState().route).toBeNull();
  });
});
