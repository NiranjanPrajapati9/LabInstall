import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import apiRouter, { createApiRouter } from './routes/api.js';
import { securityHeaders, blockPrivatePaths } from './middleware/security.js';
import { errorHandler } from './middleware/errorHandler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

const PUBLIC_HTML_PAGES = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/software.html', 'software.html'],
  ['/bundles.html', 'bundles.html'],
  ['/installer.html', 'installer.html'],
  ['/about.html', 'about.html']
]);

export function createApp({ exeBuilder, exeRateLimiter } = {}) {
  const app = express();
  app.disable('x-powered-by');

  app.use(securityHeaders);
  app.use(express.json({ limit: '16kb' }));
  app.use(blockPrivatePaths);

  app.use(
    '/api',
    exeBuilder || exeRateLimiter
      ? createApiRouter({ exeBuilder, exeRateLimiter })
      : apiRouter
  );

  // Explicit allowlisted HTML entry points (prevents unrestricted root serving)
  for (const [routePath, fileName] of PUBLIC_HTML_PAGES.entries()) {
    app.get(routePath, (_req, res) => {
      res.sendFile(path.join(PROJECT_ROOT, fileName));
    });
  }

  // Serve only safe frontend asset directories
  const staticOptions = {
    dotfiles: 'deny',
    index: false,
    fallthrough: true
  };

  app.use('/css', express.static(path.join(PROJECT_ROOT, 'css'), staticOptions));
  app.use('/js', express.static(path.join(PROJECT_ROOT, 'js'), staticOptions));
  app.use('/assets', express.static(path.join(PROJECT_ROOT, 'assets'), staticOptions));

  app.use((_req, res) => {
    res.status(404).type('text/plain').send('404 Not Found');
  });

  app.use(errorHandler);

  return app;
}
