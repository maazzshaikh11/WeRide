/** turnIceConfig — carrier-NAT relay for crew voice: TURN_* envs become the
 *  VoxClient's ice config; absent envs degrade to STUN-only, never to a crash. */
import { turnIceConfig } from '../src/hooks/useVoiceChannel';

const T = { url: 'turn:1.2.3.4:3478', user: 'weride', secret: 'unit-test-secret' };

describe('turnIceConfig (crew voice relay)', () => {
  it('exposes the TURN server over UDP and TCP with the credentials', () => {
    const ice = turnIceConfig(T);
    const server = ice?.turnServers?.[0];
    expect(server?.urls).toEqual(['turn:1.2.3.4:3478', 'turn:1.2.3.4:3478?transport=tcp']);
    expect(server?.username).toBe('weride');
    expect(server?.credential).toBe('unit-test-secret');
  });

  it('degrades to STUN-only when the relay is not configured', () => {
    expect(turnIceConfig()).toBeUndefined();
    expect(turnIceConfig({ url: 'turn:1.2.3.4:3478' })).toBeUndefined();
    expect(turnIceConfig({ ...T, secret: '' })).toBeUndefined();
  });
});
