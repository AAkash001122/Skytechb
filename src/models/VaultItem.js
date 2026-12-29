import mongoose from 'mongoose';

// A private note of the admin, with its attached files. The file bytes are in GridFS (bucket "vault").
const fileSchema = new mongoose.Schema(
  {
    fileId: { type: mongoose.Schema.Types.ObjectId, required: true },
    name: { type: String, required: true, maxlength: 120 },
    type: { type: String, required: true },
    kind: { type: String, enum: ['image', 'document'], required: true },
    size: { type: Number, required: true },
  },
  { _id: false, timestamps: { createdAt: true, updatedAt: false } },
);

const vaultItemSchema = new mongoose.Schema(
  {
    title: { type: String, trim: true, maxlength: 150, default: '' },
    note: { type: String, maxlength: 20000, default: '' },
    pinned: { type: Boolean, default: false },
    files: [fileSchema],
  },
  { timestamps: true },
);

export default mongoose.model('VaultItem', vaultItemSchema);
