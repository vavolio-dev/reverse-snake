import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';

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
} from '../src/core/constants.js';
import {
  wrapPoint,
  tileKey,
  toroidalManhattan,
  toroidalChebyshev,
  stepTile,
  hasNoDeadEnds,
  buildArenaWalls,
  buildInitialSnake,
  resolveSwipeDirection,
} from '../src/core/grid.js';
import {
  chooseSnakeDirection,
  countReachableTiles,
  selectSnakeTarget,
  shouldUseFloodFill,
} from '../src/core/ai.js';
import {
  computeLureScore,
  computeLengthScore,
  computeLevelBonus,
  computeStageClearScore,
  computeStageClearSummary,
  getNextDefaultBugId,
  mergeHighScoreRecords,
  qualifiesForLeaderboard,
  sanitizePlayerId,
} from '../src/core/scoring.js';
import { readLeaderboard, recordLeaderboardEntry } from '../server/leaderboardStore.js';
import {
  createGameState,
  startStage,
  isSnakeInLureRadius,
  canDropBait,
  triggerDropBait,
  resolveBaitThrow,
  computeFillMetrics,
  getEffectiveBugTickMs,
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
  openShop,
  proceedFromShop,
  computeEffectiveSlowdownPercent,
  computeEffectiveDizzyChance,
} from '../src/core/engine.js';
import {
  SHOP_CATALOG,
  getShopItemsView,
  purchaseUpgrade,
} from '../src/core/shop.js';
import { attachDebugHook } from '../src/debug.js';
import { renderLivesSvgMarkup } from '../src/ui/hearts.js';
import {
  renderHandIcon,
  renderHelpIcon,
  renderMusicIcon,
  renderPaletteIcon,
  renderPauseIcon,
  renderSoundIcon,
} from '../src/ui/bezelIcons.js';
import { HAPTIC_PATTERNS, triggerHaptic } from '../src/ui/haptics.js';
import { isMobileLayout } from '../src/ui/layout.js';
import {
  createRunIntegrityTracker,
  hashPairHex,
  verifyStagePlausibility,
} from '../src/core/integrity.js';
import {
  checkpointSupabaseStage,
  fetchSupabaseLeaderboard,
  isSupabaseConfigured,
  mapSupabaseRowsToRecords,
  startSupabaseRunSession,
  submitSupabaseLeaderboardEntry,
} from '../src/ui/supabaseLeaderboard.js';
import {
  TITLE_ART,
  TITLE_ART_FRAME2,
  GAMEOVER_ART,
  GAMEOVER_ART_FRAME2,
  decodeRleGrid,
} from '../src/ui/splashData.js';
import {
  PATTERN_STEPS,
  LAYER1_BASS,
  LAYER2_EERIE_SYNTH,
  LAYER3_COUNTER_BASS,
  midiToHz,
  getMusicThresholds,
  computeMusicProfile,
} from '../src/core/music.js';

describe('Grid & Toroidal Geometry', () => {
  it('wraps coordinates and calculates toroidal distances across screen edges', () => {
    expect(wrapPoint(-1, -1, 25, 19)).toEqual({ x: 24, y: 18 });
    expect(wrapPoint(25, 19, 25, 19)).toEqual({ x: 0, y: 0 });
    expect(stepTile({ x: 0, y: 5 }, 'LEFT', 25, 19)).toEqual({ x: 24, y: 5 });

    expect(toroidalManhattan({ x: 0, y: 5 }, { x: 24, y: 5 }, 25, 19)).toBe(1);
    expect(toroidalChebyshev({ x: 0, y: 0 }, { x: 24, y: 18 }, 25, 19)).toBe(1);
  });

  it('builds levels 1..10 with zero dead ends and valid initial snake spawns', () => {
    for (let lvl = 1; lvl <= 10; lvl += 1) {
      const cfg = getLevelConfig(lvl);
      const walls = buildArenaWalls(cfg, GRID_COLS, GRID_ROWS);
      expect(hasNoDeadEnds(walls, GRID_COLS, GRID_ROWS)).toBe(true);

      const snake = buildInitialSnake(cfg.startLength, walls, GRID_COLS, GRID_ROWS);
      expect(snake.segments.length).toBe(cfg.startLength);
      for (const seg of snake.segments) {
        expect(walls.has(tileKey(seg.x, seg.y))).toBe(false);
      }
    }
  });
});

