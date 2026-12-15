import {
  GRID_COLS,
  GRID_ROWS,
  DIR_ORDER,
  OPPOSITE_DIR,
  GAME_STATUS,
  AMMO_SPAWN_INTERVAL_MS,
  FRENZY_SPEED_DIVISOR,
  MIN_SNAKE_TICK_MS,
  SHED_FILL_THRESHOLD,
  SHED_BAITS_PER_DROP,
  INITIAL_MAX_AMMO,
  INITIAL_LURE_RADIUS,
  INITIAL_MAX_PICKUPS,
  INITIAL_THROW_POWER,
  DEFAULT_MAX_ACTIVE_BAITS,
  DEFAULT_STARTING_LIVES,
  BAIT_SLOWDOWN_PERCENT,
  POISON_SLOW_STEP,
  POISON_DIZZY_STEP,
  MAX_DIZZY_CHANCE,
  BAIT_SLOWDOWN_BASE_MS,
  MIN_BAIT_SLOWDOWN_MS,
  MAX_BAIT_SLOWDOWN_MS,
  RETRY_BANNER_DURATION_MS,
  RUN_COUNTDOWN_MS,
  GO_BANNER_DURATION_MS,
  GAME_OVER_TIMEOUT_MS,
  getLevelConfig,
} from './constants.js';
import {
  tileKey,
  sameTile,
  stepTile,
  toroidalChebyshev,
  buildArenaWalls,
  buildInitialSnake,
  findRandomOpenTile,
} from './grid.js';
import { chooseSnakeDirection } from './ai.js';
import { computeLureScore, computeStageClearSummary } from './scoring.js';
import { createDefaultUpgrades } from './shop.js';

export function computeFillMetrics(state) {
  const avail = Math.max(1, state.initialAvailableTiles || state.cols * state.rows);
  const len = state.snake?.segments?.length || state.levelConfig?.startLength || 5;
  const fillRatio = len / avail;
  const fillProgress25 = Math.min(1, Math.max(0, fillRatio / 0.25));
  return { fillRatio, fillProgress25, initialAvailableTiles: avail };
}

export function computeEffectScale(fillProgress25 = 1) {
  return 0.35 + 0.65 * Math.min(1, Math.max(0, fillProgress25));
}

export function computeEffectiveSlowdownPercent(poisonLevel = 0, fillProgress25 = 1) {
  const effectScale = computeEffectScale(fillProgress25);
  const peak = BAIT_SLOWDOWN_PERCENT + Math.max(0, poisonLevel) * POISON_SLOW_STEP;
  return effectScale * peak;
}

export function computeEffectiveDizzyChance(baseDizzyChance, poisonLevel = 0, fillProgress25 = 1) {
  const effectScale = computeEffectScale(fillProgress25);
  const peak = Math.min(MAX_DIZZY_CHANCE, baseDizzyChance + Math.max(0, poisonLevel) * POISON_DIZZY_STEP);
  return effectScale * peak;
}

export function computeBaitSlowdownMs(snakeLength) {
  const len = Math.max(1, snakeLength);
  return Math.max(MIN_BAIT_SLOWDOWN_MS, Math.min(MAX_BAIT_SLOWDOWN_MS, Math.round(BAIT_SLOWDOWN_BASE_MS / len)));
}

export function createGameState({
  cols = GRID_COLS,
  rows = GRID_ROWS,
  rng = Math.random,
  throwPower = null,
  maxActiveBaits = null,
  maxAmmo = null,
  lureRadius = null,
  maxPickups = null,
  poisonLevel = 0,
  lives = DEFAULT_STARTING_LIVES,
  maxLives = null,
  integrityHooks = null,
} = {}) {
  const startLives = Math.max(1, Math.floor(lives));
  const resolvedMaxLives = Math.max(startLives, Math.floor(maxLives ?? startLives));
  const initialUpgrades = createDefaultUpgrades({
    maxAmmo: maxAmmo ?? INITIAL_MAX_AMMO,
    lureRadius: lureRadius ?? INITIAL_LURE_RADIUS,
    maxPickups: maxPickups ?? INITIAL_MAX_PICKUPS,
    throwPower: throwPower ?? INITIAL_THROW_POWER,
    poisonLevel,
    maxActiveBaits: maxActiveBaits ?? DEFAULT_MAX_ACTIVE_BAITS,
  });
  const state = {
    cols,
    rows,
    rng,
    debugTainted: false,
    throwPowerOverride: throwPower,
    maxActiveBaitsOverride: maxActiveBaits,
    maxAmmoOverride: maxAmmo,
    lureRadiusOverride: lureRadius,
    maxPickupsOverride: maxPickups,
    poisonLevelOverride: poisonLevel,
    initialLivesOverride: startLives,
    maxLivesOverride: resolvedMaxLives,
    status: GAME_STATUS.TITLE,
    level: 1,
    lives: startLives,
    maxLives: resolvedMaxLives,
    maxPickups: initialUpgrades.maxPickups,
    upgrades: initialUpgrades,
    walletPoints: 0,
    bankedScore: 0,
    stageLureTimeMs: 0,
    stageLureScoreEarned: 0,
    totalScore: 0,
    bestSnakeLength: 0,
    levelBestLength: 5,
    retryBannerMs: 0,
    retryReason: null,
    countdownRemainingMs: 0,
    goBannerMs: 0,
    gameOverElapsedMs: 0,
    levelConfig: getLevelConfig(1),
    initialAvailableTiles: cols * rows,
    walls: new Set(),
    shedScales: new Set(),
    bug: {
      x: cols - 5,
      y: Math.floor(rows / 2),
      prevX: cols - 5,
      prevY: Math.floor(rows / 2),
      dir: 'LEFT',
      inputQueue: [],
      ammo: 1,
      maxAmmo: initialUpgrades.maxAmmo,
      lureRadius: initialUpgrades.lureRadius,
      throwPower: initialUpgrades.throwPower,
      maxActiveBaits: initialUpgrades.maxActiveBaits,
      moveAccumMs: 0,
      tickMs: 164,
    },
    snake: {
      segments: [],
      prevSegments: [],
      dir: 'RIGHT',
      pendingGrowth: 0,
      stageGrowthEarned: 0,
      shedPendingCount: 0,
      shedBaitsAboveThreshold: 0,
      baitsEaten: 0,
      moveAccumMs: 0,
      currentTickMs: 210,
      isFrenzy: false,
      slowdownRemainingMs: 0,
      slowdownTotalMs: 0,
      target: null,
    },
    ammoPickups: [],
    droppedBaits: [],
    throwEffects: [],
    ammoSpawnAccumMs: 0,
    elapsedMs: 0,
    lastClearSummary: null,
    lastEndReason: null,
    events: [],
  };
  if (integrityHooks) {
    Object.defineProperty(state, '_ih', {
      value: integrityHooks,
      enumerable: false,
      writable: false,
      configurable: false,
    });
  }
  return state;
}

