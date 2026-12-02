import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react';
import { verifySelfieHasFace } from '../../utils/faceDetection';
import { burnSelfieTelemetryWatermark, SelfieWatermarkPayload } from '../../utils/watermarkSelfie';
import api from '../../api/api';

interface LiveSelfieCaptureProps {
  previewUrl: string | null;
  onCapture: (file: File, previewUrl: string, nonce?: string) => void;
  onClear: () => void;
  onError?: (msg: string) => void;
  title?: string;
  accent?: 'emerald' | 'red' | 'primary';
  watermarkMeta?: Omit<SelfieWatermarkPayload, 'nonce' | 'timestampDisplay'>;
}

export const LiveSelfieCapture: React.FC<LiveSelfieCaptureProps> = ({
  previewUrl,
  onCapture,
  onClear,
  onError,
  title = 'Ambil Foto Selfie Langsung',
  accent = 'emerald',
  watermarkMeta,
}) => {
  const [cameraOpen, setCameraOpen] = useState(false);
  const [startingCamera, setStartingCamera] = useState(false);
  const [verifyingFace, setVerifyingFace] = useState(false);
  const [localError, setLocalError] = useState('');
  const [challengeNonce, setChallengeNonce] = useState<string>('');
  const [challengeTimeDisplay, setChallengeTimeDisplay] = useState<string>('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOpen(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const reportError = (msg: string) => {
    setLocalError(msg);
    onError?.(msg);
  };

  const startLiveCamera = async () => {
    setLocalError('');

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      reportError(
        'Kamera langsung tidak tersedia pada browser ini. Gunakan browser dengan akses kamera aktif (HTTPS) — unggah dari galeri dinonaktifkan demi keamanan presensi.'
      );
      return;
    }

    setStartingCamera(true);
    try {
      // Fetch server challenge nonce in background (fallback to deterministic offline token if offline)
      api
        .get('/attendance/challenge')
        .then((res) => {
          if (res.data?.nonce) setChallengeNonce(res.data.nonce);
          if (res.data?.wibDisplay) setChallengeTimeDisplay(res.data.wibDisplay);
        })
        .catch(() => {
          const fallback = `OFFLINE-${Date.now().toString(36).slice(-6).toUpperCase()}`;
          setChallengeNonce(fallback);
        });

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 960 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      streamRef.current = stream;
      setCameraOpen(true);

      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      reportError(
        'Akses kamera ditolak atau tidak ditemukan. Harap izinkan kamera pada browser untuk mengambil selfie langsung.'
      );
    } finally {
      setStartingCamera(false);
    }
  };

  const captureFrame = async () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      reportError('Kamera belum siap. Tunggu sebentar lalu coba ambil foto lagi.');
      return;
    }

    const rawCanvas = document.createElement('canvas');
    rawCanvas.width = video.videoWidth;
    rawCanvas.height = video.videoHeight;
    const rawCtx = rawCanvas.getContext('2d');
    if (!rawCtx) return;

    rawCtx.drawImage(video, 0, 0, rawCanvas.width, rawCanvas.height);

    const rawBlob = await new Promise<Blob | null>((resolve) =>
      rawCanvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9)
    );
    if (!rawBlob) {
      reportError('Gagal mengambil gambar dari kamera.');
      return;
    }

    setVerifyingFace(true);
    try {
      const rawFile = new File([rawBlob], `selfie-raw-${Date.now()}.jpg`, {
        type: 'image/jpeg',
        lastModified: Date.now(),
      });
      const faceResult = await verifySelfieHasFace(rawFile);
      if (!faceResult.valid) {
        reportError(
          faceResult.message ||
            'Wajah tidak terdeteksi pada foto. Pastikan wajah terlihat jelas dan tidak gelap.'
        );
        return;
      }

      const activeNonce =
        challengeNonce || `LIVE-${Date.now().toString(36).slice(-6).toUpperCase()}`;
      burnSelfieTelemetryWatermark(rawCanvas, {
        actionLabel: watermarkMeta?.actionLabel || (accent === 'red' ? 'CHECK-OUT' : 'CHECK-IN'),
        fullName: watermarkMeta?.fullName || 'Pegawai MTERP',
        role: watermarkMeta?.role || 'staff',
        workType: watermarkMeta?.workType,
        locationLabel: watermarkMeta?.locationLabel,
        lat: watermarkMeta?.lat,
        lng: watermarkMeta?.lng,
        distanceMeters: watermarkMeta?.distanceMeters,
        nonce: activeNonce,
        timestampDisplay: challengeTimeDisplay || undefined,
      });

      const finalBlob = await new Promise<Blob | null>((resolve) =>
        rawCanvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9)
      );
      if (!finalBlob) {
        reportError('Gagal memproses watermark foto selfie.');
        return;
      }

      stopCamera();
      const freshFile = new File([finalBlob], `selfie-${Date.now()}.jpg`, {
        type: 'image/jpeg',
        lastModified: Date.now(),
      });
      const url = URL.createObjectURL(freshFile);
      onCapture(freshFile, url, activeNonce);
    } finally {
      setVerifyingFace(false);
    }
  };

  const borderAccent =
    accent === 'red'
      ? 'border-red-400/50 hover:border-red-600 bg-red-50/40'
      : accent === 'primary'
        ? 'border-primary/40 hover:border-primary bg-bg-secondary/50'
        : 'border-emerald-500/40 hover:border-emerald-600 bg-emerald-50/40';

  const iconAccent =
    accent === 'red'
      ? 'text-red-600 border-red-200'
      : accent === 'primary'
        ? 'text-primary border-border-light'
        : 'text-emerald-700 border-emerald-200';

  if (previewUrl) {
    return (
      <div className="space-y-2.5 text-center">
        <div className="relative mx-auto inline-block">
          <img
            src={previewUrl}
            alt="Preview selfie langsung"
            className="h-44 w-44 rounded-2xl border-2 border-emerald-500 object-cover shadow-xs"
          />
          <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 rounded-full bg-emerald-700 px-2.5 py-0.5 text-xs font-bold text-white shadow-xs whitespace-nowrap">
            <CheckCircle2 className="h-3 w-3" />
            Selfie Terverifikasi
          </span>
        </div>

        <div className="pt-2">
          <button
            type="button"
            onClick={() => {
              setLocalError('');
              onClear();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border-light bg-bg-white px-3 py-1.5 text-xs font-semibold text-text-secondary hover:bg-bg-secondary/50 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Ambil Ulang Selfie
          </button>
        </div>
      </div>
    );
  }

  if (cameraOpen) {
    return (
      <div className="mx-auto max-w-[320px] space-y-3">
        <div className="relative overflow-hidden rounded-2xl border border-border-light bg-slate-950">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="h-[240px] w-full object-cover -scale-x-100"
          />
          <button
            type="button"
            aria-label="Tutup kamera"
            onClick={stopCamera}
            className="absolute right-2.5 top-2.5 flex h-8 w-8 items-center justify-center rounded-full bg-slate-900/70 text-white hover:bg-slate-900 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <button
          type="button"
          disabled={verifyingFace}
          onClick={() => void captureFrame()}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
        >
          {verifyingFace ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Memverifikasi Wajah...
            </>
          ) : (
            <>
              <Camera className="h-4 w-4" />
              Ambil Foto Sekarang
            </>
          )}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <button
        type="button"
        disabled={startingCamera || verifyingFace}
        onClick={() => void startLiveCamera()}
        className={`flex flex-col items-center justify-center gap-2.5 w-full max-w-[280px] h-[180px] border-2 border-dashed rounded-2xl cursor-pointer transition-[transform,background-color,border-color,color,opacity,box-shadow] duration-150 mx-auto group ${borderAccent}`}
      >
        <div
          className={`w-12 h-12 rounded-full bg-bg-white shadow-xs border flex items-center justify-center group-hover:scale-105 transition-transform ${iconAccent}`}
        >
          {startingCamera || verifyingFace ? (
            <Loader2 className="h-6 w-6 animate-spin" />
          ) : (
            <Camera size={24} />
          )}
        </div>
        <div className="text-center px-3">
          <span className="text-xs text-text-primary font-bold block">
            {verifyingFace
              ? 'Memverifikasi wajah...'
              : startingCamera
                ? 'Membuka kamera...'
                : title}
          </span>
          <span className="text-xs text-text-muted mt-0.5 block">
            Kamera langsung wajib • Foto galeri ditolak
          </span>
        </div>
      </button>

      {localError && (
        <div className="mx-auto max-w-[320px] flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 text-left">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{localError}</span>
        </div>
      )}
    </div>
  );
};
