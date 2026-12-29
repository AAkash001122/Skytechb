import { Router } from 'express';
import SiteTheme, { PALETTES } from '../models/SiteTheme.js';

const current = async () => (await SiteTheme.findOne({ key: 'site' }).lean())?.palette ?? 'default';

export const publicThemeRouter = Router();
publicThemeRouter.get('/', async (_req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store').json({ ok: true, palette: await current() });
  } catch (err) {
    next(err);
  }
});

// Mounted behind requireAdmin.
export const adminThemeRouter = Router();
adminThemeRouter.put('/', async (req, res, next) => {
  try {
    const { palette } = req.body ?? {};
    if (!PALETTES.includes(palette)) return res.status(400).json({ ok: false, message: 'Unknown colour theme.' });
    await SiteTheme.updateOne({ key: 'site' }, { palette }, { upsert: true });
    res.json({ ok: true, palette });
  } catch (err) {
    next(err);
  }
});
