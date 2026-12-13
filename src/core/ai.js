import { GRID_COLS, GRID_ROWS, DIR_ORDER } from './constants.js';
import {
  tileKey,
  stepTile,
  getRelativeDirections,
  toroidalManhattan,
} from './grid.js';

/**
 * Selects the nearest dropped bait (breaking distance ties by newest) as
 * highest-priority target, otherwise targets the Bug.
 */
export function selectSnakeTarget(
  head,
  bugPos,
  droppedBaits,
  cols = GRID_COLS,
  rows = GRID_ROWS,
  wrap = true
) {
  if (droppedBaits && droppedBaits.length > 0) {
    let bestBait = droppedBaits[0];
    let bestDist = toroidalManhattan(head, bestBait, cols, rows, wrap);
    for (let i = 1; i < droppedBaits.length; i += 1) {
      const cand = droppedBaits[i];
      const d = toroidalManhattan(head, cand, cols, rows, wrap);
      const candTime = cand.createdAt ?? 0;
      const bestTime = bestBait.createdAt ?? 0;
      if (d < bestDist || (d === bestDist && candTime >= bestTime)) {
        bestDist = d;
        bestBait = cand;
      }
    }
    return { target: bestBait, isFrenzy: true };
  }
  return { target: bugPos, isFrenzy: false };
}

export function shouldUseFloodFill(level, length, isFrenzy) {
  if (isFrenzy) return false;
  if (level <= 2) return length >= 14;
  if (level <= 4) return length >= 10;
  return true;
}

/**
 * Bounded BFS flood-fill counting reachable open tiles from `startTile`.
 * Stops early once `limit` reachable tiles are found.
 */
export function countReachableTiles(
  startTile,
  wallSet,
  blockedBodySet,
  limit,
  cols = GRID_COLS,
  rows = GRID_ROWS,
  wrap = true
) {
  const startKey = tileKey(startTile.x, startTile.y);
  if (wallSet.has(startKey) || blockedBodySet.has(startKey)) {
    return 0;
  }

  const visited = new Set([startKey]);
  const queue = [startTile];
  let headIdx = 0;

  while (headIdx < queue.length && visited.size < limit) {
    const curr = queue[headIdx];
    headIdx += 1;

    for (const dirName of DIR_ORDER) {
      const next = stepTile(curr, dirName, cols, rows, wrap);
      if (!next) continue;
      const key = tileKey(next.x, next.y);
      if (!visited.has(key) && !wallSet.has(key) && !blockedBodySet.has(key)) {
        visited.add(key);
        queue.push(next);
        if (visited.size >= limit) break;
      }
    }
  }

  return visited.size;
}

/**
 * Chooses the Snake's next direction from LEFT, STRAIGHT, or RIGHT.
 */
export function chooseSnakeDirection({
  segments,
  currentDir,
  pendingGrowth,
  bugPos,
  droppedBaits,
  wallSet,
  level,
  isDigesting = false,
  dizzyChance = 0,
  rng = Math.random,
  cols = GRID_COLS,
  rows = GRID_ROWS,
  wrap = true,
}) {
  const head = segments[0];
  const { target, isFrenzy } = selectSnakeTarget(head, bugPos, droppedBaits, cols, rows, wrap);
  const relDirs = getRelativeDirections(currentDir);
  const candidateNames = [relDirs.STRAIGHT, relDirs.LEFT, relDirs.RIGHT];

  const bodyLimit = pendingGrowth > 0 ? segments.length : segments.length - 1;
  const bodySet = new Set();
  for (let i = 0; i < bodyLimit; i += 1) {
    bodySet.add(tileKey(segments[i].x, segments[i].y));
  }

  // Fermented / Dizzy Bait roll during digestion slowdown (v1.2)
  if (isDigesting && dizzyChance > 0 && rng() < dizzyChance) {
    const safeTurns = [];
    for (const dirName of [relDirs.LEFT, relDirs.RIGHT]) {
      const next = stepTile(head, dirName, cols, rows, wrap);
      if (!next) continue;
      const key = tileKey(next.x, next.y);
      if (!wallSet.has(key) && !bodySet.has(key)) {
        safeTurns.push(dirName);
      }
    }
    if (safeTurns.length > 0) {
      const pick = safeTurns[Math.floor(rng() * safeTurns.length)];
      return { dir: pick, isFrenzy, isDizzyTurn: true, target };
    }
  }

  const useFloodFill = shouldUseFloodFill(level, segments.length, isFrenzy);
  const safeMoves = [];
  const bodyCollisions = [];

  for (const dirName of candidateNames) {
    const next = stepTile(head, dirName, cols, rows, wrap);
    if (!next) {
      continue;
    }
    const key = tileKey(next.x, next.y);

    if (wallSet.has(key)) {
      continue;
    }

    if (bodySet.has(key)) {
      bodyCollisions.push(dirName);
      continue;
    }

    let score = toroidalManhattan(next, target, cols, rows, wrap);

    if (dirName === relDirs.STRAIGHT) {
      score -= 0.15;
    }

    if (useFloodFill) {
      const neededSpace = Math.min(segments.length, cols * rows - wallSet.size - segments.length);
      const reachable = countReachableTiles(
        next,
        wallSet,
        bodySet,
        Math.max(neededSpace, 4),
        cols,
        rows,
        wrap
      );
      if (reachable < neededSpace) {
        score += 10000 - reachable * 10;
      }
    }

    safeMoves.push({ dirName, score });
  }

  if (safeMoves.length > 0) {
    safeMoves.sort((a, b) => a.score - b.score);
    return { dir: safeMoves[0].dirName, isFrenzy, isDizzyTurn: false, target };
  }

  if (bodyCollisions.length > 0) {
    return { dir: bodyCollisions[0], isFrenzy, isDizzyTurn: false, target };
  }

  return { dir: relDirs.STRAIGHT, isFrenzy, isDizzyTurn: false, target };
}
