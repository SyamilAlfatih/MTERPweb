import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Calendar,
  AlertTriangle,
  Camera,
  CheckSquare,
  MessageSquare,
  MessageCircle,
  Plus,
} from 'lucide-react';
import {
  ListGroupBy,
  Sprint,
  STORY_POINT_OPTIONS,
  TaskColumn,
  TaskData,
  TaskPriority,
  TaskSpace,
  UNIFIED_COLUMNS,
  getTaskAssignees,
  getTaskColumn,
  getTaskSprintId,
} from '../../types/tasks';
import { formatDate as formatWIBDate } from '../../utils/date';
import { Button } from '../shared';

interface GroupedListViewProps {
  tasks: TaskData[];
  activeSpace: TaskSpace | null;
  sprints: Sprint[];
  groupBy: ListGroupBy;
  canManage: boolean;
  selectedIds: string[];
  onToggleSelect: (taskId: string) => void;
  onSelectMany: (taskIds: string[]) => void;
  onClearSelection: () => void;
  onBulkUpdate: (payload: { columnId?: string; priority?: string; sprintId?: string | null }) => Promise<void>;
  onTaskClick: (task: TaskData) => void;
  onInlineUpdate: (task: TaskData, patch: Record<string, unknown>) => Promise<void>;
  onMoveTask: (task: TaskData, targetColumn: TaskColumn) => Promise<void>;
  onQuickCreate: (title: string, column?: TaskColumn) => Promise<void>;
  onShareWhatsApp?: (tasksToShare: TaskData[]) => void;
}

const PRIORITY_META: Record<TaskPriority, { label: string; color: string }> = {
  urgent: { label: 'Urgent', color: '#ef4444' },
  high: { label: 'Tinggi', color: '#f59e0b' },
  normal: { label: 'Biasa', color: '#3b82f6' },
  low: { label: 'Rendah', color: '#94a3b8' },
};