function isSolidObstacle(state, tile) {
  const key = tileKey(tile.x, tile.y);
  return state.walls.has(key) || state.shedScales.has(key);
}

function getSolidObstacleSet(state) {
  if (state.shedScales.size === 0) return state.walls;
  const combined = new Set(state.walls);
  for (const k of state.shedScales) {
    combined.add(k);
  }
  return combined;
}

function isSnakeTile(state, tile) {
  return state.snake.segments.some((seg) => sameTile(tile, seg));
}

function buildOccupiedSet(state) {
  const occupied = new Set(state.walls);
  for (const k of state.shedScales) {
    occupied.add(k);
  }
  occupied.add(tileKey(state.bug.x, state.bug.y));
  for (const seg of state.snake.segments) {
    occupied.add(tileKey(seg.x, seg.y));
  }
  for (const p of state.ammoPickups) {
    occupied.add(tileKey(p.x, p.y));
  }
  for (const b of state.droppedBaits) {
    occupied.add(tileKey(b.x, b.y));
  }
  return occupied;
}

export function spawnAmmoPickup(state) {
  const cap = state.maxPickups ?? state.upgrades?.maxPickups ?? state.levelConfig.maxPickups;
  if (state.ammoPickups.length >= cap) {
    return false;
  }
  const occupied = buildOccupiedSet(state);
  const tile = findRandomOpenTile(occupied, state.cols, state.rows, state.rng);
  if (!tile) return false;
  state.ammoPickups.push({
    x: tile.x,
    y: tile.y,
    spawnedAt: state.elapsedMs,
  });
  return true;
}

