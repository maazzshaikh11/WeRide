import { test } from 'node:test';
import assert from 'node:assert';
import { FlRoundStore } from '../fl_round_store.js';
import MockFirestore from './__mocks__/firebaseMock.js';

test('FL Round Store (F4.2)', async (t) => {
  await t.test('write round metadata: persists approved fields only', async () => {
    const mockDb = new MockFirestore();
    const store = new FlRoundStore(mockDb);

    const metadata = {
      roundId: 0,
      version: 1,
      participantCount: 3,
      completedAt: '2025-09-03T08:00:00.000Z',
    };

    await store.writeRoundMetadata(0, metadata);

    const saved = MockFirestore.getCollection('fl_rounds')['0'];
    assert(saved !== undefined);
    assert.strictEqual(saved.global_weights_version, 1);
    assert.strictEqual(saved.participant_count, 3);
    assert.strictEqual(saved.completed_at, '2025-09-03T08:00:00.000Z');
  });

  await t.test('write round metadata: uses correct collection/document path', async () => {
    const mockDb = new MockFirestore();
    const store = new FlRoundStore(mockDb);

    const metadata = {
      version: 2,
      participantCount: 5,
      completedAt: '2025-09-03T09:00:00.000Z',
    };

    await store.writeRoundMetadata(42, metadata);

    const flRounds = MockFirestore.getCollection('fl_rounds');
    assert('42' in flRounds);
    assert.strictEqual(flRounds['42'].global_weights_version, 2);
  });

  await t.test('read round metadata: retrieves persisted data', async () => {
    const mockDb = new MockFirestore();
    const store = new FlRoundStore(mockDb);

    const metadata = {
      version: 1,
      participantCount: 2,
      completedAt: '2025-09-03T10:00:00.000Z',
    };

    await store.writeRoundMetadata(5, metadata);
    const read = await store.readRoundMetadata(5);

    assert(read !== null);
    assert.strictEqual(read.global_weights_version, 1);
    assert.strictEqual(read.participant_count, 2);
    assert.strictEqual(read.completed_at, '2025-09-03T10:00:00.000Z');
  });

  await t.test('read round metadata: returns null if not found', async () => {
    const mockDb = new MockFirestore();
    const store = new FlRoundStore(mockDb);

    const read = await store.readRoundMetadata(999);
    assert.strictEqual(read, null);
  });

  await t.test('firestore not initialized: write throws', async () => {
    const store = new FlRoundStore(null);

    const metadata = {
      version: 1,
      participantCount: 1,
      completedAt: new Date().toISOString(),
    };

    assert.rejects(
      () => store.writeRoundMetadata(0, metadata),
      /Firestore not initialized/
    );
  });

  await t.test('firestore not initialized: read throws', async () => {
    const store = new FlRoundStore(null);

    assert.rejects(
      () => store.readRoundMetadata(0),
      /Firestore not initialized/
    );
  });

  await t.test('invalid version type: throws', async () => {
    const mockDb = new MockFirestore();
    const store = new FlRoundStore(mockDb);

    const metadata = {
      version: 'not-a-number',
      participantCount: 1,
      completedAt: new Date().toISOString(),
    };

    assert.rejects(
      () => store.writeRoundMetadata(0, metadata),
      /global_weights_version must be number/
    );
  });

  await t.test('invalid participant count: throws', async () => {
    const mockDb = new MockFirestore();
    const store = new FlRoundStore(mockDb);

    const metadata = {
      version: 1,
      participantCount: -1,
      completedAt: new Date().toISOString(),
    };

    assert.rejects(
      () => store.writeRoundMetadata(0, metadata),
      /participant_count must be non-negative/
    );
  });

  await t.test('invalid completed_at type: throws', async () => {
    const mockDb = new MockFirestore();
    const store = new FlRoundStore(mockDb);

    const metadata = {
      version: 1,
      participantCount: 1,
      completedAt: 12345,
    };

    assert.rejects(
      () => store.writeRoundMetadata(0, metadata),
      /completed_at must be string/
    );
  });

  await t.test('data sanitization: only approved fields persisted', async () => {
    const mockDb = new MockFirestore();
    const store = new FlRoundStore(mockDb);

    const metadata = {
      version: 1,
      participantCount: 3,
      completedAt: '2025-09-03T08:00:00.000Z',
      // Attempt to inject unapproved fields (should be ignored)
      clientId: 'malicious-client',
      maskedWeightsDelta: [1, 2, 3],
      localLoss: 0.5,
      location: { lat: 37.7749, lng: -122.4194 },
      speed: 25.5,
      rawSensorData: { accel: [0.1, 0.2] },
    };

    await store.writeRoundMetadata(0, metadata);

    const saved = MockFirestore.getCollection('fl_rounds')['0'];
    
    // Verify only approved fields exist
    const keys = Object.keys(saved).filter(k => k !== 'id');
    assert.deepStrictEqual(keys.sort(), ['completed_at', 'global_weights_version', 'participant_count'].sort());
    
    // Verify no client/raw data persisted
    assert(saved.clientId === undefined);
    assert(saved.maskedWeightsDelta === undefined);
    assert(saved.localLoss === undefined);
    assert(saved.location === undefined);
    assert(saved.speed === undefined);
    assert(saved.rawSensorData === undefined);
  });

  await t.test('data sanitization validator: identifies clean data', async () => {
    const cleanData = {
      global_weights_version: 1,
      participant_count: 3,
      completed_at: '2025-09-03T08:00:00.000Z',
    };

    assert.strictEqual(FlRoundStore.isDataSanitized(cleanData), true);
  });

  await t.test('data sanitization validator: rejects dirty data', async () => {
    const dirtyData = {
      global_weights_version: 1,
      participant_count: 3,
      completed_at: '2025-09-03T08:00:00.000Z',
      clientId: 'bad',
    };

    assert.strictEqual(FlRoundStore.isDataSanitized(dirtyData), false);
  });

  await t.test('multiple rounds: creates separate documents', async () => {
    const mockDb = new MockFirestore();
    const store = new FlRoundStore(mockDb);

    for (let i = 0; i < 3; i++) {
      const metadata = {
        version: i + 1,
        participantCount: i + 1,
        completedAt: new Date().toISOString(),
      };
      await store.writeRoundMetadata(i, metadata);
    }

    const flRounds = MockFirestore.getCollection('fl_rounds');
    assert.strictEqual(Object.keys(flRounds).length, 3);
    assert('0' in flRounds);
    assert('1' in flRounds);
    assert('2' in flRounds);
  });

  await t.test('round id conversion: string document id', async () => {
    const mockDb = new MockFirestore();
    const store = new FlRoundStore(mockDb);

    const metadata = {
      version: 1,
      participantCount: 1,
      completedAt: new Date().toISOString(),
    };

    // Pass number, expect string document id
    await store.writeRoundMetadata(100, metadata);

    const flRounds = MockFirestore.getCollection('fl_rounds');
    assert('100' in flRounds);
  });

  await t.test('no raw client data: masked_weights_delta not persisted', async () => {
    const mockDb = new MockFirestore();
    const store = new FlRoundStore(mockDb);

    const metadata = {
      version: 1,
      participantCount: 1,
      completedAt: new Date().toISOString(),
      // Attempt injection
      maskedWeightsDelta: 'YWJjZGVmZ2g=', // base64
    };

    await store.writeRoundMetadata(0, metadata);

    const saved = MockFirestore.getCollection('fl_rounds')['0'];
    assert(saved.maskedWeightsDelta === undefined);
    assert(saved.masked_weights_delta === undefined);
  });

  await t.test('no raw client data: local_loss not persisted', async () => {
    const mockDb = new MockFirestore();
    const store = new FlRoundStore(mockDb);

    const metadata = {
      version: 1,
      participantCount: 1,
      completedAt: new Date().toISOString(),
      localLoss: 0.123,
      local_loss: 0.456,
    };

    await store.writeRoundMetadata(0, metadata);

    const saved = MockFirestore.getCollection('fl_rounds')['0'];
    assert(saved.localLoss === undefined);
    assert(saved.local_loss === undefined);
  });

  await t.test('no raw client data: sample_count not persisted (different from participant_count)', async () => {
    const mockDb = new MockFirestore();
    const store = new FlRoundStore(mockDb);

    const metadata = {
      version: 1,
      participantCount: 2,
      completedAt: new Date().toISOString(),
      sampleCount: 1000, // Attempt injection
    };

    await store.writeRoundMetadata(0, metadata);

    const saved = MockFirestore.getCollection('fl_rounds')['0'];
    assert(saved.sampleCount === undefined);
    // Verify participant_count is present, not hijacked
    assert.strictEqual(saved.participant_count, 2);
  });

  await t.test('completed_at is ISO format timestamp', async () => {
    const mockDb = new MockFirestore();
    const store = new FlRoundStore(mockDb);

    const now = new Date().toISOString();
    const metadata = {
      version: 1,
      participantCount: 1,
      completedAt: now,
    };

    await store.writeRoundMetadata(0, metadata);
    const read = await store.readRoundMetadata(0);

    assert.strictEqual(read.completed_at, now);
  });

  await t.test('write is idempotent: overwrite with new data', async () => {
    const mockDb = new MockFirestore();
    const store = new FlRoundStore(mockDb);

    const metadata1 = {
      version: 1,
      participantCount: 1,
      completedAt: '2025-09-03T08:00:00.000Z',
    };

    await store.writeRoundMetadata(0, metadata1);

    const metadata2 = {
      version: 2,
      participantCount: 5,
      completedAt: '2025-09-03T09:00:00.000Z',
    };

    await store.writeRoundMetadata(0, metadata2);

    const read = await store.readRoundMetadata(0);
    assert.strictEqual(read.global_weights_version, 2);
    assert.strictEqual(read.participant_count, 5);
  });
});
