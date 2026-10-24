/**
 * A phone the lead removed from the ride (review finding 2): Firestore denies its reads and writes from that moment,
 * but the screens keep a stale ride and the tracker keeps retrying. A permission-denied subscription error tells the
 * rider and moves the phone out of the ride.
 */
const mockDeliver: ((e: unknown) => void)[] = [];
jest.mock('../src/services/rideService', () => ({
  subscribeRide: (_: string, _on: unknown, onError?: (e: unknown) => void) => { mockDeliver[0] = onError!; return () => undefined; },
  subscribeRollCall: (_: string, _on: unknown, onError?: (e: unknown) => void) => { mockDeliver[1] = onError!; return () => undefined; },
  subscribePresence: (_: string, _on: unknown, onError?: (e: unknown) => void) => { mockDeliver[2] = onError!; return () => undefined; },
}));
const mockReset = jest.fn();
jest.mock('../src/navigation/navigationRef', () => ({
  navigationRef: {
    isReady: () => true,
    getCurrentRoute: () => ({ name: 'Live', params: { groupId: 'g1' } }),
    reset: (...a: unknown[]) => mockReset(...a),
  },
  navigateRoot: jest.fn(),
  resetRoot: jest.fn(),
}));

import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { membershipLost, useRideRoom } from '../src/screens/road/parts/useRideRoom';
import { useAppStore } from '../src/store/appStore';
import { useToastStore } from '../src/store/toastStore';

function Probe(): null {
  useRideRoom('g1', 'me');
  return null;
}

const mounted: ReactTestRenderer[] = [];
const mount = (): void => {
  act(() => { mounted.push(create(<Probe />)); });
};
const toasts = () => useToastStore.getState().toasts;

beforeEach(() => {
  mockDeliver.length = 0;
  mockReset.mockClear();
  useToastStore.setState({ toasts: [] });
  useAppStore.getState().setGroupId('g1');
});

afterEach(() => {
  mounted.splice(0).forEach((t) => act(() => t.unmount()));
});

describe('membershipLost (pure)', () => {
  test('a Firestore permission-denied code or message means the rider was removed', () => {
    expect(membershipLost({ code: 'firestore/permission-denied' })).toBe(true);
    expect(membershipLost(new Error('Missing or insufficient permissions: permission-denied'))).toBe(true);
  });
  test('a network error is not a removal', () => {
    expect(membershipLost({ code: 'unavailable' })).toBe(false);
    expect(membershipLost(null)).toBe(false);
  });
});

describe('a removed rider is told and leaves the road', () => {
  it('all three subscriptions hand their failures to the same handler', () => {
    mount();
    expect(mockDeliver).toHaveLength(3);
    expect(mockDeliver.every((d) => typeof d === 'function')).toBe(true);
  });

  it('a network error keeps the phone in the ride', () => {
    mount();
    act(() => mockDeliver[0]({ code: 'unavailable' }));
    expect(useAppStore.getState().groupId).toBe('g1');
    expect(toasts()).toHaveLength(0);
  });

  it('a permission-denied snapshot moves the phone out of the ride, once', () => {
    mount();
    const before = toasts().length;
    act(() => mockDeliver[0]({ code: 'firestore/permission-denied' }));
    expect(useAppStore.getState().groupId).toBeNull();
    expect(toasts()).toHaveLength(before + 1);
    expect(toasts()[toasts().length - 1].message).toContain('no longer in this ride');
    expect(mockReset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'GarageTabs' }] });
    act(() => mockDeliver[0]({ code: 'firestore/permission-denied' }));
    expect(toasts()).toHaveLength(before + 1);
  });
});