export function startStage(
  state,
  level = 1,
  {
    resetScore = false,
    restoreLives = false,
    countdown = true,
    throwPower = null,
    maxActiveBaits = null,
    maxAmmo = null,
    lureRadius = null,
    maxPickups = null,
  } = {}
) {
  if (resetScore) {
    state.lives = state.initialLivesOverride ?? DEFAULT_STARTING_LIVES;
    state.maxLives = Math.max(state.lives, state.maxLivesOverride ?? state.lives);
    state.upgrades = createDefaultUpgrades({
      maxAmmo: state.maxAmmoOverride ?? INITIAL_MAX_AMMO,
      lureRadius: state.lureRadiusOverride ?? INITIAL_LURE_RADIUS,
      maxPickups: state.maxPickupsOverride ?? INITIAL_MAX_PICKUPS,
      throwPower: state.throwPowerOverride ?? INITIAL_THROW_POWER,
      poisonLevel: state.poisonLevelOverride ?? 0,
      maxActiveBaits: state.maxActiveBaitsOverride ?? DEFAULT_MAX_ACTIVE_BAITS,
    });
    state.walletPoints = 0;
    state.bankedScore = 0;
    state.totalScore = 0;
    state.bestSnakeLength = 0;
  } else if (restoreLives) {
    state.lives = state.maxLives;
  }

  state.stageLureTimeMs = 0;
  state.stageLureScoreEarned = 0;
  state.totalScore = state.bankedScore;
  state.retryBannerMs = 0;
  state.retryReason = null;
  state.countdownRemainingMs = countdown ? RUN_COUNTDOWN_MS : 0;
  state.goBannerMs = 0;
  state.gameOverElapsedMs = 0;

  const prevLevel = state.level;
  const config = getLevelConfig(level);
  const resolvedMaxAmmo = maxAmmo ?? state.upgrades.maxAmmo;
  const resolvedLureRadius = lureRadius ?? state.upgrades.lureRadius;
  const resolvedThrowPower = throwPower ?? state.upgrades.throwPower;
  const resolvedMaxBaits = maxActiveBaits ?? state.upgrades.maxActiveBaits;
  state.maxPickups = maxPickups ?? state.upgrades.maxPickups;
  state.level = config.level;
  state.levelConfig = config;
  state.levelBestLength =
    resetScore || config.level !== prevLevel
      ? config.startLength
      : Math.max(state.levelBestLength || 0, config.startLength);
  state.walls = buildArenaWalls(config, state.cols, state.rows);
  state.initialAvailableTiles = Math.max(1, state.cols * state.rows - state.walls.size);
  state.shedScales = new Set();

  const cy = Math.floor(state.rows / 2);
  const bugStartX = state.cols - 5;
  const startStageTick = config.stageStartTickMs ?? config.baseTickMs;
  state.bug = {
    x: bugStartX,
    y: cy,
    prevX: bugStartX,
    prevY: cy,
    dir: 'LEFT',
    inputQueue: [],
    ammo: 1,
    maxAmmo: resolvedMaxAmmo,
    lureRadius: resolvedLureRadius,
    throwPower: resolvedThrowPower,
    maxActiveBaits: resolvedMaxBaits,
    moveAccumMs: 0,
    tickMs: Math.max(82, Math.round(startStageTick * 0.78)),
  };

  const initialSnake = buildInitialSnake(
    config.startLength,
    state.walls,
    state.cols,
    state.rows,
    !config.closedEdges,
    { x: bugStartX, y: cy }
  );
  state.snake = {
    segments: initialSnake.segments,
    prevSegments: initialSnake.segments.map((s) => ({ ...s })),
    dir: initialSnake.dir,
    pendingGrowth: 0,
    stageGrowthEarned: 0,
    shedPendingCount: 0,
    shedBaitsAboveThreshold: 0,
    baitsEaten: 0,
    moveAccumMs: 0,
    currentTickMs: startStageTick,
    isFrenzy: false,
    slowdownRemainingMs: 0,
    slowdownTotalMs: 0,
    target: { x: bugStartX, y: cy },
  };

  state.ammoPickups = [];
  state.droppedBaits = [];
  state.throwEffects = [];
  state.ammoSpawnAccumMs = 0;
  state.elapsedMs = 0;
  state.lastClearSummary = null;
  state.lastEndReason = null;
  state.events = [];
  state.status = GAME_STATUS.PLAYING;

  spawnAmmoPickup(state);
  spawnAmmoPickup(state);

  if (resetScore) {
    state.debugTainted = false;
    state._ih?.onRunReset?.(config.level, config.startLength);
  } else {
    state._ih?.onStageStart?.(config.level, config.startLength);
  }

  return state;
}

export function isSnakeInLureRadius(state) {
  if (!state.snake.segments.length) return false;
  const head = state.snake.segments[0];
  const wrap = !state.levelConfig?.closedEdges;
  const dist = toroidalChebyshev(head, state.bug, state.cols, state.rows, wrap);
  return dist <= state.bug.lureRadius;
}

export function canDropBait(state) {
  if (state.status !== GAME_STATUS.PLAYING) return false;
  if (state.countdownRemainingMs > 0) return false;
  if (state.bug.ammo <= 0) return false;
  if (state.droppedBaits.length >= state.bug.maxActiveBaits) return false;
  return isSnakeInLureRadius(state);
}

export function queueBugDirection(state, dirName) {
  if (state.status !== GAME_STATUS.PLAYING) return;
  const q = state.bug.inputQueue;
  const lastPlanned = q.length > 0 ? q[q.length - 1] : state.bug.dir;
  if (dirName === lastPlanned || dirName === OPPOSITE_DIR[lastPlanned]) return;
  if (q.length < 2) {
    q.push(dirName);
  }
}

function isBaitBlockedTile(state, tile) {
  if (isSolidObstacle(state, tile)) {
    return true;
  }
  if (isSnakeTile(state, tile)) {
    return true;
  }
  return state.droppedBaits.some((b) => sameTile(b, tile));
}

/**
 * Throws bait forward in the Bug's movement direction for `throwPower` cells.
 * If a wall or Snake segment is in the way, bounces in a random open direction
 * other than the direction it came from.
 */
export function resolveBaitThrow(state, throwPower = state.bug.throwPower) {
  let pos = { x: state.bug.x, y: state.bug.y };
  let dir = state.bug.dir;
  const path = [{ ...pos }];
  let bounced = false;
  const steps = Math.max(0, Math.floor(throwPower));
  const wrap = !state.levelConfig?.closedEdges;

  for (let i = 0; i < steps; i += 1) {
    const next = stepTile(pos, dir, state.cols, state.rows, wrap);
    if (next && !isBaitBlockedTile(state, next)) {
      pos = next;
      path.push({ ...pos });
      continue;
    }

    const cameFrom = OPPOSITE_DIR[dir];
    const bounceOptions = [];
    for (const cand of DIR_ORDER) {
      if (cand === dir || cand === cameFrom) continue;
      const candTile = stepTile(pos, cand, state.cols, state.rows, wrap);
      if (candTile && !isBaitBlockedTile(state, candTile)) {
        bounceOptions.push({ dir: cand, tile: candTile });
      }
    }

    if (bounceOptions.length === 0) {
      break;
    }

    const pickIdx = Math.floor(state.rng() * bounceOptions.length);
    const chosen = bounceOptions[pickIdx];
    dir = chosen.dir;
    pos = chosen.tile;
    bounced = true;
    path.push({ ...pos });
  }

  return {
    landing: pos,
    finalDir: dir,
    bounced,
    path,
  };
}

