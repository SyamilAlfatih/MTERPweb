export interface SelfieWatermarkPayload {
  actionLabel: 'CHECK-IN' | 'CHECK-OUT';
  fullName: string;
  role: string;
  workType?: string;
  locationLabel?: string;
  lat?: number | null;
  lng?: number | null;
  distanceMeters?: number | null;
  nonce?: string;
  timestampDisplay?: string;
}

/**
 * Draws a tamper-evident telemetry watermark bar directly onto the captured <canvas> frame
 * before face verification and JPEG export.
 */
export function burnSelfieTelemetryWatermark(
  canvas: HTMLCanvasElement,
  payload: SelfieWatermarkPayload
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const width = canvas.width || 640;
  const height = canvas.height || 480;
  const scale = Math.max(0.75, Math.min(1.5, width / 640));

  const barHeight = Math.round(92 * scale);
  const barY = height - barHeight;

  // Dark gradient overlay bar at bottom
  const grad = ctx.createLinearGradient(0, barY - Math.round(18 * scale), 0, height);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.0)');
  grad.addColorStop(0.2, 'rgba(15, 23, 42, 0.82)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0.94)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, barY - Math.round(18 * scale), width, barHeight + Math.round(18 * scale));

  // Accent left stripe
  ctx.fillStyle = payload.actionLabel === 'CHECK-IN' ? '#10b981' : '#3b82f6';
  ctx.fillRect(Math.round(12 * scale), barY + Math.round(10 * scale), Math.round(4 * scale), barHeight - Math.round(20 * scale));

  const padX = Math.round(24 * scale);
  const wibTime =
    payload.timestampDisplay ||
    `${new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      dateStyle: 'medium',
      timeStyle: 'medium',
    }).format(new Date())} WIB`;

  const nonceStr = payload.nonce || `LIVE-${Date.now().toString(36).slice(-6).toUpperCase()}`;

  // Line 1: Verification header + Nonce
  ctx.font = `bold ${Math.round(12 * scale)}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
  ctx.fillStyle = payload.actionLabel === 'CHECK-IN' ? '#34d399' : '#60a5fa';
  ctx.fillText(
    `MTERP LIVE VERIFIED • ${payload.actionLabel} • CODE: ${nonceStr}`,
    padX,
    barY + Math.round(24 * scale)
  );

  // Line 2: Worker Name + Role + WorkType
  ctx.font = `bold ${Math.round(14 * scale)}px Inter, system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = '#f8fafc';
  const workBadge = payload.workType ? ` • ${payload.workType}` : '';
  const locBadge = payload.locationLabel ? ` (${payload.locationLabel})` : '';
  const line2 = `${payload.fullName || 'Pegawai'} [${(payload.role || 'staff').toUpperCase()}]${workBadge}${locBadge}`;
  ctx.fillText(line2.slice(0, 72), padX, barY + Math.round(48 * scale));

  // Line 3: WIB Timestamp + GPS Coordinates + Distance
  ctx.font = `${Math.round(11.5 * scale)}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
  ctx.fillStyle = '#cbd5e1';
  const gpsPart =
    typeof payload.lat === 'number' && typeof payload.lng === 'number'
      ? `GPS: ${payload.lat.toFixed(6)}, ${payload.lng.toFixed(6)}${
          typeof payload.distanceMeters === 'number' ? ` (${payload.distanceMeters}m HQ)` : ''
        }`
      : 'GPS: Mencari Koordinat';
  ctx.fillText(`${wibTime} • ${gpsPart}`, padX, barY + Math.round(72 * scale));
}
