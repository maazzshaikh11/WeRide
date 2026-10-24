/**
 * Unique display names and ride invitations.
 *
 * A name belongs to one rider: the claim lives in its own collection and the
 * Firestore rules refuse a second claim. The rider who was invited by name has
 * to accept the request before they are in the ride.
 */
const mockGet = jest.fn();
const mockSet = jest.fn().mockResolvedValue(undefined);
const mockDelete = jest.fn().mockResolvedValue(undefined);
const mockUserGet = jest.fn();
const mockDocGet = jest.fn((path: string) => ({
  // users/{uid} is the profile, usernames/{key} is the name claim
  get: () => (String(path).startsWith('users/') ? mockUserGet() : mockGet()),
  set: mockDocSet,
  delete: mockDelete,
  update: mockDocUpdate,
}));
const mockDocSet = jest.fn().mockResolvedValue(undefined);
const mockDocUpdate = jest.fn().mockResolvedValue(undefined);
const mockCollection = jest.fn((_path: string) => ({ doc: mockDocGet }));
const mockBatchSet = jest.fn();
const mockBatchCommit = jest.fn().mockResolvedValue(undefined);
const mockWhere = jest.fn(() => ({ onSnapshot: jest.fn() }));

jest.mock('@react-native-firebase/firestore', () => {
  const firestore: any = jest.fn(() => ({
    collection: (path: string) => mockCollection(path),
    doc: (path: string) => mockDocGet(path),
    batch: () => ({ set: mockBatchSet, commit: mockBatchCommit }),
    FieldValue: { arrayUnion: jest.fn((...a: unknown[]) => ({ union: a })) },
  }));
  firestore.FieldValue = { arrayUnion: jest.fn((...a: unknown[]) => ({ union: a })) };
  return { __esModule: true, default: firestore };
});

import {
  claimUsername,
  findByUsername,
  releaseUsername,
  saveProfile,
  UsernameTakenError,
  usernameKey,
} from '../src/services/userService';
import { sendRideRequests, respondToRequest } from '../src/services/rideRequestService';

describe('usernameKey', () => {
  it('is comparable: case, spaces and punctuation do not make a new name', () => {
    expect(usernameKey('MUAZ')).toBe('muaz');
    expect(usernameKey('  Muaz  ')).toBe('muaz');
    expect(usernameKey('Maaz Khan')).toBe('maaz_khan');
    expect(usernameKey('Maaz/Khan')).toBe('maaz_khan');
  });
  it('a name with nothing usable in it has no key', () => {
    expect(usernameKey('   ')).toBe('');
    expect(usernameKey('!!!')).toBe('');
  });
});

