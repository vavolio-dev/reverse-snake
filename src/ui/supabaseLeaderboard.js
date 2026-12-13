import { normalizeLeaderboardEntries } from '../core/scoring.js';

function trimTrailingSlash(url) {
  return String(url || '').trim().replace(/\/+$/, '');
}

/**
 * Returns true when both Supabase project URL and publishable key are configured.
 */
export function isSupabaseConfigured(config) {
  return Boolean(trimTrailingSlash(config?.url) && String(config?.publishableKey || '').trim());
}

/**
 * Converts Postgres leaderboard rows into the normalized Top-5 app record structure.
 */
export function mapSupabaseRowsToRecords(rows) {
  if (!Array.isArray(rows)) return null;

  const rawEntries = rows.map((row) => ({
    id: row.player_id ?? row.id,
    level: Number(row.level) || 1,
    bestLength: Number(row.best_length ?? row.bestLength) || 1,
    score: Number(row.score) || 0,
    date: row.created_at ? Date.parse(row.created_at) || Date.now() : Number(row.date) || Date.now(),
  }));

  const entries = normalizeLeaderboardEntries(rawEntries);
  const highScore = entries.reduce((max, entry) => Math.max(max, entry.score), 0);
  const bestLength = entries.reduce((max, entry) => Math.max(max, entry.bestLength), 0);

  return { highScore, bestLength, entries };
}

function buildSupabaseHeaders(publishableKey, hasJsonBody = false) {
  const headers = {
    apikey: publishableKey,
    Authorization: `Bearer ${publishableKey}`,
    Accept: 'application/json',
  };
  if (hasJsonBody) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

/**
 * Fetches the global Top-5 leaderboard from Supabase PostgREST.
 */
export async function fetchSupabaseLeaderboard(config, fetchImpl = globalThis.fetch) {
  if (!isSupabaseConfigured(config) || typeof fetchImpl !== 'function') {
    return null;
  }

  const baseUrl = trimTrailingSlash(config.url);
  const publishableKey = String(config.publishableKey).trim();
  const endpoint =
    `${baseUrl}/rest/v1/leaderboard_entries` +
    '?select=id,player_id,level,best_length,score,created_at' +
    '&order=level.desc,best_length.desc,score.desc,created_at.asc,id.asc' +
    '&limit=5';

  try {
    const res = await fetchImpl(endpoint, {
      method: 'GET',
      cache: 'no-store',
      headers: buildSupabaseHeaders(publishableKey, false),
    });
    if (!res?.ok) return null;
    const rows = await res.json();
    return mapSupabaseRowsToRecords(rows);
  } catch {
    return null;
  }
}

/**
 * Atomically submits a run via the advisory-locked Supabase RPC and returns the updated Top-5.
 */
export async function submitSupabaseLeaderboardEntry(config, entry, fetchImpl = globalThis.fetch) {
  if (!isSupabaseConfigured(config) || typeof fetchImpl !== 'function') {
    return null;
  }

  const baseUrl = trimTrailingSlash(config.url);
  const publishableKey = String(config.publishableKey).trim();
  const endpoint = `${baseUrl}/rest/v1/rpc/submit_leaderboard_entry`;

  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: buildSupabaseHeaders(publishableKey, true),
      body: JSON.stringify({
        p_player_id: String(entry?.id || ''),
        p_level: Math.max(1, Math.floor(Number(entry?.level) || 1)),
        p_best_length: Math.max(1, Math.floor(Number(entry?.bestLength) || 1)),
        p_score: Math.max(0, Math.floor(Number(entry?.score) || 0)),
      }),
    });
    if (!res?.ok) return null;
    const rows = await res.json();
    return mapSupabaseRowsToRecords(rows);
  } catch {
    return null;
  }
}
