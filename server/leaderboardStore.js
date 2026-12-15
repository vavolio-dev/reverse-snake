import fs from 'node:fs/promises';
import path from 'node:path';
import {
  getNextDefaultBugId,
  mergeHighScoreRecords,
  normalizeLeaderboardEntries,
  qualifiesForLeaderboard,
  sanitizePlayerId,
} from '../src/core/scoring.js';
import { LEADERBOARD_LIMIT } from '../src/core/constants.js';

const queueByFile = new Map();
let tmpSeq = 0;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function acquireLock(lockPath, { timeoutMs = 5000, staleMs = 6000 } = {}) {
  const started = Date.now();
  while (true) {
    try {
      const handle = await fs.open(lockPath, 'wx');
      await handle.writeFile(JSON.stringify({ pid: process.pid, at: Date.now() }), 'utf8');
      await handle.close();
      return;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      try {
        const st = await fs.stat(lockPath);
        if (Date.now() - st.mtimeMs > staleMs) {
          await fs.unlink(lockPath).catch(() => {});
          continue;
        }
      } catch {
        // Lock disappeared right before stat
        continue;
      }
      if (Date.now() - started >= timeoutMs) {
        throw new Error(`Timed out waiting for leaderboard lock: ${lockPath}`);
      }
      await sleep(10 + Math.floor(Math.random() * 15));
    }
  }
}

export async function withFileLock(filePath, fn, lockOpts) {
  const abs = path.resolve(filePath);
  const prev = queueByFile.get(abs) || Promise.resolve();
  const next = prev.catch(() => {}).then(async () => {
    await fs.mkdir(path.dirname(abs), { recursive: true });
    const lockPath = `${abs}.lock`;
    await acquireLock(lockPath, lockOpts);
    try {
      return await fn(abs);
    } finally {
      await fs.unlink(lockPath).catch(() => {});
    }
  });
  queueByFile.set(abs, next);
  try {
    return await next;
  } finally {
    if (queueByFile.get(abs) === next) {
      queueByFile.delete(abs);
    }
  }
}

function parseLeaderboardRaw(rawText) {
  try {
    const parsed = JSON.parse(rawText);
    const rawEntries = Array.isArray(parsed) ? parsed : parsed?.entries;
    const entries = normalizeLeaderboardEntries(rawEntries, LEADERBOARD_LIMIT);
    const highScore = Math.max(
      Number(parsed?.highScore) || 0,
      entries.reduce((acc, e) => Math.max(acc, e.score), 0)
    );
    const bestLength = Math.max(
      Number(parsed?.bestLength) || 0,
      entries.reduce((acc, e) => Math.max(acc, e.bestLength), 0)
    );
    return { highScore, bestLength, entries };
  } catch {
    return { highScore: 0, bestLength: 0, entries: [] };
  }
}

export async function readLeaderboard(filePath) {
  try {
    const raw = await fs.readFile(path.resolve(filePath), 'utf8');
    return parseLeaderboardRaw(raw);
  } catch (err) {
    if (err.code === 'ENOENT') {
      return { highScore: 0, bestLength: 0, entries: [] };
    }
    throw err;
  }
}

async function writeLeaderboardAtomic(absPath, data) {
  tmpSeq += 1;
  const tmpPath = `${absPath}.${process.pid}.${tmpSeq}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  await fs.rename(tmpPath, absPath);
}

/**
 * Acquires the lock, reads current disk state, merges the candidate score if it
 * qualifies for Top 5 (ranked by highest level, then longest snake length),
 * and atomically writes `leaderboard.json` so concurrent players never clobber writes.
 */
export async function recordLeaderboardEntry(filePath, entry, lockOpts) {
  return withFileLock(
    filePath,
    async (absPath) => {
      const current = await readLeaderboard(absPath);
      const candidate = {
        id: sanitizePlayerId(entry?.id, getNextDefaultBugId(current.entries)),
        level: Number(entry?.level) || 1,
        bestLength: Number(entry?.bestLength) || 0,
        score: Number(entry?.score) || 0,
        availablePoints: Number(entry?.availablePoints ?? entry?.walletPoints) || 0,
        date: entry?.date ?? Date.now(),
      };
      const qualified = qualifiesForLeaderboard(current.entries, candidate, LEADERBOARD_LIMIT);
      if (!qualified) {
        return { ...current, saved: false, qualified: false };
      }
      const updated = mergeHighScoreRecords(current, {
        ...candidate,
        limit: LEADERBOARD_LIMIT,
      });
      await writeLeaderboardAtomic(absPath, updated);
      return { ...updated, saved: true, qualified: true };
    },
    lockOpts
  );
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 16384) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

export async function handleLeaderboardHttp(req, res, filePath) {
  const urlPath = (req.url || '').split('?')[0];
  if (urlPath !== '/api/leaderboard') {
    return false;
  }

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    const data = await readLeaderboard(filePath);
    res.statusCode = 200;
    res.end(JSON.stringify(data));
    return true;
  }

  if (req.method === 'POST') {
    const body = await readJsonBody(req);
    const result = await recordLeaderboardEntry(filePath, body);
    res.statusCode = 200;
    res.end(JSON.stringify(result));
    return true;
  }

  res.statusCode = 405;
  res.end(JSON.stringify({ error: 'Method Not Allowed' }));
  return true;
}
