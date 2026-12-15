import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Camera, QrCode, Search, X } from 'lucide-react';

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onScanCode: (code: string) => void;
}

interface DetectedBarcode {
  rawValue?: string;
}

interface NativeBarcodeDetector {
  detect: (source: ImageBitmapSource) => Promise<DetectedBarcode[]>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (options?: { formats?: string[] }) => NativeBarcodeDetector;
  }
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  open,
  onClose,
  onScanCode,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const manualInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const handledRef = useRef(false);

  const [manualCode, setManualCode] = useState('');
  const [cameraStatus, setCameraStatus] = useState<'starting' | 'active' | 'fallback'>('starting');
  const [statusMessage, setStatusMessage] = useState('Starting back camera...');

  const stopCamera = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    if (!open) {
      stopCamera();
      return;
    }

    handledRef.current = false;
    setManualCode('');

    const hasNativeDetector = typeof window !== 'undefined' && typeof window.BarcodeDetector === 'function';
    const hasCameraApi =
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');

    if (!hasNativeDetector || !hasCameraApi) {
      setCameraStatus('fallback');
      setStatusMessage(
        !hasCameraApi
          ? 'Camera access is unavailable in this browser. Type or scan tag with a handheld USB/Bluetooth scanner below.'
          : 'Live QR auto-detection is not supported on this browser version. Type or scan tag code below (works with USB/Bluetooth scanners).'
      );
      window.setTimeout(() => manualInputRef.current?.focus(), 80);
      return;
    }

    let cancelled = false;
    setCameraStatus('starting');
    setStatusMessage('Opening rear camera...');

    const start = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const DetectorCtor = window.BarcodeDetector!;
        const detector = new DetectorCtor({
          formats: ['qr_code', 'code_128', 'code_39', 'ean_13'],
        });

        setCameraStatus('active');
        setStatusMessage('Point camera at the Jewellery QR Tag...');

        timerRef.current = window.setInterval(async () => {
          if (handledRef.current || !videoRef.current || videoRef.current.readyState < 2) {
            return;
          }
          try {
            const barcodes = await detector.detect(videoRef.current);
            const firstRaw = barcodes.find((b) => b.rawValue && b.rawValue.trim())?.rawValue;
            if (firstRaw) {
              handledRef.current = true;
              const cleaned = firstRaw.trim();
              stopCamera();
              onScanCode(cleaned);
              onClose();
            }
          } catch {
            // Keep scanning smoothly on transient frame errors
          }
        }, 200);
      } catch {
        if (!cancelled) {
          setCameraStatus('fallback');
          setStatusMessage(
            'Camera permission was denied or unavailable. Enter or USB-scan the Tag Code below.'
          );
          window.setTimeout(() => manualInputRef.current?.focus(), 80);
        }
      }
    };

    void start();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, onClose, onScanCode]);

  if (!open) return null;

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualCode.trim();
    if (!cleaned) return;
    stopCamera();
    onScanCode(cleaned);
    onClose();
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/80 p-3 sm:p-4 backdrop-blur-xs">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-[#D4AF37]/70 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#D4AF37]/40 bg-[#0B132B] px-5 py-3.5 text-white">
          <div className="flex items-center gap-2">
            <QrCode className="h-5 w-5 text-[#D4AF37]" />
            <div>
              <h3 className="font-display text-base font-bold text-[#F5E6C4]">
                Scan Jewellery QR Tag
              </h3>
              <p className="text-[11px] text-[#C7CDD8]">
                Auto-adds tagged piece into bill instantly
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/80 hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {cameraStatus !== 'fallback' ? (
            <div className="relative overflow-hidden rounded-xl border-2 border-[#D4AF37]/70 bg-black aspect-[4/3]">
              <video
                ref={videoRef}
                playsInline
                muted
                className="h-full w-full object-cover"
              />
              {/* Crisp Gold Viewfinder Frame */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-44 w-44 rounded-xl border-2 border-[#D4AF37] shadow-[0_0_0_9999px_rgba(11,19,43,0.45)]" />
              </div>
              <div className="absolute bottom-2 left-2 right-2 rounded-lg bg-[#0B132B]/80 px-3 py-1.5 text-center text-xs font-semibold text-[#F5E6C4]">
                <Camera className="mr-1.5 inline h-3.5 w-3.5 text-[#D4AF37]" />
                {statusMessage}
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                <div className="font-bold">Camera Auto-Scan Fallback Ready</div>
                <p className="mt-0.5 leading-relaxed text-amber-900">{statusMessage}</p>
              </div>
            </div>
          )}

          {/* Always-ready Instant Manual / USB Barcode Input */}
          <form onSubmit={handleManualSubmit} className="space-y-2">
            <label className="block text-xs font-semibold text-[#4A433B]">
              Or Type / USB-Scan Tag Code
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9B8E7E]" />
                <input
                  ref={manualInputRef}
                  type="text"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value.toUpperCase())}
                  placeholder="e.g. LR-01, CH-05"
                  className="h-10 w-full rounded-lg border border-[#D6C7B2] pl-9 pr-3 font-mono text-sm font-bold uppercase text-[#0B132B] focus:border-[#B8860B] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="btn-gold h-10 whitespace-nowrap px-4 text-xs font-bold"
              >
                Add Tag
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
