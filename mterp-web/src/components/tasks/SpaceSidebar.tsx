import React from 'react';
import {
  Layers,
  User,
  FolderKanban,
  Building2,
  Settings2,
  Zap,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { TaskSpace } from '../../types/tasks';

export type ActiveSpaceSelection = 'all' | 'my' | string;

interface SpaceSidebarProps {
  spaces: TaskSpace[];
  selectedSpace: ActiveSpaceSelection;
  onSelectSpace: (space: ActiveSpaceSelection) => void;
  totalTasks: number;
  myTasksCount: number;
  canManage: boolean;
  onOpenSettings: (space: TaskSpace) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export const SpaceSidebar: React.FC<SpaceSidebarProps> = ({
  spaces,
  selectedSpace,
  onSelectSpace,
  totalTasks,
  myTasksCount,
  canManage,
  onOpenSettings,
  collapsed,
  onToggleCollapse,
}) => {
  const projectSpaces = spaces.filter(s => s.scope === 'project');
  const officeSpaces = spaces.filter(s => s.scope === 'office');

  if (collapsed) {
    return (
      <aside className="hidden lg:flex flex-col items-center gap-2 py-3 px-1.5 w-12 shrink-0 bg-bg-white border border-border-light rounded-2xl h-fit sticky top-4">
        <button
          type="button"
          onClick={onToggleCollapse}
          className="p-2 rounded-xl text-text-muted hover:text-text-primary hover:bg-bg-secondary cursor-pointer transition-colors"
          title="Tampilkan sidebar Spaces"
        >
          <ChevronRight size={16} />
        </button>
        <button
          type="button"
          onClick={() => onSelectSpace('all')}
          className={`p-2 rounded-xl cursor-pointer transition-colors ${
            selectedSpace === 'all'
              ? 'bg-primary text-white'
              : 'text-text-secondary hover:bg-bg-secondary'
          }`}
          title={`Semua Tugas (${totalTasks})`}
        >
          <Layers size={16} />
        </button>
        <button
          type="button"
          onClick={() => onSelectSpace('my')}
          className={`p-2 rounded-xl cursor-pointer transition-colors ${
            selectedSpace === 'my'
              ? 'bg-primary text-white'
              : 'text-text-secondary hover:bg-bg-secondary'
          }`}
          title={`Tugas Saya (${myTasksCount})`}
        >
          <User size={16} />
        </button>
      </aside>
    );
  }

  return (
    <aside className="w-full lg:w-64 shrink-0 bg-bg-white border border-border-light rounded-2xl p-3 flex flex-col gap-4 h-fit lg:sticky lg:top-4">
      <div className="flex items-center justify-between px-1">
        <span className="text-xs font-extrabold uppercase tracking-wider text-text-muted">
          Spaces
        </span>
        <button
          type="button"
          onClick={onToggleCollapse}
          className="hidden lg:inline-flex p-1 rounded-lg text-text-muted hover:text-text-primary hover:bg-bg-secondary cursor-pointer transition-colors"
          title="Ciutkan sidebar"
        >
          <ChevronLeft size={15} />
        </button>
      </div>

      {/* Overview views */}
      <div className="flex flex-col gap-1">
        <button
          type="button"
          onClick={() => onSelectSpace('all')}
          className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
            selectedSpace === 'all'
              ? 'bg-primary/10 text-primary'
              : 'text-text-secondary hover:bg-bg-secondary hover:text-text-primary'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <Layers size={15} className="shrink-0" />
            <span className="truncate">Semua Tugas</span>
          </span>
          <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-md bg-bg-secondary text-text-muted">
            {totalTasks}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onSelectSpace('my')}
          className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
            selectedSpace === 'my'
              ? 'bg-primary/10 text-primary'
              : 'text-text-secondary hover:bg-bg-secondary hover:text-text-primary'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <User size={15} className="shrink-0" />
            <span className="truncate">Tugas Saya</span>
          </span>
          <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-md bg-bg-secondary text-text-muted">
            {myTasksCount}
          </span>
        </button>
      </div>

      {/* Project spaces */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-1.5 px-2 text-[11px] font-bold uppercase tracking-wider text-text-muted">
          <FolderKanban size={12} />
          <span>Proyek ({projectSpaces.length})</span>
        </div>
        <div className="flex flex-col gap-0.5 max-h-60 overflow-y-auto pr-0.5">
          {projectSpaces.length === 0 && (
            <span className="px-2.5 py-1.5 text-xs text-text-muted italic">
              Belum ada space proyek
            </span>
          )}
          {projectSpaces.map(space => {
            const isActive = selectedSpace === space._id;
            return (
              <div
                key={space._id}
                className={`group flex items-center justify-between gap-1 px-2 py-1.5 rounded-xl text-xs transition-colors ${
                  isActive
                    ? 'bg-primary/10 text-primary font-semibold'
                    : 'text-text-secondary hover:bg-bg-secondary hover:text-text-primary'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectSpace(space._id)}
                  className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <span className="px-1 py-0.5 rounded text-[10px] font-mono font-bold bg-bg-secondary text-text-secondary border border-border-light shrink-0">
                    {space.keyPrefix}
                  </span>
                  <span className="truncate">{space.name}</span>
                  {space.activeSprint && (
                    <span title={`Sprint aktif: ${space.activeSprint.name}`}>
                      <Zap size={11} className="text-amber-500 shrink-0" />
                    </span>
                  )}
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  {canManage && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenSettings(space);
                      }}
                      className="p-1 rounded-md opacity-0 group-hover:opacity-100 text-text-muted hover:text-text-primary hover:bg-bg-white cursor-pointer transition-opacity"
                      title="Atur kolom & label"
                    >
                      <Settings2 size={12} />
                    </button>
                  )}
                  <span className="text-[11px] font-mono tabular-nums text-text-muted min-w-[18px] text-right">
                    {space.taskCounts?.open ?? 0}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Office department spaces */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-1.5 px-2 text-[11px] font-bold uppercase tracking-wider text-text-muted">
          <Building2 size={12} />
          <span>Kantor ({officeSpaces.length})</span>
        </div>
        <div className="flex flex-col gap-0.5 max-h-56 overflow-y-auto pr-0.5">
          {officeSpaces.map(space => {
            const isActive = selectedSpace === space._id;
            return (
              <div
                key={space._id}
                className={`group flex items-center justify-between gap-1 px-2 py-1.5 rounded-xl text-xs transition-colors ${
                  isActive
                    ? 'bg-primary/10 text-primary font-semibold'
                    : 'text-text-secondary hover:bg-bg-secondary hover:text-text-primary'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectSpace(space._id)}
                  className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <span className="px-1 py-0.5 rounded text-[10px] font-mono font-bold bg-bg-secondary text-text-secondary border border-border-light shrink-0">
                    {space.keyPrefix}
                  </span>
                  <span className="truncate">{space.department || space.name}</span>
                  {space.activeSprint && (
                    <span title={`Sprint aktif: ${space.activeSprint.name}`}>
                      <Zap size={11} className="text-amber-500 shrink-0" />
                    </span>
                  )}
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  {canManage && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenSettings(space);
                      }}
                      className="p-1 rounded-md opacity-0 group-hover:opacity-100 text-text-muted hover:text-text-primary hover:bg-bg-white cursor-pointer transition-opacity"
                      title="Atur kolom & label"
                    >
                      <Settings2 size={12} />
                    </button>
                  )}
                  <span className="text-[11px] font-mono tabular-nums text-text-muted min-w-[18px] text-right">
                    {space.taskCounts?.open ?? 0}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
};
