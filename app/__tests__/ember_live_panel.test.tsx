/**
 * Ember live-panel tests: telemetry, per-rider ETA pills and inline
 * quick-signal chips on the Live screen (prototype v-live livepanel).
 * Real stores; sockets/services mocked at the boundary.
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

const mockEmit = jest.fn();
jest.mock('../src/services/socketService', () => ({
  getLocationSocket: jest.fn(() => ({ on: jest.fn(), off: jest.fn(), emit: mockEmit, connected: true })),
  getVoxSocket: jest.fn(() => ({ on: jest.fn(), off: jest.fn(), emit: jest.fn(), connected: true })),
}));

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

jest.mock('@tracking/ekf', () => ({ Ekf: jest.fn(() => ({})) }));
jest.mock('@tracking/sensorStream', () => ({ SensorStream: jest.fn(() => ({})) }));
jest.mock('@tracking/locationPublisher', () => ({
  LocationPublisher: jest.fn(() => ({ fetchGroupLastKnown: jest.fn(() => Promise.resolve([])) })),
}));
jest.mock('@tracking/trackingService', () => ({
  TrackingService: jest.fn(() => ({ start: jest.fn(() => Promise.resolve(true)), stop: jest.fn(() => Promise.resolve()) })),
}));
jest.mock('@tracking/hlcStore', () => ({ loadHlc: jest.fn(() => ({ now: jest.fn(() => '0:0') })) }));

jest.mock('@routing/group/groupService', () => ({
  GroupService: jest.fn().mockImplementation(() => ({
    getGroup: jest.fn((id: string) =>
      Promise.resolve({ id, name: 'Coast Run', created_by: 'u1', member_ids: ['u1', 'u2'], created_at: null, active_ride_id: 'r1' }),
    ),
    getRidePlan: jest.fn(() => Promise.resolve(null)),
  })),
}));

jest.mock('@hazard/services/sosService', () => ({
  triggerSos: jest.fn(() => Promise.resolve('sos-1')),
  resolveSos: jest.fn(() => Promise.resolve()),
  subscribeToSosEvents: jest.fn(() => () => undefined),
}));
jest.mock('@hazard/services/hazardService', () => ({
  submitHazardReport: jest.fn(() => Promise.resolve({ queued: false })),
  triggerClustering: jest.fn(() => Promise.resolve()),
  subscribeToHazardClusters: jest.fn(() => () => undefined),
  resolveHazard: jest.fn(() => Promise.resolve()),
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

jest.mock('../src/screens/map/overlays/RiderMarkerOverlay', () => {
  const React = require('react');
  return { __esModule: true, default: () => null, RiderInfoCard: () => React.createElement('View', null) };
});
jest.mock('../src/screens/map/overlays/HazardOverlay', () => ({
  __esModule: true,
  HazardOverlayMapLayer: () => null,
  HazardOverlayInfoCard: () => null,
}));
jest.mock('../src/screens/map/overlays/SosOverlay', () => ({
  __esModule: true,
  SosOverlayMapLayer: () => null,
  SosOverlayInfoCards: () => null,
}));
jest.mock('../src/screens/map/overlays/RouteOverlay', () => ({ __esModule: true, default: () => null }));
jest.mock('../src/screens/map/overlays/FlStatusOverlay', () => ({ __esModule: true, default: () => null }));

import MapScreen from '../src/screens/map/MapScreen';
import { useAppStore } from '../src/store/appStore';
import { useRidersStore } from '../src/store/ridersStore';
import { useRouteStore } from '@routing/client/routeStore';

function nav() {
  return { navigate: jest.fn(), goBack: jest.fn() };
}

function texts(tree: renderer.ReactTestRenderer): string[] {
  const join = (c: unknown): string =>
    Array.isArray(c) ? c.map(join).join('') : c == null ? '' : String(c);
  return tree.root.findAllByType(Text).map((t) => join(t.props.children));
}

function payload(rider: string, lat: number, lng: number, mps: number, hlc: string) {
  return {
    rider_id: rider, group_id: 'g1', timestamp_hlc: hlc,
    lat, lng, speed_mps: mps, heading_deg: 0,
    spoof_flag: false, nis_score: 0, accuracy_m: 5,
  };
}

describe('Live panel (prototype livepanel)', () => {
  beforeEach(() => {
    mockEmit.mockClear();
    act(() => {
      useAppStore.getState().setUserId('u1');
      useAppStore.getState().setGroupId('g1');
      useRouteStore.getState().setRoute({
        route_id: 'r1',
        path_points: [[19.0, 72.8], [19.1, 72.9]],
        distance_km: 12.5, eta_minutes: 20, safety_score: 0.9, recalculated_at_hlc: '1:0',
      });
      const riders = useRidersStore.getState();
      riders.clear();
      riders.upsertRider(payload('u1', 19.0, 72.8, 10, `${Date.now()}:0`));
      riders.upsertRider(payload('u2', 19.02, 72.82, 8, `${Date.now() - 120000}:0`));
    });
  });

  afterEach(() => {
    act(() => {
      useRidersStore.getState().clear();
      useRouteStore.getState().setRoute(null);
      useAppStore.getState().setGroupId(null);
      useAppStore.getState().setUserId(null);
    });
  });

  it('shows real speed, distance to go and ETA clock', () => {
    const tree = render(<MapScreen navigation={nav()} route={{ params: { groupId: 'g1' } }} />);
    const all = texts(tree).join(' ');
    expect(all).toMatch('36 km/h');
    expect(all).toMatch('SPEED');
    expect(all).toMatch('TO GO');
    expect(all).toMatch(/\d{1,2}:\d{2}(am|pm)/);
  });

  it('shows one ETA pill per rider from the real route ETA', () => {
    const tree = render(<MapScreen navigation={nav()} route={{ params: { groupId: 'g1' } }} />);
    const etas = texts(tree).filter((t) => /ETA \d{1,2}:\d{2} (AM|PM)/.test(t));
    expect(etas).toHaveLength(2);
  });

  it('quick-signal chips emit the real signal event', () => {
    const tree = render(<MapScreen navigation={nav()} route={{ params: { groupId: 'g1' } }} />);
    const chips = tree.root.findAllByProps({ accessibilityLabel: 'Send signal Wait for me' });
    expect(chips.length).toBeGreaterThan(0);
    act(() => {
      chips.forEach((c) => c.props.onPress());
    });
    expect(mockEmit).toHaveBeenCalledWith(
      'signal:send',
      { group_id: 'g1', rider_id: 'u1', label: 'Wait for me' },
    );
  });
});
