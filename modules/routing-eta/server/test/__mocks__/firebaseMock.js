/**
 * Firestore mock for server tests.
 * Minimal in-memory implementation for testing fl_round_store.js.
 */

let mockCollections = {};

export class MockFirestore {
  constructor() {
    mockCollections = {};
  }

  collection(name) {
    if (!mockCollections[name]) {
      mockCollections[name] = {};
    }
    const collectionRef = mockCollections[name];

    return {
      doc: (docId) => {
        return {
          set: async (data) => {
            collectionRef[docId] = { id: docId, ...data };
          },
          get: async () => {
            const data = collectionRef[docId];
            return {
              exists: !!data,
              data: () => data,
            };
          },
          delete: async () => {
            delete collectionRef[docId];
          },
        };
      },
    };
  }

  /**
   * Reset mock state (for testing).
   */
  static reset() {
    mockCollections = {};
  }

  /**
   * Get raw collection data for assertion testing.
   */
  static getCollection(name) {
    return mockCollections[name] || {};
  }
}

export default MockFirestore;