describe('claiming a name', () => {
  beforeEach(() => {
    mockGet.mockReset();
    mockUserGet.mockReset();
    mockUserGet.mockResolvedValue({ exists: false });
    mockSet.mockClear();
    mockDelete.mockClear();
    mockDocSet.mockClear();
  });

  it('claims a free name for the rider', async () => {
    mockGet.mockResolvedValue({ exists: false });
    await expect(claimUsername('u1', 'MUAZ')).resolves.toBeUndefined();
    expect(mockDocSet).toHaveBeenCalledWith({ uid: 'u1', name: 'MUAZ', created_ms: expect.any(Number) });
  });

  it('refuses a name another rider already holds', async () => {
    mockGet.mockResolvedValue({ exists: true, data: () => ({ uid: 'other', name: 'MUAZ' }) });
    await expect(claimUsername('u1', 'MUAZ')).rejects.toBeInstanceOf(UsernameTakenError);
    expect(mockDocSet).not.toHaveBeenCalled();
  });

  it('re-claiming your own name is fine', async () => {
    mockGet.mockResolvedValue({ exists: true, data: () => ({ uid: 'u1', name: 'MUAZ' }) });
    await expect(claimUsername('u1', 'MUAZ')).resolves.toBeUndefined();
  });

  it('a claim that loses the race is reported as taken', async () => {
    mockGet.mockResolvedValue({ exists: false });
    mockDocSet.mockRejectedValueOnce(new Error('permission-denied'));
    await expect(claimUsername('u1', 'MUAZ')).rejects.toBeInstanceOf(UsernameTakenError);
  });

  it('a rename frees the old name', async () => {
    mockGet.mockResolvedValue({ exists: true, data: () => ({ uid: 'u1', name: 'Old Name' }) });
    await releaseUsername('u1', 'Old Name');
    expect(mockDelete).toHaveBeenCalled();
  });

  it('it never frees a name somebody else holds', async () => {
    mockGet.mockResolvedValue({ exists: true, data: () => ({ uid: 'other', name: 'Old Name' }) });
    await releaseUsername('u1', 'Old Name');
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('saving the profile claims the name first', async () => {
    mockGet.mockResolvedValue({ exists: false });
    await saveProfile('u1', { name: 'MUAZ', bike: 'Duke', style: 'Steady' });
    expect(mockDocSet).toHaveBeenCalled();
  });

  it('saving the profile with a taken name does not write the profile', async () => {
    mockGet.mockResolvedValue({ exists: true, data: () => ({ uid: 'other', name: 'MUAZ' }) });
    await expect(saveProfile('u1', { name: 'MUAZ', bike: 'Duke', style: 'Steady' })).rejects.toBeInstanceOf(UsernameTakenError);
    expect(mockDocSet).not.toHaveBeenCalled();
  });
});

describe('finding a rider by name', () => {
  beforeEach(() => {
    mockGet.mockReset();
    mockUserGet.mockReset();
    mockUserGet.mockResolvedValue({ exists: false });
  });

  it('finds the rider who holds the name', async () => {
    mockGet.mockResolvedValue({ exists: true, data: () => ({ uid: 'u2', name: 'Muaz Khan' }) });
    await expect(findByUsername('muaz khan')).resolves.toEqual({ uid: 'u2', name: 'Muaz Khan' });
  });

  it('nobody has that name', async () => {
    mockGet.mockResolvedValue({ exists: false });
    await expect(findByUsername('Nobody')).resolves.toBeNull();
  });
});

describe('ride requests', () => {
  beforeEach(() => {
    mockBatchSet.mockClear();
    mockBatchCommit.mockClear();
    mockDocUpdate.mockClear();
    mockDocGet.mockClear();
  });

  it('the leader sends one request per invited rider', async () => {
    await sendRideRequests('r1', [{ uid: 'u2', name: 'Muaz' }], 'u1', 'Arjun', 'The Walk Run');
    expect(mockBatchSet).toHaveBeenCalledTimes(1);
    expect(mockBatchSet.mock.calls[0][1]).toMatchObject({
      ride_id: 'r1', invitee: 'u2', from_uid: 'u1', ride_name: 'The Walk Run', state: 'pending',
    });
    expect(mockBatchCommit).toHaveBeenCalled();
  });

  it('accepting a request approves it and joins the ride', async () => {
    await respondToRequest(
      { id: 'r1_u2', ride_id: 'r1', invitee: 'u2', from_uid: 'u1', from_name: 'Arjun', ride_name: 'The Walk Run', state: 'pending', created_ms: 1 },
      true,
    );
    expect(mockDocUpdate).toHaveBeenCalledWith({ state: 'approved' });
    expect(mockDocGet).toHaveBeenCalledWith('groups/r1');
  });

  it('declining a request does not join the ride', async () => {
    await respondToRequest(
      { id: 'r1_u2', ride_id: 'r1', invitee: 'u2', from_uid: 'u1', from_name: 'Arjun', ride_name: 'The Walk Run', state: 'pending', created_ms: 1 },
      false,
    );
    expect(mockDocUpdate).toHaveBeenCalledWith({ state: 'declined' });
    expect(mockDocGet).not.toHaveBeenCalledWith('groups/r1');
  });
});
