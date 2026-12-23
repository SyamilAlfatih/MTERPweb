const { TaskSpace, Sprint, Task, TaskActivity, Project } = require('../models');
const { nowWIB } = require('./date');

const CATEGORY_TO_LEGACY_STATUS = {
  backlog: 'pending',
  todo: 'pending',
  in_progress: 'in_progress',
  review: 'in_progress',
  done: 'completed',
  cancelled: 'cancelled',
};

const LEGACY_STATUS_TO_CATEGORY = {
  pending: 'todo',
  in_progress: 'in_progress',
  completed: 'done',
  cancelled: 'cancelled',
};

const DEFAULT_COLUMNS = [
  { key: 'backlog', name: 'Backlog', category: 'backlog', color: '#94a3b8', order: 0, wipLimit: 0 },
  { key: 'todo', name: 'To Do', category: 'todo', color: '#64748b', order: 1, wipLimit: 0 },
  { key: 'in_progress', name: 'In Progress', category: 'in_progress', color: '#f59e0b', order: 2, wipLimit: 0 },
  { key: 'in_review', name: 'In Review', category: 'review', color: '#3b82f6', order: 3, wipLimit: 0 },
  { key: 'done', name: 'Done', category: 'done', color: '#10b981', order: 4, wipLimit: 0 },
  { key: 'cancelled', name: 'Cancelled', category: 'cancelled', color: '#94a3b8', order: 5, wipLimit: 0 },
];

const DEFAULT_LABELS = [
  { name: 'Urgent', color: '#ef4444' },
  { name: 'Lapangan', color: '#f59e0b' },
  { name: 'SOP', color: '#3b82f6' },
  { name: 'QC', color: '#10b981' },
  { name: 'Admin', color: '#8b5cf6' },
];

function slugifyPrefix(raw, fallback = 'TSK') {
  const letters = String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (letters.length === 0) return fallback;
  if (letters.length === 1) return letters[0].slice(0, 4);
  return letters.map(w => w[0]).join('').slice(0, 4);
}

async function getUniquePrefix(basePrefix) {
  const clean = (basePrefix || 'TSK').toUpperCase().slice(0, 5);
  let candidate = clean;
  let counter = 1;
  while (await TaskSpace.exists({ keyPrefix: candidate })) {
    candidate = `${clean}${counter}`;
    counter += 1;
  }
  return candidate;
}

async function getOrCreateSpace({ scope = 'project', projectId, department, userId }) {
  const resolvedScope = scope === 'office' ? 'office' : 'project';

  if (resolvedScope === 'project' && projectId) {
    let space = await TaskSpace.findOne({ scope: 'project', projectId });
    if (space) return space;

    const project = await Project.findById(projectId).select('nama').lean();
    const name = project?.nama || 'Project Space';
    const keyPrefix = await getUniquePrefix(slugifyPrefix(name, 'PRJ'));

    try {
      space = await TaskSpace.create({
        scope: 'project',
        projectId,
        name,
        keyPrefix,
        nextIssueSeq: 1,
        columns: DEFAULT_COLUMNS,
        labels: DEFAULT_LABELS,
        createdBy: userId || undefined,
      });
      return space;
    } catch (err) {
      if (err.code === 11000) {
        return TaskSpace.findOne({ scope: 'project', projectId });
      }
      throw err;
    }
  }

  const dept = department || 'General';
  let space = await TaskSpace.findOne({ scope: 'office', department: dept });
  if (space) return space;

  const keyPrefix = await getUniquePrefix(slugifyPrefix(dept, 'OFF'));
  try {
    space = await TaskSpace.create({
      scope: 'office',
      department: dept,
      name: `Kantor: ${dept}`,
      keyPrefix,
      nextIssueSeq: 1,
      columns: DEFAULT_COLUMNS,
      labels: DEFAULT_LABELS,
      createdBy: userId || undefined,
    });
    return space;
  } catch (err) {
    if (err.code === 11000) {
      return TaskSpace.findOne({ scope: 'office', department: dept });
    }
    throw err;
  }
}

async function generateIssueKey(spaceId) {
  const updated = await TaskSpace.findByIdAndUpdate(
    spaceId,
    { $inc: { nextIssueSeq: 1 } },
    { new: false }
  );
  if (!updated) return undefined;
  const seq = updated.nextIssueSeq || 1;
  return `${updated.keyPrefix}-${seq}`;
}

function resolveColumn(space, target) {
  if (!space || !Array.isArray(space.columns) || space.columns.length === 0) return null;
  if (!target) {
    return space.columns.find(c => c.category === 'todo') || space.columns[0];
  }
  const targetStr = String(target);
  return (
    space.columns.find(c => String(c._id) === targetStr) ||
    space.columns.find(c => c.key === targetStr) ||
    space.columns.find(c => c.category === targetStr) ||
    null
  );
}

