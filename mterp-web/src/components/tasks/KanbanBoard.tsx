import React, { useState } from 'react';
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  useDroppable,
  closestCorners,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Plus,
  MessageSquare,
  Paperclip,
  CheckSquare,
  Calendar,
  AlertTriangle,
  Camera,
  MessageCircle,
  GitBranch,
} from 'lucide-react';
import {
  TaskColumn,
  TaskData,
  TaskSpace,
  UNIFIED_COLUMNS,
  getTaskAssignees,
  getTaskColumn,
} from '../../types/tasks';
import { formatDate as formatWIBDate } from '../../utils/date';

interface KanbanBoardProps {
  tasks: TaskData[];
  activeSpace: TaskSpace | null;
  canManage: boolean;
  onTaskClick: (task: TaskData) => void;
  onMoveTask: (task: TaskData, targetColumn: TaskColumn) => Promise<void>;
  onQuickCreate: (title: string, column: TaskColumn) => Promise<void>;
  onShareWhatsApp?: (task: TaskData) => void;
}

const PRIORITY_STYLE: Record<string, { dot: string; label: string }> = {
  urgent: { dot: 'bg-rose-500', label: 'Urgent' },
  high: { dot: 'bg-amber-500', label: 'Tinggi' },
  normal: { dot: 'bg-sky-500', label: 'Biasa' },
  low: { dot: 'bg-slate-400', label: 'Rendah' },
};

