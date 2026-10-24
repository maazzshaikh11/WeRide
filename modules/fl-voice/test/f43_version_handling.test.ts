/**
 * F4.3 Tests - Model/version handling.
 * 
 * Verifies that global_weights_version propagates correctly:
 * server → client (via /fl/global) → local training → server (in next round).
 * 
 * Specifically tests:
 * 1. Client receives and stores global_weights_version
 * 2. Client explicitly captures version at training time
 * 3. Version persists across subsequent fetchGlobal calls
 * 4. Version does NOT appear in submission (contract compliance)
 * 
 * Note: Stale-version rejection is marked [Needs Clarification] in the plan.
 * The frozen fl_model_update contract does NOT have a version field,
 * so rejection without contract modification is not possible.
 */

import assert from 'assert';
import { FlClient, GlobalWeightsResponse } from '../src/fl/flClient';
import { FlDataStore } from '../src/fl/flDataStore';

describe('F4.3 - Model/version handling', () => {
  // Samples sized for the 3-weight (2 features + bias) global models below: this suite is about version
  // tracking, and trainLocal now really trains.
  const store = { getBatch: () => FlDataStore.generateSynthetic(4, 42, 2) };

  // Create a mock fetch for testing
  let mockGlobalResponse: GlobalWeightsResponse | null = null;
  let mockSubmitPayload: any = null;
  let mockFetchCallCount = 0;
  let mockSubmitCallCount = 0;

  // Store original fetch
  const originalFetch = global.fetch;

  beforeEach(() => {
    mockGlobalResponse = null;
    mockSubmitPayload = null;
    mockFetchCallCount = 0;
    mockSubmitCallCount = 0;

    // Mock global fetch for testing
    (global.fetch as any) = async (url: string, opts?: any) => {
      if (url.includes('/fl/global')) {
        mockFetchCallCount++;
        if (!mockGlobalResponse) {
          throw new Error('Mock global response not set');
        }
        return {
          ok: true,
          json: async () => mockGlobalResponse,
        };
      } else if (url.includes('/fl/submit')) {
        mockSubmitCallCount++;
        mockSubmitPayload = opts?.body ? JSON.parse(opts.body) : null;
        return {
          ok: true,
          json: async () => ({ status: 'received', round_id: 0 }),
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    };
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('client receives and stores global_weights_version from /fl/global', async () => {
    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test-client-1',
      serverUrl: 'http://localhost:3000',
      store,
    });

    // Initially version is 0
    assert.strictEqual(client.globalWeightsVersion, 0);
    assert.strictEqual(client.trainedAgainstVersion, undefined);

    // Mock global response
    const weights = Buffer.from(new Float32Array([0.5, 0.1, 0.2]).buffer).toString('base64');
    mockGlobalResponse = {
      global_weights_version: 1,
      weights,
    };

    // Fetch global weights
    await client.fetchGlobal();

    // Version is now updated
    assert.strictEqual(client.globalWeightsVersion, 1);
    // Training version still undefined (no training yet)
    assert.strictEqual(client.trainedAgainstVersion, undefined);
  });

  it('client explicitly captures version at training time', async () => {
    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test-client-2',
      serverUrl: 'http://localhost:3000',
      store,
    });

    const weights = Buffer.from(new Float32Array([0.5, 0.1, 0.2]).buffer).toString('base64');
    mockGlobalResponse = {
      global_weights_version: 5,
      weights,
    };

    // Fetch version 5
    await client.fetchGlobal();
    assert.strictEqual(client.globalWeightsVersion, 5);
    assert.strictEqual(client.trainedAgainstVersion, undefined);

    // Train against version 5
    const trained = await client.trainLocal(1);
    assert(trained, 'training on real samples returns a delta');
    assert(trained.delta instanceof Float32Array);

    // CRITICAL: Version is now explicitly captured at training time
    assert.strictEqual(client.trainedAgainstVersion, 5, 'trainedAgainstVersion should be captured at trainLocal() call');
  });

  it('training version persists if global version changes later (F4.3 robustness)', async () => {
    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test-client-3',
      serverUrl: 'http://localhost:3000',
      store,
    });

    // Round 1: Fetch version 1
    let weights = Buffer.from(new Float32Array([0.1, 0.2, 0.3]).buffer).toString('base64');
    mockGlobalResponse = {
      global_weights_version: 1,
      weights,
    };
    await client.fetchGlobal();
    assert.strictEqual(client.globalWeightsVersion, 1);

    // Train against version 1
    await client.trainLocal(1);
    assert.strictEqual(client.trainedAgainstVersion, 1, 'Should train against version 1');

    // Round 2: NEW VERSION PUBLISHED - server has version 2
    weights = Buffer.from(new Float32Array([0.2, 0.3, 0.4]).buffer).toString('base64');
    mockGlobalResponse = {
      global_weights_version: 2,
      weights,
    };
    await client.fetchGlobal();
    assert.strictEqual(client.globalWeightsVersion, 2, 'globalWeightsVersion updates to 2');

    // CRITICAL: But trainedAgainstVersion still remembers version 1
    // (This is the version the delta was trained against)
    assert.strictEqual(client.trainedAgainstVersion, 1, 'trainedAgainstVersion should still be 1 (prevents overwrite)');

    // If we train again against version 2, trainedAgainstVersion updates
    await client.trainLocal(1);
    assert.strictEqual(client.trainedAgainstVersion, 2, 'After new training, trainedAgainstVersion is 2');
  });

  it('version propagates: fetch(v) → train → tracked version', async () => {
    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test-client-4',
      serverUrl: 'http://localhost:3000',
      store,
    });

    // Simulate 3 rounds with different versions
    const versions = [1, 2, 3];
    const trackedVersions: (number | undefined)[] = [];

    for (const version of versions) {
      const weights = Buffer.from(new Float32Array([0.1 * version, 0.2, 0.3]).buffer).toString('base64');

      // Client fetches global weights
      mockGlobalResponse = {
        global_weights_version: version,
        weights,
      };
      await client.fetchGlobal();

      // Client trains locally
      const trained = await client.trainLocal(1);
      assert(trained, 'training on real samples returns a delta');

      // Track the version it trained against
      trackedVersions.push(client.trainedAgainstVersion);
    }

    // Verify versions propagated correctly
    assert.deepStrictEqual(trackedVersions, [1, 2, 3]);
  });

  it('client version response includes global_weights_version field', async () => {
    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test-client-5',
      serverUrl: 'http://localhost:3000',
      store,
    });

    const weights = Buffer.from(new Float32Array([0.1, 0.2, 0.3]).buffer).toString('base64');

    mockGlobalResponse = {
      global_weights_version: 7,
      weights,
    };

    // Fetch global weights - server MUST include global_weights_version
    await client.fetchGlobal();

    // Verify client received and stored it
    assert.strictEqual(client.globalWeightsVersion, 7);
  });

  it('invalid global_weights_version rejected', async () => {
    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test-client-6',
      serverUrl: 'http://localhost:3000',
      store,
    });

    const weights = Buffer.from(new Float32Array([0.1, 0.2, 0.3]).buffer).toString('base64');

    // Test negative version
    try {
      mockGlobalResponse = {
        global_weights_version: -1,
        weights,
      };
      await client.fetchGlobal();
      assert.fail('Should have thrown for negative version');
    } catch (err) {
      assert(err instanceof Error);
      assert(err.message.includes('Invalid'));
    }

    // Test non-number version
    try {
      mockGlobalResponse = {
        global_weights_version: 'not-a-number' as any,
        weights,
      };
      await client.fetchGlobal();
      assert.fail('Should have thrown for non-number version');
    } catch (err) {
      assert(err instanceof Error);
    }
  });

  it('missing global_weights_version tolerated as 0 (repo auth contract: versionless responses are valid)', async () => {
    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test-client-7',
      serverUrl: 'http://localhost:3000',
      store,
    });

    const weights = Buffer.from(new Float32Array([0.1, 0.2, 0.3]).buffer).toString('base64');

    // A response without a version field is accepted and reads as version 0.
    mockGlobalResponse = {
      global_weights_version: undefined as any,
      weights,
    };
    await client.fetchGlobal();
    assert.strictEqual(client.globalWeightsVersion, 0);
    assert.strictEqual(client.globalWeights!.length, 3);
  });

  it('submission payload does NOT contain version (contract compliance)', async () => {
    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test-client-8',
      serverUrl: 'http://localhost:3000',
      store,
    });

    const weights = Buffer.from(new Float32Array([0.5, 0.1, 0.2]).buffer).toString('base64');
    mockGlobalResponse = {
      global_weights_version: 3,
      weights,
    };

    // Fetch and train
    await client.fetchGlobal();
    const trained = await client.trainLocal(1);
    assert(trained);

    // Submit
    await client.submit(trained.delta, 0.5, 10);

    // Verify submission payload has exactly 5 fields and NO version
    assert.strictEqual(mockSubmitCallCount, 1);
    assert(mockSubmitPayload);
    
    const payloadKeys = Object.keys(mockSubmitPayload).sort();
    const expectedKeys = ['client_id', 'local_loss', 'masked_weights_delta', 'round_id', 'sample_count'].sort();
    
    assert.deepStrictEqual(payloadKeys, expectedKeys, 'Payload should have exactly 5 contract fields');
    
    // Explicitly verify NO version field
    assert(!('base_model_version' in mockSubmitPayload), 'Should not have base_model_version');
    assert(!('global_weights_version' in mockSubmitPayload), 'Should not have global_weights_version');
    assert(!('trained_against_version' in mockSubmitPayload), 'Should not have trained_against_version');
  });

  it('full round: globalWeightsVersion increments, trainedAgainstVersion captures training moment', async () => {
    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test-client-9',
      serverUrl: 'http://localhost:3000',
      store,
    });

    // Round 1
    let weights = Buffer.from(new Float32Array([0.1, 0.2, 0.3]).buffer).toString('base64');
    mockGlobalResponse = {
      global_weights_version: 1,
      weights,
    };

    await client.fetchGlobal();
    assert.strictEqual(client.globalWeightsVersion, 1);

    const delta1 = await client.trainLocal(1);
    assert(delta1);
    assert.strictEqual(client.trainedAgainstVersion, 1);

    await client.submit(delta1.delta, 0.4, 5);

    // Round 2: New version available
    weights = Buffer.from(new Float32Array([0.2, 0.3, 0.4]).buffer).toString('base64');
    mockGlobalResponse = {
      global_weights_version: 2,
      weights,
    };

    await client.fetchGlobal();
    assert.strictEqual(client.globalWeightsVersion, 2);
    // trainedAgainstVersion still 1 (hasn't re-trained yet)
    assert.strictEqual(client.trainedAgainstVersion, 1);

    const delta2 = await client.trainLocal(1);
    assert(delta2);
    assert.strictEqual(client.trainedAgainstVersion, 2, 'After re-training, trainedAgainstVersion is 2');

    await client.submit(delta2.delta, 0.3, 6);
  });

  it('trainedAgainstVersion is undefined until first training', async () => {
    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test-client-10',
      serverUrl: 'http://localhost:3000',
      store,
    });

    // Even after fetching, trainedAgainstVersion is undefined
    const weights = Buffer.from(new Float32Array([0.1, 0.2, 0.3]).buffer).toString('base64');
    mockGlobalResponse = {
      global_weights_version: 5,
      weights,
    };

    await client.fetchGlobal();
    assert.strictEqual(client.globalWeightsVersion, 5);
    assert.strictEqual(client.trainedAgainstVersion, undefined, 'Should be undefined until trainLocal() is called');

    // After training, it's defined
    await client.trainLocal(1);
    assert.strictEqual(client.trainedAgainstVersion, 5);
  });
});
