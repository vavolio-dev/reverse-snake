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
  wrapPoint,
  tileKey,
  toroidalManhattan,
  toroidalChebyshev,
  stepTile,
  hasNoDeadEnds,
  buildArenaWalls,
  buildInitialSnake,
} from '../../src/core/grid.js';
import {
  chooseSnakeDirection,
  countReachableTiles,
} from '../../src/core/ai.js';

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