function getColumnByCategory(space, category) {
  if (!space || !Array.isArray(space.columns)) return null;
  return (
    space.columns
      .filter(c => c.category === category)
      .sort((a, b) => a.order - b.order)[0] || null
  );
}

async function logTaskActivity({ taskId, actor, action, field, fromValue, toValue, summary }) {
  try {
    if (!taskId || !actor || !summary) return;
    await TaskActivity.create({
      taskId,
      actor,
      action,
      field,
      fromValue,
      toValue,
      summary,
    });
  } catch (err) {
    console.error('logTaskActivity error:', err.message);
  }
}

function getWIBDayStart(date = nowWIB()) {
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

async function computeSprintMetrics(sprintId) {
  const sprint = await Sprint.findById(sprintId).lean();
  if (!sprint) return null;

  const space = await TaskSpace.findById(sprint.spaceId).select('columns').lean();
  const doneColIds = new Set(
    (space?.columns || []).filter(c => c.category === 'done').map(c => String(c._id))
  );
  const cancelledColIds = new Set(
    (space?.columns || []).filter(c => c.category === 'cancelled').map(c => String(c._id))
  );

  const tasks = await Task.find({
    sprintId,
    $or: [{ parentTaskId: null }, { parentTaskId: { $exists: false } }],
  }).select('storyPoints status columnId').lean();

  let totalScopePoints = 0;
  let completedPoints = 0;
  let taskCount = 0;
  let doneCount = 0;

  for (const t of tasks) {
    const colId = t.columnId ? String(t.columnId) : null;
    const isCancelled = colId ? cancelledColIds.has(colId) : t.status === 'cancelled';
    if (isCancelled) continue;

    const pts = Number(t.storyPoints || 0);
    const isDone = colId ? doneColIds.has(colId) : t.status === 'completed';

    taskCount += 1;
    totalScopePoints += pts;
    if (isDone) {
      doneCount += 1;
      completedPoints += pts;
    }
  }

  return {
    totalScopePoints,
    completedPoints,
    remainingPoints: Math.max(0, totalScopePoints - completedPoints),
    taskCount,
    doneCount,
  };
}

async function recordSprintSnapshot(sprintId) {
  try {
    if (!sprintId) return null;
    const sprint = await Sprint.findById(sprintId);
    if (!sprint || sprint.status !== 'active') return null;

    const metrics = await computeSprintMetrics(sprintId);
    if (!metrics) return null;

    const today = getWIBDayStart();
    const todayMs = today.getTime();
    const existingIdx = sprint.burndownSnapshots.findIndex(
      p => getWIBDayStart(p.date).getTime() === todayMs
    );

    const point = {
      date: today,
      remainingPoints: metrics.remainingPoints,
      completedPoints: metrics.completedPoints,
      totalScopePoints: metrics.totalScopePoints,
    };

    if (existingIdx >= 0) {
      sprint.burndownSnapshots[existingIdx] = point;
    } else {
      sprint.burndownSnapshots.push(point);
    }
    sprint.completedPoints = metrics.completedPoints;
    await sprint.save();
    return metrics;
  } catch (err) {
    console.error('recordSprintSnapshot error:', err.message);
    return null;
  }
}

async function recomputeParentTaskStats(parentTaskId) {
  if (!parentTaskId) return null;
  const parent = await Task.findById(parentTaskId);
  if (!parent) return null;

  const [childTaskCount, childTaskDoneCount] = await Promise.all([
    Task.countDocuments({ parentTaskId }),
    Task.countDocuments({ parentTaskId, status: 'completed' }),
  ]);

  parent.childTaskCount = childTaskCount;
  parent.childTaskDoneCount = childTaskDoneCount;

  if (parent.status === 'completed') {
    parent.progress = 100;
  } else if (childTaskCount > 0) {
    parent.progress = Math.min(99, Math.round((childTaskDoneCount / childTaskCount) * 100));
  }

  await parent.save();
  return {
    childTaskCount,
    childTaskDoneCount,
    progress: parent.progress,
  };
}

module.exports = {
  CATEGORY_TO_LEGACY_STATUS,
  LEGACY_STATUS_TO_CATEGORY,
  DEFAULT_COLUMNS,
  DEFAULT_LABELS,
  getOrCreateSpace,
  generateIssueKey,
  resolveColumn,
  getColumnByCategory,
  logTaskActivity,
  computeSprintMetrics,
  recordSprintSnapshot,
  recomputeParentTaskStats,
  getWIBDayStart,
};