export function triggerDropBait(state) {
  if (!canDropBait(state)) {
    state.events.push({ type: 'drop_blocked' });
    return false;
  }
  state.bug.ammo -= 1;
  state._ih?.onBaitThrown?.();
  const result = resolveBaitThrow(state);
  const existing = state.droppedBaits.find((b) => sameTile(b, result.landing));
  if (existing) {
    existing.createdAt = state.elapsedMs;
  } else {
    state.droppedBaits.push({
      x: result.landing.x,
      y: result.landing.y,
      createdAt: state.elapsedMs,
    });
  }
  state.throwEffects.push({
    path: result.path,
    bounced: result.bounced,
    createdAt: state.elapsedMs,
  });
  state.snake.isFrenzy = true;
  state.events.push({
    type: 'bait_dropped',
    x: result.landing.x,
    y: result.landing.y,
    bounced: result.bounced,
    path: result.path,
  });
  return true;
}

export function pauseGame(state) {
  if (state.status === GAME_STATUS.PLAYING) {
    state.status = GAME_STATUS.PAUSED;
    return true;
  }
  return false;
}

export function togglePause(state) {
  if (state.status === GAME_STATUS.PLAYING) {
    state.status = GAME_STATUS.PAUSED;
  } else if (state.status === GAME_STATUS.PAUSED) {
    state.status = GAME_STATUS.PLAYING;
    state.countdownRemainingMs = RUN_COUNTDOWN_MS;
    state.goBannerMs = 0;
    state.events.push({ type: 'countdown_tick', remainingSec: Math.ceil(RUN_COUNTDOWN_MS / 1000) });
  }
}

export function getEffectiveSnakeBaseTickMs(state) {
  const { fillProgress25 } = computeFillMetrics(state);
  const startTick = state.levelConfig.stageStartTickMs ?? state.levelConfig.baseTickMs;
  const maxTick = state.levelConfig.stageMaxTickMs ?? state.levelConfig.baseTickMs;
  return startTick - fillProgress25 * (startTick - maxTick);
}

export function getEffectiveBugTickMs(state) {
  const currentBaseTickMs = getEffectiveSnakeBaseTickMs(state);
  return Math.max(82, Math.round(currentBaseTickMs * 0.78));
}

export function getEffectiveSnakeTickMs(state) {
  const { fillProgress25 } = computeFillMetrics(state);
  const currentBaseTickMs = getEffectiveSnakeBaseTickMs(state);
  const frenzyAdjusted = state.snake.isFrenzy ? currentBaseTickMs / FRENZY_SPEED_DIVISOR : currentBaseTickMs;
  const clampedBase = Math.max(MIN_SNAKE_TICK_MS, frenzyAdjusted);
  if (state.snake.slowdownRemainingMs > 0) {
    const slowPct = computeEffectiveSlowdownPercent(state.upgrades?.poisonLevel ?? 0, fillProgress25);
    return clampedBase / (1 - slowPct);
  }
  return clampedBase;
}

function isTileBlockedForBug(state, tile) {
  if (!tile) return true;
  return state.walls.has(tileKey(tile.x, tile.y));
}

export function stepBug(state) {
  state._ih?.onBugStep?.();
  state.bug.prevX = state.bug.x;
  state.bug.prevY = state.bug.y;
  const wrap = !state.levelConfig?.closedEdges;

  let chosenDir = state.bug.dir;
  if (state.bug.inputQueue.length > 0) {
    const queuedDir = state.bug.inputQueue[0];
    if (queuedDir === OPPOSITE_DIR[state.bug.dir]) {
      state.bug.inputQueue.shift();
    } else {
      const testTile = stepTile(state.bug, queuedDir, state.cols, state.rows, wrap);
      if (!isTileBlockedForBug(state, testTile)) {
        chosenDir = state.bug.inputQueue.shift();
      } else if (state.bug.inputQueue.length > 1) {
        state.bug.inputQueue.shift();
        const altDir = state.bug.inputQueue[0];
        if (altDir !== OPPOSITE_DIR[state.bug.dir]) {
          const altTile = stepTile(state.bug, altDir, state.cols, state.rows, wrap);
          if (!isTileBlockedForBug(state, altTile)) {
            chosenDir = state.bug.inputQueue.shift();
          }
        } else {
          state.bug.inputQueue.shift();
        }
      } else {
        const currTest = stepTile(state.bug, state.bug.dir, state.cols, state.rows, wrap);
        if (isTileBlockedForBug(state, currTest)) {
          state.bug.inputQueue.shift();
        }
      }
    }
  }

  state.bug.dir = chosenDir;
  const nextTile = stepTile(state.bug, chosenDir, state.cols, state.rows, wrap);

  // v2.2/v2.3: Touching ANY Snake segment OR a Shed Scale triggers bug collision (costs 1 life / Game Over)
  const hitShed = Boolean(nextTile && state.shedScales.has(tileKey(nextTile.x, nextTile.y)));
  if (nextTile && (isSnakeTile(state, nextTile) || hitShed)) {
    state.bug.x = nextTile.x;
    state.bug.y = nextTile.y;
    const hitHead = !hitShed && state.snake.segments.length > 0 && sameTile(nextTile, state.snake.segments[0]);
    const reason = hitShed
      ? 'Whatever it was, it KILLED you!'
      : hitHead
        ? 'GNOM GNOM, the snake enjoyed YOU!'
        : "You CANNOT eat the snake, it's poor in nutrients!";
    handleBugCollision(state, reason);
    return;
  }

  if (!isTileBlockedForBug(state, nextTile)) {
    state.bug.x = nextTile.x;
    state.bug.y = nextTile.y;
  }

  if (state.bug.ammo < state.bug.maxAmmo) {
    const pickupIdx = state.ammoPickups.findIndex((p) => sameTile(p, state.bug));
    if (pickupIdx !== -1) {
      state.ammoPickups.splice(pickupIdx, 1);
      state.bug.ammo += 1;
      state._ih?.onAmmoPickup?.();
      state.events.push({ type: 'ammo_pickup', ammo: state.bug.ammo });
    }
  }
}

