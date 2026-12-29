import mongoose from 'mongoose';

const RETENTION_DAYS = 90;

// One document per visit (session). It holds the visitor's IP address and device, which are personal data:
// only admins can read them and every visit is deleted after RETENTION_DAYS.
const visitSchema = new mongoose.Schema({
  sessionId: { type: String, required: true, unique: true },
  visitorId: { type: String, required: true, index: true },
  firstVisit: { type: Boolean, default: false },
  startedAt: { type: Date, default: Date.now, index: true },
  lastSeen: { type: Date, default: Date.now, expires: RETENTION_DAYS * 24 * 60 * 60 },
  ip: { type: String, default: '' },
  deviceName: { type: String, default: '' },
  source: { type: String, default: 'Direct' },
  device: { type: String, default: 'Desktop' },
  browser: { type: String, default: 'Other' },
  os: { type: String, default: 'Other' },
  timezone: { type: String, default: '' },
  screen: { type: String, default: '' },
  language: { type: String, default: '' },
  // seconds = time the page was actually visible; scroll = how far down it was seen (percent)
  pages: { type: [{ _id: false, vid: String, path: String, at: Date, seconds: Number, scroll: Number }], default: [] },
  actions: { type: [{ _id: false, name: String, at: Date }], default: [] },
});

export default mongoose.model('Visit', visitSchema);
