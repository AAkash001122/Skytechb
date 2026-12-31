import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import mongoose from 'mongoose';
import contactRouter from './routes/contact.js';
import authRouter from './routes/auth.js';
import adminRouter from './routes/admin.js';
import { adminAudioRouter, publicAudioRouter } from './routes/audio.js';
import { requireAdmin } from './middleware/auth.js';
import activityRouter from './routes/activity.js';
import adminActivityRouter from './routes/adminActivity.js';
import githubRouter from './routes/github.js';
import workMailRouter from './routes/workMail.js';
import { publicReportRouter, adminReportRouter } from './routes/report.js';
import vaultRouter from './routes/vault.js';
import showcaseRouter from './routes/showcase.js';
import { publicAnnouncementRouter, adminAnnouncementRouter } from './routes/announcement.js';
import { publicThemeRouter, adminThemeRouter } from './routes/theme.js';

const { PORT = 5000, MONGODB_URI, JWT_SECRET, CORS_ORIGIN = 'http://localhost:5173' } = process.env;

// Browsers send the origin without a trailing slash, so tolerate a pasted "https://site.vercel.app/" and stray spaces/empty entries.
// The live website is always allowed, so a missing CORS_ORIGIN setting on the host cannot lock it out.
const SITE_ORIGIN = 'https://skytechf-uwsw.vercel.app';
const allowedOrigins = [...new Set([SITE_ORIGIN, ...CORS_ORIGIN.split(',')])].map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean);

const app = express();
// Behind a hosting proxy (Render, Railway, Nginx) set TRUST_PROXY=1 so rate limits apply per visitor, not to the proxy.
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY));
app.use(helmet());
app.use(cors({ origin: allowedOrigins, methods: ['GET', 'HEAD', 'POST', 'PATCH', 'PUT', 'DELETE'] }));
// Before the small JSON parser below: notes are longer than it allows, and uploads are raw files.
app.use('/api/admin/vault', requireAdmin, vaultRouter);
app.use(express.json({ limit: '20kb' }));

app.get('/api/health', (_req, res) => res.json({ ok: true, commit: process.env.RENDER_GIT_COMMIT?.slice(0, 7) }));
app.use('/api/contact', contactRouter);
app.use('/api/showcase', showcaseRouter);
app.use('/api/report', publicReportRouter);
app.use('/api/activity', activityRouter);
app.use('/api/auth', authRouter);
app.use('/api/settings/audio', publicAudioRouter);
app.use('/api/settings/theme', publicThemeRouter);
app.use('/api/admin/audio', requireAdmin, adminAudioRouter); // before adminRouter so the raw-body upload parser is used
app.use('/api/admin/activity', requireAdmin, adminActivityRouter);
app.use('/api/admin/theme', requireAdmin, adminThemeRouter);
app.use('/api/admin/reports', requireAdmin, adminReportRouter);
app.use('/api/admin/github', requireAdmin, githubRouter);
app.use('/api/admin/work-mail', requireAdmin, workMailRouter);
app.use('/api/settings/announcement', publicAnnouncementRouter);
app.use('/api/admin/announcements', requireAdmin, adminAnnouncementRouter);
app.use('/api/admin', adminRouter);

app.use((_req, res) => res.status(404).json({ ok: false, message: 'Not found' }));
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err.type === 'entity.too.large') return res.status(413).json({ ok: false, message: 'That file is too large.' });
  console.error(err);
  res.status(500).json({ ok: false, message: 'Something went wrong. Please try again.' });
});

async function start() {
  if (!MONGODB_URI) throw new Error('MONGODB_URI is not set. Copy .env.example to .env.');
  if (!JWT_SECRET || JWT_SECRET.length < 32) throw new Error('JWT_SECRET must be a random string of at least 32 characters.');
  await mongoose.connect(MONGODB_URI);
  console.log(`CORS: allowing ${allowedOrigins.join(', ') || '(none)'}`);
  if (process.env.NODE_ENV === 'production' && !allowedOrigins.some((o) => o.startsWith('https://'))) {
    console.warn('CORS_ORIGIN has no https:// origin. Your deployed frontend will be blocked by the browser. Set CORS_ORIGIN to its URL.');
  }
  app.listen(PORT, () => console.log(`SkyTech API listening on :${PORT}`));
}

start().catch((err) => {
  console.error(`Startup failed: ${err.message}`);
  process.exit(1);
});
