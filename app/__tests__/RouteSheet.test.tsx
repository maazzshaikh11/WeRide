/**
 * RouteSheet component tests: ETA/distance/safety come from useRouteStore
 * (spec §3.3.8) and the rider count from useRidersStore, never from props.
 * The sheet replaces the always-on bottom panel; it opens from the live screen.
 */
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Platform, Text, Vibration } from 'react-native';
import RouteSheet from '../src/components/RouteSheet';
import { EMPTY_STATE_COPY, routePanelMode } from '../src/components/routePanelState';
import { useRouteStore } from '@routing/client/routeStore';
import { useRidePlanStore } from '../src/store/ridePlanStore';
import { VerifiedLocation } from '../src/models/verifiedLocation';
import { RouteResponse } from '../src/models/routeResponse';

// Mock Linking module
jest.mock('react-native/Libraries/Linking/Linking', () => ({
  canOpenURL: jest.fn(() => Promise.resolve(true)),
  openURL: jest.fn(() => Promise.resolve()),
}));

function makeRoute(etaMinutes: number, distanceKm: number, safetyScore: number): RouteResponse {
  // Road geometry (3 points; path length matches distanceKm at ~111.2 km per
  // degree), so remaining-at-start equals the totals and it is NOT an estimate.
  const half = distanceKm / 2 / 111.2;
  return {
    route_id: 'route-1',
    path_points: [[0, 0], [0, half], [0, half * 2]],
    distance_km: distanceKm,
    eta_minutes: etaMinutes,
    safety_score: safetyScore,
    recalculated_at_hlc: '0:0',
  };
}

/** Degraded server fallback: exactly [origin, destination]. */
function makeEstimateRoute(etaMinutes: number, distanceKm: number): RouteResponse {
  const r = makeRoute(etaMinutes, distanceKm, 0.5);
  return { ...r, path_points: [r.path_points[0], r.path_points[2]] };
}

const FIX: VerifiedLocation = {
  rider_id: 'me',
  group_id: 'g1',
  timestamp_hlc: '1:0',
  lat: 0,
  lng: 0,
  speed_mps: 0,
  heading_deg: 0,
  spoof_flag: false,
  nis_score: 1,
  accuracy_m: 5,
};

/** RouteSheet, open. */
function Sheeted(props: Partial<React.ComponentProps<typeof RouteSheet>>) {
  return <RouteSheet visible onClose={jest.fn()} {...props} />;
}

// Track mounted trees so Animated timers never outlive a test.
const mounted: renderer.ReactTestRenderer[] = [];
function mount(el: React.ReactElement) {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(el);
  });
  mounted.push(tree);
  return tree;
}

function getTextContent(node: renderer.ReactTestInstance): string {
  const children = node.props.children;
  if (typeof children === 'string') return children;
  if (typeof children === 'number') return String(children);
  if (Array.isArray(children)) {
    return children
      .map((c: string | number | renderer.ReactTestInstance) =>
        typeof c === 'string' || typeof c === 'number' ? String(c) : '',
      )
      .join('');
  }
  return '';
}

/** The real pressable (findByProps would return the outer wrapper component). */
function pressableByLabel(tree: renderer.ReactTestInstance, label: string) {
  return tree.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onPressIn === 'function')[0];
}

/** The sheet is already open; kept so the flow reads the same as before. */
function expand(_tree: renderer.ReactTestInstance) {
  /* no-op */
}

function findTextNodes(
  tree: renderer.ReactTestInstance,
  predicate: (text: string) => boolean,
): renderer.ReactTestInstance[] {
  return tree.findAll(
    (node) => node.type === Text && predicate(getTextContent(node)),
  );
}

