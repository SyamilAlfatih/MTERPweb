const mongoose = require('mongoose');

const taskCommentSchema = new mongoose.Schema({
  taskId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Task',
    required: true,
    index: true,
  },
  author: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  body: {
    type: String,
    required: true,
    trim: true,
    maxlength: 4000,
  },
  editedAt: Date,
}, { timestamps: true });

module.exports = mongoose.model('TaskComment', taskCommentSchema);
