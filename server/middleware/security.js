const BLOCKED_PREFIXES = [
  '/server',
  '/data',
  '/installer',
  '/desktop',
  '/tests',
  '/node_modules',
  '/admin',
  '/.git',
  '/.exe-cache'
];

const BLOCKED_EXACT_PATHS = new Set([
  '/package.json',
  '/package-lock.json',
  '/vite.config.js',
  '/.gitignore',
  '/readme.md',
  '/history.html'
]);

export function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'"
  );
  next();
}

export function blockPrivatePaths(req, res, next) {
  const rawUrl = req.originalUrl || req.url || '';
  if (rawUrl.includes('\0')) {
    return res.status(400).json({
      error: 'Bad Request',
      message: 'Malformed request path.'
    });
  }

  let decodedPath = req.path || '/';
  try {
    decodedPath = decodeURIComponent(req.path || '/');
  } catch {
    return res.status(400).json({
      error: 'Bad Request',
      message: 'Invalid URL encoding.'
    });
  }

  const normalized = decodedPath.toLowerCase();

  if (
    rawUrl.toLowerCase().includes('..') ||
    normalized.includes('..') ||
    normalized.includes('\\')
  ) {
    return res.status(403).json({
      error: 'Forbidden',
      message: 'Access to this path is not permitted.'
    });
  }

  if (
    BLOCKED_EXACT_PATHS.has(normalized) ||
    BLOCKED_PREFIXES.some((prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`)) ||
    normalized.split('/').some((segment) => segment.startsWith('.'))
  ) {
    return res.status(403).json({
      error: 'Forbidden',
      message: 'Access to internal project files is restricted.'
    });
  }

  next();
}
