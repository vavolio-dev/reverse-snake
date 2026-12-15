import { SCORE_CONFIG, LEADERBOARD_LIMIT, PLAYER_ID_MAX_LEN } from './constants.js';

export function computeLureScore(lureTimeMs) {
  const seconds = Math.max(0, lureTimeMs) / 1000;
  return Math.floor(seconds * SCORE_CONFIG.lurePointsPerSecond);
}

export function computeLengthScore(finalLength) {
  return Math.max(0, finalLength) * SCORE_CONFIG.pointsPerSnakeSegment;
}

export function computeLevelBonus(level) {
  return SCORE_CONFIG.levelBonusBase * Math.max(1, Math.floor(level));
}

export function computeStageClearScore({ finalLength, level, lureTimeMs = 0 }) {
  return computeLureScore(lureTimeMs) + computeLengthScore(finalLength) + computeLevelBonus(level);
}

export function computeStageClearSummary({
  finalLength,
  level,
  lureTimeMs = 0,
  previousBankedScore = 0,
}) {
  const lureScore = computeLureScore(lureTimeMs);
  const lengthScore = computeLengthScore(finalLength);
  const levelBonus = computeLevelBonus(level);
  const stageScore = lureScore + lengthScore + levelBonus;
  const totalScore = previousBankedScore + stageScore;

  return {
    level,
    finalLength,
    lureTimeMs,
    lureScore,
    lengthScore,
    levelBonus,
    stageScore,
    totalScore,
  };
}

export function sanitizePlayerId(rawId, fallback = 'BUG01') {
  const cleaned = String(rawId ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, PLAYER_ID_MAX_LEN);
  if (cleaned.length > 0) return cleaned;
  if (fallback === '') return '';
  return String(fallback || 'BUG01')
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, PLAYER_ID_MAX_LEN);
}

/**
 * Returns the next unused default BUG01..BUG99 identifier not already present on the board.
 */
export function getNextDefaultBugId(existingEntries) {
  const taken = new Set(
    Array.isArray(existingEntries)
      ? existingEntries.map((e) => String(e?.id || '').toUpperCase().trim())
      : []
  );
  for (let i = 1; i <= 99; i += 1) {
    const candidate = `BUG${String(i).padStart(2, '0')}`;
    if (!taken.has(candidate)) {
      return candidate;
    }
  }
  return 'BUG99';
}

/**
 * Ranks leaderboard runs primarily by highest level reached, then by longest snake
 * length achieved in that level, then by cumulative score, then by unspent wallet points.
 */
export function compareLeaderboardEntries(a, b) {
  const lvlDiff = (Number(b.level) || 1) - (Number(a.level) || 1);
  if (lvlDiff !== 0) return lvlDiff;
  const lenDiff = (Number(b.bestLength) || 0) - (Number(a.bestLength) || 0);
  if (lenDiff !== 0) return lenDiff;
  const scoreDiff = (Number(b.score) || 0) - (Number(a.score) || 0);
  if (scoreDiff !== 0) return scoreDiff;
  const availDiff = (Number(b.availablePoints) || 0) - (Number(a.availablePoints) || 0);
  if (availDiff !== 0) return availDiff;
  return (Number(a.date) || 0) - (Number(b.date) || 0);
}

export function normalizeLeaderboardEntries(entries, limit = LEADERBOARD_LIMIT) {
  if (!Array.isArray(entries)) return [];
  return entries
    .filter((e) => e && Number(e.level) >= 1 && Number(e.bestLength) >= 1)
    .map((e) => ({
      id: sanitizePlayerId(e.id),
      level: Math.max(1, Math.floor(Number(e.level) || 1)),
      bestLength: Math.max(1, Math.floor(Number(e.bestLength) || 1)),
      score: Math.max(0, Math.floor(Number(e.score) || 0)),
      availablePoints: Math.max(0, Math.floor(Number(e.availablePoints ?? e.walletPoints) || 0)),
      date: Number(e.date) || 0,
    }))
    .sort(compareLeaderboardEntries)
    .slice(0, limit);
}

export function qualifiesForLeaderboard(
  existingEntries,
  { level, bestLength, score = 0, availablePoints = 0 },
  limit = LEADERBOARD_LIMIT
) {
  const lvl = Math.floor(Number(level) || 0);
  const len = Math.floor(Number(bestLength) || 0);
  const pts = Math.max(0, Math.floor(Number(score) || 0));
  const avail = Math.max(0, Math.floor(Number(availablePoints) || 0));
  if (lvl < 1 || len < 1) return false;

  const sorted = normalizeLeaderboardEntries(existingEntries, limit);
  if (sorted.length < limit) return true;

  const fifth = sorted[limit - 1];
  if (lvl !== fifth.level) return lvl > fifth.level;
  if (len !== fifth.bestLength) return len > fifth.bestLength;
  if (pts !== fifth.score) return pts > fifth.score;
  return avail > (fifth.availablePoints || 0);
}

export function mergeHighScoreRecords(
  existing,
  {
    id = 'ANON',
    score = 0,
    availablePoints = 0,
    level = 1,
    bestLength = 0,
    date = Date.now(),
    limit = LEADERBOARD_LIMIT,
  }
) {
  const base = existing || { highScore: 0, bestLength: 0, entries: [] };
  const entries = normalizeLeaderboardEntries(base.entries, limit);
  let highScore = Number(base.highScore) || 0;
  let maxLen = Number(base.bestLength) || 0;

  const cleanScore = Math.max(0, Math.floor(Number(score) || 0));
  const cleanAvail = Math.max(0, Math.floor(Number(availablePoints) || 0));
  const cleanLevel = Math.max(1, Math.floor(Number(level) || 1));
  const cleanLen = Math.max(0, Math.floor(Number(bestLength) || 0));

  if (cleanScore > highScore) highScore = cleanScore;
  if (cleanLen > maxLen) maxLen = cleanLen;

  if (cleanLen >= 1) {
    entries.push({
      id: sanitizePlayerId(id),
      level: cleanLevel,
      bestLength: cleanLen,
      score: cleanScore,
      availablePoints: cleanAvail,
      date: Number(date) || Date.now(),
    });
  }

  const ranked = normalizeLeaderboardEntries(entries, limit);
  const topLen = ranked.reduce((acc, e) => Math.max(acc, e.bestLength), maxLen);
  const topScore = ranked.reduce((acc, e) => Math.max(acc, e.score), highScore);

  return {
    highScore: topScore,
    bestLength: topLen,
    entries: ranked,
  };
}
