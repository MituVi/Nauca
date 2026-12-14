import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Check,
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
  X,
} from 'lucide-react';
import { FlashcardSet, UiLanguage } from '../types';
import { copyTextReliable, downloadJsonFile, encodeSetForShare } from '../utils/storage';
import {
  buildMultiQrFrames,
  renderCrispQrDataUrl,
} from '../utils/qrTransfer';
import { extractP2pCode } from '../utils/peerLink';
import { P2pHostPanel } from './P2pHostPanel';
import { P2pJoinModal } from './P2pJoinModal';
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
  const [p2pDirection, setP2pDirection] = useState<'show' | 'scan'>('show');
  const [receiverCodeInput, setReceiverCodeInput] = useState('');
  const [receiverCodeErr, setReceiverCodeErr] = useState('');
  const [scanOpen, setScanOpen] = useState(false);
  const [sendingToCode, setSendingToCode] = useState<string | null>(null);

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

          {/* Tab 2: 1-Scan P2P */}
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
              }}
            >
              <div style={{ display: 'flex', gap: 8, width: '100%' }}>
                <button
                  type="button"
                  className={`btn ${p2pDirection === 'show' ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ flex: 1, fontSize: '0.82rem', padding: '7px 10px' }}
                  onClick={() => {
                    setP2pDirection('show');
                    setReceiverCodeErr('');
                  }}
                >
                  <QrCode size={15} /> {t(lang, 'p2pShowQrMode')}
                </button>
                <button
                  type="button"
                  className={`btn ${p2pDirection === 'scan' ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ flex: 1, fontSize: '0.82rem', padding: '7px 10px' }}
                  onClick={() => setP2pDirection('scan')}
                >
                  <Camera size={15} /> {t(lang, 'p2pScanReceiverMode')}
                </button>
              </div>

              {p2pDirection === 'show' ? (
                <P2pHostPanel
                  kind="set"
                  uiLanguage={lang}
                  getPayload={() => set}
                />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, width: '100%' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setScanOpen(true)}
                  >
                    <Camera size={16} /> {t(lang, 'scanQrBtn')}
                  </button>

                  {receiverCodeErr && (
                    <div className="feedback-banner incorrect" style={{ width: '100%', marginTop: 0 }}>
                      <span style={{ fontSize: '0.84rem', color: 'var(--error)' }}>{receiverCodeErr}</span>
                    </div>
                  )}

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      setReceiverCodeErr('');
                      const code = extractP2pCode(receiverCodeInput);
                      if (!code) {
                        setReceiverCodeErr(t(lang, 'qrInvalidCode'));
                        return;
                      }
                      setSendingToCode(code);
                    }}
                    style={{ width: '100%', display: 'flex', gap: 6 }}
                  >
                    <input
                      className="field-input"
                      style={{ fontSize: '0.88rem', padding: '8px 10px', textTransform: 'uppercase', letterSpacing: '0.08em' }}
                      placeholder={t(lang, 'p2pCodePlaceholder')}
                      value={receiverCodeInput}
                      onChange={(e) => {
                        setReceiverCodeInput(e.target.value);
                        setReceiverCodeErr('');
                      }}
                    />
                    <button
                      type="submit"
                      className="btn btn-primary"
                      style={{ padding: '8px 14px', fontSize: '0.84rem', flexShrink: 0 }}
                    >
                      {t(lang, 'p2pJoinBtn')}
                    </button>
                  </form>
                </div>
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
        isOpen={scanOpen}
        onClose={() => setScanOpen(false)}
        uiLanguage={lang}
        onSetImported={() => {}}
        onP2pCode={(code) => {
          setScanOpen(false);
          setSendingToCode(code);
        }}
      />

      <P2pJoinModal
        code={sendingToCode}
        onClose={() => setSendingToCode(null)}
        uiLanguage={lang}
        getSetToSend={() => set}
        onSetImported={() => {}}
        onBuildSyncBundle={() => ({
          format: 'nauca-sync-v1',
          exportedAt: new Date().toISOString(),
          profileName: '',
          stats: {
            totalAnswered: 0,
            totalCorrect: 0,
            totalTimeMs: 0,
            setsCompleted: 0,
            bestMatchTimesMs: {},
            dailyGoal: 15,
            activityByDate: {},
          },
          sets: [],
          memory: {},
          sessions: [],
        })}
        onSyncBundleReceived={() => {}}
      />
    </div>
  );
};
