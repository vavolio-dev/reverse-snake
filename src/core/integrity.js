import { getLevelConfig } from './constants.js';
import { computeLureScore, computeStageClearScore } from './scoring.js';

const PROTOCOL_SALT = 'RSNK25$NOKIA3310#GUARD';

/**
 * Deterministic 64-bit hex digest mixer shared identically between client and Edge Function.
 */
export function hashPairHex(seedHex, message) {
  const input = `${seedHex}|${PROTOCOL_SALT}|${message}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i) & 0xffff;
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + ((i & 0xff) << 8)), 0x85ebca6b) >>> 0;
    h1 = ((h1 << 13) | (h1 >>> 19)) >>> 0;
    h2 = Math.imul(h2 ^ (h1 >>> 11), 0xc2b2ae35) >>> 0;
  }
  const p1 = (h1 ^ (h2 >>> 16)) >>> 0;
  const p2 = (h2 ^ (h1 >>> 13)) >>> 0;
  return p1.toString(16).padStart(8, '0') + p2.toString(16).padStart(8, '0');
}

/**
 * Returns exact physical ceiling and timing rules for a given stage level.
 */
export function getStagePhysicsBounds(level) {
  const lvl = Math.max(1, Math.floor(Number(level) || 1));
  const cfg = getLevelConfig(lvl);
  let maxPossibleLength = 620;
  if (lvl === 1 || lvl === 2) maxPossibleLength = 624;
  else if (lvl === 3) maxPossibleLength = 616;
  else if (lvl === 4) maxPossibleLength = 612;
  else if (lvl === 5) maxPossibleLength = 615;

  return {
    level: lvl,
    startLength: cfg.startLength,
    growthPerBait: cfg.growthPerBait,
    maxPossibleLength,
  };
}

/**
 * Pure server-equivalent plausibility validator for stage checkpoints and final submissions.
 */
export function verifyStagePlausibility({
  mode,
  level,
  reportedLength,
  reportedScore,
  accumulatedBankedScore = 0,
  lureTimeMs,
  pickups,
  throws,
  eaten,
  bugSteps,
  snakeSteps,
  serverElapsedMs,
}) {
  const bounds = getStagePhysicsBounds(level);
  const minLen = mode === 'checkpoint' ? bounds.startLength - 1 : bounds.startLength;
  if (reportedLength < minLen || reportedLength > bounds.maxPossibleLength) {
    return { valid: false, reason: 'implausible_length' };
  }

  const gained = Math.max(0, reportedLength - bounds.startLength);
  if (
    eaten < 0 ||
    pickups < 0 ||
    throws < eaten ||
    throws > 1 + pickups ||
    gained > eaten * bounds.growthPerBait ||
    bugSteps < 0
  ) {
    return { valid: false, reason: 'implausible_bait_economy' };
  }

  const extraSpawns = Math.max(0, pickups - 2);
  if (mode === 'checkpoint') {
    if (snakeSteps < Math.max(1, eaten)) {
      return { valid: false, reason: 'implausible_steps' };
    }
    const minRequiredMs = Math.max(
      2000,
      Math.floor(2000 + Math.max(extraSpawns * 3200, snakeSteps * 96) * 0.78)
    );
    if (serverElapsedMs < minRequiredMs) {
      return { valid: false, reason: 'stage_too_fast', minRequiredMs };
    }
    if (lureTimeMs < 0 || lureTimeMs > serverElapsedMs + 3000) {
      return { valid: false, reason: 'implausible_lure_time' };
    }
    const expectedStageScore = computeStageClearScore({
      finalLength: reportedLength,
      level: bounds.level,
      lureTimeMs,
    });
    if (Math.abs(reportedScore - expectedStageScore) > 1) {
      return { valid: false, reason: 'stage_score_mismatch' };
    }
    return { valid: true };
  }

  if (snakeSteps < eaten || bugSteps + snakeSteps < 1) {
    return { valid: false, reason: 'implausible_steps' };
  }
  const minRequiredMs = Math.max(
    1500,
    Math.floor(1500 + Math.max(extraSpawns * 3200, eaten * 96) * 0.78)
  );
  if (serverElapsedMs < minRequiredMs) {
    return { valid: false, reason: 'run_too_fast', minRequiredMs };
  }
  if (lureTimeMs < 0 || lureTimeMs > serverElapsedMs + 3000) {
    return { valid: false, reason: 'implausible_lure_time' };
  }
  const expectedTotal = accumulatedBankedScore + computeLureScore(lureTimeMs);
  if (Math.abs(reportedScore - expectedTotal) > 1 || reportedScore < 0 || reportedScore > 500000) {
    return { valid: false, reason: 'total_score_mismatch' };
  }
  return { valid: true };
}

/**
 * Closure-isolated run ledger that tracks genuine simulation ticks and seals stage/final digests.
 * Direct mutations to `state.totalScore`, `state.level`, or `state.levelBestLength` outside the
 * simulation ticks diverge from this private ledger and invalidate cloud submission.
 */
export function createRunIntegrityTracker() {
  let tainted = false;
  let runId = '';
  let nonce = '';
  let token = '';
  let chainDigest = '';

  let verifiedLevel = 1;
  let verifiedBankedScore = 0;
  let stageCleared = false;

  // Current attempt counters
  let attemptPickups = 0;
  let attemptThrows = 0;
  let attemptEaten = 0;
  let attemptBugSteps = 0;
  let attemptSnakeSteps = 0;
  let attemptPeakLength = 5;

  // Best attempt snapshot within the current level (supports Extra Life retries cleanly)
  let bestAttempt = {
    pickups: 0,
    throws: 0,
    eaten: 0,
    peakLength: 5,
  };
  let stageTotalBugSteps = 0;
  let stageTotalSnakeSteps = 0;

  // Buffered stage messages if `/start` resolves after an early checkpoint
  let recordedMessages = [];

  function syncBestAttempt() {
    if (
      attemptPeakLength > bestAttempt.peakLength ||
      (attemptPeakLength === bestAttempt.peakLength && attemptEaten > bestAttempt.eaten)
    ) {
      bestAttempt = {
        pickups: attemptPickups,
        throws: attemptThrows,
        eaten: attemptEaten,
        peakLength: attemptPeakLength,
      };
    }
  }

  function resetAttemptCounters(startLen) {
    attemptPickups = 0;
    attemptThrows = 0;
    attemptEaten = 0;
    attemptBugSteps = 0;
    attemptSnakeSteps = 0;
    attemptPeakLength = startLen;
  }

  return Object.freeze({
    onRunReset(level = 1, startLength = 5) {
      tainted = level !== 1;
      runId = '';
      nonce = '';
      token = '';
      chainDigest = '';
      verifiedLevel = 1;
      verifiedBankedScore = 0;
      stageCleared = false;
      recordedMessages = [];
      resetAttemptCounters(startLength);
      bestAttempt = {
        pickups: 0,
        throws: 0,
        eaten: 0,
        peakLength: startLength,
      };
      stageTotalBugSteps = 0;
      stageTotalSnakeSteps = 0;
    },

    onStageStart(level, startLength) {
      if (tainted) return;
      if (level === verifiedLevel && !stageCleared) {
        // Legitimate Extra Life retry on the same stage
        syncBestAttempt();
        resetAttemptCounters(startLength);
        return;
      }
      if (level === verifiedLevel + 1 && stageCleared) {
        // Legitimate advance after clearing previous stage
        verifiedLevel = level;
        stageCleared = false;
        resetAttemptCounters(startLength);
        bestAttempt = {
          pickups: 0,
          throws: 0,
          eaten: 0,
          peakLength: startLength,
        };
        stageTotalBugSteps = 0;
        stageTotalSnakeSteps = 0;
        return;
      }
      // Out-of-order stage jump!
      tainted = true;
    },

    attachSession(session) {
      if (!session?.runId || !session?.nonce || !session?.token) return false;
      runId = String(session.runId);
      nonce = String(session.nonce);
      token = String(session.token);
      chainDigest = hashPairHex(nonce, 'INIT:1');
      for (const msg of recordedMessages) {
        chainDigest = hashPairHex(chainDigest, msg);
      }
      return true;
    },

    updateToken(nextToken) {
      if (nextToken && typeof nextToken === 'string') {
        token = nextToken;
      }
    },

    getSession() {
      return runId && token ? { runId, token } : null;
    },

    markTainted() {
      tainted = true;
    },

    isTainted() {
      return tainted;
    },

    onBugStep() {
      if (tainted) return;
      attemptBugSteps += 1;
      stageTotalBugSteps += 1;
    },

    onSnakeStep(currentLength) {
      if (tainted) return;
      attemptSnakeSteps += 1;
      stageTotalSnakeSteps += 1;
      if (typeof currentLength === 'number' && currentLength > attemptPeakLength) {
        attemptPeakLength = currentLength;
      }
      syncBestAttempt();
    },

    onSnakeLengthObserved(currentLength) {
      if (tainted) return;
      if (typeof currentLength === 'number' && currentLength > attemptPeakLength) {
        attemptPeakLength = currentLength;
      }
      syncBestAttempt();
    },

    onAmmoPickup() {
      if (tainted) return;
      attemptPickups += 1;
      syncBestAttempt();
    },

    onBaitThrown() {
      if (tainted) return;
      attemptThrows += 1;
      if (attemptThrows > 1 + attemptPickups) {
        tainted = true;
        return;
      }
      syncBestAttempt();
    },

    onBaitEaten(currentLength) {
      if (tainted) return;
      attemptEaten += 1;
      if (attemptEaten > attemptThrows) {
        tainted = true;
        return;
      }
      if (typeof currentLength === 'number' && currentLength > attemptPeakLength) {
        attemptPeakLength = currentLength;
      }
      syncBestAttempt();
    },

    sealStageClear({ level, finalLength, stageScore, lureTimeMs, debugTainted = false }) {
      if (tainted || debugTainted || stageCleared || level !== verifiedLevel) {
        tainted = true;
        return null;
      }

      const bounds = getStagePhysicsBounds(level);
      const cleanLen = Math.floor(Number(finalLength) || 0);
      const cleanLureMs = Math.max(0, Math.floor(Number(lureTimeMs) || 0));
      const cleanStageScore = Math.floor(Number(stageScore) || 0);
      const gained = Math.max(0, cleanLen - bounds.startLength);

      if (
        cleanLen < bounds.startLength - 1 ||
        cleanLen > attemptPeakLength ||
        cleanLen > bounds.maxPossibleLength ||
        gained > attemptEaten * bounds.growthPerBait ||
        attemptSnakeSteps < Math.max(1, attemptEaten)
      ) {
        tainted = true;
        return null;
      }

      const expectedScore = computeStageClearScore({
        finalLength: cleanLen,
        level,
        lureTimeMs: cleanLureMs,
      });
      if (Math.abs(cleanStageScore - expectedScore) > 1) {
        tainted = true;
        return null;
      }

      const stageMsg = `STAGE:${level}:${cleanLen}:${cleanStageScore}:${cleanLureMs}:${attemptPickups}:${attemptThrows}:${attemptEaten}:${attemptBugSteps}:${attemptSnakeSteps}`;
      recordedMessages.push(stageMsg);
      if (chainDigest) {
        chainDigest = hashPairHex(chainDigest, stageMsg);
      }

      verifiedBankedScore += cleanStageScore;
      stageCleared = true;

      return {
        level,
        finalLength: cleanLen,
        stageScore: cleanStageScore,
        lureTimeMs: cleanLureMs,
        pickups: attemptPickups,
        throws: attemptThrows,
        eaten: attemptEaten,
        bugSteps: attemptBugSteps,
        snakeSteps: attemptSnakeSteps,
        buildSignedRequest() {
          if (tainted || !runId || !token || !chainDigest) return null;
          return {
            action: 'checkpoint',
            runId,
            token,
            level,
            finalLength: cleanLen,
            stageScore: cleanStageScore,
            lureTimeMs: cleanLureMs,
            pickups: attemptPickups,
            throws: attemptThrows,
            eaten: attemptEaten,
            bugSteps: attemptBugSteps,
            snakeSteps: attemptSnakeSteps,
            digest: chainDigest,
          };
        },
      };
    },

    sealGameOver({
      level,
      bestLength,
      totalScore,
      availablePoints = 0,
      stageLureTimeMs,
      debugTainted = false,
    }) {
      if (tainted || debugTainted || level !== verifiedLevel) {
        tainted = true;
        return null;
      }

      syncBestAttempt();
      const bounds = getStagePhysicsBounds(level);
      const cleanBestLen = Math.floor(Number(bestLength) || 0);
      const cleanScore = Math.floor(Number(totalScore) || 0);
      const cleanAvail = Math.max(0, Math.floor(Number(availablePoints) || 0));
      const cleanLureMs = Math.max(0, Math.floor(Number(stageLureTimeMs) || 0));
      const gained = Math.max(0, cleanBestLen - bounds.startLength);

      if (
        cleanBestLen < bounds.startLength ||
        cleanBestLen > bestAttempt.peakLength ||
        cleanBestLen > bounds.maxPossibleLength ||
        gained > bestAttempt.eaten * bounds.growthPerBait ||
        cleanAvail > cleanScore ||
        stageTotalBugSteps + stageTotalSnakeSteps < 1
      ) {
        tainted = true;
        return null;
      }

      const expectedScore = verifiedBankedScore + computeLureScore(cleanLureMs);
      if (Math.abs(cleanScore - expectedScore) > 1) {
        tainted = true;
        return null;
      }

      const peakPickups = bestAttempt.pickups;
      const peakThrows = bestAttempt.throws;
      const peakEaten = bestAttempt.eaten;
      const bugSteps = stageTotalBugSteps;
      const snakeSteps = stageTotalSnakeSteps;

      const finalMsg = `FINAL:${level}:${cleanBestLen}:${cleanScore}:${cleanAvail}:${cleanLureMs}:${peakPickups}:${peakThrows}:${peakEaten}:${bugSteps}:${snakeSteps}`;

      return {
        level,
        bestLength: cleanBestLen,
        score: cleanScore,
        availablePoints: cleanAvail,
        finalLureMs: cleanLureMs,
        peakPickups,
        peakThrows,
        peakEaten,
        bugSteps,
        snakeSteps,
        buildSignedSubmission(playerId) {
          if (tainted || !runId || !token || !chainDigest) return null;
          const finalDigest = hashPairHex(chainDigest, finalMsg);
          return {
            action: 'submit',
            runId,
            token,
            playerId: String(playerId || ''),
            level,
            bestLength: cleanBestLen,
            score: cleanScore,
            availablePoints: cleanAvail,
            finalLureMs: cleanLureMs,
            peakPickups,
            peakThrows,
            peakEaten,
            bugSteps,
            snakeSteps,
            digest: finalDigest,
          };
        },
      };
    },
  });
}
