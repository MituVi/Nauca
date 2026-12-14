import React, { useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Edit3,
  FolderPlus,
  Lock,
  RefreshCw,
  Trash2,
  Unlock,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { FlashcardSet, UiLanguage, UserProfile } from '../types';
import { listPublicSetsFromOtherProfiles } from '../utils/storage';
import { t } from '../i18n/translations';

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  profiles: UserProfile[];
  activeProfileId: string;
  uiLanguage: UiLanguage;
  onSelectProfile: (id: string) => void;
  onCreateProfile: (name: string) => void;
  onRenameProfile: (id: string, name: string) => void;
  onDuplicateProfile: (id: string) => void;
  onDeleteProfile: (id: string) => void;
  onSetPassword: (password: string) => Promise<void>;
  onRemovePassword: () => Promise<void>;
  onLockProfile: () => void;
  onExportActiveProfile: () => void;
  onOpenSync?: () => void;
  onImportProfileFile: (rawJson: string) => void;
  onCopyPublicSet: (ownerName: string, set: FlashcardSet) => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  isOpen,
  onClose,
  profiles,
  activeProfileId,
  uiLanguage,
  onSelectProfile,
  onCreateProfile,
  onRenameProfile,
  onDuplicateProfile,
  onDeleteProfile,
  onSetPassword,
  onRemovePassword,
  onLockProfile,
  onExportActiveProfile,
  onOpenSync,
  onImportProfileFile,
  onCopyPublicSet,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const [passwordFormOpen, setPasswordFormOpen] = useState(false);
  const [pw1, setPw1] = useState('');
  const [pw2, setPw2] = useState('');
  const [pwError, setPwError] = useState('');

  if (!isOpen) return null;
  const lang = uiLanguage;
  const activeProfile = profiles.find((p) => p.id === activeProfileId);
  const publicOthers = listPublicSetsFromOtherProfiles(activeProfileId);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    onCreateProfile(newName.trim());
    setNewName('');
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pw1) return;
    if (pw1 !== pw2) {
      setPwError(t(lang, 'passwordMismatchErr'));
      return;
    }
    await onSetPassword(pw1);
    setPw1('');
    setPw2('');
    setPwError('');
    setPasswordFormOpen(false);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel animate-in" style={{ maxWidth: 660 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Users size={20} color="#a8b1ff" />
            <h2 style={{ margin: 0, fontSize: '1.15rem' }}>{t(lang, 'manageProfiles')}</h2>
          </div>
          <button className="btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {/* Active Profile Security & Backup Bar */}
          {activeProfile && (
            <div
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
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
                  {activeProfile.hasPassword ? <Lock size={16} color="#23b26d" /> : <Unlock size={16} color="var(--text-muted)" />}
                  <span>{activeProfile.name}</span>
                  {activeProfile.hasPassword && (
                    <span className="badge badge-success">{t(lang, 'passwordProtectedTag')}</span>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {onOpenSync && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ padding: '6px 10px', fontSize: '0.82rem' }}
                      onClick={() => {
                        onClose();
                        onOpenSync();
                      }}
                    >
                      <RefreshCw size={14} /> {t(lang, 'syncProgressBtn')}
                    </button>
                  )}
                  <button type="button" className="btn btn-secondary" style={{ padding: '6px 10px', fontSize: '0.82rem' }} onClick={onExportActiveProfile}>
                    <Download size={14} /> {t(lang, 'exportProfileJson')}
                  </button>
                  {activeProfile.hasPassword ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ padding: '6px 10px', fontSize: '0.82rem' }}
                        onClick={onLockProfile}
                      >
                        <Lock size={14} /> {t(lang, 'lockNowBtn')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger-outline"
                        style={{ padding: '6px 10px', fontSize: '0.82rem' }}
                        onClick={() => onRemovePassword()}
                      >
                        {t(lang, 'removePasswordBtn')}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '6px 10px', fontSize: '0.82rem' }}
                      onClick={() => setPasswordFormOpen((v) => !v)}
                    >
                      <Lock size={14} /> {t(lang, 'setPasswordBtn')}
                    </button>
                  )}
                </div>
              </div>

              {passwordFormOpen && !activeProfile.hasPassword && (
                <form onSubmit={handlePasswordSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 6 }}>
                  {pwError && <span style={{ color: 'var(--error)', fontSize: '0.82rem' }}>{pwError}</span>}
                  <div className="two-col-grid">
                    <input
                      type="password"
                      className="field-input"
                      placeholder={t(lang, 'passwordPlaceholder')}
                      value={pw1}
                      onChange={(e) => {
                        setPw1(e.target.value);
                        setPwError('');
                      }}
                    />
                    <input
                      type="password"
                      className="field-input"
                      placeholder={t(lang, 'confirmPasswordPlaceholder')}
                      value={pw2}
                      onChange={(e) => {
                        setPw2(e.target.value);
                        setPwError('');
                      }}
                    />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <button type="button" className="btn btn-ghost" onClick={() => setPasswordFormOpen(false)}>
                      {t(lang, 'cancelLabel')}
                    </button>
                    <button type="submit" className="btn btn-primary">
                      {t(lang, 'saveLabel')}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Profiles List */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {profiles.map((p) => {
              const isActive = p.id === activeProfileId;
              const acc =
                p.stats.totalAnswered > 0
                  ? Math.round((p.stats.totalCorrect / p.stats.totalAnswered) * 100)
                  : 100;
              const isEditing = editingId === p.id;

              return (
                <div
                  key={p.id}
                  style={{
                    background: 'var(--bg-card)',
                    border: `1.5px solid ${isActive ? 'var(--accent-primary)' : 'var(--border-subtle)'}`,
                    borderRadius: 'var(--radius-md)',
                    padding: '12px 14px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      flex: 1,
                      minWidth: 180,
                      cursor: isEditing ? 'default' : 'pointer',
                    }}
                    onClick={() => {
                      if (!isEditing) onSelectProfile(p.id);
                    }}
                  >
                    <span
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: '50%',
                        background: p.avatarColor,
                        display: 'grid',
                        placeItems: 'center',
                        fontWeight: 800,
                        color: '#fff',
                        flexShrink: 0,
                      }}
                    >
                      {p.name.slice(0, 1).toUpperCase()}
                    </span>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      {isEditing ? (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <input
                            className="field-input"
                            style={{ padding: '6px 10px' }}
                            value={editingName}
                            autoFocus
                            onChange={(e) => setEditingName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && editingName.trim()) {
                                onRenameProfile(p.id, editingName.trim());
                                setEditingId(null);
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="btn btn-primary"
                            style={{ padding: '6px 10px' }}
                            onClick={() => {
                              if (editingName.trim()) {
                                onRenameProfile(p.id, editingName.trim());
                                setEditingId(null);
                              }
                            }}
                          >
                            <Check size={14} />
                          </button>
                        </div>
                      ) : (
                        <>
                          <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <span>{p.name}</span>
                            {p.hasPassword && <Lock size={13} color="#ffcd1f" />}
                            {isActive && <span className="badge badge-success">Active</span>}
                          </div>
                          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                            {t(lang, 'profileStatsLine', {
                              correct: p.stats.totalCorrect,
                              total: p.stats.totalAnswered,
                              acc,
                              sets: p.stats.setsCompleted,
                            })}
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="btn-icon"
                      style={{ width: 32, height: 32 }}
                      title={t(lang, 'renameProfile')}
                      onClick={() => {
                        setEditingId(p.id);
                        setEditingName(p.name);
                      }}
                    >
                      <Edit3 size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn-icon"
                      style={{ width: 32, height: 32 }}
                      title={t(lang, 'duplicateProfile')}
                      onClick={() => onDuplicateProfile(p.id)}
                    >
                      <Copy size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn-icon"
                      style={{ width: 32, height: 32, color: 'var(--error)' }}
                      disabled={profiles.length <= 1}
                      title={t(lang, 'deleteProfile')}
                      onClick={() => onDeleteProfile(p.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <form onSubmit={handleAdd} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              className="field-input"
              style={{ flex: 1, minWidth: 160 }}
              placeholder={t(lang, 'profileNamePlaceholder')}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
            <button type="submit" className="btn btn-primary" style={{ flexShrink: 0 }}>
              <UserPlus size={16} /> {t(lang, 'addProfile')}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => {
                  onImportProfileFile(String(reader.result ?? ''));
                };
                reader.readAsText(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              className="btn btn-secondary"
              style={{ flexShrink: 0 }}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={15} /> {t(lang, 'importProfileBtn')}
            </button>
          </form>

          {/* Non-private sets from other profiles */}
          <section>
            <h3 style={{ margin: '6px 0 10px', fontSize: '0.82rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)' }}>
              {t(lang, 'copyFromOthersTitle')}
            </h3>
            {publicOthers.length === 0 ? (
              <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                {t(lang, 'copyFromOthersEmpty')}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {publicOthers.map(({ ownerName, set }) => (
                  <div
                    key={`${ownerName}-${set.id}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '10px 12px',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border-subtle)',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{set.title}</div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        {ownerName} - {set.cards.length} {t(lang, 'cardsCount')}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '6px 10px', fontSize: '0.82rem' }}
                      onClick={() => onCopyPublicSet(ownerName, set)}
                    >
                      <FolderPlus size={14} /> {t(lang, 'copyToMySetsBtn')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
