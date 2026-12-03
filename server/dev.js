import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { parseServerConfig, formatListenError } from './utils/network.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const VITE_BIN = path.resolve(__dirname, '../node_modules/vite/bin/vite.js');

const config = parseServerConfig({ env: process.env, argv: [] });
const app = createApp();
const apiServer = app.listen(config.port, config.host);

let viteProcess = null;

apiServer.once('error', (err) => {
  console.error(`[API Startup Error] ${formatListenError(err, config)}`);
  process.exit(1);
});

apiServer.once('listening', () => {
  console.log(`[API] LabInstall backend ready at http://${config.host}:${config.port}`);

  viteProcess = spawn(process.execPath, [VITE_BIN], {
    stdio: 'inherit'
  });

  viteProcess.on('exit', (code) => {
    cleanup(code ?? 0);
  });
});

function cleanup(code = 0) {
  if (viteProcess && !viteProcess.killed) {
    viteProcess.kill();
  }
  apiServer.closeAllConnections?.();
  apiServer.close(() => {
    process.exit(code);
  });
}

process.on('SIGINT', () => cleanup(0));
process.on('SIGTERM', () => cleanup(0));
