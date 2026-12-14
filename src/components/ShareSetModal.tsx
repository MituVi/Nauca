import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Mail,
  MessageCircle,
  Pause,
  Play,
  QrCode,
  Radio,
  Send,
  Share2,
  Wifi,
  X,
} from 'lucide-react';
import { FlashcardSet, UiLanguage } from '../types';
import { copyTextReliable, downloadJsonFile, encodeSetForShare } from '../utils/storage';
import {
  buildMultiQrFrames,
  buildMultiQrTextFrames,
  renderCrispQrDataUrl,
} from '../utils/qrTransfer';
import { createWebRtcSender, WebRtcSenderSession } from '../utils/webrtcShare';
import { QrScannerModal } from './QrScannerModal';
import { t } from '../i18n/translations';

interface ShareSetModalProps {
  isOpen: boolean;
  onClose: () => void;
  set: FlashcardSet | null;
  uiLanguage: UiLanguage;
}

type ShareTab = 'link' | 'qr' | 'p2p';

function normalizeOriginInput(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';
  }
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  const port = typeof window !== 'undefined' ? window.location.port : '';
  if (port && /^https?:\/\/[^/:]+$/i.test(withProtocol)) {
    return `${withProtocol}:${port}`;
  }
  return withProtocol;
}

export const ShareSetModal: React.FC<ShareSetModalProps> = ({
  isOpen,
  onClose,
  set,
  uiLanguage,
}) => {
  const [tab, setTab] = useState<ShareTab>('qr');
  const [hostOrigin, setHostOrigin] = useState(() =>
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173'
  );
  const [shortShareId, setShortShareId] = useState<string | null>(null);
  const [useAnimatedQr, setUseAnimatedQr] = useState(false);
  const [frameIdx, setFrameIdx] = useState(0);
  const [animPlaying, setAnimPlaying] = useState(true);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrError, setQrError] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [shareNote, setShareNote] = useState<string>('');

  // WebRTC P2P state
  const senderRef = useRef<WebRtcSenderSession | null>(null);
  const [p2pStatus, setP2pStatus] = useState<'idle' | 'waiting' | 'connecting' | 'connected' | 'sent' | 'error'>('idle');
  const [p2pOfferToken, setP2pOfferToken] = useState<string>('');
  const [p2pOfferAnimated, setP2pOfferAnimated] = useState(true);
  const [p2pOfferPlaying, setP2pOfferPlaying] = useState(true);
  const [p2pOfferFrameIdx, setP2pOfferFrameIdx] = useState(0);
  const [p2pOfferCopied, setP2pOfferCopied] = useState(false);
  const [p2pAnswerScanOpen, setP2pAnswerScanOpen] = useState(false);
  const [p2pAnswerPaste, setP2pAnswerPaste] = useState('');

  const multiQrFrames = useMemo(() => (set ? buildMultiQrFrames(set, 340) : []), [set]);

  useEffect(() => {
    if (!isOpen || !set) return;
    let cancelled = false;
    setShortShareId(null);
    setFrameIdx(0);

    if (typeof window !== 'undefined' && /localhost|127\.0\.0\.1/.test(window.location.hostname)) {
      fetch('/api/network-info')
        .then((r) => (r.ok ? r.json() : null))
        .then((info: { origin?: string | null } | null) => {
          if (!cancelled && info?.origin) {
            setHostOrigin(info.origin);
          }
        })
        .catch(() => {});
    }

    fetch('/api/share', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ set }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((res: { id?: string } | null) => {
        if (!cancelled) {
          if (res?.id) {
            setShortShareId(res.id);
          } else if (multiQrFrames.length > 1) {
            // Static host + larger set -> default to animated QR
            setUseAnimatedQr(true);
          }
        }
      })
      .catch(() => {
        if (!cancelled && multiQrFrames.length > 1) {
          setUseAnimatedQr(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, set]);

  // Cycle animated QR frames
  useEffect(() => {
    if (!isOpen || tab !== 'qr' || !useAnimatedQr || !animPlaying || multiQrFrames.length <= 1) return;
    const id = window.setInterval(() => {
      setFrameIdx((prev) => (prev + 1) % multiQrFrames.length);
    }, 650);
    return () => window.clearInterval(id);
  }, [isOpen, tab, useAnimatedQr, animPlaying, multiQrFrames.length]);

  const payload = useMemo(() => (set ? encodeSetForShare(set) : ''), [set]);
  const normalizedOrigin = normalizeOriginInput(hostOrigin);
  const shareUrl = shortShareId
    ? `${normalizedOrigin}/?shareId=${shortShareId}`
    : `${normalizedOrigin}/#share=${payload}`;
  const isLocalhost = /localhost|127\.0\.0\.1/.test(normalizedOrigin);

  const activeQrContent = useAnimatedQr
    ? multiQrFrames[frameIdx % Math.max(1, multiQrFrames.length)] ?? shareUrl
    : shareUrl;

  useEffect(() => {
    if (!isOpen || !set || tab !== 'qr') return;
    try {
      const url = renderCrispQrDataUrl(activeQrContent, 340, useAnimatedQr ? 'M' : 'L');
      setQrDataUrl(url);
      setQrError('');
    } catch {
      setQrDataUrl('');
      setQrError(t(uiLanguage, 'shareQrError'));
    }
  }, [isOpen, tab, activeQrContent, useAnimatedQr, set, uiLanguage]);

  // Start WebRTC sender when P2P tab is selected
  useEffect(() => {
    if (!isOpen || !set || tab !== 'p2p') {
      senderRef.current?.close();
      senderRef.current = null;
      setP2pStatus('idle');
      setP2pOfferToken('');
      setP2pOfferAnimated(true);
      setP2pOfferPlaying(true);
      setP2pOfferFrameIdx(0);
      setP2pOfferCopied(false);
      return;
    }

    let cancelled = false;
    setP2pStatus('waiting');
    createWebRtcSender(set, (st) => {
      if (!cancelled) setP2pStatus(st);
    })
      .then((session) => {
        if (cancelled) {
          session.close();
          return;
        }
        senderRef.current = session;
        setP2pOfferToken(session.offerToken);
      })
      .catch(() => {
        if (!cancelled) setP2pStatus('error');
      });

    return () => {
      cancelled = true;
      senderRef.current?.close();
      senderRef.current = null;
    };
  }, [isOpen, tab, set]);

  const p2pOfferFrames = useMemo(
    () => (p2pOfferToken ? buildMultiQrTextFrames(p2pOfferToken, 64, 'N4P') : []),
    [p2pOfferToken]
  );

  useEffect(() => {
    if (
      !isOpen ||
      tab !== 'p2p' ||
      !p2pOfferAnimated ||
      !p2pOfferPlaying ||
      p2pOfferFrames.length <= 1
    ) {
      return;
    }
    const id = window.setInterval(() => {
      setP2pOfferFrameIdx((prev) => (prev + 1) % p2pOfferFrames.length);
    }, 650);
    return () => window.clearInterval(id);
  }, [isOpen, tab, p2pOfferAnimated, p2pOfferPlaying, p2pOfferFrames.length]);

  const p2pOfferQr = useMemo(() => {
    if (!isOpen || tab !== 'p2p' || !p2pOfferToken) return '';
    const useMulti = p2pOfferAnimated && p2pOfferFrames.length > 1;
    const content = useMulti
      ? p2pOfferFrames[p2pOfferFrameIdx % p2pOfferFrames.length] ?? p2pOfferToken
      : p2pOfferToken;
    try {
      return renderCrispQrDataUrl(content, 340, useMulti ? 'M' : 'L');
    } catch {
      return '';
    }
  }, [isOpen, tab, p2pOfferToken, p2pOfferAnimated, p2pOfferFrameIdx, p2pOfferFrames]);

  if (!isOpen || !set) return null;

  const lang = uiLanguage;
  const shareText = `${set.title} (${set.cards.length} ${t(lang, 'cardsCount')})`;

  const handleSystemShare = async () => {
    setShareNote('');
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: set.title, text: shareText, url: shareUrl });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    await copyTextReliable(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    setShareNote(t(lang, 'shareSystemUnavailable'));
  };

  const handleCopyLink = async () => {
    const ok = await copyTextReliable(shareUrl);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const encodedMessage = encodeURIComponent(`${shareText}\n${shareUrl}`);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel animate-in" style={{ maxWidth: 590 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <Share2 size={20} color="var(--badge-text)" style={{ flexShrink: 0 }} />
            <h2 style={{ margin: 0, fontSize: '1.1rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {t(lang, 'shareTitle')}: {set.title}
            </h2>
          </div>
          <button className="btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {/* Tabs */}
          <div className="mode-tabs" style={{ width: '100%' }}>
            <button
              type="button"
              className={`mode-tab ${tab === 'qr' ? 'active' : ''}`}
              style={{ flex: 1, justifyContent: 'center' }}
              onClick={() => setTab('qr')}
            >
              <QrCode size={15} /> {t(lang, 'shareTabQr')}
            </button>
            <button
              type="button"
              className={`mode-tab ${tab === 'p2p' ? 'active' : ''}`}
              style={{ flex: 1, justifyContent: 'center' }}
              onClick={() => setTab('p2p')}
            >
              <Radio size={15} /> {t(lang, 'shareTabP2p')}
            </button>
            <button
              type="button"
              className={`mode-tab ${tab === 'link' ? 'active' : ''}`}
              style={{ flex: 1, justifyContent: 'center' }}
              onClick={() => setTab('link')}
            >
              <Share2 size={15} /> {t(lang, 'shareTabLink')}
            </button>
          </div>

          {/* Tab 1: QR (Link OR Animated Multi-QR) */}
          {tab === 'qr' && (
            <div
              style={{
                padding: 14,
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-card)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                <button
                  type="button"
                  className={`btn ${!useAnimatedQr ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ padding: '6px 12px', fontSize: '0.82rem' }}
                  onClick={() => setUseAnimatedQr(false)}
                >
                  {t(lang, 'qrModeUrl')}
                </button>
                <button
                  type="button"
                  className={`btn ${useAnimatedQr ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ padding: '6px 12px', fontSize: '0.82rem' }}
                  onClick={() => {
                    setFrameIdx(0);
                    setUseAnimatedQr(true);
                  }}
                >
                  {t(lang, 'qrModeAnimated', { count: multiQrFrames.length })}
                </button>
              </div>

              {qrError ? (
                <div className="feedback-banner incorrect" style={{ width: '100%', marginTop: 4 }}>
                  <span style={{ fontSize: '0.84rem', color: 'var(--error)' }}>{qrError}</span>
                </div>
              ) : qrDataUrl ? (
                <div style={{ background: '#fff', padding: 10, borderRadius: 14, width: '100%', maxWidth: 300 }}>
                  <img
                    src={qrDataUrl}
                    alt="QR"
                    style={{ width: '100%', height: 'auto', display: 'block', imageRendering: 'pixelated' }}
                  />
                </div>
              ) : null}

              {useAnimatedQr ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                  <span className="badge">
                    {t(lang, 'qrFrameLabel', {
                      current: (frameIdx % Math.max(1, multiQrFrames.length)) + 1,
                      total: multiQrFrames.length,
                    })}
                  </span>
                  {multiQrFrames.length > 1 && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '5px 10px', fontSize: '0.8rem' }}
                      onClick={() => setAnimPlaying((p) => !p)}
                    >
                      {animPlaying ? <Pause size={14} /> : <Play size={14} />}
                    </button>
                  )}
                  <div style={{ width: '100%', fontSize: '0.8rem', color: 'var(--text-secondary)', textAlign: 'center' }}>
                    {t(lang, 'qrAnimatedHint')}
                  </div>
                </div>
              ) : (
                <div style={{ width: '100%' }}>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: 8 }}>
                    {t(lang, 'shareStep1')} {t(lang, 'shareStep3')}
                  </div>
                  <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: 6 }}>
                    {t(lang, 'shareHostHint')}
                  </label>
                  <input
                    className="field-input"
                    placeholder="192.168.1.15:5173"
                    value={hostOrigin}
                    onChange={(e) => setHostOrigin(e.target.value)}
                  />
                  {isLocalhost && (
                    <div style={{ fontSize: '0.76rem', color: 'var(--warning)', marginTop: 6 }}>
                      {t(lang, 'shareLocalhostNote')}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Tab 2: Wi-Fi P2P (WebRTC) */}
          {tab === 'p2p' && (
            <div
              style={{
                padding: 14,
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-card)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 12,
                textAlign: 'center',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
                <Wifi size={18} color="var(--success)" /> {t(lang, 'p2pTitle')}
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                {t(lang, 'p2pDesc')}
              </div>

              {p2pStatus === 'sent' ? (
                <div className="feedback-banner correct" style={{ width: '100%', marginTop: 0 }}>
                  <span style={{ fontWeight: 700, color: 'var(--success)' }}>
                    {t(lang, 'p2pSentSuccess')}
                  </span>
                </div>
              ) : (
                <>
                  {p2pOfferQr && (
                    <div style={{ background: '#fff', padding: 12, borderRadius: 14, width: '100%', maxWidth: 330 }}>
                      <img
                        src={p2pOfferQr}
                        alt="WebRTC Offer QR"
                        style={{ width: '100%', height: 'auto', display: 'block', imageRendering: 'pixelated' }}
                      />
                    </div>
                  )}

                  {p2pOfferFrames.length > 1 && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center' }}>
                      <button
                        type="button"
                        className={`btn ${p2pOfferAnimated ? 'btn-primary' : 'btn-secondary'}`}
                        style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                        onClick={() => {
                          setP2pOfferFrameIdx(0);
                          setP2pOfferAnimated(true);
                        }}
                      >
                        {t(lang, 'p2pQrSmallAnimMode', { count: p2pOfferFrames.length })}
                      </button>
                      <button
                        type="button"
                        className={`btn ${!p2pOfferAnimated ? 'btn-primary' : 'btn-secondary'}`}
                        style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                        onClick={() => setP2pOfferAnimated(false)}
                      >
                        {t(lang, 'p2pQrSingleMode')}
                      </button>
                      {p2pOfferAnimated && (
                        <>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '5px 8px' }}
                            onClick={() => {
                              setP2pOfferPlaying(false);
                              setP2pOfferFrameIdx((p) => (p - 1 + p2pOfferFrames.length) % p2pOfferFrames.length);
                            }}
                          >
                            <ChevronLeft size={14} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '5px 8px' }}
                            onClick={() => setP2pOfferPlaying((p) => !p)}
                          >
                            {p2pOfferPlaying ? <Pause size={14} /> : <Play size={14} />}
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '5px 8px' }}
                            onClick={() => {
                              setP2pOfferPlaying(false);
                              setP2pOfferFrameIdx((p) => (p + 1) % p2pOfferFrames.length);
                            }}
                          >
                            <ChevronRight size={14} />
                          </button>
                          <span className="badge">
                            {t(lang, 'qrFrameLabel', {
                              current: (p2pOfferFrameIdx % p2pOfferFrames.length) + 1,
                              total: p2pOfferFrames.length,
                            })}
                          </span>
                        </>
                      )}
                    </div>
                  )}

                  {p2pOfferToken && (
                    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 6, textAlign: 'left' }}>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        {t(lang, 'p2pOrCopyOfferText')}
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input
                          readOnly
                          className="field-input"
                          style={{ fontSize: '0.78rem', padding: '7px 10px' }}
                          value={p2pOfferToken}
                          onFocus={(e) => e.currentTarget.select()}
                        />
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ flexShrink: 0, padding: '7px 12px', fontSize: '0.8rem' }}
                          onClick={async () => {
                            const ok = await copyTextReliable(p2pOfferToken);
                            if (ok) {
                              setP2pOfferCopied(true);
                              setTimeout(() => setP2pOfferCopied(false), 1800);
                            }
                          }}
                        >
                          {p2pOfferCopied ? <Check size={14} color="var(--success)" /> : <Copy size={14} />}
                          {p2pOfferCopied ? t(lang, 'copied') : t(lang, 'copyCodeBtn')}
                        </button>
                      </div>
                    </div>
                  )}

                  {(p2pStatus === 'connecting' || p2pStatus === 'connected') && (
                    <div className="feedback-banner correct" style={{ width: '100%', marginTop: 0 }}>
                      <span style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--badge-text)' }}>
                        {t(lang, 'p2pConnectingStatus')}
                      </span>
                    </div>
                  )}

                  {p2pStatus === 'error' && (
                    <div className="feedback-banner incorrect" style={{ width: '100%', marginTop: 0 }}>
                      <span style={{ fontSize: '0.84rem', color: 'var(--error)' }}>{t(lang, 'p2pConnectionError')}</span>
                    </div>
                  )}

                  <div
                    style={{
                      width: '100%',
                      paddingTop: 10,
                      borderTop: '1px solid var(--border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      {t(lang, 'p2pStep2Hint')}
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setP2pAnswerScanOpen(true)}
                    >
                      <Camera size={16} /> {t(lang, 'p2pScanAnswerBtn')}
                    </button>

                    <div style={{ width: '100%', display: 'flex', gap: 6 }}>
                      <input
                        className="field-input"
                        style={{ fontSize: '0.8rem', padding: '7px 10px' }}
                        placeholder="NRTC_A4:... / NRTC_A|..."
                        value={p2pAnswerPaste}
                        onChange={(e) => setP2pAnswerPaste(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ padding: '7px 12px', fontSize: '0.8rem' }}
                        onClick={() => {
                          if (p2pAnswerPaste.trim()) {
                            senderRef.current?.acceptAnswer(p2pAnswerPaste.trim()).catch(() => setP2pStatus('error'));
                          }
                        }}
                      >
                        OK
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Tab 3: Link / System Apps / JSON */}
          {tab === 'link' && (
            <div
              style={{
                padding: 14,
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-card)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>{t(lang, 'shareSystemBtn')}</div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                {t(lang, 'shareSystemDesc')}
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-primary" onClick={handleSystemShare}>
                  <Share2 size={16} /> {t(lang, 'shareSystemBtn')}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() =>
                    downloadJsonFile(
                      `nauca-${set.title.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.json`,
                      { format: 'nauca-export-v1', exportedAt: new Date().toISOString(), sets: [set] }
                    )
                  }
                >
                  <Download size={15} /> JSON
                </button>
                <button type="button" className="btn btn-secondary" onClick={handleCopyLink}>
                  {copied ? <Check size={15} color="var(--success)" /> : <Copy size={15} />}
                  {copied ? t(lang, 'copied') : t(lang, 'shareCopyLink')}
                </button>
              </div>

              {shareNote && (
                <div style={{ fontSize: '0.8rem', color: 'var(--warning)', lineHeight: 1.4 }}>
                  {shareNote}
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', paddingTop: 4 }}>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  {t(lang, 'shareOpenInApp')}
                </span>
                <a
                  className="btn btn-secondary"
                  style={{ padding: '6px 10px', fontSize: '0.8rem' }}
                  href={`https://wa.me/?text=${encodedMessage}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <MessageCircle size={14} /> WhatsApp
                </a>
                <a
                  className="btn btn-secondary"
                  style={{ padding: '6px 10px', fontSize: '0.8rem' }}
                  href={`https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Send size={14} /> Telegram
                </a>
                <a
                  className="btn btn-secondary"
                  style={{ padding: '6px 10px', fontSize: '0.8rem' }}
                  href={`mailto:?subject=${encodeURIComponent(set.title)}&body=${encodedMessage}`}
                >
                  <Mail size={14} /> Email
                </a>
              </div>
            </div>
          )}
        </div>
      </div>

      <QrScannerModal
        isOpen={p2pAnswerScanOpen}
        onClose={() => setP2pAnswerScanOpen(false)}
        uiLanguage={lang}
        expectAnswerOnly={true}
        onAnswerScanned={(token) => {
          senderRef.current?.acceptAnswer(token).catch(() => setP2pStatus('error'));
        }}
        onSetImported={() => {}}
      />
    </div>
  );
};
