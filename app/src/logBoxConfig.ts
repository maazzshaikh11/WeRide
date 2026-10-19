/**
 * Dev-warning filters. This module must stay imported FIRST in `app/index.js`
 * (before any other app/library import): several third-party libs
 * (react-native-sensors, NetInfo, WebRTC, background-geolocation, clipboard)
 * call `new NativeEventEmitter(nativeModule)` at module scope where the native
 * module lacks `addListener/removeListeners` on RN 0.73. That is a
 * library-side dev-warning only with no functional impact, but because it
 * fires while those modules evaluate, the ignore must be registered before
 * any of them load — placing it in `App.tsx` is too late (imports hoist).
 */
import { LogBox } from 'react-native';

const IGNORED = ['new NativeEventEmitter'];

LogBox.ignoreLogs(IGNORED);

// LogBox.ignoreLogs only hides the on-screen yellow box: the message is still
// printed to logcat / debugger console via the original console.warn. Filter
// it there too (dev only, exact library-noise match only).
if (__DEV__) {
  // eslint-disable-next-line no-console -- this module exists to filter console noise
  const originalWarn = console.warn.bind(console);
  // eslint-disable-next-line no-console -- intentional console filter (see above)
  console.warn = (...args: unknown[]) => {
    if (
      args.some(
        (a) =>
          typeof a === 'string' &&
          IGNORED.some((pattern) => a.includes(pattern)),
      )
    ) {
      return;
    }
    originalWarn(...args);
  };
}
