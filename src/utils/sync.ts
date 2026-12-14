import {
  CardMemory,
  Flashcard,
  FlashcardSet,
  StudyMode,
  StudyOptions,
  StudySession,
  UserProfile,
  UserStats,
} from '../types';
import {
  loadSavedSession,
  memoryKey,
  NaucaProfileBackup,
  saveStudySession,
} from './storage';

export interface NaucaSyncBundle {
  format: 'nauca-sync-v1';
  exportedAt: string;
  profileName: string;
  stats: UserStats;
  sets: FlashcardSet[];
  memory: Record<string, CardMemory>;
  sessions: StudySession[];
  options?: StudyOptions;
  optionsUpdatedAt?: number;
  dailyGoalUpdatedAt?: number;
}

export interface SyncMergeSummary {
  setsAdded: number;
  setsUpdated: number;
  cardsAdded: number;
  memoryUpdated: number;
  sessionsUpdated: number;
}

export interface SyncMergeResult {
  sets: FlashcardSet[];
  memory: Record<string, CardMemory>;
  stats: UserStats;
  sessions: StudySession[];
  options?: StudyOptions;
  optionsUpdatedAt?: number;
  dailyGoalUpdatedAt?: number;
  summary: SyncMergeSummary;
}

const SYNC_MODES: StudyMode[] = ['learn', 'write', 'spell', 'review'];

export function collectSavedSessionsForProfile(
  profileId: string,
  sets: FlashcardSet[]
): StudySession[] {
  const result: StudySession[] = [];
  for (const set of sets) {
    for (const mode of SYNC_MODES) {
      const s = loadSavedSession(profileId, set.id, mode);
      if (s && s.phase !== 'completed') {
        result.push(s);
      }
    }
  }
  return result;
}

export function applyMergedSessions(
  profileId: string,
  sessions: StudySession[]
): void {
  for (const sess of sessions) {
    if (sess.phase !== 'completed') {
      saveStudySession(profileId, sess, true);
    }
  }
}

export function buildSyncBundle(
  profile: UserProfile,
  sets: FlashcardSet[],
  memory: Record<string, CardMemory>,
  sessions: StudySession[],
  options?: StudyOptions
): NaucaSyncBundle {
  return {
    format: 'nauca-sync-v1',
    exportedAt: new Date().toISOString(),
    profileName: profile.name,
    stats: {
      ...profile.stats,
      bestMatchTimesMs: { ...profile.stats.bestMatchTimesMs },
      activityByDate: { ...profile.stats.activityByDate },
    },
    sets,
    memory,
    sessions,
    options,
    optionsUpdatedAt: profile.optionsUpdatedAt,
    dailyGoalUpdatedAt: profile.dailyGoalUpdatedAt,
  };
}

export function profileBackupToSyncBundle(
  backup: NaucaProfileBackup,
  decrypted?: { sets: FlashcardSet[]; memory: Record<string, CardMemory>; options?: StudyOptions }
): NaucaSyncBundle | null {
  const sets = decrypted?.sets ?? backup.sets;
  const memory = decrypted?.memory ?? backup.memory ?? {};
  const options = decrypted?.options ?? backup.options;
  if (!Array.isArray(sets)) return null;

  return {
    format: 'nauca-sync-v1',
    exportedAt: backup.exportedAt || new Date().toISOString(),
    profileName: backup.profile?.name || 'Synced',
    stats: {
      totalAnswered: backup.profile?.stats?.totalAnswered ?? 0,
      totalCorrect: backup.profile?.stats?.totalCorrect ?? 0,
      totalTimeMs: backup.profile?.stats?.totalTimeMs ?? 0,
      setsCompleted: backup.profile?.stats?.setsCompleted ?? 0,
      bestMatchTimesMs: { ...(backup.profile?.stats?.bestMatchTimesMs ?? {}) },
      dailyGoal: backup.profile?.stats?.dailyGoal ?? 15,
      activityByDate: { ...(backup.profile?.stats?.activityByDate ?? {}) },
    },
    sets,
    memory,
    sessions: [],
    options,
    optionsUpdatedAt: backup.exportedAt ? Date.parse(backup.exportedAt) || undefined : undefined,
  };
}

