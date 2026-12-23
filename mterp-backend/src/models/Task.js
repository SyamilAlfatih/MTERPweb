const mongoose = require('mongoose');

const subtaskSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true,
  },
  isCompleted: {
    type: Boolean,
    default: false,
  },
  completedAt: Date,
}, { _id: true });

const completionEvidenceSchema = new mongoose.Schema({
  photoUrl: {
    type: String,
    required: true,
  },
  photos: [{
    type: String,
  }],
  notes: {
    type: String,
    trim: true,
    default: '',
  },
  submittedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  submittedAt: {
    type: Date,
    default: Date.now,
  },
}, { _id: false });

const attachmentSchema = new mongoose.Schema({
  url: {
    type: String,
    required: true,
  },
  filename: {
    type: String,
    required: true,
    trim: true,
  },
  mimeType: {
    type: String,
    default: 'application/octet-stream',
  },
  size: {
    type: Number,
    default: 0,
  },
  uploadedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  uploadedAt: {
    type: Date,
    default: Date.now,
  },
}, { _id: true });

const taskLabelSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
  },
  color: {
    type: String,
    default: '#3b82f6',
  },
}, { _id: false });

const taskSchema = new mongoose.Schema({

  title: {
    type: String,
    required: true,
    trim: true,
  },
  description: String,
  spaceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'TaskSpace',
    index: true,
  },
  issueKey: {
    type: String,
    trim: true,
    uppercase: true,
    unique: true,
    sparse: true,
  },
  columnId: {
    type: mongoose.Schema.Types.ObjectId,
    index: true,
  },
  boardOrder: {
    type: Number,
    default: 0,
  },
  scope: {
    type: String,
    enum: ['project', 'office'],
    default: 'project',
    index: true,
  },
  department: {
    type: String,
    enum: [
      'General',
      'Management',
      'Finance & Accounting',
      'HRD & GA',
      'Procurement & SCM',
      'Engineering & Design',
      'Legal & Compliance',
      'IT & Infrastructure'
    ],
    default: 'General',
    index: true,
  },
  officeLocation: {
    type: String,
    default: 'Head Office PT Mega Tama Enerco',
  },
  projectId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Project',
    required: function() {
      return this.scope === 'project';
    },
    index: true,
  },
  assignedTo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    index: true,
  },
  assignees: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  }],
  assignedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  },
  workItemId: String,
  status: {
    type: String,
    enum: ['pending', 'in_progress', 'completed', 'cancelled'],
    default: 'pending',
    index: true,
  },
  priority: {
    type: String,
    enum: ['low', 'normal', 'high', 'urgent'],
    default: 'normal',
    index: true,
  },
  storyPoints: {
    type: Number,
    min: 0,
    default: 0,
  },
  sprintId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Sprint',
    default: null,
    index: true,
  },
  labels: {
    type: [taskLabelSchema],
    default: [],
  },
  attachments: {
    type: [attachmentSchema],
    default: [],
  },
  commentCount: {
    type: Number,
    default: 0,
  },
  parentTaskId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Task',
    default: null,
    index: true,
  },
  childTaskCount: {
    type: Number,
    default: 0,
    min: 0,
  },
  childTaskDoneCount: {
    type: Number,
    default: 0,
    min: 0,
  },
  progress: {
    type: Number,
    min: 0,
    max: 100,
    default: 0,
  },
  subtasks: [subtaskSchema],
  startDate: Date,
  dueDate: Date,
  completedAt: Date,
  completionEvidence: completionEvidenceSchema,
  notes: String,
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

taskSchema.pre('save', function(next) {
  this.updatedAt = new Date();
  // Keep assignedTo and assignees synced for backward compatibility
  if (Array.isArray(this.assignees) && this.assignees.length > 0) {
    const first = this.assignees[0];
    if (!this.assignedTo || this.assignedTo.toString() !== first.toString()) {
      this.assignedTo = first;
    }
  } else if (this.assignedTo && (!this.assignees || this.assignees.length === 0)) {
    this.assignees = [this.assignedTo];
  }
  if (this.status === 'completed' && !this.completedAt) {
    this.completedAt = new Date();
  }
  next();
});

taskSchema.pre('findOneAndUpdate', function(next) {
  this.set({ updatedAt: new Date() });
  next();
});

// Indexes for querying tasks efficiently across office and project workflows
taskSchema.index({ scope: 1, status: 1, dueDate: 1 });
taskSchema.index({ assignedTo: 1, status: 1, dueDate: 1 });
taskSchema.index({ assignees: 1, status: 1 });
taskSchema.index({ projectId: 1, status: 1 });
taskSchema.index({ department: 1, status: 1 });
taskSchema.index({ spaceId: 1, columnId: 1, boardOrder: 1 });
taskSchema.index({ spaceId: 1, sprintId: 1, boardOrder: 1 });
taskSchema.index({ parentTaskId: 1, boardOrder: 1, createdAt: 1 });

module.exports = mongoose.model('Task', taskSchema);
