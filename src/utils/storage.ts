import {
  CardMemory,
  FlashcardSet,
  StudyMode,
  StudyOptions,
  StudySession,
  UserProfile,
} from '../types';
import { DEFAULT_STUDY_OPTIONS } from '../engine/learnEngine';
import { decryptJsonWithKey, encryptJsonWithKey, isEncryptedPayload } from './crypto';

const PROFILES_KEY = 'quizy_profiles_v2';
const ACTIVE_PROFILE_KEY = 'quizy_active_profile_v2';
const OPTIONS_PREFIX = 'quizy_options_v2_';
const SETS_PREFIX = 'quizy_sets_v2_';
const MEMORY_PREFIX = 'quizy_memory_v2_';
const SESSION_PREFIX = 'quizy_session_v2_';
const PUBLIC_CATALOG_KEY = 'nauca_public_sets_catalog_v1';

const AVATAR_COLORS = ['#4255ff', '#23b26d', '#8b5cf6', '#f59e0b', '#ec4899', '#06b6d4'];

export function createDefaultProfile(name = 'Learner'): UserProfile {
  return {
    id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    avatarColor: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
    createdAt: Date.now(),
    stats: {
      totalAnswered: 0,
      totalCorrect: 0,
      totalTimeMs: 0,
      setsCompleted: 0,
      bestMatchTimesMs: {},
      dailyGoal: 15,
      activityByDate: {},
    },
  };
}

export function loadProfiles(): UserProfile[] {
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    if (!raw) {
      const def = createDefaultProfile('Learner');
      localStorage.setItem(PROFILES_KEY, JSON.stringify([def]));
      return [def];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [createDefaultProfile('Learner')];
    }
    return parsed.map((p) => ({
      ...p,
      stats: {
        totalAnswered: p.stats?.totalAnswered ?? 0,
        totalCorrect: p.stats?.totalCorrect ?? 0,
        totalTimeMs: p.stats?.totalTimeMs ?? 0,
        setsCompleted: p.stats?.setsCompleted ?? 0,
        bestMatchTimesMs: p.stats?.bestMatchTimesMs ?? {},
        dailyGoal: p.stats?.dailyGoal ?? 15,
        activityByDate: p.stats?.activityByDate ?? {},
      },
    }));
  } catch {
    return [createDefaultProfile('Learner')];
  }
}

export function saveProfiles(profiles: UserProfile[]): void {
  try {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
  } catch {
    // Ignore
  }
}

export function loadActiveProfileId(profiles: UserProfile[]): string {
  try {
    const saved = localStorage.getItem(ACTIVE_PROFILE_KEY);
    if (saved && profiles.some((p) => p.id === saved)) return saved;
  } catch {
    // Ignore
  }
  return profiles[0].id;
}

export function saveActiveProfileId(profileId: string): void {
  try {
    localStorage.setItem(ACTIVE_PROFILE_KEY, profileId);
  } catch {
    // Ignore
  }
}

export function loadUserOptions(userId: string): StudyOptions {
  try {
    const raw = localStorage.getItem(`${OPTIONS_PREFIX}${userId}`);
    if (!raw) return DEFAULT_STUDY_OPTIONS;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_STUDY_OPTIONS,
      ...parsed,
      enabledTasks: {
        ...DEFAULT_STUDY_OPTIONS.enabledTasks,
        ...(parsed.enabledTasks ?? {}),
      },
      taskOrder:
        Array.isArray(parsed.taskOrder) && parsed.taskOrder.length > 0
          ? parsed.taskOrder
          : DEFAULT_STUDY_OPTIONS.taskOrder,
    };
  } catch {
    return DEFAULT_STUDY_OPTIONS;
  }
}

export function saveUserOptions(userId: string, options: StudyOptions): void {
  try {
    localStorage.setItem(`${OPTIONS_PREFIX}${userId}`, JSON.stringify(options));
  } catch {
    // Ignore
  }
}

