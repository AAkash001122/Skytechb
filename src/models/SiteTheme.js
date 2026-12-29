import mongoose from 'mongoose';

export const PALETTES = ['default', 'ocean', 'gold', 'teal'];

export const CURSORS = ['default', 'ring', 'glow', 'comet', 'target'];

// A single document: the colour theme and mouse cursor every visitor sees.
const siteThemeSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'site', unique: true },
    palette: { type: String, enum: PALETTES, default: 'default' },
    cursor: { type: String, enum: CURSORS, default: 'default' },
  },
  { timestamps: true },
);

export default mongoose.model('SiteTheme', siteThemeSchema);
