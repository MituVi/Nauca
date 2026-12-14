import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Loader2, RefreshCw, Smartphone, Wifi } from 'lucide-react';
import { FlashcardSet, UiLanguage } from '../types';
import { copyTextReliable } from '../utils/storage';
import { renderCrispQrDataUrl } from '../utils/qrTransfer';
import { NaucaSyncBundle } from '../utils/sync';
import {
  buildP2pJoinUrl,
  isLocalhostUrl,
  P2pErrorCode,
  P2pHostStatus,
  P2pKind,
  resolveShareableBaseUrl,
  startP2pHost,
} from '../utils/peerLink';
import { t, TranslationKey } from '../i18n/translations';

export function p2pErrorText(lang: UiLanguage, code: P2pErrorCode): string {
  const map: Record<P2pErrorCode, TranslationKey> = {
    'not-found': 'p2pErrNotFound',
    timeout: 'p2pErrTimeout',
    network: 'p2pErrNetwork',
    webrtc: 'p2pErrWebrtc',
    unsupported: 'p2pErrUnsupported',
    'invalid-data': 'p2pErrInvalid',
    unknown: 'p2pErrWebrtc',
  };
  return t(lang, map[code]);
}

interface P2pHostPanelProps {
  kind: P2pKind;
  uiLanguage: UiLanguage;
  getPayload?: () => FlashcardSet | NaucaSyncBundle;
  onRemoteBundle?: (bundle: NaucaSyncBundle) => void;
  onRemoteSet?: (set: FlashcardSet) => void;
}

/**
 * Shows a single QR code. Scanning it with a phone (system camera or in-app
 * scanner) is all that is needed – no second scan back.
 */
