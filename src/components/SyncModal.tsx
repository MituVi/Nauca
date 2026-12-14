import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Camera,
  Download,
  FileJson,
  QrCode,
  RefreshCw,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import { UiLanguage } from '../types';
import { downloadJsonFile, parseImportedProfileOrSets } from '../utils/storage';
import {
  NaucaSyncBundle,
  parseSyncJson,
  profileBackupToSyncBundle,
  SyncMergeSummary,
} from '../utils/sync';
import { extractP2pCode } from '../utils/peerLink';
import { P2pHostPanel } from './P2pHostPanel';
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
  onP2pCode: (code: string) => void;
}

type SyncTab = 'p2p' | 'json';
type P2pRole = 'host' | 'join';

export const SyncModal: React.FC<SyncModalProps> = ({
  isOpen,
  onClose,
  uiLanguage,
  profileName,
  onBuildLocalBundle,
  onMergeIncomingBundle,
  onEncryptedProfileBackupDetected,
  onP2pCode,
}) => {
  const [tab, setTab] = useState<SyncTab>('p2p');
  const [role, setRole] = useState<P2pRole>('host');

  const [codeInput, setCodeInput] = useState('');
  const [joinScanOpen, setJoinScanOpen] = useState(false);
  const [joinError, setJoinError] = useState('');

  const jsonFileRef = useRef<HTMLInputElement>(null);
  const [mergeResult, setMergeResult] = useState<SyncMergeSummary | null>(null);
  const [jsonError, setJsonError] = useState('');

  useEffect(() => {
    if (!isOpen) {
      setCodeInput('');
      setJoinError('');
      setJsonError('');
      setMergeResult(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;
  const lang = uiLanguage;

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError('');
    const code = extractP2pCode(codeInput);
    if (!code) {
      setJoinError(t(lang, 'qrInvalidCode'));
      return;
    }
    onClose();
    onP2pCode(code);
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
        setMergeResult(onMergeIncomingBundle(syncBundle));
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
            setMergeResult(onMergeIncomingBundle(converted));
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
      <div className="modal-panel animate-in" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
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

              {role === 'host' && (
                <P2pHostPanel
                  kind="sync"
                  uiLanguage={lang}
                  getPayload={() => onBuildLocalBundle()}
                  onRemoteBundle={(remote) => setMergeResult(onMergeIncomingBundle(remote))}
                />
              )}

              {role === 'join' && (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', textAlign: 'center', lineHeight: 1.45 }}>
                    {t(lang, 'syncJoinInstructions')}
                  </div>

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
                      style={{ fontSize: '0.88rem', padding: '8px 10px', textTransform: 'uppercase', letterSpacing: '0.08em' }}
                      placeholder={t(lang, 'p2pCodePlaceholder')}
                      value={codeInput}
                      onChange={(e) => {
                        setCodeInput(e.target.value);
                        setJoinError('');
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

      <QrScannerModal
        isOpen={joinScanOpen}
        onClose={() => setJoinScanOpen(false)}
        uiLanguage={lang}
        onSetImported={() => {}}
        onP2pCode={(code) => {
          onClose();
          onP2pCode(code);
        }}
      />
    </div>
  );
};
