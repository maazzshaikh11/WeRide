const { withFallback } = require('./lib.js');
// Pure functions the app imports by name (the Proxy fallback cannot satisfy esbuild's named-import interop).
const accelUnitScale = () => 1, STANDARD_GRAVITY = 9.81, MAX_USABLE_ACCURACY_M = 25;
class Ekf { constructor() {} }
class SensorStream { constructor() {} }
class TrackingService { constructor() {} async start() { return true; } async stop() {} }
class LocationPublisher {
  constructor(p) { this.riderId = p && p.riderId; this.groupId = p && p.groupId; }
  async fetchGroupLastKnown() { return []; }
  publish() {}
}
module.exports = withFallback({ Ekf, SensorStream, TrackingService, LocationPublisher, accelUnitScale, STANDARD_GRAVITY, MAX_USABLE_ACCURACY_M, loadEkfState: () => null, loadHlc: () => ({ now: () => `${Date.now()}:0` }) });
