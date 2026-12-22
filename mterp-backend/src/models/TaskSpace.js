const mongoose = require('mongoose');

const columnSchema = new mongoose.Schema({
  key: {
    type: String,
    required: true,
    trim: true,
  },
  name: {
    type: String,
    required: true,
    trim: true,
  },
  category: {
    type: String,
    enum: ['backlog', 'todo', 'in_progress', 'review', 'done', 'cancelled'],
    required: true,
  },
  color: {
    type: String,
    default: '#64748b',
  },
  order: {
    type: Number,
    required: true,
    default: 0,
  },
  wipLimit: {
    type: Number,
    min: 0,
    default: 0,
  },
}, { _id: true });

const labelSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
  },
  color: {
    type: String,
    default: '#3b82f6',
  },
}, { _id: true });

const taskSpaceSchema = new mongoose.Schema({
  scope: {
    type: String,
    enum: ['project', 'office', 'global'],
    required: true,
    index: true,
  },
  projectId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Project',
    index: true,
    sparse: true,
  },
  department: {
    type: String,
    trim: true,
    index: true,
    sparse: true,
  },
  name: {
    type: String,
    required: true,
    trim: true,
  },
  keyPrefix: {
    type: String,
    required: true,
    uppercase: true,
    trim: true,
  },
  nextIssueSeq: {
    type: Number,
    default: 1,
  },
  columns: {
    type: [columnSchema],
    default: [],
  },
  labels: {
    type: [labelSchema],
    default: [],
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  },
}, { timestamps: true });

taskSpaceSchema.index(
  { scope: 1, projectId: 1 },
  { unique: true, partialFilterExpression: { scope: 'project' } }
);
taskSpaceSchema.index(
  { scope: 1, department: 1 },
  { unique: true, partialFilterExpression: { scope: 'office' } }
);

module.exports = mongoose.model('TaskSpace', taskSpaceSchema);
