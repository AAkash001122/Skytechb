import mongoose from 'mongoose';

// Errors from visitors' browsers, so a problem on a phone can be seen in the admin panel. No IP address or identity is stored.
const clientReportSchema = new mongoose.Schema({
  kind: { type: String, enum: ['error', 'crash', 'reload'], required: true },
  message: { type: String, required: true, maxlength: 300 },
  path: { type: String, maxlength: 120 },
  device: { type: String, maxlength: 200 },
  screen: { type: String, maxlength: 20 },
  createdAt: { type: Date, default: Date.now, expires: 14 * 24 * 60 * 60 }, // deleted after 14 days
});

export default mongoose.model('ClientReport', clientReportSchema);
