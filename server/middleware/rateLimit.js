export function createRateLimiter({ windowMs = 60_000, maxRequests = 10 } = {}) {
  const buckets = new Map();

  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    const existing = buckets.get(key) || [];
    const recent = existing.filter((ts) => now - ts < windowMs);

    if (recent.length >= maxRequests) {
      const oldest = recent[0];
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: 'Too Many Requests',
        message: `Too many installer build requests. Please wait ${retryAfterSec} second(s) before trying again.`
      });
    }

    recent.push(now);
    buckets.set(key, recent);
    next();
  };
}
