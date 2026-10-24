/**
 * Answering a ride invitation. Accepting is two writes (approve, then join) and the
 * request is deleted only after the join landed: a failed join must not lose the card.
 */
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories */
const mockUpdate = jest.fn().mockResolvedValue(undefined);
const mockDelete = jest.fn().mockResolvedValue(undefined);
jest.mock('@react-native-firebase/firestore', () => {
  const firestore: any = jest.fn(() => ({
    collection: jest.fn(() => ({ doc: jest.fn(() => ({ update: mockUpdate, delete: mockDelete })) })),
    doc: jest.fn(() => ({ update: mockUpdate, delete: mockDelete })),
  }));
  firestore.FieldValue = { arrayUnion: jest.fn((...a: unknown[]) => ({ union: a })) };
  return { __esModule: true, default: firestore };
});
import { respondToRequest, RideRequest } from '../src/services/rideRequestService';

const REQ: RideRequest = { id: 'r1_me', ride_id: 'r1', invitee: 'me', from_uid: 'lead', from_name: 'Lead', ride_name: 'R', state: 'pending', created_ms: 0 };

describe('responding to a ride request', () => {
  beforeEach(() => {
    mockUpdate.mockReset();
    mockUpdate.mockResolvedValue(undefined);
    mockDelete.mockReset();
    mockDelete.mockResolvedValue(undefined);
  });

  it('decline only flips the state', async () => {
    await respondToRequest(REQ, false);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockUpdate).toHaveBeenCalledWith({ state: 'declined' });
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('accept approves, joins, then deletes the request', async () => {
    await respondToRequest(REQ, true);
    expect(mockUpdate.mock.calls.map((c) => c[0])).toEqual([{ state: 'approved' }, { member_ids: { union: ['me'] } }]);
    expect(mockDelete).toHaveBeenCalledTimes(1);
  });

  it('a failed join reverts the request to pending so the card returns', async () => {
    mockUpdate.mockResolvedValueOnce(undefined); // approve
    mockUpdate.mockRejectedValueOnce(new Error('offline')); // join the ride
    await expect(respondToRequest(REQ, true)).rejects.toThrow('offline');
    expect(mockUpdate).toHaveBeenLastCalledWith({ state: 'pending' });
    expect(mockDelete).not.toHaveBeenCalled();
  });
});