describe('Snake AI & Flood-Fill Lookahead', () => {
  it('prioritizes dropped bait over the bug and enters feeding frenzy', () => {
    const walls = new Set();
    const segments = [
      { x: 10, y: 10 },
      { x: 9, y: 10 },
      { x: 8, y: 10 },
      { x: 7, y: 10 },
      { x: 6, y: 10 },
    ];
    const decision = chooseSnakeDirection({
      segments,
      currentDir: 'RIGHT',
      pendingGrowth: 0,
      bugPos: { x: 20, y: 10 },
      droppedBaits: [{ x: 10, y: 7 }],
      wallSet: walls,
      level: 1,
    });

    expect(decision.isFrenzy).toBe(true);
    expect(decision.dir).toBe('UP');
  });

  it('uses flood-fill in cautious veteran mode to avoid small pockets, unless lured by bait', () => {
    const walls = new Set([
      tileKey(9, 8),
      tileKey(11, 8),
      tileKey(9, 7),
      tileKey(10, 7),
      tileKey(11, 7),
    ]);

    const segments = [];
    for (let i = 0; i < 10; i += 1) {
      segments.push({ x: 10 - i, y: 9 });
    }

    const decision = chooseSnakeDirection({
      segments,
      currentDir: 'RIGHT',
      pendingGrowth: 0,
      bugPos: { x: 10, y: 4 },
      droppedBaits: [],
      wallSet: walls,
      level: 4,
      initialAvailableTiles: 60, // 10/60 >= 15% fill -> Cautious Veteran flood-fill active
    });

    expect(decision.isFrenzy).toBe(false);
    expect(decision.dir).not.toBe('UP');

    const bodySet = new Set(segments.map((s) => tileKey(s.x, s.y)));
    expect(countReachableTiles({ x: 10, y: 8 }, walls, bodySet, 10)).toBe(1);

    const frenzyDecision = chooseSnakeDirection({
      segments,
      currentDir: 'RIGHT',
      pendingGrowth: 0,
      bugPos: { x: 20, y: 9 },
      droppedBaits: [{ x: 10, y: 8 }],
      wallSet: walls,
      level: 4,
    });
    expect(frenzyDecision.isFrenzy).toBe(true);
    expect(frenzyDecision.dir).toBe('UP');
  });
});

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

describe('Adaptive 8-Bit Soundtrack Profile', () => {
  it('reaches full speed (MAX_MUSIC_BPM) and unlocks all 3 layers only at 25% fill capacity', () => {
    const t625 = getMusicThresholds(5, 625);
    expect(t625).toEqual({ tier2Length: 79, tier3Length: 157 });

    // Inactive outside PLAYING
    const paused = computeMusicProfile({
      length: 157,
      startLength: 5,
      level: 1,
      status: GAME_STATUS.PAUSED,
      initialAvailableTiles: 625,
    });
    expect(paused.active).toBe(false);
    expect(paused.layer1).toBe(false);

    // Start of Level 1 (~0.8% fill): relaxing bass only, well below full speed
    const p1 = computeMusicProfile({
      length: 5,
      startLength: 5,
      level: 1,
      status: GAME_STATUS.PLAYING,
      initialAvailableTiles: 625,
    });
    expect(p1.active).toBe(true);
    expect(p1.layer1).toBe(true);
    expect(p1.layer2).toBe(false);
    expect(p1.layer3).toBe(false);
    expect(p1.bpm).toBeLessThan(120);

    // 12.5% fill (79 segments): eerie synth joins, BPM accelerates halfway, layer3 still off
    const p2 = computeMusicProfile({
      length: 79,
      startLength: 5,
      level: 1,
      status: GAME_STATUS.PLAYING,
      initialAvailableTiles: 625,
    });
    expect(p2.layer1).toBe(true);
    expect(p2.layer2).toBe(true);
    expect(p2.layer3).toBe(false);
    expect(p2.bpm).toBeGreaterThan(p1.bpm);
    expect(p2.bpm).toBeLessThan(188);
    expect(p2.stepMs).toBeLessThan(p1.stepMs);

    // Just below 25% fill (156 segments): not yet full speed or layer3
    const pAlmost = computeMusicProfile({
      length: 156,
      startLength: 5,
      level: 1,
      status: GAME_STATUS.PLAYING,
      initialAvailableTiles: 625,
    });
    expect(pAlmost.layer3).toBe(false);

    // 25% fill capacity (157 segments): all 3 instruments kick in at full speed (188 BPM)
    const p3 = computeMusicProfile({
      length: 157,
      startLength: 5,
      level: 1,
      status: GAME_STATUS.PLAYING,
      initialAvailableTiles: 625,
    });
    expect(p3.layer1).toBe(true);
    expect(p3.layer2).toBe(true);
    expect(p3.layer3).toBe(true);
    expect(p3.bpm).toBe(188);
    expect(p3.bpm).toBeGreaterThan(p2.bpm);
  });

  it('defines matching 32-step patterns where counter-bass follows synth downbeats 2 octaves below', () => {
    expect(PATTERN_STEPS).toBe(32);
    expect(LAYER1_BASS.length).toBe(32);
    expect(LAYER2_EERIE_SYNTH.length).toBe(32);
    expect(LAYER3_COUNTER_BASS.length).toBe(32);

    expect(midiToHz(69)).toBeCloseTo(440, 4);

    for (let i = 0; i < 32; i += 2) {
      if (LAYER2_EERIE_SYNTH[i] != null) {
        expect(LAYER3_COUNTER_BASS[i]).toBe(LAYER2_EERIE_SYNTH[i] - 24);
      }
    }
  });
});

