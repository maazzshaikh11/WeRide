/**
 * getMyPosition — the "use my current position" fix used by the plan flow.
 *
 * On device the ride's meeting point came out 300-400 m off: the helper
 * returned the live-ride store's last fix with no freshness check, and it
 * accepted an OS fix without looking at its accuracy (a cached network fix
 * can be kilometres off).
 */
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore the package ships no type declarations
import Geolocation from 'react-native-geolocation-service';
import { getMyPosition } from '../src/utils/myPosition';
import { useRouteStore } from '@routing/client/routeStore';

const mockStatus = jest.fn();
const mockRequest = jest.fn();
jest.mock('../src/services/permissionsService', () => ({
  getPermissionStatus: (...a: unknown[]) => mockStatus(...a),
  requestPermission: (...a: unknown[]) => mockRequest(...a),
}));

const getCurrentPosition = Geolocation.getCurrentPosition as unknown as jest.Mock;

function fix(accuracy: number, lat = 19.1, lng = 72.9) {
  getCurrentPosition.mockImplementation((ok: (p: unknown) => void) =>
    ok({ coords: { latitude: lat, longitude: lng, accuracy } }),
  );
}

describe('getMyPosition', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useRouteStore.setState({ lastValidLocation: null, currentLocation: null });
    mockStatus.mockResolvedValue('granted');
    mockRequest.mockResolvedValue('granted');
  });

  it('skips stale accurate samples and impossible coordinates', async () => {
    const emit = (latitude: number, age: number) => (ok: (p: unknown) => void) =>
      ok({ timestamp: Date.now() - age, coords: { latitude, longitude: 72, accuracy: 3 } });
    getCurrentPosition.mockImplementationOnce(emit(18, 20000))
      .mockImplementationOnce(emit(92, 0)).mockImplementationOnce(emit(19, 0));
    expect(await getMyPosition()).toEqual({ lat: 19, lng: 72 });
  });

  it('asks the OS first, even when the live fix is recent (the EKF can be holding)', async () => {
    useRouteStore.setState({
      lastValidLocation: {
        rider_id: 'r1',
        group_id: 'g1',
        timestamp_hlc: `${Date.now()}:0`,
        lat: 19.2,
        lng: 72.8,
        speed_mps: 0,
        heading_deg: 90,
        spoof_flag: false,
        nis_score: 1,
        accuracy_m: 8,
      },
    });
    fix(9, 19.25, 72.85);

    const pos = await getMyPosition();

    expect(pos).toEqual({ lat: 19.25, lng: 72.85 });
    expect(getCurrentPosition).toHaveBeenCalled();
  });

  it('falls back to a fresh live fix when the OS cannot answer', async () => {
    useRouteStore.setState({
      lastValidLocation: {
        rider_id: 'r1',
        group_id: 'g1',
        timestamp_hlc: `${Date.now()}:0`,
        lat: 19.2,
        lng: 72.8,
        speed_mps: 0,
        heading_deg: 90,
        spoof_flag: false,
        nis_score: 1,
        accuracy_m: 8,
      },
    });
    getCurrentPosition.mockImplementation((_ok: unknown, err: (e: unknown) => void) => err({ code: 3 }));

    const pos = await getMyPosition();

    expect(pos).toEqual({ lat: 19.2, lng: 72.8 });
  });

  it('refines a coarse first fix and keeps the most accurate sample', async () => {
    let call = 0;
    getCurrentPosition.mockImplementation((ok: (p: unknown) => void) => {
      call += 1;
      ok({ coords: { latitude: 19.0 + call * 0.01, longitude: 72.9, accuracy: call === 1 ? 80 : 12 } });
    });
    const pos = await getMyPosition();
    expect(call).toBe(2); // the 80 m fix is refined into a 12 m one
    expect(pos).toEqual({ lat: 19.02, lng: 72.9 });
  });

  it('does not use a stale live fix — it asks the platform instead', async () => {
    useRouteStore.setState({
      lastValidLocation: {
        rider_id: 'r1',
        group_id: 'g1',
        timestamp_hlc: `${Date.now() - 10 * 60 * 1000}:0`, // 10 minutes old
        lat: 19.2,
        lng: 72.8,
        speed_mps: 0,
        heading_deg: 90,
        spoof_flag: false,
        nis_score: 1,
        accuracy_m: 8,
      },
    });
    fix(8, 19.3, 72.7);

    const pos = await getMyPosition();

    expect(pos).toEqual({ lat: 19.3, lng: 72.7 });
    expect(getCurrentPosition).toHaveBeenCalled();
  });

  it('rejects a platform fix whose accuracy is hopeless', async () => {
    fix(9000, 19.4, 72.6);

    const pos = await getMyPosition();

    expect(pos).toBeNull();
  });

  it('accepts a platform fix with a usable accuracy', async () => {
    fix(12, 19.5, 72.5);

    const pos = await getMyPosition();

    expect(pos).toEqual({ lat: 19.5, lng: 72.5 });
  });

  it('tries a recent network-assisted fix when fresh GPS is unavailable', async () => {
    getCurrentPosition.mockImplementationOnce((_ok: unknown, err: (e: unknown) => void) => err({ code: 3 }));
    getCurrentPosition.mockImplementationOnce((ok: (p: unknown) => void) => ok({ coords: { latitude: 19.5, longitude: 72.5, accuracy: 15 } }));
    expect(await getMyPosition()).toEqual({ lat: 19.5, lng: 72.5 });
    expect(getCurrentPosition.mock.calls[1][2]).toMatchObject({ enableHighAccuracy: false, maximumAge: 5000 });
  });

  it('asks the OS when the location permission is missing (a rider who joined with a code)', async () => {
    mockStatus.mockResolvedValue('undetermined');
    mockRequest.mockResolvedValue('granted');
    fix(12, 19.6, 72.4);

    const pos = await getMyPosition();

    expect(mockRequest).toHaveBeenCalledWith('location', { always: false });
    expect(pos).toEqual({ lat: 19.6, lng: 72.4 });
  });

  it('a refused permission resolves null instead of failing silently', async () => {
    mockStatus.mockResolvedValue('denied');
    mockRequest.mockResolvedValue('denied');

    const pos = await getMyPosition();

    expect(pos).toBeNull();
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it('an already-granted permission is not requested again', async () => {
    fix(12, 19.7, 72.3);

    await getMyPosition();

    expect(mockRequest).not.toHaveBeenCalled();
  });
});