export function stepSnake(state) {
  const snake = state.snake;
  state._ih?.onSnakeStep?.(snake.segments.length);
  snake.prevSegments = snake.segments.map((s) => ({ ...s }));
  const wrap = !state.levelConfig?.closedEdges;

  const solidWalls = getSolidObstacleSet(state);
  const { fillProgress25 } = computeFillMetrics(state);
  const effectiveDizzyChance = computeEffectiveDizzyChance(
    state.levelConfig.dizzyChance,
    state.upgrades?.poisonLevel ?? 0,
    fillProgress25
  );
  const decision = chooseSnakeDirection({
    segments: snake.segments,
    currentDir: snake.dir,
    pendingGrowth: snake.pendingGrowth,
    bugPos: state.bug,
    droppedBaits: state.droppedBaits,
    wallSet: solidWalls,
    level: state.level,
    isDigesting: snake.slowdownRemainingMs > 0,
    dizzyChance: effectiveDizzyChance,
    rng: state.rng,
    cols: state.cols,
    rows: state.rows,
    wrap,
    initialAvailableTiles: state.initialAvailableTiles,
  });

  snake.dir = decision.dir;
  snake.isFrenzy = decision.isFrenzy;
  snake.target = decision.target;

  const nextHead = stepTile(snake.segments[0], decision.dir, state.cols, state.rows, wrap);
  if (!nextHead) {
    triggerStageClear(state);
    return;
  }

  if (sameTile(nextHead, state.bug)) {
    snake.segments.unshift(nextHead);
    snake.segments.pop();
    handleBugCollision(state, 'GNOM GNOM, the snake enjoyed YOU!');
    return;
  }

  const checkLen =
    snake.pendingGrowth > 0 ? snake.segments.length : snake.segments.length - 1;
  for (let i = 0; i < checkLen; i += 1) {
    if (sameTile(nextHead, snake.segments[i])) {
      snake.segments.unshift(nextHead);
      triggerStageClear(state);
      return;
    }
  }

  snake.segments.unshift(nextHead);
  if (snake.pendingGrowth > 0) {
    snake.pendingGrowth -= 1;
    snake.stageGrowthEarned += 1;
  } else {
    const vacatedTail = snake.segments.pop();
    if (snake.shedPendingCount > 0 && vacatedTail) {
      const tailKey = tileKey(vacatedTail.x, vacatedTail.y);
      const occupiedBySnake = isSnakeTile(state, vacatedTail);
      const occupiedByBait = state.droppedBaits.some((b) => sameTile(b, vacatedTail));
      if (
        !sameTile(vacatedTail, state.bug) &&
        !isSolidObstacle(state, vacatedTail) &&
        !occupiedBySnake &&
        !occupiedByBait
      ) {
        state.shedScales.add(tailKey);
        snake.shedPendingCount -= 1;
        state.ammoPickups = state.ammoPickups.filter((p) => !sameTile(p, vacatedTail));
        state.events.push({ type: 'shed_scale', x: vacatedTail.x, y: vacatedTail.y });
      }
    }
  }

  const baitIdx = state.droppedBaits.findIndex((b) => sameTile(b, nextHead));
  if (baitIdx !== -1) {
    state.droppedBaits.splice(baitIdx, 1);
    snake.pendingGrowth += state.levelConfig.growthPerBait;
    snake.baitsEaten += 1;
    state._ih?.onBaitEaten?.(snake.segments.length);
    const { fillRatio } = computeFillMetrics(state);
    if (state.levelConfig.shedScales && fillRatio >= SHED_FILL_THRESHOLD) {
      snake.shedBaitsAboveThreshold = (snake.shedBaitsAboveThreshold || 0) + 1;
      if (snake.shedBaitsAboveThreshold % SHED_BAITS_PER_DROP === 0) {
        snake.shedPendingCount += 1;
      }
    }
    snake.isFrenzy = state.droppedBaits.length > 0;
    const slowdownMs = computeBaitSlowdownMs(snake.segments.length);
    snake.slowdownRemainingMs = slowdownMs;
    snake.slowdownTotalMs = slowdownMs;
    state.events.push({
      type: 'bait_eaten',
      length: snake.segments.length + snake.pendingGrowth,
      slowdownMs,
    });
  }

  snake.currentTickMs = getEffectiveSnakeTickMs(state);
  state.bug.tickMs = getEffectiveBugTickMs(state);
  state._ih?.onSnakeLengthObserved?.(snake.segments.length);
  if (snake.segments.length > state.levelBestLength) {
    state.levelBestLength = snake.segments.length;
  }
}

