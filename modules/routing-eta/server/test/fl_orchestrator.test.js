import { test } from 'node:test';
import assert from 'node:assert';
import { FlRoundOrchestrator } from '../fl_orchestrator.js';
import { FedOptAggregator, aggregator as globalAggregator } from '../fedopt.js';

test('FL Round Orchestrator (F4.1)', async (t) => {
  // Helper: reset global aggregator before each test
  async function withCleanAggregator(testFn) {
    globalAggregator.reset();
    await testFn();
  }

  await t.test('start round: creates new round state', async () => {
    await withCleanAggregator(async () => {
      const orchestrator = new FlRoundOrchestrator();
      const round = orchestrator.startRound(0, 5000);

      assert.strictEqual(round.roundId, 0);
      assert.strictEqual(round.submissions.length, 0);
      assert.strictEqual(round.completed, false);
    });
  });

  await t.test('add submission to round: appends submission', async () => {
    await withCleanAggregator(async () => {
      const orchestrator = new FlRoundOrchestrator();
      orchestrator.startRound(0);

      const submission = {
        clientId: 'client-1',
        maskedDelta: new Float32Array([0.1, 0.2, 0.3]),
        sampleCount: 100,
      };

      orchestrator.addSubmissionToRound(submission);

      const round = orchestrator.getCurrentRound();
      assert.strictEqual(round.submissions.length, 1);
      assert.deepStrictEqual(round.submissions[0].clientId, 'client-1');
    });
  });

  await t.test('cannot add submission when no round in progress', async () => {
    await withCleanAggregator(async () => {
      const orchestrator = new FlRoundOrchestrator();

      const submission = {
        clientId: 'client-1',
        maskedDelta: new Float32Array([0.1]),
        sampleCount: 10,
      };

      assert.throws(
        () => orchestrator.addSubmissionToRound(submission),
        /No round in progress/
      );
    });
  });

  await t.test('cannot start two rounds simultaneously', async () => {
    await withCleanAggregator(async () => {
      const orchestrator = new FlRoundOrchestrator();
      orchestrator.startRound(0);

      assert.throws(
        () => orchestrator.startRound(1),
        /already in progress/
      );
    });
  });

  await t.test('round metadata: contains roundId, participantCount, version', async () => {
    await withCleanAggregator(async () => {
      const orchestrator = new FlRoundOrchestrator();
      orchestrator.startRound(0);

      orchestrator.addSubmissionToRound({
        clientId: 'client-1',
        maskedDelta: new Float32Array([0.1]),
        sampleCount: 100,
      });

      const result = orchestrator.aggregateRound();

      assert(result.metadata !== undefined);
      assert.strictEqual(result.metadata.roundId, 0);
      assert.strictEqual(result.metadata.participantCount, 1);
      assert(result.metadata.version !== undefined);
      assert(result.metadata.completedAt !== undefined);
    });
  });

  await t.test('cannot aggregate twice: prevents double aggregation', async () => {
    await withCleanAggregator(async () => {
      const orchestrator = new FlRoundOrchestrator();
      orchestrator.startRound(0);

      orchestrator.addSubmissionToRound({
        clientId: 'client-1',
        maskedDelta: new Float32Array([0.1]),
        sampleCount: 100,
      });

      // First aggregation succeeds
      orchestrator.aggregateRound();

      // Second aggregation should fail
      assert.throws(
        () => orchestrator.aggregateRound(),
        /already aggregated/
      );
    });
  });

  await t.test('cannot aggregate with no submissions', async () => {
    await withCleanAggregator(async () => {
      const orchestrator = new FlRoundOrchestrator();
      orchestrator.startRound(0);

      // No submissions added
      assert.throws(
        () => orchestrator.aggregateRound(),
        /no submissions/
      );
    });
  });

  await t.test('round log: tracks completed rounds', async () => {
    await withCleanAggregator(async () => {
      const orchestrator = new FlRoundOrchestrator();

      // Complete 2 rounds
      for (let roundId = 0; roundId < 2; roundId++) {
        orchestrator.startRound(roundId);
        orchestrator.addSubmissionToRound({
          clientId: `client-${roundId}`,
          maskedDelta: new Float32Array([0.1]),
          sampleCount: 100,
        });
        orchestrator.aggregateRound();
      }

      const log = orchestrator.getRoundLog();
      assert.strictEqual(log.length, 2);
      assert.strictEqual(log[0].roundId, 0);
      assert.strictEqual(log[1].roundId, 1);
    });
  });

  await t.test('get round metadata: retrieves specific round info', async () => {
    await withCleanAggregator(async () => {
      const orchestrator = new FlRoundOrchestrator();
      orchestrator.startRound(5);

      orchestrator.addSubmissionToRound({
        clientId: 'client-1',
        maskedDelta: new Float32Array([0.1]),
        sampleCount: 100,
      });

      orchestrator.aggregateRound();

      const metadata = orchestrator.getRoundMetadata(5);
      assert.strictEqual(metadata.roundId, 5);
      assert.strictEqual(metadata.participantCount, 1);
    });
  });

  await t.test('deterministic synthetic round: 3 non-IID clients collected', async () => {
    await withCleanAggregator(async () => {
      const orchestrator = new FlRoundOrchestrator();
      
      orchestrator.startRound(0);

      // Deterministic non-IID clients:
      // Client 1: strong feature 0, weak feature 1
      // Client 2: weak feature 0, strong feature 1
      // Client 3: balanced features
      const client1Delta = new Float32Array([0.5, 0.1]);
      const client2Delta = new Float32Array([0.1, 0.5]);
      const client3Delta = new Float32Array([0.3, 0.3]);

      orchestrator.addSubmissionToRound({
        clientId: 'synthetic-client-1',
        maskedDelta: client1Delta,
        sampleCount: 100,
      });

      orchestrator.addSubmissionToRound({
        clientId: 'synthetic-client-2',
        maskedDelta: client2Delta,
        sampleCount: 100,
      });

      orchestrator.addSubmissionToRound({
        clientId: 'synthetic-client-3',
        maskedDelta: client3Delta,
        sampleCount: 100,
      });

      const round = orchestrator.getCurrentRound();
      assert.strictEqual(round.submissions.length, 3);

      // Verify client IDs are correct
      assert.strictEqual(round.submissions[0].clientId, 'synthetic-client-1');
      assert.strictEqual(round.submissions[1].clientId, 'synthetic-client-2');
      assert.strictEqual(round.submissions[2].clientId, 'synthetic-client-3');

      // Verify sample counts (deterministic)
      assert.strictEqual(round.submissions[0].sampleCount, 100);
      assert.strictEqual(round.submissions[1].sampleCount, 100);
      assert.strictEqual(round.submissions[2].sampleCount, 100);
    });
  });

  await t.test('deterministic round produces consistent version increment', async () => {
    await withCleanAggregator(async () => {
      const orchestrator = new FlRoundOrchestrator();
      
      orchestrator.startRound(0);

      // Add 3 submissions
      for (let i = 0; i < 3; i++) {
        orchestrator.addSubmissionToRound({
          clientId: `client-${i}`,
          maskedDelta: new Float32Array([0.1, 0.2]),
          sampleCount: 50,
        });
      }

      const result = orchestrator.aggregateRound();

      // Version should increment from initial 0 to 1
      assert.strictEqual(result.globalWeightsVersion, 1);
      assert.strictEqual(result.participantCount, 3);
    });
  });

  await t.test('multiple sequential rounds: version tracking', async () => {
    await withCleanAggregator(async () => {
      const orchestrator = new FlRoundOrchestrator();
      const versions = [];

      for (let roundId = 0; roundId < 3; roundId++) {
        orchestrator.startRound(roundId);

        orchestrator.addSubmissionToRound({
          clientId: `client-${roundId}`,
          maskedDelta: new Float32Array([0.1]),
          sampleCount: 100,
        });

        const result = orchestrator.aggregateRound();
        versions.push(result.globalWeightsVersion);
      }

      // Versions should increase: 1, 2, 3
      assert.deepStrictEqual(versions, [1, 2, 3]);
    });
  });

  await t.test('timeout detection: hasTimedOut returns true after timeout', async () => {
    await withCleanAggregator(async () => {
      const orchestrator = new FlRoundOrchestrator();
      const timeoutMs = 100;

      orchestrator.startRound(0, timeoutMs);
      const round = orchestrator.getCurrentRound();

      // Should not be timed out immediately
      assert.strictEqual(round.hasTimedOut(), false);

      // Wait for timeout
      await new Promise(resolve => setTimeout(resolve, timeoutMs + 50));

      // Should be timed out now
      assert.strictEqual(round.hasTimedOut(), true);
    });
  });

  await t.test('round state isolation: new round is independent', async () => {
    await withCleanAggregator(async () => {
      const orchestrator = new FlRoundOrchestrator();

      // Complete first round
      orchestrator.startRound(0);
      orchestrator.addSubmissionToRound({
        clientId: 'client-1',
        maskedDelta: new Float32Array([0.1]),
        sampleCount: 100,
      });
      orchestrator.aggregateRound();

      // Start second round
      orchestrator.startRound(1);
      const round2 = orchestrator.getCurrentRound();

      // New round should have no submissions
      assert.strictEqual(round2.submissions.length, 0);
      assert.strictEqual(round2.completed, false);
    });
  });

  await t.test('reset: clears all round state', async () => {
    await withCleanAggregator(async () => {
      const orchestrator = new FlRoundOrchestrator();

      orchestrator.startRound(0);
      orchestrator.addSubmissionToRound({
        clientId: 'client-1',
        maskedDelta: new Float32Array([0.1]),
        sampleCount: 100,
      });
      orchestrator.aggregateRound();

      orchestrator.reset();

      assert.strictEqual(orchestrator.getCurrentRound(), null);
      assert.strictEqual(orchestrator.getRoundLog().length, 0);
    });
  });

  await t.test('partial participation: 2 of 3 clients submit', async () => {
    await withCleanAggregator(async () => {
      const orchestrator = new FlRoundOrchestrator();
      orchestrator.startRound(0, 100);

      // Only 2 clients submit
      orchestrator.addSubmissionToRound({
        clientId: 'client-1',
        maskedDelta: new Float32Array([0.1, 0.2]),
        sampleCount: 50,
      });

      orchestrator.addSubmissionToRound({
        clientId: 'client-2',
        maskedDelta: new Float32Array([0.2, 0.3]),
        sampleCount: 50,
      });

      const result = orchestrator.aggregateRound();

      // Should aggregate successfully with 2 participants
      assert.strictEqual(result.participantCount, 2);
      assert.strictEqual(result.globalWeightsVersion, 1);
    });
  });

  await t.test('complete deterministic synthetic round with actual aggregation', async () => {
    await withCleanAggregator(async () => {
      const orchestrator = new FlRoundOrchestrator();
      
      orchestrator.startRound(0);

      // Three deterministic non-IID clients
      // Non-IID: different data distributions
      const delta1 = new Float32Array([0.5, 0.1]);  // Emphasizes first parameter
      const delta2 = new Float32Array([0.1, 0.5]);  // Emphasizes second parameter
      const delta3 = new Float32Array([0.3, 0.3]);  // Balanced

      orchestrator.addSubmissionToRound({
        clientId: 'client-1',
        maskedDelta: delta1,
        sampleCount: 100,
      });

      orchestrator.addSubmissionToRound({
        clientId: 'client-2',
        maskedDelta: delta2,
        sampleCount: 100,
      });

      orchestrator.addSubmissionToRound({
        clientId: 'client-3',
        maskedDelta: delta3,
        sampleCount: 100,
      });

      const result = orchestrator.aggregateRound();

      // Verify the round produced consistent results
      assert.strictEqual(result.participantCount, 3);
      assert.strictEqual(result.globalWeightsVersion, 1);
      assert(result.metadata.completedAt !== undefined);
      
      // Verify metadata reflects the 3 participants
      assert.strictEqual(result.metadata.participantCount, 3);
    });
  });
});
