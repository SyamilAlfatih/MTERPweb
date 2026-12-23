export type TaskCategory =
  | 'backlog'
  | 'todo'
  | 'in_progress'
  | 'review'
  | 'done'
  | 'cancelled';

export type TaskPriority = 'low' | 'normal' | 'high' | 'urgent';
export type LegacyTaskStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled';
export type TaskViewMode = 'board' | 'list' | 'calendar' | 'scrum';
export type ListGroupBy = 'column' | 'priority' | 'assignee' | 'sprint';

export interface TaskColumn {
  _id?: string;
  key: string;
  name: string;
  category: TaskCategory;
  color: string;
  order: number;
  wipLimit: number;
}

export interface TaskLabel {
  _id?: string;
  name: string;
  color: string;
}

export interface TaskUserRef {
  _id: string;
  fullName: string;
  role: string;
  position?: string;
  phone?: string;
}

export interface TaskProjectRef {
  _id: string;
  nama: string;
  lokasi?: string;
  status?: string;
}

export interface SprintMetrics {
  totalScopePoints: number;
  completedPoints: number;
  remainingPoints: number;
  taskCount: number;
  doneCount: number;
}

export interface SprintSummary {
  _id: string;
  name: string;
  goal?: string;
  status: 'planned' | 'active' | 'completed';
  startDate?: string;
  endDate?: string;
}

export interface Sprint extends SprintSummary {
  spaceId: string;
  startedAt?: string;
  completedAt?: string;
  committedPoints: number;
  completedPoints: number;
  metrics?: SprintMetrics;
}

export interface BurndownPoint {
  date: string;
  label: string;
  ideal: number;
  actual: number | null;
}

export interface BurndownResponse {
  sprintId: string;
  name: string;
  status: 'planned' | 'active' | 'completed';
  initialPoints: number;
  completedPoints: number;
  remainingPoints: number;
  points: BurndownPoint[];
}

export interface VelocityEntry {
  sprintId: string;
  name: string;
  committedPoints: number;
  completedPoints: number;
  startDate?: string;
  endDate?: string;
  completedAt?: string;
}

export interface VelocityResponse {
  sprints: VelocityEntry[];
  averageVelocity: number;
}

export interface TaskSpace {
  _id: string;
  scope: 'project' | 'office' | 'global';
  projectId?: TaskProjectRef | string | null;
  department?: string;
  name: string;
  keyPrefix: string;
  nextIssueSeq?: number;
  columns: TaskColumn[];
  labels: TaskLabel[];
  taskCounts?: {
    total: number;
    open: number;
    completed: number;
  };
  activeSprint?: SprintSummary | null;
  sprints?: Sprint[];
}

export interface Subtask {
  _id?: string;
  title: string;
  isCompleted: boolean;
  completedAt?: string;
}

export interface CompletionEvidence {
  photoUrl: string;
  photos?: string[];
  notes?: string;
  submittedBy?: {
    _id: string;
    fullName: string;
    role?: string;
  };
  submittedAt?: string;
}

export interface TaskAttachment {
  _id: string;
  url: string;
  filename: string;
  mimeType: string;
  size: number;
  uploadedBy?: TaskUserRef;
  uploadedAt: string;
}

