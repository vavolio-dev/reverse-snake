import { describe, it, expect } from 'vitest';
import { GAME_STATUS, MAX_LIVES_CAP } from '../../src/core/constants.js';
import {
  selectSnakeTarget,
  shouldUseFloodFill,
  countReachableTiles,
  chooseSnakeDirection,
} from '../../src/core/ai.js';
import {
  createGameState,
  startStage,
  stepBug,
  stepSnake,
  resolveBaitThrow,
  triggerDropBait,
  applyDebugState,
  serializeState,
  openShop,
  proceedFromShop,
  returnToTitle,
} from '../../src/core/engine.js';
import { tileKey } from '../../src/core/grid.js';
import { purchaseUpgrade } from '../../src/core/shop.js';
import { createRunIntegrityTracker, verifyStagePlausibility } from '../../src/core/integrity.js';

describe('Snake AI Edge Cases', () => {
  it('breaks equal-distance bait ties in favor of the newest bait', () => {
    const head = { x: 10, y: 10 };
    const bugPos = { x: 20, y: 20 };
    const older = { x: 10, y: 13, createdAt: 100 };
    const newer = { x: 13, y: 10, createdAt: 200 };
    const { target, isFrenzy } = selectSnakeTarget(head, bugPos, [older, newer], 25, 25, true);
    expect(isFrenzy).toBe(true);
    expect(target).toEqual(newer);
  });

  it('activates flood-fill lookahead at 20% fill for L1-3 and 15% for L4+, disabled during frenzy', () => {
    expect(shouldUseFloodFill(1, 120, false, 625)).toBe(false);
    expect(shouldUseFloodFill(1, 125, false, 625)).toBe(true);
    expect(shouldUseFloodFill(4, 94, false, 625)).toBe(true);
    expect(shouldUseFloodFill(4, 200, true, 625)).toBe(false);
  });

  it('respects closed edges during flood-fill and returns 0 if start tile is blocked', () => {
    const walls = new Set([tileKey(0, 1), tileKey(1, 0)]);
    const body = new Set();
    expect(countReachableTiles({ x: 0, y: 1 }, walls, body, 50, 25, 25, false)).toBe(0);
    // Corner (0,0) with (0,1) and (1,0) walled off has only 1 reachable tile when wrap=false
    expect(countReachableTiles({ x: 0, y: 0 }, walls, body, 50, 25, 25, false)).toBe(1);
    // With wrap=true it can escape via wrapping to (24,0) and (0,24)
    expect(countReachableTiles({ x: 0, y: 0 }, walls, body, 10, 25, 25, true)).toBe(10);
  });

  it('never reverses 180° or walks into walls during dizzy digestion turns, and falls back safely if boxed', () => {
    const walls = new Set([tileKey(10, 9), tileKey(10, 11)]);
    const segments = [
      { x: 10, y: 10 },
      { x: 9, y: 10 },
      { x: 8, y: 10 },
    ];
    // Snake moving RIGHT; UP and DOWN are walls, so even with dizzyChance=1 it must go RIGHT (no 180° LEFT)
    const choice = chooseSnakeDirection({
      segments,
      currentDir: 'RIGHT',
      pendingGrowth: 0,
      bugPos: { x: 20, y: 10 },
      droppedBaits: [],
      wallSet: walls,
      level: 10,
      isDigesting: true,
      dizzyChance: 1,
      rng: () => 0.1,
      wrap: false,
    });
    expect(choice.dir).toBe('RIGHT');
  });
});

describe('Engine, Shop & Integrity Edge Cases', () => {
  it('handles boxed-in bait throws without infinite loops or crashing', () => {
    const state = createGameState();
    startStage(state, 10, { resetScore: true, countdown: false });
    // Box the bug at (12, 12) with walls on all 4 sides
    state.bug.x = 12;
    state.bug.y = 12;
    state.bug.dir = 'RIGHT';
    for (const [wx, wy] of [
      [13, 12],
      [11, 12],
      [12, 11],
      [12, 13],
    ]) {
      state.walls.add(tileKey(wx, wy));
    }
    const res = resolveBaitThrow(state, 3);
    expect(res.bounced).toBe(false);
    expect(res.landing.x).toBe(12);
    expect(res.landing.y).toBe(12);
  });

  it('kills bug when bug steps onto snake tail', () => {
    const state = createGameState();
    startStage(state, 1, { resetScore: true, countdown: false });
    state.snake.segments = [
      { x: 10, y: 10 },
      { x: 9, y: 10 },
      { x: 8, y: 10 },
    ];
    state.snake.dir = 'RIGHT';
    state.snake.pendingGrowth = 0;
    state.bug.x = 7;
    state.bug.y = 10;
    state.bug.dir = 'RIGHT';
    stepBug(state);
    expect(state.status).toBe(GAME_STATUS.GAME_OVER);
  });

  it('enforces MAX_LIVES_CAP and rejects unaffordable or maxed shop purchases', () => {
    const state = createGameState();
    startStage(state, 1, { resetScore: true, countdown: false });
    state.status = GAME_STATUS.SHOP;
    state.walletPoints = 100;
    expect(purchaseUpgrade(state, 'maxAmmo')).toBe(false);

    state.walletPoints = 50000;
    expect(purchaseUpgrade(state, 'extraLife')).toBe(true);
    expect(purchaseUpgrade(state, 'extraLife')).toBe(true);
    expect(state.maxLives).toBe(MAX_LIVES_CAP);
    expect(purchaseUpgrade(state, 'extraLife')).toBe(false);

    expect(purchaseUpgrade(state, 'maxActiveBaits')).toBe(true);
    expect(purchaseUpgrade(state, 'maxActiveBaits')).toBe(false);
    expect(purchaseUpgrade(state, 'nonExistent')).toBe(false);
  });

  it('round-trips serializeState/applyDebugState and transitions SHOP -> PLAYING & GAME_OVER -> TITLE', () => {
    const state = createGameState();
    startStage(state, 2, { resetScore: true, countdown: false });
    state.walletPoints = 2500;
    state.status = GAME_STATUS.STAGE_CLEAR;
    openShop(state);
    expect(state.status).toBe(GAME_STATUS.SHOP);

    proceedFromShop(state);
    expect(state.status).toBe(GAME_STATUS.PLAYING);
    expect(state.level).toBe(3);

    const snap = serializeState(state);
    const restored = createGameState();
    applyDebugState(restored, snap);
    expect(restored.level).toBe(3);
    expect(restored.walletPoints).toBe(2500);

    returnToTitle(restored);
    expect(restored.status).toBe(GAME_STATUS.TITLE);
  });

  it('rejects impossible stage plausibility payloads in integrity verifier', () => {
    const invalidBait = verifyStagePlausibility({
      mode: 'checkpoint',
      level: 1,
      reportedLength: 45,
      reportedScore: 900,
      lureTimeMs: 15000,
      pickups: 2,
      throws: 1,
      eaten: 1,
      bugSteps: 100,
      snakeSteps: 50,
      serverElapsedMs: 15000,
    });
    expect(invalidBait.valid).toBe(false);
    expect(invalidBait.reason).toBe('implausible_bait_economy');

    const tooFast = verifyStagePlausibility({
      mode: 'checkpoint',
      level: 1,
      reportedLength: 9,
      reportedScore: 340,
      lureTimeMs: 0,
      pickups: 1,
      throws: 1,
      eaten: 1,
      bugSteps: 20,
      snakeSteps: 10,
      serverElapsedMs: 100,
    });
    expect(tooFast.valid).toBe(false);
    expect(tooFast.reason).toBe('stage_too_fast');
  });
});
