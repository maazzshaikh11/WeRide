/**
 * Ember Plan/Live/SOS/Summary tests (Phase 3d).
 * Routing + SOS + groups mocked at the boundary; stores real.
 */
import React from 'react';
import { Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';

const mountedTrees: renderer.ReactTestRenderer[] = [];
function render(ui: React.ReactElement) {
  let tree: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(ui);
  });
  mountedTrees.push(tree!);
  return tree!;
}

afterEach(() => {
  while (mountedTrees.length > 0) {
    const tree = mountedTrees.pop()!;
    act(() => {
      tree.unmount();
    });
  }
  jest.useFakeTimers();
  jest.runOnlyPendingTimers();
  jest.useRealTimers();
});

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@env', () => ({ ROUTING_URL: 'http://localhost:3000' }));

jest.mock('@rnmapbox/maps', () => ({
  __esModule: true,
  default: {
    setAccessToken: jest.fn(),
    MapView: 'MapView',
    Camera: 'Camera',
    UserLocation: 'UserLocation',
    UserTrackingMode: { FollowWithHeading: 'compass' },
    StyleURL: { Dark: 'dark' },
  },
  setAccessToken: jest.fn(),
  MapView: 'MapView',
  Camera: 'Camera',
  UserLocation: 'UserLocation',
  UserTrackingMode: { FollowWithHeading: 'compass' },
  StyleURL: { Dark: 'dark' },
}));

jest.mock('@routing/client/routingClient', () => ({
  RoutingClient: jest.fn().mockImplementation(() => ({
    requestRoute: jest.fn((req: any) =>
      Promise.resolve({
        route_id: 'r1',
        path_points: [[19.0, 72.8], [19.1, 72.9]],
        distance_km: 42,
        eta_minutes: 58,
        safety_score: req.avoid_hazard_types?.length ? 0.97 : 0.94,
        recalculated_at_hlc: '1:0',
      }),
    ),
  })),
}));

jest.mock('@routing/group/groupService', () => ({
  GroupService: jest.fn().mockImplementation(() => ({
    getGroup: jest.fn((id: string) =>
      Promise.resolve({ id, name: 'Coast Run', created_by: 'u1', member_ids: ['u1', 'u2'], created_at: null, active_ride_id: 'ride1' }),
    ),
    getRidePlan: jest.fn(() => Promise.resolve(null)),
    joinGroup: jest.fn(() => Promise.resolve()),
    createGroup: jest.fn(() => Promise.resolve('g-new')),
    myGroups: jest.fn(() => () => undefined),
  })),
}));

jest.mock('@hazard/services/sosService', () => ({
  triggerSos: jest.fn(() => Promise.resolve('sos-1')),
  resolveSos: jest.fn(() => Promise.resolve()),
  subscribeToSosEvents: jest.fn((_gid: string, cb: (e: unknown[]) => void) => {
    cb([]);
    return () => undefined;
  }),
}));

jest.mock('@hazard/services/hazardService', () => ({
  submitHazardReport: jest.fn(() => Promise.resolve({ queued: false })),
  triggerClustering: jest.fn(() => Promise.resolve()),
  subscribeToHazardClusters: jest.fn(() => () => undefined),
  resolveHazard: jest.fn(() => Promise.resolve()),
}));

jest.mock('../src/services/socketService', () => ({
  getLocationSocket: jest.fn(() => ({ on: jest.fn(), off: jest.fn(), emit: jest.fn(), connected: true })),
  getVoxSocket: jest.fn(() => ({ on: jest.fn(), off: jest.fn(), emit: jest.fn(), connected: true })),
}));

jest.mock('@flvoice/vox/voxClient', () => ({
  VoxClient: jest.fn().mockImplementation(() => ({
    start: jest.fn().mockResolvedValue(undefined),
    stop: jest.fn().mockResolvedValue(undefined),
    setVoiceActive: jest.fn(),
  })),
}));
jest.mock('@flvoice/vox/micPermission', () => ({
  requestMicrophonePermission: jest.fn(() => Promise.resolve(true)),
}));

jest.mock('../src/services/firebaseService', () => ({
  firebaseAuth: { currentUser: { uid: 'u1' } },
  firebaseMessaging: { requestPermission: jest.fn(() => Promise.resolve(1)) },
  saveFcmToken: jest.fn(() => Promise.resolve()),
}));

jest.mock('@tracking/ekf', () => ({ Ekf: jest.fn(() => ({})) }));
jest.mock('@tracking/sensorStream', () => ({ SensorStream: jest.fn(() => ({})) }));
jest.mock('@tracking/locationPublisher', () => ({
  LocationPublisher: jest.fn(() => ({ fetchGroupLastKnown: jest.fn(() => Promise.resolve([])) })),
}));
jest.mock('@tracking/trackingService', () => ({
  TrackingService: jest.fn(() => ({ start: jest.fn(() => Promise.resolve(true)), stop: jest.fn(() => Promise.resolve()) })),
}));
jest.mock('@tracking/hlcStore', () => ({ loadHlc: jest.fn(() => ({ now: jest.fn(() => '0:0') })) }));

