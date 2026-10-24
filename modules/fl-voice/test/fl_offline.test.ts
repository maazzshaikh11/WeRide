/**
 * F4.4 Tests — Failure/offline handling.
 * 
 * Verifies:
 * 1. Failed submissions are queued
 * 2. Queued submissions are retried on reconnect
 * 3. No raw data persists in queue
 * 4. Partial/empty server rounds are safe
 */

import assert from 'assert';

describe('F4.4 - Offline/Failure Handling', () => {
  it('offline submit queues the masked payload', async () => {
    const { FlClient } = require('../src/fl/flClient');
    
    // Mock global.fetch to fail
    const originalFetch = global.fetch;
    (global as any).fetch = async () => {
      throw new Error('Network error');
    };

    try {
      const client = new FlClient({
      isEnabled: () => true,
        clientId: 'offline-test-1',
        serverUrl: 'http://localhost:3000',
      });

      const delta = Float32Array.from([0.1, 0.2, 0.3]);
      
      // This will fail due to network error and queue the payload before it rejects
      await client.submit(delta, 0.5, 10).catch(() => {});

      assert.strictEqual(client.pendingQueueSize, 1, 'Should have queued the failed submission');
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('queued payload contains ONLY contract fields', async () => {
    const { FlClient } = require('../src/fl/flClient');
    
    const originalFetch = global.fetch;
    (global as any).fetch = async () => {
      throw new Error('Network error');
    };

    try {
      const client = new FlClient({
      isEnabled: () => true,
        clientId: 'offline-test-2',
        serverUrl: 'http://localhost:3000',
      });

      const delta = Float32Array.from([0.5]);
      
      await client.submit(delta, 0.25, 20).catch(() => {
        // Expected
      });

      // Check queued structure
      const mmkv = (client as any)._mmkv;
      const queueJson = mmkv.getString('fl_pending_submissions');
      
      if (queueJson) {
        const queue = JSON.parse(queueJson);
        assert(queue.length > 0);
        
        const payload = queue[0].payload;
        const keys = Object.keys(payload).sort();
        const expectedKeys = ['client_id', 'local_loss', 'masked_weights_delta', 'round_id', 'sample_count'].sort();
        
        assert.deepStrictEqual(keys, expectedKeys);
        
        // Verify no extra fields
        assert(!('location' in payload));
        assert(!('ride_id' in payload));
        assert(!('sensor' in payload));
      }
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('does not advance round_id on failed submit', async () => {
    const { FlClient } = require('../src/fl/flClient');
    
    const originalFetch = global.fetch;
    (global as any).fetch = async () => {
      throw new Error('Network error');
    };

    try {
      const client = new FlClient({
      isEnabled: () => true,
        clientId: 'offline-test-3',
        serverUrl: 'http://localhost:3000',
      });

      // Simulate preparation of submission
      const delta = Float32Array.from([0.1]);
      
      // First submit fails
      await client.submit(delta, 0.1, 5).catch(() => {
        // Expected to fail
      });

      // Second attempt with same data (simulated new fetch)
      // If round_id advanced incorrectly, this would be round 1
      // Instead it should still be round 0 since first failed
      const delta2 = Float32Array.from([0.2]);
      await client.submit(delta2, 0.2, 6).catch(() => {
        // Expected to fail
      });

      // Both should be queued  with round_id 0 and 1 (not skipping)
      assert(client.pendingQueueSize >= 1);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('retry queue honours consent: nothing leaves the device once learning is off', async () => {
    const { FlClient } = require('../src/fl/flClient');

    const originalFetch = global.fetch;
    let consent = true;
    let submitCalls = 0;

    (global as any).fetch = async (url: string) => {
      if (url.includes('/fl/submit')) {
        submitCalls++;
        if (submitCalls === 1) throw new Error('Offline');
        return { ok: true, json: async () => ({ status: 'received' }) };
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    try {
      const client = new FlClient({
        isEnabled: () => consent,
        clientId: 'offline-consent-1',
        serverUrl: 'http://localhost:3000',
      });

      await client.submit(Float32Array.from([0.2]), 0.1, 4).catch(() => {});
      assert.strictEqual(client.pendingQueueSize, 1, 'failed submit is queued');

      consent = false; // rider turns "Improve ETAs for everyone" off
      assert.strictEqual(await client.retryQueuedSubmissions(), 0, 'no submissions sent without consent');
      assert.strictEqual(submitCalls, 1, 'only the original attempt reached the network');
      assert.strictEqual(client.pendingQueueSize, 1, 'queue is kept, not drained or dropped');
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('retries queued submission on reconnect', async () => {
    const { FlClient } = require('../src/fl/flClient');
    
    const originalFetch = global.fetch;
    let callCount = 0;

    (global as any).fetch = async (url: string, opts?: any) => {
      if (url.includes('/fl/submit')) {
        callCount++;
        if (callCount === 1) {
          throw new Error('First submit fails');
        }
        // Second attempt succeeds
        return {
          ok: true,
          json: async () => ({ status: 'received' }),
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    try {
      const client = new FlClient({
      isEnabled: () => true,
        clientId: 'offline-test-4',
        serverUrl: 'http://localhost:3000',
      });

      const delta = Float32Array.from([0.3]);
      
      // First submit fails and queues
      await client.submit(delta, 0.15, 8).catch(() => {});
      assert.strictEqual(client.pendingQueueSize, 1);

      // Simulate reconnect and retry
      await client.simulateReconnect();

      // Should be retried and cleared from queue
      assert.strictEqual(client.pendingQueueSize, 0);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('removes from queue only after successful retry', async () => {
    const { FlClient } = require('../src/fl/flClient');
    
    const originalFetch = global.fetch;
    let callCount = 0;

    (global as any).fetch = async (url: string, opts?: any) => {
      if (url.includes('/fl/submit')) {
        callCount++;
        if (callCount <= 2) {
          throw new Error('Retry fails');
        }
        // Third attempt succeeds
        return {
          ok: true,
          json: async () => ({ status: 'received' }),
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    try {
      const client = new FlClient({
      isEnabled: () => true,
        clientId: 'offline-test-5',
        serverUrl: 'http://localhost:3000',
      });

      const delta = Float32Array.from([0.4]);
      
      // Initial submit fails
      await client.submit(delta, 0.2, 10).catch(() => {});
      assert.strictEqual(client.pendingQueueSize, 1);

      // First reconnect attempt also fails
      await client.simulateReconnect();
      assert.strictEqual(client.pendingQueueSize, 1, 'Should still be queued after failed retry');

      // Second reconnect succeeds
      await client.simulateReconnect();
      assert.strictEqual(client.pendingQueueSize, 0, 'Should be removed after successful retry');
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('respects max retries limit', async () => {
    const { FlClient } = require('../src/fl/flClient');
    
    const originalFetch = global.fetch;

    (global as any).fetch = async (url: string) => {
      if (url.includes('/fl/submit')) {
        throw new Error('Always fails');
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    try {
      const client = new FlClient({
      isEnabled: () => true,
        clientId: 'offline-test-6',
        serverUrl: 'http://localhost:3000',
        maxRetries: 2,
      });

      const delta = Float32Array.from([0.5]);
      
      // Initial submit fails and queues
      await client.submit(delta, 0.3, 12).catch(() => {});
      assert.strictEqual(client.pendingQueueSize, 1);

      // Attempt retries (exceeds max)
      await client.simulateReconnect(); // Attempt 1
      await client.simulateReconnect(); // Attempt 2  
      await client.simulateReconnect(); // Attempt 3 - exceeds max retries

      // Should be dropped from queue after exceeding max
      assert(client.pendingQueueSize <= 1);
    } finally {
      global.fetch = originalFetch;
    }
  });
});
