import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { handleLeaderboardHttp } from '../../server/leaderboardStore.js';

function requestJson(baseUrl, method, urlPath, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(`${baseUrl}${urlPath}`, { method }, (res) => {
      let data = '';
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null });
        } catch {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });
    req.on('error', reject);
    if (body !== null) {
      req.setHeader('Content-Type', 'application/json');
      req.write(typeof body === 'string' ? body : JSON.stringify(body));
    }
    req.end();
  });
}

describe('Server HTTP Leaderboard API Integration', () => {
  let tmpDir;
  let filePath;
  let server;
  let baseUrl;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rs-http-lb-'));
    filePath = path.join(tmpDir, 'leaderboard.json');
    server = http.createServer(async (req, res) => {
      try {
        const handled = await handleLeaderboardHttp(req, res, filePath);
        if (!handled) {
          res.statusCode = 404;
          res.end('Not Found');
        }
      } catch (err) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('serves GET /api/leaderboard, persists valid POSTs, and rejects malformed JSON', async () => {
    const initial = await requestJson(baseUrl, 'GET', '/api/leaderboard');
    expect(initial.status).toBe(200);
    expect(initial.body.entries).toEqual([]);

    const post1 = await requestJson(baseUrl, 'POST', '/api/leaderboard', {
      id: 'ACE01',
      level: 3,
      bestLength: 48,
      availablePoints: 1500,
    });
    expect(post1.status).toBe(200);
    expect(post1.body.entries[0].id).toBe('ACE01');

    const bad = await requestJson(baseUrl, 'POST', '/api/leaderboard', '{bad-json');
    expect(bad.status).toBe(400);

    const after = await requestJson(baseUrl, 'GET', '/api/leaderboard');
    expect(after.status).toBe(200);
    expect(after.body.entries.length).toBe(1);
    expect(after.body.entries[0].level).toBe(3);
  });
});
