/**
 * Mock react-native-webrtc for Jest. Implements just enough of the
 * RTCPeerConnection surface for VoxClient tests: offer/answer, remote
 * description, ICE candidates, track/ontrack, connection state, close.
 * Instances are tracked on the mock for assertions.
 */

class MockRTCSessionDescription {
  constructor(init) {
    this.type = init.type;
    this.sdp = init.sdp;
  }
  toJSON() {
    return { type: this.type, sdp: this.sdp };
  }
}

class MockRTCIceCandidate {
  constructor(init) {
    this.candidate = init.candidate;
    this.sdpMid = init.sdpMid ?? null;
    this.sdpMLineIndex = init.sdpMLineIndex ?? null;
  }
  toJSON() {
    return { candidate: this.candidate, sdpMid: this.sdpMid, sdpMLineIndex: this.sdpMLineIndex };
  }
}

class MockMediaStreamTrack {
  constructor(kind = 'audio') {
    this.kind = kind;
    this.enabled = true;
  }
  stop() {}
}

class MockMediaStream {
  constructor() {
    this._tracks = [new MockMediaStreamTrack('audio')];
  }
  getTracks() {
    return this._tracks.slice();
  }
  getAudioTracks() {
    return this._tracks.filter((t) => t.kind === 'audio');
  }
  release() {}
}

class MockRTCPeerConnection {
  static instances = [];
  static reset() {
    MockRTCPeerConnection.instances = [];
  }

  constructor(config) {
    this.config = config;
    this.localDescription = null;
    this.remoteDescription = null;
    this.connectionState = 'new';
    this.onicecandidate = null;
    this.ontrack = null;
    this.onconnectionstatechange = null;
    this.tracks = [];
    this.iceCandidates = [];
    this.closed = false;
    /** Outbound mic level (0..1 RMS) — what getStats() reports as audioLevel. */
    this.audioLevel = 0;
    MockRTCPeerConnection.instances.push(this);
  }

  // libwebrtc reports the local track's level on a media-source entry; inbound
  // entries are excluded by the client's talk detection.
  async getStats() {
    const level = this.audioLevel;
    return {
      forEach(cb) {
        cb({ type: 'media-source', audioLevel: level });
      },
    };
  }

  // react-native-webrtc v118+ returns a PLAIN { type, sdp } object from
  // createOffer/createAnswer — no toJSON(), unlike the browser. Mocks must
  // match that (a client relying on offer.toJSON() must fail here, not only
  // on device).
  // A fresh ICE round (the recovery path): count it so tests can see it happen.
  restartIce() {
    this.iceRestarts = (this.iceRestarts || 0) + 1;
  }
  setConfiguration(config) {
    this.config = config;
  }

  async createOffer() {
    return { type: 'offer', sdp: 'mock-offer-sdp' };
  }
  async createAnswer() {
    return { type: 'answer', sdp: 'mock-answer-sdp' };
  }
  async setLocalDescription(desc) {
    this.localDescription = desc;
  }
  async setRemoteDescription(desc) {
    this.remoteDescription = desc;
  }
  async addIceCandidate(candidate) {
    if (this.closed) throw new Error('peer closed');
    this.iceCandidates.push(candidate);
  }
  addTrack(track, stream) {
    this.tracks.push({ track, stream });
  }
  close() {
    this.closed = true;
    this.connectionState = 'closed';
  }

  // test helpers
  simulateIceCandidate(candidate = { candidate: 'mock-candidate' }) {
    if (this.onicecandidate) this.onicecandidate({ candidate: new MockRTCIceCandidate(candidate) });
  }
  simulateRemoteTrack() {
    if (this.ontrack) this.ontrack({ streams: [new MockMediaStream()] });
  }
  simulateConnected() {
    this.connectionState = 'connected';
    if (this.onconnectionstatechange) this.onconnectionstatechange();
  }
}

const mediaDevices = {
  async getUserMedia() {
    return new MockMediaStream();
  },
};

module.exports = {
  RTCPeerConnection: MockRTCPeerConnection,
  RTCSessionDescription: MockRTCSessionDescription,
  RTCIceCandidate: MockRTCIceCandidate,
  MediaStream: MockMediaStream,
  mediaDevices,
  __mock: { MockRTCPeerConnection, MockMediaStream, MockMediaStreamTrack },
};
