const mongoose = require('mongoose');

const taskActivitySchema = new mongoose.Schema({
  taskId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Task',
    required: true,
    index: true,
  },
  actor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  action: {
    type: String,
    enum: [
      'created',
      'column_changed',
      'status_changed',
      'priority_changed',
      'assignees_changed',
      'due_date_changed',
      'story_points_changed',
      'sprint_changed',
      'labels_changed',
      'subtask_updated',
      'attachment_added',
      'attachment_removed',
      'comment_added',
      'completed_with_evidence',
      'child_task_added',
      'child_task_removed',
    ],
    required: true,
  },
  field: String,
  fromValue: mongoose.Schema.Types.Mixed,
  toValue: mongoose.Schema.Types.Mixed,
  summary: {
    type: String,
    required: true,
  },
}, { timestamps: { createdAt: true, updatedAt: false } });

taskActivitySchema.index({ taskId: 1, createdAt: -1 });

module.exports = mongoose.model('TaskActivity', taskActivitySchema);
