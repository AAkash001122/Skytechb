import { Router } from 'express';
import SiteTheme, { CURSORS, PALETTES } from '../models/SiteTheme.js';

const current = async () => {
  const theme = await SiteTheme.findOne({ key: 'site' }).lean();
  return { palette: theme?.palette ?? 'default', cursor: theme?.cursor ?? 'default' };
};

export const publicThemeRouter = Router();
publicThemeRouter.get('/', async (_req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store').json({ ok: true, ...(await current()) });
  } catch (err) {
    next(err);
  }
});

// Mounted behind requireAdmin. Saves the colour, the cursor, or both.
export const adminThemeRouter = Router();
adminThemeRouter.put('/', async (req, res, next) => {
  try {
    const { palette, cursor } = req.body ?? {};
    if (palette === undefined && cursor === undefined) return res.status(400).json({ ok: false, message: 'Nothing to save.' });
    if (palette !== undefined && !PALETTES.includes(palette)) return res.status(400).json({ ok: false, message: 'Unknown colour theme.' });
    if (cursor !== undefined && !CURSORS.includes(cursor)) return res.status(400).json({ ok: false, message: 'Unknown cursor style.' });
    const update = {};
    if (palette !== undefined) update.palette = palette;
    if (cursor !== undefined) update.cursor = cursor;
    await SiteTheme.updateOne({ key: 'site' }, update, { upsert: true });
    res.json({ ok: true, ...(await current()) });
  } catch (err) {
    next(err);
  }
});
