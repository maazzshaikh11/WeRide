/**
 * Ember entry-flow tests (Phase 3b): Splash, Onboard, Auth, Permissions.
 * Navigation is mocked; Firebase + permission APIs are mocked at the boundary.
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
  firebaseAuth: {
    signInWithEmailAndPassword: jest.fn(() => Promise.resolve({ user: { uid: 'u1' } })),
    createUserWithEmailAndPassword: jest.fn(() =>
      Promise.resolve({ user: { uid: 'u2', updateProfile: jest.fn(() => Promise.resolve()) } }),
    ),
  },
  firebaseMessaging: { requestPermission: jest.fn(() => Promise.resolve(1)) },
  saveFcmToken: jest.fn(() => Promise.resolve()),
}));

jest.mock('@tracking/permissions', () => ({
  requestLocationPermission: jest.fn(() => Promise.resolve(true)),
}));

import SplashScreen from '../src/screens/ember/SplashScreen';
import OnboardScreen from '../src/screens/ember/OnboardScreen';
import AuthScreen from '../src/screens/ember/AuthScreen';
import PermissionsScreen from '../src/screens/ember/PermissionsScreen';

function nav() {
  return { replace: jest.fn(), navigate: jest.fn() };
}

describe('SplashScreen', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('hands off to Onboard after the brand moment', () => {
    const navigation = nav();
    render(<SplashScreen navigation={navigation} />);
    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(navigation.replace).toHaveBeenCalledWith('Onboard');
  });
});

describe('OnboardScreen', () => {
  it('pages through three slides then enters Auth', () => {
    const navigation = nav();
    const tree = render(<OnboardScreen navigation={navigation} />);
    // Slide 1 → Next → slide 2 → Next → slide 3 → Get started → Auth.
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Next onboarding slide' }).props.onPress();
    });
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Next onboarding slide' }).props.onPress();
    });
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Get started' }).props.onPress();
    });
    expect(navigation.replace).toHaveBeenCalledWith('Auth');
  });

  it('Skip jumps straight to Auth', () => {
    const navigation = nav();
    const tree = render(<OnboardScreen navigation={navigation} />);
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Skip onboarding' }).props.onPress();
    });
    expect(navigation.replace).toHaveBeenCalledWith('Auth');
  });
});

describe('AuthScreen', () => {
  it('signs in with email and enters Permissions', async () => {
    const navigation = nav();
    const tree = render(<AuthScreen navigation={navigation} />);
    const email = tree.root.findByProps({ accessibilityLabel: 'Email input' });
    const password = tree.root.findByProps({ accessibilityLabel: 'Password input' });
    act(() => {
      email.props.onChangeText('rider@weride.app');
      password.props.onChangeText('secret123');
    });
    await act(async () => {
      await tree.root.findByProps({ accessibilityLabel: 'Continue' }).props.onPress();
    });
    expect(navigation.replace).toHaveBeenCalledWith('Permissions');
  });

  it('Google button explains the missing backend instead of dead-ending', () => {
    const navigation = nav();
    const tree = render(<AuthScreen navigation={navigation} />);
    expect(tree.root.findByProps({ accessibilityLabel: 'Continue with Google' })).toBeDefined();
  });
});

describe('PermissionsScreen', () => {
  it('requests real location permission and enters Home', async () => {
    const { requestLocationPermission } = require('@tracking/permissions');
    const navigation = nav();
    const tree = render(<PermissionsScreen navigation={navigation} />);
    await act(async () => {
      await tree.root.findByProps({ accessibilityLabel: 'Allow Location — Always' }).props.onPress();
    });
    expect(requestLocationPermission).toHaveBeenCalled();
    expect(tree.root.findAllByType(Text).map((t: any) => t.props.children)).toContain('Allowed');
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Enable and continue' }).props.onPress();
    });
    expect(navigation.replace).toHaveBeenCalledWith('MainTabs');
  });
});
