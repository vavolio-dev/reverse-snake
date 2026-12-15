export const GAME_VERSION = 'v3.1';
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

export const AMMO_SPAWN_INTERVAL_MS = 3200;
export const MAX_ACTIVE_PICKUPS_BASE = 3;
export const FRENZY_SPEED_DIVISOR = 1.1; // +10% speed boost during Feeding Frenzy
export const MIN_SNAKE_TICK_MS = 104; // Hard floor so Snake never outruns Bug (82ms) or skips animation
export const CLOSED_EDGES_START_LEVEL = 10;

export const INITIAL_MAX_AMMO = 3;
export const INITIAL_LURE_RADIUS = 3;
export const INITIAL_MAX_PICKUPS = 3;
export const INITIAL_THROW_POWER = 2;
export const DEFAULT_MAX_ACTIVE_BAITS = 1;
export const DEFAULT_STARTING_LIVES = 1;
export const MAX_LIVES_CAP = 3;
export const SHED_FILL_THRESHOLD = 0.45; // Drop Shed Scales once Snake >= 45% fill capacity
export const SHED_BAITS_PER_DROP = 3; // 1 Shed Scale every 3 baits eaten above 45% fill
export const BAIT_SLOWDOWN_PERCENT = 0.3; // 30% peak base speed drop at 25% fill capacity
export const POISON_SLOW_STEP = 0.06; // +6% peak slowdown per poison tier
export const POISON_DIZZY_STEP = 0.08; // +8% peak dizzy rate per poison tier
export const MAX_DIZZY_CHANCE = 0.85;
export const BAIT_SLOWDOWN_BASE_MS = 26000;
export const MIN_BAIT_SLOWDOWN_MS = 550;
export const MAX_BAIT_SLOWDOWN_MS = 2800;
export const RETRY_BANNER_DURATION_MS = 1800;
export const RUN_COUNTDOWN_MS = 3000;
export const GO_BANNER_DURATION_MS = 550;
export const GAME_OVER_TIMEOUT_MS = 30000;

export const SCORE_CONFIG = Object.freeze({
  lurePointsPerSecond: 8,
  pointsPerSnakeSegment: 10,
  levelBonusBase: 250,
});

/**
 * Returns configuration for a given 1-based stage level, matching GDD v3.1 Section 8.
 */
export function getLevelConfig(level) {
  const lvl = Math.max(1, Math.floor(level));
  const closedEdges = lvl >= CLOSED_EDGES_START_LEVEL;

  if (lvl === 1) {
    return {
      level: 1,
      startLength: 5,
      stageStartTickMs: 220,
      stageMaxTickMs: 150,
      baseTickMs: 220,
      maxAmmo: INITIAL_MAX_AMMO,
      maxActiveBaits: DEFAULT_MAX_ACTIVE_BAITS,
      lureRadius: INITIAL_LURE_RADIUS,
      throwPower: INITIAL_THROW_POWER,
      growthPerBait: 4,
      dizzyChance: 0.45,
      shedScales: true,
      closedEdges,
      levelBonus: SCORE_CONFIG.levelBonusBase * 1,
      maxPickups: INITIAL_MAX_PICKUPS,
      layout: 'OPEN',
      layoutLabel: 'Open Wrap-Around',
    };
  }
  if (lvl === 2) {
    return {
      level: 2,
      startLength: 6,
      stageStartTickMs: 215,
      stageMaxTickMs: 145,
      baseTickMs: 215,
      maxAmmo: INITIAL_MAX_AMMO,
      maxActiveBaits: DEFAULT_MAX_ACTIVE_BAITS,
      lureRadius: INITIAL_LURE_RADIUS,
      throwPower: INITIAL_THROW_POWER,
      growthPerBait: 4,
      dizzyChance: 0.42,
      shedScales: true,
      closedEdges,
      levelBonus: SCORE_CONFIG.levelBonusBase * 2,
      maxPickups: INITIAL_MAX_PICKUPS,
      layout: 'OPEN',
      layoutLabel: 'Open Wrap-Around',
    };
  }
  if (lvl === 3) {
    return {
      level: 3,
      startLength: 7,
      stageStartTickMs: 210,
      stageMaxTickMs: 140,
      baseTickMs: 210,
      maxAmmo: INITIAL_MAX_AMMO,
      maxActiveBaits: DEFAULT_MAX_ACTIVE_BAITS,
      lureRadius: 2,
      throwPower: INITIAL_THROW_POWER + 1,
      growthPerBait: 4,
      dizzyChance: 0.38,
      shedScales: true,
      closedEdges,
      levelBonus: SCORE_CONFIG.levelBonusBase * 3,
      maxPickups: INITIAL_MAX_PICKUPS,
      layout: 'CENTER_PILLARS',
      layoutLabel: '2 Center Pillars',
    };
  }
  if (lvl === 4) {
    return {
      level: 4,
      startLength: 8,
      stageStartTickMs: 205,
      stageMaxTickMs: 135,
      baseTickMs: 205,
      maxAmmo: 2,
      maxActiveBaits: DEFAULT_MAX_ACTIVE_BAITS,
      lureRadius: 2,
      throwPower: INITIAL_THROW_POWER + 1,
      growthPerBait: 3,
      dizzyChance: 0.34,
      shedScales: true,
      closedEdges,
      levelBonus: SCORE_CONFIG.levelBonusBase * 4,
      maxPickups: 2,
      layout: 'CORNER_BRACKETS',
      layoutLabel: '4 Corner L-Brackets',
    };
  }
  if (lvl === 5) {
    return {
      level: 5,
      startLength: 9,
      stageStartTickMs: 200,
      stageMaxTickMs: 130,
      baseTickMs: 200,
      maxAmmo: 2,
      maxActiveBaits: DEFAULT_MAX_ACTIVE_BAITS,
      lureRadius: 2,
      throwPower: INITIAL_THROW_POWER + 2,
      growthPerBait: 3,
      dizzyChance: 0.3,
      shedScales: true,
      closedEdges,
      levelBonus: SCORE_CONFIG.levelBonusBase * 5,
      maxPickups: 2,
      layout: 'CENTRAL_CROSS',
      layoutLabel: 'Central Cross Barrier',
    };
  }

  const extra = lvl - 6;
  const stageStartTickMs = closedEdges ? 180 : Math.max(184, 195 - extra * 4);
  const stageMaxTickMs = closedEdges ? 115 : Math.max(118, 126 - Math.round((extra * 8) / 3));
  const dizzyChance = closedEdges ? 0.2 : Math.max(0.22, Number((0.26 - extra * 0.013).toFixed(3)));

  return {
    level: lvl,
    startLength: Math.min(18, 10 + extra),
    stageStartTickMs,
    stageMaxTickMs,
    baseTickMs: stageStartTickMs,
    maxAmmo: 2,
    maxActiveBaits: DEFAULT_MAX_ACTIVE_BAITS,
    lureRadius: 1,
    throwPower: INITIAL_THROW_POWER + 2,
    growthPerBait: 3,
    dizzyChance,
    shedScales: true,
    closedEdges,
    levelBonus: SCORE_CONFIG.levelBonusBase * lvl,
    maxPickups: 2,
    layout: 'PROCEDURAL',
    layoutLabel: closedEdges ? `Closed Sector ${lvl}` : `Endless Sector ${lvl}`,
  };
}
