import api from './api';
import {
  BurndownResponse,
  Sprint,
  TaskActivity,
  TaskColumn,
  TaskComment,
  TaskData,
  TaskLabel,
  TaskSpace,
  VelocityResponse,
} from '../types/tasks';

// === TASK SPACES ===

export const getTaskSpaces = async (): Promise<TaskSpace[]> => {
  const res = await api.get('/task-spaces');
  return res.data;
};

export const getTaskSpace = async (spaceId: string): Promise<TaskSpace> => {
  const res = await api.get(`/task-spaces/${spaceId}`);
  return res.data;
};

export const updateSpaceColumns = async (
  spaceId: string,
  columns: TaskColumn[],
  reassignMap: Record<string, string> = {}
): Promise<TaskSpace> => {
  const res = await api.put(`/task-spaces/${spaceId}/columns`, { columns, reassignMap });
  return res.data;
};

export const updateSpaceLabels = async (
  spaceId: string,
  labels: TaskLabel[]
): Promise<TaskSpace> => {
  const res = await api.put(`/task-spaces/${spaceId}/labels`, { labels });
  return res.data;
};

// === SPRINTS & SCRUM ===

export const getSprints = async (spaceId?: string): Promise<Sprint[]> => {
  const res = await api.get('/sprints', { params: spaceId ? { spaceId } : undefined });
  return res.data;
};

export const createSprint = async (payload: {
  spaceId: string;
  name: string;
  goal?: string;
  startDate?: string;
  endDate?: string;
}): Promise<Sprint> => {
  const res = await api.post('/sprints', payload);
  return res.data;
};

export const updateSprint = async (
  sprintId: string,
  payload: Partial<{ name: string; goal: string; startDate: string; endDate: string }>
): Promise<Sprint> => {
  const res = await api.put(`/sprints/${sprintId}`, payload);
  return res.data;
};

export const startSprint = async (
  sprintId: string,
  payload?: { startDate?: string; endDate?: string; goal?: string }
): Promise<Sprint> => {
  const res = await api.post(`/sprints/${sprintId}/start`, payload || {});
  return res.data;
};

export const completeSprint = async (
  sprintId: string,
  rolloverSprintId?: string | null
): Promise<{ sprint: Sprint; rolledOverCount: number }> => {
  const res = await api.post(`/sprints/${sprintId}/complete`, {
    rolloverSprintId: rolloverSprintId || null,
  });
  return res.data;
};

export const deleteSprint = async (sprintId: string): Promise<void> => {
  await api.delete(`/sprints/${sprintId}`);
};

export const getSprintBurndown = async (sprintId: string): Promise<BurndownResponse> => {
  const res = await api.get(`/sprints/${sprintId}/burndown`);
  return res.data;
};

export const getSpaceVelocity = async (spaceId?: string, limit = 8): Promise<VelocityResponse> => {
  const res = await api.get('/sprints/velocity', { params: { spaceId, limit } });
  return res.data;
};

// === TASKS ===

export const getTasks = async (params?: Record<string, string | undefined>): Promise<TaskData[]> => {
  const res = await api.get('/tasks', { params });
  return res.data;
};

export const createTask = async (payload: Record<string, unknown>): Promise<TaskData> => {
  const res = await api.post('/tasks', payload);
  return res.data;
};

export const updateTask = async (taskId: string, payload: Record<string, unknown>): Promise<TaskData> => {
  const res = await api.put(`/tasks/${taskId}`, payload);
  return res.data;
};

export const moveTask = async (
  taskId: string,
  payload: { columnId?: string; boardOrder?: number; sprintId?: string | null }
): Promise<TaskData> => {
  const res = await api.put(`/tasks/${taskId}/move`, payload);
  return res.data;
};

export const bulkUpdateTasks = async (payload: {
  taskIds: string[];
  columnId?: string;
  priority?: string;
  sprintId?: string | null;
  assignees?: string[];
  labels?: TaskLabel[];
}): Promise<{ updatedCount: number; skipped: Array<{ taskId: string; issueKey?: string; reason: string }> }> => {
  const res = await api.post('/tasks/bulk', payload);
  return res.data;
};

export const deleteTask = async (taskId: string): Promise<{ deletedSubtasksCount?: number }> => {
  const res = await api.delete(`/tasks/${taskId}`);
  return res.data;
};

// === CHILD SUBTUGAS (parentTaskId) ===

export const getTaskSubtasks = async (parentId: string): Promise<TaskData[]> => {
  const res = await api.get(`/tasks/${parentId}/subtasks`);
  return res.data;
};

export const createTaskSubtask = async (
  parentId: string,
  payload: Record<string, unknown>
): Promise<{
  subtask: TaskData;
  parentStats: { childTaskCount: number; childTaskDoneCount: number; progress: number } | null;
}> => {
  const res = await api.post(`/tasks/${parentId}/subtasks`, payload);
  return res.data;
};

// === COMMENTS ===

export const getTaskComments = async (taskId: string): Promise<TaskComment[]> => {
  const res = await api.get(`/tasks/${taskId}/comments`);
  return res.data;
};

export const addTaskComment = async (taskId: string, body: string): Promise<TaskComment> => {
  const res = await api.post(`/tasks/${taskId}/comments`, { body });
  return res.data;
};

export const editTaskComment = async (taskId: string, commentId: string, body: string): Promise<TaskComment> => {
  const res = await api.put(`/tasks/${taskId}/comments/${commentId}`, { body });
  return res.data;
};

export const deleteTaskComment = async (taskId: string, commentId: string): Promise<void> => {
  await api.delete(`/tasks/${taskId}/comments/${commentId}`);
};

// === ACTIVITY ===

export const getTaskActivity = async (taskId: string): Promise<TaskActivity[]> => {
  const res = await api.get(`/tasks/${taskId}/activity`);
  return res.data;
};

// === ATTACHMENTS ===

export const uploadTaskAttachment = async (taskId: string, file: File): Promise<TaskData> => {
  const formData = new FormData();
  formData.append('file', file);
  const res = await api.post(`/tasks/${taskId}/attachments`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return res.data;
};

export const deleteTaskAttachment = async (taskId: string, attachmentId: string): Promise<TaskData> => {
  const res = await api.delete(`/tasks/${taskId}/attachments/${attachmentId}`);
  return res.data;
};
