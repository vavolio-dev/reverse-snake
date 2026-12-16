import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JavaScriptObfuscator from 'javascript-obfuscator';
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

function integrityObfuscationPlugin() {
  const obfuscatedTargets = [
    '/src/core/integrity.js',
    '/src/services/supabaseLeaderboard.js',
  ];

  return {
    name: 'reverse-snake-integrity-obfuscator',
    apply: 'build',
    enforce: 'post',
    transform(code, id) {
      const normalizedId = id.replace(/\\/g, '/').split('?')[0];
      if (!obfuscatedTargets.some((suffix) => normalizedId.endsWith(suffix))) {
        return null;
      }

      const result = JavaScriptObfuscator.obfuscate(code, {
        compact: true,
        target: 'browser-no-eval',
        renameGlobals: false,
        identifierNamesGenerator: 'hexadecimal',
        controlFlowFlattening: true,
        controlFlowFlatteningThreshold: 0.4,
        numbersToExpressions: true,
        simplify: true,
        stringArray: true,
        stringArrayRotate: true,
        stringArrayShuffle: true,
        stringArrayThreshold: 0.9,
        stringArrayEncoding: ['base64'],
        splitStrings: true,
        splitStringsChunkLength: 6,
        selfDefending: false,
        debugProtection: false,
        unicodeEscapeSequence: false,
      });

      return {
        code: result.getObfuscatedCode(),
        map: null,
      };
    },
  };
}

export default defineConfig(({ command }) => ({
  base: './',
  plugins: [leaderboardPlugin(), integrityObfuscationPlugin()],
  esbuild:
    command === 'build'
      ? {
          drop: ['console', 'debugger'],
          legalComments: 'none',
        }
      : undefined,
  build: {
    sourcemap: false,
  },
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
}));