export const P2pHostPanel: React.FC<P2pHostPanelProps> = ({
  kind,
  uiLanguage: lang,
  getPayload,
  onRemoteBundle,
  onRemoteSet,
}) => {
  const [code, setCode] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [status, setStatus] = useState<P2pHostStatus>({ state: 'starting' });
  const [restartKey, setRestartKey] = useState(0);
  const [copied, setCopied] = useState(false);

  // Keep callbacks fresh without restarting the session.
  const payloadRef = useRef(getPayload);
  const remoteRef = useRef(onRemoteBundle);
  const remoteSetRef = useRef(onRemoteSet);
  payloadRef.current = getPayload;
  remoteRef.current = onRemoteBundle;
  remoteSetRef.current = onRemoteSet;

  useEffect(() => {
    let cancelled = false;
    resolveShareableBaseUrl().then((url) => {
      if (!cancelled) setBaseUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setCode('');
    setStatus({ state: 'starting' });
    const session = startP2pHost({
      kind,
      getPayload: payloadRef.current ? () => payloadRef.current!() : undefined,
      onStatus: setStatus,
      onCode: setCode,
      onRemoteBundle: (b) => remoteRef.current?.(b),
      onRemoteSet: (s) => remoteSetRef.current?.(s),
    });
    return () => session.close();
  }, [kind, restartKey]);

  const joinUrl = code && baseUrl ? buildP2pJoinUrl(baseUrl, code) : '';
  const qrUrl = useMemo(() => {
    if (!joinUrl) return '';
    try {
      return renderCrispQrDataUrl(joinUrl, 300, 'M');
    } catch {
      return '';
    }
  }, [joinUrl]);

  const showQr = status.state !== 'error' && Boolean(qrUrl);

  let statusLine: React.ReactNode = null;
  switch (status.state) {
    case 'starting':
      statusLine = (
        <>
          <Loader2 size={15} className="spin" /> {t(lang, 'p2pStarting')}
        </>
      );
      break;
    case 'ready':
      statusLine = (
        <>
          <Smartphone size={15} /> {t(lang, 'p2pWaitingForScan')}
        </>
      );
      break;
    case 'connecting':
      statusLine = (
        <>
          <Loader2 size={15} className="spin" /> {t(lang, 'p2pConnecting')}
        </>
      );
      break;
    case 'transferring':
      statusLine = (
        <>
          <Loader2 size={15} className="spin" />{' '}
          {t(lang, 'p2pTransferring', { percent: Math.round(status.progress * 100) })}
        </>
      );
      break;
    default:
      break;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, width: '100%' }}>
      <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', textAlign: 'center', lineHeight: 1.45 }}>
        {t(
          lang,
          kind === 'sync'
            ? 'p2pHostHintSync'
            : kind === 'receive-set'
              ? 'p2pHostHintReceiveSet'
              : 'p2pHostHintSet'
        )}
      </div>

      {status.state === 'done' && (
        <div className="feedback-banner correct" style={{ width: '100%', marginTop: 0, justifyContent: 'center' }}>
          <span style={{ fontWeight: 700, color: 'var(--success)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <Check size={16} />{' '}
            {t(
              lang,
              kind === 'sync'
                ? 'p2pDoneSync'
                : kind === 'receive-set'
                  ? 'p2pReceivedSet'
                  : 'p2pDoneSet'
            )}
          </span>
        </div>
      )}

      {status.state === 'error' && (
        <div
          className="feedback-banner incorrect"
          style={{ width: '100%', marginTop: 0, flexDirection: 'column', alignItems: 'center', gap: 8 }}
        >
          <span style={{ fontSize: '0.84rem', color: 'var(--error)', textAlign: 'center' }}>
            {p2pErrorText(lang, status.code)}
          </span>
          <button type="button" className="btn btn-secondary" onClick={() => setRestartKey((k) => k + 1)}>
            <RefreshCw size={14} /> {t(lang, 'p2pRetry')}
          </button>
        </div>
      )}

      {showQr ? (
        <div style={{ background: '#fff', padding: 12, borderRadius: 14, width: '100%', maxWidth: 260 }}>
          <img
            src={qrUrl}
            alt="P2P QR"
            style={{ width: '100%', height: 'auto', display: 'block', imageRendering: 'pixelated' }}
          />
        </div>
      ) : (
        status.state !== 'error' && (
          <div
            style={{
              width: '100%',
              maxWidth: 260,
              aspectRatio: '1 / 1',
              borderRadius: 14,
              background: 'var(--bg-surface)',
              border: '1px dashed var(--border-subtle)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Loader2 size={28} className="spin" color="var(--text-muted)" />
          </div>
        )
      )}

      {showQr && code && (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{t(lang, 'p2pOrEnterCode')}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div
              style={{
                padding: '6px 14px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-surface)',
                border: '1.5px solid var(--accent-primary)',
                fontSize: '1.3rem',
                fontWeight: 800,
                letterSpacing: '0.18em',
                fontFamily: 'monospace',
              }}
            >
              {code}
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '8px 10px' }}
              title={t(lang, 'copyCodeBtn')}
              onClick={async () => {
                if (await copyTextReliable(joinUrl || code)) {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }
              }}
            >
              {copied ? <Check size={14} color="var(--success)" /> : <Copy size={14} />}
            </button>
          </div>
        </div>
      )}

      {statusLine && (
        <div
          style={{
            fontSize: '0.82rem',
            color: 'var(--badge-text)',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          {statusLine}
        </div>
      )}

      {baseUrl && isLocalhostUrl(baseUrl) && (
        <div style={{ fontSize: '0.76rem', color: 'var(--warning)', textAlign: 'center' }}>
          {t(lang, 'shareLocalhostNote')}
        </div>
      )}

      <div
        style={{
          fontSize: '0.74rem',
          color: 'var(--text-muted)',
          textAlign: 'center',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
        }}
      >
        <Wifi size={13} style={{ flexShrink: 0 }} /> {t(lang, 'p2pPrivacyNote')}
      </div>
    </div>
  );
};
