import {
  TaskData,
  TaskSpace,
  getTaskAssignees,
  getTaskColumn,
} from '../types/tasks';
import { formatDate as formatWIBDate } from './date';

/**
 * Normalizes Indonesian phone numbers to international digits without '+'.
 * e.g. '0812-3456-7890' -> '6281234567890', '+62 812 3456 7890' -> '6281234567890'
 */
export function normalizeIndoPhone(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('0')) {
    digits = `62${digits.slice(1)}`;
  } else if (digits.startsWith('8')) {
    digits = `62${digits}`;
  }
  return digits.length >= 10 && digits.length <= 16 ? digits : null;
}

const PRIORITY_LABEL: Record<string, string> = {
  urgent: 'URGENT',
  high: 'Tinggi',
  normal: 'Biasa',
  low: 'Rendah',
};

function getAppTasksUrl(task?: TaskData): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';
  const projectId = task?.projectId?._id;
  return projectId ? `${origin}/tasks?projectId=${projectId}` : `${origin}/tasks`;
}

/**
 * Builds a concise WhatsApp-formatted message for a single task.
 */
export function formatTaskWhatsAppMessage(task: TaskData, activeSpace?: TaskSpace | null): string {
  const col = getTaskColumn(task, activeSpace);
  const assignees = getTaskAssignees(task);
  const locationLabel =
    task.scope === 'office'
      ? `Kantor (${task.department || 'General'})`
      : task.projectId?.nama || activeSpace?.name || 'Proyek';

  const dueStr = task.dueDate
    ? formatWIBDate(task.dueDate, { day: 'numeric', month: 'short', year: 'numeric' })
    : 'Belum ditentukan';

  const subtasksTotal = task.subtasks?.length || 0;
  const subtasksDone = task.subtasks?.filter(s => s.isCompleted).length || 0;

  const lines: Array<string | null> = [
    `*TUGAS MTERP${task.issueKey ? ` [${task.issueKey}]` : ''}*`,
    `*${task.title}*`,
    '',
    `Lokasi: ${locationLabel}`,
    `Status: ${col?.name || task.status}`,
    `Prioritas: ${PRIORITY_LABEL[task.priority] || task.priority}`,
    (task.storyPoints || 0) > 0 ? `Story Points: ${task.storyPoints} pt` : null,
    `Tenggat: ${dueStr}`,
    assignees.length > 0
      ? `Pelaksana: ${assignees.map(u => u.fullName).join(', ')}`
      : 'Pelaksana: Belum ditugaskan',
    (task.childTaskCount || 0) > 0
      ? `Subtugas: ${task.childTaskDoneCount || 0}/${task.childTaskCount} selesai`
      : null,
    subtasksTotal > 0 ? `Checklist: ${subtasksDone}/${subtasksTotal} selesai` : null,
    task.description?.trim() ? '' : null,
    task.description?.trim() ? `Catatan: ${task.description.trim()}` : null,
    '',
    `Buka di MTERP: ${getAppTasksUrl(task)}`,
  ];

  return lines.filter((line): line is string => line !== null).join('\n');
}

/**
 * Builds a WhatsApp digest message for multiple selected tasks.
 */
export function formatBulkTasksWhatsAppMessage(
  tasks: TaskData[],
  activeSpace?: TaskSpace | null
): string {
  const header = activeSpace
    ? `*RINGKASAN ${tasks.length} TUGAS — ${activeSpace.name.toUpperCase()}*`
    : `*RINGKASAN ${tasks.length} TUGAS MTERP*`;

  const lines: string[] = [header, ''];

  tasks.forEach((task, idx) => {
    const col = getTaskColumn(task, activeSpace);
    const assignees = getTaskAssignees(task);
    const dueStr = task.dueDate
      ? formatWIBDate(task.dueDate, { day: 'numeric', month: 'short' })
      : '-';
    const keyPart = task.issueKey ? `[${task.issueKey}] ` : '';
    const whoPart = assignees.length > 0 ? assignees.map(u => u.fullName).join(', ') : 'Belum ada';

    lines.push(
      `${idx + 1}. *${keyPart}${task.title}*`,
      `   Status: ${col?.name || task.status} | Prioritas: ${PRIORITY_LABEL[task.priority] || task.priority} | Tenggat: ${dueStr} | PIC: ${whoPart}`
    );
  });

  lines.push('', `Buka di MTERP: ${getAppTasksUrl(tasks[0])}`);
  return lines.join('\n');
}

/**
 * Builds a wa.me URL for WhatsApp Web or App.
 * If phone is omitted or invalid, opens WhatsApp chat/group picker.
 */
export function buildWhatsAppUrl(message: string, rawPhone?: string | null): string {
  const phone = normalizeIndoPhone(rawPhone);
  const encoded = encodeURIComponent(message);
  return phone ? `https://wa.me/${phone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}
