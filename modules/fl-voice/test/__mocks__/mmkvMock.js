/**
 * Mock for react-native-mmkv used in tests.
 * Implements a simple in-memory key-value store.
 */

class MMKVMock {
  constructor(config = {}) {
    this.id = config.id || 'default';
    this.store = new Map();
  }

  set(key, value) {
    this.store.set(key, String(value));
  }

  getString(key) {
    return this.store.get(key) || null;
  }

  getNumber(key) {
    const val = this.store.get(key);
    return val ? parseFloat(val) : null;
  }

  getBoolean(key) {
    const val = this.store.get(key);
    return val ? val === 'true' : false;
  }

  delete(key) {
    this.store.delete(key);
  }

  getAllKeys() {
    return Array.from(this.store.keys());
  }

  contains(key) {
    return this.store.has(key);
  }

  clearAll() {
    this.store.clear();
  }
}

// Global storage for MMKV instances by ID
const mmkvInstances = new Map();

module.exports = {
  MMKV: class {
    constructor(config = {}) {
      const id = config.id || 'default';
      if (!mmkvInstances.has(id)) {
        mmkvInstances.set(id, new MMKVMock(config));
      }
      // Proxy methods to the shared instance
      const instance = mmkvInstances.get(id);
      return instance;
    }
  },
  useMMKVString: jest.fn(() => ['', jest.fn()]),
};
