import express, { Router } from 'express';
import mongoose from 'mongoose';
import { Readable } from 'node:stream';
import VaultItem from '../models/VaultItem.js';

// Mounted behind requireAdmin: nothing here is ever public.
const router = Router();

const MB = 1024 * 1024;
const MAX_FILE = (Number(process.env.VAULT_MAX_FILE_MB) || 10) * MB;
const MAX_TOTAL = (Number(process.env.VAULT_MAX_MB) || 300) * MB; // the free MongoDB plan holds 512 MB in all
const MAX_FILES = 20;

// Only these extensions are stored, and each is served with this type (never with the one the browser claimed).
const TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', zip: 'application/zip',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
const starts = (buf, ...bytes) => bytes.every((b, i) => buf[i] === b);
const SIGNATURES = {
  png: (b) => starts(b, 0x89, 0x50, 0x4e, 0x47), jpg: (b) => starts(b, 0xff, 0xd8), jpeg: (b) => starts(b, 0xff, 0xd8),
  gif: (b) => starts(b, 0x47, 0x49, 0x46), webp: (b) => b.toString('latin1', 8, 12) === 'WEBP', pdf: (b) => b.toString('latin1', 0, 4) === '%PDF',
};

const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'vault' });
const removeFiles = (files) => Promise.all(files.map((f) => bucket().delete(f.fileId).catch(() => {})));
const usedBytes = async () => (await VaultItem.aggregate([{ $unwind: '$files' }, { $group: { _id: null, n: { $sum: '$files.size' } } }]))[0]?.n ?? 0;
const fail = (res, status, message) => res.status(status).json({ ok: false, message });

router.param('id', async (req, res, next, id) => {
  try {
    req.item = mongoose.isValidObjectId(id) ? await VaultItem.findById(id) : null;
    if (!req.item) return fail(res, 404, 'That note no longer exists.');
    next();
  } catch (err) {
    next(err);
  }
});

/** Title, note and pin, taken only when they have the right type. */
function fields(body = {}) {
  const out = {};
  if (typeof body.title === 'string') out.title = body.title.trim().slice(0, 150);
  if (typeof body.note === 'string') out.note = body.note.slice(0, 20000);
  if (typeof body.pinned === 'boolean') out.pinned = body.pinned;
  return out;
}

router.get('/', async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.kind === 'image' || req.query.kind === 'document') filter['files.kind'] = req.query.kind;
    if (req.query.kind === 'note') filter.note = { $ne: '' };
    const q = String(req.query.q ?? '').trim().slice(0, 80);
    if (q) {
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ title: rx }, { note: rx }, { 'files.name': rx }];
    }
    const [items, all, used] = await Promise.all([
      VaultItem.find(filter).sort({ pinned: -1, updatedAt: -1 }).limit(200).lean(),
      VaultItem.find().select('files.kind note').lean(),
      usedBytes(),
    ]);
    const files = all.flatMap((i) => i.files);
    res.set('Cache-Control', 'no-store').json({
      ok: true,
      items,
      stats: {
        items: all.length,
        notes: all.filter((i) => i.note).length,
        images: files.filter((f) => f.kind === 'image').length,
        documents: files.filter((f) => f.kind === 'document').length,
        used,
        max: MAX_TOTAL,
        maxFile: MAX_FILE,
      },
    });
  } catch (err) {
    next(err);
  }
});

const json = express.json({ limit: '200kb' });

router.post('/', json, async (req, res, next) => {
  try {
    res.status(201).json({ ok: true, item: await VaultItem.create(fields(req.body)) });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', json, async (req, res, next) => {
  try {
    req.item.set(fields(req.body));
    await req.item.save();
    res.json({ ok: true, item: req.item });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await req.item.deleteOne();
    await removeFiles(req.item.files);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Raw file bytes in the body; the name travels in the X-Filename header.
router.put('/:id/files', express.raw({ type: () => true, limit: MAX_FILE }), async (req, res, next) => {
  try {
    const body = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0) return fail(res, 400, 'No file received.');
    let name = '';
    try { name = decodeURIComponent(String(req.get('x-filename') ?? '')); } catch { /* bad encoding */ }
    name = name.split(/[\\/]/).pop().replace(/[\u0000-\u001f"<>|:*?]/g, '').trim().slice(-120);
    const ext = name.split('.').pop().toLowerCase();
    if (!name.includes('.') || !Object.hasOwn(TYPES, ext)) return fail(res, 415, 'Allowed: images, PDF, Word, Excel, PowerPoint, TXT, CSV and ZIP.');
    if (SIGNATURES[ext] && !SIGNATURES[ext](body)) return fail(res, 415, `This file is not a real ${ext.toUpperCase()} file.`);
    if (req.item.files.length >= MAX_FILES) return fail(res, 400, `One note can hold ${MAX_FILES} files.`);
    if ((await usedBytes()) + body.length > MAX_TOTAL) return fail(res, 413, 'The vault is full. Delete some files first.');

    const type = TYPES[ext];
    const fileId = await new Promise((resolve, reject) => {
      const up = bucket().openUploadStream(name, { metadata: { type } });
      up.on('error', reject);
      up.on('finish', () => resolve(up.id));
      Readable.from(body).pipe(up);
    });
    // $push so that several uploads to one note do not overwrite each other.
    const item = await VaultItem.findByIdAndUpdate(
      req.item._id,
      { $push: { files: { fileId, name, type, kind: type.startsWith('image/') ? 'image' : 'document', size: body.length } } },
      { returnDocument: 'after' },
    );
    res.status(201).json({ ok: true, item });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/files/:fileId', (req, res, next) => {
  const file = req.item.files.find((f) => String(f.fileId) === req.params.fileId);
  if (!file) return fail(res, 404, 'File not found.');
  res.set({
    'Content-Type': file.type,
    'Content-Length': String(file.size),
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    'Cache-Control': 'private, no-store',
  });
  const stream = bucket().openDownloadStream(file.fileId);
  stream.on('error', next);
  stream.pipe(res);
});

router.delete('/:id/files/:fileId', async (req, res, next) => {
  try {
    const file = req.item.files.find((f) => String(f.fileId) === req.params.fileId);
    if (!file) return fail(res, 404, 'File not found.');
    const item = await VaultItem.findByIdAndUpdate(req.item._id, { $pull: { files: { fileId: file.fileId } } }, { returnDocument: 'after' });
    await removeFiles([file]);
    res.json({ ok: true, item });
  } catch (err) {
    next(err);
  }
});

export default router;
