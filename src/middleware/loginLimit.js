import rateLimit, { ipKeyGenerator } from 'express-rate-limit';

// Stops password guessing. Only failed attempts count, so signing in normally is never affected.
// Render sits behind Cloudflare, which puts the real visitor address in cf-connecting-ip.
const address = (req) => ipKeyGenerator(req.get('cf-connecting-ip') || req.ip || 'unknown');
const options = (limit, keyGenerator) => ({
  windowMs: 15 * 60 * 1000,
  limit,
  keyGenerator,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false, trustProxy: false },
  message: { ok: false, message: 'Too many failed attempts. Please try again in 15 minutes.' },
});

export const loginLimit = [
  rateLimit(options(8, address)), // one place guessing
  rateLimit(options(40, (req) => `account:${String(req.body?.email ?? '').trim().toLowerCase().slice(0, 150)}`)), // many places guessing one account
];
