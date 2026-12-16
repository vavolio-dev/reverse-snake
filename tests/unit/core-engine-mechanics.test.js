import path from 'node:path';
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
import { tileKey } from '../../src/core/grid.js';
import {
  chooseSnakeDirection,
  selectSnakeTarget,
  shouldUseFloodFill,
} from '../../src/core/ai.js';
import {
  computeLureScore,
  computeLengthScore,
  computeLevelBonus,
  computeStageClearScore,
  computeStageClearSummary,
  mergeHighScoreRecords,
} from '../../src/core/scoring.js';
import {
  createGameState,
  startStage,
  isSnakeInLureRadius,
  canDropBait,
  triggerDropBait,
  resolveBaitThrow,
  computeFillMetrics,
  getEffectiveSnakeTickMs,
  computeBaitSlowdownMs,
  stepBug,
  stepSnake,
  queueBugDirection,
  togglePause,
  spawnAmmoPickup,
  updateGame,
  stepFrame,
  stepFrames,
  fastForward,
  serializeState,
  applyDebugState,
} from '../../src/core/engine.js';
import { attachDebugHook } from '../../src/debug.js';
import {
  TITLE_ART,
  TITLE_ART_FRAME2,
  GAMEOVER_ART,
  GAMEOVER_ART_FRAME2,
  decodeRleGrid,
} from '../../src/ui/assets/splashData.js';

