/** setLoudspeaker — the crew voice channel plays on the voice-call stream; on
 *  Android that lands on the earpiece unless we force call mode + speakerphone. */
import { NativeModules, Platform } from 'react-native';
import { setLoudspeaker } from '../src/hooks/useVoiceChannel';

const withOS = (os: 'android' | 'ios', fn: () => void) => {
  const real = Platform.OS;
  Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
  try { fn(); } finally { Object.defineProperty(Platform, 'OS', { value: real, configurable: true }); }
};

afterEach(() => {
  delete (NativeModules as Record<string, unknown>).WeRideAudio;
});

describe('setLoudspeaker (crew voice audio routing)', () => {
  it('turns call mode + speakerphone on when the channel goes live, off when it closes', () => {
    withOS('android', () => {
      const setSpeakerphone = jest.fn().mockResolvedValue(true);
      (NativeModules as unknown as Record<string, unknown>).WeRideAudio = { setSpeakerphone };

      setLoudspeaker(true);
      expect(setSpeakerphone).toHaveBeenCalledWith(true);
      setLoudspeaker(false);
      expect(setSpeakerphone).toHaveBeenLastCalledWith(false);
    });
  });

  it('does nothing on iOS (audio routes itself there)', () => {
    withOS('ios', () => {
      const setSpeakerphone = jest.fn();
      (NativeModules as unknown as Record<string, unknown>).WeRideAudio = { setSpeakerphone };

      setLoudspeaker(true);
      expect(setSpeakerphone).not.toHaveBeenCalled();
    });
  });

  it('does nothing when the native module is missing instead of crashing the channel', () => {
    withOS('android', () => {
      expect(() => setLoudspeaker(true)).not.toThrow();
    });
  });
});
