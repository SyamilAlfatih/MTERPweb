import React, { useState, useEffect } from 'react';
import {
  Zap,
  Plus,
  Play,
  CheckCircle2,
  Trash2,
  TrendingDown,
  BarChart3,
  Calendar,
  ArrowRight,
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  BurndownResponse,
  Sprint,
  TaskData,
  TaskSpace,
  VelocityResponse,
  getTaskColumn,
  getTaskSprintId,
} from '../../types/tasks';
import {
  createSprint,
  startSprint,
  completeSprint,
  deleteSprint,
  getSprintBurndown,
  getSpaceVelocity,
} from '../../api/tasks.api';
import { Button } from '../shared';
import { formatDate as formatWIBDate } from '../../utils/date';
import { notify } from '../../utils/feedback';

interface SprintBacklogViewProps {
  space: TaskSpace | null;
  tasks: TaskData[];
  sprints: Sprint[];
  canManage: boolean;
  onRefreshSprints: () => Promise<void>;
  onTaskClick: (task: TaskData) => void;
  onAssignSprint: (task: TaskData, sprintId: string | null) => Promise<void>;
}

export const SprintBacklogView: React.FC<SprintBacklogViewProps> = ({
  space,
  tasks,
  sprints,
  canManage,
  onRefreshSprints,
  onTaskClick,
  onAssignSprint,
}) => {
  const [newSprintName, setNewSprintName] = useState('');
  const [newSprintGoal, setNewSprintGoal] = useState('');
  const [creating, setCreating] = useState(false);

  const [startingSprint, setStartingSprint] = useState<Sprint | null>(null);
  const [startEndDate, setStartEndDate] = useState('');
  const [completingSprint, setCompletingSprint] = useState<Sprint | null>(null);
  const [rolloverTarget, setRolloverTarget] = useState<string>('backlog');

  const [burndown, setBurndown] = useState<BurndownResponse | null>(null);
  const [velocity, setVelocity] = useState<VelocityResponse | null>(null);

  const activeSprint = sprints.find(s => s.status === 'active') || null;
  const plannedSprints = sprints.filter(s => s.status === 'planned');
  const completedSprints = sprints.filter(s => s.status === 'completed');
  const backlogTasks = tasks.filter(t => !getTaskSprintId(t));

  useEffect(() => {
    if (activeSprint) {
      getSprintBurndown(activeSprint._id).then(setBurndown).catch(() => setBurndown(null));
    } else if (completedSprints[0]) {
      getSprintBurndown(completedSprints[0]._id).then(setBurndown).catch(() => setBurndown(null));
    } else {
      setBurndown(null);
    }

    if (space?._id) {
      getSpaceVelocity(space._id, 8).then(setVelocity).catch(() => setVelocity(null));
    }
  }, [space?._id, activeSprint?._id, completedSprints.length, tasks.length]);

  if (!space) {
    return (
      <div className="bg-bg-white border border-border-light rounded-2xl p-8 text-center">
        <Zap size={32} className="mx-auto text-amber-500 mb-2" />
        <h3 className="text-base font-bold text-text-primary m-0">
          Pilih Space untuk Manajemen Scrum
        </h3>
        <p className="text-xs text-text-muted mt-1 max-w-md mx-auto">
          Sprint, backlog, burndown chart, dan velocity dikelola per Space Proyek atau Departemen Kantor. Pilih salah satu Space di sidebar kiri.
        </p>
      </div>
    );
  }

  const handleCreateSprint = async () => {
    if (!newSprintName.trim()) return;
    setCreating(true);
    try {
      await createSprint({
        spaceId: space._id,
        name: newSprintName.trim(),
        goal: newSprintGoal.trim(),
      });
      setNewSprintName('');
      setNewSprintGoal('');
      await onRefreshSprints();
    } catch (err: any) {
      notify(err.response?.data?.msg || 'Gagal membuat sprint.');
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmStart = async () => {
    if (!startingSprint) return;
    try {
      await startSprint(startingSprint._id, {
        startDate: new Date().toISOString().slice(0, 10),
        endDate: startEndDate || undefined,
      });
      setStartingSprint(null);
      setStartEndDate('');
      await onRefreshSprints();
    } catch (err: any) {
      notify(err.response?.data?.msg || 'Gagal memulai sprint.');
    }
  };

  const handleConfirmComplete = async () => {
    if (!completingSprint) return;
    try {
      const res = await completeSprint(
        completingSprint._id,
        rolloverTarget === 'backlog' ? null : rolloverTarget
      );
      setCompletingSprint(null);
      notify(`Sprint selesai. ${res.rolledOverCount} tugas belum selesai dipindahkan.`);
      await onRefreshSprints();
    } catch (err: any) {
      notify(err.response?.data?.msg || 'Gagal menyelesaikan sprint.');
    }
  };

  const handleDeleteSprint = async (sprint: Sprint) => {
    if (!confirm(`Hapus sprint "${sprint.name}"? Tugas di dalamnya akan kembali ke backlog.`)) return;
    try {
      await deleteSprint(sprint._id);
      await onRefreshSprints();
    } catch (err: any) {
      notify(err.response?.data?.msg || 'Gagal menghapus sprint.');
    }
  };

  const renderTaskRow = (task: TaskData) => {
    const col = getTaskColumn(task, space);
    const currentSprintId = getTaskSprintId(task);
    return (
      <div
        key={task._id}
        className="flex items-center justify-between gap-3 px-3.5 py-2 border-b border-border-light/60 last:border-b-0 hover:bg-bg-secondary/40 text-xs"
      >
        <button
          type="button"
          onClick={() => onTaskClick(task)}
          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
        >
          <span className="font-mono font-bold text-text-muted shrink-0 w-16">
            {task.issueKey || '-'}
          </span>
          <span className="font-semibold text-text-primary truncate">{task.title}</span>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className="px-2 py-0.5 rounded text-[10px] font-bold text-white"
            style={{ backgroundColor: col?.color || '#64748b' }}
          >
            {col?.name || task.status}
          </span>
          <span className="px-1.5 py-0.5 rounded bg-bg-secondary border border-border-light font-mono text-[10px] font-bold text-text-secondary">
            {task.storyPoints || 0} pt
          </span>
          {canManage && (
            <select
              value={currentSprintId || 'backlog'}
              onChange={(e) => onAssignSprint(task, e.target.value === 'backlog' ? null : e.target.value)}
              className="px-2 py-1 rounded-lg border border-border-light bg-bg-white text-[11px] text-text-primary cursor-pointer max-w-[140px]"
              title="Pindahkan sprint"
            >
              <option value="backlog">Backlog</option>
              {[...(activeSprint ? [activeSprint] : []), ...plannedSprints].map(sp => (
                <option key={sp._id} value={sp._id}>{sp.name}</option>
              ))}
            </select>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Analytics Row: Burndown + Velocity */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className="bg-bg-white border border-border-light rounded-2xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <TrendingDown size={16} className="text-primary" />
              <h3 className="text-sm font-extrabold text-text-primary m-0">
                Burndown Chart {burndown ? `(${burndown.name})` : ''}
              </h3>
            </div>
            {burndown && (
              <span className="text-[11px] font-mono text-text-muted">
                Sisa {burndown.remainingPoints} / {burndown.initialPoints} pt
              </span>
            )}
          </div>
          {burndown && burndown.points.length > 0 ? (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={burndown.points}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-light)" />
                  <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Line type="monotone" dataKey="ideal" name="Ideal" stroke="#94a3b8" strokeDasharray="5 5" dot={false} />
                  <Line type="monotone" dataKey="actual" name="Aktual" stroke="#3b82f6" strokeWidth={2.5} dot={{ r: 3 }} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="text-xs text-text-muted italic py-12 text-center m-0">
              Mulai sebuah sprint untuk melihat grafik burndown harian.
            </p>
          )}
        </div>

        <div className="bg-bg-white border border-border-light rounded-2xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <BarChart3 size={16} className="text-emerald-600" />
              <h3 className="text-sm font-extrabold text-text-primary m-0">Velocity Chart</h3>
            </div>
            {velocity && (
              <span className="text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-300">
                Rata-rata: {velocity.averageVelocity} pt/sprint
              </span>
            )}
          </div>
          {velocity && velocity.sprints.length > 0 ? (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={velocity.sprints}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-light)" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="committedPoints" name="Komitmen" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="completedPoints" name="Selesai" fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="text-xs text-text-muted italic py-12 text-center m-0">
              Velocity akan tampil setelah minimal satu sprint diselesaikan.
            </p>
          )}
        </div>
      </div>

      {/* Create Sprint Form */}
      {canManage && (
        <div className="bg-bg-white border border-border-light rounded-2xl p-3.5 flex items-center gap-2 flex-wrap">
          <input
            type="text"
            value={newSprintName}
            onChange={(e) => setNewSprintName(e.target.value)}
            placeholder="Nama sprint baru (mis. Sprint 1 - Pondasi)"
            className="flex-1 min-w-[200px] px-3 py-1.5 text-xs rounded-xl border border-border-light bg-bg-secondary/50 text-text-primary"
          />
          <input
            type="text"
            value={newSprintGoal}
            onChange={(e) => setNewSprintGoal(e.target.value)}
            placeholder="Target sprint (opsional)"
            className="flex-1 min-w-[180px] px-3 py-1.5 text-xs rounded-xl border border-border-light bg-bg-secondary/50 text-text-primary"
          />
          <Button
            title="Buat Sprint"
            icon={Plus}
            onClick={handleCreateSprint}
            loading={creating}
            disabled={!newSprintName.trim()}
            variant="primary"
            size="small"
          />
        </div>
      )}

      {/* Active Sprint */}
      {activeSprint && (
        <div className="bg-bg-white border-2 border-amber-500/40 rounded-2xl overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-4 py-3 bg-amber-500/10 border-b border-amber-500/20 flex-wrap">
            <div>
              <div className="flex items-center gap-2">
                <Zap size={15} className="text-amber-600" />
                <span className="text-sm font-extrabold text-text-primary">{activeSprint.name}</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-amber-500 text-white">
                  Aktif
                </span>
              </div>
              <div className="flex items-center gap-3 mt-1 text-[11px] text-text-muted">
                {activeSprint.startDate && activeSprint.endDate && (
                  <span className="inline-flex items-center gap-1 font-mono">
                    <Calendar size={11} />
                    {formatWIBDate(activeSprint.startDate, { day: 'numeric', month: 'short' })}
                    <ArrowRight size={10} />
                    {formatWIBDate(activeSprint.endDate, { day: 'numeric', month: 'short' })}
                  </span>
                )}
                {activeSprint.goal && <span>{activeSprint.goal}</span>}
              </div>
            </div>
            {canManage && (
              <Button
                title="Selesaikan Sprint"
                icon={CheckCircle2}
                onClick={() => {
                  setRolloverTarget(plannedSprints[0]?._id || 'backlog');
                  setCompletingSprint(activeSprint);
                }}
                variant="primary"
                size="small"
              />
            )}
          </div>
          <div>
            {tasks.filter(t => getTaskSprintId(t) === activeSprint._id).map(renderTaskRow)}
            {tasks.filter(t => getTaskSprintId(t) === activeSprint._id).length === 0 && (
              <p className="px-4 py-4 text-xs text-text-muted italic m-0">Belum ada tugas di sprint aktif ini.</p>
            )}
          </div>
        </div>
      )}

      {/* Planned Sprints */}
      {plannedSprints.map(sprint => {
        const sprintTasks = tasks.filter(t => getTaskSprintId(t) === sprint._id);
        const totalPts = sprintTasks.reduce((s, t) => s + (t.storyPoints || 0), 0);
        return (
          <div key={sprint._id} className="bg-bg-white border border-border-light rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-4 py-3 bg-bg-secondary/50 border-b border-border-light flex-wrap">
              <div>
                <span className="text-sm font-bold text-text-primary">{sprint.name}</span>
                <span className="ml-2 text-xs font-mono text-text-muted">
                  {sprintTasks.length} tugas • {totalPts} pt
                </span>
                {sprint.goal && <p className="text-[11px] text-text-muted m-0 mt-0.5">{sprint.goal}</p>}
              </div>
              {canManage && (
                <div className="flex items-center gap-2">
                  <Button
                    title="Mulai Sprint"
                    icon={Play}
                    onClick={() => {
                      const d = new Date(Date.now() + 13 * 864e5);
                      setStartEndDate(d.toISOString().slice(0, 10));
                      setStartingSprint(sprint);
                    }}
                    variant="secondary"
                    size="small"
                    disabled={!!activeSprint}
                  />
                  <button
                    type="button"
                    onClick={() => handleDeleteSprint(sprint)}
                    className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-500/10 cursor-pointer"
                    title="Hapus sprint"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )}
            </div>
            <div>
              {sprintTasks.map(renderTaskRow)}
              {sprintTasks.length === 0 && (
                <p className="px-4 py-3 text-xs text-text-muted italic m-0">
                  Belum ada tugas. Pindahkan tugas dari Backlog di bawah.
                </p>
              )}
            </div>
          </div>
        );
      })}

      {/* Backlog */}
      <div className="bg-bg-white border border-border-light rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 bg-bg-secondary/50 border-b border-border-light">
          <span className="text-sm font-bold text-text-primary">
            Backlog
            <span className="ml-2 text-xs font-mono text-text-muted">
              {backlogTasks.length} tugas • {backlogTasks.reduce((s, t) => s + (t.storyPoints || 0), 0)} pt
            </span>
          </span>
        </div>
        <div>
          {backlogTasks.map(renderTaskRow)}
          {backlogTasks.length === 0 && (
            <p className="px-4 py-4 text-xs text-text-muted italic m-0">Backlog kosong.</p>
          )}
        </div>
      </div>

      {/* Start Sprint Modal */}
      {startingSprint && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center z-[1000] p-4">
          <div className="bg-bg-white border border-border-light rounded-2xl p-5 w-full max-w-md flex flex-col gap-3 shadow-2xl">
            <h3 className="text-base font-bold text-text-primary m-0">
              Mulai {startingSprint.name}
            </h3>
            <label className="text-xs font-semibold text-text-secondary flex flex-col gap-1">
              Tanggal Selesai Sprint
              <input
                type="date"
                value={startEndDate}
                onChange={(e) => setStartEndDate(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl border border-border-light bg-bg-secondary/50 text-text-primary"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button title="Batal" onClick={() => setStartingSprint(null)} variant="outline" size="small" />
              <Button title="Mulai Sekarang" onClick={handleConfirmStart} variant="primary" size="small" />
            </div>
          </div>
        </div>
      )}

      {/* Complete Sprint Modal */}
      {completingSprint && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center z-[1000] p-4">
          <div className="bg-bg-white border border-border-light rounded-2xl p-5 w-full max-w-md flex flex-col gap-3 shadow-2xl">
            <h3 className="text-base font-bold text-text-primary m-0">
              Selesaikan {completingSprint.name}
            </h3>
            <p className="text-xs text-text-muted m-0">
              Tugas yang belum berstatus Done akan dipindahkan ke:
            </p>
            <select
              value={rolloverTarget}
              onChange={(e) => setRolloverTarget(e.target.value)}
              className="px-3 py-2 text-xs rounded-xl border border-border-light bg-bg-secondary/50 text-text-primary"
            >
              <option value="backlog">Backlog</option>
              {plannedSprints.map(sp => (
                <option key={sp._id} value={sp._id}>{sp.name}</option>
              ))}
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <Button title="Batal" onClick={() => setCompletingSprint(null)} variant="outline" size="small" />
              <Button title="Selesaikan Sprint" onClick={handleConfirmComplete} variant="primary" size="small" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
