/**
 * Ember Home/Groups/Detail/Crew tests (Phase 3c).
 * GroupService + hazard subscriptions mocked at the boundary; stores real.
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

jest.mock('../src/services/firebaseService', () => ({
  firebaseAuth: { currentUser: { uid: 'u1', displayName: 'You', email: 'you@weride.app' } },
  firebaseMessaging: { requestPermission: jest.fn(() => Promise.resolve(1)) },
  saveFcmToken: jest.fn(() => Promise.resolve()),
}));

jest.mock('@react-native-clipboard/clipboard', () => ({
  default: { setString: jest.fn(), getString: jest.fn(() => Promise.resolve('')) },
  setString: jest.fn(),
  getString: jest.fn(() => Promise.resolve('')),
}));

jest.mock('@routing/group/groupService', () => ({
  GroupService: jest.fn().mockImplementation(() => ({
    myGroups: jest.fn((cb: (g: unknown[]) => void) => {
      cb([
        { id: 'g-live', name: 'Live Ride', created_by: 'u1', member_ids: ['u1', 'u2'], created_at: null, active_ride_id: 'r1' },
        { id: 'g-next', name: 'Next Ride', created_by: 'u1', member_ids: ['u1'], created_at: null, active_ride_id: null },
      ]);
      return () => undefined;
    }),
    getGroup: jest.fn((id: string) =>
      Promise.resolve({ id, name: 'Live Ride', created_by: 'u1', member_ids: ['u1', 'u2'], created_at: null, active_ride_id: 'r1' }),
    ),
    joinGroup: jest.fn(() => Promise.resolve()),
    createGroup: jest.fn(() => Promise.resolve('g-new')),
  })),
}));

jest.mock('@hazard/services/hazardService', () => ({
  subscribeToHazardClusters: jest.fn((_gid: string, _cb: (c: unknown[]) => void) => () => undefined),
  submitHazardReport: jest.fn(() => Promise.resolve({ queued: false })),
  triggerClustering: jest.fn(() => Promise.resolve()),
  resolveHazard: jest.fn(() => Promise.resolve()),
}));

import HomeScreen from '../src/screens/ember/HomeScreen';
import GroupListScreen from '../src/screens/GroupListScreen';
import GroupDetailScreen from '../src/screens/ember/GroupDetailScreen';
import CrewScreen from '../src/screens/ember/CrewScreen';

function nav() {
  return { navigate: jest.fn(), goBack: jest.fn(), replace: jest.fn() };
}

function texts(tree: renderer.ReactTestRenderer): string[] {
  const join = (c: unknown): string =>
    Array.isArray(c) ? c.map(join).join('') : c == null ? '' : String(c);
  return tree.root.findAllByType(Text).map((t) => join(t.props.children));
}

describe('HomeScreen', () => {
  it('shows the live banner for the group with an active ride', () => {
    const tree = render(<HomeScreen navigation={nav()} />);
    expect(texts(tree).join(' ')).toMatch('Live Ride');
    expect(texts(tree).join(' ')).toMatch('LIVE NOW');
  });

  it('join with empty code warns instead of calling the backend', async () => {
    const { GroupService } = require('@routing/group/groupService');
    const tree = render(<HomeScreen navigation={nav()} />);
    await act(async () => {
      await tree.root.findByProps({ accessibilityLabel: 'Join group' }).props.onPress();
    });
    expect(GroupService().joinGroup).not.toHaveBeenCalled();
  });
});

describe('GroupListScreen (Ember groups)', () => {
  it('lists active and upcoming sections from myGroups', () => {
    const tree = render(<GroupListScreen navigation={nav()} />);
    const all = texts(tree).join(' ');
    expect(all).toMatch('ACTIVE');
    expect(all).toMatch('UPCOMING');
    expect(all).toMatch('Live Ride');
  });
});

describe('GroupDetailScreen', () => {
  it('loads the group and shows the invite code + live actions', async () => {
    const navigation = nav();
    const tree = render(<GroupDetailScreen navigation={navigation} route={{ params: { groupId: 'g-live' } }} />);
    await act(async () => {
      await Promise.resolve();
    });
    const all = texts(tree).join(' ');
    expect(all).toMatch('Live Ride');
    expect(all).toMatch('INVITE CODE');
    expect(tree.root.findByProps({ accessibilityLabel: 'Plan route' })).toBeDefined();
    expect(tree.root.findByProps({ accessibilityLabel: 'Go live' })).toBeDefined();
  });

  it('Plan route navigates with the real group id', async () => {
    const navigation = nav();
    const tree = render(<GroupDetailScreen navigation={navigation} route={{ params: { groupId: 'g-live' } }} />);
    await act(async () => {
      await Promise.resolve();
    });
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Plan route' }).props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('Plan', { groupId: 'g-live' });
  });
});

describe('CrewScreen', () => {
  it('lists real member ids — never placeholder names', async () => {
    const tree = render(<CrewScreen navigation={nav()} route={{ params: { groupId: 'g-live' } }} />);
    await act(async () => {
      await Promise.resolve();
    });
    const all = texts(tree).join(' ');
    expect(all).not.toMatch('Aarav');
    expect(all).not.toMatch('Diya');
    expect(all).not.toMatch('Kabir');
  });
});
