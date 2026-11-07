// Jest setup for WeRide app.
// Mock native modules that have no JS implementation in the test environment.

// A real in-memory MMKV: tests that persist something (flags, saved places, recents)
// now round-trip instead of reading undefined from a stub. One map per instance id,
// like the native module.
jest.mock('react-native-mmkv', () => {
  const stores = new Map();
  class MMKV {
    constructor({ id } = {}) {
      this.id = id ?? 'default';
      if (!stores.has(this.id)) stores.set(this.id, new Map());
      this.kv = stores.get(this.id);
    }
    getString(key) { return this.kv.has(key) ? this.kv.get(key) : undefined; }
    getBoolean(key) { const v = this.kv.get(key); return v === undefined ? undefined : v === 'true'; }
    getNumber(key) { const v = this.kv.get(key); return v === undefined ? undefined : Number(v); }
    set(key, value) { this.kv.set(key, String(value)); }
    delete(key) { this.kv.delete(key); }
    getAllKeys() { return [...this.kv.keys()]; }
    contains(key) { return this.kv.has(key); }
    clearAll() { this.kv.clear(); }
  }
  return { MMKV, useMMKVString: jest.fn(() => ['', jest.fn()]) };
});

jest.mock('react-native-geolocation-service', () => ({
  getCurrentPosition: jest.fn(),
  watchPosition: jest.fn(),
  clearWatch: jest.fn(),
  requestAuthorization: jest.fn(() => Promise.resolve('granted')),
}));

jest.mock('react-native-sensors', () => ({
  accelerometer: { subscribe: jest.fn() },
  gyroscope: { subscribe: jest.fn() },
}));

jest.mock('@maplibre/maplibre-react-native', () => {
  const React = require('react');
  // The map sources are painted imperatively (setNativeProps), so the mock
  // has to expose that handle and record what was pushed into it:
  // global.__shapeSourceCalls → [{ id, props }].
  const ShapeSource = React.forwardRef((props, ref) => {
    React.useImperativeHandle(
      ref,
      () => ({
        setNativeProps: (next) => {
          const registry = (global.__shapeSourceCalls = global.__shapeSourceCalls || []);
          registry.push({ id: props.id, props: next });
        },
      }),
      [props.id],
    );
    return React.createElement('ShapeSource', props, props.children);
  });
  return {
    MapView: 'MapView',
    Camera: 'Camera',
    ShapeSource,
    CircleLayer: 'CircleLayer',
    LineLayer: 'LineLayer',
    SymbolLayer: 'SymbolLayer',
    FillLayer: 'FillLayer',
    MarkerView: 'MarkerView',
    UserLocation: 'UserLocation',
    UserTrackingMode: {
      Follow: 'normal',
      FollowWithHeading: 'compass',
      FollowWithCourse: 'course',
    },
    StyleURL: { Dark: 'mapbox://styles/mapbox/dark-v11' },
    setAccessToken: jest.fn(),
  };
});

// Camera scanner (join by QR): the native module cannot load under jest.
jest.mock('react-native-vision-camera', () => ({
  Camera: 'Camera',
  useCameraDevice: () => ({ id: 'back' }),
  useCameraPermission: () => ({ hasPermission: true, requestPermission: async () => true }),
  useCodeScanner: (opts) => opts,
}));

jest.mock('@env', () => ({
  SOCKET_URL: 'http://localhost:3000',
  ROUTING_URL: 'http://localhost:3000',
  WS_GATEWAY_URL: 'ws://localhost:8080',
  GOOGLE_MAPS_API_KEY: undefined,
  OLA_MAPS_API_KEY: 'test-ola-key',
  WHETHER_API_KEY: undefined,
}));

// MapScreen loads the Ola vector style; keep unit tests offline.
jest.mock('./src/services/olaStyle', () => ({
  loadOlaStyle: jest.fn(async () => ({ version: 8, sources: {}, layers: [] })),
}));

