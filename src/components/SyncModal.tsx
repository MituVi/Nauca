import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileJson,
  Pause,
  Play,
  QrCode,
  RefreshCw,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import { UiLanguage } from '../types';
import {
  copyTextReliable,
  downloadJsonFile,
  parseImportedProfileOrSets,
} from '../utils/storage';
import {
  NaucaSyncBundle,
  parseSyncJson,
  profileBackupToSyncBundle,
  SyncMergeSummary,
} from '../utils/sync';
import {
  createWebRtcSyncInitiator,
  createWebRtcSyncResponder,
  WebRtcReceiverSession,
  WebRtcSenderSession,
} from '../utils/webrtcShare';
import { buildMultiQrTextFrames, renderCrispQrDataUrl } from '../utils/qrTransfer';
import { QrScannerModal } from './QrScannerModal';
import { t } from '../i18n/translations';

interface SyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  uiLanguage: UiLanguage;
  profileName: string;
  onBuildLocalBundle: () => NaucaSyncBundle;
  onMergeIncomingBundle: (bundle: NaucaSyncBundle) => SyncMergeSummary;
  onEncryptedProfileBackupDetected: (rawJson: string) => void;
}

type SyncTab = 'p2p' | 'json';
type P2pRole = 'host' | 'join';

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