export const GroupedListView: React.FC<GroupedListViewProps> = ({
  tasks,
  activeSpace,
  sprints,
  groupBy,
  canManage,
  selectedIds,
  onToggleSelect,
  onSelectMany,
  onClearSelection,
  onBulkUpdate,
  onTaskClick,
  onInlineUpdate,
  onMoveTask,
  onQuickCreate,
  onShareWhatsApp,
}) => {
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [quickTitleByGroup, setQuickTitleByGroup] = useState<Record<string, string>>({});

  const columns = activeSpace?.columns?.length
    ? [...activeSpace.columns].sort((a, b) => a.order - b.order)
    : UNIFIED_COLUMNS;

  const groups: Array<{ key: string; label: string; color: string; tasks: TaskData[]; column?: TaskColumn }> = [];

  if (groupBy === 'column') {
    for (const col of columns) {
      const colTasks = tasks.filter(t => {
        const resolved = getTaskColumn(t, activeSpace);
        return activeSpace
          ? String(resolved?._id || resolved?.key) === String(col._id || col.key)
          : resolved?.category === col.category;
      });
      groups.push({ key: String(col._id || col.key), label: col.name, color: col.color, tasks: colTasks, column: col });
    }
  } else if (groupBy === 'priority') {
    (['urgent', 'high', 'normal', 'low'] as TaskPriority[]).forEach(p => {
      groups.push({
        key: p,
        label: PRIORITY_META[p].label,
        color: PRIORITY_META[p].color,
        tasks: tasks.filter(t => t.priority === p),
      });
    });
  } else if (groupBy === 'sprint') {
    for (const sp of sprints) {
      groups.push({
        key: sp._id,
        label: `${sp.name}${sp.status === 'active' ? ' (Aktif)' : ''}`,
        color: sp.status === 'active' ? '#f59e0b' : '#64748b',
        tasks: tasks.filter(t => getTaskSprintId(t) === sp._id),
      });
    }
    groups.push({
      key: 'backlog',
      label: 'Backlog (Tanpa Sprint)',
      color: '#94a3b8',
      tasks: tasks.filter(t => !getTaskSprintId(t)),
    });
  } else {
    const map = new Map<string, { label: string; tasks: TaskData[] }>();
    for (const task of tasks) {
      const assignees = getTaskAssignees(task);
      const key = assignees[0]?._id || 'unassigned';
      const label = assignees[0]?.fullName || 'Belum Ditugaskan';
      if (!map.has(key)) map.set(key, { label, tasks: [] });
      map.get(key)!.tasks.push(task);
    }
    map.forEach((val, key) => {
      groups.push({ key, label: val.label, color: key === 'unassigned' ? '#94a3b8' : '#3b82f6', tasks: val.tasks });
    });
  }

  const toggleGroup = (key: string) => {
    setCollapsedGroups(prev => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Bulk Action Bar */}
      {canManage && selectedIds.length > 0 && (
        <div className="fixed sm:sticky bottom-[calc(4.5rem+var(--safe-bottom))] sm:bottom-auto left-3 right-3 sm:left-auto sm:right-auto sm:top-2 z-30 flex items-center justify-between gap-3 flex-wrap px-4 py-2.5 rounded-2xl bg-slate-900 text-white shadow-lg animate-toast-in">
          <span className="text-xs font-bold">
            {selectedIds.length} tugas dipilih
          </span>
          <div className="flex items-center gap-2 flex-wrap">
            {activeSpace && (
              <select
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) {
                    onBulkUpdate({ columnId: e.target.value });
                    e.target.value = '';
                  }
                }}
                className="px-2.5 py-1 text-xs rounded-lg bg-white/10 text-white border border-white/20"
              >
                <option value="" className="text-slate-900">Pindah Kolom...</option>
                {columns.map(c => (
                  <option key={String(c._id || c.key)} value={String(c._id || c.key)} className="text-slate-900">
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <select
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) {
                  onBulkUpdate({ priority: e.target.value });
                  e.target.value = '';
                }
              }}
              className="px-2.5 py-1 text-xs rounded-lg bg-white/10 text-white border border-white/20"
            >
              <option value="" className="text-slate-900">Set Prioritas...</option>
              <option value="urgent" className="text-slate-900">Urgent</option>
              <option value="high" className="text-slate-900">Tinggi</option>
              <option value="normal" className="text-slate-900">Biasa</option>
              <option value="low" className="text-slate-900">Rendah</option>
            </select>
            {sprints.length > 0 && (
              <select
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) {
                    onBulkUpdate({ sprintId: e.target.value === 'backlog' ? null : e.target.value });
                    e.target.value = '';
                  }
                }}
                className="px-2.5 py-1 text-xs rounded-lg bg-white/10 text-white border border-white/20"
              >
                <option value="" className="text-slate-900">Assign Sprint...</option>
                <option value="backlog" className="text-slate-900">Backlog</option>
                {sprints.map(sp => (
                  <option key={sp._id} value={sp._id} className="text-slate-900">{sp.name}</option>
                ))}
              </select>
            )}
            {onShareWhatsApp && (
              <button
                type="button"
                onClick={() => {
                  const chosen = tasks.filter(t => selectedIds.includes(t._id));
                  if (chosen.length > 0) onShareWhatsApp(chosen);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
              >
                <MessageCircle size={13} />
                Kirim WA
              </button>
            )}
            <Button title="Batal" onClick={onClearSelection} variant="outline" size="small" />
          </div>
        </div>
      )}

      {groups.map(group => {
        const collapsed = !!collapsedGroups[group.key];
        const totalPoints = group.tasks.reduce((s, t) => s + (t.storyPoints || 0), 0);
        const groupTaskIds = group.tasks.map(t => t._id);
        const allSelected = groupTaskIds.length > 0 && groupTaskIds.every(id => selectedIds.includes(id));

        return (
          <div
            key={group.key}
            className="bg-bg-white border border-border-light rounded-2xl overflow-hidden"
          >
            {/* Group Header */}
            <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-bg-secondary/50 border-b border-border-light">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => toggleGroup(group.key)}
                  className="text-text-muted hover:text-text-primary cursor-pointer"
                >
                  {collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                </button>
                <span
                  className="px-2 py-0.5 rounded-md text-[11px] font-extrabold text-white uppercase tracking-wide"
                  style={{ backgroundColor: group.color }}
                >
                  {group.label}
                </span>
                <span className="text-xs font-mono text-text-muted">{group.tasks.length}</span>
              </div>
              <div className="flex items-center gap-3 text-[11px] font-mono text-text-muted">
                {totalPoints > 0 && <span>{totalPoints} pt</span>}
                {canManage && groupTaskIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (allSelected) onClearSelection();
                      else onSelectMany(groupTaskIds);
                    }}
                    className="text-primary hover:underline font-sans font-semibold cursor-pointer"
                  >
                    {allSelected ? 'Lepas' : 'Pilih semua'}
                  </button>
                )}
              </div>
            </div>

            {!collapsed && (
              <div>
                {/* Mobile stacked rows (<md) — no horizontal scrolling needed */}
                <div className="flex flex-col divide-y divide-border-light/70 md:hidden">
                  {group.tasks.map(task => {
                    const col = getTaskColumn(task, activeSpace);
                    const assignees = getTaskAssignees(task);
                    const isDone = task.status === 'completed';
                    const isOverdue = !isDone && task.dueDate && new Date(task.dueDate).getTime() < Date.now();
                    const selected = selectedIds.includes(task._id);

                    return (
                      <div
                        key={`mob-${task._id}`}
                        className={`p-3 flex flex-col gap-2 ${selected ? 'bg-primary/5' : ''}`}
                      >
                        <div className="flex items-start gap-2.5">
                          {canManage && (
                            <input
                              type="checkbox"
                              checked={selected}
                              onChange={() => onToggleSelect(task._id)}
                              className="mt-1 rounded border-border-medium cursor-pointer shrink-0"
                            />
                          )}
                          <button
                            type="button"
                            onClick={() => onTaskClick(task)}
                            className="flex-1 min-w-0 text-left cursor-pointer"
                          >
                            <div className="flex items-center gap-1.5 text-[11px] font-mono text-text-muted">
                              {task.issueKey && <span className="font-bold">{task.issueKey}</span>}
                              {task.completionEvidence?.photoUrl && (
                                <Camera size={11} className="text-emerald-600 shrink-0" />
                              )}
                              {(task.storyPoints || 0) > 0 && (
                                <span className="ml-auto px-1.5 py-0.2 rounded bg-bg-secondary border border-border-light text-[10px]">
                                  {task.storyPoints} pt
                                </span>
                              )}
                            </div>
                            <div className="text-sm font-semibold text-text-primary leading-snug mt-0.5">
                              {task.title}
                            </div>
                          </button>
                          {onShareWhatsApp && (
                            <button
                              type="button"
                              onClick={() => onShareWhatsApp([task])}
                              className="pressable p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-500/10 shrink-0 cursor-pointer"
                              title="Kirim ke WhatsApp"
                            >
                              <MessageCircle size={16} />
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-2 flex-wrap pl-0.5">
                          <select
                            value={activeSpace ? String(col?._id || '') : (col?.category || 'todo')}
                            onChange={(e) => {
                              const target = columns.find(c =>
                                activeSpace ? String(c._id) === e.target.value : c.category === e.target.value
                              );
                              if (target) onMoveTask(task, target);
                            }}
                            className="px-2 py-1 text-xs font-semibold rounded-lg border border-border-light bg-bg-white text-text-primary"
                          >
                            {columns.map(c => (
                              <option key={String(c._id || c.key)} value={String(activeSpace ? (c._id || c.key) : c.category)}>
                                {c.name}
                              </option>
                            ))}
                          </select>

                          {task.dueDate && (
                            <span className={`inline-flex items-center gap-1 text-xs font-mono ${isOverdue ? 'text-rose-600 font-bold' : 'text-text-muted'}`}>
                              {isOverdue ? <AlertTriangle size={11} /> : <Calendar size={11} />}
                              {formatWIBDate(task.dueDate, { day: 'numeric', month: 'short' })}
                            </span>
                          )}

                          {assignees.length > 0 && (
                            <div className="flex -space-x-1.5 ml-auto">
                              {assignees.slice(0, 3).map(u => (
                                <span
                                  key={u._id}
                                  className="w-6 h-6 rounded-full bg-primary/15 text-primary border border-bg-white text-[10px] font-bold flex items-center justify-center uppercase"
                                >
                                  {(u.fullName || '?').slice(0, 1)}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {group.tasks.length === 0 && (
                    <div className="px-4 py-3 text-xs text-text-muted italic">
                      Tidak ada tugas di grup ini.
                    </div>
                  )}
                </div>

                {/* Desktop dense table (md+) */}
                <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <tbody>
                    {group.tasks.map(task => {
                      const col = getTaskColumn(task, activeSpace);
                      const assignees = getTaskAssignees(task);
                      const isDone = task.status === 'completed';
                      const isOverdue = !isDone && task.dueDate && new Date(task.dueDate).getTime() < Date.now();
                      const selected = selectedIds.includes(task._id);

                      return (
                        <tr
                          key={task._id}
                          className={`border-b border-border-light/70 last:border-b-0 hover:bg-bg-secondary/40 transition-colors ${
                            selected ? 'bg-primary/5' : ''
                          }`}
                        >
                          {canManage && (
                            <td className="pl-4 pr-1 py-2.5 w-8">
                              <input
                                type="checkbox"
                                checked={selected}
                                onChange={() => onToggleSelect(task._id)}
                                className="rounded border-border-medium cursor-pointer"
                              />
                            </td>
                          )}
                          <td className="px-2 py-2.5 w-20 font-mono font-bold text-text-muted whitespace-nowrap">
                            {task.issueKey || '-'}
                          </td>
                          <td
                            className="px-2 py-2.5 min-w-[220px] cursor-pointer"
                            onClick={() => onTaskClick(task)}
                          >
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-text-primary hover:text-primary transition-colors">
                                {task.title}
                              </span>
                              {task.completionEvidence?.photoUrl && (
                                <Camera size={12} className="text-emerald-600 shrink-0" />
                              )}
                            </div>
                            <div className="flex items-center gap-2 mt-0.5 text-[11px] text-text-muted">
                              {task.subtasks && task.subtasks.length > 0 && (
                                <span className="inline-flex items-center gap-0.5 font-mono">
                                  <CheckSquare size={10} />
                                  {task.subtasks.filter(s => s.isCompleted).length}/{task.subtasks.length}
                                </span>
                              )}
                              {(task.commentCount || 0) > 0 && (
                                <span className="inline-flex items-center gap-0.5 font-mono">
                                  <MessageSquare size={10} />
                                  {task.commentCount}
                                </span>
                              )}
                              {task.labels?.slice(0, 2).map((l, idx) => (
                                <span
                                  key={`${l.name}-${idx}`}
                                  className="px-1.5 py-0.2 rounded text-[10px] font-bold text-white"
                                  style={{ backgroundColor: l.color }}
                                >
                                  {l.name}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="px-2 py-2.5 w-36">
                            <select
                              value={activeSpace ? String(col?._id || '') : (col?.category || 'todo')}
                              onChange={(e) => {
                                const target = columns.find(c =>
                                  activeSpace
                                    ? String(c._id) === e.target.value
                                    : c.category === e.target.value
                                );
                                if (target) onMoveTask(task, target);
                              }}
                              className="w-full px-2 py-1 text-[11px] font-semibold rounded-lg border border-border-light bg-bg-white text-text-primary cursor-pointer"
                            >
                              {columns.map(c => (
                                <option key={String(c._id || c.key)} value={String(activeSpace ? (c._id || c.key) : c.category)}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-2.5 w-28">
                            <select
                              value={task.priority}
                              disabled={!canManage}
                              onChange={(e) => onInlineUpdate(task, { priority: e.target.value })}
                              className="w-full px-2 py-1 text-[11px] font-semibold rounded-lg border border-border-light bg-bg-white text-text-primary cursor-pointer disabled:opacity-60"
                            >
                              <option value="urgent">Urgent</option>
                              <option value="high">Tinggi</option>
                              <option value="normal">Biasa</option>
                              <option value="low">Rendah</option>
                            </select>
                          </td>
                          <td className="px-2 py-2.5 w-20">
                            <select
                              value={task.storyPoints || 0}
                              disabled={!canManage}
                              onChange={(e) => onInlineUpdate(task, { storyPoints: Number(e.target.value) })}
                              className="w-full px-1.5 py-1 text-[11px] font-mono rounded-lg border border-border-light bg-bg-white text-text-primary cursor-pointer disabled:opacity-60"
                            >
                              {STORY_POINT_OPTIONS.map(pt => (
                                <option key={pt} value={pt}>{pt} pt</option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-2.5 w-28">
                            <div className="flex -space-x-1.5">
                              {assignees.slice(0, 3).map(u => (
                                <span
                                  key={u._id}
                                  title={u.fullName}
                                  className="w-6 h-6 rounded-full bg-primary/15 text-primary border border-bg-white text-[10px] font-bold flex items-center justify-center uppercase"
                                >
                                  {(u.fullName || '?').slice(0, 1)}
                                </span>
                              ))}
                              {assignees.length === 0 && (
                                <span className="text-[11px] text-text-muted italic">-</span>
                              )}
                            </div>
                          </td>
                          <td className="pl-2 pr-4 py-2.5 w-32 whitespace-nowrap font-mono tabular-nums">
                            <div className="flex items-center justify-between gap-1.5">
                              {task.dueDate ? (
                                <span className={`inline-flex items-center gap-1 ${isOverdue ? 'text-rose-600 font-bold' : 'text-text-secondary'}`}>
                                  {isOverdue ? <AlertTriangle size={11} /> : <Calendar size={11} className="text-text-muted" />}
                                  {formatWIBDate(task.dueDate, { day: 'numeric', month: 'short' })}
                                </span>
                              ) : (
                                <span className="text-text-muted">-</span>
                              )}
                              {onShareWhatsApp && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onShareWhatsApp([task]);
                                  }}
                                  className="p-1 rounded-md text-text-muted hover:text-emerald-600 hover:bg-emerald-500/10 cursor-pointer shrink-0"
                                  title="Kirim ke WhatsApp"
                                >
                                  <MessageCircle size={13} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {group.tasks.length === 0 && (
                      <tr>
                        <td colSpan={8} className="px-4 py-3 text-xs text-text-muted italic">
                          Tidak ada tugas di grup ini.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
                </div>

                {/* Inline quick create */}
                {canManage && (!group.column || group.column.category !== 'done') && (
                  <div className="flex items-center gap-2 px-4 py-2 border-t border-border-light/60 bg-bg-secondary/20">
                    <Plus size={13} className="text-text-muted shrink-0" />
                    <input
                      type="text"
                      value={quickTitleByGroup[group.key] || ''}
                      onChange={(e) => setQuickTitleByGroup(prev => ({ ...prev, [group.key]: e.target.value }))}
                      onKeyDown={async (e) => {
                        if (e.key === 'Enter' && (quickTitleByGroup[group.key] || '').trim()) {
                          const title = quickTitleByGroup[group.key].trim();
                          setQuickTitleByGroup(prev => ({ ...prev, [group.key]: '' }));
                          await onQuickCreate(title, group.column);
                        }
                      }}
                      placeholder="Ketik judul lalu Enter untuk tambah tugas..."
                      className="flex-1 text-xs bg-transparent text-text-primary placeholder:text-text-muted focus:outline-none"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
