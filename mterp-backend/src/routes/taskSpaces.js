const express = require('express');
const { TaskSpace, Task, Sprint, Project } = require('../models');
const { auth, authorize } = require('../middleware/auth');
const {
  CATEGORY_TO_LEGACY_STATUS,
  getOrCreateSpace,
  computeSprintMetrics,
} = require('../utils/taskSpaceHelper');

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

const VALID_CATEGORIES = ['backlog', 'todo', 'in_progress', 'review', 'done', 'cancelled'];

const OFFICE_DEPARTMENTS = [
  'General',
  'Management',
  'Finance & Accounting',
  'HRD & GA',
  'Procurement & SCM',
  'Engineering & Design',
  'Legal & Compliance',
  'IT & Infrastructure',
];

// GET /api/task-spaces - List all spaces with task counts and active sprint summary
router.get('/', auth, async (req, res) => {
  try {
    const isFieldWorker = ['worker', 'tukang', 'helper'].includes(req.user.role);

    // Ensure spaces exist for all active projects (best-effort) if user can manage tasks
    if (!isFieldWorker) {
      const projects = await Project.find({}).select('_id nama').lean();
      await Promise.all(
        projects.map(p =>
          getOrCreateSpace({ scope: 'project', projectId: p._id, userId: req.user._id }).catch(() => null)
        )
      );
      await Promise.all(
        OFFICE_DEPARTMENTS.map(dept =>
          getOrCreateSpace({ scope: 'office', department: dept, userId: req.user._id }).catch(() => null)
        )
      );
    }

    const spaces = await TaskSpace.find({})
      .populate('projectId', 'nama lokasi status')
      .sort({ scope: 1, name: 1 })
      .lean();

    const taskMatch = {};
    if (isFieldWorker) {
      taskMatch.$or = [{ assignedTo: req.user._id }, { assignees: req.user._id }];
    }

    const countsAgg = await Task.aggregate([
      { $match: taskMatch },
      {
        $group: {
          _id: '$spaceId',
          total: { $sum: 1 },
          open: {
            $sum: {
              $cond: [{ $in: ['$status', ['pending', 'in_progress']] }, 1, 0],
            },
          },
          completed: {
            $sum: {
              $cond: [{ $eq: ['$status', 'completed'] }, 1, 0],
            },
          },
        },
      },
    ]);

    const countMap = {};
    for (const row of countsAgg) {
      if (row._id) countMap[String(row._id)] = row;
    }

    const activeSprints = await Sprint.find({ status: 'active' }).lean();
    const activeSprintMap = {};
    for (const sp of activeSprints) {
      activeSprintMap[String(sp.spaceId)] = {
        _id: sp._id,
        name: sp.name,
        goal: sp.goal,
        startDate: sp.startDate,
        endDate: sp.endDate,
      };
    }

    const enriched = spaces.map(space => {
      const id = String(space._id);
      const c = countMap[id] || { total: 0, open: 0, completed: 0 };
      const sortedColumns = [...(space.columns || [])].sort((a, b) => a.order - b.order);
      return {
        ...space,
        columns: sortedColumns,
        taskCounts: {
          total: c.total,
          open: c.open,
          completed: c.completed,
        },
        activeSprint: activeSprintMap[id] || null,
      };
    });

    res.json(enriched);
  } catch (error) {
    console.error('List task spaces error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// GET /api/task-spaces/:id - Single space detail with columns, labels, and sprints
router.get('/:id', auth, async (req, res) => {
  try {
    const space = await TaskSpace.findById(req.params.id)
      .populate('projectId', 'nama lokasi status')
      .lean();

    if (!space) {
      return res.status(404).json({ msg: 'Space tidak ditemukan' });
    }

    const sprints = await Sprint.find({ spaceId: space._id })
      .sort({ status: 1, createdAt: -1 })
      .lean();

    const sprintsWithMetrics = await Promise.all(
      sprints.map(async s => {
        const metrics = await computeSprintMetrics(s._id);
        return { ...s, metrics };
      })
    );

    res.json({
      ...space,
      columns: [...(space.columns || [])].sort((a, b) => a.order - b.order),
      sprints: sprintsWithMetrics,
    });
  } catch (error) {
    console.error('Get task space error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// PUT /api/task-spaces/:id/columns - Update, reorder, add, or delete custom columns
router.put('/:id/columns', auth, authorize(...TASK_MANAGE_ROLES), async (req, res) => {
  try {
    const { columns, reassignMap = {} } = req.body;
    if (!Array.isArray(columns) || columns.length === 0) {
      return res.status(400).json({ msg: 'Minimal satu kolom harus tersedia.' });
    }

    const space = await TaskSpace.findById(req.params.id);
    if (!space) {
      return res.status(404).json({ msg: 'Space tidak ditemukan' });
    }

    // Validate column definitions
    const normalizedColumns = [];
    let hasDoneCategory = false;

    for (let i = 0; i < columns.length; i += 1) {
      const col = columns[i];
      if (!col || !col.name || !col.name.trim()) {
        return res.status(400).json({ msg: 'Setiap kolom wajib memiliki nama.' });
      }
      if (!VALID_CATEGORIES.includes(col.category)) {
        return res.status(400).json({ msg: `Kategori kolom tidak valid: ${col.category}` });
      }
      if (col.category === 'done') hasDoneCategory = true;

      const key = (col.key || col.name)
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || `col_${i}`;

      const entry = {
        key,
        name: col.name.trim(),
        category: col.category,
        color: col.color || '#64748b',
        order: i,
        wipLimit: Math.max(0, Number(col.wipLimit) || 0),
      };
      if (col._id) entry._id = col._id;
      normalizedColumns.push(entry);
    }

    if (!hasDoneCategory) {
      return res.status(400).json({
        msg: 'Minimal harus ada satu kolom dengan kategori "Done" untuk penyelesaian tugas.',
      });
    }

    // Check deleted columns for existing tasks
    const nextIds = new Set(normalizedColumns.filter(c => c._id).map(c => String(c._id)));
    const deletedCols = space.columns.filter(c => !nextIds.has(String(c._id)));

    for (const delCol of deletedCols) {
      const delId = String(delCol._id);
      const count = await Task.countDocuments({ spaceId: space._id, columnId: delCol._id });
      if (count > 0) {
        const targetId = reassignMap[delId];
        if (!targetId || !nextIds.has(String(targetId))) {
          return res.status(400).json({
            msg: `Kolom "${delCol.name}" masih memiliki ${count} tugas. Pilih kolom tujuan untuk memindahkan tugas tersebut.`,
            code: 'COLUMN_NOT_EMPTY',
            columnId: delId,
            taskCount: count,
          });
        }
        const targetCol = normalizedColumns.find(c => String(c._id) === String(targetId));
        if (targetCol.category === 'done') {
          const withoutEvidence = await Task.countDocuments({
            spaceId: space._id,
            columnId: delCol._id,
            'completionEvidence.photoUrl': { $exists: false },
          });
          if (withoutEvidence > 0) {
            return res.status(400).json({
              msg: `Tidak dapat memindahkan ${withoutEvidence} tugas tanpa bukti foto ke kolom "${targetCol.name}" (Done).`,
              code: 'EVIDENCE_REQUIRED',
            });
          }
        }
        await Task.updateMany(
          { spaceId: space._id, columnId: delCol._id },
          {
            $set: {
              columnId: targetCol._id,
              status: CATEGORY_TO_LEGACY_STATUS[targetCol.category],
            },
          }
        );
      }
    }

    space.columns = normalizedColumns;
    await space.save();

    // Keep legacy Task.status in sync when a column's category changes
    for (const col of space.columns) {
      const legacyStatus = CATEGORY_TO_LEGACY_STATUS[col.category];
      await Task.updateMany(
        { spaceId: space._id, columnId: col._id, status: { $ne: legacyStatus } },
        { $set: { status: legacyStatus } }
      );
    }

    res.json({
      ...space.toObject(),
      columns: [...space.columns].sort((a, b) => a.order - b.order),
    });
  } catch (error) {
    console.error('Update space columns error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// PUT /api/task-spaces/:id/labels - Manage space labels
router.put('/:id/labels', auth, authorize(...TASK_MANAGE_ROLES), async (req, res) => {
  try {
    const { labels } = req.body;
    if (!Array.isArray(labels)) {
      return res.status(400).json({ msg: 'Labels harus berupa array.' });
    }

    const space = await TaskSpace.findById(req.params.id);
    if (!space) {
      return res.status(404).json({ msg: 'Space tidak ditemukan' });
    }

    space.labels = labels
      .filter(l => l && l.name && l.name.trim())
      .map(l => ({
        ...(l._id ? { _id: l._id } : {}),
        name: l.name.trim(),
        color: l.color || '#3b82f6',
      }));

    await space.save();
    res.json(space);
  } catch (error) {
    console.error('Update space labels error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

module.exports = router;
