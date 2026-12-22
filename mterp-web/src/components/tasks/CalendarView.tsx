import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, AlertTriangle } from 'lucide-react';
import { TaskData, TaskSpace, getTaskColumn } from '../../types/tasks';

interface CalendarViewProps {
  tasks: TaskData[];
  activeSpace: TaskSpace | null;
  onTaskClick: (task: TaskData) => void;
}

const WEEKDAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

export const CalendarView: React.FC<CalendarViewProps> = ({
  tasks,
  activeSpace,
  onTaskClick,
}) => {
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells: Array<number | null> = [];
  for (let i = 0; i < firstDay; i += 1) cells.push(null);
  for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);

  const today = new Date();
  const isToday = (day: number) =>
    day === today.getDate() && month === today.getMonth() && year === today.getFullYear();

  const tasksForDay = (day: number) => {
    return tasks.filter(t => {
      if (!t.dueDate) return false;
      const d = new Date(t.dueDate);
      return d.getFullYear() === year && d.getMonth() === month && d.getDate() === day;
    });
  };

  const monthLabel = cursor.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  const unscheduled = tasks.filter(t => !t.dueDate);

  return (
    <div className="bg-bg-white border border-border-light rounded-2xl overflow-hidden flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border-light">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCursor(new Date(year, month - 1, 1))}
            className="p-1.5 rounded-lg hover:bg-bg-secondary text-text-secondary cursor-pointer"
          >
            <ChevronLeft size={16} />
          </button>
          <h2 className="text-sm font-extrabold text-text-primary m-0 min-w-[140px] text-center capitalize">
            {monthLabel}
          </h2>
          <button
            type="button"
            onClick={() => setCursor(new Date(year, month + 1, 1))}
            className="p-1.5 rounded-lg hover:bg-bg-secondary text-text-secondary cursor-pointer"
          >
            <ChevronRight size={16} />
          </button>
        </div>
        <button
          type="button"
          onClick={() => setCursor(new Date(today.getFullYear(), today.getMonth(), 1))}
          className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-border-light hover:bg-bg-secondary text-text-secondary cursor-pointer"
        >
          Hari Ini
        </button>
      </div>

      {/* Weekday headers */}
      <div className="grid grid-cols-7 border-b border-border-light bg-bg-secondary/50">
        {WEEKDAYS.map(day => (
          <div key={day} className="px-2 py-2 text-[11px] font-bold text-text-muted text-center uppercase">
            {day}
          </div>
        ))}
      </div>

      {/* Month grid */}
      <div className="grid grid-cols-7">
        {cells.map((day, idx) => {
          const dayTasks = day ? tasksForDay(day) : [];
          return (
            <div
              key={idx}
              className={`min-h-[108px] p-1.5 border-r border-b border-border-light/70 flex flex-col gap-1 ${
                day ? 'bg-bg-white' : 'bg-bg-secondary/25'
              }`}
            >
              {day && (
                <div className="flex items-center justify-between px-1">
                  <span
                    className={`text-[11px] font-mono font-bold w-6 h-6 flex items-center justify-center rounded-full ${
                      isToday(day) ? 'bg-primary text-white' : 'text-text-secondary'
                    }`}
                  >
                    {day}
                  </span>
                  {dayTasks.length > 0 && (
                    <span className="text-[10px] font-mono text-text-muted">{dayTasks.length}</span>
                  )}
                </div>
              )}
              <div className="flex flex-col gap-1 overflow-y-auto max-h-[80px]">
                {dayTasks.slice(0, 4).map(task => {
                  const col = getTaskColumn(task, activeSpace);
                  const isOverdue = task.status !== 'completed' && new Date(task.dueDate!).getTime() < Date.now();
                  return (
                    <button
                      key={task._id}
                      type="button"
                      onClick={() => onTaskClick(task)}
                      className="text-left px-1.5 py-1 rounded-md text-[10px] font-semibold truncate cursor-pointer transition-opacity hover:opacity-85 flex items-center gap-1 border"
                      style={{
                        backgroundColor: `${col?.color || '#3b82f6'}18`,
                        borderColor: `${col?.color || '#3b82f6'}40`,
                        color: 'var(--text-primary)',
                      }}
                      title={`${task.issueKey ? `${task.issueKey} ` : ''}${task.title}`}
                    >
                      {isOverdue && <AlertTriangle size={9} className="text-rose-500 shrink-0" />}
                      <span className="truncate">{task.title}</span>
                    </button>
                  );
                })}
                {dayTasks.length > 4 && (
                  <span className="text-[10px] text-text-muted px-1 font-semibold">
                    +{dayTasks.length - 4} lagi
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Unscheduled bar */}
      {unscheduled.length > 0 && (
        <div className="px-4 py-2.5 border-t border-border-light bg-bg-secondary/40 text-xs text-text-muted">
          <span className="font-semibold text-text-secondary">{unscheduled.length}</span> tugas belum memiliki tenggat waktu.
        </div>
      )}
    </div>
  );
};
