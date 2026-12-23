import { useState, useEffect, useMemo } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { X, Plus, ClipboardList } from 'lucide-react';
import api, { sendTaskReminder } from '../api/api';
import {
  bulkUpdateTasks,
  createTask,
  createTaskSubtask,
  deleteTask,
  getSprints,
  getTaskSpaces,
  getTasks,
  moveTask,
  updateTask,
} from '../api/tasks.api';
import { useAuth } from '../contexts/AuthContext';
import { AriaLiveRegion, Button, EmptyState } from '../components/shared';
import { SpaceSidebar, ActiveSpaceSelection } from '../components/tasks/SpaceSidebar';
import { TasksToolbar } from '../components/tasks/TasksToolbar';
import { KanbanBoard } from '../components/tasks/KanbanBoard';
import { GroupedListView } from '../components/tasks/GroupedListView';
import { CalendarView } from '../components/tasks/CalendarView';
import { SprintBacklogView } from '../components/tasks/SprintBacklogView';
import { TaskDetailDrawer } from '../components/tasks/TaskDetailDrawer';
import { BoardSettingsModal } from '../components/tasks/BoardSettingsModal';
import { TaskCompletionModal } from '../components/tasks/TaskCompletionModal';
import { WhatsAppShareModal } from '../components/tasks/WhatsAppShareModal';
import {
  ListGroupBy,
  OFFICE_DEPARTMENTS,
  Sprint,
  STORY_POINT_OPTIONS,
  TaskColumn,
  TaskData,
  TaskPriority,
  TaskSpace,
  TaskUserRef,
  TaskViewMode,
  getTaskAssignees,
  getTaskSprintId,
} from '../types/tasks';
import { ProjectOption } from '../types';
import { formatDate as formatWIBDate } from '../utils/date';
import { notify } from '../utils/feedback';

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

