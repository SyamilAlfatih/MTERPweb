const mongoose = require('mongoose');

// GeoJSON Point Schema (standard [longitude, latitude] coordinates)
const pointSchema = new mongoose.Schema({
  type: {
    type: String,
    enum: ['Point'],
    default: 'Point',
  },
  coordinates: {
    type: [Number], // [longitude, latitude]
    required: true,
  },
}, { _id: false });

const attendanceSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  date: {
    type: Date,
    required: true,
    index: true,
  },
  checkIn: {
    time: Date,
    photo: String,
    photoHash: { type: String, index: true },
    photoDHash: { type: String, index: true },
    location: {
      lat: Number,
      lng: Number,
    },
    geoPoint: pointSchema,
    distanceToOffice: Number, // distance in meters to office location
    geofenceStatus: {
      type: String,
      enum: ['in_radius', 'out_of_range', 'exempt_wfh', 'exempt_dinas'],
      default: 'in_radius',
    },
    isGroupPhoto: Boolean,
    watermarkNonce: String,
  },
  checkOut: {
    time: Date,
    photo: String,
    photoHash: { type: String, index: true },
    photoDHash: { type: String, index: true },
    location: {
      lat: Number,
      lng: Number,
    },
    geoPoint: pointSchema,
    distanceToOffice: Number,
    geofenceStatus: {
      type: String,
      enum: ['in_radius', 'out_of_range', 'exempt_wfh', 'exempt_dinas'],
      default: 'in_radius',
    },
    watermarkNonce: String,
  },
  wageType: {
    type: String,
    enum: ['daily', 'overtime_1.5', 'overtime_2', 'overtime'],
    default: 'daily',
  },
  wageMultiplier: {
    type: Number,
    default: 1,
  },
  dailyRate: {
    type: Number,
    default: 0,
  },
  hourlyRate: {
    type: Number,
    default: 0,
  },
  overtimeHours: {
    type: Number,
    default: 0,
  },
  overtimePay: {
    type: Number,
    default: 0,
  },
  paymentStatus: {
    type: String,
    enum: ['Unpaid', 'Paid'],
    default: 'Unpaid',
  },
  paidAt: Date,
  projectId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Project',
  },
  overtimeProjectId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Project',
  },
  sessionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'AttendanceSession',
  },
  spklId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'SPKL',
    default: null,
  },
  notes: String,
  workType: {
    type: String,
    enum: ['WFO', 'WFH', 'Dinas', 'Project'],
    default: 'Project',
  },
  officeLocation: {
    type: String,
    default: '',
  },
  workSummary: {
    type: String,
    default: '',
  },
  category: {
    type: String,
    enum: ['site', 'office'],
    default: 'site',
  },
  status: {
    type: String,
    enum: ['Present', 'Absent', 'Late', 'Half-day', 'Permit'],
    default: 'Present',
  },
  permit: {
    reason: String,
    evidence: String,
    permitType: {
      type: String,
      default: 'Izin',
    },
    status: {
      type: String,
      enum: ['Pending', 'Approved', 'Rejected'],
      default: 'Pending',
    }
  },
  // Provenance & trust classification
  entrySource: {
    type: String,
    enum: ['self_camera', 'group_session', 'manual_override', 'overtime_only', 'permit'],
    default: 'self_camera',
    index: true,
  },
  trustStatus: {
    type: String,
    enum: ['verified_camera', 'verified_session', 'incomplete_checkout', 'manual_override', 'overtime_only', 'permit'],
    default: 'verified_camera',
    index: true,
  },
  manualAdjustment: {
    adjustedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    adjustedByName: String,
    adjustedByRole: String,
    adjustedAt: Date,
    reason: String,
    authMethod: String,
    previousStatus: String,
  },
  forgotCheckoutClaim: {
    status: {
      type: String,
      enum: ['None', 'Pending', 'Approved', 'Rejected'],
      default: 'None',
    },
    requestedCheckOutTime: Date,
    workSummary: String,
    reason: String,
    requestedAt: Date,
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    reviewedByName: String,
    reviewedByRole: String,
    reviewedAt: Date,
    reviewNotes: String,
    authMethod: String,
  },
  checkoutReminderSentAt: Date,
  // Invalidation audit trail (supervisor correcting accidental check-ins)
  invalidatedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  },
  invalidatedAt: Date,
  invalidatedReason: String,
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

// Compound index for user + date uniqueness
attendanceSchema.index({ userId: 1, date: 1 }, { unique: true });
// Compound index for sorting
attendanceSchema.index({ userId: 1, date: -1 });
// Spatial 2dsphere index for GeoJSON proximity & geofencing queries
attendanceSchema.index({ 'checkIn.geoPoint': '2dsphere' }, { sparse: true });
// Compound indexes for dashboard and payroll lookups
attendanceSchema.index({ date: 1, projectId: 1 });
attendanceSchema.index({ projectId: 1, date: -1 });
attendanceSchema.index({ paymentStatus: 1, projectId: 1 });
attendanceSchema.index({ status: 1, date: 1 });

module.exports = mongoose.model('Attendance', attendanceSchema);
