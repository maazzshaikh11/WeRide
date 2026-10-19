/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories */
/**
 * RouteOverlay — Live never shows another ride's (or no) route:
 * - seeds routeStore from the ride's saved route when nothing is loaded;
 * - recalcs against the RIDE's destination, not the plan draft's;
 * - never recalcs from a garbage fix (> 300 m error radius);
 * - drops the previous group's route on group change.
 * (RouteOverlay is mocked out in the screen-level suites, so it is covered here.)
 */
jest.mock('@rnmapbox/maps', () => {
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
    mockedStatsOf.mockReturnValue(SAVED);
    useRidesStore.setState({ rides: [rideDoc() as never], loaded: true });
    useRidePlanStore.setState({ destination: DRAFT_DEST as never });
    act(() => useRouteStore.getState().setLastValidLocation(fix(19.15, 72.83) as never));
    mount();
    act(() => { jest.advanceTimersByTime(600); });
    expect(mockClient.scheduleRecalculation).toHaveBeenCalledWith(
      expect.objectContaining({ destination: expect.objectContaining({ lat: 19.26, lng: 72.96 }) }),
    );
    const dests = mockClient.scheduleRecalculation.mock.calls.map((c) => (c[0] as { destination: { label: string } }).destination);
    expect(dests.some((d) => d.label === 'Lonavala')).toBe(false);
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
