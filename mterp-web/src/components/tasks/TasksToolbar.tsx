import React from 'react';
import {
  Kanban,
  List,
  Calendar,
  Zap,
  Search,
  Plus,
  RotateCcw,
  Settings2,
  Download,
  X,
} from 'lucide-react';
import {
  ListGroupBy,
  Sprint,
  TaskPriority,
  TaskSpace,
  TaskUserRef,
  TaskViewMode,
} from '../../types/tasks';
import { Button } from '../shared';

interface TasksToolbarProps {
  title: string;
  subtitle?: string;
  activeSpace: TaskSpace | null;
  activeSprint: Sprint | null;
  sprints: Sprint[];
  users: TaskUserRef[];
  viewMode: TaskViewMode;
  onViewModeChange: (mode: TaskViewMode) => void;
  groupBy: ListGroupBy;
  onGroupByChange: (g: ListGroupBy) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  sprintFilter: string;
  onSprintFilterChange: (id: string) => void;
  priorityFilter: TaskPriority | 'all';
  onPriorityFilterChange: (p: TaskPriority | 'all') => void;
  assigneeFilter: string;
  onAssigneeFilterChange: (id: string) => void;
  labelFilter: string;
  onLabelFilterChange: (name: string) => void;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  canManage: boolean;
  isRefreshing: boolean;
  onRefresh: () => void;
  onExportCSV: () => void;
  onCreateTask: () => void;
  onOpenBoardSettings: () => void;
}

const VIEW_TABS: Array<{ id: TaskViewMode; label: string; icon: React.ComponentType<{ size?: number }> }> = [
  { id: 'board', label: 'Board', icon: Kanban },
  { id: 'list', label: 'List', icon: List },
  { id: 'calendar', label: 'Calendar', icon: Calendar },
  { id: 'scrum', label: 'Scrum', icon: Zap },
];

