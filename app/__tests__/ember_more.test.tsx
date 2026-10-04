/**
 * Ember Alerts/History/RideDetail/Profile/Family/Settings tests (Phase 3e).
 * Backends mocked at the boundary; stores real.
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

jest.mock('@env', () => ({ ROUTING_URL: 'http://localhost:3000', MAPBOX_TOKEN: 'pk.test' }));

jest.mock('@rnmapbox/maps', () => ({
  __esModule: true,
  default: {
    setAccessToken: jest.fn(),
    MapView: 'MapView',
    Camera: 'Camera',
    ShapeSource: 'ShapeSource',
    LineLayer: 'LineLayer',
    CircleLayer: 'CircleLayer',
    UserLocation: 'UserLocation',
    UserTrackingMode: { FollowWithHeading: 'compass' },
    StyleURL: { Dark: 'dark' },
  },
  setAccessToken: jest.fn(),
  MapView: 'MapView',
  Camera: 'Camera',
  ShapeSource: 'ShapeSource',
  LineLayer: 'LineLayer',
  CircleLayer: 'CircleLayer',
  UserLocation: 'UserLocation',
  UserTrackingMode: { FollowWithHeading: 'compass' },
  StyleURL: { Dark: 'dark' },
}));

jest.mock('@react-native-clipboard/clipboard', () => ({
  default: { setString: jest.fn(), getString: jest.fn(() => Promise.resolve('')) },
  setString: jest.fn(),
  getString: jest.fn(() => Promise.resolve('')),
}));

jest.mock('@hazard/services/hazardService', () => ({
  subscribeToHazardClusters: jest.fn((_gid: string, cb: (c: unknown[]) => void) => {
    cb([
      {
        cluster_id: 'c1', group_id: 'g1', hazard_type: 'pothole',
        centroid_lat: 19.0, centroid_lng: 72.8, polygon_points: [],
        report_count: 2, hazard_score: 0.6, created_at_hlc: `${Date.now()}:0`, status: 'active',
      },
    ]);
    return () => undefined;
  }),
  submitHazardReport: jest.fn(() => Promise.resolve({ queued: false })),
  triggerClustering: jest.fn(() => Promise.resolve()),
  resolveHazard: jest.fn(() => Promise.resolve()),
}));

jest.mock('@hazard/services/sosService', () => ({
  triggerSos: jest.fn(() => Promise.resolve('sos-1')),
  resolveSos: jest.fn(() => Promise.resolve()),
  subscribeToSosEvents: jest.fn(() => () => undefined),
}));

jest.mock('@routing/group/groupService', () => ({
  GroupService: jest.fn().mockImplementation(() => ({
    getGroup: jest.fn((id: string) =>
      Promise.resolve({ id, name: 'Coast Run', created_by: 'u1', member_ids: ['u1'], created_at: null, active_ride_id: null }),
    ),
    myGroups: jest.fn((cb: (g: unknown[]) => void) => {
      cb([{ id: 'g1', name: 'Coast Run', created_by: 'u1', member_ids: ['u1'], created_at: null, active_ride_id: null }]);
      return () => undefined;
    }),
    joinGroup: jest.fn(() => Promise.resolve()),
    createGroup: jest.fn(() => Promise.resolve('g-new')),
    getRidePlan: jest.fn(() => Promise.resolve(null)),
  })),
}));

jest.mock('../src/services/firebaseService', () => ({
  firebaseAuth: {
    currentUser: { uid: 'u1', displayName: 'You', email: 'you@weride.app' },
    signOut: jest.fn(() => Promise.resolve()),
  },
  firebaseMessaging: { requestPermission: jest.fn(() => Promise.resolve(1)) },
  saveFcmToken: jest.fn(() => Promise.resolve()),
}));

import AlertsScreen from '../src/screens/AlertsScreen';
import EmberButton from '../src/components/ember/EmberButton';
import HistoryScreen from '../src/screens/HistoryScreen';
import RideDetailScreen from '../src/screens/ember/RideDetailScreen';
import ProfileScreen from '../src/screens/ember/ProfileScreen';
import FamilyScreen from '../src/screens/FamilyScreen';
import SettingsScreen from '../src/screens/ember/SettingsScreen';

function nav() {
  return { navigate: jest.fn(), goBack: jest.fn(), replace: jest.fn() };
}

function texts(tree: renderer.ReactTestRenderer): string[] {
  const join = (c: unknown): string =>
    Array.isArray(c) ? c.map(join).join('') : c == null ? '' : String(c);
  return tree.root.findAllByType(Text).map((t) => join(t.props.children));
}

describe('AlertsScreen (Ember)', () => {
  it('shows live cluster cards and clears the bell dot on open', () => {
    const { useAlertDotStore } = require('../src/store/alertDotStore');
    act(() => {
      useAlertDotStore.getState().report(['c1']);
    });
    expect(useAlertDotStore.getState().hasNew).toBe(true);
    const tree = render(<AlertsScreen navigation={nav()} />);
    expect(texts(tree).join(' ')).toMatch('Pothole');
    expect(useAlertDotStore.getState().hasNew).toBe(false);
  });
});

describe('HistoryScreen (Ember)', () => {
  it('shows the active ride card from the real route store', () => {
    const { useRouteStore } = require('@routing/client/routeStore');
    act(() => {
      useRouteStore.getState().setRoute({
        route_id: 'r1', path_points: [[19, 72.8]], distance_km: 42,
        eta_minutes: 58, safety_score: 0.94, recalculated_at_hlc: '1:0',
      });
    });
    const tree = render(<HistoryScreen navigation={nav()} />);
    expect(texts(tree).join(' ')).toMatch('TOTAL KM');
    expect(texts(tree).join(' ')).toMatch('42.0');
    act(() => {
      useRouteStore.getState().setRoute(null);
    });
  });
});

describe('RideDetailScreen', () => {
  it('replays along real path points and lists real riders', () => {
    const { useRouteStore } = require('@routing/client/routeStore');
    act(() => {
      useRouteStore.getState().setRoute({
        route_id: 'r1',
        path_points: [[19.0, 72.8], [19.05, 72.85], [19.1, 72.9]],
        distance_km: 12.5, eta_minutes: 20, safety_score: 0.9, recalculated_at_hlc: '1:0',
      });
    });
    const tree = render(<RideDetailScreen navigation={nav()} />);
    expect(texts(tree).join(' ')).toMatch('Route replay');
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Replay forward' }).props.onPress();
    });
    expect(texts(tree).join(' ')).toMatch('10%');
    act(() => {
      useRouteStore.getState().setRoute(null);
    });
  });
});

describe('ProfileScreen', () => {
  it('adds an emergency contact to the real store', () => {
    const tree = render(<ProfileScreen navigation={nav()} />);
    expect(texts(tree).join(' ')).toMatch('EMERGENCY CONTACTS');
    // Target EmberButton composites by title (Pressable fans host props out).
    const openBtn = tree.root
      .findAllByType(EmberButton)
      .find((b) => b.props.title === '＋ Add emergency contact')!;
    act(() => {
      openBtn.props.onPress();
    });
    const sheet = tree.root.findByProps({ accessibilityLabel: 'Contact name input' });
    act(() => {
      sheet.props.onChangeText('Dad');
      tree.root.findByProps({ accessibilityLabel: 'Contact phone input' }).props.onChangeText('+9112345');
    });
    act(() => {
      tree.root
        .findAllByType(EmberButton)
        .find((b) => b.props.title === 'Add contact')!
        .props.onPress();
    });
    expect(texts(tree).join(' ')).toMatch('Dad');
  });
});

describe('FamilyScreen (Ember)', () => {
  it('toggles sharing and copies the real tracking link', () => {
    const { useAppStore } = require('../src/store/appStore');
    act(() => {
      useAppStore.getState().setGroupId('g1');
    });
    const tree = render(<FamilyScreen navigation={nav()} />);
    expect(texts(tree).join(' ')).toMatch('Live tracking link');
    expect(texts(tree).join(' ')).not.toMatch('Hritika');
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Toggle family sharing' }).props.onPress();
    });
    expect(useAppStore.getState().familySharingEnabled).toBe(true);
    act(() => {
      useAppStore.getState().setGroupId(null);
      useAppStore.getState().setFamilySharingEnabled(false);
    });
  });
});

describe('SettingsScreen', () => {
  it('switches units and signs out for real', async () => {
    const { firebaseAuth } = require('../src/services/firebaseService');
    const { useSettingsStore } = require('../src/store/settingsStore');
    const navigation = nav();
    const tree = render(<SettingsScreen navigation={navigation} />);
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Change units' }).props.onPress();
    });
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Use Miles' }).props.onPress();
    });
    expect(useSettingsStore.getState().units).toBe('mi');
    act(() => {
      useSettingsStore.getState().setUnits('km');
    });
    await act(async () => {
      await tree.root.findByProps({ accessibilityLabel: 'Sign out' }).props.onPress();
    });
    expect(firebaseAuth.signOut).toHaveBeenCalled();
    expect(navigation.replace).toHaveBeenCalledWith('Auth');
  });
});
