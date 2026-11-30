// Minimal react-native-keychain surface used by app/src/services/secureStorage.ts.
let stored = null;

module.exports = {
  ACCESSIBLE: { AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'AccessibleAfterFirstUnlockThisDeviceOnly' },
  getGenericPassword: jest.fn(async () => stored),
  setGenericPassword: jest.fn(async (username, password) => {
    stored = { username, password, service: 'test' };
    return true;
  }),
  resetGenericPassword: jest.fn(async () => {
    stored = null;
    return true;
  }),
  getSupportedBiometryType: jest.fn(async () => null),
};
