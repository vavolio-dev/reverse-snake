import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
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
import { tileKey } from '../../src/core/grid.js';
import {
  getNextDefaultBugId,
  mergeHighScoreRecords,
  qualifiesForLeaderboard,
  sanitizePlayerId,
} from '../../src/core/scoring.js';
import {
  readLeaderboard,
  recordLeaderboardEntry,
} from '../../server/leaderboardStore.js';
import {
  createGameState,
  startStage,
  stepBug,
  stepSnake,
  openShop,
  proceedFromShop,
} from '../../src/core/engine.js';
import {
  checkpointSupabaseStage,
  fetchSupabaseLeaderboard,
  isSupabaseConfigured,
  mapSupabaseRowsToRecords,
  startSupabaseRunSession,
  submitSupabaseLeaderboardEntry,
} from '../../src/services/supabaseLeaderboard.js';

describe('v2.3 Persistent Top-5 Leaderboard & Concurrent File Locking', () => {
  it('ranks strictly by highest level first then longest snake in that level, and increments default BUGxx IDs', () => {
    expect(sanitizePlayerId('  pa-tag99 ')).toBe('PA-TA');
    expect(sanitizePlayerId('', '')).toBe('');
    expect(sanitizePlayerId('', 'BUG02')).toBe('BUG02');
    expect(getNextDefaultBugId([])).toBe('BUG01');
    expect(getNextDefaultBugId([{ id: 'BUG01' }, { id: 'BUG02' }])).toBe('BUG03');

    // Verify all 3 exact death messages on retryReason & lastEndReason
    const dState = createGameState({ lives: 3, maxLives: 3 });
    startStage(dState, 1, { countdown: false });
    dState.snake.segments = [
      { x: 10, y: 9 },
      { x: 9, y: 9 },
      { x: 8, y: 9 },
    ];
    // 1. Snake head collision
    dState.bug.x = 11;
    dState.bug.y = 9;
    dState.bug.dir = 'LEFT';
    stepBug(dState);
    expect(dState.retryReason).toBe('GNOM GNOM, the snake enjoyed YOU!');

    // 2. Snake body collision
    dState.countdownRemainingMs = 0;
    dState.snake.segments = [
      { x: 10, y: 9 },
      { x: 9, y: 9 },
      { x: 8, y: 9 },
    ];
    dState.bug.x = 9;
    dState.bug.y = 10;
    dState.bug.dir = 'UP';
    stepBug(dState);
    expect(dState.retryReason).toBe("You CANNOT eat the snake, it's poor in nutrients!");

    // 3. Shed scale collision on last life
    dState.countdownRemainingMs = 0;
    dState.shedScales.add(tileKey(12, 12));
    dState.bug.x = 11;
    dState.bug.y = 12;
    dState.bug.dir = 'RIGHT';
    stepBug(dState);
    expect(dState.status).toBe(GAME_STATUS.GAME_OVER);
    expect(dState.lastEndReason).toBe('Whatever it was, it KILLED you!');

    let records = null;
    const seedRuns = [
      { id: 'ALEX1', level: 2, bestLength: 28, score: 5000, date: 1 },
      { id: 'BOB02', level: 3, bestLength: 9, score: 400, date: 2 },
      { id: 'CAT03', level: 3, bestLength: 14, score: 300, date: 3 },
      { id: 'DAN04', level: 1, bestLength: 20, score: 900, date: 4 },
      { id: 'EVA05', level: 4, bestLength: 10, score: 1200, date: 5 },
    ];
    for (const run of seedRuns) {
      records = mergeHighScoreRecords(records, run);
    }

    expect(records.entries.length).toBe(5);
    expect(records.entries.map((e) => `${e.id}:L${e.level}:${e.bestLength}`)).toEqual([
      'EVA05:L4:10',
      'CAT03:L3:14',
      'BOB02:L3:9',
      'ALEX1:L2:28',
      'DAN04:L1:20',
    ]);

    // Lower than 5th place (LVL 1 LEN 20) does not qualify
    expect(qualifiesForLeaderboard(records.entries, { level: 1, bestLength: 19, score: 9999 })).toBe(
      false
    );
    // Higher level with short snake (LVL 2 LEN 6) beats LVL 1 LEN 20!
    expect(qualifiesForLeaderboard(records.entries, { level: 2, bestLength: 6, score: 100 })).toBe(
      true
    );

    // Track levelBestLength per level (does not carry Level 1 length into Level 2)
    const state = createGameState();
    startStage(state, 1, { resetScore: true, countdown: false });
    state.snake.segments = Array.from({ length: 18 }, (_, i) => ({ x: 18 - i, y: 2 }));
    state.snake.dir = 'RIGHT';
    state.bug.x = 22;
    state.bug.y = 0;
    stepSnake(state);
    expect(state.levelBestLength).toBe(18);
    openShop(state);
    proceedFromShop(state);
    expect(state.level).toBe(2);
    expect(state.levelBestLength).toBe(6);
  });

  it('persists top 5 entries atomically under concurrent writes using file locking', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rsnake-lb-'));
    const lbFile = path.join(tmpDir, 'leaderboard.json');

    try {
      const concurrentRuns = [
        { id: 'P0001', level: 1, bestLength: 7, score: 200, date: 1 },
        { id: 'P0002', level: 2, bestLength: 10, score: 500, date: 2 },
        { id: 'P0003', level: 5, bestLength: 12, score: 1200, date: 3 },
        { id: 'P0004', level: 3, bestLength: 18, score: 900, date: 4 },
        { id: 'P0005', level: 4, bestLength: 15, score: 1100, date: 5 },
        { id: 'P0006', level: 5, bestLength: 16, score: 1400, date: 6 },
        { id: 'P0007', level: 2, bestLength: 22, score: 800, date: 7 },
        { id: 'P0008', level: 6, bestLength: 11, score: 2100, date: 8 },
        { id: 'P0009', level: 3, bestLength: 14, score: 750, date: 9 },
        { id: 'P0010', level: 1, bestLength: 12, score: 350, date: 10 },
      ];

      await Promise.all(concurrentRuns.map((entry) => recordLeaderboardEntry(lbFile, entry)));

      const persisted = await readLeaderboard(lbFile);
      expect(persisted.entries.length).toBe(5);
      expect(persisted.entries.map((e) => `${e.id}:L${e.level}:${e.bestLength}`)).toEqual([
        'P0008:L6:11',
        'P0006:L5:16',
        'P0003:L5:12',
        'P0005:L4:15',
        'P0004:L3:18',
      ]);

      // Lock file must be cleaned up
      const dirFiles = await fs.readdir(tmpDir);
      expect(dirFiles).toEqual(['leaderboard.json']);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});


describe('Supabase Cloud Leaderboard Client', () => {
  it('validates configuration and normalizes Postgres rows cleanly', () => {
    expect(isSupabaseConfigured(null)).toBe(false);
    expect(isSupabaseConfigured({ url: 'https://demo.supabase.co', publishableKey: '' })).toBe(false);
    expect(isSupabaseConfigured({ url: 'https://demo.supabase.co/', publishableKey: 'sb_publishable_x' })).toBe(true);

    const mapped = mapSupabaseRowsToRecords([
      { player_id: 'alice', level: 2, best_length: 12, score: 500, created_at: '2026-12-13T10:00:00Z' },
      { player_id: 'bob', level: 4, best_length: 9, score: 1200, created_at: '2026-12-13T10:05:00Z' },
    ]);
    expect(mapped.highScore).toBe(1200);
    expect(mapped.bestLength).toBe(12);
    expect(mapped.entries.map((e) => `${e.id}:L${e.level}:${e.bestLength}`)).toEqual([
      'BOB:L4:9',
      'ALICE:L2:12',
    ]);
  });

  it('calls Supabase REST GET and Edge Function guard (/start, /checkpoint, /submit) and degrades safely offline', async () => {
    const config = {
      url: 'https://demo.supabase.co/',
      publishableKey: 'sb_publishable_testkey',
    };
    const calls = [];
    const mockFetch = async (url, init) => {
      calls.push({ url, init });
      if (init.method === 'GET') {
        return {
          ok: true,
          async json() {
            return [{ player_id: 'MRDEV', level: 3, best_length: 21, score: 2715, created_at: '2026-12-13T21:00:00Z' }];
          },
        };
      }
      const parsed = JSON.parse(init.body);
      if (parsed.action === 'start') {
        return {
          ok: true,
          async json() {
            return { runId: 'run-123', nonce: '0123456789abcdef0123456789abcdef', token: 'tok-lvl1' };
          },
        };
      }
      if (parsed.action === 'checkpoint') {
        return {
          ok: true,
          async json() {
            return { ok: true, level: 2, token: 'tok-lvl2' };
          },
        };
      }
      return {
        ok: true,
        async json() {
          return {
            entries: [
              { player_id: 'NEO', level: 5, best_length: 18, score: 3100, created_at: '2026-12-13T22:00:00Z' },
              { player_id: 'MRDEV', level: 3, best_length: 21, score: 2715, created_at: '2026-12-13T21:00:00Z' },
            ],
          };
        },
      };
    };

    const fetched = await fetchSupabaseLeaderboard(config, mockFetch);
    expect(calls[0].url).toBe(
      'https://demo.supabase.co/rest/v1/leaderboard_entries?select=id,player_id,level,best_length,score,available_points,created_at&order=level.desc,best_length.desc,score.desc,available_points.desc,created_at.asc,id.asc&limit=5'
    );
    expect(calls[0].init.headers.apikey).toBe('sb_publishable_testkey');
    expect(calls[0].init.headers.Authorization).toBe('Bearer sb_publishable_testkey');
    expect(fetched.entries[0].id).toBe('MRDEV');

    const started = await startSupabaseRunSession(config, mockFetch);
    expect(calls[1].url).toBe('https://demo.supabase.co/functions/v1/leaderboard-guard');
    expect(started).toEqual({
      runId: 'run-123',
      nonce: '0123456789abcdef0123456789abcdef',
      token: 'tok-lvl1',
    });

    const cp = await checkpointSupabaseStage(
      config,
      { runId: 'run-123', token: 'tok-lvl1', level: 1, digest: 'abc' },
      mockFetch
    );
    expect(cp).toEqual({ ok: true, level: 2, token: 'tok-lvl2' });

    // Reject unsigned submission payloads before even making a network request
    const unsignedSubmit = await submitSupabaseLeaderboardEntry(
      config,
      { playerId: 'NEO', level: 5, bestLength: 18, score: 3100 },
      mockFetch
    );
    expect(unsignedSubmit).toBeNull();

    const submitted = await submitSupabaseLeaderboardEntry(
      config,
      {
        runId: 'run-123',
        token: 'tok-lvl2',
        playerId: 'NEO',
        level: 2,
        bestLength: 18,
        score: 3100,
        digest: 'deadbeef01234567',
      },
      mockFetch
    );
    expect(calls[3].url).toBe('https://demo.supabase.co/functions/v1/leaderboard-guard');
    expect(submitted.highScore).toBe(3100);
    expect(submitted.entries.length).toBe(2);

    const failed = await fetchSupabaseLeaderboard(config, async () => {
      throw new Error('offline');
    });
    expect(failed).toBeNull();
  });
});