describe('Core Mechanics, Scoring & Win/Loss Conditions', () => {
  it('enforces lure radius & ammo constraints on bait throws (including wrap-around)', () => {
    const state = createGameState();
    startStage(state, 1, { countdown: false });
    const initialTick = state.snake.currentTickMs;

    expect(isSnakeInLureRadius(state)).toBe(false);
    expect(canDropBait(state)).toBe(false);
    expect(triggerDropBait(state)).toBe(false);
    expect(state.bug.ammo).toBe(1);

    state.snake.segments[0] = { x: 2, y: 9 };
    state.bug.x = 24;
    state.bug.y = 7;
    expect(isSnakeInLureRadius(state)).toBe(true);
    expect(canDropBait(state)).toBe(true);

    expect(triggerDropBait(state)).toBe(true);
    expect(state.bug.ammo).toBe(0);
    expect(state.droppedBaits.length).toBe(1);
    expect({ x: state.droppedBaits[0].x, y: state.droppedBaits[0].y }).toEqual({ x: 22, y: 7 });

    state.bug.x = 23;
    expect(canDropBait(state)).toBe(false);
  });

  it('triggers stage clear on self-bite and computes risk-reward score & star ratings', () => {
    const state = createGameState();
    startStage(state, 2);

    state.snake.dir = 'RIGHT';
    state.snake.pendingGrowth = 1;
    state.snake.segments = [
      { x: 10, y: 10 },
      { x: 9, y: 10 },
      { x: 9, y: 9 },
      { x: 10, y: 9 },
      { x: 11, y: 9 },
      { x: 11, y: 10 },
      { x: 11, y: 11 },
      { x: 10, y: 11 },
    ];
    state.bug.x = 20;
    state.bug.y = 15;

    stepSnake(state);

    expect(state.status).toBe(GAME_STATUS.STAGE_CLEAR);
    const expectedScore = computeStageClearScore({ finalLength: 8, level: 2, lureTimeMs: 0 });
    expect(expectedScore).toBe(8 * 10 + 250 * 2);
    expect(computeLengthScore(8)).toBe(80);
    expect(computeLevelBonus(2)).toBe(500);
    expect(state.totalScore).toBe(expectedScore);

    const summary = computeStageClearSummary({
      finalLength: 14,
      level: 2,
      lureTimeMs: 2000,
      previousBankedScore: 100,
    });
    expect(summary.stars).toBeUndefined();
    expect(summary.targetLength).toBeUndefined();
    expect(summary.lureScore).toBe(16);
    expect(summary.lengthScore).toBe(140);
    expect(summary.levelBonus).toBe(500);
    expect(summary.stageScore).toBe(656);
    expect(summary.totalScore).toBe(756);
  });

  it('merges and ranks local high score records purely', () => {
    const r1 = mergeHighScoreRecords(null, { score: 300, level: 1, bestLength: 10, date: 1 });
    const r2 = mergeHighScoreRecords(r1, { score: 900, level: 2, bestLength: 15, date: 2 });
    expect(r2.highScore).toBe(900);
    expect(r2.bestLength).toBe(15);
    expect(r2.entries[0].score).toBe(900);
  });

  it('triggers game over when snake head collides with bug or bug steps into head', () => {
    const state = createGameState();
    startStage(state, 1);

    state.snake.dir = 'RIGHT';
    state.snake.segments = [
      { x: 10, y: 9 },
      { x: 9, y: 9 },
      { x: 8, y: 9 },
      { x: 7, y: 9 },
      { x: 6, y: 9 },
    ];
    state.bug.x = 11;
    state.bug.y = 9;

    stepSnake(state);
    expect(state.status).toBe(GAME_STATUS.GAME_OVER);

    // Also test bug moving onto snake head
    startStage(state, 1);
    state.snake.segments[0] = { x: 10, y: 9 };
    state.bug.x = 11;
    state.bug.y = 9;
    state.bug.dir = 'LEFT';
    stepBug(state);
    expect(state.status).toBe(GAME_STATUS.GAME_OVER);
  });

  it('prevents bug from reversing 180 degrees directly or via buffered corner', () => {
    const state = createGameState();
    startStage(state, 1);
    const cy = Math.floor(GRID_ROWS / 2);

    expect(state.bug.dir).toBe('LEFT');
    queueBugDirection(state, 'RIGHT');
    expect(state.bug.inputQueue.length).toBe(0);
    stepBug(state);
    expect(state.bug.dir).toBe('LEFT');
    expect({ x: state.bug.x, y: state.bug.y }).toEqual({ x: 19, y: cy });

    state.walls.add(tileKey(19, cy - 1));
    queueBugDirection(state, 'UP');
    queueBugDirection(state, 'RIGHT');
    stepBug(state);
    expect(state.bug.dir).not.toBe('RIGHT');
    expect(state.bug.dir).toBe('LEFT');
  });

  it('starts throw power at 2, supports override, and upgrades with levels', () => {
    expect(INITIAL_THROW_POWER).toBe(2);
    expect(getLevelConfig(1).throwPower).toBe(2);
    expect(getLevelConfig(2).throwPower).toBe(2);
    expect(getLevelConfig(3).throwPower).toBe(3);
    expect(getLevelConfig(4).throwPower).toBe(3);
    expect(getLevelConfig(5).throwPower).toBe(4);

    const custom = createGameState({ throwPower: 5 });
    startStage(custom, 1);
    expect(custom.bug.throwPower).toBe(5);
    custom.bug.x = 10;
    custom.bug.y = 10;
    custom.bug.dir = 'RIGHT';
    const thrown = resolveBaitThrow(custom);
    expect(thrown.landing).toEqual({ x: 15, y: 10 });
    expect(thrown.bounced).toBe(false);
  });

  it('bounces thrown bait off walls and snake in a random non-backtracking direction', () => {
    const state = createGameState({ rng: () => 0 });
    startStage(state, 1);

    state.bug.x = 10;
    state.bug.y = 10;
    state.bug.dir = 'RIGHT';
    state.walls.add(tileKey(11, 10));
    state.snake.segments = [
      { x: 10, y: 12 },
      { x: 9, y: 12 },
      { x: 8, y: 12 },
      { x: 7, y: 12 },
      { x: 6, y: 12 },
    ];

    const wallBounce = resolveBaitThrow(state, 2);
    expect(wallBounce.bounced).toBe(true);
    expect(wallBounce.finalDir).not.toBe('LEFT');
    expect(['UP', 'DOWN']).toContain(wallBounce.finalDir);
    expect(wallBounce.path.length).toBe(3);

    state.walls.add(tileKey(10, 9));
    state.walls.delete(tileKey(11, 10));
    state.snake.segments = [
      { x: 11, y: 10 },
      { x: 11, y: 11 },
      { x: 11, y: 12 },
      { x: 10, y: 12 },
      { x: 9, y: 12 },
    ];

    const singleBounce = resolveBaitThrow(state, 1);
    expect(singleBounce.bounced).toBe(true);
    expect(singleBounce.finalDir).toBe('DOWN');
    expect(singleBounce.landing).toEqual({ x: 10, y: 11 });

    const doubleBounce = resolveBaitThrow(state, 2);
    expect(doubleBounce.bounced).toBe(true);
    expect(doubleBounce.finalDir).toBe('LEFT');
    expect(doubleBounce.landing).toEqual({ x: 9, y: 11 });

    const trappedState = createGameState({ rng: () => 0.99 });
    startStage(trappedState, 1);
    trappedState.bug.x = 10;
    trappedState.bug.y = 10;
    trappedState.bug.dir = 'RIGHT';
    trappedState.walls.add(tileKey(11, 10));
    trappedState.walls.add(tileKey(10, 9));
    trappedState.walls.add(tileKey(10, 11));
    const noBacktrack = resolveBaitThrow(trappedState, 2);
    expect(noBacktrack.landing).toEqual({ x: 10, y: 10 });
    expect(noBacktrack.bounced).toBe(false);
  });

  it('slows snake inversely proportional to length after bait (35% baseline + 25% fill peak) and recovers via fastForward', () => {
    expect(computeBaitSlowdownMs(5)).toBe(2800);
    expect(computeBaitSlowdownMs(13)).toBe(2000);
    expect(computeBaitSlowdownMs(26)).toBe(1000);
    expect(computeBaitSlowdownMs(100)).toBe(550);

    const state = createGameState();
    startStage(state, 1, { countdown: false });
    const initialTick = state.snake.currentTickMs;

    state.snake.dir = 'RIGHT';
    state.snake.segments = Array.from({ length: 150 }, (_, i) => ({ x: i % 25, y: Math.floor(i / 25) }));
    state.snake.segments[0] = { x: 5, y: 9 };
    state.droppedBaits = [{ x: 6, y: 9, createdAt: 0 }];
    state.bug.x = 20;
    state.bug.y = 20;

    stepSnake(state);
    expect(state.snake.slowdownRemainingMs).toBe(computeBaitSlowdownMs(150));
    const { fillProgress25 } = computeFillMetrics(state);
    const expectedBase = 220 - fillProgress25 * (220 - 150);
    const effectScale = 0.35 + 0.65 * fillProgress25;
    const expectedSlowTick = expectedBase / (1 - effectScale * BAIT_SLOWDOWN_PERCENT);
    expect(getEffectiveSnakeTickMs(state)).toBeCloseTo(expectedSlowTick, 2);

    // Keep bug safely away while fast-forwarding 1s cleanly
    for (let i = 0; i < 10; i += 1) {
      state.bug.x = 20;
      state.bug.y = 20;
      fastForward(state, 0.1);
    }
    expect(state.status).toBe(GAME_STATUS.PLAYING);
    expect(state.snake.slowdownRemainingMs).toBe(0);
    expect(getEffectiveSnakeTickMs(state)).toBeLessThan(initialTick);
  });

  it('handles ammo pickup cap and pause toggling', () => {
    const state = createGameState();
    startStage(state, 1, { countdown: false });
    const initialTick = state.snake.currentTickMs;

    state.ammoPickups = [{ x: 19, y: 15, spawnedAt: 0 }];
    state.bug.x = 20;
    state.bug.y = 15;
    state.bug.ammo = state.levelConfig.maxAmmo;
    stepBug(state);
    expect(state.bug.ammo).toBe(state.levelConfig.maxAmmo);
    expect(state.ammoPickups.length).toBe(1);

    state.bug.ammo = 1;
    state.bug.x = 20;
    stepBug(state);
    expect(state.bug.ammo).toBe(2);
    expect(state.ammoPickups.length).toBe(0);

    spawnAmmoPickup(state);
    spawnAmmoPickup(state);
    spawnAmmoPickup(state);
    expect(state.ammoPickups.length).toBe(state.levelConfig.maxPickups);

    togglePause(state);
    expect(state.status).toBe(GAME_STATUS.PAUSED);
    updateGame(state, 500);
    expect(state.elapsedMs).toBe(0);
    togglePause(state);
    expect(state.status).toBe(GAME_STATUS.PLAYING);
    expect(state.countdownRemainingMs).toBe(RUN_COUNTDOWN_MS);
    fastForward(state, 1, 50);
    expect(state.elapsedMs).toBe(0);
    fastForward(state, 2, 50);
    expect(state.countdownRemainingMs).toBe(0);
    updateGame(state, 50);
    expect(state.elapsedMs).toBe(50);
  });
});

