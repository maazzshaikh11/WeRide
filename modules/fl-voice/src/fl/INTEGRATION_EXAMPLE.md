# F4.6 ETA Data Collection Integration Example

This document shows how the app layer (typically in `app/src/`) should use `EtaDataCollector` to wire real WeRide data into the FL pipeline.

## Basic Usage

```typescript
import { EtaDataCollector } from '@flvoice/fl';
import { FlDataStore } from '@flvoice/fl';

// Create the collector (typically once per ride)
const flDataStore = new FlDataStore();
const etaCollector = new EtaDataCollector(flDataStore);

// Later, when a ride starts:

// Scenario 1: Manual route/location updates
function startCollectingEtaData(routingClient, locationPublisher) {
  // Feed route updates
  routingClient.onUpdate = (route) => {
    etaCollector.feedRoute({
      route_id: route.route_id,
      distance_km: route.distance_km,
      eta_minutes: route.eta_minutes,
      path_points: route.path_points,
      destination: route.destination,
    });
  };

  // Feed location updates (example: from Socket.io)
  locationPublisher.on('verified_location', (location) => {
    etaCollector.feedLocation({
      lat: location.lat,
      lng: location.lng,
      speedMps: location.speedMps,
      headingDeg: location.headingDeg,
      nisScore: location.nisScore,
      timestampHlc: location.timestampHlc,
    });
  });

  // Start periodic sampling to FlDataStore
  const unsubscribe = etaCollector.startCollection({
    collectionIntervalMs: 1000, // Sample every 1 second
  });

  return unsubscribe;
}

// When the ride ends, cleanup:
function stopCollectingEtaData(unsubscribe) {
  unsubscribe(); // Stops sampling and resets the extractor
}
```

## Integration with FlClient for Training

After collecting ETA samples, use them for federated learning:

```typescript
import { FlClient, FlDataStore } from '@flvoice/fl';
import { FedProxTrainer, LinearModel } from '@flvoice/fl';

const flDataStore = new FlDataStore();

// After ride ends and data is collected
async function trainAndSubmitFL() {
  const flClient = new FlClient({
    clientId: 'rider-123',
    serverUrl: 'https://fl-aggregation-server.example.com',
  });

  // Fetch global weights from server
  const globalWeights = await flClient.fetchGlobalWeights();

  // Get samples from storage
  const samples = flDataStore.getBatch(1000);

  if (samples.length === 0) {
    console.log('No ETA samples collected; skipping FL round');
    return;
  }

  // Create and train a local model
  const model = new LinearModel({ featureCount: 5 });
  const trainer = new FedProxTrainer({
    learningRate: 0.01,
    mu: 0.01, // FedProx proximal coefficient
    epochs: 3,
  });

  const trainingResult = trainer.train(model, globalWeights, samples);

  // Submit the result with DP masking
  await flClient.submit(trainingResult.weights, trainingResult.localLoss, samples.length);

  // Clear data after successful submission
  flDataStore.clear();
}
```

## Privacy Guarantees

The ETA data collection pipeline ensures:

1. **No raw coordinates sent to FL**: Only derived features are extracted (distance, heading_error, speed, eta, nis_score), all normalized to [0, 1].
2. **No raw timestamps sent**: Only elapsed time (in minutes) enters the label.
3. **Geometry calculations local-only**: Heading error is computed locally using haversine distance and bearing calculations; raw lat/lng are never serialized.
4. **DP masking remains the only transmission mechanism**: FlDataStore stores samples locally; only the DP-masked weight delta crosses the network.

## Error Handling

The collector gracefully handles:

- **Missing route**: If no route is set, `toFlSample()` returns null; no samples are stored.
- **Missing location**: If no location is set, `toFlSample()` returns null; no samples are stored.
- **Invalid ETA**: If ETA ≤ 0 or non-finite, the route update is ignored.
- **Negative/invalid speed**: Speed is clamped to ≥ 0.
- **Heading wraparound**: Heading is normalized to [0, 360); heading error correctly handles the wraparound case.

## Sampling Interval

The `collectionIntervalMs` parameter (default 1000 ms) controls how often samples are extracted:

- **Too fast** (<100 ms): CPU overhead, many duplicate features.
- **Too slow** (>5000 ms): Sparse training data.
- **Recommended**: 500–2000 ms; adjust based on CPU/battery constraints.

## Testing

See `modules/fl-voice/test/f46_runtime_integration.test.ts` for comprehensive integration tests.

Key scenarios:
- Route + location → samples are stored
- Lifecycle (start/stop) works
- Location updates produce different samples
- Samples feed into FedProxTrainer
- Privacy: no raw coordinates in samples
- Graceful handling of missing data

## VOX Voice Session (Person D — V3/V4)

```tsx
import { io } from 'socket.io-client';
import VoxOverlay from '@app/screens/map/overlays/VoxOverlay';
import VoxIndicator from '@flvoice/ui/VoxIndicator';
import { VoxClient, voxStore } from '@flvoice/index';

// 1. Connect a socket to the /vox namespace (one per app session).
const voxSocket = io('https://api.weride.example/vox', { auth: { token } });

// 2. Render the overlay on the map screen. It owns the VoxClient lifecycle
//    and renders LIVE peer state (no mock state).
<VoxOverlay
  groupId={ride.groupId}
  riderId={me.id}
  socket={voxSocket}
  ice={{ turnServers: [{ urls: 'turn:turn.example.com:3478', username, credential }] }} // V4
/>

// 3. Per-rider speaking ring (e.g. on map avatars):
<VoxIndicator riderId={rider.id} />   // ring highlights when voice_active=true

// 4. Headless use (no React): drive voxStore directly.
const client = new VoxClient({ groupId, riderId: me.id, socket: voxSocket, listener: voxStore });
await client.start();
voxStore.subscribe(() => console.log(voxStore.getSnapshot().speakingPeerIds));
client.setVoiceActive(true); // PTT
await client.stop();
```

### VOX auto mode: microphone frames (platform boundary)

`react-native-webrtc` exposes no PCM frame API in JS. The app must provide an
`AudioFrameSource` (see `vox/audioFrameSource.ts`) backed by a real native
capture module (Android AudioRecord / iOS AVAudioEngine tap). Until then, PTT
is the voice path.

```ts
import type { AudioFrameSource } from '@flvoice/vox/audioFrameSource';

const androidMic: AudioFrameSource = { /* real native module */ start(){}, stop(){} };
const client = new VoxClient({
  groupId, riderId: me.id, socket: voxSocket,
  vad: new Vad(),            // real DSP: high-pass + noise gate + hold/release
  audioSource: androidMic,   // frames -> feedAudioFrame -> voice_active
});
```

### Reconnection

If the signaling socket drops, call `client.reconnect()` (or rely on the
socket's own `'reconnect'` event, which the client listens for): stale peer
connections are closed, the room is rejoined, and the mesh rebuilds from the
server's `peers` reply. The mic stream is kept — no re-acquisition.

Server: `setupVoxSignaling(voxNamespace)` in `modules/routing-eta/server/vox_signaling.js`
relays SDP/ICE/voice_active and provides mesh presence (`peers` / `peer-joined` /
`peer-left`). TURN credentials are caller-supplied at runtime and never logged.