function triggerStageClear(state) {
  const finalLength = state.snake.segments.length - 1;
  const summary = computeStageClearSummary({
    finalLength,
    level: state.level,
    lureTimeMs: state.stageLureTimeMs,
    previousBankedScore: state.bankedScore,
  });

  state.bankedScore = summary.totalScore;
  state.totalScore = summary.totalScore;
  state.walletPoints += summary.stageScore;
  if (finalLength > state.bestSnakeLength) {
    state.bestSnakeLength = finalLength;
  }
  if (finalLength > state.levelBestLength) {
    state.levelBestLength = finalLength;
  }

  state.lastClearSummary = summary;
  state.status = GAME_STATUS.STAGE_CLEAR;
  state.events.push({ type: 'stage_clear', summary });
}

export function openShop(state) {
  state.status = GAME_STATUS.SHOP;
  return state;
}

export function proceedFromShop(state) {
  return startStage(state, state.level + 1, { resetScore: false, restoreLives: true });
}

function handleBugCollision(state, reason) {
  const finalLength = state.snake.segments.length;
  if (finalLength > state.bestSnakeLength) {
    state.bestSnakeLength = finalLength;
  }
  if (finalLength > state.levelBestLength) {
    state.levelBestLength = finalLength;
  }

  state.lives = Math.max(0, state.lives - 1);
  if (state.lives > 0) {
    const remaining = state.lives;
    startStage(state, state.level, { resetScore: false, countdown: true });
    state.retryBannerMs = Math.max(RETRY_BANNER_DURATION_MS, RUN_COUNTDOWN_MS);
    state.retryReason = reason;
    state.events.push({ type: 'life_lost', livesRemaining: remaining, reason });
    return;
  }

  triggerGameOver(state, reason);
}

export function returnToTitle(state) {
  startStage(state, 1, { resetScore: true, countdown: false });
  state.status = GAME_STATUS.TITLE;
  state.countdownRemainingMs = 0;
  state.goBannerMs = 0;
  state.gameOverElapsedMs = 0;
  state.events.push({ type: 'returned_to_title' });
  return state;
}

function triggerGameOver(state, reason) {
  const finalLength = state.snake.segments.length;
  if (finalLength > state.bestSnakeLength) {
    state.bestSnakeLength = finalLength;
  }
  if (finalLength > state.levelBestLength) {
    state.levelBestLength = finalLength;
  }
  state.lastEndReason = reason;
  state.gameOverElapsedMs = 0;
  state.status = GAME_STATUS.GAME_OVER;
  state.events.push({ type: 'game_over', reason, totalScore: state.totalScore });
}

/**
 * Advances simulation by `dtMs` milliseconds.
 */
export function updateGame(state, dtMs) {
  if (state.status === GAME_STATUS.GAME_OVER) {
    const clampedDt = Math.min(Math.max(0, dtMs), 120);
    state.gameOverElapsedMs += clampedDt;
    if (state.gameOverElapsedMs >= GAME_OVER_TIMEOUT_MS) {
      returnToTitle(state);
    }
    return;
  }

  if (state.status !== GAME_STATUS.PLAYING) {
    return;
  }

  const clampedDt = Math.min(Math.max(0, dtMs), 120);

  if (state.countdownRemainingMs > 0) {
    const prevSec = Math.ceil(state.countdownRemainingMs / 1000);
    state.countdownRemainingMs = Math.max(0, state.countdownRemainingMs - clampedDt);
    const nextSec = Math.ceil(state.countdownRemainingMs / 1000);
    if (nextSec < prevSec) {
      if (state.countdownRemainingMs > 0) {
        state.events.push({ type: 'countdown_tick', remainingSec: nextSec });
      } else {
        state.goBannerMs = GO_BANNER_DURATION_MS;
        state.events.push({ type: 'countdown_go' });
      }
    }
    return;
  }

  state.elapsedMs += clampedDt;

  if (state.retryBannerMs > 0) {
    state.retryBannerMs = Math.max(0, state.retryBannerMs - clampedDt);
  }
  if (state.goBannerMs > 0) {
    state.goBannerMs = Math.max(0, state.goBannerMs - clampedDt);
  }

  if (isSnakeInLureRadius(state)) {
    state.stageLureTimeMs += clampedDt;
    state.stageLureScoreEarned = computeLureScore(state.stageLureTimeMs);
    state.totalScore = state.bankedScore + state.stageLureScoreEarned;
  }

  if (state.snake.slowdownRemainingMs > 0) {
    state.snake.slowdownRemainingMs = Math.max(0, state.snake.slowdownRemainingMs - clampedDt);
  }

  if (state.throwEffects.length > 0) {
    state.throwEffects = state.throwEffects.filter((eff) => state.elapsedMs - eff.createdAt < 420);
  }

  state.ammoSpawnAccumMs += clampedDt;
  if (state.ammoSpawnAccumMs >= AMMO_SPAWN_INTERVAL_MS) {
    state.ammoSpawnAccumMs -= AMMO_SPAWN_INTERVAL_MS;
    spawnAmmoPickup(state);
  }

  state.bug.tickMs = getEffectiveBugTickMs(state);
  state.bug.moveAccumMs += clampedDt;
  while (
    state.bug.moveAccumMs >= state.bug.tickMs &&
    state.status === GAME_STATUS.PLAYING &&
    state.countdownRemainingMs <= 0
  ) {
    state.bug.moveAccumMs -= state.bug.tickMs;
    stepBug(state);
  }

  state.snake.currentTickMs = getEffectiveSnakeTickMs(state);
  state.snake.moveAccumMs += clampedDt;
  while (
    state.snake.moveAccumMs >= state.snake.currentTickMs &&
    state.status === GAME_STATUS.PLAYING &&
    state.countdownRemainingMs <= 0
  ) {
    state.snake.moveAccumMs -= state.snake.currentTickMs;
    stepSnake(state);
    state.snake.currentTickMs = getEffectiveSnakeTickMs(state);
  }
}

