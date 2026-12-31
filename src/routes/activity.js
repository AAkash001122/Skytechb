import { isIP } from 'node:net';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { perVisitor } from '../middleware/clientKey.js';
import Visit from '../models/Visit.js';
import { sendVisitAlert } from '../utils/mailer.js';

const ID_RE = /^[a-z0-9-]{16,40}$/i;
const BOT_RE = /bot|crawl|spider|slurp|headless|lighthouse|preview|curl|wget/i;
const MAX_ENTRIES = 100; // per visit, so one tab cannot grow a document without limit
const ALERT_GAP_MS = 30 * 60 * 1000;
export const ONLINE_MS = 60 * 1000; // visible tabs ping every 15 seconds
const number = (v, max) => Math.min(max, Math.max(0, Math.round(Number(v)) || 0));

const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '');

function describe(ua) {
  const device = /ipad|tablet|android(?!.*mobile)/i.test(ua) ? 'Tablet' : /mobi|iphone|android/i.test(ua) ? 'Mobile' : 'Desktop';
  const browser = [[/edg\//i, 'Edge'], [/opr\/|opera/i, 'Opera'], [/samsungbrowser/i, 'Samsung'], [/firefox|fxios/i, 'Firefox'],
    [/chrome|crios/i, 'Chrome'], [/safari/i, 'Safari']].find(([rx]) => rx.test(ua))?.[1] ?? 'Other';
  const os = [[/windows/i, 'Windows'], [/android/i, 'Android'], [/iphone|ipad|ipod/i, 'iOS'], [/mac os/i, 'macOS'],
    [/linux/i, 'Linux']].find(([rx]) => rx.test(ua))?.[1] ?? 'Other';
  return { device, browser, os };
}

// Render sits behind Cloudflare, which sets these headers to the real visitor address.
function clientIp(req) {
  const forwarded = req.get('x-forwarded-for')?.split(',')[0];
  const found = [req.get('cf-connecting-ip'), req.get('true-client-ip'), forwarded, req.ip]
    .map((v) => v?.trim().replace(/^::ffff:/, ''))
    .find((v) => v && isIP(v));
  return found ?? '';
}

// Browsers never reveal the owner's device name; the model (mostly Android) or the kind of device is what exists.
function deviceName(ua, model, device) {
  if (model) return model;
  const known = [[/iphone/i, 'iPhone'], [/ipad/i, 'iPad'], [/android/i, device === 'Tablet' ? 'Android tablet' : 'Android phone'],
    [/windows/i, 'Windows PC'], [/macintosh|mac os/i, 'Mac'], [/cros/i, 'Chromebook'], [/linux/i, 'Linux PC']];
  return known.find(([rx]) => rx.test(ua))?.[1] ?? device;
}

let lastAlert = 0;
function alertOwner(visit) {
  if (!process.env.VISIT_ALERT_EMAIL || Date.now() - lastAlert < ALERT_GAP_MS) return;
  lastAlert = Date.now();
  sendVisitAlert({ to: process.env.VISIT_ALERT_EMAIL, visit }).catch((err) => console.error('Visit alert email failed:', err.message));
}

const router = Router();

router.post(
  '/',
  rateLimit({ ...perVisitor, windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false, message: { ok: false } }),
  async (req, res, next) => {
    try {
      const { type, sessionId, visitorId } = req.body ?? {};
      if (!['view', 'action', 'ping'].includes(type) || !ID_RE.test(sessionId ?? '') || !ID_RE.test(visitorId ?? '')) {
        return res.status(400).json({ ok: false, message: 'Invalid activity.' });
      }
      const ua = req.get('user-agent') ?? '';
      if (BOT_RE.test(ua)) return res.status(204).end();

      const now = new Date();
      const filter = { sessionId, visitorId };

      if (type === 'ping') {
        const vid = text(req.body.viewId, 40);
        await Visit.updateOne(filter, { lastSeen: now });
        // $max: a late or repeated ping can never lower what was already recorded.
        if (vid) {
          await Visit.updateOne(
            { ...filter, 'pages.vid': vid },
            { $max: { 'pages.$.seconds': number(req.body.seconds, 3600), 'pages.$.scroll': number(req.body.scroll, 100) } },
          );
        }
      }

      if (type === 'action') {
        const name = text(req.body.name, 80);
        if (name) await Visit.updateOne(filter, { lastSeen: now, $push: { actions: { $each: [{ name, at: now }], $slice: -MAX_ENTRIES } } });
      }

      if (type === 'view') {
        const path = text(req.body.path, 200).split(/[?#]/)[0];
        if (!path.startsWith('/') || path.startsWith('/admin')) return res.status(204).end();
        const view = { lastSeen: now, $push: { pages: { $each: [{ vid: text(req.body.viewId, 40), path, at: now, seconds: 0, scroll: 0 }], $slice: -MAX_ENTRIES } } };
        const updated = await Visit.updateOne(filter, view);
        if (!updated.matchedCount) {
          const details = describe(ua);
          const visit = {
            ...details,
            ip: clientIp(req),
            deviceName: deviceName(ua, text(req.body.model, 60), details.device),
            firstVisit: !(await Visit.exists({ visitorId })),
            startedAt: now,
            source: text(req.body.referrer, 100) || 'Direct',
            timezone: text(req.body.timezone, 60),
            language: text(req.body.language, 20),
            screen: text(req.body.screen, 20),
          };
          try {
            const result = await Visit.updateOne(filter, { ...view, $setOnInsert: visit }, { upsert: true });
            if (result.upsertedCount) alertOwner({ ...visit, path });
          } catch (err) {
            if (err.code !== 11000) throw err; // two first requests raced; the other one created the visit
          }
        }
      }
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  },
);

export default router;