export const SyncModal: React.FC<SyncModalProps> = ({
  isOpen,
  onClose,
  uiLanguage,
  profileName,
  onBuildLocalBundle,
  onMergeIncomingBundle,
  onEncryptedProfileBackupDetected,
}) => {
  const [tab, setTab] = useState<SyncTab>('p2p');
  const [role, setRole] = useState<P2pRole>('host');

  // LAN 1-scan room state
  const [lanCode, setLanCode] = useState<string>('');
  const [lanOrigin, setLanOrigin] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173'
  );
  const [lanUnavailable, setLanUnavailable] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);

  // Serverless WebRTC fallback Host state
  const hostRef = useRef<WebRtcSenderSession | null>(null);
  const [hostStatus, setHostStatus] = useState<'idle' | 'waiting' | 'connecting' | 'connected' | 'synced' | 'error'>('idle');
  const [offerToken, setOfferToken] = useState('');
  const [offerAnimated, setOfferAnimated] = useState(true);
  const [offerPlaying, setOfferPlaying] = useState(true);
  const [offerFrameIdx, setOfferFrameIdx] = useState(0);
  const [offerCopied, setOfferCopied] = useState(false);
  const [answerPaste, setAnswerPaste] = useState('');
  const [answerScanOpen, setAnswerScanOpen] = useState(false);

  // Join (Responder) state
  const joinRef = useRef<WebRtcReceiverSession | null>(null);
  const [offerPaste, setOfferPaste] = useState('');
  const [joinScanOpen, setJoinScanOpen] = useState(false);
  const [answerToken, setAnswerToken] = useState('');
  const [answerAnimated, setAnswerAnimated] = useState(true);
  const [answerPlaying, setAnswerPlaying] = useState(true);
  const [answerFrameIdx, setAnswerFrameIdx] = useState(0);
  const [answerCopied, setAnswerCopied] = useState(false);
  const [joinError, setJoinError] = useState('');
  const [joinBusy, setJoinBusy] = useState(false);

  // Result & JSON state
  const jsonFileRef = useRef<HTMLInputElement>(null);
  const [mergeResult, setMergeResult] = useState<SyncMergeSummary | null>(null);
  const [jsonError, setJsonError] = useState('');

  useEffect(() => {
    if (!isOpen) {
      hostRef.current?.close();
      hostRef.current = null;
      joinRef.current?.close();
      joinRef.current = null;
      setLanCode('');
      setLanUnavailable(false);
      setCodeCopied(false);
      setHostStatus('idle');
      setOfferToken('');
      setOfferAnimated(true);
      setOfferPlaying(true);
      setOfferFrameIdx(0);
      setAnswerPaste('');
      setOfferPaste('');
      setAnswerToken('');
      setAnswerAnimated(true);
      setAnswerPlaying(true);
      setAnswerFrameIdx(0);
      setJoinError('');
      setJoinBusy(false);
      setJsonError('');
      setMergeResult(null);
    }
  }, [isOpen]);

  // Host setup: try 1-scan LAN sync room (/api/p2p) first, fall back to serverless WebRTC if static host
  useEffect(() => {
    if (!isOpen || tab !== 'p2p' || role !== 'host') {
      hostRef.current?.close();
      hostRef.current = null;
      setHostStatus('idle');
      setOfferToken('');
      setLanCode('');
      return;
    }

    let cancelled = false;
    let pollTimer: number | undefined;
    let createdRoomCode = '';

    const localBundle = onBuildLocalBundle();

    const startServerlessWebRtc = () => {
      if (cancelled) return;
      setLanUnavailable(true);
      setHostStatus('waiting');
      createWebRtcSyncInitiator(
        localBundle,
        (st) => {
          if (!cancelled) setHostStatus(st);
        },
        (remoteBundle) => {
          if (!cancelled) {
            const summary = onMergeIncomingBundle(remoteBundle);
            setMergeResult(summary);
          }
        }
      )
        .then((session) => {
          if (cancelled) {
            session.close();
            return;
          }
          hostRef.current = session;
          setOfferAnimated(true);
          setOfferPlaying(true);
          setOfferFrameIdx(0);
          setOfferToken(session.offerToken);
        })
        .catch(() => {
          if (!cancelled) setHostStatus('error');
        });
    };

    const startLanSync = async () => {
      setLanUnavailable(false);
      setLanCode('');
      setHostStatus('waiting');

      if (typeof window !== 'undefined' && /localhost|127\.0\.0\.1/.test(window.location.hostname)) {
        fetch('/api/network-info')
          .then((r) => (r.ok ? r.json() : null))
          .then((info: { origin?: string | null } | null) => {
            if (!cancelled && info?.origin) {
              setLanOrigin(info.origin);
            }
          })
          .catch(() => {});
      }

      try {
        const resp = await fetch('/api/p2p', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bundle: localBundle }),
        });
        if (!resp.ok) {
          startServerlessWebRtc();
          return;
        }
        const data = (await resp.json()) as { code?: string };
        if (!data?.code || cancelled) {
          if (!cancelled) startServerlessWebRtc();
          return;
        }
        createdRoomCode = data.code;
        setLanCode(data.code);

        pollTimer = window.setInterval(async () => {
          if (cancelled || !createdRoomCode) return;
          try {
            const r = await fetch(`/api/p2p/${encodeURIComponent(createdRoomCode)}`);
            if (!r.ok) return;
            const res = (await r.json()) as { status?: string; bundle?: NaucaSyncBundle };
            if (res.status === 'paired' && res.bundle && !cancelled) {
              window.clearInterval(pollTimer);
              createdRoomCode = '';
              setHostStatus('synced');
              const summary = onMergeIncomingBundle(res.bundle);
              setMergeResult(summary);
            }
          } catch {
            // Keep polling
          }
        }, 1000);
      } catch {
        startServerlessWebRtc();
      }
    };

    startLanSync();

    return () => {
      cancelled = true;
      if (pollTimer) window.clearInterval(pollTimer);
      if (createdRoomCode) {
        fetch(`/api/p2p/${encodeURIComponent(createdRoomCode)}`, { method: 'DELETE' }).catch(() => {});
      }
      hostRef.current?.close();
      hostRef.current = null;
    };
  }, [isOpen, tab, role]);

  const normalizedOrigin = normalizeOriginInput(lanOrigin);
  const lanSyncUrl = lanCode ? `${normalizedOrigin}/?sync=${lanCode}` : '';
  const isLocalhost = /localhost|127\.0\.0\.1/.test(normalizedOrigin);

  const lanQrUrl = useMemo(() => {
    if (!isOpen || !lanSyncUrl) return '';
    try {
      return renderCrispQrDataUrl(lanSyncUrl, 300, 'M');
    } catch {
      return '';
    }
  }, [isOpen, lanSyncUrl]);

  const offerFrames = useMemo(
    () => (offerToken ? buildMultiQrTextFrames(offerToken, 64, 'N4P') : []),
    [offerToken]
  );

  useEffect(() => {
    if (!isOpen || tab !== 'p2p' || role !== 'host' || !lanUnavailable || !offerAnimated || !offerPlaying || offerFrames.length <= 1) {
      return;
    }
    const id = window.setInterval(() => {
      setOfferFrameIdx((prev) => (prev + 1) % offerFrames.length);
    }, 650);
    return () => window.clearInterval(id);
  }, [isOpen, tab, role, lanUnavailable, offerAnimated, offerPlaying, offerFrames.length]);

  const offerQrUrl = useMemo(() => {
    if (!isOpen || tab !== 'p2p' || role !== 'host' || !lanUnavailable || !offerToken) return '';
    const useMulti = offerAnimated && offerFrames.length > 1;
    const content = useMulti
      ? offerFrames[offerFrameIdx % offerFrames.length] ?? offerToken
      : offerToken;
    try {
      return renderCrispQrDataUrl(content, 340, useMulti ? 'M' : 'L');
    } catch {
      return '';
    }
  }, [isOpen, tab, role, lanUnavailable, offerToken, offerAnimated, offerFrameIdx, offerFrames]);

  const answerFrames = useMemo(
    () => (answerToken ? buildMultiQrTextFrames(answerToken, 64, 'N4P') : []),
    [answerToken]
  );

  useEffect(() => {
    if (!isOpen || tab !== 'p2p' || role !== 'join' || !answerAnimated || !answerPlaying || answerFrames.length <= 1) {
      return;
    }
    const id = window.setInterval(() => {
      setAnswerFrameIdx((prev) => (prev + 1) % answerFrames.length);
    }, 650);
    return () => window.clearInterval(id);
  }, [isOpen, tab, role, answerAnimated, answerPlaying, answerFrames.length]);

  const answerQrUrl = useMemo(() => {
    if (!isOpen || tab !== 'p2p' || role !== 'join' || !answerToken) return '';
    const useMulti = answerAnimated && answerFrames.length > 1;
    const content = useMulti
      ? answerFrames[answerFrameIdx % answerFrames.length] ?? answerToken
      : answerToken;
    try {
      return renderCrispQrDataUrl(content, 340, useMulti ? 'M' : 'L');
    } catch {
      return '';
    }
  }, [isOpen, tab, role, answerToken, answerAnimated, answerFrameIdx, answerFrames]);

  if (!isOpen) return null;
  const lang = uiLanguage;

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError('');
    const raw = offerPaste.trim();
    if (!raw) return;

    const localBundle = onBuildLocalBundle();

    // 1. Check if it's a 6-character LAN room code or ?sync= URL
    const syncParamMatch = raw.match(/[?&]sync=([A-Za-z0-9]{4,12})/);
    const directRoomMatch = raw.match(/^[A-HJ-NP-Z2-9]{6}$/i);
    const code = syncParamMatch?.[1] ?? (directRoomMatch ? raw.toUpperCase() : null);

    if (code) {
      setJoinBusy(true);
      try {
        const resp = await fetch(`/api/p2p/${encodeURIComponent(code)}/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bundle: localBundle }),
        });
        if (!resp.ok) {
          setJoinError(t(lang, 'p2pRoomNotFound'));
          setJoinBusy(false);
          return;
        }
        const data = (await resp.json()) as { bundle?: NaucaSyncBundle };
        if (data?.bundle && data.bundle.format === 'nauca-sync-v1') {
          const summary = onMergeIncomingBundle(data.bundle);
          setMergeResult(summary);
          setOfferPaste('');
        } else {
          setJoinError(t(lang, 'p2pRoomNotFound'));
        }
      } catch {
        setJoinError(t(lang, 'p2pConnectionError'));
      } finally {
        setJoinBusy(false);
      }
      return;
    }

    // 2. Serverless WebRTC Offer fallback
    joinRef.current?.close();
    joinRef.current = null;
    try {
      const session = await createWebRtcSyncResponder(
        raw,
        localBundle,
        (remoteBundle) => {
          const summary = onMergeIncomingBundle(remoteBundle);
          setMergeResult(summary);
        },
        () => {
          setJoinError(t(lang, 'p2pConnectionError'));
        }
      );
      joinRef.current = session;
      setAnswerAnimated(true);
      setAnswerPlaying(true);
      setAnswerFrameIdx(0);
      setAnswerToken(session.answerToken);
    } catch {
      setJoinError(t(lang, 'qrInvalidCode'));
    }
  };

  const handleExportSyncJson = () => {
    const bundle = onBuildLocalBundle();
    const dateStamp = new Date().toISOString().slice(0, 10);
    const safeName = profileName.toLowerCase().replace(/[^a-z0-9]+/gi, '-') || 'profile';
    downloadJsonFile(`nauca-sync-${safeName}-${dateStamp}.json`, bundle);
  };

  const handleImportSyncJsonFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setJsonError('');
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '');
      const syncBundle = parseSyncJson(text);
      if (syncBundle) {
        const summary = onMergeIncomingBundle(syncBundle);
        setMergeResult(summary);
        return;
      }

      try {
        const res = parseImportedProfileOrSets(text);
        if (res.kind === 'profile') {
          if (res.backup.encrypted) {
            onClose();
            onEncryptedProfileBackupDetected(text);
            return;
          }
          const converted = profileBackupToSyncBundle(res.backup);
          if (converted) {
            const summary = onMergeIncomingBundle(converted);
            setMergeResult(summary);
            return;
          }
        }
      } catch {
        // Fall through
      }

      setJsonError(t(lang, 'syncJsonInvalid'));
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel animate-in" style={{ maxWidth: 600 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <RefreshCw size={20} color="var(--badge-text)" />
            <h2 style={{ margin: 0, fontSize: '1.12rem' }}>{t(lang, 'syncModalTitle')}</h2>
          </div>
          <button className="btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
            {t(lang, 'syncModalDesc')}
          </p>

          {mergeResult && (
            <div className="feedback-banner correct animate-in" style={{ marginTop: 0 }}>
              <div style={{ fontWeight: 700, color: 'var(--success)' }}>
                {t(lang, 'syncSuccessTitle')}
              </div>
              <div style={{ fontSize: '0.84rem', color: 'var(--text-primary)' }}>
                {t(lang, 'syncSuccessSummary', {
                  added: mergeResult.setsAdded,
                  updated: mergeResult.setsUpdated,
                  cards: mergeResult.cardsAdded,
                  memory: mergeResult.memoryUpdated,
                  sessions: mergeResult.sessionsUpdated,
                })}
              </div>
            </div>
          )}

          {/* Mode Tabs */}
          <div className="mode-tabs" style={{ width: '100%' }}>
            <button
              type="button"
              className={`mode-tab ${tab === 'p2p' ? 'active' : ''}`}
              style={{ flex: 1, justifyContent: 'center' }}
              onClick={() => setTab('p2p')}
            >
              <Wifi size={15} /> {t(lang, 'syncTabP2p')}
            </button>
            <button
              type="button"
              className={`mode-tab ${tab === 'json' ? 'active' : ''}`}
              style={{ flex: 1, justifyContent: 'center' }}
              onClick={() => setTab('json')}
            >
              <FileJson size={15} /> {t(lang, 'syncTabJson')}
            </button>
          </div>

          {tab === 'p2p' && (
            <div
              style={{
                padding: 14,
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-card)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
              }}
            >
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`btn ${role === 'host' ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ flex: 1, fontSize: '0.84rem', padding: '8px 12px' }}
                  onClick={() => {
                    setRole('host');
                    setAnswerToken('');
                    setJoinError('');
                  }}
                >
                  <QrCode size={15} /> {t(lang, 'syncRoleHost')}
                </button>
                <button
                  type="button"
                  className={`btn ${role === 'join' ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ flex: 1, fontSize: '0.84rem', padding: '8px 12px' }}
                  onClick={() => setRole('join')}
                >
                  <ArrowLeftRight size={15} /> {t(lang, 'syncRoleJoin')}
                </button>
              </div>

              {role === 'host' && !lanUnavailable && (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', textAlign: 'center', lineHeight: 1.45 }}>
                    {t(lang, 'syncLanHostDesc')}
                  </div>

                  {lanQrUrl && (
                    <div style={{ background: '#fff', padding: 12, borderRadius: 14, width: '100%', maxWidth: 260 }}>
                      <img
                        src={lanQrUrl}
                        alt="1-Scan Sync QR"
                        style={{ width: '100%', height: 'auto', display: 'block', imageRendering: 'pixelated' }}
                      />
                    </div>
                  )}

                  {lanCode && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                      <div
                        style={{
                          padding: '8px 16px',
                          borderRadius: 'var(--radius-sm)',
                          background: 'var(--bg-surface)',
                          border: '1.5px solid var(--accent-primary)',
                          fontSize: '1.35rem',
                          fontWeight: 800,
                          letterSpacing: '0.18em',
                        }}
                      >
                        {lanCode}
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ padding: '8px 12px', fontSize: '0.82rem' }}
                        onClick={async () => {
                          const ok = await copyTextReliable(lanCode);
                          if (ok) {
                            setCodeCopied(true);
                            setTimeout(() => setCodeCopied(false), 1800);
                          }
                        }}
                      >
                        {codeCopied ? <Check size={14} color="var(--success)" /> : <Copy size={14} />}
                        {codeCopied ? t(lang, 'copied') : t(lang, 'copyCodeBtn')}
                      </button>
                    </div>
                  )}

                  {hostStatus !== 'synced' && lanCode && (
                    <div style={{ fontSize: '0.8rem', color: 'var(--badge-text)', fontWeight: 600 }}>
                      {t(lang, 'syncLanWaiting')}
                    </div>
                  )}

                  <div style={{ width: '100%' }}>
                    <label style={{ display: 'block', fontSize: '0.76rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
                      {t(lang, 'shareHostHint')}
                    </label>
                    <input
                      className="field-input"
                      style={{ fontSize: '0.82rem', padding: '7px 10px' }}
                      placeholder="192.168.1.15:5173"
                      value={lanOrigin}
                      onChange={(e) => setLanOrigin(e.target.value)}
                    />
                    {isLocalhost && (
                      <div style={{ fontSize: '0.76rem', color: 'var(--warning)', marginTop: 4 }}>
                        {t(lang, 'shareLocalhostNote')}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {role === 'host' && lanUnavailable && (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', textAlign: 'center', lineHeight: 1.45 }}>
                    {t(lang, 'syncHostInstructions')}
                  </div>

                  {offerQrUrl && (
                    <div style={{ background: '#fff', padding: 12, borderRadius: 14, width: '100%', maxWidth: 320 }}>
                      <img
                        src={offerQrUrl}
                        alt="Sync Offer QR"
                        style={{ width: '100%', height: 'auto', display: 'block', imageRendering: 'pixelated' }}
                      />
                    </div>
                  )}

                  {offerFrames.length > 1 && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center' }}>
                      <button
                        type="button"
                        className={`btn ${offerAnimated ? 'btn-primary' : 'btn-secondary'}`}
                        style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                        onClick={() => {
                          setOfferFrameIdx(0);
                          setOfferAnimated(true);
                        }}
                      >
                        {t(lang, 'p2pQrSmallAnimMode', { count: offerFrames.length })}
                      </button>
                      <button
                        type="button"
                        className={`btn ${!offerAnimated ? 'btn-primary' : 'btn-secondary'}`}
                        style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                        onClick={() => setOfferAnimated(false)}
                      >
                        {t(lang, 'p2pQrSingleMode')}
                      </button>
                      {offerAnimated && (
                        <>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '5px 8px' }}
                            onClick={() => {
                              setOfferPlaying(false);
                              setOfferFrameIdx((p) => (p - 1 + offerFrames.length) % offerFrames.length);
                            }}
                          >
                            <ChevronLeft size={14} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '5px 8px' }}
                            onClick={() => setOfferPlaying((p) => !p)}
                          >
                            {offerPlaying ? <Pause size={14} /> : <Play size={14} />}
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '5px 8px' }}
                            onClick={() => {
                              setOfferPlaying(false);
                              setOfferFrameIdx((p) => (p + 1) % offerFrames.length);
                            }}
                          >
                            <ChevronRight size={14} />
                          </button>
                          <span className="badge">
                            {t(lang, 'qrFrameLabel', {
                              current: (offerFrameIdx % offerFrames.length) + 1,
                              total: offerFrames.length,
                            })}
                          </span>
                        </>
                      )}
                    </div>
                  )}

                  {offerToken && (
                    <div style={{ width: '100%', display: 'flex', gap: 6 }}>
                      <input
                        readOnly
                        className="field-input"
                        style={{ fontSize: '0.78rem', padding: '7px 10px' }}
                        value={offerToken}
                        onFocus={(e) => e.currentTarget.select()}
                      />
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ flexShrink: 0, padding: '7px 12px', fontSize: '0.8rem' }}
                        onClick={async () => {
                          const ok = await copyTextReliable(offerToken);
                          if (ok) {
                            setOfferCopied(true);
                            setTimeout(() => setOfferCopied(false), 1800);
                          }
                        }}
                      >
                        {offerCopied ? <Check size={14} color="var(--success)" /> : <Copy size={14} />}
                        {offerCopied ? t(lang, 'copied') : t(lang, 'copyCodeBtn')}
                      </button>
                    </div>
                  )}

                  {(hostStatus === 'connecting' || hostStatus === 'connected') && (
                    <div className="feedback-banner correct" style={{ width: '100%', marginTop: 0 }}>
                      <span style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--badge-text)' }}>
                        {t(lang, 'p2pConnectingStatus')}
                      </span>
                    </div>
                  )}

                  {hostStatus === 'error' && (
                    <div className="feedback-banner incorrect" style={{ width: '100%', marginTop: 0 }}>
                      <span style={{ fontSize: '0.84rem', color: 'var(--error)' }}>{t(lang, 'p2pConnectionError')}</span>
                    </div>
                  )}

                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setAnswerScanOpen(true)}
                  >
                    <Camera size={16} /> {t(lang, 'p2pScanAnswerBtn')}
                  </button>

                  <div style={{ width: '100%', display: 'flex', gap: 6 }}>
                    <input
                      className="field-input"
                      style={{ fontSize: '0.8rem', padding: '7px 10px' }}
                      placeholder="NRTC_A4:... / NRTC_A|..."
                      value={answerPaste}
                      onChange={(e) => setAnswerPaste(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '7px 12px', fontSize: '0.8rem' }}
                      onClick={() => {
                        if (answerPaste.trim()) {
                          hostRef.current?.acceptAnswer(answerPaste.trim()).catch(() => setHostStatus('error'));
                        }
                      }}
                    >
                      OK
                    </button>
                  </div>
                </div>
              )}

              {role === 'join' && (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', textAlign: 'center', lineHeight: 1.45 }}>
                    {t(lang, 'syncJoinInstructions')}
                  </div>

                  {answerQrUrl ? (
                    <>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--success)' }}>
                        <Wifi size={17} /> {t(lang, 'p2pShowAnswerToSender')}
                      </div>
                      <div style={{ background: '#fff', padding: 12, borderRadius: 14, width: '100%', maxWidth: 320 }}>
                        <img
                          src={answerQrUrl}
                          alt="Sync Answer QR"
                          style={{ width: '100%', height: 'auto', display: 'block', imageRendering: 'pixelated' }}
                        />
                      </div>
                      {answerFrames.length > 1 && (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center' }}>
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
                          <button
                            type="button"
                            className={`btn ${!answerAnimated ? 'btn-primary' : 'btn-secondary'}`}
                            style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                            onClick={() => setAnswerAnimated(false)}
                          >
                            {t(lang, 'p2pQrSingleMode')}
                          </button>
                          {answerAnimated && (
                            <>
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ padding: '5px 8px' }}
                                onClick={() => {
                                  setAnswerPlaying(false);
                                  setAnswerFrameIdx((p) => (p - 1 + answerFrames.length) % answerFrames.length);
                                }}
                              >
                                <ChevronLeft size={14} />
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ padding: '5px 8px' }}
                                onClick={() => setAnswerPlaying((p) => !p)}
                              >
                                {answerPlaying ? <Pause size={14} /> : <Play size={14} />}
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ padding: '5px 8px' }}
                                onClick={() => {
                                  setAnswerPlaying(false);
                                  setAnswerFrameIdx((p) => (p + 1) % answerFrames.length);
                                }}
                              >
                                <ChevronRight size={14} />
                              </button>
                              <span className="badge">
                                {t(lang, 'qrFrameLabel', {
                                  current: (answerFrameIdx % answerFrames.length) + 1,
                                  total: answerFrames.length,
                                })}
                              </span>
                            </>
                          )}
                        </div>
                      )}
                      {answerToken && (
                        <div style={{ width: '100%', display: 'flex', gap: 6 }}>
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
                            style={{ flexShrink: 0, padding: '7px 12px', fontSize: '0.8rem' }}
                            onClick={async () => {
                              const ok = await copyTextReliable(answerToken);
                              if (ok) {
                                setAnswerCopied(true);
                                setTimeout(() => setAnswerCopied(false), 1800);
                              }
                            }}
                          >
                            {answerCopied ? <Check size={14} color="var(--success)" /> : <Copy size={14} />}
                            {answerCopied ? t(lang, 'copied') : t(lang, 'copyCodeBtn')}
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => setJoinScanOpen(true)}
                      >
                        <Camera size={16} /> {t(lang, 'syncScanOfferBtn')}
                      </button>

                      {joinError && (
                        <div className="feedback-banner incorrect" style={{ width: '100%', marginTop: 0 }}>
                          <span style={{ fontSize: '0.84rem', color: 'var(--error)' }}>{joinError}</span>
                        </div>
                      )}

                      <form onSubmit={handleJoinSubmit} style={{ width: '100%', display: 'flex', gap: 6 }}>
                        <input
                          className="field-input"
                          style={{ fontSize: '0.84rem', padding: '8px 10px' }}
                          placeholder={t(lang, 'syncJoinCodePlaceholder')}
                          value={offerPaste}
                          onChange={(e) => {
                            setOfferPaste(e.target.value);
                            setJoinError('');
                          }}
                        />
                        <button
                          type="submit"
                          disabled={joinBusy}
                          className="btn btn-primary"
                          style={{ padding: '8px 14px', fontSize: '0.84rem', flexShrink: 0 }}
                        >
                          {t(lang, 'qrTextSubmitBtn')}
                        </button>
                      </form>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {tab === 'json' && (
            <div
              style={{
                padding: 16,
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-card)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}
            >
              <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                {t(lang, 'syncJsonDesc')}
              </div>

              {jsonError && (
                <div className="feedback-banner incorrect" style={{ marginTop: 0 }}>
                  <span style={{ fontSize: '0.84rem', color: 'var(--error)' }}>{jsonError}</span>
                </div>
              )}

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-primary" onClick={handleExportSyncJson}>
                  <Download size={16} /> {t(lang, 'syncExportJsonBtn')}
                </button>
                <input
                  ref={jsonFileRef}
                  type="file"
                  accept=".json,application/json"
                  style={{ display: 'none' }}
                  onChange={handleImportSyncJsonFile}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => jsonFileRef.current?.click()}
                >
                  <Upload size={16} /> {t(lang, 'syncImportJsonBtn')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Scanner for Host reading Answer QR (serverless WebRTC fallback) */}
      <QrScannerModal
        isOpen={answerScanOpen}
        onClose={() => setAnswerScanOpen(false)}
        uiLanguage={lang}
        expectAnswerOnly={true}
        onAnswerScanned={(token) => {
          hostRef.current?.acceptAnswer(token).catch(() => setHostStatus('error'));
        }}
        onSetImported={() => {}}
      />

      {/* Scanner for Joiner reading Sync QR / Room Code */}
      <QrScannerModal
        isOpen={joinScanOpen}
        onClose={() => setJoinScanOpen(false)}
        uiLanguage={lang}
        expectSyncOfferOnly={true}
        onSetImported={() => {}}
        onBuildSyncBundle={onBuildLocalBundle}
        onSyncBundleReceived={(remoteBundle) => {
          const summary = onMergeIncomingBundle(remoteBundle);
          setMergeResult(summary);
        }}
      />
    </div>
  );
};
