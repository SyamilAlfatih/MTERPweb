import React, { useState, useEffect, useRef } from 'react';
import { X, Printer, QrCode, RefreshCw } from 'lucide-react';
import QRCode from 'qrcode';
import jsPDF from 'jspdf';
import api from '../../api/api';
import { Tool } from '../../types';
import { ScannedToolUnit } from './ToolScannerModal';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { notify } from '../../utils/feedback';

interface ToolLabelPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  tool: Tool | null;
}

type LabelSize = 'small' | 'large';

/**
 * Generates and downloads one compact A4 PDF containing every ToolUnit QR sticker
 * across all tools (6x7 = 42 stickers per page, 2x2 cm QR at error correction H).
 */
export async function printAllToolLabelsPdf(): Promise<number> {
  const res = await api.get('/tools/units/all');
  const units: Array<{ assetTag: string; toolId?: { nama?: string } | null }> = Array.isArray(res.data)
    ? res.data
    : [];

  if (units.length === 0) return 0;

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const qrMm = 20;
  const cellW = 32;
  const cellH = 34;
  const marginX = 10;
  const marginY = 12;
  const cols = 6;
  const rows = 7;
  const perPage = cols * rows;

  for (let idx = 0; idx < units.length; idx += 1) {
    const u = units[idx];
    if (idx > 0 && idx % perPage === 0) doc.addPage();
    const pageIdx = idx % perPage;
    const col = pageIdx % cols;
    const row = Math.floor(pageIdx / cols);
    const x = marginX + col * cellW;
    const y = marginY + row * cellH;

    const img = await QRCode.toDataURL(u.assetTag, {
      errorCorrectionLevel: 'H',
      margin: 4,
      width: 240,
    });

    doc.setDrawColor(210);
    doc.rect(x, y, cellW - 2, cellH - 2);
    doc.addImage(img, 'PNG', x + (cellW - 2 - qrMm) / 2, y + 3, qrMm, qrMm);
    doc.setFontSize(6.5);
    doc.setFont('helvetica', 'bold');
    doc.text(u.assetTag, x + (cellW - 2) / 2, y + qrMm + 6.5, { align: 'center' });
    doc.setFontSize(5.5);
    doc.setFont('helvetica', 'normal');
    const name = (u.toolId?.nama || '').slice(0, 18);
    doc.text(name, x + (cellW - 2) / 2, y + qrMm + 10, { align: 'center' });
  }

  doc.save(`MTERP_Semua_Label_QR_${new Date().toISOString().slice(0, 10)}.pdf`);
  return units.length;
}

