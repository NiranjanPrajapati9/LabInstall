import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const VITE_BIN = path.resolve(__dirname, '../node_modules/vite/bin/vite.js');

const HOST = process.env.HOST || '127.0.0.1';
const API_PORT = Number(process.env.PORT) || 3000;

const app = createApp();
const apiServer = app.listen(API_PORT, HOST, () => {
  console.log(`[API] LabInstall backend ready at http://${HOST}:${API_PORT}`);
});

const viteProcess = spawn(process.execPath, [VITE_BIN], {
  stdio: 'inherit'
});

function cleanup(code = 0) {
  if (!viteProcess.killed) {
    viteProcess.kill();
  }
  apiServer.close(() => {
    process.exit(code);
  });
}

viteProcess.on('exit', (code) => {
  cleanup(code ?? 0);
});

process.on('SIGINT', () => cleanup(0));
process.on('SIGTERM', () => cleanup(0));