describe('Deterministic Simulation & Debug State Hooks', () => {
  it('supports synchronous stepFrame, stepFrames, and fastForward', () => {
    const state = createGameState();
    startStage(state, 1, { countdown: false });
    const initialTick = state.snake.currentTickMs;

    stepFrame(state, 20);
    expect(state.elapsedMs).toBe(20);

    stepFrames(state, 5, 16);
    expect(state.elapsedMs).toBe(100);

    fastForward(state, 0.5);
    expect(state.elapsedMs).toBeCloseTo(600, 1);
  });

  it('serializes state cleanly and applies debug patches deterministically', () => {
    const state = createGameState();
    startStage(state, 1);

    applyDebugState(state, {
      level: 4,
      totalScore: 1234,
      bug: { x: 18, y: 9, ammo: 2 },
      status: GAME_STATUS.PAUSED,
    });

    const snap = serializeState(state);
    expect(snap.level).toBe(4);
    expect(snap.totalScore).toBe(1234);
    expect(snap.bug.x).toBe(18);
    expect(snap.bug.ammo).toBe(2);
    expect(snap.status).toBe(GAME_STATUS.PAUSED);
    expect(Array.isArray(snap.walls)).toBe(true);
    expect(snap.walls.length).toBeGreaterThan(0);

    // Mutating snapshot does not mutate engine state
    snap.bug.x = 0;
    expect(state.bug.x).toBe(18);
  });

  it('attaches window.__GAME_DEBUG__ API and syncs UI/render callbacks', () => {
    const state = createGameState();
    startStage(state, 1);
    let uiSyncs = 0;
    let renders = 0;
    let replaced = 0;

    globalThis.window = {};
    try {
      const api = attachDebugHook({
        state,
        syncUI: () => {
          uiSyncs += 1;
        },
        renderNow: () => {
          renders += 1;
        },
        onStateReplaced: () => {
          replaced += 1;
        },
      });

      expect(globalThis.window.__GAME_DEBUG__).toBe(api);
      expect(api.getState().level).toBe(1);

      const s3 = api.setState({ level: 3 });
      expect(s3.level).toBe(3);
      expect(s3.bug.throwPower).toBe(INITIAL_THROW_POWER);
      expect(replaced).toBe(1);
      expect(uiSyncs).toBe(1);
      expect(renders).toBe(1);

      const ticked = api.tick(10, 20);
      expect(ticked.elapsedMs).toBe(200);
      expect(uiSyncs).toBe(2);
      expect(renders).toBe(2);

    const ff = api.fastForward(1);
      expect(ff.elapsedMs).toBeCloseTo(1200, 1);
      expect(uiSyncs).toBe(3);
      expect(renders).toBe(3);
    } finally {
      delete globalThis.window;
    }
  });
});

