/**
 * Idempotent migration: backfill existing Task records into TaskSpaces with
 * issueKey, columnId, boardOrder, and synced assignees[].
 *
 * Usage: node src/scripts/migrateTasksToSpaces.js
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });
const mongoose = require('mongoose');
const { Task } = require('../models');
const {
  LEGACY_STATUS_TO_CATEGORY,
  getOrCreateSpace,
  generateIssueKey,
  getColumnByCategory,
} = require('../utils/taskSpaceHelper');

async function migrate() {
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/mterp';
  await mongoose.connect(uri);
  console.log('Connected to MongoDB:', mongoose.connection.name);

  const tasks = await Task.find({}).sort({ createdAt: 1 });
  let updated = 0;

  for (let i = 0; i < tasks.length; i += 1) {
    const task = tasks[i];
    let dirty = false;

    if (!task.spaceId) {
      const space = await getOrCreateSpace({
        scope: task.scope || 'project',
        projectId: task.projectId,
        department: task.department,
        userId: task.assignedBy,
      });
      if (space) {
        task.spaceId = space._id;
        dirty = true;
      }
    }

    const space = task.spaceId
      ? await mongoose.model('TaskSpace').findById(task.spaceId)
      : null;

    if (!task.issueKey && space) {
      task.issueKey = await generateIssueKey(space._id);
      dirty = true;
    }

    if (!task.columnId && space) {
      const cat = LEGACY_STATUS_TO_CATEGORY[task.status] || 'todo';
      const col = getColumnByCategory(space, cat) || space.columns[0];
      if (col) {
        task.columnId = col._id;
        dirty = true;
      }
    }

    if ((!task.assignees || task.assignees.length === 0) && task.assignedTo) {
      task.assignees = [task.assignedTo];
      dirty = true;
    }

    if (typeof task.boardOrder !== 'number') {
      task.boardOrder = i;
      dirty = true;
    }

    if (dirty) {
      await task.save();
      updated += 1;
    }
  }

  console.log(`Migration complete. Checked ${tasks.length} tasks, updated ${updated}.`);
  await mongoose.disconnect();
}

migrate().catch(err => {
  console.error('Migration failed:', err);
  process.exit(1);
});
