const express = require('express');
const path = require('path');
const { compressImage, deleteLocalFile } = require('../utils/imageProcessor');
const { Task, Project, User, TaskSpace, Sprint, TaskComment, TaskActivity } = require('../models');
const { auth, authorize } = require('../middleware/auth');
const upload = require('../middleware/upload');
const { parseWIBDate, nowWIB } = require('../utils/date');
const { notify } = require('../utils/notify');
const { escapeRegex } = require('../utils/regex');
const {
  CATEGORY_TO_LEGACY_STATUS,
  LEGACY_STATUS_TO_CATEGORY,
  getOrCreateSpace,
  generateIssueKey,
  resolveColumn,
  getColumnByCategory,
  logTaskActivity,
  recordSprintSnapshot,
  recomputeParentTaskStats,
} = require('../utils/taskSpaceHelper');

const requiresCompletionEvidence = (task) => !task.parentTaskId;

const router = express.Router();

const TASK_MANAGE_ROLES = [
  'owner',
  'president_director',
  'operational_director',
  'director',
  'site_manager',
  'supervisor',
  'admin_project',
  'asset_admin',
];

const isFieldWorkerRole = (role) => ['worker', 'tukang', 'helper'].includes(role);

function isUserAssigned(task, userId) {
  const idStr = String(userId);
  if (task.assignedTo && String(task.assignedTo._id || task.assignedTo) === idStr) return true;
  if (Array.isArray(task.assignees)) {
    return task.assignees.some(a => String(a._id || a) === idStr);
  }
  return false;
}

function normalizeAssigneeIds(body) {
  if (Array.isArray(body.assignees)) {
    return [...new Set(body.assignees.filter(Boolean).map(String))];
  }
  if (body.assignedTo) {
    return [String(body.assignedTo)];
  }
  return null;
}

const TASK_POPULATE = [
  { path: 'projectId', select: 'nama lokasi' },
  { path: 'spaceId', select: 'name keyPrefix scope department projectId columns labels' },
  { path: 'sprintId', select: 'name status startDate endDate' },
  { path: 'assignedTo', select: 'fullName role position phone' },
  { path: 'assignees', select: 'fullName role position phone' },
  { path: 'assignedBy', select: 'fullName' },
  { path: 'completionEvidence.submittedBy', select: 'fullName role' },
  { path: 'attachments.uploadedBy', select: 'fullName role' },
];

function populateTask(queryOrDoc) {
  return queryOrDoc.populate(TASK_POPULATE);
}