export function loadUserSets(userId: string): FlashcardSet[] {
  try {
    const raw = localStorage.getItem(`${SETS_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveUserSets(userId: string, sets: FlashcardSet[]): void {
  try {
    localStorage.setItem(`${SETS_PREFIX}${userId}`, JSON.stringify(sets));
  } catch {
    // Ignore
  }
}

export function loadUserMemory(userId: string): Record<string, CardMemory> {
  try {
    const raw = localStorage.getItem(`${MEMORY_PREFIX}${userId}`);
    if (!raw) return {};
    return JSON.parse(raw) ?? {};
  } catch {
    return {};
  }
}

export function saveUserMemory(userId: string, memory: Record<string, CardMemory>): void {
  try {
    localStorage.setItem(`${MEMORY_PREFIX}${userId}`, JSON.stringify(memory));
  } catch {
    // Ignore
  }
}

export function memoryKey(setId: string, cardId: string): string {
  return `${setId}::${cardId}`;
}

/**
 * Updates SM-2-inspired cross-session memory and silently logs lapses (mistakes).
 */
export function updateCardMemoryRecord(
  existing: CardMemory | undefined,
  setId: string,
  cardId: string,
  isCorrect: boolean,
  now = Date.now()
): CardMemory {
  const base: CardMemory = existing ?? {
    cardId,
    setId,
    lapses: 0,
    streak: 0,
    easeFactor: 2.5,
    intervalDays: 0,
    nextReviewAt: now,
    lastReviewedAt: now,
  };

  if (!isCorrect) {
    return {
      ...base,
      lapses: base.lapses + 1,
      streak: 0,
      easeFactor: Math.max(1.3, base.easeFactor - 0.2),
      intervalDays: 0,
      nextReviewAt: now + 10 * 60 * 1000, // due again in 10 minutes
      lastReviewedAt: now,
    };
  }

  const nextStreak = base.streak + 1;
  let nextIntervalDays: number;
  if (nextStreak === 1) nextIntervalDays = 1;
  else if (nextStreak === 2) nextIntervalDays = 3;
  else nextIntervalDays = Math.round(base.intervalDays * base.easeFactor);

  const nextEase = Math.min(3.0, base.easeFactor + 0.05);

  return {
    ...base,
    streak: nextStreak,
    easeFactor: nextEase,
    intervalDays: nextIntervalDays,
    nextReviewAt: now + nextIntervalDays * 24 * 60 * 60 * 1000,
    lastReviewedAt: now,
  };
}

export function getDueCardsCount(
  set: FlashcardSet,
  memory: Record<string, CardMemory>,
  now = Date.now()
): number {
  let due = 0;
  for (const card of set.cards) {
    const rec = memory[memoryKey(set.id, card.id)];
    if (rec && (rec.nextReviewAt <= now || rec.lapses > 0)) {
      due++;
    }
  }
  return due;
}

function sessionStorageKey(userId: string, setId: string, mode: StudyMode): string {
  return `${SESSION_PREFIX}${userId}_${setId}_${mode}`;
}

export function loadSavedSession(
  userId: string,
  setId: string,
  mode: StudyMode
): StudySession | null {
  try {
    const raw = localStorage.getItem(sessionStorageKey(userId, setId, mode));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StudySession;
    if (!parsed || !Array.isArray(parsed.queue) || parsed.phase === 'completed') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveStudySession(
  userId: string,
  session: StudySession,
  preserveSavedAt = false
): void {
  try {
    if (session.phase === 'completed') {
      localStorage.removeItem(sessionStorageKey(userId, session.setId, session.mode));
      return;
    }
    localStorage.setItem(
      sessionStorageKey(userId, session.setId, session.mode),
      JSON.stringify({
        ...session,
        savedAt: preserveSavedAt && session.savedAt ? session.savedAt : Date.now(),
      })
    );
  } catch {
    // Ignore
  }
}

export function clearSavedSession(userId: string, setId: string, mode: StudyMode): void {
  try {
    localStorage.removeItem(sessionStorageKey(userId, setId, mode));
  } catch {
    // Ignore
  }
}

export interface QuizyJsonExport {
  format: 'quizy-export-v1';
  exportedAt: string;
  sets: FlashcardSet[];
}

export function downloadJsonFile(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function parseImportedJson(rawJson: string): FlashcardSet[] {
  const parsed = JSON.parse(rawJson);
  const rawSets: unknown[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.sets)
      ? parsed.sets
      : parsed?.cards
        ? [parsed]
        : [];

  const validSets: FlashcardSet[] = [];
  const now = Date.now();

  for (const item of rawSets) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Partial<FlashcardSet>;
    if (!s.title || !Array.isArray(s.cards) || s.cards.length === 0) continue;

    const cleanCards = s.cards
      .filter((c) => c && typeof c.term === 'string' && typeof c.definition === 'string')
      .map((c, idx) => ({
        id: c.id || `imp-${now}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        term: c.term.trim(),
        definition: c.definition.trim(),
        starred: Boolean(c.starred),
        imageUrl: typeof c.imageUrl === 'string' ? c.imageUrl : undefined,
      }))
      .filter((c) => c.term && c.definition);

    if (cleanCards.length > 0) {
      validSets.push({
        id: `set-${now}-${Math.random().toString(36).slice(2, 6)}`,
        title: String(s.title).trim(),
        description: String(s.description ?? `${cleanCards.length} fiszek`),
        termLang: s.termLang,
        definitionLang: s.definitionLang,
        cards: cleanCards,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  return validSets;
}

export function duplicateProfileStorage(sourceId: string, targetId: string): void {
  try {
    const setsRaw = localStorage.getItem(`${SETS_PREFIX}${sourceId}`);
    if (setsRaw) localStorage.setItem(`${SETS_PREFIX}${targetId}`, setsRaw);

    const optsRaw = localStorage.getItem(`${OPTIONS_PREFIX}${sourceId}`);
    if (optsRaw) localStorage.setItem(`${OPTIONS_PREFIX}${targetId}`, optsRaw);

    const memRaw = localStorage.getItem(`${MEMORY_PREFIX}${sourceId}`);
    if (memRaw) localStorage.setItem(`${MEMORY_PREFIX}${targetId}`, memRaw);
  } catch {
    // Ignore
  }
}

export function deleteProfileStorage(profileId: string): void {
  try {
    localStorage.removeItem(`${SETS_PREFIX}${profileId}`);
    localStorage.removeItem(`${OPTIONS_PREFIX}${profileId}`);
    localStorage.removeItem(`${MEMORY_PREFIX}${profileId}`);
    removeProfileFromPublicCatalog(profileId);
  } catch {
    // Ignore
  }
}

export async function loadUserSetsWithKey(
  userId: string,
  key: CryptoKey | null
): Promise<FlashcardSet[]> {
  try {
    const raw = localStorage.getItem(`${SETS_PREFIX}${userId}`);
    if (!raw) return loadUserSets(userId);
    if (isEncryptedPayload(raw)) {
      if (!key) return [];
      const decrypted = await decryptJsonWithKey<FlashcardSet[]>(raw, key);
      return Array.isArray(decrypted) ? decrypted : [];
    }
    return loadUserSets(userId);
  } catch {
    return [];
  }
}

export async function saveUserSetsWithKey(
  userId: string,
  sets: FlashcardSet[],
  key: CryptoKey | null
): Promise<void> {
  try {
    const value = key ? await encryptJsonWithKey(sets, key) : JSON.stringify(sets);
    localStorage.setItem(`${SETS_PREFIX}${userId}`, value);
  } catch {
    // Ignore
  }
}

export async function loadUserMemoryWithKey(
  userId: string,
  key: CryptoKey | null
): Promise<Record<string, CardMemory>> {
  try {
    const raw = localStorage.getItem(`${MEMORY_PREFIX}${userId}`);
    if (!raw) return {};
    if (isEncryptedPayload(raw)) {
      if (!key) return {};
      return (await decryptJsonWithKey<Record<string, CardMemory>>(raw, key)) ?? {};
    }
    return loadUserMemory(userId);
  } catch {
    return {};
  }
}

export async function saveUserMemoryWithKey(
  userId: string,
  memory: Record<string, CardMemory>,
  key: CryptoKey | null
): Promise<void> {
  try {
    const value = key ? await encryptJsonWithKey(memory, key) : JSON.stringify(memory);
    localStorage.setItem(`${MEMORY_PREFIX}${userId}`, value);
  } catch {
    // Ignore
  }
}

export async function loadUserOptionsWithKey(
  userId: string,
  key: CryptoKey | null
): Promise<StudyOptions> {
  try {
    const raw = localStorage.getItem(`${OPTIONS_PREFIX}${userId}`);
    if (!raw) return DEFAULT_STUDY_OPTIONS;
    if (isEncryptedPayload(raw)) {
      if (!key) return DEFAULT_STUDY_OPTIONS;
      const parsed = await decryptJsonWithKey<Partial<StudyOptions>>(raw, key);
      return {
        ...DEFAULT_STUDY_OPTIONS,
        ...parsed,
        enabledTasks: { ...DEFAULT_STUDY_OPTIONS.enabledTasks, ...(parsed.enabledTasks ?? {}) },
        taskOrder:
          Array.isArray(parsed.taskOrder) && parsed.taskOrder.length > 0
            ? parsed.taskOrder
            : DEFAULT_STUDY_OPTIONS.taskOrder,
      };
    }
    return loadUserOptions(userId);
  } catch {
    return DEFAULT_STUDY_OPTIONS;
  }
}

export async function saveUserOptionsWithKey(
  userId: string,
  options: StudyOptions,
  key: CryptoKey | null
): Promise<void> {
  try {
    const value = key ? await encryptJsonWithKey(options, key) : JSON.stringify(options);
    localStorage.setItem(`${OPTIONS_PREFIX}${userId}`, value);
  } catch {
    // Ignore
  }
}

export interface PublicCatalogEntry {
  profileId: string;
  profileName: string;
  sets: FlashcardSet[];
}

export function syncPublicSetsForProfile(
  profileId: string,
  profileName: string,
  sets: FlashcardSet[]
): void {
  try {
    const raw = localStorage.getItem(PUBLIC_CATALOG_KEY);
    const catalog: Record<string, PublicCatalogEntry> = raw ? JSON.parse(raw) : {};
    const publicSets = sets.filter((s) => !s.isPrivate);
    catalog[profileId] = { profileId, profileName, sets: publicSets };
    localStorage.setItem(PUBLIC_CATALOG_KEY, JSON.stringify(catalog));
  } catch {
    // Ignore
  }
}

export function removeProfileFromPublicCatalog(profileId: string): void {
  try {
    const raw = localStorage.getItem(PUBLIC_CATALOG_KEY);
    if (!raw) return;
    const catalog: Record<string, PublicCatalogEntry> = JSON.parse(raw);
    delete catalog[profileId];
    localStorage.setItem(PUBLIC_CATALOG_KEY, JSON.stringify(catalog));
  } catch {
    // Ignore
  }
}

export function listPublicSetsFromOtherProfiles(
  currentProfileId: string
): { ownerId: string; ownerName: string; set: FlashcardSet }[] {
  try {
    const raw = localStorage.getItem(PUBLIC_CATALOG_KEY);
    if (!raw) return [];
    const catalog: Record<string, PublicCatalogEntry> = JSON.parse(raw);
    const list: { ownerId: string; ownerName: string; set: FlashcardSet }[] = [];
    for (const entry of Object.values(catalog)) {
      if (entry.profileId === currentProfileId) continue;
      for (const s of entry.sets ?? []) {
        if (!s.isPrivate) {
          list.push({ ownerId: entry.profileId, ownerName: entry.profileName, set: s });
        }
      }
    }
    return list;
  } catch {
    return [];
  }
}

export interface NaucaProfileBackup {
  format: 'nauca-profile-v1';
  exportedAt: string;
  encrypted?: boolean;
  passwordSalt?: string;
  passwordVerifier?: string;
  encryptedPayload?: string;
  /** Non-private sets remain visible for selective import even when profile is password-encrypted */
  publicSets?: FlashcardSet[];
  profile: {
    name: string;
    avatarColor: string;
    stats: UserProfile['stats'];
  };
  options?: StudyOptions;
  sets?: FlashcardSet[];
  memory?: Record<string, CardMemory>;
}

export function buildProfileBackup(
  profile: UserProfile,
  sets: FlashcardSet[],
  options: StudyOptions,
  memory: Record<string, CardMemory>
): NaucaProfileBackup {
  return {
    format: 'nauca-profile-v1',
    exportedAt: new Date().toISOString(),
    encrypted: false,
    publicSets: sets.filter((s) => !s.isPrivate),
    profile: {
      name: profile.name,
      avatarColor: profile.avatarColor,
      stats: profile.stats,
    },
    options,
    sets,
    memory,
  };
}

export async function buildProfileBackupAsync(
  profile: UserProfile,
  sets: FlashcardSet[],
  options: StudyOptions,
  memory: Record<string, CardMemory>,
  key: CryptoKey | null
): Promise<NaucaProfileBackup> {
  if (!profile.hasPassword || !key || !profile.passwordSalt || !profile.passwordVerifier) {
    return buildProfileBackup(profile, sets, options, memory);
  }
  const encryptedPayload = await encryptJsonWithKey({ options, sets, memory }, key);
  return {
    format: 'nauca-profile-v1',
    exportedAt: new Date().toISOString(),
    encrypted: true,
    passwordSalt: profile.passwordSalt,
    passwordVerifier: profile.passwordVerifier,
    encryptedPayload,
    publicSets: sets.filter((s) => !s.isPrivate),
    profile: {
      name: profile.name,
      avatarColor: profile.avatarColor,
      stats: profile.stats,
    },
  };
}

export type ImportedJsonResult =
  | { kind: 'profile'; backup: NaucaProfileBackup }
  | { kind: 'sets'; sets: FlashcardSet[] };

export function parseImportedProfileOrSets(rawJson: string): ImportedJsonResult {
  const parsed = JSON.parse(rawJson);
  if (
    parsed &&
    parsed.format === 'nauca-profile-v1' &&
    parsed.profile &&
    (Array.isArray(parsed.sets) || (parsed.encrypted && typeof parsed.encryptedPayload === 'string'))
  ) {
    return { kind: 'profile', backup: parsed as NaucaProfileBackup };
  }
  return { kind: 'sets', sets: parseImportedJson(rawJson) };
}

export function encodeSetForShare(set: FlashcardSet): string {
  const compact = {
    t: set.title,
    d: set.description,
    tl: set.termLang,
    dl: set.definitionLang,
    c: set.cards.map((c) => [c.term, c.definition, c.starred ? 1 : 0]),
  };
  const json = JSON.stringify(compact);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeSetFromSharePayload(payload: string): FlashcardSet | null {
  try {
    const b64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
    const bin = atob(b64 + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    const compact = JSON.parse(json) as {
      t?: string;
      d?: string;
      tl?: string;
      dl?: string;
      c?: [string, string, number?][];
    };
    if (!compact.t || !Array.isArray(compact.c) || compact.c.length === 0) return null;

    const now = Date.now();
    return {
      id: `shared-${now}-${Math.random().toString(36).slice(2, 6)}`,
      title: compact.t,
      description: compact.d ?? '',
      termLang: compact.tl,
      definitionLang: compact.dl,
      cards: compact.c.map((row, idx) => ({
        id: `sc-${now}-${idx}`,
        term: String(row[0] ?? ''),
        definition: String(row[1] ?? ''),
        starred: Boolean(row[2]),
      })),
      createdAt: now,
      updatedAt: now,
    };
  } catch {
    return null;
  }
}

export function getLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getRecentCalendarDays(days = 28): { dateKey: string; label: string }[] {
  const result: { dateKey: string; label: string }[] = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    result.push({
      dateKey: getLocalDateKey(d),
      label: d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }),
    });
  }
  return result;
}

export function calculateStreak(
  activityByDate: Record<string, number>,
  dailyGoal: number,
  today = new Date()
): number {
  const goal = Math.max(1, dailyGoal);
  let streak = 0;
  const cursor = new Date(today);

  // If today's goal is already met, count starting from today; otherwise check yesterday backward
  const todayCount = activityByDate[getLocalDateKey(cursor)] ?? 0;
  if (todayCount >= goal) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  } else {
    cursor.setDate(cursor.getDate() - 1);
  }

  for (let i = 0; i < 365; i++) {
    const count = activityByDate[getLocalDateKey(cursor)] ?? 0;
    if (count >= goal) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

export async function copyTextReliable(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }

  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}


