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
    availablePoints: Number(row.available_points ?? row.availablePoints ?? row.walletPoints) || 0,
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

function guardEndpoint(config) {
  return `${trimTrailingSlash(config.url)}/functions/v1/leaderboard-guard`;
}

/**
 * Fetches the global Top-5 leaderboard from Supabase PostgREST (read-only public SELECT).
 */
export async function fetchSupabaseLeaderboard(config, fetchImpl = globalThis.fetch) {
  if (!isSupabaseConfigured(config) || typeof fetchImpl !== 'function') {
    return null;
  }

  const baseUrl = trimTrailingSlash(config.url);
  const publishableKey = String(config.publishableKey).trim();
  const endpoint =
    `${baseUrl}/rest/v1/leaderboard_entries` +
    '?select=id,player_id,level,best_length,score,available_points,created_at' +
    '&order=level.desc,best_length.desc,score.desc,available_points.desc,created_at.asc,id.asc' +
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
 * Requests a server-issued HMAC-signed run session ticket and nonce at Level 1 start.
 */
export async function startSupabaseRunSession(config, fetchImpl = globalThis.fetch) {
  if (!isSupabaseConfigured(config) || typeof fetchImpl !== 'function') {
    return null;
  }
  const publishableKey = String(config.publishableKey).trim();

  try {
    const res = await fetchImpl(guardEndpoint(config), {
      method: 'POST',
      headers: buildSupabaseHeaders(publishableKey, true),
      body: JSON.stringify({ action: 'start' }),
    });
    if (!res?.ok) return null;
    const data = await res.json();
    if (!data?.runId || !data?.nonce || !data?.token) return null;
    return {
      runId: String(data.runId),
      nonce: String(data.nonce),
      token: String(data.token),
    };
  } catch {
    return null;
  }
}

/**
 * Records a verified sequential stage-clear checkpoint and rotates the session token.
 */
export async function checkpointSupabaseStage(
  config,
  checkpointPayload,
  fetchImpl = globalThis.fetch
) {
  if (!isSupabaseConfigured(config) || typeof fetchImpl !== 'function' || !checkpointPayload) {
    return null;
  }
  const publishableKey = String(config.publishableKey).trim();

  try {
    const res = await fetchImpl(guardEndpoint(config), {
      method: 'POST',
      headers: buildSupabaseHeaders(publishableKey, true),
      body: JSON.stringify({
        ...checkpointPayload,
        action: 'checkpoint',
      }),
    });
    if (!res?.ok) return null;
    const data = await res.json();
    if (!data?.ok || !data?.token) return null;
    return {
      ok: true,
      level: Number(data.level) || checkpointPayload.level + 1,
      token: String(data.token),
    };
  } catch {
    return null;
  }
}

/**
 * Submits a verified, unconsumed run through the Edge Function gatekeeper and returns the Top-5.
 */
export async function submitSupabaseLeaderboardEntry(
  config,
  signedSubmissionPayload,
  fetchImpl = globalThis.fetch
) {
  if (
    !isSupabaseConfigured(config) ||
    typeof fetchImpl !== 'function' ||
    !signedSubmissionPayload?.runId ||
    !signedSubmissionPayload?.token ||
    !signedSubmissionPayload?.digest
  ) {
    return null;
  }

  const publishableKey = String(config.publishableKey).trim();

  try {
    const res = await fetchImpl(guardEndpoint(config), {
      method: 'POST',
      headers: buildSupabaseHeaders(publishableKey, true),
      body: JSON.stringify({
        ...signedSubmissionPayload,
        action: 'submit',
      }),
    });
    if (!res?.ok) return null;
    const payload = await res.json();
    const rows = Array.isArray(payload) ? payload : payload?.entries;
    return mapSupabaseRowsToRecords(rows);
  } catch {
    return null;
  }
}
