import { describe, expect, it } from 'vitest';
import { FlashcardSet, StudySession, UserProfile } from '../types';
import { buildSyncBundle, mergeSyncBundle } from './sync';

const makeProfile = (id = 'p1'): UserProfile => ({
  id,
  name: 'User',
  avatarColor: '#6366f1',
  createdAt: 1000,
  stats: {
    totalAnswered: 0,
    totalCorrect: 0,
    totalTimeMs: 0,
    setsCompleted: 0,
    bestMatchTimesMs: {},
    dailyGoal: 15,
    activityByDate: {},
  },
});

const makeSet = (id = 's1'): FlashcardSet => ({
  id,
  title: 'English',
  description: '',
  cards: [
    { id: 'c1', term: 'cat', definition: 'kot', starred: false },
    { id: 'c2', term: 'dog', definition: 'pies', starred: false },
  ],
  createdAt: 1000,
  updatedAt: 1000,
});

const makeSession = (
  setId: string,
  opts: { savedAt: number; totalQuestionsAnswered: number; mastered?: boolean }
): StudySession => ({
  setId,
  mode: 'learn',
  roundNumber: 1,
  phase: 'studying',
  progressMap: {
    c1: { cardId: 'c1', level: opts.mastered ? 2 : 0, attempts: opts.totalQuestionsAnswered, mistakes: 0 },
  },
  queue: [],
  currentIndex: 0,
  roundHistory: [],
  totalQuestionsAnswered: opts.totalQuestionsAnswered,
  activeCardIds: ['c1', 'c2'],
  elapsedMs: 1000,
  questionTimingsMs: [],
  savedAt: opts.savedAt,
});

describe('mergeSyncBundle session merging', () => {
  it('never lets a newer 0-progress session overwrite a session with real progress', () => {
    const profile = makeProfile();
    const set = makeSet();
    const localProgress = makeSession('s1', {
      savedAt: 1000,
      totalQuestionsAnswered: 5,
      mastered: true,
    });
    const remoteEmptyNewer = makeSession('s1', {
      savedAt: 999999,
      totalQuestionsAnswered: 0,
      mastered: false,
    });

    const incoming = buildSyncBundle(profile, [set], {}, [remoteEmptyNewer]);
    const merged = mergeSyncBundle(
      { profile, sets: [set], memory: {}, sessions: [localProgress] },
      incoming
    );

    expect(merged.sessions).toHaveLength(1);
    expect(merged.sessions[0].totalQuestionsAnswered).toBe(5);
    expect(merged.sessions[0].progressMap.c1.level).toBe(2);
  });

  it('adopts remote session when remote has more progress even if local has newer savedAt', () => {
    const profile = makeProfile();
    const set = makeSet();
    const localEmptyNewer = makeSession('s1', {
      savedAt: 999999,
      totalQuestionsAnswered: 0,
      mastered: false,
    });
    const remoteProgress = makeSession('s1', {
      savedAt: 1000,
      totalQuestionsAnswered: 7,
      mastered: true,
    });

    const incoming = buildSyncBundle(profile, [set], {}, [remoteProgress]);
    const merged = mergeSyncBundle(
      { profile, sets: [set], memory: {}, sessions: [localEmptyNewer] },
      incoming
    );

    expect(merged.sessions).toHaveLength(1);
    expect(merged.sessions[0].totalQuestionsAnswered).toBe(7);
    expect(merged.sessions[0].progressMap.c1.level).toBe(2);
  });
});
