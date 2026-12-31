import { Router } from 'express';
import Visit from '../models/Visit.js';
import Lead from '../models/Lead.js';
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

// What a visit did, read from its pages and clicks.
const CONTACT_CLICKS = ['WhatsApp click', 'Phone call click', 'Email click', 'Enquiry form sent'];
const anyOf = (field, values) => ({ $gt: [{ $size: { $setIntersection: [field, values] } }, 0] });
const tally = (condition) => ({ $sum: { $cond: [condition, 1, 0] } });
const behaviour = [
  {
    $group: {
      _id: null,
      visits: { $sum: 1 },
      newVisits: tally('$firstVisit'),
      explored: tally({ $or: [{ $gt: [{ $size: '$pages' }, 1] }, { $gte: [{ $max: '$pages.scroll' }, 50] }] }),
      stayed: tally({ $gte: [{ $sum: '$pages.seconds' }, 30] }),
      sawWork: tally(anyOf('$pages.path', ['/portfolio', '/services'])),
      sawContact: tally({ $or: [anyOf('$pages.path', ['/contact']), anyOf('$actions.name', ['Get a quote / contact click'])] }),
      reached: tally(anyOf('$actions.name', CONTACT_CLICKS)),
    },
  },
];

/** 0-100: how interested a visit looks, with the reasons, so the number is never a mystery. */
function interest(v) {
  const names = v.actions.map((a) => a.name);
  const seconds = v.pages.reduce((sum, p) => sum + (p.seconds ?? 0), 0);
  const signals = [
    [names.some((n) => CONTACT_CLICKS.includes(n)), 40, 'Tried to contact you'],
    [v.pages.some((p) => p.path === '/contact'), 20, 'Opened the contact page'],
    [names.some((n) => n.startsWith('Opened project')), 10, 'Opened a project'],
    [v.pages.length > 2, 15, `${v.pages.length} pages seen`],
    [seconds >= 60, 15, 'Stayed over a minute'],
    [!v.firstVisit, 10, 'Came back again'],
  ].filter(([hit]) => hit);
  return { score: Math.min(100, signals.reduce((sum, s) => sum + s[1], 0)), reasons: signals.map((s) => s[2]) };
}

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

    const [[facets], [previous], live, matching, visits, enquiries, enquiriesBefore, candidates] = await Promise.all([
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
            behaviour,
            week: [{ $group: { _id: { day: { $isoDayOfWeek: { date: '$startedAt', timezone: TZ } }, hour: { $hour: { date: '$startedAt', timezone: TZ } } }, count: { $sum: 1 } } }],
          },
        },
      ]),
      Visit.aggregate(summary({ startedAt: { $gte: before, $lt: since } })),
      Visit.find({ lastSeen: { $gte: onlineSince } }).sort({ lastSeen: -1 }).limit(20).lean(),
      Visit.countDocuments(filter),
      Visit.find(filter).sort({ lastSeen: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).lean(),
      Lead.countDocuments({ createdAt: { $gte: since } }),
      Lead.countDocuments({ createdAt: { $gte: before, $lt: since } }),
      Visit.find({ ...current, $or: [{ 'actions.0': { $exists: true } }, { 'pages.path': '/contact' }, { 'pages.2': { $exists: true } }] }).sort({ lastSeen: -1 }).limit(200).lean(),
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

    const week = Array.from({ length: 7 }, () => Array(24).fill(0));
    facets.week.forEach(({ _id, count }) => { week[_id.day - 1][_id.hour] = count; });
    const { _id, ...did } = facets.behaviour[0] ?? { visits: 0, newVisits: 0, explored: 0, stayed: 0, sawWork: 0, sawContact: 0, reached: 0 };
    const interested = candidates
      .map((v) => ({ ...publicVisit(onlineSince)(v), ...interest(v) }))
      .filter((v) => v.score >= 25)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);

    res.json({
      ok: true,
      days,
      behaviour: did,
      week,
      enquiries: { now: enquiries, before: enquiriesBefore },
      interested,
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