describe('RouteSheet (store-driven)', () => {
  beforeEach(() => {
    useRouteStore.getState().setRoute(makeRoute(15, 10, 0.85));
    useRouteStore.getState().setIsLoading(false);
    // At the path start: everything remains, so the stats read as totals.
    useRouteStore.getState().setLastValidLocation(FIX);
    useRidePlanStore.getState().clearPlan();
  });

  afterEach(() => {
    mounted.splice(0).forEach((t) => act(() => t.unmount()));
    jest.useFakeTimers();
    jest.runAllTimers();
    jest.useRealTimers();
  });

  test('renders collapsed stat row with ETA and distance values', () => {
    const tree = mount(<Sheeted />).root;

    const etaText = findTextNodes(tree, (t) => t.trim() === '15');
    expect(etaText.length).toBeGreaterThan(0);

    const distanceText = findTextNodes(tree, (t) => t.trim() === '10.0');
    expect(distanceText.length).toBeGreaterThan(0);
  });

  test('straight-line fallback is marked as an estimate, road routes are bare', () => {
    useRouteStore.getState().setRoute(makeEstimateRoute(15, 10));
    const est = mount(<Sheeted />).root;
    expect(findTextNodes(est, (t) => t.includes('Straight-line estimate')).length).toBeGreaterThan(0);
    expect(findTextNodes(est, (t) => t.trim() === '~15')).toHaveLength(1);
    expect(findTextNodes(est, (t) => t.trim() === '~10.0')).toHaveLength(1);

    useRouteStore.getState().setRoute(makeRoute(15, 10, 0.85));
    const road = mount(<Sheeted />).root;
    expect(findTextNodes(road, (t) => t.includes('Straight-line estimate'))).toHaveLength(0);
  });

  test('no route: shows no placeholder numbers', () => {
    useRouteStore.getState().setRoute(null);
    const tree = mount(<Sheeted />).root;

    expect(findTextNodes(tree, (t) => t.trim() === '—')).toHaveLength(0);
    expect(findTextNodes(tree, (t) => t.includes('MIN LEFT'))).toHaveLength(0);
  });

  test('empty state: "Waiting for your location" when there is no fix', () => {
    useRouteStore.getState().setRoute(null);
    useRouteStore.getState().setLastValidLocation(null);
    useRidePlanStore.getState().setDestination({ label: 'Lonavala, Maharashtra', lat: 18.75, lng: 73.4 });
    const tree = mount(<Sheeted />).root;

    expect(findTextNodes(tree, (t) => t === 'Waiting for your location')).toHaveLength(1);
    expect(findTextNodes(tree, (t) => t === 'Pick a destination')).toHaveLength(0);
  });

  test('empty state: "Pick a destination" when the ride has none', () => {
    useRouteStore.getState().setRoute(null);
    useRouteStore.getState().setLastValidLocation(FIX);
    const tree = mount(<Sheeted />).root;

    expect(findTextNodes(tree, (t) => t === 'Pick a destination')).toHaveLength(1);
    expect(findTextNodes(tree, (t) => t === 'Waiting for your location')).toHaveLength(0);
  });

  test('populated: shows ETA and distance, no empty-state copy', () => {
    useRouteStore.getState().setLastValidLocation(FIX);
    const tree = mount(<Sheeted />).root;

    expect(findTextNodes(tree, (t) => t === '15')).toHaveLength(1);
    expect(findTextNodes(tree, (t) => t === '10.0')).toHaveLength(1);
    expect(findTextNodes(tree, (t) => t === 'Waiting for your location')).toHaveLength(0);
    expect(findTextNodes(tree, (t) => t === 'Pick a destination')).toHaveLength(0);
  });

  test('riders row is always shown (this device counts as one live rider)', () => {
    useRouteStore.getState().setRoute(null);
    const tree = mount(<Sheeted />).root;
    expect(findTextNodes(tree, (t) => t.includes('rider') && t.includes('live'))).not.toHaveLength(0);
  });

  test('shows "Recalculating" state while loading', () => {
    useRouteStore.getState().setIsLoading(true);
    const tree = mount(<Sheeted />).root;

    const recalcing = findTextNodes(tree, (t) => t.includes('Recalculating'));
    expect(recalcing.length).toBeGreaterThan(0);
  });

  test('expanded view shows safety score, toggle and Google Maps button', () => {
    const tree = mount(<Sheeted avoidHazards={true} />).root;

    // Expand the panel by pressing the sheet toggle
    expand(tree);

    const safetyText = findTextNodes(tree, (t) => t.toUpperCase().includes('SAFETY SCORE'));
    expect(safetyText.length).toBeGreaterThan(0);

    const gmapsText = findTextNodes(tree, (t) => t.includes('Open in Google Maps'));
    expect(gmapsText.length).toBeGreaterThan(0);

    const toggleText = findTextNodes(tree, (t) =>
      t.includes('Avoiding hazards') || t.includes('Hazards ignored'),
    );
    expect(toggleText.length).toBeGreaterThan(0);
  });

  test('respects avoidHazards prop for toggle text', () => {
    const treeAvoiding = mount(<Sheeted avoidHazards={true} />).root;
    expand(treeAvoiding);
    const avoidingText = findTextNodes(treeAvoiding, (t) => t.includes('Avoiding hazards'));
    expect(avoidingText.length).toBeGreaterThan(0);

    const treeIgnoring = mount(<Sheeted avoidHazards={false} />).root;
    expand(treeIgnoring);
    const ignoringText = findTextNodes(treeIgnoring, (t) => t.includes('Hazards ignored'));
    expect(ignoringText.length).toBeGreaterThan(0);
  });

  test('expanded view offers Google Maps; the note now mentions in-app guidance', () => {
    const tree = mount(<Sheeted />).root;
    expand(tree);
    const tbt = findTextNodes(tree, (t) => t.includes("In-app turn-by-turn guides this route"));
    expect(tbt.length).toBeGreaterThan(0);
  });

  test('a route with turn_steps shows the real turn list (never invented)', () => {
    const withTurns: RouteResponse = {
      ...makeRoute(15, 10, 0.85),
      turn_steps: [
        { lat: 0, lng: 0.005, instruction: 'Drive south.', distance: 600, driveTime: 40, maneuverType: 'depart' },
        { lat: 0, lng: 0.01, instruction: 'Turn right onto Ghodbunder Road', distance: 800, driveTime: 100, maneuverType: 'turn', modifier: 'right', name: 'Ghodbunder Road' },
      ],
    };
    useRouteStore.getState().setRoute(withTurns);
    const tree = mount(<Sheeted />).root;
    expand(tree);
    expect(findTextNodes(tree, (t) => t.includes('TURNS')).length).toBeGreaterThan(0);
    expect(findTextNodes(tree, (t) => t.includes('Turn right onto Ghodbunder Road')).length).toBeGreaterThan(0);
    // The honest hint stays: Google Maps still offers voice step-by-step.
    expect(findTextNodes(tree, (t) => t.includes('Open in Google Maps')).length).toBeGreaterThan(0);
  });

  test('toggle and Google Maps callbacks are wired', () => {
    const onToggle = jest.fn();
    const onGmaps = jest.fn();
    const tree = mount(
      <Sheeted avoidHazards={false} onToggleAvoidHazards={onToggle} onOpenInGoogleMaps={onGmaps} />,
    ).root;

    expand(tree);

    const toggle = pressableByLabel(tree, 'Avoiding hazards: off. Tap to enable');
    const gmaps = pressableByLabel(tree, 'Open route in Google Maps');
    expect(toggle).toBeDefined();
    expect(gmaps).toBeDefined();
    act(() => toggle.props.onPress({}));
    act(() => gmaps.props.onPress({}));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onGmaps).toHaveBeenCalledTimes(1);
  });

  test('avoid-hazards toggle gives the select haptic on press', () => {
    (Platform as any).OS = 'android';
    const spy = jest.spyOn(Vibration, 'vibrate').mockImplementation(() => undefined);
    const tree = mount(<Sheeted avoidHazards={false} onToggleAvoidHazards={jest.fn()} />).root;
    expand(tree);
    spy.mockClear();
    act(() => pressableByLabel(tree, 'Avoiding hazards: off. Tap to enable').props.onPress({}));
    expect(spy).toHaveBeenCalledWith(12);
    (Platform as any).OS = 'ios';
    spy.mockRestore();
  });

  test('toggling avoid-hazards re-renders with the new state without throwing', () => {
    const t = mount(<Sheeted avoidHazards={false} />);
    expand(t.root);
    act(() => t.update(<Sheeted avoidHazards />));
    expect(findTextNodes(t.root, (x) => x.includes('Avoiding hazards')).length).toBeGreaterThan(0);
    expect(pressableByLabel(t.root, 'Avoiding hazards: on. Tap to disable')).toBeDefined();
  });

  test('numbers update in place when the route changes (pop animation keeps the row)', () => {
    useRouteStore.getState().setLastValidLocation(FIX);
    const t = mount(<Sheeted />);
    expect(findTextNodes(t.root, (x) => x === '15')).toHaveLength(1);
    act(() => {
      useRouteStore.getState().setRoute(makeRoute(22, 18.4, 0.8));
    });
    expect(findTextNodes(t.root, (x) => x === '22')).toHaveLength(1);
    expect(findTextNodes(t.root, (x) => x === '18.4')).toHaveLength(1);
    expect(findTextNodes(t.root, (x) => x === '15')).toHaveLength(0);
  });

  test('recalculating with a route keeps the numbers on screen (pulsing, not replaced)', () => {
    useRouteStore.getState().setLastValidLocation(FIX);
    useRouteStore.getState().setIsLoading(true);
    const t = mount(<Sheeted />);
    expect(findTextNodes(t.root, (x) => x.includes('Recalculating')).length).toBeGreaterThan(0);
    expect(findTextNodes(t.root, (x) => x === '15')).toHaveLength(1);
    expect(findTextNodes(t.root, (x) => x === '10.0')).toHaveLength(1);
    expect(findTextNodes(t.root, (x) => x.includes('MIN LEFT')).length).toBeGreaterThan(0);
  });

  test('recalculating with no route yet shows skeleton blocks, no numbers', () => {
    useRouteStore.getState().setRoute(null);
    useRouteStore.getState().setIsLoading(true);
    const t = mount(<Sheeted />);
    expect(findTextNodes(t.root, (x) => x.includes('Recalculating')).length).toBeGreaterThan(0);
    const skeletons = t.root.findAll((n) => n.props.accessibilityElementsHidden === true && (n.type as unknown) === 'View');
    expect(skeletons.length).toBeGreaterThanOrEqual(2);
  });

  test('the scrim and the grab handle close the sheet', () => {
    const onClose = jest.fn();
    const t = mount(<RouteSheet visible onClose={onClose} />);
    act(() => t.root.findByProps({ testID: 'sheet-scrim' }).props.onPress());
    act(() => t.root.findAllByProps({ accessibilityLabel: 'Close sheet' })[0].props.onPress());
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  test('half-height mode: drag handle and chevron affordance are rendered, tap-handle still closes', () => {
    const t = mount(<RouteSheet visible onClose={jest.fn()} />).root;
    // Sheet is used with halfHeight: the drag bar carries its own testID and a
    // chevron (up while collapsed, i.e. "drag up for the full turn list").
    // (mocked RN components show up twice in the test tree: instance + host)
    expect(t.findAllByProps({ testID: 'sheet-drag' }).length).toBeGreaterThan(0);
    expect(t.findAllByProps({ testID: 'sheet-chevron' }).length).toBeGreaterThan(0);
    const handle = t.findAllByProps({ accessibilityLabel: 'Close sheet' })[0];
    expect(handle.props.accessibilityHint).toContain('Drag up to expand');
    act(() => handle.props.onPress());
  });

  test('closed: renders nothing', () => {
    const t = mount(<RouteSheet visible={false} onClose={jest.fn()} />);
    expect(t.toJSON()).toBeNull();
  });
});

describe('routePanelMode (pure)', () => {
  const base = { hasRoute: false, isLoading: false, hasFix: true, hasDestination: true };

  test('loading wins over everything', () => {
    expect(routePanelMode({ ...base, hasRoute: true, isLoading: true })).toBe('loading');
  });

  test('a route means ready', () => {
    expect(routePanelMode({ ...base, hasRoute: true })).toBe('ready');
  });

  test('no fix -> no-fix; fix but no destination -> no-destination', () => {
    expect(routePanelMode({ ...base, hasFix: false })).toBe('no-fix');
    expect(routePanelMode({ ...base, hasDestination: false })).toBe('no-destination');
  });

  test('fix + destination but no route yet -> pending', () => {
    expect(routePanelMode(base)).toBe('pending');
  });

  test('empty-state copy is the agreed wording', () => {
    expect(EMPTY_STATE_COPY['no-fix'].title).toBe('Waiting for your location');
    expect(EMPTY_STATE_COPY['no-destination'].title).toBe('Pick a destination');
  });
});