export default function Tasks() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlProjectId = searchParams.get('projectId') || '';

  const [spaces, setSpaces] = useState<TaskSpace[]>([]);
  const [tasks, setTasks] = useState<TaskData[]>([]);
  const [sprints, setSprints] = useState<Sprint[]>([]);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [users, setUsers] = useState<TaskUserRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  // Persisted UI state
  const [selectedSpace, setSelectedSpace] = useState<ActiveSpaceSelection>('all');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [viewMode, setViewMode] = useState<TaskViewMode>(() => {
    const saved = localStorage.getItem('mterp_tasks_view_v2') as TaskViewMode | null;
    return saved && ['board', 'list', 'calendar', 'scrum'].includes(saved) ? saved : 'board';
  });
  const [groupBy, setGroupBy] = useState<ListGroupBy>('column');

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [sprintFilter, setSprintFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | 'all'>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');
  const [labelFilter, setLabelFilter] = useState<string>('all');

  // Selection & Modals
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeTask, setActiveTask] = useState<TaskData | null>(null);
  const [completingTask, setCompletingTask] = useState<TaskData | null>(null);
  const [whatsappShareTasks, setWhatsappShareTasks] = useState<TaskData[]>([]);
  const [settingsSpace, setSettingsSpace] = useState<TaskSpace | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    scope: 'project' as 'project' | 'office',
    projectId: urlProjectId,
    department: 'General',
    priority: 'normal' as TaskPriority,
    storyPoints: 0,
    sprintId: 'backlog',
    dueDate: '',
    assignees: [] as string[],
  });
  const [initialSubtasks, setInitialSubtasks] = useState<string[]>([]);
  const [newInitialSubtask, setNewInitialSubtask] = useState('');

  const canManage = Boolean(user?.role && TASK_MANAGE_ROLES.includes(user.role));

  const activeSpaceObj = useMemo(() => {
    if (selectedSpace === 'all' || selectedSpace === 'my') return null;
    return spaces.find(s => s._id === selectedSpace) || null;
  }, [spaces, selectedSpace]);

  const activeSprintObj = useMemo(
    () => sprints.find(s => s.status === 'active') || null,
    [sprints]
  );

  useEffect(() => {
    localStorage.setItem('mterp_tasks_view_v2', viewMode);
  }, [viewMode]);

  const loadAll = async (showSpinner = false) => {
    if (showSpinner) setIsRefreshing(true);
    try {
      setError(null);
      const [spacesData, tasksData] = await Promise.all([
        getTaskSpaces(),
        getTasks(),
      ]);
      setSpaces(spacesData);
      setTasks(tasksData);

      if (urlProjectId) {
        const match = spacesData.find(s => {
          const pId = typeof s.projectId === 'object' ? s.projectId?._id : s.projectId;
          return pId === urlProjectId;
        });
        if (match) setSelectedSpace(match._id);
      }
    } catch (err: any) {
      setError(err.response?.data?.msg || 'Gagal memuat data tugas.');
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadAll();
    if (canManage) {
      api.get('/projects').then(r => setProjects(r.data)).catch(() => {});
      api.get('/tasks/users/list').then(r => setUsers(r.data)).catch(() => {});
    }
  }, []);

  const refreshSprints = async (spaceId?: string | null) => {
    if (!spaceId) {
      setSprints([]);
      return;
    }
    try {
      const data = await getSprints(spaceId);
      setSprints(data);
    } catch {
      setSprints([]);
    }
  };

  useEffect(() => {
    refreshSprints(activeSpaceObj?._id || null);
    setSprintFilter('all');
    setLabelFilter('all');
    setSelectedIds([]);
  }, [activeSpaceObj?._id]);

  // Filtered tasks
  const filteredTasks = useMemo(() => {
    return tasks.filter(task => {
      if (selectedSpace === 'my') {
        const assignees = getTaskAssignees(task);
        if (!assignees.some(u => u._id === user?._id)) return false;
      } else if (activeSpaceObj) {
        const tSpaceId = typeof task.spaceId === 'object' ? task.spaceId?._id : task.spaceId;
        if (tSpaceId !== activeSpaceObj._id) return false;
      }

      if (sprintFilter === 'backlog') {
        if (getTaskSprintId(task)) return false;
      } else if (sprintFilter !== 'all') {
        if (getTaskSprintId(task) !== sprintFilter) return false;
      }

      if (priorityFilter !== 'all' && task.priority !== priorityFilter) return false;

      if (assigneeFilter === 'unassigned') {
        if (getTaskAssignees(task).length > 0) return false;
      } else if (assigneeFilter !== 'all') {
        if (!getTaskAssignees(task).some(u => u._id === assigneeFilter)) return false;
      }

      if (labelFilter !== 'all') {
        if (!(task.labels || []).some(l => l.name === labelFilter)) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hit =
          task.title?.toLowerCase().includes(q) ||
          task.description?.toLowerCase().includes(q) ||
          task.issueKey?.toLowerCase().includes(q) ||
          task.projectId?.nama?.toLowerCase().includes(q) ||
          task.department?.toLowerCase().includes(q);
        if (!hit) return false;
      }

      return true;
    });
  }, [tasks, selectedSpace, activeSpaceObj, sprintFilter, priorityFilter, assigneeFilter, labelFilter, searchQuery, user?._id]);

  const myTasksCount = useMemo(
    () => tasks.filter(t => getTaskAssignees(t).some(u => u._id === user?._id)).length,
    [tasks, user?._id]
  );

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    sprintFilter !== 'all' ||
    priorityFilter !== 'all' ||
    assigneeFilter !== 'all' ||
    labelFilter !== 'all';

  const replaceTask = (updated: TaskData) => {
    setTasks(prev => prev.map(t => (t._id === updated._id ? updated : t)));
    setActiveTask(prev => (prev && prev._id === updated._id ? updated : prev));
  };

  const handleMoveTask = async (task: TaskData, targetCol: TaskColumn) => {
    if (targetCol.category === 'done' && !task.parentTaskId && !task.completionEvidence?.photoUrl) {
      setCompletingTask(task);
      return;
    }
    try {
      const payload = activeSpaceObj
        ? { columnId: targetCol._id }
        : { columnId: targetCol.category };
      const updated = await moveTask(task._id, payload);
      replaceTask(updated);
      setAnnouncement(`Tugas "${task.title}" dipindahkan ke ${targetCol.name}.`);
      if (activeSpaceObj) refreshSprints(activeSpaceObj._id);
    } catch (err: any) {
      if (err.response?.data?.code === 'EVIDENCE_REQUIRED') {
        setCompletingTask(task);
        return;
      }
      notify(err.response?.data?.msg || 'Gagal memindahkan tugas.');
    }
  };

  const handleInlineUpdate = async (task: TaskData, patch: Record<string, unknown>) => {
    try {
      const updated = await updateTask(task._id, patch);
      replaceTask(updated);
      if (activeSpaceObj) refreshSprints(activeSpaceObj._id);
    } catch (err: any) {
      if (err.response?.data?.code === 'EVIDENCE_REQUIRED') {
        setCompletingTask(task);
        return;
      }
      notify(err.response?.data?.msg || 'Gagal memperbarui tugas.');
    }
  };

  const handleQuickCreate = async (title: string, column?: TaskColumn) => {
    const scope = activeSpaceObj?.scope === 'office' ? 'office' : 'project';
    const projectId =
      scope === 'project'
        ? (typeof activeSpaceObj?.projectId === 'object'
            ? activeSpaceObj.projectId?._id
            : activeSpaceObj?.projectId) || projects[0]?._id
        : undefined;

    if (scope === 'project' && !projectId) {
      notify('Pilih Space proyek atau buat proyek terlebih dahulu.');
      return;
    }

    try {
      const created = await createTask({
        title,
        scope,
        spaceId: activeSpaceObj?._id,
        projectId,
        department: activeSpaceObj?.department || 'General',
        columnId: activeSpaceObj ? column?._id : column?.category,
        sprintId: sprintFilter !== 'all' && sprintFilter !== 'backlog' ? sprintFilter : null,
      });
      setTasks(prev => [created, ...prev]);
      setAnnouncement(`Tugas "${created.title}" ditambahkan.`);
    } catch (err: any) {
      notify(err.response?.data?.msg || 'Gagal menambah tugas.');
    }
  };

  const handleBulkUpdate = async (payload: { columnId?: string; priority?: string; sprintId?: string | null }) => {
    try {
      const res = await bulkUpdateTasks({ taskIds: selectedIds, ...payload });
      if (res.skipped.length > 0) {
        notify(`${res.updatedCount} tugas diperbarui. ${res.skipped.length} tugas dilewati (butuh bukti foto untuk Done).`);
      } else {
        notify(`${res.updatedCount} tugas berhasil diperbarui.`);
      }
      setSelectedIds([]);
      await loadAll();
      if (activeSpaceObj) await refreshSprints(activeSpaceObj._id);
    } catch (err: any) {
      notify(err.response?.data?.msg || 'Gagal memperbarui tugas massal.');
    }
  };

  const handleDeleteTask = async (task: TaskData) => {
    if (!confirm(`Hapus tugas "${task.title}"?`)) return;
    try {
      await deleteTask(task._id);
      setTasks(prev => prev.filter(t => t._id !== task._id));
      setActiveTask(null);
      setAnnouncement(`Tugas "${task.title}" dihapus.`);
      if (activeSpaceObj) refreshSprints(activeSpaceObj._id);
    } catch (err: any) {
      notify(err.response?.data?.msg || 'Gagal menghapus tugas.');
    }
  };

  const handleSendReminder = async (task: TaskData) => {
    try {
      await sendTaskReminder(task._id);
      notify('Pengingat Web Push berhasil dikirim.');
    } catch (err: any) {
      notify(err.response?.data?.msg || 'Gagal mengirim pengingat.');
    }
  };

  const handleOpenCreateModal = () => {
    const scope = activeSpaceObj?.scope === 'office' ? 'office' : 'project';
    const defaultProjId =
      scope === 'project'
        ? (typeof activeSpaceObj?.projectId === 'object'
            ? activeSpaceObj.projectId?._id
            : activeSpaceObj?.projectId) || projects[0]?._id || ''
        : '';

    setFormData({
      title: '',
      description: '',
      scope,
      projectId: defaultProjId || '',
      department: activeSpaceObj?.department || 'General',
      priority: 'normal',
      storyPoints: 0,
      sprintId: activeSprintObj?._id || 'backlog',
      dueDate: '',
      assignees: [],
    });
    setInitialSubtasks([]);
    setNewInitialSubtask('');
    setShowCreateModal(true);
  };

  const handleCreateSubmit = async () => {
    if (!formData.title.trim()) {
      notify('Judul tugas wajib diisi.');
      return;
    }
    if (formData.scope === 'project' && !formData.projectId) {
      notify('Pilih proyek untuk tugas kategori proyek.');
      return;
    }
    setCreating(true);
    try {
      const created = await createTask({
        ...formData,
        spaceId: activeSpaceObj?._id,
        sprintId: formData.sprintId === 'backlog' ? null : formData.sprintId,
        projectId: formData.scope === 'project' ? formData.projectId : undefined,
        department: formData.scope === 'office' ? formData.department : undefined,
      });
      let finalTask = created;
      if (initialSubtasks.length > 0) {
        for (const subTitle of initialSubtasks) {
          const { parentStats } = await createTaskSubtask(created._id, { title: subTitle });
          if (parentStats) {
            finalTask = { ...finalTask, ...parentStats };
          }
        }
      }
      setTasks(prev => [finalTask, ...prev]);
      setInitialSubtasks([]);
      setNewInitialSubtask('');
      setShowCreateModal(false);
      setAnnouncement(`Tugas baru "${finalTask.title}" berhasil dibuat.`);
      if (activeSpaceObj) refreshSprints(activeSpaceObj._id);
    } catch (err: any) {
      notify(err.response?.data?.msg || 'Gagal membuat tugas.');
    } finally {
      setCreating(false);
    }
  };

  const handleExportCSV = () => {
    if (filteredTasks.length === 0) {
      notify('Tidak ada data tugas untuk diekspor.');
      return;
    }
    const headers = ['Key', 'Scope', 'Judul', 'Pelaksana', 'Prioritas', 'Story Points', 'Tenggat', 'Status', 'Bukti'];
    const rows = filteredTasks.map(t => [
      t.issueKey || '-',
      t.scope === 'office' ? 'Kantor' : 'Proyek',
      `"${(t.title || '').replace(/"/g, '""')}"`,
      `"${getTaskAssignees(t).map(u => u.fullName).join('; ')}"`,
      t.priority.toUpperCase(),
      t.storyPoints || 0,
      t.dueDate ? formatWIBDate(t.dueDate, { day: 'numeric', month: 'short', year: 'numeric' }) : '-',
      t.status,
      t.completionEvidence?.photoUrl ? 'Ya' : 'Tidak',
    ]);
    const csv = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MTERP_Tasks_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const headerTitle =
    selectedSpace === 'all'
      ? 'Semua Tugas'
      : selectedSpace === 'my'
      ? 'Tugas Saya'
      : activeSpaceObj?.name || 'Manajemen Tugas';

  const headerSubtitle =
    selectedSpace === 'all'
      ? 'Tampilan lintas proyek dan departemen kantor'
      : selectedSpace === 'my'
      ? 'Fokus tugas yang ditugaskan kepada Anda'
      : activeSpaceObj?.scope === 'office'
      ? `Space Departemen Kantor • ${activeSpaceObj.department}`
      : 'Space Proyek Lapangan';

  return (
    <div className="px-3 sm:px-5 lg:px-6 py-3.5 sm:py-4 w-full max-w-[1900px] mx-auto flex flex-col gap-3">
      <AriaLiveRegion message={announcement} />

      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-xs text-text-muted">
        <Link to="/home" className="hover:text-primary transition-colors font-medium">
          Beranda
        </Link>
        <span>/</span>
        <span className="text-text-primary font-semibold">Tugas</span>
        {activeSpaceObj && (
          <>
            <span>/</span>
            <span className="text-primary font-bold">{activeSpaceObj.name}</span>
          </>
        )}
      </div>

      {/* Main layout: SpaceSidebar + Workspace */}
      <div className="flex flex-col lg:flex-row gap-3.5 items-start">
        <SpaceSidebar
          spaces={spaces}
          selectedSpace={selectedSpace}
          onSelectSpace={(next) => {
            setSelectedSpace(next);
            if (next === 'all' || next === 'my') setSearchParams({});
          }}
          totalTasks={tasks.length}
          myTasksCount={myTasksCount}
          canManage={canManage}
          onOpenSettings={(sp) => setSettingsSpace(sp)}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed(prev => !prev)}
        />

        <div className="flex-1 min-w-0 flex flex-col gap-3 w-full">
          <TasksToolbar
            title={headerTitle}
            subtitle={headerSubtitle}
            activeSpace={activeSpaceObj}
            activeSprint={activeSprintObj}
            sprints={sprints}
            users={users}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            groupBy={groupBy}
            onGroupByChange={setGroupBy}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            sprintFilter={sprintFilter}
            onSprintFilterChange={setSprintFilter}
            priorityFilter={priorityFilter}
            onPriorityFilterChange={setPriorityFilter}
            assigneeFilter={assigneeFilter}
            onAssigneeFilterChange={setAssigneeFilter}
            labelFilter={labelFilter}
            onLabelFilterChange={setLabelFilter}
            hasActiveFilters={hasActiveFilters}
            onResetFilters={() => {
              setSearchQuery('');
              setSprintFilter('all');
              setPriorityFilter('all');
              setAssigneeFilter('all');
              setLabelFilter('all');
            }}
            canManage={canManage}
            isRefreshing={isRefreshing}
            onRefresh={() => loadAll(true)}
            onExportCSV={handleExportCSV}
            onCreateTask={handleOpenCreateModal}
            onOpenBoardSettings={() => activeSpaceObj && setSettingsSpace(activeSpaceObj)}
          />

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs">
              {error}
            </div>
          )}

          {loading ? (
            <div className="bg-bg-white border border-border-light rounded-2xl p-10 text-center text-xs text-text-muted">
              Memuat ruang kerja tugas...
            </div>
          ) : viewMode === 'board' ? (
            <KanbanBoard
              tasks={filteredTasks}
              activeSpace={activeSpaceObj}
              canManage={canManage}
              onTaskClick={setActiveTask}
              onMoveTask={handleMoveTask}
              onQuickCreate={handleQuickCreate}
              onShareWhatsApp={(t) => setWhatsappShareTasks([t])}
            />
          ) : viewMode === 'list' ? (
            <GroupedListView
              tasks={filteredTasks}
              activeSpace={activeSpaceObj}
              sprints={sprints}
              groupBy={groupBy}
              canManage={canManage}
              selectedIds={selectedIds}
              onToggleSelect={(id) =>
                setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]))
              }
              onSelectMany={(ids) => setSelectedIds(prev => [...new Set([...prev, ...ids])])}
              onClearSelection={() => setSelectedIds([])}
              onBulkUpdate={handleBulkUpdate}
              onTaskClick={setActiveTask}
              onInlineUpdate={handleInlineUpdate}
              onMoveTask={handleMoveTask}
              onQuickCreate={handleQuickCreate}
              onShareWhatsApp={(list) => setWhatsappShareTasks(list)}
            />
          ) : viewMode === 'calendar' ? (
            <CalendarView
              tasks={filteredTasks}
              activeSpace={activeSpaceObj}
              onTaskClick={setActiveTask}
            />
          ) : (
            <SprintBacklogView
              space={activeSpaceObj}
              tasks={filteredTasks}
              sprints={sprints}
              canManage={canManage}
              onRefreshSprints={() => refreshSprints(activeSpaceObj?._id || null)}
              onTaskClick={setActiveTask}
              onAssignSprint={async (task, sprintId) => {
                await handleInlineUpdate(task, { sprintId });
              }}
            />
          )}

          {!loading && filteredTasks.length === 0 && viewMode === 'list' && (
            <EmptyState
              icon={ClipboardList}
              title="Belum ada tugas"
              description="Buat tugas baru atau ubah filter untuk melihat tugas lainnya."
            />
          )}
        </div>
      </div>

      {/* Task Detail Drawer */}
      <TaskDetailDrawer
        task={activeTask}
        activeSpace={activeSpaceObj}
        sprints={sprints}
        users={users}
        currentUserId={user?._id}
        canManage={canManage}
        onClose={() => setActiveTask(null)}
        onUpdate={handleInlineUpdate}
        onMoveColumn={handleMoveTask}
        onRequestEvidence={(t) => setCompletingTask(t)}
        onDelete={handleDeleteTask}
        onSendReminder={handleSendReminder}
        onTaskReplaced={replaceTask}
        onShareWhatsApp={(t) => setWhatsappShareTasks([t])}
        onOpenTask={(t) => setActiveTask(t)}
        onParentStatsChanged={(parentId, stats) => {
          setTasks(prev => prev.map(t => (t._id === parentId ? { ...t, ...stats } : t)));
        }}
      />

      {/* Board Settings Modal */}
      <BoardSettingsModal
        space={settingsSpace}
        isOpen={Boolean(settingsSpace)}
        onClose={() => setSettingsSpace(null)}
        onSaved={(updated) => {
          setSpaces(prev => prev.map(s => (s._id === updated._id ? { ...s, ...updated } : s)));
          setAnnouncement('Pengaturan kolom & label disimpan.');
        }}
      />

      {/* Mandatory Completion Evidence Modal */}
      <TaskCompletionModal
        task={completingTask}
        isOpen={Boolean(completingTask)}
        onClose={() => setCompletingTask(null)}
        onSuccess={(updated) => {
          replaceTask(updated);
          setCompletingTask(null);
          if (activeSpaceObj) refreshSprints(activeSpaceObj._id);
          setAnnouncement(`Tugas "${updated.title}" selesai dengan bukti foto.`);
        }}
      />

      {/* WhatsApp Share Modal */}
      <WhatsAppShareModal
        tasks={whatsappShareTasks}
        activeSpace={activeSpaceObj}
        users={users}
        isOpen={whatsappShareTasks.length > 0}
        onClose={() => setWhatsappShareTasks([])}
      />

      {/* Create Task Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center z-[1000] p-0 sm:p-4 animate-sheet-fade"
          onClick={() => setShowCreateModal(false)}
        >
          <div
            className="bg-bg-white border-t sm:border border-border-light rounded-t-3xl sm:rounded-2xl shadow-2xl w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto animate-sheet-up sm:animate-modal-in pb-[var(--safe-bottom)] sm:pb-0"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-border-light">
              <h2 className="text-base font-bold text-text-primary m-0">Buat Tugas Baru</h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-bg-secondary cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-5 flex flex-col gap-3.5 text-xs">
              <label className="flex flex-col gap-1 font-bold text-text-secondary">
                Judul Tugas *
                <input
                  type="text"
                  value={formData.title}
                  onChange={(e) => setFormData(prev => ({ ...prev, title: e.target.value }))}
                  placeholder="Contoh: Inspeksi bekisting kolom lantai 2"
                  className="px-3 py-2 rounded-xl border border-border-light bg-bg-secondary/40 text-text-primary font-normal"
                />
              </label>

              <label className="flex flex-col gap-1 font-bold text-text-secondary">
                Deskripsi
                <textarea
                  rows={3}
                  value={formData.description}
                  onChange={(e) => setFormData(prev => ({ ...prev, description: e.target.value }))}
                  className="px-3 py-2 rounded-xl border border-border-light bg-bg-secondary/40 text-text-primary font-normal resize-none"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 font-bold text-text-secondary">
                  Lingkup
                  <select
                    value={formData.scope}
                    onChange={(e) => setFormData(prev => ({ ...prev, scope: e.target.value as 'project' | 'office' }))}
                    className="px-3 py-2 rounded-xl border border-border-light bg-bg-secondary/40 text-text-primary font-normal"
                  >
                    <option value="project">Proyek</option>
                    <option value="office">Kantor</option>
                  </select>
                </label>

                {formData.scope === 'project' ? (
                  <label className="flex flex-col gap-1 font-bold text-text-secondary">
                    Proyek *
                    <select
                      value={formData.projectId}
                      onChange={(e) => setFormData(prev => ({ ...prev, projectId: e.target.value }))}
                      className="px-3 py-2 rounded-xl border border-border-light bg-bg-secondary/40 text-text-primary font-normal"
                    >
                      <option value="">Pilih proyek</option>
                      {projects.map(p => (
                        <option key={p._id} value={p._id}>{p.nama}</option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label className="flex flex-col gap-1 font-bold text-text-secondary">
                    Departemen
                    <select
                      value={formData.department}
                      onChange={(e) => setFormData(prev => ({ ...prev, department: e.target.value }))}
                      className="px-3 py-2 rounded-xl border border-border-light bg-bg-secondary/40 text-text-primary font-normal"
                    >
                      {OFFICE_DEPARTMENTS.map(d => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              <div className="grid grid-cols-3 gap-3">
                <label className="flex flex-col gap-1 font-bold text-text-secondary">
                  Prioritas
                  <select
                    value={formData.priority}
                    onChange={(e) => setFormData(prev => ({ ...prev, priority: e.target.value as TaskPriority }))}
                    className="px-2.5 py-2 rounded-xl border border-border-light bg-bg-secondary/40 text-text-primary font-normal"
                  >
                    <option value="low">Rendah</option>
                    <option value="normal">Biasa</option>
                    <option value="high">Tinggi</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1 font-bold text-text-secondary">
                  Story Points
                  <select
                    value={formData.storyPoints}
                    onChange={(e) => setFormData(prev => ({ ...prev, storyPoints: Number(e.target.value) }))}
                    className="px-2.5 py-2 rounded-xl border border-border-light bg-bg-secondary/40 text-text-primary font-mono font-normal"
                  >
                    {STORY_POINT_OPTIONS.map(pt => (
                      <option key={pt} value={pt}>{pt} pt</option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 font-bold text-text-secondary">
                  Tenggat
                  <input
                    type="date"
                    value={formData.dueDate}
                    onChange={(e) => setFormData(prev => ({ ...prev, dueDate: e.target.value }))}
                    className="px-2.5 py-2 rounded-xl border border-border-light bg-bg-secondary/40 text-text-primary font-mono font-normal"
                  />
                </label>
              </div>

              {sprints.length > 0 && (
                <label className="flex flex-col gap-1 font-bold text-text-secondary">
                  Sprint
                  <select
                    value={formData.sprintId}
                    onChange={(e) => setFormData(prev => ({ ...prev, sprintId: e.target.value }))}
                    className="px-3 py-2 rounded-xl border border-border-light bg-bg-secondary/40 text-text-primary font-normal"
                  >
                    <option value="backlog">Backlog</option>
                    {sprints.filter(s => s.status !== 'completed').map(sp => (
                      <option key={sp._id} value={sp._id}>{sp.name} ({sp.status})</option>
                    ))}
                  </select>
                </label>
              )}

              <div className="flex flex-col gap-1.5">
                <span className="font-bold text-text-secondary">Pelaksana (bisa lebih dari satu)</span>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 rounded-xl border border-border-light bg-bg-secondary/30">
                  {users.map(u => {
                    const checked = formData.assignees.includes(u._id);
                    return (
                      <button
                        key={u._id}
                        type="button"
                        onClick={() =>
                          setFormData(prev => ({
                            ...prev,
                            assignees: checked
                              ? prev.assignees.filter(id => id !== u._id)
                              : [...prev.assignees, u._id],
                          }))
                        }
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition-colors ${
                          checked
                            ? 'bg-primary text-white'
                            : 'bg-bg-white text-text-secondary border border-border-light hover:border-primary'
                        }`}
                      >
                        {u.fullName}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="font-bold text-text-secondary">Subtugas Awal (opsional)</span>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newInitialSubtask}
                    onChange={(e) => setNewInitialSubtask(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newInitialSubtask.trim()) {
                        e.preventDefault();
                        setInitialSubtasks(prev => [...prev, newInitialSubtask.trim()]);
                        setNewInitialSubtask('');
                      }
                    }}
                    placeholder="Ketik subtugas lalu Enter..."
                    className="flex-1 px-3 py-1.5 rounded-xl border border-border-light bg-bg-secondary/40 text-text-primary font-normal"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (newInitialSubtask.trim()) {
                        setInitialSubtasks(prev => [...prev, newInitialSubtask.trim()]);
                        setNewInitialSubtask('');
                      }
                    }}
                    className="pressable px-2.5 py-1.5 rounded-xl bg-bg-secondary border border-border-light font-semibold cursor-pointer"
                  >
                    <Plus size={14} />
                  </button>
                </div>
                {initialSubtasks.length > 0 && (
                  <div className="flex flex-col gap-1">
                    {initialSubtasks.map((st, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-bg-secondary/40 text-[11px]">
                        <span className="truncate">{st}</span>
                        <button
                          type="button"
                          onClick={() => setInitialSubtasks(prev => prev.filter((_, i) => i !== idx))}
                          className="text-text-muted hover:text-rose-600 cursor-pointer"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-border-light bg-bg-secondary/40">
              <Button title="Batal" onClick={() => setShowCreateModal(false)} variant="outline" size="small" />
              <Button
                title="Buat Tugas"
                icon={Plus}
                onClick={handleCreateSubmit}
                loading={creating}
                variant="primary"
                size="small"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
