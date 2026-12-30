import mongoose from 'mongoose';

export const PALETTES = ['default', 'ocean', 'gold', 'teal'];

export const CURSORS = ['default', 'ring', 'glow', 'comet', 'target', 'name'];

// A single document: the colour theme and mouse cursor every visitor sees.
const siteThemeSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'site', unique: true },
    palette: { type: String, enum: PALETTES, default: 'default' },
    cursor: { type: String, enum: CURSORS, default: 'default' },
    cursorName: { type: String, trim: true, maxlength: 14, default: 'Kaash' }, // shown beside the 'name' cursor
    cursorTag: { type: String, trim: true, maxlength: 18, default: '03.10.22' }, // its second line; empty shows the live state and position
  },
  { timestamps: true },
);

export default mongoose.model('SiteTheme', siteThemeSchema);
