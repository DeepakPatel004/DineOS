import { AppError } from '../errors/AppError.js';

/**
 * Lightweight in-memory sliding-window rate limiter.
 * Disabled automatically during NODE_ENV === 'test' unless explicitly enabled.
 */
export function createRateLimiter({ windowMs, maxRequests, keyPrefix = 'rl', enabled = true }) {
  const buckets = new Map();

  // Periodic cleanup to prevent unbounded memory growth
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((t) => now - t < windowMs);
      if (fresh.length === 0) {
        buckets.delete(key);
      } else {
        buckets.set(key, fresh);
      }
    }
  }, Math.max(windowMs, 60_000));
  timer.unref?.();

  return (req, res, next) => {
    if (!enabled) {
      return next();
    }

    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();

    const timestamps = (buckets.get(key) || []).filter((t) => now - t < windowMs);
    if (timestamps.length >= maxRequests) {
      const retryAfterSeconds = Math.ceil((timestamps[0] + windowMs - now) / 1000);
      res.setHeader('Retry-After', String(Math.max(1, retryAfterSeconds)));
      return next(
        new AppError(
          429,
          'RATE_LIMITED',
          'Too many requests. Please wait a moment and try again.'
        )
      );
    }

    timestamps.push(now);
    buckets.set(key, timestamps);
    return next();
  };
}
