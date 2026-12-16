import { spawn } from 'node:child_process';
import { createServer } from 'vite';

const server = await createServer({
  server: { host: '127.0.0.1', port: 4173, strictPort: true },
});
await server.listen();

const child = spawn(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['playwright', 'test', '--reporter=line'],
  {
    stdio: 'inherit',
    env: { ...process.env, PW_NO_WEBSERVER: '1' },
  }
);

const code = await new Promise((resolve) => {
  child.on('exit', (c) => resolve(c ?? 1));
});

await server.close();
process.exit(code);
