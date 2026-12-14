import React, { useEffect, useRef, useState } from 'react';
import {
  Brain,
  Calendar,
  Download,
  Ear,
  Edit3,
  Flame,
  FolderOpen,
  Gamepad2,
  Globe,
  History,
  Keyboard,
  Link2,
  Lock,
  Moon,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Settings,
  Share2,
  Smartphone,
  Star,
  Sun,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  CardMemory,
  FlashcardSet,
  StudyMode,
  StudyOptions,
  StudySession,
  UiLanguage,
  UserProfile,
} from './types';
import {
  createStudySession,
  DEFAULT_STUDY_OPTIONS,
  getSessionStats,
} from './engine/learnEngine';
import {
  buildProfileBackupAsync,
  calculateStreak,
  clearSavedSession,
  createDefaultProfile,
  decodeSetFromSharePayload,
  deleteProfileStorage,
  downloadJsonFile,
  duplicateProfileStorage,
  getDueCardsCount,
  getLocalDateKey,
  getRecentCalendarDays,
  loadActiveProfileId,
  loadProfiles,
  loadSavedSession,
  loadUserMemory,
  loadUserMemoryWithKey,
  loadUserOptions,
  loadUserOptionsWithKey,
  loadUserSets,
  loadUserSetsWithKey,
  memoryKey,
  NaucaProfileBackup,
  parseImportedJson,
  parseImportedProfileOrSets,
  saveActiveProfileId,
  saveProfiles,
  saveStudySession,
  saveUserMemoryWithKey,
  saveUserOptionsWithKey,
  saveUserSetsWithKey,
  syncPublicSetsForProfile,
  updateCardMemoryRecord,
} from './utils/storage';
import {
  createPasswordVerifier,
  deriveProfileKey,
  generateSaltBase64,
  verifyPasswordKey,
} from './utils/crypto';
import { parseImportText } from './utils/textParser';
import {
  applyMergedSessions,
  buildSyncBundle,
  collectSavedSessionsForProfile,
  mergeSyncBundle,
  NaucaSyncBundle,
  parseSyncJson,
  profileBackupToSyncBundle,
  SyncMergeSummary,
} from './utils/sync';
import { StudyView } from './components/StudyView';
import { MatchGameView } from './components/MatchGameView';
import { SetDetailView } from './components/SetDetailView';
import { OptionsModal } from './components/OptionsModal';
import { SetManagerModal } from './components/SetManagerModal';
import { CertificateModal } from './components/CertificateModal';
import { ProfileModal } from './components/ProfileModal';
import { ShareSetModal } from './components/ShareSetModal';
import { ImportProfileSetsModal } from './components/ImportProfileSetsModal';
import { QrScannerModal } from './components/QrScannerModal';
import { SyncModal } from './components/SyncModal';
import { P2pJoinModal } from './components/P2pJoinModal';
import { DevInfoModal } from './components/DevInfoModal';
import { version as APP_VERSION } from '../package.json';
import { extractP2pCode, normalizeP2pCode } from './utils/peerLink';
import { t, UI_LANGUAGE_OPTIONS } from './i18n/translations';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const PREF_LANG_KEY = 'nauca_lock_ui_lang_v1';