describe('GDD v1.2 Upgrades', () => {
  it('enforces v3.0 level progression parameters and 10% fill-capacity flood-fill gates', () => {
    expect(DEFAULT_MAX_ACTIVE_BAITS).toBe(1);
    expect(getLevelConfig(1)).toMatchObject({
      lureRadius: 3,
      throwPower: 2,
      maxActiveBaits: 1,
      growthPerBait: 4,
      dizzyChance: 0.45,
      shedScales: true,
    });
    expect(getLevelConfig(3)).toMatchObject({
      lureRadius: 2,
      throwPower: 3,
      growthPerBait: 4,
      dizzyChance: 0.38,
      shedScales: true,
    });
    expect(getLevelConfig(5)).toMatchObject({
      lureRadius: 2,
      throwPower: 4,
      growthPerBait: 3,
      dizzyChance: 0.3,
      shedScales: true,
    });
    expect(getLevelConfig(6)).toMatchObject({
      lureRadius: 1,
      throwPower: 4,
      growthPerBait: 3,
      dizzyChance: 0.26,
      shedScales: true,
    });

    // Flood-fill progression gates at >= 20% fill (L1-3) and >= 15% fill (L4+), off in Frenzy
    expect(shouldUseFloodFill(1, 124, false, 625)).toBe(false);
    expect(shouldUseFloodFill(1, 125, false, 625)).toBe(true);
    expect(shouldUseFloodFill(3, 124, false, 625)).toBe(false);
    expect(shouldUseFloodFill(3, 125, false, 625)).toBe(true);
    expect(shouldUseFloodFill(4, 93, false, 625)).toBe(false);
    expect(shouldUseFloodFill(4, 94, false, 625)).toBe(true);
    expect(shouldUseFloodFill(5, 200, true, 625)).toBe(false);
  });

  it('kills the bug immediately upon touching any segment of the snake body', () => {
    const state = createGameState();
    startStage(state, 1);

    state.snake.segments = [
      { x: 10, y: 9 },
      { x: 9, y: 9 },
      { x: 8, y: 9 },
      { x: 7, y: 9 },
      { x: 6, y: 9 },
    ];
    // Bug steps into middle segment (8,9)
    state.bug.x = 8;
    state.bug.y = 10;
    state.bug.dir = 'UP';
    stepBug(state);
    expect(state.status).toBe(GAME_STATUS.GAME_OVER);

    // Bug steps into tail segment (6,9)
    startStage(state, 1);
    state.snake.segments = [
      { x: 10, y: 9 },
      { x: 9, y: 9 },
      { x: 8, y: 9 },
      { x: 7, y: 9 },
      { x: 6, y: 9 },
    ];
    state.bug.x = 5;
    state.bug.y = 9;
    state.bug.dir = 'RIGHT';
    stepBug(state);
    expect(state.status).toBe(GAME_STATUS.GAME_OVER);
  });

  it('triggers erratic 90-deg dizzy turns during digestion while avoiding walls and 180 reverses', () => {
    const walls = new Set();
    const segments = [
      { x: 10, y: 10 },
      { x: 9, y: 10 },
      { x: 8, y: 10 },
      { x: 7, y: 10 },
      { x: 6, y: 10 },
    ];

    // Bug is straight ahead at (15,10), but dizzy roll succeeds (rng=0.1 < 0.35) -> picks LEFT (UP) or RIGHT (DOWN)
    const dizzyDecision = chooseSnakeDirection({
      segments,
      currentDir: 'RIGHT',
      pendingGrowth: 0,
      bugPos: { x: 15, y: 10 },
      droppedBaits: [],
      wallSet: walls,
      level: 1,
      isDigesting: true,
      dizzyChance: 0.35,
      rng: () => 0.1,
    });
    expect(dizzyDecision.isDizzyTurn).toBe(true);
    expect(['UP', 'DOWN']).toContain(dizzyDecision.dir);

    // If UP and DOWN are both blocked by walls, dizzy falls back safely to STRAIGHT
    const corridorWalls = new Set([tileKey(10, 9), tileKey(10, 11)]);
    const corridorDecision = chooseSnakeDirection({
      segments,
      currentDir: 'RIGHT',
      pendingGrowth: 0,
      bugPos: { x: 15, y: 10 },
      droppedBaits: [],
      wallSet: corridorWalls,
      level: 1,
      isDigesting: true,
      dizzyChance: 0.35,
      rng: () => 0.1,
    });
    expect(corridorDecision.isDizzyTurn).toBe(false);
    expect(corridorDecision.dir).toBe('RIGHT');
  });

  it('caps active baits at 1 by default and supports configurable multi-bait upgrades & bounces', () => {
    const state = createGameState();
    startStage(state, 1, { countdown: false });
    const initialTick = state.snake.currentTickMs;

    // Lure radius on Level 1 is 3 tiles; place snake head within 3 tiles and give 2 ammo
    state.bug.ammo = 2;
    state.bug.x = 15;
    state.bug.y = 9;
    state.bug.dir = 'RIGHT';
    state.snake.segments[0] = { x: 13, y: 9 };

    expect(state.bug.maxActiveBaits).toBe(1);
    expect(triggerDropBait(state)).toBe(true);
    expect(state.droppedBaits.length).toBe(1);

    // Second throw blocked because maxActiveBaits defaults to 1
    expect(canDropBait(state)).toBe(false);
    expect(triggerDropBait(state)).toBe(false);

    // When maxActiveBaits is upgraded to 2, second throw succeeds and bounces off active bait
    const upgraded = createGameState({ maxActiveBaits: 2, rng: () => 0 });
    startStage(upgraded, 1, { countdown: false });
    upgraded.bug.ammo = 2;
    upgraded.bug.x = 15;
    upgraded.bug.y = 9;
    upgraded.bug.dir = 'RIGHT';
    upgraded.snake.segments = [
      { x: 13, y: 9 },
      { x: 12, y: 9 },
      { x: 11, y: 9 },
      { x: 10, y: 9 },
      { x: 9, y: 9 },
    ];

    expect(triggerDropBait(upgraded)).toBe(true); // lands at (17,9)
    expect(upgraded.droppedBaits[0]).toMatchObject({ x: 17, y: 9 });

    // Move bug 1 tile right to (16,9): throwing RIGHT 2 cells hits active bait at (17,9) -> bounces!
    upgraded.bug.x = 16;
    expect(canDropBait(upgraded)).toBe(true);
    expect(triggerDropBait(upgraded)).toBe(true);
    expect(upgraded.droppedBaits.length).toBe(2);
    expect(upgraded.droppedBaits[1].x).not.toBe(17);

    // Tie-breaking selects newest bait when equidistant
    const targetPick = selectSnakeTarget(
      { x: 10, y: 10 },
      { x: 20, y: 10 },
      [
        { x: 12, y: 10, createdAt: 100 },
        { x: 8, y: 10, createdAt: 250 },
      ]
    );
    expect(targetPick.target).toMatchObject({ x: 8, y: 10 });
  });

  it('sheds indestructible scales every 3 baits eaten above 45% fill capacity and kills player on contact', () => {
    expect(SHED_FILL_THRESHOLD).toBe(0.45);
    expect(SHED_BAITS_PER_DROP).toBe(3);

    // Below 45% fill on Level 1 (len 5 < 282): eating bait does NOT shed a scale
    const l1 = createGameState({ rng: () => 0 });
    startStage(l1, 1, { countdown: false });
    l1.bug.x = 22;
    l1.bug.y = 0;
    l1.snake.dir = 'RIGHT';
    l1.snake.segments = [
      { x: 5, y: 2 },
      { x: 4, y: 2 },
      { x: 3, y: 2 },
      { x: 2, y: 2 },
      { x: 1, y: 2 },
    ];
    l1.droppedBaits = [{ x: 6, y: 2, createdAt: 0 }];
    for (let i = 0; i < 6; i += 1) {
      stepSnake(l1);
    }
    expect(l1.shedScales.size).toBe(0);

    // At/above 45% fill capacity on Level 10: every 3rd bait eaten drops 1 Shed Scale
    const l10 = createGameState({ rng: () => 0 });
    startStage(l10, 10, { countdown: false });
    l10.bug.x = 22;
    l10.bug.y = 22;
    l10.snake.dir = 'RIGHT';
    const above45Count = Math.ceil(l10.initialAvailableTiles * 0.45) + 2;
    l10.snake.segments = Array.from({ length: above45Count }, (_, idx) => ({
      x: (100 - idx) % 20 + 2,
      y: Math.floor(idx / 20) + 1,
    }));
    l10.snake.segments[0] = { x: 5, y: 0 };
    l10.snake.segments[1] = { x: 4, y: 0 };
    l10.snake.segments[2] = { x: 3, y: 0 };
    l10.snake.shedBaitsAboveThreshold = 2; // next bait is the 3rd above 35% fill
    l10.droppedBaits = [{ x: 6, y: 0, createdAt: 0 }];

    for (let i = 0; i < 5; i += 1) {
      stepSnake(l10);
    }
    expect(l10.shedScales.size).toBe(1);

    // Thrown bait bounces off Shed Scale
    const targetScaleKey = tileKey(12, 12);
    l10.shedScales.add(targetScaleKey);
    l10.bug.x = 11;
    l10.bug.y = 12;
    l10.bug.dir = 'RIGHT';
    const bounce = resolveBaitThrow(l10, 2);
    expect(bounce.bounced).toBe(true);
    expect(bounce.landing).not.toEqual({ x: 12, y: 12 });

    // Stepping into Shed Scale with 2 lives loses 1 life & retries (same as Snake collision)
    l10.lives = 2;
    l10.bug.x = 11;
    l10.bug.y = 12;
    l10.bug.dir = 'RIGHT';
    stepBug(l10);
    expect(l10.lives).toBe(1);
    expect(l10.status).toBe(GAME_STATUS.PLAYING);
    expect(l10.retryReason).toBe('Whatever it was, it KILLED you!');
    expect(
      l10.events.some(
        (e) => e.type === 'life_lost' && e.reason === 'Whatever it was, it KILLED you!'
      )
    ).toBe(true);

    // Stepping into Shed Scale with 1 life triggers GAME_OVER immediately
    l10.shedScales.add(tileKey(10, 5));
    l10.bug.x = 9;
    l10.bug.y = 5;
    l10.bug.dir = 'RIGHT';
    stepBug(l10);
    expect(l10.lives).toBe(0);
    expect(l10.status).toBe(GAME_STATUS.GAME_OVER);
    expect(l10.lastEndReason).toBe('Whatever it was, it KILLED you!');

    // Cleared on next stage start
    startStage(l10, 10, { countdown: false });
    expect(l10.shedScales.size).toBe(0);
  });
});