export function parseSyncJson(rawJson: string): NaucaSyncBundle | null {
  try {
    const parsed = JSON.parse(rawJson);
    if (
      parsed &&
      parsed.format === 'nauca-sync-v1' &&
      Array.isArray(parsed.sets) &&
      parsed.stats
    ) {
      return {
        format: 'nauca-sync-v1',
        exportedAt: String(parsed.exportedAt ?? new Date().toISOString()),
        profileName: String(parsed.profileName ?? 'Device'),
        stats: {
          totalAnswered: Number(parsed.stats.totalAnswered ?? 0),
          totalCorrect: Number(parsed.stats.totalCorrect ?? 0),
          totalTimeMs: Number(parsed.stats.totalTimeMs ?? 0),
          setsCompleted: Number(parsed.stats.setsCompleted ?? 0),
          bestMatchTimesMs: parsed.stats.bestMatchTimesMs ?? {},
          dailyGoal: Number(parsed.stats.dailyGoal ?? 15),
          activityByDate: parsed.stats.activityByDate ?? {},
        },
        sets: parsed.sets,
        memory: parsed.memory ?? {},
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      };
    }
    return null;
  } catch {
    return null;
  }
}

function normText(str: string): string {
  return str.trim().toLowerCase().replace(/\s+/g, ' ');
}

function cardSignature(c: Flashcard): string {
  return `${normText(c.term)}\u0000${normText(c.definition)}`;
}

function findMatchingLocalSet(
  remoteSet: FlashcardSet,
  localSets: FlashcardSet[],
  alreadyMatchedIds: Set<string>
): FlashcardSet | undefined {
  const byId = localSets.find((s) => s.id === remoteSet.id);
  if (byId) return byId;

  const remoteTitle = normText(remoteSet.title);
  const remoteCardSigs = new Set(remoteSet.cards.map(cardSignature));

  return localSets.find((s) => {
    if (alreadyMatchedIds.has(s.id)) return false;
    if (normText(s.title) !== remoteTitle) return false;
    // Require at least 1 shared card when matching by title
    return s.cards.some((c) => remoteCardSigs.has(cardSignature(c)));
  });
}

