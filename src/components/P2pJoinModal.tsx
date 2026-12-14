import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2, RefreshCw, Wifi, X } from 'lucide-react';
import { FlashcardSet, UiLanguage } from '../types';
import { NaucaSyncBundle } from '../utils/sync';
import { joinP2p, P2pGuestStatus } from '../utils/peerLink';
import { p2pErrorText } from './P2pHostPanel';
import { t } from '../i18n/translations';

interface P2pJoinModalProps {
  /** 6-character code of the host. `null` hides the modal. */
  code: string | null;
  onClose: () => void;
  uiLanguage: UiLanguage;
  onSetImported: (set: FlashcardSet) => void;
  onBuildSyncBundle: () => NaucaSyncBundle;
  onSyncBundleReceived: (bundle: NaucaSyncBundle) => void;
  /** Optional: provided when sending a set to a `receive-set` host. */
  getSetToSend?: () => FlashcardSet;
}

export const P2pJoinModal: React.FC<P2pJoinModalProps> = ({
  code,
  onClose,
  uiLanguage: lang,
  onSetImported,
  onBuildSyncBundle,
  onSyncBundleReceived,
  getSetToSend,
}) => {
  const [status, setStatus] = useState<P2pGuestStatus>({ state: 'connecting' });
  const [attempt, setAttempt] = useState(0);

  const cbRef = useRef({ onSetImported, onBuildSyncBundle, onSyncBundleReceived, onClose, getSetToSend });
  cbRef.current = { onSetImported, onBuildSyncBundle, onSyncBundleReceived, onClose, getSetToSend };

  useEffect(() => {
    if (!code) return;
    setStatus({ state: 'connecting' });
    let autoCloseTimer: number | undefined;
    const session = joinP2p({
      code,
      getSyncBundle: () => cbRef.current.onBuildSyncBundle(),
      getSet: cbRef.current.getSetToSend ? () => cbRef.current.getSetToSend!() : undefined,
      onSet: (set) => cbRef.current.onSetImported(set),
      onSyncBundle: (bundle) => cbRef.current.onSyncBundleReceived(bundle),
      onStatus: (s) => {
        setStatus(s);
        if (s.state === 'done') {
          autoCloseTimer = window.setTimeout(() => cbRef.current.onClose(), 1800);
        }
      },
    });
    return () => {
      if (autoCloseTimer) window.clearTimeout(autoCloseTimer);
      session.close();
    };
  }, [code, attempt]);

  if (!code) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel animate-in" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Wifi size={20} color="var(--badge-text)" />
            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>{t(lang, 'p2pJoinTitle')}</h2>
          </div>
          <button className="btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body" style={{ alignItems: 'center', textAlign: 'center', gap: 14 }}>
          <div
            style={{
              fontFamily: 'monospace',
              fontSize: '1.2rem',
              fontWeight: 800,
              letterSpacing: '0.18em',
              color: 'var(--text-secondary)',
            }}
          >
            {code}
          </div>

          {(status.state === 'connecting' || status.state === 'transferring') && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, width: '100%' }}>
              <Loader2 size={34} className="spin" color="var(--accent-primary)" />
              <div style={{ fontWeight: 600 }}>
                {status.state === 'connecting'
                  ? t(lang, 'p2pConnecting')
                  : t(lang, 'p2pTransferring', { percent: Math.round(status.progress * 100) })}
              </div>
              {status.state === 'transferring' && (
                <div className="progress-track" style={{ height: 8, width: '100%' }}>
                  <div
                    className="progress-fill-mastered"
                    style={{ width: `${Math.round(status.progress * 100)}%` }}
                  />
                </div>
              )}
            </div>
          )}

          {status.state === 'done' && (
            <div className="feedback-banner correct" style={{ width: '100%', marginTop: 0, justifyContent: 'center' }}>
              <span style={{ fontWeight: 700, color: 'var(--success)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Check size={18} />{' '}
                {t(
                  lang,
                  status.kind === 'sync'
                    ? 'p2pDoneSync'
                    : status.kind === 'receive-set'
                      ? 'p2pDoneSet'
                      : 'p2pReceivedSet'
                )}
              </span>
            </div>
          )}

          {status.state === 'error' && (
            <>
              <div className="feedback-banner incorrect" style={{ width: '100%', marginTop: 0 }}>
                <span style={{ fontSize: '0.86rem', color: 'var(--error)' }}>{p2pErrorText(lang, status.code)}</span>
              </div>
              <button type="button" className="btn btn-primary" onClick={() => setAttempt((a) => a + 1)}>
                <RefreshCw size={15} /> {t(lang, 'p2pRetry')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