export const TasksToolbar: React.FC<TasksToolbarProps> = ({
  title,
  subtitle,
  activeSpace,
  activeSprint,
  sprints,
  users,
  viewMode,
  onViewModeChange,
  groupBy,
  onGroupByChange,
  searchQuery,
  onSearchChange,
  sprintFilter,
  onSprintFilterChange,
  priorityFilter,
  onPriorityFilterChange,
  assigneeFilter,
  onAssigneeFilterChange,
  labelFilter,
  onLabelFilterChange,
  hasActiveFilters,
  onResetFilters,
  canManage,
  isRefreshing,
  onRefresh,
  onExportCSV,
  onCreateTask,
  onOpenBoardSettings,
}) => {
  const spaceLabels = activeSpace?.labels || [];

  return (
    <div className="bg-bg-white border border-border-light rounded-2xl p-3.5 sm:p-4 flex flex-col gap-3">
      {/* Top Row: Title + Actions */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-black text-text-primary m-0 tracking-tight truncate">
              {title}
            </h1>
            {activeSpace && (
              <span className="px-2 py-0.5 rounded-lg text-[11px] font-mono font-bold bg-bg-secondary text-text-secondary border border-border-light">
                {activeSpace.keyPrefix}
              </span>
            )}
            {activeSprint && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                <Zap size={11} />
                {activeSprint.name}
              </span>
            )}
          </div>
          {subtitle && (
            <p className="text-xs text-text-muted mt-0.5 mb-0">{subtitle}</p>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {canManage && activeSpace && (
            <Button
              title="Kolom"
              icon={Settings2}
              onClick={onOpenBoardSettings}
              variant="outline"
              size="small"
            />
          )}
          <Button
            title="Segarkan"
            icon={RotateCcw}
            onClick={onRefresh}
            loading={isRefreshing}
            variant="outline"
            size="small"
          />
          <Button
            title="CSV"
            icon={Download}
            onClick={onExportCSV}
            variant="secondary"
            size="small"
          />
          {canManage && (
            <Button
              title="Tugas Baru"
              icon={Plus}
              onClick={onCreateTask}
              variant="primary"
              size="small"
            />
          )}
        </div>
      </div>

      {/* Bottom Row: View Switcher + Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-border-light">
        {/* View tabs: full-width equal grid on mobile, inline pill on sm+ */}
        <div className="grid grid-cols-4 sm:inline-flex items-center gap-1 p-1 rounded-xl bg-bg-secondary border border-border-light w-full sm:w-auto shrink-0">
          {VIEW_TABS.map(tab => {
            const Icon = tab.icon;
            const active = viewMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onViewModeChange(tab.id)}
                className={`pressable inline-flex items-center justify-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  active
                    ? 'bg-bg-white text-text-primary shadow-xs'
                    : 'text-text-muted [@media(hover:hover)_and_(pointer:fine)]:hover:text-text-primary'
                }`}
              >
                <Icon size={14} />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Search & Filters: horizontally scrollable single row on mobile */}
        <div className="flex items-center gap-2 flex-nowrap sm:flex-wrap flex-1 sm:justify-end overflow-x-auto no-scrollbar pb-0.5 sm:pb-0 touch-pan-x">
          <div className="relative flex-1 min-w-[165px] max-w-[260px] shrink-0 sm:shrink">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Cari key, judul..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-border-light bg-bg-secondary/60 text-text-primary placeholder:text-text-muted focus:outline-none focus:border-primary focus:bg-bg-white transition-colors"
            />
          </div>

          {viewMode === 'list' && (
            <select
              value={groupBy}
              onChange={(e) => onGroupByChange(e.target.value as ListGroupBy)}
              className="px-2.5 py-1.5 text-xs rounded-xl border border-border-light bg-bg-secondary/60 text-text-primary focus:outline-none focus:border-primary shrink-0"
              title="Kelompokkan daftar"
            >
              <option value="column">Grup: Status</option>
              <option value="priority">Grup: Prioritas</option>
              <option value="assignee">Grup: Pelaksana</option>
              <option value="sprint">Grup: Sprint</option>
            </select>
          )}

          {sprints.length > 0 && viewMode !== 'scrum' && (
            <select
              value={sprintFilter}
              onChange={(e) => onSprintFilterChange(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-xl border border-border-light bg-bg-secondary/60 text-text-primary focus:outline-none focus:border-primary shrink-0"
            >
              <option value="all">Semua Sprint</option>
              <option value="backlog">Backlog saja</option>
              {sprints.map(sp => (
                <option key={sp._id} value={sp._id}>
                  {sp.name} {sp.status === 'active' ? '(Aktif)' : ''}
                </option>
              ))}
            </select>
          )}

          <select
            value={priorityFilter}
            onChange={(e) => onPriorityFilterChange(e.target.value as TaskPriority | 'all')}
            className="px-2.5 py-1.5 text-xs rounded-xl border border-border-light bg-bg-secondary/60 text-text-primary focus:outline-none focus:border-primary shrink-0"
          >
            <option value="all">Semua Prioritas</option>
            <option value="urgent">Urgent</option>
            <option value="high">Tinggi</option>
            <option value="normal">Biasa</option>
            <option value="low">Rendah</option>
          </select>

          {users.length > 0 && (
            <select
              value={assigneeFilter}
              onChange={(e) => onAssigneeFilterChange(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-xl border border-border-light bg-bg-secondary/60 text-text-primary focus:outline-none focus:border-primary max-w-[150px] shrink-0"
            >
              <option value="all">Semua Orang</option>
              <option value="unassigned">Belum Ditugaskan</option>
              {users.map(u => (
                <option key={u._id} value={u._id}>{u.fullName}</option>
              ))}
            </select>
          )}

          {spaceLabels.length > 0 && (
            <select
              value={labelFilter}
              onChange={(e) => onLabelFilterChange(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-xl border border-border-light bg-bg-secondary/60 text-text-primary focus:outline-none focus:border-primary max-w-[130px] shrink-0"
            >
              <option value="all">Semua Label</option>
              {spaceLabels.map(l => (
                <option key={l.name} value={l.name}>{l.name}</option>
              ))}
            </select>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-500/10 cursor-pointer transition-colors"
            >
              <X size={13} />
              Reset
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
