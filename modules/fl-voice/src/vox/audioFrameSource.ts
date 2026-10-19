/**
 * Audio frame source boundary — Person D.
 *
 * WHY THIS IS AN INTERFACE, NOT AN IMPLEMENTATION:
 * react-native-webrtc exposes MediaStream / MediaStreamTrack but NO PCM audio
 * frame API in JavaScript. Capturing raw mic frames requires a platform-native
 * module (Android AudioRecord, iOS AVAudioEngine tap, or a library such as
 * react-native-audio-record / expo-av). This package contains no such native
 * module, and inventing one here would fabricate an unsupported API.
 *
 * Integration contract for the app (or a future native module):
 *  1. Implement AudioFrameSource against the real platform capture API.
 *  2. Pass it to VoxClient as `audioSource`; frames flow:
 *       mic -> onFrame(samples) -> VoxClient.feedAudioFrame -> Vad -> voice_active
 *  3. Provide 16-bit PCM mono Float32Arrays at `vad.sampleRate` (default 16kHz).
 *     Resampling is the source's responsibility if the device differs.
 *
 * Until a source is provided, voice activity is driven by PTT
 * (VoxClient.setVoiceActive) — the manual fallback required by spec §4.2.
 */

export interface AudioFrameSource {
  /**
   * Begin delivering frames. `onFrame` receives mono PCM samples in
   * [-1, 1] and the frame's sample rate. May be async on some platforms.
   */
  start(onFrame: (samples: Float32Array, sampleRate: number) => void): void | Promise<void>;
  /** Stop delivering frames and release the microphone. */
  stop(): void | Promise<void>;
}

/** No-op source for tests / environments without mic capture. */
export class NullAudioFrameSource implements AudioFrameSource {
  start(): void {
    /* no capture available */
  }
  stop(): void {
    /* no capture available */
  }
}
