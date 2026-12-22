import React, { useState, useEffect, useRef } from 'react';
import { X, Plus, Trash2, ArrowUp, ArrowDown, Tag, Columns3, AlertCircle } from 'lucide-react';
import {
  CATEGORY_LABELS,
  TaskCategory,
  TaskColumn,
  TaskLabel,
  TaskSpace,
} from '../../types/tasks';
import { updateSpaceColumns, updateSpaceLabels } from '../../api/tasks.api';
import { Button } from '../shared';
import { useFocusTrap } from '../../hooks/useFocusTrap';

interface BoardSettingsModalProps {
  space: TaskSpace | null;
  isOpen: boolean;
  onClose: () => void;
  onSaved: (updated: TaskSpace) => void;
}

const PRESET_COLORS = [
  '#94a3b8', '#64748b', '#3b82f6', '#06b6d4',
  '#10b981', '#f59e0b', '#f97316', '#ef4444', '#8b5cf6', '#ec4899',
];

export const BoardSettingsModal: React.FC<BoardSettingsModalProps> = ({
  space,
  isOpen,
  onClose,
  onSaved,
}) => {
  const [tab, setTab] = useState<'columns' | 'labels'>('columns');
  const [columns, setColumns] = useState<TaskColumn[]>([]);
  const [labels, setLabels] = useState<TaskLabel[]>([]);
  const [newColName, setNewColName] = useState('');
  const [newColCategory, setNewColCategory] = useState<TaskCategory>('in_progress');
  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState('#3b82f6');
  const [reassignMap, setReassignMap] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const modalRef = useRef<HTMLDivElement>(null);
  useFocusTrap(modalRef, { isActive: isOpen, onEscape: onClose });

  useEffect(() => {
    if (space && isOpen) {
      setColumns([...space.columns].sort((a, b) => a.order - b.order));
      setLabels([...(space.labels || [])]);
      setReassignMap({});
      setError(null);
    }
  }, [space, isOpen]);

  if (!isOpen || !space) return null;

  const moveColumn = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= columns.length) return;
    const copy = [...columns];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    setColumns(copy.map((c, idx) => ({ ...c, order: idx })));
  };

  const addColumn = () => {
    if (!newColName.trim()) return;
    const key = newColName.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');
    setColumns(prev => [
      ...prev,
      {
        key,
        name: newColName.trim(),
        category: newColCategory,
        color: '#3b82f6',
        order: prev.length,
        wipLimit: 0,
      },
    ]);
    setNewColName('');
  };

  const removeColumn = (index: number) => {
    const col = columns[index];
    if (col._id) {
      const remaining = columns.filter((_, i) => i !== index);
      const fallback = remaining.find(c => c._id && c.category !== 'done') || remaining.find(c => c._id);
      if (fallback?._id) {
        setReassignMap(prev => ({ ...prev, [col._id!]: fallback._id! }));
      }
    }
    setColumns(prev => prev.filter((_, i) => i !== index).map((c, i) => ({ ...c, order: i })));
  };

  const addLabel = () => {
    if (!newLabelName.trim()) return;
    if (labels.some(l => l.name.toLowerCase() === newLabelName.trim().toLowerCase())) {
      setError('Label sudah ada.');
      return;
    }
    setLabels(prev => [...prev, { name: newLabelName.trim(), color: newLabelColor }]);
    setNewLabelName('');
    setError(null);
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      if (tab === 'columns') {
        const updated = await updateSpaceColumns(space._id, columns, reassignMap);
        onSaved(updated);
      } else {
        const updated = await updateSpaceLabels(space._id, labels);
        onSaved(updated);
      }
      onClose();
    } catch (err: any) {
      setError(err.response?.data?.msg || 'Gagal menyimpan pengaturan board.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center z-[1000] p-0 sm:p-4 animate-sheet-fade"
      onClick={onClose}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        className="bg-bg-white border-t sm:border border-border-light rounded-t-3xl sm:rounded-2xl shadow-2xl w-full sm:max-w-2xl max-h-[90dvh] sm:max-h-[88vh] flex flex-col overflow-hidden animate-sheet-up sm:animate-modal-in pb-[var(--safe-bottom)] sm:pb-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border-light">
          <div>
            <h2 className="text-base font-bold text-text-primary m-0">
              Pengaturan Board: {space.name}
            </h2>
            <p className="text-xs text-text-muted m-0 mt-0.5">
              Prefix issue: <span className="font-mono font-bold">{space.keyPrefix}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-bg-secondary cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 px-5 pt-3 border-b border-border-light">
          <button
            type="button"
            onClick={() => { setTab('columns'); setError(null); }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 cursor-pointer transition-colors ${
              tab === 'columns'
                ? 'border-primary text-primary'
                : 'border-transparent text-text-muted hover:text-text-primary'
            }`}
          >
            <Columns3 size={14} />
            Kolom Status ({columns.length})
          </button>
          <button
            type="button"
            onClick={() => { setTab('labels'); setError(null); }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 cursor-pointer transition-colors ${
              tab === 'labels'
                ? 'border-primary text-primary'
                : 'border-transparent text-text-muted hover:text-text-primary'
            }`}
          >
            <Tag size={14} />
            Label ({labels.length})
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 flex flex-col gap-3">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {tab === 'columns' ? (
            <>
              <p className="text-xs text-text-muted m-0">
                Setiap kolom memetakan ke kategori sistem. Minimal harus ada satu kolom kategori <strong>Done</strong> (bukti foto selalu wajib saat pindah ke Done).
              </p>

              <div className="flex flex-col gap-2">
                {columns.map((col, idx) => (
                  <div
                    key={col._id || `${col.key}-${idx}`}
                    className="flex items-center gap-2 p-2.5 rounded-xl border border-border-light bg-bg-secondary/40 flex-wrap sm:flex-nowrap"
                  >
                    <input
                      type="color"
                      value={col.color}
                      onChange={(e) => {
                        const val = e.target.value;
                        setColumns(prev => prev.map((c, i) => i === idx ? { ...c, color: val } : c));
                      }}
                      className="w-7 h-7 rounded-md border border-border-light cursor-pointer shrink-0 bg-transparent"
                      title="Warna kolom"
                    />
                    <input
                      type="text"
                      value={col.name}
                      onChange={(e) => {
                        const val = e.target.value;
                        setColumns(prev => prev.map((c, i) => i === idx ? { ...c, name: val } : c));
                      }}
                      className="flex-1 min-w-[120px] px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-border-light bg-bg-white text-text-primary"
                    />
                    <select
                      value={col.category}
                      onChange={(e) => {
                        const val = e.target.value as TaskCategory;
                        setColumns(prev => prev.map((c, i) => i === idx ? { ...c, category: val } : c));
                      }}
                      className="px-2 py-1.5 text-xs rounded-lg border border-border-light bg-bg-white text-text-primary"
                    >
                      {(Object.keys(CATEGORY_LABELS) as TaskCategory[]).map(cat => (
                        <option key={cat} value={cat}>{CATEGORY_LABELS[cat]}</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={0}
                      value={col.wipLimit || 0}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        setColumns(prev => prev.map((c, i) => i === idx ? { ...c, wipLimit: val } : c));
                      }}
                      className="w-16 px-2 py-1.5 text-xs font-mono rounded-lg border border-border-light bg-bg-white text-text-primary"
                      title="WIP limit (0 = tanpa batas)"
                    />
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => moveColumn(idx, -1)}
                        disabled={idx === 0}
                        className="p-1 rounded hover:bg-bg-white disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveColumn(idx, 1)}
                        disabled={idx === columns.length - 1}
                        className="p-1 rounded hover:bg-bg-white disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeColumn(idx)}
                        disabled={columns.length <= 1}
                        className="p-1 rounded text-rose-600 hover:bg-rose-500/10 disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Add column row */}
              <div className="flex items-center gap-2 pt-2 border-t border-border-light flex-wrap sm:flex-nowrap">
                <input
                  type="text"
                  value={newColName}
                  onChange={(e) => setNewColName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') addColumn(); }}
                  placeholder="Nama kolom baru (mis. QC Lapangan)..."
                  className="flex-1 min-w-[160px] px-3 py-1.5 text-xs rounded-xl border border-border-light bg-bg-white text-text-primary"
                />
                <select
                  value={newColCategory}
                  onChange={(e) => setNewColCategory(e.target.value as TaskCategory)}
                  className="px-2.5 py-1.5 text-xs rounded-xl border border-border-light bg-bg-white text-text-primary"
                >
                  {(Object.keys(CATEGORY_LABELS) as TaskCategory[]).map(cat => (
                    <option key={cat} value={cat}>{CATEGORY_LABELS[cat]}</option>
                  ))}
                </select>
                <Button title="Tambah" icon={Plus} onClick={addColumn} variant="secondary" size="small" />
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {labels.map((label, idx) => (
                  <span
                    key={`${label.name}-${idx}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold text-white"
                    style={{ backgroundColor: label.color }}
                  >
                    {label.name}
                    <button
                      type="button"
                      onClick={() => setLabels(prev => prev.filter((_, i) => i !== idx))}
                      className="hover:opacity-75 cursor-pointer"
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
                {labels.length === 0 && (
                  <span className="text-xs text-text-muted italic">Belum ada label di space ini.</span>
                )}
              </div>

              <div className="flex items-center gap-2 pt-3 border-t border-border-light flex-wrap">
                <input
                  type="text"
                  value={newLabelName}
                  onChange={(e) => setNewLabelName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') addLabel(); }}
                  placeholder="Nama label baru..."
                  className="flex-1 min-w-[160px] px-3 py-1.5 text-xs rounded-xl border border-border-light bg-bg-white text-text-primary"
                />
                <div className="flex items-center gap-1">
                  {PRESET_COLORS.slice(0, 6).map(c => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setNewLabelColor(c)}
                      className={`w-5 h-5 rounded-full cursor-pointer transition-transform ${
                        newLabelColor === c ? 'scale-125 ring-2 ring-offset-1 ring-primary' : ''
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                <Button title="Tambah" icon={Plus} onClick={addLabel} variant="secondary" size="small" />
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-border-light bg-bg-secondary/40">
          <Button title="Batal" onClick={onClose} variant="outline" size="small" disabled={saving} />
          <Button title="Simpan" onClick={handleSave} variant="primary" size="small" loading={saving} />
        </div>
      </div>
    </div>
  );
};