function TaskCardContent({
  task,
  onClick,
  onShareWhatsApp,
}: {
  task: TaskData;
  onClick?: () => void;
  onShareWhatsApp?: (task: TaskData) => void;
}) {
  const assignees = getTaskAssignees(task);
  const subtasksTotal = task.subtasks?.length || 0;
  const subtasksDone = task.subtasks?.filter(s => s.isCompleted).length || 0;
  const childTotal = task.childTaskCount || 0;
  const childDone = task.childTaskDoneCount || 0;
  const childPct = childTotal > 0 ? Math.round((childDone / childTotal) * 100) : 0;
  const priorityInfo = PRIORITY_STYLE[task.priority] || PRIORITY_STYLE.normal;

  const isDone = task.status === 'completed';
  const diffHours = task.dueDate ? (new Date(task.dueDate).getTime() - Date.now()) / 36e5 : null;
  const isOverdue = !isDone && diffHours !== null && diffHours < 0;

  return (
    <div
      onClick={onClick}
      className="pressable bg-bg-white border border-border-light rounded-xl p-3 shadow-2xs [@media(hover:hover)_and_(pointer:fine)]:hover:shadow-md [@media(hover:hover)_and_(pointer:fine)]:hover:border-border-medium cursor-pointer flex flex-col gap-2"
    >
      {/* Top row: Issue key + Priority + Story Points */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${priorityInfo.dot}`}
            title={`Prioritas: ${priorityInfo.label}`}
          />
          {task.issueKey && (
            <span className="text-[11px] font-mono font-bold text-text-muted truncate">
              {task.issueKey}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {onShareWhatsApp && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onShareWhatsApp(task);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className="p-0.5 rounded text-text-muted hover:text-emerald-600 hover:bg-emerald-500/10 cursor-pointer transition-colors"
              title="Kirim ke WhatsApp"
            >
              <MessageCircle size={12} />
            </button>
          )}
          {task.completionEvidence?.photoUrl && (
            <span
              className="p-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
              title="Bukti foto terverifikasi"
            >
              <Camera size={11} />
            </span>
          )}
          {(task.storyPoints || 0) > 0 && (
            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono font-extrabold bg-bg-secondary text-text-secondary border border-border-light">
              {task.storyPoints} pt
            </span>
          )}
        </div>
      </div>

      {/* Title */}
      <p className="text-xs font-semibold text-text-primary leading-snug m-0 line-clamp-2">
        {task.title}
      </p>

      {/* Labels */}
      {task.labels && task.labels.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {task.labels.slice(0, 3).map((label, i) => (
            <span
              key={`${label.name}-${i}`}
              className="px-1.5 py-0.5 rounded text-[10px] font-bold text-white leading-none"
              style={{ backgroundColor: label.color }}
            >
              {label.name}
            </span>
          ))}
        </div>
      )}

      {/* Child subtugas progress bar */}
      {childTotal > 0 && (
        <div className="flex items-center gap-2">
          <div className="flex-1 h-1 rounded-full bg-bg-secondary overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-500 transition-[width] duration-200"
              style={{ width: `${childPct}%` }}
            />
          </div>
          <span className="text-[10px] font-mono text-text-muted shrink-0">
            {childPct}%
          </span>
        </div>
      )}

      {/* Meta footer */}
      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-border-light/70">
        <div className="flex items-center gap-2 text-[11px] text-text-muted">
          {task.dueDate && (
            <span
              className={`inline-flex items-center gap-1 font-mono tabular-nums ${
                isOverdue ? 'text-rose-600 font-bold' : ''
              }`}
            >
              {isOverdue ? <AlertTriangle size={11} /> : <Calendar size={11} />}
              {formatWIBDate(task.dueDate, { day: 'numeric', month: 'short' })}
            </span>
          )}
          {childTotal > 0 && (
            <span
              className="inline-flex items-center gap-0.5 font-mono text-primary font-semibold"
              title={`${childDone}/${childTotal} subtugas selesai`}
            >
              <GitBranch size={11} />
              {childDone}/{childTotal}
            </span>
          )}
          {subtasksTotal > 0 && (
            <span className="inline-flex items-center gap-0.5 font-mono">
              <CheckSquare size={11} />
              {subtasksDone}/{subtasksTotal}
            </span>
          )}
          {(task.commentCount || 0) > 0 && (
            <span className="inline-flex items-center gap-0.5 font-mono">
              <MessageSquare size={11} />
              {task.commentCount}
            </span>
          )}
          {task.attachments && task.attachments.length > 0 && (
            <span className="inline-flex items-center gap-0.5 font-mono">
              <Paperclip size={11} />
              {task.attachments.length}
            </span>
          )}
        </div>

        {/* Multi-assignee avatars */}
        {assignees.length > 0 && (
          <div className="flex -space-x-1.5 shrink-0">
            {assignees.slice(0, 3).map(u => (
              <span
                key={u._id}
                title={u.fullName}
                className="w-5 h-5 rounded-full bg-primary/15 text-primary border border-bg-white text-[10px] font-bold flex items-center justify-center uppercase"
              >
                {(u.fullName || '?').slice(0, 1)}
              </span>
            ))}
            {assignees.length > 3 && (
              <span className="w-5 h-5 rounded-full bg-bg-secondary text-text-secondary border border-bg-white text-[9px] font-bold flex items-center justify-center">
                +{assignees.length - 3}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function SortableTaskCard({
  task,
  onClick,
  onShareWhatsApp,
}: {
  task: TaskData;
  onClick: () => void;
  onShareWhatsApp?: (task: TaskData) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task._id,
    data: { type: 'task', task },
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  };

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners}>
      <TaskCardContent task={task} onClick={onClick} onShareWhatsApp={onShareWhatsApp} />
    </div>
  );
}

function DroppableColumn({
  column,
  tasks,
  canManage,
  onTaskClick,
  onQuickCreate,
  onShareWhatsApp,
}: {
  column: TaskColumn;
  tasks: TaskData[];
  canManage: boolean;
  onTaskClick: (task: TaskData) => void;
  onQuickCreate: (title: string, column: TaskColumn) => Promise<void>;
  onShareWhatsApp?: (task: TaskData) => void;
}) {
  const colId = String(column._id || column.key);
  const { setNodeRef, isOver } = useDroppable({
    id: `col:${colId}`,
    data: { type: 'column', column },
  });

  const [adding, setAdding] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [creating, setCreating] = useState(false);

  const isWipExceeded = column.wipLimit > 0 && tasks.length > column.wipLimit;
  const totalPoints = tasks.reduce((s, t) => s + (t.storyPoints || 0), 0);

  const handleAdd = async () => {
    if (!newTitle.trim()) return;
    setCreating(true);
    try {
      await onQuickCreate(newTitle.trim(), column);
      setNewTitle('');
      setAdding(false);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      ref={setNodeRef}
      className={`w-[82vw] max-w-[300px] sm:w-[285px] snap-start shrink-0 rounded-2xl border p-2.5 flex flex-col gap-2.5 min-h-[340px] sm:min-h-[420px] transition-[background-color,border-color] duration-150 ${
        isOver
          ? 'bg-primary/5 border-primary/40'
          : 'bg-bg-secondary/50 border-border-light'
      }`}
    >
      {/* Column Header */}
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: column.color }}
          />
          <span className="text-xs font-extrabold text-text-primary truncate">
            {column.name}
          </span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold ${
              isWipExceeded
                ? 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                : 'bg-bg-white text-text-muted border border-border-light'
            }`}
          >
            {tasks.length}
            {column.wipLimit > 0 ? `/${column.wipLimit}` : ''}
          </span>
        </div>
        {totalPoints > 0 && (
          <span className="text-[10px] font-mono text-text-muted shrink-0">
            {totalPoints} pt
          </span>
        )}
      </div>

      {/* Cards */}
      <SortableContext items={tasks.map(t => t._id)} strategy={verticalListSortingStrategy}>
        <div className="flex flex-col gap-2 flex-1">
          {tasks.map(task => (
            <SortableTaskCard
              key={task._id}
              task={task}
              onClick={() => onTaskClick(task)}
              onShareWhatsApp={onShareWhatsApp}
            />
          ))}
        </div>
      </SortableContext>

      {/* Inline quick-add */}
      {canManage && column.category !== 'done' && (
        adding ? (
          <div className="flex flex-col gap-1.5 bg-bg-white border border-primary/40 rounded-xl p-2">
            <input
              type="text"
              autoFocus
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAdd();
                if (e.key === 'Escape') { setAdding(false); setNewTitle(''); }
              }}
              placeholder="Judul tugas baru..."
              className="w-full text-xs bg-transparent text-text-primary focus:outline-none"
            />
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => { setAdding(false); setNewTitle(''); }}
                className="px-2 py-1 text-[11px] font-semibold text-text-muted hover:text-text-primary cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleAdd}
                disabled={creating || !newTitle.trim()}
                className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-primary text-white disabled:opacity-50 cursor-pointer"
              >
                {creating ? '...' : 'Tambah'}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-text-muted hover:text-text-primary hover:bg-bg-white/70 cursor-pointer transition-colors"
          >
            <Plus size={14} />
            Tambah tugas
          </button>
        )
      )}
    </div>
  );
}

