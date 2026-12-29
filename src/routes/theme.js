import { Router } from 'express';
import SiteTheme, { CURSORS, PALETTES } from '../models/SiteTheme.js';

const current = async () => {
  const theme = await SiteTheme.findOne({ key: 'site' }).lean();
  return { palette: theme?.palette ?? 'default', cursor: theme?.cursor ?? 'default', cursorName: theme?.cursorName || 'Kaash' };
};

export const publicThemeRouter = Router();
publicThemeRouter.get('/', async (_req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store').json({ ok: true, ...(await current()) });
  } catch (err) {
    next(err);
  }
});

// Mounted behind requireAdmin. Saves any of: colour, cursor, cursor name.
export const adminThemeRouter = Router();
adminThemeRouter.put('/', async (req, res, next) => {
  try {
    const { palette, cursor } = req.body ?? {};
    const cursorName = typeof req.body?.cursorName === 'string' ? req.body.cursorName.replace(/[\u0000-\u001f]/g, '').trim() : undefined;
    if (cursorName !== undefined && (!cursorName || cursorName.length > 14)) return res.status(400).json({ ok: false, message: 'The name needs 1 to 14 characters.' });
    if (palette === undefined && cursor === undefined && cursorName === undefined) return res.status(400).json({ ok: false, message: 'Nothing to save.' });
    if (palette !== undefined && !PALETTES.includes(palette)) return res.status(400).json({ ok: false, message: 'Unknown colour theme.' });
    if (cursor !== undefined && !CURSORS.includes(cursor)) return res.status(400).json({ ok: false, message: 'Unknown cursor style.' });
    const update = {};
    if (palette !== undefined) update.palette = palette;
    if (cursor !== undefined) update.cursor = cursor;
    if (cursorName !== undefined) update.cursorName = cursorName;
    await SiteTheme.updateOne({ key: 'site' }, update, { upsert: true });
    res.json({ ok: true, ...(await current()) });
  } catch (err) {
    next(err);
  }
});