export function App() {
  const [profiles, setProfiles] = useState<UserProfile[]>(loadProfiles);
  const [activeProfileId, setActiveProfileId] = useState<string>(() =>
    loadActiveProfileId(loadProfiles())
  );

  const activeProfile =
    profiles.find((p) => p.id === activeProfileId) ?? profiles[0];

  const [profileKeys, setProfileKeys] = useState<Record<string, CryptoKey>>({});
  const activeKey = profileKeys[activeProfile.id] ?? null;
  const isLocked = Boolean(activeProfile.hasPassword && !activeKey);

  const [unlockPasswordInput, setUnlockPasswordInput] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [lockUiLang, setLockUiLang] = useState<UiLanguage>(() => {
    try {
      const saved = localStorage.getItem(PREF_LANG_KEY) as UiLanguage | null;
      return saved ?? 'en';
    } catch {
      return 'en';
    }
  });

  const [sets, setSets] = useState<FlashcardSet[]>(() =>
    activeProfile.hasPassword ? [] : loadUserSets(activeProfile.id)
  );
  const [options, setOptions] = useState<StudyOptions>(() =>
    activeProfile.hasPassword ? DEFAULT_STUDY_OPTIONS : loadUserOptions(activeProfile.id)
  );
  const [memory, setMemory] = useState<Record<string, CardMemory>>(() =>
    activeProfile.hasPassword ? {} : loadUserMemory(activeProfile.id)
  );

  const [detailSetId, setDetailSetId] = useState<string | null>(null);
  const [activeSetId, setActiveSetId] = useState<string | null>(null);
  const [activeMode, setActiveMode] = useState<StudyMode>('learn');
  const [session, setSession] = useState<StudySession | null>(null);

  const [optionsOpen, setOptionsOpen] = useState(false);
  const [managerOpen, setManagerOpen] = useState(false);
  const [editingSet, setEditingSet] = useState<FlashcardSet | null>(null);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [sharingSet, setSharingSet] = useState<FlashcardSet | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [pendingProfileBackup, setPendingProfileBackup] = useState<NaucaProfileBackup | null>(null);

  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [pasteCodeInput, setPasteCodeInput] = useState('');
  const [pasteError, setPasteError] = useState('');
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [p2pJoinCode, setP2pJoinCode] = useState<string | null>(null);
  const [devInfoOpen, setDevInfoOpen] = useState(false);
  const logoTapRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });

  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const dragDepthRef = useRef(0);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const isStandalonePwa =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(display-mode: standalone)').matches;

  const [diplomaData, setDiplomaData] = useState<{
    setTitle: string;
    modeLabel: string;
    modeEnLabel: string;
    cardsMastered: number;
    elapsedMs: number;
    accuracyPercent: number;
  } | null>(null);

  const jsonInputRef = useRef<HTMLInputElement>(null);
  const lang = isLocked ? lockUiLang : options.uiLanguage;

  const activeSet = sets.find((s) => s.id === activeSetId) ?? null;
  const detailSet = sets.find((s) => s.id === detailSetId) ?? null;
  const contextSet = activeSet ?? detailSet;

  const getEffectiveOptionsForSet = (targetSet: FlashcardSet | null): StudyOptions => {
    if (!targetSet?.customOptions) return options;
    return {
      ...targetSet.customOptions,
      uiLanguage: options.uiLanguage,
      theme: options.theme,
      accentColor: options.accentColor,
    };
  };

  // Apply Theme & Accent CSS variables to document root
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', options.theme || 'dark');
    document.documentElement.setAttribute('data-accent', options.accentColor || 'indigo');
  }, [options.theme, options.accentColor]);

  // Keep lockUiLang synced when unlocked
  useEffect(() => {
    if (!isLocked) {
      setLockUiLang(options.uiLanguage);
      try {
        localStorage.setItem(PREF_LANG_KEY, options.uiLanguage);
      } catch {
        // Ignore
      }
    }
  }, [isLocked, options.uiLanguage]);

  // Dynamic page title: plain "Nauca" or "Nauca - <title>"
  useEffect(() => {
    if (activeSet) {
      document.title = `Nauca - ${activeSet.title}`;
    } else if (detailSet) {
      document.title = `Nauca - ${detailSet.title}`;
    } else {
      document.title = 'Nauca';
    }
  }, [activeSet, detailSet]);

  // Listen for PWA install prompt
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  // Check URL ?shareId= or #share= on startup
  useEffect(() => {
    if (isLocked) return;
    const checkShareParams = async () => {
      const searchParams = new URLSearchParams(window.location.search);
      const shareId = searchParams.get('shareId');
      if (shareId) {
        try {
          const resp = await fetch(`/api/share/${encodeURIComponent(shareId)}`);
          if (resp.ok) {
            const rawSet = await resp.json();
            const parsed = parseImportedJson(JSON.stringify({ sets: [rawSet] }));
            if (parsed.length > 0) {
              setSets((prev) => [parsed[0], ...prev]);
              setImportNotice(
                t(lang, 'shareImportedBanner', {
                  title: parsed[0].title,
                  count: parsed[0].cards.length,
                })
              );
            }
          }
        } catch {
          // Ignore fetch errors
        }
        searchParams.delete('shareId');
        const nextSearch = searchParams.toString();
        window.history.replaceState(
          null,
          '',
          window.location.pathname + (nextSearch ? `?${nextSearch}` : '') + window.location.hash
        );
      }

      const p2pParam = searchParams.get('p2p');
      if (p2pParam) {
        const normalized = normalizeP2pCode(p2pParam);
        if (normalized) {
          setP2pJoinCode(normalized);
        }
        searchParams.delete('p2p');
        const nextSearch = searchParams.toString();
        window.history.replaceState(
          null,
          '',
          window.location.pathname + (nextSearch ? `?${nextSearch}` : '') + window.location.hash
        );
      }

      const syncCode = searchParams.get('sync');
      if (syncCode) {
        try {
          const localBundle = buildLocalSyncBundle();
          const resp = await fetch(`/api/p2p/${encodeURIComponent(syncCode)}/join`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ bundle: localBundle }),
          });
          if (resp.ok) {
            const data = (await resp.json()) as { bundle?: NaucaSyncBundle };
            if (data?.bundle && data.bundle.format === 'nauca-sync-v1') {
              handleMergeSyncBundle(data.bundle);
            }
          }
        } catch {
          // Ignore network errors
        }
        searchParams.delete('sync');
        const nextSearch = searchParams.toString();
        window.history.replaceState(
          null,
          '',
          window.location.pathname + (nextSearch ? `?${nextSearch}` : '') + window.location.hash
        );
      }

      const hash = window.location.hash;
      if (hash.startsWith('#share=')) {
        const payload = hash.slice('#share='.length);
        const decoded = decodeSetFromSharePayload(payload);
        if (decoded) {
          setSets((prev) => [decoded, ...prev]);
          setImportNotice(
            t(lang, 'shareImportedBanner', { title: decoded.title, count: decoded.cards.length })
          );
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        }
      }
    };
    checkShareParams();
    window.addEventListener('hashchange', checkShareParams);
    return () => window.removeEventListener('hashchange', checkShareParams);
  }, [isLocked]);

  const restoreProfileFromBackup = async (
    backup: NaucaProfileBackup,
    data: { sets: FlashcardSet[]; options: StudyOptions; memory: Record<string, CardMemory> },
    key: CryptoKey | null
  ) => {
    const created = createDefaultProfile(backup.profile.name);
    created.avatarColor = backup.profile.avatarColor || created.avatarColor;
    created.stats = {
      ...created.stats,
      ...backup.profile.stats,
    };
    if (backup.encrypted && key && backup.passwordSalt && backup.passwordVerifier) {
      created.hasPassword = true;
      created.passwordSalt = backup.passwordSalt;
      created.passwordVerifier = backup.passwordVerifier;
      setProfileKeys((prev) => ({ ...prev, [created.id]: key }));
    }

    await saveUserSetsWithKey(created.id, data.sets, key);
    await saveUserOptionsWithKey(created.id, data.options ?? DEFAULT_STUDY_OPTIONS, key);
    await saveUserMemoryWithKey(created.id, data.memory ?? {}, key);
    syncPublicSetsForProfile(created.id, created.name, data.sets);
    setProfiles((prev) => [...prev, created]);
    await switchUser(created.id, key);
    setImportNotice(
      t(lang, 'profileImportedBanner', {
        name: created.name,
        count: data.sets.length,
      })
    );
  };

  const buildLocalSyncBundle = (): NaucaSyncBundle => {
    const localSessions = collectSavedSessionsForProfile(activeProfile.id, sets);
    return buildSyncBundle(activeProfile, sets, memory, localSessions, options);
  };

  const handleMergeSyncBundle = (incoming: NaucaSyncBundle): SyncMergeSummary => {
    const localSessions = collectSavedSessionsForProfile(activeProfile.id, sets);
    const merged = mergeSyncBundle(
      { profile: activeProfile, sets, memory, sessions: localSessions },
      incoming
    );
    setSets(merged.sets);
    setMemory(merged.memory);
    if (merged.options) {
      setOptions(merged.options);
    }
    setProfiles((prev) =>
      prev.map((p) =>
        p.id === activeProfile.id
          ? {
              ...p,
              stats: merged.stats,
              optionsUpdatedAt: merged.optionsUpdatedAt ?? p.optionsUpdatedAt,
              dailyGoalUpdatedAt: merged.dailyGoalUpdatedAt ?? p.dailyGoalUpdatedAt,
            }
          : p
      )
    );
    applyMergedSessions(activeProfile.id, merged.sessions);
    setImportNotice(
      t(lang, 'syncSuccessSummary', {
        added: merged.summary.setsAdded,
        updated: merged.summary.setsUpdated,
        cards: merged.summary.cardsAdded,
        memory: merged.summary.memoryUpdated,
        sessions: merged.summary.sessionsUpdated,
      })
    );
    return merged.summary;
  };

  const processImportedJsonText = async (text: string, directProfileRestore = false) => {
    try {
      const syncBundle = parseSyncJson(text);
      if (syncBundle && !isLocked) {
        handleMergeSyncBundle(syncBundle);
        return;
      }

      const result = parseImportedProfileOrSets(text);
      if (result.kind === 'profile') {
        const { backup } = result;
        if (directProfileRestore && !backup.encrypted && Array.isArray(backup.sets)) {
          await restoreProfileFromBackup(
            backup,
            {
              sets: backup.sets,
              options: backup.options ?? DEFAULT_STUDY_OPTIONS,
              memory: backup.memory ?? {},
            },
            null
          );
        } else {
          setProfileModalOpen(false);
          setPendingProfileBackup(backup);
        }
      } else if (result.sets.length > 0 && !isLocked) {
        setSets((prev) => [...result.sets, ...prev]);
        setImportNotice(
          t(lang, 'shareImportedBanner', {
            title: result.sets[0].title,
            count: result.sets.reduce((acc, s) => acc + s.cards.length, 0),
          })
        );
      }
    } catch {
      // Invalid JSON ignored
    }
  };

  // Global Drag & Drop file importer (.json, .txt, .csv, .tsv)
  useEffect(() => {
    const onDragEnter = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        e.preventDefault();
        dragDepthRef.current++;
        setIsDraggingFile(true);
      }
    };
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        e.preventDefault();
      }
    };
    const onDragLeave = () => {
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) {
        setIsDraggingFile(false);
      }
    };
    const onDrop = async (e: DragEvent) => {
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDraggingFile(false);

      const files = Array.from(e.dataTransfer?.files ?? []);
      for (const file of files) {
        const text = await file.text().catch(() => '');
        if (!text.trim()) continue;

        if (file.name.toLowerCase().endsWith('.json')) {
          await processImportedJsonText(text, false);
        } else if (!isLocked) {
          const sep = file.name.toLowerCase().endsWith('.csv') ? ',' : '\t';
          const drafts = parseImportText(text, sep, '\n');
          if (drafts.length > 0) {
            const now = Date.now();
            const cleanTitle = file.name.replace(/\.[^.]+$/, '');
            const newSet: FlashcardSet = {
              id: `drop-${now}-${Math.random().toString(36).slice(2, 6)}`,
              title: cleanTitle,
              description: `${drafts.length} ${t(lang, 'cardsCount')}`,
              cards: drafts.map((d, idx) => ({
                id: `dc-${now}-${idx}`,
                term: d.term,
                definition: d.definition,
                starred: false,
              })),
              createdAt: now,
              updatedAt: now,
            };
            setSets((prev) => [newSet, ...prev]);
            setImportNotice(
              t(lang, 'shareImportedBanner', { title: newSet.title, count: newSet.cards.length })
            );
          }
        }
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [lang, isLocked]);

  useEffect(() => {
    saveProfiles(profiles);
  }, [profiles]);

  const switchUser = async (profileId: string, overrideKey?: CryptoKey | null) => {
    const target = profiles.find((p) => p.id === profileId);
    saveActiveProfileId(profileId);
    setActiveProfileId(profileId);
    setSession(null);
    setActiveSetId(null);
    setDetailSetId(null);
    setUnlockPasswordInput('');
    setUnlockError('');

    const key = overrideKey !== undefined ? overrideKey : (profileKeys[profileId] ?? null);
    if (target?.hasPassword && !key) {
      setSets([]);
      setMemory({});
      setOptions(DEFAULT_STUDY_OPTIONS);
      return;
    }

    const [loadedSets, loadedOpts, loadedMem] = await Promise.all([
      loadUserSetsWithKey(profileId, key),
      loadUserOptionsWithKey(profileId, key),
      loadUserMemoryWithKey(profileId, key),
    ]);
    setSets(loadedSets);
    setOptions(loadedOpts);
    setMemory(loadedMem);
  };

  useEffect(() => {
    if (isLocked) return;
    saveUserSetsWithKey(activeProfile.id, sets, activeKey);
    syncPublicSetsForProfile(activeProfile.id, activeProfile.name, sets);
  }, [activeProfile.id, activeProfile.name, sets, activeKey, isLocked]);

  useEffect(() => {
    if (isLocked) return;
    saveUserOptionsWithKey(activeProfile.id, options, activeKey);
  }, [activeProfile.id, options, activeKey, isLocked]);

  useEffect(() => {
    if (isLocked) return;
    saveUserMemoryWithKey(activeProfile.id, memory, activeKey);
  }, [activeProfile.id, memory, activeKey, isLocked]);

  useEffect(() => {
    if (session) {
      saveStudySession(activeProfile.id, session);
    }
  }, [activeProfile.id, session]);

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProfile.passwordSalt || !activeProfile.passwordVerifier) return;
    try {
      const key = await deriveProfileKey(unlockPasswordInput, activeProfile.passwordSalt);
      const valid = await verifyPasswordKey(activeProfile.passwordVerifier, key);
      if (!valid) {
        setUnlockError(t(lang, 'wrongPasswordErr'));
        return;
      }
      setProfileKeys((prev) => ({ ...prev, [activeProfile.id]: key }));
      const [loadedSets, loadedOpts, loadedMem] = await Promise.all([
        loadUserSetsWithKey(activeProfile.id, key),
        loadUserOptionsWithKey(activeProfile.id, key),
        loadUserMemoryWithKey(activeProfile.id, key),
      ]);
      setSets(loadedSets);
      setOptions({ ...loadedOpts, uiLanguage: lockUiLang });
      setMemory(loadedMem);
      setUnlockPasswordInput('');
      setUnlockError('');
    } catch {
      setUnlockError(t(lang, 'wrongPasswordErr'));
    }
  };

  const handleSetPassword = async (password: string) => {
    const salt = generateSaltBase64();
    const key = await deriveProfileKey(password, salt);
    const verifier = await createPasswordVerifier(key);

    await saveUserSetsWithKey(activeProfile.id, sets, key);
    await saveUserOptionsWithKey(activeProfile.id, options, key);
    await saveUserMemoryWithKey(activeProfile.id, memory, key);

    setProfileKeys((prev) => ({ ...prev, [activeProfile.id]: key }));
    setProfiles((prev) =>
      prev.map((p) =>
        p.id !== activeProfile.id
          ? p
          : { ...p, hasPassword: true, passwordSalt: salt, passwordVerifier: verifier }
      )
    );
  };

  const handleRemovePassword = async () => {
    await saveUserSetsWithKey(activeProfile.id, sets, null);
    await saveUserOptionsWithKey(activeProfile.id, options, null);
    await saveUserMemoryWithKey(activeProfile.id, memory, null);

    setProfileKeys((prev) => {
      const next = { ...prev };
      delete next[activeProfile.id];
      return next;
    });
    setProfiles((prev) =>
      prev.map((p) =>
        p.id !== activeProfile.id
          ? p
          : { ...p, hasPassword: false, passwordSalt: undefined, passwordVerifier: undefined }
      )
    );
  };

  const handleLockProfile = () => {
    setProfileKeys((prev) => {
      const next = { ...prev };
      delete next[activeProfile.id];
      return next;
    });
    setSets([]);
    setMemory({});
    setSession(null);
    setActiveSetId(null);
    setDetailSetId(null);
    setProfileModalOpen(false);
  };

  const startStudy = (
    set: FlashcardSet,
    mode: StudyMode,
    overrideOptions?: StudyOptions,
    resumeIfAvailable = false
  ) => {
    const baseOpts = overrideOptions ?? getEffectiveOptionsForSet(set);
    const starredCount = set.cards.filter((c) => c.starred).length;
    const effectiveOpts =
      baseOpts.starredOnly && starredCount === 0 ? { ...baseOpts, starredOnly: false } : baseOpts;

    setActiveSetId(set.id);
    setActiveMode(mode);

    if (mode === 'game') {
      setSession(null);
      return;
    }

    if (resumeIfAvailable) {
      const saved = loadSavedSession(activeProfile.id, set.id, mode);
      if (saved) {
        setSession(saved);
        return;
      }
    }

    clearSavedSession(activeProfile.id, set.id, mode);
    setSession(createStudySession(set, effectiveOpts, mode, memory));
  };

  const handleRecordAnswer = (cardId: string, isCorrect: boolean, durationMs: number) => {
    if (!activeSet) return;
    const key = memoryKey(activeSet.id, cardId);
    setMemory((prev) => ({
      ...prev,
      [key]: updateCardMemoryRecord(prev[key], activeSet.id, cardId, isCorrect),
    }));

    const todayKey = getLocalDateKey();
    setProfiles((prev) =>
      prev.map((p) => {
        if (p.id !== activeProfile.id) return p;
        const prevToday = p.stats.activityByDate[todayKey] ?? 0;
        return {
          ...p,
          stats: {
            ...p.stats,
            totalAnswered: p.stats.totalAnswered + 1,
            totalCorrect: p.stats.totalCorrect + (isCorrect ? 1 : 0),
            totalTimeMs: p.stats.totalTimeMs + Math.min(durationMs, 60000),
            activityByDate: {
              ...p.stats.activityByDate,
              [todayKey]: prevToday + 1,
            },
          },
        };
      })
    );
  };

  const handleToggleStar = (setId: string, cardId: string) => {
    setSets((prev) =>
      prev.map((s) =>
        s.id !== setId
          ? s
          : {
              ...s,
              cards: s.cards.map((c) => (c.id === cardId ? { ...c, starred: !c.starred } : c)),
            }
      )
    );
  };

  const handleSaveSet = (saved: FlashcardSet) => {
    setSets((prev) => {
      const exists = prev.some((s) => s.id === saved.id);
      if (exists) {
        return prev.map((s) => (s.id === saved.id ? saved : s));
      }
      return [saved, ...prev];
    });
  };

  const handleDeleteSet = (setId: string) => {
    setSets((prev) => prev.filter((s) => s.id !== setId));
    if (detailSetId === setId) setDetailSetId(null);
  };

  const isStructuralChange = (a: StudyOptions, b: StudyOptions) =>
    a.starredOnly !== b.starredOnly ||
    a.answerDirection !== b.answerDirection ||
    a.roundSize !== b.roundSize ||
    a.showImagesInPrompt !== b.showImagesInPrompt ||
    a.showImagesInOptions !== b.showImagesInOptions ||
    a.multipleMeanings !== b.multipleMeanings ||
    a.multipleMeaningsChoiceMode !== b.multipleMeaningsChoiceMode ||
    a.randomTaskOrder !== b.randomTaskOrder ||
    JSON.stringify(a.taskOrder) !== JSON.stringify(b.taskOrder) ||
    JSON.stringify(a.enabledTasks) !== JSON.stringify(b.enabledTasks);

  const touchOptionsTimestamp = () => {
    const now = Date.now();
    setProfiles((prev) =>
      prev.map((p) => (p.id === activeProfile.id ? { ...p, optionsUpdatedAt: now } : p))
    );
  };

  const handleOptionsChange = (nextOptions: StudyOptions) => {
    touchOptionsTimestamp();
    // Always sync global UI appearance (theme, accentColor, uiLanguage)
    const nextGlobal: StudyOptions = {
      ...(contextSet?.customOptions ? options : nextOptions),
      uiLanguage: nextOptions.uiLanguage,
      theme: nextOptions.theme,
      accentColor: nextOptions.accentColor,
    };

    if (!contextSet || !contextSet.customOptions) {
      setOptions(nextGlobal);
    } else {
      setOptions((prev) => ({
        ...prev,
        uiLanguage: nextOptions.uiLanguage,
        theme: nextOptions.theme,
        accentColor: nextOptions.accentColor,
      }));
      const now = Date.now();
      setSets((prev) =>
        prev.map((s) =>
          s.id === contextSet.id ? { ...s, customOptions: nextOptions, updatedAt: now } : s
        )
      );
    }

    if (activeSet && session) {
      const prevEff = getEffectiveOptionsForSet(activeSet);
      if (isStructuralChange(prevEff, nextOptions)) {
        setSession(createStudySession(activeSet, nextOptions, session.mode, memory));
      }
    }
  };

  const handleToggleFollowGlobal = (follow: boolean) => {
    if (!contextSet) return;
    setSets((prev) =>
      prev.map((s) =>
        s.id !== contextSet.id
          ? s
          : { ...s, customOptions: follow ? undefined : { ...options } }
      )
    );
    if (activeSet && session) {
      const nextEff = follow ? options : { ...options };
      setSession(createStudySession(activeSet, nextEff, session.mode, memory));
    }
  };

  const handleCreateProfile = (name: string) => {
    const created = createDefaultProfile(name);
    setProfiles((prev) => [...prev, created]);
    switchUser(created.id, null);
  };

  const handleRenameProfile = (id: string, name: string) => {
    setProfiles((prev) => prev.map((p) => (p.id === id ? { ...p, name } : p)));
  };

  const handleDuplicateProfile = (id: string) => {
    const src = profiles.find((p) => p.id === id);
    if (!src) return;
    const copy = createDefaultProfile(`${src.name} (2)`);
    copy.stats = {
      ...src.stats,
      bestMatchTimesMs: { ...src.stats.bestMatchTimesMs },
      activityByDate: { ...src.stats.activityByDate },
    };
    copy.hasPassword = src.hasPassword;
    copy.passwordSalt = src.passwordSalt;
    copy.passwordVerifier = src.passwordVerifier;
    duplicateProfileStorage(src.id, copy.id);
    if (profileKeys[src.id]) {
      setProfileKeys((prev) => ({ ...prev, [copy.id]: prev[src.id] }));
    }
    setProfiles((prev) => [...prev, copy]);
    switchUser(copy.id, profileKeys[src.id] ?? null);
  };

  const handleDeleteProfile = (id: string) => {
    if (profiles.length <= 1) return;
    deleteProfileStorage(id);
    const remaining = profiles.filter((p) => p.id !== id);
    setProfiles(remaining);
    if (activeProfile.id === id) {
      switchUser(remaining[0].id);
    }
  };

  const handleCopyPublicSet = (ownerName: string, publicSet: FlashcardSet) => {
    const now = Date.now();
    const cloned: FlashcardSet = {
      ...publicSet,
      id: `copy-${now}-${Math.random().toString(36).slice(2, 6)}`,
      isPrivate: false,
      cards: publicSet.cards.map((c, idx) => ({ ...c, id: `cc-${now}-${idx}` })),
      createdAt: now,
      updatedAt: now,
    };
    setSets((prev) => [cloned, ...prev]);
    setImportNotice(t(lang, 'copiedFromProfileNotice', { title: cloned.title, owner: ownerName }));
    setProfileModalOpen(false);
  };

  const handleExportActiveProfile = async () => {
    const backup = await buildProfileBackupAsync(activeProfile, sets, options, memory, activeKey);
    downloadJsonFile(
      `nauca-profile-${activeProfile.name.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.json`,
      backup
    );
  };

  const handleJsonImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      processImportedJsonText(String(reader.result ?? ''), false);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handlePasteShareSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = pasteCodeInput.trim();
    if (!raw) return;

    const p2pCode = extractP2pCode(raw);
    if (p2pCode) {
      setPasteCodeInput('');
      setPasteError('');
      setPasteModalOpen(false);
      setP2pJoinCode(p2pCode);
      return;
    }

    const shareIdMatch = raw.match(/[?&]shareId=([a-zA-Z0-9]+)/);
    if (shareIdMatch) {
      try {
        const resp = await fetch(`/api/share/${encodeURIComponent(shareIdMatch[1])}`);
        if (resp.ok) {
          const rawSet = await resp.json();
          const parsed = parseImportedJson(JSON.stringify({ sets: [rawSet] }));
          if (parsed.length > 0) {
            setSets((prev) => [parsed[0], ...prev]);
            setImportNotice(
              t(lang, 'shareImportedBanner', { title: parsed[0].title, count: parsed[0].cards.length })
            );
            setPasteCodeInput('');
            setPasteError('');
            setPasteModalOpen(false);
            return;
          }
        }
      } catch {
        // Fall through
      }
    }

    const shareIdx = raw.indexOf('#share=');
    const payload = shareIdx !== -1 ? raw.slice(shareIdx + '#share='.length) : raw;
    const decoded = decodeSetFromSharePayload(payload);
    if (!decoded) {
      setPasteError(t(lang, 'sharePasteInvalid'));
      return;
    }
    setSets((prev) => [decoded, ...prev]);
    setImportNotice(
      t(lang, 'shareImportedBanner', { title: decoded.title, count: decoded.cards.length })
    );
    setPasteCodeInput('');
    setPasteError('');
    setPasteModalOpen(false);
  };

  const modeLabels: Record<StudyMode, string> = {
    learn: t(lang, 'modeLearn'),
    write: t(lang, 'modeWrite'),
    spell: t(lang, 'modeSpell'),
    review: t(lang, 'modeReview'),
    game: t(lang, 'modeGame'),
  };

  const modeEnLabels: Record<StudyMode, string> = {
    learn: t('en', 'modeLearn'),
    write: t('en', 'modeWrite'),
    spell: t('en', 'modeSpell'),
    review: t('en', 'modeReview'),
    game: t('en', 'modeGame'),
  };

  const todayKey = getLocalDateKey();
  const todayDone = activeProfile.stats.activityByDate[todayKey] ?? 0;
  const dailyGoal = activeProfile.stats.dailyGoal || 15;
  const streakDays = calculateStreak(activeProfile.stats.activityByDate, dailyGoal);
  const calendarDays = getRecentCalendarDays(28);

  const dropOverlay = isDraggingFile ? (
    <div className="drop-overlay">
      <Upload size={44} color="var(--badge-text)" />
      <div style={{ fontSize: '1.3rem', fontWeight: 800 }}>{t(lang, 'dropFilesOverlay')}</div>
      <div style={{ fontSize: '0.92rem', color: 'var(--text-secondary)' }}>
        {t(lang, 'dropFilesSub')}
      </div>
    </div>
  ) : null;

  const selectiveImportModal = (
    <ImportProfileSetsModal
      isOpen={Boolean(pendingProfileBackup)}
      onClose={() => setPendingProfileBackup(null)}
      backup={pendingProfileBackup}
      uiLanguage={lang}
      onImportSelectedSets={(chosenSets) => {
        setSets((prev) => [...chosenSets, ...prev]);
        setImportNotice(
          t(lang, 'shareImportedBanner', {
            title: chosenSets[0].title,
            count: chosenSets.reduce((acc, s) => acc + s.cards.length, 0),
          })
        );
      }}
      onImportAsNewProfile={(backup, decrypted, key) => {
        restoreProfileFromBackup(backup, decrypted, key);
      }}
      onMergeIntoCurrentProfile={
        !isLocked
          ? (backup, decrypted) => {
              const bundle = profileBackupToSyncBundle(backup, decrypted);
              if (bundle) handleMergeSyncBundle(bundle);
            }
          : undefined
      }
    />
  );

  // Locked profile screen (now with UI language switcher!)
  if (isLocked) {
    return (
      <div className="app-shell">
        <header className="topbar">
          <div className="topbar-inner">
            <div className="brand">
              <img src="./icon-192.png" alt="Nauca" style={{ width: 34, height: 34, borderRadius: 10 }} />
              <span>{t(lang, 'appName')}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Globe size={15} color="var(--badge-text)" />
                <select
                  className="field-select"
                  style={{ width: 76, padding: '7px 8px' }}
                  value={lockUiLang}
                  onChange={(e) => {
                    const next = e.target.value as UiLanguage;
                    setLockUiLang(next);
                    try {
                      localStorage.setItem(PREF_LANG_KEY, next);
                    } catch {
                      // Ignore
                    }
                  }}
                >
                  {UI_LANGUAGE_OPTIONS.map((item) => (
                    <option key={item.code} value={item.code}>
                      {item.flag}
                    </option>
                  ))}
                </select>
              </div>
              <button type="button" className="btn btn-secondary" onClick={() => setProfileModalOpen(true)}>
                <Users size={15} /> {t(lang, 'profiles')}
              </button>
            </div>
          </div>
        </header>
        <main className="main-container" style={{ maxWidth: 460, paddingTop: 64 }}>
          <form className="study-card animate-in" onSubmit={handleUnlockSubmit}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
              <Lock size={22} color="var(--warning)" />
              <h1 style={{ margin: 0, fontSize: '1.3rem' }}>
                {t(lang, 'unlockProfileTitle', { name: activeProfile.name })}
              </h1>
            </div>
            <p style={{ margin: '0 0 18px', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
              {t(lang, 'unlockProfileDesc')}
            </p>
            {unlockError && (
              <div className="feedback-banner incorrect" style={{ marginTop: 0, marginBottom: 14 }}>
                <span style={{ color: 'var(--error)', fontWeight: 600 }}>{unlockError}</span>
              </div>
            )}
            <input
              type="password"
              className="written-input"
              placeholder={t(lang, 'passwordPlaceholder')}
              value={unlockPasswordInput}
              autoFocus
              onChange={(e) => {
                setUnlockPasswordInput(e.target.value);
                setUnlockError('');
              }}
            />
            <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: 14 }}>
              {t(lang, 'unlockBtn')}
            </button>
          </form>
        </main>
        <ProfileModal
          isOpen={profileModalOpen}
          onClose={() => setProfileModalOpen(false)}
          profiles={profiles}
          activeProfileId={activeProfile.id}
          uiLanguage={lang}
          onSelectProfile={(id) => {
            switchUser(id);
            setProfileModalOpen(false);
          }}
          onCreateProfile={handleCreateProfile}
          onRenameProfile={handleRenameProfile}
          onDuplicateProfile={handleDuplicateProfile}
          onDeleteProfile={handleDeleteProfile}
          onSetPassword={handleSetPassword}
          onRemovePassword={handleRemovePassword}
          onLockProfile={handleLockProfile}
          onExportActiveProfile={handleExportActiveProfile}
          onImportProfileFile={(raw) => processImportedJsonText(raw, true)}
          onCopyPublicSet={handleCopyPublicSet}
        />
        {selectiveImportModal}
      </div>
    );
  }

  // Game view
  if (activeSet && activeMode === 'game') {
    const effOpts = getEffectiveOptionsForSet(activeSet);
    return (
      <>
        {dropOverlay}
        <MatchGameView
          set={activeSet}
          options={effOpts}
          profile={activeProfile}
          onToggleSound={() => {
            touchOptionsTimestamp();
            setOptions((o) => ({ ...o, soundEffects: !o.soundEffects }));
          }}
          onBackToLibrary={() => {
            setActiveSetId(null);
            setActiveMode('learn');
          }}
          onFinishGame={(elapsedMs) => {
            setProfiles((prev) =>
              prev.map((p) => {
                if (p.id !== activeProfile.id) return p;
                const prevBest = p.stats.bestMatchTimesMs[activeSet.id];
                const best = prevBest ? Math.min(prevBest, elapsedMs) : elapsedMs;
                const prevToday = p.stats.activityByDate[todayKey] ?? 0;
                return {
                  ...p,
                  stats: {
                    ...p.stats,
                    bestMatchTimesMs: { ...p.stats.bestMatchTimesMs, [activeSet.id]: best },
                    activityByDate: {
                      ...p.stats.activityByDate,
                      [todayKey]: prevToday + activeSet.cards.length,
                    },
                  },
                };
              })
            );
          }}
          onOpenDiploma={(elapsedMs, accuracy) => {
            setDiplomaData({
              setTitle: activeSet.title,
              modeLabel: modeLabels.game,
              modeEnLabel: modeEnLabels.game,
              cardsMastered: activeSet.cards.length,
              elapsedMs,
              accuracyPercent: accuracy,
            });
          }}
        />
        {diplomaData && (
          <CertificateModal
            isOpen={true}
            onClose={() => setDiplomaData(null)}
            userName={activeProfile.name}
            uiLanguage={lang}
            {...diplomaData}
          />
        )}
      </>
    );
  }

  // Study view
  if (activeSet && session) {
    const effOpts = getEffectiveOptionsForSet(activeSet);
    const starredCount = activeSet.cards.filter((c) => c.starred).length;
    return (
      <>
        {dropOverlay}
        <StudyView
          set={activeSet}
          session={session}
          options={effOpts}
          onUpdateSession={(next) => {
            if (next.phase === 'completed' && session.phase !== 'completed') {
              setProfiles((prev) =>
                prev.map((p) =>
                  p.id === activeProfile.id
                    ? { ...p, stats: { ...p.stats, setsCompleted: p.stats.setsCompleted + 1 } }
                    : p
                )
              );
            }
            setSession(next);
          }}
          onRecordAnswer={handleRecordAnswer}
          onChangeMode={(mode) => startStudy(activeSet, mode, undefined, true)}
          onToggleStar={(cardId) => handleToggleStar(activeSet.id, cardId)}
          onOpenOptions={() => setOptionsOpen(true)}
          onToggleSound={() => {
            touchOptionsTimestamp();
            setOptions((o) => ({ ...o, soundEffects: !o.soundEffects }));
          }}
          onRestart={(starredOnlyOverride) => {
            const nextOpts =
              starredOnlyOverride !== undefined
                ? { ...effOpts, starredOnly: starredOnlyOverride }
                : effOpts;
            startStudy(activeSet, session.mode, nextOpts, false);
          }}
          onBackToLibrary={() => {
            setSession(null);
            setActiveSetId(null);
          }}
          onOpenDiploma={(elapsedMs, accuracyPercent) => {
            setDiplomaData({
              setTitle: activeSet.title,
              modeLabel: modeLabels[session.mode],
              modeEnLabel: modeEnLabels[session.mode],
              cardsMastered: session.activeCardIds.length,
              elapsedMs,
              accuracyPercent,
            });
          }}
        />
        <OptionsModal
          isOpen={optionsOpen}
          onClose={() => setOptionsOpen(false)}
          options={effOpts}
          onChange={handleOptionsChange}
          onRestartSession={() => startStudy(activeSet, session.mode, undefined, false)}
          starredCount={starredCount}
          setContext={{
            setTitle: activeSet.title,
            followGlobal: !activeSet.customOptions,
            onToggleFollowGlobal: handleToggleFollowGlobal,
          }}
        />
        {diplomaData && (
          <CertificateModal
            isOpen={true}
            onClose={() => setDiplomaData(null)}
            userName={activeProfile.name}
            uiLanguage={lang}
            {...diplomaData}
          />
        )}
      </>
    );
  }

  // Set Detail & Word Mastery View
  if (detailSet) {
    const savedLearn = loadSavedSession(activeProfile.id, detailSet.id, 'learn');
    const effOpts = getEffectiveOptionsForSet(detailSet);
    return (
      <>
        {dropOverlay}
        <SetDetailView
          set={detailSet}
          memory={memory}
          savedSession={savedLearn}
          uiLanguage={lang}
          ttsEnabled={effOpts.ttsEnabled}
          onBack={() => setDetailSetId(null)}
          onStartMode={(mode, resume) => startStudy(detailSet, mode, undefined, Boolean(resume))}
          onEditSet={() => {
            setEditingSet(detailSet);
            setManagerOpen(true);
          }}
          onShareSet={() => setSharingSet(detailSet)}
          onOpenSetOptions={() => setOptionsOpen(true)}
          onToggleStar={(cardId) => handleToggleStar(detailSet.id, cardId)}
        />
        <OptionsModal
          isOpen={optionsOpen}
          onClose={() => setOptionsOpen(false)}
          options={effOpts}
          onChange={handleOptionsChange}
          onRestartSession={() => {}}
          starredCount={detailSet.cards.filter((c) => c.starred).length}
          setContext={{
            setTitle: detailSet.title,
            followGlobal: !detailSet.customOptions,
            onToggleFollowGlobal: handleToggleFollowGlobal,
          }}
        />
        {managerOpen && (
          <SetManagerModal
            isOpen={managerOpen}
            onClose={() => setManagerOpen(false)}
            initialSet={editingSet}
            onSave={handleSaveSet}
            uiLanguage={lang}
          />
        )}
        <ShareSetModal
          isOpen={Boolean(sharingSet)}
          onClose={() => setSharingSet(null)}
          set={sharingSet}
          uiLanguage={lang}
        />
      </>
    );
  }

  return (
    <div className="app-shell">
      {dropOverlay}
      <header className="topbar">
        <div className="topbar-inner">
          <button
            type="button"
            className="brand"
            onClick={() => {
              const now = Date.now();
              if (now - logoTapRef.current.lastAt < 1200) {
                logoTapRef.current.count += 1;
              } else {
                logoTapRef.current.count = 1;
              }
              logoTapRef.current.lastAt = now;
              if (logoTapRef.current.count >= 5) {
                logoTapRef.current.count = 0;
                setDevInfoOpen(true);
              }
              setSession(null);
              setActiveSetId(null);
              setDetailSetId(null);
            }}
          >
            <img src="./icon-192.png" alt="Nauca" style={{ width: 34, height: 34, borderRadius: 10 }} />
            <span>{t(lang, 'appName')}</span>
            <span
              style={{
                fontSize: '0.68rem',
                fontWeight: 600,
                color: 'var(--text-muted)',
                opacity: 0.75,
                marginLeft: -2,
              }}
            >
              v{APP_VERSION}
            </span>
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {!isStandalonePwa && (
              <button
                type="button"
                className="btn-icon"
                title={t(lang, 'installPwaBtn')}
                onClick={() => {
                  if (installPrompt) {
                    installPrompt.prompt().catch(() => {});
                    setInstallPrompt(null);
                  } else {
                    setImportNotice(t(lang, 'pwaInstallHelp'));
                  }
                }}
              >
                <Smartphone size={17} />
              </button>
            )}

            <button
              type="button"
              className="btn-icon"
              title={options.theme === 'dark' ? t(lang, 'themeLight') : t(lang, 'themeDark')}
              onClick={() => {
                touchOptionsTimestamp();
                setOptions((o) => ({ ...o, theme: o.theme === 'dark' ? 'light' : 'dark' }));
              }}
            >
              {options.theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            </button>

            <select
              className="field-select"
              style={{ width: 64, padding: '6px 6px' }}
              value={lang}
              aria-label={t(lang, 'uiLanguageLabel')}
              onChange={(e) => {
                touchOptionsTimestamp();
                setOptions((o) => ({ ...o, uiLanguage: e.target.value as UiLanguage }));
              }}
            >
              {UI_LANGUAGE_OPTIONS.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.flag}
                </option>
              ))}
            </select>

            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '7px 10px' }}
              onClick={() => setProfileModalOpen(true)}
              title={t(lang, 'manageProfiles')}
            >
              <span
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: '50%',
                  background: activeProfile.avatarColor,
                  display: 'inline-grid',
                  placeItems: 'center',
                  fontSize: '0.72rem',
                  fontWeight: 800,
                  color: '#fff',
                }}
              >
                {activeProfile.name.slice(0, 1).toUpperCase()}
              </span>
              <span className="hide-on-mobile">{activeProfile.name}</span>
              {activeProfile.hasPassword && <Lock size={13} color="var(--success)" />}
              <Users size={14} />
            </button>

            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '7px 10px' }}
              title={t(lang, 'studyOptions')}
              onClick={() => setOptionsOpen(true)}
            >
              <Settings size={16} /> <span className="hide-on-mobile">{t(lang, 'studyOptions')}</span>
            </button>
            <button
              type="button"
              className="btn btn-primary"
              style={{ padding: '7px 12px' }}
              title={t(lang, 'newSetImport')}
              onClick={() => {
                setEditingSet(null);
                setManagerOpen(true);
              }}
            >
              <Plus size={16} /> <span className="hide-on-mobile">{t(lang, 'newSetImport')}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="main-container library-container">
        {importNotice && (
          <div className="feedback-banner correct animate-in" style={{ marginTop: 0, marginBottom: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <span style={{ fontWeight: 700, color: 'var(--success)' }}>{importNotice}</span>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ padding: '4px 8px' }}
                onClick={() => setImportNotice(null)}
              >
                ✕
              </button>
            </div>
          </div>
        )}

        {/* Daily Goal & Streak Calendar Widget */}
        <section className="daily-widget animate-in">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
                <Flame size={18} color="var(--warning)" />
                <span>{t(lang, 'dailyGoalTitle')}</span>
              </div>
              <span className="badge badge-warning">
                🔥 {t(lang, 'streakDays', { days: streakDays })}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.86rem', color: 'var(--text-secondary)', flexWrap: 'wrap', gap: 8 }}>
              <span>{t(lang, 'dailyProgressLabel', { done: todayDone, goal: dailyGoal })}</span>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span>{t(lang, 'dailyGoalTarget')}</span>
                <select
                  className="field-select"
                  style={{ width: 72, padding: '4px 6px', fontSize: '0.82rem' }}
                  value={dailyGoal}
                  onChange={(e) => {
                    const nextGoal = Number(e.target.value);
                    const now = Date.now();
                    setProfiles((prev) =>
                      prev.map((p) =>
                        p.id === activeProfile.id
                          ? {
                              ...p,
                              dailyGoalUpdatedAt: now,
                              stats: { ...p.stats, dailyGoal: nextGoal },
                            }
                          : p
                      )
                    );
                  }}
                >
                  <option value={10}>10</option>
                  <option value={15}>15</option>
                  <option value={20}>20</option>
                  <option value={30}>30</option>
                  <option value={50}>50</option>
                </select>
              </label>
            </div>

            <div className="progress-track" style={{ height: 10 }}>
              <div
                className="progress-fill-mastered"
                style={{ width: `${Math.min(100, Math.round((todayDone / dailyGoal) * 100))}%` }}
              />
            </div>
          </div>

          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600, marginBottom: 8 }}>
              <Calendar size={13} /> {t(lang, 'calendarTitle')}
            </div>
            <div className="calendar-grid">
              {calendarDays.map((day) => {
                const count = activeProfile.stats.activityByDate[day.dateKey] ?? 0;
                const lvl =
                  count >= dailyGoal
                    ? 'lvl-3'
                    : count >= Math.ceil(dailyGoal * 0.5)
                      ? 'lvl-2'
                      : count > 0
                        ? 'lvl-1'
                        : '';
                return (
                  <div
                    key={day.dateKey}
                    className={`calendar-cell ${lvl}`}
                    title={`${day.label}: ${count} / ${dailyGoal}`}
                  />
                );
              })}
            </div>
          </div>
        </section>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            flexWrap: 'wrap',
            gap: 16,
            marginBottom: 24,
          }}
        >
          <div>
            <h1 style={{ margin: '0 0 8px', fontSize: '1.75rem', fontWeight: 800, letterSpacing: '-0.02em' }}>
              {t(lang, 'yourSets')}
            </h1>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.95rem' }}>
              {t(lang, 'librarySubtitle')}
            </p>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              ref={jsonInputRef}
              type="file"
              accept=".json,application/json"
              style={{ display: 'none' }}
              onChange={handleJsonImport}
            />
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setQrScannerOpen(true)}
            >
              <QrCode size={15} /> {t(lang, 'scanQrBtn')}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setPasteError('');
                setPasteModalOpen(true);
              }}
            >
              <Link2 size={15} /> {t(lang, 'sharePasteCodeBtn')}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setSyncModalOpen(true)}
            >
              <RefreshCw size={15} /> {t(lang, 'syncProgressBtn')}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => jsonInputRef.current?.click()}
            >
              <Upload size={15} /> {t(lang, 'importProfileOrSetsJson')}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleExportActiveProfile}
            >
              <Download size={15} /> {t(lang, 'exportProfileJson')}
            </button>
          </div>
        </div>

        {sets.length === 0 ? (
          <div className="study-card animate-in" style={{ textAlign: 'center', padding: '44px 20px' }}>
            <h2 style={{ margin: '0 0 8px', fontSize: '1.35rem' }}>{t(lang, 'emptySetsTitle')}</h2>
            <p style={{ margin: '0 auto 20px', maxWidth: 460, color: 'var(--text-secondary)' }}>
              {t(lang, 'emptySetsDesc')}
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setEditingSet(null);
                  setManagerOpen(true);
                }}
              >
                <Plus size={16} /> {t(lang, 'newSetImport')}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setQrScannerOpen(true)}>
                <QrCode size={16} /> {t(lang, 'scanQrBtn')}
              </button>
            </div>
          </div>
        ) : (
          <div className="sets-grid">
          {sets.map((set) => {
            const starredCount = set.cards.filter((c) => c.starred).length;
            const dueCount = getDueCardsCount(set, memory);
            const savedLearn = loadSavedSession(activeProfile.id, set.id, 'learn');
            const savedStats = savedLearn ? getSessionStats(savedLearn) : null;

            return (
              <div key={set.id} className="set-card animate-in">
                <div>
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
                    <h2
                      style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, cursor: 'pointer' }}
                      onClick={() => setDetailSetId(set.id)}
                    >
                      {set.title}
                    </h2>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        type="button"
                        className="btn-icon"
                        style={{ width: 32, height: 32 }}
                        title={t(lang, 'shareSetBtn')}
                        onClick={() => setSharingSet(set)}
                      >
                        <Share2 size={14} />
                      </button>
                      <button
                        type="button"
                        className="btn-icon"
                        style={{ width: 32, height: 32 }}
                        title={t(lang, 'editSet')}
                        onClick={() => {
                          setEditingSet(set);
                          setManagerOpen(true);
                        }}
                      >
                        <Edit3 size={14} />
                      </button>
                      <button
                        type="button"
                        className="btn-icon"
                        style={{ width: 32, height: 32, color: 'var(--error)' }}
                        title={t(lang, 'deleteSet')}
                        onClick={() => handleDeleteSet(set.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  <p style={{ margin: '8px 0 14px', fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    {set.description}
                  </p>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <span className="badge">
                      {set.cards.length} {t(lang, 'cardsCount')}
                    </span>
                    {set.customOptions && (
                      <span className="badge">{t(lang, 'setOptionsBtn')}</span>
                    )}
                    {set.isPrivate && (
                      <span className="badge badge-warning">
                        <Lock size={11} /> {t(lang, 'privateTag')}
                      </span>
                    )}
                    {starredCount > 0 && (
                      <span className="badge badge-warning">
                        <Star size={12} fill="currentColor" /> {starredCount} {t(lang, 'starredCount')}
                      </span>
                    )}
                    {dueCount > 0 && (
                      <span className="badge badge-error">
                        <History size={12} /> {dueCount} {t(lang, 'dueCount')}
                      </span>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {savedLearn && savedStats ? (
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ flex: 1 }}
                        onClick={() => startStudy(set, 'learn', undefined, true)}
                      >
                        <Brain size={16} /> {t(lang, 'resumeBtn')} (R{savedLearn.roundNumber} - {savedStats.percentMastered}%)
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        title={t(lang, 'resetSessionBtn')}
                        onClick={() => startStudy(set, 'learn', undefined, false)}
                      >
                        <RotateCcw size={15} />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ width: '100%' }}
                      onClick={() => startStudy(set, 'learn')}
                    >
                      <Brain size={16} /> {t(lang, 'learnBtn')}
                    </button>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <button type="button" className="btn btn-secondary" onClick={() => startStudy(set, 'write')}>
                      <Keyboard size={15} /> {t(lang, 'writeBtn')}
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={() => startStudy(set, 'spell')}>
                      <Ear size={15} /> {t(lang, 'spellBtn')}
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={() => startStudy(set, 'review')}>
                      <History size={15} /> {t(lang, 'reviewBtn')}
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={() => startStudy(set, 'game')}>
                      <Gamepad2 size={15} /> {t(lang, 'playBtn')}
                    </button>
                  </div>

                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ padding: '7px 10px', fontSize: '0.84rem' }}
                    onClick={() => setDetailSetId(set.id)}
                  >
                    <FolderOpen size={15} /> {t(lang, 'openSetDetails')}
                  </button>
                </div>
              </div>
            );
          })}
          </div>
        )}
      </main>

      <OptionsModal
        isOpen={optionsOpen}
        onClose={() => setOptionsOpen(false)}
        options={options}
        onChange={handleOptionsChange}
        onRestartSession={() => {}}
        starredCount={0}
      />

      {managerOpen && (
        <SetManagerModal
          isOpen={managerOpen}
          onClose={() => setManagerOpen(false)}
          initialSet={editingSet}
          onSave={handleSaveSet}
          uiLanguage={lang}
        />
      )}

      <ProfileModal
        isOpen={profileModalOpen}
        onClose={() => setProfileModalOpen(false)}
        profiles={profiles}
        activeProfileId={activeProfile.id}
        uiLanguage={lang}
        onSelectProfile={(id) => {
          switchUser(id);
          setProfileModalOpen(false);
        }}
        onCreateProfile={handleCreateProfile}
        onRenameProfile={handleRenameProfile}
        onDuplicateProfile={handleDuplicateProfile}
        onDeleteProfile={handleDeleteProfile}
        onSetPassword={handleSetPassword}
        onRemovePassword={handleRemovePassword}
        onLockProfile={handleLockProfile}
        onExportActiveProfile={handleExportActiveProfile}
        onOpenSync={() => setSyncModalOpen(true)}
        onImportProfileFile={(raw) => processImportedJsonText(raw, true)}
        onCopyPublicSet={handleCopyPublicSet}
      />

      <ShareSetModal
        isOpen={Boolean(sharingSet)}
        onClose={() => setSharingSet(null)}
        set={sharingSet}
        uiLanguage={lang}
      />

      {selectiveImportModal}

      <QrScannerModal
        isOpen={qrScannerOpen}
        onClose={() => setQrScannerOpen(false)}
        uiLanguage={lang}
        allowReceiveCode={true}
        onSetImported={(importedSet) => {
          setSets((prev) => [importedSet, ...prev]);
          setImportNotice(
            t(lang, 'shareImportedBanner', {
              title: importedSet.title,
              count: importedSet.cards.length,
            })
          );
        }}
        onP2pCode={(code) => setP2pJoinCode(code)}
      />

      <SyncModal
        isOpen={syncModalOpen}
        onClose={() => setSyncModalOpen(false)}
        uiLanguage={lang}
        profileName={activeProfile.name}
        onBuildLocalBundle={buildLocalSyncBundle}
        onMergeIncomingBundle={handleMergeSyncBundle}
        onEncryptedProfileBackupDetected={(raw) => processImportedJsonText(raw, false)}
        onP2pCode={(code) => setP2pJoinCode(code)}
      />

      <P2pJoinModal
        code={p2pJoinCode}
        onClose={() => setP2pJoinCode(null)}
        uiLanguage={lang}
        onSetImported={(importedSet) => {
          setSets((prev) => [importedSet, ...prev]);
          setImportNotice(
            t(lang, 'shareImportedBanner', {
              title: importedSet.title,
              count: importedSet.cards.length,
            })
          );
        }}
        onBuildSyncBundle={buildLocalSyncBundle}
        onSyncBundleReceived={(remoteBundle) => {
          handleMergeSyncBundle(remoteBundle);
        }}
      />

      <DevInfoModal
        isOpen={devInfoOpen}
        onClose={() => setDevInfoOpen(false)}
        appVersion={APP_VERSION}
      />

      {pasteModalOpen && (
        <div className="modal-backdrop" onClick={() => setPasteModalOpen(false)}>
          <div className="modal-panel animate-in" style={{ maxWidth: 500 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 style={{ margin: 0, fontSize: '1.1rem' }}>{t(lang, 'sharePasteModalTitle')}</h2>
              <button className="btn-icon" onClick={() => setPasteModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handlePasteShareSubmit}>
              <div className="modal-body">
                {pasteError && (
                  <div className="feedback-banner incorrect" style={{ marginTop: 0 }}>
                    <span style={{ color: 'var(--error)', fontWeight: 600 }}>{pasteError}</span>
                  </div>
                )}
                <textarea
                  className="field-textarea"
                  rows={4}
                  placeholder={t(lang, 'sharePastePlaceholder')}
                  value={pasteCodeInput}
                  onChange={(e) => {
                    setPasteCodeInput(e.target.value);
                    setPasteError('');
                  }}
                />
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-ghost" onClick={() => setPasteModalOpen(false)}>
                  {t(lang, 'cancelLabel')}
                </button>
                <button type="submit" className="btn btn-primary">
                  {t(lang, 'sharePasteImportBtn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
