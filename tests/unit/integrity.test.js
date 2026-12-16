import {
  describe,
  it,
  expect,
} from 'vitest';

import {
  GRID_COLS,
  GRID_ROWS,
  GAME_STATUS,
  GAME_VERSION,
  INITIAL_THROW_POWER,
  DEFAULT_MAX_ACTIVE_BAITS,
  DEFAULT_STARTING_LIVES,
  BAIT_SLOWDOWN_PERCENT,
  MIN_SNAKE_TICK_MS,
  RUN_COUNTDOWN_MS,
  GAME_OVER_TIMEOUT_MS,
  SCORE_CONFIG,
  SHED_FILL_THRESHOLD,
  SHED_BAITS_PER_DROP,
  getLevelConfig,
} from '../../src/core/constants.js';
import {
  createGameState,
  startStage,
  triggerDropBait,
  stepBug,
  stepSnake,
  applyDebugState,
  openShop,
  proceedFromShop,
} from '../../src/core/engine.js';
import { SHOP_CATALOG } from '../../src/core/shop.js';
import {
  createRunIntegrityTracker,
  hashPairHex,
  verifyStagePlausibility,
} from '../../src/core/integrity.js';

describe('v2.5 Anti-Cheat Integrity, Physics Plausibility & Tamper Resistance', () => {
  it('freezes static scoring and shop catalog constants against runtime mutation', () => {
    expect(Object.isFrozen(SCORE_CONFIG)).toBe(true);
    expect(Object.isFrozen(SHOP_CATALOG)).toBe(true);
    expect(Object.isFrozen(SHOP_CATALOG[0])).toBe(true);
    expect(Object.isFrozen(SHOP_CATALOG[0].costs)).toBe(true);
    expect(() => {
      SCORE_CONFIG.pointsPerSnakeSegment = 99999;
    }).toThrow();
  });

  it('seals genuine multi-stage gameplay with chained digests including Extra Life retries', () => {
    const tracker = createRunIntegrityTracker();
    const state = createGameState({
      integrityHooks: tracker,
      lives: 2,
      maxLives: 2,
      rng: () => 0.99,
    });

    startStage(state, 1, { resetScore: true, countdown: false });
    tracker.attachSession({
      runId: 'run-uuid-1',
      nonce: 'aabbccddeeff00112233445566778899',
      token: 'token-stage-1',
    });

    // Simulate eating 1 bait on Level 1 (growthPerBait = 2 -> length 5 -> 7) and self-colliding
    state.snake.segments = [
      { x: 6, y: 5 },
      { x: 5, y: 5 },
      { x: 4, y: 5 },
      { x: 3, y: 5 },
      { x: 2, y: 5 },
    ];
    state.snake.dir = 'RIGHT';
    state.bug.x = 8;
    state.bug.y = 7;
    state.bug.dir = 'UP'; // within lureRadius=3 of head (6,5); unobstructed throw 2 tiles UP -> (8,5)
    expect(triggerDropBait(state)).toBe(true);
    state.bug.x = 22;
    state.bug.y = 22;
    stepSnake(state); // moves to (7, 5)
    stepSnake(state); // moves to (8, 5), eats bait, pendingGrowth = 2
    stepSnake(state); // grows to 6
    stepSnake(state); // grows to 7
    expect(state.snake.baitsEaten).toBe(1);
    expect(state.snake.segments.length).toBe(7);

    // Force self-collision on next stepSnake
    state.snake.segments = [
      { x: 10, y: 10 },
      { x: 11, y: 10 },
      { x: 11, y: 9 },
      { x: 10, y: 9 },
      { x: 9, y: 9 },
      { x: 9, y: 10 },
      { x: 9, y: 11 },
    ];
    state.snake.dir = 'UP';
    state.bug.x = 0;
    state.bug.y = 0;
    // Block UP, LEFT, DOWN so snake must step into its body or self-collide
    state.walls.add('10,8');
    stepSnake(state);
    if (state.status !== GAME_STATUS.STAGE_CLEAR) {
      // Force deterministic self-loop
      state.snake.segments = [
        { x: 10, y: 10 },
        { x: 10, y: 9 },
        { x: 11, y: 9 },
        { x: 11, y: 10 },
        { x: 11, y: 11 },
        { x: 10, y: 11 },
        { x: 9, y: 10 },
      ];
      state.snake.dir = 'RIGHT';
      stepSnake(state);
    }
    expect(state.status).toBe(GAME_STATUS.STAGE_CLEAR);

    const summary1 = state.lastClearSummary;
    const sealed1 = tracker.sealStageClear({
      level: summary1.level,
      finalLength: summary1.finalLength,
      stageScore: summary1.stageScore,
      lureTimeMs: summary1.lureTimeMs,
      debugTainted: state.debugTainted,
    });
    expect(sealed1).not.toBeNull();
    const cpReq = sealed1.buildSignedRequest();
    expect(cpReq.level).toBe(1);
    const initChain = hashPairHex('aabbccddeeff00112233445566778899', 'INIT:1');
    const expectedCpDigest = hashPairHex(
      initChain,
      `STAGE:1:${cpReq.finalLength}:${cpReq.stageScore}:${cpReq.lureTimeMs}:${cpReq.pickups}:${cpReq.throws}:${cpReq.eaten}:${cpReq.bugSteps}:${cpReq.snakeSteps}`
    );
    expect(cpReq.digest).toBe(expectedCpDigest);

    // Advance to Level 2 with rotated token, lose 1 life, then lose final life
    tracker.updateToken('token-stage-2');
    openShop(state);
    proceedFromShop(state);
    state.countdownRemainingMs = 0;
    expect(state.level).toBe(2);
    expect(state.lives).toBe(2);

    // Collide bug with snake head twice (life 2 -> retry -> life 1 -> GAME_OVER)
    state.bug.x = state.snake.segments[0].x - 1;
    state.bug.y = state.snake.segments[0].y;
    state.bug.dir = 'RIGHT';
    stepBug(state);
    expect(state.lives).toBe(1);
    expect(state.status).toBe(GAME_STATUS.PLAYING);

    state.countdownRemainingMs = 0;
    state.bug.x = state.snake.segments[0].x - 1;
    state.bug.y = state.snake.segments[0].y;
    state.bug.dir = 'RIGHT';
    stepBug(state);
    expect(state.status).toBe(GAME_STATUS.GAME_OVER);

    const sealedFinal = tracker.sealGameOver({
      level: state.level,
      bestLength: state.levelBestLength,
      totalScore: state.totalScore,
      stageLureTimeMs: state.stageLureTimeMs,
      debugTainted: state.debugTainted,
    });
    expect(sealedFinal).not.toBeNull();
    const finalReq = sealedFinal.buildSignedSubmission('MRDEV');
    expect(finalReq.token).toBe('token-stage-2');
    expect(finalReq.level).toBe(2);
    expect(finalReq.score).toBe(state.totalScore);
    expect(tracker.isTainted()).toBe(false);
  });

  it('detects and rejects DevTools score/level/length tampering and debug-hook state jumps', () => {
    // 1) Tampering totalScore directly on state fails ledger seal
    const trackerA = createRunIntegrityTracker();
    const stateA = createGameState({ integrityHooks: trackerA });
    startStage(stateA, 1, { resetScore: true, countdown: false });
    trackerA.attachSession({ runId: 'r1', nonce: '00112233445566778899aabbccddeeff', token: 't1' });
    stepBug(stateA);
    stateA.totalScore = 50000; // Illegal memory edit!
    const rejectedScore = trackerA.sealGameOver({
      level: stateA.level,
      bestLength: stateA.levelBestLength,
      totalScore: stateA.totalScore,
      stageLureTimeMs: stateA.stageLureTimeMs,
    });
    expect(rejectedScore).toBeNull();
    expect(trackerA.isTainted()).toBe(true);

    // 2) Tampering levelBestLength without eating baits fails ledger seal
    const trackerB = createRunIntegrityTracker();
    const stateB = createGameState({ integrityHooks: trackerB });
    startStage(stateB, 1, { resetScore: true, countdown: false });
    trackerB.attachSession({ runId: 'r2', nonce: '00112233445566778899aabbccddeeff', token: 't2' });
    stepSnake(stateB);
    stateB.levelBestLength = 40; // Illegal length edit!
    const rejectedLen = trackerB.sealGameOver({
      level: stateB.level,
      bestLength: stateB.levelBestLength,
      totalScore: stateB.totalScore,
      stageLureTimeMs: stateB.stageLureTimeMs,
    });
    expect(rejectedLen).toBeNull();
    expect(trackerB.isTainted()).toBe(true);

    // 3) Using applyDebugState (__GAME_DEBUG__.setState) taints cloud submission automatically
    const trackerC = createRunIntegrityTracker();
    const stateC = createGameState({ integrityHooks: trackerC });
    startStage(stateC, 1, { resetScore: true, countdown: false });
    applyDebugState(stateC, { level: 8, totalScore: 9000 });
    expect(stateC.debugTainted).toBe(true);
    expect(trackerC.isTainted()).toBe(true);
  });

  it('enforces server-equivalent wall-clock duration floors, 25x25 grid ceilings, and bait economy', () => {
    // Impossible length > 624 on 25x25 grid
    expect(
      verifyStagePlausibility({
        mode: 'submit',
        level: 1,
        reportedLength: 700,
        reportedScore: 0,
        lureTimeMs: 0,
        pickups: 400,
        throws: 400,
        eaten: 400,
        bugSteps: 500,
        snakeSteps: 500,
        serverElapsedMs: 999999,
      }).valid
    ).toBe(false);

    // Instant 100ms scripted submission rejected by wall-clock floor
    expect(
      verifyStagePlausibility({
        mode: 'submit',
        level: 1,
        reportedLength: 5,
        reportedScore: 0,
        lureTimeMs: 0,
        pickups: 0,
        throws: 0,
        eaten: 0,
        bugSteps: 2,
        snakeSteps: 2,
        serverElapsedMs: 100,
      }).reason
    ).toBe('run_too_fast');

    // Growth without eating enough baits rejected
    expect(
      verifyStagePlausibility({
        mode: 'checkpoint',
        level: 1,
        reportedLength: 15, // +10 segments requires >= 5 baits on L1
        reportedScore: 950,
        lureTimeMs: 0,
        pickups: 2,
        throws: 2,
        eaten: 2,
        bugSteps: 30,
        snakeSteps: 30,
        serverElapsedMs: 25000,
      }).reason
    ).toBe('implausible_bait_economy');

    // Valid 12-second Level 1 run passes cleanly under v3.0 scoring (8*4 + 9*10 + 250 = 372)
    expect(
      verifyStagePlausibility({
        mode: 'checkpoint',
        level: 1,
        reportedLength: 9,
        reportedScore: 32 + 9 * 10 + 250,
        lureTimeMs: 4000,
        pickups: 2,
        throws: 2,
        eaten: 2,
        bugSteps: 45,
        snakeSteps: 35,
        serverElapsedMs: 12000,
      }).valid
    ).toBe(true);
  });
});
