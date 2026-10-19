/**
 * FL Round Firestore Store (Person D, F4.2).
 * 
 * Persists FL round metadata to Firestore collection: fl_rounds/{round_id}
 * 
 * Server-write-only. Only aggregate round metadata is persisted.
 * No client-side raw data, model weights, masked deltas, or sensor data.
 */

/**
 * FL Round Store interface.
 * Abstraction for persisting round metadata to Firestore.
 * 
 * Only approved fields are persisted:
 * - global_weights_version: version after aggregation
 * - participant_count: number of submissions in the round
 * - completed_at: ISO timestamp of completion
 */
export class FlRoundStore {
  constructor(firestoreDb = null) {
    this.db = firestoreDb;
  }

  /**
   * Write round metadata to Firestore.
   * 
   * Only persists:
   * - global_weights_version
   * - participant_count
   * - completed_at
   * 
   * @param {number} roundId - Round ID
   * @param {Object} metadata - Round metadata from F4.1
   * @throws {Error} if Firestore unavailable or write fails
   */
  async writeRoundMetadata(roundId, metadata) {
    if (!this.db) {
      throw new Error('Firestore not initialized');
    }

    // Extract ONLY approved metadata fields
    const sanitizedData = {
      global_weights_version: metadata.version,
      participant_count: metadata.participantCount,
      completed_at: metadata.completedAt,
    };

    // Validate types
    if (typeof sanitizedData.global_weights_version !== 'number') {
      throw new Error('global_weights_version must be number');
    }
    if (typeof sanitizedData.participant_count !== 'number' || sanitizedData.participant_count < 0) {
      throw new Error('participant_count must be non-negative number');
    }
    if (typeof sanitizedData.completed_at !== 'string') {
      throw new Error('completed_at must be string (ISO timestamp)');
    }

    try {
      // Write to fl_rounds/{roundId}
      const roundRef = this.db.collection('fl_rounds').doc(roundId.toString());
      await roundRef.set(sanitizedData);
    } catch (err) {
      throw new Error(`Failed to write round metadata: ${err.message}`);
    }
  }

  /**
   * Read round metadata from Firestore.
   * 
   * @param {number} roundId - Round ID
   * @returns {Promise<Object>} Round metadata or null if not found
   */
  async readRoundMetadata(roundId) {
    if (!this.db) {
      throw new Error('Firestore not initialized');
    }

    try {
      const roundRef = this.db.collection('fl_rounds').doc(roundId.toString());
      const doc = await roundRef.get();

      if (!doc.exists) {
        return null;
      }

      return doc.data();
    } catch (err) {
      throw new Error(`Failed to read round metadata: ${err.message}`);
    }
  }

  /**
   * Validate that only approved fields are present in the data.
   * Returns true if only approved fields exist.
   * 
   * @param {Object} data - Data to validate
   * @returns {boolean}
   */
  static isDataSanitized(data) {
    const approvedFields = ['global_weights_version', 'participant_count', 'completed_at'];
    const dataKeys = Object.keys(data || {});
    
    return dataKeys.every(key => approvedFields.includes(key));
  }
}

// Singleton instance (uses null db initially; will be set by server initialization)
export const roundStore = new FlRoundStore(null);

/**
 * Initialize the round store with a Firestore database instance.
 * 
 * @param {Object} firestoreDb - Firebase Firestore instance
 */
export function initializeRoundStore(firestoreDb) {
  roundStore.db = firestoreDb;
}
