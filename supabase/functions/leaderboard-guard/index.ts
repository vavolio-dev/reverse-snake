import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_ORIGINS = new Set([
  "https://vavolio-dev.github.io",
  "http://127.0.0.1:4173",
  "http://localhost:4173",
  "http://127.0.0.1:5173",
  "http://localhost:5173",
]);

const PROTOCOL_SALT = "RSNK25$NOKIA3310#GUARD";
const TOKEN_TTL_MS = 2 * 60 * 60 * 1000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const MAX_STARTS_PER_WINDOW = 25;
const MAX_SUBMITS_PER_WINDOW = 8;

function buildCorsHeaders(origin: string | null): Record<string, string> {
  const allowOrigin = origin && ALLOWED_ORIGINS.has(origin)
    ? origin
    : "https://vavolio-dev.github.io";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "apikey, authorization, content-type",
    "Vary": "Origin",
  };
}

function jsonResponse(
  body: unknown,
  status: number,
  origin: string | null,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...buildCorsHeaders(origin),
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

export function hashPairHex(seedHex: string, message: string): string {
  const input = `${seedHex}|${PROTOCOL_SALT}|${message}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i) & 0xffff;
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + ((i & 0xff) << 8)), 0x85ebca6b) >>> 0;
    h1 = ((h1 << 13) | (h1 >>> 19)) >>> 0;
    h2 = Math.imul(h2 ^ (h1 >>> 11), 0xc2b2ae35) >>> 0;
  }
  const p1 = (h1 ^ (h2 >>> 16)) >>> 0;
  const p2 = (h2 ^ (h1 >>> 13)) >>> 0;
  return p1.toString(16).padStart(8, "0") + p2.toString(16).padStart(8, "0");
}

function getStagePhysics(level: number) {
  const lvl = Math.max(1, Math.floor(level));
  if (lvl === 1) return { startLength: 5, growthPerBait: 4, maxPossibleLength: 624 };
  if (lvl === 2) return { startLength: 6, growthPerBait: 4, maxPossibleLength: 624 };
  if (lvl === 3) return { startLength: 7, growthPerBait: 4, maxPossibleLength: 616 };
  if (lvl === 4) return { startLength: 8, growthPerBait: 3, maxPossibleLength: 612 };
  if (lvl === 5) return { startLength: 9, growthPerBait: 3, maxPossibleLength: 615 };
  const extra = lvl - 6;
  return {
    startLength: Math.min(18, 10 + extra),
    growthPerBait: 3,
    maxPossibleLength: 620,
  };
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function toBase64Url(str: string): string {
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(b64url: string): string {
  const padded = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  return atob(padded + "=".repeat(padLen));
}

async function hmacHex(secret: string, domain: string, data: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(`${domain}:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return bytesToHex(new Uint8Array(sig));
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

interface TokenClaims {
  runId: string;
  lvl: number;
  exp: number;
}

async function signRunToken(secret: string, claims: TokenClaims): Promise<string> {
  const encoded = toBase64Url(JSON.stringify(claims));
  const sig = await hmacHex(secret, "rsnake-token-v25", encoded);
  return `${encoded}.${sig}`;
}

async function verifyRunToken(secret: string, token: string): Promise<TokenClaims | null> {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = await hmacHex(secret, "rsnake-token-v25", encoded);
  if (!timingSafeEqualStr(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(fromBase64Url(encoded));
    if (
      !parsed ||
      typeof parsed.runId !== "string" ||
      typeof parsed.lvl !== "number" ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }
    if (Date.now() > parsed.exp) return null;
    return parsed as TokenClaims;
  } catch {
    return null;
  }
}

function extractClientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.headers.get("cf-connecting-ip") || "unknown-ip";
}

function toSafeInt(val: unknown, fallback = -1): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.floor(n);
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: buildCorsHeaders(origin) });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405, origin);
  }

  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return jsonResponse({ error: "Forbidden origin" }, 403, origin);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const signingSecret = Deno.env.get("RUN_SIGNING_SECRET") || serviceRoleKey;

  if (!supabaseUrl || !serviceRoleKey || !signingSecret) {
    return jsonResponse({ error: "Server misconfigured" }, 500, origin);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400, origin);
  }

  const action = String(body?.action || "");
  const clientIp = extractClientIp(req);
  const ipHash = (await hmacHex(signingSecret, "rsnake-ip-v25", clientIp)).slice(0, 32);

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (action === "start") {
    const cutoff24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    await supabase.from("game_runs").delete().lt("started_at", cutoff24h);

    const rateSince = new Date(Date.now() - RATE_WINDOW_MS).toISOString();
    const { count: recentStarts } = await supabase
      .from("game_runs")
      .select("run_id", { count: "exact", head: true })
      .eq("ip_hash", ipHash)
      .gte("started_at", rateSince);

    if ((recentStarts ?? 0) >= MAX_STARTS_PER_WINDOW) {
      return jsonResponse({ error: "Rate limit exceeded" }, 429, origin);
    }

    const nonceBytes = new Uint8Array(16);
    crypto.getRandomValues(nonceBytes);
    const nonce = bytesToHex(nonceBytes);
    const initialChain = hashPairHex(nonce, "INIT:1");

    const { data: inserted, error: insertErr } = await supabase
      .from("game_runs")
      .insert({
        nonce,
        ip_hash: ipHash,
        current_level: 1,
        accumulated_score: 0,
        chain_digest: initialChain,
      })
      .select("run_id")
      .single();

    if (insertErr || !inserted?.run_id) {
      return jsonResponse({ error: "Failed to initialize run" }, 500, origin);
    }

    const token = await signRunToken(signingSecret, {
      runId: inserted.run_id,
      lvl: 1,
      exp: Date.now() + TOKEN_TTL_MS,
    });

    return jsonResponse({ runId: inserted.run_id, nonce, token }, 200, origin);
  }

  if (action === "checkpoint") {
    const runId = String(body?.runId || "");
    const token = String(body?.token || "");
    const level = toSafeInt(body?.level);
    const finalLength = toSafeInt(body?.finalLength);
    const stageScore = toSafeInt(body?.stageScore);
    const lureTimeMs = toSafeInt(body?.lureTimeMs);
    const pickups = toSafeInt(body?.pickups);
    const throwsCount = toSafeInt(body?.throws);
    const eaten = toSafeInt(body?.eaten);
    const bugSteps = toSafeInt(body?.bugSteps);
    const snakeSteps = toSafeInt(body?.snakeSteps);
    const digest = String(body?.digest || "");

    const claims = await verifyRunToken(signingSecret, token);
    if (!claims || claims.runId !== runId || claims.lvl !== level) {
      return jsonResponse({ error: "Invalid or expired run token" }, 403, origin);
    }

    if (level < 1 || level >= 100) {
      return jsonResponse({ error: "Invalid level" }, 400, origin);
    }

    const { data: run, error: runErr } = await supabase
      .from("game_runs")
      .select("run_id, current_level, accumulated_score, chain_digest, last_checkpoint_at, consumed")
      .eq("run_id", runId)
      .single();

    if (runErr || !run || run.consumed || run.current_level !== level) {
      return jsonResponse({ error: "Run state mismatch" }, 403, origin);
    }

    const serverElapsedMs = Math.max(0, Date.now() - Date.parse(run.last_checkpoint_at));
    const cfg = getStagePhysics(level);

    if (finalLength < cfg.startLength - 1 || finalLength > cfg.maxPossibleLength) {
      return jsonResponse({ error: "Implausible snake length" }, 400, origin);
    }

    const gained = Math.max(0, finalLength - cfg.startLength);
    if (
      eaten < 0 ||
      pickups < 0 ||
      throwsCount < eaten ||
      throwsCount > 1 + pickups ||
      gained > eaten * cfg.growthPerBait ||
      snakeSteps < Math.max(1, eaten) ||
      bugSteps < 0
    ) {
      return jsonResponse({ error: "Implausible stage telemetry" }, 400, origin);
    }

    const extraSpawns = Math.max(0, pickups - 2);
    const minRequiredMs = Math.max(
      2000,
      Math.floor(2000 + Math.max(extraSpawns * 3200, snakeSteps * 96) * 0.78),
    );
    if (serverElapsedMs < minRequiredMs) {
      return jsonResponse({ error: "Stage completed unrealistically fast" }, 400, origin);
    }

    if (lureTimeMs < 0 || lureTimeMs > serverElapsedMs + 3000) {
      return jsonResponse({ error: "Implausible lure duration" }, 400, origin);
    }

    const expectedStageScore = Math.floor((lureTimeMs / 1000) * 8) + finalLength * 10 + 250 * level;
    if (Math.abs(stageScore - expectedStageScore) > 1 || stageScore < 0) {
      return jsonResponse({ error: "Stage score mismatch" }, 400, origin);
    }

    const stageMsg =
      `STAGE:${level}:${finalLength}:${stageScore}:${lureTimeMs}:${pickups}:${throwsCount}:${eaten}:${bugSteps}:${snakeSteps}`;
    const expectedDigest = hashPairHex(run.chain_digest, stageMsg);
    if (!timingSafeEqualStr(digest, expectedDigest)) {
      return jsonResponse({ error: "Integrity digest mismatch" }, 403, origin);
    }

    const nextLevel = level + 1;
    const newAccumulated = run.accumulated_score + stageScore;
    if (newAccumulated > 500000) {
      return jsonResponse({ error: "Score ceiling exceeded" }, 400, origin);
    }

    const { data: updated, error: updErr } = await supabase
      .from("game_runs")
      .update({
        current_level: nextLevel,
        accumulated_score: newAccumulated,
        chain_digest: expectedDigest,
        last_checkpoint_at: new Date().toISOString(),
      })
      .eq("run_id", runId)
      .eq("consumed", false)
      .eq("current_level", level)
      .select("run_id")
      .single();

    if (updErr || !updated) {
      return jsonResponse({ error: "Checkpoint conflict" }, 409, origin);
    }

    const nextToken = await signRunToken(signingSecret, {
      runId,
      lvl: nextLevel,
      exp: Date.now() + TOKEN_TTL_MS,
    });

    return jsonResponse({ ok: true, level: nextLevel, token: nextToken }, 200, origin);
  }

  if (action === "submit") {
    const rateSince = new Date(Date.now() - RATE_WINDOW_MS).toISOString();
    const { count: recentSubmits } = await supabase
      .from("game_runs")
      .select("run_id", { count: "exact", head: true })
      .eq("ip_hash", ipHash)
      .eq("consumed", true)
      .gte("submitted_at", rateSince);

    if ((recentSubmits ?? 0) >= MAX_SUBMITS_PER_WINDOW) {
      return jsonResponse({ error: "Submission rate limit exceeded" }, 429, origin);
    }

    const runId = String(body?.runId || "");
    const token = String(body?.token || "");
    const playerId = String(body?.playerId ?? "");
    const level = toSafeInt(body?.level);
    const bestLength = toSafeInt(body?.bestLength);
    const score = toSafeInt(body?.score);
    const availablePoints = toSafeInt(body?.availablePoints, 0);
    const finalLureMs = toSafeInt(body?.finalLureMs);
    const peakPickups = toSafeInt(body?.peakPickups);
    const peakThrows = toSafeInt(body?.peakThrows);
    const peakEaten = toSafeInt(body?.peakEaten);
    const bugSteps = toSafeInt(body?.bugSteps);
    const snakeSteps = toSafeInt(body?.snakeSteps);
    const digest = String(body?.digest || "");

    const claims = await verifyRunToken(signingSecret, token);
    if (!claims || claims.runId !== runId || claims.lvl !== level) {
      return jsonResponse({ error: "Invalid or expired run token" }, 403, origin);
    }

    const { data: run, error: runErr } = await supabase
      .from("game_runs")
      .select("run_id, current_level, accumulated_score, chain_digest, last_checkpoint_at, consumed")
      .eq("run_id", runId)
      .single();

    if (runErr || !run || run.consumed || run.current_level !== level) {
      return jsonResponse({ error: "Run already consumed or invalid level" }, 403, origin);
    }

    const serverElapsedMs = Math.max(0, Date.now() - Date.parse(run.last_checkpoint_at));
    const cfg = getStagePhysics(level);

    if (bestLength < cfg.startLength || bestLength > cfg.maxPossibleLength) {
      return jsonResponse({ error: "Implausible best length" }, 400, origin);
    }

    const gained = Math.max(0, bestLength - cfg.startLength);
    if (
      peakEaten < 0 ||
      peakPickups < 0 ||
      peakThrows < peakEaten ||
      peakThrows > 1 + peakPickups ||
      gained > peakEaten * cfg.growthPerBait ||
      snakeSteps < peakEaten ||
      bugSteps < 0 ||
      bugSteps + snakeSteps < 1
    ) {
      return jsonResponse({ error: "Implausible final stage telemetry" }, 400, origin);
    }

    const extraSpawns = Math.max(0, peakPickups - 2);
    const minRequiredMs = Math.max(
      1500,
      Math.floor(1500 + Math.max(extraSpawns * 3200, peakEaten * 96) * 0.78),
    );
    if (serverElapsedMs < minRequiredMs) {
      return jsonResponse({ error: "Run ended unrealistically fast" }, 400, origin);
    }

    if (finalLureMs < 0 || finalLureMs > serverElapsedMs + 3000) {
      return jsonResponse({ error: "Implausible final lure duration" }, 400, origin);
    }

    const expectedTotalScore = run.accumulated_score + Math.floor((finalLureMs / 1000) * 8);
    if (
      Math.abs(score - expectedTotalScore) > 1 ||
      score < 0 ||
      score > 500000 ||
      availablePoints < 0 ||
      availablePoints > score
    ) {
      return jsonResponse({ error: "Final score mismatch" }, 400, origin);
    }

    const finalMsg =
      `FINAL:${level}:${bestLength}:${score}:${availablePoints}:${finalLureMs}:${peakPickups}:${peakThrows}:${peakEaten}:${bugSteps}:${snakeSteps}`;
    const expectedDigest = hashPairHex(run.chain_digest, finalMsg);
    if (!timingSafeEqualStr(digest, expectedDigest)) {
      return jsonResponse({ error: "Final integrity digest mismatch" }, 403, origin);
    }

    const { data: consumedRow, error: consumeErr } = await supabase
      .from("game_runs")
      .update({
        consumed: true,
        submitted_at: new Date().toISOString(),
        chain_digest: expectedDigest,
      })
      .eq("run_id", runId)
      .eq("consumed", false)
      .select("run_id")
      .single();

    if (consumeErr || !consumedRow) {
      return jsonResponse({ error: "Run token already consumed" }, 409, origin);
    }

    const { data: rows, error: rpcErr } = await supabase.rpc("submit_leaderboard_entry", {
      p_player_id: playerId,
      p_level: level,
      p_best_length: bestLength,
      p_score: score,
      p_available_points: availablePoints,
    });

    if (rpcErr || !Array.isArray(rows)) {
      return jsonResponse({ error: "Leaderboard update failed" }, 500, origin);
    }

    return jsonResponse({ entries: rows }, 200, origin);
  }

  return jsonResponse({ error: "Unknown action" }, 400, origin);
});
