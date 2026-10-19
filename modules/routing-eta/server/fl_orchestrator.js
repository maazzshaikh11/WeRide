/**
 * FL Round Orchestrator (Person D, F4.1).
 * 
 * Orchestrates FL training rounds:
 * - Maintains round state (submissions, version tracking)
 * - Collects client submissions until timeout or completion
 * - Aggregates submissions using F3.1 aggregator
 * - Publishes new global weights
 */

import { aggregator } from './fedopt.js';

/**
 * Round state tracker.
 * Stores submissions received during a round and metadata.
 */
class RoundState {
  constructor(roundId, timeoutMs = 5000) {
    this.roundId = roundId;
    this.submissions = [];
    this.timeoutMs = timeoutMs;
    this.startedAt = Date.now();
    this.completed = false;
    this.completedAt = null;
    this.version = null;
    this.participantCount = 0;
  }

  /**
   * Check if the round has timed out.
   */
  hasTimedOut() {
    return Date.now() - this.startedAt >= this.timeoutMs;
  }

  /**
   * Add a submission to the round.
   * @param {Object} submission - {clientId, maskedDelta, sampleCount}
   */
  addSubmission(submission) {
    if (this.completed) {
      throw new Error('Round already completed');
    }
    this.submissions.push(submission);
  }

  /**
   * Get submissions received so far.
   */
  getSubmissions() {
    return this.submissions;
  }

  /**
   * Mark the round as completed.
   */
  complete(version, participantCount) {
    this.completed = true;
    this.completedAt = new Date().toISOString();
    this.version = version;
    this.participantCount = participantCount;
  }

  /**
   * Get round metadata for logging.
   */
  getMetadata() {
    return {
      roundId: this.roundId,
      participantCount: this.participantCount,
      version: this.version,
      completedAt: this.completedAt,
    };
  }
}

/**
 * FL Round Orchestrator.
 * Manages round lifecycle and state.
 */
export class FlRoundOrchestrator {
  constructor() {
    this.currentRound = null;
    this.completedRounds = [];
    this.roundLog = [];
  }

  /**
   * Start a new FL round.
   * @param {number} roundId - Round identifier
   * @param {number} timeoutMs - Timeout for submissions (default 5000ms)
   * @returns {RoundState}
   */
  startRound(roundId, timeoutMs = 5000) {
    if (this.currentRound && !this.currentRound.completed) {
      throw new Error(`Round ${this.currentRound.roundId} already in progress`);
    }

    this.currentRound = new RoundState(roundId, timeoutMs);
    return this.currentRound;
  }

  /**
   * Add a submission to the current round.
   * @param {Object} submission - {clientId, maskedDelta, sampleCount}
   * @throws {Error} if no round is active
   */
  addSubmissionToRound(submission) {
    if (!this.currentRound) {
      throw new Error('No round in progress');
    }
    this.currentRound.addSubmission(submission);
  }

  /**
   * Aggregate the current round and complete it.
   * Aggregates all submissions received so far, even if timeout not reached or participation incomplete.
   * @returns {Object} {globalWeightsVersion, participantCount, metadata}
   * @throws {Error} if no round is active or aggregation fails
   */
  aggregateRound() {
    if (!this.currentRound) {
      throw new Error('No round in progress');
    }

    if (this.currentRound.completed) {
      throw new Error(`Round ${this.currentRound.roundId} already aggregated`);
    }

    const submissions = this.currentRound.getSubmissions();

    // Aggregation can happen with partial participation
    if (submissions.length === 0) {
      throw new Error('Cannot aggregate round with no submissions');
    }

    // Initialize aggregator on first submission (from this orchestrator instance)
    if (aggregator.globalWeights.length === 0 && submissions.length > 0) {
      const modelSize = submissions[0].maskedDelta.length;
      aggregator.initialize(modelSize);
    }

    try {
      aggregator.aggregate(submissions);
    } catch (err) {
      throw new Error(`Aggregation failed: ${err.message}`);
    }

    const { globalWeightsVersion, globalWeights } = aggregator.getState();
    const participantCount = submissions.length;

    // Mark round as completed
    this.currentRound.complete(globalWeightsVersion, participantCount);

    // Log round completion
    const metadata = this.currentRound.getMetadata();
    this.roundLog.push(metadata);
    this.completedRounds.push(this.currentRound);

    return {
      globalWeightsVersion,
      participantCount,
      metadata,
    };
  }

  /**
   * Get current round state.
   */
  getCurrentRound() {
    return this.currentRound;
  }

  /**
   * Get round log (completed rounds).
   */
  getRoundLog() {
    return this.roundLog;
  }

  /**
   * Get metadata about a specific round.
   */
  getRoundMetadata(roundId) {
    return this.roundLog.find(r => r.roundId === roundId);
  }

  /**
   * Reset orchestrator state (for testing).
   */
  reset() {
    this.currentRound = null;
    this.completedRounds = [];
    this.roundLog = [];
  }
}

// Singleton instance for the server
export const orchestrator = new FlRoundOrchestrator();
