import { ShieldCheck, Users, AlertTriangle, UserCog, Clock, CalendarOff } from 'lucide-react';
import type { AttendanceRecord } from '../../types';

export type TrustTier =
  | 'verified_camera'
  | 'verified_session'
  | 'incomplete_checkout'
  | 'manual_override'
  | 'overtime_only'
  | 'permit';

export function getRecordTrustTier(record?: AttendanceRecord | null): TrustTier | null {
  if (!record) return null;
  if (record.entrySource === 'manual_override' || record.trustStatus === 'manual_override') {
    return 'manual_override';
  }
  if (record.trustStatus === 'incomplete_checkout') return 'incomplete_checkout';
  if (record.entrySource === 'overtime_only' || record.trustStatus === 'overtime_only') {
    return 'overtime_only';
  }
  if (record.sessionId || record.trustStatus === 'verified_session') return 'verified_session';
  if (record.checkIn?.photo) return 'verified_camera';
  return null;
}

interface TrustBadgeProps {
  tier?: TrustTier | string | null;
  actor?: string;
  detail?: string;
  compact?: boolean;
}

const TIERS: Record<TrustTier, { label: string; icon: typeof ShieldCheck; cls: string }> = {
  verified_camera: { label: 'Kamera + GPS Terverifikasi', icon: ShieldCheck, cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  verified_session: { label: 'Sesi Grup Terverifikasi', icon: Users, cls: 'bg-blue-50 text-blue-800 border-blue-200' },
  incomplete_checkout: { label: 'Lupa Check-Out (0.5x)', icon: AlertTriangle, cls: 'bg-amber-100 text-amber-900 border-amber-300' },
  manual_override: { label: 'Koreksi Manual', icon: UserCog, cls: 'bg-purple-100 text-purple-900 border-purple-300' },
  overtime_only: { label: 'Hanya Lembur', icon: Clock, cls: 'bg-amber-50 text-amber-900 border-amber-200' },
  permit: { label: 'Izin / Cuti', icon: CalendarOff, cls: 'bg-slate-100 text-slate-800 border-slate-300' },
};

export default function TrustBadge({ tier, actor, detail, compact = false }: TrustBadgeProps) {
  const cfg = tier ? TIERS[tier as TrustTier] : undefined;
  if (!cfg) return null;
  const Icon = cfg.icon;
  const text = tier === 'manual_override' && actor ? `${cfg.label} (${actor})` : cfg.label;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-semibold text-xs ${
        compact ? 'px-1.5 py-0.5' : 'px-2 py-0.5'
      } ${cfg.cls}`}
      title={detail || text}
    >
      <Icon size={12} aria-hidden="true" />
      <span>{text}</span>
    </span>
  );
}