export default function ToolLabelPrintModal({
  isOpen,
  onClose,
  tool,
}: ToolLabelPrintModalProps) {
  const [units, setUnits] = useState<ScannedToolUnit[]>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [size, setSize] = useState<LabelSize>('small');
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [printing, setPrinting] = useState(false);

  const modalRef = useRef<HTMLDivElement>(null);
  useFocusTrap(modalRef, { isActive: isOpen, onEscape: onClose });

  const buildPreviews = async (list: ScannedToolUnit[]) => {
    const map: Record<string, string> = {};
    for (const u of list) {
      map[u._id] = await QRCode.toDataURL(u.assetTag, {
        errorCorrectionLevel: 'H',
        margin: 4,
        width: 240,
      });
    }
    setPreviews(map);
  };

  const loadUnits = async () => {
    if (!tool) return;
    setLoading(true);
    try {
      const res = await api.get(`/tools/${tool._id}/units`);
      const list = Array.isArray(res.data) ? res.data : [];
      setUnits(list);
      await buildPreviews(list);
    } catch {
      notify('Gagal memuat daftar unit alat.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && tool) {
      loadUnits();
    }
  }, [isOpen, tool?._id]);

  const handleGenerateUnits = async () => {
    if (!tool) return;
    setGenerating(true);
    try {
      const res = await api.post(`/tools/${tool._id}/units/generate`);
      const list = res.data?.units || [];
      setUnits(list);
      await buildPreviews(list);
      notify(`${res.data?.created || 0} label unit baru dibuat.`);
    } catch (err: any) {
      notify(err.response?.data?.msg || 'Gagal membuat label unit.');
    } finally {
      setGenerating(false);
    }
  };

  const handlePrintPdf = async () => {
    if (!tool || units.length === 0) return;
    setPrinting(true);
    try {
      const doc = new jsPDF({ unit: 'mm', format: 'a4' });
      const qrMm = size === 'small' ? 20 : 80;
      const cellW = size === 'small' ? 32 : 95;
      const cellH = size === 'small' ? 34 : 105;
      const marginX = 10;
      const marginY = 12;
      const cols = size === 'small' ? 6 : 2;
      const rows = size === 'small' ? 7 : 2;
      const perPage = cols * rows;

      units.forEach((u, idx) => {
        if (idx > 0 && idx % perPage === 0) doc.addPage();
        const pageIdx = idx % perPage;
        const col = pageIdx % cols;
        const row = Math.floor(pageIdx / cols);
        const x = marginX + col * cellW;
        const y = marginY + row * cellH;
        const img = previews[u._id];
        if (!img) return;

        doc.setDrawColor(210);
        doc.rect(x, y, cellW - 2, cellH - 2);
        doc.addImage(img, 'PNG', x + (cellW - 2 - qrMm) / 2, y + 3, qrMm, qrMm);
        doc.setFontSize(size === 'small' ? 6.5 : 11);
        doc.setFont('helvetica', 'bold');
        doc.text(u.assetTag, x + (cellW - 2) / 2, y + qrMm + (size === 'small' ? 6.5 : 10), {
          align: 'center',
        });
        doc.setFontSize(size === 'small' ? 5.5 : 8);
        doc.setFont('helvetica', 'normal');
        const shortName = (tool.nama || '').slice(0, size === 'small' ? 18 : 30);
        doc.text(shortName, x + (cellW - 2) / 2, y + qrMm + (size === 'small' ? 10 : 15), {
          align: 'center',
        });
      });

      doc.save(`QR_${tool.nama.replace(/[^a-zA-Z0-9]+/g, '_')}.pdf`);
    } finally {
      setPrinting(false);
    }
  };

  if (!isOpen || !tool) return null;

  const targetStock = Math.max(1, Number(tool.stok) || 1);
  const needsGenerate = units.length < targetStock;

  return (
    <div
      className="fixed inset-0 z-[1100] bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-sheet-fade"
      onClick={onClose}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        className="w-full sm:max-w-xl max-h-[90dvh] bg-bg-white border-t sm:border border-border-light rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden animate-sheet-up sm:animate-modal-in pb-[var(--safe-bottom)] sm:pb-0 flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border-light">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <QrCode size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-text-primary m-0 truncate">
                Cetak Label QR
              </h2>
              <p className="text-xs text-text-muted m-0 truncate">
                {tool.nama} ({units.length}/{targetStock} unit)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="pressable p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-bg-secondary cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 flex flex-col gap-4 text-xs">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex p-1 rounded-xl bg-bg-secondary border border-border-light">
              <button
                type="button"
                onClick={() => setSize('small')}
                className={`pressable px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                  size === 'small' ? 'bg-bg-white text-text-primary shadow-xs' : 'text-text-muted'
                }`}
              >
                Kecil (2×2 cm)
              </button>
              <button
                type="button"
                onClick={() => setSize('large')}
                className={`pressable px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                  size === 'large' ? 'bg-bg-white text-text-primary shadow-xs' : 'text-text-muted'
                }`}
              >
                Besar (10×10 cm)
              </button>
            </div>

            {needsGenerate && (
              <button
                type="button"
                onClick={handleGenerateUnits}
                disabled={generating}
                className="pressable inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary/10 text-primary font-bold cursor-pointer disabled:opacity-50"
              >
                <RefreshCw size={13} className={generating ? 'animate-spin' : ''} />
                Generate {targetStock - units.length} Unit
              </button>
            )}
          </div>

          {loading ? (
            <div className="py-10 text-center text-text-muted">Memuat label unit...</div>
          ) : units.length === 0 ? (
            <div className="py-8 text-center text-text-muted bg-bg-secondary/40 rounded-2xl border border-border-light">
              Belum ada kode aset untuk alat ini. Klik <strong>Generate</strong> untuk membuat {targetStock} stiker unik.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {units.map(u => (
                <div
                  key={u._id}
                  className="p-3 rounded-xl border border-border-light bg-bg-white flex flex-col items-center gap-1.5"
                >
                  {previews[u._id] && (
                    <img
                      src={previews[u._id]}
                      alt={u.assetTag}
                      className="w-24 h-24 object-contain"
                    />
                  )}
                  <span className="font-mono font-bold text-text-primary text-xs">
                    {u.assetTag}
                  </span>
                  <span className="text-[10px] text-text-muted uppercase">
                    Unit #{u.unitIndex} • {u.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-border-light bg-bg-secondary/40">
          <button
            type="button"
            onClick={onClose}
            className="pressable px-3.5 py-2 rounded-xl border border-border-light text-xs font-semibold text-text-secondary cursor-pointer"
          >
            Tutup
          </button>
          <button
            type="button"
            onClick={handlePrintPdf}
            disabled={units.length === 0 || printing}
            className="pressable inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
          >
            <Printer size={14} />
            {printing ? 'Membuat PDF...' : 'Unduh PDF Stiker'}
          </button>
        </div>
      </div>
    </div>
  );
}
