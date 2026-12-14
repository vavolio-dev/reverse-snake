export const GAME_VERSION = 'v2.5';
export const LEADERBOARD_LIMIT = 5;
export const PLAYER_ID_MAX_LEN = 5;

export const GRID_COLS = 25;
export const GRID_ROWS = 25;

export const DIRECTIONS = Object.freeze({
  UP: Object.freeze({ dx: 0, dy: -1, name: 'UP' }),
  RIGHT: Object.freeze({ dx: 1, dy: 0, name: 'RIGHT' }),
  DOWN: Object.freeze({ dx: 0, dy: 1, name: 'DOWN' }),
  LEFT: Object.freeze({ dx: -1, dy: 0, name: 'LEFT' }),
});

export const DIR_ORDER = Object.freeze(['UP', 'RIGHT', 'DOWN', 'LEFT']);

export const OPPOSITE_DIR = Object.freeze({
  UP: 'DOWN',
  DOWN: 'UP',
  LEFT: 'RIGHT',
  RIGHT: 'LEFT',
});

export const GAME_STATUS = Object.freeze({
  TITLE: 'TITLE',
  PLAYING: 'PLAYING',
  PAUSED: 'PAUSED',
  STAGE_CLEAR: 'STAGE_CLEAR',
  SHOP: 'SHOP',
  GAME_OVER: 'GAME_OVER',
});

export const AMMO_SPAWN_INTERVAL_MS = 3800;
export const MAX_ACTIVE_PICKUPS_BASE = 3;
export const GROWTH_ACCEL_FACTOR = 0.965; // ~3.5% faster per bait eaten
export const FRENZY_SPEED_DIVISOR = 1.1; // +10% speed boost during Feeding Frenzy
export const MIN_BASE_TICK_MS = 120; // Base tick cap reached at Level 10
export const MIN_SNAKE_TICK_MS = 100; // Hard floor so Snake never outruns Bug (94ms) or skips animation
export const CLOSED_EDGES_START_LEVEL = 10;

export const INITIAL_MAX_AMMO = 3;
export const INITIAL_LURE_RADIUS = 3;
export const INITIAL_MAX_PICKUPS = 3;
export const INITIAL_THROW_POWER = 2;
export const DEFAULT_MAX_ACTIVE_BAITS = 1;
export const DEFAULT_STARTING_LIVES = 1;
export const MAX_LIVES_CAP = 3;
export const SHED_MIN_LENGTH_LVL1 = 25;
export const SHED_MIN_LENGTH_CAP = 15;

/**
 * Returns the minimum snake length required before eating bait leaves behind a Shed Scale.
 * Scales inversely with level from 25 at Level 1 down to a cap of 15 at Level 10+.
 */
export function computeShedThresholdLength(level) {
  const lvl = Math.max(1, Math.floor(level));
  return Math.max(SHED_MIN_LENGTH_CAP, Math.round(SHED_MIN_LENGTH_LVL1 - ((lvl - 1) * 10) / 9));
}
export const BAIT_SLOWDOWN_PERCENT = 0.3; // 30% base speed drop after eating bait
export const POISON_SLOW_STEP = 0.06; // +6% slowdown per poison tier
export const POISON_DIZZY_STEP = 0.08; // +8% dizzy rate per poison tier
export const MAX_DIZZY_CHANCE = 0.85;
export const BAIT_SLOWDOWN_BASE_MS = 12000;
export const MIN_BAIT_SLOWDOWN_MS = 200;
export const RETRY_BANNER_DURATION_MS = 1800;
export const RUN_COUNTDOWN_MS = 3000;
export const GO_BANNER_DURATION_MS = 550;
export const GAME_OVER_TIMEOUT_MS = 30000;

export const SCORE_CONFIG = Object.freeze({
  lurePointsPerSecond: 25,
  pointsPerSnakeSegment: 50,
  levelBonusBase: 200,
});

/**
 * Returns configuration for a given 1-based stage level, matching GDD v2.2 Section 8.
 */