function mergeTwoSets(
  localSet: FlashcardSet,
  remoteSet: FlashcardSet,
  cardIdMap: Record<string, string>
): { mergedSet: FlashcardSet; cardsAdded: number; changed: boolean } {
  const remoteIsNewer = (remoteSet.updatedAt ?? 0) > (localSet.updatedAt ?? 0);
  const equalTimestamp = (remoteSet.updatedAt ?? 0) === (localSet.updatedAt ?? 0);

  const localById = new Map(localSet.cards.map((c) => [c.id, c]));
  const localBySig = new Map<string, Flashcard>();
  for (const c of localSet.cards) {
    const sig = cardSignature(c);
    if (!localBySig.has(sig)) localBySig.set(sig, c);
  }

  const mergedCards: Flashcard[] = localSet.cards.map((c) => ({ ...c }));
  const mergedIndexById = new Map(mergedCards.map((c, idx) => [c.id, idx]));

  let cardsAdded = 0;
  let changed = false;

  for (const rc of remoteSet.cards) {
    let targetLocal = localById.get(rc.id);
    if (!targetLocal) {
      targetLocal = localBySig.get(cardSignature(rc));
    }

    if (targetLocal) {
      cardIdMap[`${remoteSet.id}::${rc.id}`] = targetLocal.id;
      const idx = mergedIndexById.get(targetLocal.id);
      if (idx !== undefined) {
        const existing = mergedCards[idx];
        const nextStarred = remoteIsNewer
          ? rc.starred
          : equalTimestamp
            ? existing.starred || rc.starred
            : existing.starred;
        const nextCard: Flashcard = remoteIsNewer
          ? {
              ...existing,
              term: rc.term,
              definition: rc.definition,
              starred: nextStarred,
              imageUrl: rc.imageUrl ?? existing.imageUrl,
            }
          : {
              ...existing,
              starred: nextStarred,
              imageUrl: existing.imageUrl ?? rc.imageUrl,
            };

        if (
          nextCard.term !== existing.term ||
          nextCard.definition !== existing.definition ||
          nextCard.starred !== existing.starred ||
          nextCard.imageUrl !== existing.imageUrl
        ) {
          mergedCards[idx] = nextCard;
          changed = true;
        }
      }
    } else {
      const safeId = mergedIndexById.has(rc.id)
        ? `sync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
        : rc.id;
      cardIdMap[`${remoteSet.id}::${rc.id}`] = safeId;
      mergedCards.push({ ...rc, id: safeId });
      mergedIndexById.set(safeId, mergedCards.length - 1);
      cardsAdded++;
      changed = true;
    }
  }

  const mergedSet: FlashcardSet = {
    ...(remoteIsNewer ? remoteSet : localSet),
    id: localSet.id,
    cards: mergedCards,
    createdAt: Math.min(localSet.createdAt || Date.now(), remoteSet.createdAt || Date.now()),
    updatedAt: Math.max(localSet.updatedAt || 0, remoteSet.updatedAt || 0),
  };

  return { mergedSet, cardsAdded, changed };
}

function remapSession(
  sess: StudySession,
  targetSetId: string,
  remoteSetId: string,
  cardIdMap: Record<string, string>
): StudySession {
  const mapCardId = (cid: string) => cardIdMap[`${remoteSetId}::${cid}`] ?? cid;

  const progressMap: StudySession['progressMap'] = {};
  for (const [cid, prog] of Object.entries(sess.progressMap)) {
    const mappedCid = mapCardId(cid);
    progressMap[mappedCid] = { ...prog, cardId: mappedCid };
  }

  return {
    ...sess,
    setId: targetSetId,
    progressMap,
    activeCardIds: sess.activeCardIds.map(mapCardId),
    queue: sess.queue.map((q) => ({
      ...q,
      card: { ...q.card, id: mapCardId(q.card.id) },
    })),
    roundHistory: sess.roundHistory.map((h) => ({
      ...h,
      cardId: mapCardId(h.cardId),
    })),
  };
}

export function mergeSyncBundle(
  local: {
    profile: UserProfile;
    sets: FlashcardSet[];
    memory: Record<string, CardMemory>;
    sessions: StudySession[];
  },
  incoming: NaucaSyncBundle
): SyncMergeResult {
  const summary: SyncMergeSummary = {
    setsAdded: 0,
    setsUpdated: 0,
    cardsAdded: 0,
    memoryUpdated: 0,
    sessionsUpdated: 0,
  };

  const mergedSets: FlashcardSet[] = local.sets.map((s) => ({
    ...s,
    cards: s.cards.map((c) => ({ ...c })),
  }));
  const matchedLocalIds = new Set<string>();
  const setIdMap: Record<string, string> = {};
  const cardIdMap: Record<string, string> = {};

  for (const remoteSet of incoming.sets) {
    const localMatch = findMatchingLocalSet(remoteSet, mergedSets, matchedLocalIds);
    if (localMatch) {
      matchedLocalIds.add(localMatch.id);
      setIdMap[remoteSet.id] = localMatch.id;
      const { mergedSet, cardsAdded, changed } = mergeTwoSets(localMatch, remoteSet, cardIdMap);
      const idx = mergedSets.findIndex((s) => s.id === localMatch.id);
      if (idx !== -1) mergedSets[idx] = mergedSet;
      summary.cardsAdded += cardsAdded;
      if (changed) summary.setsUpdated++;
    } else {
      setIdMap[remoteSet.id] = remoteSet.id;
      for (const c of remoteSet.cards) {
        cardIdMap[`${remoteSet.id}::${c.id}`] = c.id;
      }
      mergedSets.unshift({
        ...remoteSet,
        cards: remoteSet.cards.map((c) => ({ ...c })),
      });
      summary.setsAdded++;
    }
  }

  // Merge CardMemory records by latest lastReviewedAt
  const mergedMemory: Record<string, CardMemory> = { ...local.memory };
  for (const remoteRec of Object.values(incoming.memory ?? {})) {
    if (!remoteRec || !remoteRec.setId || !remoteRec.cardId) continue;
    const targetSetId = setIdMap[remoteRec.setId] ?? remoteRec.setId;
    const targetCardId =
      cardIdMap[`${remoteRec.setId}::${remoteRec.cardId}`] ?? remoteRec.cardId;
    const key = memoryKey(targetSetId, targetCardId);
    const localRec = mergedMemory[key];

    const takeRemote =
      !localRec ||
      remoteRec.lastReviewedAt > localRec.lastReviewedAt ||
      (remoteRec.lastReviewedAt === localRec.lastReviewedAt &&
        (remoteRec.streak > localRec.streak || remoteRec.lapses > localRec.lapses));

    if (takeRemote) {
      mergedMemory[key] = {
        ...remoteRec,
        setId: targetSetId,
        cardId: targetCardId,
      };
      summary.memoryUpdated++;
    }
  }

  // Merge UserStats idempotently
  const mergedActivity: Record<string, number> = { ...local.profile.stats.activityByDate };
  for (const [dateKey, count] of Object.entries(incoming.stats?.activityByDate ?? {})) {
    mergedActivity[dateKey] = Math.max(mergedActivity[dateKey] ?? 0, count);
  }

  const mergedBestTimes: Record<string, number> = { ...local.profile.stats.bestMatchTimesMs };
  for (const [rawSetId, bestMs] of Object.entries(incoming.stats?.bestMatchTimesMs ?? {})) {
    const targetSetId = setIdMap[rawSetId] ?? rawSetId;
    const prev = mergedBestTimes[targetSetId];
    mergedBestTimes[targetSetId] = prev ? Math.min(prev, bestMs) : bestMs;
  }

  const localGoalTs = local.profile.dailyGoalUpdatedAt ?? 0;
  const incomingGoalTs = incoming.dailyGoalUpdatedAt ?? 0;
  const takeIncomingGoal =
    Boolean(incoming.stats?.dailyGoal) && incomingGoalTs > localGoalTs;

  const mergedStats: UserStats = {
    totalAnswered: Math.max(local.profile.stats.totalAnswered, incoming.stats?.totalAnswered ?? 0),
    totalCorrect: Math.max(local.profile.stats.totalCorrect, incoming.stats?.totalCorrect ?? 0),
    totalTimeMs: Math.max(local.profile.stats.totalTimeMs, incoming.stats?.totalTimeMs ?? 0),
    setsCompleted: Math.max(local.profile.stats.setsCompleted, incoming.stats?.setsCompleted ?? 0),
    bestMatchTimesMs: mergedBestTimes,
    dailyGoal: takeIncomingGoal
      ? incoming.stats.dailyGoal
      : local.profile.stats.dailyGoal || incoming.stats?.dailyGoal || 15,
    activityByDate: mergedActivity,
  };
  const dailyGoalUpdatedAt = Math.max(localGoalTs, incomingGoalTs) || undefined;

  const localOptsTs = local.profile.optionsUpdatedAt ?? 0;
  const incomingOptsTs = incoming.optionsUpdatedAt ?? 0;
  const takeIncomingOptions = Boolean(incoming.options) && incomingOptsTs > localOptsTs;
  const optionsUpdatedAt = Math.max(localOptsTs, incomingOptsTs) || undefined;

  // Merge active StudySessions: never let a 0-progress session overwrite real progress;
  // otherwise keep the session with higher progress (or newer savedAt on tie).
  const sessionProgressScore = (s: StudySession): number => {
    const prog = Object.values(s.progressMap ?? {});
    const mastered = prog.filter((p) => p.level === 2).length;
    const familiar = prog.filter((p) => p.level === 1).length;
    return (
      Math.max(0, (s.roundNumber ?? 1) - 1) * 100000 +
      mastered * 1000 +
      familiar * 100 +
      (s.totalQuestionsAnswered ?? 0)
    );
  };

  const sessionByKey = new Map<string, StudySession>();
  for (const ls of local.sessions) {
    if (ls.phase !== 'completed') {
      sessionByKey.set(`${ls.setId}::${ls.mode}`, ls);
    }
  }
  for (const rs of incoming.sessions ?? []) {
    if (!rs || rs.phase === 'completed') continue;
    const targetSetId = setIdMap[rs.setId] ?? rs.setId;
    const key = `${targetSetId}::${rs.mode}`;
    const existing = sessionByKey.get(key);
    if (!existing) {
      sessionByKey.set(key, remapSession(rs, targetSetId, rs.setId, cardIdMap));
      summary.sessionsUpdated++;
      continue;
    }
    const existingScore = sessionProgressScore(existing);
    const remoteScore = sessionProgressScore(rs);
    const takeRemote =
      remoteScore > existingScore ||
      (remoteScore === existingScore && (rs.savedAt ?? 0) > (existing.savedAt ?? 0));
    if (takeRemote) {
      sessionByKey.set(key, remapSession(rs, targetSetId, rs.setId, cardIdMap));
      summary.sessionsUpdated++;
    }
  }

  return {
    sets: mergedSets,
    memory: mergedMemory,
    stats: mergedStats,
    sessions: Array.from(sessionByKey.values()),
    options: takeIncomingOptions ? incoming.options : undefined,
    optionsUpdatedAt,
    dailyGoalUpdatedAt,
    summary,
  };
}
