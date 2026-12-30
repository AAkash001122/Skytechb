import mongoose from 'mongoose';

export const STYLES = ['general', 'diwali', 'holi', 'newyear', 'eid', 'christmas', 'national'];

// A popup shown to website visitors, for festivals and news.
const announcementSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 80 },
    message: { type: String, required: true, trim: true, maxlength: 400 },
    style: { type: String, enum: STYLES, default: 'general' },
    delaySeconds: { type: Number, min: 1, max: 60, default: 5 },
    enabled: { type: Boolean, default: true },
    startsOn: { type: String, default: '' }, // YYYY-MM-DD in India time; empty means no limit
    endsOn: { type: String, default: '' },
    buttonLabel: { type: String, trim: true, maxlength: 30, default: '' },
    buttonUrl: { type: String, trim: true, maxlength: 300, default: '' },
  },
  { timestamps: true },
);

export default mongoose.model('Announcement', announcementSchema);
