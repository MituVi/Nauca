import React, { useEffect, useState } from 'react';
import { Check, Lock, RefreshCw, Upload, UserPlus, X } from 'lucide-react';
import { CardMemory, FlashcardSet, StudyOptions, UiLanguage } from '../types';
import { NaucaProfileBackup } from '../utils/storage';
import { decryptJsonWithKey, deriveProfileKey, verifyPasswordKey } from '../utils/crypto';
import { DEFAULT_STUDY_OPTIONS } from '../engine/learnEngine';
import { t } from '../i18n/translations';

interface DecryptedProfileData {
  sets: FlashcardSet[];
  options: StudyOptions;
  memory: Record<string, CardMemory>;
}

interface ImportProfileSetsModalProps {
  isOpen: boolean;
  onClose: () => void;
  backup: NaucaProfileBackup | null;
  uiLanguage: UiLanguage;
  onImportSelectedSets: (sets: FlashcardSet[]) => void;
  onImportAsNewProfile: (
    backup: NaucaProfileBackup,
    decrypted: DecryptedProfileData,
    key: CryptoKey | null
  ) => void;
  onMergeIntoCurrentProfile?: (
    backup: NaucaProfileBackup,
    decrypted: DecryptedProfileData
  ) => void;
}

export const ImportProfileSetsModal: React.FC<ImportProfileSetsModalProps> = ({
  isOpen,
  onClose,
  backup,
  uiLanguage,
  onImportSelectedSets,
  onImportAsNewProfile,
  onMergeIntoCurrentProfile,
}) => {
  const [password, setPassword] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [unlockedKey, setUnlockedKey] = useState<CryptoKey | null>(null);
  const [decryptedData, setDecryptedData] = useState<DecryptedProfileData | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  useEffect(() => {
    setPassword('');
    setUnlockError('');
    setUnlockedKey(null);

    if (!backup) {
      setDecryptedData(null);
      setSelectedIds([]);
      return;
    }

    if (!backup.encrypted && Array.isArray(backup.sets)) {
      const data: DecryptedProfileData = {
        sets: backup.sets,
        options: backup.options ?? DEFAULT_STUDY_OPTIONS,
        memory: backup.memory ?? {},
      };
      setDecryptedData(data);
      setSelectedIds(data.sets.map((s) => s.id));
    } else {
      setDecryptedData(null);
      const pub = Array.isArray(backup.publicSets) ? backup.publicSets : [];
      setSelectedIds(pub.map((s) => s.id));
    }
  }, [backup]);

  if (!isOpen || !backup) return null;
  const lang = uiLanguage;

  const publicSets = Array.isArray(backup.publicSets) ? backup.publicSets : [];
  const visibleSets: FlashcardSet[] = decryptedData ? decryptedData.sets : publicSets;

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!backup.passwordSalt || !backup.passwordVerifier || !backup.encryptedPayload) return;
    try {
      const key = await deriveProfileKey(password, backup.passwordSalt);
      const valid = await verifyPasswordKey(backup.passwordVerifier, key);
      if (!valid) {
        setUnlockError(t(lang, 'wrongPasswordErr'));
        return;
      }
      const data = await decryptJsonWithKey<DecryptedProfileData>(backup.encryptedPayload, key);
      const sets = Array.isArray(data?.sets) ? data.sets : [];
      setUnlockedKey(key);
      setDecryptedData({
        sets,
        options: data?.options ?? DEFAULT_STUDY_OPTIONS,
        memory: data?.memory ?? {},
      });
      setSelectedIds(sets.map((s) => s.id));
      setUnlockError('');
    } catch {
      setUnlockError(t(lang, 'wrongPasswordErr'));
    }
  };

  const toggleSet = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleImportChosen = () => {
    const now = Date.now();
    const chosen = visibleSets
      .filter((s) => selectedIds.includes(s.id))
      .map((s, idx) => ({
        ...s,
        id: `imp-${now}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        cards: s.cards.map((c, cIdx) => ({ ...c, id: `ic-${now}-${idx}-${cIdx}` })),
        createdAt: now,
        updatedAt: now,
      }));
    if (chosen.length === 0) return;
    onImportSelectedSets(chosen);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel animate-in" style={{ maxWidth: 600 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Upload size={20} color="var(--badge-text)" />
            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>
              {t(lang, 'selectiveImportTitle', { name: backup.profile.name })}
            </h2>
          </div>
          <button className="btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {/* Password unlock box if encrypted and not yet unlocked */}
          {backup.encrypted && !decryptedData && (
            <form
              onSubmit={handleUnlock}
              style={{
                padding: 12,
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-card)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: '0.88rem' }}>
                <Lock size={16} color="var(--warning)" />
                <span>{t(lang, 'encryptedBackupUnlockDesc')}</span>
              </div>
              {unlockError && (
                <div className="feedback-banner incorrect" style={{ marginTop: 0 }}>
                  <span style={{ color: 'var(--error)', fontWeight: 600 }}>{unlockError}</span>
                </div>
              )}
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="password"
                  className="field-input"
                  placeholder={t(lang, 'passwordPlaceholder')}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setUnlockError('');
                  }}
                />
                <button type="submit" className="btn btn-primary" style={{ flexShrink: 0 }}>
                  {t(lang, 'unlockBtn')}
                </button>
              </div>
            </form>
          )}

          {visibleSets.length > 0 && (
            <>
              <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                {t(lang, 'selectiveImportDesc')}
              </p>

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '6px 12px', fontSize: '0.82rem' }}
                  onClick={() => setSelectedIds(visibleSets.map((s) => s.id))}
                >
                  {t(lang, 'selectAllLabel')}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '6px 12px', fontSize: '0.82rem' }}
                  onClick={() => setSelectedIds([])}
                >
                  {t(lang, 'selectNoneLabel')}
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 260, overflowY: 'auto' }}>
                {visibleSets.map((s) => {
                  const checked = selectedIds.includes(s.id);
                  return (
                    <label
                      key={s.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '10px 12px',
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--bg-card)',
                        border: `1px solid ${checked ? 'var(--accent-primary)' : 'var(--border-subtle)'}`,
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSet(s.id)}
                          style={{ accentColor: 'var(--accent-primary)' }}
                        />
                        <div>
                          <div style={{ fontWeight: 600, fontSize: '0.92rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span>{s.title}</span>
                            {s.isPrivate && <Lock size={12} color="var(--warning)" />}
                          </div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                            {s.cards.length} {t(lang, 'cardsCount')}
                          </div>
                        </div>
                      </div>
                      {checked && <Check size={16} color="var(--success)" />}
                    </label>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {(visibleSets.length > 0 || decryptedData) && (
          <div className="modal-footer" style={{ flexWrap: 'wrap' }}>
            {decryptedData && onMergeIntoCurrentProfile && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  onMergeIntoCurrentProfile(backup, decryptedData);
                  onClose();
                }}
              >
                <RefreshCw size={15} /> {t(lang, 'mergeWithCurrentProfileBtn')}
              </button>
            )}
            {decryptedData && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  onImportAsNewProfile(backup, decryptedData, unlockedKey);
                  onClose();
                }}
              >
                <UserPlus size={15} /> {t(lang, 'importAsNewProfileBtn')}
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={selectedIds.length === 0}
              onClick={handleImportChosen}
            >
              {t(lang, 'importSelectedSetsBtn', { count: selectedIds.length })}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
