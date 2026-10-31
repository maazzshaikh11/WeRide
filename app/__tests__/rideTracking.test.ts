/**
 * The ride's tracking is owned by the RIDE, not by the map screen.
 *
 * When the map owned it, a rider who left the map (another tab, the screen off)
 * stopped publishing and the crew saw "no signal". So the tracking follows the
 * ride: it starts with the ride and stops with it.
 */
jest.mock('@tracking/trackingService', () => {
  const mockTrackingService = jest.fn().mockImplementation(() => ({
    start: jest.fn().mockResolvedValue(true),
    stop: jest.fn().mockResolvedValue(undefined),
  }));
  return { TrackingService: mockTrackingService };
});

jest.mock('@tracking/sensorStream', () => ({
  SensorStream: jest.fn().mockImplementation(() => ({})),
}));

jest.mock('@tracking/hlcStore', () => ({
  loadHlc: jest.fn().mockReturnValue({ now: jest.fn().mockReturnValue('0:0') }),
}));

jest.mock('@tracking/ekfStore', () => ({
  loadEkfState: jest.fn().mockReturnValue(null),
  persistEkf: jest.fn(),
}));

jest.mock('@app/services/ownLocationPublisher', () => ({
  OwnLocationPublisher: jest.fn().mockImplementation(() => ({
    fetchGroupLastKnown: jest.fn().mockResolvedValue([]),
  })),
  isUsableOwnFix: jest.fn().mockReturnValue(true),
}));

jest.mock('@app/services/socketService', () => ({
  // The ride subscribes to the crew room as soon as tracking starts, so the mock
  // needs the socket.io event API, not just emit().
  getLocationSocket: jest.fn().mockReturnValue({
    emit: jest.fn(),
    on: jest.fn(),
    off: jest.fn(),
    connect: jest.fn(),
    disconnect: jest.fn(),
    connected: false,
  }),
}));

jest.mock('@app/services/sosSms', () => ({ requestSmsPermission: jest.fn().mockResolvedValue(true) }));
jest.mock('@app/services/rideRecorder', () => ({ rideRecorder: { onOwnFix: jest.fn() } }));
jest.mock('@app/services/sosFlowService', () => ({ noteAnyFix: jest.fn() }));

import {
  __resetRideTrackingForTests,
  isRideTracking,
  startRideTracking,
  stopRideTracking,
} from '../src/services/rideTracking';

const getTrackingService = () => require('@tracking/trackingService').TrackingService;

describe('ride-scoped tracking', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    __resetRideTrackingForTests();
  });
  afterEach(() => {
    __resetRideTrackingForTests();
  });

  it('starts the tracker for the ride and keeps it running', async () => {
    await startRideTracking({ groupId: 'g1', uid: 'me' });

    expect(getTrackingService()).toHaveBeenCalledTimes(1);
    const instance = getTrackingService().mock.results[0]?.value;
    expect(instance.start).toHaveBeenCalled();
    expect(isRideTracking('g1')).toBe(true);
  });

  it('starting the same ride twice does not open a second tracker', async () => {
    await startRideTracking({ groupId: 'g1', uid: 'me' });
    await startRideTracking({ groupId: 'g1', uid: 'me' });

    expect(getTrackingService()).toHaveBeenCalledTimes(1);
  });

  it('another ride replaces the tracker (and stops the previous one)', async () => {
    await startRideTracking({ groupId: 'g1', uid: 'me' });
    const first = getTrackingService().mock.results[0]?.value;

    await startRideTracking({ groupId: 'g2', uid: 'me' });

    expect(first.stop).toHaveBeenCalled();
    expect(isRideTracking('g1')).toBe(false);
    expect(isRideTracking('g2')).toBe(true);
  });

  it('stopping releases the tracker (the ride ended)', async () => {
    await startRideTracking({ groupId: 'g1', uid: 'me' });
    const instance = getTrackingService().mock.results[0]?.value;

    stopRideTracking();

    expect(instance.stop).toHaveBeenCalled();
    expect(isRideTracking()).toBe(false);
  });
});