export function getLevelConfig(level) {
  const lvl = Math.max(1, Math.floor(level));
  const baseTickMs = Math.max(MIN_BASE_TICK_MS, 210 - (lvl - 1) * 10);
  const closedEdges = lvl >= CLOSED_EDGES_START_LEVEL;
  const shedThresholdLength = computeShedThresholdLength(lvl);

  if (lvl === 1) {
    return {
      level: 1,
      startLength: 5,
      baseTickMs,
      maxAmmo: INITIAL_MAX_AMMO,
      maxActiveBaits: DEFAULT_MAX_ACTIVE_BAITS,
      lureRadius: INITIAL_LURE_RADIUS,
      throwPower: INITIAL_THROW_POWER,
      growthPerBait: 2,
      dizzyChance: 0.35,
      shedScales: true,
      shedThresholdLength,
      closedEdges,
      levelBonus: SCORE_CONFIG.levelBonusBase * 1,
      maxPickups: INITIAL_MAX_PICKUPS,
      targetLength: 11,
      layout: 'OPEN',
      layoutLabel: 'Open Wrap-Around',
    };
  }
  if (lvl === 2) {
    return {
      level: 2,
      startLength: 6,
      baseTickMs,
      maxAmmo: INITIAL_MAX_AMMO,
      maxActiveBaits: DEFAULT_MAX_ACTIVE_BAITS,
      lureRadius: INITIAL_LURE_RADIUS,
      throwPower: INITIAL_THROW_POWER,
      growthPerBait: 2,
      dizzyChance: 0.35,
      shedScales: true,
      shedThresholdLength,
      closedEdges,
      levelBonus: SCORE_CONFIG.levelBonusBase * 2,
      maxPickups: INITIAL_MAX_PICKUPS,
      targetLength: 14,
      layout: 'OPEN',
      layoutLabel: 'Open Wrap-Around',
    };
  }
  if (lvl === 3) {
    return {
      level: 3,
      startLength: 7,
      baseTickMs,
      maxAmmo: INITIAL_MAX_AMMO,
      maxActiveBaits: DEFAULT_MAX_ACTIVE_BAITS,
      lureRadius: 2,
      throwPower: INITIAL_THROW_POWER + 1,
      growthPerBait: 2,
      dizzyChance: 0.2,
      shedScales: true,
      shedThresholdLength,
      closedEdges,
      levelBonus: SCORE_CONFIG.levelBonusBase * 3,
      maxPickups: INITIAL_MAX_PICKUPS,
      targetLength: 15,
      layout: 'CENTER_PILLARS',
      layoutLabel: '2 Center Pillars',
    };
  }
  if (lvl === 4) {
    return {
      level: 4,
      startLength: 8,
      baseTickMs,
      maxAmmo: 2,
      maxActiveBaits: DEFAULT_MAX_ACTIVE_BAITS,
      lureRadius: 2,
      throwPower: INITIAL_THROW_POWER + 1,
      growthPerBait: 1,
      dizzyChance: 0.2,
      shedScales: true,
      shedThresholdLength,
      closedEdges,
      levelBonus: SCORE_CONFIG.levelBonusBase * 4,
      maxPickups: 2,
      targetLength: 15,
      layout: 'CORNER_BRACKETS',
      layoutLabel: '4 Corner L-Brackets',
    };
  }
  if (lvl === 5) {
    return {
      level: 5,
      startLength: 9,
      baseTickMs,
      maxAmmo: 2,
      maxActiveBaits: DEFAULT_MAX_ACTIVE_BAITS,
      lureRadius: 2,
      throwPower: INITIAL_THROW_POWER + 2,
      growthPerBait: 1,
      dizzyChance: 0.1,
      shedScales: true,
      shedThresholdLength,
      closedEdges,
      levelBonus: SCORE_CONFIG.levelBonusBase * 5,
      maxPickups: 2,
      targetLength: 16,
      layout: 'CENTRAL_CROSS',
      layoutLabel: 'Central Cross Barrier',
    };
  }

  const extra = lvl - 6;
  return {
    level: lvl,
    startLength: Math.min(20, 10 + extra),
    baseTickMs,
    maxAmmo: 2,
    maxActiveBaits: DEFAULT_MAX_ACTIVE_BAITS,
    lureRadius: 1,
    throwPower: INITIAL_THROW_POWER + 2,
    growthPerBait: 1,
    dizzyChance: 0.1,
    shedScales: true,
    shedThresholdLength,
    closedEdges,
    levelBonus: SCORE_CONFIG.levelBonusBase * lvl,
    maxPickups: 2,
    targetLength: Math.min(28, 16 + extra * 2),
    layout: 'PROCEDURAL',
    layoutLabel: closedEdges ? `Closed Sector ${lvl}` : `Endless Sector ${lvl}`,
  };
}
