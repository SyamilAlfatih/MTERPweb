import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  MessageSquare,
  MessageCircle,
  History,
  Paperclip,
  CheckSquare,
  Plus,
  Trash2,
  Send,
  Camera,
  Bell,
  Upload,
  GitBranch,
  ArrowLeft,
} from 'lucide-react';
import { PhotoView } from 'react-photo-view';
import {
  Sprint,
  STORY_POINT_OPTIONS,
  TaskActivity,
  TaskColumn,
  TaskComment,
  TaskData,
  TaskSpace,
  TaskUserRef,
  UNIFIED_COLUMNS,
  getTaskAssignees,
  getTaskColumn,
  getTaskSprintId,
} from '../../types/tasks';
import {
  getTaskComments,
  addTaskComment,
  deleteTaskComment,
  getTaskActivity,
  uploadTaskAttachment,
  deleteTaskAttachment,
  getTaskSubtasks,
  createTaskSubtask,
  moveTask,
} from '../../api/tasks.api';
import api from '../../api/api';
import { getImageUrl } from '../../utils/image';
import { formatDate as formatWIBDate } from '../../utils/date';
import { notify } from '../../utils/feedback';

interface TaskDetailDrawerProps {
  task: TaskData | null;
  activeSpace: TaskSpace | null;
  sprints: Sprint[];
  users: TaskUserRef[];
  currentUserId?: string;
  canManage: boolean;
  onClose: () => void;
  onUpdate: (task: TaskData, patch: Record<string, unknown>) => Promise<void>;
  onMoveColumn: (task: TaskData, col: TaskColumn) => Promise<void>;
  onRequestEvidence: (task: TaskData) => void;
  onDelete: (task: TaskData) => Promise<void>;
  onSendReminder: (task: TaskData) => Promise<void>;
  onTaskReplaced: (updated: TaskData) => void;
  onShareWhatsApp?: (task: TaskData) => void;
  onOpenTask?: (task: TaskData) => void;
  onParentStatsChanged?: (parentId: string, stats: { childTaskCount: number; childTaskDoneCount: number; progress: number }) => void;
}

