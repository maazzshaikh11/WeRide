/** C1-F trace: where does the along-track lag come from at a launch/stop? */
import { projectAlongM, rng } from '../src/screens/map/sim/harness';
import { createRealPipeline } from '../src/screens/map/sim/realPipeline';
import { SINGLE } from '../src/screens/map/sim/scenarios';

jest.mock('react-native-geolocation-service', () => ({ requestAuthorization: jest.fn(async () => 'granted'), watchPosition: jest.fn(), clearWatch: jest.fn() }), { virtual: true });
jest.mock('react-native-sensors', () => ({ accelerometer: { subscribe: jest.fn() }, gyroscope: { subscribe: jest.fn() }, setUpdateIntervalForType: jest.fn() }), { virtual: true });

describe('C1 trace (S13 launch, no IMU, predictPublish on)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('prints truth vs published speed and along position per tick', async () => {
    const sc = SINGLE.find((s) => s.name.startsWith('S13'))!;
    const route = sc.route!;
    const p = await createRealPipeline({ imu: false, predictPublish: true });
    const rows: string[] = [];
    const rand = rng(sc.seed);
    for (let t = 0; t <= 12_000; t += 1000) {
      const truth = sc.motion(t);
      p.pushFix(truth.lat, truth.lng, { accuracyM: 5, speedMps: truth.speed, headingDeg: truth.heading });
      jest.advanceTimersByTime(1000);
      const pub = p.published().at(-1)!;
      const shown = projectAlongM(route, { lat: pub.lat, lng: pub.lng }) ?? 0;
      const truthAlong = projectAlongM(route, sc.motion(t + 1000)) ?? 0;
      rows.push(`t=${t + 1000} vTruth=${truth.speed.toFixed(1)} vPub=${pub.speedMps.toFixed(1)} along=${shown.toFixed(0)}/${truthAlong.toFixed(0)} err=${(truthAlong - shown).toFixed(0)}`);
      void rand;
    }
    // eslint-disable-next-line no-console -- the trace is the artifact
    console.log('\n' + rows.join('\n'));
    await p.stop();
    expect(rows.length).toBe(13);
  });
});
