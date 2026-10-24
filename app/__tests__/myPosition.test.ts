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

  it('uses the live fix when it is recent', async () => {
    useRouteStore.setState({
      lastValidLocation: {
        rider_id: 'r1',
        group_id: 'g1',
        timestamp_hlc: `${Date.now()}:0`,
        lat: 19.2,
        lng: 72.8,
        speed_mps: 5,
        heading_deg: 90,
        spoof_flag: false,
        nis_score: 1,
        accuracy_m: 8,
      },
    });

    const pos = await getMyPosition();

    expect(pos).toEqual({ lat: 19.2, lng: 72.8 });
    expect(getCurrentPosition).not.toHaveBeenCalled();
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
