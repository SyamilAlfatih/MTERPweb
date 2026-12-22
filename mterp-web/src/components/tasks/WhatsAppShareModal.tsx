import React, { useState, useEffect, useRef } from 'react';
import { X, MessageCircle, Copy, Check, ExternalLink, Users, Phone } from 'lucide-react';
import {
  TaskData,
  TaskSpace,
  TaskUserRef,
  getTaskAssignees,
} from '../../types/tasks';
import {
  buildWhatsAppUrl,
  formatBulkTasksWhatsAppMessage,
  formatTaskWhatsAppMessage,
  normalizeIndoPhone,
} from '../../utils/whatsappTaskShare';
import { Button } from '../shared';
import { useFocusTrap } from '../../hooks/useFocusTrap';

interface WhatsAppShareModalProps {
  tasks: TaskData[];
  activeSpace: TaskSpace | null;
  users: TaskUserRef[];
  isOpen: boolean;
  onClose: () => void;
}

type RecipientMode = 'any' | 'assignee' | 'custom';

export const WhatsAppShareModal: React.FC<WhatsAppShareModalProps> = ({
  tasks,
  activeSpace,
  users,
  isOpen,
  onClose,
}) => {
  const [message, setMessage] = useState('');
  const [mode, setMode] = useState<RecipientMode>('any');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [customPhone, setCustomPhone] = useState('');
  const [copied, setCopied] = useState(false);

  const modalRef = useRef<HTMLDivElement>(null);
  useFocusTrap(modalRef, { isActive: isOpen, onEscape: onClose });

  const candidateUsers = React.useMemo(() => {
    const map = new Map<string, TaskUserRef>();
    for (const t of tasks) {
      for (const a of getTaskAssignees(t)) {
        if (!map.has(a._id)) {
          const enriched = users.find(u => u._id === a._id);
          map.set(a._id, { ...a, phone: a.phone || enriched?.phone });
        }
      }
    }
    return [...map.values()];
  }, [tasks, users]);

  useEffect(() => {
    if (!isOpen || tasks.length === 0) return;

    const initialMsg =
      tasks.length === 1
        ? formatTaskWhatsAppMessage(tasks[0], activeSpace)
        : formatBulkTasksWhatsAppMessage(tasks, activeSpace);
    setMessage(initialMsg);
    setCopied(false);
    setCustomPhone('');

    const firstWithPhone = candidateUsers.find(u => normalizeIndoPhone(u.phone));
    if (firstWithPhone) {
      setMode('assignee');
      setSelectedUserId(firstWithPhone._id);
    } else {
      setMode('any');
      setSelectedUserId(candidateUsers[0]?._id || '');
    }
  }, [isOpen, tasks, activeSpace]);

  if (!isOpen || tasks.length === 0) return null;

  const selectedAssignee = candidateUsers.find(u => u._id === selectedUserId) || null;
  const activeRawPhone =
    mode === 'assignee'
      ? selectedAssignee?.phone
      : mode === 'custom'
      ? customPhone
      : null;

  const normalizedPhone = mode === 'any' ? null : normalizeIndoPhone(activeRawPhone);
  const phoneInvalid = mode !== 'any' && Boolean(activeRawPhone?.trim()) && !normalizedPhone;
  const canOpenDirect = mode === 'any' || Boolean(normalizedPhone);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored silently
    }
  };

  const handleOpenWhatsApp = () => {
    const url = buildWhatsAppUrl(message, mode === 'any' ? null : normalizedPhone);
    window.open(url, '_blank', 'noopener,noreferrer');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center z-[1100] p-0 sm:p-4 animate-sheet-fade"
      onClick={onClose}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        className="bg-bg-white border-t sm:border border-border-light rounded-t-3xl sm:rounded-2xl shadow-2xl w-full sm:max-w-lg max-h-[90dvh] flex flex-col overflow-hidden animate-sheet-up sm:animate-modal-in pb-[var(--safe-bottom)] sm:pb-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border-light">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-600 flex items-center justify-center">
              <MessageCircle size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-text-primary m-0">
                Kirim ke WhatsApp
              </h2>
              <p className="text-xs text-text-muted m-0">
                {tasks.length === 1
                  ? tasks[0].issueKey || tasks[0].title
                  : `${tasks.length} tugas terpilih`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-bg-secondary cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 flex flex-col gap-4 text-xs">
          {/* Recipient Mode */}
          <div className="flex flex-col gap-2">
            <span className="font-bold text-text-secondary">Tujuan Pengiriman</span>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-bg-secondary border border-border-light">
              <button
                type="button"
                onClick={() => setMode('assignee')}
                disabled={candidateUsers.length === 0}
                className={`px-2 py-1.5 rounded-lg font-semibold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40 ${
                  mode === 'assignee' ? 'bg-bg-white text-text-primary shadow-xs' : 'text-text-muted'
                }`}
              >
                <Users size={12} />
                Pelaksana
              </button>
              <button
                type="button"
                onClick={() => setMode('custom')}
                className={`px-2 py-1.5 rounded-lg font-semibold flex items-center justify-center gap-1 cursor-pointer ${
                  mode === 'custom' ? 'bg-bg-white text-text-primary shadow-xs' : 'text-text-muted'
                }`}
              >
                <Phone size={12} />
                Nomor Lain
              </button>
              <button
                type="button"
                onClick={() => setMode('any')}
                className={`px-2 py-1.5 rounded-lg font-semibold flex items-center justify-center gap-1 cursor-pointer ${
                  mode === 'any' ? 'bg-bg-white text-text-primary shadow-xs' : 'text-text-muted'
                }`}
              >
                <MessageCircle size={12} />
                Pilih Chat
              </button>
            </div>

            {mode === 'assignee' && (
              <div className="flex flex-col gap-1">
                <select
                  value={selectedUserId}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-border-light bg-bg-secondary/40 text-text-primary"
                >
                  {candidateUsers.map(u => (
                    <option key={u._id} value={u._id}>
                      {u.fullName} {u.phone ? `(${u.phone})` : '(Belum ada nomor HP)'}
                    </option>
                  ))}
                </select>
                {selectedAssignee && !normalizeIndoPhone(selectedAssignee.phone) && (
                  <span className="text-[11px] text-amber-600">
                    Nomor HP belum tersedia di profil. Gunakan "Nomor Lain" atau "Pilih Chat".
                  </span>
                )}
              </div>
            )}

            {mode === 'custom' && (
              <div className="flex flex-col gap-1">
                <input
                  type="tel"
                  value={customPhone}
                  onChange={(e) => setCustomPhone(e.target.value)}
                  placeholder="Contoh: 081234567890 atau +6281234567890"
                  className="px-3 py-2 rounded-xl border border-border-light bg-bg-secondary/40 text-text-primary font-mono"
                />
                {phoneInvalid && (
                  <span className="text-[11px] text-rose-600">
                    Format nomor tidak valid (minimal 10 digit).
                  </span>
                )}
                {normalizedPhone && (
                  <span className="text-[11px] text-emerald-600 font-mono">
                    Tujuan: +{normalizedPhone}
                  </span>
                )}
              </div>
            )}

            {mode === 'any' && (
              <span className="text-[11px] text-text-muted">
                WhatsApp Web/App akan terbuka agar Anda bisa memilih kontak atau grup tujuan.
              </span>
            )}
          </div>

          {/* Message Preview & Edit */}
          <label className="flex flex-col gap-1.5 font-bold text-text-secondary">
            Pratinjau Pesan (bisa diedit)
            <textarea
              rows={9}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full p-3 rounded-xl border border-border-light bg-bg-secondary/40 text-text-primary font-mono text-[11px] leading-relaxed focus:outline-none focus:border-primary resize-none"
            />
          </label>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-t border-border-light bg-bg-secondary/40">
          <Button
            title={copied ? 'Tersalin' : 'Salin Pesan'}
            icon={copied ? Check : Copy}
            onClick={handleCopy}
            variant="outline"
            size="small"
          />
          <div className="flex items-center gap-2">
            <Button title="Batal" onClick={onClose} variant="outline" size="small" />
            <Button
              title="Buka WhatsApp"
              icon={ExternalLink}
              onClick={handleOpenWhatsApp}
              disabled={!canOpenDirect || !message.trim()}
              variant="primary"
              size="small"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
