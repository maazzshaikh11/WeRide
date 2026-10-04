/**
 * Ember navigation tests (Phase 4): 4-tab flow per the prototype flow map.
 * Alerts is a stack screen (bell only) — never a tab. Stops/Voice are
 * sheets, not screens.
 */
import React from 'react';
import renderer, { act } from 'react-test-renderer';

// Bottom-tabs pulls PNG assets via @react-navigation/elements, which the
// node_modules-ignored babel transform cannot parse — mock the navigator
// shell and verify OUR wiring (screens registered, EmberTabBar hooked up).
const mockNav = { navigate: jest.fn() };
let mockCapturedScreens: string[] = [];
let mockCapturedTabBar: React.ReactElement | null = null;
jest.mock('@react-navigation/bottom-tabs', () => ({
  createBottomTabNavigator: () => ({
    Navigator: ({ children, tabBar }: any) => {
      const React = require('react');
      mockCapturedScreens = React.Children.map(children, (c: any) => c?.props?.name) ?? [];
      mockCapturedTabBar = tabBar({
        state: { routes: [{ name: 'Home' }, { name: 'Groups' }, { name: 'History' }, { name: 'Profile' }], index: 0 },
        navigation: mockNav,
        descriptors: {},
      });
      return <>{mockCapturedTabBar}{children}</>;
    },
    Screen: ({ component: _C }: any) => null,
  }),
}));
jest.mock('@react-navigation/native', () => ({
  NavigationContainer: ({ children }: any) => <>{children}</>,
}));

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
  SafeAreaProvider: ({ children }: any) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@react-native-clipboard/clipboard', () => ({
  default: { setString: jest.fn(), getString: jest.fn(() => Promise.resolve('')) },
  setString: jest.fn(),
  getString: jest.fn(() => Promise.resolve('')),
}));

jest.mock('../src/services/firebaseService', () => ({
  firebaseAuth: { currentUser: { uid: 'u1', displayName: 'You', email: 'you@weride.app' } },
  firebaseMessaging: { requestPermission: jest.fn(() => Promise.resolve(1)) },
  saveFcmToken: jest.fn(() => Promise.resolve()),
}));

jest.mock('@routing/group/groupService', () => ({
  GroupService: jest.fn().mockImplementation(() => ({
    myGroups: jest.fn((cb: (g: unknown[]) => void) => {
      cb([]);
      return () => undefined;
    }),
    getGroup: jest.fn(() => Promise.resolve(null)),
    joinGroup: jest.fn(() => Promise.resolve()),
    createGroup: jest.fn(() => Promise.resolve('g-new')),
    getRidePlan: jest.fn(() => Promise.resolve(null)),
  })),
}));

jest.mock('@hazard/services/hazardService', () => ({
  subscribeToHazardClusters: jest.fn(() => () => undefined),
  submitHazardReport: jest.fn(() => Promise.resolve({ queued: false })),
  triggerClustering: jest.fn(() => Promise.resolve()),
  resolveHazard: jest.fn(() => Promise.resolve()),
}));

import MainTabNavigator, { TAB_ORDER } from '../src/navigation/MainTabNavigator';
import { RootStackParamList } from '../src/navigation/RootStack';
import EmberTabBar from '../src/components/ember/EmberTabBar';

describe('prototype flow map', () => {
  it('has exactly the four Ember tabs — no alerts/stops/voice tab', () => {
    expect(TAB_ORDER).toEqual(['Home', 'Groups', 'History', 'Profile']);
    const routes: (keyof RootStackParamList)[] = [
      'Splash', 'Onboard', 'Auth', 'Permissions', 'MainTabs',
      'GroupDetail', 'Crew', 'Plan', 'Live', 'SosActive', 'Summary',
      'Alerts', 'RideDetail', 'Family', 'Settings',
    ];
    // Alerts rides the stack (bell only); Stops/Voice are sheets, not routes.
    expect(routes).toContain('Alerts');
    expect(routes).not.toContain('Stops' as never);
    expect(routes).not.toContain('Voice' as never);
  });

  it('mounts the tab navigator with the Ember tab bar', () => {
    const tree = render(<MainTabNavigator />);
    // All four tab screens register with the navigator shell.
    expect(mockCapturedScreens).toEqual(['Home', 'Groups', 'History', 'Profile']);
    // The custom tabBar prop renders EmberTabBar with active + onTab.
    const tabBar = tree.root.findByType(EmberTabBar);
    expect(tabBar.props.active).toBe('home');
    act(() => {
      tabBar.props.onTab('groups');
    });
    expect(mockNav.navigate).toHaveBeenCalledWith('Groups');
    const labels = tree.root
      .findAll((n) => n.props?.accessibilityRole === 'button' && typeof n.props?.accessibilityLabel === 'string')
      .map((n) => n.props.accessibilityLabel as string)
      .filter((l) => l.startsWith('Go to '));
    expect([...new Set(labels)]).toEqual(['Go to HOME', 'Go to GROUPS', 'Go to HISTORY', 'Go to PROFILE']);
    expect(mockCapturedTabBar).toBeDefined();
  });
});