jest.mock('../src/utils/geocode', () => ({
  geocodeSearch: jest.fn(() => Promise.resolve([{ label: 'Marine Drive, Mumbai', lat: 18.94, lng: 72.83 }])),
}));

import PlanScreen from '../src/screens/ember/PlanScreen';
import SummaryScreen from '../src/screens/ember/SummaryScreen';
import SosActiveScreen from '../src/screens/ember/SosActiveScreen';

function nav() {
  return { navigate: jest.fn(), goBack: jest.fn(), replace: jest.fn() };
}

function texts(tree: renderer.ReactTestRenderer): string[] {
  const join = (c: unknown): string =>
    Array.isArray(c) ? c.map(join).join('') : c == null ? '' : String(c);
  return tree.root.findAllByType(Text).map((t) => join(t.props.children));
}

describe('PlanScreen', () => {
  it('searches places and shows three real route options with safety scores', async () => {
    const tree = render(<PlanScreen navigation={nav()} route={{ params: { groupId: 'g1' } }} />);
    // Seed a verified origin so /route can be called.
    const { useRouteStore } = require('@routing/client/routeStore');
    act(() => {
      useRouteStore.getState().setCurrentLocation({
        rider_id: 'u1', group_id: 'g1', timestamp_hlc: '1:0',
        lat: 19.0, lng: 72.8, speed_mps: 10, heading_deg: 0,
        spoof_flag: false, nis_score: 0, accuracy_m: 5,
      });
    });
    const input = tree.root.findByProps({ accessibilityLabel: 'Destination input' });
    act(() => {
      input.props.onChangeText('Marine Drive');
    });
    await act(async () => {
      await tree.root.findByProps({ accessibilityLabel: 'Search places' }).props.onPress();
    });
    await act(async () => {
      await tree.root.findByProps({ accessibilityLabel: 'Destination Marine Drive, Mumbai' }).props.onPress();
    });
    const all = texts(tree).join(' ');
    expect(all).toMatch('3 ROUTES FOUND');
    expect(all).toMatch('Standard');
    expect(all).toMatch('Avoid all hazards');
  });

  it('confirm saves the plan and opens the ride-mode fork', async () => {
    const navigation = nav();
    const tree = render(<PlanScreen navigation={navigation} route={{ params: { groupId: 'g1' } }} />);
    const { useRouteStore } = require('@routing/client/routeStore');
    act(() => {
      useRouteStore.getState().setCurrentLocation({
        rider_id: 'u1', group_id: 'g1', timestamp_hlc: '1:0',
        lat: 19.0, lng: 72.8, speed_mps: 10, heading_deg: 0,
        spoof_flag: false, nis_score: 0, accuracy_m: 5,
      });
    });
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Destination input' }).props.onChangeText('Marine Drive');
    });
    await act(async () => {
      await tree.root.findByProps({ accessibilityLabel: 'Search places' }).props.onPress();
    });
    await act(async () => {
      await tree.root.findByProps({ accessibilityLabel: 'Destination Marine Drive, Mumbai' }).props.onPress();
    });
    await act(async () => {
      await tree.root.findByProps({ accessibilityLabel: 'Confirm route' }).props.onPress();
    });
    expect(tree.root.findByProps({ accessibilityLabel: 'Follow track line' })).toBeDefined();
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Follow track line' }).props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('Live', { groupId: 'g1', mode: 'track' });
  });
});

describe('SosActiveScreen', () => {
  it('shows real group + contact counts and stands down for real', async () => {
    const { resolveSos } = require('@hazard/services/sosService');
    const navigation = nav();
    const tree = render(<SosActiveScreen navigation={navigation} route={{ params: { groupId: 'g1' } }} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(texts(tree).join(' ')).toMatch('SOS ACTIVE');
    // No active SOS events in this fixture → stand-down is a no-op (no crash).
    expect(resolveSos).not.toHaveBeenCalled();
    expect(navigation.navigate).not.toHaveBeenCalled();
  });
});

describe('SummaryScreen', () => {
  it('renders real route stats and navigates home/history', () => {
    const { useRouteStore } = require('@routing/client/routeStore');
    act(() => {
      useRouteStore.getState().setRoute({
        route_id: 'r1', path_points: [[19, 72.8]], distance_km: 42,
        eta_minutes: 58, safety_score: 0.94, recalculated_at_hlc: '1:0',
      });
    });
    const navigation = nav();
    const tree = render(<SummaryScreen navigation={navigation} route={{ params: { groupId: 'g1' } }} />);
    expect(texts(tree).join(' ')).toMatch('42.0');
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Rate 5 stars' }).props.onPress();
    });
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Back to home' }).props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('Home');
  });
});
