import { GRID_COLS, GRID_ROWS, DIRECTIONS, DIR_ORDER } from './constants.js';

export function isInBounds(x, y, cols = GRID_COLS, rows = GRID_ROWS) {
  return x >= 0 && x < cols && y >= 0 && y < rows;
}

export function wrapCoord(val, max) {
  return ((val % max) + max) % max;
}

export function wrapPoint(x, y, cols = GRID_COLS, rows = GRID_ROWS) {
  return {
    x: wrapCoord(x, cols),
    y: wrapCoord(y, rows),
  };
}

export function tileKey(x, y) {
  return `${x},${y}`;
}

export function sameTile(a, b) {
  return Boolean(a && b && a.x === b.x && a.y === b.y);
}

/**
 * Resolves a touch/pointer swipe delta into a cardinal Bug direction once it crosses `threshold`.
 */
export function resolveSwipeDirection(dx, dy, threshold = 16) {
  if (Math.abs(dx) < threshold && Math.abs(dy) < threshold) {
    return null;
  }
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx > 0 ? 'RIGHT' : 'LEFT';
  }
  return dy > 0 ? 'DOWN' : 'UP';
}

export function toroidalDelta(a, b, max) {
  const raw = Math.abs(a - b);
  return Math.min(raw, max - raw);
}

export function toroidalManhattan(a, b, cols = GRID_COLS, rows = GRID_ROWS, wrap = true) {
  if (!wrap) {
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  }
  return toroidalDelta(a.x, b.x, cols) + toroidalDelta(a.y, b.y, rows);
}

export function toroidalChebyshev(a, b, cols = GRID_COLS, rows = GRID_ROWS, wrap = true) {
  if (!wrap) {
    return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  }
  return Math.max(toroidalDelta(a.x, b.x, cols), toroidalDelta(a.y, b.y, rows));
}

export function stepTile(pos, dirName, cols = GRID_COLS, rows = GRID_ROWS, wrap = true) {
  const dir = DIRECTIONS[dirName];
  const nx = pos.x + dir.dx;
  const ny = pos.y + dir.dy;
  if (!wrap) {
    return isInBounds(nx, ny, cols, rows) ? { x: nx, y: ny } : null;
  }
  return wrapPoint(nx, ny, cols, rows);
}

export function getRelativeDirections(dirName) {
  const idx = DIR_ORDER.indexOf(dirName);
  return {
    LEFT: DIR_ORDER[(idx + 3) % 4],
    STRAIGHT: dirName,
    RIGHT: DIR_ORDER[(idx + 1) % 4],
  };
}

/**
 * Checks that every walkable tile has at least 2 walkable neighbors (no 1-tile dead ends).
 */
export function hasNoDeadEnds(wallSet, cols = GRID_COLS, rows = GRID_ROWS, wrap = true) {
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      if (wallSet.has(tileKey(x, y))) continue;
      let openNeighbors = 0;
      for (const dirName of DIR_ORDER) {
        const next = stepTile({ x, y }, dirName, cols, rows, wrap);
        if (next && !wallSet.has(tileKey(next.x, next.y))) {
          openNeighbors += 1;
        }
      }
      if (openNeighbors < 2) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Generates symmetric Nokia-style wall layouts per level config.
 */
export function buildArenaWalls(levelConfig, cols = GRID_COLS, rows = GRID_ROWS) {
  const walls = new Set();
  const cx = Math.floor(cols / 2); // 12
  const cy = Math.floor(rows / 2); // 9

  const add = (x, y) => {
    const p = wrapPoint(x, y, cols, rows);
    walls.add(tileKey(p.x, p.y));
  };

  if (levelConfig.layout === 'OPEN') {
    return walls;
  }

  if (levelConfig.layout === 'CENTER_PILLARS') {
    for (let dy = -2; dy <= 2; dy += 1) {
      add(cx - 4, cy + dy);
      add(cx + 4, cy + dy);
    }
    return walls;
  }

  if (levelConfig.layout === 'CORNER_BRACKETS') {
    const ox = 4;
    const oy = 3;
    const arm = 3;
    for (let i = 0; i < arm; i += 1) {
      add(ox + i, oy);
      add(ox, oy + i);
    }
    for (let i = 0; i < arm; i += 1) {
      add(cols - 1 - ox - i, oy);
      add(cols - 1 - ox, oy + i);
    }
    for (let i = 0; i < arm; i += 1) {
      add(ox + i, rows - 1 - oy);
      add(ox, rows - 1 - oy - i);
    }
    for (let i = 0; i < arm; i += 1) {
      add(cols - 1 - ox - i, rows - 1 - oy);
      add(cols - 1 - ox, rows - 1 - oy - i);
    }
    return walls;
  }

  if (levelConfig.layout === 'CENTRAL_CROSS') {
    for (let dx = -3; dx <= 3; dx += 1) {
      add(cx + dx, cy);
    }
    for (let dy = -3; dy <= 3; dy += 1) {
      add(cx, cy + dy);
    }
    return walls;
  }

  // PROCEDURAL (Level 6+): deterministic symmetric block pairs per level
  const seed = levelConfig.level * 2654435761;
  const variant = levelConfig.level % 4;

  const forbidden = new Set();
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -3; dx <= 3; dx += 1) {
      forbidden.add(tileKey(wrapCoord(5 + dx, cols), wrapCoord(cy + dy, rows)));
      forbidden.add(tileKey(wrapCoord(cols - 5 + dx, cols), wrapCoord(cy + dy, rows)));
    }
  }

  const candidates = [
    () => {
      for (let dy = -2; dy <= 2; dy += 1) {
        add(cx - 4, cy + dy);
        add(cx + 4, cy + dy);
      }
    },
    () => {
      for (let dx = -3; dx <= 3; dx += 1) {
        add(cx + dx, 4);
        add(cx + dx, rows - 5);
      }
    },
    () => {
      for (const [bx, by] of [
        [4, 3],
        [cols - 6, 3],
        [4, rows - 5],
        [cols - 6, rows - 5],
      ]) {
        add(bx, by);
        add(bx + 1, by);
        add(bx, by + 1);
        add(bx + 1, by + 1);
      }
    },
    () => {
      for (let dy = -2; dy <= 2; dy += 1) {
        add(cx, cy + dy);
      }
      for (let dx = -2; dx <= 2; dx += 1) {
        add(cx + dx, 3);
        add(cx + dx, rows - 4);
      }
    },
  ];

  candidates[variant]();
  if ((seed & 1) === 1 && variant !== 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      const p1 = wrapPoint(cx + dx, 3, cols, rows);
      const p2 = wrapPoint(cx + dx, rows - 4, cols, rows);
      if (!forbidden.has(tileKey(p1.x, p1.y))) walls.add(tileKey(p1.x, p1.y));
      if (!forbidden.has(tileKey(p2.x, p2.y))) walls.add(tileKey(p2.x, p2.y));
    }
  }

  for (const fk of forbidden) {
    walls.delete(fk);
  }

  if (!hasNoDeadEnds(walls, cols, rows, !levelConfig.closedEdges)) {
    walls.clear();
  }

  return walls;
}

