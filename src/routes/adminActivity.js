import { Router } from 'express';
import Visit from '../models/Visit.js';
import { ONLINE_MS } from './activity.js';

// Mounted behind requireAdmin.
const router = Router();

const DAY_MS = 24 * 60 * 60 * 1000;
const RANGES = [1, 7, 14, 30];
const TZ = 'Asia/Kolkata';
const PAGE_SIZE = 12;
const dayKey = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d); // YYYY-MM-DD

const countBy = (field, limit = 6) => [
  { $group: { _id: `$${field}`, count: { $sum: 1 } } },
  { $sort: { count: -1 } },
  { $limit: limit },
];

// Zero means "not reported (yet)", so it is left out of averages.
const positive = (value) => ({ $cond: [{ $gt: [value, 0] }, value, null] });

/** Visitors, visits, views, average seconds and bounce rate for the visits matching `match`. */
const summary = (match) => [
  { $match: match },
  {
    $group: {
      _id: null,
      ids: { $addToSet: '$visitorId' },
      visits: { $sum: 1 },
      views: { $sum: { $size: '$pages' } },
      seconds: { $avg: positive({ $sum: '$pages.seconds' }) },
      bounces: { $sum: { $cond: [{ $and: [{ $lte: [{ $size: '$pages' }, 1] }, { $eq: [{ $size: '$actions' }, 0] }] }, 1, 0] } },
      clicks: { $sum: { $size: '$actions' } },
    },
  },
  { $project: { _id: 0, visitors: { $size: '$ids' }, visits: 1, views: 1, clicks: 1, seconds: 1, bounces: 1 } },
];

const shape = (s = {}) => ({
  visitors: s.visitors ?? 0,
  visits: s.visits ?? 0,
  views: s.views ?? 0,
  clicks: s.clicks ?? 0,
  avgSeconds: Math.round(s.seconds ?? 0),
  bounceRate: s.visits ? Math.round((s.bounces / s.visits) * 100) : 0,
});

const publicVisit = (onlineSince) => ({ visitorId, sessionId, ...v }) => ({
  ...v,
  visitor: visitorId.slice(0, 6),
  online: v.lastSeen >= onlineSince,
});

router.get('/', async (req, res, next) => {
  try {
    const now = Date.now();
    const days = RANGES.includes(Number(req.query.days)) ? Number(req.query.days) : 14;
    const today = new Date(`${dayKey(now)}T00:00:00+05:30`);
    const since = new Date(today.getTime() - (days - 1) * DAY_MS);
    const before = new Date(since.getTime() - days * DAY_MS);
    const onlineSince = new Date(now - ONLINE_MS);
    const current = { startedAt: { $gte: since } };

    const filter = { ...current };
    if (req.query.filter === 'online') filter.lastSeen = { $gte: onlineSince };
    if (req.query.filter === 'clicked') filter['actions.0'] = { $exists: true };
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);

    const [[facets], [previous], live, matching, visits] = await Promise.all([
      Visit.aggregate([
        { $match: current },
        {
          $facet: {
            totals: summary({}),
            series: [
              { $group: { _id: { key: { $dateToString: { format: days === 1 ? '%H' : '%Y-%m-%d', date: '$startedAt', timezone: TZ } }, v: '$visitorId' } } },
              { $group: { _id: '$_id.key', count: { $sum: 1 } } },
            ],
            hours: [{ $group: { _id: { $hour: { date: '$startedAt', timezone: TZ } }, count: { $sum: 1 } } }],
            pages: [
              { $unwind: '$pages' },
              { $group: { _id: '$pages.path', count: { $sum: 1 }, seconds: { $avg: positive('$pages.seconds') }, scroll: { $avg: positive('$pages.scroll') } } },
              { $sort: { count: -1 } },
              { $limit: 8 },
            ],
            actions: [{ $unwind: '$actions' }, ...countBy('actions.name', 8)],
            sources: countBy('source'),
            devices: countBy('device'),
            browsers: countBy('browser'),
            systems: countBy('os'),
            timezones: countBy('timezone'),
          },
        },
      ]),
      Visit.aggregate(summary({ startedAt: { $gte: before, $lt: since } })),
      Visit.find({ lastSeen: { $gte: onlineSince } }).sort({ lastSeen: -1 }).limit(20).lean(),
      Visit.countDocuments(filter),
      Visit.find(filter).sort({ lastSeen: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).lean(),
    ]);

    const counts = new Map(facets.series.map((d) => [d._id, d.count]));
    const series = days === 1
      ? Array.from({ length: 24 }, (_, h) => ({ label: `${String(h).padStart(2, '0')}:00`, count: counts.get(String(h).padStart(2, '0')) ?? 0 }))
      : Array.from({ length: days }, (_, i) => {
          const date = dayKey(since.getTime() + i * DAY_MS);
          return { label: date, count: counts.get(date) ?? 0 };
        });
    const hourly = new Map(facets.hours.map((h) => [h._id, h.count]));
    const list = (rows) => rows.map((r) => ({ label: r._id || 'Unknown', count: r.count }));

    res.json({
      ok: true,
      days,
      totals: shape(facets.totals[0]),
      previous: shape(previous),
      series,
      hours: Array.from({ length: 24 }, (_, h) => hourly.get(h) ?? 0),
      pages: facets.pages.map((p) => ({ label: p._id, count: p.count, seconds: Math.round(p.seconds ?? 0), scroll: Math.round(p.scroll ?? 0) })),
      actions: list(facets.actions),
      sources: list(facets.sources),
      devices: list(facets.devices),
      browsers: list(facets.browsers),
      systems: list(facets.systems),
      timezones: list(facets.timezones),
      live: live.map(publicVisit(onlineSince)),
      recent: visits.map(publicVisit(onlineSince)),
      page,
      totalPages: Math.max(1, Math.ceil(matching / PAGE_SIZE)),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/export', async (_req, res, next) => {
  try {
    const visits = await Visit.find().sort({ startedAt: -1 }).limit(2000).lean();
    res.json({ ok: true, visits: visits.map(publicVisit(new Date(Date.now() - ONLINE_MS))) });
  } catch (err) {
    next(err);
  }
});

router.delete('/', async (_req, res, next) => {
  try {
    await Visit.deleteMany({});
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
