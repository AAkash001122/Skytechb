import mongoose from 'mongoose';

export const PALETTES = ['default', 'ocean', 'gold', 'teal'];

// A single document: the colour theme every visitor sees.
const siteThemeSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'site', unique: true },
    palette: { type: String, enum: PALETTES, default: 'default' },
  },
  { timestamps: true },
);

export default mongoose.model('SiteTheme', siteThemeSchema);