export function stepFrame(state, frameMs = 1000 / 60) {
  updateGame(state, frameMs);
  return state;
}

export function stepFrames(state, frames = 1, frameMs = 1000 / 60) {
  const count = Math.max(0, Math.floor(frames));
  const sliceMs = Math.min(Math.max(0, frameMs), 120);
  for (let i = 0; i < count; i += 1) {
    if (state.status !== GAME_STATUS.PLAYING && state.status !== GAME_STATUS.GAME_OVER) break;
    updateGame(state, sliceMs);
  }
  return state;
}

export function fastForward(state, seconds = 1, frameMs = 1000 / 60) {
  const totalMs = Math.max(0, seconds * 1000);
  const stepMs = Math.min(Math.max(1, frameMs), 50);
  let remaining = totalMs;
  while (
    remaining > 0 &&
    (state.status === GAME_STATUS.PLAYING || state.status === GAME_STATUS.GAME_OVER)
  ) {
    const dt = Math.min(remaining, stepMs);
    updateGame(state, dt);
    remaining -= dt;
  }
  return state;
}

export function serializeState(state) {
  return {
    cols: state.cols,
    rows: state.rows,
    status: state.status,
    level: state.level,
    lives: state.lives,
    maxLives: state.maxLives,
    upgrades: { ...state.upgrades },
    walletPoints: state.walletPoints,
    bankedScore: state.bankedScore,
    stageLureTimeMs: state.stageLureTimeMs,
    stageLureScoreEarned: state.stageLureScoreEarned,
    totalScore: state.totalScore,
    bestSnakeLength: state.bestSnakeLength,
    levelBestLength: state.levelBestLength,
    retryBannerMs: state.retryBannerMs,
    retryReason: state.retryReason,
    countdownRemainingMs: state.countdownRemainingMs,
    goBannerMs: state.goBannerMs,
    gameOverElapsedMs: state.gameOverElapsedMs,
    levelConfig: { ...state.levelConfig },
    walls: Array.from(state.walls).sort(),
    shedScales: Array.from(state.shedScales).sort(),
    bug: {
      ...state.bug,
      inputQueue: [...state.bug.inputQueue],
    },
    snake: {
      ...state.snake,
      segments: state.snake.segments.map((s) => ({ ...s })),
      prevSegments: state.snake.prevSegments.map((s) => ({ ...s })),
      target: state.snake.target ? { ...state.snake.target } : null,
    },
    ammoPickups: state.ammoPickups.map((p) => ({ ...p })),
    droppedBaits: state.droppedBaits.map((b) => ({ ...b })),
    throwEffects: state.throwEffects.map((e) => ({
      ...e,
      path: e.path.map((pt) => ({ ...pt })),
    })),
    ammoSpawnAccumMs: state.ammoSpawnAccumMs,
    elapsedMs: state.elapsedMs,
    lastClearSummary: state.lastClearSummary ? { ...state.lastClearSummary } : null,
    lastEndReason: state.lastEndReason,
  };
}

