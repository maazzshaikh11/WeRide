/**
 * Minimal type declarations for 'react-native-webrtc'.
 * Person D scope. This package cannot install the native WebRTC module, so the
 * exact API surface used by voxClient is declared here. At Jest time the module
 * is mapped to test/__mocks__/webrtcMock.js; in the app the real native module
 * satisfies this surface.
 */
declare module 'react-native-webrtc' {
  export interface RtcIceServerConfig {
    urls: string | string[];
    username?: string;
    credential?: string;
  }

  export interface RtcPeerConnectionConfig {
    iceServers?: RtcIceServerConfig[];
    iceTransportPolicy?: 'all' | 'relay';
  }

  export class RTCSessionDescription {
    type: 'offer' | 'answer' | 'pranswer' | 'rollback';
    sdp?: string;
    constructor(init: { type: RTCSessionDescription['type']; sdp?: string });
    toJSON(): { type: string; sdp?: string };
  }

  export class RTCIceCandidate {
    candidate: string;
    sdpMid?: string | null;
    sdpMLineIndex?: number | null;
    constructor(init: { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null });
    toJSON(): { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null };
  }

  export interface MediaStreamTrackLike {
    kind: string;
    enabled: boolean;
    stop(): void;
  }

  export class MediaStream {
    getTracks(): MediaStreamTrackLike[];
    getAudioTracks(): MediaStreamTrackLike[];
    release(): void;
  }

  export interface GetUserMediaAudioConstraints {
    echoCancellation?: boolean;
    noiseSuppression?: boolean;
    autoGainControl?: boolean;
  }

  export const mediaDevices: {
    getUserMedia(constraints: { audio: GetUserMediaAudioConstraints | boolean; video: boolean }): Promise<MediaStream>;
  };

  export class RTCPeerConnection {
    constructor(config?: RtcPeerConnectionConfig);
    localDescription: RTCSessionDescription | null;
    remoteDescription: RTCSessionDescription | null;
    connectionState: string;
    onicecandidate: ((event: { candidate: RTCIceCandidate | null }) => void) | null;
    ontrack: ((event: { streams: MediaStream[] }) => void) | null;
    onconnectionstatechange: (() => void) | null;
    createOffer(): Promise<RTCSessionDescription>;
    createAnswer(): Promise<RTCSessionDescription>;
    setLocalDescription(desc: RTCSessionDescription): Promise<void>;
    setRemoteDescription(desc: RTCSessionDescription): Promise<void>;
    addIceCandidate(candidate: RTCIceCandidate): Promise<void>;
    addTrack(track: MediaStreamTrackLike, stream: MediaStream): void;
    close(): void;
  }
}
