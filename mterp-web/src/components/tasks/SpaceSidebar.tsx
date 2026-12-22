import React, { useState } from 'react';
import {
  Layers,
  User,
  FolderKanban,
  Building2,
  Settings2,
  Zap,
  ChevronLeft,
  ChevronRight,
  Menu,
  X,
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
  const [mobileOpen, setMobileOpen] = useState(false);
  const projectSpaces = spaces.filter(s => s.scope === 'project');
  const officeSpaces = spaces.filter(s => s.scope === 'office');

  const handleSelect = (next: ActiveSpaceSelection) => {
    onSelectSpace(next);
    setMobileOpen(false);
  };

  const renderNavList = () => (
    <div className="flex flex-col gap-4">
      {/* Overview views */}
      <div className="flex flex-col gap-1">
        <button
          type="button"
          onClick={() => handleSelect('all')}
          className={`pressable flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
            selectedSpace === 'all'
              ? 'bg-primary/10 text-primary'
              : 'text-text-secondary [@media(hover:hover)_and_(pointer:fine)]:hover:bg-bg-secondary [@media(hover:hover)_and_(pointer:fine)]:hover:text-text-primary'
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
          onClick={() => handleSelect('my')}
          className={`pressable flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
            selectedSpace === 'my'
              ? 'bg-primary/10 text-primary'
              : 'text-text-secondary [@media(hover:hover)_and_(pointer:fine)]:hover:bg-bg-secondary [@media(hover:hover)_and_(pointer:fine)]:hover:text-text-primary'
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
                className={`group flex items-center justify-between gap-1 px-2 py-1.5 rounded-xl text-xs transition-colors duration-150 ${
                  isActive
                    ? 'bg-primary/10 text-primary font-semibold'
                    : 'text-text-secondary [@media(hover:hover)_and_(pointer:fine)]:hover:bg-bg-secondary [@media(hover:hover)_and_(pointer:fine)]:hover:text-text-primary'
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleSelect(space._id)}
                  className="pressable flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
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
                        setMobileOpen(false);
                        onOpenSettings(space);
                      }}
                      className="p-1 rounded-md opacity-100 lg:opacity-0 lg:group-hover:opacity-100 text-text-muted hover:text-text-primary hover:bg-bg-white cursor-pointer transition-opacity duration-150"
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
                className={`group flex items-center justify-between gap-1 px-2 py-1.5 rounded-xl text-xs transition-colors duration-150 ${
                  isActive
                    ? 'bg-primary/10 text-primary font-semibold'
                    : 'text-text-secondary [@media(hover:hover)_and_(pointer:fine)]:hover:bg-bg-secondary [@media(hover:hover)_and_(pointer:fine)]:hover:text-text-primary'
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleSelect(space._id)}
                  className="pressable flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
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
                        setMobileOpen(false);
                        onOpenSettings(space);
                      }}
                      className="p-1 rounded-md opacity-100 lg:opacity-0 lg:group-hover:opacity-100 text-text-muted hover:text-text-primary hover:bg-bg-white cursor-pointer transition-opacity duration-150"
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
    </div>
  );

  return (
    <>
      {/* Mobile (<lg): Compact single-row horizontal chip bar + drawer trigger */}
      <div className="flex lg:hidden items-center gap-1.5 w-full overflow-x-auto no-scrollbar pb-0.5 touch-pan-x">
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className="pressable inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-bg-white border border-border-light text-xs font-bold text-text-primary shrink-0 cursor-pointer"
        >
          <Menu size={14} />
          <span>Spaces</span>
        </button>

        <button
          type="button"
          onClick={() => handleSelect('all')}
          className={`pressable inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold shrink-0 cursor-pointer border ${
            selectedSpace === 'all'
              ? 'bg-primary text-white border-primary'
              : 'bg-bg-white text-text-secondary border-border-light'
          }`}
        >
          <span>Semua</span>
          <span className="font-mono text-[10px] opacity-80">{totalTasks}</span>
        </button>

        <button
          type="button"
          onClick={() => handleSelect('my')}
          className={`pressable inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold shrink-0 cursor-pointer border ${
            selectedSpace === 'my'
              ? 'bg-primary text-white border-primary'
              : 'bg-bg-white text-text-secondary border-border-light'
          }`}
        >
          <span>Saya</span>
          <span className="font-mono text-[10px] opacity-80">{myTasksCount}</span>
        </button>

        {spaces.map(space => {
          const isActive = selectedSpace === space._id;
          return (
            <button
              key={space._id}
              type="button"
              onClick={() => handleSelect(space._id)}
              className={`pressable inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold shrink-0 cursor-pointer border ${
                isActive
                  ? 'bg-primary text-white border-primary'
                  : 'bg-bg-white text-text-secondary border-border-light'
              }`}
            >
              <span className="font-mono text-[10px] opacity-80">{space.keyPrefix}</span>
              <span className="max-w-[120px] truncate">
                {space.scope === 'office' ? (space.department || space.name) : space.name}
              </span>
            </button>
          );
        })}
      </div>

      {/* Mobile Spaces bottom sheet / drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-[1050] bg-black/45 backdrop-blur-xs flex items-end sm:items-center sm:justify-center animate-sheet-fade lg:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <div
            className="w-full sm:max-w-md max-h-[82vh] bg-bg-white border-t sm:border border-border-light rounded-t-3xl sm:rounded-2xl p-4 pb-[max(1rem,var(--safe-bottom))] overflow-y-auto animate-sheet-up flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-border-light">
              <span className="text-sm font-extrabold text-text-primary">Pilih Space</span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="pressable p-1.5 rounded-lg text-text-muted hover:text-text-primary cursor-pointer"
                aria-label="Tutup"
              >
                <X size={18} />
              </button>
            </div>
            {renderNavList()}
          </div>
        </div>
      )}

      {/* Desktop (lg+): Sticky collapsible left rail */}
      {collapsed ? (
        <aside className="hidden lg:flex flex-col items-center gap-2 py-3 px-1.5 w-12 shrink-0 bg-bg-white border border-border-light rounded-2xl h-fit sticky top-4">
          <button
            type="button"
            onClick={onToggleCollapse}
            className="pressable p-2 rounded-xl text-text-muted hover:text-text-primary hover:bg-bg-secondary cursor-pointer"
            title="Tampilkan sidebar Spaces"
          >
            <ChevronRight size={16} />
          </button>
          <button
            type="button"
            onClick={() => handleSelect('all')}
            className={`pressable p-2 rounded-xl cursor-pointer ${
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
            onClick={() => handleSelect('my')}
            className={`pressable p-2 rounded-xl cursor-pointer ${
              selectedSpace === 'my'
                ? 'bg-primary text-white'
                : 'text-text-secondary hover:bg-bg-secondary'
            }`}
            title={`Tugas Saya (${myTasksCount})`}
          >
            <User size={16} />
          </button>
        </aside>
      ) : (
        <aside className="hidden lg:flex w-64 shrink-0 bg-bg-white border border-border-light rounded-2xl p-3 flex-col gap-3 h-fit sticky top-4">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-extrabold uppercase tracking-wider text-text-muted">
              Spaces
            </span>
            <button
              type="button"
              onClick={onToggleCollapse}
              className="pressable inline-flex p-1 rounded-lg text-text-muted hover:text-text-primary hover:bg-bg-secondary cursor-pointer"
              title="Ciutkan sidebar"
            >
              <ChevronLeft size={15} />
            </button>
          </div>
          {renderNavList()}
        </aside>
      )}
    </>
  );
};
