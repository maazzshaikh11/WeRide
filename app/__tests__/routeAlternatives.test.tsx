/**
 * The ride's route sheet offers the other routes the server returned: while
 * riding, one tap switches the line AND the turn list to that route.
 */
import React from 'react';
import { act, create } from 'react-test-renderer';
import RouteDetailsContent from '../src/components/RouteDetailsContent';
import { useRouteStore } from '@routing/client/routeStore';
import { useAppStore } from '../src/store/appStore';
import { useToastStore } from '../src/store/toastStore';
import { ThemeContext, buildTheme } from '../src/theme/ThemeProvider';
import { THEMES } from '../src/theme/palettes';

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
    useRouteStore.setState({ route: route() as never, isLoading: false, lastValidLocation: null });
    useAppStore.setState({ rideStartedAt: Date.now() });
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

  it('taking an alternative switches the line and the turn list', () => {
    const t = render();
    const buttons = t.root.findAll((n: any) => n.props?.testID === 'route-alt-1');
    expect(buttons.length).toBeGreaterThan(0);
    act(() => { buttons[0].props.onPress(); });

    const now = useRouteStore.getState().route!;
    expect(now.route_id).toBe('alt-1');
    expect(now.path_points).toEqual([[1, 1], [2, 2]]);
    expect(now.eta_minutes).toBe(18);
  });

  it('no alternatives, no section (nothing invented)', () => {
    useRouteStore.setState({ route: route({ alternatives: [] }) as never });
    const t = render();
    expect(t.root.findAll((n: any) => n.props?.testID === 'route-alternatives').length).toBe(0);
  });
});