export interface TaskComment {
  _id: string;
  taskId: string;
  author: TaskUserRef;
  body: string;
  editedAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface TaskActivity {
  _id: string;
  taskId: string;
  actor: TaskUserRef;
  action: string;
  field?: string;
  fromValue?: unknown;
  toValue?: unknown;
  summary: string;
  createdAt: string;
}

export interface TaskData {
  _id: string;
  issueKey?: string;
  title: string;
  description?: string;
  spaceId?: TaskSpace | string | null;
  columnId?: string | null;
  boardOrder?: number;
  scope: 'office' | 'project';
  department?: string;
  officeLocation?: string;
  projectId: TaskProjectRef | null;
  assignedTo: TaskUserRef | null;
  assignees?: TaskUserRef[];
  assignedBy?: { _id?: string; fullName: string } | null;
  status: LegacyTaskStatus;
  priority: TaskPriority;
  storyPoints?: number;
  sprintId?: SprintSummary | string | null;
  labels?: TaskLabel[];
  attachments?: TaskAttachment[];
  commentCount?: number;
  progress?: number;
  subtasks?: Subtask[];
  parentTaskId?: string | null;
  childTaskCount?: number;
  childTaskDoneCount?: number;
  startDate?: string;
  dueDate?: string;
  workItemId?: string;
  completedAt?: string;
  completionEvidence?: CompletionEvidence;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export const CATEGORY_LABELS: Record<TaskCategory, string> = {
  backlog: 'Backlog',
  todo: 'To Do',
  in_progress: 'In Progress',
  review: 'In Review',
  done: 'Done',
  cancelled: 'Cancelled',
};

export const UNIFIED_COLUMNS: TaskColumn[] = [
  { _id: 'cat_backlog', key: 'backlog', name: 'Backlog', category: 'backlog', color: '#94a3b8', order: 0, wipLimit: 0 },
  { _id: 'cat_todo', key: 'todo', name: 'To Do', category: 'todo', color: '#64748b', order: 1, wipLimit: 0 },
  { _id: 'cat_in_progress', key: 'in_progress', name: 'In Progress', category: 'in_progress', color: '#f59e0b', order: 2, wipLimit: 0 },
  { _id: 'cat_review', key: 'in_review', name: 'In Review', category: 'review', color: '#3b82f6', order: 3, wipLimit: 0 },
  { _id: 'cat_done', key: 'done', name: 'Done', category: 'done', color: '#10b981', order: 4, wipLimit: 0 },
  { _id: 'cat_cancelled', key: 'cancelled', name: 'Cancelled', category: 'cancelled', color: '#94a3b8', order: 5, wipLimit: 0 },
];

export const STORY_POINT_OPTIONS = [0, 1, 2, 3, 5, 8, 13, 21];

export const OFFICE_DEPARTMENTS = [
  'General',
  'Management',
  'Finance & Accounting',
  'HRD & GA',
  'Procurement & SCM',
  'Engineering & Design',
  'Legal & Compliance',
  'IT & Infrastructure',
];

export function getTaskSpaceObject(task: TaskData): TaskSpace | null {
  return task.spaceId && typeof task.spaceId === 'object' ? task.spaceId : null;
}

export function getTaskColumn(task: TaskData, activeSpace?: TaskSpace | null): TaskColumn | null {
  const space = activeSpace || getTaskSpaceObject(task);
  const cols = space?.columns || [];
  if (task.columnId && cols.length > 0) {
    const found = cols.find(c => String(c._id) === String(task.columnId));
    if (found) return found;
  }
  const catMap: Record<LegacyTaskStatus, TaskCategory> = {
    pending: 'todo',
    in_progress: 'in_progress',
    completed: 'done',
    cancelled: 'cancelled',
  };
  const fallbackCat = catMap[task.status] || 'todo';
  return (
    cols.find(c => c.category === fallbackCat) ||
    UNIFIED_COLUMNS.find(c => c.category === fallbackCat) ||
    UNIFIED_COLUMNS[1]
  );
}

export function getTaskCategory(task: TaskData, activeSpace?: TaskSpace | null): TaskCategory {
  return getTaskColumn(task, activeSpace)?.category || 'todo';
}

export function getTaskAssignees(task: TaskData): TaskUserRef[] {
  if (Array.isArray(task.assignees) && task.assignees.length > 0) {
    return task.assignees;
  }
  return task.assignedTo ? [task.assignedTo] : [];
}

export function getTaskSprintId(task: TaskData): string | null {
  if (!task.sprintId) return null;
  return typeof task.sprintId === 'object' ? task.sprintId._id : String(task.sprintId);
}