export function applyDebugState(state, patch = {}) {
  if (!patch || typeof patch !== 'object') return state;

  if (patch.level !== undefined) {
    startStage(state, patch.level, {
      resetScore: Boolean(patch.resetScore),
      countdown: Boolean(patch.countdown),
      throwPower: patch.throwPower ?? null,
      maxActiveBaits: patch.maxActiveBaits ?? null,
    });
  }

  if (patch.lives !== undefined) state.lives = Math.max(0, Math.floor(patch.lives));
  if (patch.maxLives !== undefined) state.maxLives = Math.max(1, Math.floor(patch.maxLives));
  if (patch.upgrades && typeof patch.upgrades === 'object') {
    Object.assign(state.upgrades, patch.upgrades);
    state.bug.maxAmmo = state.upgrades.maxAmmo;
    state.bug.lureRadius = state.upgrades.lureRadius;
    state.bug.throwPower = state.upgrades.throwPower;
    state.bug.maxActiveBaits = state.upgrades.maxActiveBaits;
    state.maxPickups = state.upgrades.maxPickups;
  }
  if (patch.walletPoints !== undefined) state.walletPoints = Math.max(0, patch.walletPoints);
  if (patch.bankedScore !== undefined) {
    state.bankedScore = patch.bankedScore;
    if (patch.totalScore === undefined) {
      state.totalScore = state.bankedScore + state.stageLureScoreEarned;
    }
  }
  if (patch.stageLureTimeMs !== undefined) {
    state.stageLureTimeMs = Math.max(0, patch.stageLureTimeMs);
    state.stageLureScoreEarned = computeLureScore(state.stageLureTimeMs);
    if (patch.totalScore === undefined) {
      state.totalScore = state.bankedScore + state.stageLureScoreEarned;
    }
  }
  if (patch.totalScore !== undefined) {
    state.totalScore = patch.totalScore;
    if (patch.bankedScore === undefined) {
      state.bankedScore = Math.max(0, patch.totalScore - state.stageLureScoreEarned);
    }
  }
  if (patch.bestSnakeLength !== undefined) state.bestSnakeLength = patch.bestSnakeLength;
  if (patch.levelBestLength !== undefined) state.levelBestLength = patch.levelBestLength;
  if (patch.retryBannerMs !== undefined) state.retryBannerMs = Math.max(0, patch.retryBannerMs);
  if (patch.retryReason !== undefined) state.retryReason = patch.retryReason;
  if (patch.countdownRemainingMs !== undefined) {
    state.countdownRemainingMs = Math.max(0, patch.countdownRemainingMs);
  }
  if (patch.goBannerMs !== undefined) state.goBannerMs = Math.max(0, patch.goBannerMs);
  if (patch.gameOverElapsedMs !== undefined) {
    state.gameOverElapsedMs = Math.max(0, patch.gameOverElapsedMs);
  }
  if (patch.elapsedMs !== undefined) state.elapsedMs = patch.elapsedMs;
  if (patch.lastEndReason !== undefined) state.lastEndReason = patch.lastEndReason;
  if (patch.lastClearSummary !== undefined) {
    state.lastClearSummary = patch.lastClearSummary ? { ...patch.lastClearSummary } : null;
  }

  if (Array.isArray(patch.walls)) {
    state.walls = new Set(patch.walls);
    state.initialAvailableTiles = Math.max(1, state.cols * state.rows - state.walls.size);
  }
  if (Array.isArray(patch.shedScales)) {
    state.shedScales = new Set(patch.shedScales);
  }
  if (Array.isArray(patch.ammoPickups)) {
    state.ammoPickups = patch.ammoPickups.map((p) => ({ ...p }));
  }
  if (Array.isArray(patch.droppedBaits)) {
    state.droppedBaits = patch.droppedBaits.map((b) => ({ ...b }));
  }

  if (patch.bug && typeof patch.bug === 'object') {
    Object.assign(state.bug, patch.bug);
    if (patch.bug.x !== undefined && patch.bug.prevX === undefined) {
      state.bug.prevX = patch.bug.x;
    }
    if (patch.bug.y !== undefined && patch.bug.prevY === undefined) {
      state.bug.prevY = patch.bug.y;
    }
    if (Array.isArray(patch.bug.inputQueue)) {
      state.bug.inputQueue = [...patch.bug.inputQueue];
    }
  }

  if (patch.snake && typeof patch.snake === 'object') {
    const { segments, prevSegments, target, ...rest } = patch.snake;
    Object.assign(state.snake, rest);
    if (Array.isArray(segments)) {
      state.snake.segments = segments.map((s) => ({ ...s }));
      state.snake.prevSegments = Array.isArray(prevSegments)
        ? prevSegments.map((s) => ({ ...s }))
        : segments.map((s) => ({ ...s }));
    } else if (Array.isArray(prevSegments)) {
      state.snake.prevSegments = prevSegments.map((s) => ({ ...s }));
    }
    if (target !== undefined) {
      state.snake.target = target ? { ...target } : null;
    }
    state.snake.currentTickMs = getEffectiveSnakeTickMs(state);
  }

  if (patch.status !== undefined) {
    state.status = patch.status;
    if (patch.status === GAME_STATUS.STAGE_CLEAR && !state.lastClearSummary) {
      const len = Math.max(1, state.snake.segments.length);
      state.lastClearSummary = computeStageClearSummary({
        finalLength: len,
        level: state.level,
        lureTimeMs: state.stageLureTimeMs,
        previousBankedScore: state.bankedScore,
      });
      state.bankedScore = state.lastClearSummary.totalScore;
      state.totalScore = state.lastClearSummary.totalScore;
    }
    if (patch.status === GAME_STATUS.GAME_OVER) {
      state.gameOverElapsedMs = 0;
      if (!state.lastEndReason) {
        state.lastEndReason = 'Debug Game Over';
      }
    }
  }

  state.debugTainted = true;
  state._ih?.markTainted?.();
  return state;
}

export function drainEvents(state) {
  const evs = state.events;
  state.events = [];
  return evs;
}
