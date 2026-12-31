import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: 150 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['user', 'admin'], default: 'user', required: true },
    // Only the SHA-256 hash of the reset token is stored; the raw token exists only in the emailed link.
    resetTokenHash: { type: String, select: false },
    resetTokenExpires: { type: Date, select: false },
    passwordChangedAt: { type: Date }, // tokens issued before this are refused
  },
  { timestamps: true }
);

// Whatever changes the password (change, reset, script), older sessions stop working.
userSchema.pre('save', function markPasswordChange() {
  if (!this.isNew && this.isModified('passwordHash')) this.passwordChangedAt = new Date();
});

export default mongoose.model('User', userSchema);
