import React, { useState } from 'react';
import { ProjectTask, ProjectPlanSummary } from '../../types';
import {
  Printer,
  X,
  Calendar,
  Layers,
  Flame,
  CheckCircle2,
  Clock,
  Building2,
  Check,
} from 'lucide-react';

interface PrintViewProps {
  project: any;
  tasks: ProjectTask[];
  summary: ProjectPlanSummary | null;
  onClose: () => void;
}

export const PrintView: React.FC<PrintViewProps> = ({
  project,
  tasks,
  summary,
  onClose,
}) => {
  const [paperSize, setPaperSize] = useState<'A3' | 'A4'>('A3');

  const handlePrint = () => {
    window.print();
  };

  const todayStr = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="fixed inset-0 z-50 bg-slate-800/90 backdrop-blur-xs flex flex-col overflow-y-auto">
      {/* Non-printable Action Bar */}
      <div className="no-print bg-slate-900 text-white px-6 py-3.5 flex items-center justify-between border-b border-slate-700 shadow-md shrink-0">
        <div className="flex items-center gap-3">
          <Printer className="w-5 h-5 text-blue-400" />
          <span className="font-bold text-sm">Pratinjau Cetak Jadwal Proyek (Print / PDF Export)</span>
        </div>

        <div className="flex items-center gap-3">
          {/* Paper Size Selector */}
          <div className="flex items-center bg-slate-800 rounded-lg p-1 border border-slate-700 text-xs">
            <button
              type="button"
              onClick={() => setPaperSize('A3')}
              className={`px-3 py-1 rounded font-bold transition-[transform,background-color,border-color,color,opacity,box-shadow] ${
                paperSize === 'A3' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              A3 Landscape (Standar Proyek)
            </button>
            <button
              type="button"
              onClick={() => setPaperSize('A4')}
              className={`px-3 py-1 rounded font-bold transition-[transform,background-color,border-color,color,opacity,box-shadow] ${
                paperSize === 'A4' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              A4 Landscape
            </button>
          </div>

          <button
            type="button"
            onClick={handlePrint}
            className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-sm transition-colors"
          >
            <Printer className="w-4 h-4" />
            <span>Cetak / Simpan PDF</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 hover:bg-slate-800 text-slate-400 hover:text-white rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Printable Sheet Container */}
      <div className="flex-1 p-6 flex justify-center">
        <div
          className={`bg-bg-white text-text-primary shadow-2xl p-8 rounded-lg print:rounded-none print:shadow-none print:p-0 print-sheet ${
            paperSize === 'A3' ? 'w-[1400px] max-w-full' : 'w-[1050px] max-w-full'
          }`}
        >
          {/* Document Header */}
          <div className="border-b-2 border-slate-900 pb-4 mb-4">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-xs font-bold uppercase tracking-widest text-text-muted">
                  MTERP Construction ERP System
                </div>
                <h1 className="text-xl font-black text-text-primary uppercase tracking-tight mt-0.5">
                  MASTER PROJECT SCHEDULE (JADWAL INDUK PROYEK)
                </h1>
                <div className="text-sm font-semibold text-blue-800 mt-0.5">
                  {project?.name || 'Nama Proyek'}
                </div>
              </div>

              <div className="text-right text-xs text-text-secondary space-y-0.5">
                <div>Lokasi: <strong>{project?.location || '-'}</strong></div>
                <div>Tanggal Cetak: <strong>{todayStr}</strong></div>
                <div>Status Jadwal: <strong className="text-emerald-700">Official Baseline</strong></div>
              </div>
            </div>

            {/* Project Key Metrics Summary Bar */}
            {summary && (
              <div className="mt-3 pt-3 border-t border-border-light grid grid-cols-4 gap-2 text-xs bg-bg-secondary/50 p-2.5 rounded border">
                <div>
                  <span className="text-text-muted block text-xs uppercase font-bold">Total Durasi</span>
                  <span className="font-bold text-text-primary">{summary.totalDurationDays} Hari Kerja</span>
                </div>
                <div>
                  <span className="text-text-muted block text-xs uppercase font-bold">Kemajuan Fisik</span>
                  <span className="font-bold text-blue-700">{summary.overallPercentComplete}%</span>
                </div>
                <div>
                  <span className="text-text-muted block text-xs uppercase font-bold">Total Pekerjaan</span>
                  <span className="font-bold text-text-primary">{summary.totalTasks} Items</span>
                </div>
                <div>
                  <span className="text-text-muted block text-xs uppercase font-bold">Lintasan Kritis</span>
                  <span className="font-bold text-rose-600">{summary.criticalTasksCount} Tasks (CPM)</span>
                </div>
              </div>
            )}
          </div>

          {/* Schedule Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse border border-border-light">
              <thead>
                <tr className="bg-slate-900 text-white font-bold uppercase text-xs">
                  <th className="p-1.5 border border-slate-800 text-center w-8">#</th>
                  <th className="p-1.5 border border-slate-800 w-16">WBS</th>
                  <th className="p-1.5 border border-slate-800">Nama Pekerjaan (Task Name)</th>
                  <th className="p-1.5 border border-slate-800 text-center w-16">Durasi</th>
                  <th className="p-1.5 border border-slate-800 text-center w-24">Tgl Mulai</th>
                  <th className="p-1.5 border border-slate-800 text-center w-24">Tgl Selesai</th>
                  <th className="p-1.5 border border-slate-800 text-center w-12">%</th>
                  <th className="p-1.5 border border-slate-800 w-24">Predecessor</th>
                  <th className="p-1.5 border border-slate-800 text-right w-28">Biaya Rencana</th>
                  <th className="p-1.5 border border-slate-800 text-center w-16">Kritis</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-light font-sans">
                {tasks.map((task, idx) => {
                  const sDate = task.startDate ? task.startDate.slice(0, 10) : '-';
                  const fDate = task.finishDate ? task.finishDate.slice(0, 10) : '-';

                  return (
                    <tr
                      key={task._id}
                      className={
                        task.isSummary
                          ? 'bg-bg-secondary font-bold text-text-primary'
                          : task.isCritical
                          ? 'bg-rose-50/40 text-text-primary'
                          : 'hover:bg-bg-secondary/50'
                      }
                    >
                      <td className="p-1.5 border border-border-light text-center font-mono text-xs text-text-muted">
                        {idx + 1}
                      </td>
                      <td className="p-1.5 border border-border-light font-mono text-xs text-text-secondary">
                        {task.wbsCode || '-'}
                      </td>
                      <td className="p-1.5 border border-border-light">
                        <div style={{ paddingLeft: `${Math.max(0, (task.outlineLevel || 1) - 1) * 16}px` }}>
                          {task.isMilestone && <span className="font-bold text-amber-700 mr-1">◆</span>}
                          <span>{task.name}</span>
                        </div>
                      </td>
                      <td className="p-1.5 border border-border-light text-center font-mono">
                        {task.isMilestone ? '0d' : `${task.duration}d`}
                      </td>
                      <td className="p-1.5 border border-border-light text-center font-mono text-xs">
                        {sDate}
                      </td>
                      <td className="p-1.5 border border-border-light text-center font-mono text-xs">
                        {fDate}
                      </td>
                      <td className="p-1.5 border border-border-light text-center font-mono">
                        {task.percentComplete || 0}%
                      </td>
                      <td className="p-1.5 border border-border-light font-mono text-xs text-text-secondary">
                        {(task.predecessors || [])
                          .map(p => {
                            const pt = tasks.find(t => t._id === (typeof p.taskId === 'string' ? p.taskId : p.taskId?._id));
                            return pt ? `${pt.sortOrder + 1}${p.type !== 'FS' ? p.type : ''}` : '';
                          })
                          .filter(Boolean)
                          .join(', ') || '-'}
                      </td>
                      <td className="p-1.5 border border-border-light text-right font-mono text-xs">
                        {task.plannedCost ? `Rp ${task.plannedCost.toLocaleString('id-ID')}` : '-'}
                      </td>
                      <td className="p-1.5 border border-border-light text-center">
                        {task.isCritical ? (
                          <span className="font-bold text-rose-600 text-xs">CRITICAL</span>
                        ) : (
                          <span className="text-slate-400 text-xs">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Legend and Signature Blocks */}
          <div className="mt-8 pt-4 border-t-2 border-slate-900 break-inside-avoid">
            {/* Legend */}
            <div className="flex items-center gap-6 text-xs text-text-secondary mb-6">
              <span className="font-bold uppercase text-text-primary">Keterangan:</span>
              <div className="flex items-center gap-1.5">
                <div className="w-3 h-3 bg-blue-600 rounded-xs" />
                <span>Pekerjaan Normal</span>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="w-3 h-3 bg-rose-600 rounded-xs" />
                <span>Lintasan Kritis (Critical Path)</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-amber-700 font-bold">◆</span>
                <span>Milestone (Tonggak Pencapaian)</span>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="w-3 h-3 bg-slate-900 rounded-xs" />
                <span>Summary (Rangkuman WBS)</span>
              </div>
            </div>

            {/* Formal Approval Signature Block */}
            <div className="grid grid-cols-3 gap-8 text-center text-xs">
              <div className="border border-border-light p-4 rounded bg-slate-50/50">
                <div className="font-bold text-text-secondary">Dipersiapkan Oleh:</div>
                <div className="text-xs text-text-muted mb-16">Site Engineer / Scheduler</div>
                <div className="border-b border-slate-400 mx-6" />
                <div className="text-xs font-bold text-text-primary mt-1">( ........................................ )</div>
              </div>

              <div className="border border-border-light p-4 rounded bg-slate-50/50">
                <div className="font-bold text-text-secondary">Diperiksa Oleh:</div>
                <div className="text-xs text-text-muted mb-16">Project Manager / Site Manager</div>
                <div className="border-b border-slate-400 mx-6" />
                <div className="text-xs font-bold text-text-primary mt-1">( ........................................ )</div>
              </div>

              <div className="border border-border-light p-4 rounded bg-slate-50/50">
                <div className="font-bold text-text-secondary">Disetujui Oleh:</div>
                <div className="text-xs text-text-muted mb-16">Direksi / Konsultan Pengawas</div>
                <div className="border-b border-slate-400 mx-6" />
                <div className="text-xs font-bold text-text-primary mt-1">( ........................................ )</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
