/**
 * The ride's route sheet offers the other routes the server returned: while
 * riding, the switch is a guarded, 2-tap, online-only action — one stray tap
 * must not reroute the whole crew, and offline nothing may claim to have switched.
 */
import React from 'react';
import { act, create } from 'react-test-renderer';
import RouteDetailsContent from '../src/components/RouteDetailsContent';
import { useRouteStore } from '@routing/client/routeStore';
import { useAppStore } from '../src/store/appStore';
import { useToastStore } from '../src/store/toastStore';
import { useRidesStore } from '../src/store/ridesStore';
import { ThemeContext, buildTheme } from '../src/theme/ThemeProvider';
import { THEMES } from '../src/theme/palettes';

let mockSocketConnected = true;
jest.mock('../src/services/socketService', () => ({
  getLocationSocket: () => ({ connected: mockSocketConnected }),
}));
jest.mock('../src/services/sharedRoute', () => ({
  publishSharedRoute: () => mockSocketConnected ? Promise.resolve() : Promise.reject(new Error('offline')),
}));

const alt = (over: Record<string, unknown> = {}) => ({
  route_id: 'alt-1',
  path_points: [[1, 1], [2, 2]],
  distance_km: 12.4,
  eta_minutes: 18,
  safety_score: 0.9,
  hazard_count: 0,
  label: 'Alternative',
  ...over,
});

const route = (over: Record<string, unknown> = {}) => ({
  route_id: 'r1',
  path_points: [[0, 0], [1, 1]],
  distance_km: 14,
  eta_minutes: 22,
  safety_score: 0.8,
  recalculated_at_hlc: '1:0',
  alternatives: [alt({ route_id: 'r1', eta_minutes: 22, label: 'Fastest' }), alt()],
  ...over,
});

describe('the route sheet offers the other routes', () => {
  let mounted: any;
  beforeEach(() => {
    mockSocketConnected = true;
    useRouteStore.setState({ route: route() as never, isLoading: false, lastValidLocation: null });
    useAppStore.setState({ rideStartedAt: Date.now(), groupId: 'ride', userId: 'leader' });
    useRidesStore.setState({ rides: [{ id: 'ride', created_by: 'leader' }] as never });
    useToastStore.setState({ toasts: [] });
  });
  afterEach(() => {
    try {
      act(() => mounted?.unmount());
    } catch {
      /* already unmounted */
    }
  });

  const render = () => {
    act(() => {
      mounted = create(
        <ThemeContext.Provider value={buildTheme('demo', THEMES.demo.dark)}>
          <RouteDetailsContent />
        </ThemeContext.Provider>,
      );
    });
    return mounted;
  };

  it('lists the alternatives while riding', () => {
    const t = render();
    const alts = t.root.findAll((n: any) => n.props?.testID === 'route-alternatives');
    expect(alts.length).toBeGreaterThan(0);
  });

  it('while riding, switching needs two taps: the first only arms', async () => {
    const t = render();
    const buttons = t.root.findAll((n: any) => n.props?.testID === 'route-alt-1');
    expect(buttons.length).toBeGreaterThan(0);
    act(() => { buttons[0].props.onPress(); });
    // first tap arms; nothing switches yet
    expect(useRouteStore.getState().route!.route_id).toBe('r1');

    const confirmButton = t.root.findAll((n: any) => n.props?.testID === 'route-alt-1')[0];
    await act(async () => { confirmButton.props.onPress(); await Promise.resolve(); });
    const now = useRouteStore.getState().route!;
    expect(now.route_id).toBe('alt-1');
    expect(now.path_points).toEqual([[1, 1], [2, 2]]);
    expect(now.eta_minutes).toBe(18);
    expect(useToastStore.getState().toasts.some((x: any) => x.message === 'Route shared with the crew')).toBe(true);
  });

  it('offline: a route switch is refused outright (warn toast, no switch)', async () => {
    mockSocketConnected = false;
    const t = render();
    const buttons = t.root.findAll((n: any) => n.props?.testID === 'route-alt-1');
    act(() => { buttons[0].props.onPress(); });
    await act(async () => { buttons[0].props.onPress(); await Promise.resolve(); });
    expect(useRouteStore.getState().route!.route_id).toBe('r1');
    const toasts = useToastStore.getState().toasts;
    expect(toasts.some((x: any) => x.message.includes('Could not share the route'))).toBe(true);
    expect(toasts.some((x: any) => x.message === 'Route updated')).toBe(false);
  });

  it('not riding: the alternatives switcher is not offered at all', () => {
    useAppStore.setState({ rideStartedAt: null });
    const t = render();
    expect(t.root.findAll((n: any) => n.props?.testID === 'route-alternatives').length).toBe(0);
  });

  it('no alternatives, no section (nothing invented)', () => {
    useRouteStore.setState({ route: route({ alternatives: [] }) as never });
    const t = render();
    expect(t.root.findAll((n: any) => n.props?.testID === 'route-alternatives').length).toBe(0);
  });

  it('keeps every turn accessible without rendering the whole long list initially', () => {
    const turns = Array.from({ length: 35 }, (_, i) => ({ lat: 1, lng: 1, instruction: `Turn ${i}`, distance: 100, driveTime: 10, maneuverType: 'turn' }));
    useRouteStore.setState({ route: route({ turn_steps: turns }) as never });
    const t = render();
    const hasText = (value: string) => t.root.findAll((n: any) => n.props?.children === value).length > 0;
    expect(hasText('Turn 11')).toBe(true);
    expect(hasText('Turn 34')).toBe(false);
    const more = () => t.root.findAll((n: any) => n.props?.accessibilityLabel === 'Show more turn instructions' && typeof n.props?.onPress === 'function')[0];
    act(() => { more().props.onPress(); });
    act(() => { more().props.onPress(); });
    expect(hasText('Turn 34')).toBe(true);
  });
});
