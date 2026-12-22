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
  const [selectedDay, setSelectedDay] = useState<number | null>(() => new Date().getDate());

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
          const isSelected = day !== null && selectedDay === day;
          return (
            <div
              key={idx}
              onClick={() => { if (day) setSelectedDay(day); }}
              className={`min-h-[68px] sm:min-h-[108px] p-1 sm:p-1.5 border-r border-b border-border-light/70 flex flex-col gap-1 transition-colors ${
                day ? 'bg-bg-white cursor-pointer sm:cursor-default' : 'bg-bg-secondary/25'
              } ${isSelected ? 'ring-1 ring-inset ring-primary/40 bg-primary/[0.03] sm:ring-0 sm:bg-bg-white' : ''}`}
            >
              {day && (
                <div className="flex items-center justify-between px-0.5 sm:px-1">
                  <span
                    className={`text-[11px] font-mono font-bold w-6 h-6 flex items-center justify-center rounded-full ${
                      isToday(day) ? 'bg-primary text-white' : 'text-text-secondary'
                    }`}
                  >
                    {day}
                  </span>
                  {dayTasks.length > 0 && (
                    <span className="hidden sm:inline text-[10px] font-mono text-text-muted">{dayTasks.length}</span>
                  )}
                </div>
              )}

              {/* Mobile dots (<sm) */}
              {day && dayTasks.length > 0 && (
                <div className="flex sm:hidden flex-wrap gap-1 px-1 pt-0.5">
                  {dayTasks.slice(0, 4).map(task => {
                    const col = getTaskColumn(task, activeSpace);
                    return (
                      <span
                        key={task._id}
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: col?.color || '#3b82f6' }}
                      />
                    );
                  })}
                  {dayTasks.length > 4 && (
                    <span className="text-[9px] font-mono text-text-muted leading-none">+{dayTasks.length - 4}</span>
                  )}
                </div>
              )}

              {/* Desktop task chips (sm+) */}
              <div className="hidden sm:flex flex-col gap-1 overflow-y-auto max-h-[80px]">
                {dayTasks.slice(0, 4).map(task => {
                  const col = getTaskColumn(task, activeSpace);
                  const isOverdue = task.status !== 'completed' && new Date(task.dueDate!).getTime() < Date.now();
                  return (
                    <button
                      key={task._id}
                      type="button"
                      onClick={() => onTaskClick(task)}
                      className="pressable text-left px-1.5 py-1 rounded-md text-[10px] font-semibold truncate cursor-pointer flex items-center gap-1 border"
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

      {/* Mobile Selected-Day Agenda (<sm) */}
      {selectedDay && (
        <div className="sm:hidden border-t border-border-light bg-bg-secondary/30 p-3 flex flex-col gap-2">
          <div className="text-xs font-extrabold text-text-primary">
            {selectedDay} {monthLabel}
          </div>
          {tasksForDay(selectedDay).length === 0 ? (
            <span className="text-xs text-text-muted italic">Tidak ada tenggat pada tanggal ini.</span>
          ) : (
            <div className="flex flex-col gap-1.5">
              {tasksForDay(selectedDay).map(task => {
                const col = getTaskColumn(task, activeSpace);
                return (
                  <button
                    key={task._id}
                    type="button"
                    onClick={() => onTaskClick(task)}
                    className="pressable flex items-center justify-between gap-2 p-2.5 rounded-xl bg-bg-white border border-border-light text-left cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-text-primary truncate">{task.title}</div>
                      {task.issueKey && (
                        <div className="text-[10px] font-mono text-text-muted">{task.issueKey}</div>
                      )}
                    </div>
                    <span
                      className="px-2 py-0.5 rounded-md text-[10px] font-bold text-white shrink-0"
                      style={{ backgroundColor: col?.color || '#3b82f6' }}
                    >
                      {col?.name || task.status}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Unscheduled bar */}
      {unscheduled.length > 0 && (
        <div className="px-4 py-2.5 border-t border-border-light bg-bg-secondary/40 text-xs text-text-muted">
          <span className="font-semibold text-text-secondary">{unscheduled.length}</span> tugas belum memiliki tenggat waktu.
        </div>
      )}
    </div>
  );
};
