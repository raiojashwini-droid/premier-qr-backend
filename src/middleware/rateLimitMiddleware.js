const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_ATTEMPTS = 25;

const attemptsStore = new Map();

export function loginRateLimiter(req, res, next) {
  const now = Date.now();
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  const entry = attemptsStore.get(ip);

  if (!entry || now > entry.resetAt) {
    attemptsStore.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return next();
  }

  if (entry.count >= MAX_ATTEMPTS) {
    const retryAfterSeconds = Math.ceil((entry.resetAt - now) / 1000);
    res.setHeader('Retry-After', String(retryAfterSeconds));
    return res.status(429).json({
      success: false,
      message: 'Too many login attempts. Please wait a few minutes and try again.',
    });
  }

  entry.count += 1;
  return next();
}
