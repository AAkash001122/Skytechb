import { ipKeyGenerator } from 'express-rate-limit';

/** Rate-limit key for one visitor. Behind Cloudflare the real address is in cf-connecting-ip. */
export const clientKey = (req) => ipKeyGenerator(req.get('cf-connecting-ip') || req.ip || 'unknown');
export const perVisitor = { keyGenerator: clientKey, validate: { xForwardedForHeader: false, trustProxy: false } };
