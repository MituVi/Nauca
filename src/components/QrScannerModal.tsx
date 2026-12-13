import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { Camera, Image as ImageIcon, Wifi, X } from 'lucide-react';
import { FlashcardSet, UiLanguage } from '../types';
import { assembleQrChunks, parseQrChunkFrame } from '../utils/qrTransfer';
import { decodeSetFromSharePayload, parseImportedJson } from '../utils/storage';
import { createWebRtcReceiver, WebRtcReceiverSession } from '../utils/webrtcShare';
import { t } from '../i18n/translations';

interface QrScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  uiLanguage: UiLanguage;
  /** Optional: when used by WebRTC sender to scan receiver's Answer QR */
  expectAnswerOnly?: boolean;
  onAnswerScanned?: (answerToken: string) => void;
  onSetImported: (set: FlashcardSet) => void;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  isOpen,
  onClose,
  uiLanguage,
  expectAnswerOnly = false,
  onAnswerScanned,
  onSetImported,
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
  const [p2pWaiting, setP2pWaiting] = useState(false);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
  };

  const handleDecodedString = async (raw: string) => {
    if (!raw) return;

    if (expectAnswerOnly) {
      if (raw.startsWith('NRTC_A|')) {
        stopCamera();
        onAnswerScanned?.(raw);
        onClose();
      }
      return;
    }

    // 1. Multi-part animated QR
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
        }
      }
      return;
    }

    // 2. WebRTC P2P Offer
    if (raw.startsWith('NRTC_O|') && !p2pWaiting) {
      stopCamera();
      setP2pWaiting(true);
      try {
        const session = await createWebRtcReceiver(
          raw,
          (receivedSet) => {
            onSetImported(receivedSet);
            onClose();
          },
          () => {
            setCameraError('Błąd połączenia P2P.');
            setP2pWaiting(false);
          }
        );
        receiverRef.current = session;
        const qr = await QRCode.toDataURL(session.answerToken, {
          errorCorrectionLevel: 'L',
          width: 240,
          margin: 2,
          color: { dark: '#0a092d', light: '#ffffff' },
        });
        setAnswerQrUrl(qr);
      } catch {
        setCameraError('Nie udało się nawiązać połączenia WebRTC.');
        setP2pWaiting(false);
      }
      return;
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
            return;
          }
        }
      } catch {
        // Ignore
      }
    }

    // 4. Direct #share= URL
    const hashIdx = raw.indexOf('#share=');
    const payload = hashIdx !== -1 ? raw.slice(hashIdx + '#share='.length) : raw;
    const decoded = decodeSetFromSharePayload(payload);
    if (decoded) {
      stopCamera();
      onSetImported(decoded);
      onClose();
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    let animId = 0;

    setCameraError('');
    setChunkProgress(null);
    setAnswerQrUrl('');
    setP2pWaiting(false);
    chunksRef.current = { transferId: '', total: 0, map: new Map() };

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Brak dostępu do kamery (wymagane HTTPS lub localhost). Użyj zdjęcia QR poniżej.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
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

        const scanLoop = () => {
          if (!active) return;
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const code = jsQR(imgData.data, imgData.width, imgData.height);
              if (code?.data) {
                handleDecodedString(code.data);
              }
            }
          }
          animId = window.requestAnimationFrame(scanLoop);
        };
        animId = window.requestAnimationFrame(scanLoop);
      } catch {
        setCameraError('Nie udało się uruchomić kamery. Możesz wgrać zdjęcie kodu QR poniżej.');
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
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, img.width, img.height);
      const code = jsQR(data.data, data.width, data.height);
      if (code?.data) {
        handleDecodedString(code.data);
      } else {
        setCameraError('Nie znaleziono kodu QR na wybranym zdjęciu.');
      }
    };
    img.src = URL.createObjectURL(file);
    e.target.value = '';
  };

  if (!isOpen) return null;
  const lang = uiLanguage;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel animate-in" style={{ maxWidth: 500 }} onClick={(e) => e.stopPropagation()}>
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

        <div className="modal-body" style={{ alignItems: 'center', textAlign: 'center' }}>
          {answerQrUrl ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--success)' }}>
                <Wifi size={18} /> {t(lang, 'p2pShowAnswerToSender')}
              </div>
              <img
                src={answerQrUrl}
                alt="WebRTC Answer QR"
                style={{ width: 230, height: 230, borderRadius: 12, background: '#fff', padding: 8 }}
              />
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
                  maxHeight: 290,
                  borderRadius: 12,
                  background: '#000',
                  objectFit: 'cover',
                  display: cameraError ? 'none' : 'block',
                }}
              />
              <canvas ref={canvasRef} style={{ display: 'none' }} />

              {cameraError && (
                <div className="feedback-banner incorrect" style={{ width: '100%', marginTop: 0 }}>
                  <span style={{ fontSize: '0.86rem', color: 'var(--error)' }}>{cameraError}</span>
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
            </>
          )}
        </div>
      </div>
    </div>
  );
};
