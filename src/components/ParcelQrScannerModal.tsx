import React, { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Keyboard,
  QrCode,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Order, getOrderParcelCode, matchesOrderParcelCode } from '../types';

interface ParcelQrScannerModalProps {
  order: Order | null;
  stage: 'hub_pickup' | 'doorstep_verify';
  onVerified: (scannedCode: string) => void;
  onClose: () => void;
}

export const ParcelQrScannerModal: React.FC<ParcelQrScannerModalProps> = ({
  order,
  stage,
  onVerified,
  onClose,
}) => {
  const uniqueId = useId().replace(/:/g, '');
  const readerElementId = `sb-qr-reader-${uniqueId}`;
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const verifiedLockRef = useRef<boolean>(false);

  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'error'>('starting');
  const [cameraError, setCameraError] = useState<string>('');
  const [scanMismatchError, setScanMismatchError] = useState<string>('');
  const [manualInput, setManualInput] = useState<string>('');
  const [showManualFallback, setShowManualFallback] = useState<boolean>(false);
  const [retryCounter, setRetryCounter] = useState<number>(0);

  const expectedCode = order ? getOrderParcelCode(order) : '';

  const stopCameraCleanly = async () => {
    const instance = scannerRef.current;
    scannerRef.current = null;
    if (!instance) return;
    try {
      if (instance.isScanning) {
        await instance.stop();
      }
    } catch {
      // ignore stop errors when stream already ended
    }
    try {
      instance.clear();
    } catch {
      // ignore DOM clear errors
    }
  };

  useEffect(() => {
    if (!order) return;
    verifiedLockRef.current = false;
    setScanMismatchError('');
    setManualInput('');
    setCameraError('');
    setCameraState('starting');

    let cancelled = false;

    const startScanner = async () => {
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error(
            'Camera API unavailable on this browser. Use Manual Parcel ID entry below.'
          );
        }

        // Request permission explicitly first so Android WebView / Capacitor prompts cleanly
        const testStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        testStream.getTracks().forEach((track) => track.stop());

        if (cancelled) return;

        // Wait one animation frame to guarantee the reader container exists in DOM
        await new Promise((resolve) => requestAnimationFrame(resolve));
        if (cancelled) return;

        const container = document.getElementById(readerElementId);
        if (!container) {
          throw new Error('Scanner viewport could not be mounted.');
        }

        const html5QrCode = new Html5Qrcode(readerElementId, { verbose: false });
        scannerRef.current = html5QrCode;

        const onScanSuccess = (decodedText: string) => {
          if (verifiedLockRef.current || cancelled) return;
          const clean = (decodedText || '').trim();
          if (!clean) return;
          if (matchesOrderParcelCode(clean, order)) {
            verifiedLockRef.current = true;
            setScanMismatchError('');
            stopCameraCleanly().finally(() => {
              onVerified(expectedCode);
            });
          } else {
            setScanMismatchError(
              `Wrong parcel scanned ("${clean.slice(0, 32)}"). Expected ${expectedCode}.`
            );
          }
        };

        try {
          await html5QrCode.start(
            { facingMode: 'environment' },
            {
              fps: 10,
              qrbox: { width: 220, height: 220 },
              aspectRatio: 1,
            },
            onScanSuccess,
            () => {
              // ignore frame-level decode misses
            }
          );
        } catch {
          // Fallback to first available camera (front/laptop webcam)
          const cameras = await Html5Qrcode.getCameras();
          if (!cameras || cameras.length === 0) {
            throw new Error('No camera detected on this device.');
          }
          await html5QrCode.start(
            cameras[0].id,
            {
              fps: 10,
              qrbox: { width: 220, height: 220 },
              aspectRatio: 1,
            },
            onScanSuccess,
            () => {}
          );
        }

        if (!cancelled) {
          setCameraState('active');
        }
      } catch (err) {
        if (cancelled) return;
        const rawMsg = err instanceof Error ? err.message : String(err || '');
        const friendlyMsg =
          rawMsg.toLowerCase().includes('permission') ||
          rawMsg.toLowerCase().includes('notallowed')
            ? 'Camera permission denied. Allow camera access in device settings or use Manual Parcel ID entry below.'
            : rawMsg || 'Could not start camera QR scanner. Use Manual Parcel ID entry below.';
        setCameraError(friendlyMsg);
        setCameraState('error');
        setShowManualFallback(true);
      }
    };

    startScanner();

    return () => {
      cancelled = true;
      void stopCameraCleanly();
    };
  }, [order, readerElementId, expectedCode, retryCounter, onVerified]);

  if (!order) return null;

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualInput.trim();
    if (!trimmed) {
      setScanMismatchError(`Enter Parcel ID ${expectedCode} to verify.`);
      return;
    }
    if (!matchesOrderParcelCode(trimmed, order)) {
      setScanMismatchError(
        `Parcel ID mismatch ("${trimmed}"). Expected ${expectedCode}.`
      );
      return;
    }
    verifiedLockRef.current = true;
    setScanMismatchError('');
    stopCameraCleanly().finally(() => {
      onVerified(expectedCode);
    });
  };

  const handleClose = () => {
    stopCameraCleanly().finally(() => {
      onClose();
    });
  };

  const title =
    stage === 'hub_pickup'
      ? 'Hub Pickup — Scan Parcel QR'
      : 'Doorstep Check — Scan Parcel QR';
  const subtitle =
    stage === 'hub_pickup'
      ? 'Scan the printed shipping label at the Dispatch Hub to mark Out for Delivery.'
      : 'Re-scan the physical parcel label at customer doorstep to confirm right package.';

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden border border-slate-200 max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="bg-[#0F172A] px-4 py-3.5 text-white flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5 text-[#FFE500]" />
            </div>
            <div className="min-w-0">
              <h3 className="font-extrabold text-sm leading-tight">{title}</h3>
              <p className="text-[11px] text-slate-300 mt-0.5 leading-snug">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close scanner"
            className="w-9 h-9 rounded-lg hover:bg-white/10 text-slate-300 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3.5 overflow-y-auto">
          {/* Expected Parcel Target Strip */}
          <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Expected Parcel Label
              </p>
              <p className="text-sm font-black font-mono text-slate-900 tracking-tight truncate">
                {expectedCode}
              </p>
            </div>
            <div className="text-right min-w-0">
              <p className="text-[10px] font-bold uppercase text-slate-500">Customer</p>
              <p className="text-xs font-bold text-slate-800 truncate max-w-[140px]">
                {order.name}
              </p>
            </div>
          </div>

          {/* Camera Scanner Viewport */}
          <div className="relative rounded-xl overflow-hidden bg-slate-950 border border-slate-800 min-h-[250px] flex flex-col items-center justify-center">
            <div id={readerElementId} className="w-full" />

            {cameraState === 'starting' && (
              <div className="absolute inset-0 bg-slate-950 flex flex-col items-center justify-center text-white p-4 text-center">
                <Camera className="w-7 h-7 text-[#FFE500] mb-2" />
                <p className="text-xs font-bold">Initializing Rear Camera...</p>
                <p className="text-[11px] text-slate-400 mt-1">
                  Point camera at the QR code on the shipping label
                </p>
              </div>
            )}

            {cameraState === 'error' && (
              <div className="p-5 text-center text-white space-y-3">
                <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" />
                <p className="text-xs font-semibold text-slate-200 leading-relaxed">
                  {cameraError}
                </p>
                <button
                  type="button"
                  onClick={() => setRetryCounter((c) => c + 1)}
                  className="h-10 px-4 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold inline-flex items-center gap-1.5 border border-slate-700"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry Camera</span>
                </button>
              </div>
            )}
          </div>

          {/* Mismatch Error Banner */}
          {scanMismatchError && (
            <div className="rounded-xl bg-rose-50 border border-rose-300 px-3.5 py-2.5 flex items-start gap-2 text-xs text-rose-800 font-bold">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{scanMismatchError}</span>
            </div>
          )}

          {/* Manual Fallback Toggle / Form */}
          <div className="border-t border-slate-200 pt-3">
            {!showManualFallback ? (
              <button
                type="button"
                onClick={() => setShowManualFallback(true)}
                className="w-full h-11 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold flex items-center justify-center gap-2 transition"
              >
                <Keyboard className="w-4 h-4 text-slate-500" />
                <span>Label Damaged? Enter Parcel ID Manually</span>
              </button>
            ) : (
              <form onSubmit={handleManualSubmit} className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-extrabold uppercase tracking-wide text-slate-700">
                    Manual Parcel ID Verification
                  </label>
                  <span className="text-[10px] font-mono font-bold text-slate-500">
                    Format: {expectedCode}
                  </span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={manualInput}
                    onChange={(e) => {
                      setScanMismatchError('');
                      setManualInput(e.target.value.toUpperCase());
                    }}
                    placeholder={expectedCode}
                    autoCapitalize="characters"
                    className="flex-1 h-11 px-3 rounded-xl border border-slate-300 text-sm font-mono font-bold text-slate-900 focus:border-[#2874F0] focus:ring-2 focus:ring-blue-100 outline-none uppercase"
                  />
                  <button
                    type="submit"
                    className="h-11 px-4 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0 transition"
                  >
                    <CheckCircle2 className="w-4 h-4 text-[#FFE500]" />
                    <span>Verify</span>
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>Barcode verification prevents wrong-parcel handovers.</span>
          </div>
        </div>
      </div>
    </div>
  );
};
