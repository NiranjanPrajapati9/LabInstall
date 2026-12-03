import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import {
  parseServerConfig,
  getLanUrls,
  formatListenError
} from './utils/network.js';

export function printStartupBanner({ host, port, isLanMode, logger = console.log }) {
  logger('');
  logger('LabInstall Server Started');
  logger(`  Mode         : ${isLanMode ? 'Local Area Network (LAN)' : 'Local Only'}`);
  logger(`  Listening on : ${host}:${port}`);
  logger(`  Local URL    : http://127.0.0.1:${port}`);

  if (isLanMode) {
    const lanUrls = host === '0.0.0.0' || host === '::'
      ? getLanUrls({ port })
      : [{ interfaceName: 'Configured Host', url: `http://${host}:${port}` }];

    if (lanUrls.length > 0) {
      for (const entry of lanUrls) {
        logger(`  LAN URL      : ${entry.url} (${entry.interfaceName})`);
      }
    } else {
      logger('  LAN URL      : No active private IPv4 LAN interface detected.');
    }

    logger('  Security     : HTTP LAN mode is for controlled local testing. Do not expose to the public internet.');
  }
  logger('');
}

export function startServer({
  env = process.env,
  argv = process.argv,
  quiet = false,
  appOptions = {}
} = {}) {
  const config = parseServerConfig({ env, argv });
  const app = createApp(appOptions);

  return new Promise((resolve, reject) => {
    const server = app.listen(config.port, config.host);

    const onError = (err) => {
      const friendlyMessage = formatListenError(err, config);
      const wrapped = new Error(friendlyMessage);
      wrapped.code = err.code;
      reject(wrapped);
    };

    server.once('error', onError);

    server.once('listening', () => {
      server.removeListener('error', onError);
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : config.port;

      if (!quiet) {
        printStartupBanner({
          host: config.host,
          port: actualPort,
          isLanMode: config.isLanMode
        });
      }

      resolve({
        server,
        host: config.host,
        port: actualPort,
        isLanMode: config.isLanMode
      });
    });
  });
}

const isMainModule =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  startServer()
    .then(({ server }) => {
      const shutdown = (signal) => {
        console.log(`Received ${signal}, shutting down LabInstall server...`);
        server.closeAllConnections?.();
        server.close(() => process.exit(0));
      };
      process.on('SIGINT', () => shutdown('SIGINT'));
      process.on('SIGTERM', () => shutdown('SIGTERM'));
    })
    .catch((err) => {
      console.error(`[LabInstall Startup Error] ${err.message}`);
      process.exit(1);
    });
}
