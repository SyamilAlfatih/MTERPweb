const mongoose = require('mongoose');

const burndownPointSchema = new mongoose.Schema({
  date: {
    type: Date,
    required: true,
  },
  remainingPoints: {
    type: Number,
    required: true,
    min: 0,
  },
  completedPoints: {
    type: Number,
    required: true,
    min: 0,
  },
  totalScopePoints: {
    type: Number,
    required: true,
    min: 0,
  },
}, { _id: false });

const sprintSchema = new mongoose.Schema({
  spaceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'TaskSpace',
    required: true,
    index: true,
  },
  name: {
    type: String,
    required: true,
    trim: true,
  },
  goal: {
    type: String,
    trim: true,
    default: '',
  },
  status: {
    type: String,
    enum: ['planned', 'active', 'completed'],
    default: 'planned',
    index: true,
  },
  startDate: Date,
  endDate: Date,
  startedAt: Date,
  completedAt: Date,
  committedPoints: {
    type: Number,
    default: 0,
  },
  completedPoints: {
    type: Number,
    default: 0,
  },
  burndownSnapshots: {
    type: [burndownPointSchema],
    default: [],
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  },
}, { timestamps: true });

sprintSchema.index({ spaceId: 1, status: 1 });

module.exports = mongoose.model('Sprint', sprintSchema);