// GET /api/tasks - Get all tasks (filtered by role, space, sprint, column, scope, department, project, status, priority, label, dates, search)
router.get('/', auth, async (req, res) => {
  try {
    const {
      projectId,
      spaceId,
      sprintId,
      columnId,
      status,
      priority,
      label,
      assignedTo,
      scope,
      department,
      search,
      dueFrom,
      dueTo,
      parentTaskId,
      includeSubtasks,
    } = req.query;

    const query = {};
    const andConditions = [];

    if (parentTaskId) {
      query.parentTaskId = parentTaskId;
    } else if (includeSubtasks !== 'true') {
      andConditions.push({
        $or: [{ parentTaskId: null }, { parentTaskId: { $exists: false } }],
      });
    }

    if (scope && scope !== 'all') query.scope = scope;
    if (department && department !== 'all') query.department = department;
    if (projectId) query.projectId = projectId;
    if (spaceId && spaceId !== 'all') query.spaceId = spaceId;
    if (columnId && columnId !== 'all') query.columnId = columnId;
    if (status && status !== 'all') query.status = status;
    if (priority && priority !== 'all') query.priority = priority;
    if (label && label !== 'all') query['labels.name'] = label;

    if (sprintId === 'backlog') {
      andConditions.push({ $or: [{ sprintId: null }, { sprintId: { $exists: false } }] });
    } else if (sprintId && sprintId !== 'all') {
      query.sprintId = sprintId;
    }

    if (assignedTo && assignedTo !== 'all') {
      if (assignedTo === 'unassigned') {
        andConditions.push({
          $and: [
            { $or: [{ assignedTo: null }, { assignedTo: { $exists: false } }] },
            { $or: [{ assignees: { $exists: false } }, { assignees: { $size: 0 } }] },
          ],
        });
      } else {
        andConditions.push({
          $or: [{ assignedTo }, { assignees: assignedTo }],
        });
      }
    }

    if (dueFrom || dueTo) {
      query.dueDate = {};
      if (dueFrom) query.dueDate.$gte = parseWIBDate(dueFrom);
      if (dueTo) query.dueDate.$lte = parseWIBDate(dueTo);
    }

    if (search && search.trim()) {
      const regex = new RegExp(escapeRegex(search.trim()), 'i');
      andConditions.push({
        $or: [{ title: regex }, { description: regex }, { issueKey: regex }],
      });
    }

    if (isFieldWorkerRole(req.user.role)) {
      andConditions.push({
        $or: [{ assignedTo: req.user._id }, { assignees: req.user._id }],
      });
    }

    if (andConditions.length > 0) {
      query.$and = andConditions;
    }

    const tasks = await populateTask(
      Task.find(query).sort({ boardOrder: 1, dueDate: 1, createdAt: -1 })
    ).lean();

    res.json(tasks);
  } catch (error) {
    console.error('Get tasks error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// GET /api/tasks/stats - High-level summary statistics
router.get('/stats', auth, async (req, res) => {
  try {
    const matchQuery = {
      $or: [{ parentTaskId: null }, { parentTaskId: { $exists: false } }],
    };
    if (req.query.spaceId) matchQuery.spaceId = req.query.spaceId;
    if (isFieldWorkerRole(req.user.role)) {
      matchQuery.$and = [
        { $or: [{ assignedTo: req.user._id }, { assignees: req.user._id }] },
      ];
    }

    const now = nowWIB();
    const [stats] = await Task.aggregate([
      { $match: matchQuery },
      {
        $facet: {
          byStatus: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
          byScope: [{ $group: { _id: '$scope', count: { $sum: 1 } } }],
          overdue: [
            {
              $match: {
                status: { $in: ['pending', 'in_progress'] },
                dueDate: { $lt: now },
              },
            },
            { $count: 'count' },
          ],
          total: [{ $count: 'count' }],
          storyPoints: [
            {
              $group: {
                _id: '$status',
                points: { $sum: { $ifNull: ['$storyPoints', 0] } },
              },
            },
          ],
        },
      },
    ]);

    const statusMap = {};
    (stats.byStatus || []).forEach(s => { statusMap[s._id] = s.count; });
    const scopeMap = {};
    (stats.byScope || []).forEach(s => { scopeMap[s._id] = s.count; });
    const pointsMap = {};
    (stats.storyPoints || []).forEach(s => { pointsMap[s._id] = s.points; });

    res.json({
      total: stats.total?.[0]?.count || 0,
      pending: statusMap.pending || 0,
      in_progress: statusMap.in_progress || 0,
      completed: statusMap.completed || 0,
      cancelled: statusMap.cancelled || 0,
      overdue: stats.overdue?.[0]?.count || 0,
      office: scopeMap.office || 0,
      project: scopeMap.project || 0,
      points: {
        pending: pointsMap.pending || 0,
        in_progress: pointsMap.in_progress || 0,
        completed: pointsMap.completed || 0,
      },
    });
  } catch (error) {
    console.error('Get task stats error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// GET /api/tasks/my - Get current user's active tasks
router.get('/my', auth, async (req, res) => {
  try {
    const tasks = await Task.find({
      $or: [{ assignedTo: req.user._id }, { assignees: req.user._id }],
      status: { $in: ['pending', 'in_progress'] },
    })
      .populate('projectId', 'nama lokasi')
      .populate('spaceId', 'name keyPrefix scope department')
      .sort({ priority: -1, dueDate: 1 })
      .lean();

    res.json(tasks);
  } catch (error) {
    console.error('Get my tasks error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// GET /api/tasks/users/list - Get list of users for assignment
router.get('/users/list', auth, authorize(...TASK_MANAGE_ROLES), async (req, res) => {
  try {
    const users = await User.find({ isVerified: true })
      .select('_id fullName role username position phone')
      .sort({ fullName: 1 })
      .lean();

    res.json(users);
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// POST /api/tasks/bulk - Bulk update multiple tasks
router.post('/bulk', auth, authorize(...TASK_MANAGE_ROLES), async (req, res) => {
  try {
    const { taskIds, columnId, priority, sprintId, assignees, labels } = req.body;
    if (!Array.isArray(taskIds) || taskIds.length === 0) {
      return res.status(400).json({ msg: 'Pilih minimal satu tugas.' });
    }

    const tasks = await Task.find({ _id: { $in: taskIds } });
    const touchedSprints = new Set();
    const updated = [];
    const skipped = [];

    for (const task of tasks) {
      if (task.sprintId) touchedSprints.add(String(task.sprintId));

      if (columnId) {
        const space = task.spaceId ? await TaskSpace.findById(task.spaceId) : null;
        const targetCol = resolveColumn(space, columnId);
        if (targetCol) {
          if (targetCol.category === 'done' && requiresCompletionEvidence(task) && !task.completionEvidence?.photoUrl) {
            skipped.push({ taskId: task._id, issueKey: task.issueKey, reason: 'Bukti foto wajib untuk Done.' });
            continue;
          }
          task.columnId = targetCol._id;
          task.status = CATEGORY_TO_LEGACY_STATUS[targetCol.category];
          if (targetCol.category === 'done') {
            task.completedAt = nowWIB();
            task.progress = 100;
          }
        }
      }

      if (priority) task.priority = priority;
      if (sprintId !== undefined) {
        task.sprintId = sprintId === 'backlog' || !sprintId ? null : sprintId;
        if (task.sprintId) touchedSprints.add(String(task.sprintId));
      }
      if (Array.isArray(assignees)) {
        task.assignees = assignees;
        task.assignedTo = assignees[0] || undefined;
      }
      if (Array.isArray(labels)) {
        task.labels = labels;
      }

      await task.save();
      if (task.parentTaskId) {
        await recomputeParentTaskStats(task.parentTaskId);
      }
      updated.push(task._id);
    }

    await Promise.all([...touchedSprints].map(sid => recordSprintSnapshot(sid)));

    res.json({ updatedCount: updated.length, skipped });
  } catch (error) {
    console.error('Bulk update tasks error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// GET /api/tasks/:id - Get single task
router.get('/:id', auth, async (req, res) => {
  try {
    const task = await populateTask(Task.findById(req.params.id)).lean();
    if (!task) {
      return res.status(404).json({ msg: 'Task not found' });
    }

    if (isFieldWorkerRole(req.user.role)) {
      const createdById = (task.assignedBy?._id || task.assignedBy)?.toString();
      if (!isUserAssigned(task, req.user._id) && createdById !== String(req.user._id)) {
        return res.status(403).json({ msg: 'Not authorized to view this task' });
      }
    }

    res.json(task);
  } catch (error) {
    console.error('Get task error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// POST /api/tasks - Create task (office or project)
router.post('/', auth, authorize(...TASK_MANAGE_ROLES), async (req, res) => {
  try {
    const {
      title,
      description,
      scope = 'project',
      department,
      officeLocation,
      projectId,
      spaceId: suppliedSpaceId,
      columnId,
      boardOrder,
      assignedTo,
      assignees,
      priority,
      storyPoints,
      sprintId,
      labels,
      startDate,
      dueDate,
      workItemId,
      subtasks,
      progress,
    } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ msg: 'Title is required' });
    }

    let resolvedScope = scope === 'office' ? 'office' : 'project';
    let resolvedProjectId = projectId || undefined;
    let resolvedDepartment = resolvedScope === 'office' ? (department || 'General') : undefined;
    let space = null;

    if (suppliedSpaceId) {
      space = await TaskSpace.findById(suppliedSpaceId);
      if (space) {
        resolvedScope = space.scope === 'office' ? 'office' : 'project';
        if (space.projectId) resolvedProjectId = space.projectId;
        if (space.department) resolvedDepartment = space.department;
      }
    }

    if (resolvedScope === 'project') {
      if (!resolvedProjectId) {
        return res.status(400).json({ msg: 'Project ID is required for project tasks' });
      }
      const project = await Project.findById(resolvedProjectId).select('_id nama').lean();
      if (!project) {
        return res.status(404).json({ msg: 'Project not found' });
      }
    } else if (resolvedProjectId) {
      const project = await Project.findById(resolvedProjectId).select('_id').lean();
      if (!project) {
        return res.status(404).json({ msg: 'Referenced project not found' });
      }
    }

    if (!space) {
      space = await getOrCreateSpace({
        scope: resolvedScope,
        projectId: resolvedProjectId,
        department: resolvedDepartment,
        userId: req.user._id,
      });
    }

    const assigneeList = normalizeAssigneeIds({ assignedTo, assignees }) || [];
    if (assigneeList.length > 0) {
      const foundCount = await User.countDocuments({ _id: { $in: assigneeList } });
      if (foundCount !== assigneeList.length) {
        return res.status(404).json({ msg: 'One or more assigned users were not found' });
      }
    }

    const targetColumn = resolveColumn(space, columnId || 'todo');
    if (targetColumn && targetColumn.category === 'done') {
      return res.status(400).json({
        msg: 'Bukti penyelesaian tugas (foto/file) wajib diunggah untuk menandai tugas selesai.',
        code: 'EVIDENCE_REQUIRED',
      });
    }

    const issueKey = space ? await generateIssueKey(space._id) : undefined;
    let nextOrder = typeof boardOrder === 'number' ? boardOrder : undefined;
    if (nextOrder === undefined && space && targetColumn) {
      const last = await Task.findOne({ spaceId: space._id, columnId: targetColumn._id })
        .sort({ boardOrder: -1 })
        .select('boardOrder')
        .lean();
      nextOrder = last ? (last.boardOrder || 0) + 1 : 0;
    }

    const task = new Task({
      title: title.trim(),
      description,
      scope: resolvedScope,
      department: resolvedDepartment,
      officeLocation: officeLocation || (resolvedScope === 'office' ? 'Head Office PT Mega Tama Enerco' : undefined),
      projectId: resolvedProjectId,
      spaceId: space?._id,
      issueKey,
      columnId: targetColumn?._id,
      boardOrder: nextOrder ?? 0,
      status: targetColumn ? CATEGORY_TO_LEGACY_STATUS[targetColumn.category] : 'pending',
      assignedTo: assigneeList[0] || undefined,
      assignees: assigneeList,
      assignedBy: req.user._id,
      priority: priority || 'normal',
      storyPoints: Math.max(0, Number(storyPoints) || 0),
      sprintId: sprintId && sprintId !== 'backlog' ? sprintId : null,
      labels: Array.isArray(labels) ? labels : [],
      startDate: parseWIBDate(startDate) || undefined,
      dueDate: parseWIBDate(dueDate) || undefined,
      workItemId: workItemId || undefined,
      progress: typeof progress === 'number' ? Math.min(100, Math.max(0, progress)) : 0,
      subtasks: Array.isArray(subtasks) ? subtasks : [],
    });

    await task.save();

    await logTaskActivity({
      taskId: task._id,
      actor: req.user._id,
      action: 'created',
      summary: `${req.user.fullName || 'Pengguna'} membuat tugas ${task.issueKey || ''} "${task.title}".`,
    });

    if (task.sprintId) {
      recordSprintSnapshot(task.sprintId).catch(() => {});
    }

    await populateTask(task);
    res.status(201).json(task);

    // Notify all assignees (fire-and-forget)
    if (assigneeList.length > 0) {
      const locationLabel = task.scope === 'office'
        ? `Kantor (${task.department || 'Operasional'})`
        : (task.projectId?.nama || 'Proyek');
      for (const recipientId of assigneeList) {
        notify({
          recipient: recipientId,
          type: 'task_assigned',
          title: 'Task Assigned',
          message: `You have been assigned "${task.title}" at ${locationLabel}`,
          data: { taskId: task._id, projectId: task.projectId?._id, scope: task.scope },
        }).catch(console.error);
      }
    }
  } catch (error) {
    console.error('Create task error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// GET /api/tasks/:id/subtasks - List true child subtugas for a parent task
router.get('/:id/subtasks', auth, async (req, res) => {
  try {
    const parent = await Task.findById(req.params.id).select('assignedTo assignees assignedBy').lean();
    if (!parent) {
      return res.status(404).json({ msg: 'Tugas induk tidak ditemukan' });
    }

    const children = await populateTask(
      Task.find({ parentTaskId: req.params.id }).sort({ boardOrder: 1, createdAt: 1 })
    ).lean();

    if (isFieldWorkerRole(req.user.role)) {
      const assignedToParent = isUserAssigned(parent, req.user._id);
      if (assignedToParent) return res.json(children);
      return res.json(children.filter(c => isUserAssigned(c, req.user._id)));
    }

    res.json(children);
  } catch (error) {
    console.error('Get task subtasks error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// POST /api/tasks/:id/subtasks - Create a 1-level child subtugas under parent task
router.post('/:id/subtasks', auth, authorize(...TASK_MANAGE_ROLES), async (req, res) => {
  try {
    const parent = await Task.findById(req.params.id);
    if (!parent) {
      return res.status(404).json({ msg: 'Tugas induk tidak ditemukan' });
    }
    if (parent.parentTaskId) {
      return res.status(400).json({
        msg: 'Subtugas hanya mendukung 1 tingkat (tidak bisa membuat subtugas di dalam subtugas).',
        code: 'MAX_NESTING_EXCEEDED',
      });
    }

    const { title, description, assignedTo, assignees, priority, dueDate, storyPoints } = req.body;
    if (!title || !title.trim()) {
      return res.status(400).json({ msg: 'Judul subtugas wajib diisi.' });
    }

    const space = parent.spaceId
      ? await TaskSpace.findById(parent.spaceId)
      : await getOrCreateSpace({
          scope: parent.scope || 'project',
          projectId: parent.projectId,
          department: parent.department,
          userId: req.user._id,
        });

    const assigneeList = normalizeAssigneeIds({ assignedTo, assignees }) || [];
    const targetColumn = resolveColumn(space, 'todo');
    const issueKey = space ? await generateIssueKey(space._id) : undefined;
    const lastChild = await Task.findOne({ parentTaskId: parent._id })
      .sort({ boardOrder: -1 })
      .select('boardOrder')
      .lean();

    const subtask = new Task({
      title: title.trim(),
      description,
      parentTaskId: parent._id,
      scope: parent.scope,
      department: parent.department,
      officeLocation: parent.officeLocation,
      projectId: parent.projectId,
      spaceId: space?._id,
      issueKey,
      columnId: targetColumn?._id,
      boardOrder: lastChild ? (lastChild.boardOrder || 0) + 1 : 0,
      status: targetColumn ? CATEGORY_TO_LEGACY_STATUS[targetColumn.category] : 'pending',
      assignedTo: assigneeList[0] || undefined,
      assignees: assigneeList,
      assignedBy: req.user._id,
      priority: priority || parent.priority || 'normal',
      storyPoints: Math.max(0, Number(storyPoints) || 0),
      sprintId: null, // Child subtugas stay out of sprint totals to avoid double-counting
      dueDate: parseWIBDate(dueDate) || undefined,
    });

    await subtask.save();

    await logTaskActivity({
      taskId: parent._id,
      actor: req.user._id,
      action: 'child_task_added',
      summary: `Menambahkan subtugas ${subtask.issueKey || ''} "${subtask.title}".`,
    });
    await logTaskActivity({
      taskId: subtask._id,
      actor: req.user._id,
      action: 'created',
      summary: `${req.user.fullName || 'Pengguna'} membuat subtugas dari ${parent.issueKey || parent.title}.`,
    });

    const parentStats = await recomputeParentTaskStats(parent._id);
    await populateTask(subtask);
    res.status(201).json({ subtask, parentStats });
  } catch (error) {
    console.error('Create subtask error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// PUT /api/tasks/:id/move - Fast drag-and-drop move between columns and sprints
router.put('/:id/move', auth, async (req, res) => {
  try {
    const { columnId, boardOrder, sprintId } = req.body;
    const task = await Task.findById(req.params.id);
    if (!task) {
      return res.status(404).json({ msg: 'Task not found' });
    }

    if (isFieldWorkerRole(req.user.role) && !isUserAssigned(task, req.user._id)) {
      return res.status(403).json({ msg: 'Not authorized' });
    }

    const space = task.spaceId
      ? await TaskSpace.findById(task.spaceId)
      : await getOrCreateSpace({
          scope: task.scope || 'project',
          projectId: task.projectId,
          department: task.department,
          userId: req.user._id,
        });

    if (!task.spaceId && space) {
      task.spaceId = space._id;
    }

    const oldColumn = space ? space.columns.find(c => String(c._id) === String(task.columnId)) : null;
    const oldSprintId = task.sprintId ? String(task.sprintId) : null;

    if (columnId) {
      const targetCol = resolveColumn(space, columnId);
      if (!targetCol) {
        return res.status(400).json({ msg: 'Kolom tujuan tidak ditemukan.' });
      }

      if (targetCol.category === 'done' && requiresCompletionEvidence(task) && !task.completionEvidence?.photoUrl) {
        return res.status(400).json({
          msg: 'Bukti penyelesaian tugas (foto/file) wajib diunggah untuk menandai tugas selesai.',
          code: 'EVIDENCE_REQUIRED',
        });
      }

      const prevColId = task.columnId ? String(task.columnId) : null;
      task.columnId = targetCol._id;
      task.status = CATEGORY_TO_LEGACY_STATUS[targetCol.category];

      if (targetCol.category === 'done') {
        task.completedAt = nowWIB();
        task.progress = 100;
      } else if (targetCol.category === 'in_progress' && task.progress === 0) {
        task.progress = 25;
      }

      if (prevColId !== String(targetCol._id)) {
        await logTaskActivity({
          taskId: task._id,
          actor: req.user._id,
          action: 'column_changed',
          field: 'columnId',
          fromValue: oldColumn?.name || prevColId,
          toValue: targetCol.name,
          summary: `Memindahkan tugas dari "${oldColumn?.name || '-'}" ke "${targetCol.name}".`,
        });
      }
    }

    if (typeof boardOrder === 'number') {
      task.boardOrder = boardOrder;
    }

    if (sprintId !== undefined) {
      const nextSprintId = sprintId === 'backlog' || !sprintId ? null : sprintId;
      if (String(nextSprintId || '') !== String(oldSprintId || '')) {
        task.sprintId = nextSprintId;
        const targetSprint = nextSprintId ? await Sprint.findById(nextSprintId).select('name').lean() : null;
        await logTaskActivity({
          taskId: task._id,
          actor: req.user._id,
          action: 'sprint_changed',
          field: 'sprintId',
          fromValue: oldSprintId,
          toValue: nextSprintId,
          summary: `Memindahkan tugas ke ${targetSprint ? `"${targetSprint.name}"` : 'Backlog'}.`,
        });
      }
    }

    await task.save();

    if (task.parentTaskId) {
      await recomputeParentTaskStats(task.parentTaskId);
    }
    if (oldSprintId) recordSprintSnapshot(oldSprintId).catch(() => {});
    if (task.sprintId) recordSprintSnapshot(task.sprintId).catch(() => {});

    await populateTask(task);
    res.json(task);
  } catch (error) {
    console.error('Move task error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// PUT /api/tasks/:id - Update task
router.put('/:id', auth, async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) {
      return res.status(404).json({ msg: 'Task not found' });
    }

    const isFieldWorker = isFieldWorkerRole(req.user.role);
    if (isFieldWorker && !isUserAssigned(task, req.user._id)) {
      return res.status(403).json({ msg: 'Not authorized' });
    }

    const space = task.spaceId ? await TaskSpace.findById(task.spaceId) : null;
    const oldSprintId = task.sprintId ? String(task.sprintId) : null;
    const oldPriority = task.priority;
    const oldStoryPoints = task.storyPoints;
    const oldDueDate = task.dueDate ? task.dueDate.toISOString() : null;
    const oldCol = space?.columns.find(c => String(c._id) === String(task.columnId));

    const {
      status,
      columnId,
      progress,
      subtasks,
      notes,
    } = req.body;

    // Resolve target column if either columnId or status is provided
    let targetCol = null;
    if (space) {
      if (columnId) {
        targetCol = resolveColumn(space, columnId);
      } else if (status) {
        const cat = LEGACY_STATUS_TO_CATEGORY[status] || 'todo';
        targetCol = getColumnByCategory(space, cat);
      }
    }

    const isCompleting =
      targetCol?.category === 'done' ||
      status === 'completed' ||
      progress === 100;

    if (req.body.completionEvidence?.photoUrl && !isFieldWorker) {
      task.completionEvidence = {
        photoUrl: req.body.completionEvidence.photoUrl,
        photos: req.body.completionEvidence.photos || [req.body.completionEvidence.photoUrl],
        notes: req.body.completionEvidence.notes || '',
        submittedBy: req.user._id,
        submittedAt: nowWIB(),
      };
    }

    if (isCompleting && requiresCompletionEvidence(task) && !task.completionEvidence?.photoUrl) {
      return res.status(400).json({
        msg: 'Bukti penyelesaian tugas (foto/file) wajib diunggah untuk menandai tugas selesai.',
        code: 'EVIDENCE_REQUIRED',
      });
    }

    if (isFieldWorker) {
      if (targetCol) {
        task.columnId = targetCol._id;
        task.status = CATEGORY_TO_LEGACY_STATUS[targetCol.category];
      } else if (status) {
        task.status = status;
      }
      if (task.status === 'completed') {
        task.completedAt = nowWIB();
        task.progress = 100;
      }
      if (typeof progress === 'number') {
        task.progress = Math.min(100, Math.max(0, progress));
        if (task.progress === 100 && task.status !== 'completed') {
          task.status = 'completed';
          task.completedAt = nowWIB();
        }
      }
      if (Array.isArray(subtasks)) task.subtasks = subtasks;
      if (notes !== undefined) task.notes = notes;
    } else {
      const {
        title,
        description,
        scope,
        department,
        officeLocation,
        projectId,
        assignedTo,
        assignees,
        priority,
        storyPoints,
        sprintId,
        labels,
        startDate,
        dueDate,
        workItemId,
      } = req.body;

      if (title) task.title = title.trim();
      if (description !== undefined) task.description = description;
      if (scope) task.scope = scope;
      if (department !== undefined) task.department = department;
      if (officeLocation !== undefined) task.officeLocation = officeLocation;
      if (projectId !== undefined) task.projectId = projectId || undefined;
      if (priority) task.priority = priority;
      if (storyPoints !== undefined) task.storyPoints = Math.max(0, Number(storyPoints) || 0);
      if (sprintId !== undefined) task.sprintId = sprintId === 'backlog' || !sprintId ? null : sprintId;
      if (Array.isArray(labels)) task.labels = labels;
      if (startDate !== undefined) task.startDate = parseWIBDate(startDate) || undefined;
      if (dueDate !== undefined) task.dueDate = parseWIBDate(dueDate) || undefined;
      if (notes !== undefined) task.notes = notes;
      if (workItemId !== undefined) task.workItemId = workItemId || undefined;

      const nextAssignees = normalizeAssigneeIds({ assignedTo, assignees });
      if (nextAssignees !== null) {
        task.assignees = nextAssignees;
        task.assignedTo = nextAssignees[0] || undefined;
      } else if (assignedTo === null || assignedTo === '') {
        task.assignees = [];
        task.assignedTo = undefined;
      }

      if (typeof progress === 'number') {
        task.progress = Math.min(100, Math.max(0, progress));
      }
      if (Array.isArray(subtasks)) {
        task.subtasks = subtasks;
      }

      if (targetCol) {
        task.columnId = targetCol._id;
        task.status = CATEGORY_TO_LEGACY_STATUS[targetCol.category];
      } else if (status) {
        task.status = status;
      }

      if (task.status === 'completed') {
        task.completedAt = nowWIB();
        task.progress = 100;
      } else if (task.status === 'in_progress' && task.progress === 0) {
        task.progress = 25;
      }
    }

    await task.save();

    // Activity logging for key field changes
    if (targetCol && String(oldCol?._id || '') !== String(targetCol._id)) {
      await logTaskActivity({
        taskId: task._id,
        actor: req.user._id,
        action: 'column_changed',
        field: 'columnId',
        fromValue: oldCol?.name,
        toValue: targetCol.name,
        summary: `Status diubah ke "${targetCol.name}".`,
      });
    }
    if (req.body.priority && req.body.priority !== oldPriority) {
      await logTaskActivity({
        taskId: task._id,
        actor: req.user._id,
        action: 'priority_changed',
        field: 'priority',
        fromValue: oldPriority,
        toValue: task.priority,
        summary: `Prioritas diubah dari ${oldPriority} ke ${task.priority}.`,
      });
    }
    if (req.body.storyPoints !== undefined && task.storyPoints !== oldStoryPoints) {
      await logTaskActivity({
        taskId: task._id,
        actor: req.user._id,
        action: 'story_points_changed',
        field: 'storyPoints',
        fromValue: oldStoryPoints,
        toValue: task.storyPoints,
        summary: `Story points diubah dari ${oldStoryPoints || 0} menjadi ${task.storyPoints}.`,
      });
    }
    if (req.body.dueDate !== undefined && (task.dueDate?.toISOString() || null) !== oldDueDate) {
      await logTaskActivity({
        taskId: task._id,
        actor: req.user._id,
        action: 'due_date_changed',
        field: 'dueDate',
        fromValue: oldDueDate,
        toValue: task.dueDate?.toISOString() || null,
        summary: `Tenggat waktu diperbarui.`,
      });
    }
    if (req.body.assignees !== undefined || req.body.assignedTo !== undefined) {
      await logTaskActivity({
        taskId: task._id,
        actor: req.user._id,
        action: 'assignees_changed',
        field: 'assignees',
        summary: `Daftar pelaksana diperbarui.`,
      });
    }

    if (task.parentTaskId) {
      await recomputeParentTaskStats(task.parentTaskId);
    }
    if (oldSprintId) recordSprintSnapshot(oldSprintId).catch(() => {});
    if (task.sprintId) recordSprintSnapshot(task.sprintId).catch(() => {});

    await populateTask(task);
    res.json(task);
  } catch (error) {
    console.error('Update task error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// PUT /api/tasks/:id/assign - Assign task to user(s)
router.put('/:id/assign', auth, authorize(...TASK_MANAGE_ROLES), async (req, res) => {
  try {
    const assigneeList = normalizeAssigneeIds(req.body) || [];
    if (assigneeList.length > 0) {
      const foundCount = await User.countDocuments({ _id: { $in: assigneeList } });
      if (foundCount !== assigneeList.length) {
        return res.status(404).json({ msg: 'User not found' });
      }
    }

    const task = await populateTask(
      Task.findByIdAndUpdate(
        req.params.id,
        {
          $set: {
            assignedTo: assigneeList[0] || undefined,
            assignees: assigneeList,
            assignedBy: req.user._id,
          },
        },
        { new: true }
      )
    );

    if (!task) {
      return res.status(404).json({ msg: 'Task not found' });
    }

    await logTaskActivity({
      taskId: task._id,
      actor: req.user._id,
      action: 'assignees_changed',
      field: 'assignees',
      summary: `Pelaksana tugas diperbarui.`,
    });

    res.json(task);

    if (assigneeList.length > 0) {
      const locationLabel = task.scope === 'office'
        ? `Kantor (${task.department || 'Operasional'})`
        : (task.projectId?.nama || 'Proyek');
      for (const uid of assigneeList) {
        notify({
          recipient: uid,
          type: 'task_assigned',
          title: 'Task Assigned',
          message: `You have been assigned "${task.title}" at ${locationLabel}`,
          data: { taskId: task._id, projectId: task.projectId?._id, scope: task.scope },
        }).catch(console.error);
      }
    }
  } catch (error) {
    console.error('Assign task error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// PUT /api/tasks/:id/status - Quick status update
router.put('/:id/status', auth, async (req, res) => {
  try {
    const { status, columnId, progress, completionEvidence } = req.body;
    const task = await Task.findById(req.params.id);
    if (!task) {
      return res.status(404).json({ msg: 'Task not found' });
    }

    if (isFieldWorkerRole(req.user.role) && !isUserAssigned(task, req.user._id)) {
      return res.status(403).json({ msg: 'Not authorized' });
    }

    if (completionEvidence?.photoUrl) {
      task.completionEvidence = {
        photoUrl: completionEvidence.photoUrl,
        photos: completionEvidence.photos || [completionEvidence.photoUrl],
        notes: completionEvidence.notes || '',
        submittedBy: req.user._id,
        submittedAt: nowWIB(),
      };
    }

    const space = task.spaceId ? await TaskSpace.findById(task.spaceId) : null;
    const targetCol = space
      ? (columnId ? resolveColumn(space, columnId) : getColumnByCategory(space, LEGACY_STATUS_TO_CATEGORY[status] || 'todo'))
      : null;

    if ((status === 'completed' || targetCol?.category === 'done' || progress === 100) && requiresCompletionEvidence(task) && !task.completionEvidence?.photoUrl) {
      return res.status(400).json({
        msg: 'Bukti penyelesaian tugas (foto/file) wajib diunggah untuk menandai tugas selesai.',
        code: 'EVIDENCE_REQUIRED',
      });
    }

    if (targetCol) {
      task.columnId = targetCol._id;
      task.status = CATEGORY_TO_LEGACY_STATUS[targetCol.category];
    } else if (status) {
      task.status = status;
    }

    if (task.status === 'completed') {
      task.completedAt = nowWIB();
      task.progress = 100;
    } else if (typeof progress === 'number') {
      task.progress = Math.min(100, Math.max(0, progress));
    } else if (task.status === 'in_progress' && task.progress === 0) {
      task.progress = 25;
    }

    await task.save();

    if (task.parentTaskId) {
      await recomputeParentTaskStats(task.parentTaskId);
    }
    if (task.sprintId) recordSprintSnapshot(task.sprintId).catch(() => {});

    await populateTask(task);
    res.json(task);

    if (task.status === 'completed' && task.assignedBy) {
      notify({
        recipient: task.assignedBy,
        type: 'task_completed',
        title: 'Task Completed',
        message: `"${task.title}" has been marked as completed`,
        data: { taskId: task._id, projectId: task.projectId?._id, scope: task.scope },
      }).catch(console.error);
    }
  } catch (error) {
    console.error('Update status error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// POST /api/tasks/:id/complete - Complete task with mandatory evidence submission
router.post('/:id/complete', auth, upload.single('evidence'), async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) {
      return res.status(404).json({ msg: 'Tugas tidak ditemukan' });
    }

    if (isFieldWorkerRole(req.user.role) && !isUserAssigned(task, req.user._id)) {
      return res.status(403).json({
        msg: 'Anda hanya dapat menyelesaikan tugas yang ditugaskan kepada Anda.',
      });
    }

    if (!req.file && requiresCompletionEvidence(task)) {
      return res.status(400).json({
        msg: 'Bukti penyelesaian tugas (foto/dokumen) wajib diunggah.',
      });
    }

    const { notes } = req.body;
    let photoUrl = '';

    if (req.file) {
      if (req.file.mimetype.startsWith('image/')) {
        const photosDir = path.join(__dirname, '../../uploads/photos');
        try {
          const { filename } = await compressImage(req.file.path, photosDir, {
            maxWidth: 1920,
            quality: 80,
            prefix: `task-evidence-${Date.now()}-${Math.round(Math.random() * 1e6)}`,
          });
          photoUrl = `uploads/photos/${filename}`;
        } catch (sharpErr) {
          console.warn('Image compression error, falling back to original upload:', sharpErr);
          photoUrl = `uploads/photos/${path.basename(req.file.path)}`;
        }
      } else {
        photoUrl = `uploads/documents/${path.basename(req.file.path)}`;
      }
    }

    const space = task.spaceId ? await TaskSpace.findById(task.spaceId) : null;
    const doneCol = space ? getColumnByCategory(space, 'done') : null;
    if (doneCol) {
      task.columnId = doneCol._id;
    }

    task.status = 'completed';
    task.progress = 100;
    task.completedAt = nowWIB();
    if (photoUrl) {
      task.completionEvidence = {
        photoUrl,
        photos: [photoUrl],
        notes: (notes || '').trim(),
        submittedBy: req.user._id,
        submittedAt: nowWIB(),
      };
    } else if (notes && notes.trim()) {
      task.notes = notes.trim();
    }

    await task.save();

    if (task.parentTaskId) {
      await recomputeParentTaskStats(task.parentTaskId);
    }

    await logTaskActivity({
      taskId: task._id,
      actor: req.user._id,
      action: 'completed_with_evidence',
      summary: photoUrl
        ? `Menyelesaikan tugas dengan bukti pengerjaan.`
        : `Menyelesaikan subtugas.`,
    });

    if (task.sprintId) recordSprintSnapshot(task.sprintId).catch(() => {});

    await populateTask(task);
    res.json(task);

    if (task.assignedBy && task.assignedBy.toString() !== req.user._id.toString()) {
      notify({
        recipient: task.assignedBy,
        type: 'task_completed',
        title: 'Tugas Selesai dengan Bukti',
        message: `"${task.title}" telah diselesaikan dengan bukti pengerjaan.`,
        data: {
          taskId: task._id,
          projectId: task.projectId?._id,
          scope: task.scope,
        },
      }).catch(console.error);
    }
  } catch (error) {
    console.error('Complete task error:', error);
    res.status(500).json({ msg: 'Server error saat menyelesaikan tugas' });
  }
});

// === COMMENTS ===

// GET /api/tasks/:id/comments
router.get('/:id/comments', auth, async (req, res) => {
  try {
    const task = await Task.findById(req.params.id).select('assignedTo assignees assignedBy').lean();
    if (!task) return res.status(404).json({ msg: 'Tugas tidak ditemukan' });

    if (isFieldWorkerRole(req.user.role) && !isUserAssigned(task, req.user._id)) {
      return res.status(403).json({ msg: 'Not authorized' });
    }

    const comments = await TaskComment.find({ taskId: req.params.id })
      .populate('author', 'fullName role position')
      .sort({ createdAt: 1 })
      .lean();

    res.json(comments);
  } catch (error) {
    console.error('Get task comments error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// POST /api/tasks/:id/comments
router.post('/:id/comments', auth, async (req, res) => {
  try {
    const { body } = req.body;
    if (!body || !body.trim()) {
      return res.status(400).json({ msg: 'Isi komentar tidak boleh kosong.' });
    }

    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ msg: 'Tugas tidak ditemukan' });

    if (isFieldWorkerRole(req.user.role) && !isUserAssigned(task, req.user._id)) {
      return res.status(403).json({ msg: 'Not authorized' });
    }

    const comment = await TaskComment.create({
      taskId: task._id,
      author: req.user._id,
      body: body.trim(),
    });

    task.commentCount = (task.commentCount || 0) + 1;
    await task.save();

    await logTaskActivity({
      taskId: task._id,
      actor: req.user._id,
      action: 'comment_added',
      summary: `Menambahkan komentar pada tugas.`,
    });

    await comment.populate('author', 'fullName role position');
    res.status(201).json(comment);
  } catch (error) {
    console.error('Add task comment error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// PUT /api/tasks/:id/comments/:commentId
router.put('/:id/comments/:commentId', auth, async (req, res) => {
  try {
    const { body } = req.body;
    if (!body || !body.trim()) {
      return res.status(400).json({ msg: 'Isi komentar tidak boleh kosong.' });
    }

    const comment = await TaskComment.findOne({ _id: req.params.commentId, taskId: req.params.id });
    if (!comment) return res.status(404).json({ msg: 'Komentar tidak ditemukan' });

    if (String(comment.author) !== String(req.user._id)) {
      return res.status(403).json({ msg: 'Hanya penulis yang dapat mengedit komentar.' });
    }

    comment.body = body.trim();
    comment.editedAt = nowWIB();
    await comment.save();
    await comment.populate('author', 'fullName role position');
    res.json(comment);
  } catch (error) {
    console.error('Edit task comment error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// DELETE /api/tasks/:id/comments/:commentId
router.delete('/:id/comments/:commentId', auth, async (req, res) => {
  try {
    const comment = await TaskComment.findOne({ _id: req.params.commentId, taskId: req.params.id });
    if (!comment) return res.status(404).json({ msg: 'Komentar tidak ditemukan' });

    const isOwner = String(comment.author) === String(req.user._id);
    if (!isOwner && !TASK_MANAGE_ROLES.includes(req.user.role)) {
      return res.status(403).json({ msg: 'Not authorized' });
    }

    await comment.deleteOne();
    await Task.findByIdAndUpdate(req.params.id, { $inc: { commentCount: -1 } });
    res.json({ msg: 'Komentar dihapus.' });
  } catch (error) {
    console.error('Delete task comment error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// === ACTIVITY LOG ===

// GET /api/tasks/:id/activity
router.get('/:id/activity', auth, async (req, res) => {
  try {
    const task = await Task.findById(req.params.id).select('assignedTo assignees').lean();
    if (!task) return res.status(404).json({ msg: 'Tugas tidak ditemukan' });

    if (isFieldWorkerRole(req.user.role) && !isUserAssigned(task, req.user._id)) {
      return res.status(403).json({ msg: 'Not authorized' });
    }

    const activities = await TaskActivity.find({ taskId: req.params.id })
      .populate('actor', 'fullName role position')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    res.json(activities);
  } catch (error) {
    console.error('Get task activity error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// === ATTACHMENTS ===

// POST /api/tasks/:id/attachments
router.post('/:id/attachments', auth, upload.single('file'), async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ msg: 'Tugas tidak ditemukan' });

    if (isFieldWorkerRole(req.user.role) && !isUserAssigned(task, req.user._id)) {
      return res.status(403).json({ msg: 'Not authorized' });
    }

    if (!req.file) {
      return res.status(400).json({ msg: 'File lampiran wajib dipilih.' });
    }

    let url = '';
    if (req.file.mimetype.startsWith('image/')) {
      const photosDir = path.join(__dirname, '../../uploads/photos');
      try {
        const { filename } = await compressImage(req.file.path, photosDir, {
          maxWidth: 1920,
          quality: 82,
          prefix: `task-att-${Date.now()}-${Math.round(Math.random() * 1e6)}`,
        });
        url = `uploads/photos/${filename}`;
      } catch {
        url = `uploads/photos/${path.basename(req.file.path)}`;
      }
    } else {
      url = `uploads/documents/${path.basename(req.file.path)}`;
    }

    const attachment = {
      url,
      filename: req.file.originalname,
      mimeType: req.file.mimetype,
      size: req.file.size,
      uploadedBy: req.user._id,
      uploadedAt: nowWIB(),
    };

    task.attachments.push(attachment);
    await task.save();

    await logTaskActivity({
      taskId: task._id,
      actor: req.user._id,
      action: 'attachment_added',
      summary: `Mengunggah lampiran "${req.file.originalname}".`,
    });

    await populateTask(task);
    res.status(201).json(task);
  } catch (error) {
    console.error('Upload attachment error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// DELETE /api/tasks/:id/attachments/:attachmentId
router.delete('/:id/attachments/:attachmentId', auth, async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ msg: 'Tugas tidak ditemukan' });

    const att = task.attachments.id(req.params.attachmentId);
    if (!att) return res.status(404).json({ msg: 'Lampiran tidak ditemukan' });

    const isUploader = String(att.uploadedBy) === String(req.user._id);
    if (!isUploader && !TASK_MANAGE_ROLES.includes(req.user.role)) {
      return res.status(403).json({ msg: 'Not authorized' });
    }

    const removedName = att.filename;
    const filePath = path.join(__dirname, '../../', att.url);
    att.deleteOne();
    await task.save();
    deleteLocalFile(filePath);

    await logTaskActivity({
      taskId: task._id,
      actor: req.user._id,
      action: 'attachment_removed',
      summary: `Menghapus lampiran "${removedName}".`,
    });

    await populateTask(task);
    res.json(task);
  } catch (error) {
    console.error('Delete attachment error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// DELETE /api/tasks/:id - Delete task (cascades to child subtugas)
router.delete('/:id', auth, authorize(...TASK_MANAGE_ROLES), async (req, res) => {
  try {
    const task = await Task.findByIdAndDelete(req.params.id);
    if (!task) {
      return res.status(404).json({ msg: 'Task not found' });
    }

    await TaskComment.deleteMany({ taskId: task._id });
    await TaskActivity.deleteMany({ taskId: task._id });

    let deletedSubtasksCount = 0;
    if (!task.parentTaskId) {
      const children = await Task.find({ parentTaskId: task._id }).select('_id').lean();
      if (children.length > 0) {
        const childIds = children.map(c => c._id);
        await TaskComment.deleteMany({ taskId: { $in: childIds } });
        await TaskActivity.deleteMany({ taskId: { $in: childIds } });
        const resDel = await Task.deleteMany({ _id: { $in: childIds } });
        deletedSubtasksCount = resDel.deletedCount || childIds.length;
      }
    } else {
      await logTaskActivity({
        taskId: task.parentTaskId,
        actor: req.user._id,
        action: 'child_task_removed',
        summary: `Menghapus subtugas ${task.issueKey || ''} "${task.title}".`,
      });
      await recomputeParentTaskStats(task.parentTaskId);
    }

    if (task.sprintId) recordSprintSnapshot(task.sprintId).catch(() => {});

    res.json({ msg: 'Task deleted', deletedSubtasksCount });
  } catch (error) {
    console.error('Delete task error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// POST /api/tasks/:id/remind - Send deadline push notification reminder to assignee(s)
router.post('/:id/remind', auth, authorize(...TASK_MANAGE_ROLES), async (req, res) => {
  try {
    const task = await Task.findById(req.params.id)
      .populate('assignedTo', 'fullName')
      .populate('assignees', 'fullName');
    if (!task) return res.status(404).json({ msg: 'Tugas tidak ditemukan' });

    const targets = (task.assignees && task.assignees.length > 0)
      ? task.assignees
      : (task.assignedTo ? [task.assignedTo] : []);

    if (targets.length === 0) {
      return res.status(400).json({ msg: 'Tugas belum memiliki personil yang ditugaskan' });
    }

    await Promise.all(
      targets.map(userDoc =>
        notify({
          recipient: userDoc._id,
          type: 'task_reminder',
          title: '⏰ Pengingat Tenggat Tugas!',
          message: `Tugas "${task.title}" mendekati batas waktu atau belum selesai. Harap segera tuntaskan dan unggah bukti.`,
          data: { taskId: task._id, projectId: task.projectId, scope: task.scope },
        })
      )
    );

    res.json({ success: true, msg: 'Pengingat Web Push berhasil dikirim' });
  } catch (error) {
    console.error('Send task reminder error:', error);
    res.status(500).json({ msg: 'Server error saat mengirim pengingat' });
  }
});

module.exports = router;
