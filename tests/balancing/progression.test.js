import { describe, it, expect } from 'vitest';
import {
  GRID_COLS,
  GRID_ROWS,
  CLOSED_EDGES_START_LEVEL,
  MIN_SNAKE_TICK_MS,
  MAX_DIZZY_CHANCE,
  MAX_LIVES_CAP,
  SHED_FILL_THRESHOLD,
  SHED_BAITS_PER_DROP,
  getLevelConfig,
} from '../../src/core/constants.js';
import {
  createGameState,
  startStage,
  computeFillMetrics,
  computeEffectScale,
  computeEffectiveSlowdownPercent,
  computeEffectiveDizzyChance,
  computeBaitSlowdownMs,
  getEffectiveSnakeBaseTickMs,
  getEffectiveBugTickMs,
  getEffectiveSnakeTickMs,
} from '../../src/core/engine.js';
import { computeStageClearScore } from '../../src/core/scoring.js';
import { SHOP_CATALOG } from '../../src/core/shop.js';
import { computeMusicProfile, BASE_MUSIC_BPM, MAX_MUSIC_BPM } from '../../src/core/music.js';
import { toroidalManhattan } from '../../src/core/grid.js';

describe('Game Balancing & Level 1-20 Progression Invariants', () => {
  it('monotonically tightens snake speed from Level 1 to Level 10 and caps at Level 10+', () => {
    let prevStart = Infinity;
    let prevMax = Infinity;
    for (let lvl = 1; lvl <= 20; lvl += 1) {
      const cfg = getLevelConfig(lvl);
      expect(cfg.stageStartTickMs).toBeLessThanOrEqual(prevStart);
      expect(cfg.stageMaxTickMs).toBeLessThanOrEqual(prevMax);
      expect(cfg.stageMaxTickMs).toBeGreaterThanOrEqual(MIN_SNAKE_TICK_MS);
      expect(cfg.stageMaxTickMs).toBeLessThan(cfg.stageStartTickMs);
      expect(cfg.closedEdges).toBe(lvl >= CLOSED_EDGES_START_LEVEL);
      prevStart = cfg.stageStartTickMs;
      prevMax = cfg.stageMaxTickMs;
    }

    const lvl10 = getLevelConfig(10);
    const lvl15 = getLevelConfig(15);
    expect(lvl10.stageStartTickMs).toBe(lvl15.stageStartTickMs);
    expect(lvl10.stageMaxTickMs).toBe(lvl15.stageMaxTickMs);
  });

  it('guarantees Bug always remains faster than Snake across all levels (1..20) and fill ratios (0..40%)', () => {
    const state = createGameState();
    for (let lvl = 1; lvl <= 20; lvl += 1) {
      startStage(state, lvl, { resetScore: true, countdown: false });
      const avail = state.initialAvailableTiles || GRID_COLS * GRID_ROWS;

      for (const fillPct of [0, 0.05, 0.125, 0.25, 0.35]) {
        const targetLen = Math.max(state.levelConfig.startLength, Math.round(avail * fillPct));
        while (state.snake.segments.length < targetLen) {
          const tail = state.snake.segments[state.snake.segments.length - 1];
          state.snake.segments.push({ ...tail });
        }
        state.snake.segments.length = targetLen;

        const snakeBase = getEffectiveSnakeBaseTickMs(state);
        const bugTick = getEffectiveBugTickMs(state);
        expect(bugTick).toBeLessThan(snakeBase);
        expect(bugTick).toBeGreaterThanOrEqual(65);
      }
    }
  });

  it('scales slowdown, dizzy chance, and music BPM from 35% baseline floor to 100% peak at 25% fill', () => {
    expect(computeEffectScale(0)).toBeCloseTo(0.35, 5);
    expect(computeEffectScale(0.5)).toBeCloseTo(0.675, 5);
    expect(computeEffectScale(1)).toBeCloseTo(1.0, 5);
    expect(computeEffectScale(2)).toBeCloseTo(1.0, 5);

    // Poison tiers monotonically increase slowdown & dizzy while respecting MAX_DIZZY_CHANCE
    let prevSlow = 0;
    let prevDizzy = 0;
    for (let tier = 0; tier <= 5; tier += 1) {
      const slow = computeEffectiveSlowdownPercent(tier, 1);
      const dizzy = computeEffectiveDizzyChance(0.45, tier, 1);
      expect(slow).toBeGreaterThan(prevSlow);
      expect(dizzy).toBeGreaterThanOrEqual(prevDizzy);
      expect(dizzy).toBeLessThanOrEqual(MAX_DIZZY_CHANCE);
      prevSlow = slow;
      prevDizzy = dizzy;
    }

    // Slowdown duration is inversely proportional to snake length, clamped between MIN and MAX
    expect(computeBaitSlowdownMs(5)).toBeGreaterThan(computeBaitSlowdownMs(30));
    expect(computeBaitSlowdownMs(30)).toBeGreaterThan(computeBaitSlowdownMs(100));
    expect(computeBaitSlowdownMs(1)).toBeLessThanOrEqual(2800);
    expect(computeBaitSlowdownMs(500)).toBeGreaterThanOrEqual(550);

    // Music profile reaches MAX_MUSIC_BPM and all 3 layers at 25% fill
    const state = createGameState();
    startStage(state, 1, { resetScore: true, countdown: false });
    const startProf = computeMusicProfile({
      level: 1,
      length: state.snake.segments.length,
      startLength: state.levelConfig.startLength,
      initialAvailableTiles: state.initialAvailableTiles,
    });
    expect(startProf.bpm).toBeGreaterThanOrEqual(BASE_MUSIC_BPM);
    expect(startProf.bpm).toBeLessThan(MAX_MUSIC_BPM);
    expect(startProf.layer2).toBe(false);
    expect(startProf.layer3).toBe(false);

    const quarterFillLen = Math.ceil(state.initialAvailableTiles * 0.25);
    const peakProf = computeMusicProfile({
      level: 1,
      length: quarterFillLen,
      startLength: state.levelConfig.startLength,
      initialAvailableTiles: state.initialAvailableTiles,
    });
    expect(peakProf.bpm).toBe(MAX_MUSIC_BPM);
    expect(peakProf.layer2).toBe(true);
    expect(peakProf.layer3).toBe(true);
  });

  it('maintains shop economy balance so early clears unlock tier-1 items without trivializing late tiers', () => {
    // Clearing Level 1 at ~28% fill (~175 segments) + 15s lure should afford tier-1 Max Ammo / Extra Life / Lure Radius
    const lvl1Clear = computeStageClearScore({
      finalLength: 175,
      level: 1,
      lureTimeMs: 15000,
    });
    const maxAmmoCost = SHOP_CATALOG.find((i) => i.id === 'maxAmmo').costs[0];
    const extraLifeCost = SHOP_CATALOG.find((i) => i.id === 'extraLife').costs[0];
    const multiBaitCost = SHOP_CATALOG.find((i) => i.id === 'maxActiveBaits').costs[0];

    expect(lvl1Clear).toBeGreaterThanOrEqual(maxAmmoCost);
    expect(lvl1Clear).toBeGreaterThanOrEqual(extraLifeCost);
    expect(lvl1Clear).toBeLessThan(multiBaitCost);

    // Verify ascending tier costs within every catalog item
    for (const item of SHOP_CATALOG) {
      for (let i = 1; i < item.costs.length; i += 1) {
        expect(item.costs[i]).toBeGreaterThan(item.costs[i - 1]);
      }
    }
    expect(MAX_LIVES_CAP).toBe(3);
  });

  it('guarantees >= 4 tile spawn clearance and accurate shed-scale fill metrics across Levels 1..20', () => {
    const state = createGameState();
    for (let lvl = 1; lvl <= 20; lvl += 1) {
      startStage(state, lvl, { resetScore: true, countdown: false });
      const head = state.snake.segments[0];
      const dist = toroidalManhattan(
        head,
        state.bug,
        state.cols,
        state.rows,
        !state.levelConfig.closedEdges
      );
      expect(dist).toBeGreaterThanOrEqual(4);

      const metrics = computeFillMetrics(state);
      expect(metrics.fillRatio).toBeGreaterThan(0);
      expect(metrics.fillProgress25).toBeGreaterThanOrEqual(0);
      expect(metrics.fillProgress25).toBeLessThanOrEqual(1);
    }
    expect(SHED_FILL_THRESHOLD).toBe(0.45);
    expect(SHED_BAITS_PER_DROP).toBe(3);

    // Frenzy speed divisor makes snake faster during active bait lure
    startStage(state, 1, { resetScore: true, countdown: false });
    const normalTick = getEffectiveSnakeTickMs(state);
    state.snake.isFrenzy = true;
    const frenzyTick = getEffectiveSnakeTickMs(state);
    expect(frenzyTick).toBeLessThan(normalTick);
  });
});