export const TaskDetailDrawer: React.FC<TaskDetailDrawerProps> = ({
  task,
  activeSpace,
  sprints,
  users,
  currentUserId,
  canManage,
  onClose,
  onUpdate,
  onMoveColumn,
  onRequestEvidence,
  onDelete,
  onSendReminder,
  onTaskReplaced,
  onShareWhatsApp,
  onOpenTask,
  onParentStatsChanged,
}) => {
  const [tab, setTab] = useState<'comments' | 'activity'>('comments');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [newSubtask, setNewSubtask] = useState('');
  const [childTasks, setChildTasks] = useState<TaskData[]>([]);
  const [newChildTitle, setNewChildTitle] = useState('');
  const [addingChild, setAddingChild] = useState(false);
  const [comments, setComments] = useState<TaskComment[]>([]);
  const [activities, setActivities] = useState<TaskActivity[]>([]);
  const [commentBody, setCommentBody] = useState('');
  const [sendingComment, setSendingComment] = useState(false);
  const [uploading, setUploading] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!task) return;
    setTitle(task.title);
    setDescription(task.description || '');
    getTaskComments(task._id).then(setComments).catch(() => setComments([]));
    getTaskActivity(task._id).then(setActivities).catch(() => setActivities([]));
    if (!task.parentTaskId) {
      getTaskSubtasks(task._id).then(setChildTasks).catch(() => setChildTasks([]));
    } else {
      setChildTasks([]);
    }
  }, [task?._id, task?.parentTaskId]);

  if (!task) return null;

  const columns = activeSpace?.columns?.length
    ? [...activeSpace.columns].sort((a, b) => a.order - b.order)
    : UNIFIED_COLUMNS;
  const currentCol = getTaskColumn(task, activeSpace);
  const assignees = getTaskAssignees(task);
  const assigneeIds = assignees.map(u => u._id);
  const subtasks = task.subtasks || [];
  const spaceLabels = activeSpace?.labels || [];

  const handleToggleAssignee = async (userId: string) => {
    const exists = assigneeIds.includes(userId);
    const next = exists ? assigneeIds.filter(id => id !== userId) : [...assigneeIds, userId];
    await onUpdate(task, { assignees: next });
  };

  const handleToggleLabel = async (name: string, color: string) => {
    const existing = task.labels || [];
    const has = existing.some(l => l.name === name);
    const next = has ? existing.filter(l => l.name !== name) : [...existing, { name, color }];
    await onUpdate(task, { labels: next });
  };

  const handleAddSubtask = async () => {
    if (!newSubtask.trim()) return;
    const next = [...subtasks, { title: newSubtask.trim(), isCompleted: false }];
    setNewSubtask('');
    await onUpdate(task, { subtasks: next });
  };

  const handleToggleSubtask = async (idx: number) => {
    const next = subtasks.map((s, i) =>
      i === idx ? { ...s, isCompleted: !s.isCompleted, completedAt: !s.isCompleted ? new Date().toISOString() : undefined } : s
    );
    const doneCount = next.filter(s => s.isCompleted).length;
    const progress = next.length > 0 ? Math.min(task.completionEvidence?.photoUrl ? 100 : 99, Math.round((doneCount / next.length) * 100)) : 0;
    await onUpdate(task, { subtasks: next, progress });
  };

  const handleDeleteSubtask = async (idx: number) => {
    const next = subtasks.filter((_, i) => i !== idx);
    await onUpdate(task, { subtasks: next });
  };

  const handleSendComment = async () => {
    if (!commentBody.trim()) return;
    setSendingComment(true);
    try {
      const created = await addTaskComment(task._id, commentBody.trim());
      setComments(prev => [...prev, created]);
      setCommentBody('');
      onTaskReplaced({ ...task, commentCount: (task.commentCount || 0) + 1 });
      getTaskActivity(task._id).then(setActivities).catch(() => {});
    } catch (err: any) {
      notify(err.response?.data?.msg || 'Gagal mengirim komentar.');
    } finally {
      setSendingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      await deleteTaskComment(task._id, commentId);
      setComments(prev => prev.filter(c => c._id !== commentId));
      onTaskReplaced({ ...task, commentCount: Math.max(0, (task.commentCount || 1) - 1) });
    } catch (err: any) {
      notify(err.response?.data?.msg || 'Gagal menghapus komentar.');
    }
  };

  const handleUploadAttachment = async (file: File) => {
    setUploading(true);
    try {
      const updated = await uploadTaskAttachment(task._id, file);
      onTaskReplaced(updated);
      getTaskActivity(task._id).then(setActivities).catch(() => {});
    } catch (err: any) {
      notify(err.response?.data?.msg || 'Gagal mengunggah lampiran.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemoveAttachment = async (attachmentId: string) => {
    try {
      const updated = await deleteTaskAttachment(task._id, attachmentId);
      onTaskReplaced(updated);
    } catch (err: any) {
      notify(err.response?.data?.msg || 'Gagal menghapus lampiran.');
    }
  };

  const handleAddChildTask = async () => {
    if (!newChildTitle.trim() || task.parentTaskId) return;
    setAddingChild(true);
    try {
      const { subtask, parentStats } = await createTaskSubtask(task._id, { title: newChildTitle.trim() });
      setChildTasks(prev => [...prev, subtask]);
      setNewChildTitle('');
      if (parentStats) {
        onTaskReplaced({ ...task, ...parentStats });
        onParentStatsChanged?.(task._id, parentStats);
      }
      getTaskActivity(task._id).then(setActivities).catch(() => {});
    } catch (err: any) {
      notify(err.response?.data?.msg || 'Gagal menambahkan subtugas.');
    } finally {
      setAddingChild(false);
    }
  };

  const handleToggleChildDone = async (child: TaskData) => {
    const targetCategory = child.status === 'completed' ? 'todo' : 'done';
    const targetCol = columns.find(c => c.category === targetCategory);
    try {
      const updated = await moveTask(child._id, { columnId: activeSpace ? targetCol?._id : targetCategory });
      setChildTasks(prev => {
        const next = prev.map(c => (c._id === updated._id ? updated : c));
        const doneCount = next.filter(c => c.status === 'completed').length;
        const stats = {
          childTaskCount: next.length,
          childTaskDoneCount: doneCount,
          progress: task.status === 'completed' ? 100 : (next.length > 0 ? Math.min(99, Math.round((doneCount / next.length) * 100)) : task.progress || 0),
        };
        onTaskReplaced({ ...task, ...stats });
        onParentStatsChanged?.(task._id, stats);
        return next;
      });
    } catch (err: any) {
      notify(err.response?.data?.msg || 'Gagal mengubah status subtugas.');
    }
  };

  const handleOpenParent = async () => {
    if (!task.parentTaskId || !onOpenTask) return;
    try {
      const res = await api.get(`/tasks/${task.parentTaskId}`);
      onOpenTask(res.data);
    } catch {
      notify('Gagal membuka tugas induk.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[950] flex items-end sm:items-stretch justify-end bg-black/40 backdrop-blur-xs animate-sheet-fade"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-2xl bg-bg-white h-[92dvh] sm:h-full rounded-t-3xl sm:rounded-none shadow-2xl border-t sm:border-t-0 sm:border-l border-border-light flex flex-col overflow-hidden animate-sheet-up sm:animate-drawer-in pb-[var(--safe-bottom)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border-light bg-bg-secondary/40 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {task.parentTaskId && onOpenTask && (
              <button
                type="button"
                onClick={handleOpenParent}
                className="pressable inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-primary/10 text-primary cursor-pointer shrink-0"
                title="Kembali ke tugas induk"
              >
                <ArrowLeft size={12} />
                Induk
              </button>
            )}
            {task.issueKey && (
              <span className="px-2 py-0.5 rounded-lg text-xs font-mono font-bold bg-bg-white border border-border-light text-text-secondary">
                {task.issueKey}
              </span>
            )}
            <span className="text-xs text-text-muted truncate">
              {task.scope === 'office' ? task.department : task.projectId?.nama}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onShareWhatsApp && (
              <button
                type="button"
                onClick={() => onShareWhatsApp(task)}
                className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-500/10 cursor-pointer"
                title="Kirim ke WhatsApp"
              >
                <MessageCircle size={16} />
              </button>
            )}
            {canManage && assignees.length > 0 && task.status !== 'completed' && (
              <button
                type="button"
                onClick={() => onSendReminder(task)}
                className="p-1.5 rounded-lg text-amber-600 hover:bg-amber-500/10 cursor-pointer"
                title="Kirim pengingat"
              >
                <Bell size={16} />
              </button>
            )}
            {canManage && (
              <button
                type="button"
                onClick={() => onDelete(task)}
                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-500/10 cursor-pointer"
                title="Hapus tugas"
              >
                <Trash2 size={16} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-bg-secondary cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-5">
          {/* Title & Description */}
          <div className="flex flex-col gap-2">
            <input
              type="text"
              value={title}
              disabled={!canManage}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => {
                if (canManage && title.trim() && title.trim() !== task.title) {
                  onUpdate(task, { title: title.trim() });
                }
              }}
              className="text-lg font-extrabold text-text-primary bg-transparent border border-transparent focus:border-primary/40 rounded-lg px-1.5 py-1 -mx-1.5 focus:outline-none"
            />
            <textarea
              value={description}
              disabled={!canManage}
              onChange={(e) => setDescription(e.target.value)}
              onBlur={() => {
                if (canManage && description !== (task.description || '')) {
                  onUpdate(task, { description });
                }
              }}
              rows={3}
              placeholder="Tambahkan deskripsi atau detail teknis pekerjaan..."
              className="w-full text-xs text-text-secondary bg-bg-secondary/40 border border-border-light rounded-xl p-3 focus:outline-none focus:border-primary resize-none"
            />
          </div>

          {/* Fields Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3.5 rounded-2xl bg-bg-secondary/40 border border-border-light">
            <label className="flex flex-col gap-1 text-[11px] font-bold text-text-muted">
              Status / Kolom
              <select
                value={activeSpace ? String(currentCol?._id || '') : (currentCol?.category || 'todo')}
                onChange={(e) => {
                  const target = columns.find(c =>
                    activeSpace ? String(c._id) === e.target.value : c.category === e.target.value
                  );
                  if (target) onMoveColumn(task, target);
                }}
                className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-border-light bg-bg-white text-text-primary"
              >
                {columns.map(c => (
                  <option key={String(c._id || c.key)} value={String(activeSpace ? (c._id || c.key) : c.category)}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-[11px] font-bold text-text-muted">
              Prioritas
              <select
                value={task.priority}
                disabled={!canManage}
                onChange={(e) => onUpdate(task, { priority: e.target.value })}
                className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-border-light bg-bg-white text-text-primary disabled:opacity-60"
              >
                <option value="urgent">Urgent</option>
                <option value="high">Tinggi</option>
                <option value="normal">Biasa</option>
                <option value="low">Rendah</option>
              </select>
            </label>

            <label className="flex flex-col gap-1 text-[11px] font-bold text-text-muted">
              Story Points
              <select
                value={task.storyPoints || 0}
                disabled={!canManage}
                onChange={(e) => onUpdate(task, { storyPoints: Number(e.target.value) })}
                className="px-2.5 py-1.5 text-xs font-mono font-semibold rounded-lg border border-border-light bg-bg-white text-text-primary disabled:opacity-60"
              >
                {STORY_POINT_OPTIONS.map(pt => (
                  <option key={pt} value={pt}>{pt} pt</option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-[11px] font-bold text-text-muted">
              Tenggat Waktu
              <input
                type="date"
                disabled={!canManage}
                value={task.dueDate ? new Date(task.dueDate).toISOString().slice(0, 10) : ''}
                onChange={(e) => onUpdate(task, { dueDate: e.target.value || null })}
                className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-border-light bg-bg-white text-text-primary disabled:opacity-60"
              />
            </label>

            {sprints.length > 0 && (
              <label className="flex flex-col gap-1 text-[11px] font-bold text-text-muted col-span-2">
                Sprint
                <select
                  value={getTaskSprintId(task) || 'backlog'}
                  disabled={!canManage}
                  onChange={(e) => onUpdate(task, { sprintId: e.target.value === 'backlog' ? null : e.target.value })}
                  className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-border-light bg-bg-white text-text-primary disabled:opacity-60"
                >
                  <option value="backlog">Backlog</option>
                  {sprints.map(sp => (
                    <option key={sp._id} value={sp._id}>
                      {sp.name} ({sp.status})
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {/* Multi-assignee */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-bold text-text-primary">Pelaksana ({assignees.length})</span>
            <div className="flex flex-wrap gap-1.5">
              {assignees.map(u => (
                <span
                  key={u._id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-primary/10 text-primary"
                >
                  {u.fullName}
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => handleToggleAssignee(u._id)}
                      className="hover:opacity-70 cursor-pointer"
                    >
                      <X size={11} />
                    </button>
                  )}
                </span>
              ))}
              {canManage && (
                <select
                  value=""
                  onChange={(e) => {
                    if (e.target.value) handleToggleAssignee(e.target.value);
                  }}
                  className="px-2.5 py-1 rounded-full text-xs border border-dashed border-border-medium bg-transparent text-text-muted cursor-pointer"
                >
                  <option value="">+ Tambah orang</option>
                  {users.filter(u => !assigneeIds.includes(u._id)).map(u => (
                    <option key={u._id} value={u._id}>{u.fullName}</option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* Labels */}
          {spaceLabels.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold text-text-primary">Label</span>
              <div className="flex flex-wrap gap-1.5">
                {spaceLabels.map(label => {
                  const active = (task.labels || []).some(l => l.name === label.name);
                  return (
                    <button
                      key={label.name}
                      type="button"
                      disabled={!canManage}
                      onClick={() => handleToggleLabel(label.name, label.color)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer transition-opacity border ${
                        active ? 'text-white border-transparent' : 'bg-bg-secondary text-text-secondary border-border-light opacity-60 hover:opacity-100'
                      }`}
                      style={active ? { backgroundColor: label.color } : undefined}
                    >
                      {label.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Completion Evidence */}
          <div className="p-3.5 rounded-2xl border border-border-light bg-bg-secondary/30 flex items-center justify-between gap-3">
            {task.completionEvidence?.photoUrl ? (
              <div className="flex items-center gap-3 min-w-0">
                <PhotoView src={getImageUrl(task.completionEvidence.photoUrl)}>
                  <img
                    src={getImageUrl(task.completionEvidence.photoUrl)}
                    alt="Bukti selesai"
                    className="w-14 h-14 rounded-xl object-cover border border-border-light cursor-pointer shrink-0"
                  />
                </PhotoView>
                <div className="min-w-0">
                  <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                    <Camera size={13} />
                    Bukti Penyelesaian Terverifikasi
                  </span>
                  {task.completionEvidence.notes && (
                    <p className="text-[11px] text-text-muted m-0 mt-0.5 truncate">
                      {task.completionEvidence.notes}
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between w-full gap-2 flex-wrap">
                <span className="text-xs text-text-muted">
                  {task.parentTaskId
                    ? 'Bukti foto / catatan bersifat opsional untuk subtugas.'
                    : 'Bukti foto wajib diunggah untuk menyelesaikan tugas ini.'}
                </span>
                <button
                  type="button"
                  onClick={() => onRequestEvidence(task)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer hover:bg-emerald-700"
                >
                  <Camera size={13} />
                  Unggah Bukti
                </button>
              </div>
            )}
          </div>

          {/* Child Subtugas (1-level Jira-style Task records) */}
          {!task.parentTaskId && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-text-primary flex items-center gap-1.5">
                  <GitBranch size={14} className="text-primary" />
                  Subtugas ({childTasks.filter(c => c.status === 'completed').length}/{childTasks.length})
                </span>
                {childTasks.length > 0 && (
                  <span className="text-[11px] font-mono text-text-muted">
                    {Math.round((childTasks.filter(c => c.status === 'completed').length / childTasks.length) * 100)}%
                  </span>
                )}
              </div>

              {childTasks.length > 0 && (
                <div className="h-1.5 rounded-full bg-bg-secondary overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-[width] duration-200"
                    style={{
                      width: `${Math.round((childTasks.filter(c => c.status === 'completed').length / childTasks.length) * 100)}%`,
                    }}
                  />
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                {childTasks.map(child => {
                  const childDone = child.status === 'completed';
                  return (
                    <div
                      key={child._id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-bg-secondary/40 border border-border-light/70"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <input
                          type="checkbox"
                          checked={childDone}
                          onChange={() => handleToggleChildDone(child)}
                          className="rounded border-border-medium cursor-pointer shrink-0"
                        />
                        <button
                          type="button"
                          onClick={() => onOpenTask?.(child)}
                          className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          {child.issueKey && (
                            <span className="text-[10px] font-mono font-bold text-text-muted shrink-0">
                              {child.issueKey}
                            </span>
                          )}
                          <span className={`text-xs font-semibold truncate ${childDone ? 'line-through text-text-muted' : 'text-text-primary hover:text-primary'}`}>
                            {child.title}
                          </span>
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {child.dueDate && (
                          <span className="text-[10px] font-mono text-text-muted">
                            {formatWIBDate(child.dueDate, { day: 'numeric', month: 'short' })}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
                {childTasks.length === 0 && (
                  <p className="text-[11px] text-text-muted italic m-0">Belum ada subtugas.</p>
                )}
              </div>

              {canManage && (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newChildTitle}
                    onChange={(e) => setNewChildTitle(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') handleAddChildTask(); }}
                    placeholder="Tambah subtugas baru..."
                    className="flex-1 px-3 py-1.5 text-xs rounded-xl border border-border-light bg-bg-secondary/40 text-text-primary"
                  />
                  <button
                    type="button"
                    onClick={handleAddChildTask}
                    disabled={!newChildTitle.trim() || addingChild}
                    className="pressable px-2.5 py-1.5 rounded-xl bg-primary text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
                    title="Tambah subtugas"
                  >
                    <Plus size={14} />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Subtasks / Checklists */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-text-primary flex items-center gap-1.5">
                <CheckSquare size={14} className="text-primary" />
                Checklist ({subtasks.filter(s => s.isCompleted).length}/{subtasks.length})
              </span>
            </div>
            <div className="flex flex-col gap-1.5">
              {subtasks.map((st, idx) => (
                <div key={st._id || idx} className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-bg-secondary/40 border border-border-light/70">
                  <label className="flex items-center gap-2 text-xs text-text-primary flex-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={st.isCompleted}
                      onChange={() => handleToggleSubtask(idx)}
                      className="rounded border-border-medium cursor-pointer"
                    />
                    <span className={st.isCompleted ? 'line-through text-text-muted' : ''}>
                      {st.title}
                    </span>
                  </label>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => handleDeleteSubtask(idx)}
                      className="text-text-muted hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newSubtask}
                onChange={(e) => setNewSubtask(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleAddSubtask(); }}
                placeholder="Tambah item checklist..."
                className="flex-1 px-3 py-1.5 text-xs rounded-xl border border-border-light bg-bg-secondary/40 text-text-primary"
              />
              <button
                type="button"
                onClick={handleAddSubtask}
                disabled={!newSubtask.trim()}
                className="px-2.5 py-1.5 rounded-xl bg-bg-secondary border border-border-light text-xs font-semibold hover:bg-bg-white disabled:opacity-40 cursor-pointer"
              >
                <Plus size={14} />
              </button>
            </div>
          </div>

          {/* Attachments */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-text-primary flex items-center gap-1.5">
                <Paperclip size={14} className="text-primary" />
                Lampiran ({task.attachments?.length || 0})
              </span>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-bg-secondary border border-border-light text-[11px] font-semibold hover:bg-bg-white cursor-pointer"
              >
                <Upload size={12} />
                {uploading ? 'Mengunggah...' : 'Unggah'}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleUploadAttachment(file);
                }}
              />
            </div>
            {(task.attachments || []).length > 0 && (
              <div className="flex flex-col gap-1.5">
                {(task.attachments || []).map(att => (
                  <div key={att._id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-border-light bg-bg-secondary/40 text-xs">
                    <a
                      href={getImageUrl(att.url)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-primary font-semibold truncate hover:underline"
                    >
                      {att.filename}
                    </a>
                    <button
                      type="button"
                      onClick={() => handleRemoveAttachment(att._id)}
                      className="text-text-muted hover:text-rose-600 cursor-pointer shrink-0"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Comments / Activity tabs */}
          <div className="border-t border-border-light pt-4 flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setTab('comments')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                  tab === 'comments' ? 'bg-primary/10 text-primary' : 'text-text-muted hover:bg-bg-secondary'
                }`}
              >
                <MessageSquare size={13} />
                Komentar ({comments.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('activity')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                  tab === 'activity' ? 'bg-primary/10 text-primary' : 'text-text-muted hover:bg-bg-secondary'
                }`}
              >
                <History size={13} />
                Aktivitas ({activities.length})
              </button>
            </div>

            {tab === 'comments' ? (
              <div className="flex flex-col gap-2.5">
                {comments.map(c => (
                  <div key={c._id} className="p-3 rounded-xl bg-bg-secondary/40 border border-border-light/70">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-text-primary">{c.author?.fullName || 'Pengguna'}</span>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] text-text-muted font-mono">
                          {formatWIBDate(c.createdAt, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                        </span>
                        {(c.author?._id === currentUserId || canManage) && (
                          <button
                            type="button"
                            onClick={() => handleDeleteComment(c._id)}
                            className="text-text-muted hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 size={11} />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-xs text-text-secondary m-0 mt-1 whitespace-pre-wrap">{c.body}</p>
                  </div>
                ))}
                {comments.length === 0 && (
                  <p className="text-xs text-text-muted italic m-0">Belum ada komentar.</p>
                )}
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={commentBody}
                    onChange={(e) => setCommentBody(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) handleSendComment(); }}
                    placeholder="Tulis komentar..."
                    className="flex-1 px-3 py-2 text-xs rounded-xl border border-border-light bg-bg-white text-text-primary focus:outline-none focus:border-primary"
                  />
                  <button
                    type="button"
                    onClick={handleSendComment}
                    disabled={sendingComment || !commentBody.trim()}
                    className="p-2 rounded-xl bg-primary text-white disabled:opacity-40 cursor-pointer"
                  >
                    <Send size={14} />
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {activities.map(act => (
                  <div key={act._id} className="flex items-start justify-between gap-2 text-xs py-1.5 border-b border-border-light/60 last:border-b-0">
                    <div>
                      <span className="font-semibold text-text-primary">{act.actor?.fullName || 'Sistem'}</span>{' '}
                      <span className="text-text-secondary">{act.summary}</span>
                    </div>
                    <span className="text-[10px] font-mono text-text-muted shrink-0">
                      {formatWIBDate(act.createdAt, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                ))}
                {activities.length === 0 && (
                  <p className="text-xs text-text-muted italic m-0">Belum ada riwayat aktivitas.</p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
