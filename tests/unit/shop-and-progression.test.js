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
  tileKey,
  toroidalChebyshev,
  hasNoDeadEnds,
  buildArenaWalls,
} from '../../src/core/grid.js';
import {
  computeStageClearSummary,
  mergeHighScoreRecords,
} from '../../src/core/scoring.js';
import {
  createGameState,
  startStage,
  isSnakeInLureRadius,
  canDropBait,
  triggerDropBait,
  computeFillMetrics,
  getEffectiveBugTickMs,
  getEffectiveSnakeTickMs,
  stepBug,
  stepSnake,
  queueBugDirection,
  spawnAmmoPickup,
  fastForward,
  openShop,
  proceedFromShop,
  computeEffectiveSlowdownPercent,
  computeEffectiveDizzyChance,
} from '../../src/core/engine.js';
import {
  SHOP_CATALOG,
  getShopItemsView,
  purchaseUpgrade,
} from '../../src/core/shop.js';
import { renderLivesSvgMarkup } from '../../src/ui/assets/hearts.js';
import {
  HAPTIC_PATTERNS,
  triggerHaptic,
} from '../../src/ui/graphics/haptics.js';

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