describe('v2.1 Upgrade Shop, Closed Edges, Life Restore & Speed Cap', () => {
  it('exposes GAME_VERSION v3.1 and enforces ascending base costs with BAIT SPAWNS in position 4', () => {
    expect(GAME_VERSION).toBe('v3.1');
    expect(getLevelConfig(1).targetLength).toBeUndefined();
    expect(SHOP_CATALOG.map((item) => item.id)).toEqual([
      'maxAmmo',
      'extraLife',
      'lureRadius',
      'maxPickups',
      'throwPower',
      'poisonLevel',
      'maxActiveBaits',
    ]);

    for (let i = 1; i < SHOP_CATALOG.length; i += 1) {
      expect(SHOP_CATALOG[i].costs[0]).toBeGreaterThan(SHOP_CATALOG[i - 1].costs[0]);
    }
    for (const item of SHOP_CATALOG) {
      for (let t = 1; t < item.costs.length; t += 1) {
        expect(item.costs[t]).toBeGreaterThan(item.costs[t - 1]);
      }
    }
  });

  it('interpolates stage speed from startTick to maxTick at 25% fill capacity and keeps Bug ~22-25% faster dynamically', () => {
    expect(getLevelConfig(1).stageStartTickMs).toBe(220);
    expect(getLevelConfig(1).stageMaxTickMs).toBe(150);
    expect(getLevelConfig(10).stageStartTickMs).toBe(180);
    expect(getLevelConfig(10).stageMaxTickMs).toBe(115);
    expect(getLevelConfig(12).stageMaxTickMs).toBe(115);
    expect(MIN_SNAKE_TICK_MS).toBe(104);

    const state = createGameState();
    startStage(state, 10, { resetScore: true });
    expect(state.bug.tickMs).toBe(Math.round(180 * 0.78));
    // Above 25% fill capacity with frenzy active, clamped at MIN_SNAKE_TICK_MS (104ms) > dynamic Bug tick (90ms)
    state.snake.segments = Array.from({ length: 165 }, (_, i) => ({ x: i % 25, y: Math.floor(i / 25) }));
    state.snake.isFrenzy = true;
    expect(getEffectiveSnakeTickMs(state)).toBeCloseTo(115 / 1.1, 2);
    expect(getEffectiveSnakeTickMs(state)).toBeGreaterThanOrEqual(MIN_SNAKE_TICK_MS);
    expect(getEffectiveBugTickMs(state)).toBe(Math.round(115 * 0.78));
    expect(getEffectiveBugTickMs(state)).toBeLessThan(MIN_SNAKE_TICK_MS);
  });

  it('switches to closed non-wrapping arena edges from Level 10 onward', () => {
    expect(getLevelConfig(9).closedEdges).toBe(false);
    expect(getLevelConfig(10).closedEdges).toBe(true);
    expect(getLevelConfig(11).closedEdges).toBe(true);

    const cfg10 = getLevelConfig(10);
    const walls10 = buildArenaWalls(cfg10, GRID_COLS, GRID_ROWS);
    expect(hasNoDeadEnds(walls10, GRID_COLS, GRID_ROWS, false)).toBe(true);

    const state = createGameState({ rng: () => 0 });
    startStage(state, 10, { resetScore: true, countdown: false });

    // Bug stops at closed left edge instead of wrapping to x=24
    state.bug.x = 0;
    state.bug.y = 5;
    state.bug.dir = 'LEFT';
    stepBug(state);
    expect(state.bug.x).toBe(0);
    expect(state.bug.y).toBe(5);

    // Opposite-wall lure check does NOT wrap in closed mode
    state.bug.x = 0;
    state.bug.y = 5;
    state.snake.segments[0] = { x: 24, y: 5 };
    expect(isSnakeInLureRadius(state)).toBe(false);

    // Thrown bait bounces off closed top edge instead of wrapping to y=18
    state.bug.x = 12;
    state.bug.y = 0;
    state.bug.dir = 'UP';
    state.bug.ammo = 2;
    state.snake.segments = [
      { x: 12, y: 2 },
      { x: 11, y: 2 },
      { x: 10, y: 2 },
    ];
    expect(triggerDropBait(state)).toBe(true);
    expect(state.droppedBaits[0].y).toBeLessThan(18);
  });

  it('calibrates Level 1 clear earnings around 30% fill capacity (~185 segments) for the Upgrade Shop', () => {
    // Clearing Level 1 at ~30% fill (185 segments) with 25s lure: 200 + 1850 + 250 = 2300 PTS
    const thirtyPctClear = computeStageClearSummary({
      level: 1,
      finalLength: 185,
      lureTimeMs: 25000,
    });
    expect(thirtyPctClear.stageScore).toBe(2300);
    expect(thirtyPctClear.stageScore).toBeGreaterThan(1800);
    expect(thirtyPctClear.stageScore).toBeLessThan(2600);
  });

  it('deducts walletPoints, restores full maxLives on new stage start, keeps decremented lives on retry, and expands pickups', () => {
    const state = createGameState();
    startStage(state, 1, { resetScore: true });
    state.totalScore = 1000;
    state.bankedScore = 1000;
    state.walletPoints = 1000;

    openShop(state);
    expect(state.status).toBe(GAME_STATUS.SHOP);

    // Cannot buy EXTRA LIFE (1350) with 1000 pts
    expect(purchaseUpgrade(state, 'extraLife')).toBe(false);
    expect(state.walletPoints).toBe(1000);

    // Buy MAX AMMO (900)
    expect(purchaseUpgrade(state, 'maxAmmo')).toBe(true);
    expect(state.walletPoints).toBe(100);
    expect(state.totalScore).toBe(1000);
    expect(state.upgrades.maxAmmo).toBe(4);

    // Proceed to Stage 2 -> upgrades persist
    proceedFromShop(state);
    expect(state.countdownRemainingMs).toBe(3000);
    state.countdownRemainingMs = 0;
    expect(state.status).toBe(GAME_STATUS.PLAYING);
    expect(state.level).toBe(2);
    expect(state.bug.maxAmmo).toBe(4);
    expect(state.walletPoints).toBe(100);
    expect(state.totalScore).toBe(1000);

    // Grant Extra Life, Lure Radius, Bait Spawns, Throw Power
    state.walletPoints = 6500;
    openShop(state);
    expect(purchaseUpgrade(state, 'extraLife')).toBe(true);
    expect(purchaseUpgrade(state, 'lureRadius')).toBe(true);
    expect(purchaseUpgrade(state, 'maxPickups')).toBe(true);
    expect(purchaseUpgrade(state, 'throwPower')).toBe(true);
    expect(state.maxLives).toBe(2);
    expect(state.lives).toBe(2);
    expect(state.upgrades.maxPickups).toBe(4);
    proceedFromShop(state);
    expect(state.countdownRemainingMs).toBe(3000);
    state.countdownRemainingMs = 0;
    expect(state.level).toBe(3);
    expect(state.bug.lureRadius).toBe(4);
    expect(state.bug.throwPower).toBe(3);
    expect(state.maxPickups).toBe(4);

    // Upgraded maxPickups allows spawning up to 4 ammo pickups on stage
    while (spawnAmmoPickup(state)) {
      // fill to cap
    }
    expect(state.ammoPickups.length).toBe(4);

    // Collision costs 1 life -> retries Stage 3 with 1 life remaining
    state.snake.dir = 'RIGHT';
    state.snake.nextDir = 'RIGHT';
    state.snake.segments = [
      { x: 10, y: 10 },
      { x: 9, y: 10 },
      { x: 8, y: 10 },
    ];
    state.bug.x = 11;
    state.bug.y = 10;
    state.accumulatorSnakeMs = state.levelConfig.baseTickMs;
    stepSnake(state);
    expect(state.status).toBe(GAME_STATUS.PLAYING);
    expect(state.lives).toBe(1);
    expect(state.maxLives).toBe(2);
    expect(state.level).toBe(3);

    // Advancing to Stage 4 restores full upgraded maxLives (2)!
    openShop(state);
    const lifeItem = getShopItemsView(state).find((v) => v.id === 'extraLife');
    expect(lifeItem.pipMeter).toBe('[■■□]');
    proceedFromShop(state);
    expect(state.countdownRemainingMs).toBe(3000);
    state.countdownRemainingMs = 0;
    expect(state.level).toBe(4);
    expect(state.lives).toBe(2);

    // Starting a brand-new run resets all upgrades and walletPoints
    startStage(state, 1, { resetScore: true });
    expect(state.lives).toBe(1);
    expect(state.maxLives).toBe(1);
    expect(state.walletPoints).toBe(0);
    expect(state.upgrades.maxAmmo).toBe(3);
    expect(state.upgrades.lureRadius).toBe(3);
    expect(state.upgrades.maxPickups).toBe(3);
    expect(state.upgrades.throwPower).toBe(2);
    expect(state.upgrades.poisonLevel).toBe(0);
    expect(state.upgrades.maxActiveBaits).toBe(1);
  });

  it('scales digestion slowdown & dizzy chance with poisonLevel and enables 2 baits with Multi-Bait', () => {
    expect(computeEffectiveSlowdownPercent(0)).toBeCloseTo(0.30, 5);
    expect(computeEffectiveSlowdownPercent(5)).toBeCloseTo(0.60, 5);
    expect(computeEffectiveDizzyChance(0.35, 0)).toBeCloseTo(0.35, 5);
    expect(computeEffectiveDizzyChance(0.35, 5)).toBeCloseTo(0.75, 5);
    expect(computeEffectiveDizzyChance(0.60, 5)).toBeCloseTo(0.85, 5);

    const state = createGameState();
    startStage(state, 1, { resetScore: true });
    state.walletPoints = 10000;
    openShop(state);
    expect(purchaseUpgrade(state, 'maxActiveBaits')).toBe(true);
    expect(purchaseUpgrade(state, 'poisonLevel')).toBe(true);
    expect(purchaseUpgrade(state, 'poisonLevel')).toBe(true);
    proceedFromShop(state);
    expect(state.countdownRemainingMs).toBe(3000);
    state.countdownRemainingMs = 0;

    // Verify 2 simultaneous active baits are now allowed
    state.snake.segments = [
      { x: 10, y: 10 },
      { x: 10, y: 11 },
      { x: 10, y: 12 },
    ];
    state.bug.x = 12;
    state.bug.y = 10;
    state.bug.dir = 'RIGHT';
    state.bug.ammo = 3;

    expect(triggerDropBait(state)).toBe(true);
    state.bug.x = 12;
    state.bug.y = 11;
    expect(triggerDropBait(state)).toBe(true);
    expect(state.droppedBaits.length).toBe(2);

    // 3rd bait is blocked because cap is 2
    expect(canDropBait(state)).toBe(false);
    expect(triggerDropBait(state)).toBe(false);

    // Check view helper reflects maxed multi-bait and partial poison pips
    openShop(state);
    const view = getShopItemsView(state);
    const poisonRow = view.find((v) => v.id === 'poisonLevel');
    const multiRow = view.find((v) => v.id === 'maxActiveBaits');
    expect(poisonRow.pipMeter).toBe('[■■□□□]');
    expect(poisonRow.cost).toBe(3400);
    expect(multiRow.isMax).toBe(true);
    expect(multiRow.pipMeter).toBe('[■]');
  });

  it('renders 3 pixelated heart slots showing current filled lives and empty max-life slots', () => {
    const count = (html, cls) => html.split(`class="${cls}"`).length - 1;

    const startHtml = renderLivesSvgMarkup(1);
    expect(count(startHtml, 'pixel-heart full')).toBe(1);
    expect(count(startHtml, 'pixel-heart empty')).toBe(2);
    expect(startHtml).toContain('shape-rendering="crispEdges"');

    const twoHtml = renderLivesSvgMarkup(2);
    expect(count(twoHtml, 'pixel-heart full')).toBe(2);
    expect(count(twoHtml, 'pixel-heart empty')).toBe(1);

    const fullHtml = renderLivesSvgMarkup(3);
    expect(count(fullHtml, 'pixel-heart full')).toBe(3);
    expect(count(fullHtml, 'pixel-heart empty')).toBe(0);

    const zeroHtml = renderLivesSvgMarkup(0);
    expect(count(zeroHtml, 'pixel-heart full')).toBe(0);
    expect(count(zeroHtml, 'pixel-heart empty')).toBe(3);
  });

  it('freezes movement/lure/bait drops during the 3-second run-start countdown and emits countdown events', () => {
    expect(RUN_COUNTDOWN_MS).toBe(3000);
    const state = createGameState();
    startStage(state, 1, { resetScore: true, countdown: true });
    expect(state.status).toBe(GAME_STATUS.PLAYING);
    expect(state.countdownRemainingMs).toBe(3000);

    const startBugPos = { x: state.bug.x, y: state.bug.y };
    const startHeadPos = { ...state.snake.segments[0] };

    // Cannot throw bait during countdown even if in range
    state.snake.segments[0] = { x: state.bug.x - 1, y: state.bug.y };
    expect(canDropBait(state)).toBe(false);
    state.snake.segments[0] = startHeadPos;

    // Advance 1.1s -> countdown reaches ~1900ms ('2' remaining), positions still frozen
    fastForward(state, 1.1);
    expect(state.countdownRemainingMs).toBeCloseTo(1900, 1);
    expect(state.elapsedMs).toBe(0);
    expect({ x: state.bug.x, y: state.bug.y }).toEqual(startBugPos);
    expect(state.snake.segments[0]).toEqual(startHeadPos);
    expect(state.events.some((e) => e.type === 'countdown_tick' && e.remainingSec === 2)).toBe(true);

    // Advance remaining 2.0s -> hits 0 cleanly ('countdown_go'), simulation resumes
    fastForward(state, 2.0);
    expect(state.countdownRemainingMs).toBe(0);
    expect(state.events.some((e) => e.type === 'countdown_tick' && e.remainingSec === 1)).toBe(true);
    expect(state.events.some((e) => e.type === 'countdown_go')).toBe(true);

    // Subsequent movement advances normally
    fastForward(state, 0.3);
    expect(state.elapsedMs).toBeGreaterThan(0);
    expect(state.bug.x).not.toBe(startBugPos.x);

    // Advancing from Shop to Stage 2 also starts with a 3-second countdown
    openShop(state);
    proceedFromShop(state);
    expect(state.countdownRemainingMs).toBe(3000);

    // Life-loss retry also triggers the 3-second countdown
    state.lives = 2;
    state.countdownRemainingMs = 0;
    state.snake.segments[0] = { x: state.bug.x - 1, y: state.bug.y };
    state.snake.dir = 'RIGHT';
    stepSnake(state);
    expect(state.lives).toBe(1);
    expect(state.status).toBe(GAME_STATUS.PLAYING);
    expect(state.countdownRemainingMs).toBe(3000);
    expect(state.retryBannerMs).toBeGreaterThanOrEqual(3000);
  });

  it('spawns initial snake with >=4 tile clearance from Bug on Levels 1..20 so Level 8 never kills immediately', () => {
    for (let lvl = 1; lvl <= 20; lvl += 1) {
      const state = createGameState();
      startStage(state, lvl, { resetScore: false, countdown: false });
      const cfg = state.levelConfig;
      const wrap = !cfg.closedEdges;

      expect(state.snake.segments.length).toBe(cfg.startLength);
      for (const seg of state.snake.segments) {
        expect(state.walls.has(tileKey(seg.x, seg.y))).toBe(false);
        expect(toroidalChebyshev(seg, state.bug, GRID_COLS, GRID_ROWS, wrap)).toBeGreaterThanOrEqual(4);
      }

      // All levels survive at least 500ms without dying on spawn (no instant tail overlap)
      fastForward(state, 0.5);
      expect(state.status).toBe(GAME_STATUS.PLAYING);
    }

    // Level 8 survives well past initial encounter when player steers off the center line
    const l8 = createGameState();
    startStage(l8, 8, { resetScore: false, countdown: false });
    queueBugDirection(l8, 'UP');
    fastForward(l8, 1.5);
    expect(l8.status).toBe(GAME_STATUS.PLAYING);
  });
});

