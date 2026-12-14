import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { Camera, Check, Copy, Image as ImageIcon, Keyboard, Wifi, X } from 'lucide-react';
import { FlashcardSet, UiLanguage } from '../types';
import {
  assembleQrChunks,
  assembleTextChunks,
  buildMultiQrTextFrames,
  parseMultiQrTextFrame,
  parseQrChunkFrame,
} from '../utils/qrTransfer';
import { copyTextReliable, decodeSetFromSharePayload, parseImportedJson } from '../utils/storage';
import { NaucaSyncBundle } from '../utils/sync';
import {
  createWebRtcReceiver,
  createWebRtcSyncResponder,
  isWebRtcAnswerToken,
  isWebRtcOfferToken,
  isWebRtcSyncOfferToken,
  WebRtcReceiverSession,
} from '../utils/webrtcShare';
import { t } from '../i18n/translations';

interface QrScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  uiLanguage: UiLanguage;
  /** Optional: when used by WebRTC sender to scan receiver's Answer QR */
  expectAnswerOnly?: boolean;
  /** Optional: restrict to sync offers only when opened from SyncModal */
  expectSyncOfferOnly?: boolean;
  onAnswerScanned?: (answerToken: string) => void;
  onSetImported: (set: FlashcardSet) => void;
  onBuildSyncBundle?: () => NaucaSyncBundle;
  onSyncBundleReceived?: (bundle: NaucaSyncBundle) => void;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  isOpen,
  onClose,
  uiLanguage,
  expectAnswerOnly = false,
  expectSyncOfferOnly = false,
  onAnswerScanned,
  onSetImported,
  onBuildSyncBundle,
  onSyncBundleReceived,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const receiverRef = useRef<WebRtcReceiverSession | null>(null);
  const chunksRef = useRef<{ transferId: string; total: number; map: Map<number, string> }>({
    transferId: '',
    total: 0,
    map: new Map(),
  });

  const [cameraError, setCameraError] = useState<string>('');
  const [chunkProgress, setChunkProgress] = useState<{ received: number; total: number } | null>(null);
  const [answerQrUrl, setAnswerQrUrl] = useState<string>('');
  const [answerToken, setAnswerToken] = useState<string>('');
  const [answerAnimated, setAnswerAnimated] = useState(false);
  const [answerFrameIdx, setAnswerFrameIdx] = useState(0);
  const [copiedAnswer, setCopiedAnswer] = useState(false);
  const [p2pWaiting, setP2pWaiting] = useState(false);
  const [manualText, setManualText] = useState('');
  const [manualError, setManualError] = useState('');

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
  };

  const handleDecodedString = async (rawInput: string): Promise<boolean> => {
    const raw = rawInput.trim();
    if (!raw) return false;

    // 0. Multi-part P2P QR frames (NQRP|...)
    const p2pChunk = parseMultiQrTextFrame(raw, 'NQRP');
    if (p2pChunk) {
      if (chunksRef.current.transferId !== p2pChunk.transferId) {
        chunksRef.current = {
          transferId: p2pChunk.transferId,
          total: p2pChunk.total,
          map: new Map(),
        };
      }
      if (!chunksRef.current.map.has(p2pChunk.index)) {
        chunksRef.current.map.set(p2pChunk.index, p2pChunk.data);
        setChunkProgress({
          received: chunksRef.current.map.size,
          total: p2pChunk.total,
        });
      }
      if (chunksRef.current.map.size === p2pChunk.total) {
        const assembled = assembleTextChunks(chunksRef.current.map, p2pChunk.total);
        if (assembled) {
          setChunkProgress(null);
          return handleDecodedString(assembled);
        }
      }
      return true;
    }

    if (expectAnswerOnly) {
      if (isWebRtcAnswerToken(raw)) {
        stopCamera();
        onAnswerScanned?.(raw);
        onClose();
        return true;
      }
      return false;
    }

    // 1. Multi-part animated QR
    if (!expectSyncOfferOnly) {
      const chunk = parseQrChunkFrame(raw);
      if (chunk) {
        if (chunksRef.current.transferId !== chunk.transferId) {
          chunksRef.current = {
            transferId: chunk.transferId,
            total: chunk.total,
            map: new Map(),
          };
        }
        if (!chunksRef.current.map.has(chunk.index)) {
          chunksRef.current.map.set(chunk.index, chunk.data);
          setChunkProgress({
            received: chunksRef.current.map.size,
            total: chunk.total,
          });
        }
        if (chunksRef.current.map.size === chunk.total) {
          const assembled = assembleQrChunks(chunksRef.current.map, chunk.total);
          if (assembled) {
            stopCamera();
            onSetImported(assembled);
            onClose();
            return true;
          }
        }
        return true;
      }
    }

    // 2a. WebRTC P2P Sync Offer
    if (isWebRtcSyncOfferToken(raw) && !p2pWaiting) {
      if (!onBuildSyncBundle || !onSyncBundleReceived) {
        return false;
      }
      stopCamera();
      setP2pWaiting(true);
      setManualError('');
      try {
        const localBundle = onBuildSyncBundle();
        const session = await createWebRtcSyncResponder(
          raw,
          localBundle,
          (remoteBundle) => {
            onSyncBundleReceived(remoteBundle);
            onClose();
          },
          () => {
            setCameraError('P2P sync connection error.');
            setP2pWaiting(false);
          }
        );
        receiverRef.current = session;
        setAnswerToken(session.answerToken);
        const qr = await QRCode.toDataURL(session.answerToken, {
          errorCorrectionLevel: 'L',
          width: 360,
          margin: 3,
          color: { dark: '#0a092d', light: '#ffffff' },
        });
        setAnswerQrUrl(qr);
        return true;
      } catch {
        setCameraError('WebRTC connection failed.');
        setP2pWaiting(false);
        return false;
      }
    }

    if (expectSyncOfferOnly) {
      return false;
    }

    // 2b. WebRTC P2P Set Offer
    if (isWebRtcOfferToken(raw) && !p2pWaiting) {
      stopCamera();
      setP2pWaiting(true);
      setManualError('');
      try {
        const session = await createWebRtcReceiver(
          raw,
          (receivedSet) => {
            onSetImported(receivedSet);
            onClose();
          },
          () => {
            setCameraError('P2P connection error.');
            setP2pWaiting(false);
          }
        );
        receiverRef.current = session;
        setAnswerToken(session.answerToken);
        const qr = await QRCode.toDataURL(session.answerToken, {
          errorCorrectionLevel: 'L',
          width: 360,
          margin: 3,
          color: { dark: '#0a092d', light: '#ffffff' },
        });
        setAnswerQrUrl(qr);
        return true;
      } catch {
        setCameraError('WebRTC connection failed.');
        setP2pWaiting(false);
        return false;
      }
    }

    // 3. Direct ?shareId= URL
    const shareIdMatch = raw.match(/[?&]shareId=([a-zA-Z0-9]+)/);
    if (shareIdMatch) {
      try {
        const resp = await fetch(`/api/share/${encodeURIComponent(shareIdMatch[1])}`);
        if (resp.ok) {
          const rawSet = await resp.json();
          const parsed = parseImportedJson(JSON.stringify({ sets: [rawSet] }));
          if (parsed.length > 0) {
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
      stopCamera();
      onSetImported(decoded);
      onClose();
      return true;
    }

    return false;
  };

  // Cycle animated Answer QR frames when enabled
  const answerFrames = answerToken ? buildMultiQrTextFrames(answerToken, 105, 'NQRP') : [];
  useEffect(() => {
    if (!isOpen || !answerToken || !answerAnimated || answerFrames.length <= 1) return;
    const id = window.setInterval(() => {
      setAnswerFrameIdx((prev) => (prev + 1) % answerFrames.length);
    }, 360);
    return () => window.clearInterval(id);
  }, [isOpen, answerToken, answerAnimated, answerFrames.length]);

  useEffect(() => {
    if (!isOpen || !answerToken) return;
    let cancelled = false;
    const content = answerAnimated
      ? answerFrames[answerFrameIdx % Math.max(1, answerFrames.length)] ?? answerToken
      : answerToken;
    QRCode.toDataURL(content, {
      errorCorrectionLevel: 'L',
      width: 360,
      margin: 3,
      color: { dark: '#0a092d', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setAnswerQrUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen, answerToken, answerAnimated, answerFrameIdx]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    let animId = 0;
    let lastScanAt = 0;
    let scanningFrame = false;

    setCameraError('');
    setChunkProgress(null);
    setAnswerQrUrl('');
    setAnswerToken('');
    setAnswerAnimated(false);
    setAnswerFrameIdx(0);
    setCopiedAnswer(false);
    setP2pWaiting(false);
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
          if (!scanningFrame && now - lastScanAt >= 90) {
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
                  canvas.width = video.videoWidth;
                  canvas.height = video.videoHeight;
                  const ctx = canvas.getContext('2d', { willReadFrequently: true });
                  if (ctx) {
                    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                    const code = jsQR(imgData.data, imgData.width, imgData.height, {
                      inversionAttempts: 'attemptBoth',
                    });
                    if (code?.data) {
                      decodedText = code.data;
                    } else if (canvas.width > 480 && canvas.height > 480) {
                      // Center crop pass helps jsQR decode dense QR codes in the middle of the frame
                      const cropW = Math.round(canvas.width * 0.65);
                      const cropH = Math.round(canvas.height * 0.65);
                      const cropX = Math.round((canvas.width - cropW) / 2);
                      const cropY = Math.round((canvas.height - cropH) / 2);
                      const cropData = ctx.getImageData(cropX, cropY, cropW, cropH);
                      const cropCode = jsQR(cropData.data, cropData.width, cropData.height, {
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
      receiverRef.current?.close();
      receiverRef.current = null;
    };
  }, [isOpen]);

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
              {expectAnswerOnly ? t(lang, 'scanAnswerTitle') : t(lang, 'scanQrTitle')}
            </h2>
          </div>
          <button className="btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ alignItems: 'center', textAlign: 'center', gap: 16 }}>
          {answerQrUrl ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, width: '100%' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--success)' }}>
                <Wifi size={18} /> {t(lang, 'p2pShowAnswerToSender')}
              </div>
              <div style={{ background: '#fff', padding: 12, borderRadius: 14, width: '100%', maxWidth: 340 }}>
                <img
                  src={answerQrUrl}
                  alt="WebRTC Answer QR"
                  style={{ width: '100%', height: 'auto', display: 'block', imageRendering: 'pixelated' }}
                />
              </div>
              {answerFrames.length > 1 && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center' }}>
                  <button
                    type="button"
                    className={`btn ${!answerAnimated ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                    onClick={() => setAnswerAnimated(false)}
                  >
                    {t(lang, 'p2pQrSingleMode')}
                  </button>
                  <button
                    type="button"
                    className={`btn ${answerAnimated ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                    onClick={() => {
                      setAnswerFrameIdx(0);
                      setAnswerAnimated(true);
                    }}
                  >
                    {t(lang, 'p2pQrSmallAnimMode', { count: answerFrames.length })}
                  </button>
                  {answerAnimated && (
                    <span className="badge">
                      {t(lang, 'qrFrameLabel', {
                        current: (answerFrameIdx % answerFrames.length) + 1,
                        total: answerFrames.length,
                      })}
                    </span>
                  )}
                </div>
              )}
              {answerToken && (
                <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    {t(lang, 'p2pOrCopyAnswerText')}
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      readOnly
                      className="field-input"
                      style={{ fontSize: '0.78rem', padding: '7px 10px' }}
                      value={answerToken}
                      onFocus={(e) => e.currentTarget.select()}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ flexShrink: 0, padding: '7px 12px', fontSize: '0.82rem' }}
                      onClick={async () => {
                        const ok = await copyTextReliable(answerToken);
                        if (ok) {
                          setCopiedAnswer(true);
                          setTimeout(() => setCopiedAnswer(false), 1800);
                        }
                      }}
                    >
                      {copiedAnswer ? <Check size={14} color="var(--success)" /> : <Copy size={14} />}
                      {copiedAnswer ? t(lang, 'copied') : t(lang, 'copyCodeBtn')}
                    </button>
                  </div>
                </div>
              )}
              <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                {t(lang, 'p2pWaitingTransfer')}
              </div>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                style={{
                  width: '100%',
                  maxHeight: 270,
                  borderRadius: 12,
                  background: '#000',
                  objectFit: 'cover',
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
                    placeholder={
                      expectAnswerOnly
                        ? 'NRTC_AZ|... / NRTC_A|...'
                        : 'NRTC_OZ|... / NRTC_SOZ|... / #share=...'
                    }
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