describe('GDD v1.3 Upgrades: Currency Scoring & Life Retry System', () => {
  it('accumulates lure proximity points in real time even when ammo is 0', () => {
    const state = createGameState();
    startStage(state, 1, { countdown: false });
    const initialTick = state.snake.currentTickMs;
    state.bug.ammo = 0;

    // Place snake head within lureRadius (3) while keeping both stationary for 1s via slow ticks
    state.bug.x = 12;
    state.bug.y = 9;
    state.bug.dir = 'RIGHT';
    state.bug.tickMs = 5000;
    state.snake.segments[0] = { x: 10, y: 9 };
    state.snake.currentTickMs = 5000;
    state.levelConfig.stageStartTickMs = 5000;
    state.levelConfig.stageMaxTickMs = 5000;
    state.levelConfig.baseTickMs = 5000;

    expect(isSnakeInLureRadius(state)).toBe(true);
    fastForward(state, 1.0);
    expect(state.stageLureTimeMs).toBeCloseTo(1000, 1);
    expect(computeLureScore(state.stageLureTimeMs)).toBe(8);
    expect(state.totalScore).toBe(8);

    // Move snake head outside lureRadius -> lure score stops increasing
    state.snake.segments[0] = { x: 2, y: 9 };
    expect(isSnakeInLureRadius(state)).toBe(false);
    fastForward(state, 1.0);
    expect(state.stageLureTimeMs).toBeCloseTo(1000, 1);
    expect(state.totalScore).toBe(8);
  });

  it('awards three-part stage clear currency (lure*8 + length*10 + level*250) into bankedScore', () => {
    const state = createGameState();
    startStage(state, 3);
    state.bankedScore = 500;
    state.stageLureTimeMs = 2400; // floor(2.4 * 8) = 19 pts
    state.stageLureScoreEarned = 19;
    state.totalScore = 519;

    state.snake.dir = 'RIGHT';
    state.snake.pendingGrowth = 1;
    state.snake.segments = [
      { x: 10, y: 10 },
      { x: 9, y: 10 },
      { x: 9, y: 9 },
      { x: 10, y: 9 },
      { x: 11, y: 9 },
      { x: 11, y: 10 },
      { x: 11, y: 11 },
      { x: 10, y: 11 },
    ];
    state.bug.x = 22;
    state.bug.y = 15;

    stepSnake(state);
    expect(state.status).toBe(GAME_STATUS.STAGE_CLEAR);
    expect(state.lastClearSummary).toMatchObject({
      level: 3,
      finalLength: 8,
      lureScore: 19,
      lengthScore: 80, // 8 * 10
      levelBonus: 750, // 3 * 250
      stageScore: 849,
      totalScore: 1349, // 500 + 849
    });
    expect(state.bankedScore).toBe(1349);
    expect(state.totalScore).toBe(1349);
  });

  it('retries current stage when lives > 0 on collision, preserving bankedScore and clearing stage hazards', () => {
    expect(DEFAULT_STARTING_LIVES).toBe(1);
    const state = createGameState({ lives: 2, maxLives: 3 });
    startStage(state, 5, { resetScore: true });
    expect(state.lives).toBe(2);
    expect(state.maxLives).toBe(3);

    // Simulate previously banked score, active shed scale, and unbanked lure points
    state.bankedScore = 900;
    state.stageLureTimeMs = 2000;
    state.stageLureScoreEarned = 50;
    state.totalScore = 950;
    state.shedScales.add(tileKey(1, 1));

    // Bug steps directly onto Snake body -> loses 1 life, restarts Level 5
    state.snake.segments[1] = { x: 14, y: 9 };
    state.bug.x = 15;
    state.bug.y = 9;
    state.bug.dir = 'LEFT';
    stepBug(state);

    expect(state.lives).toBe(1);
    expect(state.status).toBe(GAME_STATUS.PLAYING);
    expect(state.level).toBe(5);
    expect(state.shedScales.size).toBe(0);
    expect(state.stageLureTimeMs).toBe(0);
    expect(state.totalScore).toBe(900); // bankedScore preserved, unbanked lure reset
    expect(state.retryBannerMs).toBeGreaterThan(0);
    expect(state.events.some((e) => e.type === 'life_lost' && e.livesRemaining === 1)).toBe(true);

    // Second collision drops lives to 0 -> GAME_OVER
    state.snake.segments[0] = { x: 10, y: 9 };
    state.bug.x = 11;
    state.bug.y = 9;
    state.bug.dir = 'LEFT';
    stepBug(state);

    expect(state.lives).toBe(0);
    expect(state.status).toBe(GAME_STATUS.GAME_OVER);
    expect(state.events.some((e) => e.type === 'game_over')).toBe(true);

    // Fresh run reset restores lives = 1, level = 1, score = 0 (when default lives=1)
    const fresh = createGameState();
    startStage(fresh, 1, { resetScore: true });
    applyDebugState(fresh, { level: 3, lives: 2, bankedScore: 400 });
    expect(fresh.lives).toBe(2);
    startStage(fresh, 1, { resetScore: true });
    expect(fresh.lives).toBe(1);
    expect(fresh.level).toBe(1);
    expect(fresh.bankedScore).toBe(0);
    expect(fresh.totalScore).toBe(0);
  });

  it('automatically returns from GAME_OVER to TITLE after 30 seconds', () => {
    expect(GAME_OVER_TIMEOUT_MS).toBe(30000);
    const state = createGameState();
    startStage(state, 2, { resetScore: true });
    state.bankedScore = 600;
    state.totalScore = 600;
    state.lives = 1;

    // Trigger game over
    state.snake.segments[0] = { x: 10, y: 9 };
    state.bug.x = 11;
    state.bug.y = 9;
    state.bug.dir = 'LEFT';
    stepBug(state);
    expect(state.status).toBe(GAME_STATUS.GAME_OVER);
    expect(state.gameOverElapsedMs).toBe(0);

    // After 29.9s, still on GAME_OVER
    fastForward(state, 29.9);
    expect(state.status).toBe(GAME_STATUS.GAME_OVER);
    expect(state.gameOverElapsedMs).toBeCloseTo(29900, 1);

    // Advancing past 30s transitions cleanly back to TITLE and resets run state
    fastForward(state, 0.2);
    expect(state.status).toBe(GAME_STATUS.TITLE);
    expect(state.level).toBe(1);
    expect(state.lives).toBe(1);
    expect(state.bankedScore).toBe(0);
    expect(state.totalScore).toBe(0);
    expect(state.gameOverElapsedMs).toBe(0);
    expect(state.events.some((e) => e.type === 'returned_to_title')).toBe(true);
  });

  it('decodes 2-frame 8-bit splash pixel maps cleanly to valid 5-shade Nokia indices', () => {
    for (const art of [TITLE_ART, TITLE_ART_FRAME2, GAMEOVER_ART, GAMEOVER_ART_FRAME2]) {
      expect(art.w).toBe(220);
      expect(art.h).toBe(114);
      const pixels = decodeRleGrid(art);
      expect(pixels.length).toBe(art.w * art.h);
      for (let i = 0; i < pixels.length; i += 1) {
        expect(pixels[i]).toBeGreaterThanOrEqual(0);
        expect(pixels[i]).toBeLessThanOrEqual(4);
      }
    }
  });
});
