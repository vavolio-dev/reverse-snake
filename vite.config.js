import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { handleLeaderboardHttp } from './server/leaderboardStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LEADERBOARD_FILE = path.join(__dirname, 'leaderboard.json');

function leaderboardPlugin() {
  const attach = (middlewares) => {
    middlewares.use(async (req, res, next) => {
      try {
        const handled = await handleLeaderboardHttp(req, res, LEADERBOARD_FILE);
        if (!handled) next();
      } catch (err) {
        res.statusCode = 500;
        res.end(JSON.stringify({ error: err.message }));
      }
    });
  };
  return {
    name: 'reverse-snake-leaderboard-api',
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [leaderboardPlugin()],
  server: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
  },
});
