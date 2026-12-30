import { Router } from 'express';
import mongoose from 'mongoose';
import Announcement, { STYLES } from '../models/Announcement.js';

const FIELDS = 'title message style delaySeconds buttonLabel buttonUrl updatedAt';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()); // YYYY-MM-DD

export const publicAnnouncementRouter = Router();
publicAnnouncementRouter.get('/', async (_req, res, next) => {
  try {
    const day = today();
    const item = await Announcement.findOne({
      enabled: true,
      $and: [{ $or: [{ startsOn: '' }, { startsOn: { $lte: day } }] }, { $or: [{ endsOn: '' }, { endsOn: { $gte: day } }] }],
    }).sort({ updatedAt: -1 }).select(FIELDS).lean();
    res.set('Cache-Control', 'no-store').json({ ok: true, item });
  } catch (err) {
    next(err);
  }
});

/** Only the known fields, cleaned. Returns { error } or { data }. */
function read(body = {}, partial = false) {
  const data = {};
  const text = (key, max, required) => {
    if (body[key] === undefined && partial) return null;
    const value = typeof body[key] === 'string' ? body[key].trim() : '';
    if (required && !value) return `Please write the ${key}.`;
    if (value.length > max) return `The ${key} can be up to ${max} characters.`;
    data[key] = value;
    return null;
  };
  const error = text('title', 80, true) ?? text('message', 400, true) ?? text('buttonLabel', 30) ?? text('buttonUrl', 300);
  if (error) return { error };
  // Only a page of this site or a secure address, never "javascript:" and the like.
  if (data.buttonUrl && !/^(https:\/\/|\/(?!\/))/i.test(data.buttonUrl)) return { error: 'The button link must start with https:// or /' };
  for (const key of ['startsOn', 'endsOn']) {
    if (body[key] === undefined) continue;
    if (body[key] !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(body[key])) return { error: 'Please choose a valid date.' };
    data[key] = body[key];
  }
  if (data.startsOn && data.endsOn && data.endsOn < data.startsOn) return { error: 'The end date is before the start date.' };
  if (body.style !== undefined) {
    if (!STYLES.includes(body.style)) return { error: 'Unknown style.' };
    data.style = body.style;
  }
  if (body.delaySeconds !== undefined) {
    const delay = Number(body.delaySeconds);
    if (!Number.isInteger(delay) || delay < 1 || delay > 60) return { error: 'The delay must be 1 to 60 seconds.' };
    data.delaySeconds = delay;
  }
  if (typeof body.enabled === 'boolean') data.enabled = body.enabled;
  return { data };
}

// Mounted behind requireAdmin.
export const adminAnnouncementRouter = Router();

adminAnnouncementRouter.get('/', async (_req, res, next) => {
  try {
    res.json({ ok: true, items: await Announcement.find().sort({ updatedAt: -1 }).limit(100).lean() });
  } catch (err) {
    next(err);
  }
});

adminAnnouncementRouter.post('/', async (req, res, next) => {
  try {
    const { data, error } = read(req.body);
    if (error) return res.status(400).json({ ok: false, message: error });
    res.status(201).json({ ok: true, item: await Announcement.create(data) });
  } catch (err) {
    next(err);
  }
});

adminAnnouncementRouter.patch('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ ok: false, message: 'Not found' });
    const { data, error } = read(req.body, true);
    if (error) return res.status(400).json({ ok: false, message: error });
    const item = await Announcement.findByIdAndUpdate(req.params.id, data, { returnDocument: 'after', runValidators: true });
    if (!item) return res.status(404).json({ ok: false, message: 'Not found' });
    res.json({ ok: true, item });
  } catch (err) {
    next(err);
  }
});

adminAnnouncementRouter.delete('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ ok: false, message: 'Not found' });
    await Announcement.findByIdAndDelete(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
