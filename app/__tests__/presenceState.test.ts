/**
 * The presence heartbeat refreshes the state this phone last wrote (riding /
 * stopped / arrived) instead of always saying "riding" — otherwise a rider who
 * is stopped, or has the app in the background, shows a wrong state on the
 * crew's roster.
 */
const mockSet = jest.fn().mockResolvedValue(undefined);
jest.mock('@react-native-firebase/firestore', () => {
  const firestore: any = jest.fn(() => ({
    doc: jest.fn(() => ({ set: mockSet, get: jest.fn() })),
  }));
  return { __esModule: true, default: firestore };
});

import { lastPresenceState, setPresence } from '../src/services/rideService';

describe('lastPresenceState', () => {
  beforeEach(() => mockSet.mockClear());

  test('remembers the state this phone wrote', async () => {
    await setPresence('ride-1', 'me', 'stopped');
    expect(lastPresenceState('ride-1', 'me')).toBe('stopped');
    await setPresence('ride-1', 'me', 'riding');
    expect(lastPresenceState('ride-1', 'me')).toBe('riding');
    expect(mockSet).toHaveBeenCalledTimes(2);
  });

  test('another ride or another rider does not inherit it', async () => {
    await setPresence('ride-1', 'me', 'arrived');
    expect(lastPresenceState('ride-2', 'me')).toBeNull();
    expect(lastPresenceState('ride-1', 'someone-else')).toBeNull();
  });
});
