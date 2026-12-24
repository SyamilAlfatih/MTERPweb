import React, { useState, useEffect, useRef } from 'react';
import { X, Camera, Search, Upload, AlertCircle, QrCode } from 'lucide-react';
import { Html5Qrcode } from 'html5-qrcode';
import api from '../../api/api';
import { Tool } from '../../types';
import { useFocusTrap } from '../../hooks/useFocusTrap';

export interface ScannedToolUnit {
  _id: string;
  toolId: string;
  assetTag: string;
  unitIndex: number;
  kondisi: 'Baik' | 'Rusak' | 'Maintenance';
  status: 'available' | 'in_use' | 'maintenance' | 'retired';
  binRef?: string;
  lokasi?: string;
  expectedReturnAt?: string | null;
  assignedTo?: { _id: string; fullName: string; role?: string } | null;
  projectId?: { _id: string; nama: string; code?: string } | null;
  warehouseId?: { _id: string; name: string; code?: string } | null;
}

interface ToolScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScanSuccess: (result: { tool: Tool; unit: ScannedToolUnit }) => void;
}

const READER_ELEMENT_ID = 'mterp-qr-reader';

export default function ToolScannerModal({
  isOpen,
  onClose,
  onScanSuccess,
}: ToolScannerModalProps) {
  const [manualTag, setManualTag] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const modalRef = useRef<HTMLDivElement>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const handlingRef = useRef(false);

  useFocusTrap(modalRef, { isActive: isOpen, onEscape: onClose });

  const stopScanner = async () => {
    const inst = scannerRef.current;
    scannerRef.current = null;
    if (inst) {
      try {
        if (inst.isScanning) {
          await inst.stop();
        }
        inst.clear();
      } catch {
        // Ignore teardown errors
      }
    }
  };

  const lookupTag = async (rawValue: string) => {
    const cleaned = rawValue.trim().toUpperCase();
    if (!cleaned || handlingRef.current) return;
    handlingRef.current = true;
    setLookingUp(true);
    setError(null);

    try {
      const res = await api.get(`/tools/scan/${encodeURIComponent(cleaned)}`);
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(80);
      }
      await stopScanner();
      onScanSuccess({ tool: res.data.tool, unit: res.data.unit });
      onClose();
    } catch (err: any) {
      setError(err.response?.data?.msg || `Kode "${cleaned}" tidak ditemukan.`);
      handlingRef.current = false;
    } finally {
      setLookingUp(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setCameraError(null);
    setManualTag('');
    handlingRef.current = false;

    let cancelled = false;

    const start = async () => {
      try {
        const html5Qr = new Html5Qrcode(READER_ELEMENT_ID, { verbose: false });
        scannerRef.current = html5Qr;
        await html5Qr.start(
          { facingMode: 'environment' },
          { fps: 5, qrbox: { width: 220, height: 220 }, aspectRatio: 1 },
          (decodedText) => {
            if (!cancelled) lookupTag(decodedText);
          },
          () => {}
        );
      } catch (err: any) {
        if (!cancelled) {
          setCameraError(
            err?.message?.includes('NotAllowedError') || String(err).includes('Permission')
              ? 'Izin kamera ditolak. Gunakan input kode manual atau unggah foto QR.'
              : 'Kamera tidak tersedia. Gunakan input kode manual atau unggah foto QR.'
          );
        }
      }
    };

    const timer = setTimeout(start, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      stopScanner();
    };
  }, [isOpen]);

  const handleFileScan = async (file: File) => {
    setError(null);
    try {
      const inst = scannerRef.current || new Html5Qrcode(READER_ELEMENT_ID, { verbose: false });
      const text = await inst.scanFile(file, false);
      await lookupTag(text);
    } catch {
      setError('Tidak dapat membaca QR code dari gambar tersebut.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[1100] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-sheet-fade"
      onClick={onClose}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        className="w-full sm:max-w-md bg-bg-white border-t sm:border border-border-light rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden animate-sheet-up sm:animate-modal-in pb-[var(--safe-bottom)] sm:pb-0 flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border-light">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
              <QrCode size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-text-primary m-0">Pindai QR Alat</h2>
              <p className="text-xs text-text-muted m-0">Arahkan kamera ke stiker kode aset</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="pressable p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-bg-secondary cursor-pointer"
            aria-label="Tutup scanner"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 flex flex-col gap-3">
          {error && (
            <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
              <AlertCircle size={14} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Camera viewport */}
          <div className="relative rounded-2xl overflow-hidden bg-slate-950 min-h-[240px] flex items-center justify-center">
            <div id={READER_ELEMENT_ID} className="w-full" />
            {cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4 bg-slate-900/95 text-white gap-2">
                <Camera size={28} className="text-slate-400" />
                <p className="text-xs text-slate-300 m-0 max-w-xs">{cameraError}</p>
              </div>
            )}
            {lookingUp && (
              <div className="absolute inset-0 bg-black/60 flex items-center justify-center text-white text-xs font-bold">
                Mencari data alat...
              </div>
            )}
          </div>

          {/* Manual lookup */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
              <input
                type="text"
                value={manualTag}
                onChange={(e) => setManualTag(e.target.value.toUpperCase())}
                onKeyDown={(e) => { if (e.key === 'Enter') lookupTag(manualTag); }}
                placeholder="Atau ketik kode (mis. TL-000001)"
                className="w-full pl-9 pr-3 py-2 text-xs font-mono rounded-xl border border-border-light bg-bg-secondary/50 text-text-primary focus:outline-none focus:border-primary"
              />
            </div>
            <button
              type="button"
              onClick={() => lookupTag(manualTag)}
              disabled={!manualTag.trim() || lookingUp}
              className="pressable px-3.5 py-2 rounded-xl bg-primary text-white text-xs font-bold disabled:opacity-40 cursor-pointer shrink-0"
            >
              Cari
            </button>
          </div>

          {/* Gallery upload fallback */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="pressable inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-border-light bg-bg-secondary/50 text-text-secondary text-xs font-semibold hover:bg-bg-secondary cursor-pointer"
          >
            <Upload size={14} />
            Unggah Foto QR dari Galeri
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFileScan(file);
            }}
          />
        </div>
      </div>
    </div>
  );
}
