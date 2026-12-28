import { Router } from 'express';
import Visit from '../models/Visit.js';
import { ONLINE_MS } from './activity.js';

// Mounted behind requireAdmin.
const router = Router();

const DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
const TZ = 'Asia/Kolkata';
const dayKey = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d); // YYYY-MM-DD

const countBy = (field, limit = 6) => [
  { $group: { _id: `$${field}`, count: { $sum: 1 } } },
  { $sort: { count: -1 } },
  { $limit: limit },
];

router.get('/', async (req, res, next) => {
  try {
    const now = Date.now();
    const today = new Date(`${dayKey(now)}T00:00:00+05:30`);
    const since = new Date(today.getTime() - (DAYS - 1) * DAY_MS);
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = 15;
    const onlineFilter = { lastSeen: { $gte: new Date(now - ONLINE_MS) } };

    const [[facets], online, total, visits] = await Promise.all([
      Visit.aggregate([
        { $match: { startedAt: { $gte: since } } },
        {
          $facet: {
            daily: [
              { $group: { _id: { day: { $dateToString: { format: '%Y-%m-%d', date: '$startedAt', timezone: TZ } }, v: '$visitorId' } } },
              { $group: { _id: '$_id.day', count: { $sum: 1 } } },
            ],
            visitors: [{ $group: { _id: '$visitorId' } }, { $count: 'count' }],
            totals: [{ $group: { _id: null, visits: { $sum: 1 }, views: { $sum: { $size: '$pages' } } } }],
            pages: [{ $unwind: '$pages' }, ...countBy('pages.path', 8)],
            actions: [{ $unwind: '$actions' }, ...countBy('actions.name', 8)],
            sources: countBy('source'),
            devices: countBy('device'),
          },
        },
      ]),
      Visit.countDocuments(onlineFilter),
      Visit.countDocuments(),
      Visit.find().sort({ lastSeen: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    ]);

    const perDay = new Map(facets.daily.map((d) => [d._id, d.count]));
    const daily = Array.from({ length: DAYS }, (_, i) => {
      const date = dayKey(since.getTime() + i * DAY_MS);
      return { date, count: perDay.get(date) ?? 0 };
    });
    const list = (rows) => rows.map((r) => ({ label: r._id, count: r.count }));

    res.json({
      ok: true,
      online,
      today: daily.at(-1).count,
      visitors: facets.visitors[0]?.count ?? 0,
      visits: facets.totals[0]?.visits ?? 0,
      views: facets.totals[0]?.views ?? 0,
      daily,
      pages: list(facets.pages),
      actions: list(facets.actions),
      sources: list(facets.sources),
      devices: list(facets.devices),
      recent: visits.map(({ visitorId, sessionId, ...v }) => ({
        ...v,
        visitor: visitorId.slice(0, 6),
        online: v.lastSeen >= onlineFilter.lastSeen.$gte,
      })),
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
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
