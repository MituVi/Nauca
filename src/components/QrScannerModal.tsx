import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, Image as ImageIcon, Keyboard, QrCode, X } from 'lucide-react';
import { FlashcardSet, UiLanguage } from '../types';
import { assembleQrChunks, parseQrChunkFrame } from '../utils/qrTransfer';
import { decodeSetFromSharePayload, parseImportedJson } from '../utils/storage';
import { extractP2pCode } from '../utils/peerLink';
import { P2pHostPanel } from './P2pHostPanel';
import { t } from '../i18n/translations';

interface QrScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  uiLanguage: UiLanguage;
  onSetImported: (set: FlashcardSet) => void;
  /** Called when a one-scan P2P code/URL is detected. */
  onP2pCode?: (code: string) => void;
  /** Allow switching to "Show receive code" tab (for devices without camera). */
  allowReceiveCode?: boolean;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  isOpen,
  onClose,
  uiLanguage,
  onSetImported,
  onP2pCode,
  allowReceiveCode = false,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const handledRef = useRef(false);
  const chunksRef = useRef<{
    transferId: string;
    total: number;
    map: Map<number, string>;
  }>({
    transferId: '',
    total: 0,
    map: new Map(),
  });

  const [cameraError, setCameraError] = useState<string>('');
  const [chunkProgress, setChunkProgress] = useState<{
    received: number;
    total: number;
    indices: number[];
  } | null>(null);
  const [manualText, setManualText] = useState('');
  const [manualError, setManualError] = useState('');
  const [tab, setTab] = useState<'scan' | 'receive'>('scan');

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
  };

  const handleDecodedString = async (rawInput: string): Promise<boolean> => {
    const raw = rawInput.trim();
    if (!raw || handledRef.current) return false;

    // 1. One-scan P2P (?p2p=CODE URL or bare 6-character code)
    const p2pCode = extractP2pCode(raw);
    if (p2pCode && onP2pCode) {
      handledRef.current = true;
      stopCamera();
      onClose();
      onP2pCode(p2pCode);
      return true;
    }

    // 2. Multi-part animated set QR
    const chunk = parseQrChunkFrame(raw);
    if (chunk) {
      if (chunksRef.current.transferId !== chunk.transferId) {
        chunksRef.current = { transferId: chunk.transferId, total: chunk.total, map: new Map() };
      }
      if (!chunksRef.current.map.has(chunk.index)) {
        chunksRef.current.map.set(chunk.index, chunk.data);
        setChunkProgress({
          received: chunksRef.current.map.size,
          total: chunk.total,
          indices: Array.from(chunksRef.current.map.keys()).sort((a, b) => a - b),
        });
      }
      if (chunksRef.current.map.size === chunk.total) {
        const assembled = assembleQrChunks(chunksRef.current.map, chunk.total);
        setChunkProgress(null);
        chunksRef.current = { transferId: '', total: 0, map: new Map() };
        if (assembled) {
          handledRef.current = true;
          stopCamera();
          onSetImported(assembled);
          onClose();
          return true;
        }
        setCameraError(t(uiLanguage, 'qrInvalidCode'));
        return false;
      }
      return true;
    }

    // 3. Direct ?shareId= URL (dev server short links)
    const shareIdMatch = raw.match(/[?&]shareId=([a-zA-Z0-9]+)/);
    if (shareIdMatch) {
      try {
        const resp = await fetch(`/api/share/${encodeURIComponent(shareIdMatch[1])}`);
        if (resp.ok) {
          const rawSet = await resp.json();
          const parsed = parseImportedJson(JSON.stringify({ sets: [rawSet] }));
          if (parsed.length > 0) {
            handledRef.current = true;
            stopCamera();
            onSetImported(parsed[0]);
            onClose();
            return true;
          }
        }
      } catch {
        // Ignore
      }
    }

    // 4. Direct #share= URL or raw payload
    const hashIdx = raw.indexOf('#share=');
    const payload = hashIdx !== -1 ? raw.slice(hashIdx + '#share='.length) : raw;
    const decoded = decodeSetFromSharePayload(payload);
    if (decoded) {
      handledRef.current = true;
      stopCamera();
      onSetImported(decoded);
      onClose();
      return true;
    }

    return false;
  };

  useEffect(() => {
    if (!isOpen) {
      setTab('scan');
      return;
    }
    if (tab !== 'scan') return;
    let active = true;
    let animId = 0;
    let lastScanAt = 0;
    let scanningFrame = false;

    handledRef.current = false;
    setCameraError('');
    setChunkProgress(null);
    setManualText('');
    setManualError('');
    chunksRef.current = { transferId: '', total: 0, map: new Map() };

    type BarcodeDetectorLike = {
      detect: (source: ImageBitmapSource) => Promise<{ rawValue?: string }[]>;
    };
    let nativeDetector: BarcodeDetectorLike | null = null;
    try {
      const BD = (window as unknown as {
        BarcodeDetector?: new (opts?: { formats?: string[] }) => BarcodeDetectorLike;
      }).BarcodeDetector;
      if (BD) {
        nativeDetector = new BD({ formats: ['qr_code'] });
      }
    } catch {
      nativeDetector = null;
    }

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(t(uiLanguage, 'cameraUnavailableTextFallback'));
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        });
        if (!active) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        const scanLoop = async (now: number) => {
          if (!active) return;
          if (!scanningFrame && now - lastScanAt >= 85) {
            lastScanAt = now;
            const video = videoRef.current;
            const canvas = canvasRef.current;
            if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
              scanningFrame = true;
              try {
                let decodedText: string | null = null;

                if (nativeDetector) {
                  try {
                    const barcodes = await nativeDetector.detect(video);
                    const hit = barcodes.find((b) => b.rawValue);
                    if (hit?.rawValue) decodedText = hit.rawValue;
                  } catch {
                    nativeDetector = null;
                  }
                }

                if (!decodedText && active) {
                  const vw = video.videoWidth;
                  const vh = video.videoHeight;
                  const ctx = canvas.getContext('2d', { willReadFrequently: true });
                  if (ctx && vw > 0 && vh > 0) {
                    // Pass 1: downscaled full frame (fast & low noise)
                    const scale = Math.min(1, 640 / Math.max(vw, vh));
                    const dw = Math.round(vw * scale);
                    const dh = Math.round(vh * scale);
                    canvas.width = dw;
                    canvas.height = dh;
                    ctx.drawImage(video, 0, 0, dw, dh);
                    const fullData = ctx.getImageData(0, 0, dw, dh);
                    const fullCode = jsQR(fullData.data, dw, dh, {
                      inversionAttempts: 'dontInvert',
                    });
                    if (fullCode?.data) {
                      decodedText = fullCode.data;
                    } else {
                      // Pass 2: crisp center square crop directly from native video pixels
                      const side = Math.round(Math.min(vw, vh) * 0.7);
                      const sx = Math.round((vw - side) / 2);
                      const sy = Math.round((vh - side) / 2);
                      const outSide = Math.min(520, side);
                      canvas.width = outSide;
                      canvas.height = outSide;
                      ctx.drawImage(video, sx, sy, side, side, 0, 0, outSide, outSide);
                      const cropData = ctx.getImageData(0, 0, outSide, outSide);
                      const cropCode = jsQR(cropData.data, outSide, outSide, {
                        inversionAttempts: 'attemptBoth',
                      });
                      if (cropCode?.data) decodedText = cropCode.data;
                    }
                  }
                }

                if (decodedText && active) {
                  await handleDecodedString(decodedText);
                }
              } finally {
                scanningFrame = false;
              }
            }
          }
          if (active) {
            animId = window.requestAnimationFrame(scanLoop);
          }
        };
        animId = window.requestAnimationFrame(scanLoop);
      } catch {
        setCameraError(t(uiLanguage, 'cameraUnavailableTextFallback'));
      }
    };

    startCamera();

    return () => {
      active = false;
      window.cancelAnimationFrame(animId);
      stopCamera();
    };
  }, [isOpen, tab]);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, img.width, img.height);
      const code = jsQR(data.data, data.width, data.height, {
        inversionAttempts: 'attemptBoth',
      });
      if (code?.data) {
        handleDecodedString(code.data).then((ok) => {
          if (!ok) setManualError(t(uiLanguage, 'qrInvalidCode'));
        });
      } else {
        setCameraError(t(uiLanguage, 'qrNotFoundInImage'));
      }
    };
    img.src = URL.createObjectURL(file);
    e.target.value = '';
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setManualError('');
    if (!manualText.trim()) return;
    const ok = await handleDecodedString(manualText);
    if (!ok) {
      setManualError(t(uiLanguage, 'qrInvalidCode'));
    }
  };

  if (!isOpen) return null;
  const lang = uiLanguage;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel animate-in" style={{ maxWidth: 540 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Camera size={20} color="var(--badge-text)" />
            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>
              {t(lang, 'scanQrTitle')}
            </h2>
          </div>
          <button className="btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ alignItems: 'center', textAlign: 'center', gap: 16 }}>
          {allowReceiveCode && (
            <div className="mode-tabs" style={{ width: '100%' }}>
              <button
                type="button"
                className={`mode-tab ${tab === 'scan' ? 'active' : ''}`}
                style={{ flex: 1, justifyContent: 'center' }}
                onClick={() => setTab('scan')}
              >
                <Camera size={15} /> {t(lang, 'scanQrTitle')}
              </button>
              <button
                type="button"
                className={`mode-tab ${tab === 'receive' ? 'active' : ''}`}
                style={{ flex: 1, justifyContent: 'center' }}
                onClick={() => setTab('receive')}
              >
                <QrCode size={15} /> {t(lang, 'p2pReceiveCodeMode')}
              </button>
            </div>
          )}

          {tab === 'receive' && allowReceiveCode ? (
            <P2pHostPanel
              kind="receive-set"
              uiLanguage={lang}
              onRemoteSet={(receivedSet) => {
                onSetImported(receivedSet);
                onClose();
              }}
            />
          ) : (
          <>
              <video
                ref={videoRef}
                playsInline
                muted
                style={{
                  width: '100%',
                  maxHeight: 280,
                  borderRadius: 12,
                  background: '#000',
                  objectFit: 'contain',
                  display: cameraError ? 'none' : 'block',
                }}
              />
              <canvas ref={canvasRef} style={{ display: 'none' }} />

              {cameraError && (
                <div className="feedback-banner incorrect" style={{ width: '100%', marginTop: 0 }}>
                  <span style={{ fontSize: '0.84rem', color: 'var(--error)' }}>{cameraError}</span>
                </div>
              )}

              {chunkProgress && (
                <div style={{ width: '100%' }}>
                  <div style={{ fontSize: '0.86rem', fontWeight: 700, marginBottom: 6 }}>
                    {t(lang, 'qrChunksProgress', {
                      received: chunkProgress.received,
                      total: chunkProgress.total,
                    })}
                  </div>
                  <div style={{ display: 'flex', gap: 4, justifyContent: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
                    {Array.from({ length: chunkProgress.total }, (_, i) => i + 1).map((n) => {
                      const got = chunkProgress.indices.includes(n);
                      return (
                        <span
                          key={n}
                          className={`badge ${got ? 'badge-success' : ''}`}
                          style={{ opacity: got ? 1 : 0.45 }}
                        >
                          {n}
                        </span>
                      );
                    })}
                  </div>
                  <div className="progress-track" style={{ height: 10 }}>
                    <div
                      className="progress-fill-mastered"
                      style={{ width: `${Math.round((chunkProgress.received / chunkProgress.total) * 100)}%` }}
                    />
                  </div>
                </div>
              )}

              <label className="btn btn-secondary" style={{ cursor: 'pointer' }}>
                <ImageIcon size={16} /> {t(lang, 'scanQrFromImage')}
                <input
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={handleImageUpload}
                />
              </label>

              {/* Manual text entry fallback (when no camera is available) */}
              <form
                onSubmit={handleManualSubmit}
                style={{
                  width: '100%',
                  padding: 12,
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  textAlign: 'left',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.84rem', fontWeight: 700 }}>
                  <Keyboard size={15} color="var(--badge-text)" />
                  <span>{t(lang, 'qrTextFallbackTitle')}</span>
                </div>
                {manualError && (
                  <div style={{ fontSize: '0.8rem', color: 'var(--error)', fontWeight: 600 }}>
                    {manualError}
                  </div>
                )}
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    className="field-input"
                    style={{ fontSize: '0.82rem', padding: '8px 10px' }}
                    placeholder={t(lang, 'p2pCodePlaceholder')}
                    value={manualText}
                    onChange={(e) => {
                      setManualText(e.target.value);
                      setManualError('');
                    }}
                  />
                  <button type="submit" className="btn btn-primary" style={{ flexShrink: 0, padding: '8px 14px' }}>
                    {t(lang, 'qrTextSubmitBtn')}
                  </button>
                </div>
              </form>
          </>
          )}
        </div>
      </div>
    </div>
  );
};