describe('v2.3 Persistent Top-5 Leaderboard & Concurrent File Locking', () => {
  it('ranks strictly by highest level first then longest snake in that level, and increments default BUGxx IDs', () => {
    expect(sanitizePlayerId('  pa-tag99 ')).toBe('PA-TA');
    expect(sanitizePlayerId('', '')).toBe('');
    expect(sanitizePlayerId('', 'BUG02')).toBe('BUG02');
    expect(getNextDefaultBugId([])).toBe('BUG01');
    expect(getNextDefaultBugId([{ id: 'BUG01' }, { id: 'BUG02' }])).toBe('BUG03');

    // Verify all 3 exact death messages on retryReason & lastEndReason
    const dState = createGameState({ lives: 3, maxLives: 3 });
    startStage(dState, 1, { countdown: false });
    dState.snake.segments = [
      { x: 10, y: 9 },
      { x: 9, y: 9 },
      { x: 8, y: 9 },
    ];
    // 1. Snake head collision
    dState.bug.x = 11;
    dState.bug.y = 9;
    dState.bug.dir = 'LEFT';
    stepBug(dState);
    expect(dState.retryReason).toBe('GNOM GNOM, the snake enjoyed YOU!');

    // 2. Snake body collision
    dState.countdownRemainingMs = 0;
    dState.snake.segments = [
      { x: 10, y: 9 },
      { x: 9, y: 9 },
      { x: 8, y: 9 },
    ];
    dState.bug.x = 9;
    dState.bug.y = 10;
    dState.bug.dir = 'UP';
    stepBug(dState);
    expect(dState.retryReason).toBe("You CANNOT eat the snake, it's poor in nutrients!");

    // 3. Shed scale collision on last life
    dState.countdownRemainingMs = 0;
    dState.shedScales.add(tileKey(12, 12));
    dState.bug.x = 11;
    dState.bug.y = 12;
    dState.bug.dir = 'RIGHT';
    stepBug(dState);
    expect(dState.status).toBe(GAME_STATUS.GAME_OVER);
    expect(dState.lastEndReason).toBe('Whatever it was, it KILLED you!');

    let records = null;
    const seedRuns = [
      { id: 'ALEX1', level: 2, bestLength: 28, score: 5000, date: 1 },
      { id: 'BOB02', level: 3, bestLength: 9, score: 400, date: 2 },
      { id: 'CAT03', level: 3, bestLength: 14, score: 300, date: 3 },
      { id: 'DAN04', level: 1, bestLength: 20, score: 900, date: 4 },
      { id: 'EVA05', level: 4, bestLength: 10, score: 1200, date: 5 },
    ];
    for (const run of seedRuns) {
      records = mergeHighScoreRecords(records, run);
    }

    expect(records.entries.length).toBe(5);
    expect(records.entries.map((e) => `${e.id}:L${e.level}:${e.bestLength}`)).toEqual([
      'EVA05:L4:10',
      'CAT03:L3:14',
      'BOB02:L3:9',
      'ALEX1:L2:28',
      'DAN04:L1:20',
    ]);

    // Lower than 5th place (LVL 1 LEN 20) does not qualify
    expect(qualifiesForLeaderboard(records.entries, { level: 1, bestLength: 19, score: 9999 })).toBe(
      false
    );
    // Higher level with short snake (LVL 2 LEN 6) beats LVL 1 LEN 20!
    expect(qualifiesForLeaderboard(records.entries, { level: 2, bestLength: 6, score: 100 })).toBe(
      true
    );

    // Track levelBestLength per level (does not carry Level 1 length into Level 2)
    const state = createGameState();
    startStage(state, 1, { resetScore: true, countdown: false });
    state.snake.segments = Array.from({ length: 18 }, (_, i) => ({ x: 18 - i, y: 2 }));
    state.snake.dir = 'RIGHT';
    state.bug.x = 22;
    state.bug.y = 0;
    stepSnake(state);
    expect(state.levelBestLength).toBe(18);
    openShop(state);
    proceedFromShop(state);
    expect(state.level).toBe(2);
    expect(state.levelBestLength).toBe(6);
  });

  it('persists top 5 entries atomically under concurrent writes using file locking', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rsnake-lb-'));
    const lbFile = path.join(tmpDir, 'leaderboard.json');

    try {
      const concurrentRuns = [
        { id: 'P0001', level: 1, bestLength: 7, score: 200, date: 1 },
        { id: 'P0002', level: 2, bestLength: 10, score: 500, date: 2 },
        { id: 'P0003', level: 5, bestLength: 12, score: 1200, date: 3 },
        { id: 'P0004', level: 3, bestLength: 18, score: 900, date: 4 },
        { id: 'P0005', level: 4, bestLength: 15, score: 1100, date: 5 },
        { id: 'P0006', level: 5, bestLength: 16, score: 1400, date: 6 },
        { id: 'P0007', level: 2, bestLength: 22, score: 800, date: 7 },
        { id: 'P0008', level: 6, bestLength: 11, score: 2100, date: 8 },
        { id: 'P0009', level: 3, bestLength: 14, score: 750, date: 9 },
        { id: 'P0010', level: 1, bestLength: 12, score: 350, date: 10 },
      ];

      await Promise.all(concurrentRuns.map((entry) => recordLeaderboardEntry(lbFile, entry)));

      const persisted = await readLeaderboard(lbFile);
      expect(persisted.entries.length).toBe(5);
      expect(persisted.entries.map((e) => `${e.id}:L${e.level}:${e.bestLength}`)).toEqual([
        'P0008:L6:11',
        'P0006:L5:16',
        'P0003:L5:12',
        'P0005:L4:15',
        'P0004:L3:18',
      ]);

      // Lock file must be cleaned up
      const dirFiles = await fs.readdir(tmpDir);
      expect(dirFiles).toEqual(['leaderboard.json']);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('v2.4 Mobile-First Grid, Swipe Controls & Responsive Modes', () => {
  it('uses taller 25x25 stage grid and resolves swipe gestures accurately', () => {
    expect(GRID_COLS).toBe(25);
    expect(GRID_ROWS).toBe(25);

    expect(resolveSwipeDirection(8, 10, 16)).toBeNull();
    expect(resolveSwipeDirection(24, 5, 16)).toBe('RIGHT');
    expect(resolveSwipeDirection(-22, 10, 16)).toBe('LEFT');
    expect(resolveSwipeDirection(4, -18, 16)).toBe('UP');
    expect(resolveSwipeDirection(-6, 30, 16)).toBe('DOWN');
  });

  it('classifies mobile vs desktop layout cleanly for adaptive HUD/controls', () => {
    expect(isMobileLayout({ hasCoarsePointer: true, maxTouchPoints: 5, viewportWidth: 390 })).toBe(true);
    expect(isMobileLayout({ hasCoarsePointer: false, maxTouchPoints: 5, viewportWidth: 780 })).toBe(true);
    expect(isMobileLayout({ hasCoarsePointer: false, maxTouchPoints: 0, viewportWidth: 640 })).toBe(true);
    expect(isMobileLayout({ hasCoarsePointer: false, maxTouchPoints: 0, viewportWidth: 1440 })).toBe(false);
  });
});

describe('Supabase Cloud Leaderboard Client', () => {
  it('validates configuration and normalizes Postgres rows cleanly', () => {
    expect(isSupabaseConfigured(null)).toBe(false);
    expect(isSupabaseConfigured({ url: 'https://demo.supabase.co', publishableKey: '' })).toBe(false);
    expect(isSupabaseConfigured({ url: 'https://demo.supabase.co/', publishableKey: 'sb_publishable_x' })).toBe(true);

    const mapped = mapSupabaseRowsToRecords([
      { player_id: 'alice', level: 2, best_length: 12, score: 500, created_at: '2026-12-13T10:00:00Z' },
      { player_id: 'bob', level: 4, best_length: 9, score: 1200, created_at: '2026-12-13T10:05:00Z' },
    ]);
    expect(mapped.highScore).toBe(1200);
    expect(mapped.bestLength).toBe(12);
    expect(mapped.entries.map((e) => `${e.id}:L${e.level}:${e.bestLength}`)).toEqual([
      'BOB:L4:9',
      'ALICE:L2:12',
    ]);
  });

  it('calls Supabase REST GET and Edge Function guard (/start, /checkpoint, /submit) and degrades safely offline', async () => {
    const config = {
      url: 'https://demo.supabase.co/',
      publishableKey: 'sb_publishable_testkey',
    };
    const calls = [];
    const mockFetch = async (url, init) => {
      calls.push({ url, init });
      if (init.method === 'GET') {
        return {
          ok: true,
          async json() {
            return [{ player_id: 'MRDEV', level: 3, best_length: 21, score: 2715, created_at: '2026-12-13T21:00:00Z' }];
          },
        };
      }
      const parsed = JSON.parse(init.body);
      if (parsed.action === 'start') {
        return {
          ok: true,
          async json() {
            return { runId: 'run-123', nonce: '0123456789abcdef0123456789abcdef', token: 'tok-lvl1' };
          },
        };
      }
      if (parsed.action === 'checkpoint') {
        return {
          ok: true,
          async json() {
            return { ok: true, level: 2, token: 'tok-lvl2' };
          },
        };
      }
      return {
        ok: true,
        async json() {
          return {
            entries: [
              { player_id: 'NEO', level: 5, best_length: 18, score: 3100, created_at: '2026-12-13T22:00:00Z' },
              { player_id: 'MRDEV', level: 3, best_length: 21, score: 2715, created_at: '2026-12-13T21:00:00Z' },
            ],
          };
        },
      };
    };

    const fetched = await fetchSupabaseLeaderboard(config, mockFetch);
    expect(calls[0].url).toBe(
      'https://demo.supabase.co/rest/v1/leaderboard_entries?select=id,player_id,level,best_length,score,available_points,created_at&order=level.desc,best_length.desc,score.desc,available_points.desc,created_at.asc,id.asc&limit=5'
    );
    expect(calls[0].init.headers.apikey).toBe('sb_publishable_testkey');
    expect(calls[0].init.headers.Authorization).toBe('Bearer sb_publishable_testkey');
    expect(fetched.entries[0].id).toBe('MRDEV');

    const started = await startSupabaseRunSession(config, mockFetch);
    expect(calls[1].url).toBe('https://demo.supabase.co/functions/v1/leaderboard-guard');
    expect(started).toEqual({
      runId: 'run-123',
      nonce: '0123456789abcdef0123456789abcdef',
      token: 'tok-lvl1',
    });

    const cp = await checkpointSupabaseStage(
      config,
      { runId: 'run-123', token: 'tok-lvl1', level: 1, digest: 'abc' },
      mockFetch
    );
    expect(cp).toEqual({ ok: true, level: 2, token: 'tok-lvl2' });

    // Reject unsigned submission payloads before even making a network request
    const unsignedSubmit = await submitSupabaseLeaderboardEntry(
      config,
      { playerId: 'NEO', level: 5, bestLength: 18, score: 3100 },
      mockFetch
    );
    expect(unsignedSubmit).toBeNull();

    const submitted = await submitSupabaseLeaderboardEntry(
      config,
      {
        runId: 'run-123',
        token: 'tok-lvl2',
        playerId: 'NEO',
        level: 2,
        bestLength: 18,
        score: 3100,
        digest: 'deadbeef01234567',
      },
      mockFetch
    );
    expect(calls[3].url).toBe('https://demo.supabase.co/functions/v1/leaderboard-guard');
    expect(submitted.highScore).toBe(3100);
    expect(submitted.entries.length).toBe(2);

    const failed = await fetchSupabaseLeaderboard(config, async () => {
      throw new Error('offline');
    });
    expect(failed).toBeNull();
  });
});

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

describe('v2.6 Bezel Pixel Icons & Goal Removal', () => {
  it('renders crisp monochrome SVG icons for palette, sound, music, and help', () => {
    expect(renderPaletteIcon('classic')).toContain('#C7F0D8');
    expect(renderPaletteIcon('backlight')).toContain('#9BBC0F');
    expect(renderSoundIcon(false)).toContain('shape-rendering="crispEdges"');
    expect(renderSoundIcon(true)).toContain('<svg');
    expect(renderMusicIcon(false)).toContain('<svg');
    expect(renderMusicIcon(true)).toContain('<svg');
    expect(renderHelpIcon()).toContain('<svg');
    expect(renderHandIcon('right')).toContain('<svg');
    expect(renderHandIcon('right')).not.toContain('scale(-1 1)');
    expect(renderHandIcon('left')).toContain('scale(-1 1)');
    expect(renderPauseIcon(false)).toContain('<svg');
    expect(renderPauseIcon(true)).toContain('<svg');
  });
});

describe('v3.1 25% Fill Capacity Anchor, 35% Effect Floor, Uncapped Growth & Haptics', () => {
  it('ramps speed to max at 25% fill and scales slowdown/dizzy from 35% baseline floor to 100% peak at 25% fill', () => {
    const state = createGameState();
    startStage(state, 1, { resetScore: true, countdown: false });
    expect(state.initialAvailableTiles).toBe(625);

    // Baseline floor at 0% fill: 35% of peak slowdown/dizzy
    expect(computeEffectiveSlowdownPercent(0, 0)).toBeCloseTo(0.35 * 0.3, 4);
    expect(computeEffectiveDizzyChance(0.45, 0, 0)).toBeCloseTo(0.35 * 0.45, 4);

    // At 12.5% fill (~78 segments -> fillProgress25 ~ 0.5): halfway between 220ms and 150ms (185ms)
    state.snake.segments = Array.from({ length: 78 }, (_, i) => ({ x: i % 25, y: Math.floor(i / 25) }));
    const mHalf = computeFillMetrics(state);
    expect(mHalf.fillProgress25).toBeCloseTo(78 / 156.25, 3);
    expect(computeEffectiveSlowdownPercent(0, 0.5)).toBeCloseTo((0.35 + 0.65 * 0.5) * 0.3, 4);
    expect(computeEffectiveDizzyChance(0.45, 0, 0.5)).toBeCloseTo((0.35 + 0.65 * 0.5) * 0.45, 4);

    // At 25% fill (157 segments -> fillProgress25 = 1.0): hits stageMaxTickMs (150ms) and full peak poison
    state.snake.segments = Array.from({ length: 157 }, (_, i) => ({ x: i % 25, y: Math.floor(i / 25) }));
    expect(computeFillMetrics(state).fillProgress25).toBe(1);
    expect(getEffectiveSnakeTickMs(state)).toBe(150);
    expect(computeEffectiveSlowdownPercent(5, 1)).toBeCloseTo(0.6, 4);
    expect(computeEffectiveDizzyChance(0.45, 5, 1)).toBeCloseTo(0.85, 4);

    // Uncapped growth above 25% fill (e.g., 350 segments) continues growing cleanly
    state.snake.segments = Array.from({ length: 350 }, (_, i) => ({ x: i % 25, y: Math.floor(i / 25) }));
    expect(computeFillMetrics(state).fillRatio).toBeCloseTo(350 / 625, 4);
    expect(computeFillMetrics(state).fillProgress25).toBe(1);
    expect(getEffectiveSnakeTickMs(state)).toBe(150);
  });

  it('ranks Top-5 leaderboard entries using availablePoints as tiebreaker and preserves it across merges', () => {
    let records = { highScore: 0, bestLength: 0, entries: [] };
    records = mergeHighScoreRecords(records, {
      id: 'LOWAP',
      level: 2,
      bestLength: 150,
      score: 3000,
      availablePoints: 200,
      date: 1,
    });
    records = mergeHighScoreRecords(records, {
      id: 'HIAP1',
      level: 2,
      bestLength: 150,
      score: 3000,
      availablePoints: 1450,
      date: 2,
    });
    expect(records.entries.map((e) => `${e.id}:${e.availablePoints}`)).toEqual([
      'HIAP1:1450',
      'LOWAP:200',
    ]);
  });

  it('defines distinct haptic patterns and safely no-ops when navigator.vibrate is unavailable', () => {
    expect(HAPTIC_PATTERNS.SWIPE).toBe(15);
    expect(HAPTIC_PATTERNS.THROW).toBe(20);
    expect(HAPTIC_PATTERNS.AMMO_PICKUP).toBe(45);
    expect(Array.from(HAPTIC_PATTERNS.BUG_DEATH)).toEqual([90, 40, 140]);
    expect(triggerHaptic(HAPTIC_PATTERNS.SWIPE)).toBe(false);
  });
});