function buildSnakePathWithReserved(
  startLength,
  head,
  wallSet,
  reservedSet,
  cols,
  rows,
  wrap
) {
  const backDirs = ['LEFT', 'UP', 'DOWN', 'RIGHT'];
  const segments = [head];
  const used = new Set([tileKey(head.x, head.y)]);
  let steps = 0;
  const maxSteps = 2000;

  function dfs() {
    if (segments.length >= startLength) return true;
    if (steps >= maxSteps) return false;
    steps += 1;

    const tail = segments[segments.length - 1];
    for (const dirName of backDirs) {
      const next = stepTile(tail, dirName, cols, rows, wrap);
      if (!next) continue;
      const key = tileKey(next.x, next.y);
      if (wallSet.has(key) || used.has(key) || reservedSet.has(key)) continue;

      used.add(key);
      segments.push(next);
      if (dfs()) return true;
      segments.pop();
      used.delete(key);
    }
    return false;
  }

  dfs();
  return segments;
}

/**
 * Generates valid initial Snake segments starting at (5, cy) facing RIGHT,
 * snaking backwards along open tiles while reserving a safe clearance zone
 * around the Bug's spawn tile so high starting lengths never overlap the Bug.
 */
export function buildInitialSnake(
  startLength,
  wallSet,
  cols = GRID_COLS,
  rows = GRID_ROWS,
  wrap = true,
  bugSafePos = { x: cols - 5, y: Math.floor(rows / 2) }
) {
  const cy = Math.floor(rows / 2);
  const head = { x: 5, y: cy };
  const reserved = new Set();

  if (bugSafePos) {
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        if (toroidalChebyshev({ x, y }, bugSafePos, cols, rows, wrap) <= 3) {
          reserved.add(tileKey(x, y));
        }
      }
    }
    // Never block the snake head itself
    reserved.delete(tileKey(head.x, head.y));
  }

  let segments = buildSnakePathWithReserved(startLength, head, wallSet, reserved, cols, rows, wrap);
  if (segments.length < startLength && bugSafePos) {
    const strictBugOnly = new Set([tileKey(bugSafePos.x, bugSafePos.y)]);
    strictBugOnly.delete(tileKey(head.x, head.y));
    const fallback = buildSnakePathWithReserved(
      startLength,
      head,
      wallSet,
      strictBugOnly,
      cols,
      rows,
      wrap
    );
    if (fallback.length > segments.length) {
      segments = fallback;
    }
  }

  return {
    segments,
    dir: 'RIGHT',
  };
}

/**
 * Picks a random open tile not occupied by walls, snake, bug, pickups, or baits.
 */
export function findRandomOpenTile(occupiedSet, cols = GRID_COLS, rows = GRID_ROWS, rng = Math.random) {
  const open = [];
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      if (!occupiedSet.has(tileKey(x, y))) {
        open.push({ x, y });
      }
    }
  }
  if (open.length === 0) return null;
  const idx = Math.floor(rng() * open.length);
  return open[idx];
}
