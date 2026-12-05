// Starts the api and the worker for the scratch-database Playwright run.
// Playwright only knows how to wait on one URL, so both processes live under this one command.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../../../../api/', import.meta.url));
const worker = spawn(process.execPath, ['src/worker/index.ts'], {
  cwd,
  env: process.env,
  stdio: 'inherit',
});
const api = spawn(process.execPath, ['src/server.ts'], {
  cwd,
  env: process.env,
  stdio: 'inherit',
});

const stop = () => {
  worker.kill();
  api.kill();
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
api.on('exit', (code) => {
  worker.kill();
  process.exit(code ?? 0);
});
worker.on('exit', (code) => {
  if (code) {
    api.kill();
    process.exit(code);
  }
});
