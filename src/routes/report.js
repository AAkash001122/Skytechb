import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { perVisitor } from '../middleware/clientKey.js';
import ClientReport from '../models/ClientReport.js';

const clean = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '');
const MAX_STORED = 500;

export const publicReportRouter = Router();
publicReportRouter.post(
  '/',
  rateLimit({ windowMs: 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, ...perVisitor, message: { ok: false } }),
  async (req, res, next) => {
    try {
      const { kind } = req.body ?? {};
      const message = clean(req.body?.message, 300);
      if (!['error', 'crash', 'reload'].includes(kind) || !message) return res.status(400).json({ ok: false });
      if ((await ClientReport.estimatedDocumentCount()) < MAX_STORED) {
        await ClientReport.create({ kind, message, path: clean(req.body.path, 120), screen: clean(req.body.screen, 20), device: clean(req.get('user-agent'), 200) });
      }
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  },
);

// Mounted behind requireAdmin.
export const adminReportRouter = Router();
adminReportRouter.get('/', async (_req, res, next) => {
  try {
    res.json({ ok: true, items: await ClientReport.find().sort({ createdAt: -1 }).limit(30).lean() });
  } catch (err) {
    next(err);
  }
});
adminReportRouter.delete('/', async (_req, res, next) => {
  try {
    await ClientReport.deleteMany({});
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