// Firebase's native packages are ESM and need a device. Suites that exercise them mock them (or the
// service on top of them) explicitly; this default only makes importing a service safe in any suite.
jest.mock('@react-native-firebase/firestore', () => {
  const docRef = () => ({ get: jest.fn(), set: jest.fn(), update: jest.fn(), delete: jest.fn(), onSnapshot: jest.fn(() => jest.fn()), collection: jest.fn(() => collectionRef()) });
  const collectionRef = () => ({ doc: jest.fn(docRef), where: jest.fn(() => collectionRef()), limit: jest.fn(() => collectionRef()), orderBy: jest.fn(() => collectionRef()), get: jest.fn(), onSnapshot: jest.fn(() => jest.fn()), add: jest.fn() });
  const firestore: any = jest.fn(() => ({ doc: jest.fn(docRef), collection: jest.fn(collectionRef), batch: jest.fn(() => ({ set: jest.fn(), update: jest.fn(), delete: jest.fn(), commit: jest.fn() })), runTransaction: jest.fn() }));
  firestore.FieldValue = { serverTimestamp: jest.fn(() => 'ts'), increment: jest.fn((n: number) => ({ inc: n })), arrayUnion: jest.fn((...a: unknown[]) => ({ union: a })), arrayRemove: jest.fn((...a: unknown[]) => ({ remove: a })), delete: jest.fn() };
  firestore.FieldPath = { documentId: jest.fn(() => '__name__') };
  firestore.Timestamp = { fromMillis: jest.fn((ms: number) => ({ toMillis: () => ms })), now: jest.fn(() => ({ toMillis: () => Date.now() })) };
  return { __esModule: true, default: firestore };
});
jest.mock('@react-native-firebase/auth', () => {
  const auth: any = jest.fn(() => ({ currentUser: null, onAuthStateChanged: jest.fn(() => jest.fn()), signOut: jest.fn(), signInWithPhoneNumber: jest.fn(), signInWithEmailAndPassword: jest.fn(), createUserWithEmailAndPassword: jest.fn() }));
  return { __esModule: true, default: auth };
});
jest.mock('@react-native-firebase/messaging', () => {
  const messaging: any = jest.fn(() => ({ requestPermission: jest.fn(), getToken: jest.fn(), onTokenRefresh: jest.fn(), hasPermission: jest.fn() }));
  return { __esModule: true, default: messaging };
});


// Keychain is a native module. Suites that test the key handling (securityStorage.test.ts) supply their own mock.
jest.mock('react-native-keychain', () => {
  let stored = null;
  return {
    ACCESSIBLE: { AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'AccessibleAfterFirstUnlockThisDeviceOnly' },
    getGenericPassword: jest.fn(async () => stored),
    setGenericPassword: jest.fn(async (username, password) => {
      stored = { username, password, service: 'mock', storage: 'mock' };
      return { service: 'mock', storage: 'mock' };
    }),
    resetGenericPassword: jest.fn(async () => {
      stored = null;
      return true;
    }),
  };
});

// Every store opens its MMKV through services/secureStorage. In the suites it is a pass-through to the (mocked) MMKV so they
// behave exactly as before; __tests__/secureStorage.test.ts un-mocks it and tests the real thing.
jest.mock('./src/services/secureStorage', () => ({
  initSecureStorage: jest.fn(async () => undefined),
  getEncryptedMMKV: jest.fn((id) => new (require('react-native-mmkv').MMKV)({ id })),
  getLocalMMKV: jest.fn((id) => new (require('react-native-mmkv').MMKV)({ id })),
  getSecureStorageStatus: jest.fn(() => 'ready'),
}));

// No app test should reach the network. Tests that exercise a client install their
// own `global.fetch` mock; everything else (free-snap, telemetry) gets an instant
// failure so a suite never waits on a socket or leaves an open handle.
global.fetch = jest.fn(() => Promise.resolve({ ok: false, status: 503, json: async () => ({}) }));
