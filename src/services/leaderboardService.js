import {
  getNextDefaultBugId,
  mergeHighScoreRecords,
  sanitizePlayerId,
} from '../core/scoring.js';
import {
  checkpointSupabaseStage,
  fetchSupabaseLeaderboard,
  isSupabaseConfigured,
  startSupabaseRunSession,
  submitSupabaseLeaderboardEntry,
} from './supabaseLeaderboard.js';

/**
 * Coordinates Top-5 leaderboard fetching, cloud run-session sealing, local HTTP API,
 * and offline localStorage fallback behind a single injectable service interface.
 */
export function createLeaderboardService({
  preferences,
  supabaseConfig,
  fetchFn = typeof fetch !== 'undefined' ? fetch : null,
  onRecordsUpdated = null,
}) {
  let cachedRecords = preferences.loadRecords();
  let activeRunGeneration = 0;
  let runSessionQueue = Promise.resolve();

  function setCachedRecords(records) {
    cachedRecords = records;
    preferences.saveRecords(cachedRecords);
    if (onRecordsUpdated) {
      onRecordsUpdated(cachedRecords);
    }
    return cachedRecords;
  }

  function enqueueRunSessionTask(generation, taskFn) {
    runSessionQueue = runSessionQueue
      .then(async () => {
        if (generation !== activeRunGeneration) return;
        await taskFn();
      })
      .catch(() => {
        // Network/offline failures degrade smoothly without interrupting gameplay
      });
    return runSessionQueue;
  }

  function saveLocalRecord(score, level, bestLength, id, availablePoints = 0) {
    const defaultId = getNextDefaultBugId(cachedRecords.entries);
    const records = mergeHighScoreRecords(preferences.loadRecords(), {
      id: id || defaultId,
      score,
      availablePoints,
      level,
      bestLength,
    });
    return setCachedRecords(records);
  }

  return {
    getCachedRecords() {
      return cachedRecords;
    },

    getNextDefaultPlayerId() {
      return getNextDefaultBugId(cachedRecords.entries);
    },

    beginRunSession(runTracker) {
      activeRunGeneration += 1;
      const gen = activeRunGeneration;
      if (isSupabaseConfigured(supabaseConfig)) {
        enqueueRunSessionTask(gen, async () => {
          const session = await startSupabaseRunSession(supabaseConfig);
          if (session && gen === activeRunGeneration) {
            runTracker.attachSession(session);
          }
        });
      }
      return gen;
    },

    checkpointStage(sealedStage, runTracker) {
      if (!sealedStage || !isSupabaseConfigured(supabaseConfig)) return;
      const gen = activeRunGeneration;
      enqueueRunSessionTask(gen, async () => {
        const reqPayload = sealedStage.buildSignedRequest();
        if (!reqPayload) return;
        const res = await checkpointSupabaseStage(supabaseConfig, reqPayload);
        if (res?.token && gen === activeRunGeneration) {
          runTracker.updateToken(res.token);
        } else if (!res && gen === activeRunGeneration) {
          runTracker.markTainted();
        }
      });
    },

    async awaitQueue() {
      await runSessionQueue;
    },

    async fetchLeaderboard() {
      if (isSupabaseConfigured(supabaseConfig)) {
        const cloudRecords = await fetchSupabaseLeaderboard(supabaseConfig);
        if (cloudRecords && Array.isArray(cloudRecords.entries)) {
          return setCachedRecords(cloudRecords);
        }
        return null;
      }

      if (!fetchFn) return null;
      try {
        const res = await fetchFn('/api/leaderboard', { cache: 'no-store' });
        if (!res.ok) return null;
        const data = await res.json();
        if (data && Array.isArray(data.entries)) {
          return setCachedRecords({
            highScore: Number(data.highScore) || 0,
            bestLength: Number(data.bestLength) || 0,
            entries: data.entries,
          });
        }
      } catch {
        // Offline or non-API static preview fallback to localStorage
      }
      return null;
    },

    async submitEntry(entry, { state, runTracker }) {
      const defaultId = getNextDefaultBugId(cachedRecords.entries);
      const cleanId = sanitizePlayerId(entry.id, defaultId);
      const payload = {
        id: cleanId,
        level: entry.level,
        bestLength: entry.bestLength,
        score: entry.score,
        availablePoints: Number(entry.availablePoints) || 0,
        date: Date.now(),
      };

      if (isSupabaseConfigured(supabaseConfig)) {
        if (state.debugTainted) {
          return saveLocalRecord(
            payload.score,
            payload.level,
            payload.bestLength,
            payload.id,
            payload.availablePoints
          );
        }
        await runSessionQueue;
        const signedRequest = entry.sealedFinal?.buildSignedSubmission(cleanId);
        if (signedRequest) {
          const cloudRecords = await submitSupabaseLeaderboardEntry(supabaseConfig, signedRequest);
          if (cloudRecords && Array.isArray(cloudRecords.entries)) {
            return setCachedRecords(cloudRecords);
          }
        }
        if (runTracker.isTainted()) {
          if (onRecordsUpdated) onRecordsUpdated(cachedRecords);
          return cachedRecords;
        }
        if (!runTracker.getSession()) {
          return saveLocalRecord(
            payload.score,
            payload.level,
            payload.bestLength,
            payload.id,
            payload.availablePoints
          );
        }
        if (onRecordsUpdated) onRecordsUpdated(cachedRecords);
        return cachedRecords;
      }

      if (fetchFn) {
        try {
          const res = await fetchFn('/api/leaderboard', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          if (res.ok) {
            const data = await res.json();
            if (data && Array.isArray(data.entries)) {
              return setCachedRecords({
                highScore: Number(data.highScore) || 0,
                bestLength: Number(data.bestLength) || 0,
                entries: data.entries,
              });
            }
          }
        } catch {
          // Fallback to local storage when offline
        }
      }

      return saveLocalRecord(
        payload.score,
        payload.level,
        payload.bestLength,
        payload.id,
        payload.availablePoints
      );
    },
  };
}