export const KanbanBoard: React.FC<KanbanBoardProps> = ({
  tasks,
  activeSpace,
  canManage,
  onTaskClick,
  onMoveTask,
  onQuickCreate,
  onShareWhatsApp,
}) => {
  const [activeTask, setActiveTask] = useState<TaskData | null>(null);

  const columns = activeSpace?.columns?.length
    ? [...activeSpace.columns].sort((a, b) => a.order - b.order)
    : UNIFIED_COLUMNS;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const getTasksForColumn = (col: TaskColumn) => {
    return tasks
      .filter(task => {
        const resolved = getTaskColumn(task, activeSpace);
        if (activeSpace) {
          return String(resolved?._id || resolved?.key) === String(col._id || col.key);
        }
        return resolved?.category === col.category;
      })
      .sort((a, b) => (a.boardOrder ?? 0) - (b.boardOrder ?? 0));
  };

  const handleDragStart = (event: DragStartEvent) => {
    const task = event.active.data.current?.task as TaskData | undefined;
    if (task) setActiveTask(task);
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    setActiveTask(null);
    const { active, over } = event;
    if (!over) return;

    const draggedTask = tasks.find(t => t._id === active.id);
    if (!draggedTask) return;

    let targetCol: TaskColumn | undefined;
    const overId = String(over.id);

    if (overId.startsWith('col:')) {
      const colKey = overId.slice(4);
      targetCol = columns.find(c => String(c._id || c.key) === colKey);
    } else {
      const overTask = tasks.find(t => t._id === overId);
      if (overTask) {
        const resolved = getTaskColumn(overTask, activeSpace);
        targetCol = columns.find(c =>
          activeSpace
            ? String(c._id || c.key) === String(resolved?._id || resolved?.key)
            : c.category === resolved?.category
        );
      }
    }

    if (!targetCol) return;
    const currentCol = getTaskColumn(draggedTask, activeSpace);
    const isSameCol = activeSpace
      ? String(currentCol?._id || currentCol?.key) === String(targetCol._id || targetCol.key)
      : currentCol?.category === targetCol.category;

    if (isSameCol) return;
    await onMoveTask(draggedTask, targetCol);
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <div className="flex gap-3 overflow-x-auto pb-4 items-start snap-x snap-mandatory sm:snap-none scroll-px-3 overscroll-x-contain touch-pan-x">
        {columns.map(column => (
          <DroppableColumn
            key={String(column._id || column.key)}
            column={column}
            tasks={getTasksForColumn(column)}
            canManage={canManage}
            onTaskClick={onTaskClick}
            onQuickCreate={onQuickCreate}
            onShareWhatsApp={onShareWhatsApp}
          />
        ))}
      </div>

      <DragOverlay>
        {activeTask ? (
          <div className="w-[270px] rotate-1 opacity-95">
            <TaskCardContent task={activeTask} />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
};
