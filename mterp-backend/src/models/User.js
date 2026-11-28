const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
  },
  email: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
  },
  password: {
    type: String,
    required: true,
    minlength: 6,
  },
  fullName: {
    type: String,
    required: true,
    trim: true,
  },
  role: {
    type: String,
    enum: [
      'worker', 'tukang', 'helper',
      'supervisor', 'site_manager', 'foreman',
      'device_admin', 'asset_admin', 'admin_project',
      'director', 'president_director', 'operational_director',
      'owner'
    ],
    default: 'worker',
  },
  position: {
    type: String,
    default: '',
  },
  nik: {
    type: String,
    trim: true,
    default: '',
  },
  department: {
    type: String,
    trim: true,
    default: 'Operasional Lapangan',
  },
  isVerified: {
    type: Boolean,
    default: false,
  },
  dailyRate: {
    type: Number,
    default: 0,
    min: 0,
  },
  otp: {
    code: String,
    expiresAt: Date,
    attempts: {
      type: Number,
      default: 0,
    },
  },
  phone: {
    type: String,
    trim: true,
  },
  address: {
    type: String,
    trim: true,
  },
  profileImage: String,
  paymentInfo: {
    bankAccount: { type: String, trim: true, default: '' },
    bankPlatform: { type: String, trim: true, default: '' },
    accountName: { type: String, trim: true, default: '' },
  },
  bpjsTk: {
    type: String,
    trim: true,
    default: '',
  },
  bpjsKesehatan: {
    type: String,
    trim: true,
    default: '',
  },
  employmentType: {
    type: String,
    enum: ['tetap', 'kontrak', 'harian_lepas', 'magang'],
    default: 'tetap',
  },
  contractStartDate: Date,
  contractEndDate: Date,
  emergencyContact: {
    name: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    relationship: { type: String, trim: true, default: '' },
  },
  education: {
    level: {
      type: String,
      enum: ['SD', 'SMP', 'SMA/SMK', 'D1', 'D2', 'D3', 'D4/S1', 'S2', 'S3', 'Lainnya', ''],
      default: '',
    },
    institution: { type: String, trim: true, default: '' },
    major: { type: String, trim: true, default: '' },
    graduationYear: { type: String, trim: true, default: '' },
    documentUrl: { type: String, default: '' },
    documentName: { type: String, default: '' },
    documentSize: { type: Number, default: 0 },
    uploadedAt: { type: Date },
  },
  competencies: [
    {
      name: { type: String, required: true, trim: true },
      issuer: { type: String, trim: true, default: '' },
      certificateNumber: { type: String, trim: true, default: '' },
      issueDate: { type: Date },
      expiryDate: { type: Date },
      documentUrl: { type: String, default: '' },
      documentName: { type: String, default: '' },
      documentSize: { type: Number, default: 0 },
      uploadedAt: { type: Date, default: Date.now },
    },
  ],
  twoFactorEnabled: {
    type: Boolean,
    default: false,
  },
  twoFactorSecretEnc: {
    type: String,
    select: false,
    default: null,
  },
  twoFactorPendingSecretEnc: {
    type: String,
    select: false,
    default: null,
  },
  twoFactorBackupCodes: {
    type: [String],
    select: false,
    default: [],
  },
  stepUpFailedAttempts: {
    type: Number,
    select: false,
    default: 0,
  },
  stepUpLockedUntil: {
    type: Date,
    select: false,
    default: null,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

// Hash password before saving
userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  next();
});

// Compare password method
userSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

// Remove sensitive fields when converting to JSON
userSchema.methods.toJSON = function () {
  const user = this.toObject();
  delete user.password;
  delete user.otp;
  delete user.twoFactorSecretEnc;
  delete user.twoFactorPendingSecretEnc;
  delete user.twoFactorBackupCodes;
  delete user.stepUpFailedAttempts;
  delete user.stepUpLockedUntil;
  return user;
};

// Indexes for common queries (Auth, Users list, Role queries)
userSchema.index({ role: 1 });
userSchema.index({ isVerified: 1 });
userSchema.index({ isVerified: 1, role: 1, fullName: 1 });
userSchema.index({ createdAt: -1 });

module.exports = mongoose.model('User', userSchema);
