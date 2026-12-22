const express = require('express');
const { Sprint, Task, TaskSpace } = require('../models');
const { auth, authorize } = require('../middleware/auth');
const { parseWIBDate, nowWIB } = require('../utils/date');
const {
  computeSprintMetrics,
  recordSprintSnapshot,
  getWIBDayStart,
  logTaskActivity,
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

// GET /api/sprints/velocity?spaceId=...&limit=8 - Multi-sprint velocity data
router.get('/velocity', auth, async (req, res) => {
  try {
    const { spaceId, limit = 8 } = req.query;
    const match = { status: 'completed' };
    if (spaceId) match.spaceId = spaceId;

    const sprints = await Sprint.find(match)
      .sort({ completedAt: -1, endDate: -1 })
      .limit(Math.min(20, Math.max(1, Number(limit) || 8)))
      .lean();

    const ordered = sprints.reverse().map(s => ({
      sprintId: s._id,
      name: s.name,
      committedPoints: Number(s.committedPoints || 0),
      completedPoints: Number(s.completedPoints || 0),
      startDate: s.startDate,
      endDate: s.endDate,
      completedAt: s.completedAt,
    }));

    const averageVelocity = ordered.length > 0
      ? Number((ordered.reduce((sum, s) => sum + s.completedPoints, 0) / ordered.length).toFixed(1))
      : 0;

    res.json({ sprints: ordered, averageVelocity });
  } catch (error) {
    console.error('Get velocity error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// GET /api/sprints?spaceId=... - List sprints for a space with live metrics
router.get('/', auth, async (req, res) => {
  try {
    const { spaceId, status } = req.query;
    const query = {};
    if (spaceId) query.spaceId = spaceId;
    if (status && status !== 'all') query.status = status;

    const sprints = await Sprint.find(query)
      .sort({ createdAt: -1 })
      .lean();

    const withMetrics = await Promise.all(
      sprints.map(async s => {
        const metrics = await computeSprintMetrics(s._id);
        return { ...s, metrics };
      })
    );

    res.json(withMetrics);
  } catch (error) {
    console.error('List sprints error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// POST /api/sprints - Create planned sprint
router.post('/', auth, authorize(...TASK_MANAGE_ROLES), async (req, res) => {
  try {
    const { spaceId, name, goal, startDate, endDate } = req.body;
    if (!spaceId) {
      return res.status(400).json({ msg: 'spaceId wajib diisi.' });
    }
    if (!name || !name.trim()) {
      return res.status(400).json({ msg: 'Nama sprint wajib diisi.' });
    }

    const space = await TaskSpace.findById(spaceId);
    if (!space) {
      return res.status(404).json({ msg: 'Space tidak ditemukan.' });
    }

    const sprint = await Sprint.create({
      spaceId,
      name: name.trim(),
      goal: (goal || '').trim(),
      startDate: parseWIBDate(startDate) || undefined,
      endDate: parseWIBDate(endDate) || undefined,
      status: 'planned',
      createdBy: req.user._id,
    });

    const metrics = await computeSprintMetrics(sprint._id);
    res.status(201).json({ ...sprint.toObject(), metrics });
  } catch (error) {
    console.error('Create sprint error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// PUT /api/sprints/:id - Update sprint metadata
router.put('/:id', auth, authorize(...TASK_MANAGE_ROLES), async (req, res) => {
  try {
    const sprint = await Sprint.findById(req.params.id);
    if (!sprint) {
      return res.status(404).json({ msg: 'Sprint tidak ditemukan.' });
    }

    const { name, goal, startDate, endDate } = req.body;
    if (name && name.trim()) sprint.name = name.trim();
    if (goal !== undefined) sprint.goal = goal.trim();
    if (startDate !== undefined) sprint.startDate = parseWIBDate(startDate) || undefined;
    if (endDate !== undefined) sprint.endDate = parseWIBDate(endDate) || undefined;

    await sprint.save();
    const metrics = await computeSprintMetrics(sprint._id);
    res.json({ ...sprint.toObject(), metrics });
  } catch (error) {
    console.error('Update sprint error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// POST /api/sprints/:id/start - Start sprint (1 active sprint per space)
router.post('/:id/start', auth, authorize(...TASK_MANAGE_ROLES), async (req, res) => {
  try {
    const sprint = await Sprint.findById(req.params.id);
    if (!sprint) {
      return res.status(404).json({ msg: 'Sprint tidak ditemukan.' });
    }
    if (sprint.status === 'active') {
      return res.status(400).json({ msg: 'Sprint sudah aktif.' });
    }
    if (sprint.status === 'completed') {
      return res.status(400).json({ msg: 'Sprint yang sudah selesai tidak dapat dimulai ulang.' });
    }

    const existingActive = await Sprint.findOne({
      spaceId: sprint.spaceId,
      status: 'active',
      _id: { $ne: sprint._id },
    }).lean();

    if (existingActive) {
      return res.status(400).json({
        msg: `Masih ada sprint aktif ("${existingActive.name}") di space ini. Selesaikan terlebih dahulu.`,
      });
    }

    const { startDate, endDate, goal } = req.body || {};
    const now = nowWIB();
    const resolvedStart = parseWIBDate(startDate) || sprint.startDate || now;
    const defaultEnd = new Date(resolvedStart.getTime() + 13 * 24 * 60 * 60 * 1000);
    const resolvedEnd = parseWIBDate(endDate) || sprint.endDate || defaultEnd;

    if (resolvedEnd < resolvedStart) {
      return res.status(400).json({ msg: 'Tanggal selesai sprint harus setelah tanggal mulai.' });
    }

    const metrics = await computeSprintMetrics(sprint._id);
    sprint.status = 'active';
    sprint.startDate = resolvedStart;
    sprint.endDate = resolvedEnd;
    sprint.startedAt = now;
    if (goal !== undefined) sprint.goal = goal.trim();
    sprint.committedPoints = metrics.totalScopePoints;
    sprint.completedPoints = metrics.completedPoints;
    sprint.burndownSnapshots = [
      {
        date: getWIBDayStart(resolvedStart),
        remainingPoints: metrics.remainingPoints,
        completedPoints: metrics.completedPoints,
        totalScopePoints: metrics.totalScopePoints,
      },
    ];

    await sprint.save();
    res.json({ ...sprint.toObject(), metrics });
  } catch (error) {
    console.error('Start sprint error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// POST /api/sprints/:id/complete - Complete sprint and roll over unfinished tasks
router.post('/:id/complete', auth, authorize(...TASK_MANAGE_ROLES), async (req, res) => {
  try {
    const sprint = await Sprint.findById(req.params.id);
    if (!sprint) {
      return res.status(404).json({ msg: 'Sprint tidak ditemukan.' });
    }
    if (sprint.status !== 'active') {
      return res.status(400).json({ msg: 'Hanya sprint aktif yang dapat diselesaikan.' });
    }

    const { rolloverSprintId = null } = req.body || {};
    if (rolloverSprintId) {
      const targetSprint = await Sprint.findOne({ _id: rolloverSprintId, spaceId: sprint.spaceId }).lean();
      if (!targetSprint || targetSprint.status === 'completed') {
        return res.status(400).json({ msg: 'Sprint tujuan rollover tidak valid.' });
      }
    }

    const space = await TaskSpace.findById(sprint.spaceId).select('columns').lean();
    const doneOrCancelledColIds = (space?.columns || [])
      .filter(c => c.category === 'done' || c.category === 'cancelled')
      .map(c => c._id);

    const metrics = await computeSprintMetrics(sprint._id);
    const unfinishedQuery = {
      sprintId: sprint._id,
      status: { $nin: ['completed', 'cancelled'] },
    };
    if (doneOrCancelledColIds.length > 0) {
      unfinishedQuery.columnId = { $nin: doneOrCancelledColIds };
    }

    const unfinishedTasks = await Task.find(unfinishedQuery).select('_id').lean();
    if (unfinishedTasks.length > 0) {
      const ids = unfinishedTasks.map(t => t._id);
      await Task.updateMany(
        { _id: { $in: ids } },
        { $set: { sprintId: rolloverSprintId || null } }
      );
      await Promise.all(
        ids.map(taskId =>
          logTaskActivity({
            taskId,
            actor: req.user._id,
            action: 'sprint_changed',
            field: 'sprintId',
            fromValue: sprint.name,
            toValue: rolloverSprintId ? String(rolloverSprintId) : 'Backlog',
            summary: `Tugas dipindahkan dari "${sprint.name}" saat penutupan sprint.`,
          })
        )
      );
    }

    await recordSprintSnapshot(sprint._id);

    sprint.status = 'completed';
    sprint.completedAt = nowWIB();
    sprint.completedPoints = metrics.completedPoints;
    await sprint.save();

    res.json({
      sprint: { ...sprint.toObject(), metrics },
      rolledOverCount: unfinishedTasks.length,
    });
  } catch (error) {
    console.error('Complete sprint error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// GET /api/sprints/:id/burndown - Return ideal line vs actual remaining story points
router.get('/:id/burndown', auth, async (req, res) => {
  try {
    const sprint = await Sprint.findById(req.params.id).lean();
    if (!sprint) {
      return res.status(404).json({ msg: 'Sprint tidak ditemukan.' });
    }

    const metrics = await computeSprintMetrics(sprint._id);
    const start = getWIBDayStart(sprint.startDate || sprint.startedAt || sprint.createdAt);
    const end = getWIBDayStart(
      sprint.endDate || new Date(start.getTime() + 13 * 24 * 60 * 60 * 1000)
    );

    const dayMs = 24 * 60 * 60 * 1000;
    const totalDays = Math.max(1, Math.round((end.getTime() - start.getTime()) / dayMs));
    const initialPoints = Math.max(sprint.committedPoints || 0, metrics?.totalScopePoints || 0);

    const snapshotMap = new Map();
    for (const snap of sprint.burndownSnapshots || []) {
      const key = getWIBDayStart(snap.date).toISOString().slice(0, 10);
      snapshotMap.set(key, snap);
    }

    const todayStr = getWIBDayStart().toISOString().slice(0, 10);
    const points = [];
    let lastKnownRemaining = initialPoints;

    for (let i = 0; i <= totalDays; i += 1) {
      const cur = new Date(start.getTime() + i * dayMs);
      const dateStr = cur.toISOString().slice(0, 10);
      const ideal = Number((initialPoints * (1 - i / totalDays)).toFixed(1));

      let actual = null;
      if (snapshotMap.has(dateStr)) {
        lastKnownRemaining = snapshotMap.get(dateStr).remainingPoints;
        actual = lastKnownRemaining;
      } else if (dateStr === todayStr && sprint.status === 'active') {
        lastKnownRemaining = metrics.remainingPoints;
        actual = lastKnownRemaining;
      } else if (dateStr < todayStr || sprint.status === 'completed') {
        actual = lastKnownRemaining;
      }

      points.push({
        date: dateStr,
        label: cur.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }),
        ideal,
        actual,
      });
    }

    res.json({
      sprintId: sprint._id,
      name: sprint.name,
      status: sprint.status,
      initialPoints,
      completedPoints: metrics.completedPoints,
      remainingPoints: metrics.remainingPoints,
      points,
    });
  } catch (error) {
    console.error('Get burndown error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// DELETE /api/sprints/:id - Delete planned sprint (moves tasks back to backlog)
router.delete('/:id', auth, authorize(...TASK_MANAGE_ROLES), async (req, res) => {
  try {
    const sprint = await Sprint.findById(req.params.id);
    if (!sprint) {
      return res.status(404).json({ msg: 'Sprint tidak ditemukan.' });
    }
    if (sprint.status === 'active') {
      return res.status(400).json({ msg: 'Sprint aktif tidak dapat dihapus. Selesaikan terlebih dahulu.' });
    }

    await Task.updateMany({ sprintId: sprint._id }, { $set: { sprintId: null } });
    await sprint.deleteOne();
    res.json({ msg: 'Sprint berhasil dihapus.' });
  } catch (error) {
    console.error('Delete sprint error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

module.exports = router;
