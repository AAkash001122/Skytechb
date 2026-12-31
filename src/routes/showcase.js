import { Router } from 'express';
import rateLimit from 'express-rate-limit';

// Live check of the client websites shown on the home page. The list is fixed here, so this
// endpoint can never be used to make the server call any other address.
const SITES = ['cinecms.in', 'movementcreations.in', 'www.tuneraaga.com', 'activyoddha.com', 'ansuyasurgicals.com', 'prevego.in', 'mannequincare.in'];
const FRESH_MS = 5 * 60 * 1000;

async function attempt(host) {
  const from = Date.now();
  try {
    const res = await fetch(`https://${host}/`, { signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'SkyTechStatusCheck/1.0 (bot)' } });
    res.body?.cancel().catch(() => {});
    return { host: host.replace(/^www\./, ''), online: res.ok, ms: Date.now() - from };
  } catch {
    return { host: host.replace(/^www\./, ''), online: false, ms: 0 };
  }
}

// One slow or dropped connection should not show a working website as down.
const check = async (host) => {
  const first = await attempt(host);
  return first.online ? first : attempt(host);
};

let cache = null;
let running = null; // visitors arriving together share one round of checks

const refresh = () => {
  running ??= Promise.all(SITES.map(check))
    .then((sites) => { cache = { sites, checkedAt: Date.now() }; return cache; })
    .finally(() => { running = null; });
  return running;
};

const router = Router();

router.get('/', rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { ok: false } }), async (_req, res, next) => {
  try {
    const data = cache && Date.now() - cache.checkedAt < FRESH_MS ? cache : await refresh();
    res.json({ ok: true, ...data });
  } catch (err) {
    next(err);
  }
});

export default router;
